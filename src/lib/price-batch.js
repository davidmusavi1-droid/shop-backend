'use strict';
const {createHash} = require('node:crypto');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function check(ok, message='اطلاعات تغییر قیمت معتبر نیست.', status=400) {
  if (!ok) throw Object.assign(new Error(message), {priceStatus:status});
}
const fresh = ok => check(ok,'اطلاعات کالا تغییر کرده یا رزرو شده است. فهرست را تازه کنید.',409);
function calculate(price, {kind, direction, amount, step}) {
  check(['percent','fixed'].includes(kind) && [1,-1].includes(direction));
  check(Number.isSafeInteger(amount) && amount>0 && amount <= (kind==='percent'?100000:2147483647));
  check([1,10000,50000,100000].includes(step));
  // Percent input uses basis points. Round only once, half up.
  const numerator = kind==='percent' ? price*(10000+direction*amount) : (price+direction*amount)*10000;
  const result = Math.round(numerator/(10000*step))*step;
  check(result>0 && result<=2147483647,'قیمت نهایی باید مثبت و در محدوده مجاز باشد.');
  check((result-price)*direction>=0,'گرد کردن جهت تغییر را معکوس می‌کند. گام کوچک‌تری انتخاب کنید.');
  return result;
}
const select = {
  id:true,title:true,brand:true,productType:true,mainCategories:true,qualityGrade:true,
  basePrice:true,updatedAt:true,
  variants:{orderBy:{id:'asc'},select:{
    id:true,sku:true,size:true,color:true,itemGrade:true,stock:true,priceDelta:true
  }},
  orderItems:{where:{order:{status:'PENDING'}},take:1,select:{variantId:true}}
};
async function catalog(db, ids) {
  const result=await db.product.findMany({
    where:{isActive:true,...(ids?{variants:{some:{id:{in:ids}}}}:{})},
    select,orderBy:{id:'asc'}
  });
  return result.map(({orderItems,updatedAt,...p})=>({...p,updatedAt:updatedAt.toISOString(),locked:!!orderItems.length}));
}
function snapshot(p) {
  return {id:p.id,basePrice:p.basePrice,variants:p.variants.map(v=>({id:v.id,priceDelta:v.priceDelta}))};
}
function plan(products, ids, rule, restore) {
  const chosen=new Set(ids);
  check(ids.length && ids.length<=500 && ids.length===chosen.size);
  const rows=[], targets=[];
  let found=0;
  for(const p of products) {
    fresh(!p.locked);
    const before=snapshot(p);
    const old=restore?.find(t=>t.before.id===p.id);
    if(restore) fresh(old && old.version===hash(p));
    const prices=p.variants.map((v,i)=>{
      const price=p.basePrice+v.priceDelta;
      if(!chosen.has(v.id)) return price;
      found++;
      const next=old ? old.before.basePrice+old.before.variants[i].priceDelta : calculate(price,rule);
      if(price!==next) rows.push({id:v.id,productId:p.id,title:p.title,sku:v.sku,price,next});
      return next;
    });
    if(!prices.some((n,i)=>n!==p.basePrice+p.variants[i].priceDelta)) continue;
    // Anchor the base on a zero-delta variant when possible.
    const anchor=p.variants.findIndex(v=>v.priceDelta===0);
    const basePrice=old ? old.before.basePrice : prices[anchor<0?0:anchor];
    targets.push({before,basePrice,variants:p.variants.map((v,i)=>({
      id:v.id,priceDelta:prices[i]-basePrice
    }))});
  }
  fresh(found===ids.length);
  check(rows.length,'با این تنظیمات هیچ قیمتی تغییر نمی‌کند.');
  return {rows,targets,token:hash([products,ids,rule,rows])};
}
async function execute(tx, body, actor) {
  const {id,undoOf=null,token}=body;
  const uuid=x=>typeof x==='string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
  check(uuid(id) && (undoOf===null || uuid(undoOf)));
  if(token!==undefined) {
    check(typeof token==='string' && token.length===64);
    const prior=await tx.priceBatch.findUnique({where:{id}});
    if(prior) {
      fresh(prior.payload.token===token && prior.undoOf===undoOf);
      return {id,count:prior.payload.rows.length};
    }
  }
  let ids=body.ids, rule, restore, undoRows;
  if(undoOf) {
    const original=await tx.priceBatch.findUnique({where:{id:undoOf}});
    fresh(original && !original.undoOf && !await tx.priceBatch.findUnique({where:{undoOf}}));
    ids=original.payload.rows.map(r=>r.id);
    restore=original.payload.targets;
    undoRows=original.payload.rows;
    rule={undoOf};
  } else {
    const {kind,direction,amount,step}=body.rule||{};
    rule={kind,direction,amount,step};
    if(body.rule?.showDiscount===true){
      check(direction===-1);
      rule.showDiscount=true;
      check(body.rule.style===undefined||['red','green'].includes(body.rule.style));
      if(body.rule.style)rule.style=body.rule.style;
    }
  }
  check(Array.isArray(ids) && ids.length>0 && ids.length<=500 && ids.every(x=>typeof x==='string' && x.length<=100));
  const products=await catalog(tx,ids);
  const proposal=plan(products,ids,rule,restore);
  if(token===undefined) return {rows:proposal.rows,token:proposal.token};
  fresh(token===proposal.token);
  for(const t of proposal.targets) {
    const p=products.find(p=>p.id===t.before.id);
    const updated=await tx.product.updateMany({
      where:{id:p.id,isActive:true,updatedAt:new Date(p.updatedAt)},
      data:{basePrice:t.basePrice,updatedAt:new Date(Math.max(Date.now(),Date.parse(p.updatedAt)+1))}
    });
    fresh(updated.count===1);
    for(const [i,v] of t.variants.entries()) {
      if(v.priceDelta!==p.variants[i].priceDelta)
        await tx.variant.update({where:{id:v.id},data:{priceDelta:v.priceDelta}});
    }
    await tx.smartDossier.updateMany({where:{productId:p.id,approvedVersion:{not:null}},
      data:{phase:'draft',approvedVersion:null,version:{increment:1}}});
  }
  for(const p of await catalog(tx,proposal.rows.map(r=>r.id))) {
    proposal.targets.find(t=>t.before.id===p.id).version=hash(p);
  }
  await require('./discounts').record(tx,proposal.rows,rule.showDiscount===true,undoRows,rule.style);
  await tx.priceBatch.create({data:{id,actor,undoOf,payload:{...proposal,rule,...require('./torob-webhook').enqueue()}}});
  return {id,count:proposal.rows.length};
}
module.exports={catalog,execute,plan,calculate,hash,check};
