'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {chromium,request}=require('playwright');
const config=JSON.parse(fs.readFileSync('.tabler-local/settings.json','utf8'));
process.env.NODE_ENV='test';process.env.DATABASE_URL=`postgresql://motif_smart_test:${config.db}@127.0.0.1:59473/motif_smart_test`;
process.env.ADMIN_ORIGIN='https://127.0.0.1:4188';process.env.MOTIF_COMMERCE_V2='true';process.env.MOTIF_ZIBAL_PROVIDER='mock';process.env.MOTIF_ACCOUNT_PROVIDER='local-file';
const {PrismaClient}=require('@prisma/client'),db=new PrismaClient();
const origin=process.env.ADMIN_ORIGIN;
async function main(){
 require('../scripts/tabler-local-server.cjs').guard();await require('../scripts/prepare-commerce-local.cjs').prepare(db);
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true});
 const customer=await browser.newContext({ignoreHTTPSErrors:true}),admin=await browser.newContext({ignoreHTTPSErrors:true}),outsider=await browser.newContext({ignoreHTTPSErrors:true});
 const page=await customer.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const suffix=Date.now().toString().slice(-9),phone='09'+suffix.padStart(9,'0'),customerPhone='09111111111';
 const product=await db.product.create({data:{title:'بادگیر آزمایشی مسیر خرید',productCode:'MOTIF-TEST-'+suffix,basePrice:1200000,images:[],isActive:true,productType:'بادگیر',mainCategories:['بادگیر'],customerNeeds:['مناسب کار'],styles:[],qualityGrade:'A',variants:{create:{size:'L',color:'مشکی',sku:'TEST-'+suffix,stock:4,itemImages:[],chestWidthCm:60,lengthCm:70,sleeveFromNeckCm:80}}},include:{variants:true}});
 try{
  await page.goto(origin+'/account');await page.locator('#customerLogin').waitFor({state:'visible'});
  await page.locator('#customerLogin input[type=tel]').fill(phone);await page.getByRole('button',{name:'دریافت کد',exact:true}).click();await page.locator('#customerLogin input[autocomplete=one-time-code]').waitFor({state:'visible'});
  const code=fs.readFileSync('.tabler-local/OTP.txt','utf8').trim().split('\n').pop();
  const issued=await db.customerChallenge.findFirst({where:{phone},orderBy:{createdAt:'desc'}});
  const wrong=await customer.request.post(origin+'/api/account/verify',{headers:{Origin:origin},data:{challengeId:issued.id,code:code==='111111'?'222222':'111111'}});assert.equal(wrong.status(),400);
  const resend=await customer.request.post(origin+'/api/account/challenge',{headers:{Origin:origin},data:{phone}});assert.equal(resend.status(),429);
  await page.locator('#customerLogin input[autocomplete=one-time-code]').fill(code);await page.getByRole('button',{name:'تأیید و ادامه',exact:true}).click();await page.locator('#customerLogin').waitFor({state:'hidden'});
  await page.goto(origin+'/');await page.locator('#featured .category-cover').first().waitFor();assert.equal(await page.locator('#featured .category-cover').count(),3);
  await page.evaluate(p=>localStorage.setItem('motif-cart',JSON.stringify([{productId:p.id,variantId:p.variants[0].id,quantity:1}])),product);
  await page.goto(origin+'/cart');await page.locator('#guestCheckout').waitFor({state:'visible'});
  assert.equal(await page.locator('#order-tracking').isVisible(),false);assert(await page.locator('#guestCheckout #freeShippingProgress').isVisible());
  assert.match(await page.locator('#freeShippingText').innerText(),/۳٬۸۰۰٬۰۰۰/);
  const form=page.locator('#guestCheckout');
  await form.locator('[name=fullName]').fill('مشتری آزمایشی');await form.locator('[name=phone]').fill(customerPhone);
  await form.locator('[name=province]').selectOption('البرز');assert((await page.locator('#checkoutCities option').count())>5);
  await form.locator('[name=city]').fill('کرج');await form.locator('[name=postalCode]').fill('1234567890');await form.locator('[name=address]').fill('نشانی آزمایشی، پلاک ۱');
  await page.locator('#quoteShipping').click();await page.locator('#postpaidAgreement').waitFor({state:'visible'});assert.match(await page.locator('#checkoutShippingFee').textContent(),/۹۵/);
  await page.locator('#postpaidAgreement input').check();await form.locator(':scope > button.primary').click();
  await page.locator('#paymentChoice').waitFor({state:'visible'});const order=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('motif-card-order')));assert(order?.number);
  let invoice=await customer.request.get(origin+'/invoices/'+order.number);assert.equal(invoice.status(),200);assert.match(await invoice.text(),/در انتظار پرداخت/);
  const reuse=await customer.request.post(origin+'/api/account/verify',{headers:{Origin:origin},data:{challengeId:issued.id,code}});assert.equal(reuse.status(),400);
  const context=await customer.request.get(origin+'/api/account/orders/'+order.number+'/payment-context');assert.equal(context.status(),200);assert.equal((await context.json()).key,order.key);
  assert.equal((await outsider.request.get(origin+'/api/account/orders/'+order.number+'/payment-context')).status(),401);
  const forbidden=await outsider.request.get(origin+'/invoices/'+order.number,{maxRedirects:0});assert.equal(forbidden.status(),302);
  // The invoice freezes product identity and price, while receiver phone may differ from account phone.
  await db.product.update({where:{id:product.id},data:{title:'عنوان تغییرکرده بعد از سفارش',basePrice:9999999}});
  invoice=await customer.request.get(origin+'/invoices/'+order.number);assert.match(await invoice.text(),/بادگیر آزمایشی مسیر خرید/);assert.doesNotMatch(await invoice.text(),/عنوان تغییرکرده/);
  const login=await admin.request.post(origin+'/api/admin/session/login',{headers:{Origin:origin},data:{password:config.admin}});assert.equal(login.status(),200);const adminState=await login.json();
  const h={Origin:origin,'X-Admin-CSRF':adminState.csrf};
  const settings=await admin.request.put(origin+'/api/checkout/card-transfer/settings',{headers:h,data:{cardNumber:'1111222233334444',accountHolder:'حساب آزمایشی',enabled:true}});assert.equal(settings.status(),200);
  // Reload payment options to expose card transfer after test configuration.
  await page.reload();await page.locator('[data-card-choice] input').waitFor();await page.locator('[data-card-choice] input').check();await page.locator('[name=bankTrackingCode]').fill('9'+suffix);await page.getByRole('button',{name:'ثبت مدرک پرداخت',exact:true}).click();
  await page.locator('#cardReceiptStatus a').waitFor();invoice=await customer.request.get(origin+'/invoices/'+order.number);assert.match(await invoice.text(),/در انتظار تأیید مدیر/);
  const before=await db.variant.findUnique({where:{id:product.variants[0].id}});await require('../src/lib/checkout').releaseExpired(db,new Date(Date.now()+2*3600000));assert.equal((await db.variant.findUnique({where:{id:before.id}})).stock,before.stock);
  const review=await admin.request.post(origin+'/api/checkout/card-transfer/orders/'+order.number+'/review',{headers:h,data:{approved:true}});assert.equal(review.status(),200);
  invoice=await customer.request.get(origin+'/invoices/'+order.number);assert.match(await invoice.text(),/پرداخت تأییدشده/);
  const queue=await db.customerNotification.findMany({where:{orderId:order.number}});assert.deepEqual(queue.map(x=>x.kind).sort(),['AWAITING_REVIEW','PAID']);assert(queue.every(x=>x.phone===phone&&x.state==='PENDING'));
  const state=await(await customer.request.get(origin+'/api/account/session')).json();
  const missingCsrf=await customer.request.post(origin+'/api/account/logout',{headers:{Origin:origin},data:{}});assert.equal(missingCsrf.status(),403);
  const wrongOrigin=await customer.request.post(origin+'/api/account/logout',{headers:{Origin:'https://example.com','X-Customer-CSRF':state.csrf},data:{}});assert.equal(wrongOrigin.status(),403);
  // Exercise all OMS transitions with no weight requirement and real history.
  for(const stage of ['PROCESSING','READY','SHIPPED','DELIVERED']){
   const r=await admin.request.patch(origin+'/api/admin/oms/orders/'+order.number+'/stage',{headers:h,data:{stage,...(stage==='SHIPPED'?{method:'POST_PISHTAZ',carrier:'پست',trackingCode:'123456789012345678901234'}:{})}});assert.equal(r.status(),200,await r.text());
  }
  const detail=await(await admin.request.get(origin+'/api/admin/oms/orders/'+order.number)).json();assert.equal(detail.stage,'DELIVERED');assert(detail.history.length>=5);
  // Independent online order; duplicate callback cannot settle or reserve twice.
  await db.product.update({where:{id:product.id},data:{basePrice:1200000}});
  const body={customer:{fullName:'خرید درگاهی آزمایشی',phone:customerPhone,province:'تهران',city:'تهران',postalCode:'1234567890',address:'نشانی آزمایشی'},items:[{variantId:before.id,quantity:1}],shippingMethod:'COORDINATED_COURIER'};
  const quote=await(await customer.request.post(origin+'/api/checkout/shipping/quote',{headers:{Origin:origin},data:body})).json();assert.equal(quote.shippingFee,0);assert.equal(quote.shippingChargeMode,'RECIPIENT_AT_DELIVERY');
  body.shippingAcceptance={tariffId:quote.tariffId,shippingFee:quote.shippingFee,totalPrice:quote.totalPrice,shippingChargeMode:quote.shippingChargeMode,policyRevision:quote.policyRevision,termsAccepted:true};
  const key=randomUUID(),ch={Origin:origin,'X-Customer-CSRF':state.csrf,'Idempotency-Key':key};
  const reserve=await customer.request.post(origin+'/api/checkout/orders',{headers:ch,data:body});assert.equal(reserve.status(),201,await reserve.text());const online=await reserve.json();
  const payment=await customer.request.post(origin+'/api/payment/request/'+online.orderNumber,{headers:ch});assert.equal(payment.status(),200);const result=await payment.json();assert.equal(result.status,'OPEN');assert.match(result.url,/^\/api\/payment\/verify/);
  await customer.request.get(origin+result.url);await customer.request.get(origin+result.url);
  assert.equal((await db.payment.findUnique({where:{orderId:online.orderNumber}})).isSuccessful,true);
  assert.equal(await db.customerNotification.count({where:{orderId:online.orderNumber,kind:'PAID'}}),1);
  const guest=await browser.newContext({ignoreHTTPSErrors:true}),guestPage=await guest.newPage();
  guestPage.on('pageerror',e=>errors.push(e.message));
  await guestPage.goto(origin+'/');
  await guestPage.getByRole('link',{name:'نیم‌زیپ‌های پاییزه',exact:true}).first().waitFor();
  await guestPage.evaluate(p=>localStorage.setItem('motif-cart',JSON.stringify([{productId:p.id,variantId:p.variants[0].id,quantity:1}])),product);
  await guestPage.setViewportSize({width:390,height:844});
  await guestPage.goto(origin+'/cart');const guestForm=guestPage.locator('#guestCheckout');await guestForm.waitFor({state:'visible'});
  for(const [name,value] of Object.entries(body.customer)){
   const field=guestForm.locator('[name='+name+']');if(name==='province')await field.selectOption(value);else await field.fill(value);
  }
  await guestForm.locator('[name=province]').selectOption('البرز');assert.equal(await guestForm.locator('[name=city]').inputValue(),'');
  assert((await guestForm.locator('#checkoutCities option').count())>5);await guestForm.locator('[name=city]').fill('کرج');
  await guestPage.locator('#quoteShipping').click();await guestPage.locator('#checkoutAmounts').waitFor({state:'visible'});
  assert.match(await guestPage.locator('#checkoutPayable').textContent(),/۱٬۲۹۵٬۰۰۰/);
  assert(await guestPage.locator('#guestCheckout #freeShippingProgress').isVisible());
  assert.match(await guestPage.locator('#freeShippingText').innerText(),/۳٬۸۰۰٬۰۰۰/);
  assert.equal(await guestPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await guestPage.locator('#postpaidAgreement input').check();await guestForm.locator(':scope > button.primary').click();
  await guestPage.locator('#paymentChoice').waitFor({state:'visible'});assert.equal(await guestPage.locator('#customerLogin').isVisible(),false);
  const guestOrder=await guestPage.evaluate(()=>JSON.parse(sessionStorage.getItem('motif-card-order')));
  assert.equal((await db.order.findUnique({where:{id:guestOrder.number}})).accountPhone,null);
  const guestInvoice=origin+'/invoices/'+guestOrder.number;
  assert.equal((await outsider.request.get(guestInvoice,{maxRedirects:0})).status(),302);
  assert.equal((await customer.request.get(guestInvoice)).status(),404);
  await guestPage.goto(guestInvoice);assert.match(await guestPage.locator('tfoot').textContent(),/۹۵٬۰۰۰.*۱٬۲۹۵٬۰۰۰/s);
  const gh={Origin:origin,'Idempotency-Key':guestOrder.key};
  assert.equal((await outsider.request.post(origin+'/api/payment/request/'+guestOrder.number,{headers:gh})).status(),404);
  assert.equal((await guest.request.post(origin+'/api/payment/request/'+guestOrder.number,{headers:{...gh,Origin:'https://example.com'}})).status(),403);
  const guestPayment=await guest.request.post(origin+'/api/payment/request/'+guestOrder.number,{headers:gh});assert.equal(guestPayment.status(),200);
  const mockUrl=origin+(await guestPayment.json()).url;await guestPage.goto(mockUrl);await guest.request.get(mockUrl);
  await guestPage.getByRole('link',{name:'مشاهده و دریافت فاکتور'}).click();
  assert.match(await guestPage.locator('[role=status]').textContent(),/پرداخت تأییدشده/);
  for(const stage of ['PROCESSING','READY','SHIPPED','DELIVERED']){
   const r=await admin.request.patch(origin+'/api/admin/oms/orders/'+guestOrder.number+'/stage',{headers:h,data:{stage,...(stage==='SHIPPED'?{method:'POST_PISHTAZ',carrier:'پست',trackingCode:'123456789012345678901234'}:{})}});assert.equal(r.status(),200,await r.text());
  }
  const tracking=origin+'/api/checkout/tracking/',track=async(action,data)=>outsider.request.post(tracking+action,{headers:{Origin:origin},data});
  await db.orderTrackingChallenge.deleteMany({where:{phone:customerPhone}});
  const mismatched=await track('challenge',{orderNumber:guestOrder.number,phone:'09111111112'});assert.equal(mismatched.status(),202);
  assert.equal(await db.orderTrackingChallenge.count({where:{id:(await mismatched.json()).challengeId}}),0);
  const challenge=await track('challenge',{orderNumber:guestOrder.number,phone:customerPhone});assert.equal(challenge.status(),202);
  const {challengeId}=await challenge.json(),trackingCode=fs.readFileSync('.tabler-local/TRACKING-OTP.txt','utf8');
  assert.equal((await track('verify',{challengeId,code:trackingCode==='111111'?'222222':'111111'})).status(),400);
  const verified=await track('verify',{challengeId,code:trackingCode});assert.equal(verified.status(),200);
  assert.deepEqual(await verified.json(),{orderNumber:guestOrder.number,status:'DELIVERED',totalPrice:1295000,shipmentTrackingCode:'123456789012345678901234',paid:true,invoiceAvailable:true});
  assert.equal((await track('verify',{challengeId,code:trackingCode})).status(),400);
  assert.equal((await outsider.request.get(guestInvoice)).status(),200);
  assert.equal((await outsider.request.post(origin+'/api/payment/request/'+guestOrder.number,{headers:gh})).status(),404);
  // Admin UI: shared sidebar, order detail, settings separation, embedded dossiers.
  const adminPage=await admin.newPage();adminPage.on('pageerror',e=>errors.push(e.message));adminPage.on('dialog',d=>d.accept());await adminPage.goto(origin+'/tabler-preview/');
  await adminPage.locator('#workspace').waitFor({state:'visible'});await adminPage.locator('#desktopNav [data-view=orders]').click();await adminPage.locator('#omsWorkspace .oms-order').first().waitFor();
  fs.mkdirSync('test-results/commerce',{recursive:true});await adminPage.screenshot({path:'test-results/commerce/orders-desktop.png',fullPage:true});
  await adminPage.locator('#desktopNav [data-view=dossiers]').click();await adminPage.locator('#dossiersPanel').waitFor();assert.equal(await adminPage.locator('#dossierWorkspace').count(),0);
  await adminPage.screenshot({path:'test-results/commerce/dossiers-desktop.png',fullPage:true});
  assert.deepEqual(await adminPage.locator('#desktopNav [data-view]').evaluateAll(nodes=>nodes.map(node=>node.dataset.view)),['dashboard','products','create','dossiers','orders','shipping','appearance','settings']);
  await adminPage.locator('#dossiersPanel').getByRole('button',{name:'افزودن محصول جدید',exact:true}).filter({visible:true}).first().click();await adminPage.locator('#editor').waitFor({state:'visible'});
  await adminPage.locator('#desktopNav [data-view=settings]').click();await adminPage.locator('#settings').waitFor({state:'visible'});
  await adminPage.locator('#desktopNav [data-view=appearance]').click();await adminPage.getByText('سه کاور اصلی صفحه',{exact:true}).waitFor();
  await adminPage.setViewportSize({width:390,height:844});await adminPage.screenshot({path:'test-results/commerce/panel-mobile.png',fullPage:true});
  await page.goto(origin+'/account');await page.locator('#customerOrders .account-order').first().waitFor();await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-results/commerce/account-mobile.png',fullPage:true});
  assert.deepEqual(errors,[]);console.log('PASS: guest and account checkout, OTP, immutable invoices, card review, mock gateway, ownership/CSRF, outbox, OMS, mock tracking and responsive shell');
 }finally{await browser.close();await db.$disconnect();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
