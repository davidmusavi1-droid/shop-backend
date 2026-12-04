'use strict';
// Dedicated loopback-only database; no external storage, AI, payment or SMS calls.
const assert=require('node:assert/strict');
const express=require('express');
const {randomInt}=require('node:crypto');
const {chromium}=require('playwright');
const target=new URL(process.env.DATABASE_URL);
assert.equal(target.hostname,'127.0.0.1');
assert(['motif_test','motif_tabler_approval_test'].includes(target.pathname.slice(1)));
process.env.MOTIF_COMMERCE_V2='true';
process.env.ADMIN_TOKEN='smart-test-tabler-approval-only';
const db=require('../src/lib/prisma');
const admin=require('../src/middleware/requireAdmin');
const {loginAdmin}=require('../scripts/admin-http-client.cjs');
const approval=require('../src/lib/product-approval');
let server,browser,origin,headers;
async function request(path,method='GET',body,auth=true){
  const res=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(auth?headers:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
  return{status:res.status,data:await res.json()};
}
const edit=p=>({...p,variants:p.variants.map(v=>({...v,expectedStock:v.stock}))});
async function main(){
  const app=express();app.use(express.json());
  app.use('/tabler-preview',require('../src/lib/tabler-preview').router());
  app.use(express.static('public'));
  app.use('/api/admin/session',require('../src/routes/admin-session')(admin.sessions));
  app.use('/api/products',require('../src/routes/products'));
  const panel=require('../src/routes/smart-panel');
  app.use('/smart-panel',panel.assets(true));
  app.use('/api/admin/smart-panel',admin,panel.createRouter(db,{store:true}));
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({error:err.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  origin='http://127.0.0.1:'+server.address().port;process.env.ADMIN_ORIGIN=origin;
  headers=await loginAdmin(origin,process.env.ADMIN_TOKEN);
  const code='MOTIF-'+randomInt(10000000,99999999);
  const body={productCode:code,title:'Synthetic approval test',brand:'MOTIF',productType:'Jacket',
    mainFabric:require('../public/catalog').fabrics[0],qualityGrade:'A',basePrice:100000,inventoryMode:'SINGLE',
    images:['https://img.test/one'],isActive:false,variants:[{sku:code,size:'L',color:'Black',stock:1,
      chestWidthCm:58,lengthCm:70,sleeveFromNeckCm:75}]};
  let r=await request('/api/products','POST',body);assert.equal(r.status,201,JSON.stringify(r));let p=r.data;
  const url='/api/products/'+p.id;
  assert.equal((await request(url+'/approve','POST',{updatedAt:p.updatedAt},false)).status,401);
  assert.equal((await request(url,'PATCH',{...edit(p),isActive:true,publicationIntent:true})).status,409);
  assert.equal((await db.product.findUnique({where:{id:p.id}})).isActive,false,'failed publication rolls back');
  assert.equal((await request(url+'/approve','POST',{updatedAt:'stale'})).status,409);
  browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN,args:['--no-sandbox']}: {})});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const [name,value]=headers.Cookie.split('=');
  await context.addCookies([{name,value,url:origin}]);
  const page=await context.newPage();const errors=[],legacy=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/smart-panel'))legacy.push(req.url())});
  await page.route('https://img.test/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}));
  await page.goto(origin+'/tabler-preview/');
  await page.locator('#desktopNav [data-view=products]').click();
  await page.locator('#search').fill(code);
  await page.locator('#list button').filter({hasText:'ویرایش'}).click();
  assert.equal(await page.locator('#productFields [data-key=images]').inputValue(),body.images[0]);
  const approvalResponse=page.waitForResponse(r=>new URL(r.url()).pathname===url+'/approve');
  await page.locator('#approveDossier').click();
  assert.equal((await approvalResponse).status(),200);
  assert.equal((await db.product.findUnique({where:{id:p.id}})).isActive,false);
  assert.equal((await request(url)).status,404,'approval does not publish');
  // The optional research workspace still reads the same dossier after direct form approval.
  const linked=await request('/api/admin/smart-panel/store/products/'+p.id+'/dossier','POST',{});
  assert.equal(linked.status,200,JSON.stringify(linked));assert.equal(linked.data.productId,p.id);
  assert.deepEqual(linked.data.content,[0,1,2].map(()=>({text:'',approved:false})));
  await page.locator('#openC22').click();
  const research=page.frameLocator('#c22Frame');
  await research.locator('#main').waitFor();
  assert.match(await page.locator('#c22Frame').getAttribute('src'),/^\/tabler-preview\/dossier-content/);
  assert.match(await research.locator('body').getAttribute('class'),/\bdossier-embedded\b/);
  await page.locator('#closeC22').click();
  const published=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===url);
  await page.locator('#publish').click();await page.locator('#confirmPublish').click();
  const publishedResponse=await published;assert.equal(publishedResponse.status(),200,await publishedResponse.text());
  p=await publishedResponse.json();assert.equal((await request(url)).status,200);
  assert.equal(legacy.filter(url=>/\/smart-panel\/(?:\?|$|index\.html)/.test(url)).length,0);
  assert.deepEqual(errors,[]);
  r=await request(url,'PATCH',{...edit(p),images:['https://img.test/two']});assert.equal(r.status,200,JSON.stringify(r));p=r.data;
  assert.equal(await approval.approved(db,p),false);
  const dossier=await db.smartDossier.findUnique({where:{productId:p.id}});assert.equal(dossier.phase,'draft');
  assert.equal((await request(url,'PATCH',{...edit(p),publicationIntent:true})).status,409);
  assert.equal((await request(url+'/approve','POST',{updatedAt:p.updatedAt})).status,200);
  assert.equal((await request(url,'PATCH',{...edit(p),publicationIntent:true})).status,200);
  console.log('PASS PostgreSQL + Chrome: draft, unauthorized/stale rejection, atomic publish guard, Tabler approval, independent publication, image-change invalidation, reapproval; zero legacy UI requests');
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await db.$disconnect()});
