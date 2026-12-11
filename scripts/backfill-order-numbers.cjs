'use strict';
async function backfill(db) {
  let total = 0, changed;
  do {
    // Each batch commits independently; concurrent backfills skip locked rows.
    changed = await db.$executeRawUnsafe(`
      WITH batch AS (
        SELECT id FROM "Order" WHERE "publicNumber" IS NULL
        ORDER BY id LIMIT 250 FOR UPDATE SKIP LOCKED
      )
      UPDATE "Order" o SET "publicNumber" = NULL
      FROM batch WHERE o.id = batch.id AND o."publicNumber" IS NULL
    `);
    total += changed;
  } while (changed > 0);
  const remaining = await db.order.count({ where: { publicNumber: null } });
  return { updated: total, remaining };
}
module.exports = { backfill };
if (require.main === module) {
  if (process.argv[2] !== '--apply') {
    console.error('Usage: node scripts/backfill-order-numbers.cjs --apply');
    process.exitCode = 1;
  } else {
    const db = require('../src/lib/prisma');
    backfill(db).then(result => console.log(result)).catch(() => {
      console.error('Backfill failed; committed batches can safely be resumed');
      process.exitCode = 1;
    }).finally(() => db.$disconnect());
  }
}
