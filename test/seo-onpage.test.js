const test = require('node:test');
const assert = require('node:assert/strict');
const seo = require('../public/catalog');
const view = require('../src/lib/storefront');
const site = require('../public/site-content');
const v = {stock:1,color:'مشکی',chestWidthCm:58,lengthCm:73};
const p = {title:'بادگیر',variants:[v],qualityGrade:'B'};

test('size copy uses one item and respects unavailable variants',()=>{
 const summary=seo.productSummary(p);
 assert.match(summary,/مشکی.*۵۸.*۷۳.*وضعیت کالا/);
 assert.equal( seo.productSummary({...p,variants:[v,{...v,stock:0,color:'سبز'}]}),summary);
 assert.doesNotMatch(seo.productSummary({...p,variants:[v,{...v,color:'سبز'}]}),/سبز|مشکی|۵۸/);
 assert.doesNotMatch(seo.productSummary({title:'نمونه',variants:[]}),/undefined|null|NaN/);
});
test('hero without a title still has a nonempty heading in server content',()=>{
 const html=view.renderHome([],{...site.defaults,slides:[{enabled:true,title:'',target:{kind:'need',value:'ورزشی'}}]});
 assert.match(html,/<h1 class="warm measure-heading">[^<]+<\/h1>/);
 assert.doesNotMatch(html,/<h1><\/h1>/);
 assert.ok(html.includes(seo.homeTitle));
});
test('category does not jump from level one to three',()=>{
 const html=view.renderCollection([],new URLSearchParams({type:'نیم زیپ'}));
 assert.match(html,/id="serverContent".*<h1>.*<h2 class="result-count">/);
 assert.equal(seo.categoryTitle('بادگیر سبک شمعی'),'خرید بادگیر سبک شمعی | موتیف');
});
