'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {compare,shopReader}=require('../src/lib/torob-shop');
const v={id:'a',sku:'A',stock:1,priceDelta:100};
const product={id:'p',title:'coat',basePrice:1100,variants:[v]};
const item={product_id:'a',price:1200,availability:true,statuses:[],page_url:'https://motifdress.com/products/p/?ref=t'};
const state=(patch={},p=product)=>compare([p],[{...item,...patch}]).rows[0].state;
test('compare price and stock, including unambiguous old crawler URLs',()=>{
  assert.equal(state({product_id:'old'}),'same');
  assert.equal(state({price:1100}),'price');
  assert.equal(state({availability:false}),'stock');
  assert.equal(state({page_url:'https://other.example/products/p'}),'missing');
  assert.equal(state({statuses:['deactivated']}),'review');
  assert.equal(state({availability:false,price:0},{...product,variants:[{...v,stock:0}]}),'unavailable');
});
test('multiple sizes require a unique match',()=>{
  const p={...product,variants:[v,{...v,id:'b',priceDelta:200}]};
  assert.deepEqual(compare([p],[{...item,product_id:'p'}]).rows.map(r=>r.state),['same']);
  assert.equal(state({product_id:'old'},p),'ambiguous');
  assert.deepEqual(compare([p],[item,{...item,product_id:'b'}]).rows.map(r=>r.state),['same','price']);
  assert.equal(compare([p],[item,item]).unmatched,2);
});
const env={NODE_ENV:'production',MOTIF_ACCOUNT_ORIGIN:'https://motifdress.com',TOROB_SHOP_TOKEN:'test-only'};
const db={product:{findMany:async()=>[{...product,orderItems:[],updatedAt:new Date()}]}};
const pause=async()=>{};
test('strict destination, pagination, click privacy and concurrent reads',async()=>{
  const replies=[{results:[],next:'https://example.org/other/?cursor=abc'},{results:[item],next:null},
    {count:2,results:[{new_session:true,click_price:800,ip:'private'}]},{count:2,results:[{new_session:false,click_price:0}]}];
  const calls=[];
  const report=shopReader(db,env,async(url,o)=>{
    calls.push([url.origin,url.pathname,url.searchParams.get('cursor'),o.method||'GET',o.redirect]);
    return {ok:true,status:200,json:async()=>replies.shift()};
  },pause);
  const [a,b]=await Promise.all([report(),report()]);
  assert.equal(calls.length,4);
  assert.equal(a,b);
  assert.ok(calls.every(c=>c[0]==='https://api.torob.com'&&c[4]==='error'));
  assert.deepEqual(calls[1].slice(1),['/shop-api/v1/products/','abc','POST','error']);
  assert.equal(calls[2][1],'/shop-api/v1/clicks/');
  assert.equal(a.stats.sessions,1);assert.equal(a.stats.cost,800);
  assert.equal(a.rows[0].state,'same');
  assert.doesNotMatch(JSON.stringify(a),/private|test-only/);
});
test('missing configuration, auth failure and unavailable clicks',async()=>{
  await assert.rejects(shopReader(db,{})(),{priceStatus:503});
  await assert.rejects(shopReader(db,env,async()=>({status:403}),pause)(),{priceStatus:502});
  const result=await shopReader(db,env,async u=>u.pathname.endsWith('/clicks/')?{status:429}:
    {ok:true,json:async()=>({results:[item],next:null})},pause)();
  assert.equal(result.stats,null);assert.equal(result.rows[0].state,'same');
});
