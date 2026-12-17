const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { randomUUID } = require('node:crypto');

function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Invalid storage URL');
  return url;
}

// Select a complete configuration family; never combine keys from different accounts.
function readConfig(env) {
  for (const prefix of ['LIARA', 'S3']) {
    const accessKeyId = env[`${prefix}_ACCESS_KEY_ID`] || env[`${prefix}_ACCESS_KEY`];
    const secretAccessKey = env[`${prefix}_SECRET_ACCESS_KEY`] || env[`${prefix}_SECRET_KEY`];
    const endpoint = env[`${prefix}_ENDPOINT`];
    const bucket = env[`${prefix}_BUCKET`] || env[`${prefix}_BUCKET_NAME`];
    const publicUrl = env[`${prefix}_PUBLIC_URL`] || env[`${prefix}_PUBLIC_BASE_URL`];
    if (![accessKeyId, secretAccessKey, endpoint, bucket, publicUrl].every(Boolean)) continue;
    try {
      const target = httpsUrl(endpoint);
      // Explicit Liara endpoint only: no implicit AWS or Cloudinary fallback.
      if (!['liara.cloud', 'liara.space', 'liara.ir', 'liara.site'].some(domain => target.hostname.endsWith('.' + domain))) continue;
      if (target.pathname !== '/' || target.port) continue;
      httpsUrl(publicUrl);
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) continue;
      return { endpoint: target.origin, bucket, publicUrl: publicUrl.replace(/\/+$/, ''),
        region: env[`${prefix}_REGION`] || 'us-east-1', credentials: { accessKeyId, secretAccessKey } };
    } catch { /* Fail closed without printing credentials. */ }
  }
  return null;
}

function createStorage(env = process.env, makeClient = options => new S3Client(options)) {
  const config = readConfig(env);
  if (!config) return { configured: false };
  const client = makeClient({ endpoint: config.endpoint, region: config.region, credentials: config.credentials,
    forcePathStyle: true, maxAttempts: 2, requestChecksumCalculation: 'WHEN_REQUIRED' });
  const keyFor = url => {
    if (typeof url !== 'string' || !url.startsWith(config.publicUrl + '/')) return null;
    const key = url.slice(config.publicUrl.length + 1);
      return /^motif\/products\/(?:[0-9a-f-]{36}|[0-9a-f]{64})\.(?:webp|jpg|png)$/.test(key) ? key : null;
  };
  return {
    configured: true,
    canRead: url => Boolean(keyFor(url)),
    async readDisplay(Key) {
      if (!Key.startsWith('motif/products/display/v2/')) throw Error('Invalid display key');
      const signal = AbortSignal.timeout(7000);
      let body;
      try {
        const response = await client.send(new GetObjectCommand({Bucket:config.bucket,Key}),{abortSignal:signal});
        body = response.Body;
      } catch (error) {
        if (error.$metadata?.httpStatusCode !== 403) throw error;
        const response = await fetch(config.publicUrl+'/'+Key,{signal,redirect:'error'});
        if (!response.ok) { await response.body?.cancel(); throw error; }
        body = response.body;
      }
      const stop = () => body.destroy?.();
      signal.addEventListener('abort',stop,{once:true});
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of body) {
          size += chunk.length;
          if (size > 3000000) throw Error('Display limit exceeded');
          chunks.push(chunk);
        }
        signal.throwIfAborted();
        return Buffer.concat(chunks,size);
      } finally { signal.removeEventListener('abort',stop); }
    },
    async displayExists(Key) {
      try {
        await client.send(new HeadObjectCommand({Bucket:config.bucket,Key}),{abortSignal:AbortSignal.timeout(8000)});
        return true;
      } catch (err) {
        if (err.$metadata?.httpStatusCode === 404 || err.name === 'NotFound') return false;
        // Missing objects may return 403 when the client lacks ListBucket.
        // Do not infer absence or request extra permissions. Probe the public
        // derivative and only use conditional creation if still uncertain.
        if (err.$metadata?.httpStatusCode === 403) {
          const preview = await fetch(config.publicUrl+'/'+Key, {
            method:'HEAD',redirect:'error',signal:AbortSignal.timeout(8000)
          });
          if (preview.ok) return true;
          if ([403,404].includes(preview.status)) return false;
        }
        throw err;
      }
    },
    async writeDisplay(Key, Body) {
      if (!Key.startsWith('motif/products/display/v2/')) throw Error('Invalid display key');
      try {
        await client.send(new PutObjectCommand({ Bucket:config.bucket,Key,Body,IfNoneMatch:'*',ContentType:'image/webp',
        ContentLength:Body.length,CacheControl:'public, max-age=31536000, immutable' }),
          {abortSignal:AbortSignal.timeout(30000)});
      } catch (err) {
        if (err.$metadata?.httpStatusCode !== 412) throw err;
      }
    },
    async read(url, maxBytes) {
      const key = keyFor(url);
      if (!key) throw new Error('Invalid product image');
      const result = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(10000) });
      const chunks = [];
      let size = 0;
      for await (const chunk of result.Body) {
        size += chunk.length;
        if (size > maxBytes) throw new Error('Product image exceeds the limit');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    },
    async upload(buffer, { format = 'webp', digest } = {}) {
      const extension = { jpeg: 'jpg', png: 'png', webp: 'webp' }[format];
      if (!extension || (digest && !/^[a-f0-9]{64}$/.test(digest))) throw new Error('Invalid image format');
      const key = `motif/products/${digest || randomUUID()}.${extension}`;
      await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: buffer,
        ContentType: 'image/' + format, ContentLength: buffer.length, CacheControl: 'public, max-age=31536000, immutable' }),
      { abortSignal: AbortSignal.timeout(60000) });
      const url = `${config.publicUrl}/${key}`;
      if (config.publicUrl === 'https://images.motifdress.com') {
        require('./display-images').ensure(this,url).catch(()=>console.warn('Display images pending retry'));
      }
      return { url };
    }
  };
}
module.exports = { createStorage, readConfig };
