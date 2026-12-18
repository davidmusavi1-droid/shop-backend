'use strict';
const { randomUUID } = require('node:crypto');
const { checkoutPayload, redirectUrl } = require('./torob-client');
const { toRials } = require('./zibal');

const busy = () => Object.assign(Error('order unavailable'),{statusCode:409});
const active = ['PENDING','CANCELING','ADJUSTING'];
function service(db, gateway) {
  async function available(id, key) {
    const order = await db.order.findFirst({where:{id,status:'PENDING', payment:null,
      checkout:{requestKey:key,expiresAt:{gt:new Date()}}, invoice:{isNot:null}}});
    return order && await gateway.eligible(order.totalPrice) ? order.totalPrice : null;
  }

  async function start(id, key) {
    const totalPrice = await available(id,key);
    if (!totalPrice) throw busy();
    const transactionId = randomUUID();
    // Commit ownership before contacting CPG. A token timeout must never allow a second charge.
    const payload = await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id} FOR UPDATE`;
      const order=await tx.order.findFirst({where:{id,totalPrice,status:'PENDING',payment:null,
        checkout:{requestKey:key,expiresAt:{gt:new Date()}}},
        include:{checkout:true,invoice:true,items:{include:{product:{select:{title:true,productType:true}}}}}});
      if (!order) throw busy();
      const body=checkoutPayload(order,transactionId,gateway.origin);
      await tx.payment.create({data:{orderId:id,amount:totalPrice,authority:'TOROBPAY',
        torobPay:{create:{transactionId,state:'ISSUING'}}}});
      return body;
    });
    try {
      const result=await gateway.issue(payload);
      if (typeof result.paymentToken !== 'string' || !result.paymentToken) throw busy();
      const token=gateway.seal(result.paymentToken,transactionId);
      await db.torobPayment.update({where:{transactionId},data:{token,state:'PENDING'}});
      return redirectUrl(result.paymentPageUrl);
    } catch {
      await db.torobPayment.updateMany({where:{transactionId,state:'ISSUING'},data:{state:'REVIEW'}});
      throw busy();
    }
  }

  // Persist the operator's intent before network I/O so a lost response cannot restart fulfilment.
  async function cancel(id, reason, actor, returned) {
    if (!actor || typeof reason!=='string' || !reason.trim() || reason.length>300) throw busy();
    const tid=await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id} FOR UPDATE`;
      const p=await tx.payment.findUnique({where:{orderId:id},include:{torobPay:true,order:true}});
      const a=p?.torobPay;
      if (!a || !['PENDING','PAID'].includes(a.state) ||
          (['SHIPPED','DELIVERED'].includes(p.order.status) && returned!==true)) throw busy();
      const changed=await tx.torobPayment.updateMany({where:{paymentId:p.id,state:a.state},
        data:{state:'CANCELING',reason:reason.trim(),actor}});
      if (!changed.count) throw busy();
      return a.transactionId;
    });
    return reconcile(tid);
  }

  // A partial return reduces the original cart. Keep the sale invoice immutable.
  // Never resend an ambiguous update: status must prove the reduced amount first.
  async function partial(id, itemId, quantity, previous, reason, actor) {
    if (!actor || typeof itemId!=='string' || !Number.isSafeInteger(quantity) || quantity<=0 ||
        typeof reason!=='string' || !reason.trim() || reason.length>300) throw busy();
    const change=await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id} FOR UPDATE`;
      const o=await tx.order.findUnique({where:{id},include:{checkout:true,invoice:true,
        items:{include:{product:true}},payment:{include:{torobPay:true}}}});
      const a=o?.payment?.torobPay;
      if (!a || !o.payment.isSuccessful || o.status!=='DELIVERED' || a.state!=='PAID' ||
          (a.adjustment?.amount ?? toRials(o.totalPrice))!==previous) throw busy();
      const cart=checkoutPayload(o,a.transactionId,gateway.origin).cartList[0];
      const lines=a.adjustment?.lines || [];
      const item=o.items.find(i=>i.id===itemId);
      if (!item) throw busy();
      const next=[...lines,{id:item.variantId,quantity,reason,at:new Date().toISOString()}];
      for(const row of next){
        const line=cart.cartItems.find(i=>i.id===row.id);
        if (!line || line.count<row.quantity) throw busy();
        line.count-=row.quantity;
        cart.totalAmount-=line.amount*row.quantity;
      }
      cart.cartItems=cart.cartItems.filter(i=>i.count);
      if (!cart.cartItems.length || cart.totalAmount>=previous) throw busy();
      const adjustment={amount:cart.totalAmount,lines:next};
      const updated=await tx.torobPayment.updateMany({where:{paymentId:a.paymentId,state:'PAID'},
        data:{state:'ADJUSTING',adjustment,actor,reason}});
      if(!updated.count) throw busy();
      return {a,cart};
    });
    const {a,cart}=change;
    try {
      const token=gateway.open(a.token,a.transactionId);
      const old=await gateway.status(token);
      if(old.status==='SETTLE' && old.amount===previous && old.transactionId===a.transactionId)
        await gateway.reduce(token,cart.totalAmount,[cart],a.transactionId);
    } catch { /* only the next authenticated inquiry resolves an ambiguous update */ }
    return reconcile(a.transactionId);
  }

  async function reconcile(transactionId, manual=false) {
    return db.$transaction(async tx=>{
      const locked=await tx.$queryRaw`SELECT "paymentId" FROM "TorobPayment"
        WHERE "transactionId"=${transactionId} FOR UPDATE SKIP LOCKED`;
      if (!locked.length) return 'BUSY';
      const a=await tx.torobPayment.findUnique({where:{transactionId},
        include:{payment:{include:{order:true}}}});
      if (!active.includes(a.state) && !(manual && a.token && ['PAID','REVIEW'].includes(a.state))) return a.state;
      const p=a.payment, order=p.order, orderId=p.orderId;
      const save=async state=>{
        await tx.torobPayment.update({where:{transactionId},data:{state,checkedAt:new Date()}});
        return state;
      };
      if (order.totalPrice!==p.amount || p.authority!=='TOROBPAY' ||
          (!p.isSuccessful && order.status!=='PENDING')) return save('REVIEW');
      let status;
      try {
        const token=gateway.open(a.token,transactionId);
        const query=async()=>{
          const r=await gateway.status(token);
          if (r.transactionId!==transactionId || r.amount!==(a.adjustment?.amount ?? toRials(p.amount))) return 'MISMATCH';
          return r.status;
        };
        status=await query();
        const step=async op=>{
          await gateway.mutate(op,token,transactionId);
          return query();
        };
        if (a.state==='CANCELING') {
          if (['PENDING','VERIFY','SETTLE'].includes(status)) {
            const early=status==='PENDING' && Date.now()-a.createdAt.getTime()<1800000;
            status=await step(early?'revert':'cancel');
          }
        } else if (!p.isSuccessful) {
          // PENDING covers NEW, IPG and W_FOR_VERIFY. Only CPG can accept verify.
          if (status==='PENDING') status=await step('verify');
          if (status==='VERIFY') status=await step('settle');
        }
      } catch {
        return save(a.state);
      }
      if (status==='MISMATCH' || (p.isSuccessful && !['REVERT','SETTLE'].includes(status))) return save('REVIEW');
      if (a.state==='ADJUSTING' && status==='SETTLE') return save('PAID');
      if (manual && p.isSuccessful && a.state==='REVIEW' && status==='SETTLE') return save('PAID');
      if (status==='REVERT') {
        const shipped=['SHIPPED','DELIVERED'].includes(order.status);
        const changed=await tx.order.updateMany({where:{id:orderId,status:order.status,totalPrice:p.amount},
          data:{status:'CANCELED'}});
        if (!changed.count) throw busy();
        // Returned parcels require physical inspection before being relisted.
        if (!shipped) {
          const items=await tx.orderItem.findMany({where:{orderId},orderBy:{variantId:'asc'}});
          for(const i of items) await tx.variant.update({where:{id:i.variantId},data:{stock:{increment:i.quantity}}});
        }
        return save(p.isSuccessful?'REFUNDED':'CLOSED');
      }
      if (status==='SETTLE' && a.state!=='CANCELING' && !p.isSuccessful) {
        const changed=await tx.order.updateMany({where:{id:orderId,status:'PENDING',totalPrice:p.amount},
          data:{status:'PAID'}});
        if (!changed.count) throw busy();
        await tx.payment.update({where:{id:p.id},data:{isSuccessful:true,refId:transactionId}});
        return save('PAID');
      }
      return save(a.state);
    },{timeout:35000});
  }

  async function sweep() {
    await db.torobPayment.updateMany({where:{state:'ISSUING',createdAt:{lt:new Date(Date.now()-120000)}},
      data:{state:'REVIEW'}});
    const rows=await db.torobPayment.findMany({where:{state:{in:active},
      checkedAt:{lt:new Date(Date.now()-15000)}},orderBy:{checkedAt:'asc'},take:12});
    // Limit parallel connections and let independent payments progress during a slow inquiry.
    for(let i=0;i<rows.length;i+=3) {
      await Promise.allSettled(rows.slice(i,i+3).map(row=>reconcile(row.transactionId)));
    }
  }
  return {available,start,reconcile,cancel,partial,sweep};
}
module.exports={ service };
