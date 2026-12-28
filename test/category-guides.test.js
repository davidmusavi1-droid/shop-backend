const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../public/catalog');
const view = require('../src/lib/storefront');

test('distinguish windbreaker pages without changing their canonical URLs', () => {
  const types = ['بادگیر', 'بادگیر سبک شمعی'];
  assert.notEqual(catalog.categoryTitle(types[0]),catalog.categoryTitle(types[1]));
  assert.match(catalog.categoryIntro(types[1]), /ضدآب/);
  assert.match(catalog.categoryIntro(types[0]), /دورس/);
  for (const type of types) assert.equal(catalog.categoryPath(type),'/collection?type='+encodeURIComponent(type));
});

test('jacket measurements come from displayed stock only', () => {
  const p = {id:'sample',productCode:'MOTIF-015',brand:'C&A',title:'نمونه',isActive:true,
    mainCategories:['کاپشن'],customerNeeds:['روزمره'],basePrice:100,images:[],
    variants:[{stock:1,priceDelta:0,size:'L',chestWidthCm:58,lengthCm:78}]};
  const html = view.renderCollection([p],new URLSearchParams({type:'کاپشن'}));
  assert.ok(html.includes('C&amp;A با عرض سینهٔ ۵۸ و قد ۷۸'));
  assert.ok(html.includes('تأیید ایمنی'));
  assert.ok(!catalog.categoryIntro('کاپشن',[]).includes('C&A'));
  p.variants[0].stock=0;
  assert.ok(!catalog.categoryIntro('کاپشن',[p]).includes('C&A'));
  p.variants[0].stock=1;
  p.variants[0].lengthCm=null;
  assert.ok(!catalog.categoryIntro('کاپشن',[p]).includes('C&A'));
});
