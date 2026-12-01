const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {render,script}=require('../src/lib/tabler-preview');
test('preview adapts current view anchors and leaves original sources intact',()=>{
 const source=fs.readFileSync('public/admin.js','utf8');
 const adapted=script('admin.js',source);
 assert.notEqual(adapted,source);
 new vm.Script(adapted);
 assert.equal((adapted.match(/MotifTabler.render\(\)/g)||[]).length,1);
 assert.equal((adapted.match(/MotifTabler.row\(row\)/g)||[]).length,1);
 assert.equal((adapted.match(/MotifTabler.editor\(\)/g)||[]).length,1);
 const html=render(fs.readFileSync('public/admin.html','utf8'));
 assert(html.indexOf('theme.js')<html.indexOf('tabler.css'));
 assert(html.includes('navbar-vertical'));
 assert(html.includes('offcanvas offcanvas-end'));
 assert(html.includes('id="approveDossier"'));
 assert(html.includes('/tabler-preview/admin.js'));
});
test('appearance accepts only light/dark and survives storage denial',()=>{
 const source=fs.readFileSync('private/tabler-preview/theme.js','utf8');
 for(const saved of [null,'dark','light','invalid']){
  const attrs={};
  const store={getItem:()=>saved,setItem:(k,v)=>{store.value=v}};
  const context={localStorage:store,window:{},document:{setAttribute:(k,v)=>attrs[k]=v,getAttribute:k=>attrs[k],querySelectorAll:()=>[]}};
  context.document.documentElement=context.document;
  vm.runInNewContext(source,context);
  assert.equal(attrs['data-bs-theme'],saved==='light'?'light':'dark');
  context.window.MotifAppearance.toggle();
  assert.equal(store.value,saved==='light'?'dark':'light');
 }
 const attrs={};
 const document={setAttribute:(k,v)=>attrs[k]=v,getAttribute:k=>attrs[k],querySelectorAll:()=>[]};
 document.documentElement=document;
 const context={window:{},document,localStorage:{getItem(){throw Error('denied')},setItem(){throw Error('denied')}}};
 vm.runInNewContext(source,context);
 context.window.MotifAppearance.toggle();
 assert.equal(attrs['data-bs-theme'],'light');
});
