const express = require('express');
const prisma = require('../lib/prisma');
const view = require('../lib/storefront');
const content = require('../lib/site-content');
const router = express.Router();
const published = async () => {
  const [settings,supportPhone] = await Promise.all([content.published(), require('../lib/support-phone').read(prisma)]);
  return {...settings,supportPhone};
};
const withLabels=products=>require('../lib/discounts').attach(prisma,products);
const query = {where:{isActive:true,variants:{some:{stock:{gt:0}}}},include:{variants:true},orderBy:{createdAt:'desc'}};
router.get('/index.html', (req,res)=>res.redirect(301,'/'));
router.get('/size-guide', (req,res)=>res.sendFile(require('node:path').resolve(__dirname,'../size-guide.html')));
router.get('/robots.txt', (req,res)=>res.type('text/plain').send('User-agent: *\nAllow: /\nSitemap: '+view.ORIGIN+'/sitemap.xml\n'));
router.get('/sitemap.xml',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {res.type('application/xml').send(view.sitemap(await prisma.product.findMany(query)));}
  catch(err){console.error('Sitemap generation failed');res.status(503).type('text/plain').send('Sitemap temporarily unavailable');}
});
router.get('/',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {const [products,settings]=await Promise.all([prisma.product.findMany(query).then(withLabels),published()]);res.type('html').send(view.renderHome(products,settings));}
  catch(err){console.error('Catalog rendering failed');res.status(503).type('html').send(view.errorPage('دریافت محصولات موقتاً ممکن نیست'));}
});
router.get('/products/:id',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {
    const p=await prisma.product.findUnique({where:{id:req.params.id},include:{variants:true}});
    if(!p?.isActive)return res.status(404).type('html').send(view.errorPage('محصول موجود یا قابل نمایش نیست'));
    if(req.path !== view.productPath(p.id)) {
      const query = new URL(req.originalUrl, view.ORIGIN).search;
      return res.redirect(301, view.productPath(p.id) + query);
    }
    await withLabels([p]);
    res.type('html').send(view.renderProduct(p,await published()));
  }catch(err){console.error('Product rendering failed');res.status(503).type('html').send(view.errorPage('دریافت محصول موقتاً ممکن نیست'));}
});
router.get('/collection',async(req,res)=>{
  const params = new URL(req.originalUrl, view.ORIGIN).searchParams;
  // Retire only the two former landing URLs. Keep explicit multi-filter searches intact.
  if (params.get('halfzip') === '1' && (params.size === 1 ||
      (params.size === 2 && params.get('season') === 'پاییز'))) {
    return res.redirect(301, require('../../public/catalog').categoryPath('نیم زیپ'));
  }
  res.set('Cache-Control','no-store');try{const [products,settings]=await Promise.all([prisma.product.findMany(query).then(withLabels),published()]);res.type('html').send(view.renderCollection(await require('../lib/showcase').ordered(prisma,products),params,settings));}
  catch{res.status(503).type('html').send(view.errorPage('دریافت مجموعه موقتاً ممکن نیست'));}
});
for(const name of ['cart','contact','account','tracking'])router.get('/'+name,async(req,res)=>{res.set('Cache-Control','no-store');try{res.type('html').send(view.renderUtility(name,await published()));}catch{res.status(503).type('html').send(view.errorPage('صفحه موقتاً در دسترس نیست'));}});
for(const name of ['shipping-guide','payment-guide','tracking-guide'])router.get('/'+name,async(req,res)=>{
 res.set('Cache-Control','no-store');
 try{const [settings,policy]=await Promise.all([published(),require('../lib/shipping-policy').read(prisma)]);
 const cutoff=name==='shipping-guide'?(await require('../lib/parcel-shipping').settings(prisma)).courierCutoff:undefined;
 res.type('html').send(view.renderGuide(name,settings,policy,require('../lib/kavenegar').liveTrackingReady(),cutoff));}
 catch{res.status(503).type('html').send(view.errorPage('راهنما موقتاً در دسترس نیست'));}
});
module.exports=router;
