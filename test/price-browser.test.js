'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
test('RTL pricing filters, preview and explicit submission in Chrome',{
  skip:process.env.GITHUB_ACTIONS!=='true' || !fs.existsSync('/usr/bin/google-chrome')
},async t=>{
  const app=require('express')();
  app.get('/catalog.js',(req,res)=>res.sendFile(require.resolve('../public/catalog')));
  app.use('/tabler-preview',require('../src/lib/tabler-preview').router());
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  const browser=await require('playwright').chromium.launch({executablePath:'/usr/bin/google-chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(5000);
  let submissions=0;
  await page.route('**/api/admin/**',async route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    const json=value=>route.fulfill({json:value});
    if(path.endsWith('/session'))return json({csrf:'test'});
    if(path.endsWith('/history'))return json({items:[]});
    if(path.endsWith('/prices'))return json([{title:'بادگیر',basePrice:2150000,mainCategories:['بادگیر'],qualityGrade:'A',
      variants:[{id:'a',sku:'a',stock:1,itemGrade:'B',priceDelta:0},{id:'b',sku:'b',stock:1,priceDelta:100000}]}]);
    const body=req.postDataJSON();
    assert.deepEqual(body.ids,['a']);
    assert.equal(body.rule.amount,1000);
    assert.equal(body.rule.showDiscount,true);
    assert.equal(body.rule.style,'green');
    assert.equal(req.headers()['x-admin-csrf'],'test');
    if(path.endsWith('/preview'))return json({token:'test',rows:[{title:'بادگیر',sku:'a',price:2150000,next:1935000}]});
    assert.equal(body.token,'test');
    submissions++;
    return json({count:1});
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/tabler-preview/prices.html');
  await page.selectOption('#grade','B');
  await page.check('#all');
  await page.fill('#amount','۱۰');
  assert.equal(await page.isChecked('#showDiscount'),false);
  await page.check('#showDiscount');
  await page.selectOption('#badgeStyle','green');
  await page.click('#preview');
  await page.waitForSelector('dialog[open]');
  assert.match(await page.innerText('#changes'),/۱٬۹۳۵٬۰۰۰/);
  assert.match(await page.innerText('#changes'),/۱۰٪/);
  assert.equal(submissions,0);
  await page.click('#apply');
  await page.waitForSelector('#message.alert-success');
  assert.equal(submissions,1);
});
