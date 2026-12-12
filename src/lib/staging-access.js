const { createHash, timingSafeEqual } = require('node:crypto');

const stagingHost = 'test.motifdress.com';
const stagingOrigin = 'https://' + stagingHost;
const callbackPath = '/api/payment/verify';
const digest = value => createHash('sha256').update(value).digest();

function createStagingAccess(env) {
  const staging = env.MOTIF_STAGING_PRIVATE === 'true' ||
    env.ADMIN_ORIGIN === stagingOrigin || env.MOTIF_ACCOUNT_ORIGIN === stagingOrigin ||
    env.MOTIF_ZIBAL_MODE === 'staging';
  if (!staging) return null;

  const password = env.MOTIF_STAGING_ACCESS_PASSWORD || '';
  if (env.ADMIN_ORIGIN !== stagingOrigin || env.MOTIF_ACCOUNT_ORIGIN !== stagingOrigin ||
      !/^[!-~]{32,128}$/.test(password) || password === env.ADMIN_TOKEN) {
    throw new Error('Private MOTIF staging requires both staging origins and an independent access password');
  }
  const authorization = digest(Buffer.from('motif-preview:' + password).toString('base64'));

  return (req, res, next) => {
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
      // Apply after route and static asset headers, including public font caching.
      this.setHeader('Cache-Control', 'private, no-store');
      this.setHeader('X-Robots-Tag', 'noindex, nofollow');
      return writeHead.apply(this, args);
    };

    const host = req.get('host');
    if (req.method === 'GET' && (host === stagingHost || host === stagingHost + ':443') &&
        req.originalUrl.split('?', 1)[0] === callbackPath) return next();

    const credentials = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(req.get('authorization') || '');
    if (credentials && timingSafeEqual(digest(credentials[1]), authorization)) return next();
    return res.set('WWW-Authenticate', 'Basic realm="MOTIF Staging", charset="UTF-8"').sendStatus(401);
  };
}

module.exports = { createStagingAccess };
