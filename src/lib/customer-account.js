'use strict';
const { randomBytes, randomInt, randomUUID, createHmac, timingSafeEqual } = require('node:crypto');
const { fail } = require('./checkout');
const COOKIE = '__Host-motif_customer';
const normalize = value => String(value || '').trim().replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) - (c >= '۰' ? 0x6f0 : 0x660)));
const digest = (secret, value) => createHmac('sha256', secret).update(value).digest('hex');
function configuration(env = process.env) {
  if (!env.MOTIF_ACCOUNT_SECRET || env.MOTIF_ACCOUNT_SECRET.length < 32) throw fail(503, 'ورود موبایلی هنوز آماده نیست');
  return { secret: env.MOTIF_ACCOUNT_SECRET, origin: env.MOTIF_ACCOUNT_ORIGIN || 'https://motifdress.com' };
}
function sameOrigin(req, config) {
  if (req.get('Origin') !== config.origin) throw fail(403, 'درخواست از مبدأ معتبر نیست');
}
function tokenFrom(req) {
  const cookies = (req.get('Cookie') || '').split(';').map(x => x.trim()).filter(x => x.startsWith(COOKIE + '='));
  if(cookies.length!==1)return null;
  const cookie=cookies[0];
  const token = cookie?.slice(COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}
function createAccounts({ db, provider, secret, now = Date.now }) {
  return {
    async challenge(rawPhone, client) {
      const phone = normalize(rawPhone);
      if (!/^09\d{9}$/.test(phone)) throw fail(400, 'شماره موبایل معتبر وارد کنید');
      const id = randomUUID(), code = String(randomInt(100000, 1000000));
      const clientHash = digest(secret, 'client:' + client);
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(143755320)`;
        const since = new Date(now() - 3600000);
        const latest = await tx.customerChallenge.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
        const [perPhone, perClient, all] = await Promise.all([
          tx.customerChallenge.count({ where: { phone, createdAt: { gte: since } } }),
          tx.customerChallenge.count({ where: { clientHash, createdAt: { gte: since } } }),
          tx.customerChallenge.count({ where: { createdAt: { gte: since } } }),
        ]);
        if (latest && +latest.createdAt > now() - 60000 || perPhone >= 5 || perClient >= 10 || all >= 100) throw fail(429, 'کمی صبر کنید و دوباره کد بخواهید');
        await tx.customerChallenge.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date(now()) } });
        await tx.customerChallenge.create({ data: { id, phone, clientHash, tokenHash: digest(secret, id + ':' + code), expiresAt: new Date(now() + 300000) } });
      });
      try { await provider.send({ receptor: phone, token: code }); }
      catch {
        await db.customerChallenge.updateMany({ where: { id }, data: { consumedAt: new Date(now()) } });
        throw fail(503, 'ارسال کد ممکن نشد؛ کمی بعد دوباره تلاش کنید');
      }
      return { challengeId: id, retryAfter: 60 };
    },
    async verify(id, rawCode) {
      const code = normalize(rawCode);
      if (!/^[a-f0-9-]{36}$/i.test(id || '') || !/^\d{6}$/.test(code)) throw fail(400, 'کد نامعتبر است');
      const where = { id, consumedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date(now()) } };
      const challenge = await db.customerChallenge.findFirst({ where });
      if (!challenge) throw fail(400, 'کد نامعتبر یا منقضی است');
      const match = timingSafeEqual(Buffer.from(challenge.tokenHash, 'hex'), Buffer.from(digest(secret, id + ':' + code), 'hex'));
      const changed = await db.customerChallenge.updateMany({ where: { ...where, expiresAt: { gt: new Date(now()) } }, data: match ? { consumedAt: new Date(now()) } : { attempts: { increment: 1 } } });
      if (!match || changed.count !== 1) throw fail(400, 'کد نامعتبر یا منقضی است');
      const token = randomBytes(32).toString('hex');
      await db.customerSession.create({ data: { tokenHash: digest(secret, 'session:' + token), phone: challenge.phone, expiresAt: new Date(now() + 7 * 86400000) } });
      return { token, phone: challenge.phone, csrf: digest(secret, 'csrf:' + token) };
    },
    async session(req) {
      const token = tokenFrom(req);
      if (!token) return null;
      const session = await db.customerSession.findFirst({ where: { tokenHash: digest(secret, 'session:' + token), expiresAt: { gt: new Date(now()) } } });
      return session ? { phone: session.phone, csrf: digest(secret, 'csrf:' + token) } : null;
    },
  };
}
async function requireCustomer(req, db, env = process.env) {
  const config = configuration(env);
  const accounts = createAccounts({ db, secret: config.secret });
  const session = await accounts.session(req);
  if (!session) throw fail(401, 'برای ادامه، شماره موبایل خود را تأیید کنید');
  if (!['GET', 'HEAD'].includes(req.method)) {
    sameOrigin(req, config);
    if (req.get('X-Customer-CSRF') !== session.csrf) throw fail(403, 'نشست را دوباره بارگذاری کنید');
  }
  return session;
}
module.exports = { COOKIE, normalize, digest, configuration, sameOrigin, tokenFrom, createAccounts, requireCustomer };
