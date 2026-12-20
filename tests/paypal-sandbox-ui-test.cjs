'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/paypalSandbox.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../public/business.html'),'utf8');
class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.handlers={};this.textContent='';this.hidden=true;this.disabled=false;}
  append(...els){this.children.push(...els);}
  replaceChildren(...els){this.children=els;this.textContent='';}
  addEventListener(name,fn){this.handlers[name]=fn;}
  scrollIntoView(){}
  focus(){}
  querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)]);}
  get childElementCount(){return this.children.length;}
}
const wait=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
async function scenario({state='',eligible=true,approved=true,token='TESTPAYPALORDER',allowed=true,owner=false,refundTest=false,confirmRefund=true}={}){
  const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const order={id:'local-order',label:'100 Designer Coins',amount:'0.99',status:'awaiting_approval',paypalOrderId:'TESTPAYPALORDER',fulfillmentEligible:eligible,createdAt:Date.now(),approvalUrl:'https://sandbox.paypal.com/checkoutnow?token=TESTPAYPALORDER',grant:null};
  const empty={refundedOrders:0,refundedGross:'0.00',coins:0,fulfilledOrders:0,fulfilledGross:'0.00',verifiedOrders:0,verifiedGross:'0.00',memberships:[],activePlan:'free'};
  let calls=0,creates=0,refundCalls=0,checkCalls=0,checked=false,confirmationCalls=0,refunded=false,historyUrl='',assigned='';
  const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
  const storage=new Map();
  vm.runInNewContext(source,{
    document:{getElementById:id=>elements.get(id),createElement:tag=>new Element(tag),querySelectorAll:()=>[...elements.get('ppPlans').querySelectorAll('button'),...elements.get('packages').querySelectorAll('button'),...elements.get('ppOrders').querySelectorAll('button'),...elements.get('ppOwnerOrders').querySelectorAll('button')]},
    window:{confirm:()=>{confirmationCalls++;return confirmRefund;}},
    location:{href:'http://localhost:3000/business.html?paypal_sandbox='+state+'&token='+token,assign:u=>assigned=u},
    history:{replaceState:(_a,_b,url)=>historyUrl=url},URL,Date,Number,crypto:{randomUUID:()=> '12345678-1234-1234-1234-000000000001'},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(url,options)=>{
      if(!allowed)return response({},403);
      if(url.endsWith('/admin-report'))return owner?response({mode:'sandbox',realPaymentsEnabled:false,refundsEnabled:true,reconciliationEnabled:true,webhooks:{enabled:false,counts:{total:0,queued:0,processed:0,review:0},events:[]},totals:{verified:1,verifiedGross:'0.99',fulfilled:refunded?0:1,customers:refunded?0:1,coins:refunded?0:100,openOrders:0,refunded:refunded?1:0,refundedGross:refunded?'0.99':'0.00',grossAfterRefunds:refunded?'0.00':'0.99'},orders:refundTest?[{id:'local-order',username:'user',label:'100 Designer Coins',amount:'0.99',status:'completed',createdAt:Date.now(),delivered:!refunded,checkEligible:true,check:checked?{result:'payment_confirmed',checkedAt:Date.now()}:null,refundEligible:true,refund:refunded?{state:'completed',refundId:'REFUND1',amount:'0.99'}:null}]:[]}):response({},403);
      if(options.method==='POST'){
        assert.equal(options.headers['X-Business-Action'],'1');
        if(url.includes('/admin-check/')){checkCalls++;assert.equal(url,'/api/business/paypal-sandbox/admin-check/local-order');assert.deepEqual(JSON.parse(options.body),{});checked=true;return response({check:{result:'payment_confirmed'}});}
        if(url.includes('/admin-refund/')){refundCalls++;assert.equal(url,'/api/business/paypal-sandbox/admin-refund/local-order');assert.equal(JSON.parse(options.body).confirm,true);refunded=true;return response({refund:{state:'completed'}});}
        if(url.endsWith('/capture')){calls++;assert.equal(url,'/api/business/paypal-sandbox/local-order/capture');if(!approved)return response({error:'not_approved'},409);order.status='completed';order.grant={coins:100};order.captureId='CAPTURE';return response({order});}
        creates++;assert.equal(url,'/api/business/paypal-sandbox');const b=JSON.parse(options.body);assert.equal(b.productId,'coins-100');assert.equal(b.amount,undefined);return response({order});
      }
      return response({mode:'sandbox',realPaymentsEnabled:false,storeVersion:67,viewerId:owner?1:2,products:[{id:'coins-100',label:'100 Designer Coins',cents:99,coins:100,plan:null,days:0},{id:'vip',label:'VIP — 30 يوماً',cents:299,coins:0,plan:'vip',days:30}],orders:[order],stats:order.grant?{...empty,coins:100,fulfilledOrders:1,fulfilledGross:'0.99'}:empty});
    }
  });
  await wait();
  if(state&&allowed)assert.equal(historyUrl,'/business.html');
  assert.equal(elements.get('paypalSandboxPanel').hidden,!allowed);
  if(allowed&&refundTest){
    const buttons=elements.get('ppOwnerOrders').querySelectorAll('button');
    if(owner){
      assert.equal(buttons.length,2);buttons.find(b=>b.textContent==='فحص حالة PayPal').handlers.click();await wait();
      assert.equal(checkCalls,1);assert.equal(refundCalls,0);assert.equal(confirmationCalls,0);assert.match(elements.get('ppReportStatus').textContent,/الدفع المؤكد مطابق/);
      elements.get('ppOwnerOrders').querySelectorAll('button').find(b=>b.textContent==='استرداد كامل — تجريبي').handlers.click();await wait();
      assert.equal(confirmationCalls,1);assert.equal(refundCalls,confirmRefund?1:0);
      if(confirmRefund){assert.equal(elements.get('ppOwnerOrders').querySelectorAll('button').length,1);assert.match(elements.get('ppReportStatus').textContent,/تم الاسترداد/);}
    }else{assert.equal(buttons.length,0);assert.equal(refundCalls,0);assert.equal(checkCalls,0);}
  }
  if(allowed&&!state&&!refundTest){
    const buy=elements.get('packages').querySelectorAll('button')[0];assert(buy);buy.handlers.click();await wait();assert.equal(elements.get('ppCheckout').hidden,false);assert.equal(elements.get('ppSelectedPrice').textContent,'0.99 USD');assert.equal(creates,0);
    elements.get('ppCancel').handlers.click();assert.equal(elements.get('ppCheckout').hidden,true);assert.equal(creates,0);
    buy.handlers.click();await wait();elements.get('ppCreate').handlers.click();await wait();assert.equal(creates,1);assert.equal(assigned,order.approvalUrl);
  }
  assert.equal(elements.get('ppOwnerReport').hidden,!owner||!allowed);
  if(owner&&allowed)assert.match(elements.get('ppWebhookStatus').textContent,/الاستقبال غير مفعّل/);
  return {calls,creates,coins:elements.get('ppCoins').textContent,status:elements.get('ppStatus').textContent};
}
(async()=>{
  assert.equal((await scenario()).creates,1);assert.equal((await scenario({allowed:false})).creates,0);assert.equal((await scenario({owner:true})).creates,1);
  const success=await scenario({state:'return'});assert.equal(success.calls,1);assert.equal(success.coins,'100');assert.match(success.status,/محفظة الاختبار/);
  assert.equal((await scenario({state:'cancel'})).calls,0);assert.equal((await scenario({state:'return',eligible:false})).calls,0);assert.equal((await scenario({state:'return',token:'UNMATCHED'})).calls,0);
  const refused=await scenario({state:'return',approved:false});assert.equal(refused.calls,1);assert.equal(refused.coins,'0');assert.match(refused.status,/لم يؤكد/);
  await scenario({owner:true,refundTest:true,confirmRefund:false});
  await scenario({owner:true,refundTest:true});
  await scenario({owner:false,refundTest:true});
  console.log('PASS: product buttons, explicit confirmation/cancel, server-priced order, local disabled state, owner report, matching Sandbox return, legacy/unmatched/cancel ignored; owner refund confirmation, cancel, success and non-owner isolation; read-only check UI without triggering refund.');
})().catch(e=>{console.error(e);process.exitCode=1;});
