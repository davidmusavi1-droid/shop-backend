'use strict';
const { publicNumber } = require('../src/lib/order-reference');
const { templateVariables, approvedTemplates, currentNotification } = require('../src/lib/customer-notification-events');
// Never run during startup or migration. Requires separate delivery authorization.
async function deliver(db, env = process.env, transport = fetch) {
  if (env.MOTIF_CUSTOMER_SMS_ENABLED !== 'true') return { disabled: true };
  const templates = Object.fromEntries(Object.entries(templateVariables).map(([kind,key])=>[kind,env[key]]));
  if (!/^[a-z0-9]{20,256}$/i.test(env.KAVENEGAR_API_KEY || '') ||
      Object.entries(templates).some(([kind,value]) => value && value !== approvedTemplates[kind])) {
    throw Error('Notification templates are not configured');
  }
  const rows = await db.customerNotification.findMany({
    where: { state: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 20,
  });
  for (const row of rows) {
    const order = await db.order.findUnique({
      where: { id: row.orderId }, include: { invoice: true, checkout: true, refundConfirmation: {select:{paymentId:true,amount:true,confirmedAt:true}}, payment: { include: { cardTransfer: true } } },
    });
    const current = currentNotification(row.kind, order);
    const recipient = order?.accountPhone || order?.checkout?.phone;
    if (!current || !order?.invoice || !publicNumber.test(order?.publicNumber || '') ||
        !/^09[0-9]{9}$/.test(row.phone) || recipient !== row.phone) {
      await db.customerNotification.updateMany({where: {id: row.id, state: 'PENDING'}, data: {state: 'REVIEW'}});
      continue;
    }
    // Missing templates remain queued. Never fall back to another event's template.
    if (!/^[a-z0-9-]{1,100}$/i.test(templates[row.kind] || '')) continue;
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
