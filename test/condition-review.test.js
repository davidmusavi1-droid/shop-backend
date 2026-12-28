const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {conditionReview,conditionStatement} = require('../public/catalog');
const {checkoutInput,reserve} = require('../src/lib/checkout');

test('only B/C require review, variant grade wins',()=>{
  for(const grade of ['A','A_PLUS','N',null])
    assert.equal(conditionReview({qualityGrade:grade},{id:'v'},1),null);
  assert.equal(conditionReview({qualityGrade:'C'},{itemGrade:'A'},1),null);
  assert.equal(conditionReview({qualityGrade:'C'},{itemGrade:'B'},1).grade,'B');
});

test('reservation requires the current B/C items and records the reviewed condition in the invoice',async t=>{
  for(const key of ['MOTIF_DESTINATION_SHIPPING','MOTIF_POSTPAID_SHIPPING','MOTIF_CHECKOUT_LIMITS','MOTIF_COMMERCE_V2','NODE_ENV']){
    const old=process.env[key];
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
    process.env[key]=key==='NODE_ENV'?'test':String(key==='MOTIF_COMMERCE_V2');
  }
  const variants=['A','B','C'].map((grade,i)=>({
    id:'v'+i, productId:'p'+i, priceDelta:0, size:'L', color:'blue',sku:'sku'+i,
    itemGrade:i===2?null:grade,itemDefect:i===1?'stain':null,
    product:{title:'coat',basePrice:100,qualityGrade:grade,defect:i===2?'tear':null}
  }));
  const items=variants.map(v=>({variantId:v.id,quantity:1})).reverse();
  const customer={phone:'09120000000',fullName:'Test',address:'test',postalCode:'1234567890',province:'x',city:'y'};
  const key=randomUUID();
  const input=conditionAcceptance=>checkoutInput({items,customer,conditionAcceptance},key);
  const acceptance={accepted:true,statement:conditionStatement,items:variants.map(v=>conditionReview(v.product,v,1)).filter(Boolean)};
  let invoice;
  const tx={
    variant:{findUnique:({where})=>variants.find(v=>v.id===where.id),updateMany:()=>({count:1})},
    checkoutReservation:{findUnique:()=>null,update:()=>({requestHash:input(acceptance).requestHash,orderId:'order'})},
    customer:{upsert:()=>({id:'c'})},order:{create:()=>({id:'order'}),update:()=>({totalPrice:300})},
    shippingSettings:{findUnique:()=>({fee:0})},orderInvoice:{create:({data})=>{invoice=data.snapshot;}}
  };
  const db={$transaction:cb=>cb(tx)};
  for(const invalid of [undefined,{...acceptance,accepted:false},{...acceptance,items:acceptance.items.slice(1)},
    {...acceptance,items:acceptance.items.map(i=>({...i,defects:[]}))}]){
    await assert.rejects(reserve(db,input(invalid)),{statusCode:409,conditionChanged:true});
    assert.equal(invoice,undefined);
  }
  assert.notEqual(input(acceptance).requestHash,input().requestHash);
  await reserve(db,input(acceptance));
  const {acceptedAt,...saved}=invoice.conditionAcceptance;
  assert.ok(Number.isFinite(Date.parse(acceptedAt)));
  assert.deepEqual(saved,acceptance);
  assert.deepEqual(invoice.items.map(i=>i.variantId),['v0','v1','v2']);
  variants[1].itemGrade='C';
  await assert.rejects(reserve(db,input(acceptance)),{conditionChanged:true});
});

const {render,view}=require('../src/lib/invoice');
test('invoice shows recorded acceptance only for matching items, including previous checkout snapshots',async()=>{
  const items=['a','b','c'].map((variantId,n)=>({variantId,title:'item '+n,quantity:1,unitPrice:100+n}));
  const conditionAcceptance={accepted:true,acceptedAt:'2026-12-28T07:00:00Z',statement:conditionStatement,items:[
    {variantId:'c',grade:'C',quantity:1,defects:['<tear>']},
    {variantId:'b',grade:'B',quantity:1,defects:['stain']}
  ]};
  const snapshot={items,conditionAcceptance,recipient:{},shipping:{fee:0},goodsTotal:303,totalPrice:303};
  const order={id:'x',createdAt:new Date(),items:[...items].reverse(),invoice:{snapshot}};
  const db={order:{findFirst:async()=>order}};
  for(const phone of [undefined,'09120000000']){
    const html=render(await view(db,'x',phone));
    const groups=html.match(/<tbody>.*?<\/tbody>/gs);
    assert.doesNotMatch(groups[0],/condition-note/);
    assert.match(groups[1],/B<\/bdi>.*پذیرفته.*stain/s);
    assert.match(groups[2],/C<\/bdi>.*پذیرفته.*&lt;tear&gt;/s);
    assert.equal(html.split(conditionStatement).length,3);
    assert.match(html,/زمان تأیید به وقت تهران/);
    snapshot.items=items.map(({variantId,...rest})=>rest);
  }
  order.items[0].quantity=2;
  assert.doesNotMatch(render(await view(db,'x')),/condition-note/);
  for(const acceptance of [undefined,{...conditionAcceptance,accepted:false},{...conditionAcceptance,acceptedAt:null}]){
    assert.doesNotMatch(render({...snapshot,items,conditionAcceptance:acceptance}),/condition-note/);
  }
});
