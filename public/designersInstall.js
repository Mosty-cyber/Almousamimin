/* Designers install v1 */
(function installUI(){
  const mode=matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)');
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  let promptEvent, installed=false, button, panel;
  function sync(){
    if(!button)return;
    button.hidden=installed || mode.matches || !!navigator.standalone;
    if(button.hidden && panel.open) panel.close();
  }
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault(); promptEvent=e; sync();
  });
  window.addEventListener('appinstalled',()=>{installed=true;promptEvent=null;sync()});
  mode.addEventListener?.('change',sync);
  function init(){
    if(document.getElementById('designersInstall'))return;
    const closeMenu=document.querySelector('#menu #closeMenu');
    const container=document.querySelector('.container');
    button=document.createElement('button');
    button.type='button';
    button.id='designersInstall';
    button.innerHTML='<span aria-hidden="true">⇩</span> تثبيت تطبيق المصممين';
    panel=document.createElement('dialog');
    panel.id='designersInstallHelp';
    panel.dir='rtl';
    panel.setAttribute('aria-labelledby','designersInstallTitle');
    panel.innerHTML='<img src="/images/icon-192.png" width="60" height="60" alt=""><h2 id="designersInstallTitle">تثبيت المصممين</h2><ol></ol><p>إذا فتحت الرابط من داخل تطبيق آخر، افتحه أولاً في المتصفح. تحتاج المحادثات إلى اتصال بالإنترنت.</p><button type="button">إغلاق</button>';
    const steps=apple ? ['افتح الموقع في Safari على جهازك.','اضغط «مشاركة» ↑، أو افتح قائمة المزيد ثم «مشاركة».','اختر «إضافة إلى الشاشة الرئيسية». إذا لم تجدها، افتح «تعديل الإجراءات».','فعّل «فتح كتطبيق ويب» إذا ظهر، ثم اضغط «إضافة».'] :
    /Android/i.test(navigator.userAgent) ? ['افتح الموقع في Chrome في نافذة عادية.','اضغط قائمة ⋮ ثم «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».','اختر «تثبيت» إذا ظهر الخيار وأكّد العملية. قد يتاح اختصار فقط.'] :
    ['افتح الموقع في Chrome أو Edge.','اضغط رمز التثبيت في شريط العنوان أو ابحث عن خيار تثبيت الموقع في القائمة.','إذا لم يظهر الخيار، جرّب فتح الرابط من هاتفك.'];
    for(const step of steps){
      const row=document.createElement('li');row.textContent=step;panel.querySelector('ol').append(row);
    }
    panel.querySelector('button').onclick=()=>panel.close();
    document.body.append(panel);
    button.onclick=async e=>{
      e.stopPropagation();
      if(promptEvent){
        const choice=promptEvent;promptEvent=null;
        try {await choice.prompt();return;}catch{}
      }
      if(!button.hidden && !panel.open)panel.showModal();
    };
    sync();
    if(closeMenu)closeMenu.before(button);
    else if(container)container.append(button);
    else (document.querySelector('.sidebar')||document.body).append(button);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
