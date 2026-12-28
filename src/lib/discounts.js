'use strict';
const {discountRate}=require('../../public/catalog');
const id='product-discount-labels';
async function read(db){
  const row=await db.siteContent.findUnique({where:{id},select:{published:true}});
  return new Map(Object.entries(row?.published||{}));
}
async function save(tx,labels){
  const published=Object.fromEntries(labels);
  await tx.siteContent.upsert({where:{id},create:{id,version:1,draft:{},history:[],published},
    update:{published,version:{increment:1}}});
}
async function attach(db,products,admin=false){
  if(!products.length)return products;
  const labels=await read(db);
  for(const p of products) for(const v of p.variants){
    const label=labels.get(v.id);
    if(!label||label.next!==p.basePrice+v.priceDelta||!discountRate(label.price,label.next))continue;
    if(admin)v.priceLabel=label;
    if(label.visible && v.stock>0){
      v.beforeDiscount=label.price;
      v.discountStyle=label.style==='green'?'green':'red';
    }
  }
  return products;
}
async function record(tx,rows,visible,undo,style='red'){
  const labels=await read(tx);
  for(const row of rows){
    const previous=labels.get(row.id);
    if(previous?.next===row.price)row.previousLabel=previous;
    const restore=undo?.find(r=>r.id===row.id)?.previousLabel;
    labels.delete(row.id);
    if(undo){
      if(restore?.next===row.next)labels.set(row.id,restore);
    }else if(discountRate(row.price,row.next)){
      labels.set(row.id,{price:row.price,next:row.next,visible,style});
    }
  }
  await save(tx,labels);
}
async function toggle(tx,body){
  const labels=await read(tx), label=labels.get(body.id);
  if(!label||label.price!==body.price||label.next!==body.next||typeof body.visible!=='boolean')
    throw Object.assign(new Error('قیمت تغییر کرده است. فهرست را تازه کنید.'),{priceStatus:409});
  if(body.style!==undefined){
    if(!['red','green'].includes(body.style))throw Object.assign(new Error('طرح نامعتبر است.'),{priceStatus:400});
    label.style=body.style;
  }
  label.visible=body.visible;
  await save(tx,labels);
  return {visible:label.visible};
}
module.exports={attach,record,toggle};
