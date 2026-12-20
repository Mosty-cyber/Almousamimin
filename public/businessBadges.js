(()=>{
'use strict';
let scheduled=false,busy=false,again=false;
function clear(el){el.classList.remove('business-vip','business-premium');el.querySelector(':scope > .business-badge')?.remove();}
function paint(el,plan){clear(el);if(!['vip','premium'].includes(plan))return;el.classList.add('business-'+plan);if(el.dataset.businessKind==='name'){const badge=document.createElement('span');badge.className='business-badge';badge.textContent=plan==='vip'?'👑 VIP':'💎 PREMIUM';el.appendChild(badge);}}
async function refresh(){scheduled=false;if(busy){again=true;return;}busy=true;try{const nodes=[...document.querySelectorAll('[data-business-id]')];const ids=[...new Set(nodes.map(el=>Number(el.dataset.businessId)))];for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100);const r=await fetch('/api/business/badges',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:batch}),cache:'no-store'});if(!r.ok)throw Error('badges');const plans=await r.json();for(const el of nodes){const id=Number(el.dataset.businessId);if(el.isConnected&&batch.includes(id))paint(el,plans[id]);}}}catch{document.querySelectorAll('[data-business-id]').forEach(clear);}finally{busy=false;if(again){again=false;queue();}}}
function queue(){if(!scheduled){scheduled=true;setTimeout(refresh,80);}}
window.businessDecorate=(el,user,kind)=>{clear(el);delete el.dataset.businessId;delete el.dataset.businessKind;const id=Number(user.sender_id??user.id);if(!Number.isSafeInteger(id)||id<1)return;el.dataset.businessId=String(id);el.dataset.businessKind=kind;queue();};
setInterval(refresh,30000);window.addEventListener('focus',queue);
})();
