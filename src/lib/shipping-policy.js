const {randomUUID}=require('node:crypto');
const {fail,integer}=require('./parcel-shipping');
const postalFee=250000;
function postalTerms(policy){
 return 'هزینهٔ پست پیشتاز برای خرید کمتر از '+policy.postalFreeThreshold.toLocaleString('fa-IR')+' تومان، '+policy.postalFee.toLocaleString('fa-IR')+' تومان است. برای خرید '+policy.postalFreeThreshold.toLocaleString('fa-IR')+' تومان و بیشتر، ارسال پستی رایگان است.';
}
const thresholds=Object.freeze({
 postalFreeThreshold:0,
 karajFreeThreshold:5000000,
 tehranFreeThreshold:7000000
});
const defaults=Object.freeze({
 postalEta:'۳ تا ۵ روز کاری پس از تحویل به پست برای سایر استان‌ها',
 postalLocalEta:'۱ تا ۳ روز کاری پس از تحویل به پست برای استان البرز',
 karajEta:'۱ تا ۲ روز کاری پس از تأیید هماهنگی',
 tehranEta:'۱ تا ۳ روز کاری پس از تأیید هماهنگی'
});
const etaKeys=Object.keys(defaults);
const amountKeys=['karajFreeThreshold','tehranFreeThreshold'];
const recipientPays='RECIPIENT_AT_DELIVERY';
const merchantPays='MERCHANT_PAYS';
async function read(db){
 const row=await db.shippingOperations.findUnique({where:{id:'customer-shipping-policy'}});
 // The old shared threshold and enable flags are intentionally ignored.
 const saved=row?.settings||{},value={revision:'free-shipping-v1:'+(saved.revision||'initial'),...defaults,...thresholds};
 for(const key of etaKeys)if(typeof saved[key]==='string'&&saved[key].trim().length>=3&&saved[key].length<=250)value[key]=saved[key];
 for(const key of amountKeys)if(Number.isInteger(saved[key])&&saved[key]>0&&saved[key]<=2147483647)value[key]=saved[key];
 if(require('./commerce-v2').enabled())Object.assign(value,{postalFreeThreshold:5000000,postalFee,karajFreeThreshold:5000000,tehranFreeThreshold:null,revision:'commerce-v2-postpaid-tehran:'+postalFee+':'+value.revision});
 return value;
}
function validate(b){
 if(!b||typeof b!=='object')throw fail(400,'تنظیمات زمان ارسال نامعتبر است');
 for(const key of ['threshold','postalFreeEnabled','karajFreeEnabled','postalFreeEvidence','postalFreeValidUntil']){
  if(Object.hasOwn(b,key))throw fail(409,'سیاست ارسال ثابت است؛ تنظیمات قدیمی ارسال رایگان قابل تغییر نیست');
 }
 if(Object.hasOwn(b,'postalFreeThreshold')&&b.postalFreeThreshold!==0)throw fail(409,'پست پیشتاز برای همه مبالغ رایگان است');
 const value={};
 for(const key of etaKeys){
  if(typeof b[key]!=='string'||b[key].trim().length<3||b[key].length>250)throw fail(400,'بازه تقریبی تحویل را وارد کنید');
  value[key]=b[key].trim();
 }
 if (!require('./commerce-v2').enabled()) for(const key of amountKeys)value[key]=integer(b[key],1);
 return value;
}
async function save(db,b){
 const value=validate(b);
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(143755317)`;
  const current=await read(tx);
  if(current.revision!==b.expectedRevision)throw fail(409,'تنظیمات تغییر کرده؛ دوباره بارگذاری کنید');
  const previous=await tx.shippingOperations.findUnique({where:{id:'customer-shipping-policy'}});
  const settings={...previous?.settings,...value,revision:randomUUID()};
  await tx.shippingOperations.upsert({where:{id:'customer-shipping-policy'},create:{id:'customer-shipping-policy',settings},update:{settings}});
  return read(tx);
 });
}
const normal=s=>String(s||'').trim().replace(/[يى]/g,'ی').replace(/ك/g,'ک');
function calculate(policy,method,customer,goodsTotal){
 integer(goodsTotal,1);
 if(!['POST_PISHTAZ','POST_PISHTAZ_POSTPAID','COORDINATED_COURIER'].includes(method))throw fail(409,'روش ارسال غیرفعال است');
 const courier=method==='COORDINATED_COURIER';
 const karaj=normal(customer.province)==='البرز'&&normal(customer.city)==='کرج';
 const tehran=normal(customer.province)==='تهران'&&normal(customer.city)==='تهران';
 if(courier&&!karaj&&!tehran)throw fail(409,'ارسال فوری فقط برای شهر کرج و شهر تهران است');
 const key=karaj?'karajFreeThreshold':'tehranFreeThreshold';
 const v2=require('./commerce-v2').enabled();
 const freeShippingThreshold=v2 && courier && tehran ? null : courier?(policy[key]??thresholds[key]):v2?5000000:0;
 const remainingForFreeShipping=freeShippingThreshold===null?null:Math.max(0,freeShippingThreshold-goodsTotal);
 const freeShipping=remainingForFreeShipping===0;
 let terms=freeShipping
  ? (courier?'کرایه ارسال فوری بر عهده MOTIF است. امکان ارسال و زمان تحویل با هماهنگی تأیید می‌شود.':'ارسال پست پیشتاز رایگان است. MOTIF کرایه را در مبدأ می‌پردازد.')
  : 'کرایه ارسال فوری با توافق مشتری تعیین و هنگام تحویل پرداخت می‌شود؛ این کرایه جدا از مبلغ کالا و پرداخت آنلاین است.';
 const shippingFee=v2&&!courier&&!freeShipping?postalFee:0;
 if(shippingFee)terms='هزینه پست پیشتاز '+shippingFee.toLocaleString('fa-IR')+' تومان است و همراه مبلغ کالا دریافت می‌شود.';
 return {policyRevision:policy.revision,shippingFee,goodsTotal,totalPrice:goodsTotal+shippingFee,shippingChargeMode:shippingFee?'PREPAID':freeShipping?merchantPays:recipientPays,
  freeShipping,freeShippingThreshold,remainingForFreeShipping,shippingDueAtDelivery:freeShipping||shippingFee>0?0:null,terms,
 eta:courier?(karaj?policy.karajEta:policy.tehranEta):normal(customer.province)==='البرز'?policy.postalLocalEta:policy.postalEta};
}
function publicView(policy){return {revision:policy.revision,postalFreeThreshold:policy.postalFreeThreshold,postalFee:policy.postalFee||0,...Object.fromEntries(etaKeys.map(key=>[key,policy[key]])),...Object.fromEntries(amountKeys.map(key=>[key,policy[key]===undefined?thresholds[key]:policy[key]]))};}
module.exports={postalTerms,defaults,thresholds,recipientPays,merchantPays,read,validate,save,calculate,publicView};
