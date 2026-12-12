'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {currentNotification,templateVariables,approvedTemplates}=require('../src/lib/customer-notification-events');
const {deliver}=require('../scripts/send-customer-notifications.cjs');
const {confirmRefund}=require('../src/lib/refund-confirmation');
const id='a55588d7-c7c7-45e6-b517-6a667037a0db',phone='09000000000',actor='a'.repeat(43);
function orderFor(kind){
 const order={id,publicNumber:'MTF12345678',accountPhone:null,checkout:{phone},invoice:{},totalPrice:5000,status:'PENDING',payment:{id:'payment',amount:5000,isSuccessful:false}};
 if(['PAID','SHIPPED','REFUND_CONFIRMED'].includes(kind)){order.payment.isSuccessful=true;order.status='PAID';}
 if(kind==='RECEIPT_REJECTED'){order.status='CANCELED';order.payment.cardTransfer={reviewedAt:new Date(),rejected:true};}
 if(kind==='CANCELLED'){order.status='CANCELED';}
 if(kind==='SHIPPED')Object.assign(order,{status:'SHIPPED',carrier:'Post',shipmentTrackingCode:'1234567890',dispatchMethod:'POST_PISHTAZ'});
 if(kind==='REFUND_CONFIRMED')order.refundConfirmation={paymentId:'payment',amount:5000,confirmedAt:new Date()};
 return order;
}
const env={MOTIF_CUSTOMER_SMS_ENABLED:'true',KAVENEGAR_API_KEY:'X'.repeat(40),...Object.fromEntries(Object.entries(templateVariables).map(([kind,key])=>[key,approvedTemplates[kind]]))};
test('four remaining approved templates receive the same public number once, without network',async()=>{
 for(const kind of ['RECEIPT_REJECTED','SHIPPED','CANCELLED','REFUND_CONFIRMED']){
  const row={id:id+':'+kind,orderId:id,kind,phone,state:'PENDING'},order=orderFor(kind);let calls=0;
  const db={order:{findUnique:async()=>order},customerNotification:{findMany:async()=>row.state==='PENDING'?[{...row}]:[],updateMany:async({where,data})=>{if(where.state!==row.state)return {count:0};Object.assign(row,data);return {count:1};},update:async({data})=>Object.assign(row,data)}};
  const transport=async(url,opt)=>{calls++;const form=new URLSearchParams(opt.body);assert.equal(form.get('token'),order.publicNumber);assert.equal(form.get('template'),approvedTemplates[kind]);return {ok:true,json:async()=>({return:{status:200},entries:[{messageid:123}]})};};
  await Promise.all([deliver(db,env,transport),deliver(db,env,transport)]);await deliver(db,env,transport);
  assert.equal(calls,1,kind);assert.equal(row.state,'SENT');
 }
});
test('rejection never also permits cancellation; refund suppresses stale paid and shipment notifications',()=>{
 const rejected=orderFor('RECEIPT_REJECTED');assert(currentNotification('RECEIPT_REJECTED',rejected));assert.equal(currentNotification('CANCELLED',rejected),false);assert.equal(currentNotification('AWAITING_REVIEW',rejected),false);
 const refunded=orderFor('REFUND_CONFIRMED');assert.equal(currentNotification('PAID',refunded),false);assert.equal(currentNotification('SHIPPED',{...refunded,status:'SHIPPED'}),false);
 assert.equal(currentNotification('SHIPPED',{...orderFor('SHIPPED'),shipmentTrackingCode:null}),false);
 assert.equal(currentNotification('REFUND_CONFIRMED',{...refunded,refundConfirmation:{...refunded.refundConfirmation,amount:1}}),false);
});
test('missing configuration stays queued and an incorrect approved-template mapping is rejected',async()=>{
 let calls=0;const row={id,orderId:id,kind:'SHIPPED',phone,state:'PENDING'};
 const db={order:{findUnique:async()=>orderFor('SHIPPED')},customerNotification:{findMany:async()=>[row],updateMany:async()=>{calls++;return {count:1};}}};
 await deliver(db,{...env,KAVENEGAR_ORDER_SHIPPED_TEMPLATE:undefined},async()=>assert.fail('no send'));
 assert.equal(calls,0);assert.equal(row.state,'PENDING');
 await assert.rejects(deliver(db,{...env,KAVENEGAR_ORDER_SHIPPED_TEMPLATE:'motifRefundConfirmed'}),/not configured/);
});
function refundFixture(){
 const order=orderFor('PAID');let writes=0,queue=Promise.resolve();
 const tx={$queryRaw:async()=>[],order:{findUnique:async()=>order},refundConfirmation:{create:async({data})=>{writes++;const record={...data,confirmedAt:new Date()};order.refundConfirmation=record;return record;}}};
 const db={$transaction:action=>{const result=queue.then(()=>action(tx));queue=result.catch(()=>{});return result;}};
 return {db,order,get writes(){return writes;}};
}
const proof={amountTomans:5000,bankReference:'123456789012',fundsReturned:true};
test('refund recording requires explicit funds-returned confirmation, matching full payment and an authenticated actor',async()=>{
 const f=refundFixture();
 for(const input of [{...proof,fundsReturned:false},{...proof,amountTomans:1},{...proof,bankReference:'invalid'},{...proof,extra:true}])await assert.rejects(confirmRefund(f.db,id,input,actor));
 await assert.rejects(confirmRefund(f.db,id,proof,''));assert.equal(f.writes,0);
 f.order.payment.isSuccessful=false;await assert.rejects(confirmRefund(f.db,id,proof,actor));assert.equal(f.writes,0);
});
test('concurrent refund replay records once, preserves the paid transaction and hides private evidence in the response',async()=>{
 const f=refundFixture();const replies=await Promise.all([confirmRefund(f.db,id,proof,actor),confirmRefund(f.db,id,proof,actor)]);
 assert.equal(f.writes,1);assert.equal(f.order.payment.isSuccessful,true);
 assert.equal(replies[0].publicNumber,'MTF12345678');assert(!JSON.stringify(replies).includes(proof.bankReference));assert(!JSON.stringify(replies).includes(actor));
 await assert.rejects(confirmRefund(f.db,id,{...proof,bankReference:'999999999999'},actor));assert.equal(f.writes,1);
});
test('refund endpoint requires the existing admin session, exact origin and CSRF',async t=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{createRequire}=require('node:module'),crypto=require('node:crypto'),express=require('express');
 const f=refundFixture(),token='t'.repeat(43),secret='s'.repeat(40);
 const sign=(purpose)=>crypto.createHmac('sha256',secret).update(purpose+':'+token).digest('base64url');
 const env={ADMIN_TOKEN:secret,NODE_ENV:'test'};const record={tokenHash:sign('session'),expiresAt:new Date(Date.now()+3600000),absoluteExpiresAt:new Date(Date.now()+43200000)};
 const authDb={adminSession:{findFirst:async({where})=>where.tokenHash===record.tokenHash?record:null}};
 const sessions=require('../src/lib/admin-session').createAdminSessions({prisma:authDb,env});
 const authenticate=sessions.authenticate();const admin=(req,res,next)=>sessions.configured(req,res,()=>authenticate(req,res,next));
 const filename=path.join(__dirname,'../src/routes/oms-orders.js'),original=createRequire(filename),context={module:{exports:{}},require:name=>name==='../lib/prisma'?f.db:name==='../middleware/requireAdmin'?admin:original(name)};
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),context,{filename});
 const app=express();app.use(express.json());app.use('/orders',context.module.exports);const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());env.ADMIN_ORIGIN='http://127.0.0.1:'+server.address().port;
 const url=env.ADMIN_ORIGIN+'/orders/'+id+'/refund-confirmation';const cookie='motif-admin-dev='+token;
 const request=headers=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(proof)});
 assert.equal((await request({})).status,401);
 assert.equal((await request({Cookie:cookie,Origin:'https://other.invalid','X-Admin-CSRF':sign('csrf')})).status,403);
 assert.equal((await request({Cookie:cookie,Origin:env.ADMIN_ORIGIN})).status,403);assert.equal(f.writes,0);
 assert.equal((await request({Cookie:cookie,Origin:env.ADMIN_ORIGIN,'X-Admin-CSRF':sign('csrf')})).status,200);assert.equal(f.writes,1);
});
test('unexpected public errors never return internal details or log secret exception messages',()=>{
 const handler=require('../src/middleware/public-error'),original=console.error,logs=[];console.error=(...args)=>logs.push(args);
 let status,body;try{handler(Object.assign(Error('fixture-private-db-value'),{code:'P2002'}),{}, {status:n=>{status=n;return {json:b=>{body=b;}};}},()=>{});}finally{console.error=original;}
 assert.equal(status,500);assert(!JSON.stringify([body,logs]).includes('fixture-private-db-value'));
});
