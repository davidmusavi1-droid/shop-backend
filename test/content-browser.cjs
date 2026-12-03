const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {defaults,validate,validateDraft}=require('../public/site-content');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}: {})});
 try{
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));page.on('pageerror',e=>errors.push(e.message));
 const images=Array.from({length:5},(_,i)=>'https://images.test/photo-'+i+'.png');
 const p={id:'jacket',title:'بادگیر',brand:'THE NORTH FACE',basePrice:2900000,isActive:true,customerNeeds:['پاییزه'],productType:'بادگیر',images,identityPurpose:'برای روزهای خنک',variants:[{id:'fit',size:'M',color:'مشکی',stock:1,priceDelta:0,chestWidthCm:56,lengthCm:70,itemImages:[]},{id:'large',size:'L',color:'مشکی',stock:2,priceDelta:100000,chestWidthCm:60,lengthCm:76,itemImages:['https://images.test/large.png']}]};
 let state={version:0,draft:structuredClone(defaults),published:structuredClone(defaults),history:[]},orderRequests=0;
 state.draft.slides=[0,1].map(i=>({id:String(i),enabled:true,image:images[i],mobileImage:'',alt:'بادگیر',title:i?'تازه‌رسیده‌ها':'برای روزهایی که در جریانی.',subtitle:'انتخاب‌های روزمره',button:i?'دیدن تازه‌رسیده‌ها':'دیدن انتخاب‌های پاییزه',target:i?{kind:'newest',value:''}:{kind:'need',value:'پاییزه'},mobileX:50,mobileY:50,desktopX:50,desktopY:50}));state.published=structuredClone(state.draft);
 await context.route('https://images.test/**',r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1EAAAAASUVORK5CYII=','base64')}));
 await context.route('http://motif.test/**',r=>{
  const u=new URL(r.request().url());
  if(u.pathname.startsWith('/api/orders')){orderRequests++;return r.fulfill({status:503,json:{}});}
  if(u.pathname==='/api/products/admin/list')return r.fulfill({json:[p]});
  if(u.pathname==='/api/products')return r.fulfill({json:[p]});
  if(u.pathname==='/api/products/jacket')return r.fulfill({json:p});
  if(u.pathname==='/api/site')return r.fulfill({json:state.published});
  if(u.pathname.startsWith('/api/site/admin')){
   if(r.request().method()==='POST') assert.equal(r.request().headers()['x-admin-csrf'],'test-csrf');
   if(r.request().method()==='POST'){const body=r.request().postDataJSON();assert.equal(body.version,state.version);state.version++;if(u.pathname.endsWith('/draft'))state.draft=validateDraft(body.content);else if(u.pathname.endsWith('/publish')){state.history.unshift({id:'old',at:new Date().toISOString(),content:state.published});state.published=validate(state.draft);}}
   return r.fulfill({json:state});
  }
  const name=(u.pathname.startsWith('/icons/')||u.pathname.startsWith('/fonts/'))?u.pathname.slice(1):path.basename(u.pathname),file=path.join(__dirname,'../public',name||'index.html');const exists=fs.existsSync(file)&&fs.statSync(file).isFile();const f=exists?file:path.join(__dirname,'../public/index.html');return r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.woff2')?'font/woff2':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
 });
 await require('./session-fixture.cjs').mockBrowserSession(page);
 await page.goto('http://motif.test');await page.locator('#featured .category-cover').first().waitFor();
 assert.equal(await page.locator('#hero .slide-controls button').count(),2);
 await page.locator('#hero .slide-controls button').nth(1).click();assert.equal(await page.locator('#hero .slide:visible a').getAttribute('href'),'/collection');
 assert.equal(await page.locator('#quickForm').isVisible(),false);assert.equal(await page.locator('.cart-icon svg').count(),1);assert.equal(await page.locator('.cart-icon').innerText(),'');await page.locator('#quickToggle').click();assert.equal(await page.locator('#quickToggle').getAttribute('aria-expanded'),'true');await page.fill('#quickWidth','۵۶');await page.fill('#quickLength','۷۰');await page.locator('#quickForm button').click();await page.locator('#products .card').waitFor();assert.match(page.url(),/width=56/);
 await page.locator('#products .card').click();await page.locator('#detail').waitFor();assert((await page.locator('#detail .tag').textContent()).includes('THE NORTH FACE / MOTIF SELECTION'));
 assert.equal(await page.locator('.thumbs button').count(),5);await page.locator('.thumbs button').nth(3).click();assert.equal(await page.locator('.main-photo img').getAttribute('src'),images[3]);
 assert.equal(await page.locator('#detail .main-photo').evaluate(e=>getComputedStyle(e,'::after').backgroundImage),'none');
 await page.getByRole('button',{name:'L · مشکی',exact:true}).click();assert((await page.locator('#detail .price').innerText()).includes('۳٬۰۰۰٬۰۰۰'));assert.equal(await page.locator('.thumbs button').count(),6);
 await page.getByRole('button',{name:'افزودن به سبد',exact:true}).click();await page.locator('a[href="/cart"]').click();await page.locator('.cart-row').waitFor();assert((await page.locator('#cartTotal').innerText()).includes('۳٬۰۰۰٬۰۰۰'));assert.equal(orderRequests,0);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'motif-cart-mobile.png'),fullPage:true});
 await page.goto('http://motif.test/admin.html');await page.fill('#token','test');await page.locator('#loginForm button').click();await page.locator('#mobileNav').getByRole('button',{name:'تنظیمات مدیریت',exact:true}).click();await page.locator('#siteButton').click();await page.getByText('لوگو، رنگ و فونت',{exact:true}).click();await page.getByRole('combobox',{name:/فونت فروشگاه/}).selectOption('estedad');assert.match(await page.getByLabel('نمونهٔ فونت',{exact:true}).evaluate(e=>getComputedStyle(e).fontFamily),/Estedad/);await page.getByText('رنگ‌ها و پالت‌ها',{exact:true}).click();await page.getByRole('combobox',{name:/پالت آماده/}).selectOption('teal');await page.getByLabel('نام پالت شخصی',{exact:true}).fill('پالت تست');await page.getByRole('button',{name:'ذخیرهٔ پالت در پیش‌نویس',exact:true}).click();await page.getByText('شعارها و متن‌های صفحه',{exact:true}).click();
 await page.getByLabel('شعار معرفی MOTIF',{exact:true}).fill('انتخاب با شخصیت.');await page.getByRole('button',{name:'ذخیرهٔ پیش‌نویس',exact:true}).click();await page.getByText('پیش‌نویس ذخیره شد؛ سایت هنوز تغییر نکرده است.',{exact:true}).waitFor();assert.equal(state.published.text.aboutTitle,defaults.text.aboutTitle);assert.equal(state.draft.font,'estedad');assert.equal(state.draft.theme.accent,'#245653');assert.equal(state.draft.palettes[0].name,'پالت تست');assert.equal(state.published.theme,undefined);assert.equal(state.published.font,'vazirmatn');
 await page.getByText('بنرها و اسلایدها',{exact:true}).click();await page.getByLabel('تیتر',{exact:true}).first().fill('انتخاب تازه');await page.getByRole('button',{name:'ذخیرهٔ پیش‌نویس',exact:true}).click();await page.getByText('پیش‌نویس ذخیره شد؛ سایت هنوز تغییر نکرده است.',{exact:true}).waitFor();assert.equal(state.draft.slides[0].title,'انتخاب تازه');
 await page.getByRole('button',{name:'پیش‌نمایش موبایل',exact:true}).click();const preview=page.frameLocator('iframe[title="پیش‌نمایش صفحهٔ اصلی"]');await preview.locator('[data-copy=aboutTitle]').filter({hasText:'انتخاب با شخصیت.'}).waitFor();assert.equal(state.published.text.aboutTitle,defaults.text.aboutTitle);
 await preview.locator('html[data-font=estedad]').waitFor();assert.equal(await preview.locator('html').evaluate(e=>e.style.getPropertyValue('--accent')),'#245653');await preview.locator('body').evaluate(async()=>{await document.fonts.load('16px "Estedad Variable"','انتخاب');if(!document.fonts.check('16px "Estedad Variable"','انتخاب'))throw Error('Font not loaded');});
 await page.getByRole('button',{name:'انتشار پیش‌نویس ذخیره‌شده',exact:true}).click();await page.getByText('محتوا منتشر شد.',{exact:true}).waitFor();assert.equal(state.published.text.aboutTitle,'انتخاب با شخصیت.');
 await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'motif-cms-mobile.png'),fullPage:true});assert.equal(state.published.font,'estedad');assert.equal(state.published.theme.accent,'#245653');await page.goto('http://motif.test/collection');await page.locator('html[data-font=estedad]').waitFor();assert.match(await page.locator('body').evaluate(e=>getComputedStyle(e).fontFamily),/Estedad/);assert.deepEqual(errors,[]);
 console.log('PASS connected mobile home/results, dynamic brand, five-photo gallery, variant isolation, non-reserving cart, draft/private preview/publish.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
