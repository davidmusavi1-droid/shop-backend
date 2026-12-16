'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const {ensure,ready,warm} = require('../src/lib/display-images');
const {displayKey,displaySources} = require('../public/catalog');
const url = 'https://images.motifdress.com/motif/products/12345678-1234-1234-1234-123456789abc.png';
test('only owned immutable product keys have responsive sources',()=>{
  assert.equal(displaySources('https://example.test/p.png','card'),null);
  assert.equal(displaySources(url+'?x=1','card'),null);
  assert.equal(displayKey(url,700),null);
  assert.match(displaySources(url,'card').srcset,/360.webp 360w, .*640.webp 640w/);
  assert.match(displaySources(url,'detail').srcset,/1200.webp 1200w/);
  assert.match(displaySources(url,'thumb').srcset,/160.webp 160w/);
  assert.equal(displaySources(url,'original'),null);
});
test('backfill preserves originals, deduplicates jobs and resumes safely',async()=>{
  const source = await sharp({create:{width:400,height:800,channels:3,background:'white'}}).png().toBuffer();
  const original = Buffer.from(source), writes=[];
  let reads=0, fail=true;
  const provider={configured:true,canRead:u=>u===url,
    displayExists:async k=>writes.includes(k),
    async read(){reads++;return source;},
    async writeDisplay(k,bytes){
      if(fail&&k.endsWith('/360.webp'))throw Error('simulated');
      assert.ok(k.startsWith('motif/products/display/v2/'));
      const m=await sharp(bytes).metadata();
      assert.equal(m.format,'webp');assert.equal(m.height,m.width*2);assert.ok(m.width<=400);
      writes.push(k);
    }};
  await assert.rejects(ensure(provider,url));
  assert.equal(ready.has(url),false);
  assert.ok(!writes.includes(displayKey(url,160)));
  fail=false;
  await Promise.all([ensure(provider,url),ensure(provider,url)]);
  assert.equal(reads,2);
  assert.equal(writes.at(-1),displayKey(url,160));
  assert.equal(new Set(writes).size,4);
  assert.deepEqual(source,original);
  ready.clear();
  await warm(provider,{product:{findMany:async()=>[{images:[url],variants:[]}]}},
    {published:async()=>({slides:[],covers:[]})});
  assert.equal(reads,2);
  assert.ok(ready.has(url));
  ready.clear();
});
test('an unreadable bucket listing does not require new privileges to read a public product',async t=>{
  const bytes=await sharp({create:{width:20,height:20,channels:3,background:'white'}}).png().toBuffer();
  const fetchStub=t.mock.method(global,'fetch',async (target,options)=>{
    assert.equal(target,url);
    assert.equal(options.redirect,'error');
    return new Response(bytes);
  });
  const provider={canRead:u=>u===url,displayExists:async()=>false,
    read:async()=>{throw Object.assign(Error(),{$metadata:{httpStatusCode:403}});},
    writeDisplay:async key=>assert.ok(key.startsWith('motif/products/display/v2/'))};
  await ensure(provider,url);
  assert.equal(fetchStub.mock.callCount(),1);
  assert.ok(ready.has(url));
  ready.clear();
});
