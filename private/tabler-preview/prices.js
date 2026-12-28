'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const money=n=>n.toLocaleString('fa-IR');
  const grade=g=>g==='A_PLUS'?'A+':g||'بدون گرید';
  const digits=s=>s.trim().replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)%16)).replace('٫','.');
  const make=(tag,label)=>{const el=document.createElement(tag);el.textContent=label;return el;};
  const checkbox=()=>{const el=document.createElement('input');el.type='checkbox';return el;};
  let csrf,items=[],cursor,pending,busy=false;
  const endpoint='/api/admin/prices';
  async function api(url,body) {
    const response=await fetch(url,{cache:'no-store',...(body?{
      method:'POST',headers:{'Content-Type':'application/json','X-Admin-CSRF':csrf},body:JSON.stringify(body)
    }:{})});
    if(response.status===401 || response.status===403) throw Error('از طریق پنل دوباره وارد شوید.');
    const result=await response.json().catch(()=>null);
    if(!response.ok || !result) throw Error(result?.error||'پاسخ معتبر دریافت نشد. تاریخچه را بررسی کنید.');
    return result;
  }
  function message(value,ok=false) {
    $('message').className='alert mt-3 '+(ok?'alert-success':'alert-danger');
    $('message').textContent=value;
    if(value) $('message').scrollIntoView({block:'nearest'});
  }
  function table(headers,rows) {
    const wrap=make('div',''),t=document.createElement('table');
    wrap.className='table-responsive';t.className='table table-vcenter';
    const head=t.createTHead().insertRow();
    headers.forEach(h=>head.append(make('th',h)));
    const body=t.createTBody();
    for(const cells of rows) {
      const tr=body.insertRow();
      cells.forEach(c=>tr.insertCell().append(c));
    }
    wrap.append(t);
    return wrap;
  }
  const rate=r=>MotifCatalog.discountRate(r.price,r.next);
  const comparison=rows=>table(['کالا','کد','قبل','بعد','کاهش واقعی'],rows.map(r=>[r.title,r.sku,money(r.price),money(r.next),rate(r)?money(rate(r))+'٪':'—']));
  function badgeButton(r){
    const data=r.priceLabel;
    if(!data)return '—';
    const choice=make('select','');
    choice.className='form-select form-select-sm';
    choice.setAttribute('aria-label','برچسب تخفیف برای '+r.sku);
    choice.add(new Option('پنهان','off'));
    for(const opt of $('badgeStyle').options)choice.add(new Option(opt.text+' · '+rate(data)+'%',opt.value));
    const paint=()=>{choice.value=data.visible?(data.style||'red'):'off';};
    paint();
    choice.onchange=()=>{
      if(busy)return paint();
      const style=choice.value;
      choice.disabled=true;
      run(async()=>{
        const visible=style!=='off';
        await api(endpoint+'/label',{id:r.id,price:data.price,next:data.next,visible,...(visible?{style}:{})});
        data.visible=visible;
        if(visible)data.style=style;
      }).finally(()=>{paint();choice.disabled=false;});
    };
    return choice;
  }
  const boxes=()=>[...$('list').querySelectorAll('input:enabled')];
  const selected=()=>boxes().filter(c=>c.checked).map(c=>c.value);
  function count() {
    const n=selected().length,total=boxes().length;
    $('count').textContent=money(n)+' انتخاب از '+money(total)+' ردیف مجاز';
    $('all').checked=!!n && n===total;
    $('all').indeterminate=n>0 && n<total;
    $('preview').disabled=busy || !n || n>500;
  }
  function filter() {
    const brands=[...$('brands').querySelectorAll(':checked')].map(c=>c.value);
    const q=digits($('search').value).toLowerCase();
    const low=digits($('min').value),high=digits($('max').value);
    const rows=items.filter(r=>
      (!brands.length || brands.includes(r.brand)) &&
      (!$('category').value || r.categories.includes($('category').value)) &&
      (!$('grade').value || r.grade===$('grade').value) &&
      (!$('stock').value || (r.stock>0)===($('stock').value==='yes')) &&
      digits(r.title+' '+r.sku).toLowerCase().includes(q) &&
      (!low || r.price>=Number(low)) && (!high || r.price<=Number(high))
    );
    $('list').replaceChildren(rows.length ? table(['کالا','کد / سایز / رنگ','گرید','موجودی','قیمت فعلی','برچسب تخفیف'],rows.map(r=>{
      const label=make('label',''),input=checkbox();
      input.value=r.id;input.disabled=r.locked;
      label.append(input,r.title+(r.locked?' · در انتظار پرداخت':''));
      return [label,[r.sku,r.size,r.color].join(' / '),r.grade,money(r.stock),money(r.price),badgeButton(r)];
    })) : 'کالایی با این مشخصات پیدا نشد.');
    count();
  }
  function load(products) {
    items=products.flatMap(p=>p.variants.map(v=>({...v,title:p.title,locked:p.locked,
      price:p.basePrice+v.priceDelta,grade:grade(v.itemGrade||p.qualityGrade),
      categories:[...p.mainCategories,p.productType].filter(Boolean),brand:p.brand||'بدون برند'})));
    const unique=values=>[...new Set(values)].sort((a,b)=>a.localeCompare(b,'fa'));
    for(const [id,values] of [['category',items.flatMap(r=>r.categories)],['grade',items.map(r=>r.grade)]]) {
      $(id).replaceChildren(new Option('همه',''),...unique(values).map(v=>new Option(v,v)));
    }
    $('brands').replaceChildren(...unique(items.map(r=>r.brand)).map(b=>{
      const l=make('label',''),c=checkbox();c.value=b;l.append(c,b);return l;
    }));
    filter();
  }
  const describe=rule=>(rule.direction===1?'افزایش ':'کاهش ')+
    (rule.kind==='fixed'?money(rule.amount)+' تومان':money(rule.amount/100)+'٪')+
    (rule.step>1?' · گرد به '+money(rule.step):'')+(rule.showDiscount?' · نمایش برچسب '+(rule.style==='green'?'سبز حلقه‌ای':'قرمز لایه‌ای'):'');
  async function history(more=false) {
    const data=await api(endpoint+'/history'+(more?'?cursor='+encodeURIComponent(cursor):''));
    if(!more) $('history').replaceChildren(data.items.length?'':'هنوز تغییری ثبت نشده است.');
    for(const batch of data.items) {
      const d=make('details','');
      const title=batch.undoOf?'بازگردانی':describe(batch.rule)+(batch.undone?' · بازگردانده شد':'');
      const sync={off:'ارسال فوری به ترب غیرفعال بود',pending:'در انتظار ارسال به ترب',
        accepted:'درخواست در صف ترب پذیرفته شد',failed:'ارسال به ترب ناموفق بود'};
      d.append(make('summary',new Date(batch.createdAt).toLocaleString('fa-IR')+' · '+title+' · '+money(batch.rows.length)+' ردیف · '+(sync[batch.torob]||'وضعیت ترب نامشخص')));
      d.ontoggle=()=>{
        if(!d.open || d.children.length>1)return;
        d.append(comparison(batch.rows));
        if(!batch.undoOf && !batch.undone) {
          const b=make('button','پیش‌نمایش بازگردانی');b.className='btn';
          b.onclick=()=>run(()=>preview({undoOf:batch.id}));d.append(b);
        }
      };
      $('history').append(d);cursor=batch.id;
    }
    $('more').hidden=!data.more;
  }
  const reportBox=$('torobResult');
  $('torobCheck').onclick=()=>run(async()=>{
    reportBox.textContent='در حال دریافت اطلاعات ترب…';
    let report;
    try{report=await api(endpoint+'/torob-report',{});}
    catch(e){reportBox.textContent=e.message;return;}
    const {rows,stats,unmatched,checkedAt}=report;
    const labels={price:'اختلاف قیمت',stock:'اختلاف موجودی',review:'بررسی وضعیت ترب',
      missing:'در پاسخ ترب نبود',ambiguous:'سایز نامشخص',same:'یکسان',unavailable:'هر دو ناموجود'};
    const mismatch=rows.filter(r=>['price','stock'].includes(r.state)).length;
    const review=rows.filter(r=>['missing','ambiguous','review'].includes(r.state)).length;
    const checked=new Date(checkedAt).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'});
    reportBox.replaceChildren(make('p',checked+' · '+money(rows.length)+' ردیف سایت · '+money(mismatch)+
      ' اختلاف · '+money(review)+' نیازمند بررسی · '+money(unmatched)+' ردیف ترب بدون تطبیق قطعی'));
    reportBox.append(make('p',stats?'امروز به وقت تهران · '+money(stats.count)+' کلیک · '+
      money(stats.sessions)+' سشن جدید · '+money(stats.cost)+' تومان هزینه کلیک':'آمار کلیک امروز در دسترس نیست.'));
    const order=Object.keys(labels);
    rows.sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state));
    reportBox.append(table(['محصول','کد','سایت (تومان)','ترب (تومان)','نتیجه','آخرین تغییر ترب'],
      rows.map(r=>[r.title,r.sku,r.available?money(r.price):'ناموجود',
        r.remoteStock===null?'—':r.remoteStock?money(r.remotePrice):'ناموجود',
        labels[r.state]+(r.status?' · '+r.status:''),
        r.updated?new Date(r.updated).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}):'—'])));
  });
  async function refresh() {
    reportBox.replaceChildren();
    load([]);$('history').replaceChildren();$('more').hidden=true;
    csrf=(await api('/api/admin/session')).csrf;
    load(await api(endpoint));
    await history();
  }
  async function run(fn) {
    if(busy)return;
    busy=true;message('');$('warning').textContent='';
    $('apply').disabled=$('cancel').disabled=true;
    try {await fn();}
    catch(e) {
      if($('review').open) $('warning').textContent=e.message+' در صورت قطع ارتباط، ابتدا تاریخچه را بررسی کنید.';
      else message(e.message);
    } finally {
      busy=false;$('apply').disabled=$('cancel').disabled=false;count();
    }
  }
  async function preview(input) {
    const body={id:crypto.randomUUID(),...input};
    const result=await api(endpoint+'/preview',body);
    pending={...body,token:result.token};
    $('heading').textContent=(body.undoOf?'بازگردانی':describe(body.rule))+' · '+money(result.rows.length)+' تغییر';
    $('changes').replaceChildren(comparison(result.rows));
    $('review').showModal();
  }
  $('direction').onchange=()=>{
    $('badgeOption').hidden=$('direction').value!=='-1';
    if($('badgeOption').hidden)$('showDiscount').checked=false;
  };
  $('direction').onchange();
  $('preview').onclick=()=>run(async()=>{
    const kind=$('kind').value,value=digits($('amount').value);
    if(!(kind==='fixed'?/^\d+$/:/^\d+(\.\d{1,2})?$/).test(value) || Number(value)<=0)
      throw Error('مقدار مثبت وارد کنید. درصد حداکثر دو رقم اعشار دارد.');
    await preview({ids:selected(),rule:{kind,amount:Math.round(Number(value)*(kind==='fixed'?1:100)),
      style:$('badgeStyle').value,showDiscount:$('showDiscount').checked,direction:Number($('direction').value),step:Number($('step').value)}});
  });
  $('review').oncancel=e=>{if(busy)e.preventDefault();};
  $('cancel').onclick=()=>$('review').close();
  $('apply').onclick=()=>run(async()=>{
    const result=await api(endpoint+'/apply',pending);
    $('review').close();pending=null;$('showDiscount').checked=false;
    try {await refresh();message('قیمت '+money(result.count)+' ردیف ثبت شد.',true);}
    catch {message('تغییرات ثبت شد. برای مشاهده نتیجه فهرست را تازه کنید.');}
  });
  $('all').onchange=()=>{boxes().forEach(c=>c.checked=$('all').checked);count();};
  $('list').onchange=count;
  $('filters').oninput=$('brands').onchange=filter;
  $('more').onclick=()=>run(()=>history(true));
  $('refresh').onclick=()=>run(refresh);
  run(refresh);
})();
