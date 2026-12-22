'use strict';
const {pageUrl,origin,limit}=require('./torob-products');
const endpoint='https://api.torob.com/update/webhook/v1/';
function configured(env=process.env){
  return env.NODE_ENV==='production' && env.MOTIF_ACCOUNT_ORIGIN===origin &&
    env.MOTIF_STAGING_PRIVATE!=='true' && env.MOTIF_TOROB_WEBHOOK_ENABLED==='true' &&
    typeof env.TOROB_PRODUCT_WEBHOOK_TOKEN==='string' && /^[!-~]+$/.test(env.TOROB_PRODUCT_WEBHOOK_TOKEN);
}
function enqueue(env=process.env){
  return configured(env)?{torob:{state:'pending',offset:0,attempts:0,next:0}}:{};
}
async function notify(rows,token,send){
  const items=rows.map(row=>({page_url:pageUrl(row.productId),page_unique:row.productId}));
  if(!items.length||items.length>limit||rows.some(r=>!r.id||!r.productId))return 400;
  try {
    const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({items})});
    if(response.status!==200)return response.status;
    return (await response.json()).message==='success'?200:502;
  }catch{return 503;}
}
function advance(job,total,status,now){
  if(status===200){
    const offset=Math.min(job.offset+limit,total);
    return {offset,state:offset===total?'accepted':'pending',attempts:0,next:now+5000,status};
  }
  const attempts=job.attempts+1;
  const retry=attempts<7 && (status>=500 || status===408 || status===429);
  return {...job,status,attempts,state:retry?'pending':'failed',
    next:now+Math.min(3600000,60000*2**(attempts-1))};
}
// PriceBatch is the transactional outbox: no delivery before commit or on preview.
// Reserve one chunk under a DB-wide lock. Never hold a transaction during HTTP.
async function claim(db){
  return db.$transaction(async tx=>{
    const [lock]=await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(574370,63) AS acquired`;
    if(!lock.acquired)return null;
    const now=Date.now();
    const [batch]=await tx.$queryRaw`
      SELECT id,payload FROM "PriceBatch"
      WHERE payload->'torob'->>'state'='pending'
        AND (payload->'torob'->>'next')::bigint <= ${now}
        AND NOT EXISTS (SELECT 1 FROM "PriceBatch"
          WHERE (payload->'torob'->>'sentAt')::bigint > ${now-5000})
      ORDER BY "createdAt",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if(!batch)return null;
    const job=batch.payload.torob;
    job.next=now+60000;
    job.sentAt=now;
    await tx.priceBatch.update({where:{id:batch.id},data:{payload:batch.payload}});
    return batch;
  });
}
async function deliver(db,env=process.env,send=fetch){
  if(!configured(env))return;
  const batch=await claim(db);
  if(!batch)return;
  const {torob:job}=batch.payload;
  const rows=[...new Map(batch.payload.rows.map(r=>[r.productId,r])).values()];
  const status=await notify(rows.slice(job.offset,job.offset+limit),env.TOROB_PRODUCT_WEBHOOK_TOKEN,send);
  const updated=advance(job,rows.length,status,Date.now());
  updated.sentAt=job.sentAt;
  await db.priceBatch.updateMany({where:{id:batch.id,payload:{path:['torob','sentAt'],equals:job.sentAt}},
    data:{payload:{...batch.payload,torob:updated}}});
  if(updated.state==='failed')console.warn('Torob webhook needs review',batch.id,status);
}
function start(db){
  if(!configured())return;
  let busy=false;
  setInterval(async()=>{
    if(busy)return;
    busy=true;
    try{await deliver(db);}catch{console.warn('Torob queue temporarily unavailable');}
    finally{busy=false;}
  },5500).unref();
}
module.exports={configured,enqueue,notify,advance,deliver,start};
