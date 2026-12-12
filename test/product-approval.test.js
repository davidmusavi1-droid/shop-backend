'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const approval=require('../src/lib/product-approval');
const product={id:'p',productCode:'MOTIF-901',title:'Synthetic jacket',brand:'MOTIF',productType:'Jacket',
  mainFabric:'Cotton',qualityGrade:'A',basePrice:100000,images:['https://img.test/one'],isActive:false,
  updatedAt:new Date('2026-12-04T00:00:00Z'),variants:[{id:'v',sku:'qa-901',size:'L',color:'Black',stock:1,
    chestWidthCm:58,lengthCm:70,sleeveFromNeckCm:75}]};
function fixture(){
  let dossier=null,record=null,writes=0;
  const db={
    $queryRaw:async()=>[],smartCode:{findMany:async()=>[]},
    smartDossier:{findUnique:async()=>dossier,
      create:async({data})=>(dossier={id:'d',version:0,phase:'draft',approvedVersion:null,...data}),
      updateMany:async({data,where})=>{assert.equal(where.version,dossier.version);Object.assign(dossier,data);return{count:1};}},
    smartApproval:{findUnique:async()=>record,create:async({data})=>{record=data;writes++;}},
    smartEvent:{create:async({data})=>{assert.equal(data.action,'approved');assert.match(data.actor,/^[a-f0-9]{16}$/)}},
  };
  return{db,get dossier(){return dossier},get record(){return record},get writes(){return writes}};
}
test('final approval uses stored form and images, is repeatable and does not publish',async()=>{
  const f=fixture();
  await approval.approve(f.db,product,product.updatedAt.toISOString());
  assert.equal(product.isActive,false);
  assert.equal(f.dossier.productId,product.id);
  assert.equal(f.dossier.phase,'approved');
  assert.equal(await approval.approved(f.db,product),true);
  assert.deepEqual(f.record.snapshot.productSnapshot.images,product.images);
  await approval.approve(f.db,product,product.updatedAt.toISOString());
  assert.equal(f.writes,1);
  assert.equal(await approval.approved(f.db,{...product,isActive:true,updatedAt:new Date()}),true);
});
test('effective form and variant changes invalidate approval; legacy approval cannot authorize publication',async()=>{
  const f=fixture();await approval.approve(f.db,product,product.updatedAt.toISOString());
  for(const delta of [{title:'Changed'},{basePrice:200000},{images:['https://img.test/two']},
    {identityHistory:'Changed research'},{variants:[{...product.variants[0],stock:2}]},
    {variants:[{...product.variants[0],sleeveFromNeckCm:76}]}]) {
    assert.equal(await approval.approved(f.db,{...product,...delta}),false,JSON.stringify(delta));
  }
  f.record.snapshot={code:product.productCode};
  assert.equal(await approval.approved(f.db,product),false);
});
test('stale, incomplete, archived and code-collision approvals fail safely',async()=>{
  const f=fixture();
  await assert.rejects(approval.approve(f.db,product,'old'),{statusCode:409});
  await assert.rejects(approval.approve(f.db,{...product,images:[]},product.updatedAt.toISOString()),{statusCode:422});
  assert.equal(f.writes,0);
  await approval.approve(f.db,product,product.updatedAt.toISOString());
  f.dossier.archivedAt=new Date();
  assert.equal(await approval.approved(f.db,product),false);
  await assert.rejects(approval.approve(f.db,product,product.updatedAt.toISOString()),{statusCode:409});
  const collision=fixture();collision.db.smartCode.findMany=async()=>[{code:product.productCode,dossierId:'another'}];
  await assert.rejects(approval.approve(collision.db,product,product.updatedAt.toISOString()),{code:'MOTIF_CODE_TAKEN'});
  assert.equal(collision.writes,0);
});
test('approval endpoint remains behind the existing admin middleware and a serializable transaction',async()=>{
  const routes={},admin=()=>{},f=fixture();let isolation;
  const router={};for(const method of ['get','post','patch'])router[method]=(path,...handlers)=>{routes[method+' '+path]=handlers};
  const db={...f.db,product:{findUnique:async()=>product},$transaction:async(fn,options)=>{isolation=options.isolationLevel;return fn(db)}};
  const localRequire=require('node:module').createRequire(require.resolve('../src/routes/products'));
  vm.runInNewContext(fs.readFileSync('src/routes/products.js','utf8'),{module:{exports:{}},require:n=>
    n==='express'?{Router:()=>router}:n.includes('requireAdmin')?admin:n==='../lib/prisma'?db:localRequire(n)});
  const handlers=routes['post /:id/approve'];assert.equal(handlers[0],admin);
  let result,error;
  await handlers[1]({params:{id:'p'},body:{updatedAt:product.updatedAt.toISOString()}},{json:x=>result=x},e=>error=e);
  assert.equal(error,undefined);assert.equal(result.approved,true);assert.equal(isolation,'Serializable');
});
