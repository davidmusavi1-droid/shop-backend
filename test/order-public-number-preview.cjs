'use strict';
// Synthetic, loopback-only review server. No database or external provider.
const express=require('express'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),app=express();
const id='a55588d7-c7c7-45e6-b517-6a667037a0db',publicNumber='MTF12345678';
const order={id,orderNumber:id,publicNumber,createdAt:'2026-12-11T10:00:00Z',status:'CANCELED',stage:'CANCELED',totalPrice:2250000,paid:false,paymentState:'مدرک پرداخت رد شده',invoiceAvailable:true};
const invoice={...order,state:'مدرک پرداخت رد شده',recipient:{fullName:'مشتری ساختگی بررسی',phone:'09000000000',province:'آزمایشی',city:'آزمایشی',address:'نشانی ساختگی؛ سفارش واقعی نیست',postalCode:'0000000000'},shipping:{fee:95000,chargeMode:'PREPAID',terms:'هزینه ارسال در مبلغ نهایی منظور شده است.',method:'POST_PISHTAZ'},goodsTotal:2155000,items:[{title:'کالای ساختگی بررسی',code:'MOTIF-QA',size:'L',color:'مشکی',quantity:1,unitPrice:2155000}]};
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function shell(section,scripts){return read('public/index.html').replace(/<script[\s\S]*?<\/script>/g,'').replace('id="app" hidden','id="app"').replace(`id="${section}" class="section" hidden`,`id="${section}" class="section"`).replace('</body>',scripts+'</body>');}
app.use(express.json());
app.get('/account',(req,res)=>res.type('html').send(shell('accountPage','<script src="/customer-account.js"></script><script src="/qa-account.js"></script>')));
app.get('/qa-account.js',(req,res)=>res.type('js').send("document.addEventListener('DOMContentLoaded',()=>document.dispatchEvent(new Event('motif-account-open')));"));
app.get('/api/account/session',(req,res)=>res.json({phone:'09000000000',csrf:'fixture-only'}));
app.get('/api/account/orders',(req,res)=>res.json({orders:[order,{...order,id:'b55588d7-c7c7-45e6-b517-6a667037a0db',publicNumber:'MTF12345679',status:'PENDING',paymentState:'در انتظار تأیید مدیر',invoiceAvailable:false}],next:null}));
app.get('/tracking',(req,res)=>res.type('html').send(shell('trackingPage','<script src="/qa-tracking.js"></script>')));
app.get('/qa-tracking.js',(req,res)=>{
 const store=read('public/store.js');const start=store.indexOf("  const outcome=$('trackingOutcome');");const end=store.indexOf('  form.hidden = true;',start);
 res.type('js').send(`const $=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;},money=n=>Number(n).toLocaleString('fa-IR')+' تومان';const trackingLabels={CANCELED:'لغوشده'};const order=${JSON.stringify(order)};`+store.slice(start,end));
});
app.get('/invoices/:id',(req,res)=>res.type('html').send(require('../src/lib/invoice').render(invoice)));
app.get('/tabler-preview/',(req,res)=>{
 let html=require('../src/lib/tabler-preview').render(read('public/admin.html'));
 html=html.replace(/<script[^>]*src="(?![^\"]*(?:theme.js|tabler.js))[^\"]*"[^>]*><\/script>/g,'');
 html=html.replace('</body>','<script src="/qa-oms.js"></script><script src="/admin-oms.js"></script><script src="/qa-oms-open.js"></script></body>');res.type('html').send(html);
});
app.get('/qa-oms.js',(req,res)=>res.type('js').send("window.MotifAdminSession={request:(url,options)=>fetch(url,options)};document.getElementById('omsWorkspace').closest('section').hidden=false;document.getElementById('workspace').hidden=false;"));
app.get('/qa-oms-open.js',(req,res)=>res.type('js').send("window.MotifOMS.open();"));
const detail={...order,stage:'CANCELED',customer:'مشتری ساختگی بررسی',payment:{state:'REJECTED',method:'CARD_TRANSFER',card:{reviewedAt:order.createdAt,rejected:true}},recipient:invoice.recipient,items:[],shipping:{checkoutFee:95000,chargeMode:'PREPAID',checkoutMethod:'POST_PISHTAZ'},history:[]};
app.get('/api/admin/oms/orders',(req,res)=>res.json({orders:[detail],next:null}));
app.get('/api/admin/oms/orders/:id',(req,res)=>res.json(detail));
app.use('/tabler-preview',require('../src/lib/tabler-preview').router());
app.use(express.static(path.join(root,'public')));
app.listen(4192,'127.0.0.1',()=>console.log('Synthetic phase-two preview listening on loopback 4192'));
