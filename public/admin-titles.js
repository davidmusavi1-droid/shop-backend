"use strict";
// Shared defaults, with optional per-browser edits. No product data in storage.
(() => {
  const groups = [
    ["نیم‌زیپ", [
      "نیم‌زیپ #", "نیم‌زیپ ورزشی #", "بلوز نیم‌زیپ #", "بلوز ورزشی نیم‌زیپ #",
      "بلوز نیم‌زیپ ورزشی #",
      "گرمکن نیم‌زیپ #", "تیشرت آستین بلند نیم‌زیپ #", "نیم‌زیپ دویدن #",
      "نیم‌زیپ کوهنوردی #", "پلار نیم‌زیپ #", "بلوز پلار #", "بلوز پلار نیم‌زیپ #",
      "نیم‌زیپ توکرکی #", "نیم‌زیپ زمستانی #",
      "نیم‌زیپ تابستانه کوهنوردی #", "دورس نیم‌زیپ #", "سویشرت نیم‌زیپ #",
      "بافت نیم‌زیپ #", "پلیور نیم‌زیپ #", "نیم‌زیپ یقه ایستاده #",
      "نیم‌زیپ # اولد مانی", "نیم‌زیپ # ورزشی",
      "نیم‌زیپ # کوهنوردی", "تیشرت نیم‌زیپ # آستین بلند", "گرمکن ورزشی نیم‌زیپ #"
    ]],
    ["بادگیر", [
      "بادگیر #", "بادگیر ورزشی #", "بادگیر # ورزشی", "بادگیر کوهنوردی #",
      "بادگیر کلاه‌دار #", "بادگیر # کلاه‌دار", "بادگیر سبک #", "بادگیر # فوق سبک",
      "بادگیر # دوچرخه‌سواری", "بادگیر # مناسب دویدن", "بادگیر # اروپایی",
      "بادگیر # ضد آب", "بادگیر # دو رنگ", "بادگیر # تمام‌زیپ"
    ]],
    ["کاپشن", [
      "کاپشن #", "کاپشن سبک #", "کاپشن # سبک", "کاپشن بهاره #", "کاپشن # بهاره",
      "کاپشن پاییزه #", "کاپشن # پاییزه", "کاپشن # زمستانی", "کاپشن بادگیر #",
      "کاپشن ورزشی #", "کاپشن کوهنوردی #", "کاپشن # کلاه‌دار", "کاپشن کار #",
      "کاپشن # اروپایی", "کاپشن سبک کلاه‌دار #", "کاپشن # یقه ایستاده"
    ]],
    ["شلوار", [
      "شلوار کار #", "شلوار کار کتان #", "شلوار کار چند جیب #", "شلوار کار مهندسی #",
      "شلوار کار صنعتی #", "شلوار کارگو #", "شلوار کوهنوردی #", "شلوار ورزشی #",
      "شلوار کتان #", "شلوار جین #", "شلوار اسلش #"
    ]],
    ["دورس و سویشرت", [
      "دورس #", "دورس # یقه گرد", "دورس # توکرکی", "سویشرت # تمام‌زیپ",
      "سویشرت # کلاه‌دار", "هودی #", "پلار # تمام‌زیپ", "بلوز ورزشی #"
    ]]
  ];
  const clean = s => s.trim().replace(/\s+/g, " ");
  const key = s => s.toLowerCase().replace(/ك/g,"ک").replace(/[يى]/g,"ی")
    .replace(/[\s‌‍ـ\u064b-\u065f]/g,"").replace(/نیمزیپی/g,"نیمزیپ");
  const genders = ["مردانه","زنانه","یونیسکس","بچگانه"];
  const defaults = new Map();
  for (const [category, phrases] of groups) {
    for (const phrase of phrases) for (const suffix of [" استوک",""]) {
      for (const gender of genders) {
        const text = phrase.replace("#", gender) + suffix;
        defaults.set(key(text), { text, category, active:true });
      }
    }
  }
  function search(rows, query) {
    const q = key(query);
    const words = clean(query).split(" ").map(key);
    return rows.filter(r => {
      const k = key(r.text);
      return k.includes(q) || words.every(w => k.includes(w));
    }).sort((a,b) => Number(key(b.text).startsWith(q)) - Number(key(a.text).startsWith(q)));
  }
  function compose(base, brand, model) {
    const b = clean(brand), m = clean(model);
    const repeated = b && (key(m) === key(b) || m.toLowerCase().startsWith(b.toLowerCase()+" "));
    return [base, repeated ? "" : b, m].filter(Boolean).join(" ");
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { defaults, search, compose, key };
    return;
  }
  const storageKey = "motif.admin.title-bank.v1";
  const categories = [...groups.map(g=>g[0]), "سایر"];
  const builtins = Array.from(defaults.values());
  let rows = builtins, storageError = false;
  function validate(data) {
    if (!Array.isArray(data) || !data.length || data.length > 2000) throw Error();
    const seen = new Set();
    return data.map(({text,category,active}) => {
      text = clean(text);
      const k = key(text);
      if (!k || text.length > 120 || seen.has(k) || !categories.includes(category)
          || typeof active !== "boolean" || /[<>\u202a-\u202e\u2066-\u2069]/.test(text)) throw Error();
      seen.add(k);
      return {text,category,active};
    });
  }
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved !== null) rows = validate(JSON.parse(saved));
  } catch { storageError = true; }
  function node(tag, text = "") {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  }
  function action(text, fn) {
    const b = node("button",text);
    b.type = "button";
    b.className = "btn btn-outline-secondary btn-sm";
    b.onclick = fn;
    return b;
  }
  function manage(refresh) {
    const modal = node("dialog");
    modal.dir = "rtl";
    modal.style.cssText = "width:min(95vw,680px);border:0;border-radius:14px;padding:18px";
    const filter = node("input"), category = node("select"), entry = node("input");
    const count = node("p"), results = node("div"), message = node("p");
    message.setAttribute("role","status");
    filter.placeholder = "جست‌وجو در همهٔ عبارت‌ها";
    entry.placeholder = "عبارت بدون برند و مدل";
    entry.maxLength = 120;
    for (const c of categories) category.append(new Option(c,c));
    category.setAttribute("aria-label","دستهٔ عبارت");
    for (const n of [filter,entry,category]) n.className = "form-control my-2";
    results.style.cssText = "max-height:38vh;overflow:auto";
    let editing;
    function reset() {
      editing = null;
      entry.value = "";
      save.textContent = "افزودن عبارت";
    }
    function persist(next) {
      let valid;
      try { valid = validate(next); }
      catch { message.textContent = "عبارت تکراری، خالی یا نامعتبر است یا فایل ساختار معتبری ندارد."; return; }
      try { localStorage.setItem(storageKey,JSON.stringify(valid)); }
      catch { message.textContent = "ذخیره در مرورگر ممکن نشد. تغییری اعمال نشد."; return; }
      storageError = false;
      rows = valid;
      message.textContent = "در این مرورگر ذخیره شد.";
      reset();
      render();
    }
    const save = action("افزودن عبارت", () => {
      const r = {text:entry.value, category:category.value, active:editing?.active ?? true};
      persist(editing ? rows.map(x=>x===editing?r:x) : [r,...rows]);
    });
    function render() {
      const matches = search(rows,filter.value);
      count.textContent = matches.length.toLocaleString("fa-IR")+" عبارت از "+rows.length.toLocaleString("fa-IR");
      results.replaceChildren();
      for (const r of matches) {
        const line = node("div");
        line.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;border-bottom:1px solid #ddd;padding:6px";
        const label = node("span", r.text+" · "+r.category);
        label.style.flex = "1 1 190px";
        line.append(label,action("ویرایش",()=>{
          editing = r;
          entry.value = r.text;
          category.value = r.category;
          save.textContent = "ذخیرهٔ ویرایش";
          entry.focus();
        }),action(r.active?"غیرفعال کردن":"فعال کردن",()=>{
          persist(rows.map(x=>x===r?{...x,active:!x.active}:x));
        }));
        results.append(line);
      }
    }
    filter.oninput = render;
    const file = node("input");
    file.type = "file";
    file.accept = ".json";
    file.hidden = true;
    file.onchange = async () => {
      try {
        const f = file.files[0];
        if (!f || f.size > 2000000) throw Error();
        const data = validate(JSON.parse(await f.text()));
        if (confirm("بانک فعلی این مرورگر با فایل انتخابی جایگزین شود؟")) persist(data);
      } catch { message.textContent = "فایل بانک معتبر نیست."; }
      file.value = "";
    };
    modal.append(action("بستن",()=>modal.close()),node("h3","بانک عبارت‌های عنوان"),
      node("p","تغییرات فقط در این مرورگر می‌ماند. برای انتقال یا پشتیبان‌گیری خروجی بگیرید."),
      action("خروجی بانک",()=>{
        const a = node("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(rows)],{type:"application/json"}));
        a.download = "motif-titles.json";
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }),file,action("ورود فایل",()=>file.click()),action("بازگشت به بانک اولیه",()=>{
        if (confirm("تغییرات محلی با بانک اولیه جایگزین شود؟")) persist(builtins);
      }),entry,category,save,action("انصراف از ویرایش",reset),message,filter,count,results);
    if (storageError) message.textContent = "بارگذاری بانک محلی ممکن نشد. بانک اولیه نمایش داده می‌شود.";
    document.body.append(modal);
    modal.onclose = () => { modal.remove(); refresh(); };
    render();
    modal.showModal();
  }
  const root = document.getElementById("productFields");
  function attach() {
    const field = k => root.querySelector('[data-key="'+k+'"]');
    const title = field("title"), brand = field("brand"), model = field("modelName");
    if (title?.dataset.hasBank) return;
    controller?.abort();
    if (!title || !brand || !model) return;
    controller = new AbortController();
    title.dataset.hasBank = "1";
    title.autocomplete = "off";
    const host = title.closest("label");
    const wrap = node("div"), list = node("div"), note = node("small");
    wrap.className = "col-12 col-md-6";
    host.before(wrap);
    wrap.append(host,list);
    host.style.width = "100%";
    list.style.cssText = "max-height:220px;overflow:auto;display:none";
    list.id = "title-choices";
    list.setAttribute("role","listbox");
    list.setAttribute("aria-label","پیشنهاد عنوان");
    title.setAttribute("role","combobox");
    title.setAttribute("aria-controls",list.id);
    title.setAttribute("aria-autocomplete","list");
    let base = "", auto = "", selected = -1, changing = false;
    function close() {
      list.style.display = "none";
      title.setAttribute("aria-expanded","false");
      title.removeAttribute("aria-activedescendant");
      selected = -1;
    }
    function sync() {
      if (!base || title.value !== auto) return;
      auto = compose(base,brand.value,model.value);
      title.value = auto;
      changing = true;
      try { title.dispatchEvent(new Event("input",{bubbles:true})); }
      finally { changing = false; }
    }
    function choose(text) {
      base = text;
      auto = title.value;
      sync();
      note.textContent = "برند و مدل خودکار اضافه می‌شوند. ویرایش دستی عنوان این اتصال را قطع می‌کند.";
      title.focus();
      close();
    }
    function show(all=false) {
      close();
      list.replaceChildren();
      if (!all && (!title.value.trim() || base)) return;
      for (const r of search(rows.filter(x=>x.active),all?"":title.value)) {
        const option = node("div",r.text);
        option.id = "title-choice-"+list.childElementCount;
        option.setAttribute("role","option");
        option.style.cssText = "padding:9px;cursor:pointer;border-bottom:1px solid #ccc";
        option.onmousedown = e=>e.preventDefault();
        option.onclick = ()=>choose(r.text);
        list.append(option);
      }
      if (list.childElementCount) {
        list.style.display = "block";
        title.setAttribute("aria-expanded","true");
      }
    }
    title.addEventListener("input",()=>{
      if (changing) return;
      base = "";
      note.textContent = "";
      show();
    });
    title.addEventListener("focus",()=>show());
    title.addEventListener("keydown",e=>{
      if (e.isComposing) return;
      if (e.key==="Escape") { close(); return; }
      if (e.key==="Enter" && selected>=0) {
        e.preventDefault();
        list.children[selected].click();
        return;
      }
      if (!["ArrowDown","ArrowUp"].includes(e.key)) return;
      if (list.style.display==="none") show(!title.value);
      const n = list.children.length;
      if (!n || list.style.display==="none") return;
      e.preventDefault();
      const old = list.children[selected];
      if (old) { old.style.background=""; old.setAttribute("aria-selected","false"); }
      selected = e.key==="ArrowDown" ? (selected+1)%n : selected<=0?n-1:selected-1;
      const current = list.children[selected];
      current.style.background = "rgba(60,140,200,.22)";
      current.setAttribute("aria-selected","true");
      title.setAttribute("aria-activedescendant",current.id);
      current.scrollIntoView({block:"nearest"});
    });
    for (const n of [brand,model]) n.addEventListener("input",sync);
    const outside = e=>{
      if (!wrap.contains(e.target)) close();
    };
    for (const event of ["pointerdown","focusin"]) {
      // Listen on the durable editor rather than retaining previous forms.
      root.addEventListener(event,outside,{signal:controller.signal});
    }
    wrap.append(action("همهٔ عبارت‌ها",()=>{ title.focus(); show(true); }),
      action("مدیریت بانک",()=>{ close(); manage(close); }),
      node("br"),node("small","گروه پوشاک، وضعیت و ویژگی‌ها را با خود لباس تطبیق دهید. "),note);
    close();
  }
  let controller;
  if (root) {
    new MutationObserver(attach).observe(root,{childList:true});
    attach();
  }
})();
