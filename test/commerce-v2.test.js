'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const policy=require('../src/lib/shipping-policy'),invoice=require('../src/lib/invoice'),auth=require('../src/lib/customer-account');
test('new postal tariffs, exact thresholds and courier destinations are calculated on the server',async()=>{
 const old=process.env.MOTIF_COMMERCE_V2;process.env.MOTIF_COMMERCE_V2='true';
 try{
  const p=await policy.read({shippingOperations:{findUnique:async()=>null}}),karaj={province:'البرز',city:'کرج'},tehran={province:'تهران',city:'تهران'};
  assert.equal(policy.publicView(p).postalFee,250000);
  const guide=require('../src/lib/customer-guides').sections('shipping-guide',p,true);
  assert.match(guide.groups[0].paragraphs[0],/۲۵۰٬۰۰۰ تومان/);
  const post=require('../src/lib/postpaid-shipping');
  const q=await post.quote({shippingOperations:{findUnique:async()=>null}},{...karaj,postalCode:'1234567890'},[{unitPrice:3250000,quantity:1}]);
  assert.equal(q.totalPrice,3500000);
  assert.equal(q.details.shippingFee,250000);
  assert.match(q.terms,/۲۵۰٬۰۰۰ تومان/);
  assert.throws(()=>post.accepted({shippingAcceptance:{...q,termsAccepted:true,shippingFee:95000,totalPrice:3345000}},q));
  for(const [goods,fee]of [[1000000,250000],[4999999,250000],[5000000,0],[7000000,0]]){const q=policy.calculate(p,'POST_PISHTAZ',karaj,goods);assert.equal(q.shippingFee,fee);assert.equal(q.totalPrice,goods+fee);assert.equal(q.shippingDueAtDelivery,0);}
  assert.equal(policy.calculate(p,'COORDINATED_COURIER',karaj,5000000).freeShipping,true);
  assert.equal(policy.calculate(p,'COORDINATED_COURIER',tehran,6999999).shippingChargeMode,'RECIPIENT_AT_DELIVERY');
  for(const amount of [4999999,5000000,5000001,7000000,10000000]){
   assert.equal(policy.calculate(p,'COORDINATED_COURIER',tehran,amount).shippingChargeMode,'RECIPIENT_AT_DELIVERY');
   assert.equal(policy.calculate(p,'COORDINATED_COURIER',karaj,amount).freeShipping,amount>=5000000);
   assert.equal(policy.calculate(p,'POST_PISHTAZ',tehran,amount).shippingFee,amount>=5000000?0:250000);
  }
  for(const city of ['سگزآباد','قزوین'])assert.throws(()=>policy.calculate(p,'COORDINATED_COURIER',{province:'قزوین',city},5000000));
  assert.throws(()=>policy.calculate(p,'COORDINATED_COURIER',{province:'فارس',city:'شیراز'},8000000));
 }finally{if(old===undefined)delete process.env.MOTIF_COMMERCE_V2;else process.env.MOTIF_COMMERCE_V2=old;}
});
test('invoice distinguishes pending evidence, paid and rejected and escapes all user content',()=>{
 assert.equal(invoice.invoiceState({status:'PENDING',payment:{isSuccessful:false,cardTransfer:{}}}),'در انتظار تأیید مدیر');
 assert.equal(invoice.invoiceState({status:'PAID',payment:{isSuccessful:true,cardTransfer:{}}}),'پرداخت تأییدشده');
 assert.equal(invoice.invoiceState({status:'CANCELED',payment:{isSuccessful:false,cardTransfer:{rejected:true}}}),'مدرک پرداخت رد شده');
 const html=invoice.render({orderNumber:'id',createdAt:new Date(),state:'در انتظار تأیید مدیر',recipient:{fullName:'<script>alert(1)</script>'},items:[{title:'<img onerror=alert(1)>',quantity:1,unitPrice:100}],goodsTotal:100,totalPrice:100,shipping:{fee:0,chargeMode:'RECIPIENT_AT_DELIVERY'}});
 assert(!html.includes('<script>alert'));assert(!html.includes('<img onerror'));assert(html.includes('پس‌کرایه'));assert(html.includes('invoice.js'));
});
test('account uses a dedicated secret and exact origin, accepts Persian digits and rejects malformed cookies',()=>{
 assert.equal(auth.normalize('۰۹۱۰۱۸۵۰۶۲۹'),'09101850629');assert.throws(()=>auth.configuration({}));
 const config={origin:'https://motifdress.com'};assert.throws(()=>auth.sameOrigin({get:()=> 'https://motifdress.com.evil.test'},config));
 assert.equal(auth.tokenFrom({get:()=> 'motif_customer=bad'}),null);
});
test('city suggestions cover every configured province without blocking manual entry',()=>{
 const data=require('../public/iran-cities.json'),provinces=require('../src/lib/destination-shipping').provinces;
 assert.equal(provinces.length,31);for(const p of provinces)assert(data[p]?.length>0,p);
 for(const p of ['البرز','تهران','خراسان شمالی'])assert(data[p].length>5);
});
test('notifications remain disabled by default and ambiguous sends cannot be retried automatically',async()=>{
 const {deliver}=require('../scripts/send-customer-notifications.cjs');let calls=0;
 assert.deepEqual(await deliver({}, {},()=>{calls++;}),{disabled:true});assert.equal(calls,0);
 const states=[];const db={order:{findUnique:async()=>({publicNumber:'MTF12345678',invoice:{},accountPhone:'09111111111',payment:{isSuccessful:true}})},customerNotification:{findMany:async()=>[{id:'1',kind:'PAID',orderId:'order',phone:'09111111111'}],updateMany:async q=>{states.push(q.data.state);return {count:1};}}};
 await deliver(db,{MOTIF_CUSTOMER_SMS_ENABLED:'true',KAVENEGAR_API_KEY:'a'.repeat(30),KAVENEGAR_INVOICE_TEMPLATE:'motifPaymentConfirmed',KAVENEGAR_EVIDENCE_TEMPLATE:'motifReceiptReceived'},async()=>{calls++;throw Error('timeout');});
 assert.equal(calls,1);assert.deepEqual(states,['SENDING','REVIEW']);
});
test('new courier defaults use the approved contact and an explicit off switch is honored',async()=>{
 const old=process.env.MOTIF_COMMERCE_V2;process.env.MOTIF_COMMERCE_V2='true';
 try{
  const parcel=require('../src/lib/parcel-shipping'),post=require('../src/lib/postpaid-shipping');
  const defaultDb={shippingOperations:{findUnique:async()=>null}};
  const settings=await parcel.settings(defaultDb);assert.equal(settings.supportPhone,'09101850629');assert.equal(settings.courierEnabled,true);
  const disabled={shippingOperations:{findUnique:async({where})=>where.id==='default'?{settings:{courierEnabled:false,supportPhone:'09101850629'}}:null}};
  assert.equal((await parcel.settings(disabled)).courierEnabled,false);
  await assert.rejects(post.quote(disabled,{province:'البرز',city:'کرج',postalCode:'1234567890'},[{unitPrice:1200000,quantity:1}],'COORDINATED_COURIER'),/غیرفعال/);
 }finally{if(old===undefined)delete process.env.MOTIF_COMMERCE_V2;else process.env.MOTIF_COMMERCE_V2=old;}
});
