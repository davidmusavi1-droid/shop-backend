'use strict';
const fs=require('node:fs');
const path=require('node:path');
const express=require('express');
const root=path.resolve(__dirname,'../..');

function script(name,source){
  if(name==='admin.js'){
    source=source.replace('    return n;','    return window.MotifTabler.enhance(n);');
    const start=source.indexOf('function card(p) {');
    const end=source.indexOf('function render() {',start);
    source=source.slice(0,start)+source.slice(start,end).replace('  return row;','  return window.MotifTabler.row(row);')+source.slice(end);
    source=source.replace('  $("nextPage").disabled = page === pages;','  $("nextPage").disabled = page === pages;\n  window.MotifTabler.render();');
    source=source.replace('  if (!editing && step === 5) review();','  if (!editing && step === 5) review();\n  window.MotifTabler.editor();');
  }
  if(name==='admin-fields.js'){
    source=source.replaceAll('return label;','return window.MotifTabler.enhance(label);')
      .replaceAll('return box;','return window.MotifTabler.enhance(box);');
  }
  return source;
}
function render(html){
  const shell='<nav class="preview-switch" aria-label="محرر محصولات"><a class="btn btn-outline-primary" href="/tabler-preview/">محصولات و گونه‌ها</a><a class="btn btn-outline-primary" href="/tabler-preview/dossiers">پرونده، تأیید و انتشار</a><button type="button" class="btn btn-outline-secondary" data-appearance></button><button type="button" class="btn btn-outline-secondary mobile-menu" data-bs-toggle="offcanvas" data-bs-target="#previewDrawer" aria-controls="previewDrawer">منو</button></nav>';
  html=html.replace('</head>','<script src="/tabler-preview/theme.js"></script><link rel="stylesheet" href="/tabler-preview/tabler.css"><link rel="stylesheet" href="/tabler-preview/motif.css"></head>');
  html=html.replace('<body>','<body>'+shell);
  html=html.replace('href="/admin.html"','href="/tabler-preview/"');
  html=html.replace('class="sidebar"','class="sidebar navbar navbar-vertical navbar-expand-lg"')
    .replace('id="desktopNav"','class="navbar-nav" id="desktopNav"');
  html=html.replace('انتخاب‌های تازه را آماده کنیم.','ادامهٔ کار محصولات')
    .replace('از اولین جزئیات تا آخرین بررسی؛ همه‌چیز یک‌جا.','پیش‌نویس‌ها و محصولات نیازمند تکمیل را بررسی کنید.');
  html=html.replace('<button type="button" id="publish"','<button type="button" id="approveDossier" class="btn btn-outline-primary" title="تأیید اطلاعات و تصاویر همین فرم؛ انتشار اقدام مستقلی است.">تأیید نهایی پرونده…</button><button type="button" id="publish"');
  html=html.replace(/src="\/admin(?:-fields)?\.js[^"]*"/g,match=>match.replace('/admin','/tabler-preview/admin'));
  const insert='<script src="/tabler-preview/tabler.js"></script><script src="/tabler-preview/motif.js"></script>';
  if(html.includes('src="/tabler-preview/admin-fields.js')){
    html=html.replace('<script src="/tabler-preview/admin-fields.js',insert+'<script src="/tabler-preview/admin-fields.js');
  }else html=html.replace('</body>',insert+'</body>');
  return html.replace('</body>','<div class="offcanvas offcanvas-end" tabindex="-1" id="previewDrawer" aria-labelledby="previewDrawerTitle"><div class="offcanvas-header"><h2 id="previewDrawerTitle" class="offcanvas-title">MOTIF</h2><button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="بستن منو"></button></div><nav class="offcanvas-body navbar-nav" id="drawerNav"></nav></div></body>');
}
function router(){
  const app=express.Router();
  app.use((req,res,next)=>{
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'"});
    next();
  });
  app.get('/',(req,res)=>{
    res.set('Content-Security-Policy',res.get('Content-Security-Policy').replace("frame-ancestors 'self'","frame-ancestors 'none'"));
    res.type('html').send(render(fs.readFileSync(path.join(root,'public/admin.html'),'utf8')));
  });
  app.get('/dossiers',(req,res)=>res.redirect('/tabler-preview/#dossiers'));
  app.get('/dossier-content',(req,res)=>{
    const {uuid} = require('./smart-panel/validation');
    if (![req.query.product,req.query.dossier].every(id => typeof id === 'string' && uuid.test(id))) {
      return res.status(400).type('text').send('برای تحقیق، یک محصول را از داخل فرم Tabler باز کنید.');
    }
    res.sendFile(path.join(root,'private/tabler-preview/research.html'));
  });
  app.get('/tabler.css',(req,res)=>res.sendFile(path.join(root,'node_modules/@tabler/core/dist/css/tabler.rtl.min.css')));
  app.get('/tabler.js',(req,res)=>res.sendFile(path.join(root,'node_modules/@tabler/core/dist/js/tabler.min.js')));
  for(const name of ['admin.js','admin-fields.js'])app.get('/'+name,(req,res)=>res.type('js').send(script(name,fs.readFileSync(path.join(root,'public',name),'utf8'))));
  app.use(express.static(path.join(root,'private/tabler-preview')));
  return app;
}
module.exports={render,router,script};
