const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const hook = path.resolve(__dirname, '../liara_pre_start.sh');
const origin = 'https://test.motifdress.com';
const fixture = {
  MOTIF_FIRST_DEPLOY_MIGRATE: 'true',
  MOTIF_STAGING_PRIVATE: 'true',
  ADMIN_ORIGIN: origin,
  MOTIF_ACCOUNT_ORIGIN: origin,
  MOTIF_ZIBAL_REQUESTS_DISABLED: 'true',
  MOTIF_ZIBAL_PROVIDER: '',
  MOTIF_TRACKING_SMS_ENABLED: 'false',
  MOTIF_ACCOUNT_SMS_ENABLED: 'false',
  MOTIF_CUSTOMER_SMS_ENABLED: 'false',
  MOTIF_TEST_DB_PRIVATE_HOST: 'motif-test-db.internal',
  MOTIF_TEST_DB_PRIVATE_PORT: '5432',
  MOTIF_TEST_DB_NAME: 'postgres',
  DATABASE_URL: 'postgresql://fixture:secret-placeholder@motif-test-db.internal/postgres?sslmode=require',
};

test('Liara pre-start migrates only the configured private staging database', t => {
  const bin = mkdtempSync(path.join(tmpdir(), 'motif-pre-start-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(path.join(bin, 'npm'),
    '#!/bin/sh\nprintf "npm: %s\\n" "$*"\nexit "${MOCK_MIGRATION_EXIT:-0}"\n', { mode: 0o700 });
  const shell = process.env.MOTIF_TEST_SHELL || 'sh';
  function run(overrides) {
    const result = spawnSync(shell, [hook], {
      encoding: 'utf8',
      env: {
        ...process.env,
        ...fixture,
        PATH: bin + path.delimiter + path.dirname(process.execPath) + path.delimiter + process.env.PATH,
        MSYS2_ARG_CONV_EXCL: '*',
        ...overrides,
      },
    });
    assert.ifError(result.error);
    return result;
  }

  const disabled = run({ MOTIF_FIRST_DEPLOY_MIGRATE: '', ADMIN_ORIGIN: 'https://motifdress.com' });
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.doesNotMatch(disabled.stdout, /npm:/);

  const accepted = run();
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /npm: --prefix \/app run db:migrate:deploy/);
  assert.equal(run({ MOCK_MIGRATION_EXIT: '41' }).status, 41);

  for (const [key, value] of Object.entries({
    MOTIF_STAGING_PRIVATE: 'false',
    ADMIN_ORIGIN: 'https://motifdress.com',
    MOTIF_ACCOUNT_ORIGIN: 'https://motifdress.com',
    MOTIF_ZIBAL_REQUESTS_DISABLED: 'false',
    MOTIF_ZIBAL_PROVIDER: 'live',
    MOTIF_TRACKING_SMS_ENABLED: 'true',
    MOTIF_ACCOUNT_SMS_ENABLED: 'true',
    MOTIF_CUSTOMER_SMS_ENABLED: 'true',
    MOTIF_TEST_DB_PRIVATE_HOST: 'other-db.internal',
    MOTIF_TEST_DB_PRIVATE_PORT: '5433',
    MOTIF_TEST_DB_NAME: '',
  }).concat([['DATABASE_URL', fixture.DATABASE_URL + '&host=other-db.internal']])) {
    const blocked = run({ [key]: value });
    assert.equal(blocked.status, 1, key);
    assert.match(blocked.stderr, /Migration blocked/);
    assert.doesNotMatch(blocked.stdout, /npm:/);
    assert.doesNotMatch(blocked.stderr, /secret-placeholder/);
  }
});
