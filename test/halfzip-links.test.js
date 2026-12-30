const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const catalog = require('../public/catalog');
const site = require('../public/site-content');
const view = require('../src/lib/storefront');
const path = catalog.categoryPath('نیم زیپ');

test('new and previously published half-zip targets share the category URL', () => {
  const legacy = {kind:'halfzip', value:''};
  assert.equal(site.targetHref(legacy),path);
  assert.equal(site.targetHref(site.defaults.covers[1].target),path);
  const old = {...site.defaults.covers[1],target:legacy,label:'نیم‌زیپ‌های پاییزه'};
  const covers = site.coversOf([site.defaults.covers[0],old,...site.defaults.covers.slice(2)]);
  assert.equal(covers[1].label,'نیم‌زیپ‌ها');
  assert.equal(site.coversOf([{...old,label:'سفارشی'}])[0].label,'سفارشی');
  const html = view.renderHome([],{...site.defaults,covers});
  assert.ok(html.includes('href="'+path+'"'));
  assert.doesNotMatch(html,/halfzip=1/);
  assert.equal(site.targetHref(site.defaults.covers[0].target),catalog.categoryPath('بادگیر'));
  assert.equal(catalog.collectionCategory([],new URL(path,view.ORIGIN).searchParams),'نیم زیپ');
});

test('legacy links redirect once, manual filters still render', async () => {
  const routes = {};
  const deps = {
    express:{Router:()=>({get:(url,fn)=>{routes[url]=fn;}})},
    '../lib/prisma':{product:{findMany:async()=>[]},shippingOperations:{findUnique:async()=>({settings:{supportPhone:'02112345678'}})}},
    '../lib/support-phone':require('../src/lib/support-phone'),
    '../lib/discounts':require('../src/lib/discounts'),
    '../lib/showcase':{ordered:async()=>[]},
    '../lib/site-content':{published:async()=>site.defaults},
    '../lib/storefront':view, '../../public/catalog':catalog
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/routes/storefront'),'utf8'),
    {module:{},URL,require:key=>deps[key]});
  const run = async originalUrl => { let body; const result = await routes['/collection']({originalUrl},{
    redirect:(code,to)=>[code,to],set(){},type(){return this;},send:html=>{body=html;}
  }); return result ?? body; };
  for (const q of ['halfzip=1','halfzip=1&season='+encodeURIComponent('پاییز')])
    assert.deepEqual(await run('/collection?'+q),[301,path]);
  assert.ok((await run(path)).includes('rel="canonical" href="'+view.ORIGIN+path+'"'));
  for(const url of [path+'&season=پاییز','/collection?halfzip=1&season=زمستان','/collection?halfzip=1&size=L'])
    assert.equal(typeof await run(url),'string');
});
