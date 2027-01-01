(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MotifCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const productTypes = ['کاپشن','بادگیر','شلوار','سویشرت'];
  const fabrics = ['کورتکس (اصطلاح رایج بازار)','شمعی','پلی‌استر','پلی‌آمید','نایلون','کتان','پنبه','جین','فلیس','پلار','ترکیبی','سایر'];
  const fabricBases = [['SELLER','تشخیص و اعلام فروشنده'],['LABEL','اطلاعات لیبل یا مشخصات معتبر سازنده'],['UNKNOWN','نامشخص']];
  const categoriesOf = p => p.mainCategories ?? (p.productType?.trim() ? [p.productType] : []);
  // Inherit parent membership in the storefront only. Keep saved categories intact.
  const halfZip = 'نیم زیپ', sweatshirt = 'سویشرت';
  const isHalfZipCategory = label => normalize(label).replace(/[\s‌-]/g,'') === 'نیمزیپ';
  function storefrontCategories(p) {
    const raw = categoriesOf(p);
    if (!raw.some(isHalfZipCategory) && !isHalfZipCategory(p.productType)) return raw;
    const labels = raw.map(x=>isHalfZipCategory(x)?halfZip:x);
    return [...new Set([...labels, sweatshirt, halfZip])];
  }
  function relatedCategory(type) {
    return type===sweatshirt ? [halfZip,'فقط نیم‌زیپ‌ها'] :
      type===halfZip ? [sweatshirt,'همهٔ سویشرت‌ها'] : null;
  }
  const fabricsOf = p => p.fabrics ?? [...new Set([p.mainFabric,...(p.complementaryFabrics||[])].filter(Boolean))];
  const categoryPath = type => type ? '/collection?type='+encodeURIComponent(type) : '/collection';
  const homeTitle = 'خرید پوشاک استوک اروپایی با اندازه‌های واقعی | موتیف';
  const productName = p => p.title.replace('SympaTex بادگیر سبک برش باکس', 'SympaTex با برش باکسی')
    .replace('بادگیر کلاه‌دار یونیسکس استوک SympaTex با برش باکسی','بادگیر سبک کلاه‌دار SympaTex با برش باکسی');
  const productTitle = p => productName(p)+' | MOTIF';
  function productSummary(p) {
    const name = productName(p).trim().replace('گژوال','کژوال').replace('آتشنشانی','آتش‌نشانی')
      .replace('یقه ایستاده','یقه‌ایستاده').replace('james Harvest','James Harvest')
      .replace('BIAGGINI نیم آور با','BIAGGINI با')
      .replace('کاپشن مردانه اروپایی استوک TRIBORD کاپشن سبک','کاپشن سبک مردانه استوک TRIBORD');
    const items = p.variants || [];
    const available = items.filter(v => v.stock > 0);
    const variants = available.length ? available : items;
    // Do not mix the size, colour or condition of different items.
    const v = variants.length === 1 ? variants[0] : {};
    const color = (v.color || '').trim().replace(/سرمه ای/g,'سرمه‌ای').replace(/فیروزه ای/g,'فیروزه‌ای')
      .replace(/کله غازی/g,'کله‌غازی').replace(/ذغالی/g,'زغالی').replace(/نوکمدادی/g,'نوک‌مدادی').replace(/\s*[-–]\s*/g,' و ').replace(/\s*\(/g,' (');
    const parts = [name + (color && color !== 'نامشخص' && !name.includes(color) ? ' به رنگ '+color : '') + '.'];
    const cm = n => Number(n).toLocaleString('fa-IR');
    const measurements = [[v.chestWidthCm,'عرض سینه'],[v.lengthCm,'قد لباس'],[v.waistWidthCm,'عرض کمر'],[v.totalLengthCm,'قد شلوار']]
      .filter(([n]) => Number.isFinite(Number(n)) && Number(n)>0)
      .map(([n,label]) => label+' '+cm(n));
    if (measurements.length) parts.push(measurements.join(' و ')+' سانتی‌متر است.');
    const grade = v.itemGrade || p.qualityGrade;
    if (variants.length===1 && ['B','C'].includes(grade)) parts.push('پیش از خرید، وضعیت کالا را بررسی کنید.');
    else if (!measurements.length) parts.push('عکس‌ها و مشخصات این مدل را در موتیف ببینید.');
    else parts.push('اندازه‌ها را با لباس خود مقایسه کنید.');
    return parts.join(' ');
  }
  const categorySummary = type => type ? 'پوشاک دستهٔ '+type+' در MOTIF، همراه با اندازه‌های واقعی و وضعیت هر آیتم.' : 'پوشاک مردانه روزمره، ورزشی، پاییزه، مناسب سرما و مناسب کار؛ انتخاب با اندازه واقعی و مشاهده وضعیت هر آیتم در MOTIF.';
  const categoryTitle = type => type === 'کاپشن' ? 'خرید کاپشن استوک برای استفادهٔ روزمره و محل کار | موتیف'
    : type === 'بادگیر' ? 'خرید بادگیر استوک ورزشی و روزمره | موتیف'
    : type === 'بادگیر سبک شمعی' ? 'خرید بادگیر سبک شمعی | موتیف'
    : type === 'سویشرت' ? 'خرید سویشرت استوک با اندازه‌های واقعی | موتیف'
    : type === 'نیم زیپ' ? 'خرید نیم‌زیپ مردانه با اندازه واقعی | موتیف' : type ? type+' | MOTIF' : 'انتخاب‌های MOTIF | جست‌وجوی اندازه';
  const collectionCategory = (products, params) => {
    const type = params.get('type');
    return type && (type === 'نیم زیپ' || productTypes.includes(type) || products.some(p => categoriesOf(p).includes(type))) ? type : '';
  };
  function breadcrumbs(p) {
    if (isHalfZipCategory(p.productType) || (p.productType===sweatshirt && storefrontCategories(p).includes(halfZip))) {
      return [['خانه','/'],[sweatshirt,categoryPath(sweatshirt)],[halfZip,categoryPath(halfZip)],[p.title,'/products/'+encodeURIComponent(p.id)]];
    }
    return [['خانه','/'],...(categoriesOf(p).includes(p.productType) ? [[p.productType,categoryPath(p.productType)]] : []),[p.title,'/products/'+encodeURIComponent(p.id)]];
  }
  function breadcrumbData(p, origin) {
    return {
      '@context':'https://schema.org', '@type':'BreadcrumbList',
      itemListElement:breadcrumbs(p).map(([name, path], i) => ({
        '@type':'ListItem', position:i+1, name, item:origin+path
      }))
    };
  }
  const seasons = ['بهار','تابستان','پاییز','زمستان'];
  const uses = ['روزمره','ورزشی','مناسب کار','کوهنوردی'];
  const qualityGrades = [
    ['N','نو / آکبند','آکبند یا استفاده‌نشده'],
    ['A_PLUS','در حد نو','ظاهر بسیار نزدیک به نو؛ بدون نشانه‌های محسوس استفاده یا آسیب قابل توجه'],
    ['A','تمیز','وضعیت ظاهری خوب، با احتمال نشانه‌های بسیار جزئی استفاده'],
    ['B','استفاده‌شده، قابل قبول','آثار قابل مشاهده استفاده، مانند تغییرات جزئی در ظاهر یا بافت'],
    ['C','دارای ایراد','دارای ایراد مشخص، مانند لکه، ساییدگی یا آسیب پارچه']
  ];
  function conditionPrompt(p,v){
    if(!['B','C'].includes(v.itemGrade||p.qualityGrade) || p.condition || p.defect || v.itemCondition || v.itemDefect ||
      p.defectImages?.length || v.itemDefectImages?.length) return '';
    return 'جزئیات وضعیت این لباس ثبت نشده است. پیش از خرید، دربارهٔ وضعیت آن از پشتیبانی بپرسید.';
  }
  const conditionStatement='از وضعیت این محصول آگاه هستم و انتخابم را تأیید می‌کنم.';
  function conditionReview(product,variant,quantity){
    const grade=variant.itemGrade || product.qualityGrade;
    if(grade!=='B' && grade!=='C') return null;
    const unique=values=>[...new Set(values.filter(Boolean))];
    return {
      variantId:variant.id, quantity, grade,
      description:grade==='B'?'دارای آثار استفاده':'دارای ایراد مشخص',
      defects:unique([product.defect,variant.itemDefect]),
      photos:unique([...(product.defectImages||[]),...(variant.itemDefectImages||[])])
    };
  }
  const gradeLetter = g => g === 'A_PLUS' ? 'A+' : g || '';
  function priceNumber(value) {
    const s=String(value??'').replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[,٬\s]/g,'');
    return /^-?\d+$/.test(s) ? Number(s) : NaN;
  }
  const formatPriceInput = value => {const n=priceNumber(value);return Number.isSafeInteger(n)?n.toLocaleString('en-US'):String(value??'');};
  const needs = ['روزمره', 'ورزشی', 'پاییزه', 'مناسب سرما', 'مناسب کار'];
  function number(value) {
    const s = String(value ?? '').trim().replace(/[۰-۹]/g, c => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
      .replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/٫/g, '.');
    if (!s) return null;
    return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? Number(s) : NaN;
  }
  function range(min, max) {
    const lo = number(min), hi = number(max);
    return { min: lo, max: hi, valid: !Number.isNaN(lo) && !Number.isNaN(hi) && (lo === null || hi === null || lo <= hi) };
  }
  function within(value, bounds) {
    if (!bounds.valid) return false;
    if (bounds.min === null && bounds.max === null) return true;
    return typeof value === 'number' && Number.isFinite(value) && value > 0 &&
      (bounds.min === null || value >= bounds.min) && (bounds.max === null || value <= bounds.max);
  }
  function variants(product, filter) {
    const widthKey = filter.kind === 'pants' ? 'waistWidthCm' : 'chestWidthCm';
    const lengthKey = filter.kind === 'pants' ? 'totalLengthCm' : 'lengthCm';
    return (product.variants || []).filter(v => v.stock > 0 &&
      (!filter.grades?.length || filter.grades.includes(v.itemGrade || product.qualityGrade)) &&
      (!filter.size || v.size === filter.size) && within(v[widthKey], filter.width) && within(v[lengthKey], filter.length) && Object.entries(filter.extra||{}).every(([key,bounds])=>within(v[key],bounds)));
  }
  function queryFilter(params) {
    const exact=(key,tolerance)=>{const n=number(params.get(key));return n===null?null:Number.isNaN(n)?{min:NaN,max:NaN,valid:false}:{min:Math.max(0.1,n-tolerance),max:n+tolerance,valid:true};};
    const extra={};if(params.get('kind')==='pants')for(const [key,field] of [['rise','riseCm'],['thigh','thighWidthCm'],['hem','hemWidthCm']])extra[field]=exact(key,2)||range(null,null);
    const grades=qualityGrades.map(([g])=>g).filter(g=>params.getAll('grade').includes(g));
    return {grades,extra,kind:params.get('kind')==='pants'?'pants':'garment',size:params.get('size')||'',width:exact('width',2)||range(params.get('wmin'),params.get('wmax')),length:exact('length',3)||range(params.get('lmin'),params.get('lmax'))};
  }
  const normalize=s=>String(s||'').replace(/ي/g,'ی').replace(/ك/g,'ک').toLocaleLowerCase().trim();
  function filterProducts(products,params) {
    const f=queryFilter(params),q=normalize(params.get('q')),need=params.get('need'),type=params.get('type');
    const shown=products.filter(p=>p.isActive&&(!params.has('halfzip')||normalize([p.garmentDesign,p.title,...categoriesOf(p)].join(' ')).replace(/\s|‌/g,'').includes('نیمزیپ'))&&(!params.has('kind')||(f.kind==='pants'?p.productType==='شلوار':p.productType!=='شلوار'))&&(!need||((p.customerNeeds||[]).includes(need)||(p.uses||[]).includes(need)||(need==='پاییزه'&&(p.seasons||[]).includes('پاییز'))||(need==='مناسب سرما'&&(p.seasons||[]).includes('زمستان'))))&&(!type||storefrontCategories(p).includes(type))&&['season','use','fabric','design','hood'].every(key=>{const values=params.getAll(key);return !values.length||values.every(value=>key==='season'?(p.seasons||[]).includes(value):key==='use'?(p.uses||[]).includes(value):key==='fabric'?fabricsOf(p).includes(value):key==='hood'?String(p.hasHood)===value:p.garmentDesign===value);})&&normalize([p.title,p.brand,p.modelName].join(' ')).includes(q)&&variants(p,f).length);
    const sort=params.get('sort')||defaultSort(params);
    if(sort==='new') return shown.sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
    if(sort!=='price' && sort!=='fit') return shown;
    const scores=new Map(shown.map(p=>[p,Math.min(...variants(p,f).map(v=>{
      if(sort==='price')return p.basePrice+v.priceDelta;
      const pants=f.kind==='pants';
      const distance=(value,r)=>r.min!==null&&r.max!==null?Math.abs(value-(r.min+r.max)/2):0;
      return distance(pants?v.waistWidthCm:v.chestWidthCm,f.width)+distance(pants?v.totalLengthCm:v.lengthCm,f.length);
    }))]));
    return shown.sort((a,b)=>scores.get(a)-scores.get(b));
  }
  function defaultSort(params) {
    return ['width','length','wmin','wmax','lmin','lmax'].some(k=>params.has(k))?'fit':'showcase';
  }
  function displayKey(url, width) {
    const match = /^https:\/\/images\.motifdress\.com\/motif\/products\/([a-f0-9-]{36}|[a-f0-9]{64})\.(png|jpg|webp)$/.exec(url);
    if (!match || ![160,360,640,1200].includes(width)) return null;
    return 'motif/products/display/v2/'+match[1]+'.'+match[2]+'/'+width+'.webp';
  }
  function displaySources(url, kind) {
    if (!displayKey(url,160)) return null;
    const sets = {
      thumb:[[160],'64px'],
      card:[[360,640],'(max-width:700px) 48vw, (max-width:1100px) 32vw, 270px'],
      detail:[[640,1200],'(max-width:700px) 96vw, 550px'],
      hero:[[640,1200],'(max-width:1150px) 100vw, 1112px']
    };
    if (!Object.hasOwn(sets,kind)) return null;
    const [widths,sizes] = sets[kind];
    const srcset = widths.map(w=>'https://images.motifdress.com/'+displayKey(url,w)+' '+w+'w').join(', ');
    return {sizes,srcset};
  }
  // Static garment paths. Only validated numeric measurements enter the SVG.
  const outlines = {
    sweatshirt: `<g stroke="#424844" stroke-width="2" stroke-linejoin="round" fill="#fbfbfa">
      <path d="M-42 13Q0 22 42 13L119 44Q139 54 149 88L199 282L188 296L191 319L154 328L147 306L138 299L100 161L102 311L97 317V338H-97V317L-102 311L-100 161L-138 299L-147 306L-154 328L-191 319L-188 296L-199 282L-149 88Q-139 54 -119 44Z"/>
      <path d="M-42 13Q0 96 42 13M-32 15Q0 75 32 15M-97 317H97M-188 296L-147 306M188 296L147 306" fill="none"/>
      <path d="M-119 44Q-95 73 -100 161M119 44Q95 73 100 161M-97 310H97M-86 302L-93 276M86 302L93 276" stroke="#929692" stroke-width="1.3" fill="none"/>
      <path d="M-94 327H94M150 316L188 307M-150 316L-188 307" stroke="#b6bbb8" stroke-width="15" stroke-dasharray="1 5"/>
      <path d="M70 24H241M100 338H241" stroke="#adafaa" stroke-width="1" stroke-dasharray="3 4"/>
      <path d="M-100 175H100M-100 169V181M100 169V181M241 24V338M235 24H247M235 338H247"/>
    </g>`,
    jacket: `<g stroke="#444846" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" fill="none"><g><path fill="#f7f7f5" d="M0 11 Q-25 10 -42 16 L-49 52 Q-92 64 -113 83 Q-139 103 -151 154 Q-157 171 -155 180 Q-164 194 -168 233 Q-171 248 -169 255 Q-178 279 -178 312 L-173 319 L-174 332 L-133 338 L-130 323 Q-120 314 -120 291 L-110 241 Q-106 227 -108 218 L-100 176 Q-98 208 -101 222 Q-105 248 -102 263 Q-105 290 -100 315 L-96 328 Q-63 333 0 333"/>
<path fill="#e5e6e3" d="M-42 16 Q-25 25 0 25V49Q-25 42 -42 16"/>
<path d="M-42 16 Q-36 39 0 49M-49 52 Q-35 75 0 78 M-113 83Q-95 110 -100 176 M-173 319L-130 323 M-100 315Q-70 320 0 320"/>
<g stroke="#a4a6a3" stroke-width="1.05"><path d="M-107 98Q-65 114 -4 114 M-100 188 Q-60 194 -4 194 M-101 222Q-52 229 -4 229 M-102 263 Q-62 271 -4 271 M-140 124Q-126 136 -101 142 M-155 180Q-137 191 -104 194 M-169 255 Q-145 265 -113 264 M-169 303L-157 314 M-125 300L-135 317M-99 292L-92 311 M-47 49Q-22 67 -3 67" />
<path d="M-91 287L-59 231 L-52 235L-84 291Z" fill="white" stroke="#464948"/></g></g><g transform="scale(-1 1)"><path fill="#f7f7f5" d="M0 11 Q-25 10 -42 16 L-49 52 Q-92 64 -113 83 Q-139 103 -151 154 Q-157 171 -155 180 Q-164 194 -168 233 Q-171 248 -169 255 Q-178 279 -178 312 L-173 319 L-174 332 L-133 338 L-130 323 Q-120 314 -120 291 L-110 241 Q-106 227 -108 218 L-100 176 Q-98 208 -101 222 Q-105 248 -102 263 Q-105 290 -100 315 L-96 328 Q-63 333 0 333"/>
<path fill="#e5e6e3" d="M-42 16 Q-25 25 0 25V49Q-25 42 -42 16"/>
<path d="M-42 16 Q-36 39 0 49M-49 52 Q-35 75 0 78 M-113 83Q-95 110 -100 176 M-173 319L-130 323 M-100 315Q-70 320 0 320"/>
<g stroke="#a4a6a3" stroke-width="1.05"><path d="M-107 98Q-65 114 -4 114 M-100 188 Q-60 194 -4 194 M-101 222Q-52 229 -4 229 M-102 263 Q-62 271 -4 271 M-140 124Q-126 136 -101 142 M-155 180Q-137 191 -104 194 M-169 255 Q-145 265 -113 264 M-169 303L-157 314 M-125 300L-135 317M-99 292L-92 311 M-47 49Q-22 67 -3 67" />
<path d="M-91 287L-59 231 L-52 235L-84 291Z" fill="white" stroke="#464948"/></g></g>
<path fill="#fff" d="M-3 49H3V333H-3Z"/><path stroke-width="1" stroke-dasharray="1 2" d="M0 50V330"/>
<rect x="-4" y="49" width="8" height="8" rx="1" fill="#494c4a"/><path d="M0 56v14" stroke-width="3"/>
<path stroke="#b4b7b4" stroke-dasharray="2 4" stroke-width="1" d="M54 52H241 M105 332H241"/>
<g stroke="#364944" stroke-width="2.1"><path d="M-98 175H98M-98 170v10 M98 170v10 M241 52V332M236 52h10M236 332h10"/></g></g>`,
    halfzip: `<g stroke="#444846" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" fill="none"><g><path fill="#fbfbfa" d="M0 18 Q-27 18 -40 22 L-43 52 Q-68 63 -110 82 Q-132 95 -149 160 Q-170 236 -175 282 Q-178 303 -169 310 L-172 332 L-135 338 L-130 315 Q-123 310 -119 291 L-98 173 Q-95 206 -96 224 L-99 287 Q-100 302 -92 309 L-92 332 H0"/>
<path fill="#e1e3e0" d="M-40 22Q-18 28 0 27V43Q-24 41 -40 22"/>
<path d="M-40 22Q-31 40 0 43 M-43 52 Q-23 68 0 68 M-110 82 Q-95 112 -98 173 M-169 310L-130 315 M-92 309 Q-54 306 0 307"/>
<g stroke="#a4a6a3" stroke-width="1"><path d="M-114 85 Q-99 117 -102 169 M-93 302 Q-48 299 0 300 M-168 304L-131 310 M-170 284 L-156 307 M-126 289 L-138 310M-91 283L-82 300 M-43 47 Q-20 62 0 62"/>
<path d="M-88 311v19"/><path d="M-83 311v19"/><path d="M-78 311v19"/><path d="M-73 311v19"/><path d="M-68 311v19"/><path d="M-63 311v19"/><path d="M-58 311v19"/><path d="M-53 311v19"/><path d="M-48 311v19"/><path d="M-43 311v19"/><path d="M-38 311v19"/><path d="M-33 311v19"/><path d="M-28 311v19"/><path d="M-23 311v19"/><path d="M-18 311v19"/><path d="M-13 311v19"/><path d="M-8 311v19"/><path d="M-3 311v19"/>
<path d="M-166 313l-3 17"/><path d="M-161 313.7l-3 17"/><path d="M-156 314.4l-3 17"/><path d="M-151 315.1l-3 17"/><path d="M-146 315.8l-3 17"/><path d="M-141 316.5l-3 17"/><path d="M-136 317.2l-3 17"/></g></g><g transform="scale(-1 1)"><path fill="#fbfbfa" d="M0 18 Q-27 18 -40 22 L-43 52 Q-68 63 -110 82 Q-132 95 -149 160 Q-170 236 -175 282 Q-178 303 -169 310 L-172 332 L-135 338 L-130 315 Q-123 310 -119 291 L-98 173 Q-95 206 -96 224 L-99 287 Q-100 302 -92 309 L-92 332 H0"/>
<path fill="#e1e3e0" d="M-40 22Q-18 28 0 27V43Q-24 41 -40 22"/>
<path d="M-40 22Q-31 40 0 43 M-43 52 Q-23 68 0 68 M-110 82 Q-95 112 -98 173 M-169 310L-130 315 M-92 309 Q-54 306 0 307"/>
<g stroke="#a4a6a3" stroke-width="1"><path d="M-114 85 Q-99 117 -102 169 M-93 302 Q-48 299 0 300 M-168 304L-131 310 M-170 284 L-156 307 M-126 289 L-138 310M-91 283L-82 300 M-43 47 Q-20 62 0 62"/>
<path d="M-88 311v19"/><path d="M-83 311v19"/><path d="M-78 311v19"/><path d="M-73 311v19"/><path d="M-68 311v19"/><path d="M-63 311v19"/><path d="M-58 311v19"/><path d="M-53 311v19"/><path d="M-48 311v19"/><path d="M-43 311v19"/><path d="M-38 311v19"/><path d="M-33 311v19"/><path d="M-28 311v19"/><path d="M-23 311v19"/><path d="M-18 311v19"/><path d="M-13 311v19"/><path d="M-8 311v19"/><path d="M-3 311v19"/>
<path d="M-166 313l-3 17"/><path d="M-161 313.7l-3 17"/><path d="M-156 314.4l-3 17"/><path d="M-151 315.1l-3 17"/><path d="M-146 315.8l-3 17"/><path d="M-141 316.5l-3 17"/><path d="M-136 317.2l-3 17"/></g></g>
<path fill="#fff" d="M-3 43H3V139H-3Z"/><path stroke-width="1" stroke-dasharray="1 2" d="M0 50V137"/>
<rect x="-4" y="43" width="8" height="8" rx="1" fill="#494c4a"/><path d="M0 50v14" stroke-width="3"/>
<path stroke="#b4b7b4" stroke-dasharray="2 4" stroke-width="1" d="M54 52H241 M105 332H241"/>
<g stroke="#364944" stroke-width="2.1"><path d="M-98 175H98M-98 170v10 M98 170v10 M241 52V332M236 52h10M236 332h10"/></g></g>`
  };
  function fitKind(p) {
    const categories = [p.productType, ...categoriesOf(p)].map(normalize);
    if (categories.includes('شلوار')) return '';
    const words = normalize([p.garmentDesign, p.title, ...categories].join(' '));
    if (/نیم[\s‌-]*زیپ|(?:half|quarter)[ -]*zip/.test(words)) return 'halfzip';
    if (/^سو[یئ]ی?[‌ ]?شرت$/.test(normalize(p.productType)) || categories.includes('سویشرت') && !/کاپشن|بادگیر/.test(words)) return 'sweatshirt';
    return /کاپشن|بادگیر/.test(words) ? 'jacket' : '';
  }
  function fitDrawing(p,v) {
    const kind = fitKind(p);
    const {chestWidthCm: chest,lengthCm: length} = v;
    if (!kind || ![chest,length].every(n=>Number.isFinite(n) && n>0)) return '';
    return measureDiagram(kind,chest,length);
  }
  function measureDiagram(kind,chest,length) {
    const w=Number.isFinite(chest)?chest.toLocaleString('fa-IR'):'—', h=Number.isFinite(length)?length.toLocaleString('fa-IR'):'—';
    return `<svg xmlns="http://www.w3.org/2000/svg" class="fit-drawing" data-garment="${kind}"
      role="img" aria-label="عرض سینه ${w} سانتی‌متر، قد لباس ${h} سانتی‌متر" viewBox="0 0 270 176">
      <g transform="translate(107 7)">
        <g transform="scale(.47)">${outlines[kind]}</g>
        <rect x="-32" y="62" width="64" height="43" rx="4" fill="${kind==='jacket'?'#f7f7f5':'#fbfbfa'}"/>
        <rect x="101" y="66" width="24" height="48" fill="var(--paper,white)"/>
        <g text-anchor="middle" fill="#222622" font-size="12">
          <text x="0" y="81" font-size="17" font-weight="600">${w}</text>
          <text x="0" y="99">عرض سینه</text>
          <text x="113" y="87" font-size="17" font-weight="600" fill="currentColor">${h}</text>
          <text x="113" y="106" fill="currentColor">قد لباس</text>
        </g>
      </g>
    </svg>`;
  }
  function categoryIntro(type, products = []) {
    if (type === 'سویشرت') return 'در این دسته نیم‌زیپ‌ها را هم می‌بینید. برای انتخاب سویشرت، عرض سینه و قد آن را با سویشرت دلخواهتان مقایسه کنید. اگر زیر آن لباس دیگری می‌پوشید، به آزادی حرکت در سرشانه‌ها هم توجه کنید.';
    if (type === 'بادگیر') return 'برای پیاده‌روی یا ورزش، مدل‌ها را از نظر جنس پارچه، کلاه و آزادی حرکت مقایسه کنید. اگر بادگیر را روی دورس می‌پوشید، عرض سینهٔ آن را با بادگیری مقایسه کنید که روی دورس برایتان راحت است.';
    if (type === 'بادگیر سبک شمعی') return 'اگر برای سفر یا پیاده‌روی دنبال بادگیر کم‌حجم هستید، جنس رویه و نوع آستر را در مشخصات هر مدل بررسی کنید. شمعی بودن پارچه به‌تنهایی نشان نمی‌دهد که لباس ضدآب است.';
    if (type === 'کاپشن') {
      const guide = ['برای رفت‌وآمد روزانه، به قد کاپشن و راحتی آن روی پیراهن یا پلیور توجه کنید. برای محل کار، آزادی حرکت و دسترسی به جیب‌ها را هم در نظر بگیرید. عبارت «مناسب کار» به کاربرد لباس اشاره دارد و به معنی تأیید ایمنی آن نیست.'];
      // Only cite current, visible single-item examples with known measurements.
      for (const [code, brand, need, label] of [
        ['MOTIF-015', 'C&A', 'روزمره', 'نمونهٔ روزمره'],
        ['MOTIF-001', 'Housecode', 'مناسب کار', 'نمونهٔ مناسب محل کار']
      ]) {
        const p = products.find(item => item.productCode === code && item.brand === brand &&
          item.isActive && categoriesOf(item).includes(type) && item.customerNeeds?.includes(need));
        const live = p?.variants?.filter(v => v.stock > 0) || [];
        if (live.length !== 1) continue;
        const {chestWidthCm: width, lengthCm: length} = live[0];
        if (![width,length].every(x => Number.isFinite(x) && x > 0)) continue;
        guide.push(label + '، کاپشن ' + brand + ' با عرض سینهٔ ' + width.toLocaleString('fa-IR') +
          ' و قد ' + length.toLocaleString('fa-IR') + ' سانتی‌متر است.');
      }
      return guide.join(' ');
    }
    return type === 'نیم زیپ'
    ? 'برای انتخاب نیم‌زیپ، عرض سینه و قد را با لباسی که اندازه‌تان است مقایسه کنید. طول آستین از درز یقه اندازه‌گیری می‌شود.'
      : '';
  }

  // Preserve published picks first, then fill empty slots with the newest available items.
  function homePicks(products, ids = []) {
    const live = products.filter(p => p.isActive && p.variants.some(v => v.stock > 0));
    const byId = new Map(live.map(p => [p.id, p]));
    const newest = live.sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
    return [...new Set([...ids, ...newest.map(p => p.id)])].filter(id => byId.has(id)).slice(0,4).map(id => byId.get(id));
  }

  function productData(p, origin) {
    const url = origin + '/products/' + encodeURIComponent(p.id);
    const offers = p.variants.flatMap(v => {
      const toman = p.basePrice + v.priceDelta;
      if (!Number.isSafeInteger(toman) || toman <= 0 || !Number.isSafeInteger(toman * 10)) return [];
      return [{'@type':'Offer', url, priceCurrency:'IRR', price:toman * 10,
        availability:'https://schema.org/' + (v.stock > 0 ? 'InStock' : 'OutOfStock'),
        ...(v.sku ? {sku:v.sku} : {})}];
    });
    if (!offers.length) return null;
    const image = [...new Set([...(p.images || []), ...p.variants.flatMap(v => v.itemImages || [])])]
      .filter(src => { try { return new URL(src).protocol === 'https:'; } catch { return false; } });
    return {'@context':'https://schema.org', '@type':'Product', name:p.title, url, offers,
      ...(image.length ? {image} : {}), ...(p.productCode ? {sku:p.productCode} : {}),
      ...(p.description ? {description:p.description} : {})};
  }
  function discountRate(before,now){
    if(!Number.isSafeInteger(before)||!Number.isSafeInteger(now)||now<=0||before<=now)return 0;
    return Math.floor((before-now)*1000/before)/10;
  }
  function discountLabel(product,variants){
    const rates=variants.filter(v=>v.stock>0).map(v=>discountRate(v.beforeDiscount,product.basePrice+v.priceDelta));
    const max=Math.max(0,...rates);
    return max ? (rates.some(n=>n!==max)?'تا ':'')+max.toLocaleString('fa-IR')+'٪ تخفیف' : '';
  }
  function discountBadge(product,variants){
    const label=discountLabel(product,variants);
    if(!label)return null;
    const available=variants.filter(v=>v.stock>0);
    const rate=v=>discountRate(v.beforeDiscount,product.basePrice+v.priceDelta);
    const best=available.reduce((a,b)=>rate(b)>rate(a)?b:a);
    const mixed=available.some(v=>rate(v)!==rate(best));
    const value=String(rate(best));
    const style=best.discountStyle==='green'?'green':'red';
    return {label,text:(mixed?'UP TO\n':'')+value+'%',
      classes:'discount-badge badge-'+style+(mixed?' badge-mixed':'')+(value.length>2?' badge-decimal':'')};
  }
  return { storefrontCategories, relatedCategory, conditionPrompt, homeTitle, productTitle, productSummary, categorySummary, discountBadge, discountRate, discountLabel, conditionStatement, conditionReview, categoryIntro, homePicks, productData, fitDrawing, measureDiagram, fitKind, defaultSort, displayKey, displaySources, productTypes, fabrics, fabricBases, categoriesOf, fabricsOf, categoryPath, categoryTitle, collectionCategory, breadcrumbs, breadcrumbData, seasons, uses, qualityGrades, gradeLetter, priceNumber, formatPriceInput, needs, range, within, variants, queryFilter, filterProducts, number };
});
