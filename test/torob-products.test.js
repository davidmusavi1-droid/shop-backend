'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {authenticated,query,feed,format,install}=require('../src/lib/torob-products');
const {configured,enqueue,notify,advance,deliver}=require('../src/lib/torob-webhook');
const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
function headers(payload={},alg='EdDSA'){
  const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const body=encode({alg,v:1})+'.'+encode({aud:'motifdress.com',exp:110,nbf:90,...payload});
  return {host:'motifdress.com','x-torob-token-version':'1',
    'x-torob-token':body+'.'+crypto.sign(null,Buffer.from(body),privateKey).toString('base64url')};
}
test('Torob JWT verifies signature, version, audience and validity window',()=>{
  const valid=headers();
  assert.ok(authenticated(valid,publicKey,100));
  for(const h of [headers({aud:'other.example'}),headers({exp:100}),headers({nbf:101}),
    headers({exp:undefined}),headers({},'none'),{...valid,host:'other.example'},
    {...valid,'x-torob-token-version':'2'},{...valid,'x-torob-token':'a.b.c'},{}])
    assert.equal(authenticated(h,publicKey,100),false);
  assert.equal(authenticated(valid,undefined,100),false);
});
test('unsigned requests cannot reach the catalog',async()=>{
  let handler;
  install({post:(path,h)=>{assert.equal(path,'/torob_api/v3/products');handler=h;}},{});
  let code;
  await handler({headers:{}},{set(){},status(s){code=s;return this;},json(){}});
  assert.equal(code,401);
});
test('strict request modes, canonical and foreign URLs',()=>{
  for(const body of [null,{},[],{page:1},{sort:'date_added_desc'},{page:0,sort:'date_added_desc'},
    {page_urls:[]},{page_urls:['not-a-url']},{page_uniques:[1]},
    {sort:'product_id_desc',page:1},{sort:'product_id_desc',limit:1},{sort:'product_id_desc',cursor:null}])
    assert.throws(()=>query(body));
  assert.deepEqual(query({page_urls:['https://motifdress.com/products/abc/?ref=torob','https://other.example/products/b']}),{id:{in:['abc']}});
  assert.deepEqual(query({page_uniques:['v1']}),{id:{in:['v1']}});
});
const p={id:'p',title:'بادگیر',basePrice:2150000,qualityGrade:'A_PLUS',createdAt:new Date(),updatedAt:new Date(),
  images:['https://img.example/main.jpg','/local'],brand:'test'};
const v={id:'a',priceDelta:100000,stock:1,size:'L',itemImages:['https://img.example/back.jpg'],product:p};
test('shared URL uses parent identity and cheapest purchasable size',()=>{
  const sold={...v,id:'b',stock:0,itemGrade:'B',priceDelta:-100};
  const a=format({...p,variants:[sold,{...v,priceDelta:200000},v]},true);
  const b=format({...p,variants:[sold]},false);
  assert.equal(a.page_unique,p.id);
  assert.equal(a.current_price,2250000);
  assert.equal(a.page_url,'https://motifdress.com/products/p');
  assert.equal(a.page_url,b.page_url);
  assert.equal(a.page_unique,b.page_unique);
  assert.equal(b.availability,false);
  assert.equal(b.current_price,0);
  assert.equal(b.spec['گرید'],'B');
  assert.deepEqual(a.image_links,[p.images[0],v.itemImages[0]]);
  assert.deepEqual(a.installment_providers,['torobpay']);
  assert.equal(b.installment_providers,undefined);
  assert.equal(format({...p,variants:[{...v,priceDelta:-2150000}]}).availability,false);
});
test('condition matches the recorded grade in feed and structured data',()=>{
  const catalog=require('../public/catalog');
  for(const [grade,label,condition] of [['N','نو','NewCondition'],['A_PLUS','در حد نو','UsedCondition'],
    ['A','کارکرده','UsedCondition'],['B','کارکرده','UsedCondition'],['C','کارکرده','UsedCondition'],[null,undefined,undefined]]){
    const product={...p,qualityGrade:grade,variants:[v]};
    assert.equal(format(product).spec['وضعیت کارکرد'],label);
    const offer=catalog.productData(product,'https://motifdress.com').offers[0];
    assert.equal(offer.itemCondition,condition?'https://schema.org/'+condition:undefined);
  }
  const override={...p,qualityGrade:'N',variants:[{...v,itemGrade:'B'}]};
  assert.equal(format(override).spec['وضعیت کارکرد'],'کارکرده');
  assert.equal(catalog.productData(override,'https://motifdress.com').offers[0].itemCondition,'https://schema.org/UsedCondition');
});
test('paginated list, cursor and hidden product response',async()=>{
  let options;
  const db={$transaction:fn=>fn({product:{
    findMany:async o=>{options=o;return Array.from({length:o.take||0},(_,i)=>({...p,variants:[v],id:String(200-i)}));},
    count:async()=>251
  }})};
  const page=await feed(db,{page:2,sort:'date_updated_desc'});
  assert.equal(options.where.isActive,true);
  assert.equal(options.skip,100);
  assert.equal(page.max_pages,3);
  assert.equal(page.products.length,100);
  const c=await feed(db,{sort:'product_id_desc'});
  assert.equal(c.next_cursor,'101');
  assert.equal(c.products.length,100);
  assert.deepEqual(query({sort:'product_id_desc',cursor:c.next_cursor}),{id:{lt:'101'}});
  const empty=await feed(db,{page_uniques:['gone']});
  assert.deepEqual(empty.products,[]);
  assert.equal(empty.max_pages,1);
});
const env={NODE_ENV:'production',MOTIF_ACCOUNT_ORIGIN:'https://motifdress.com',
  TOROB_PRODUCT_WEBHOOK_TOKEN:'fake',MOTIF_TOROB_WEBHOOK_ENABLED:'true'};
test('webhook requires distinct credentials and production opt-in',()=>{
  assert.equal(configured(env),true);
  for(const e of [{...env,MOTIF_STAGING_PRIVATE:'true'},{...env,TOROB_PRODUCT_WEBHOOK_TOKEN:undefined},
    {...env,NODE_ENV:'test'},{...env,MOTIF_TOROB_WEBHOOK_ENABLED:'false'}])assert.deepEqual(enqueue(e),{});
});
test('webhook sends only public references, tracks acceptance and backoff',async()=>{
  const rows=[{id:'a',productId:'p',price:1000,sku:'internal'}];
  const status=await notify(rows,'fake',async(url,o)=>{
    assert.equal(url,'https://api.torob.com/update/webhook/v1/');
    assert.equal(o.headers.Authorization,'Bearer fake');
    assert.equal(o.redirect,'error');
    assert.deepEqual(JSON.parse(o.body),{items:[{page_unique:'p',page_url:'https://motifdress.com/products/p'}]});
    return {status:200,json:async()=>({message:'success'})};
  });
  assert.equal(status,200);
  assert.equal(await notify(rows,'fake',async()=>{throw Error();}),503);
  assert.equal(await notify(Array(101).fill(rows[0]),'fake',()=>{}),400);
  const start=enqueue(env).torob;
  const partial=advance(start,101,200,0);
  assert.equal(partial.offset,100);
  assert.equal(partial.state,'pending');
  assert.equal(advance(partial,101,200,0).state,'accepted');
  assert.equal(advance(start,1,401,0).state,'failed');
  assert.equal(advance(start,1,429,0).next,60000);
});
const url=process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
const isolated=url && ['127.0.0.1','localhost'].includes(url.hostname) && url.pathname==='/motif_test' && process.env.GITHUB_ACTIONS==='true';
test('isolated PostgreSQL feed and durable webhook with fake transport',{skip:!isolated},async()=>{
  const db=new (require('@prisma/client').PrismaClient)();
  const id=crypto.randomUUID();
  try{
    await db.$transaction(async tx=>{
      await require('../src/lib/prepare-products').prepare(tx);
      const product=await tx.product.create({data:{title:'test',basePrice:1000,images:p.images.slice(0,1),
        customerNeeds:[],styles:[],productType:'test',mainCategories:['test'],
        variants:{create:[{size:'L',color:'blue',sku:id,stock:1,priceDelta:10}]}},include:{variants:true}});
      const local={$transaction:f=>f(tx)};
      const item=product.variants[0];
      const result=await feed(local,{page_uniques:[product.id]});
      assert.equal(result.products[0].page_unique,product.id);
      assert.equal(result.products[0].current_price,1010);
      await feed(local,{page:1,sort:'date_added_desc'});
      await tx.product.update({where:{id:product.id},data:{isActive:false}});
      assert.equal((await feed(local,{page_uniques:[product.id]})).total,0);
      await tx.variant.delete({where:{id:item.id}});
      await tx.product.delete({where:{id:product.id}});
    });
    await db.priceBatch.create({data:{id,actor:'fixture',payload:{...enqueue(env),rows:[{id,productId:id},{id:"another",productId:id}]}}});
    let sent=0;
    const fake=async(url,o)=>{sent+=JSON.parse(o.body).items.length;return {status:200,json:async()=>({message:'success'})};};
    await Promise.all([deliver(db,env,fake),deliver(db,env,fake)]);
    assert.equal(sent,1);
    assert.equal((await db.priceBatch.findUnique({where:{id}})).payload.torob.state,'accepted');
  }finally{await db.priceBatch.deleteMany({where:{id}});await db.$disconnect();}
});
