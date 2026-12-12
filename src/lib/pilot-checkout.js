// Recovery is limited to the configured single order, and the route requires
// an authenticated admin. Never accept an order ID or a request key from URL input.
async function pilotCheckout(prisma, live) {
  if (!live?.orderId || live.public) return null;
  const row = await prisma.checkoutReservation.findUnique({
    where: { orderId: live.orderId },
    include: { order: { include: {
      payment: { select: { isSuccessful: true } },
      items: { include: { product: { select: { title: true } } } },
    } } },
  });
  if (!row || row.order.totalPrice <= 0 || row.order.totalPrice > live.maxTomans) return null;
  return {
    number: row.orderId, publicNumber: row.order.publicNumber, key: row.requestKey, total: row.order.totalPrice,
    expiry: row.expiresAt, status: row.order.status,
    paid: row.order.payment?.isSuccessful === true,
    hasPayment: Boolean(row.order.payment),
    items: row.order.items.map(item => ({ productId: item.productId,
      variantId: item.variantId, title: item.product.title,
      quantity: item.quantity, unitPrice: item.unitPrice })),
  };
}

module.exports = { pilotCheckout };
