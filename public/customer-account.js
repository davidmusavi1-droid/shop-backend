'use strict';
window.MotifCustomer=(()=>{
 let session=null,continuation=null,challengeId=null,after=null;
 const $=id=>document.getElementById(id), E=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 function paintSession(){if($('accountLogin'))$('accountLogin').hidden=Boolean(session);if($('accountLogout'))$('accountLogout').hidden=!session;if($('accountIdentity'))$('accountIdentity').textContent=session?'حساب شما: '+session.phone:'برای مشاهده سفارش‌ها وارد حساب شوید.';}
 const dialog=E('dialog');dialog.id='customerLogin';dialog.setAttribute('aria-labelledby','customerLoginTitle');
 const title=E('h2','ورود به حساب با موبایل');title.id='customerLoginTitle';
 const info=E('p','کد تأیید برای ورود به حساب ارسال می‌شود. بدون رمز عبور؛ اطلاعات سبد حفظ می‌شود.');
 const phoneForm=E('form'),phoneLabel=E('label','شماره موبایل صاحب حساب'),phone=E('input'),send=E('button','دریافت کد');phone.type='tel';phone.inputMode='numeric';phone.autocomplete='tel';phone.required=true;phone.maxLength=11;phoneLabel.append(phone);phoneForm.append(phoneLabel,send);
 send.className='primary';
 const codeForm=E('form'),codeLabel=E('label','کد تأیید'),code=E('input'),verify=E('button','تأیید و ادامه');code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.required=true;codeLabel.append(code);codeForm.append(codeLabel,verify);codeForm.hidden=true;
 verify.className='primary';
 const status=E('p'),cancel=E('button','بازگشت');status.setAttribute('role','status');cancel.type='button';dialog.append(title,info,phoneForm,codeForm,status,cancel);document.body.append(dialog);
 async function request(url,body){const r=await fetch('/api/account'+url,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json',...(session?{'X-Customer-CSRF':session.csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||'ورود ممکن نیست');return d;}
 async function current(){const r=await fetch('/api/account/session',{cache:'no-store'});if(r.status===404)return {legacy:true};if(r.ok){session=await r.json();paintSession();return session;}session=null;paintSession();return null;}
 async function ensure(defaultPhone=''){
  const found=await current();if(found)return found;
  phone.value=defaultPhone;codeForm.hidden=true;status.textContent='';dialog.showModal();phone.focus();
  return new Promise(resolve=>{continuation=resolve;});
 }
 function close(value){dialog.close();paintSession();continuation?.(value);continuation=null;}
 cancel.onclick=()=>close(null);dialog.addEventListener('cancel',e=>{e.preventDefault();close(null);});
 phoneForm.onsubmit=async e=>{e.preventDefault();send.disabled=true;try{const d=await request('/challenge',{phone:phone.value});challengeId=d.challengeId;codeForm.hidden=false;status.textContent='کد ارسال شد؛ تا پنج دقیقه معتبر است.';code.focus();let seconds=60;send.textContent='ارسال مجدد تا '+seconds+' ثانیه';const timer=setInterval(()=>{seconds--;send.textContent=seconds?'ارسال مجدد تا '+seconds+' ثانیه':'ارسال مجدد کد';if(!seconds){clearInterval(timer);send.disabled=false;}},1000);}catch(e){status.textContent=e.message;send.disabled=false;}};
 codeForm.onsubmit=async e=>{e.preventDefault();verify.disabled=true;try{session=await request('/verify',{challengeId,code:code.value});code.value='';close(session);}catch(e){status.textContent=e.message;}finally{verify.disabled=false;}};
 async function orders(cursor){
  const root=$('customerOrders');if(!root)return;
  try{
   const data=await request('/orders'+(cursor?'?after='+encodeURIComponent(cursor):''));if(!cursor)root.replaceChildren();const offset=root.querySelectorAll('.account-order').length;
   for (const o of data.orders) {
    const card = E('article'); card.className = 'account-order';
    const heading = E('h3', 'شماره سفارش '), number = E('bdi', o.publicNumber || o.id);
    number.dir = 'ltr'; heading.append(number);
    const stages = {PENDING:'ثبت‌شده',PAID:'در صف آماده‌سازی',PROCESSING:'در حال آماده‌سازی',
     READY:'آماده ارسال',SHIPPED:'تحویل به پست / پیک',DELIVERED:'تحویل موفق',CANCELED:'لغوشده'};
    card.append(heading,
     E('p','تاریخ سفارش: '+new Date(o.createdAt).toLocaleString('fa-IR', {timeZone:'Asia/Tehran',dateStyle:'medium',timeStyle:'short'})),
     E('p','پرداخت: '+o.paymentState), E('p','مرحله سفارش: '+(stages[o.status]||'در حال بررسی')),
     E('p','مبلغ نهایی: '+Number(o.totalPrice).toLocaleString('fa-IR')+' تومان'));
    if (o.invoiceAvailable) {
     const link=E('a','مشاهده فاکتور و دریافت'); link.className='button';
     link.href='/invoices/'+encodeURIComponent(o.id); card.append(link);
    }
    if(o.trackingCode)card.append(E('p','رهگیری مرسوله: '+o.trackingCode));
    root.append(card);
   }
   for(const [index,o]of data.orders.entries())if(o.status==='PENDING'&&o.paymentState==='در انتظار پرداخت'){
    const card=root.querySelectorAll('.account-order')[offset+index],b=E('button','ادامه پرداخت');b.type='button';b.onclick=async()=>{b.disabled=true;try{const d=await request('/orders/'+encodeURIComponent(o.id)+'/payment-context');sessionStorage.setItem('motif-card-order',JSON.stringify(d));location.assign('/cart');}catch(e){card.append(E('p',e.message));b.disabled=false;}};card.append(b);
   }
   if(!data.orders.length&&!cursor)root.append(E('p','هنوز سفارشی در این حساب ثبت نشده است.'));after=data.next;
   $('moreCustomerOrders').hidden=!after;
  }catch(e){root.textContent=e.message;}
 }
 document.addEventListener('motif-account-open',async()=>{if(await ensure())await orders();});
 document.addEventListener('DOMContentLoaded',()=>{
  $('accountLogin')?.addEventListener('click',async()=>{if(await ensure())await orders();});
  $('moreCustomerOrders')?.addEventListener('click',()=>orders(after));
  $('accountLogout')?.addEventListener('click',async()=>{try{await current();await request('/logout',{});session=null;paintSession();$('customerOrders').replaceChildren(E('p','از حساب خارج شدید.'));$('moreCustomerOrders').hidden=true;}catch(e){$('customerOrders').textContent=e.message;}});
  paintSession();
 });
 return {ensure,current,csrf:()=>session?.csrf};
})();
