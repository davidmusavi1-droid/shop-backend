'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {referenceWhere,publicNumber}=require('../src/lib/order-reference');
const {view,render,invoiceState}=require('../src/lib/invoice');
const {paymentResult}=require('../src/lib/payment-result');
const {deliver}=require('../scripts/send-customer-notifications.cjs');
const id='a55588d7-c7c7-45e6-b517-6a667037a0db',number='MTF12345678',phone='09000000000';
test('canonical eight digits, Persian/Arabic digits, and historical UUID references',()=>{
 for(const value of [' mtf12345678 ','MTF۱۲۳۴۵۶۷۸','MTF١٢٣٤٥٦٧٨'])assert.deepEqual(referenceWhere(value),{publicNumber:number});
 assert.deepEqual(referenceWhere(id.toUpperCase()),{id});
 for(const value of ['MTF-12345678','MTF1234567','MTF123456789','MTFABCD1234',12345678,'',null])assert.equal(referenceWhere(value),null);
 assert(publicNumber.test('MTF00000000'));
});
test('payment result keeps internal UUID URLs and shows canonical number',()=>{
 const html=paymentResult({status:'PAID'},{orderNumber:id,publicNumber:number});
 assert(html.includes('>'+number+'</code>'));assert(html.includes('/invoices/'+id));
});
test('invoice number, escaping and print controls preserve historical fallback',()=>{
 const fixture={orderNumber:id,publicNumber:number,createdAt:new Date(),state:'پرداخت تأییدشده',recipient:{fullName:'<script>bad</script>',phone},shipping:{fee:0},items:[],goodsTotal:5000,totalPrice:5000};
 const html=render(fixture);assert(html.includes(number));assert(html.includes('&lt;script&gt;bad'));assert(html.includes('id="printInvoice"'));
 assert(render({...fixture,publicNumber:null}).includes(id));
});
test('invoice access query retains ownership and hides absent invoice',async()=>{
 let filter;const db={order:{findFirst:async args=>{filter=args.where;return {invoice:null};}}};
 assert.equal(await view(db,id,phone),null);assert.deepEqual(filter,{id,accountPhone:phone});
});
test('payment review and rejection remain distinct from fulfillment stage',()=>{
 assert.equal(invoiceState({status:'PENDING',payment:{cardTransfer:{}}}),'در انتظار تأیید مدیر');
 assert.equal(invoiceState({status:'CANCELED',payment:{cardTransfer:{rejected:true}}}),'مدرک پرداخت رد شده');
 assert.equal(invoiceState({status:'PAID',payment:{isSuccessful:true}}),'پرداخت تأییدشده');
});
test('tracking reference queries always require the submitted phone, without sending',async()=>{
 const {createTracking}=require('../src/lib/order-tracking');let filter;
 const service=createTracking({secret:'s'.repeat(32),provider:{send:async()=>assert.fail('no send')},prisma:{checkoutReservation:{findFirst:async args=>{filter=args.where;return null;}}}});
 await service.issue(number,phone);assert.deepEqual(filter,{phone,order:{publicNumber:number}});
 await service.issue(id,'09000000001');assert.deepEqual(filter,{phone:'09000000001',order:{id}});
});
const env={MOTIF_CUSTOMER_SMS_ENABLED:'true',KAVENEGAR_API_KEY:'X'.repeat(40),KAVENEGAR_INVOICE_TEMPLATE:'motifPaymentConfirmed',KAVENEGAR_EVIDENCE_TEMPLATE:'motifReceiptReceived'};
function fixture(kind='PAID'){
 const row={id:id+':'+kind,orderId:id,phone,kind,state:'PENDING'};
 const order={publicNumber:number,accountPhone:null,checkout:{phone},invoice:{},status:'PAID',payment:{isSuccessful:true}};
 const db={order:{findUnique:async()=>order},customerNotification:{findMany:async()=>row.state==='PENDING'?[{...row}]:[],updateMany:async({where,data})=>{if(where.state!==row.state)return {count:0};Object.assign(row,data);return {count:1};},update:async({data})=>Object.assign(row,data)}};
 return {db,row,order};
}
const accepted=()=>({ok:true,json:async()=>({return:{status:200},entries:[{messageid:123}]})});
test('one atomic notification claim, alphanumeric token and approved payment template',async()=>{
 const {db,row}=fixture();let calls=0;const transport=async(url,opt)=>{calls++;const form=new URLSearchParams(opt.body);assert.equal(form.get('token'),number);assert.equal(form.get('type'),'sms');assert.equal(form.get('template'),'motifPaymentConfirmed');return accepted();};
 await Promise.all([deliver(db,env,transport),deliver(db,env,transport)]);assert.equal(calls,1);assert.equal(row.state,'SENT');
});
test('guest receipt uses canonical number and receipt template',async()=>{
 const {db,row,order}=fixture('AWAITING_REVIEW');order.status='PENDING';order.payment={isSuccessful:false,cardTransfer:{}};
 await deliver(db,env,async(url,opt)=>{assert.equal(new URLSearchParams(opt.body).get('template'),'motifReceiptReceived');return accepted();});assert.equal(row.state,'SENT');
});
test('obsolete or unowned notification is reviewed without network contact',async()=>{
 for(const scenario of ['no-number','no-invoice','wrong-phone','rejected','paid']){
  const {db,row,order}=fixture('AWAITING_REVIEW');order.status='PENDING';order.payment={isSuccessful:false,cardTransfer:{}};
  if(scenario==='no-number')order.publicNumber=null;if(scenario==='no-invoice')order.invoice=null;if(scenario==='wrong-phone')row.phone='09000000001';if(scenario==='rejected')order.payment.cardTransfer.rejected=true;if(scenario==='paid')order.payment.isSuccessful=true;
  let calls=0;await deliver(db,env,async()=>{calls++;return accepted();});assert.equal(calls,0);assert.equal(row.state,'REVIEW');
 }
});
test('uncertain provider result cannot automatically retry',async()=>{
 const {db,row}=fixture();let calls=0;const transport=async()=>{calls++;throw Error('fixture timeout');};await deliver(db,env,transport);await deliver(db,env,transport);assert.equal(calls,1);assert.equal(row.state,'REVIEW');
});
test('disabled notifications do not access database or provider',async()=>{assert.deepEqual(await deliver({},{}),{disabled:true});});
test('Tabler list query returns and searches public number while preserving UUID',async()=>{
 let args;const {list}=require('../src/lib/oms-orders');const data=await list({order:{findMany:async a=>{args=a;return [{id,publicNumber:number,status:'PENDING',createdAt:new Date(),totalPrice:5000,customer:{fullName:'Fixture'}}];}}},{q:number});
 assert.equal(args.select.publicNumber,true);assert(args.where.OR.some(x=>x.publicNumber));assert.equal(data.orders[0].id,id);assert.equal(data.orders[0].publicNumber,number);
});
test('actual account orders route retains session ownership, dates, readiness and invoice availability',async t=>{
 process.env.MOTIF_COMMERCE_V2='true';process.env.MOTIF_ACCOUNT_SECRET='s'.repeat(32);
 const express=require('express'),auth=require('../src/lib/customer-account');const token='a'.repeat(64);let filter;
 const db={customerSession:{findFirst:async({where})=>where.tokenHash===auth.digest(process.env.MOTIF_ACCOUNT_SECRET,'session:'+token)?{phone}:null},order:{findMany:async args=>{filter=args;return [{id,publicNumber:number,createdAt:new Date('2026-12-11T10:00:00Z'),status:'PROCESSING',readyAt:new Date(),totalPrice:5000,invoice:null}];}}};
 const app=express();app.use('/api/account',require('../src/routes/customer-account')(db));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(base+'/api/account/orders')).status,401);
 const response=await fetch(base+'/api/account/orders',{headers:{cookie:auth.COOKIE+'='+token}});assert.equal(response.status,200);const body=await response.json();assert.equal(filter.where.accountPhone,phone);assert.equal(body.orders[0].publicNumber,number);assert.equal(body.orders[0].invoiceAvailable,false);assert.equal(body.orders[0].status,'READY');assert(body.orders[0].createdAt);
});
test('recovery response selects public number while keeping UUID and owner proof',async t=>{
 process.env.MOTIF_COMMERCE_V2='true';process.env.NODE_ENV='test';
 const auth=require('../src/lib/customer-account'),express=require('express');const key='fixture-request-key';let args;
 const path=require.resolve('../src/lib/prisma');const original=require(path);t.after(()=>{require.cache[path].exports=original;});
 require.cache[path].exports={order:{findMany:async a=>{args=a;return [{id,publicNumber:number,status:'PENDING',totalPrice:5000,checkout:{requestKey:key,expiresAt:new Date(Date.now()+60000)},items:[]}];}},checkoutReservation:{findFirst:async()=>({requestKey:key})}};
 const app=express();app.use('/api/checkout',require('../src/routes/checkout'));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const proof=auth.digest(key,'guest-order:'+id),response=await fetch('http://127.0.0.1:'+server.address().port+'/api/checkout/orders/current',{headers:{cookie:'__Host-motif_guest_'+id+'='+proof}});
 assert.equal(response.status,200);const body=await response.json();assert.equal(args.select.publicNumber,true);assert.equal(body.publicNumber,number);assert.equal(body.number,id);
});
