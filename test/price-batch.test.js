'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {calculate,execute,plan,hash}=require('../src/lib/price-batch');
const rule={kind:'percent',amount:1000,direction:-1,step:50000};
const product={id:'p',basePrice:2150000,variants:[
  {id:'a',priceDelta:0},{id:'b',priceDelta:100000}
]};
test('toman math, rounding ties and fractional percentages',()=>{
  assert.equal(calculate(2150000,rule),1950000);
  assert.equal(calculate(2250000,rule),2050000);
  assert.equal(calculate(20000,{...rule,step:1,amount:125}),19750);
  assert.equal(calculate(20000,{...rule,step:1,amount:125,kind:'fixed',direction:1}),20125);
});
test('reject invalid prices, reverse rounding and duplicate selections',()=>{
  for(const change of [{amount:0},{amount:10000},{direction:0},{step:0},{amount:'5'},{kind:'x'}])
    assert.throws(()=>calculate(2150000,{...rule,...change}));
  assert.throws(()=>calculate(2147483647,{...rule,direction:1,step:1}));
  assert.throws(()=>calculate(249000,{...rule,amount:1}));
  assert.throws(()=>plan([product],['a','a'],rule));
  assert.throws(()=>plan([product],['missing'],rule));
});
test('one SKU changes, sibling keeps actual price, undo restores exact representation',()=>{
  const {rows,targets}=plan([product],['a'],rule);
  assert.equal(rows.length,1);
  const [t]=targets;
  assert.equal(t.basePrice+t.variants[1].priceDelta,2250000);
  const current={...product,basePrice:t.basePrice,variants:t.variants};
  t.version=hash(current);
  const undo=plan([current],['a'],{undoOf:'test'},targets).targets[0];
  assert.equal(undo.basePrice,product.basePrice);
  assert.deepEqual(undo.variants,product.variants);
  assert.throws(()=>plan([{...current,updatedAt:'later'}],['a'],{},targets));
});
test('pending order blocks the entire batch',()=>{
  assert.throws(()=>plan([{...product,locked:true}],['a'],rule),{priceStatus:409});
});
test('preview is read only, changed stock fails, replay cannot apply twice',async()=>{
  let stock=1,writes=0,saved;
  const tx={siteContent:{findUnique:async()=>null,upsert:async()=>{}},
    product:{findMany:async()=>[{...product,updatedAt:new Date(0),orderItems:[],variants:product.variants.map(v=>({...v,stock}))}],
      updateMany:async()=>{writes++;return {count:1};}},
    variant:{update:async()=>{}},smartDossier:{updateMany:async()=>{}},
    priceBatch:{findUnique:async()=>saved,create:async({data})=>{saved=data;}}
  };
  const body={id:randomUUID(),rule,ids:['a']};
  body.token=(await execute(tx,body,'tester')).token;
  assert.equal(writes,0);
  stock=0;
  await assert.rejects(execute(tx,body,'tester'),{priceStatus:409});
  assert.equal(writes,0);
  stock=1;
  await execute(tx,body,'tester');
  await execute(tx,body,'tester');
  assert.equal(writes,1);
});
const url=process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
const isolated=url && ['127.0.0.1','localhost'].includes(url.hostname) && url.pathname==='/motif_test' && process.env.GITHUB_ACTIONS==='true';
test('PostgreSQL apply, replay and undo inside rolled back fixture',{skip:!isolated},async()=>{
  const db=new (require('@prisma/client').PrismaClient)();
  const rollback=new Error('rollback test');
  try {
    await assert.rejects(db.$transaction(async tx=>{
      await require('../src/lib/prepare-products').prepare(tx);
      const p=await tx.product.create({data:{
        title:'price test',basePrice:2150000,images:[],customerNeeds:[],styles:[],
        productType:'test',mainCategories:['test'],variants:{create:[
          {sku:randomUUID(),size:'S',color:'test',stock:1},
          {sku:randomUUID(),size:'L',color:'test',stock:1,priceDelta:100000}
        ]}
      },include:{variants:true}});
      const v=p.variants.find(x=>x.size==='S');
      const body={id:randomUUID(),rule:{...rule,showDiscount:true},ids:[v.id]};
      const call=input=>execute(tx,input,'tester');
      body.token=(await call(body)).token;
      await call(body);await call(body);
      const read=async()=> (await tx.product.findUnique({where:{id:p.id}})).basePrice;
      assert.equal(await read(),1950000);
      const decorated=async()=> (await require('../src/lib/discounts').attach(tx,[await tx.product.findUnique({where:{id:p.id},include:{variants:true}})]))[0].variants.find(x=>x.id===v.id);
      assert.equal((await decorated()).beforeDiscount,2150000);
      const undo={id:randomUUID(),undoOf:body.id};
      undo.token=(await call(undo)).token;
      await call(undo);
      assert.equal(await read(),2150000);
      assert.equal((await decorated()).beforeDiscount,undefined);
      await assert.rejects(call({...undo,id:randomUUID()}),{priceStatus:409});
      throw rollback;
    },{isolationLevel:'Serializable',timeout:15000}),e=>e===rollback);
  } finally { await db.$disconnect(); }
});

test('labels reflect rounded prices, active stock, toggle and undo',async()=>{
  const {discountRate,discountLabel}=require('../public/catalog');
  const {record,attach,toggle}=require('../src/lib/discounts');
  let saved;
  const tx={siteContent:{findUnique:async()=>structuredClone(saved),upsert:async({create})=>{saved=structuredClone(create);}}};
  const row={id:'a',price:2150000,next:1950000};
  assert.equal(discountRate(row.price,row.next),9.3);
  assert.equal(discountRate(row.next,row.price),0);
  const read=async(basePrice=row.next,stock=1)=>(await attach(tx,[{basePrice,variants:[{id:'a',stock,priceDelta:0}]}]))[0];
  const label=p=>discountLabel(p,p.variants);
  await record(tx,[row],false);
  assert.equal(label(await read()),'');
  await toggle(tx,{...row,visible:true});
  const p=await read();
  const badge=item=>require('../public/catalog').discountBadge(item,item.variants);
  assert.equal(badge(p).text,'9.3%');
  assert.match(badge(p).classes,/badge-red/);
  await toggle(tx,{...row,visible:true,style:'green'});
  assert.match(badge(await read()).classes,/badge-green/);
  await assert.rejects(toggle(tx,{...row,visible:true,style:'other'}),{priceStatus:400});
  assert.equal(label(p),'۹٫۳٪ تخفیف');
  p.variants.push({stock:1,priceDelta:100});
  assert.equal(label(p),'تا ۹٫۳٪ تخفیف');
  assert.equal(label(await read(1800000)),'');
  assert.equal(label(await read(row.next,0)),'');
  const increase={id:'a',price:row.next,next:2000000};
  await record(tx,[increase],false);
  assert.equal(label(await read()),'');
  await record(tx,[{id:'a',price:2000000,next:row.next}],false,[increase]);
  assert.equal(label(await read()),'۹٫۳٪ تخفیف');
  assert.match(badge(await read()).classes,/badge-green/);
  await toggle(tx,{...row,visible:false});
  assert.equal(label(await read()),'');
});
