'use strict';
const {guard}=require('./tabler-local-server.cjs');
async function prepare(db){
 guard();
 const [identity]=await db.$queryRaw`SELECT current_database() AS name,current_user AS role`;
 if(identity.name!=='motif_smart_test'||identity.role!=='motif_smart_test')throw Error('Local database identity mismatch');
 const fs=require('node:fs');
 const sql=fs.readFileSync('prisma/migrations/20261202090000_customer_commerce/migration.sql','utf8');
 const fn=sql.slice(sql.indexOf('CREATE FUNCTION'),sql.indexOf('CREATE TRIGGER')).replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION');
 await db.$executeRawUnsafe(fn);
 for(const [name,table,event]of [['motif_invoice_paid','Payment','UPDATE'],['motif_invoice_evidence','CardTransfer','INSERT']]){
  await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON "${table}"`);
  await db.$executeRawUnsafe(`CREATE TRIGGER ${name} AFTER ${event} ON "${table}" FOR EACH ROW EXECUTE FUNCTION motif_invoice_notification()`);
 }
 await db.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "ShippingTariff"')).replace(/COMMIT;\s*$/,''));
 // The existing status-history trigger is also needed by the local OMS.
 const history=fs.readFileSync('prisma/migrations/20261130180000_oms_history/migration.sql','utf8');
 const triggerStart=history.indexOf('CREATE FUNCTION');
 await db.$executeRawUnsafe(history.slice(triggerStart,history.indexOf('CREATE TRIGGER')).replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION'));
 await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS motif_order_history_write ON "Order"');
 await db.$executeRawUnsafe('CREATE TRIGGER motif_order_history_write AFTER INSERT OR UPDATE ON "Order" FOR EACH ROW EXECUTE FUNCTION motif_order_history()');
}
module.exports={prepare};
if(require.main===module){const db=require('../src/lib/prisma');prepare(db).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());}
