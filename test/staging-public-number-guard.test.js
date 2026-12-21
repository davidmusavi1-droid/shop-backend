'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {guard,FILES}=require('../scripts/staging-public-number-predeploy.cjs');
const env={MOTIF_STAGING_PRIVATE:'true',ADMIN_ORIGIN:'https://test.motifdress.com',MOTIF_ACCOUNT_ORIGIN:'https://test.motifdress.com',MOTIF_FIRST_DEPLOY_MIGRATE:'false',MOTIF_ZIBAL_REQUESTS_DISABLED:'true',MOTIF_ACCOUNT_SMS_ENABLED:'false',MOTIF_TRACKING_SMS_ENABLED:'false',MOTIF_CUSTOMER_SMS_ENABLED:'false',MOTIF_TEST_DB_PRIVATE_HOST:'fixture.invalid',MOTIF_TEST_DB_PRIVATE_PORT:'5432',MOTIF_TEST_DB_NAME:'fixture',DATABASE_URL:'postgresql://fixture:fixture@fixture.invalid:5432/fixture'};
test('predeploy accepts matching staging identity and rejects unsafe variations without connecting',()=>{
 assert.doesNotThrow(()=>guard(env));
 for(const [key,value]of [['ADMIN_ORIGIN','https://motifdress.com'],['MOTIF_TOROBPAY_ENABLED','true'],['MOTIF_STAGING_PRIVATE','false'],['MOTIF_FIRST_DEPLOY_MIGRATE','true'],['MOTIF_ZIBAL_REQUESTS_DISABLED','false'],['MOTIF_ACCOUNT_SMS_ENABLED','true'],['MOTIF_TRACKING_SMS_ENABLED','true'],['MOTIF_CUSTOMER_SMS_ENABLED','true'],['DATABASE_URL','postgresql://fixture:fixture@other.invalid:5432/fixture'],['DATABASE_URL',env.DATABASE_URL+'?schema=other']])assert.throws(()=>guard({...env,[key]:value}));
});
test('predeploy pins every SQL migration and schema byte to the reviewed package',()=>{
 const fs=require('node:fs'),crypto=require('node:crypto');for(const [file,hash]of Object.entries(FILES))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')).digest('hex'),hash,file);
 assert.equal(Object.keys(FILES).filter(p=>p.endsWith('/migration.sql')).length,13);
});

test('backfill uses only raw SQL with an old Prisma Client lacking publicNumber metadata',async()=>{
 const {legacyAdapter}=require('../scripts/staging-public-number-predeploy.cjs');
 const {backfill}=require('../scripts/backfill-order-numbers.cjs');let batches=0,counts=0;
 const oldClient={$executeRawUnsafe:async()=>batches++===0?1:0,$queryRaw:async()=>{counts++;return [{remaining:0}];}};
 Object.defineProperty(oldClient,'order',{get(){throw Error('Old ORM must not see the new field');}});
 assert.deepEqual(await backfill(legacyAdapter(oldClient)),{updated:1,remaining:0});assert.equal(counts,1);
});
test('production predeploy requires an explicit independent production identity and all sends off',()=>{
 const production={...env,NODE_ENV:'production',ADMIN_ORIGIN:'https://motifdress.com',MOTIF_ACCOUNT_ORIGIN:'https://motifdress.com',MOTIF_STAGING_PRIVATE:'false',MOTIF_RELEASE_DB_PRIVATE_HOST:'fixture.invalid',MOTIF_RELEASE_DB_PRIVATE_PORT:'5432',MOTIF_RELEASE_DB_NAME:'fixture'};
 assert.doesNotThrow(()=>guard(production,'production'));
 assert.throws(()=>guard(env,'production'));
 assert.throws(()=>guard({...production,MOTIF_RELEASE_DB_PRIVATE_HOST:'other.invalid'},'production'));
 assert.throws(()=>guard({...production,MOTIF_CUSTOMER_SMS_ENABLED:'true'},'production'));
 assert.throws(()=>guard({...production,NODE_ENV:'test'},'production'));
});
test('migration preflight accepts only a matching recorded prefix and never baselines implicitly',()=>{
 const {checkHistory}=require('../scripts/staging-public-number-predeploy.cjs');
 const entries=Object.entries(FILES).filter(([p])=>p.endsWith('/migration.sql')).sort();
 const rows=entries.map(([p,checksum])=>({migration_name:p.split('/')[2],checksum,finished_at:new Date(),rolled_back_at:null}));
 assert.equal(checkHistory(rows.slice(0,10),'staging').pending.length,3);
 assert.equal(checkHistory(rows.slice(0,9),'production').pending.length,4);
 assert.deepEqual(checkHistory(rows.slice(0,11),'production').pending,['20261218120000_torobpay','20261221191500_price_batches']);
 assert.throws(()=>checkHistory([],'production'));
 assert.throws(()=>checkHistory([rows[1]],'production'));
 assert.throws(()=>checkHistory([{...rows[0],checksum:'invalid'}],'production'));
 assert.throws(()=>checkHistory([...rows,{migration_name:'unknown',finished_at:null}],'production'));
});
