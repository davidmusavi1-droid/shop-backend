'use strict';
const express = require('express');
const { uuid } = require('../lib/order-tracking');
const owner = require('../lib/checkout-owner');

module.exports = function install(app, db, gateway = require('../lib/torob-client').gateway()) {
  if (!gateway) return;
  const service = require('../lib/torob-payment').service(db,gateway);
  const handle = fn => async (req,res)=>{
    res.set('Cache-Control','no-store');
    try { await fn(req,res); }
    catch (error) {
      const code=[400,403,404,409].includes(error.statusCode)?error.statusCode:503;
      res.status(code).json({error:'وضعیت سفارش را بررسی کنید. پرداخت را تکرار نکنید.'});
    }
  };
  app.post('/api/torobpay/callback', express.urlencoded({extended:false,limit:'2kb'}),handle(async(req,res)=>{
    const {transactionId,amount}=req.body || {};
    if (typeof transactionId!=='string' || !uuid.test(transactionId) || typeof amount!=='string' ||
        !/^\d{1,15}$/.test(String(amount))) return res.sendStatus(400);
    const row=await db.torobPayment.findUnique({where:{transactionId},select:{payment:{select:{amount:true}}}});
    if (!row || row.payment.amount*10!==Number(amount)) return res.sendStatus(400);
    // Browser state is only a wake-up signal. The tracking page authenticates independently.
    await service.reconcile(transactionId).catch(()=>{});
    res.redirect(303,'/tracking');
  }));
  for (const op of ['eligible','start']) {
    app.post('/api/torobpay/'+op+'/:id',handle(async(req,res)=>{
      if (process.env.MOTIF_TOROBPAY_ENABLED!=='true' || !require('../lib/commerce-v2').enabled() ||
          !require('../lib/checkout-access').publicCheckout()) return res.sendStatus(404);
      const id=req.params.id, key=req.get('Idempotency-Key');
      if (!uuid.test(id) || !key || !uuid.test(key)) return res.sendStatus(404);
      owner.sameOrigin(req);
      await owner.requireOrderPaymentOwner(req,db,id);
      if (op==='eligible') return res.json({eligible:Boolean(await service.available(id,key))});
      res.json({url:await service.start(id,key)});
    }));
  }
  app.post('/api/admin/oms/orders/:id/torobpay',require('../middleware/requireAdmin'),handle(async(req,res)=>{
    const {id}=req.params;
    if (!uuid.test(id) || req.get('Origin')!==gateway.origin || !req.is('application/json')) return res.sendStatus(403);
    const {reason,confirmed,returned,action}=req.body;
    if (action==='sync') {
      const attempt=await db.torobPayment.findFirst({where:{payment:{orderId:id}}});
      if (!attempt) return res.sendStatus(404);
      return res.json({state:await service.reconcile(attempt.transactionId,true)});
    }
    if (action==='partial' && confirmed===true && returned===true) {
      const {itemId,quantity,previous}=req.body;
      return res.json({state:await service.partial(id,itemId,quantity,previous,reason,req.adminSession?.tokenHash)});
    }
    if (action!=='cancel' || confirmed!==true) return res.sendStatus(400);
    res.json({state:await service.cancel(id,reason,req.adminSession?.tokenHash,returned)});
  }));
  let running=false;
  const timer=setInterval(async()=>{
    if (running) return;
    running=true;
    try { await service.sweep(); }
    catch { console.error('TorobPay reconciliation unavailable'); }
    finally { running=false; }
  },20000);
  timer.unref();
  return timer;
};
