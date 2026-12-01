const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {guard,storage}=require('../scripts/tabler-local-server.cjs');
test('local preview rejects production endpoints, credentials and origins',()=>{
 const safe={NODE_ENV:'test',DATABASE_URL:'postgresql://motif_smart_test:test@127.0.0.1:59473/motif_smart_test',ADMIN_ORIGIN:'https://127.0.0.1:4188'};
 assert.doesNotThrow(()=>guard(safe));
 for(const env of [{...safe,NODE_ENV:'production'},{...safe,DATABASE_URL:safe.DATABASE_URL.replace('127.0.0.1','motif-db')},{...safe,LIARA_KEY:'forbidden'},{...safe,ADMIN_ORIGIN:'https://motifdress.com'}])assert.throws(()=>guard(env));
});
test('local image storage serves only its own keys and enforces size',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tabler-image-test-'));
 try{
  const store=storage(dir,'https://127.0.0.1:4188');
  const result=await store.upload(Buffer.from('fixture'),{format:'png'});
  assert.deepEqual(await store.read(result.url),Buffer.from('fixture'));
  assert.equal(store.canRead('https://motifdress.com/image.png'),false);
  assert.equal(store.canRead('https://127.0.0.1:4188/local-images/../secret.png'),false);
  await assert.rejects(store.read(result.url,1));
  await assert.rejects(store.upload(Buffer.from('x'),{format:'html'}));
  const express=require('express'),sharp=require('sharp');
  const app=express();
  app.use('/api/uploads',require('../src/routes/uploads').createRouter({provider:store,authorize:(req,res,next)=>next()}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  try{
   const bytes=await sharp({create:{width:10,height:10,channels:3,background:'blue'}}).png().toBuffer();
   const form=new FormData();form.append('image',new Blob([bytes],{type:'image/png'}),'synthetic.png');
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/uploads/images',{method:'POST',body:form});
   assert.equal(response.status,201);
   const photo=await response.json();
   assert.equal(photo.width,10);
   assert.deepEqual(await store.read(photo.url),bytes);
  }finally{await new Promise(r=>server.close(r))}
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});
