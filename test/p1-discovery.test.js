const {test} = require('node:test');
const assert = require('node:assert/strict');
const view = require('../src/lib/storefront');
const catalog = require('../public/catalog');
const site = require('../public/site-content');
function item(id,stock=1){
  return {id:String(id),title:'کالا '+id,productType:'نیم زیپ',createdAt:'2026-12-0'+id,
    isActive:true,images:[],basePrice:100000,variants:[{id:'v'+id,stock,priceDelta:500,size:'L',color:'مشکی'}]};
}
test('homepage respects published picks and fills in by date without sold or duplicate items',()=>{
  const products=[item(1),item(2),item(3),item(4),item(5),item(6,0)];
  const settings={...site.defaults,featuredIds:['1','6','1','missing'],slides:[]};
  const picks=catalog.homePicks(products,settings.featuredIds);
  assert.deepEqual(picks.map(p=>p.id),['1','5','4','3']);
  const html=view.renderHome(products,settings);
  assert.deepEqual([...html.matchAll(/href="\/products\/(\d+)"/g)].map(m=>m[1]),picks.map(p=>p.id));
  assert.deepEqual(catalog.homePicks([item(2,0)]),[]);
});
test('half zip buying guide is category specific',()=>{
  const params=new URLSearchParams({type:'نیم زیپ'});
  const html=view.renderCollection([item(1)],params);
  assert.ok(html.includes('طول آستین از درز یقه'));
  assert.ok(html.includes('href="/products/1"'));
  assert.ok(!view.renderCollection([item(1)]).includes('طول آستین از درز یقه'));
});
test('separate Product and breadcrumb markup, safe text and rial prices per variant',()=>{
  for(const stock of [0,1]){
    const p={...item(1,stock),title:'</script><script>bad()</script>'};
    const html=view.renderProduct(p);
    assert.ok(!html.includes('<script>bad()'));
    const data=JSON.parse(html.match(/id="productOfferData">([^<]+)</)[1]);
    assert.deepEqual(data,catalog.productData(p,view.ORIGIN));
    assert.equal(data.offers[0].priceCurrency,'IRR');
    assert.equal(data.offers[0].price,1005000);
    assert.equal(data.offers[0].availability,'https://schema.org/'+(stock?'InStock':'OutOfStock'));
    assert.ok(html.includes('BreadcrumbList'));
    assert.ok(html.includes('۱۰۰٬۵۰۰ تومان'));
  }
});
