'use strict';
const {setTimeout:delay}=require('node:timers/promises');
const {origin,pageUrl,offer}=require('./torob-products');
const {catalog}=require('./price-batch');
const base='https://api.torob.com/shop-api/v1/';
const problem=(message,priceStatus=502)=>Object.assign(new Error(message),{priceStatus});
const malformed=()=>problem('پاسخ ترب کامل نیست. دوباره بررسی کنید.');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran'}).format(new Date());
function canonical(value){
  try{
    const url=new URL(value);
    if(![origin,'https://www.motifdress.com'].includes(url.origin)||url.username||url.password)return null;
    return origin+url.pathname.replace(/\/$/,'');
  }catch{return null;}
}
function compare(products,remote){
  const urls=new Map(),used=new Set();
  for(const item of remote){
    if(!item || typeof item.product_id!=='string'||typeof item.availability!=='boolean'||
      !Number.isSafeInteger(item.price)||item.price<0||!Array.isArray(item.statuses))throw malformed();
    const url=canonical(item.page_url);
    if(!urls.has(url))urls.set(url,[]);
    urls.get(url).push(item);
  }
  const rows=[];
  for(const p of products){
    const same=urls.get(pageUrl(p.id))||[];
    const main=same.length===1 && same[0].product_id===p.id;
    const best=offer(p);
    for(const v of main?[best.variant||p.variants[0]||{}]:p.variants){
      const exact=same.filter(x=>x.product_id===v.id);
      // The old crawler can supply an ID unrelated to our variant UUID.
      const item=main?same[0]:exact.length===1?exact[0]:same.length===1&&p.variants.length===1?same[0]:null;
      if(item)used.add(item);
      const price=main?best.price:p.basePrice+v.priceDelta,available=v.stock>0&&price>0;
      const state=!item?(same.length?'ambiguous':'missing'):
        item.availability!==available?'stock':
        available&&item.price!==price?'price':
        item.statuses.length||item.error_title?'review':available?'same':'unavailable';
      rows.push({title:p.title,sku:v.sku,price,available,state,
        remotePrice:item?.price??null,remoteStock:item?.availability??null,
        updated:item?.updated_at||null,status:item?.statuses[0]||null});
    }
  }
  return {rows,unmatched:remote.length-used.size};
}
function shopReader(db,env=process.env,send=fetch,pause=delay){
  let active,lastStart=0;
  async function request(resource,params){
    const url=new URL(resource+'/',base);
    url.search=new URLSearchParams({domain:'motifdress.com',page_size:'500',...params});
    await pause(Math.max(0,lastStart+260-Date.now()));
    lastStart=Date.now();
    const options={headers:{Authorization:'Bearer '+env.TOROB_SHOP_TOKEN,'Content-Type':'application/json'},
      redirect:'error',signal:AbortSignal.timeout(9000)};
    if(resource==='products')Object.assign(options,{method:'POST',body:'{}'});
    try{
      const response=await send(url,options);
      if([401,403].includes(response.status))throw problem('ترب دسترسی فروشگاه را تأیید نکرد. توکن و دامنه را بررسی کنید.');
      if(response.status===429)throw problem('تعداد درخواست‌ها زیاد است. یک دقیقه دیگر تلاش کنید.',429);
      if(!response.ok)throw malformed();
      const body=await response.json();
      if(!Array.isArray(body?.results))throw malformed();
      return body;
    }catch(error){
      if(error.priceStatus)throw error;
      throw problem('ارتباط با ترب برقرار نشد. کمی بعد دوباره بررسی کنید.');
    }
  }
  async function products(){
    const items=[],seen=new Set();
    let params={};
    for(let i=0;i<20;i++){
      const body=await request('products',params);
      items.push(...body.results);
      if(body.next===null)return items;
      // Never send the bearer token to a URL supplied in a response.
      let cursor;
      try{cursor=new URL(body.next).searchParams.get('cursor');}catch{throw malformed();}
      if(!cursor||cursor.length>2048||seen.has(cursor))throw malformed();
      seen.add(cursor);params={cursor};
    }
    throw malformed();
  }
  async function clicks(){
    const date=today();
    let count=0,sessions=0,cost=0;
    for(let page=1;page<=20;page++){
      const data=await request('clicks',{date,page:String(page)});
      if(!Number.isSafeInteger(data.count)||data.count<0)throw malformed();
      for(const row of data.results){
        if(typeof row.new_session!=='boolean'||!Number.isSafeInteger(row.click_price))throw malformed();
        count++;sessions+=Number(row.new_session);cost+=row.click_price;
      }
      if(count===data.count)return {date,count,sessions,cost};
      if(!data.results.length||count>data.count)throw malformed();
    }
    throw malformed();
  }
  async function report(){
    if(env.NODE_ENV!=='production'||env.MOTIF_ACCOUNT_ORIGIN!==origin||env.MOTIF_STAGING_PRIVATE==='true'||
      !/^[!-~]+$/.test(env.TOROB_SHOP_TOKEN||''))throw problem('توکن Shop API هنوز برای موتیف تنظیم نشده است.',503);
    const remote=await products();
    const stats=await clicks().catch(()=>null);
    const result=compare(await catalog(db),remote);
    return {...result,stats,checkedAt:new Date().toISOString()};
  }
  return ()=>active|| (active=report().finally(()=>{active=null;}));
}
module.exports={shopReader,compare};
