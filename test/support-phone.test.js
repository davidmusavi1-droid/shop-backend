const test=require('node:test'),assert=require('node:assert/strict');
const support=require('../src/lib/support-phone');
const view=require('../src/lib/storefront');
const site=require('../public/site-content');
test('the public phone comes from saved shipping settings',async()=>{
 const db={shippingOperations:{findUnique:async()=>({settings:{supportPhone:'02112345678'}})}};
 assert.equal(await support.read(db),'02112345678');
 assert.equal(await support.read({shippingOperations:{findUnique:async()=>({settings:{supportPhone:''}})}}),'');
 assert.equal(support.link('invalid"><script>'),'');
});
test('contact, footer, and courier phone use the same public phone',()=>{
 const html=view.renderUtility('contact',{...site.defaults,supportPhone:'02112345678'});
 assert.equal((html.match(/href="tel:02112345678"/g)||[]).length,4);
 assert.doesNotMatch(html,/09101850629|۰۹۱۰۱۸۵۰۶۲۹/);
 assert.doesNotMatch(view.renderUtility('contact',{...site.defaults,supportPhone:''}),/href="tel:/);
});
