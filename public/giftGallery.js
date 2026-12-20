'use strict';
(()=>{
const toast=document.createElement('div');toast.className='gift-toast';toast.setAttribute('role','status');toast.hidden=true;document.body.append(toast);
let timer;
socket.on('business-gift-received',data=>{
 if(typeof data?.name!=='string'||typeof data?.emoji!=='string')return;
 toast.textContent=data.emoji+' وصلت إليك هدية: '+data.name;toast.hidden=false;
 clearTimeout(timer);timer=setTimeout(()=>{toast.hidden=true;},5000);
});
})();
