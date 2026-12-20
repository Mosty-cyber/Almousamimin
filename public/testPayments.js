(()=>{
'use strict';
const el=id=>document.getElementById(id),panel=el('testPaymentPanel');
const product=el('testPaymentProduct'),create=el('testPaymentCreate'),refresh=el('testPaymentRefresh'),orders=el('testPaymentOrders'),status=el('testPaymentStatus');
let catalog=[],busy=false,pendingRequest=null;
const path='/api/business/test-payments';
const labels={pending:'قيد الانتظار',succeeded:'نجاح تجريبي',failed:'فشل تجريبي',cancelled:'ملغى'};
const money=cents=>`$${(cents/100).toFixed(2)}`;
async function api(url,body){const r=await fetch(url,{cache:'no-store',credentials:'same-origin',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Business-Action':'1'},body:JSON.stringify(body)}:{})});if(!r.ok){const e=new Error('request failed');e.status=r.status;throw e;}return r.json();}
function say(t){status.textContent=t;}
function setBusy(v){busy=v;create.disabled=v;refresh.disabled=v;product.disabled=v;orders.querySelectorAll('button').forEach(b=>b.disabled=v);}
function render(items){orders.replaceChildren();for(const o of items){const item=document.createElement('article');item.className='test-order';const title=document.createElement('h4');title.textContent=`${catalog.find(p=>p.id===o.product_id)?.label||o.product_id} — ${money(o.amount_cents)}`;const detail=document.createElement('p');detail.textContent=`${labels[o.status]} · ${new Date(o.created_at).toLocaleString('ar')} · طلب تجريبي`;const ref=document.createElement('p');ref.textContent=o.id;item.append(title,detail,ref);if(o.status==='pending'){const actions=document.createElement('div');actions.className='test-actions';for(const [outcome,label,cls] of [['succeeded','محاكاة نجاح','success'],['failed','محاكاة فشل','fail'],['cancelled','إلغاء','']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.disabled=busy;b.addEventListener('click',()=>run(async()=>{await api(`${path}/${encodeURIComponent(o.id)}/resolve`,{outcome});say('تم تسجيل النتيجة التجريبية. لم يتغير الرصيد.');await load();}));actions.append(b);}item.append(actions);}orders.append(item);}if(!items.length)orders.textContent='لا توجد طلبات تجريبية بعد.';}
async function load(){const d=await api(path);if(d.mode!=='test'||d.realPaymentsEnabled!==false)throw Error('invalid test response');catalog=d.catalog;const selected=product.value;product.replaceChildren();for(const p of catalog){const opt=document.createElement('option');opt.value=p.id;opt.textContent=`${p.label} — ${money(p.cents)}`;product.append(opt);}if(catalog.some(p=>p.id===selected))product.value=selected;panel.hidden=false;render(d.orders);}
async function run(fn){if(busy)return;setBusy(true);try{await fn();}catch(e){say(e.status===429?'بلغت الحد التجريبي. ألغِ بعض الطلبات المعلقة أو انتظر.':e.status===409?'تعارض في الطلب. اضغط تحديث الطلبات.':'تعذر تنفيذ العملية التجريبية. حاول مرة أخرى.');}finally{setBusy(false);}}
create.addEventListener('click',()=>run(async()=>{if(!pendingRequest||pendingRequest.productId!==product.value)pendingRequest={productId:product.value,requestId:crypto.randomUUID()};await api(path,pendingRequest);pendingRequest=null;say('تم إنشاء الطلب التجريبي. اختر النتيجة لمحاكاتها.');await load();}));
refresh.addEventListener('click',()=>run(load));
load().catch(e=>{if(e.status!==401&&e.status!==403)console.warn('Test payment panel unavailable');});
})();
