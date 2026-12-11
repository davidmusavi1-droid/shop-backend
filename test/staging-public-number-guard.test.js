'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {guard,FILES}=require('../scripts/staging-public-number-predeploy.cjs');
const env={MOTIF_STAGING_PRIVATE:'true',ADMIN_ORIGIN:'https://test.motifdress.com',MOTIF_ACCOUNT_ORIGIN:'https://test.motifdress.com',MOTIF_FIRST_DEPLOY_MIGRATE:'false',MOTIF_ZIBAL_REQUESTS_DISABLED:'true',MOTIF_ACCOUNT_SMS_ENABLED:'false',MOTIF_TRACKING_SMS_ENABLED:'false',MOTIF_CUSTOMER_SMS_ENABLED:'false',MOTIF_TEST_DB_PRIVATE_HOST:'fixture.invalid',MOTIF_TEST_DB_PRIVATE_PORT:'5432',MOTIF_TEST_DB_NAME:'fixture',DATABASE_URL:'postgresql://fixture:fixture@fixture.invalid:5432/fixture'};
test('predeploy accepts matching staging identity and rejects unsafe variations without connecting',()=>{
 assert.doesNotThrow(()=>guard(env));
 for(const [key,value]of [['ADMIN_ORIGIN','https://motifdress.com'],['MOTIF_STAGING_PRIVATE','false'],['MOTIF_FIRST_DEPLOY_MIGRATE','true'],['MOTIF_ZIBAL_REQUESTS_DISABLED','false'],['MOTIF_ACCOUNT_SMS_ENABLED','true'],['MOTIF_TRACKING_SMS_ENABLED','true'],['MOTIF_CUSTOMER_SMS_ENABLED','true'],['DATABASE_URL','postgresql://fixture:fixture@other.invalid:5432/fixture'],['DATABASE_URL',env.DATABASE_URL+'?schema=other']])assert.throws(()=>guard({...env,[key]:value}));
});
test('predeploy pins every SQL migration and schema byte to the reviewed package',()=>{
 const fs=require('node:fs'),crypto=require('node:crypto');for(const [file,hash]of Object.entries(FILES))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,file);
 assert.equal(Object.keys(FILES).filter(p=>p.endsWith('/migration.sql')).length,10);
});
