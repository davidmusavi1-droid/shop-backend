const {displayKey} = require('../../public/catalog');

module.exports = function delivery(store) {
  const cache = new Map(), pending = new Map();
  let bytes = 0;
  async function load(key) {
    const data = await store.readDisplay(key);
    if (data.length < 20 || data.toString('ascii',0,4)!=='RIFF' ||
        data.toString('ascii',8,12)!=='WEBP' || data.readUInt32LE(4)+8!==data.length)
      throw Error('Invalid WebP');
    cache.set(key,data);
    bytes += data.length;
    while (bytes > 16*1024*1024 || cache.size > 256) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).length;
      cache.delete(oldest);
    }
    return data;
  }
  return async (req,res) => {
    res.set('Cache-Control','no-store');
    const {file,size} = req.params;
    const width = /^(160|360|640|1200)\.webp$/.exec(size);
    const key = width && displayKey('https://images.motifdress.com/motif/products/'+file,Number(width[1]));
    if (!key || !store.configured) return res.status(404).end();
    try {
      let data = cache.get(key);
      if (data) {
        cache.delete(key);
        cache.set(key,data);
      } else {
        if (!pending.has(key)) {
          if (pending.size >= 8) return res.status(503).end();
          pending.set(key,load(key).finally(()=>pending.delete(key)));
        }
        data = await pending.get(key);
      }
      res.set('Cache-Control','public, max-age=31536000, immutable')
        .set('X-Content-Type-Options','nosniff').type('image/webp').send(data);
    } catch { res.status(502).end(); }
  };
};
