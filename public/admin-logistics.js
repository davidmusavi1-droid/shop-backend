(() => {
'use strict';
const root=document.getElementById('logisticsAdmin');
const E=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
const status=E('p');status.setAttribute('role','status');root.append(status);
const base='/api/checkout/logistics';
async function api(url,options={}){const r=await MotifAdminSession.request(url,{...options,headers:{'Content-Type':'application/json',...options.headers}});const d=await r.json();if(!r.ok)throw Error(d.error||'خطای تنظیمات ارسال');return d;}
function field(form,name,label,value,type='text'){const l=E('label',label),i=E('input');i.name=name;i.type=type;i.required=true;if(type==='number'){i.min='1';i.step='1';}i.value=value??'';l.append(i);form.append(l);return i;}
function action(form,title,callback){const b=E('button',title);b.type='submit';form.append(b);form.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await callback();status.textContent='ذخیره شد';}catch(err){status.textContent=err.message;}finally{b.disabled=false;}};}
async function load(){
 const data=await api(base+'/admin');root.replaceChildren(status);
 const refresh=E('button','تازه‌سازی تنظیمات و درخواست‌ها');refresh.type='button';refresh.onclick=()=>load().catch(e=>status.textContent=e.message);root.append(refresh);
 const settings=E('form');settings.append(E('h3','ارسال فوری'));
 field(settings,'supportPhone','شماره عمومی پشتیبانی',data.settings.supportPhone).required=false;
 const legacyTiming=E('details');legacyTiming.append(E('summary','مهلت‌های درخواست قدیمی؛ تنظیمات پیشرفته'));settings.append(legacyTiming);
 for(const [n,t]of [['requestMinutes','انقضای درخواست، دقیقه (۱ تا ۱۴۴۰)'],['offerMinutes','اعتبار پیشنهاد، دقیقه (حداکثر ۳۰)'],['reservationMinutes','رزرو اولیه پس از پذیرش، ثابت ۳۰ دقیقه']])field(legacyTiming,n,t,data.settings[n],'number');
 settings.elements.reservationMinutes.readOnly=true;settings.elements.reservationMinutes.min='30';settings.elements.reservationMinutes.max='30';
 const cutoff=field(settings,'courierCutoff','پایان پذیرش امروز، به وقت تهران',data.settings.courierCutoff,'time');cutoff.step='60';
 const enabled=field(settings,'courierEnabled','ارسال فوری برای شهر تهران و شهر کرج','','checkbox');enabled.required=false;enabled.checked=data.settings.courierEnabled;
 action(settings,'ذخیره تنظیمات',async()=>{const f=settings.elements;await api(base+'/settings',{method:'PUT',body:JSON.stringify({supportPhone:f.supportPhone.value.trim(),courierEnabled:f.courierEnabled.checked,courierCutoff:f.courierCutoff.value,requestMinutes:f.requestMinutes.valueAsNumber,offerMinutes:f.offerMinutes.valueAsNumber,reservationMinutes:f.reservationMinutes.valueAsNumber})});});
 root.append(settings);
 const policy=await api(base+'/policy');
 const policyForm=E('form');policyForm.append(E('h3','سیاست و زمان تقریبی ارسال'));
 policyForm.append(E('p',(policy.postalFee?'هزینهٔ پست پیشتاز برای خرید کمتر از '+policy.postalFreeThreshold.toLocaleString('fa-IR')+' تومان، '+policy.postalFee.toLocaleString('fa-IR')+' تومان است. برای خرید '+policy.postalFreeThreshold.toLocaleString('fa-IR')+' تومان و بیشتر ارسال پستی رایگان است. ':'پست پیشتاز رایگان است. ')+'آستانه‌های ارسال فوری بر اساس جمع مبلغ کالا پس از تخفیف و به تومان‌اند. در ارسال رایگان کرایه بر عهده MOTIF است؛ تیپاکس غیرفعال است.'));
 const fixedPolicy=policy.tehranFreeThreshold===null;
 if(fixedPolicy)policyForm.append(E('p','ارسال فوری تهران در همهٔ مبالغ پس‌کرایه است. ارسال فوری کرج از پنج میلیون تومان رایگان است.'));
 const thresholdFields=fixedPolicy?[]:[['karajFreeThreshold','آستانه پیک کرج'],['tehranFreeThreshold','آستانه پیک تهران']];
 for(const [name,label] of thresholdFields)field(policyForm,name,label+'، تومان',policy[name],'number').max='2147483647';
 for(const [n,t] of [['postalEta','زمان تقریبی پست سایر استان‌ها'],['postalLocalEta','زمان تقریبی پست استان البرز'],['karajEta','زمان تقریبی پیک کرج'],['tehranEta','زمان تقریبی پیک تهران']])field(policyForm,n,t,policy[n]);
 action(policyForm,'ذخیره آستانه‌ها و زمان ارسال',async()=>{
  const f=policyForm.elements,body={expectedRevision:policy.revision};
  for(const n of ['postalEta','postalLocalEta','karajEta','tehranEta'])body[n]=f[n].value.trim();
  for(const [name] of thresholdFields)body[name]=f[name].valueAsNumber;
  await api(base+'/policy',{method:'PUT',body:JSON.stringify(body)});await load();
 });root.append(policyForm);
 const current=await api(base+'/postpaid');
 if(current.policy){
  const history=E('section');history.append(E('h3','آخرین تأییدیه تاریخی پس‌کرایه'));
  history.append(E('p',current.policy.source));root.append(history);
 }
 const audit=E('form');audit.append(E('h3','ثبت هزینه واقعی ارسال و اختلاف تعرفه'));
 const orderId=field(audit,'orderId','شماره سفارش پرداخت‌شده');
 for(const [n,t]of [['freight','کرایه واقعی'],['packing','بسته‌بندی واقعی'],['insurance','بیمه واقعی'],['other','سایر هزینه‌های ضروری']]){const f=field(audit,n,t+'، تومان','','number');f.min='0';}
 field(audit,'note','شرح یا مرجع صورتحساب هزینه واقعی');
 let auditKey=crypto.randomUUID();audit.addEventListener('input',()=>{auditKey=crypto.randomUUID();});
 action(audit,'ثبت اختلاف بدون تغییر مبلغ سفارش',async()=>{const f=audit.elements;const event=await api(base+'/costs/'+encodeURIComponent(orderId.value.trim()),{method:'POST',body:JSON.stringify({requestKey:auditKey,note:f.note.value.trim(),costs:Object.fromEntries(['freight','packing','insurance','other'].map(k=>[k,f[k].valueAsNumber]))})});status.textContent='اختلاف ثبت شد؛ '+event.difference.toLocaleString('fa-IR')+' تومان';await loadReport();});
 const report=E('div');async function loadReport(){const data=await api(base+'/costs');report.replaceChildren(E('p','جمع اختلاف هزینه واقعی منهای مبلغ دریافت‌شده: '+data.totalDifference.toLocaleString('fa-IR')+' تومان'));
 for(const e of data.orders)report.append(E('p',[e.orderId,e.method,e.destination?.city,'دریافت‌شده '+e.charged,'واقعی '+e.actualTotal,'اختلاف '+e.difference].join(' · ')));
 if(data.truncated)report.append(E('p','گزارش به ۵۰۰ سفارش محدود است؛ برای گزارش کامل خروجی اختصاصی لازم است.'));}
 const reportButton=E('button','گزارش اختلاف برای اصلاح تعرفه‌های آینده');reportButton.type='button';reportButton.onclick=()=>loadReport().catch(e=>status.textContent=e.message);
 const costs=E('details');costs.append(E('summary','ثبت و گزارش هزینه واقعی ارسال (اختیاری)'),audit,reportButton,report);root.append(costs);
 const advanced=E('details');advanced.append(E('summary','ابزارهای قدیمی وزن و ابعاد؛ اختیاری و خارج از روند سفارش'));root.append(advanced);
 const weights=E('form');weights.append(E('h3','وزن واقعی محصول / تنوع'));
 const label=E('label','انتخاب کالا'),select=E('select');select.name='variantId';select.required=true;
 for(const product of products)for(const v of product.variants||[]){const o=E('option',product.title+' · '+v.size+' · '+v.sku);o.value=v.id;select.append(o);}
 label.append(select);weights.append(label);
 const grams=field(weights,'grams','وزن اندازه‌گیری‌شده کالا بدون بسته‌بندی، گرم','','number');
 select.onchange=()=>{grams.value=data.measurements.find(x=>x.variantId===select.value)?.grams??'';};select.onchange();
 const confirmWeight=field(weights,'approved','این وزن را واقعاً اندازه‌گیری کرده‌ام','','checkbox');confirmWeight.checked=false;
 action(weights,'تأیید و ذخیره وزن',async()=>{await api(base+'/measurements/'+encodeURIComponent(select.value),{method:'PUT',body:JSON.stringify({grams:grams.valueAsNumber,approved:confirmWeight.checked})});await load();});
 advanced.append(weights);
 const packing=E('form');packing.append(E('h3','بسته‌بندی اندازه‌گیری‌شده برای ترکیب سفارش'));
 packing.append(E('p','ابعاد بیرونی بسته نهایی به میلی‌متر است. برای چند کالا، همان ترکیب را بسته‌بندی و اندازه‌گیری کنید؛ ابعاد به‌صورت حدسی جمع نمی‌شوند.'));
 const lines=E('div'),rows=[];
 function line(){const box=E('div');box.className='two-fields';const choice=select.cloneNode(true);choice.removeAttribute('name');const qty=E('input');qty.type='number';qty.min='1';qty.max='100';qty.value='1';qty.required=true;qty.setAttribute('aria-label','تعداد در بسته');const del=E('button','حذف');del.type='button';del.onclick=()=>{box.remove();rows.splice(rows.indexOf(row),1);};const row={choice,qty};rows.push(row);box.append(choice,qty,del);lines.append(box);}
 line();packing.append(lines);const more=E('button','افزودن کالای دیگر به بسته');more.type='button';more.onclick=line;packing.append(more);
 for(const[n,t]of [['tareGrams','وزن بسته‌بندی خالی، گرم'],['lengthMm','طول بسته نهایی، میلی‌متر'],['widthMm','عرض بسته نهایی، میلی‌متر'],['heightMm','ارتفاع بسته نهایی، میلی‌متر']])field(packing,n,t,'','number');
 const approved=field(packing,'approved','این ترکیب را واقعاً بسته‌بندی و اندازه‌گیری کرده‌ام','','checkbox');approved.checked=false;
 action(packing,'ذخیره بسته‌بندی',async()=>{const body={items:rows.map(r=>({variantId:r.choice.value,quantity:r.qty.valueAsNumber})),approved:approved.checked};for(const n of ['tareGrams','lengthMm','widthMm','heightMm'])body[n]=packing.elements[n].valueAsNumber;await api(base+'/packing-plans',{method:'POST',body:JSON.stringify(body)});await load();});
 advanced.append(packing,E('p',data.plans.length+' ترکیب بسته‌بندی تأییدشده ثبت است.'));
 root.append(E('h3','درخواست‌های ارسال فوری'));
 for(const r of data.requests){const box=E('article');box.append(E('p',r.id+' · '+r.state+' · مهلت '+new Date(r.expiresAt).toLocaleString('fa-IR')));if(r.payload.deliveryDate)box.append(E('p','روز درخواستی: '+new Date(r.payload.deliveryDate+'T12:00:00Z').toLocaleDateString('fa-IR',{timeZone:'Asia/Tehran'})));const c=r.payload.customer;box.append(E('p',[c.fullName,c.phone,c.city,c.address].join(' · ')));box.append(E('p','اقلام: '+r.payload.items.map(x=>x.variantId+' × '+x.quantity).join('، ')));
 if(r.offer)box.append(E('p','پیشنهاد فعلی '+r.offer.totalPrice.toLocaleString('fa-IR')+' تومان · '+r.offer.eta));
 if(!r.orderId&&Date.parse(r.expiresAt)>Date.now()){const form=E('form');const fee=field(form,'fee','کرایه واقعی توافق‌شده، تومان','','number');fee.min='1';const eta=field(form,'eta','بازه تحویل تأییدشده');const ok=field(form,'confirmed','امکان ارسال، ظرفیت، کرایه و بازه تحویل را بررسی کرده‌ام','','checkbox');ok.checked=false;
 action(form,'اعلام پیشنهاد به مشتری',async()=>{await api(base+'/courier/'+encodeURIComponent(r.id)+'/offer',{method:'POST',body:JSON.stringify({fee:fee.valueAsNumber,eta:eta.value.trim(),availabilityConfirmed:ok.checked,expectedRevision:r.revision})});await load();});box.append(form);}
 if(r.orderId)box.append(E('p','شماره سفارش '+r.orderId));root.append(box);}
window.MotifTabler?.enhance(root);
}
const start=E('button','تنظیمات و هماهنگی ارسال');start.type='button';start.onclick=()=>load().catch(e=>status.textContent=e.message);root.append(start);
window.addEventListener("motif-logistics-open",()=>load().catch(e=>status.textContent=e.message));
})();
