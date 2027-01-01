const assert=require('node:assert/strict'),test=require('node:test');
const c=require('../public/catalog'),view=require('../src/lib/storefront');
const product=(id,productType,mainCategories,stock=1)=>({id,title:id,productType,mainCategories,images:[],isActive:true,basePrice:100,variants:[{stock,priceDelta:0,size:'L',chestWidthCm:58}]});
const half=product('half','نیم زیپ',['نیم زیپ']);
const items=[half,product('both','سویشرت',['سویشرت','نیم زیپ']),product('legacy','نیم‌زیپ'),product('plain','سویشرت'),product('sold','نیم زیپ',undefined,0),product('other','بادگیر')];
const list=type=>c.filterProducts(items,new URLSearchParams({type})).map(x=>x.id);
test('parent includes children once and preserves admin fields and inventory',()=>{
 assert.deepEqual(list('سویشرت'),['half','both','legacy','plain']);
 assert.deepEqual(list('نیم زیپ'),['half','both','legacy']);
 assert.deepEqual(c.categoriesOf(half),['نیم زیپ']);
 assert.deepEqual(list('بادگیر'),['other']);
 assert.deepEqual(c.breadcrumbs(half).map(a=>a[0]),['خانه','سویشرت','نیم زیپ','half']);
});
test('both category routes appear in sitemap and parent lists the child on first render',()=>{
 const parent=c.categoryPath('سویشرت'), child=c.categoryPath('نیم زیپ');
 const map=view.sitemap([half]);
 for(const url of [parent,child]) assert.equal(map.split(url+'</loc>').length,2);
 const html=view.renderCollection([half],new URLSearchParams({type:'سویشرت'}));
 assert.ok(html.includes('/products/half')&&html.includes('فقط نیم‌زیپ‌ها'));
});
