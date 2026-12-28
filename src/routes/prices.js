'use strict';
const {Router}=require('express');
const {catalog,execute,hash,check}=require('../lib/price-batch');
module.exports=db=>{
  const router=Router();
  const handle=fn=>async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try { res.json(await fn(req)); }
    catch(e) {
      if(e.priceStatus) return res.status(e.priceStatus).json({error:e.message});
      if(['P2034','P2002','P2025'].includes(e.code))
        return res.status(409).json({error:'تغییر هم‌زمان رخ داد. تاریخچه و فهرست را تازه کنید.'});
      next(e);
    }
  };
  const report=require('../lib/torob-shop').shopReader(db);
  router.post('/torob-report',handle(()=>report()));
  const discounts=require('../lib/discounts');
  router.get('/',handle(async()=>discounts.attach(db,await catalog(db),true)));
  router.post('/label',handle(req=>{
    check(req.is('application/json') && typeof req.body?.id==='string');
    return db.$transaction(tx=>discounts.toggle(tx,req.body),{isolationLevel:'Serializable'});
  }));
  router.get('/history',handle(async req=>{
    const cursor=req.query.cursor;
    check(cursor===undefined || typeof cursor==='string');
    const batches=await db.priceBatch.findMany({
      take:21,orderBy:[{createdAt:'desc'},{id:'desc'}],...(cursor?{cursor:{id:cursor},skip:1}:{})
    });
    const reversed=await db.priceBatch.findMany({where:{undoOf:{in:batches.map(b=>b.id)}},select:{undoOf:true}});
    return {more:batches.length>20,items:batches.slice(0,20).map(({id,createdAt,undoOf,payload})=>({
      id,createdAt,undoOf,undone:reversed.some(r=>r.undoOf===id),rows:payload.rows,rule:payload.rule,
      torob:payload.torob?.state||'off'
    }))};
  }));
  for(const action of ['preview','apply']) router.post('/'+action,handle(req=>{
    check(req.is('application/json') && req.body && (action==='apply' ? !!req.body.token : req.body.token===undefined));
    return db.$transaction(tx=>execute(tx,req.body,hash(req.adminSession.tokenHash).slice(0,16)),
      {isolationLevel:'Serializable',timeout:30000});
  }));
  return router;
};
