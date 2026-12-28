require('./lib/zibal-sandbox').assertSandboxEnvironment(process.env);
const smartStore = process.env.MOTIF_SMART_PANEL === 'store';
const smartTest = process.env.MOTIF_SMART_PANEL === 'test'
  ? require('./lib/smart-panel/test-environment').assertTestEnvironment()
  : null;
const { configuration, storeConfiguration, liaraProvider } = require('./lib/smart-panel/liara');
const c2 = smartStore ? storeConfiguration(process.env) : smartTest ? configuration(process.env, smartTest) : null;
const express = require('express');
const cors = require('cors');
const prisma = require('./lib/prisma');
const productSchema = require('./lib/prepare-products');
const contentSchema = require('./lib/prepare-content');

const productsRouter = require('./routes/products');
const ordersRouter = require('./routes/orders');
const paymentRouter = require('./routes/payment');

const app = express();
const stagingAccess = require('./lib/staging-access').createStagingAccess(process.env);
if (stagingAccess) app.use(stagingAccess);
if (process.env.MOTIF_TABLER_PREVIEW === 'true') {
  if (!smartTest) throw new Error('Tabler preview requires the isolated smart-panel test environment');
  app.use('/tabler-preview', require('./lib/tabler-preview').router());
  app.get('/admin.html',(req,res)=>res.redirect('/tabler-preview/'));
}
if(require('./lib/commerce-v2').enabled() && process.env.MOTIF_TABLER_PREVIEW!=='true'){
  app.use('/tabler-preview',require('./lib/tabler-preview').router());
  app.get('/admin.html',(req,res)=>res.redirect('/tabler-preview/'));
}
if (process.env.MOTIF_CRAWLER_LOG !== 'off') app.use(require('./lib/crawler-log')());
app.use(cors());
app.use(express.json({limit:'256kb'}));
app.use('/api/account', require('./routes/customer-account')(prisma));
app.get('/invoices/:id', require('./routes/invoice')(prisma));

app.get('/health', async (req, res) => {
  try { await contentSchema.ready(prisma);res.json({ok:true,contentReady:true}); }
  catch { res.status(503).json({ok:false,contentReady:false}); }
});
app.get('/media/products/:file/:size', require('./lib/photo-delivery')(
  require('./lib/image-storage').createStorage()
));
app.use(require('./routes/storefront'));
app.use(express.static('public', { setHeaders(res, path) {
  if (path.endsWith('/admin.html')) {
    res.set('Cache-Control', 'no-store');
    res.set('Content-Security-Policy', "frame-ancestors 'none'");
  }
} }));
app.use('/api', (req, res, next) => { res.set('X-Robots-Tag', 'noindex'); next(); });
app.use('/api/admin/session', require('./routes/admin-session')(require('./middleware/requireAdmin').sessions));
if (smartTest || smartStore) {
  const requireAdmin = require('./middleware/requireAdmin');
  const panel = require('./routes/smart-panel');
  app.use('/api/admin/smart-panel', requireAdmin, panel.createRouter(prisma, {
    ...smartTest,
    store: smartStore,
    storage: smartStore ? require('./lib/image-storage').createStorage() : null,
    c2: c2 && { ...c2, provider: liaraProvider(c2) },
  }));
  if (require('./lib/commerce-v2').enabled() || process.env.MOTIF_TABLER_PREVIEW === 'true') {
    app.get(['/smart-panel','/smart-panel/','/smart-panel/index.html'],(req,res)=>res.redirect('/tabler-preview/#dossiers'));
  }
  app.use('/smart-panel', panel.assets(smartStore));
}
app.use('/api/uploads', require('./routes/uploads'));
app.use('/api/site', require('./routes/site-content'));
app.use('/api/products', productsRouter);
const installmentGateway=require('./lib/torob-client').gateway();
require('./routes/torobpay')(app, prisma, installmentGateway);
if(!smartTest && process.env.MOTIF_STAGING_PRIVATE!=='true'){
  require('./lib/torob-products').install(app,prisma,Boolean(installmentGateway));
  require('./lib/torob-webhook').start(prisma);
}
app.use('/api/admin/prices', require('./middleware/requireAdmin'), require('./routes/prices')(prisma));
app.use('/api/admin/oms/orders', require('./middleware/requireAdmin'), require('./routes/oms-orders'));
app.use('/api/orders', ordersRouter);
app.use('/api/checkout', require('./routes/checkout'));
app.use('/api/payment', paymentRouter);

app.use((req, res) => res.status(404).type('html').send(require('./lib/storefront').errorPage('صفحه پیدا نشد')));

app.use((err, req, res, next) => {
  if (req.path.startsWith('/api/admin/session')) {
    console.error('Admin session request failed', err.code || err.type || 'UNKNOWN');
    const status = err.statusCode || 500;
    return res.status(status).json({ error: status >= 500 ? 'بررسی نشست موقتاً ممکن نیست.' : 'درخواست نشست نامعتبر است.' });
  }
  if (req.path.startsWith('/api/admin/smart-panel')) {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    return res.status(status).json({ code: 'INVALID_REQUEST', error: 'درخواست پنل هوشمند معتبر نیست.' });
  }
  return require('./middleware/public-error')(err, req, res, next);
});

const PORT = process.env.PORT || 4000;
// Startup is the final guard even when platform pre-deploy hooks are skipped.
(async () => {
  if (smartTest) await require('./lib/smart-panel/test-environment').verifyTestDatabase(prisma, smartTest);
  await productSchema.prepare(prisma);
  await contentSchema.prepare(prisma);
  require('./lib/admin-session').settings(process.env);
  await prisma.adminSession.findFirst({ select: { tokenHash: true } });
  if (process.env.MOTIF_CHECKOUT_PREVIEW === 'true' || require('./lib/commerce-v2').enabled()) {
    const { releaseExpired } = require('./lib/checkout');
    let releasing = false;
    const release = async () => {
      if (releasing) return;
      releasing = true;
      try { await releaseExpired(prisma); }
      catch (error) { console.error('Reservation cleanup failed', error.code || 'UNKNOWN'); }
      finally { releasing = false; }
    };
    setInterval(release, 15000).unref();
    void release();
  }
  console.log('Content schema readiness verified');
  if(require('./lib/commerce-v2').enabled() && process.env.MOTIF_CUSTOMER_SMS_ENABLED==='true'){
    let sending=false;
    setInterval(async()=>{if(sending)return;sending=true;try{await require('../scripts/send-customer-notifications.cjs').deliver(prisma);}catch{console.error('Customer notifications require review');}finally{sending=false;}},30000).unref();
  }
  const listening = () => console.log(`سرور روی پورت ${PORT} اجرا شد`);
  if (smartTest) app.listen(smartTest.port, '127.0.0.1', listening);
  else app.listen(PORT, () => {
    listening();
    const store = require('./lib/image-storage').createStorage();
    if (store.configured && process.env.MOTIF_STAGING_PRIVATE !== 'true') {
      require('./lib/display-images').warm(store,prisma,require('./lib/site-content'))
        .catch(()=>console.warn('Display preparation incomplete; original photos retained'));
    }
  });
})().catch(err=>{
  console.error('Content schema preparation failed',err.code||'UNKNOWN');
  process.exitCode=1;
  prisma.$disconnect();
});

