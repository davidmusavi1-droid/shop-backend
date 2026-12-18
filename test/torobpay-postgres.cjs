'use strict';
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const test=require('node:test');
assert.match(process.env.DATABASE_URL||'',/^postgresql:\/\/[^/]*@127\.0\.0\.1:\d+\/motif_torob_test$/);
process.env.NODE_ENV='test';
process.env.MOTIF_COMMERCE_V2='true';
const db=require('../src/lib/prisma');
const {reserve,releaseExpired}=require('../src/lib/checkout');
const {service}=require('../src/lib/torob-payment');
const {gateway,redirectUrl}=require('../src/lib/torob-client');
const env={TOROBPAY_CLIENT_ID:'test',TOROBPAY_SECRET:'test',TOROBPAY_USERNAME:'test',
  TOROBPAY_PASSWORD:'test',TOROBPAY_TOKEN_KEY:randomBytes(32).toString('hex'),MOTIF_ACCOUNT_ORIGIN:'https://example.test'};
const customer={phone:'09000000000',fullName:'Test buyer',address:'Test address',city:'Karaj',province:'Alborz',postalCode:'1111111111'};
test.before(()=>db.shippingSettings.upsert({where:{id:'default'},create:{id:'default',fee:100},update:{fee:100}}));
test.after(()=>db.$disconnect());
async function fixture(units=1){
  const v=await db.variant.create({data:{sku:randomUUID(),size:'M',color:'blue',stock:units,itemImages:[],
    product:{create:{title:'Test',basePrice:10000,images:[],styles:[],customerNeeds:[]}}}});
  const key=randomUUID();
  const input={requestKey:key,requestHash:key,customer,accountPhone:customer.phone,items:[{variantId:v.id,quantity:units}]};
  const {orderNumber:id}=await reserve(db,input);
  const x={id,key,input,ops:[],status:'PENDING',amount:100000*units+1000,
    stock:async()=>(await db.variant.findUnique({where:{id:v.id}})).stock};
  const g=gateway(env,async(url,options)=>{
    const op=url.split('?')[0].split('/').pop();
    const body=options.body && JSON.parse(options.body);
    const ok=response=>Response.json({successful:true,response});
    if(url.endsWith('/oauth/token'))return Response.json({access_token:'local'});
    if(op==='eligible')return ok({eligible:!x.ineligible});
    x.ops.push(op);
    if(op==='token'){
      x.tid=body.transactionId;
      assert.equal(body.amount,x.amount);
      assert.equal(body.cartList[0].shippingAmount,1000);
      if(x.lost)throw Error('timeout');
      return ok({paymentToken:'local-token',paymentPageUrl:'https://torobpay.com/test'});
    }
    if(x.offline)throw Error('offline');
    if(op==='status')return ok({status:x.status,transactionId:x.wrong||x.tid,amount:x.amount});
    assert.equal(body.paymentToken,'local-token');
    if(op==='update'){
      assert.equal(body.cartList[0].cartItems[0].count,1);
      x.amount=body.amount;
      return ok({transactionId:x.tid});
    }
    if(x.waiting)throw Error('not paid');
    x.status={verify:'VERIFY',settle:'SETTLE',cancel:'REVERT',revert:'REVERT'}[op];
    if(x.lostSettle && op==='settle')throw Error('lost');
    return ok({transactionId:x.tid});
  });
  const a=service(db,g);
  return Object.assign(x,{a,g,start:()=>a.start(id,key),sync:()=>a.reconcile(x.tid)});
}

test('one claim, one verify, one settle, one notification, invoice, refund',async()=>{
  const x=await fixture();
  const starts=await Promise.allSettled([x.start(),x.start()]);
  assert.equal(starts.filter(s=>s.status==='fulfilled').length,1);
  await Promise.all([x.sync(),x.sync()]);
  assert.equal(await x.sync(),'PAID');
  assert.equal(await x.stock(),0);
  for(const op of ['token','verify','settle'])assert.equal(x.ops.filter(v=>v===op).length,1);
  const o=await require('../src/lib/oms-orders').get(db,x.id);
  assert.equal(o.payment.method,'TOROBPAY');
  assert.equal(o.payment.state,'PAID');
  assert.equal(await db.customerNotification.count({where:{orderId:x.id}}),1);
  const invoice=await require('../src/lib/invoice').view(db,x.id);
  assert.equal(invoice.totalPrice,10100);
  assert.equal(invoice.recipient.fullName,customer.fullName);
  assert.equal(await x.a.cancel(x.id,'test','test',false),'REFUNDED');
  assert.equal(await x.sync(),'REFUNDED');
  assert.equal(await x.stock(),1);
  assert.ok(x.ops.includes('cancel'));
});
test('failed or expired gateway payment releases once',async()=>{
  const x=await fixture(); await x.start(); x.status='REVERT';
  await Promise.all([x.sync(),x.sync()]);assert.equal(await x.stock(),1);
});
test('pending payment cancellation uses revert',async()=>{
  const x=await fixture();await x.start();
  assert.equal(await x.a.cancel(x.id,'cancel','admin',false),'CLOSED');
  assert.ok(x.ops.includes('revert'));assert.equal(await x.stock(),1);
});
test('outage, closed browser, expiry and competing buyer',async()=>{
  const x=await fixture();await x.start();x.offline=true;
  assert.equal(await x.sync(),'PENDING');
  await releaseExpired(db,new Date(Date.now()+3600000));
  assert.equal(await x.stock(),0);
  await assert.rejects(reserve(db,{...x.input,requestKey:randomUUID()}),e=>e.statusCode===409);
  x.offline=false;x.waiting=true;assert.equal(await x.sync(),'PENDING');
  x.waiting=false;x.lostSettle=true;assert.equal(await x.sync(),'PENDING');
  await db.torobPayment.update({where:{transactionId:x.tid},data:{checkedAt:new Date(0)}});
  await x.a.sweep();assert.equal(await x.sync(),'PAID');
  assert.equal(x.ops.filter(v=>v==='settle').length,1);
});
test('ineligible or wrong key cannot lock an order',async()=>{
  const x=await fixture();assert.equal(await x.a.available(x.id,randomUUID()),null);
  x.ineligible=true;await assert.rejects(x.start());
  assert.equal(await db.payment.count({where:{orderId:x.id}}),0);
});
test('lost token cannot create a new charge or unlock stock',async()=>{
  const x=await fixture();x.lost=true;await assert.rejects(x.start());await assert.rejects(x.start());
  assert.equal(await x.sync(),'REVIEW');assert.equal(await x.stock(),0);
});
for(const field of ['wrong','amount','status'])test('unknown or mismatched '+field,async()=>{
  const x=await fixture();await x.start();x[field]='unknown';
  await x.sync();assert.equal(await x.stock(),0);
  assert.equal((await db.payment.findUnique({where:{orderId:x.id}})).isSuccessful,false);
});
test('callback ignores forged success and is repeatable',async t=>{
  const x=await fixture();await x.start();x.waiting=true;
  const app=require('express')();
  const timer=require('../src/routes/torobpay')(app,db,x.g);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{clearInterval(timer);server.close()});
  await new Promise(resolve=>server.once('listening',resolve));
  const post=amount=>fetch('http://127.0.0.1:'+server.address().port+'/api/torobpay/callback',{
    method:'POST',redirect:'manual',body:new URLSearchParams({transactionId:x.tid,state:'OK',amount})});
  assert.equal((await post(1)).status,400);
  assert.equal((await post(x.amount)).status,303);
  assert.equal(await x.sync(),'PENDING');
  x.waiting=false;
  await post(x.amount);await post(x.amount);
  assert.equal(x.ops.filter(v=>v==='settle').length,1);
  assert.throws(()=>redirectUrl('https://torobpay.com.example.org'));
});

test('Zibal remains independent and cannot claim a TorobPay order',async()=>{
  const x=await fixture(), y=await fixture();
  const id=String(Date.now());
  const z=require('../src/lib/online-payment').createOnlinePayment(db,{
    request:async()=>({result:100,trackId:id}),redirect:()=>'/mock',
    verify:async()=>({result:100,amount:101000,status:1})});
  await x.start();
  await assert.rejects(z.start(x.id,x.key),e=>e.statusCode===409);
  assert.equal((await z.start(y.id,y.key)).status,'OPEN');
  await assert.rejects(y.start());
  assert.equal((await z.verify(id)).status,'PAID');
});
test('guest checkout, ownership, card receipt and method exclusion',async t=>{
  const x=await fixture(), y=await fixture();
  const origin=env.MOTIF_ACCOUNT_ORIGIN;
  process.env.MOTIF_ACCOUNT_ORIGIN=origin;
  process.env.MOTIF_TOROBPAY_ENABLED='true';
  const account={cardNumber:'fixture',accountHolder:'test',enabled:true};
  await db.cardTransferSettings.upsert({where:{id:'default'},create:{id:'default',...account},update:account});
  const app=require('express')();
  const timer=require('../src/routes/torobpay')(app,db,x.g);
  app.use('/card',require('../src/routes/card-transfer'));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{clearInterval(timer);server.close()});
  await new Promise(resolve=>server.once('listening',resolve));
  for (const entry of [x,y]){
    await db.order.update({where:{id:entry.id},data:{accountPhone:null}});
    let cookie;
    require('../src/lib/checkout-owner').setGuestOrder({cookie:(k,v)=>{cookie=k+'='+v}},entry.id,entry.key);
    entry.post=(path,body,proof=cookie)=>fetch('http://127.0.0.1:'+server.address().port+path,{
      method:'POST',headers:{Origin:origin,Cookie:proof,'Idempotency-Key':entry.key},body});
    entry.receipt=()=>{
      const body=new FormData();
      body.set('bankTrackingCode',String(Date.now()));
      return entry.post('/card/orders/'+entry.id+'/receipt',body);
    };
  }
  assert.equal((await x.post('/api/torobpay/start/'+x.id,null,'')).status,404);
  assert.equal((await x.post('/api/torobpay/eligible/'+x.id)).status,200);
  assert.equal((await x.post('/api/torobpay/start/'+x.id)).status,200);
  assert.equal((await x.receipt()).status,409);
  assert.equal((await y.receipt()).status,202);
  await assert.rejects(y.start());
});

test('delivered partial return is amount-bound, no blind restock or duplicate update',async()=>{
  const x=await fixture(2);await x.start();await x.sync();
  const o=await db.order.update({where:{id:x.id},data:{status:'DELIVERED'},include:{items:true}});
  const partial=()=>x.a.partial(x.id,o.items[0].id,1,201000,'return','operator');
  assert.equal(await partial(),'PAID');
  await assert.rejects(partial());
  assert.equal(x.amount,101000);assert.equal(x.ops.filter(op=>op==='update').length,1);
  assert.equal(await x.stock(),0);
  assert.equal(await x.a.cancel(x.id,'remaining','operator',true),'REFUNDED');
  assert.equal(await x.stock(),0);
});
