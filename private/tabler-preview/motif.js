'use strict';
(() => {
  function enhance(root){
    if(!root)return root;
    const apply=(selector,classes)=>{
      const nodes=[...root.querySelectorAll(selector)];
      if(root.matches?.(selector))nodes.push(root);
      nodes.forEach(n=>n.classList.add(...classes.split(' ')));
    };
    apply('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea','form-control');
    apply('select','form-select');
    apply('input[type=checkbox],input[type=radio]','form-check-input');
    root.querySelectorAll('input[type=checkbox],input[type=radio]').forEach(n=>n.classList.remove('form-control'));
    apply('.grid','row');
    root.querySelectorAll('.grid > label,.grid > fieldset').forEach(n=>n.classList.add('col-12','col-md-6'));
    apply('.form-section>summary','card-header');
    apply('.form-section>.grid','card-body');
    apply('button','btn');
    apply('button.primary','btn-primary');
    apply('.panel,.form-section,.stat','card');
    apply('.badge.warning','bg-yellow-lt');
    apply('.badge:not(.warning)','bg-blue-lt');
    apply('.steps>li','step-item');
    apply('.nav-button','nav-link');
    return root;
  }
  function table(container){
    if(!container||!container.querySelector(':scope > tr'))return;
    const rows=[...container.children];
    const t=document.createElement('table');t.className='table table-vcenter';
    const head=t.createTHead().insertRow();
    for(const text of ['تصویر','محصول و کد','قیمت','گرید و موجودی','وضعیت','عملیات']){
      const th=document.createElement('th');th.scope='col';th.textContent=text;head.append(th);
    }
    const body=t.createTBody();body.append(...rows);
    container.replaceChildren(t);
    container.classList.add('table-responsive','card');
  }
  function row(card){
    const tr=document.createElement('tr');tr.className='motif-product-row';
    for(const child of [...card.children]){
      const td=tr.insertCell();td.append(child);
    }
    return enhance(tr);
  }
  function editor(){
    enhance(document.getElementById('editor'));
    document.querySelectorAll('#steps li').forEach(li=>{
      li.classList.toggle('active',Boolean(li.querySelector('[aria-current=step]')));
    });
    const approve=document.getElementById('approveDossier');
    const open=document.getElementById('openC22');
    if(approve)approve.disabled=!open||open.closest('[hidden]')!==null;
  }
  function render(){
    for(const id of ['stats','quickActions','recent','list'])enhance(document.getElementById(id));
    table(document.getElementById('recent'));table(document.getElementById('list'));
  }
  window.MotifTabler={enhance,row,render,editor};
  enhance(document.body);
  document.querySelectorAll('[data-appearance]').forEach(b=>{
    b.textContent=window.MotifAppearance.get()==='dark'?'☀ حالت روشن':'☾ حالت شب';
    b.onclick=()=>window.MotifAppearance.toggle();
  });
  const approve=document.getElementById('approveDossier');
  if(approve)approve.onclick=()=>document.getElementById('openC22')?.click();
  const drawer=document.getElementById('drawerNav');
  function fillDrawer(){
    if(!drawer)return;
    drawer.replaceChildren();
    document.querySelectorAll('#desktopNav .nav-button, #nav [data-page]').forEach(original=>{
      const clone=original.cloneNode(true);
      clone.onclick=()=>{original.click();document.querySelector('#previewDrawer [data-bs-dismiss]')?.click()};
      drawer.append(clone);
    });
  }
  document.addEventListener('DOMContentLoaded',()=>{
    document.querySelectorAll('.preview-switch>a').forEach(a=>a.hidden=true);
    const top=document.querySelector('.topbar');
    if(top){const back=document.createElement('button');back.type='button';back.className='btn';back.textContent='بازگشت به داشبورد';back.onclick=()=>window.MotifAdminNavigate('dashboard');top.append(back);}
    const initial=location.hash.slice(1);if(['orders','shipping','dossiers','appearance'].includes(initial))window.MotifAdminNavigate(initial);
    window.addEventListener('hashchange',()=>{const v=location.hash.slice(1);if(['orders','shipping','dossiers','appearance'].includes(v))window.MotifAdminNavigate(v);});
    document.querySelector('.mobile-menu')?.addEventListener('click',fillDrawer);
    fillDrawer();render();editor();
    const dossier=document.querySelector('.layout #main');
    if(dossier){
      // The existing dossier renderer replaces its root HTML. Adapt only that view.
      new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(n=>{
        if(n instanceof Element)enhance(n);
      }))).observe(dossier,{childList:true,subtree:true});
      enhance(dossier);
    }
  },{once:true});
})();
