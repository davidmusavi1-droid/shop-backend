'use strict';
// A separate versioned record keeps layout independent of page drafts and restores.
const id = 'collection-order';
const visible = {isActive:true, variants:{some:{stock:{gt:0}}}};
const load = db => db.siteContent.findUnique({where:{id},select:{version:true,published:true}});
function arrange(products, layout) {
  if (!layout?.order?.length) return products;
  const byId = new Map(products.map(p=>[p.id,p]));
  const result = [];
  for (const key of layout.order) {
    if (byId.has(key)) result.push(byId.get(key));
    byId.delete(key);
  }
  return result.concat([...byId.values()]);
}
async function ordered(db, products) {
  try { return arrange(products,(await load(db))?.published); }
  catch (err) {
    // Preserve catalog availability during schema setup.
    if (!db.siteContent || ['P2021','P2022'].includes(err.code)) return products;
    throw err;
  }
}
async function editor(db) {
  const [row,products] = await Promise.all([load(db),db.product.findMany({
    where:visible,orderBy:{createdAt:'desc'},
    select:{id:true,title:true,images:true,qualityGrade:true,variants:{where:{stock:{gt:0}},select:{itemImages:true,itemGrade:true}}}
  })]);
  const pinned=new Set(row?.published?.pinned);
  const {ready}=require('./display-images');
  const {displayKey}=require('../../public/catalog');
  return {version:row?.version||0,products:arrange(products,row?.published).map(p=>{
    const image=p.images[0]||p.variants.flatMap(v=>v.itemImages)[0];
    const key=ready.has(image)&&displayKey(image,360);
    return {id:p.id,title:p.title,grade:p.variants[0]?.itemGrade||p.qualityGrade,
      pinned:pinned.has(p.id),image:key?'https://images.motifdress.com/'+key:image};
  })};
}
function conflict() {
  throw Object.assign(Error('موجودی یا چیدمان تغییر کرده است. فهرست را دوباره بارگیری کنید.'),{statusCode:409});
}
async function save(db, body) {
  const {version,order,pinned}=body||{};
  if (!Number.isSafeInteger(version)||version<0||!Array.isArray(order)||!Array.isArray(pinned)||
      order.some(k=>typeof k!=='string')||new Set(order).size!==order.length||
      pinned.length>order.length||pinned.some((k,i)=>k!==order[i])) {
    throw Object.assign(Error('ترتیب محصولات معتبر نیست.'),{statusCode:400});
  }
  return db.$transaction(async tx=>{
    const row=await load(tx);
    if ((row?.version||0)!==version) conflict();
    const products=await tx.product.findMany({where:visible,select:{id:true}});
    const current=new Set(products.map(p=>p.id));
    if (current.size!==order.length||order.some(k=>!current.has(k))) conflict();
    // Reserve slots for temporarily unavailable items within each group.
    const previous=row?.published||{order:[],pinned:[]};
    const oldPins=new Set(previous.pinned);
    function group(fixed, ids) {
      let i=0;
      const result=[];
      for (const key of previous.order) {
        if(oldPins.has(key)!==fixed) continue;
        if(!current.has(key)) result.push(key);
        else if(i<ids.length) result.push(ids[i++]);
      }
      return result.concat(ids.slice(i));
    }
    const pins=group(true,pinned);
    const published={pinned:pins,order:pins.concat(group(false,order.slice(pinned.length)))};
    if(!row) await tx.siteContent.create({data:{id,version:1,draft:{},history:[],published}});
    else {
      const updated=await tx.siteContent.updateMany({where:{id,version},data:{published,version:{increment:1}}});
      if(!updated.count)conflict();
    }
    return {version:version+1};
  },{isolationLevel:'Serializable'});
}
module.exports={ordered,arrange,editor,save};
