'use strict';
// Manual staging-only maintenance; never invoked by startup, builds or CI.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const SOURCE = 'c021e1b4f6687064b7f09ef74be0681f0769bb58';
const FILES = {
  "prisma/schema.prisma": "8392ce283bdf683f82298435bf366bd4d4b084ce04d13088b8cec1e797813644",
  "prisma/migrations/migration_lock.toml": "1db17a8d051aa136110736752c5e1f8b7ed92b6ea8e803112fbbe2497047c210",
  "prisma/migrations/20261106000000_baseline/migration.sql": "235235a83ba69fd9545d88c2bf62fd83d5845c24a17bb6a5b56e4223f60506dc",
  "prisma/migrations/20261106000100_product_structure/migration.sql": "c5c87b01a0612315fa96aca5a7be3326d0f77ba6a66f48cbf44616c000cfe43f",
  "prisma/migrations/20261107000000_fabric_categories/migration.sql": "c49c326235cf82d1024a40ee0e234c4181437f35575a6eea636cb46d622c2741",
  "prisma/migrations/20261107000100_admin_sessions/migration.sql": "8e5c749d22fbdd2edb4681c65550fd7a6f7dc85c410cdf283c2979569ff0dcf2",
  "prisma/migrations/20261111000000_c22_store/migration.sql": "aa12531663c0868028a17c93bd2556ae22313920979eb5efb05c4ee115287ce8",
  "prisma/migrations/20261130180000_oms_history/migration.sql": "f5281f1b4900a8373fbf3c929f46fd84525266c2be895822b9460e0d98d88987",
  "prisma/migrations/20261202090000_customer_commerce/migration.sql": "47a5edff4f1c2331ba99938c326d82604e6ec03f86bb6ab376075287665ac229",
  "prisma/migrations/20261203093000_store_fonts/migration.sql": "c2cdbe4676bb2b077360fa11633b03ab2b6b7c0f08209a3c4a67da46543057dc",
  "prisma/migrations/20261204090000_checkout_shipping_compatibility/migration.sql": "f77da80c9150686a8fb42847cc72a06f8338ce9d43baf00485b0ba32f5c0b889",
  "prisma/migrations/20261211120000_public_order_numbers/migration.sql": "233b2e0780b1978617f59a5c28c304331ff3fe3a91a6e7dbcf3b44ee23c63f34",
  "scripts/backfill-order-numbers.cjs": "5272871cba52a009af8e534fe4f885d29dff7619c06374bea537f60fea5bfcb5"
};
const NEW_MIGRATION = '20261211120000_public_order_numbers';
function guard(env) {
  const origin = 'https://test.motifdress.com';
  if (env.MOTIF_STAGING_PRIVATE !== 'true' || env.ADMIN_ORIGIN !== origin ||
      env.MOTIF_ACCOUNT_ORIGIN !== origin || env.MOTIF_FIRST_DEPLOY_MIGRATE !== 'false' ||
      env.MOTIF_ZIBAL_REQUESTS_DISABLED !== 'true' ||
      ['MOTIF_ACCOUNT_SMS_ENABLED', 'MOTIF_TRACKING_SMS_ENABLED', 'MOTIF_CUSTOMER_SMS_ENABLED'].some(k => env[k] !== 'false') ||
      !env.MOTIF_TEST_DB_PRIVATE_HOST || !env.MOTIF_TEST_DB_PRIVATE_PORT || !env.MOTIF_TEST_DB_NAME) {
    throw Error('Staging guard rejected settings');
  }
  let target;
  try { target = new URL(env.DATABASE_URL); } catch { throw Error('Staging guard rejected database'); }
  if (!['postgres:', 'postgresql:'].includes(target.protocol) || target.hostname !== env.MOTIF_TEST_DB_PRIVATE_HOST ||
      (target.port || '5432') !== env.MOTIF_TEST_DB_PRIVATE_PORT ||
      decodeURIComponent(target.pathname.slice(1)) !== env.MOTIF_TEST_DB_NAME || target.hash ||
      [...target.searchParams.keys()].some(k => k !== 'sslmode')) throw Error('Staging guard rejected database');
}
function legacyAdapter(client) {
  // The running release has an older generated Prisma Client without publicNumber.
  // Both the batch update and remaining count must use raw SQL until deployment.
  return {
    $executeRawUnsafe: statement => client.$executeRawUnsafe(statement),
    order: { count: async () => {
      const [row] = await client.$queryRaw`SELECT count(*)::int AS remaining FROM "Order" WHERE "publicNumber" IS NULL`;
      return row.remaining;
    } },
  };
}
async function apply() {
  if (process.argv[2] !== '--apply-motif-test') throw Error('Explicit staging apply argument required');
  guard(process.env);
  const db = require('/app/node_modules/@prisma/client');
  const client = new db.PrismaClient();
  try {
    const [identity] = await client.$queryRaw`SELECT current_database() AS name`;
    if (identity.name !== process.env.MOTIF_TEST_DB_NAME) throw Error('Database identity mismatch');
    const rows = await client.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    if (rows.some(row => !row.finished_at && !row.rolled_back_at)) throw Error('Unresolved migration exists');
    const completed = rows.filter(row => row.finished_at && !row.rolled_back_at);
    const expected = Object.keys(FILES).filter(p => p.endsWith('/migration.sql'));
    for (const file of expected.filter(p => !p.includes(NEW_MIGRATION))) {
      if (!completed.some(row => row.migration_name === file.split('/')[2] && row.checksum === FILES[file])) throw Error('Migration history mismatch');
    }
    if (completed.some(row => !expected.some(p => p.split('/')[2] === row.migration_name))) throw Error('Unexpected migration history');
    const already = completed.find(row => row.migration_name === NEW_MIGRATION);
    if (already && already.checksum !== FILES['prisma/migrations/' + NEW_MIGRATION + '/migration.sql']) throw Error('Migration checksum mismatch');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'motif-phase2-predeploy-'));
    for (const [file, digest] of Object.entries(FILES)) {
      const response = await fetch('https://raw.githubusercontent.com/davidmusavi1-droid/shop-backend/' + SOURCE + '/' + file,
        { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw Error('Pinned source unavailable');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Source checksum mismatch');
      const target = path.join(directory, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes);
    }
    const result = spawnSync(process.execPath, ['/app/node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', path.join(directory, 'prisma/schema.prisma')],
      { cwd: directory, env: process.env, encoding: 'utf8', timeout: 120000 });
    // Prisma output is intentionally not logged; do not print connection details.
    if (result.status !== 0 || result.error) throw Error('Migration failed; inspect private migration status before retrying');
    const numbers = await require(path.join(directory, 'scripts/backfill-order-numbers.cjs')).backfill(legacyAdapter(client));
    const [check] = await client.$queryRaw`SELECT count(*) FILTER (WHERE "publicNumber" IS NULL)::int AS missing,
      count(*) FILTER (WHERE "publicNumber" !~ '^MTF[0-9]{8}$')::int AS invalid,
      (count("publicNumber") - count(DISTINCT "publicNumber"))::int AS duplicates FROM "Order"`;
    if (check.missing || check.invalid || check.duplicates || numbers.remaining) throw Error('Number acceptance check failed');
    console.log(JSON.stringify({ migration: 'OK', backfill: numbers, numbers: check, sms: 'ALL_OFF', paymentRequests: 'DISABLED' }));
  } finally { await client.$disconnect(); }
}
module.exports = { guard, legacyAdapter, FILES, SOURCE };
if (require.main === module) apply().catch(error => {
  console.error(error.message && !error.message.includes('://') && !error.code ? error.message : 'Predeploy stopped; inspect privately');
  process.exitCode = 1;
});
