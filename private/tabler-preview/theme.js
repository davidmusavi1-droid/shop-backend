'use strict';
(() => {
  let mode='dark';
  try { const saved=localStorage.getItem('tabler-theme'); if(['light','dark'].includes(saved))mode=saved; } catch {}
  document.documentElement.setAttribute('data-bs-theme',mode);
  window.MotifAppearance={
    get:()=>document.documentElement.getAttribute('data-bs-theme'),
    toggle(){
      const selected=this.get()==='dark'?'light':'dark';
      document.documentElement.setAttribute('data-bs-theme',selected);
      try{localStorage.setItem('tabler-theme',selected)}catch{}
      document.querySelectorAll('[data-appearance]').forEach(b=>{
        b.textContent=selected==='dark'?'☀ حالت روشن':'☾ حالت شب';
        b.setAttribute('aria-label',b.textContent);
      });
    }
  };
})();
