const test=require('node:test');
const assert=require('node:assert/strict');
const {arrange,save}=require('../src/lib/showcase');
const {filterProducts,variants,queryFilter}=require('../public/catalog');
const ids=keys=>keys.map(id=>({id}));
test('order survives stock changes and new arrivals',async()=>{
  let row;
  const db={$transaction:cb=>cb(db),product:{findMany:async()=>ids(['a','b','c'])},siteContent:{
    findUnique:async()=>row,create:async({data})=>{row=data;},
    updateMany:async({data})=>{row.published=data.published;row.version++;return {count:1};}
  }};
  const body={version:0,order:['b','c','a'],pinned:['b']};
  await save(db,body);
  await assert.rejects(save(db,body),{statusCode:409});
  await assert.rejects(save(db,{...body,version:1,order:['b','b','a']}),{statusCode:400});
  await assert.rejects(save(db,{...body,version:1,pinned:['a']}),{statusCode:400});
  db.product.findMany=async()=>ids(['a','c']);
  await assert.rejects(save(db,{...body,version:1}),{statusCode:409});
  await save(db,{version:1,order:['a','c'],pinned:[]});
  assert.deepEqual(arrange(ids(['d','a','b','c']),row.published),ids(['b','a','c','d']));
  assert.deepEqual(arrange(ids(['a','c']),row.published),ids(['a','c']));
});
test('grade, inventory and measurements must match the same variant',()=>{
  const p={isActive:true,qualityGrade:'B',variants:[
    {stock:1,itemGrade:'A_PLUS',size:'L',chestWidthCm:56},
    {stock:1,size:'XL',chestWidthCm:60},
    {stock:0,itemGrade:'A',size:'XL'}]};
  const match=s=>variants(p,queryFilter(new URLSearchParams(s)));
  assert.equal(match('grade=A_PLUS&grade=B').length,2);
  assert.equal(match('grade=A_PLUS&size=XL').length,0);
  assert.equal(match('grade=B&width=56').length,0);
  assert.equal(match('grade=B&size=XL')[0].size,'XL');
  assert.equal(match('grade=A').length,0);
  const old={...p,createdAt:'2026-01-01'},recent={...p,createdAt:'2026-03-01'};
  assert.equal(filterProducts([old,recent],new URLSearchParams('grade=B'))[0],old);
  assert.equal(filterProducts([old,recent],new URLSearchParams('sort=new'))[0],recent);
});
