'use strict';
const { Resolver } = require('node:dns').promises;
const { isIP, BlockList } = require('node:net');
const { performance } = require('node:perf_hooks');

const internal = new BlockList();
for (const [network, bits] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16],['127.0.0.0',8]]) {
  internal.addSubnet(network, bits);
}
internal.addSubnet('fc00::', 7, 'ipv6');
internal.addAddress('::1', 'ipv6');
function ip(value) {
  const v = (value || '').trim().toLowerCase();
  if (v.includes('%') || !isIP(v)) return '';
  if (isIP(v) === 4) return v;
  const normalized = new URL('http://[' + v + ']').hostname.slice(1,-1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(normalized);
  return mapped ? mapped.slice(1).flatMap(x => [parseInt(x,16) >> 8,parseInt(x,16) & 255]).join('.') : normalized;
}
const privateIP = addr => internal.check(addr, isIP(addr) === 6 ? 'ipv6' : 'ipv4');

function candidate(req) {
  const peer = ip(req.socket.remoteAddress);
  if (!peer || !privateIP(peer)) return [peer,'socket'];
  // Never pick a caller-supplied leftmost address. A forwarded match is
  // separate evidence until the ingress header policy is independently known.
  const forwarded = req.headers['x-forwarded-for'];
  const addr = ip(forwarded ? forwarded.split(',').pop() : req.headers['x-real-ip']);
  return [addr && !privateIP(addr) ? addr : '', forwarded ? 'xff_last' : 'real_ip'];
}

function publicPath(raw) {
  const [path, query] = raw.split('?',2);
  if (/^\/(?:robots\.txt|sitemap\.xml|shipping-guide|payment-guide|tracking-guide|contact)?$/.test(path)) return path;
  if (/^\/products\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/?$/i.test(path)) return path;
  if (path !== '/collection' && path !== '/collection/') return '';
  const params = new URLSearchParams(query);
  const type = params.get('type');
  if (['نیم زیپ','کاپشن','بادگیر','بادگیر سبک شمعی','سویشرت','شلوار'].includes(type)) {
    return path + '?type=' + encodeURIComponent(type);
  }
  return params.get('halfzip') === '1' ? path + '?halfzip=1' : path;
}

function verifier(dns) {
  const cache = new Map();
  let active = 0;
  async function check(addr) {
    const names = await dns.reverse(addr);
    for (const raw of names.slice(0,3)) {
      const host = raw.toLowerCase().replace(/\.$/,'');
      if (!/^(?:crawl-[a-z0-9-]+|geo-crawl-[a-z0-9-]+\.geo)\.googlebot\.com$/.test(host)) continue;
      const records = isIP(addr) === 6 ? await dns.resolve6(host) : await dns.resolve4(host);
      if (records.some(v => ip(v) === addr)) return 'match';
    }
    return 'mismatch';
  }
  return async addr => {
    if (!addr) return 'unavailable';
    const old = cache.get(addr);
    if (old && old.until > Date.now()) return old.pending;
    if (active >= 8) return 'busy';
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    active++;
    const pending = check(addr).catch(() => 'dns_error').finally(() => {active--;});
    cache.set(addr, {pending,until:Date.now()+300000});
    return pending;
  };
}

module.exports = function crawlerLog({
  dns = new Resolver({timeout:1500,tries:1}),
  write = line => console.log(line)
} = {}) {
  const verify = verifier(dns);
  let windowStart = performance.now(), count = 0;
  return function observe(req,res,next) {
    const ua = req.headers['user-agent'] || '';
    const match = /\b(Google-InspectionTool|Googlebot-Image|Googlebot-Video|Googlebot-News|Googlebot)(?![\w-])/i.exec(ua);
    if (!match || !['GET','HEAD'].includes(req.method)) return next();
    const path = publicPath(req.originalUrl);
    if (!path) return next();
    const start = performance.now();
    if (start - windowStart >= 60000) {windowStart = start; count = 0;}
    if (++count > 300) {
      if (count === 301) write('{"event":"motif_crawler_limit","windowSeconds":60}');
      return next();
    }
    const [addr,source] = candidate(req);
    const at = new Date().toISOString();
    const agent = match[1].toLowerCase();
    const method = req.method;
    const mobile = /Mobile/i.test(ua);
    function done() {
      res.off('finish',done);
      res.off('close',done);
      const event = {event:'motif_crawler',at,agent,mobile,path,method,
        status:res.headersSent ? res.statusCode : null,complete:res.writableFinished,
        ms:Math.round(performance.now()-start),source};
      // Never block a response, persist an IP, or change crawler behavior.
      verify(addr).then(result => write(JSON.stringify({...event,dns:result,
        identity:result !== 'match' ? 'unverified' : source === 'socket' ? 'verified' : 'forwarded_match'
      }))).catch(()=>{});
    }
    res.once('finish',done);
    res.once('close',done);
    next();
  };
};
