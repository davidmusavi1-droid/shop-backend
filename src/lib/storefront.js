const fs = require('node:fs');
const shippingIcon = require('./shipping-icon');
const support = require('./support-phone');
const supportContact = value => support.link(value) ? '<p>شماره پشتیبانی: '+support.link(value)+'</p>' : '';
const path = require('node:path');
const template = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');
const ORIGIN = 'https://motifdress.com';
const site=require('../../public/site-content');
const selection=require('../../public/selection-copy');
const catalog=require('../../public/catalog');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const categoryLinks = products => [...new Set(products.flatMap(catalog.storefrontCategories))]
  .map(name => `<a href="${escape(catalog.categoryPath(name))}">${escape(name.replace('نیم زیپ','نیم‌زیپ'))}</a>`).join(' · ');
const productPath = id => '/products/' + encodeURIComponent(id);
const inStock = p => p.isActive && p.variants.some(v => v.stock > 0);
const money = value => Number(value).toLocaleString('fa-IR') + ' تومان';
function responsive(src,kind) {
  const spec = catalog.displaySources(src,kind);
  if (!spec) return '';
  if (kind==='hero' && !require('./display-images').ready.has(src)) return ' data-original-only="1"';
  return ` sizes="${escape(spec.sizes)}" srcset="${escape(spec.srcset)}"`;
}
function mobileHero(src) {
  if (!src) return '';
  const info = catalog.displaySources(src,'hero');
  const available = info && require('./display-images').ready.has(src);
  return `<source media="(max-width:700px)" sizes="100vw" srcset="${escape(available?info.srcset:src)}">`;
}
function images(p) {
  return [...new Set([...(p.images || []), ...p.variants.flatMap(v => v.itemImages || [])])].filter(src => {
    try { return new URL(src).protocol === 'https:'; } catch { return false; }
  });
}
function page({title = catalog.homeTitle, summary = catalog.categorySummary(''), pathname = '/', body = '', structuredData = null, offerData = null, settings=site.defaults}) {
  return template.replace('<html lang="fa" dir="rtl">', () => `<html lang="fa" dir="rtl" data-font="${site.fontKey(settings.font,settings)}" style="${site.themeStyle(settings)}">`)
    .replace('</head>', () => `<style id="storeTypography">${site.typographyCSS(settings)}</style></head>`)
    .replace('<title>MOTIF | پوشاک برای هر روز</title>', () => `<title>${escape(title)}</title>`)
    .replace('<!--SEO_HEAD-->', () => `<meta name="description" content="${escape(summary)}"><link rel="canonical" href="${escape(ORIGIN + pathname)}"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(summary)}"><meta property="og:url" content="${escape(ORIGIN + pathname)}"><meta property="og:type" content="website">${structuredData ? `<script type="application/ld+json" id="productBreadcrumbData">${JSON.stringify(structuredData).replace(/</g,'\\u003c')}</script>` : ''}`)
    .replace('</head>', () => offerData ? `<script type="application/ld+json" id="productOfferData">${JSON.stringify(offerData).replace(/</g,'\\u003c')}</script></head>` : '</head>')
    .replace('<!--SITE_CONTENT-->', () => '<script type="application/json" id="publishedSiteContent">'+JSON.stringify(settings).replace(/</g,'\\u003c')+'</script>')
    .replaceAll('<!--SUPPORT_PHONE-->', () => support.link(settings.supportPhone))
    .replace('<!--SUPPORT_CONTACT-->', () => supportContact(settings.supportPhone))
    .replace('<!--SERVER_CONTENT-->', () => `<section id="serverContent">${body}</section>`)
    .replace('<div id="socials" class="socials" aria-label="شبکه‌های اجتماعی"></div>',()=>`<div id="socials" class="socials" aria-label="شبکه‌های اجتماعی">${socials(settings)}</div>`);
}
function socials(settings){return settings.socials.filter(s=>s.enabled).map(s=>`<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.label)}</a>`).join('');}
const measures = [['chestWidthCm','عرض زیربغل'],['lengthCm','قد لباس'],['waistCm','دور کمر'],['waistWidthCm','عرض کمر روی سطح صاف'],['riseCm','فاق'],['totalLengthCm','قد شلوار'],['thighWidthCm','عرض ران'],['hemWidthCm','عرض دمپا']];
function gradeGuide(grade){return `<p>گرید ${escape(catalog.gradeLetter(grade)||'ثبت نشده')}</p><details class="quality-guide"><summary>برای آشنایی با گریدهای کیفیت، راهنما را باز کنید.</summary><h3>راهنمای گرید کیفیت</h3>${catalog.qualityGrades.map(([g,title,text])=>`<h4>${escape(catalog.gradeLetter(g))} — ${escape(title)}</h4><p>${escape(text)}</p>`).join('')}</details>`;}
function conditionDetails(p,v){const urls=[...(p.defectImages||[]),...(v.itemDefectImages||[])].filter(src=>{try{return new URL(src).protocol==='https:';}catch{return false;}});return `<section class="condition-details"><h3>جزئیات وضعیت محصول</h3>${[...new Set([p.condition,v.itemCondition,p.defect,v.itemDefect,catalog.conditionPrompt(p,v)].filter(Boolean))].map(t=>`<p class="copy">${escape(t)}</p>`).join('')}<div class="defect-gallery">${urls.map(src=>`<a href="${escape(src)}" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="${escape(src)}" alt="جزئیات ایراد ${escape(p.title)}"></a>`).join('')}</div></section>`;}
function attributes(p){return [['دسته‌بندی اصلی',catalog.storefrontCategories(p).join('، ')],['جنس پارچه',catalog.fabricsOf(p).join('، ')],['مدل و طراحی',p.garmentDesign],['کلاه',p.hasHood==null?'نامشخص':p.hasHood?'دارد':'ندارد'],['فصل',(p.seasons||[]).join('، ')],['کاربرد',(p.uses||[]).join('، ')],['فناوری مستند',p.technologyVerified?p.fabricTechnology:null],['توضیح جنس',p.fabricNote]].filter(([,v])=>v).map(([k,v])=>`<p>${escape(k)}: ${escape(v)}</p>`).join('');}
function renderProduct(p, settings=site.defaults) {
  p=selection.product(p);
  const rows = p.variants.map(v => {
    const drawing = catalog.fitDrawing(p,v);
    const sizes = measures.filter(([key]) => Number.isFinite(v[key]) && v[key] > 0)
      .map(([key,label]) => `${label}: ${v[key].toLocaleString('fa-IR')} سانتی‌متر`).join('؛ ');
    return `<li><strong>${escape(v.size)} · ${escape(v.color)}</strong>${drawing ? `<div class="item-fit">اندازه‌های لباس (سانتی‌متر)${drawing}${p.productType==='شلوار'?'':'<a href="/size-guide">راهنمای اندازه‌گیری</a>'}</div>` : `<p>${escape(sizes || 'اندازه ثبت نشده')}</p>`}<p class="catalog-price">${escape(money(p.basePrice + v.priceDelta))} · ${v.stock > 0 ? 'موجود' : 'ناموجود'}</p>${gradeGuide(v.itemGrade || p.qualityGrade)}${conditionDetails(p,v)}</li>`;
  }).join('');
  const identity = [['identityOrigin','خاستگاه'],['identityHistory','تاریخچه'],['identityPurpose','هدف طراحی'],['identityUseCases','کاربردها'],['identityDesign','طراحی'],['identityTechnical','ویژگی‌های فنی'],['identitySources','منابع']]
    .filter(([key]) => p[key]).map(([key,label]) => `<h2>${label}</h2><p class="copy">${escape(p[key])}</p>`).join('');
  const pictures = images(p).map((src,i) => `<div class="photo">${i?'':discountBadge(p,p.variants.filter(v=>v.stock>0).slice(0,1))}<img loading="${i?'lazy':'eager'}" ${i?'':'fetchpriority="high"'}${responsive(src,i?'thumb':'detail')} src="${escape(src)}" alt="${escape(selection.alt(p,src,i))}"></div>`).join('');
  const trail = catalog.breadcrumbs(p);
  const breadcrumb = `<nav class="breadcrumb" aria-label="مسیر صفحه">${trail.map(([name, href], i) =>
    i === trail.length - 1 ? `<span aria-current="page">${escape(name)}</span>` : `<a href="${escape(href)}">${escape(name.replace('نیم زیپ','نیم‌زیپ'))}</a>`).join(' / ')}</nav>`;
  return page({title:catalog.productTitle(p),summary:catalog.productSummary(p),pathname:productPath(p.id),settings,
    structuredData: catalog.breadcrumbData(p, ORIGIN), offerData: catalog.productData(p, ORIGIN),
    body:`${breadcrumb}<a class="back" href="/collection">مشاهدهٔ همهٔ محصولات</a><div class="detail"><div>${pictures}</div><div><p dir="ltr">${escape([p.brand,'MOTIF SELECTION'].filter(Boolean).join(' / '))}</p><h1>${escape(p.title)}</h1>${inStock(p) ? '' : '<p class="price">ناموجود</p>'}<h2>اندازه و وضعیت آیتم‌ها</h2><ul>${rows}</ul><details><summary>جنس و جزئیات محصول</summary><p class="copy">${escape(p.description || '')}</p>${attributes(p)}</details>${identity}<p>برای انتخاب آیتم و سبد، جاوااسکریپت را فعال کنید.</p></div></div>`});
}
function discountBadge(p,variants=p.variants){
  const badge=catalog.discountBadge(p,variants);
  return badge? `<b class="${badge.classes}" aria-label="${escape(badge.label)}">${escape(badge.text)}</b>`:'';
}
function cards(products, prioritize=true){return products.map(selection.product).map((p,i)=>`<a class="card" href="${escape(productPath(p.id))}"><div class="photo">${images(p)[0]?discountBadge(p):''}${images(p)[0]?`<img loading="${prioritize&&i<4?'eager':'lazy'}" fetchpriority="${prioritize&&i<4?'high':'low'}"${responsive(images(p)[0],'card')} src="${escape(images(p)[0])}" alt="">`:''}</div><h3>${escape(p.title)}</h3>${(p.variants.find(v=>v.stock>0)?.itemGrade||p.qualityGrade)?`<span>گرید ${escape(catalog.gradeLetter(p.variants.find(v=>v.stock>0)?.itemGrade||p.qualityGrade))}</span>`:''}<p>${escape(money(Math.min(...p.variants.filter(v=>v.stock>0).map(v=>p.basePrice+v.priceDelta))))}</p></a>`).join('');}
function renderHome(products,settings=site.defaults) {
  const list=products.filter(inStock),selected=catalog.homePicks(list,settings.featuredIds);
  const s=settings.slides.find(s=>s.enabled)||{title:settings.text.heroTitle,subtitle:settings.text.heroSubtitle,button:settings.text.heroButton,image:list[0]?images(list[0])[0]:'',target:{kind:'need',value:'پاییزه'}};
  return page({settings,body:`<section class="hero"><div class="slide">${s.image?`<picture>${mobileHero(s.mobileImage)}<img fetchpriority="high"${responsive(s.image,'hero')} src="${escape(s.image)}" alt="${escape(s.alt||'انتخاب‌های MOTIF')}"></picture>`:''}<div class="hero-copy">${s.title ? `<div class="slide-title">${escape(s.title)}</div>` : ''}<p>${escape(s.subtitle)}</p><a class="primary" href="${escape(site.targetHref(s.target))}">${escape(s.button)}</a></div></div></section><section class="section quick-measure"><h1 class="warm measure-heading">${escape(settings.text.measureTitle || "انتخاب لباس بر اساس اندازه")}</h1><form action="/collection"><div class="two-fields"><label>عرض سینهٔ لباس (سانتی‌متر)<input name="width" required inputmode="decimal"></label><label>قد لباس (سانتی‌متر)<input name="length" inputmode="decimal"></label></div><button class="primary">${escape(settings.text.measureButton)}</button></form></section><section class="section"><h2 class="featured-heading" dir="auto">${escape(settings.text.featuredTitle)}</h2><div class="category-covers">${(settings.covers||site.defaults.covers).map(c=>{const [first]=site.coverImages(c);return `<a class="category-cover" href="${escape(site.targetHref(c.target))}">${first?`<img loading="lazy"${responsive(first.image,'card')} src="${escape(first.image)}" alt="${escape(first.alt)}">`:""}<h3>${escape(selection.label(c))}</h3></a>`;}).join('')}</div><div class="grid">${cards(selected,false)}</div><nav class="breadcrumb" aria-label="دسته‌بندی اصلی">${categoryLinks(list)}</nav></section><section class="need-block"><h2>${escape(settings.text.categoriesTitle)}</h2><div class="category-grid">${settings.categories.map(c=>`<a href="${escape(site.targetHref(c.target))}">${escape(selection.label(c))}</a>`).join('')}</div></section><section class="about"><h2>${escape(settings.text.aboutTitle)}</h2><p>${escape(settings.text.aboutBody)}</p></section>`});
}
function faqHtml(type) {
  const questions=selection.faq(type);
  if(!questions.length) return '';
  const items=questions.map(([q,a])=>`<details><summary>${escape(q)}</summary><p class="copy">${escape(a)}</p></details>`).join('');
  return `<section class="buying-questions"><h2>پرسش‌های خرید ${escape(type.replace('نیم زیپ','نیم‌زیپ'))}</h2>${items}</section>`;
}
function renderCollection(products,params=new URLSearchParams(),settings=site.defaults) {
  const type = catalog.collectionCategory(products, params);
  const list = catalog.filterProducts(products,params).map(p=>({...p,variants:catalog.variants(p,catalog.queryFilter(params))}));
  const intro = catalog.categoryIntro(type,list);
  const related = catalog.relatedCategory(type);
  const relatedLink = related ? `<a href="${escape(catalog.categoryPath(related[0]))}">${escape(related[1])}</a>` : '';
  const title = type || 'انتخاب‌های MOTIF';
  return page({settings,title:catalog.categoryTitle(type),pathname:catalog.categoryPath(type),
    summary:catalog.categorySummary(type),
    body:`<section class="section"><h1>${escape(title)}</h1>${intro || relatedLink ? `<p>${escape(intro)} ${relatedLink}</p>` : ''}<nav class="breadcrumb" aria-label="دسته‌بندی اصلی">${categoryLinks(products)}</nav><h2 class="result-count">${list.length.toLocaleString('fa-IR')} محصول</h2><div class="grid">${cards(list)}</div>${list.length?'':'<p>محصولی با این انتخاب پیدا نشد.</p>'}${faqHtml(type)}</section>`});
}
function renderUtility(kind,settings=site.defaults){return page({settings,pathname:'/'+kind,title:({contact:'ارتباط با MOTIF',cart:'سبد انتخاب‌ها',account:'حساب من و سفارش‌ها',tracking:'پیگیری سفارش'})[kind]+' | MOTIF',body:kind==='contact'?`<h1>ارتباط با MOTIF</h1>${supportContact(settings.supportPhone)}<div class="socials">${socials(settings)||(support.link(settings.supportPhone)?'':'راه‌های ارتباطی هنوز ثبت نشده‌اند.')}</div>`:'<h1>سبد انتخاب‌ها</h1><p>برای نمایش سبد انتخاب‌ها، جاوااسکریپت را فعال کنید. پرداخت آنلاین هنوز فعال نشده است.</p>'});}
function sitemap(products) {
  const stocked = products.filter(inStock);
  const categories = [...new Set(stocked.flatMap(catalog.storefrontCategories))];
  const urls = ['/', '/collection', '/size-guide', ...categories.map(catalog.categoryPath), ...stocked.map(p => productPath(p.id))];
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>`<url><loc>${escape(ORIGIN+url)}</loc></url>`).join('')+'</urlset>';
}
function errorPage(message) {
  return '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+escape(message)+' | MOTIF</title><h1>'+escape(message)+'</h1><a href="/">بازگشت به فروشگاه</a></html>';
}
function renderGuide(kind,settings,policy,trackingReady,courierCutoff){
 const g=require('./customer-guides').sections(kind,policy,trackingReady,courierCutoff,settings.supportPhone);
 const paragraphs=values=>values.map(p=>`<p class="guide-copy">${escape(p)}</p>`).join('');
 const body=g.groups?`<p class="guide-introduction">${escape(g.introduction)}</p>`+g.groups.map(group=>
  `<section class="shipping-guide-section"><h2>${shippingIcon(group.icon)}${escape(group.title)}</h2>${paragraphs(group.paragraphs)}${group.times?`<h3>${shippingIcon('clock')}زمان تقریبی تحویل</h3><ul>${group.times.map(time=>`<li>${escape(time)}</li>`).join('')}</ul>`:''}</section>`
 ).join(''):paragraphs(g.paragraphs);
 return page({settings,pathname:'/'+kind,title:({'payment-guide':'راهنمای پرداخت آنلاین و کارت‌به‌کارت | موتیف','tracking-guide':'راهنمای پیگیری سفارش و کد رهگیری مرسوله | موتیف'})[kind] || g.title+' | MOTIF',body:`<article class="customer-guide"><h1>${shippingIcon(kind==='shipping-guide'?'package':kind==='tracking-guide'?'package-search':'wallet')}${escape(g.title)}</h1>${body}<a href="/tracking">${shippingIcon('package-search')}پیگیری سفارش</a> · <a href="/contact">ارتباط با فروشگاه</a></article>`});
}
module.exports = { renderGuide, ORIGIN, productPath, inStock, renderProduct, renderHome, renderCollection, renderUtility, sitemap, errorPage };
