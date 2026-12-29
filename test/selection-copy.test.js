const {test}=require('node:test');
const assert=require('node:assert/strict');
const copy=require('../public/selection-copy');
const view=require('../src/lib/storefront');
const catalog=require('../public/catalog');
test('15 answers on their own category pages only',()=>{
  const answers=new Set();
  for(const type of ['نیم زیپ','کاپشن','بادگیر','سویشرت','بادگیر سبک شمعی']){
    const list=copy.faq(type);
    const html=view.renderCollection([{mainCategories:[type],variants:[],isActive:false}],new URLSearchParams({type}));
    assert.equal(list.length,3);
    for(const [q,a] of list){answers.add(a);assert.ok(html.includes(q)&&html.includes(a));}
  }
  assert.equal(answers.size,15);
  assert.deepEqual(copy.faq('constructor'),[]);
  assert.ok(!view.renderCollection([]).includes('پرسش‌های خرید'));
});
test('editing a product keeps new content and does not change order attributes',()=>{
  const p={id:'44ea9ce5-a4ec-4503-9fc8-d9da089748f3',brand:'clc',title:'آزمایش',description:null,variants:[{stock:1}],basePrice:100};
  assert.match(copy.product(p).description,/صورتی/);
  assert.equal(p.description,null);
  assert.deepEqual(copy.product({...p,description:'تازه'}),{...p,description:'تازه'});
  assert.equal(copy.alt(p,'https://example.com/new.png',0),p.title);
  assert.equal(copy.alt(p,'https://example.com/new.png',2),'آزمایش، تصویر ۳');
});
test('links respect custom labels and destinations',()=>{
 const target={kind:'type',value:'کاپشن'};
 assert.equal(copy.label({label:'کاپشن سبک',target}),'همهٔ کاپشن‌ها');
 assert.equal(copy.label({label:'جدید',target}),'جدید');
 assert.equal(copy.label({label:'کاپشن سبک',target:{kind:'need',value:'پاییزه'}}),'کاپشن سبک');
});
test('show missing condition note only when appropriate',()=>{
 assert.ok(catalog.conditionPrompt({qualityGrade:'B'},{}));
 assert.equal(catalog.conditionPrompt({qualityGrade:'B',condition:'لکه'},{}),'');
 assert.equal(catalog.conditionPrompt({qualityGrade:'B'},{itemGrade:'A'}),'');
});
