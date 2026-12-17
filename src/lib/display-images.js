'use strict';
const sharp = require('sharp');
const { displayKey } = require('../../public/catalog');

// Write the smallest file last. Its presence marks a complete immutable set.
const profiles = [[640, 84], [360, 84], [1200, 89], [160, 82]];
const ready = new Set();
let chain = Promise.resolve();
const pending = new Map();

async function encode(bytes, width, quality) {
  return sharp(bytes, {limitInputPixels: 50000000, failOn: 'warning'})
    .rotate().resize({width, height: Math.round(width * 1.25), fit:'inside', withoutEnlargement:true})
    .webp({quality, effort: 3}).toBuffer();
}

async function readPhoto(store,url) {
  try { return await store.read(url,3000000); }
  catch (error) {
    if (!displayKey(url,160) || error.$metadata?.httpStatusCode !== 403) throw error;
    const res = await fetch(url, {redirect:'error',signal:AbortSignal.timeout(12000)});
    if (!res.ok || !res.body) throw error;
    const chunks=[];
    let bytes=0;
    for await (const data of res.body) {
      bytes += data.length;
      if (bytes > 3000000) throw Error('Photo limit exceeded');
      chunks.push(data);
    }
    return Buffer.concat(chunks,bytes);
  }
}
let warnings=0;
function ensure(store, url) {
  if (!store.canRead(url) || !displayKey(url,160) || ready.has(url)) return Promise.resolve();
  if (pending.has(url)) return pending.get(url);
  // One image at a time on the 512 MB instance. Queue URLs, never file buffers.
  let stage = "check";
  const job = chain.then(async () => {
    if (!await store.displayExists(displayKey(url,160))) {
      stage = 'read';
      const input = await readPhoto(store,url);
      for (const [width, quality] of profiles) {
        stage = 'encode';
        const data = await encode(input, width, quality);
        stage = 'write';
        await store.writeDisplay(displayKey(url,width), data);
      }
    }
    ready.add(url);
  }).catch(error=>{
    if (++warnings<=4) console.warn('Photo variant failure',stage,error.name,error.$metadata?.httpStatusCode||0);
    throw error;
  }).finally(() => pending.delete(url));
  pending.set(url, job);
  chain = job.catch(() => {});
  return job;
}

async function warm(store, prisma, site) {
  if (!store.configured) return;
  const settings = await site.published();
  const products = await prisma.product.findMany({where:{isActive:true},orderBy:{createdAt:'desc'},
    select:{images:true,variants:{select:{itemImages:true}}}});
  const covers = require('../../public/site-content').coverImages;
  const groups = products.map(p => [...(p.images||[]), ...p.variants.flatMap(v=>v.itemImages||[])]);
  const urls = new Set([...settings.slides.filter(s=>s.enabled).flatMap(s=>[s.image,s.mobileImage]),
    ...groups.map(g=>g[0]), ...settings.covers.flatMap(c=>covers(c).map(x=>x.image)), ...groups.flat()]);
  const retry = [];
  for (const url of urls) {
    if (!url || !store.canRead(url)) continue;
    try {
      await ensure(store,url);
      if (ready.size===1 || ready.size%25===0) console.log('Photo variant progress',ready.size);
    }
    catch { retry.push(url); }
  }
  let failed = 0;
  for (const url of retry) {
    try { await ensure(store,url); } catch { failed++; }
  }
  console.log('Display images ready:',ready.size,'failed:',failed);
}

module.exports = { ensure, warm, ready, profiles, encode };
