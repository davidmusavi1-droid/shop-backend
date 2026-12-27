'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter, once} = require('node:events');
const http = require('node:http');
const log = require('../src/lib/crawler-log');
const addr='66.249.66.1';
const dns={reverse:async()=>['crawl-66-249-66-1.googlebot.com.'], resolve4:async()=>[addr]};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const product='/products/6e61a84d-c226-4bc1-886a-219f667125c2';
function fixture(resolver=dns) {
  const events=[];
  const middleware=log({dns:resolver,write:s=>events.push(JSON.parse(s))});
  function send({path=product,ua='Googlebot/2.1',peer=addr,headers={},method='GET',abort=false}={}) {
    const req={method,originalUrl:path,headers:{'user-agent':ua,...headers},socket:{remoteAddress:peer}};
    const res=Object.assign(new EventEmitter(),{statusCode:404,headersSent:!abort,writableFinished:!abort});
    let called=0;
    middleware(req,res,()=>called++);
    assert.equal(called,1);
    if(!abort) res.emit('finish');
    res.emit('close');
  }
  return {events,send};
}
test('direct crawler, v4 mapped, HTTP error and single output without identifiers',async()=>{
  const {events,send}=fixture();
  send({peer:'::ffff:'+addr,path:product+'?phone=private',ua:'Googlebot/2.1 Mobile private',headers:{cookie:'private','x-forwarded-for':'192.0.2.1'}});
  await tick();
  assert.equal(events.length,1);
  assert.equal(events[0].identity,'verified');
  assert.equal(events[0].status,404);
  assert.equal(events[0].path,product);
  assert.doesNotMatch(JSON.stringify(events),/private|66\.249/);
});
test('private proxy uses last hop only and does not upgrade forwarded evidence',async()=>{
  const {events,send}=fixture();
  send({peer:'10.0.0.1',headers:{'x-forwarded-for':addr+', 203.0.113.1'}});
  send({peer:'::1',headers:{'x-forwarded-for':addr},ua:'Google-InspectionTool/1.0'});
  send({peer:'192.168.1.1',headers:{'x-real-ip':addr},path:'/robots.txt'});
  await tick();
  assert.equal(events.filter(x=>x.identity==='forwarded_match').length,2);
  assert.ok(events.some(x=>x.dns==='mismatch'));
  assert.ok(events.some(x=>x.agent==='google-inspectiontool'));
});
test('wrong domain, DNS errors and missing source cannot prove identity',async()=>{
  for (const reverse of [async()=>['crawl-1.googlebot.com.example.org'],async()=>{throw Error('offline');}]) {
    const {events,send}=fixture({...dns,reverse});
    send(); send({peer:'127.0.0.1',abort:true});
    await tick();
    assert.ok(events.every(e=>e.identity==='unverified'));
    assert.ok(events.some(e=>!e.complete&&e.status===null));
  }
});
test('IPv6 and geographic crawler, cached lookup, filters sanitized',async()=>{
  let lookups=0;
  const {events,send}=fixture({reverse:async()=>{lookups++;return ['geo-crawl-1.geo.googlebot.com']},resolve6:async()=>['2001:db8::1']});
  for(let i=0;i<2;i++) send({peer:'2001:db8:0:0:0:0:0:1',path:'/collection?type='+encodeURIComponent('نیم زیپ')+'&q=private'});
  await tick();
  assert.equal(lookups,1);
  assert.equal(events[0].identity,'verified');
  assert.equal(decodeURI(events[0].path),'/collection?type=نیم زیپ');
});
test('skip customer requests, sensitive endpoints and non-public methods',async()=>{
  const {events,send}=fixture();
  for(const path of ['/account','/api/orders','/invoices/42','/products/private','/cart','/tracking']) send({path});
  send({ua:'Mozilla/5.0'});send({method:'POST'});
  await tick();assert.deepEqual(events,[]);
});
test('bounded log volume and overload warning',async()=>{
  const {events,send}=fixture();
  for(let n=0;n<305;n++) send({path:'/sitemap.xml'});
  await tick();
  assert.equal(events.length,301);
  assert.equal(events.filter(e=>e.event==='motif_crawler_limit').length,1);
});
test('real HTTP response and redirect finish before DNS resolution',async t=>{
  let done;
  let resolve; const promise=new Promise(r=>{resolve=r;});
  const middleware=log({dns:{...dns,reverse:()=>new Promise(r=>{done=r;})},write:resolve});
  const server=http.createServer((req,res)=>{
    req.originalUrl=req.url;
    middleware(req,res,()=>{res.writeHead(301,{Location:'/collection'});res.end('ok');});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/collection?halfzip=1',{redirect:'manual',headers:{'user-agent':'Googlebot/2.1','x-forwarded-for':addr}});
  assert.equal(await r.text(),'ok');assert.equal(r.status,301);
  done(await dns.reverse());assert.equal(JSON.parse(await promise).status,301);
});
