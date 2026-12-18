'use strict';
const crypto = require('node:crypto');
const { toRials } = require('./zibal');

function checkoutPayload(order, transactionId, origin) {
  const c = order.checkout;
  const amount = toRials(order.totalPrice);
  const items = order.items.map(i => ({
    id: i.variantId, count: i.quantity, amount: toRials(i.unitPrice),
    name: i.product.title, category: i.product.productType || 'پوشاک', commissionType: 0,
  }));
  const shippingAmount = c.shippingFee * 10;
  if (!items.length || !items.every(i => Number.isSafeInteger(i.count) && i.count > 0) ||
      shippingAmount < 0 || items.reduce((n,i) => n+i.count*i.amount, shippingAmount) !== amount ||
      order.invoice?.snapshot?.totalPrice !== order.totalPrice) throw Error('invoice mismatch');
  return {
    transactionId, amount, paymentMethodTypeDto: 'ONLINE_CREDIT',
    returnURL: origin + '/api/torobpay/callback',
    customer_full_name: c.fullName, mobile: c.phone, registration_phone_number: order.accountPhone || c.phone,
    address: c.address, postalCode: c.postalCode, province: c.province, city: c.city,
    cartList: [{cartId: order.id, totalAmount: amount, shippingAmount, taxAmount: 0,
      isShipmentIncluded: shippingAmount > 0, isTaxIncluded: false, cartItems: items}],
  };
}

function gateway(env = process.env, send = fetch) {
  const {TOROBPAY_CLIENT_ID:id, TOROBPAY_SECRET:secret, TOROBPAY_USERNAME:username,
    TOROBPAY_PASSWORD:password, TOROBPAY_TOKEN_KEY:key, MOTIF_ACCOUNT_ORIGIN:origin} = env;
  if (![id,secret,username,password].every(Boolean) || !/^[a-f0-9]{64}$/i.test(key || '') ||
      !origin || !/^https:\/\/[a-z0-9.-]+$/.test(origin)) return null;
  const encryptionKey = Buffer.from(key,'hex');
  function seal(token, tid) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm',encryptionKey,iv);
    cipher.setAAD(Buffer.from(tid));
    const data = Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
  }
  function open(token, tid) {
    const data = Buffer.from(token,'base64');
    const cipher = crypto.createDecipheriv('aes-256-gcm',encryptionKey,data.subarray(0,12));
    cipher.setAAD(Buffer.from(tid));
    cipher.setAuthTag(data.subarray(12,28));
    return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8');
  }
  let access, expiry = 0, login;
  async function request(path, authorization, body) {
    const response = await send('https://cpg.torobpay.com/api/online/'+path,{
      method: body ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(4500),
      headers:{Authorization:authorization,'Content-Type':'application/json'},
      body:body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) expiry = 0;
    if (response.status !== 200) throw Error('gateway unavailable');
    return response.json();
  }
  async function call(path, body) {
    if (Date.now() >= expiry) {
      login ||= request('v1/oauth/token','Basic '+Buffer.from(id+':'+secret).toString('base64'),
        {username,password}).then(d=>{
          if (!d.access_token) throw Error('auth');
          access=d.access_token; expiry=Date.now()+3000000;
        }).finally(()=>{login=null;});
      await login;
    }
    const data = await request(path,'Bearer '+access,body);
    if (data.successful !== true || !data.response) throw Error('unconfirmed');
    return data.response;
  }
  const base='payment/v1/';
  return {
    origin, seal, open,
    eligible:async total => (await call('offer/v1/eligible?amount='+toRials(total))).eligible === true,
    issue:payload=>call(base+'token',payload),
    status:token=>call(base+'status?paymentToken='+encodeURIComponent(token)),
    reduce:async (paymentToken,amount,cartList,tid)=>{
      const result=await call(base+'update',{paymentToken,amount,cartList,paymentMethodTypeDto:'ONLINE_CREDIT'});
      if (result.transactionId!==tid) throw Error('update mismatch');
    },
    mutate:async (op,token,tid)=>{
      const result=await call(base+op,{paymentToken:token});
      if (result.transactionId !== tid) throw Error('transaction mismatch');
    },
  };
}

function redirectUrl(raw) {
  const u=new URL(raw);
  if (u.protocol!=='https:' || u.port || u.username || u.password ||
      !/(^|\.)torobpay\.com$/.test(u.hostname)) throw Error('invalid destination');
  return u.href;
}
module.exports={ gateway, checkoutPayload, redirectUrl };
