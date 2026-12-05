const policy=require('./shipping-policy');
const shipping=require('./destination-shipping');
const {fail}=require('./parcel-shipping');
const required=()=>process.env.NODE_ENV==='production'||process.env.MOTIF_POSTPAID_SHIPPING==='true';
const mode=policy.recipientPays;
const merchantTariffId='motif-prepaid-post-pishtaz';
const terms='پست پیشتاز برای همه سفارش‌ها رایگان است. MOTIF کرایه را هنگام تحویل مرسوله به پست در مبدأ می‌پردازد.';
async function quote(db,customer,items,method='POST_PISHTAZ'){
 const destination=shipping.destination(customer);
 let goodsTotal=0;
 for(const x of items){if(!Number.isSafeInteger(x.unitPrice)||x.unitPrice<0)throw fail(400,'مبلغ کالا نامعتبر است');goodsTotal+=x.unitPrice*x.quantity;}
 if(!Number.isSafeInteger(goodsTotal)||goodsTotal<=0||goodsTotal>2147483647)throw fail(400,'مبلغ کالا نامعتبر است');
 const current=await policy.read(db);
 const v2=require('./commerce-v2').enabled();
 if(v2&&method==='COORDINATED_COURIER'&&!(await require('./parcel-shipping').settings(db)).courierEnabled)throw fail(409,'ارسال فوری فعلاً غیرفعال است؛ پست پیشتاز را انتخاب کنید');
 const calculated=policy.calculate(current,v2?method:'POST_PISHTAZ',customer,goodsTotal);
 const cost=v2?calculated:{...calculated,policyRevision:'postal-all-free-v1',terms};
 if(v2){
   // Both the quote and reserve routes use checkoutInput's normalized, sorted lines.
   const delivery=[customer.fullName,customer.phone,destination.province,destination.city,customer.postalCode,customer.address];
   const lines=items.map(({variantId,quantity,unitPrice})=>[variantId,quantity,unitPrice]);
   const acceptance=require('node:crypto').createHash('sha256').update(JSON.stringify([cost.policyRevision,method,delivery,lines])).digest('hex');
   cost.policyRevision='commerce-quote:'+acceptance;
 }
 return {...cost,tariffId:merchantTariffId,details:{...cost,
 method:v2?method:'POST_PISHTAZ',carrier:v2?method:'POST_PISHTAZ',customerAccepted:true,originProvince:'البرز',originCity:'کرج',destination,policyId:merchantTariffId,source:'MOTIF origin postage'
 }};
}
function accepted(input,q){
 const a=input.shippingAcceptance;
 if(!a||a.tariffId!==q.tariffId||a.shippingFee!==q.shippingFee||a.totalPrice!==q.totalPrice||a.shippingChargeMode!==q.shippingChargeMode||a.termsAccepted!==true||
    a.policyRevision!==q.policyRevision)throw fail(409,'شرایط ارسال و مبلغ کالا را صریحاً تأیید کنید');
}
module.exports={required,mode,terms,quote,accepted};
