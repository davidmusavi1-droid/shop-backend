'use strict';
window.MotifOMS=(()=>{
 const root=document.getElementById('omsWorkspace'),E=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const stages={PENDING:'ثبت‌شده',PAID:'در صف آماده‌سازی',PROCESSING:'در حال آماده‌سازی',READY:'آماده ارسال',SHIPPED:'تحویل به پست / پیک',DELIVERED:'تحویل موفق',CANCELED:'لغوشده'};
 const payments={REFUNDED:'وجه بازپرداخت‌شده',NONE:'در انتظار پرداخت',PENDING:'در انتظار پرداخت',AWAITING_REVIEW:'در انتظار تأیید مدیر',PAID:'پرداخت تأییدشده',REVIEW:'نیازمند بررسی',REJECTED:'مدرک رد شده',CLOSED_UNPAID:'بسته‌شده بدون پرداخت'};
 const base='/api/admin/oms/orders';let filters={q:'',stage:'',paid:''},lastOrder=null;
 async function api(url,body,method='POST'){const r=await MotifAdminSession.request(url,{...(body?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.error||'خطای سفارش');return d;}
 const money=n=>Number(n).toLocaleString('fa-IR')+' تومان';
 function action(root,label,fn){const b=E('button',label,'btn');b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){const p=E('p',e.message);p.setAttribute('role','alert');root.append(p);}finally{b.disabled=false;}};root.append(b);return b;}
 async function open(){
  root.replaceChildren(E('p','در حال دریافت سفارش‌ها…'));
  const bar=E('form',null,'oms-filters'),q=E('input'),stage=E('select'),paid=E('select');q.placeholder='شماره سفارش، مشتری، موبایل یا کد MOTIF';q.value=filters.q;q.setAttribute('aria-label','جست‌وجوی سفارش');
  for(const [value,title]of [['','همه مراحل'],...Object.entries(stages)]){const o=E('option',title);o.value=value;stage.append(o);}stage.value=filters.stage;stage.setAttribute('aria-label','مرحله سفارش');
  for(const [value,title]of [['','همه پرداخت‌ها'],['true','پرداخت تأییدشده'],['false','پرداخت تأییدنشده']]){const o=E('option',title);o.value=value;paid.append(o);}paid.value=filters.paid;paid.setAttribute('aria-label','وضعیت پرداخت');
  const submit=E('button','جست‌وجو');bar.append(q,stage,paid,submit);bar.onsubmit=e=>{e.preventDefault();filters={q:q.value,stage:stage.value,paid:paid.value};void open();};
  try{
   const data=await api(base+'?'+new URLSearchParams(Object.entries(filters).filter(([,v])=>v)));
   root.replaceChildren(bar);const table=E('table',null,'table table-vcenter oms-table'),head=E('thead'),header=E('tr'),list=E('tbody');
   const columns=['شماره سفارش','مشتری','مبلغ نهایی','پرداخت','مرحله سفارش','رسیدگی'];for(const title of columns){const th=E('th',title);th.scope='col';header.append(th);}head.append(header);table.append(head,list);root.append(table);
   function rows(orders){for(const o of orders){const row=E('tr',null,'oms-order');const values=[o.publicNumber||o.id,o.customer,money(o.totalPrice),payments[o.payment.state],stages[o.stage]];for(const [i,value]of values.entries()){const cell=E('td');cell.dataset.label=columns[i];const text=E(i===0?'bdi':'span',value);if(i===0)text.dir='ltr';if(i===3 && o.payment.state==='AWAITING_REVIEW'){
 const hours=(Date.now()-Date.parse(o.payment.createdAt))/3600000;
 if(hours>=1)cell.append(E('strong',hours>=24?'بیش از ۲۴ ساعت؛ رسیدگی فوری':'رسیدگی فوری؛ بیش از یک ساعت','text-danger'));
 }if(i===3)text.className='badge '+(o.payment.state==='PAID'?'bg-green-lt':o.payment.state==='AWAITING_REVIEW'?'bg-yellow-lt':'bg-secondary-lt');cell.append(text);row.append(cell);}const actions=E('td');actions.dataset.label='رسیدگی';action(actions,'مشاهده و رسیدگی',()=>detail(o.id));row.append(actions);list.append(row);}}
   rows(data.orders);if(!data.orders.length){table.hidden=true;root.append(E('p','سفارشی با این فیلتر وجود ندارد.'));}
   let next=data.next;const more=action(root,'سفارش‌های بیشتر',async()=>{const d=await api(base+'?'+new URLSearchParams({...Object.fromEntries(Object.entries(filters).filter(([,v])=>v)),after:next}));rows(d.orders);next=d.next;more.hidden=!next;window.MotifTabler?.enhance(root);});more.hidden=!next;
   window.MotifTabler?.enhance(root);
  }catch(e){root.replaceChildren(bar,E('p',e.message));}
 }
 async function detail(id){
  const o=await api(base+'/'+encodeURIComponent(id));lastOrder=id;root.replaceChildren();action(root,'بازگشت به فهرست سفارش‌ها',open);
  root.append(E('h3','سفارش '+(o.publicNumber||o.id)),E('p','پرداخت: '+payments[o.payment.state]+' · مرحله: '+stages[o.stage]),E('p','مبلغ نهایی: '+money(o.totalPrice)));
  const r=o.recipient;root.append(E('h4','گیرنده'),E('p',r.fullName+' · '+r.phone),E('p',[r.province,r.city,r.address].filter(Boolean).join('، ')),E('p','کد پستی: '+(r.postalCode||'ثبت نشده')));
  const lines=E('div',null,'oms-lines');root.append(lines);
  for(const x of o.items){const p=E('article');const src=x.variant.itemImages[0]||x.product.images[0];if(src&&/^https:\/\//.test(src)){const img=E('img');img.src=src;img.alt=x.product.title;p.append(img);}p.append(E('p',[x.product.title,x.product.productCode||x.variant.sku,x.variant.size,x.variant.color,'تعداد '+x.quantity,money(x.unitPrice)].join(' · ')));lines.append(p);}
  const shippingLabel=o.shipping.chargeMode==='RECIPIENT_AT_DELIVERY'?'پس‌کرایه؛ جداگانه هنگام تحویل':o.shipping.checkoutFee===0?'رایگان':o.shipping.checkoutFee==null?'ثبت نشده':money(o.shipping.checkoutFee);
  root.append(E('p','روش ارسال: '+(o.shipping.checkoutMethod==='COORDINATED_COURIER'?'ارسال فوری با هماهنگی':'پست پیشتاز')+' · هزینه ارسال: '+shippingLabel));
  if(o.shipping.terms)root.append(E('p',o.shipping.terms,'muted'));
  if(o.invoiceAvailable)action(root,'مشاهده فاکتور',()=>window.open(base+'/'+encodeURIComponent(id)+'/invoice','_blank','noopener'));
  else root.append(E('p','برای این سفارش قدیمی، فاکتور نسخه جدید ثبت نشده است.','muted'));
  const t=o.payment.torobPay;
  if(t){
    const labels={ADJUSTING:'در انتظار تأیید مرجوعی جزئی',ISSUING:'ایجاد تراکنش',PENDING:'در انتظار پرداخت',CANCELING:'در انتظار تأیید لغو',PAID:'پرداخت موفق',CLOSED:'بسته',REFUNDED:'لغو و بازگشت از طریق ترب‌پی',REVIEW:'نیازمند بررسی در پنل ترب‌پی'};
    root.append(E('h4','ترب‌پی · '+labels[t.state]),E('p',t.transactionId),E('p',t.reason||''));
    const request=async body=>{
      await api(base+'/'+encodeURIComponent(id)+'/torobpay',body);
      await detail(id);
    };
    action(root,'استعلام از ترب‌پی',()=>request({action:'sync'}));
    if(['PENDING','PAID'].includes(t.state)) action(root,'لغو کامل یا مرجوعی ترب‌پی',async()=>{
      const returned=['SHIPPED','DELIVERED'].includes(o.stage);
      if(returned&&!confirm('همه کالاها را پس گرفته‌اید؟ پس از بررسی سلامت، موجودی را دستی ثبت کنید.'))return;
      const reason=prompt('علت لغو کامل سفارش');
      if(!reason?.trim()||!confirm('لغو کامل برگشت‌ناپذیر است. بازپرداخت فقط با ترب‌پی انجام می‌شود. ادامه می‌دهید؟'))return;
      await request({action:'cancel',confirmed:true,returned,reason});
    });
    if(t.adjustment && t.state==='PAID')root.append(E('p','مبلغ پس از مرجوعی '+money(t.adjustment.amount/10)));
    if(t.state==='PAID' && o.stage==='DELIVERED'){
      const lines=t.adjustment?.lines||[];
      const remaining=o.items.reduce((n,i)=>n+i.quantity,0)-lines.reduce((n,i)=>n+i.quantity,0);
      for(const item of o.items){
        const left=item.quantity-lines.filter(i=>i.id===item.variantId).reduce((n,i)=>n+i.quantity,0);
        if(left>0 && remaining>1)action(root,'مرجوعی جزئی '+item.variant.sku,async()=>{
          const quantity=Number(prompt('تعداد دریافت‌شده از مشتری، حداکثر '+Math.min(left,remaining-1),'1'));
          if(!Number.isInteger(quantity)||quantity<=0||quantity>left||quantity>=remaining)return;
          const reason=prompt('علت مرجوعی');
          if(!reason?.trim()||!confirm('کالا را دریافت کرده‌اید و کاهش مبلغ سفارش به میزان '+money(item.unitPrice*quantity)+' را تأیید می‌کنید؟'))return;
          await request({action:'partial',confirmed:true,returned:true,quantity,itemId:item.id,reason,previous:t.adjustment?.amount??o.totalPrice*10});
        });
      }
    }
    root.append(E('p','مرجوعی را حداکثر ظرف ۲۴ ساعت ثبت کنید. پس از بررسی کالا موجودی را دستی ثبت کنید. وجه را مستقیم واریز نکنید.'));
  }
  const card=o.payment.card;
  if(card){root.append(E('p','کد بانکی: '+(card.bankTrackingCode||'ثبت نشده')));
   if(card.hasReceipt)action(root,'دریافت تصویر رسید',async()=>{const r=await MotifAdminSession.request('/api/checkout/card-transfer/orders/'+encodeURIComponent(id)+'/receipt');if(!r.ok)throw Error('دریافت رسید ممکن نیست');const url=URL.createObjectURL(await r.blob());const a=E('a');a.href=url;a.download='receipt.jpg';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);});
   if(!card.reviewedAt){const deadline=new Date(+new Date(o.payment.createdAt)+3600000);root.append(E('p','مهلت بررسی: '+deadline.toLocaleString('fa-IR')+(deadline<Date.now()?(Date.now()-Date.parse(o.payment.createdAt)>=86400000?' · بیش از ۲۴ ساعت؛ رسیدگی فوری؛ موجودی محفوظ است':' · رسیدگی فوری؛ بیش از یک ساعت؛ موجودی محفوظ است'):''),deadline<Date.now()?'oms-overdue':''));
    for(const [approved,label]of [[true,'تأیید واریز واقعی'],[false,'رد مدرک و لغو سفارش']]){const b=action(root,label,async()=>{if(!confirm(approved?'واریز واقعی و مبلغ را در حساب بانک تطبیق داده‌اید؟':'با رد مدرک، سفارش لغو و موجودی آزاد می‌شود. از نبود واریز مطمئن هستید؟'))return;await api('/api/checkout/card-transfer/orders/'+encodeURIComponent(id)+'/review',{approved});await detail(id);});b.classList.add(approved?'btn-success':'btn-outline-danger');}
   }
  }
  const next=t && o.payment.state!=='PAID'?null:{PAID:'PROCESSING',PROCESSING:'READY',READY:'SHIPPED',SHIPPED:'DELIVERED'}[o.stage];
  if(next&&o.payment.state==='PAID'){
   const form=E('form',null,'oms-actions');let method,carrier,tracking;
   if(next==='SHIPPED'){
    method=E('select');for(const [v,t]of [['POST_PISHTAZ','پست پیشتاز'],['COORDINATED_COURIER','پیک با هماهنگی']]){const opt=E('option',t);opt.value=v;method.append(opt);}method.value=o.shipping.checkoutMethod==='COORDINATED_COURIER'?'COORDINATED_COURIER':'POST_PISHTAZ';method.setAttribute('aria-label','روش تحویل');
    carrier=E('input');carrier.placeholder='نام سرویس ارسال';carrier.required=true;carrier.setAttribute('aria-label','نام سرویس ارسال');tracking=E('input');tracking.placeholder='کد پست یا توضیح تحویل به پیک';tracking.setAttribute('aria-label','رهگیری یا توضیح ارسال');form.append(method,carrier,tracking);
   }
   const b=E('button',next==='PROCESSING'?'آغاز آماده‌سازی':next==='READY'?'بسته‌بندی انجام شد؛ آماده ارسال':next==='SHIPPED'?'ثبت تحویل واقعی به پست / پیک':'ثبت تحویل موفق');form.append(b);root.append(form);
   form.onsubmit=async e=>{e.preventDefault();if(next==='DELIVERED'&&!confirm('تحویل به مشتری را با مدرک معتبر بررسی کرده‌اید؟'))return;b.disabled=true;try{await api(base+'/'+encodeURIComponent(id)+'/stage',{stage:next,...(method?{method:method.value,carrier:carrier.value,trackingCode:tracking.value}: {})},'PATCH');await detail(id);}catch(e){root.append(E('p',e.message));b.disabled=false;}};
  }
  root.append(E('h4','تاریخچه سفارش'));for(const event of o.history)root.append(E('p',new Date(event.createdAt).toLocaleString('fa-IR')+' · '+({REFUND_CONFIRMED:'تأیید بازپرداخت واقعی',CREATED:'ثبت سفارش',STATUS:'تغییر وضعیت',TRACKING:'رهگیری',SIMULATION:'آزمون پرداخت'}[event.kind]||event.kind)+' · '+(stages[event.current]||event.current)+' · '+({ADMIN:'مدیر',APPLICATION:'سیستم',RESERVATION_EXPIRY:'پایان مهلت رزرو',STAGING_CONSOLE:'کنسول آزمایشی'}[event.actor]||event.actor)));
  window.MotifTabler?.enhance(root);
 }
 return {open,detail};
})();
