'use strict';
const selection=globalThis.MotifSelection || {
 product:p=>p, alt:p=>p.title, label:c=>c.label, faq:()=>[]
};
function renderQuestions(type) {
 const root=$('buyingQuestions');
 if(!root || root.dataset.category===type)return;
 root.dataset.category=type;
 root.replaceChildren();
 const questions=selection.faq(type);
 root.hidden=!questions.length;
 if(!questions.length)return;
 root.append(el('h2','پرسش‌های خرید '+type.replace('نیم زیپ','نیم‌زیپ')));
 for(const [question,answer] of questions){
   const item=el('details');
   item.append(el('summary',question),el('p',answer,'copy'));
   root.append(item);
 }
}
let recoveredPilotOrder = null;
let paymentRequestOrder = null, onlinePaymentVersion = 0;
const $=id=>document.getElementById(id), el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const money=n=>Number(n).toLocaleString('fa-IR')+' تومان', fa=n=>Number(n).toLocaleString('fa-IR');
const available=p=>(p.variants||[]).filter(v=>v.stock>0);
const safeImages=values=>[...new Set((values||[]).filter(v=>{try{return new URL(v).protocol==='https:';}catch{return false;}}))];
function initialContent(){const seed=$('publishedSiteContent');if(seed){try{return MotifSite.validate(JSON.parse(seed.textContent));}catch{}}return structuredClone(MotifSite.defaults);}
let products=[],content=initialContent(),requestId=0,loaded=false,query=new URLSearchParams(location.search),returnUrl='/collection',slideIndex=0,heroSnapshot='';
let cart=[];try { const saved=JSON.parse(localStorage.getItem('motif-cart')||'[]');if(Array.isArray(saved))cart=saved.filter(x=>x&&typeof x.productId==='string'&&typeof x.variantId==='string'&&Number.isInteger(x.quantity)&&x.quantity>0).slice(0,100); } catch {}
function saveCart(){try{localStorage.setItem('motif-cart',JSON.stringify(cart));}catch{}const count=cart.reduce((sum,x)=>sum+x.quantity,0);$('cartCount').textContent=count?fa(count):'';$('cartCount').hidden=!count;document.querySelector('a[href="/cart"]').setAttribute('aria-label','سبد خرید'+(count?'، '+fa(count)+' کالا':''));}
const currentFilter=()=>MotifCatalog.queryFilter(query),matching=p=>MotifCatalog.variants(p,currentFilter());
// Render a one-pixel backdrop directly from the decoded photo. No pixel
// readback is required, including for photos hosted on the image CDN.
function matchPhotoBackground(img) {
  const frame = img.parentElement;
  if (!frame || !img.naturalWidth || !img.naturalHeight) return;
  const pixel = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    return ctx;
  };
  const low = pixel(), high = pixel();
  if (!low || !high) return;
  const corner = (ctx, x, y, mode) => {
    ctx.globalCompositeOperation = mode;
    ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
  };
  // Channel median of three corners rejects a single outlier (e.g. a sleeve).
  for (const ctx of [low, high]) {
    corner(ctx, 0, 0, 'copy');
    corner(ctx, img.naturalWidth - 1, 0, ctx === low ? 'darken' : 'lighten');
  }
  corner(high, 0, img.naturalHeight - 1, 'darken');
  low.globalCompositeOperation = 'lighten';
  low.drawImage(high.canvas, 0, 0);
  low.canvas.className = 'photo-backdrop';
  low.canvas.setAttribute('aria-hidden', 'true');
  frame.querySelector('.photo-backdrop')?.remove();
  frame.insertBefore(low.canvas, img);
}
// Keep the original URL as the no-srcset and delivery failure fallback.
const preparingPhotos = new Set(Array.from(document.querySelectorAll('img[data-original-only]'), i=>i.src));
const delayedPhotos = new WeakMap();
const nearViewport = typeof IntersectionObserver === 'undefined' ? null :
  new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      nearViewport.unobserve(entry.target);
      delayedPhotos.get(entry.target)?.();
      delayedPhotos.delete(entry.target);
    }
  }, {rootMargin:'280px 0px'});

let preferShopUntil = 0;
function productPhoto(img,url,spec) {
  const direct = spec.srcset;
  const shop = direct.replaceAll('https://images.motifdress.com/motif/products/display/v2/','/media/products/');
  const routes = Date.now()<preferShopUntil ? [shop,direct,shop] : [direct,shop,shop];
  const loaded = img.onload, failed = img.onerror;
  let timer, attempt = 0;
  img.dataset.fullPhoto = url;
  img.sizes = spec.sizes;
  if (nearViewport) img.loading = 'eager'; // Cards start only inside the viewport observer.
  function request() {
    let source = routes[attempt++];
    if (attempt===3) source = source.replaceAll('.webp ','.webp?retry=1 ');
    function retry() {
      clearTimeout(timer);
      img.onerror = null;
      if (!img.isConnected) return;
      if (source===direct) preferShopUntil = Date.now()+60000;
      if (attempt===routes.length) return failed?.call(img);
      if (attempt===2) request();
      else timer = setTimeout(()=>{ if(img.isConnected) request(); },650);
    }
    img.onload = function() {
      clearTimeout(timer);
      img.onerror = null;
      loaded?.call(img);
    };
    img.onerror = retry;
    img.srcset = source;
    img.src = source.split(' ')[0];
    if (attempt===1) timer = setTimeout(retry,source===direct?2800:8000);
    else if (attempt===2 && source===direct) timer = setTimeout(retry,3500);
  }
  request();
}

function deliverPhoto(img,url,kind,priority='auto') {
  const start = () => {
    const spec = !preparingPhotos.has(url) && MotifCatalog.displaySources?.(url,kind);
    img.fetchPriority = priority;
    img.loading = priority==='high' ? 'eager' : 'lazy';
    img.decoding = 'async';
    if (spec && kind!=='hero') return productPhoto(img,url,spec);
    if (spec) {
      const failed = img.onerror;
      img.onerror = () => {
        img.onerror = failed;
        preparingPhotos.add(url);
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
        img.src = url;
      };
      img.sizes = spec.sizes;
      img.srcset = spec.srcset;
    }
    img.src = url;
  };
  if (nearViewport && priority!=='high' && kind==='card') {
    delayedPhotos.set(img,start);
    nearViewport.observe(img);
  } else start();
}

function picture(url,title,kind='card',priority='auto'){
  const box=el('div',null,'photo');
  if(!url){box.append(el('span','تصویر ثبت نشده'));return box;}
  const img=el('img');
  img.onload=()=>matchPhotoBackground(img);
  img.alt=title;
  img.onerror=()=>box.replaceChildren(el('span','تصویر در دسترس نیست'));
  box.append(img);
  deliverPhoto(img,url,kind,priority);
  return box;
}
function navigate(url){history.pushState(null,'',url);route();window.scrollTo(0,0);}
function setParam(key,value,remove=[]){remove.forEach(k=>query.delete(k));value?query.set(key,value):query.delete(key);history.replaceState(null,'','/collection'+(query.size?'?'+query:''));renderCatalog();metadata();}
function options(id,values){const select=$(id);select.replaceChildren(select.options[0]);for(const v of [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fa',{numeric:true}))){const o=el('option',v);o.value=v;select.append(o);}}
function discountedPhoto(photo,product,variants){
 const badge=MotifCatalog.discountBadge(product,variants);
 if(badge && photo.querySelector('img')){
   const mark=el('b',badge.text,badge.classes);
   mark.setAttribute('aria-label',badge.label);
   photo.append(mark);
 }
 return photo;
}
function productCard(p,variants,featured=false,priority="auto"){const prices=variants.map(v=>p.basePrice+v.priceDelta),v=variants[0];const a=el('a',null,'card');a.href='/products/'+encodeURIComponent(p.id)+(variants.length < available(p).length ? '#variant='+encodeURIComponent(v.id) : '');a.append(discountedPhoto(picture(safeImages([...(p.images||[]),...variants.flatMap(v=>v.itemImages||[])])[0],'','card',priority),p,variants));if(p.brand)a.append(el('span',p.brand,'tag'));a.append(el('h3',p.title));const grades=[...new Set(variants.map(x=>x.itemGrade||p.qualityGrade).filter(Boolean))];if(grades.length){
 const label=el('span','گرید ','tag');
 grades.forEach((g,i)=>{if(i)label.append('، ');const code=el('bdi',MotifCatalog.gradeLetter(g));code.dir='ltr';label.append(code);});
 a.append(label);
}if(!featured)a.append(el('p',(new Set(prices).size>1?'از ':'')+money(Math.min(...prices)),'price'),el('p','سایزهای منطبق و موجود: '+[...new Set(variants.map(v=>v.size))].join(' · '),'sizes'));return a;}
function socialLinks(root){root.replaceChildren();for(const s of content.socials.filter(s=>s.enabled)){const a=el('a');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';if(s.platform!=='other'){const img=el('img');img.src='/icons/'+s.platform+'.svg';img.alt='';img.width=20;img.height=20;a.append(img);}a.append(el('span',s.label));root.append(a);}}
const coverMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
let coverSnapshot,coverTimer;
function renderCovers(){
 const featured=$('featured');
 const covers=content.covers||MotifSite.defaults.covers;
 const snapshot=JSON.stringify(covers);
 if(snapshot===coverSnapshot)return;
 coverSnapshot=snapshot;
 clearInterval(coverTimer);
 const carousels=[];
 featured.classList.add('category-covers');
 featured.replaceChildren(...covers.map(cover=>{
   const card=el('a',null,'category-cover');
   card.href=MotifSite.targetHref(cover.target);
   const photos=MotifSite.coverImages(cover).map(({image,alt},index)=>{
     const img=el('img',null,'category-cover-photo');
     img.alt=index===0?alt:'';deliverPhoto(img,image,'card',index===0?'auto':'low');
     img.dataset.active=String(index===0);
     img.setAttribute('aria-hidden',String(index!==0));
     return img;
   });
   if(photos.length>1)carousels.push({card,photos,index:0});
   card.append(...photos,el('h3',selection.label(cover)));
   return card;
 }));
 if(carousels.length)coverTimer=setInterval(()=>{
   if(coverMotion.matches||document.hidden||$('homepage').hidden)return;
   for(const carousel of carousels){
     const {card,photos,index}=carousel;
     if(card.matches(':hover, :focus-within')||!card.getBoundingClientRect().width)continue;
     for(let step=1;step<photos.length;step++){
       const next=(index+step)%photos.length;
       if(!photos[next].complete||!photos[next].naturalWidth)continue;
       photos[index].dataset.active='false';photos[index].setAttribute('aria-hidden','true');
       photos[next].dataset.active='true';photos[next].setAttribute('aria-hidden','false');
       carousel.index=next;
       break;
     }
   }
 },MotifSite.coverIntervalMs);
}
function renderContent(){
 document.documentElement.dataset.font=MotifSite.fontKey(content.font,content);
 let typography=$('storeTypography');
 if(!typography){typography=el('style');typography.id='storeTypography';document.head.append(typography);}
 typography.textContent=MotifSite.typographyCSS(content);
 const theme=MotifSite.themeVariables(content);for(const [key,value] of Object.entries(theme))document.documentElement.style.setProperty('--'+key,value);document.documentElement.style.setProperty('--on-accent',MotifSite.onColor(theme.accent));
 document.querySelectorAll('[data-copy]').forEach(n=>n.textContent=content.text[n.dataset.copy] || (n.dataset.copy==='measureTitle'?'انتخاب لباس بر اساس اندازه':''));
 document.querySelectorAll('.logo').forEach(n=>{n.replaceChildren();if(content.logo){const img=el('img');img.alt='MOTIF';img.src=content.logo;n.append(img);}else n.append(document.createTextNode('MOTIF'),el('span','.'));});
 $('homeCategories').replaceChildren();for(const c of content.categories){const a=el('a',selection.label(c));a.href=MotifSite.targetHref(c.target);$('homeCategories').append(a);}
 socialLinks($('socials'));socialLinks($('contactSocials'));$('contactEmpty').hidden=content.socials.some(s=>s.enabled)||!!$('contact').querySelector('a[href^="tel:"]');
 if(location.pathname==='/')renderCovers();
 $('homePicks').replaceChildren(...MotifCatalog.homePicks(products,content.featuredIds)
   .map(p=>productCard(p,available(p),false,'low')));
 $('featuredStatus').textContent='';
 if(location.pathname==='/')renderHero();
}
function renderHero(){
 let slides=content.slides.filter(s=>s.enabled);
 if(!slides.length){const image=safeImages(products.flatMap(p=>[...(p.images||[]),...p.variants.flatMap(v=>v.itemImages||[])]))[0];slides=[{image,mobileX:50,mobileY:50,desktopX:50,desktopY:50,title:content.text.heroTitle,subtitle:content.text.heroSubtitle,button:content.text.heroButton,target:{kind:'need',value:'پاییزه'},alt:'انتخاب‌های MOTIF'}];}
 const snapshot=JSON.stringify(slides);if(snapshot===heroSnapshot&&$('hero').children.length)return;heroSnapshot=snapshot;
 slideIndex=Math.min(slideIndex,slides.length-1);$('hero').replaceChildren();
 const panels=slides.map((s,i)=>{const panel=el('div',null,'slide');panel.hidden=i!==slideIndex;for(const key of ['mobileX','mobileY','desktopX','desktopY'])panel.style.setProperty('--'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),s[key]+'%');
 if(s.image){const pic=el('picture');if(s.mobileImage){const source=el('source');source.media='(max-width:700px)';source.srcset=MotifCatalog.displaySources?.(s.mobileImage,'hero')?.srcset||s.mobileImage;source.sizes='100vw';pic.append(source);}const img=el('img');img.alt=s.alt;if(s.mobileImage)img.addEventListener('error',()=>{pic.querySelector('source').srcset=s.mobileImage;},{once:true});pic.append(img);deliverPhoto(img,s.image,'hero',i===0?'high':'low');panel.append(pic);}
 const copy=el('div',null,'hero-copy');if(s.title)copy.append(el('div',s.title,'slide-title'));if(s.subtitle)copy.append(el('p',s.subtitle));if(s.button){const link=el('a',s.button,'primary');link.href=MotifSite.targetHref(s.target);copy.append(link);}if(copy.childNodes.length)panel.append(copy);$('hero').append(panel);return panel;});
 if(slides.length>1){const controls=el('div',null,'slide-controls');slides.forEach((s,i)=>{const b=el('button');b.type='button';b.setAttribute('aria-label','اسلاید '+fa(i+1)+': '+s.title);b.setAttribute('aria-pressed',String(i===slideIndex));b.onclick=()=>{slideIndex=i;panels.forEach((p,j)=>p.hidden=j!==i);controls.querySelectorAll('button').forEach((x,j)=>x.setAttribute('aria-pressed',String(j===i)));};controls.append(b);});$('hero').append(controls);}
}
const descriptions={'روزمره':'برای رفت‌وآمد و استفادهٔ هر روز','ورزشی':'برای ورزش و فعالیت','پاییزه':'برای هوای خنک و سرمای ملایم','مناسب سرما':'برای زمانی که گرمای بیشتری لازم داری','مناسب کار':'برای استفاده در محیط کار؛ کاربرد و ویژگی‌های هر لباس را در مشخصات بخوان.'};
function renderNeeds(){const selected=query.get('need')||'';$('needs').replaceChildren();for(const name of ['',...MotifCatalog.needs]){const b=el('button',name||'همه');b.type='button';b.setAttribute('aria-pressed',String(name===selected));b.onclick=()=>{setParam('need',name);renderNeeds();};$('needs').append(b);}$('needDescription').textContent=descriptions[selected]||'';}
function renderTypes(){for(const [id,values]of [['fabric',products.flatMap(MotifCatalog.fabricsOf)],['design',products.map(p=>p.garmentDesign)],['season',MotifCatalog.seasons],['use',MotifCatalog.uses]])options(id,values);options('productType',[...MotifCatalog.productTypes,...products.flatMap(MotifCatalog.categoriesOf)]);options('size',products.flatMap(p=>available(p).map(v=>v.size)));quickSizes();$('types').replaceChildren();const all=el('a','همهٔ کالاها');all.href='/collection';$('types').append(all);for(const type of [...new Set(products.flatMap(MotifCatalog.categoriesOf))]){const a=el('a',type.replace('نیم زیپ','نیم‌زیپ'));a.href=MotifCatalog.categoryPath(type);$('types').append(a);}}
function quickSizes(){const old=$('quickSize').value,pants=$('quickKind').value==='pants';options('quickSize',products.filter(p=>pants?p.productType==='شلوار':p.productType!=='شلوار').flatMap(p=>available(p).map(v=>v.size)));if([...$('quickSize').options].some(o=>o.value===old))$('quickSize').value=old;}
const help=pants=>pants?'شلوار را با دکمهٔ بسته و بدون کشش روی سطح صاف پهن کن. فاصلهٔ مستقیم دو سر کمر را اندازه بگیر؛ این عدد دور کمر نیست. قد را از بالای کمر تا دمپا بگیر.':'یک لباس مناسب خودت را صاف پهن کن؛ فاصلهٔ زیر بغل تا زیر بغل و قد از سرشانه تا پایین را اندازه بگیر. این‌ها اندازهٔ لباس‌اند، نه دور بدن.';
function measurementLabels(){const pants=$('measureKind').value==='pants';$('widthLabel').textContent=(pants?'عرض کمر روی سطح صاف':'عرض زیربغل تا زیربغل')+' (سانتی‌متر)';$('lengthLabel').textContent=(pants?'قد شلوار':'قد لباس')+' (سانتی‌متر)';$('measureHelp').textContent=help(pants);const quick=$('quickKind').value==='pants';$('quickWidthLabel').textContent=(quick?'عرض کمر روی سطح صاف':'عرض سینهٔ لباس')+' (سانتی‌متر)';$('quickLengthLabel').textContent=(quick?'قد شلوار':'قد لباس')+' (سانتی‌متر، اختیاری)';$('quickHelp').textContent=help(quick);$('quickExtra').hidden=!quick;}
function syncGrades(){
 const selected=currentFilter().grades;
 for(const b of $('gradeFilter').querySelectorAll('button')){
   b.setAttribute('aria-pressed',String(b.value?selected.includes(b.value):!selected.length));
 }
}
$('gradeFilter').append(el('span','درجه کیفیت'));
for(const [grade,title] of [['','همه'],...MotifCatalog.qualityGrades]){
 const b=el('button',grade?MotifCatalog.gradeLetter(grade):title);
 b.type='button'; b.value=grade; b.title=title; b.dir=grade?'ltr':'rtl';
 b.onclick=()=>{
   const selected=new Set(currentFilter().grades);
   if(!grade)selected.clear();
   else if(selected.has(grade))selected.delete(grade);
   else selected.add(grade);
   query.delete('grade');
   for(const g of selected)query.append('grade',g);
   history.replaceState(null,'','/collection'+(query.size?'?'+query:''));
   syncGrades();renderCatalog();metadata();
 };
 $('gradeFilter').append(b);
}
function syncControls(){syncGrades();for(const key of ['fabric','design','season','use','hood'])$(key).value=query.get(key)||'';for(const [id,key]of [['search','q'],['productType','type'],['size','size'],['widthMin','wmin'],['widthMax','wmax'],['lengthMin','lmin'],['lengthMax','lmax'],['resultWidth','width'],['resultLength','length'],['resultRise','rise'],['resultThigh','thigh'],['resultHem','hem']])$(id).value=query.get(key)||'';$('measureKind').value=query.get('kind')||'garment';$('resultKind').value=query.get('kind')||'garment';$('resultExtra').hidden=$('resultKind').value!=='pants';$('sort').value=query.get('sort')||MotifCatalog.defaultSort(query);renderNeeds();measurementLabels();}
// Use the existing bounds so linked searches, stock and grade apply to the same variant.
const refineButton=$('toggleRefine');
function showRefinements(open){
 $('refineFields').hidden=!open;
 refineButton.setAttribute('aria-expanded',String(open));
}
refineButton.onclick=()=>showRefinements($('refineFields').hidden);
const sweatFit=(()=>{
 const panel=$('sweatFit');
 let tolerance=3;
 function commit(){
   history.replaceState(null,'','/collection?'+query);
   syncControls();renderCatalog();metadata();
 }
 function write(row,center){
   const {key,prefix}=row;
   for(const k of [key,prefix+'min',prefix+'max'])query.delete(k);
   if(center!=null){
     query.set(prefix+'min',String(center-tolerance));
     query.set(prefix+'max',String(center+tolerance));
   }
 }
 function make(key,prefix,label,min,max,start){
   const box=el('div',null,'sweat-row'),line=el('div'),title=el('label'),on=el('input'),steps=el('div');
   const minus=el('button','−'),plus=el('button','+'),value=el('output'),slider=el('input');
   on.type='checkbox';title.append(on,label);
   steps.dir='ltr';steps.append(minus,value,plus);line.append(title,steps);
   slider.type='range';slider.min=min;slider.max=max;slider.value=start;slider.dir='ltr';
   slider.setAttribute('aria-label',label+' به سانتی‌متر');
   const row={key,prefix,label,on,slider,value,box,min,max};
   function set(n){
     slider.value=n;
     write(row,Number(slider.value));commit();
   }
   for(const [button,delta] of [[minus,-1],[plus,1]]){
     button.type='button';button.setAttribute('aria-label',(delta<0?'کاهش ':'افزایش ')+label);
     button.onclick=()=>set(+slider.value+delta);
   }
   on.onchange=()=>{write(row,on.checked?+slider.value:null);commit();};
   slider.oninput=()=>set(slider.value);
   box.append(line,slider);$('sweatRanges').append(box);
   return row;
 }
 const rows=[make('width','w','عرض سینه',40,85,60),make('length','l','قد لباس',50,100,70)];
 const buttons=[0,2,3,4].map(n=>{
   const b=el('button',n?'±'+fa(n):'دقیق');b.type='button';b.dir='ltr';
   b.onclick=()=>{
     tolerance=n;
     for(const row of rows)if(row.on.checked)write(row,+row.slider.value);
     commit();
   };
   $('sweatTolerance').append(b);return {b,n};
 });
 $('clearSweat').onclick=()=>{rows.forEach(row=>write(row,null));tolerance=3;commit();};
 return filter=>{
   panel.hidden=query.get('type')!=='سویشرت'||filter.kind==='pants';
   $('selectedMeasures').hidden=!panel.hidden;
   if(refineButton.hidden!==panel.hidden){
     refineButton.hidden=panel.hidden;
     $('collection').classList.toggle('compact-fit',!panel.hidden);
     showRefinements(panel.hidden);
   }
   const filters=['need','q','fabric','design','season','use','hood','size','grade'].filter(k=>query.get(k));
   $('refineCount').textContent=filters.length?'('+fa(filters.length)+')':'';
   if(!panel.hidden&&(!filter.width.valid||!filter.length.valid))showRefinements(true);
   if(panel.hidden)return;
   const spreads=[],summary=[];
   const dimensions=rows.map(row=>{
     const {min,max,valid}=filter[row.key];
     const active=min!==null||max!==null;
     row.on.checked=active;
     row.box.classList.toggle('idle',!active);
     const center=active&&valid?(min!==null&&max!==null?(min+max)/2:min??max):null;
     if(active){
       spreads.push(valid&&min!==null&&max!==null?(max-min)/2:null);
       summary.push(row.label+' '+(!valid?'نامعتبر':min===max?fa(min):min===null?'تا '+fa(max):max===null?'از '+fa(min):fa(min)+' تا '+fa(max)));
     }
     if(center!==null){
       row.slider.min=Math.max(1,Math.min(row.min,Math.floor(center)));
       row.slider.max=Math.max(row.max,Math.ceil(center));
       row.slider.value=center;
     }
     row.value.textContent=center===null?'—':fa(center);
     row.slider.setAttribute('aria-valuetext',fa(+row.slider.value)+' سانتی‌متر');
     return valid&&min!==null&&max!==null?center:null;
   });
   if(spreads.length&&spreads.every(d=>d===spreads[0])&&buttons.some(x=>x.n===spreads[0]))tolerance=spreads[0];
   for(const {b,n} of buttons)b.setAttribute('aria-pressed',spreads.length?spreads.every(d=>d===n):n===tolerance);
   $('sweatDrawing').innerHTML=MotifCatalog.measureDiagram('sweatshirt',...dimensions);
   $('fitSummary').textContent=summary.join(' · ');
 };
})();
function renderCatalog(){
 if(location.pathname!=='/collection')return;
 if(nearViewport)for(const img of $('products').querySelectorAll('img'))nearViewport.unobserve(img);
 const f=currentFilter(),valid=f.width.valid&&f.length.valid&&Object.values(f.extra).every(b=>b.valid);$('rangeError').hidden=valid;
 $('sort').value=query.get('sort')||MotifCatalog.defaultSort(query);
 const shown=MotifCatalog.filterProducts(products,query);
 const category=MotifCatalog.collectionCategory(products,query);
 sweatFit(f);
 renderQuestions(category);
 const intro=MotifCatalog.categoryIntro(category,shown);
 $('categoryIntro').textContent=intro;
 $('categoryIntro').hidden=!intro;
 $('products').replaceChildren(...shown.map((p,i)=>productCard(p,matching(p),false,i<4?'high':'low')));$('count').textContent=fa(shown.length)+' محصول';$('catalogStatus').hidden=!!shown.length;$('catalogStatus').textContent=loaded?(!valid?'بازهٔ اندازه را اصلاح کن.':products.length?'محصولی با این انتخاب پیدا نشد؛ اندازه‌ها یا فیلترها را تغییر بده.':'فعلاً محصول موجودی در مجموعه نیست.'):'در حال دریافت مجموعه…';
 $('collectionTitle').textContent=(query.has('width')||query.has('length'))?'نزدیک به اندازه‌های تو.':query.get('need')||query.get('type')||'انتخاب‌های MOTIF';
 $('selectedMeasures').textContent=[query.get('width')?'عرض '+query.get('width')+' سانتی‌متر':'',query.get('length')?'قد '+query.get('length')+' سانتی‌متر':'',...['rise','thigh','hem'].map((k,i)=>query.get(k)?['فاق','عرض ران','عرض دمپا'][i]+' '+query.get(k)+' سانتی‌متر':'')].filter(Boolean).join(' · ')||'با اندازهٔ لباس مناسب خودت جست‌وجو کن.';
}
async function loadCatalog(){
 $('retry').hidden=true;try{const r=await fetch('/api/products',{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json();if(!Array.isArray(data))throw Error();products=data.filter(p=>p.isActive&&available(p).length).map(selection.product);$('detail').querySelector('.size-suggestions')?.dispatchEvent(new Event('catalogready'));loaded=true;renderTypes();renderContent();syncControls();renderCatalog();if(location.pathname==='/collection')metadata();if(location.pathname==='/cart')renderCart();}
 catch{products=[];loaded=true;$('products').replaceChildren();$('catalogStatus').hidden=false;$('catalogStatus').textContent='دریافت محصولات ناموفق بود. دوباره تلاش کنید.';$('retry').hidden=false;$('featuredStatus').textContent='دریافت محصولات ناموفق بود؛ دوباره تلاش کن.';const b=el('button','تلاش دوباره','button');b.onclick=loadCatalog;$('featuredStatus').append(b);}
}
const grades=MotifCatalog.gradeLetter;
const measurements=[['chestWidthCm','عرض سینه'],['lengthCm','قد لباس'],['waistCm','دور کمر'],['waistWidthCm','عرض کمر روی سطح صاف'],['riseCm','فاق'],['totalLengthCm','قد شلوار'],['thighWidthCm','عرض ران'],['hemWidthCm','عرض دمپا']];
function fact(root,label,value){if(value==null||value==='')return;const row=el('div',null,'fact');row.append(el('span',label),el('span',value));root.append(row);}
function enablePhotoZoom(main,button) {
  let x=50,y=50,drag=null,moved=false;
  const active=()=>main.classList.contains('zoom');
  const clamp=n=>Math.max(0,Math.min(100,n));
  function position(left,top) {
    x=clamp(left);y=clamp(top);
    main.style.setProperty('--focus-x',x+'%');
    main.style.setProperty('--focus-y',y+'%');
  }
  function follow(e) {
    const rect=main.getBoundingClientRect();
    if(rect.width && rect.height)position(100*(e.clientX-rect.left)/rect.width,100*(e.clientY-rect.top)/rect.height);
  }
  function setZoom(on,e) {
    const img=main.querySelector('img');
    if(on&&!img)return;
    main.classList.toggle('zoom',on);
    button.setAttribute('aria-pressed',String(on));
    button.textContent=on?'خروج از بزرگ‌نمایی':'بزرگ‌نمایی';
    drag=null;
    if(on&&e)follow(e);else position(50,50);
    if(on && img.dataset.fullPhoto && img.naturalWidth && !img.dataset.zoomRequested){
      // Keep the working preview visible until the original has decoded.
      img.dataset.zoomRequested='1';
      const original=new Image();
      original.onload=()=>{
        if(!img.isConnected || !active()) { delete img.dataset.zoomRequested; return; }
        img.src=original.src;
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
      };
      original.onerror=()=>{delete img.dataset.zoomRequested;};
      original.src=img.dataset.fullPhoto;
    }
  }
  main.title='برای بزرگ‌نمایی روی عکس بزنید';
  main.ondragstart=()=>false;
  main.onpointerdown=e=>{
    if(!e.isPrimary)return;
    moved=false;
    if(!active()||e.pointerType==='mouse')return;
    drag={id:e.pointerId,x,y,left:e.clientX,top:e.clientY,rect:main.getBoundingClientRect()};
    main.setPointerCapture(e.pointerId);
  };
  main.onpointermove=e=>{
    if(!active()||!e.isPrimary)return;
    if(e.pointerType==='mouse'){follow(e);return;}
    if(!drag||drag.id!==e.pointerId)return;
    const dx=drag.left-e.clientX,dy=drag.top-e.clientY;
    if(Math.hypot(dx,dy)>5)moved=true;
    if(moved)position(drag.x+100*dx/(1.7*drag.rect.width),drag.y+100*dy/(1.7*drag.rect.height));
  };
  main.onpointercancel=()=>{drag=null;};
  main.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    drag=null;
    if(!moved)setZoom(false);
    // Touch may emit a compatibility click after pointerup.
    moved=true;
  };
  main.onclick=e=>{
    if(moved){moved=false;return;}
    setZoom(!active(),e);
    button.focus({preventScroll:true});
  };
  button.onclick=()=>setZoom(!active());
  button.onkeydown=e=>{
    if(!active())return;
    if(e.key==='Escape'){setZoom(false);return;}
    const delta={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]}[e.key];
    if(delta){e.preventDefault();position(x+delta[0],y+delta[1]);}
  };
  return ()=>setZoom(false);
}
function colorSwatch(name) {
 const colors = {
  'سفید':'#fff','شیری':'#fff8e7','کرم':'#efdfbf','استخوانی':'#e9e5db','بژ':'#d7c4a4','خاکی':'#b4a07d',
  'مشکی':'#171717','سیاه':'#171717','ذغالی':'#3b3e40','زغالی':'#3b3e40','دودی':'#54595f','طوسی':'#999da1','توسی':'#999da1','خاکستری':'#8c9196','نقرهای':'#c3c6cb',
  'سرمهای':'#172849','سورمهای':'#172849','نفتی':'#164456','آبی':'#347bc3','آسمانی':'#97caed','کاربنی':'#2045a0','فیروزهای':'#31b6b0','لاجوردی':'#264f99',
  'سبز':'#34714a','یشمی':'#185f51','زیتونی':'#747944','ارتشی':'#545c39','فسفری':'#c1fa3f','پستهای':'#adbe81','سدری':'#899968',
  'زرشکی':'#821d38','قرمز':'#c52c36','سرخ':'#b72631','صورتی':'#efa2b6','گلبهی':'#ffa68d','بنفش':'#79449e','یاسی':'#c7ade0','ارغوانی':'#96366c',
  'قهوهای':'#704831','نسکافهای':'#ae8567','شتری':'#b68a58','عسلی':'#c28642','آجری':'#ad4934','نارنجی':'#ec7626','زرد':'#f1cc39','خردلی':'#c69825','طلایی':'#d0a840'
 };
 const normalize=s=>s.replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c-\u200f]/g,'');
 const parts=name.split(/[/،,+–-]|\sو\s/).map(normalize);
 const values=parts.map(key=>{
   if(colors[key])return colors[key];
   const base=colors[key.replace(/روشن|تیره|ملانژ/g,'')];
   if(!base)return null;
   if(/روشن|تیره/.test(key))return 'color-mix(in srgb, '+base+' 68%, '+(key.includes('روشن')?'white':'black')+')';
   return base;
 });
 if(values.some(x=>!x))return '';
 return values.length===1?values[0]:'linear-gradient(135deg,'+values.map((c,i)=>c+' '+100*i/values.length+'% '+100*(i+1)/values.length+'%').join(',')+')';
}

function renderSimilar(section,p,v){
 section.replaceChildren();
 const width=v.chestWidthCm;
 if(!Number.isFinite(width)||width<=0||p.productType==='شلوار')return;
 const matches=[];
 for(const item of products){
   if(item.id===p.id||item.productType==='شلوار')continue;
   const difference=x=>Math.abs(x.chestWidthCm-width);
   const closest=available(item).filter(x=>Number.isFinite(x.chestWidthCm)&&x.chestWidthCm>0&&difference(x)<=4)
     .sort((a,b)=>difference(a)-difference(b))[0];
   if(closest)matches.push({item,closest,distance:difference(closest)});
 }
 if(!matches.length)return;
 const list=el('div',null,'size-cards');
 for(const {item,closest} of matches.sort((a,b)=>a.distance-b.distance).slice(0,6)){
   const link=el('a');
   link.href='/products/'+encodeURIComponent(item.id)+'?variant='+encodeURIComponent(closest.id);
   const src=safeImages([...(closest.itemImages||[]),...(item.images||[])])[0];
   link.append(discountedPhoto(picture(src,''),item,[closest]),el('span',item.title),el('small','عرض سینه '+fa(closest.chestWidthCm)+' سانتی‌متر'));
   list.append(link);
 }
 section.append(el('h2','نزدیک به سایز شما'),el('p','عرض سینه از '+fa(width-4)+' تا '+fa(width+4)+' سانتی‌متر'),list);
}

function torobPayMark(){
 const mark=document.createElementNS('http://www.w3.org/2000/svg','svg');
 mark.setAttribute('viewBox','0 0 32 32');
 mark.setAttribute('width','24');
 mark.setAttribute('height','24');
 mark.setAttribute('aria-hidden','true');
 const glyph=document.createElementNS(mark.namespaceURI,'path');
 glyph.setAttribute('fill','#9ce76a');
 glyph.setAttribute('stroke','#003d01');
 glyph.setAttribute('stroke-width','2');
 glyph.setAttribute('d','M9.06 9.06a7 7 0 0 1 13.88 0 7 7 0 0 1 0 13.88 7 7 0 0 1-13.88 0 7 7 0 0 1 0-13.88Z');
 mark.append(glyph);
 return mark;
}

function deliveryDetails(){
 const delivery=el('details',null,'delivery-options');
 delivery.append(el('summary','شرایط ارسال و پرداخت'));
 function serviceIcon(icon){
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
   const use=document.createElementNS(svg.namespaceURI,'use');
   use.setAttribute('href','/shipping-icons.svg?v=20261228-methods#'+icon);
   svg.setAttribute('aria-hidden','true');
   svg.append(use);
   return svg;
 }
 function line(icon,title,content){
   const item=el('div',null,'service-note');
   const body=el('div');
   body.append(el('strong',title),content);
   item.append(serviceIcon(icon),body);
   delivery.append(item);
 }
 line('truck','پست ویژه',el('p','سراسر ایران، حدود ۱ تا ۵ روز کاری پس از تحویل به پست.'));
 line('bike','ارسال فوری',el('p','فقط برای تهران و کرج.'));
 const methods=el('ul',null,'service-methods');
 const torob=torobPayMark();
 for(const [icon,label] of [[serviceIcon('online'),'پرداخت آنلاین'],[torob,'پرداخت اقساطی با ترب‌پی'],[serviceIcon('transfer'),'کارت‌به‌کارت']]){
   const method=el('li');
   method.append(icon,label);
   methods.append(method);
 }
 line('wallet','روش‌های پرداخت',methods);
 const links=el('div',null,'service-links');
 for(const [label,path] of [['راهنمای ارسال','/shipping-guide'],['راهنمای پرداخت','/payment-guide']]){
   const link=el('a',label);link.href=path;links.append(link);
 }
 delivery.append(links);
 return delivery;
}

function displayInstallments(box,total,stock){
 box.replaceChildren();
 box.hidden=!(stock>0 && Number.isSafeInteger(total) && total>=4);
 if(box.hidden)return;
 const summary=el('summary');
 const brand=el('strong','ترب‌پی');
 brand.prepend(torobPayMark());
 const info=el('span','i','credit-info');info.setAttribute('aria-hidden','true');
 summary.append(brand,el('span','۴ قسط حدوداً '+money(Math.round(total/4))+'ی'),info);
 box.append(summary,el('p','این برآورد فقط برای قیمت همین کالا و بدون هزینهٔ ارسال است. امکان خرید و مبلغ نهایی اقساط به اعتبار شما و تأیید ترب‌پی هنگام پرداخت بستگی دارد.'));
}

function renderDetail(p,preferredId){
 const stocked=available(p),soldOut=!stocked.length;
 const root=$('detail');root.replaceChildren();const gallery=el('div'),main=el('div',null,'main-photo'),thumbs=el('div',null,'thumbs'),zoom=el('button','بزرگ‌نمایی','text-button');zoom.type='button';zoom.setAttribute('aria-pressed','false');const resetZoom=enablePhotoZoom(main,zoom);gallery.append(main,thumbs,zoom);
 gallery.className='product-gallery';
 const info=el('div',null,'product-info'),brand=el('p',p.brand,'tag');
 brand.dir='auto';
 const name=p.brand && p.title.toLowerCase().endsWith(' '+p.brand.toLowerCase())
   ? p.title.slice(0,-p.brand.length).trim() : p.title;
 const heading=el('h1',name);
 if(p.brand && !name.toLowerCase().includes(p.brand.toLowerCase()))heading.append(' ',el('bdi',p.brand,'visually-hidden-brand'));
 if(p.brand)info.append(brand);
 info.append(heading);
 const choices=el('div',null,'choices'),facts=el('div',null,'facts');
 choices.hidden=p.variants.length<2;
 const matchNote=el('p',null,'match-note'),price=el('p',null,'price'),stock=el('span',null,'item-stock');
 const row=el('div',null,'price-row'),extra=el('details',null,'product-extra');
 extra.append(el('summary','جزئیات محصول'));
 row.setAttribute('aria-live','polite');
 row.append(price,stock);
 facts.setAttribute('aria-live','polite');
 const order=el('div',null,'item-order'),similar=el('section',null,'size-suggestions');
 const credit=el('details',null,'credit-estimate');
 credit.hidden=true;
 info.append(choices,matchNote,facts,order,credit,similar);
 const buttons=[],buy=el('button',soldOut?'ناموجود':'افزودن به سبد خرید','primary full'),status=el('p',null,'notice');status.hidden=true;let selected;
 function select(v){selected=v;resetZoom();status.hidden=true;const f=currentFilter(),active=!!f.size||[f.width.min,f.width.max,f.length.min,f.length.max].some(n=>n!==null);matchNote.textContent=!soldOut&&active&&!matching(p).some(item=>item.id===v.id)?'این آیتم با فیلتر اندازهٔ انتخابی شما منطبق نیست.':'';buttons.forEach(([b,item])=>b.setAttribute('aria-pressed',String(item.id===v.id)));const total=p.basePrice+v.priceDelta;
 price.textContent=money(total);
 displayInstallments(credit,total,v.stock);
 facts.replaceChildren();
 const specs=el('div',null,'item-specs');
 if(v.color){
   const color=el('span',v.color);
   const swatch=colorSwatch(v.color);
   if(swatch){color.className='swatch';color.style.setProperty('--swatch',swatch);}
   specs.append(color);
 }
 if(v.size)specs.append(el('span','سایز لیبل '),el('bdi',v.size));
 specs.append(el('span','گرید '),el('bdi',grades(v.itemGrade||p.qualityGrade)||'ثبت نشده'));
 facts.append(specs);
 stock.textContent=v.stock>0?(v.stock===1?'فقط یک عدد موجود است':fa(v.stock)+' عدد موجود'):'ناموجود';
 const fit=el('section',null,'item-fit');
 const drawing=MotifCatalog.fitDrawing(p,v);
 if(drawing){
   const title=el('div',null,'fit-heading');
   title.append(el('span','اندازه‌های لباس'),el('small','سانتی‌متر'));
   const svg=new DOMParser().parseFromString(drawing,'image/svg+xml').documentElement;
   fit.append(title,document.importNode(svg,true));
 }else{
   for(const [key,label] of measurements)if(Number.isFinite(v[key])&&v[key]>0)fact(fit,label,fa(v[key])+' سانتی‌متر');
   if(!fit.childElementCount)fact(fit,'اندازه‌های واقعی','هنوز ثبت نشده');
 }
 const menus=el('div',null,'item-menus');
 menus.append(extra,deliveryDetails());
 const layout=el('div',null,'fit-layout');
 layout.append(fit,menus);
 facts.append(layout);
 if(p.productType!=='شلوار'){
   const sizing=el('a','راهنمای اندازه‌گیری','text-button');
   sizing.href='/size-guide';
   facts.append(sizing);
 }
 renderSimilar(similar,p,v);
 extra.replaceChildren(el('summary','جزئیات محصول'));
 if(p.modelName)fact(extra,'مدل',p.modelName);
 if(p.description)extra.append(el('p',p.description,'copy'));
 const quality=el('details',null,'quality-guide');const hint=el('summary');
 const question=document.createElementNS('http://www.w3.org/2000/svg','svg');
 question.setAttribute('viewBox','0 0 12 12');
 question.setAttribute('width','12');
 question.setAttribute('height','12');
 question.setAttribute('aria-hidden','true');
 const mark=document.createElementNS(question.namespaceURI,'path');
 mark.setAttribute('d','M8.5 4a2.5 2.25 0 1 0-5 0C3.5 6 6 5.75 6 7.6M6 10v.15');
 mark.setAttribute('fill','none');
 mark.setAttribute('stroke','currentColor');
 mark.setAttribute('stroke-width','1.25');
 mark.setAttribute('stroke-linecap','round');
 question.append(mark);
 hint.append(question);
 hint.setAttribute('aria-label','راهنمای گرید کیفیت');
 quality.append(hint,el('h3','راهنمای گرید کیفیت'));for(const [g,title,text]of MotifCatalog.qualityGrades)quality.append(el('h4',MotifCatalog.gradeLetter(g)+' — '+title),el('p',text));
 const condition=el('section',null,'condition-details');condition.append(el('h3','جزئیات وضعیت محصول'));for(const text of [...new Set([p.condition,v.itemCondition,p.defect,v.itemDefect,MotifCatalog.conditionPrompt?.(p,v)].filter(Boolean))])condition.append(el('p',text,'copy'));const defectGallery=el('div',null,'defect-gallery');for(const src of safeImages([...(p.defectImages||[]),...(v.itemDefectImages||[])])){const link=el('a');link.href=src;link.target='_blank';link.rel='noopener noreferrer';link.append(picture(src,'جزئیات ایراد '+p.title,'original'));defectGallery.append(link);}condition.append(defectGallery);if(condition.childElementCount>2||defectGallery.childElementCount)extra.append(condition);
 if(MotifCatalog.conditionPrompt?.(p,v))facts.append(el('p',MotifCatalog.conditionPrompt(p,v),'hint'));
 if(p.defect||v.itemDefect||defectGallery.childElementCount){
   const notice=el('button','مشاهدهٔ ایراد ثبت‌شده','text-button');
   notice.type='button';
   notice.onclick=()=>{extra.open=true;extra.querySelector('summary').focus();};
   facts.append(notice);
 }
 specs.append(quality);
 for(const [label,value]of [['دسته‌بندی اصلی',MotifCatalog.categoriesOf(p).join('، ')],['جنس پارچه',MotifCatalog.fabricsOf(p).join('، ')],['مدل و طراحی',p.garmentDesign],['کلاه',p.hasHood==null?'نامشخص':p.hasHood?'دارد':'ندارد'],['فصل',(p.seasons||[]).join('، ')],['کاربرد',(p.uses||[]).join('، ')],['فناوری مستند',p.technologyVerified?p.fabricTechnology:null],['توضیح جنس',p.fabricNote]])fact(extra,label,value);

 const images=safeImages([...(v.itemImages||[]),...(p.images||[])]);thumbs.replaceChildren();let imageIndex=0;
 function show(i){imageIndex=i;resetZoom();const photo=picture(images[i],selection.alt(p,images[i],i),'detail','high');main.replaceChildren(i===0?discountedPhoto(photo,p,[v]):photo);thumbs.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));}
 images.forEach((src,i)=>{const b=el('button');b.type='button';b.setAttribute('aria-label','نمایش تصویر '+(i+1)+'، '+selection.alt(p,src,i));const img=el('img');img.onload=()=>matchPhotoBackground(img);img.alt='';deliverPhoto(img,src,'thumb');b.append(img);b.onclick=()=>show(i);thumbs.append(b);});show(0);
 let start;main.ontouchstart=e=>{start=main.classList.contains('zoom')||e.touches.length!==1?undefined:e.changedTouches[0].clientX;};main.ontouchend=e=>{if(start===undefined||main.classList.contains('zoom'))return;const dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>45&&images.length>1)show((imageIndex+(dx>0?1:-1)+images.length)%images.length);start=undefined;};
 }
 for(const v of p.variants){const b=el('button',v.size+' · '+v.color+(v.stock>0?'':' · ناموجود'));b.type='button';b.disabled=v.stock<=0;b.onclick=()=>select(v);buttons.push([b,v]);choices.append(b);}
 // Prefer an explicit deep link when available; filter-origin links point to matching items.
 const buyArea=el('div',null,'buy');
 buyArea.append(buy,status);
 if(!soldOut)buyArea.append(el('p','افزودن به سبد، کالا را رزرو نمی‌کند.','hint'));
 order.append(row,buyArea);
 similar.addEventListener('catalogready',()=>{if(selected)renderSimilar(similar,p,selected);});
 const initial=stocked.find(v=>v.id===preferredId)||matching(p)[0]||stocked[0]||p.variants[0];
 if(initial)select(initial);
 else main.append(picture(safeImages(p.images||[])[0],p.title,'detail','high'));
 const identity=[['identityOrigin','خاستگاه'],['identityHistory','تاریخچه'],['identityPurpose','هدف طراحی'],['identityUseCases','کاربردها'],['identityDesign','جزئیات طراحی'],['identityTechnical','ویژگی‌های فنی'],['identitySources','منابع']].filter(([key])=>p[key]);
 if(identity.length){const details=el('details');details.append(el('summary','هویت و کاربرد محصول'));for(const [key,label]of identity)details.append(el('h3',label),el('p',p[key],'copy'));info.append(details);}
 const guide=el('details');guide.append(el('summary','چطور اندازه‌ها را مقایسه کنم؟'),el('p',help(p.productType==='شلوار')));info.append(guide);
 buy.type='button';buy.disabled=soldOut;
 if(!soldOut)buy.onclick=()=>{const line=cart.find(x=>x.variantId===selected.id),quantity=(line?.quantity||0)+1;status.hidden=false;if(quantity>selected.stock){status.textContent='بیش از موجودی این آیتم نمی‌توانی به سبد اضافه کنی.';return;}if(line)line.quantity=quantity;else cart.push({productId:p.id,variantId:selected.id,quantity});saveCart();status.textContent='به سبد خرید اضافه شد.';};
 root.append(gallery,info);
}
let conditionEntries=[], submittingOrder=false;
function renderConditionReviews(lines,productsById){
  const list=$('conditionList');
  list.replaceChildren();
  conditionEntries=[];
  for(const line of lines){
    const product=productsById.get(line.productId);
    const variant=product?.variants.find(v=>v.id===line.variantId);
    if(!variant)continue;
    const review=MotifCatalog.conditionReview(product,variant,line.quantity);
    if(!review)continue;
    const section=el('div',null,'condition-item'), info=el('div',null,'condition-info'), copy=el('div');
    const src=safeImages([...(variant.itemImages||[]),...(product.images||[])])[0];
    if(src)info.append(picture(src,product.title,'thumb'));
    const title=el('strong',product.title);
    title.id='conditionTitle'+conditionEntries.length;
    const grade=el('div','گرید ');
    grade.append(el('bdi',review.grade),' · '+review.description);
    copy.append(title,grade);
    for(const text of review.defects)copy.append(el('div',text));
    const details=el('a','مشاهدهٔ وضعیت و ایرادهای '+product.title);
    details.href='/products/'+encodeURIComponent(product.id)+'?variant='+encodeURIComponent(variant.id);
    details.target='_blank';details.rel='noopener';
    copy.append(details);info.append(copy);
    const label=el('label'),check=el('input');
    // Keep shipping quotes available before the final confirmation.
    check.type='checkbox';check.autocomplete='off';
    check.setAttribute('aria-required','true');check.setAttribute('aria-describedby',title.id);
    label.append(check,el('span',MotifCatalog.conditionStatement));
    section.append(info,label);list.append(section);
    conditionEntries.push({review,check});
  }
  $('conditionReviews').hidden=!conditionEntries.length;
}
function conditionsReady(){return conditionEntries.every(({check})=>check.checked);}
function conditionPayload(){
  if(!conditionsReady())throw Error('لطفاً وضعیت محصولات را تأیید کنید.');
  if(!conditionEntries.length)return {};
  const items=conditionEntries.map(entry=>entry.review).sort((a,b)=>a.variantId<b.variantId?-1:a.variantId>b.variantId?1:0);
  return {conditionAcceptance:{accepted:true,statement:MotifCatalog.conditionStatement,items}};
}
function updateCheckoutButton(){
  const shippingReady=!destinationCheckout||!!shippingQuote&&(!postpaidCheckout||$('postpaidAgreement').querySelector('input').checked);
  $('guestCheckout').querySelector(':scope > button.primary').disabled=submittingOrder||!shippingReady||!conditionsReady();
  if(shippingReady){
    $('checkoutPaymentHint').hidden=conditionsReady();
    $('checkoutPaymentHint').textContent='برای پرداخت، وضعیت هر محصول را تأیید کنید.';
  }else if(shippingQuote && postpaidCheckout){
    $('checkoutPaymentHint').hidden=false;
    $('checkoutPaymentHint').textContent='برای پرداخت، نشانی و شرایط ارسال را تأیید کنید.';
  }
}
async function renderCart(){if(shippingQuote && shippingQuote.body!==shippingPayload())invalidateShipping();const ticket=++requestId;$('cartItems').textContent='در حال بررسی قیمت و موجودی…';$('guestCheckout').hidden=true;let total=0;let confirmed=0;const rows=[];
 const belongsToRecovered = recoveredPilotOrder && cart.every(line=>recoveredPilotOrder.items.some(item=>item.variantId===line.variantId && line.quantity<=item.quantity));
 if(recoveredPilotOrder && belongsToRecovered){
   const order=recoveredPilotOrder;
   $('cartItems').replaceChildren(...order.items.map(item=>{
     const row=el('div',null,'cart-row cart-row--text');row.append(el('p',item.title+' · '+fa(item.quantity)+' عدد · '+money(item.unitPrice)));return row;
   }));
   $('cartTotal').textContent='مبلغ سفارش رزروشده: '+money(order.total);
   $('checkoutMessage').textContent='شماره سفارش '+(order.publicNumber||order.number)+' · ادامه همان سفارش؛ سفارش جدیدی ایجاد نمی‌شود.';
   document.querySelector('#cart .notice').textContent='موجودی این سفارش قبلاً رزرو شده است؛ ادامه پرداخت آن را دوباره کم نمی‌کند.';
   await presentPaymentOptions(order);return;
 }
 const cartLines=cart.slice();
 const productsById=new Map();
 await Promise.all([...new Set(cartLines.map(line=>line.productId))].map(async id=>{
   try {
     const response=await fetch('/api/products/'+encodeURIComponent(id),{cache:'no-store'});
     if(response.ok) productsById.set(id,await response.json());
   } catch {}
 }));
 if(ticket!==requestId||location.pathname!=='/cart')return;
 for(const line of cartLines){const p=productsById.get(line.productId);
 const v=p?.variants.find(v=>v.id===line.variantId);const row=el('div',null,'cart-row');if(p&&v&&p.isActive&&v.stock>=line.quantity){row.append(picture(safeImages([...(v.itemImages||[]),...(p.images||[])])[0],p.title,'thumb'));const copy=el('div'),a=el('a',p.title);a.href='/products/'+encodeURIComponent(p.id)+'?variant='+encodeURIComponent(v.id);copy.append(a,el('p',v.size+' · '+fa(line.quantity)+' عدد'),el('p','گرید '+(MotifCatalog.gradeLetter(v.itemGrade||p.qualityGrade)||'ثبت نشده')),el('p',money(p.basePrice+v.priceDelta)+(line.quantity>1?' برای هر عدد':''),'price'));row.append(copy);total+=(p.basePrice+v.priceDelta)*line.quantity;confirmed++;}else {row.classList.add('cart-row--text');row.append(el('p',(p?.title||'محصول')+' — موجودی یا قیمت قابل تأیید نیست؛ این مورد را حذف یا دوباره بررسی کن.'));}
 const remove=el('button','حذف');remove.onclick=()=>{cart=cart.filter(x=>x.variantId!==line.variantId);saveCart();renderCart();};row.append(remove);rows.push(row);}
 if(ticket!==requestId||location.pathname!=='/cart')return;$('cartItems').replaceChildren(...(rows.length?rows:[el('p','سبد انتخاب‌ها خالی است.')]));$('cartTotal').textContent='جمع اقلام قابل تأیید: '+money(total);
 cartNetGoodsTotal=confirmed>0&&confirmed===cartLines.length?total:0;
 updateShippingEstimate();
 renderConditionReviews(cartLines,productsById);
 if(cartNetGoodsTotal>0) await showCheckout(ticket,total);
 if(recoveredPilotOrder) await presentPaymentOptions(recoveredPilotOrder);
 if(!cartLines.length)try{const pending=JSON.parse(sessionStorage.getItem('motif-card-order'));if(pending?.number){$('cartItems').textContent='سفارش ثبت شده است؛ ادامه پرداخت موجودی را دوباره کم نمی‌کند.';$('cartTotal').textContent='مبلغ سفارش ثبت‌شده: '+money(pending.total);$('checkoutMessage').textContent='شماره سفارش '+(pending.publicNumber||pending.number);}}catch{}
}
function metadata(p) {
 const origin = 'https://motifdress.com';
 const collection = location.pathname === '/collection';
 const category = collection ? MotifCatalog.collectionCategory(products, query) : '';
 const path = p ? '/products/'+encodeURIComponent(p.id) : collection ? MotifCatalog.categoryPath(category) : location.pathname;
 const title = p ? MotifCatalog.productTitle(p) : collection ? MotifCatalog.categoryTitle(category)
   : ({'/cart':'سبد انتخاب‌ها | MOTIF','/contact':'ارتباط با MOTIF | MOTIF','/account':'حساب من و سفارش‌ها | MOTIF','/tracking':'پیگیری سفارش | MOTIF'})[path] || MotifCatalog.homeTitle;
 document.title = title;
 const summary = p ? MotifCatalog.productSummary(p) : MotifCatalog.categorySummary(category);
 for (const selector of ['meta[name="description"]','meta[property="og:description"]']) {
   document.querySelector(selector)?.setAttribute('content',summary);
 }
 let canonical = document.querySelector('link[rel=canonical]');
 if (!canonical) {
   canonical = el('link');
   canonical.rel = 'canonical';
   document.head.append(canonical);
 }
 canonical.href = origin+path;
 document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical.href);
 document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
 document.getElementById('productBreadcrumbData')?.remove();
 document.getElementById('productOfferData')?.remove();
 if (!p) return;
 const nav = $('productBreadcrumb');
 nav.replaceChildren();
 const trail = MotifCatalog.breadcrumbs(p);
 const back=document.querySelector('#product>.back');
 const direct=returnUrl==='/collection'&&trail.length>2;
 back.href=direct?trail[1][1]:returnUrl;
 back.setAttribute('aria-label',direct?'بازگشت به دستهٔ '+trail[1][0].replace('نیم زیپ','نیم‌زیپ'):
   returnUrl==='/collection'?'بازگشت به فهرست محصولات':'بازگشت به نتایج انتخاب‌شده');
 trail.forEach(([name, href], i) => {
   if (i) nav.append(' / ');
   const item = el(i === trail.length - 1 ? 'span' : 'a', href.startsWith('/collection?') ? name.replace('نیم زیپ','نیم‌زیپ') : name);
   if (item.tagName === 'A') item.href = href;
   else item.setAttribute('aria-current', 'page');
   nav.append(item);
 });
 const schema = el('script', JSON.stringify(MotifCatalog.breadcrumbData(p, origin)));
 schema.type = 'application/ld+json';
 schema.id = 'productBreadcrumbData';
 document.head.append(schema);
 const product=MotifCatalog.productData(p,origin);
 if(product){
   const data=el('script',JSON.stringify(product));
   data.type='application/ld+json';
   data.id='productOfferData';
   document.head.append(data);
 }
}
async function route(){
 if(['/shipping-guide','/payment-guide','/tracking-guide'].includes(location.pathname)){
  $('app').hidden=false;for(const id of ['homepage','catalog','product','cart','contact','trackingPage','accountPage'])$(id).hidden=true;
  if($('serverContent'))$('serverContent').hidden=false;return;
 }
 const ticket=++requestId,match=location.pathname.match(/^\/products\/([^/]+)\/?$/);if(location.pathname==='/collection')query=new URLSearchParams(location.search);
 $('app').hidden=false;for(const id of ['homepage','catalog','product','cart','contact','trackingPage','accountPage'])$(id).hidden=true;if($('serverContent'))$('serverContent').hidden=true;
 if(!match){const id=location.pathname==='/collection'?'catalog':location.pathname==='/cart'?'cart':location.pathname==='/contact'?'contact':location.pathname==='/tracking'?'trackingPage':location.pathname==='/account'?'accountPage':'homepage';$(id).hidden=false;if(id==='homepage'){renderCovers();renderHero();}if(id==='accountPage')document.dispatchEvent(new Event('motif-account-open'));if(id==='trackingPage')$('order-tracking').open=true;if(id==='catalog'){
  syncControls();renderCatalog();
  if(location.hash==='#editMeasurements'){
   showRefinements(true);
   $('exactForm').hidden=false;
   history.replaceState(history.state,'',location.pathname+location.search);
   $('resultWidth').focus({preventScroll:true});
   $('exactForm').scrollIntoView({block:'center'});
  }
 }if(id==='cart'){renderCart();if(location.hash==='#order-tracking'){$('order-tracking').open=true;$('order-tracking').scrollIntoView({block:'start'});}}metadata();return;}
 $('product').hidden=false;$('detail').hidden=true;$('detailRetry').hidden=true;$('productStatus').hidden=false;$('productStatus').textContent='در حال دریافت مشخصات…';document.querySelector('.back').href=returnUrl;
 try{const r=await fetch('/api/products/'+encodeURIComponent(decodeURIComponent(match[1])),{cache:'no-store'});if(ticket!==requestId)return;if(r.status===404){$('productStatus').textContent='این محصول دیگر موجود یا قابل نمایش نیست.';return;}if(!r.ok)throw Error();const p=selection.product(await r.json());if(ticket!==requestId)return;
 if(recoveredPilotOrder?.items.some(item=>item.productId===p.id)){
   const link=el('a','ادامه خرید و پرداخت سفارش رزروشده','button');link.href='/cart';
   $('productStatus').replaceChildren(el('h1',p.title),el('p',(!available(p).length?'ناموجود — ':'')+'این کالا در سفارش '+(recoveredPilotOrder.publicNumber||recoveredPilotOrder.number)+' با مبلغ '+money(recoveredPilotOrder.total)+' رزرو شده است. برای جلوگیری از سفارش تکراری، همان خرید را ادامه دهید.'),link);metadata(p);return;
 }
 if(!p.isActive){$('productStatus').textContent='این محصول دیگر موجود یا قابل نمایش نیست.';return;}renderDetail(p,new URLSearchParams(location.search).get('variant')||new URLSearchParams(location.hash.slice(1)).get('variant'));$('detail').hidden=false;$('productStatus').hidden=true;metadata(p);}catch{if(ticket!==requestId)return;$('productStatus').textContent='دریافت مشخصات ناموفق بود. دوباره تلاش کنید.';$('detailRetry').hidden=false;}
}
function applyExact(w,l,kind,extras={}){const width=MotifCatalog.number(w),length=MotifCatalog.number(l);if(width===null||Number.isNaN(width)||Number.isNaN(length))return false;const q=new URLSearchParams(query);for(const k of ['rise','thigh','hem']){q.delete(k);if(kind==='pants'){const n=MotifCatalog.number(extras[k]);if(Number.isNaN(n))return false;if(n!==null)q.set(k,n);}}for(const k of ['wmin','wmax','lmin','lmax','width','length'])q.delete(k);q.set('kind',kind);q.set('width',width);if(length!==null)q.set('length',length);navigate('/collection?'+q);return true;}
for(const [id,key]of [['search','q'],['size','size'],['productType','type'],['sort','sort'],...['fabric','design','season','use','hood'].map(k=>[k,k])])$(id).addEventListener(id==='search'?'input':'change',()=>setParam(key,$(id).value));
for(const [id,key,exact]of [['widthMin','wmin','width'],['widthMax','wmax','width'],['lengthMin','lmin','length'],['lengthMax','lmax','length']])$(id).oninput=()=>setParam(key,$(id).value,[exact]);
$('quickForm').onsubmit=e=>{e.preventDefault();query=new URLSearchParams();if($('quickSize').value)query.set('size',$('quickSize').value);const ok=applyExact($('quickWidth').value,$('quickLength').value,$('quickKind').value,{rise:$('quickRise').value,thigh:$('quickThigh').value,hem:$('quickHem').value});$('quickError').hidden=ok;$('quickError').textContent='عرض مثبت و قد معتبر وارد کن.';};
$('exactForm').onsubmit=e=>{e.preventDefault();if(applyExact($('resultWidth').value,$('resultLength').value,$('resultKind').value,{rise:$('resultRise').value,thigh:$('resultThigh').value,hem:$('resultHem').value}))$('exactForm').hidden=true;else{$('rangeError').hidden=false;}};
$('editMeasurements').onclick=()=>{$('exactForm').hidden=!$('exactForm').hidden;};$('quickKind').onchange=()=>{for(const id of ['quickWidth','quickLength','quickRise','quickThigh','quickHem'])$(id).value='';$('quickSize').value='';measurementLabels();quickSizes();};
$('resultKind').onchange=()=>{$('resultExtra').hidden=$('resultKind').value!=='pants';for(const id of ['resultWidth','resultLength','resultRise','resultThigh','resultHem'])$(id).value='';};
$('quickToggle').onclick=()=>{const open=$('quickForm').hidden;$('quickForm').hidden=!open;$('quickToggle').setAttribute('aria-expanded',String(open));if(open)$('quickKind').focus();};
$('measureKind').onchange=()=>{for(const k of ['width','length','wmin','wmax','lmin','lmax','rise','thigh','hem'])query.delete(k);setParam('kind',$('measureKind').value);syncControls();};
$('resetFilters').onclick=()=>{query=new URLSearchParams();history.replaceState(null,'','/collection');syncControls();renderCatalog();metadata();};$('retry').onclick=loadCatalog;$('detailRetry').onclick=route;
document.addEventListener('click',e=>{const a=e.target.closest('a');if(!a||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target||a.hasAttribute('download'))return;const u=new URL(a.href);if(u.origin===location.origin&&['/','/collection','/cart','/contact'].includes(u.pathname)||u.origin===location.origin&&u.pathname.startsWith('/products/')){e.preventDefault();if(u.pathname.startsWith('/products/')&&location.pathname==='/collection')returnUrl=location.pathname+location.search;document.querySelector('.type-menu').open=false;navigate(u.pathname+u.search+u.hash);}});
window.addEventListener('popstate',route);
function legacy(){const m=location.hash.match(/^#product\/(.+)$/);if(m)history.replaceState(null,'','/products/'+m[1]);if(location.hash==='#collection')history.replaceState(null,'','/collection');}window.addEventListener('hashchange',()=>{legacy();route();});legacy();
window.addEventListener('message',e=>{if(window.parent===window||e.source!==window.parent||e.origin!==location.origin||e.data?.type!=='motif-preview')return;try{content=MotifSite.validateDraft(e.data.content);$('previewNotice').hidden=false;renderContent();}catch{}});
if(window.parent!==window&&new URLSearchParams(location.search).has('preview'))window.parent.postMessage({type:'motif-preview-ready'},location.origin);
async function init(){try{const r=await fetch('/api/site',{cache:'no-store'});if(r.ok){const received=await r.json();if($('previewNotice').hidden)content=MotifSite.validate(received);}}catch{}await restorePilotOrder();renderContent();saveCart();measurementLabels();route();await loadCatalog();}
init();

let customerShippingPolicy = null, cartNetGoodsTotal = 0;
let destinationCheckout = false, shippingQuote = null, destinationCities = {}, postpaidCheckout = false, commerceV2 = false, customerCheckoutEnabled = null;
function shippingPayload() { return JSON.stringify({ ...(commerceV2?{shippingMethod:document.querySelector('[aria-label="روش ارسال"]')?.value||'POST_PISHTAZ'}:{}), items: cart.map(({variantId,quantity})=>({variantId,quantity})), customer: Object.fromEntries(new FormData($('guestCheckout'))) }); }
function invalidateShipping() {
  updateShippingEstimate();
  if (!destinationCheckout) return;
  const agreement=$('postpaidAgreement').querySelector('input');
  agreement.checked=false;agreement.required=false;$('postpaidAgreement').hidden=true;
  shippingQuote = null; $('guestCheckout').querySelector(':scope > button.primary').disabled = true;
  $('checkoutAmounts').hidden = true;
  $('checkoutShipping').textContent = 'پس از تکمیل نشانی، هزینه ارسال را محاسبه کنید.';
  $('checkoutPaymentHint').hidden = false;
  $('checkoutPaymentHint').textContent = 'برای پرداخت، ابتدا هزینه ارسال را محاسبه کنید.';
}
$('guestCheckout').addEventListener('input', event => {
  if ($('conditionReviews').contains(event.target)||$('postpaidAgreement').contains(event.target)) {
    updateCheckoutButton();
    return;
  }
  if(!event.target.closest('#courierCoordination')&&event.target.getAttribute('aria-label')!=='روش ارسال') invalidateShipping();
});
$('guestCheckout').elements.province.addEventListener('change', () => {
  if (!destinationCheckout) return;
  const form = $('guestCheckout'); form.elements.city.value = '';
  const cityField=form.elements.city;cityField.placeholder='شهر را انتخاب یا وارد کنید';
  $('checkoutCities').replaceChildren(...(destinationCities[form.elements.province.value] || []).map(city=>{const o=el('option');o.value=city;return o;}));
  invalidateShipping();
});
$('quoteShipping').onclick = async () => {
  const form = $('guestCheckout');
  const agreement = $('postpaidAgreement').querySelector('input');
  const required = agreement.required;
  agreement.required = false;
  const valid = form.reportValidity();
  agreement.required = required;
  if (!valid) return;
  const button = $('quoteShipping'); button.disabled = true; const body = shippingPayload();
  try {
    const response = await checkoutWrite('/api/checkout/shipping/quote', {method:'POST',headers:{'Content-Type':'application/json'},body});
    const q = await response.json(); if (!response.ok) throw Error(q.error || 'هزینه ارسال قابل محاسبه نیست.');
    if (body !== shippingPayload() || !commerceV2&&document.querySelector('[aria-label="روش ارسال"]')?.value==='COORDINATED_COURIER') return;
    shippingQuote = {...q,body};
    agreement.checked=false;agreement.required=postpaidCheckout;
    $('postpaidAgreement').hidden=!postpaidCheckout;
    $('checkoutShipping').textContent = q.terms || '';
    $('checkoutGoodsTotal').textContent = money(q.goodsTotal ?? q.totalPrice - q.shippingFee);
    $('checkoutShippingFee').textContent = q.shippingChargeMode === 'RECIPIENT_AT_DELIVERY'
      ? 'جداگانه هنگام تحویل' : q.shippingFee === 0 ? 'رایگان' : money(q.shippingFee);
    $('checkoutPayable').textContent = money(q.totalPrice);
    $('checkoutAmounts').hidden = false;
    $('checkoutPaymentHint').textContent = 'برای پرداخت، نشانی و شرایط ارسال را تأیید کنید.';
    $('checkoutPaymentHint').hidden = !postpaidCheckout;
    updateShippingEstimate(q);
    updateCheckoutButton();
  } catch(error) { invalidateShipping();$('checkoutShipping').textContent=error.message; } finally { button.disabled=false; }
};
async function checkoutWrite(url, options) {
  const headers = new Headers(options.headers);
  const customerCsrf=globalThis.MotifCustomer?.csrf();if(customerCsrf)headers.set("X-Customer-CSRF",customerCsrf);
  if (typeof customerCheckoutEnabled !== 'undefined' && customerCheckoutEnabled === null) {
    const config = await fetch('/api/checkout/shipping', {cache:'no-store',credentials:'same-origin'});
    if (!config.ok) throw Error('دریافت وضعیت خرید ممکن نشد؛ دوباره تلاش کنید.');
    customerCheckoutEnabled = (await config.json()).public === true;
  }
  if (!['GET','HEAD'].includes(options.method || 'GET') &&
      (typeof customerCheckoutEnabled === 'undefined' || !customerCheckoutEnabled)) {
    const session = await fetch('/api/admin/session', { cache: 'no-store', credentials: 'same-origin' });
    if (session.ok) {
      const state = await session.json();
      if (typeof state.csrf === 'string') headers.set('X-Admin-CSRF', state.csrf);
    }
  }
  return fetch(url, { ...options, headers, credentials: 'same-origin' });
}

async function showCheckout(ticket, total) {
  try {
    const policyRequest=fetch('/api/checkout/shipping-policy',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
    const response = await fetch('/api/checkout/shipping', { cache: 'no-store' });
    const policy=await policyRequest;
    if(ticket!==requestId||location.pathname!=='/cart')return;
    if(policy){customerShippingPolicy=policy;updateShippingEstimate();}
    if (!response.ok) return;
    const shippingConfig=await response.json();
    commerceV2=shippingConfig.commerceV2===true;
    window.MotifCommerceV2=commerceV2;window.dispatchEvent(new Event('motif-commerce-ready'));
    customerShippingPolicy=shippingConfig.policy||customerShippingPolicy;
    updateShippingEstimate();
    const {shippingFee,public:customerCheckout,trackingAvailable}=shippingConfig;
    customerCheckoutEnabled = customerCheckout === true;
    if (ticket !== requestId || location.pathname !== '/cart') return;
    postpaidCheckout=['merchant-postal','postpaid'].includes(shippingConfig.mode);
    $('postpaidAgreement').hidden=true;$('postpaidAgreement').querySelector('input').required=false;
    $('quoteShipping').textContent='محاسبه هزینه ارسال';
    if(shippingConfig.mode==='destination'||postpaidCheckout){
      destinationCheckout=true;destinationCities=shippingConfig.cities||{};
      const field=$('guestCheckout').elements.province;
      if(field.options.length<2)for(const province of shippingConfig.provinces){const o=el('option',province);o.value=province;field.append(o);}
      $('guestCheckout').hidden=false;$('quoteShipping').hidden=false;$('quoteShipping').disabled=!shippingConfig.ready;invalidateShipping();
      if(!shippingConfig.ready)$('checkoutShipping').textContent='تنظیمات ارسال هنوز در دسترس نیست؛ ثبت سفارش و پرداخت ممکن نیست.';
      document.querySelector('#cart .notice').textContent=postpaidCheckout?'رزرو اولیه ۳۰ دقیقه است. مبلغ کالا و شیوه پرداخت کرایه پیش از پرداخت اعلام می‌شود.':'رزرو کالا پس از ثبت سفارش انجام می‌شود. مبلغ کالا و ارسال پیش از پرداخت قطعی است.';
      if(customerCheckout&&!trackingAvailable){$('trackingChallenge').hidden=true;$('trackingVerify').hidden=true;$('trackingResult').textContent='پیگیری پیامکی هنوز فعال نشده است؛ شماره سفارش را نگه دارید.';}
      return;
    }
    destinationCheckout=false;
    if (!Number.isInteger(shippingFee)) {
      $('checkoutMessage').textContent = 'تعرفه ارسال هنوز تنظیم نشده است.';
      return;
    }
    $('checkoutShipping').textContent = 'ارسال ' + money(shippingFee) + ' · مبلغ نهایی ' + money(total + shippingFee);
    if (customerCheckout) {
      $('guestCheckout').querySelector(':scope > button.primary').textContent = 'پرداخت';
      document.querySelector('#cart .notice').textContent = 'افزودن به سبد کالا را رزرو نمی‌کند؛ رزرو موجودی هنگام ثبت سفارش انجام می‌شود.';
      if (!trackingAvailable) {
        $('trackingChallenge').hidden = true;
        $('trackingVerify').hidden = true;
        $('trackingResult').textContent = 'پیگیری پیامکی هنوز فعال نشده است؛ شماره سفارش را نگه دارید.';
      }
    }
    $('guestCheckout').hidden = false;
    updateCheckoutButton();
  } catch {}
}

let checkoutRequest;
$('guestCheckout').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector(':scope > button.primary');
  if (button.disabled || submittingOrder || !conditionsReady()) return;
  const items = cart.map(({ variantId, quantity }) => ({ variantId, quantity }));
  let body=commerceV2?shippingPayload():JSON.stringify({items,customer:Object.fromEntries(new FormData(form))});
  if(destinationCheckout){
    if(!shippingQuote||shippingQuote.body!==body){invalidateShipping();return;}
    if(postpaidCheckout&&!$('postpaidAgreement').querySelector('input').checked)return;
    body=JSON.stringify({...JSON.parse(body),shippingAcceptance:{tariffId:shippingQuote.tariffId,shippingFee:shippingQuote.shippingFee,totalPrice:shippingQuote.totalPrice,...(shippingQuote.shippingChargeMode?{shippingChargeMode:shippingQuote.shippingChargeMode,policyRevision:shippingQuote.policyRevision,termsAccepted:$('postpaidAgreement').querySelector('input').checked}:{})}});
  }
  if(conditionEntries.length)body=JSON.stringify({...JSON.parse(body),...conditionPayload()});
  submittingOrder=true;
  button.disabled = true;
  try {
    if (commerceV2) await window.MotifCustomer.current().catch(() => null);
    checkoutRequest = await MotifCheckoutState.request(body, sessionStorage);
    const response = await checkoutWrite('/api/checkout/orders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': checkoutRequest.key }, body,
    });
    const order = await response.json();
    if (!response.ok && order.conditionChanged) await renderCart();
    if (!response.ok) throw new Error(order.error || 'ثبت سفارش ممکن نیست.');
    const ordered = new Map(items.map(item => [item.variantId, item.quantity]));
    cart = cart.map(item => ({
      ...item, quantity: item.quantity - (ordered.get(item.variantId) || 0),
    })).filter(item => item.quantity > 0);
    saveCart();
    form.reset();
    const cardOrder = { number: order.orderNumber, publicNumber: order.publicNumber, key: checkoutRequest.key, total: order.totalPrice, expiry: order.expiresAt, commerceV2 };
    try { sessionStorage.setItem('motif-card-order', JSON.stringify(cardOrder)); } catch {}
    await presentPaymentOptions(cardOrder);
    MotifCheckoutState.complete(sessionStorage);
    checkoutRequest = undefined;
    $('checkoutMessage').textContent = 'شماره سفارش ' + (order.publicNumber || order.orderNumber) + ' · مبلغ ' + money(order.totalPrice);
    await loadCatalog();
  } catch (error) {
    if (destinationCheckout) invalidateShipping();
    $('checkoutMessage').textContent = error.message;
  } finally {
    submittingOrder=false;
    updateCheckoutButton();
  }
});

async function orderPaymentState(order) {
  const response = await checkoutWrite('/api/checkout/card-transfer/orders/' + encodeURIComponent(order.number) + '/options', {
    method:'POST', headers:{'Idempotency-Key':order.key}
  });
  // Earlier pilot installations expose only the account lookup.
  if (!response.ok && (response.status !== 404 || order.commerceV2 || commerceV2)) throw Error('order unavailable');
  const state = response.ok ? await response.json() : {legacy:true};
  if (!state.legacy) return {...order,...state};
  const account = await fetch('/api/checkout/card-transfer/account',{cache:'no-store'});
  return {...order,account:account.ok ? await account.json() : null};
}

let activeCardOrder;
async function presentPaymentOptions(saved) {
  if (!saved || paymentRequestOrder === saved.number) return;
  const version = ++onlinePaymentVersion;
  const choice=$('paymentChoice'), button=$('onlinePayment'), online=$('zibalChoice'), card=$('cardChoice');
  const form=$('cardReceipt'), invoice=$('orderInvoiceLink');
  const torob=$('torobChoice');
  if(torob){torob.checked=false;torob.disabled=true;torob.closest('label').hidden=true;}
  activeCardOrder=null;
  choice.hidden=true;form.hidden=true;button.disabled=true;button.onclick=null;
  online.checked=false;card.checked=false;
  invoice.href='/invoices/'+encodeURIComponent(saved.number);invoice.hidden=false;
  const note=text=>{ $('onlinePaymentStatus').textContent=text; };
  note('در حال بررسی روش‌های پرداخت سفارش…');
  const onlineMode = fetch('/api/payment/availability?orderId='+encodeURIComponent(saved.number),{
    cache:'no-store',headers:{'Idempotency-Key':saved.key}
  }).then(async response=>{
    if(response.ok)return response.json();
    console.warn('Online payment availability',response.status);
    return {};
  }).catch(()=>({}));
  try {
    const [order,mode]=await Promise.all([orderPaymentState(saved),onlineMode]);
    if(version!==onlinePaymentVersion)return;
    $('checkoutMessage').textContent='سفارش شماره '+(order.publicNumber||order.number)+' — مبلغ سفارش '+money(order.total);
    $('paymentOrderSummary').textContent='شماره سفارش '+(order.publicNumber||order.number)+' · مبلغ نهایی '+money(order.total);
    if(order.paid){note('پرداخت این سفارش تأیید شده است.');return;}
    if(order.awaitingReview){note('مدرک این سفارش در انتظار بررسی مدیر است.');return;}
    if(order.status==='CANCELED'){note('این سفارش بسته شده است.');return;}
    if(!order.hasPayment && !(Date.parse(order.expiry)>Date.now())){note('مهلت پرداخت پایان یافته است. وضعیت همین سفارش را پیگیری کنید.');return;}
    const canCard=Boolean(order.account && !order.hasPayment);
    const canOnline=Boolean(mode.live || mode.sandbox || mode.mock);
    const torobRequest=op=>checkoutWrite('/api/torobpay/'+op+'/'+encodeURIComponent(order.number),{
      method:'POST',headers:{'Idempotency-Key':order.key}
    });
    if(torob && !order.hasPayment && commerceV2){
      torob.onchange=()=>{form.hidden=true;button.hidden=false;button.disabled=!torob.checked;};
      torobRequest('eligible').then(r=>r.ok?r.json():null).then(data=>{
        if(data?.eligible!==true || version!==onlinePaymentVersion || paymentRequestOrder || form.querySelector('button').disabled && card.checked)return;
        torob.disabled=false;torob.closest('label').hidden=false;choice.hidden=false;
        if(!canCard&&!canOnline)note('روش پرداخت همین سفارش را انتخاب کنید.');
      }).catch(()=>{});
    }
    online.disabled=!canOnline;online.closest('label').hidden=!canOnline;
    card.disabled=!canCard;card.closest('label').hidden=!canCard;
    button.hidden=!canOnline;
    if(!canCard && !canOnline){note('فعلاً روش پرداخت فعالی برای این سفارش در دسترس نیست. شماره سفارش را نگه دارید و با فروشگاه تماس بگیرید.');return;}
    choice.hidden=false;
    note(mode.sandbox || mode.mock ? 'این پرداخت آزمایشی است.' : 'روش پرداخت همین سفارش را انتخاب کنید.');
    if(canCard){
      activeCardOrder=order;
      $('cardDestination').textContent=order.account.cardNumber+' · '+order.account.accountHolder+' · مبلغ '+money(order.total);
      form.querySelector('button').disabled=false;
    }
    card.onchange=()=>{form.hidden=!card.checked;button.hidden=card.checked;button.disabled=true;};
    online.onchange=()=>{form.hidden=true;button.hidden=false;button.disabled=!online.checked;};
    button.onclick=async()=>{
      if(button.disabled)return;
      if(torob?.checked && !torob.disabled){
        paymentRequestOrder=order.number;button.disabled=online.disabled=card.disabled=torob.disabled=true;
        note('در حال اتصال به ترب‌پی…');
        try {
          const response=await torobRequest('start');
          if(response.ok){
            const target=new URL((await response.json()).url);
            if(target.protocol==='https:' && /(^|\.)torobpay\.com$/.test(target.hostname)){
              location.assign(target.href);return;
            }
          }
        } catch {}
        note('وضعیت پرداخت مشخص نیست. پیش از هر اقدام، همین سفارش را پیگیری کنید.');
        return;
      }
      if(!online.checked)return;
      if(torob)torob.disabled=true;
      paymentRequestOrder=order.number;button.disabled=true;online.disabled=true;card.disabled=true;
      note('در حال دریافت پاسخ درگاه…');
      try {
        const response=await checkoutWrite('/api/payment/request/'+encodeURIComponent(order.number),{method:'POST',headers:{'Idempotency-Key':order.key}});
        const result=await response.json();
        if(response.ok && result.status==='OPEN' && (
          (mode.live || mode.sandbox) && /^https:\/\/gateway\.zibal\.ir\/start\/[1-9]\d{0,15}$/.test(result.url) ||
          mode.mock && /^\/api\/payment\/verify\?trackId=\d+$/.test(result.url)
        )) {location.assign(result.url);return;}
        if(result.status==='PAID'){note('پرداخت این سفارش قبلاً تأیید شده است.');return;}
        console.warn('Payment request',response.status,result.code || result.status || 'UNKNOWN');
      } catch {console.warn('Payment request response unavailable');}
      note('نتیجه پرداخت هنوز مشخص نیست. همین سفارش را پیگیری کنید و دوباره پرداخت نکنید.');
    };
  } catch {
    if(version===onlinePaymentVersion)note('بررسی وضعیت سفارش ممکن نشد. در همین مرورگر صفحه را دوباره باز کنید.');
  }
}
$('cardReceipt').addEventListener('submit', async event => {
  event.preventDefault();
  const submittedOrder = activeCardOrder;
  if (!submittedOrder) return;
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    if (!form.elements.receipt.files.length && !form.elements.bankTrackingCode.value.trim()) throw Error('تصویر رسید یا کد رهگیری بانکی لازم است.');
    const payload = new FormData(form);
    if (!form.elements.receipt.files.length) payload.delete('receipt');
    const url = '/api/checkout/card-transfer/orders/' + encodeURIComponent(submittedOrder.number) + '/receipt';
    const response = await checkoutWrite(url, { method: 'POST', headers: { 'Idempotency-Key': submittedOrder.key }, body: payload });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    form.reset();
    $('paymentChoice').hidden=true;
    $('onlinePaymentStatus').textContent='پرداخت در انتظار تأیید مدیر است.';
    $('cardReceiptStatus').textContent = 'مدرک ثبت شد؛ موجودی تا بررسی واریز واقعی و تصمیم مدیر نگه داشته می‌شود.';
    const invoice=el('a','مشاهده فاکتور · در انتظار تأیید مدیر');invoice.href='/invoices/'+encodeURIComponent(submittedOrder.number);$('cardReceiptStatus').append(document.createElement('br'),invoice);
    $('cardReceiptStatus').append(el('p','مدیر تا یک ساعت پس از ثبت مدرک، واریز را بررسی می‌کند.'));
    activeCardOrder = undefined;
  } catch (error) {
    $('cardReceiptStatus').textContent = error.message || 'ارسال رسید ممکن نیست.';
  } finally { button.disabled = !activeCardOrder; }
});

let trackingChallengeId;
const trackingLabels = {
  PENDING: 'ثبت‌شده', PAID: 'در صف آماده‌سازی', PROCESSING: 'در حال آماده‌سازی', READY: 'آماده ارسال',
  SHIPPED: 'ارسال‌شده', DELIVERED: 'تحویل‌شده', CANCELED: 'لغوشده',
};
const trackingDigits = value => value.trim().replace(/[۰-۹٠-٩]/g, digit =>
  String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)));

function submitTracking(id, path, payload, display) {
  $(id).addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    $('trackingOutcome').hidden=true;
    $('trackingOutcome').replaceChildren();
    if(id==='trackingChallenge'){trackingChallengeId=undefined;$('trackingVerify').hidden=true;}
    try {
      const response = await fetch('/api/checkout/tracking/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(form.elements)),
      });
      if (response.status === 404) throw Error('پیگیری پیامکی هنوز فعال نشده است.');
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      display(data, form);
    } catch (error) { $('trackingResult').textContent = error.message; }
    finally { button.disabled = false; }
  });
}

submitTracking('trackingChallenge', 'challenge', fields => ({
  orderNumber: fields.orderNumber.value.trim(), phone: trackingDigits(fields.phone.value),
}), data => {
  trackingChallengeId = data.challengeId;
  $('trackingVerify').hidden = false;
  $('trackingVerify').reset();
  $('trackingResult').textContent = 'اگر شماره سفارش و موبایل مطابقت داشته باشند و محدودیت ارسال پر نشده باشد، کد تأیید ارسال می‌شود. پس از ۶۰ ثانیه می‌توانید دوباره درخواست کنید.';
});

submitTracking('trackingVerify', 'verify', fields => ({
  challengeId: trackingChallengeId, code: trackingDigits(fields.code.value),
}), (order, form) => {
  const outcome=$('trackingOutcome');
  const heading=el('h2','وضعیت سفارش');heading.id='trackingOutcomeTitle';
  const number=el('bdi',order.publicNumber||order.orderNumber);number.dir='ltr';
  const reference=el('p','شماره سفارش: ');reference.append(number);
  outcome.replaceChildren(heading,reference,
    el('p','تاریخ سفارش: '+new Date(order.createdAt).toLocaleString('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'medium',timeStyle:'short'})),
    el('p','مرحله سفارش: '+(trackingLabels[order.status]||'در حال بررسی')),
    el('p','پرداخت: '+order.paymentState),el('p','مبلغ نهایی: '+money(order.totalPrice)));
  if(order.shipmentTrackingCode)outcome.append(el('p','کد رهگیری مرسوله: '+order.shipmentTrackingCode));
  if (order.invoiceAvailable) {
    const link=el('a','مشاهده فاکتور');link.href='/invoices/'+encodeURIComponent(order.orderNumber);outcome.append(link);
  }
  $('trackingResult').textContent='احراز هویت انجام شد؛ نتیجه سفارش در بخش زیر نمایش داده می‌شود.';
  outcome.hidden=false;outcome.focus();
  form.hidden = true;
  form.reset();
  trackingChallengeId = undefined;
});

async function restorePilotOrder() {
  if (location.pathname !== '/cart' && !location.pathname.startsWith('/products/')) return;
  try {
    const config = await fetch('/api/checkout/shipping',{cache:'no-store',credentials:'same-origin'});
    if (!config.ok) return;
    const settings = await config.json();
    customerCheckoutEnabled = settings.public === true;
    if (customerCheckoutEnabled && settings.commerceV2) {
      if (location.pathname !== '/cart') return;
      let saved;
      try { saved=JSON.parse(sessionStorage.getItem('motif-card-order')); } catch {}
      const preferred=saved?.number && /^[0-9a-f-]{36}$/i.test(saved.number)
        ? '?order='+encodeURIComponent(saved.number) : '';
      const response=await fetch('/api/checkout/orders/current'+preferred,{cache:'no-store',credentials:'same-origin'});
      if (!response.ok) throw Error('recovery unavailable');
      const order=await response.json();
      if (order) {
        recoveredPilotOrder=order;
        try { sessionStorage.setItem('motif-card-order',JSON.stringify(order)); } catch {}
      } else if (saved?.number) await presentPaymentOptions(saved);
      return;
    }
    if (customerCheckoutEnabled) return;
    const response = await fetch('/api/payment/pilot-order', { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return;
    const order = await response.json();
    if (!order.number || !order.key || !Number.isInteger(order.total) || !Array.isArray(order.items)) return;
    if (order.status !== 'PENDING' && !order.paid) return;
    recoveredPilotOrder = order;
  } catch { $('onlinePaymentStatus').textContent='بازیابی وضعیت سفارش فعلاً ممکن نشد؛ صفحه را تازه‌سازی کنید. سفارش جدید ثبت نکنید.'; }
}

async function refreshTrackingAvailability() {
  let available = false;
  try { const r = await fetch('/api/checkout/tracking/availability', { cache: 'no-store' });
    if (r.ok) available = (await r.json()).available === true;
  } catch {}
  $('trackingChallenge').hidden = !available;
  $('trackingVerify').hidden = true;
  $('trackingResult').textContent = available
    ? 'شماره سفارش و موبایل ثبت‌شده را وارد کنید. کد ۵ دقیقه اعتبار دارد و حداکثر ۵ بار قابل بررسی است.'
    : 'پیگیری پیامکی هنوز فعال نشده است؛ شماره سفارش را نگه دارید و از راه‌های تماس فروشگاه پیگیری کنید.';
}
void refreshTrackingAvailability();

function updateShippingEstimate(quote) {
 const policy=customerShippingPolicy;if(!policy)return;
 const f=$('guestCheckout').elements,select=document.querySelector('[aria-label="روش ارسال"]');
 const normal=s=>s.trim().replace(/[يى]/g,'ی').replace(/ك/g,'ک');
 const courier=select?.value==='COORDINATED_COURIER',karaj=normal(f.province.value)==='البرز'&&normal(f.city.value)==='کرج';
 const tehran=normal(f.province.value)==='تهران'&&normal(f.city.value)==='تهران';
 const method=courier?(karaj?'ارسال فوری کرج':'ارسال فوری تهران'):'پست ویژه';
 const threshold=quote?.freeShippingThreshold??(courier?(karaj?policy.karajFreeThreshold:policy.tehranFreeThreshold):policy.postalFreeThreshold);
 const alwaysFree=threshold===0;
 const panel=$('freeShippingProgress');
  panel.hidden=!cartNetGoodsTotal||!Number.isInteger(threshold)||threshold<0||(courier&&!karaj&&!tehran);
 if(!panel.hidden){
  const meter=$('freeShippingMeter');
  const remaining=quote?.remainingForFreeShipping??Math.max(0,threshold-cartNetGoodsTotal);
  $('freeShippingPercent').textContent=fa(alwaysFree?100:Math.min(100,Math.floor(100*(threshold-remaining)/threshold)))+'٪';
  meter.max=alwaysFree?1:threshold;meter.value=alwaysFree?1:threshold-remaining;
  $('freeShippingText').textContent=alwaysFree?method+' · ارسال رایگان برای همه سفارش‌ها':remaining?method+' · '+'تا ارسال رایگان '+money(remaining)+' باقی مانده است':method+' · سفارش شما مشمول ارسال رایگان شد';
 }
 const eta=quote?.eta||(courier?'':normal(f.province.value)==='البرز'?policy.postalLocalEta:policy.postalEta);
 $('shippingEta').textContent=eta?'زمان تقریبی: '+eta:'';
 $('courierContact').hidden = commerceV2 && !courier;
}
