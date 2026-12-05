'use strict';
// Explicit opt-in; never run as part of tests, startup or migration.
async function deliver(db,env=process.env,transport=fetch){
 if(env.MOTIF_CUSTOMER_SMS_ENABLED!=='true')return {disabled:true};
 const templates={PAID:env.KAVENEGAR_INVOICE_TEMPLATE,AWAITING_REVIEW:env.KAVENEGAR_EVIDENCE_TEMPLATE};
 if(!/^[a-z0-9]{20,256}$/i.test(env.KAVENEGAR_API_KEY||'')||Object.values(templates).some(t=>!/^[a-z0-9-]{1,100}$/i.test(t||'')))throw Error('Notification templates are not configured');
 const rows=await db.customerNotification.findMany({where:{state:'PENDING'},orderBy:{createdAt:'asc'},take:20});
 for(const row of rows){
  const claimed=await db.customerNotification.updateMany({where:{id:row.id,state:'PENDING'},data:{state:'SENDING'}});
  if(!claimed.count)continue;
  try{
   const r=await transport('https://api.kavenegar.com/v1/'+env.KAVENEGAR_API_KEY+'/verify/lookup.json',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({receptor:row.phone,token:row.orderId,template:templates[row.kind],type:'sms'}).toString()});
   const data=await r.json();if(!r.ok||data?.return?.status!==200)throw Error('Provider failed');
   await db.customerNotification.update({where:{id:row.id},data:{state:'SENT',sentAt:new Date()}});
  }catch{await db.customerNotification.updateMany({where:{id:row.id,state:'SENDING'},data:{state:'REVIEW'}});}
 }
 return {processed:rows.length};
}
module.exports={deliver};
if(require.main===module){const db=require('../src/lib/prisma');deliver(db).then(r=>console.log(r)).catch(()=>{console.error('Notification delivery requires review');process.exitCode=1;}).finally(()=>db.$disconnect());}
