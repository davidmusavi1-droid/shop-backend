'use strict';
(() => {
  const decorate = root => {
    if (!(root instanceof Element)) return;
    const apply = (selector, classes) => {
      const nodes = [...root.querySelectorAll(selector)];
      if (root.matches(selector)) nodes.push(root);
      nodes.forEach(node => node.classList.add(...classes.split(' ')));
    };
    apply('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea','form-control');
    apply('select','form-select');
    apply('button','btn');
    apply('button.primary,.btn.primary','btn-primary');
    apply('.panel,.stat,.product-card,.card','card');
    apply('table','table table-vcenter');
  };
  decorate(document.documentElement);
  const observer = new MutationObserver(records => records.forEach(r=>r.addedNodes.forEach(decorate)));
  observer.observe(document.body,{childList:true,subtree:true});
  const nav=document.createElement('nav');
  nav.className='preview-switch';
  nav.setAttribute('aria-label','محرر محصولات');
  const links=[['/tabler-preview/','محصولات و گونه‌ها'],['/tabler-preview/dossiers','پرونده، تأیید و انتشار']];
  for(const [href,label] of links){
    const a=document.createElement('a');a.href=href;a.textContent=label;a.className='btn btn-outline-primary';nav.append(a);
  }
  document.body.prepend(nav);
})();
