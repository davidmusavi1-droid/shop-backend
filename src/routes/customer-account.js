'use strict';
const express = require('express');
const { enabled } = require('../lib/commerce-v2');
const auth = require('../lib/customer-account');
const invoice = require('../lib/invoice');
function router(db) {
  const app = express.Router();
  app.use((req,res,next) => {
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'});
    if (!enabled()) return res.sendStatus(404);
    next();
  });
  const handle = action => async(req,res) => {
    try { await action(req,res); } catch(e) { res.status(e.statusCode || 503).json({error:e.statusCode ? e.message : 'حساب کاربری موقتاً در دسترس نیست'}); }
  };
  function accounts() {
    const config = auth.configuration();
    const mock = process.env.NODE_ENV==='test' && process.env.MOTIF_ACCOUNT_PROVIDER==='local-file' && config.origin==='https://127.0.0.1:4188';
    const provider = mock ? {async send({receptor,token}){
      require('node:fs').writeFileSync(require('node:path').resolve(__dirname,'../../.tabler-local/OTP.txt'),receptor+'\n'+token);
    }} : process.env.MOTIF_ACCOUNT_PROVIDER==='kavenegar' && process.env.MOTIF_ACCOUNT_SMS_ENABLED==='true'
      ? require('../lib/kavenegar').createKavenegarProvider({...process.env,MOTIF_TRACKING_PROVIDER:'kavenegar',MOTIF_TRACKING_SMS_ENABLED:'true',MOTIF_TRACKING_OTP_SECRET:config.secret,KAVENEGAR_TEMPLATE:process.env.KAVENEGAR_ACCOUNT_TEMPLATE}) : null;
    if (!provider) throw Object.assign(Error('ورود پیامکی هنوز فعال نشده است'),{statusCode:503});
    return {config, service:auth.createAccounts({db,provider,secret:config.secret})};
  }
  app.get('/session', handle(async(req,res) => res.json(await auth.requireCustomer(req,db))));
  app.post('/challenge', handle(async(req,res) => {
    const {config,service} = accounts(); auth.sameOrigin(req,config);
    res.status(202).json(await service.challenge(req.body?.phone, req.socket.remoteAddress || 'unknown'));
  }));
  app.post('/verify', handle(async(req,res) => {
    const {config,service} = accounts(); auth.sameOrigin(req,config);
    const session = await service.verify(req.body?.challengeId,req.body?.code);
    res.cookie(auth.COOKIE,session.token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:7*86400000});
    res.json({phone:session.phone,csrf:session.csrf});
  }));
  app.post('/logout', handle(async(req,res) => {
    await auth.requireCustomer(req,db);
    const {secret}=auth.configuration();
    await db.customerSession.deleteMany({where:{tokenHash:auth.digest(secret,'session:'+auth.tokenFrom(req))}});
    res.clearCookie(auth.COOKIE,{httpOnly:true,secure:true,sameSite:'lax',path:'/'});res.json({ok:true});
  }));
  app.get('/orders',handle(async(req,res) => {
    const {phone}=await auth.requireCustomer(req,db);
    const rows=await db.order.findMany({where:{accountPhone:phone},orderBy:[{createdAt:'desc'},{id:'desc'}],take:31,
      ...(req.query.after?{cursor:{id:String(req.query.after)},skip:1}:{}),
      select:{id:true,publicNumber:true,refundConfirmation:{select:{confirmedAt:true}},invoice:{select:{orderId:true}},createdAt:true,status:true,readyAt:true,totalPrice:true,shipmentTrackingCode:true,payment:{select:{isSuccessful:true,cardTransfer:{select:{rejected:true}}}}}});
    res.json({orders:rows.slice(0,30).map(o=>({id:o.id,publicNumber:o.publicNumber,invoiceAvailable:Boolean(o.invoice),createdAt:o.createdAt,status:o.status==='PROCESSING'&&o.readyAt?'READY':o.status,totalPrice:o.totalPrice,trackingCode:o.shipmentTrackingCode,paymentState:invoice.invoiceState(o)})),next:rows.length>30?rows[29].id:null});
  }));
  app.get('/orders/:id/payment-context',handle(async(req,res)=>{
    const {phone}=await auth.requireCustomer(req,db);
    const r=await db.checkoutReservation.findFirst({where:{orderId:req.params.id,order:{accountPhone:phone}},include:{order:{include:{payment:{include:{cardTransfer:true}}}}}});
    if(!r)return res.sendStatus(404);
    if(r.order.status!=='PENDING'||r.order.payment?.cardTransfer)return res.status(409).json({error:'این سفارش در مرحله ادامه پرداخت نیست؛ وضعیت فاکتور را بررسی کنید'});
    res.json({number:r.orderId,publicNumber:r.order.publicNumber,key:r.requestKey,total:r.order.totalPrice,expiry:r.expiresAt,hasPayment:Boolean(r.order.payment),status:r.order.status});
  }));
  return app;
}
module.exports = router;
