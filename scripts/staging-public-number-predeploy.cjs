'use strict';
// Explicit manual maintenance only; never invoked by startup, builds or CI.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const SOURCE = 'b3e07fe6eb28d265373d7f7663b5ea06995ca79d';
const FILES = {
  "prisma/migrations/20261221191500_price_batches/migration.sql": "60f729656643c7d13e8fc6a8b203a35359e932aa0d970ba6022c5ea85d563b32",
  "prisma/schema.prisma": "3c5f7f73a39679ea52537284fb259235d2da6fbdb55ca73154ebc833f2fc2082",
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
  "prisma/migrations/20261212120000_customer_notification_events/migration.sql": "14ca6714815d9cb106247fd3a2833fddecf96456a5c895ee867f2ae8f96eda63",
  "prisma/migrations/20261218120000_torobpay/migration.sql": "77ea900be40dfbab901299d78b61907886f7535997969f801d350799ece1e435",
  "scripts/backfill-order-numbers.cjs": "5272871cba52a009af8e534fe4f885d29dff7619c06374bea537f60fea5bfcb5"
};
function identityKeys(env, mode) {
  const prefix=mode==='production'?'MOTIF_RELEASE_DB_':'MOTIF_TEST_DB_';
  return {host:env[prefix+'PRIVATE_HOST'],port:env[prefix+'PRIVATE_PORT'],name:env[prefix+'NAME']};
}
function guard(env, mode='staging') {
  if(!['staging','production'].includes(mode))throw Error('Unknown release target');
  const origin=mode==='production'?'https://motifdress.com':'https://test.motifdress.com';
  const expected=identityKeys(env,mode);
  if(env.MOTIF_STAGING_PRIVATE!==(mode==='production'?'false':'true') ||
    mode==='production' && env.NODE_ENV!=='production' ||
    env.ADMIN_ORIGIN!==origin || env.MOTIF_ACCOUNT_ORIGIN!==origin ||
    env.MOTIF_FIRST_DEPLOY_MIGRATE!=='false' || env.MOTIF_ZIBAL_REQUESTS_DISABLED!=='true' || env.MOTIF_TOROBPAY_ENABLED==='true' ||
    ['MOTIF_ACCOUNT_SMS_ENABLED','MOTIF_TRACKING_SMS_ENABLED','MOTIF_CUSTOMER_SMS_ENABLED'].some(k=>env[k]!=='false') ||
    !expected.host || !expected.port || !expected.name)throw Error('Release guard rejected settings');
  let target;try{target=new URL(env.DATABASE_URL);}catch{throw Error('Release guard rejected database');}
  if(!['postgres:','postgresql:'].includes(target.protocol)||target.hostname!==expected.host||
    (target.port||'5432')!==expected.port||decodeURIComponent(target.pathname.slice(1))!==expected.name||
    target.hash||[...target.searchParams.keys()].some(k=>k!=='sslmode'))throw Error('Release guard rejected database');
}
function checkHistory(rows, mode) {
  if(rows.some(r=>!r.finished_at&&!r.rolled_back_at))throw Error('Unresolved migration exists');
  const completed=rows.filter(r=>r.finished_at&&!r.rolled_back_at);
  const expected=Object.keys(FILES).filter(p=>p.endsWith('/migration.sql')).sort();
  if(!completed.length || mode==='staging' && completed.length<10)throw Error('Recorded baseline required; do not baseline automatically');
  for(let i=0;i<expected.length;i++){
    const file=expected[i],record=completed.find(r=>r.migration_name===file.split('/')[2]);
    if(i<completed.length && (!record||record.checksum!==FILES[file]) || i>=completed.length && record)throw Error('Migration history mismatch');
  }
  if(completed.some(r=>!expected.some(p=>p.split('/')[2]===r.migration_name)))throw Error('Unexpected migration history');
  return {completed:completed.length,pending:expected.slice(completed.length).map(p=>p.split('/')[2])};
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
  const argument=process.argv[2];
  if(!['--apply-motif-test','--check-motif-test','--apply-motif-production','--check-motif-production'].includes(argument))throw Error('Explicit release target and action required');
  const mode=argument.endsWith('production')?'production':'staging';
  guard(process.env,mode);
  const db = require('/app/node_modules/@prisma/client');
  const client = new db.PrismaClient();
  try {
    const [identity] = await client.$queryRaw`SELECT current_database() AS name`;
    if (identity.name !== identityKeys(process.env,mode).name) throw Error('Database identity mismatch');
    const rows = await client.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    const history=checkHistory(rows,mode);
    if(argument.startsWith('--check-')){console.log(JSON.stringify({target:mode,identity:'MATCHED',...history,sms:'ALL_OFF',paymentRequests:'DISABLED'}));return;}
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
module.exports = { guard, checkHistory, legacyAdapter, FILES, SOURCE };
if (require.main === module) apply().catch(error => {
  console.error(error.message && !error.message.includes('://') && !error.code ? error.message : 'Predeploy stopped; inspect privately');
  process.exitCode = 1;
});
