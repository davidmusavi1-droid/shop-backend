const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}: {})});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const product=(id,productType,customerNeeds,variants)=>({id,title:id,productType,customerNeeds,isActive:true,basePrice:100,images:[],variants});
 const v=(id,width,stock=1)=>({id,size:'L',color:'مشکی',stock,priceDelta:0,chestWidthCm:width,itemImages:[]});
 const products=[product('بادگیر','بادگیر',['پاییزه','روزمره'],[{...v('wrong',50),priceDelta:10},{...v('fit',60),priceDelta:80},{...v('sold',60,0)}]),product('بدون اندازه','دورس',['روزمره'],[v('unknown',null)]),product('کمر قبلی','شلوار',['مناسب کار'],[{...v('old',null),waistCm:84}]),product('شلوار مناسب','شلوار',['مناسب کار'],[{...v('new',null),waistWidthCm:42,totalLengthCm:100,riseCm:30,thighWidthCm:32,hemWidthCm:20}])];
 await page.route('http://motif.test/**',route=>{
  const u=new URL(route.request().url());
  if(u.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(u.pathname==='/api/products'?products:products.find(p=>p.id===decodeURIComponent(u.pathname.split('/').at(-1))))});
  if(u.pathname==='/size-guide')return route.fulfill({path:path.join(__dirname,'../src/size-guide.html'),contentType:'text/html'});
  if(u.pathname==='/motif-size-adidas.webp')return route.fulfill({path:path.join(__dirname,'../public/motif-size-adidas.webp'),contentType:'image/webp'});
  const requested=path.basename(u.pathname),file=['customer-account.js','catalog.js','selection-copy.js','checkout-state.js','courier-checkout.js','store.js','site-content.js','store.css'].includes(requested)?requested:'index.html';return route.fulfill({contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(path.join(__dirname,'../public',file),'utf8')});
 });
 await page.goto('http://motif.test/collection');await page.locator('#products .card').first().waitFor();await page.locator('#advancedMeasurements>summary').click();
 assert.equal(await page.locator('#products .card').count(),4);
 assert.deepEqual(await page.locator('#needs button').allTextContents(),['همه','روزمره','ورزشی','پاییزه','مناسب سرما','مناسب کار']);
 await page.fill('#widthMin','۵۵');await page.fill('#widthMax','۶۵');
 assert.equal(await page.locator('#products .card').count(),1);assert((await page.locator('#products .card').innerText()).includes('۱۸۰'));
 await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(), 'motif-measurements-mobile.png'),fullPage:true});
 await page.locator('#products .card').click();await page.locator('#detail').waitFor();
 assert(new URL(page.url()).pathname.startsWith('/products/'));
 assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://motifdress.com/products/'+encodeURIComponent('بادگیر'));
 assert.equal(await page.locator('.choices button[aria-pressed=true]').count(),1);
 assert((await page.locator('#detail .price').innerText()).includes('۱۸۰'));
 await page.locator('.choices button').first().click();assert((await page.locator('.match-note').innerText()).includes('منطبق نیست'));
 await page.locator('.back').click();assert.equal(await page.inputValue('#widthMin'),'۵۵');
 await page.fill('#widthMin','۷۰');assert(await page.locator('#rangeError').isVisible());assert.equal(await page.locator('#products .card').count(),0);
 await page.selectOption('#measureKind','pants');assert.equal(await page.inputValue('#widthMin'),'');
 await page.fill('#widthMin','40');await page.fill('#widthMax','45');assert.equal(await page.locator('#products .card').count(),1);assert((await page.locator('#products .card').innerText()).includes('شلوار مناسب'));
 await page.locator('#resetFilters').click();await page.getByRole('button',{name:'پاییزه',exact:true}).click();assert.equal(await page.locator('#products .card').count(),1);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.setViewportSize({width:1280,height:900});await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(), 'motif-measurements-desktop.png'),fullPage:true});
 await page.goto('http://motif.test/products/'+encodeURIComponent('بادگیر')+'?variant=fit');await page.locator('#detail').waitFor();assert((await page.locator('#detail .price').innerText()).includes('۱۸۰'));
 await page.reload();await page.locator('#detail').waitFor();assert((await page.locator('#detail .price').innerText()).includes('۱۸۰'));
 await page.goto('http://motif.test/#product/'+encodeURIComponent('بادگیر')+'?variant=fit');await page.locator('#detail').waitFor();assert(new URL(page.url()).pathname.startsWith('/products/'));
 await page.setViewportSize({width:390,height:844});await page.goto('http://motif.test/');await page.locator('#featured .category-cover').first().waitFor();
 assert.equal(await page.locator('#quickForm').isVisible(),false);await page.locator('#quickToggle').click();await page.selectOption('#quickKind','pants');await page.fill('#quickWidth','۴۲');await page.fill('#quickLength','۱۰۰');await page.selectOption('#quickSize','L');await page.locator('#quickExtra>summary').click();await page.fill('#quickRise','۳۰');await page.fill('#quickThigh','۳۲');await page.fill('#quickHem','۲۰');
 await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(), 'motif-fit-finder-mobile.png'),fullPage:true});await page.locator('#quickForm button').click();await page.locator('#products .card').waitFor();assert.equal(await page.locator('#products .card').count(),1);assert.match(page.url(),/rise=30/);assert.match(page.url(),/size=L/);
 await page.locator('#editMeasurements').click();assert.equal(await page.inputValue('#resultRise'),'30');await page.fill('#resultRise','۴۰');await page.locator('#exactForm button').click();assert.equal(await page.locator('#products .card').count(),0);
 await page.goto('http://motif.test/');await page.locator('#quickToggle').click();await page.fill('#quickWidth','۵۶');await page.locator('#quickToggle').click();await page.locator('#quickToggle').click();assert.equal(await page.inputValue('#quickWidth'),'۵۶');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const sample = product('sample','بادگیر',[],[
   {...v('one',59),lengthCm:69,sleeveFromNeckCm:77},
   {...v('two',62),size:'XL',lengthCm:75},
   {...v('partial',57),size:'M'}
 ]);
 products.push(sample);
 const diagram=page.locator('#detail .fit-drawing');
 for(const width of [320,390,430,768,1280]){
   await page.setViewportSize({width,height:844});
   await page.goto('http://motif.test/products/sample');
   await diagram.waitFor({timeout:5000});
   assert.equal(await diagram.getAttribute('data-garment'),'jacket');
   assert.equal(await diagram.getAttribute('aria-label'),'عرض سینه ۵۹ سانتی‌متر، قد لباس ۶۹ سانتی‌متر');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert(await page.locator('.item-fit').evaluate(e=>e.offsetHeight<=230));
   assert(await diagram.evaluate(svg=>Array.from(svg.querySelectorAll('text')).every(t=>{
     const r=t.getBoundingClientRect(), box=svg.getBoundingClientRect();
     return r.left>=box.left && r.right<=box.right && r.width>0;
   })));
   await page.locator('.choices button').nth(1).click();
   assert.match(await diagram.getAttribute('aria-label'),/۶۲.*۷۵/);
   await page.locator('.choices button').nth(2).click();
   assert.equal(await diagram.count(),0);
   assert.match(await page.locator('.item-fit').innerText(),/۵۷/);
 }
 sample.title='نیم‌زیپ ورزشی';
 sample.variants=sample.variants.slice(0,1);
 sample.variants[0].stock=0;
 await page.reload();
 await page.locator('#detail').waitFor();
 assert.equal(await diagram.getAttribute('data-garment'),'halfzip');
 assert(await page.locator('#detail .buy button').isDisabled());
 await page.locator('#detail a[href="/size-guide"]').click();
 await page.waitForURL('http://motif.test/size-guide');
 for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:844});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.setViewportSize({width:390,height:844});
 await page.locator('form input').first().fill('۶۰');
 await page.locator('form button').click();
 await page.locator('output a').click();
 await page.waitForURL('**/collection?kind=garment&width=60&sort=fit');
 await page.locator('#products .card').first().waitFor();
 assert.equal(await page.inputValue('#resultWidth'),'60');
 await page.locator('#catalog a[href="/size-guide"]').click();
 await page.locator('ol a[href="/collection#editMeasurements"]').click();
 await page.locator('#exactForm').waitFor();
 products.push(product('crew','سویشرت',[],[{...v('crew1',60),lengthCm:70}]),
   product('split','سویشرت',[],[{...v('wide',68),lengthCm:70},{...v('long',60),lengthCm:82}]));
 const fit=page.locator('#sweatFit');
 for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:844});
   await page.goto('http://motif.test/collection?type='+encodeURIComponent('سویشرت'));
   await fit.locator('[data-garment="sweatshirt"]').waitFor({timeout:5000});
   assert.equal(await page.locator('#products .card').count(),2);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const refine=page.locator('#toggleRefine');
   assert(await refine.isVisible());
   assert(await page.locator('#refineFields').isHidden());
   assert((await page.locator('#products').boundingBox()).y < 620);
   await fit.locator('input[type=checkbox]').first().check();
   await refine.click();
   assert(await page.locator('#gradeFilter').isVisible());
   assert(await page.locator('#needs').isVisible());
   await refine.click();
   assert(await fit.locator('input[type=checkbox]').first().isChecked());
   await fit.locator('input[type=checkbox]').last().check();
   assert.equal(await page.locator('#products .card').count(),1);
   assert.match(await page.locator('#products .card').innerText(),/crew/);
   await fit.getByText('دقیق',{exact:true}).click();
   await fit.locator('input[type=range]').first().press('ArrowRight');
   assert.equal(await page.locator('#products .card').count(),0);
   await page.reload();
   await fit.locator('svg').waitFor();
   assert.match(await fit.locator('svg').getAttribute('aria-label'),/۶۱.*۷۰/);
   await fit.locator('#clearSweat').click();
   assert.equal(await page.locator('#products .card').count(),2);
 }
 await page.goto('http://motif.test/products/crew');
 await page.locator('#detail [data-garment="sweatshirt"]').waitFor({timeout:5000});
 await page.goto('http://motif.test/collection?type='+encodeURIComponent('شلوار'));
 await page.locator('#products .card').first().waitFor();
 assert(await fit.isHidden());
 const half = product('half','نیم زیپ',[],[v('half-v',58)]);
 half.mainCategories=['نیم زیپ'];
 products.push(half);
 await page.goto('http://motif.test/collection?type='+encodeURIComponent('سویشرت'));
 await page.locator('#products .card').first().waitFor();
 assert.equal(await page.locator('#products .card').count(),3);
 await page.goto('http://motif.test/collection?type='+encodeURIComponent('نیم زیپ'));
 await page.locator('#products .card').waitFor();
 assert.equal(await page.locator('#products .card').count(),1);
 assert.match(await page.locator('#products .card').getAttribute('href'),/products\/half$/);
 await page.goto('http://motif.test/collection?type='+encodeURIComponent('سویشرت'));
 await page.locator('#products .card').first().waitFor();
 assert.equal(await page.locator('#products .card').count(),3);
 assert.deepEqual(errors,[]);console.log('PASS: exact needs, Persian ranges, matched price/variant, unknown/legacy exclusion, bounds, reset, mobile. Mock API.');
 }finally{await browser.close();}
})();
