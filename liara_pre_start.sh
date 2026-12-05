#!/bin/sh
set -eu

if [ "${MOTIF_FIRST_DEPLOY_MIGRATE:-}" = "true" ]; then
  node <<'NODE'
const e = process.env;
const origin = 'https://test.motifdress.com';

function stop() {
  console.error('Migration blocked: staging settings or private database target do not match.');
  process.exit(1);
}

if (e.MOTIF_STAGING_PRIVATE !== 'true' ||
    e.ADMIN_ORIGIN !== origin ||
    e.MOTIF_ACCOUNT_ORIGIN !== origin ||
    e.MOTIF_ZIBAL_REQUESTS_DISABLED !== 'true' ||
    e.MOTIF_ZIBAL_PROVIDER ||
    e.MOTIF_TRACKING_SMS_ENABLED !== 'false' ||
    e.MOTIF_ACCOUNT_SMS_ENABLED !== 'false' ||
    e.MOTIF_CUSTOMER_SMS_ENABLED !== 'false' ||
    !e.MOTIF_TEST_DB_PRIVATE_HOST ||
    !e.MOTIF_TEST_DB_PRIVATE_PORT ||
    !e.MOTIF_TEST_DB_NAME) stop();

try {
  const db = new URL(e.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(db.protocol) ||
      db.hostname !== e.MOTIF_TEST_DB_PRIVATE_HOST ||
      (db.port || '5432') !== e.MOTIF_TEST_DB_PRIVATE_PORT ||
      decodeURIComponent(db.pathname.slice(1)) !== e.MOTIF_TEST_DB_NAME ||
      db.hash ||
      [...db.searchParams.keys()].some(key => key !== 'sslmode')) stop();
} catch {
  stop();
}
NODE

  npm --prefix /app run db:migrate:deploy
fi

# Deployment archives may explicitly request an isolated live-provider check.
# Normal source deployments have no marker and retain their existing startup.
if [ -f /app/.motif-admin-release-check ] && [ ! -f /tmp/motif-admin-release-check.passed ]; then
  node /app/scripts/verify-admin-release.cjs
  touch /tmp/motif-admin-release-check.passed
fi
