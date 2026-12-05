'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {assertStaging}=require('../scripts/staging-checkout.cjs');
const origin='https://test.motifdress.com';
const config={DATABASE_URL:'postgresql://qa@motif-test-db:5432/postgres',ADMIN_ORIGIN:origin,MOTIF_ACCOUNT_ORIGIN:origin,
  MOTIF_STAGING_PRIVATE:'true',MOTIF_COMMERCE_V2:'true',MOTIF_ZIBAL_REQUESTS_DISABLED:'true',MOTIF_TRACKING_SMS_ENABLED:'false',
  MOTIF_ACCOUNT_SMS_ENABLED:'false',MOTIF_CUSTOMER_SMS_ENABLED:'false',LIARA_APP_NAME:'motif-test'};
test('console simulation is restricted to the private test database and disabled providers',()=>{
  assert.doesNotThrow(()=>assertStaging(config));
  for(const override of [{DATABASE_URL:'postgresql://qa@motif-db/postgres'},{DATABASE_URL:'postgresql://qa@motif-test-db/postgres?host=motif-db'},
    {DATABASE_URL:'postgresql://qa@motif-test-db/other'},{LIARA_APP_NAME:'motif-backend'},{ADMIN_ORIGIN:'https://motifdress.com'},
    {MOTIF_STAGING_PRIVATE:'false'},{MOTIF_ZIBAL_REQUESTS_DISABLED:'false'},{MOTIF_ZIBAL_PROVIDER:'live'},
    {MOTIF_TRACKING_SMS_ENABLED:'true'},{MOTIF_ACCOUNT_SMS_ENABLED:'true'},{MOTIF_CUSTOMER_SMS_ENABLED:'true'}]){
    assert.throws(()=>assertStaging({...config,...override}));
  }
});
