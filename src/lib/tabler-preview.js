'use strict';
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const root = path.resolve(__dirname, '../..');

function render(html) {
  return html.replace('</head>', '<link rel="stylesheet" href="/tabler-preview/tabler.css"><link rel="stylesheet" href="/tabler-preview/motif.css"></head>')
    .replace('</body>', '<script src="/tabler-preview/motif.js"></script></body>');
}
function router() {
  const app = express.Router();
  app.use((req,res,next) => {
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'"});
    next();
  });
  app.get('/', (req,res)=>res.type('html').send(render(fs.readFileSync(path.join(root,'public/admin.html'),'utf8'))));
  app.get('/dossiers', (req,res)=>res.type('html').send(render(fs.readFileSync(path.join(root,'private/smart-panel/index.html'),'utf8'))));
  app.get('/tabler.css', (req,res)=>res.sendFile(path.join(root,'node_modules/@tabler/core/dist/css/tabler.rtl.min.css')));
  app.use(express.static(path.join(root,'private/tabler-preview')));
  return app;
}
module.exports = {render,router};
