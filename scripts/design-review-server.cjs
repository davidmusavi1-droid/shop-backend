'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),images=path.join(root,'test-results/design-review');
const groups=[['orders','سفارش‌ها'],['order-detail','جزئیات سفارش'],['shipping','ارسال و هماهنگی'],['appearance','مدیریت کاورها'],['dossiers','پرونده محصولات'],['account','حساب مشتری'],['invoice','فاکتور'],['home','صفحه اصلی']];
const screens=groups.flatMap(([key,title])=>[1440,768,390].map(width=>({file:key+'-'+width+'.png',title,width}))).concat([
 {file:'orders-light.png',title:'سفارش‌ها؛ حالت روشن',width:1440},
 {file:'cart-quoted.png',title:'سبد و مشخصات گیرنده',width:390},
 {file:'payment-choice.png',title:'انتخاب روش پرداخت',width:390},
 {file:'payment-card.png',title:'ثبت مدرک کارت‌به‌کارت؛ داده ساختگی',width:390}
]).filter(s=>fs.existsSync(path.join(images,s.file)));
const allowed=new Set(screens.map(s=>s.file));
const server=http.createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex,nofollow');
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'");
 const url=new URL(req.url,'http://127.0.0.1:4190');
 if(req.method!=='GET'){res.writeHead(405);return res.end();}
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync(path.join(root,'private/design-review/index.html')));}
 if(url.pathname==='/viewer.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');return res.end(fs.readFileSync(path.join(root,'private/design-review/viewer.js')));}
 if(url.pathname==='/screens'){res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(screens));}
 const file=url.pathname.startsWith('/images/')?url.pathname.slice(8):null;
 if(file&&allowed.has(file)){res.setHeader('Content-Type','image/png');return fs.createReadStream(path.join(images,file)).pipe(res);}
 res.writeHead(404);res.end('Not found');
});
server.listen(4190,'127.0.0.1',()=>console.log('Design review: http://127.0.0.1:4190/'));
server.on('error',()=>{console.error('Design viewer could not start; port 4190 may be occupied.');process.exitCode=1;});
