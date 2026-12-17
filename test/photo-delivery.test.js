const test = require('node:test');
const assert = require('node:assert/strict');
const delivery = require('../src/lib/photo-delivery');
const file = 'a'.repeat(64)+'.png';
async function request(handler, name=file, size='160.webp') {
  const res = {
    code:200, set(k,v){this[k]=v;return this;},
    status(code){this.code=code;return this;}, end(){},
    type(t){this.mime=t;return this;}, send(b){this.body=b;}
  };
  await handler({params:{file:name,size}},res);
  return res;
}
test('only fixed size display files, never originals or external paths',async()=>{
  let calls=0;
  const handler=delivery({configured:true,readDisplay(){calls++;}});
  for(const [name,size] of [[file,'160.png'],[file,'2000.webp'],['../'+file],['https://example.com'],[file+'/']]){
    assert.equal((await request(handler,name,size)).code,404);
  }
  assert.equal(calls,0);
});
test('cache valid WebP only and share pending reads',async()=>{
  const data = await require('sharp')({create:{width:10,height:10,channels:3,background:'red'}}).webp().toBuffer();
  let calls=0;
  const handler=delivery({configured:true,async readDisplay(key){
    assert.equal(key,'motif/products/display/v2/'+file+'/160.webp');
    if(++calls===1) throw Error('timeout');
    if(calls===2) return Buffer.from('not a WebP');
    return data;
  }});
  for(let i=0;i<2;i++){
    const failure=await request(handler);
    assert.equal(failure.code,502);
    assert.equal(failure['Cache-Control'],'no-store');
  }
  const both=await Promise.all([request(handler),request(handler)]);
  for(const res of [...both,await request(handler)]){
    assert.equal(res.mime,'image/webp');
    assert.match(res['Cache-Control'],/immutable/);
    assert.deepEqual(res.body,data);
  }
  assert.equal(calls,3);
});
