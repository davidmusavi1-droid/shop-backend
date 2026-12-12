'use strict';
// Isolated PostgreSQL engine only. No DATABASE_URL or external connection is used.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require(process.env.MOTIF_QA_PGLITE_MODULE||'@electric-sql/pglite');
const {backfill}=require('../scripts/backfill-order-numbers.cjs');
let passed=0;
const ok=name=>{passed++;console.log('PASS '+name);};
(async()=>{
 const db=new PGlite();await db.waitReady;
 const migrations=fs.readdirSync('prisma/migrations').filter(x=>/^\d/.test(x)&&x<='20261211120000_public_order_numbers').sort();
 const last=migrations.pop();assert.equal(last,'20261211120000_public_order_numbers');
 for(const name of migrations)await db.exec(fs.readFileSync('prisma/migrations/'+name+'/migration.sql','utf8'));
 await db.exec(`INSERT INTO "Customer"(id,"fullName",phone) VALUES('qa','Fixture','09000000000');
 INSERT INTO "Order"(id,"customerId","totalPrice","updatedAt") VALUES('legacy-guest','qa',5000,NOW()),('legacy-no-invoice','qa',5000,NOW());
 INSERT INTO "CheckoutReservation"("orderId","requestKey","requestHash","fullName",phone,address,province,city,"postalCode","shippingFee","expiresAt")
 VALUES('legacy-guest','qa-key','qa-hash','Fixture','09000000000','Fixture','Fixture','Fixture','0000000000',0,NOW());
 INSERT INTO "OrderInvoice"("orderId",snapshot) VALUES('legacy-guest','{}');
 INSERT INTO "Payment"(id,"orderId",amount,"isSuccessful") VALUES('historical-paid','legacy-guest',5000,true);`);
 await db.exec(fs.readFileSync('prisma/migrations/'+last+'/migration.sql','utf8'));
 ok('full existing migration chain plus new migration execute on isolated PostgreSQL');
 const scalar=async sql=>(await db.query(sql)).rows[0].value;
 assert.equal(await scalar('SELECT count(*)::int AS value FROM "CustomerNotification"'),0);
 const countHistory=await scalar('SELECT count(*)::int AS value FROM "OrderEvent"');
 const adapter={
  $executeRawUnsafe:async sql=>(await db.query(sql)).affectedRows,
  order:{count:async()=>scalar('SELECT count(*)::int AS value FROM "Order" WHERE "publicNumber" IS NULL')}
 };
 assert.deepEqual(await backfill(adapter),{updated:2,remaining:0});
 const legacy=(await db.query('SELECT id,"publicNumber" FROM "Order" ORDER BY id')).rows;
 assert.equal(legacy.length,2);for(const row of legacy)assert.match(row.publicNumber,/^MTF[0-9]{8}$/);
 assert.deepEqual(await backfill(adapter),{updated:0,remaining:0});assert.deepEqual((await db.query('SELECT id,"publicNumber" FROM "Order" ORDER BY id')).rows,legacy);
 assert.equal(await scalar('SELECT count(*)::int AS value FROM "OrderEvent"'),countHistory);
 assert.equal(await scalar('SELECT count(*)::int AS value FROM "CustomerNotification"'),0);
 ok('resumable legacy backfill preserves UUIDs, status history and empty outbox');
 await Promise.all(Array.from({length:1000},(_,i)=>db.query('INSERT INTO "Order"(id,"customerId","totalPrice","updatedAt") VALUES($1,\'qa\',5000,NOW())',[`new-${i}`])));
 assert.equal(await scalar('SELECT count(*)=count(DISTINCT "publicNumber") AND bool_and("publicNumber" ~ \'^MTF[0-9]{8}$\') AS value FROM "Order"'),true);
 ok('1000 queued inserts allocate unique eight-digit numbers (single PostgreSQL instance)');
 for(const expression of ["NULL","'MTF99999999'"]){await assert.rejects(db.exec('UPDATE "Order" SET "publicNumber"='+expression+" WHERE id='legacy-guest'"),/immutable/);}
 await assert.rejects(db.exec("INSERT INTO \"Order\"(id,\"customerId\",\"totalPrice\",\"updatedAt\",\"publicNumber\") VALUES('manual','qa',5000,NOW(),'MTF12345678')"),/allocated/);
 ok('assigned numbers cannot change or clear; client-supplied new numbers rejected');
 await db.exec(`INSERT INTO "OrderInvoice"("orderId",snapshot) VALUES('new-0','{}'),('new-1','{}'),('new-2','{}');
 UPDATE "Order" SET "accountPhone"='09000000000' WHERE id='new-2';
 INSERT INTO "CheckoutReservation"("orderId","requestKey","requestHash","fullName",phone,address,province,city,"postalCode","shippingFee","expiresAt")
 SELECT id,id,id,'Fixture','09000000000','Fixture','Fixture','Fixture','0000000000',0,NOW() FROM "Order" WHERE id IN ('new-0','new-1');
 INSERT INTO "Payment"(id,"orderId",amount,"isSuccessful") VALUES('paid-guest','new-0',5000,true),('receipt-guest','new-1',5000,false),('paid-account','new-2',5000,true),('paid-no-invoice','new-3',5000,true);
 INSERT INTO "CardTransfer"("paymentId","bankTrackingCode") VALUES('receipt-guest','123456789012');
 UPDATE "Payment" SET "isSuccessful"=true WHERE id IN ('paid-guest','paid-account');
 UPDATE "CardTransfer" SET "reviewedAt"=NULL WHERE "paymentId"='receipt-guest';`);
 const rows=(await db.query('SELECT "orderId",phone,kind,state FROM "CustomerNotification" ORDER BY "orderId"')).rows;
 assert.equal(rows.length,3);assert.equal(rows.filter(r=>r.kind==='PAID').length,2);assert.equal(rows.filter(r=>r.kind==='AWAITING_REVIEW').length,1);assert(rows.every(r=>r.phone==='09000000000'&&r.state==='PENDING'));
 ok('guest payment and receipt events plus account payment enqueue once; no invoice omitted');
 await db.exec("SELECT setval('motif_order_public_number_seq',99999999,true)");
 await assert.rejects(db.exec("INSERT INTO \"Order\"(id,\"customerId\",\"totalPrice\",\"updatedAt\") VALUES('exhausted','qa',5000,NOW())"),/maximum value/);
 ok('number range exhaustion fails safely instead of wrapping or duplicating');
 await db.close();console.log('TOTAL '+passed+' PASSED');
})().catch(error=>{console.error(error);process.exit(1);});
