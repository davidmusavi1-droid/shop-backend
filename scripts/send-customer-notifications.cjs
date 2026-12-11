'use strict';
const { publicNumber } = require('../src/lib/order-reference');
// Never run during startup or migration. Requires separate delivery authorization.
async function deliver(db, env = process.env, transport = fetch) {
  if (env.MOTIF_CUSTOMER_SMS_ENABLED !== 'true') return { disabled: true };
  const templates = { PAID: env.KAVENEGAR_INVOICE_TEMPLATE, AWAITING_REVIEW: env.KAVENEGAR_EVIDENCE_TEMPLATE };
  if (!/^[a-z0-9]{20,256}$/i.test(env.KAVENEGAR_API_KEY || '') ||
      Object.values(templates).some(value => !/^[a-z0-9-]{1,100}$/i.test(value || ''))) {
    throw Error('Notification templates are not configured');
  }
  const rows = await db.customerNotification.findMany({
    where: { state: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 20,
  });
  for (const row of rows) {
    const order = await db.order.findUnique({
      where: { id: row.orderId }, include: { invoice: true, checkout: true, payment: { include: { cardTransfer: true } } },
    });
    const card = order?.payment?.cardTransfer;
    const current = row.kind === 'PAID' ? order?.payment?.isSuccessful === true
      : row.kind === 'AWAITING_REVIEW' && order?.payment?.isSuccessful !== true &&
        card && !card.reviewedAt && !card.rejected && order.status !== 'CANCELED';
    const recipient = order?.accountPhone || order?.checkout?.phone;
    if (!current || !order?.invoice || !publicNumber.test(order?.publicNumber || '') ||
        !/^09[0-9]{9}$/.test(row.phone) || recipient !== row.phone) {
      await db.customerNotification.updateMany({where: {id: row.id, state: 'PENDING'}, data: {state: 'REVIEW'}});
      continue;
    }
    const claimed = await db.customerNotification.updateMany({where: {id: row.id, state: 'PENDING'}, data: {state: 'SENDING'}});
    if (!claimed.count) continue;
    try {
      const response = await transport('https://api.kavenegar.com/v1/' + env.KAVENEGAR_API_KEY + '/verify/lookup.json', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({receptor: row.phone, token: order.publicNumber, template: templates[row.kind], type: 'sms'}).toString(),
      });
      const data = await response.json();
      if (!response.ok || data?.return?.status !== 200 || !Array.isArray(data.entries) ||
          data.entries.length !== 1 || !Number.isSafeInteger(data.entries[0].messageid) || data.entries[0].messageid <= 0) {
        throw Error('Provider failed');
      }
      await db.customerNotification.update({where: {id: row.id}, data: {state: 'SENT', sentAt: new Date()}});
    } catch {
      // An uncertain send might already incur a charge. Never automatically retry.
      await db.customerNotification.updateMany({where: {id: row.id, state: 'SENDING'}, data: {state: 'REVIEW'}});
    }
  }
  return {processed: rows.length};
}
module.exports = { deliver };
if (require.main === module) {
  const db = require('../src/lib/prisma');
  deliver(db).then(result => console.log(result)).catch(() => {
    console.error('Notification delivery requires review'); process.exitCode = 1;
  }).finally(() => db.$disconnect());
}
