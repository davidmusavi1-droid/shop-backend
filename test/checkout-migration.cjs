'use strict';
const assert = require('node:assert/strict');
const { Prisma, PrismaClient } = require('@prisma/client');
const { releaseExpired } = require('../src/lib/checkout');
const { quote } = require('../src/lib/postpaid-shipping');

const target = new URL(process.env.DATABASE_URL);
const expectedDatabase = 'motif_schema_test';
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.username, expectedDatabase);
assert.equal(target.pathname, '/' + expectedDatabase);
assert.equal(target.search, '');

const missingTables = [
  'CheckoutReservation', 'ShippingSettings', 'CardTransferSettings', 'OrderTrackingChallenge',
  'ZibalAttempt', 'ZibalRetryGate', 'ZibalPaymentAttempt', 'ZibalAttemptEvent', 'ShippingTariffState',
  'OrderShippingSnapshot', 'ShippingOperations', 'ShippingMeasurement', 'ShippingPackingPlan',
  'CourierRequest', 'CourierOffer',
];
const db = new PrismaClient();

async function main() {
  const [identity] = await db.$queryRaw`SELECT current_database() AS name, current_user AS role`;
  assert.deepEqual(identity, { name: expectedDatabase, role: expectedDatabase });
  const migrations = await db.$queryRaw`
    SELECT migration_name FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  assert(migrations.some(row => row.migration_name === '20261204090000_checkout_shipping_compatibility'));
  const tables = await db.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = current_schema()
  `;
  for (const name of missingTables) assert(tables.some(row => row.tablename === name), name);
  for (const { name } of Prisma.dmmf.datamodel.models) {
    await db[name[0].toLowerCase() + name.slice(1)].findFirst();
  }
  await releaseExpired(db);
  process.env.MOTIF_COMMERCE_V2 = 'true';
  const customer = await db.customer.create({ data: { fullName: 'Synthetic', phone: '09000000001' } });
  const order = await db.order.create({ data: { customerId: customer.id, totalPrice: 5000000 } });
  const shipping = await quote(db, { province: 'البرز', city: 'کرج', postalCode: '1234567890' },
    [{ unitPrice: 5000000, quantity: 1 }], 'POST_PISHTAZ');
  assert.equal(shipping.shippingFee, 0);
  await db.orderShippingSnapshot.create({ data: {
    orderId: order.id, tariffId: shipping.tariffId, fee: 0, details: shipping.details,
  } });
  console.log(`PASS: ${missingTables.length} tables, ${Prisma.dmmf.datamodel.models.length} Prisma models, reservation cleanup and free postal threshold`);
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => db.$disconnect());
