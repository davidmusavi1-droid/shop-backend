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
  const fabricsOf = p => p.fabrics ?? [...new Set([p.mainFabric,...(p.complementaryFabrics||[])].filter(Boolean))];
  const categoryPath = type => type ? '/collection?type='+encodeURIComponent(type) : '/collection';
  const categoryTitle = type => type ? type+' | MOTIF' : 'انتخاب‌های MOTIF | جست‌وجوی اندازه';
  const collectionCategory = (products, params) => {
    const type = params.get('type');
    return type && (productTypes.includes(type) || products.some(p => categoriesOf(p).includes(type))) ? type : '';
  };
  function breadcrumbs(p) {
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
    const shown=products.filter(p=>p.isActive&&(!params.has('halfzip')||normalize([p.garmentDesign,p.title,...categoriesOf(p)].join(' ')).replace(/\s|‌/g,'').includes('نیمزیپ'))&&(!params.has('kind')||(f.kind==='pants'?p.productType==='شلوار':p.productType!=='شلوار'))&&(!need||((p.customerNeeds||[]).includes(need)||(p.uses||[]).includes(need)||(need==='پاییزه'&&(p.seasons||[]).includes('پاییز'))||(need==='مناسب سرما'&&(p.seasons||[]).includes('زمستان'))))&&(!type||categoriesOf(p).includes(type))&&['season','use','fabric','design','hood'].every(key=>{const values=params.getAll(key);return !values.length||values.every(value=>key==='season'?(p.seasons||[]).includes(value):key==='use'?(p.uses||[]).includes(value):key==='fabric'?fabricsOf(p).includes(value):key==='hood'?String(p.hasHood)===value:p.garmentDesign===value);})&&normalize([p.title,p.brand,p.modelName].join(' ')).includes(q)&&variants(p,f).length);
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
  return { defaultSort, displayKey, displaySources, productTypes, fabrics, fabricBases, categoriesOf, fabricsOf, categoryPath, categoryTitle, collectionCategory, breadcrumbs, breadcrumbData, seasons, uses, qualityGrades, gradeLetter, priceNumber, formatPriceInput, needs, range, within, variants, queryFilter, filterProducts, number };
});
