'use strict';
// Private Liara console only. No HTTP handler, gateway transport or SMS client.
const {randomInt} = require('node:crypto');
const {uuid} = require('../src/lib/order-tracking');
const {toRials} = require('../src/lib/zibal');
const {createOnlinePayment} = require('../src/lib/online-payment');
const {createRetryPayment} = require('../src/lib/online-payment-retry');

function assertStaging(env) {
  const origin='https://test.motifdress.com';
  const db=new URL(env.DATABASE_URL);
  if (!['postgres:','postgresql:'].includes(db.protocol) || db.hostname!=='motif-test-db' ||
      (db.port || '5432')!=='5432' || db.pathname!=='/postgres' || db.hash ||
      [...db.searchParams.keys()].some(k=>k!=='sslmode') ||
      env.ADMIN_ORIGIN!==origin || env.MOTIF_ACCOUNT_ORIGIN!==origin ||
      env.MOTIF_STAGING_PRIVATE!=='true' || env.MOTIF_COMMERCE_V2!=='true' ||
      env.MOTIF_ZIBAL_REQUESTS_DISABLED!=='true' || env.MOTIF_ZIBAL_PROVIDER ||
      ['MOTIF_TRACKING_SMS_ENABLED','MOTIF_ACCOUNT_SMS_ENABLED','MOTIF_CUSTOMER_SMS_ENABLED'].some(k=>env[k]!=='false') ||
      (env.LIARA_APP_NAME && env.LIARA_APP_NAME!=='motif-test')) {
    throw Error('Private motif-test / motif-test-db with payments and SMS disabled is required.');
  }
}

// No customer fields, bank data, cookie or order recovery key in diagnostic output.
async function inspect(db,id) {
  return db.$transaction(async tx=>{
    const row=await tx.order.findUniqueOrThrow({where:{id},select:{status:true,totalPrice:true,
      checkout:{select:{expiresAt:true,shippingFee:true}},payment:{select:{isSuccessful:true,cardTransfer:{select:{reviewedAt:true,rejected:true}}}},
      items:{select:{quantity:true,unitPrice:true,product:{select:{productCode:true}},variant:{select:{id:true,stock:true}}}}}});
    const lines=[];
    for(const item of row.items){
      const held=await tx.orderItem.aggregate({where:{variantId:item.variant.id,order:{status:'PENDING',checkout:{isNot:null}}},_sum:{quantity:true}});
      lines.push({code:item.product.productCode,ordered:item.quantity,unitPrice:item.unitPrice,sellable:item.variant.stock,
        pendingReserved:held._sum.quantity || 0});
    }
    const settings=await tx.cardTransferSettings.findUnique({where:{id:'default'},select:{enabled:true}});
    return {checkedAt:new Date(),id,status:row.status,paid:row.payment?.isSuccessful===true,
      awaitingReceiptReview:Boolean(row.payment?.cardTransfer && !row.payment.cardTransfer.reviewedAt),
      expiresAt:row.checkout?.expiresAt,shippingFee:row.checkout?.shippingFee,total:row.totalPrice,cardEnabled:settings?.enabled===true,lines};
  },{isolationLevel:'RepeatableRead'});
}

async function simulate(db,id,retryEnabled) {
  const marker=await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id} FOR UPDATE`;
    const order=await tx.order.findUniqueOrThrow({where:{id},include:{checkout:true,payment:{include:{zibalAttempt:true}},
      items:{include:{product:{select:{title:true}}}},events:{where:{kind:'SIMULATION'},take:1}}});
    const existing=order.events[0];
    if(!order.checkout || order.checkout.fullName!=='MOTIF QA' || !order.items.length ||
       !order.items.every(i=>i.product.title.startsWith('MOTIF-QA-'))) throw Error('Use a new synthetic MOTIF-QA- product and recipient MOTIF QA.');
    if(order.payment && (!existing || !order.payment.zibalAttempt ||
      (order.payment.zibalAttempt.trackId && order.payment.zibalAttempt.trackId!==existing.trackingCode))) throw Error('An unrelated payment exists.');
    if(order.payment?.isSuccessful && existing)return {paid:true};
    if(order.status!=='PENDING' || order.checkout.expiresAt<=new Date())throw Error('An unexpired pending QA order is required.');
    const track=existing?.trackingCode || String(randomInt(100000000000,999999999999));
    if(!existing)await tx.orderEvent.create({data:{orderId:id,kind:'SIMULATION',current:'آزمون بدون واریز',actor:'STAGING_CONSOLE',trackingCode:track}});
    return {track,key:order.checkout.requestKey,amount:toRials(order.totalPrice)};
  });
  if(marker.paid)return {status:'PAID',simulated:true};
  let verified=false;
  const gateway={
    async request(amount){if(amount!==marker.amount)throw Error('Unexpected amount');return {result:100,trackId:marker.track};},
    async inquiry(track){if(track!==marker.track)throw Error('Unexpected track');return {result:100,status:verified?1:-1,amount:marker.amount};},
    async verify(track){if(track!==marker.track)throw Error('Unexpected track');verified=true;return {result:100,status:1,amount:marker.amount};},
    redirect:track=>String(track)
  };
  const flow=(retryEnabled?createRetryPayment:createOnlinePayment)(db,gateway);
  const started=await flow.start(id,marker.key);
  if(started.status==='OPEN' && started.url===marker.track){
    // Confirm the track is owned by this exact QA order before asking the settlement service to verify it.
    const owned=await db.zibalAttempt.findUnique({where:{trackId:marker.track},select:{payment:{select:{orderId:true}}}});
    if(owned?.payment.orderId!==id) throw Error('Unexpected track owner.');
    return {...await flow.verify(marker.track),simulated:true};
  }
  return {status:started.status,simulated:true};
}

async function main(){
  const [command,id]=process.argv.slice(2);
  if(!['inspect','simulate'].includes(command)||!uuid.test(id||''))throw Error('Usage: node scripts/staging-checkout.cjs inspect|simulate ORDER_UUID');
  assertStaging(process.env);
  const db=require('../src/lib/prisma');
  try {
    const [identity]=await db.$queryRaw`SELECT current_database() AS name`;
    if(identity.name!=='postgres')throw Error('Unexpected database');
    const result=command==='inspect'?await inspect(db,id):await simulate(db,id,process.env.MOTIF_ZIBAL_RETRY_ENABLED==='true');
    console.log(JSON.stringify(result,null,2));
  } finally {await db.$disconnect();}
}
module.exports={assertStaging,simulate,inspect};
if(require.main===module)main().catch(e=>{console.error(e.code || (e instanceof TypeError?'Invalid configuration':e.message));process.exitCode=1;});
