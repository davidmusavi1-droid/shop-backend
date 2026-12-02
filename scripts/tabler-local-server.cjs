'use strict';
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const {randomUUID}=require('node:crypto');
const express=require('express');
const root=path.resolve(__dirname,'..');
const home=path.join(root,'.tabler-local');
const expected='postgresql://motif_smart_test:';
function guard(env=process.env){
  const u=new URL(env.DATABASE_URL);
  if(env.NODE_ENV!=='test'||u.hostname!=='127.0.0.1'||u.port!=='59473'||
    u.username!=='motif_smart_test'||u.pathname!=='/motif_smart_test'||
    env.ADMIN_ORIGIN!=='https://127.0.0.1:4188'||
    Object.entries(env).some(([k,v])=>v&&/^(LIARA_|S3_|AWS_|KAVENEGAR_|ZIBAL_|MOTIF_C2_|DIRECT_URL$|SHADOW_DATABASE_URL$)/.test(k)) ||
    env.MOTIF_COMMERCE_V2==='true'&&(env.MOTIF_ZIBAL_PROVIDER!=='mock'||env.MOTIF_ACCOUNT_PROVIDER!=='local-file'))
    throw Error('Local preview environment rejected');
}
function storage(dir,origin){
  fs.mkdirSync(dir,{recursive:true});
  const key=url=>typeof url==='string'&&url.startsWith(origin+'/local-images/')&&
    /^[a-f0-9-]+\.(jpg|png|webp)$/.test(url.slice((origin+'/local-images/').length))
    ?url.slice((origin+'/local-images/').length):null;
  return {configured:true,canRead:url=>Boolean(key(url)),
    async read(url,max=3000000){const k=key(url);if(!k)throw Error('Invalid image');
      const b=await fs.promises.readFile(path.join(dir,k));if(b.length>max)throw Error('Image too large');return b;},
    async upload(bytes,{format='webp',digest}={}){
      const ext={jpeg:'jpg',png:'png',webp:'webp'}[format];
      if(!ext||digest&&!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid image');
      const name=(digest||randomUUID())+'.'+ext;
      await fs.promises.writeFile(path.join(dir,name),bytes,{flag:'w'});
      return {url:origin+'/local-images/'+name};
    }};
}
async function start(){
  guard();
  const db=require('../src/lib/prisma');
  const [identity]=await db.$queryRaw`SELECT current_database() AS name,current_user AS role`;
  if(identity.name!=='motif_smart_test'||identity.role!=='motif_smart_test')throw Error('Database identity mismatch');
  const admin=require('../src/middleware/requireAdmin');
  const panel=require('../src/routes/smart-panel');
  const app=express();app.disable('x-powered-by');app.use(express.json({limit:'256kb'}));
  app.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.use('/api/admin/session',require('../src/routes/admin-session')(admin.sessions));
  if(require('../src/lib/commerce-v2').enabled()){
    app.use('/api/account',require('../src/routes/customer-account')(db));
    app.use('/api/checkout',require('../src/routes/checkout'));
    app.use('/api/payment',require('../src/routes/payment'));
    app.use('/api/admin/oms/orders',admin,require('../src/routes/oms-orders'));
    app.use('/api/site',require('../src/routes/site-content'));
    app.get('/invoices/:id',async(req,res)=>{
      res.set({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'"});
      try{const {phone}=await require('../src/lib/customer-account').requireCustomer(req,db);const i=await require('../src/lib/invoice').view(db,req.params.id,phone);if(!i)return res.sendStatus(404);res.type('html').send(require('../src/lib/invoice').render(i));}
      catch(e){if(e.statusCode===401)return res.redirect('/account');res.sendStatus(e.statusCode||503);}
    });
    app.use(require('../src/routes/storefront'));
    let running=false;setInterval(async()=>{if(running)return;running=true;try{await require('../src/lib/checkout').releaseExpired(db);}catch{console.error('Local reservation cleanup requires review');}finally{running=false;}},15000).unref();
  }
  const images=path.join(home,'images');
  const provider=storage(images,process.env.ADMIN_ORIGIN);
  app.use('/local-images',admin,express.static(images,{dotfiles:'deny',index:false}));
  app.use('/api/uploads',require('../src/routes/uploads').createRouter({provider}));
  app.use('/api/products',require('../src/routes/products'));
  app.use('/api/admin/smart-panel',admin,panel.createRouter(db,{store:true,storage:provider}));
  app.use('/smart-panel',panel.assets(true));
  app.use('/tabler-preview',require('../src/lib/tabler-preview').router());
  app.use(express.static(path.join(root,'public')));
  app.use((err,req,res,next)=>res.status(err.statusCode||err.status||500).json({error:'خطای محیط آزمایشی',code:err.code}));
  const credentials=JSON.parse(fs.readFileSync(path.join(home,'tls.json'),'utf8'));
  const server=https.createServer(credentials,app);
  await new Promise(resolve=>server.listen(4188,'127.0.0.1',resolve));
  console.log('https://127.0.0.1:4188/tabler-preview/');
  console.log('رمز آزمایشی در فایل LOGIN.txt داخل .tabler-local است.');
}
module.exports={guard,storage};
if(require.main===module)start().catch(e=>{console.error('Preview stopped:',e.message);process.exit(1)});
