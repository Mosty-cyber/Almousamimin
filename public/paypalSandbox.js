(()=>{
'use strict';
const el=id=>document.getElementById(id),panel=el('paypalSandboxPanel');
if(!panel)return;
const path='/api/business/paypal-sandbox',checkout=el('ppCheckout'),create=el('ppCreate'),cancel=el('ppCancel'),refresh=el('ppRefresh'),orders=el('ppOrders'),status=el('ppStatus');
const labels={creating:'إنشاء غير مكتمل',awaiting_approval:'بانتظار موافقة المشتري',pending_capture:'معاملة معلقة لدى PayPal',completed:'تم الدفع التجريبي والتحقق منه',failed:'فشل الدفع التجريبي'};
const refundLabels={requested:'بدأ طلب الاسترداد — تحقق من حالته',pending:'الاسترداد معلّق لدى PayPal',review:'الاسترداد يحتاج مراجعة يدوية',completed:'تم الاسترداد التجريبي بالكامل'};
const checkLabels={awaiting_buyer:'ينتظر موافقة المشتري',approved:'موافقة موجودة — الدفع لم يُحصّل',pending:'الدفع معلّق لدى PayPal',payment_confirmed:'الدفع المؤكد مطابق للسجل',refund_confirmed:'الاسترداد الكامل مؤكد',refund_pending:'الاسترداد معلّق',review:'تحتاج العملية مراجعة يدوية',unavailable:'تعذر الاتصال أو التحقق',voided:'الطلب ملغى لدى PayPal',failed:'فشل الدفع لدى PayPal'};
const plans={vip:'VIP',premium:'Premium',free:'مجاني'};
const date=at=>new Date(at).toLocaleString('ar');
const usd=cents=>(cents/100).toFixed(2)+' USD';
let busy=false,selected=null,request=null,knownOrders=[],catalog=[],viewerId=null,reportAllowed=false;
function say(s){status.textContent=s;}
async function api(url,body){
  const r=await fetch(url,{cache:'no-store',credentials:'same-origin',...(body!==undefined?{method:'POST',headers:{'Content-Type':'application/json','X-Business-Action':'1'},body:JSON.stringify(body)}:{})});
  if(!r.ok){const e=Error('request_failed');e.status=r.status;try{e.code=(await r.json()).error;}catch{}throw e;}return r.json();
}
function lock(v){
  busy=v;create.disabled=v;cancel.disabled=v;refresh.disabled=v;
  document.querySelectorAll('.pp-buy,#ppOrders button,#ppOwnerOrders button,#ppReportRefresh').forEach(b=>b.disabled=v);
}
function go(url){
  const u=new URL(url);
  if(u.protocol!=='https:'||!['sandbox.paypal.com','www.sandbox.paypal.com'].includes(u.hostname)||u.pathname!=='/checkoutnow'||u.port||u.username||u.password)throw Error('invalid sandbox url');
  location.assign(u.href);
}
function button(label,fn,cls){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy;if(cls)b.className=cls;b.addEventListener('click',()=>run(fn));return b;}
function paragraph(text,cls){const p=document.createElement('p');p.textContent=text;if(cls)p.className=cls;return p;}
function openCheckout(p){
  if(!catalog.some(x=>x.id===p.id))return;
  selected=p;el('ppSelectedProduct').textContent=p.label;el('ppSelectedPrice').textContent=usd(p.cents);checkout.hidden=false;
  checkout.scrollIntoView({block:'center'});
  create.focus?.();
}
function renderCatalog(){
  const memberships=el('ppPlans'),packages=el('packages');memberships.replaceChildren();packages.replaceChildren();
  for(const p of catalog){
    const card=document.createElement('section');card.className='pp-product';
    const title=document.createElement(p.plan?'h2':'h3');title.textContent=p.plan?plans[p.plan]+(p.plan==='vip'?' 👑':' 💎'):'🪙 '+p.coins+' Designer Coins';
    if(p.plan)title.className=p.plan==='vip'?'gold':'purple';
    const price=document.createElement('strong');price.textContent=usd(p.cents);
    card.append(title,price,paragraph(p.plan?'30 يوماً · دفعة واحدة':'عملات تجريبية داخل المحفظة المنفصلة'),button('Buy Now — تجريبي',()=>openCheckout(p),'pp-buy'));
    (p.plan?memberships:packages).append(card);
  }
  el('ppStoreNote').textContent='شراء Sandbox فقط — لا أموال حقيقية ولا عملات فعلية.';
}
function renderStats(s){
  el('ppCoins').textContent=Number(s.coins).toLocaleString('en-US');el('ppPlan').textContent=plans[s.activePlan]||'مجاني';el('ppFulfilled').textContent=String(s.fulfilledOrders);el('ppGross').textContent=s.fulfilledGross+' USD';
  el('ppMemberships').textContent=s.memberships.filter(m=>m.expiresAt!==null).map(m=>plans[m.plan]+': '+(m.active?'نشطة حتى ':'انتهت في ')+date(m.expiresAt)).join(' | ')||'لا توجد عضوية تجريبية بعد.';
  el('ppRefundSummary').textContent='المستردة بالكامل: '+s.refundedOrders+' — '+s.refundedGross+' USD';
  el('ppVerified').textContent='جميع المدفوعات التجريبية التي تم التحقق منها (مع الإصدارات السابقة): '+s.verifiedOrders+' — '+s.verifiedGross+' USD';
}
async function capture(o){
  say('جاري التحقق من PayPal Sandbox…');
  const result=await api(path+'/'+encodeURIComponent(o.id)+'/capture',{});const paid=result.order;
  say(paid.refund?.state==='completed'?refundLabels.completed:paid.status==='completed'&&paid.grant?'تم التحقق من الدفع وإضافة المشتريات إلى محفظة الاختبار.':labels[paid.status]||'تم تحديث حالة الطلب');
  await load();if(reportAllowed)await loadReport();
}
function render(data){
  knownOrders=data.orders;renderStats(data.stats);orders.replaceChildren();
  for(const o of knownOrders){
    const card=document.createElement('article');card.className='pp-order';
    const title=document.createElement('h4');title.textContent=o.label+' — '+o.amount+' USD';
    card.append(title,paragraph(labels[o.status]||o.status,'pp-'+o.status),paragraph((o.paypalOrderId?'PayPal: '+o.paypalOrderId+' · ':'')+date(o.createdAt)));
    if(o.captureId)card.append(paragraph('Capture ID: '+o.captureId));
    if(o.refund){card.append(paragraph(refundLabels[o.refund.state]+' — '+o.refund.amount+' USD',o.refund.state==='completed'?'pp-refunded':'pp-pending'));if(o.refund.refundId)card.append(paragraph('Refund ID: '+o.refund.refundId));}
    if(o.grant&&o.refund?.state==='completed')card.append(paragraph('أُلغيت العملات أو العضوية التجريبية المرتبطة بهذا الطلب.','pp-refunded'));
    else if(o.grant){const g=o.grant;card.append(paragraph(g.coins?'تمت إضافة '+g.coins+' عملة إلى محفظة الاختبار.':'تم منح '+plans[g.plan]+' لمدة '+g.days+' يوماً تجريبياً، حتى '+date(g.expiresAt),'pp-completed'));}
    else if(!o.fulfillmentEligible)card.append(paragraph('طلب من إصدار سابق — لا تُضاف له عملات أو عضويات.'));
    const actions=document.createElement('div');actions.className='pp-actions';
    if(o.approvalUrl)actions.append(button('فتح PayPal Sandbox',()=>go(o.approvalUrl)));
    if(['awaiting_approval','pending_capture'].includes(o.status))actions.append(button('التحقق وإتمام الدفع التجريبي',()=>capture(o)));
    if(actions.childElementCount)card.append(actions);orders.append(card);
  }
  if(!knownOrders.length)orders.textContent='لا توجد طلبات PayPal تجريبية بعد.';
}
async function load(){
  const d=await api(path);
  if(d.mode!=='sandbox'||d.realPaymentsEnabled!==false||d.storeVersion!==67||!d.stats||!Number.isSafeInteger(d.viewerId))throw Error('unexpected mode');
  if(viewerId!==null&&viewerId!==d.viewerId){location.reload();throw Error('session_changed');}
  if(viewerId===null){viewerId=d.viewerId;catalog=d.products;renderCatalog();}
  panel.hidden=false;render(d);
}
function reportTile(label,value){const x=document.createElement('div'),name=document.createElement('span'),v=document.createElement('strong');name.textContent=label;v.textContent=String(value);x.append(name,v);return x;}
async function loadReport(){
  try{
    const d=await api(path+'/admin-report');
    if(d.mode!=='sandbox'||d.realPaymentsEnabled!==false||d.refundsEnabled!==true||d.reconciliationEnabled!==true)throw Error('unexpected mode');
    reportAllowed=true;el('ppOwnerReport').hidden=false;
    const t=d.totals;el('ppOwnerTotals').replaceChildren(reportTile('المشتريات المؤكدة',t.verified),reportTile('إجمالي المبالغ التجريبية',t.verifiedGross+' USD'),reportTile('الطلبات المسلّمة غير المستردة',t.fulfilled),reportTile('المشترون بعد الاسترداد',t.customers),reportTile('العملات بعد الاسترداد',t.coins),reportTile('الطلبات غير المكتملة',t.openOrders),reportTile('الاستردادات المؤكدة',t.refunded),reportTile('المبالغ المستردة',t.refundedGross+' USD'),reportTile('الإجمالي بعد الاسترداد (قبل الرسوم)',t.grossAfterRefunds+' USD'));
    const w=d.webhooks;
    el('ppWebhookStatus').textContent=w.enabled?'الاستقبال المحلي مفعّل — يتطلب عنوان HTTPS خارجي مخصص لاستلام إشعارات PayPal.':'الاستقبال غير مفعّل — لا يوجد Webhook ID مهيأ أو أن خيار الاستقبال معطّل.';
    el('ppWebhookTotals').replaceChildren(reportTile('الإشعارات الموثقة',w.counts.total),reportTile('قيد المعالجة',w.counts.queued),reportTile('تمت المعالجة',w.counts.processed),reportTile('تحتاج مراجعة',w.counts.review));
    const events=el('ppWebhookEvents');events.replaceChildren();
    const eventStates={queued:'قيد المعالجة / إعادة المحاولة',processed:'تمت المعالجة',review:'مراجعة يدوية'};
    for(const e of w.events){
      const entry=document.createElement('article');entry.className='pp-report-order';
      entry.append(paragraph(e.eventType+' · '+eventStates[e.state],e.state==='processed'?'pp-checked':'pp-pending'),paragraph((checkLabels[e.result]||e.result||'بانتظار المعالج')+' · '+date(e.updatedAt)+' · عدد المحاولات: '+e.attempts),paragraph(e.eventId));events.append(entry);
    }
    if(!w.events.length)events.textContent='لا توجد إشعارات موثقة بعد.';
    const box=el('ppOwnerOrders');box.replaceChildren();
    for(const o of d.orders){
      const article=document.createElement('article');article.className='pp-report-order';
      article.append(paragraph(o.username+' — '+o.label+' — '+o.amount+' USD'),paragraph((labels[o.status]||o.status)+' · '+(o.refund?.state==='completed'?'أُلغي التسليم بعد الاسترداد':o.delivered?'تم التسليم':'لم يتم التسليم')+' · '+date(o.createdAt)));
      if(o.check)article.append(paragraph('آخر فحص: '+(checkLabels[o.check.result]||'حالة غير معروفة')+' · '+date(o.check.checkedAt),['payment_confirmed','refund_confirmed'].includes(o.check.result)?'pp-checked':'pp-pending'));
      if(o.checkEligible)article.append(button('فحص حالة PayPal',async()=>{
        el('ppReportStatus').textContent='جارٍ قراءة حالة الطلب من PayPal Sandbox…';
        try{
          const result=await api(path+'/admin-check/'+encodeURIComponent(o.id),{});
          await load();await loadReport();
          el('ppReportStatus').textContent=checkLabels[result.check.result]||'تم الفحص.';
        }catch(e){el('ppReportStatus').textContent='تعذر إتمام الفحص. حاول لاحقاً.';}
      },'pp-check-button'));
      if(o.refund){article.append(paragraph(refundLabels[o.refund.state],o.refund.state==='completed'?'pp-refunded':'pp-pending'));if(o.refund.refundId)article.append(paragraph('Refund ID: '+o.refund.refundId));}
      if(o.refundEligible&&o.refund?.state!=='completed'&&(o.refund?.state!=='review'||o.refund?.refundId)){
        article.append(button(o.refund?'التحقق من الاسترداد':'استرداد كامل — تجريبي',async()=>{
          if(!o.refund&&!window.confirm('استرداد تجريبي كامل لـ '+o.username+' بقيمة '+o.amount+' USD؟ ستُلغى المشتريات التجريبية بعد تأكيد PayPal.'))return;
          el('ppReportStatus').textContent='جارٍ التحقق من الاسترداد لدى PayPal Sandbox…';
          try{
            const result=await api(path+'/admin-refund/'+encodeURIComponent(o.id),{confirm:true});
            await load();await loadReport();
            el('ppReportStatus').textContent=refundLabels[result.refund.state]||'تم تحديث الاسترداد.';
          }catch(e){
            await loadReport();
            el('ppReportStatus').textContent=e.code==='refund_review'?'العملية تحتاج مراجعة في PayPal Sandbox. لا تُنشئ استرداداً جديداً.':'تعذر تأكيد الاسترداد. تحقق من نفس الطلب فقط؛ لا تكرر العملية من PayPal.';
          }
        },'pp-refund-button'));
      }
      box.append(article);
    }
    el('ppReportStatus').textContent='تم تحديث التقرير.';
  }catch(e){if(e.status===403||e.status===404){reportAllowed=false;el('ppOwnerReport').hidden=true;}else if(reportAllowed)el('ppReportStatus').textContent='تعذر تحديث التقرير.';}
}
async function run(fn){
  if(busy)return;lock(true);
  try{await fn();}
  catch(e){say(e.code==='not_approved'?'لم يؤكد المشتري الدفع بعد. افتح PayPal Sandbox وأكمل الموافقة.':e.status===429?'بلغت الحد التجريبي، حاول لاحقاً.':e.status===409?'الطلب لم يكتمل بعد. حدّث السجل أو حاول التحقق مجدداً.':'تعذر إتمام الطلب. حاول التحقق من الطلب نفسه مجدداً، ولا تنشئ طلباً آخر إن كنت قد دفعت.');}
  finally{lock(false);}
}
function storageKey(p){return 'almousamimin-pp64-'+viewerId+'-'+p.id;}
function getRequest(p){
  if(request?.productId===p.id)return request;
  try{const saved=JSON.parse(sessionStorage.getItem(storageKey(p)));if(saved?.productId===p.id&&typeof saved.requestId==='string'&&Date.now()-saved.createdAt<30*60*1000)return saved;}catch{}
  const next={productId:p.id,requestId:crypto.randomUUID(),createdAt:Date.now()};try{sessionStorage.setItem(storageKey(p),JSON.stringify(next));}catch{}return next;
}
create.addEventListener('click',()=>run(async()=>{
  if(!selected)return;
  request=getRequest(selected);
  const d=await api(path,{productId:request.productId,requestId:request.requestId});
  try{sessionStorage.removeItem(storageKey(selected));}catch{}request=null;selected=null;checkout.hidden=true;
  if(d.order.approvalUrl)go(d.order.approvalUrl);else{say('الطلب موجود في السجل، حدّث حالته.');await load();}
}));
cancel.addEventListener('click',()=>{if(!busy){selected=null;checkout.hidden=true;}});
refresh.addEventListener('click',()=>run(load));
el('ppReportRefresh').addEventListener('click',()=>run(loadReport));
load().then(async()=>{
  if(viewerId===1)await loadReport();
  const url=new URL(location.href),state=url.searchParams.get('paypal_sandbox'),token=url.searchParams.get('token');
  if(state!=='return'&&state!=='cancel')return;
  const o=knownOrders.find(o=>o.paypalOrderId===token);
  for(const k of ['paypal_sandbox','token','PayerID','payerId'])url.searchParams.delete(k);
  history.replaceState(null,'',url.pathname+url.search+url.hash);panel.scrollIntoView({block:'start'});
  if(state==='cancel'){say('تم الرجوع دون تأكيد الدفع. يمكنك إعادة فتح الطلب.');return;}
  if(o&&o.fulfillmentEligible&&['awaiting_approval','pending_capture'].includes(o.status)){await run(()=>capture(o));return;}
  if(o?.status==='completed'){say(o.refund?.state==='completed'?refundLabels.completed:o.grant?'تم التحقق من الدفع وإضافة المشتريات سابقاً.':labels.completed);return;}
  say('عدت من PayPal. تحقق من الطلب المناسب في السجل.');
}).catch(()=>{panel.hidden=true;checkout.hidden=true;});
})();
