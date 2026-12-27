window.MotifSiteAdmin=(()=>{
  const panel=document.getElementById('sitePanel'),node=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  let state,draft,products=[],dirty=false,busy=false,frame,opened=new Set();
  const clone=v=>JSON.parse(JSON.stringify(v));
  const labels={heroTitle:'تیتر بنر پیش‌فرض',heroSubtitle:'توضیح بنر پیش‌فرض',heroButton:'متن دکمهٔ بنر پیش‌فرض',measureTitle:'شعار اندازه‌گیری',measureSubtitle:'توضیح اندازه‌گیری',measureButton:'متن دکمهٔ جست‌وجوی اندازه',featuredTitle:'عنوان منتخب محصولات',categoriesTitle:'عنوان دسته‌های صفحهٔ اصلی',aboutTitle:'شعار معرفی MOTIF',aboutBody:'متن معرفی MOTIF'};
  async function api(path,body){const r=await MotifAdminSession.request('/api/site/admin'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||'خطای ارتباط');return data;}
  function status(message){panel.querySelector('[role=status]').textContent=message;}
  function mark(){dirty=true;}
  function lock(value){busy=value;panel.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=value);}
  function field(root,label,value,onchange,options,trackChange=true){const l=node('label',label),input=node(options?'select':label==='متن معرفی MOTIF'?'textarea':'input');if(options){for(const [value,title]of options){const o=node('option',title);o.value=value;input.append(o);}}input.value=value;input.oninput=()=>{onchange(input.value);if(trackChange)mark();};l.append(input);root.append(l);return input;}
  function button(root,text,fn){const b=node('button',text);b.type='button';b.onclick=async()=>{if(busy)return;try{await fn();}catch(e){status(e.message);}};root.append(b);return b;}
  function group(title){const d=node('details');d.append(node('summary',title));d.open=opened.has(title);panel.append(d);return d;}
  function refreshPreview(){
    if(!frame)return;
    frame._content=MotifSite.validateDraft(draft);
    frame.contentWindow.postMessage({type:'motif-preview',content:frame._content},location.origin);
  }
  function customFontPicker(root,role){
    const upload=node('label',role?'بارگذاری فونت برای این بخش':'فایل فونت دلخواه');
    const picker=node('input');picker.type='file';picker.accept='.woff2,.ttf,.otf,font/woff2,font/ttf,font/otf';
    upload.append(picker);root.append(upload);
    picker.onchange=async()=>{
      const file=picker.files[0];
      if(busy||!file)return;
      const extension=/\.(?:woff2|ttf|otf)$/i;
      if(!extension.test(file.name)||file.size>1024*1024){status('یک فایل WOFF2، TTF یا OTF تا ۱ مگابایت انتخاب کنید.');picker.value='';return;}
      lock(true);
      try{
        status('در حال بررسی و بارگذاری فونت…');
        const face=new FontFace('motif-upload-check',await file.arrayBuffer());
        await face.load();
        const body=new FormData();body.append('font',file);
        const r=await MotifAdminSession.request('/api/site/admin/fonts',{method:'POST',body});
        const asset=await r.json();if(!r.ok)throw Error(asset.error);
        if(!draft.customFonts.some(font=>font.id===asset.id)){
          if(draft.customFonts.length>=MotifSite.maxCustomFonts)throw Error('حداکثر ۱۲ فونت دلخواه قابل نگهداری است.');
          draft.customFonts.push({id:asset.id,label:file.name.replace(extension,'').trim().slice(0,50)||'فونت دلخواه',min:400,max:400});
        }
        if(role)draft.typography[role]={...draft.typography[role],font:asset.id};
        mark();render(role);
        status(role?'فونت برای این بخش انتخاب شد. برای نگهداری، پیش‌نویس را ذخیره کنید.':'فونت به فهرست اضافه شد. آن را برای بخش دلخواه انتخاب و پیش‌نویس را ذخیره کنید.');
      }catch(e){status(e.name==='SyntaxError'?'مرورگر نتوانست فایل فونت را بخواند.':e.message||'بارگذاری فونت ممکن نشد.');}
      finally{lock(false);picker.value='';}
    };
  }
  function customFontEditor(){
    const root=group('بارگذاری و مدیریت فونت دلخواه');
    root.append(node('p','فایل WOFF2، TTF یا OTF دارای مجوز انتشار وب و حداکثر ۱ مگابایت انتخاب کنید. برای فونت ثابت، ضخامت واقعی فایل را وارد کنید. برای فونت متغیر، حداقل و حداکثر را مطابق مشخصات آن تنظیم کنید.'));
    draft.customFonts=draft.customFonts||[];
    customFontPicker(root);
    const weights=Array.from({length:9},(_,i)=>(i+1)*100).map(w=>[String(w),String(w)]);
    for(const font of draft.customFonts){
      const card=node('fieldset');card.append(node('legend',font.label));root.append(card);
      const name=field(card,'نام نمایشی فونت',font.label,v=>font.label=v);
      name.maxLength=50;name.onchange=()=>{
        font.label=font.label.trim()||'فونت دلخواه';
        render();
      };
      const mode=field(card,'نوع ضخامت',font.min===font.max?'static':'variable',v=>{
        font.max=v==='static'?font.min:Math.max(font.min+100,700);
        if(font.max>900){font.min=800;font.max=900;}
        mark();render();
      },[['static','فونت ثابت'],['variable','فونت متغیر']]);
      field(card,mode.value==='static'?'ضخامت فایل':'کمترین ضخامت',String(font.min),v=>{
        font.min=Number(v);
        if(mode.value==='static')font.max=font.min;
        updateMax();updateFontStyles();refreshPreview();
      },mode.value==='static'?weights:weights.slice(0,-1));
      const maximum=mode.value==='variable'?field(card,'بیشترین ضخامت',String(font.max),v=>{
        font.max=Number(v);updateFontStyles();refreshPreview();
      },weights):null;
      function updateMax(){
        if(!maximum)return;
        font.max=Math.max(font.max,font.min+100);
        for(const option of maximum.options)option.disabled=Number(option.value)<=font.min;
        maximum.value=String(font.max);
      }
      updateMax();
      const sample=node('p','نمونهٔ فونت دلخواه · MOTIF ۱۲۳۴۵');
      sample.style.fontFamily=MotifSite.fontChoices(draft)[font.id].family;card.append(sample);
      button(card,'برداشتن از پیش‌نویس',()=>{
        draft.customFonts=draft.customFonts.filter(item=>item.id!==font.id);
        if(draft.font===font.id)draft.font=MotifSite.defaults.font;
        for(const style of Object.values(draft.typography||{}))if(style.font===font.id)delete style.font;
        mark();render();status('فونت از پیش‌نویس برداشته شد.');
      });
    }
  }
  function updateFontStyles(){
    panel.querySelector('#adminCustomFontStyles').textContent=MotifSite.fontFaceCSS(draft);
  }
  function typographyEditor(uploadRole){
    const root=group('ظاهر نوشته‌ها به تفکیک بخش');
    draft.typography=MotifSite.typographyOf(draft.typography,false,draft);
    root.append(node('p','برای هر بخش، فونت، اندازه، ضخامت و فاصلهٔ سطرها را جداگانه تنظیم کنید. «پیش‌فرض» ظاهر فعلی همان بخش را برمی‌گرداند.'));
    const availableFonts=MotifSite.fontChoices(draft);
    const choices=Object.entries(availableFonts).map(([key,{label}])=>[key,label]);
    for(const [key,{label,min,max}] of Object.entries(MotifSite.textRoles)){
      const box=node('details');box.open=key===uploadRole;box.append(node('summary',label));root.append(box);
      const values=draft.typography[key]||{};
      const options=n=>n.map(x=>[String(x),Number(x).toLocaleString('fa-IR')]);
      const configs=[
        ['font','فونت',choices,false,'فونت فروشگاه'],
        ['size','اندازه (پیکسل)',options(Array.from({length:max-min+1},(_,i)=>min+i)),true,'پیش‌فرض'],
        ['weight','ضخامت',options(MotifSite.textWeights),true,'پیش‌فرض'],
        ['leading','فاصلهٔ سطرها',options(MotifSite.textLeading),true,'پیش‌فرض'],
      ];
      const sample=node('p','نمونهٔ نوشتهٔ '+label+' · MOTIF ۱۲۳۴۵');
      function updateSample(){
        sample.style.fontFamily=availableFonts[values.font||MotifSite.fontKey(draft.font,draft)].family;
        sample.style.fontSize=values.size?values.size+'px':'';
        sample.style.fontWeight=values.weight||'';
        sample.style.lineHeight=values.leading||'';
      }
      for(const [name,title,entries,numeric,placeholder] of configs){
        const control=field(box,title,String(values[name]??''),value=>{
          if(value)values[name]=numeric?Number(value):value;
          else delete values[name];
          draft.typography[key]=values;
          updateSample();
          refreshPreview();
        },[['',placeholder],...entries]);
        control.setAttribute('aria-label',title);
      }
      customFontPicker(box,key);
      box.append(sample);updateSample();
    }
    button(root,'بازگرداندن ظاهر نوشته‌ها به نسخهٔ منتشرشده',()=>{
      draft.customFonts=clone(state.published.customFonts||[]);
      draft.font=MotifSite.fontKey(state.published.font,state.published);
      draft.typography=MotifSite.typographyOf(state.published.typography,false,state.published);
      mark();render();status('تنظیمات نوشته‌های منتشرشده در پیش‌نویس قرار گرفت.');
    });
  }
  function targetControls(root,target){if(target.kind==='halfzip')Object.assign(target,{kind:'type',value:'نیم زیپ'});const box=node('div');root.append(box);function values(){box.replaceChildren();field(box,'نوع مقصد',target.kind,v=>{target.kind=v;target.value=v==='newest'?'':v==='need'?'پاییزه':v==='type'?(products.flatMap(MotifCatalog.categoriesOf)[0]||''):products[0]?.id||'';values();},[['newest','تازه‌رسیده‌ها'],['need','نیاز مشتری'],['type','نوع کالا'],['product','محصول مشخص']]);if(target.kind==='newest')return;let list=target.kind==='product'?products.map(p=>[p.id,p.title]):target.kind==='type'?[...new Set(products.flatMap(MotifCatalog.categoriesOf))].map(v=>[v,v]):[...new Set([...MotifCatalog.needs,...products.flatMap(p=>p.customerNeeds||[]),'وینتیج'])].map(v=>[v,v]);if(target.value&&!list.some(([v])=>v===target.value))list.unshift([target.value,target.value+' (قبلی؛ بازبینی شود)']);field(box,'انتخاب مقصد',target.value,v=>target.value=v,[['','انتخاب کنید'],...list]);}values();}
  function image(root,label,value,onchange){const input=field(root,label,value,v=>{onchange(v);preview.hidden=!v;if(v)preview.src=v;else preview.removeAttribute('src');}),preview=node('img');preview.alt=label;preview.style.cssText='max-width:100%;width:280px;height:160px;object-fit:cover;border-radius:12px';preview.hidden=!value;if(value)preview.src=value;root.append(preview);const l=node('label','انتخاب عکس از گوشی یا رایانه'),picker=node('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp';l.append(picker);root.append(l);picker.onchange=async()=>{if(busy||!picker.files.length)return;busy=true;picker.disabled=true;try{const form=new FormData();form.append('image',picker.files[0]);status('در حال آپلود عکس…');const r=await MotifAdminSession.request('/api/uploads/images',{method:'POST',body:form});const data=await r.json();if(!r.ok)throw Error(data.error);input.value=data.url;preview.src=data.url;preview.hidden=false;onchange(data.url);mark();status('عکس اضافه شد؛ پیش‌نویس را ذخیره کنید.');}catch(e){status(e.message);}finally{busy=false;picker.disabled=false;picker.value='';}};return preview;}
  function colorEditor(){
    const root=group('رنگ‌ها و پالت‌ها');draft.theme=MotifSite.themeOf(draft);draft.palettes=draft.palettes||[];
    const preset=field(root,'پالت آماده','',v=>{if(!v)return;draft.theme=clone(v.startsWith('saved:')?draft.palettes[Number(v.slice(6))].colors:MotifSite.palettes[v]);draw();},[['','انتخاب پالت'],...Object.entries(MotifSite.palettes).map(([k,p])=>[k,p.label]),...draft.palettes.map((p,i)=>['saved:'+i,p.name])]);
    const fields=node('div');root.append(fields);
    const sample=node('div');sample.setAttribute('aria-label','پیش‌نمایش رنگ‌ها');sample.style.cssText='padding:20px;border-radius:12px;margin:16px 0';
    const title=node('h3','اندازهٔ خودت، انتخابِ خودت.'),copy=node('p','لباس‌های نزدیک به اندازه‌ات را پیدا کن.'),input=node('input'),cta=node('button','پیدا کردن لباس‌های اندازهٔ من');input.value='عرض سینه: ۵۶ سانتی‌متر';input.readOnly=true;input.setAttribute('aria-label','نمونهٔ فیلد');cta.type='button';cta.style.cssText='border:0;padding:12px;border-radius:10px;margin-top:12px';sample.append(title,copy,input,cta);root.append(sample);
    const warning=node('p');warning.setAttribute('role','alert');root.append(warning);
    function preview(){const t=draft.theme;sample.style.background=t.paper;sample.style.color=t.ink;title.style.color=t.warm;copy.style.color=t.sub;input.style.background=t.soft;input.style.color=t.ink;cta.style.background=t.accent;cta.style.color=MotifSite.onColor(t.accent);const problems=MotifSite.colorWarnings(t);warning.textContent=problems.length?'برای انتشار، خوانایی این ترکیب‌ها را اصلاح کنید: '+problems.join('، '):'خوانایی متن‌ها مناسب است.';if(frame){frame._content=MotifSite.validateDraft(draft);frame.contentWindow.postMessage({type:'motif-preview',content:frame._content},location.origin);}}
    function hsl(hex){let [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255);const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;let h=0,s=0;if(d){s=d/(1-Math.abs(2*l-1));h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;h=(h*60+360)%360;}return [h,s*100,l*100];}
    function rgb(h,s,l){s/=100;l/=100;const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0');};return '#'+f(0)+f(8)+f(4);}
    function draw(){fields.replaceChildren();for(const [key,label] of Object.entries(MotifSite.colorLabels)){
      const box=node('details');box.append(node('summary',label));fields.append(box);let values=hsl(draft.theme[key]);
      const picker=field(box,'انتخاب '+label,draft.theme[key],v=>update(v,true));picker.type='color';picker.style.minHeight='44px';
      const code=field(box,'کد '+label,draft.theme[key],v=>{if(/^#[0-9a-f]{6}$/i.test(v)){code.setCustomValidity('');update(v,true);}else code.setCustomValidity('کد شش‌رقمی مثل #245653 وارد کنید');});code.dir='ltr';code.maxLength=7;
      const controls=[];for(const [index,name] of [[1,'شدت رنگ'],[2,'روشنایی']]){const range=field(box,name,Math.round(values[index]),v=>{values[index]=Number(v);update(rgb(...values),false);});range.type='range';range.min=0;range.max=100;range.step=1;const value=node('output',Math.round(values[index])+'٪');range.parentElement.append(value);controls.push([index,range,value]);}
      function update(v,reset){draft.theme[key]=v.toLowerCase();if(reset)values=hsl(v);picker.value=v;code.value=v;code.setCustomValidity('');for(const [i,r,o]of controls){r.value=Math.round(values[i]);o.textContent=Math.round(values[i])+'٪';}preset.value='';mark();preview();}
    }preview();}
    draw();
    const name=field(root,'نام پالت شخصی','',()=>{});name.maxLength=60;
    button(root,'ذخیرهٔ پالت در پیش‌نویس',()=>{const value=name.value.trim();if(!value)throw Error('برای پالت نام وارد کنید.');const i=draft.palettes.findIndex(p=>p.name===value);if(i<0&&draft.palettes.length>=12)throw Error('حداکثر ۱۲ پالت؛ یکی را حذف کنید.');const p={name:value,colors:clone(draft.theme)};if(i>=0)draft.palettes[i]=p;else draft.palettes.push(p);mark();render();status('پالت اضافه شد؛ برای نگهداری، پیش‌نویس را ذخیره کنید.');});
    for(const [i,p]of draft.palettes.entries())button(root,'حذف پالت '+p.name,()=>{draft.palettes.splice(i,1);mark();render();});
    button(root,'بازگرداندن رنگ‌های منتشرشده',()=>{draft.theme=MotifSite.themeOf(state.published);mark();draw();});
    root.append(node('p','رنگ نوشتهٔ دکمه خودکار تنظیم می‌شود. ذخیرهٔ پیش‌نویس سایت را تغییر نمی‌دهد؛ پیش‌نمایش و سپس انتشار کنید. نسخه‌های قبلی پایین همین صفحه در دسترس‌اند.'));
  }
  function render(uploadRole){
    opened=new Set([...panel.querySelectorAll(':scope>details[open]>summary')].map(n=>n.textContent));panel.replaceChildren(node('h2','مدیریت صفحهٔ اصلی'));frame=null;const message=node('p');message.setAttribute('role','status');panel.append(message);const actions=node('div');panel.append(actions);
    button(actions,'ذخیرهٔ پیش‌نویس',async()=>{const content=MotifSite.validateDraft(draft);lock(true);try{state=await api('/draft',{version:state.version,content});draft=clone(state.draft);dirty=false;render();status('پیش‌نویس ذخیره شد؛ سایت هنوز تغییر نکرده است.');}finally{lock(false);}});
    let previewPage='/';
    const previewProduct=products.find(product=>product.isActive);
    const previewPages=[['/','صفحهٔ اصلی'],['/collection','فهرست محصولات'],['/cart','سبد خرید'],['/tracking','پیگیری سفارش'],['/shipping-guide','راهنمای ارسال']];
    if(previewProduct)previewPages.splice(2,0,['/products/'+encodeURIComponent(previewProduct.id),'نمونهٔ صفحهٔ محصول']);
    const previewSelector=field(actions,'صفحهٔ پیش‌نمایش',previewPage,value=>{
      previewPage=value;
      if(frame)frame.src=value+'?preview=1';
    },previewPages,false);
    previewSelector.setAttribute('aria-label','صفحهٔ پیش‌نمایش');
    function openPreview(maxWidth){
      if(frame)frame.remove();
      frame=node('iframe');frame.title='پیش‌نمایش صفحهٔ اصلی';frame.style.cssText='width:100%;height:760px;border:0;border-radius:14px;display:block;margin:16px auto';
      frame.style.maxWidth=maxWidth;frame._content=MotifSite.validateDraft(draft);frame.src=previewPage+'?preview=1';panel.append(frame);frame.scrollIntoView({behavior:'smooth'});
    }
    button(actions,'پیش‌نمایش موبایل',()=>openPreview('410px'));
    button(actions,'پیش‌نمایش دسکتاپ',()=>openPreview('none'));
    button(actions,'انتشار پیش‌نویس ذخیره‌شده',async()=>{if(dirty)throw Error('اول تغییرات را به‌عنوان پیش‌نویس ذخیره کنید.');busy=true;try{state=await api('/publish',{version:state.version});render();status('محتوا منتشر شد.');}finally{lock(false);}});
    button(actions,'بارگذاری مجدد تنظیمات',async()=>{if(dirty&&!confirm('تغییرات ذخیره‌نشده کنار گذاشته شوند؟'))return;state=await api('');draft=clone(state.draft);dirty=false;render();});
    button(actions,'بازگشت به داشبورد',()=>window.MotifAdminNavigate ? window.MotifAdminNavigate('dashboard') : close());
    const fontStyles=node('style');fontStyles.id='adminCustomFontStyles';panel.append(fontStyles);updateFontStyles();
    const basic=group('لوگو، رنگ و فونت');image(basic,'لوگوی سایت (اختیاری)',draft.logo,v=>draft.logo=v);
    const fontSample=node('div');fontSample.style.cssText='background:#f7f3eb;color:#252520;padding:16px;border-radius:12px;line-height:1.9;overflow-wrap:anywhere';fontSample.setAttribute('aria-label','نمونهٔ فونت');fontSample.append(node('h3','اندازهٔ خودت، انتخابِ خودت.'),node('p','لباس‌های نزدیک به اندازه‌ات را پیدا کن. ۱۲۳۴۵۶۷۸۹۰ · MOTIF 12345'));
    const availableFonts=MotifSite.fontChoices(draft);
    function sampleFont(){fontSample.style.fontFamily=availableFonts[MotifSite.fontKey(draft.font,draft)].family;}
    field(basic,'فونت فروشگاه',MotifSite.fontKey(draft.font,draft),v=>{draft.font=v;sampleFont();refreshPreview();},Object.entries(availableFonts).map(([key,f])=>[key,f.label]));sampleFont();basic.append(fontSample,node('p','این فونت برای بخش‌هایی است که فونت جداگانه‌ای ندارند.'));
    customFontEditor();
    typographyEditor(uploadRole);
    colorEditor();
    const texts=group('شعارها و متن‌های صفحه');for(const key of Object.keys(labels))field(texts,labels[key],draft.text[key],v=>draft.text[key]=v);
    const slides=group('بنرها و اسلایدها');slides.append(node('p','پیشنهاد: ۲ یا ۳ اسلاید فعال؛ حداکثر ۵ فعال و ۲۰ ذخیره‌شده. بدون اسلاید، بنر پیش‌فرض با عکس واقعی موجودی نمایش داده می‌شود.'));
    draft.slides.forEach((s,i)=>{const card=node('fieldset');card.append(node('legend','اسلاید '+(i+1)));slides.append(card);field(card,'نمایش',String(s.enabled),v=>s.enabled=v==='true',[['true','فعال'],['false','غیرفعال']]);const desktop=image(card,'عکس اصلی / دسکتاپ',s.image,v=>s.image=v),mobile=image(card,'عکس مخصوص موبایل (اختیاری)',s.mobileImage,v=>s.mobileImage=v);for(const [key,label]of [['title','تیتر'],['subtitle','توضیح'],['button','متن دکمه'],['alt','توضیح تصویر برای دسترس‌پذیری']])field(card,label,s[key],v=>s[key]=v);targetControls(card,s.target);
      function focusPreview(){desktop.style.objectPosition=s.desktopX+'% '+s.desktopY+'%';mobile.style.objectPosition=s.mobileX+'% '+s.mobileY+'%';if(!s.mobileImage)mobile.src=s.image;}
      for(const [key,label]of [['desktopX','محل افقی عکس دسکتاپ'],['desktopY','محل عمودی عکس دسکتاپ'],['mobileX','محل افقی عکس موبایل'],['mobileY','محل عمودی عکس موبایل']]){const input=field(card,label,s[key],v=>{s[key]=Number(v);focusPreview();});input.type='range';input.min='0';input.max='100';}focusPreview();
      for(const [label,delta]of [['بالاتر',-1],['پایین‌تر',1]])button(card,label,()=>{if(i+delta<0||i+delta>=draft.slides.length)return;[draft.slides[i],draft.slides[i+delta]]=[draft.slides[i+delta],draft.slides[i]];mark();render();});button(card,'حذف اسلاید',()=>{draft.slides.splice(i,1);mark();render();});
    });button(slides,'افزودن اسلاید',()=>{if(draft.slides.length>=20)throw Error('حداکثر ۲۰ اسلاید');draft.slides.push({id:crypto.randomUUID(),enabled:false,image:'',mobileImage:'',alt:'',title:'',subtitle:'',button:'دیدن مجموعه',target:{kind:'newest',value:''},mobileX:50,mobileY:50,desktopX:50,desktopY:50});mark();render();});
    const categories=group('دسته‌های صفحهٔ اصلی');draft.categories.forEach((c,i)=>{const box=node('fieldset');categories.append(box);field(box,'نام دسته',c.label,v=>c.label=v);targetControls(box,c.target);button(box,'حذف دسته',()=>{draft.categories.splice(i,1);mark();render();});for(const [label,d]of [['بالاتر',-1],['پایین‌تر',1]])button(box,label,()=>{if(i+d<0||i+d>=draft.categories.length)return;[draft.categories[i],draft.categories[i+d]]=[draft.categories[i+d],draft.categories[i]];mark();render();});});button(categories,'افزودن دسته',()=>{if(draft.categories.length>=8)throw Error('حداکثر هشت دسته');draft.categories.push({label:'دستهٔ جدید',target:{kind:'newest',value:''}});mark();render();});
    const covers=group('چهار کاور اصلی صفحه');
    covers.append(node('p','برای هر کاور حداکثر سه عکس انتخاب کنید. اگر بیش از یک عکس باشد، هر چهار ثانیه عکس بعدی نمایش داده می‌شود.'));
    draft.covers=clone(MotifSite.coversOf(draft.covers));
    draft.covers.forEach((c,i)=>{
      const box=node('fieldset');box.append(node('legend','کاور '+(i+1)));covers.append(box);
      field(box,'عنوان کاور',c.label,v=>{c.label=v;refreshPreview();});
      const gallery=c.gallery||[];
      [c,gallery[0]||{image:'',alt:''},gallery[1]||{image:'',alt:''}].forEach((item,index)=>{
        function changed(key,value){
          item[key]=value;
          if(index){
            c.gallery=c.gallery||[];
            if(index===2&&!c.gallery[0])c.gallery[0]={image:'',alt:''};
            c.gallery[index-1]=item;
          }
          refreshPreview();
        }
        image(box,'تصویر '+(index+1)+' کاور'+(index?' (اختیاری)':''),item.image,v=>changed('image',v));
        field(box,'شرح تصویر '+(index+1),item.alt,v=>changed('alt',v));
      });
      targetControls(box,c.target);
    });
    const featured=group('محصولات منتخب و ترتیب نمایش');featured.append(node('p','اگر فهرست خالی باشد، تازه‌ترین محصولات موجود نمایش داده می‌شوند. کالاهای غیرفعال یا ناموجود هرگز نمایش داده نمی‌شوند.'));draft.featuredIds.forEach((id,i)=>{const box=node('div');featured.append(box);field(box,'محصول '+(i+1),id,v=>draft.featuredIds[i]=v,products.map(p=>[p.id,p.title]));button(box,'حذف از منتخب',()=>{draft.featuredIds.splice(i,1);mark();render();});for(const [label,d]of [['بالاتر',-1],['پایین‌تر',1]])button(box,label,()=>{if(i+d<0||i+d>=draft.featuredIds.length)return;[draft.featuredIds[i],draft.featuredIds[i+d]]=[draft.featuredIds[i+d],draft.featuredIds[i]];mark();render();});});button(featured,'افزودن محصول به انتهای منتخب',()=>{const p=products.find(p=>!draft.featuredIds.includes(p.id));if(!p||draft.featuredIds.length>=12)throw Error('محصول دیگری قابل افزودن نیست.');draft.featuredIds.push(p.id);mark();render();});
    const social=group('شبکه‌های اجتماعی');draft.socials.forEach((s,i)=>{const box=node('fieldset');social.append(box);field(box,'شبکه',s.platform,v=>s.platform=v,[['instagram','اینستاگرام'],['telegram','تلگرام'],['whatsapp','واتساپ'],['other','سایر']]);field(box,'نام نمایشی',s.label,v=>s.label=v);field(box,'آدرس HTTPS',s.url,v=>s.url=v);field(box,'نمایش',String(s.enabled),v=>s.enabled=v==='true',[['true','فعال'],['false','غیرفعال']]);button(box,'حذف لینک',()=>{draft.socials.splice(i,1);mark();render();});});button(social,'افزودن شبکهٔ اجتماعی',()=>{if(draft.socials.length>=6)throw Error('حداکثر شش لینک');draft.socials.push({platform:'other',label:'',url:'',enabled:false});mark();render();});
    const history=group('نسخه‌های قبلی');if(!state.history.length)history.append(node('p','هنوز نسخهٔ منتشرشدهٔ قبلی وجود ندارد.'));for(const revision of state.history)button(history,'بازگرداندن به پیش‌نویس: '+new Date(revision.at).toLocaleString('fa-IR'),async()=>{if(dirty&&!confirm('تغییرات ذخیره‌نشده کنار گذاشته شوند؟'))return;state=await api('/restore',{version:state.version,revisionId:revision.id});draft=clone(state.draft);dirty=false;render();status('نسخه به پیش‌نویس برگشت؛ برای نمایش در سایت، پیش‌نمایش و سپس انتشار را انجام دهید.');});
    window.MotifTabler?.enhance(panel);
  }
  async function open(items){if(busy||!close())return;products=items;panel.hidden=false;document.getElementById('productListSection').hidden=true;document.getElementById('editor').hidden=true;panel.replaceChildren(node('p','در حال دریافت تنظیمات…'));try{state=await api('');draft=clone(state.draft);dirty=false;render();}catch(e){panel.replaceChildren(node('p',e.message));button(panel,'بازگشت به محصولات',()=>close());}}
  function close(){if(busy){alert('تا پایان آپلود یا ذخیره صبر کنید.');return false;}if(dirty&&!confirm('تغییرات ذخیره‌نشده کنار گذاشته شوند؟'))return false;dirty=false;panel.hidden=true;panel.replaceChildren();frame=null;document.getElementById('productListSection').hidden=false;return true;}
  window.addEventListener('message',e=>{if(e.origin!==location.origin||!frame||e.source!==frame.contentWindow||e.data?.type!=='motif-preview-ready')return;frame.contentWindow.postMessage({type:'motif-preview',content:frame._content},location.origin);});
  window.addEventListener('beforeunload',e=>{if(dirty||busy){e.preventDefault();e.returnValue='';}});
  return {open,close};
})();
