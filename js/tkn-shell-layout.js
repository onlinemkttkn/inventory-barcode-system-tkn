(() => {
  'use strict';
  if(window.TKNShellLayout)return;
  const publicPages=Object.freeze(['index.html','offline.html']);
  const printPages=Object.freeze(['receipt.html','phase-9-2-reprint-receipt.html','sales-return-receipt.html']);
  const page=(location.pathname.split('/').pop()||'index.html').toLowerCase(),eligible=!publicPages.includes(page)&&!printPages.includes(page);
  function hasStoredUser(){
    try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(/^sb-.+-auth-token$/.test(key||'')){try{const session=JSON.parse(localStorage.getItem(key)||'null');if(session?.user?.id)return true;}catch{}}}}catch{}
    return false;
  }
  function reserve(authenticated=false){
    if(!eligible||!authenticated&&!hasStoredUser())return false;
    document.documentElement.classList.add('tkn-shell-reserved');return true;
  }
  function release(){document.documentElement.classList.remove('tkn-shell-reserved');}
  window.TKNShellLayout=Object.freeze({publicPages,printPages,reserve,release});
  // Reserve geometry only. Permission-dependent menus are mounted after access checks.
  reserve();
})();
