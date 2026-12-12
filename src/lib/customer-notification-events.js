'use strict';
const templateVariables = {
  PAID: 'KAVENEGAR_INVOICE_TEMPLATE', AWAITING_REVIEW: 'KAVENEGAR_EVIDENCE_TEMPLATE',
  RECEIPT_REJECTED: 'KAVENEGAR_RECEIPT_REJECTED_TEMPLATE', SHIPPED: 'KAVENEGAR_ORDER_SHIPPED_TEMPLATE',
  CANCELLED: 'KAVENEGAR_ORDER_CANCELLED_TEMPLATE', REFUND_CONFIRMED: 'KAVENEGAR_REFUND_CONFIRMED_TEMPLATE',
};
const approvedTemplates = {
  PAID: 'motifPaymentConfirmed', AWAITING_REVIEW: 'motifReceiptReceived',
  RECEIPT_REJECTED: 'motifReceiptRejected', SHIPPED: 'motifOrderShipped',
  CANCELLED: 'motifOrderCancelled', REFUND_CONFIRMED: 'motifRefundConfirmed',
};
function currentNotification(kind, order) {
  if (!order) return false;
  const payment = order.payment, card = payment?.cardTransfer, refund = order.refundConfirmation;
  const paid = payment?.isSuccessful === true;
  switch (kind) {
    case 'PAID': return paid && !refund;
    case 'AWAITING_REVIEW': return !paid && !refund && Boolean(card && !card.reviewedAt && !card.rejected && order.status !== 'CANCELED');
    case 'RECEIPT_REJECTED': return !paid && !refund && order.status === 'CANCELED' && Boolean(card?.reviewedAt && card.rejected);
    case 'SHIPPED': return paid && !refund && ['SHIPPED', 'DELIVERED'].includes(order.status) &&
      Boolean(order.carrier && order.shipmentTrackingCode && ['POST_PISHTAZ', 'COORDINATED_COURIER'].includes(order.dispatchMethod));
    // Card rejection has its own message, never also send cancellation.
    case 'CANCELLED': return order.status === 'CANCELED' && !paid && !card && !refund;
    case 'REFUND_CONFIRMED': return paid && Boolean(refund && refund.paymentId === payment.id &&
      refund.amount === payment.amount && refund.amount === order.totalPrice && refund.confirmedAt);
    default: return false;
  }
}
module.exports = { templateVariables, approvedTemplates, currentNotification };
