(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MotifSite = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function() {
  'use strict';
  const fonts = Object.freeze({
    vazirmatn: {label:'وزیرمتن',family:'"Vazirmatn Variable", Tahoma, sans-serif'},
    estedad: {label:'استعداد',family:'"Estedad Variable", Tahoma, sans-serif'},
    tahoma: {label:'تاهوما (فونت دستگاه)',family:'Tahoma, sans-serif'}
  });
  const palettes = {
    rust:{label:'آجری و کرم (فعلی)',paper:'#f7f3eb',soft:'#ede5d8',ink:'#252520',sub:'#5d554a',accent:'#99452f',warm:'#ad4d25',highlight:'#e8dbc9'},
    teal:{label:'کله‌غازی و استخوانی',paper:'#f5f2ea',soft:'#e6e7df',ink:'#242a28',sub:'#505c57',accent:'#245653',warm:'#245653',highlight:'#d8c9ae'},
    olive:{label:'زیتونی و شنی',paper:'#f3f0e7',soft:'#e5e3d6',ink:'#292c26',sub:'#53584b',accent:'#505b3e',warm:'#895039',highlight:'#ddcfb8'},
    plum:{label:'آلویی و سنگی',paper:'#f4f0ed',soft:'#e8dfe3',ink:'#2d282c',sub:'#65545e',accent:'#634454',warm:'#634454',highlight:'#dcc5c1'},
    blue:{label:'آبی و سفید',paper:'#f7f8fa',soft:'#e5eaf3',ink:'#202737',sub:'#505a70',accent:'#244bc5',warm:'#244bc5',highlight:'#e8dbc9'},
    red:{label:'قرمز و کرم',paper:'#faf3e8',soft:'#eee2d6',ink:'#2c2827',sub:'#62514b',accent:'#b52d35',warm:'#b52d35',highlight:'#d3ddeb'}
  };
  const colorLabels={paper:'زمینهٔ صفحه',soft:'زمینهٔ کارت‌ها و فیلدها',ink:'متن اصلی',sub:'متن توضیحات',accent:'دکمه‌ها و لینک‌های اصلی',warm:'عنوان‌های رنگی',highlight:'زمینهٔ بخش‌های تأکیدی'};
  const hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
  function luminance(c){const a=c.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;}
  function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  function onColor(c){return contrast(c,'#ffffff')>=contrast(c,'#000000')?'#ffffff':'#000000';}
  function readColors(value,fallback=palettes.rust,strict=false){
    if(strict&&(!value||typeof value!=='object'||Array.isArray(value)))fail('پالت نامعتبر است');
    const out={};for(const key of Object.keys(colorLabels)){if(strict&&!hex(value[key]))fail('کد رنگ '+colorLabels[key]+' باید شش‌رقمی باشد');out[key]=hex(value?.[key])?value[key].toLowerCase():fallback[key];}return out;
  }
  function themeOf(input){const fallback={...palettes.rust};if(input?.accent==='orange')fallback.accent='#a54b22';return readColors(input?.theme,fallback);}
  function themeVariables(input){
    const t=themeOf(input);
    const readable=(foreground,background)=>contrast(foreground,background)>=4.5?foreground:onColor(background);
    return {...t,'on-paper':readable(t.ink,t.paper),'on-soft':readable(t.ink,t.soft),
      'on-highlight':readable(t.ink,t.highlight),'on-ink':readable(t.paper,t.ink),
      'sub-paper':readable(t.sub,t.paper),'sub-soft':readable(t.sub,t.soft),
      'accent-text':readable(t.accent,t.paper),'warm-text':readable(t.warm,t.paper),
      'on-accent':onColor(t.accent)};
  }
  function colorWarnings(t){const v=themeVariables({theme:t});return [['on-paper','paper'],['on-soft','soft'],['on-highlight','highlight'],['on-ink','ink'],['sub-paper','paper'],['sub-soft','soft'],['accent-text','paper'],['warm-text','paper']].filter(([a,b])=>contrast(v[a],v[b])<4.5).map(([a,b])=>a+' / '+b);}
  function savedPalettes(value,strict=false){
    if(value===undefined)return [];
    if(strict&&(!Array.isArray(value)||value.length>12))fail('حداکثر ۱۲ پالت شخصی مجاز است');
    return (Array.isArray(value)?value:[]).slice(0,12).map(p=>({name:strict?text(p?.name,60,true):draftText(p?.name,60),colors:readColors(p?.colors,palettes.rust,strict)}));
  }
  function themeStyle(input){return Object.entries(themeVariables(input)).map(([k,v])=>'--'+k+':'+v).join(';');}
  const customFontId = /^custom-[a-f0-9]{64}$/;
  const maxCustomFonts = 12;
  function customFontsOf(value, strict = false) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > maxCustomFonts) {
      if (strict) fail('حداکثر ۱۲ فونت دلخواه مجاز است');
      if (!Array.isArray(value)) return [];
    }
    const seen=new Set();
    return value.slice(0,maxCustomFonts).flatMap(font=>{
      const {id,label,min,max}=font||{};
      if (typeof id!=='string' || !customFontId.test(id) || seen.has(id) ||
          typeof label!=='string' || !label.trim() || label.length>50 ||
          !Number.isInteger(min) || !Number.isInteger(max) || min<100 || max>900 || min>max) {
        if(strict)fail('نام، فایل یا محدودهٔ ضخامت فونت دلخواه معتبر نیست');
        return [];
      }
      seen.add(id);
      return [{id,label:label.trim(),min,max}];
    });
  }
  const customFamily=id=>'"'+id+'", Tahoma, sans-serif';
  function fontChoices(appearance){
    return {...fonts,...Object.fromEntries(customFontsOf(appearance?.customFonts).map(({id,label})=>[id,{label,family:customFamily(id)}]))};
  }
  const fontKey=(key,appearance)=>Object.hasOwn(fontChoices(appearance),key)?key:'vazirmatn';
  function fontFaceCSS(appearance) {
    return customFontsOf(appearance?.customFonts).map(({id,min,max})=>
      '@font-face{font-family:"'+id+'";src:url("/api/site/fonts/'+id+'");font-style:normal;font-weight:'+
      (min===max?min:min+' '+max)+';font-display:swap}').join('\n');
  }
  const textRoles = {
    wordmark: {label:'نشان نوشتاری MOTIF', selector:'.logo:not(:has(img))', min:20, max:36},
    navigation: {label:'منو و پیوندهای سربرگ', selector:'.type-menu nav a, .head-actions .icon:not(.cart-icon)', min:12, max:19},
    hero: {label:'تیتر بنر اصلی', selector:'.hero h1', min:22, max:52, responsive:true},
    headings: {label:'تیتر صفحات و بخش‌ها', selector:'h1:not(.hero h1), h2, .customer-guide h3', min:16, max:36, responsive:true},
    covers: {label:'عنوان کاورها و دسته‌ها', selector:'.category-cover h3, .category-grid a', min:13, max:24},
    products: {label:'نام محصولات در فهرست و سبد', selector:'.card h3, .cart-row h3, .cart-row a', min:13, max:24},
    body: {label:'متن توضیحات', selector:'.hero-copy p, .about p, .quick-measure p, .detail .copy, .customer-guide p, .customer-guide li, .notice, #trackingResult', min:13, max:20},
    actions: {label:'متن دکمه‌ها و اقدام‌ها', selector:'.primary, .button, .text-button, .needs button, .choices button', min:13, max:20},
    forms: {label:'برچسب‌ها و ورودی فرم‌ها', selector:'label, legend, input:not([type=checkbox]):not([type=radio]), select, textarea', min:13, max:20},
    prices: {label:'قیمت‌ها و جمع سفارش', selector:'.price, .catalog-price, #cartTotal, #checkoutAmounts dd', min:14, max:28},
    footer: {label:'پاورقی و شبکه‌های اجتماعی', selector:'footer, footer a:not(.logo)', min:12, max:19},
  };
  const textWeights = [400, 500, 600, 700, 800, 900];
  const textLeading = [1.4, 1.6, 1.8, 2, 2.2];
  function typographyOf(value, strict = false, appearance) {
    if (value === undefined) return {};
    const object = v => v && typeof v === 'object' && !Array.isArray(v);
    if (!object(value)) {
      if (strict) fail('تنظیمات نوشته‌ها نامعتبر است');
      return {};
    }
    const result = {};
    const availableFonts=fontChoices(appearance);
    for (const [key, config] of Object.entries(value)) {
      if (!Object.hasOwn(textRoles,key) || !object(config)) {
        if (strict) fail('بخش نوشته نامعتبر است');
        continue;
      }
      const {min,max} = textRoles[key];
      const valid = {
        font: v => typeof v === 'string' && Object.hasOwn(availableFonts,v),
        size: v => Number.isInteger(v) && v >= min && v <= max,
        weight: v => textWeights.includes(v),
        leading: v => textLeading.includes(v),
      };
      const style = {};
      for (const [property, setting] of Object.entries(config)) {
        if (Object.hasOwn(valid,property) && valid[property](setting)) style[property] = setting;
        else if (strict) fail('مقدار ظاهر نوشته نامعتبر است');
      }
      if (Object.keys(style).length) result[key] = style;
    }
    return result;
  }
  function typographyCSS(appearance) {
    const availableFonts=fontChoices(appearance);
    const base=fontKey(appearance?.font,appearance);
    const overrides=Object.entries(typographyOf(appearance?.typography,false,appearance)).map(([key,style]) => {
      const {selector,responsive} = textRoles[key];
      const size = style.size && (responsive ? `clamp(${Math.round(style.size*.72)}px, 7vw, ${style.size}px)` : style.size+'px');
      const declarations = [
        style.font && 'font-family:'+availableFonts[style.font].family,
        size && 'font-size:'+size,
        style.weight && 'font-weight:'+style.weight,
        style.leading && 'line-height:'+style.leading,
      ].filter(Boolean).join(';');
      return ':root :is('+selector+'){'+declarations+'}';
    }).join('\n');
    return [fontFaceCSS(appearance),customFontId.test(base)?':root{--store-font:'+availableFonts[base].family+'}':'',overrides].filter(Boolean).join('\n');
  }
  const defaults = {
    logo: '', accent: 'rust', font: 'vazirmatn', slides: [], featuredIds: [],
    text: {
      heroTitle: 'برای روزهایی که در جریانی.', heroSubtitle: 'انتخاب‌هایی برای پوشیدن و زندگی کردن.',
      heroButton: 'دیدن انتخاب‌های پاییزه', measureTitle: 'اندازهٔ خودت، انتخابِ خودت.',
      measureSubtitle: 'لباس‌های نزدیک به اندازه‌ات را پیدا کن.', measureButton: 'پیدا کردن لباس‌های اندازهٔ من',
      featuredTitle: 'منتخب MOTIF', categoriesTitle: 'برای چه روزی می‌پوشی؟',
      aboutTitle: 'تکرار، با شخصیت.', aboutBody: 'MOTIF انتخابی از پوشاک روزمره است؛ با توجه به جنس، کاربرد و جزئیاتی که به هر لباس شخصیت می‌دهند.'
    },
    categories: [
      {label:'روزهای خنک',target:{kind:'need',value:'پاییزه'}},
      {label:'لباس گرم',target:{kind:'need',value:'مناسب سرما'}},
      {label:'پوشاک کاربردی',target:{kind:'need',value:'مناسب کار'}},
      {label:'انتخاب‌های وینتیج',target:{kind:'need',value:'وینتیج'}}
    ],
    covers: [{"label":"بادگیرها","image":"","alt":"بادگیر MOTIF بر تن مدل","target":{"kind":"type","value":"بادگیر"}},{"label":"نیم‌زیپ‌ها","image":"","alt":"نیم‌زیپ پاییزه MOTIF بر تن مدل","target":{"kind":"type","value":"نیم زیپ"}},{"label":"مناسب کار","image":"","alt":"پوشاک مناسب کار در فضای کارگاه","target":{"kind":"need","value":"مناسب کار"}},{"label":"کاپشن سبک","image":"","alt":"کاپشن سبک","target":{"kind":"type","value":"کاپشن"}}],
    socials: []
  };
  function fail(message) { throw Object.assign(new Error(message), {statusCode:400}); }
  function text(value, max, required=false) {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail('متن خالی یا بیش از حد بلند است');
    return value.trim();
  }
  function https(value, required=false) {
    const s=text(value,2048,required);
    if (!s && !required) return '';
    try { const u=new URL(s); if (u.protocol==='https:' && !u.username && !u.password) return u.href; } catch {}
    fail('لینک باید HTTPS و معتبر باشد');
  }
  function target(t) {
    if (!t || !['newest','need','type','product','halfzip'].includes(t.kind)) fail('مقصد دکمه را انتخاب کنید');
    if(t.kind==='halfzip')return {kind:'halfzip',value:''};
    if(t.kind==='newest')return {kind:'newest',value:''};
    const value=typeof t.value==='string'?text(t.value,100):'';
    return value?{kind:t.kind,value}:{kind:'newest',value:''};
  }
  function targetHref(t) {
    // Published hero slides and previous drafts may still use the legacy target.
    if(t.kind==='halfzip') t={kind:'type',value:'نیم زیپ'};
    if(t.kind==='type' && t.value==='نیم زیپ') return '/collection?type='+encodeURIComponent(t.value);
    if (t.kind==='product') return '/products/'+encodeURIComponent(t.value);
    const q=new URLSearchParams();
    if (t.kind==='need') q.set('need',t.value);
    if (t.kind==='type') q.set('type',t.value);
    return '/collection'+(q.size?'?'+q:'');
  }
  function array(value, max) { if (!Array.isArray(value) || value.length>max) fail('تعداد گزینه‌ها بیش از حد مجاز است'); return value; }
  function focus(value) { if (!Number.isFinite(value)||value<0||value>100) fail('محل برش عکس باید بین صفر و صد باشد'); return value; }
  function draftText(value,max) { return typeof value==='string'?value.slice(0,max).trim():''; }
  function draftHttps(value) {
    const s=draftText(value,2048);if(!s)return '';
    try { const u=new URL(s);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href; } catch {}
    return '';
  }
  function draftTarget(value) {
    if(value?.kind==='halfzip')return {kind:'halfzip',value:''};
    if(!value||!['newest','need','type','product','halfzip'].includes(value.kind)||value.kind==='newest')return {kind:'newest',value:''};
    const targetValue=draftText(value.value,100);return targetValue?{kind:value.kind,value:targetValue}:{kind:'newest',value:''};
  }
  function draftFocus(value) { return Number.isFinite(value)&&value>=0&&value<=100?value:50; }
  // Three-cover settings predate the jacket slot. Keep all existing customizations.
  function coversOf(covers = defaults.covers) {
    if (!Array.isArray(covers)) return covers;
    const items = covers.length === 3 ? [...covers, defaults.covers[3]] : covers;
    return items.map(c => c?.target?.kind === 'halfzip'
      ? {...c, label:coverLabel(c), target:{kind:'type',value:'نیم زیپ'}} : c);
  }
  function coverLabel(cover) {
    return cover.target?.kind === 'halfzip' && ['نیم‌زیپای پاییزه','نیم‌زیپ‌های پاییزه','نیم‌زیپ پاییزه'].includes(cover.label)
      ? 'نیم‌زیپ‌ها' : cover.label;
  }
  const coverIntervalMs = 4000;
  function coverGallery(value, strict = false) {
    if(value===undefined)return [];
    if(strict)array(value,2);
    if(!Array.isArray(value))return [];
    return value.slice(0,2).map(item=>({
      image:strict?https(item?.image||''):draftHttps(item?.image),
      alt:strict?text(item?.alt||'',200):draftText(item?.alt,200),
    }));
  }
  function coverImages(cover) {
    const seen=new Set();
    return [{image:draftHttps(cover.image),alt:draftText(cover.alt,200)},...coverGallery(cover.gallery)]
      .filter(({image})=>{if(!image||seen.has(image))return false;seen.add(image);return true;});
  }
  function validateDraft(input) {
    if(!input||typeof input!=='object'||Array.isArray(input))fail('تنظیمات نامعتبر است');
    const inputText=input.text&&typeof input.text==='object'&&!Array.isArray(input.text)?input.text:{};
    const text={};for(const key of Object.keys(defaults.text))text[key]=draftText(inputText[key],key==='aboutBody'?1200:160);
    const ids=new Set();
    const slides=(Array.isArray(input.slides)?input.slides:[]).slice(0,20).map((s,i)=>{
      s=s&&typeof s==='object'?s:{};let id=draftText(s.id,80)||'draft-slide-'+(i+1);if(ids.has(id))id+='-'+(i+1);ids.add(id);
      return {id,enabled:s.enabled===true,image:draftHttps(s.image),mobileImage:draftHttps(s.mobileImage),alt:draftText(s.alt,200),title:draftText(s.title,160),subtitle:draftText(s.subtitle,240),button:draftText(s.button,80),target:draftTarget(s.target),mobileX:draftFocus(s.mobileX),mobileY:draftFocus(s.mobileY),desktopX:draftFocus(s.desktopX),desktopY:draftFocus(s.desktopY)};
    });
    const categories=(Array.isArray(input.categories)?input.categories:[]).slice(0,8).map(c=>{c=c&&typeof c==='object'?c:{};return {label:draftText(c.label,80),target:draftTarget(c.target)};});
    const featuredIds=[...new Set((Array.isArray(input.featuredIds)?input.featuredIds:[]).slice(0,12).map(id=>draftText(id,100)).filter(Boolean))];
    const socials=(Array.isArray(input.socials)?input.socials:[]).slice(0,6).map(s=>{s=s&&typeof s==='object'?s:{};const label=draftText(s.label,80),url=draftHttps(s.url);return {platform:['instagram','telegram','whatsapp','other'].includes(s.platform)?s.platform:'other',label,url,enabled:s.enabled===true&&!!label&&!!url};});
    const customFonts=customFontsOf(input.customFonts);
    return {logo:draftHttps(input.logo),accent:['rust','orange'].includes(input.accent)?input.accent:defaults.accent,font:fontKey(input.font,{customFonts}),customFonts,typography:typographyOf(input.typography,false,{customFonts}),theme:themeOf(input),palettes:savedPalettes(input.palettes),text,slides,categories,featuredIds,socials,covers:coversOf(Array.isArray(input.covers)?input.covers:defaults.covers).slice(0,defaults.covers.length).map((c,index)=>({label:draftText(coverLabel(c,index),80),image:draftHttps(c.image),alt:draftText(c.alt,200),...(c.gallery===undefined?{}:{gallery:coverGallery(c.gallery)}),target:draftTarget(c.target)}))};
  }
  function validate(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) fail('تنظیمات نامعتبر است');
    if (!['rust','orange'].includes(input.accent)) fail('رنگ نامعتبر است');
    const customFonts=customFontsOf(input.customFonts,true);
    if (input.font !== undefined && (typeof input.font !== 'string' || !Object.hasOwn(fontChoices({customFonts}),input.font))) fail('فونت نامعتبر است');
    const out={logo:https(input.logo),accent:input.accent,font:fontKey(input.font,{customFonts}),customFonts,text:{},slides:[],categories:[],featuredIds:[],socials:[]};
    out.typography=typographyOf(input.typography,true,out);
    for (const key of Object.keys(defaults.text)) { const value=text(input.text?.[key],key==='aboutBody'?1200:160); out.text[key]=value||defaults.text[key]; }
    out.theme=input.theme===undefined?themeOf(input):readColors(input.theme,palettes.rust,true);
    out.palettes=savedPalettes(input.palettes,true);
    if(colorWarnings(out.theme).length)fail('خوانایی رنگ‌ها کافی نیست: '+colorWarnings(out.theme).join('، '));
    const ids=new Set();
    out.slides=array(input.slides,20).filter(s=>s && (s.image || s.mobileImage)).map(s=>{
      if (!s || typeof s.enabled!=='boolean') fail('وضعیت اسلاید نامعتبر است');
      const id=text(s.id,80,true);if(ids.has(id))fail('شناسهٔ اسلاید تکراری است');ids.add(id);
      return {id,enabled:s.enabled,image:https(s.image||s.mobileImage,true),mobileImage:https(s.mobileImage||''),alt:text(s.alt||'',200),
        title:text(s.title||'',160),subtitle:text(s.subtitle||'',240),button:text(s.button||'',80),target:s.button?.trim()?target(s.target):{kind:'newest',value:''},
        mobileX:focus(s.mobileX),mobileY:focus(s.mobileY),desktopX:focus(s.desktopX),desktopY:focus(s.desktopY)};
    });
    if (out.slides.filter(s=>s.enabled).length>5) fail('حداکثر پنج اسلاید فعال مجاز است');
    out.categories=array(input.categories,8).filter(c=>typeof c?.label==='string'&&c.label.trim()).map(c=>({label:text(c.label,80),target:target(c.target)}));
    out.covers=array(coversOf(input.covers),defaults.covers.length).map((c,index)=>({label:text(coverLabel(c,index),80,true),image:https(c.image||''),alt:text(c.alt||'',200),...(c.gallery===undefined?{}:{gallery:coverGallery(c.gallery,true)}),target:target(c.target)}));
    out.featuredIds=[...new Set(array(input.featuredIds,12).map(id=>text(id,100)).filter(Boolean))];
    const platforms=new Set();
    out.socials=array(input.socials,6).map(s=>{
      if (!s || !['instagram','telegram','whatsapp','other'].includes(s.platform) || typeof s.enabled!=='boolean') fail('شبکهٔ اجتماعی نامعتبر است');
      if(s.platform!=='other'&&platforms.has(s.platform))fail('شبکهٔ اجتماعی تکراری است');platforms.add(s.platform);
      const label=text(s.label||'',80),url=https(s.url||'');
      if(s.enabled&&(!label||!url))fail('برای شبکهٔ اجتماعی فعال، نام و لینک را وارد کنید');
      if(url){const host=new URL(url).hostname.toLowerCase();
        const hosts={instagram:['instagram.com','www.instagram.com'],telegram:['t.me','telegram.me'],whatsapp:['wa.me','api.whatsapp.com','www.whatsapp.com','whatsapp.com']};
        if(hosts[s.platform]&&!hosts[s.platform].includes(host))fail('آدرس با شبکهٔ اجتماعی انتخاب‌شده سازگار نیست');}
      return {platform:s.platform,label,url,enabled:s.enabled};
    }).filter(s=>s.enabled||s.label||s.url);
    return out;
  }
  return {defaults,fonts,fontKey,validate,validateDraft,targetHref,palettes,colorLabels,themeOf,themeVariables,themeStyle,colorWarnings,onColor,textRoles,textWeights,textLeading,typographyOf,typographyCSS,maxCustomFonts,fontChoices,fontFaceCSS,coversOf,coverImages,coverIntervalMs};
});
