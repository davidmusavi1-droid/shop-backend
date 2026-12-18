'use strict';
const { fail, MAX_AMOUNT } = require('./checkout');
const { uuid } = require('./order-tracking');

// Records a full refund already made outside MOTIF. Never initiates a transfer.
async function confirmRefund(db, orderId, input, actor) {
  if (!uuid.test(orderId || '') || !input ||
      Object.keys(input).some(k => !['amountTomans', 'bankReference', 'fundsReturned'].includes(k)) ||
      input.fundsReturned !== true || !Number.isSafeInteger(input.amountTomans) ||
      input.amountTomans <= 0 || input.amountTomans > MAX_AMOUNT ||
      typeof input.bankReference !== 'string' || !/^\d{8,40}$/.test(input.bankReference) ||
      !/^[A-Za-z0-9_-]{43}$/.test(actor || '')) throw fail(400, 'Refund evidence and explicit confirmation are required');
  try {
    return await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUnique({
        where: { id: orderId }, include: { payment: true, refundConfirmation: true },
      });
      if (!order) throw fail(404, 'Order not found');
      if (order.payment?.authority==='TOROBPAY') throw fail(409, 'Use TorobPay for returns');
      if (!order.payment?.isSuccessful || order.payment.amount !== order.totalPrice ||
          input.amountTomans !== order.payment.amount) throw fail(409, 'A verified full payment of the same amount is required');
      const previous = order.refundConfirmation;
      if (previous && (previous.amount !== input.amountTomans || previous.bankReference !== input.bankReference)) {
        throw fail(409, 'Different refund evidence is already recorded');
      }
      const record = previous || await tx.refundConfirmation.create({ data: {
        orderId, paymentId: order.payment.id, amount: input.amountTomans,
        bankReference: input.bankReference, confirmedBy: actor,
      } });
      return { publicNumber: order.publicNumber, amountTomans: record.amount, confirmedAt: record.confirmedAt };
    });
  } catch (error) {
    if (error.code === 'P2002') throw fail(409, 'Refund evidence is already used');
    throw error;
  }
}
module.exports = { confirmRefund };
