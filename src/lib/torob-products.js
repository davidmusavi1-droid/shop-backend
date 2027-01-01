'use strict';
const {createPublicKey,verify}=require('node:crypto');
// https://github.com/torob/Torob-Sync/blob/main/torob_api_token_guide.md
const publicKey=createPublicKey(`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAt6Mu4T0pBORY11W+QeM35UsmLO3vsf+6yKpFDEImFk0=
-----END PUBLIC KEY-----`);
const {conditionLabel}=require('../../public/catalog');
const host='motifdress.com';
const origin='https://'+host;
const pageUrl=id=>origin+'/products/'+encodeURIComponent(id);
const limit=100;

function authenticated(headers,key=publicKey,now=Math.floor(Date.now()/1000)){
  const token=headers['x-torob-token'];
  if(headers.host?.toLowerCase()!==host || headers['x-torob-token-version']!=='1' ||
    typeof token!=='string' || token.length>4096) return false;
  try {
    const parts=token.split('.');
    if(parts.length!==3 || !parts.every(s=>/^[\w-]+$/.test(s))) return false;
    const [h,p,s]=parts;
    const sig=Buffer.from(s,'base64url');
    if(sig.toString('base64url')!==s || !verify(null,Buffer.from(h+'.'+p),key,sig)) return false;
    const decode=value=>JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
    const header=decode(h),claims=decode(p);
    return header.alg==='EdDSA' && !header.crit && header.b64!==false &&
      (header.v===undefined || header.v===1) && claims.aud===host &&
      Number.isSafeInteger(claims.nbf) && Number.isSafeInteger(claims.exp) &&
      claims.nbf<=now && now<claims.exp;
  } catch { return false; }
}

const invalid=()=>{throw Object.assign(new Error('Invalid Torob request'),{invalid:true});};
function query(body){
  if(!body || typeof body!=='object' || Array.isArray(body)) invalid();
  const keys=Object.keys(body).sort().join(',');
  if(keys==='page_urls' || keys==='page_uniques'){
    const values=body[keys];
    if(!Array.isArray(values)||!values.length||values.length>1000) invalid();
    const ids=values.map(value=>{
      if(typeof value!=='string'||!value.trim()||value.includes('\0')) invalid();
      if(keys==='page_uniques') return value.length<=200?value:invalid();
      let url;
      try{url=new URL(value);}catch{invalid();}
      if(value.length>1500 || !['http:','https:'].includes(url.protocol)) invalid();
      if(![origin,'https://www.'+host].includes(url.origin)||url.username||url.password)return null;
      return /^\/products\/([\w-]+)\/?$/.exec(url.pathname)?.[1]||null;
    }).filter(Boolean);
    return {id:{in:ids}};
  }
  if(body.sort==='product_id_desc' && ['sort','cursor,sort'].includes(keys)){
    if(keys==='cursor,sort' && (typeof body.cursor!=='string'|| !/^[\w-]{1,200}$/.test(body.cursor))) invalid();
    return body.cursor?{id:{lt:body.cursor}}:{};
  }
  if(keys!=='page,sort' || !['date_added_desc','date_updated_desc'].includes(body.sort) ||
    !Number.isInteger(body.page)||body.page<1||body.page>21474836) invalid();
  return {};
}
const productSelect={id:true,title:true,images:true,productType:true,qualityGrade:true,
  brand:true,createdAt:true,updatedAt:true,basePrice:true};
function offer(p){
  const available=p.variants.filter(v=>v.stock>0 && Number.isSafeInteger(p.basePrice+v.priceDelta) && p.basePrice+v.priceDelta>0);
  const variant=available.sort((a,b)=>a.priceDelta-b.priceDelta)[0];
  return {variant,price:variant?p.basePrice+variant.priceDelta:0,availability:!!variant};
}
function format(p,installments){
  const {variant,price,availability}=offer(p);
  const v=variant||p.variants[0]||{};
  const grade=v.itemGrade||p.qualityGrade;
  const spec={};
  const condition=conditionLabel(grade);
  if(condition)spec['وضعیت کارکرد']=condition;
  for(const [label,value] of [['سایز',v.size],['رنگ',v.color],['برند',p.brand],['گرید',grade==='A_PLUS'?'A+':grade]])
    if(value)spec[label]=value;
  const image_links=[...new Set([...p.images,...p.variants.flatMap(row=>row.itemImages||[])])].filter(src=>{
    try{
      const url=new URL(src);
      return src.length<=1000 && url.protocol==='https:' && !url.username && !url.password;
    } catch {return false;}
  });
  return {page_unique:p.id,page_url:pageUrl(p.id),product_group_id:p.id,
    title:p.title.slice(0,500),current_price:availability?price:0,availability,
    category_name:p.productType?.slice(0,200),spec,image_links,
    date_added:p.createdAt.toISOString(),date_updated:p.updatedAt.toISOString(),
    ...(installments?{installment_providers:['torobpay']}:{})};
}
async function feed(db,body,installments=false){
  const where={...query(body),isActive:true};
  const cursor=body.sort==='product_id_desc',paged=!!body.page;
  const orderBy=paged?[{[body.sort==='date_added_desc'?'createdAt':'updatedAt']:'desc'},{id:'desc'}]:[{id:'desc'}];
  const options={where,orderBy,select:{...productSelect,variants:{orderBy:{id:'asc'},
    select:{id:true,stock:true,priceDelta:true,size:true,color:true,itemGrade:true,itemImages:true}}}};
  if(cursor)options.take=limit+1;
  if(paged)Object.assign(options,{take:limit,skip:(body.page-1)*limit});
  const result=await db.$transaction(async tx=>{
    const rows=await tx.product.findMany(options);
    return {rows,total:paged?await tx.product.count({where}):rows.length};
  },{isolationLevel:'RepeatableRead'});
  const more=cursor && result.rows.length>limit;
  if(more) result.rows.pop();
  return {api_version:'torob_api_v3',...(cursor?{}:{current_page:body.page||1}),
    total:cursor?null:result.total,max_pages:cursor?null:Math.max(1,Math.ceil(result.total/limit)),
    next_cursor:more?result.rows.at(-1).id:null,products:result.rows.map(v=>format(v,installments))};
}
function install(app,db,installments){
  app.post('/torob_api/v3/products',async(req,res)=>{
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex'});
    if(!authenticated(req.headers))return res.status(401).json({error:'Unauthorized'});
    if(!req.is('application/json'))return res.status(400).json({error:'JSON required'});
    try {res.json(await feed(db,req.body,installments));}
    catch(e){res.status(e.invalid?400:503).json({error:e.invalid?'Invalid parameters':'Temporarily unavailable'});}
  });
}
module.exports={offer,install,authenticated,query,feed,format,pageUrl,origin,limit};
