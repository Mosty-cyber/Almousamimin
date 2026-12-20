'use strict';
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Module=require('node:module');
const dbSql=new DatabaseSync(':memory:');
const db={exec:s=>dbSql.exec(s),prepare:s=>dbSql.prepare(s),transaction:fn=>{const tx=(...args)=>{dbSql.exec('BEGIN IMMEDIATE');try{const v=fn(...args);dbSql.exec('COMMIT');return v;}catch(e){dbSql.exec('ROLLBACK');throw e;}};tx.immediate=tx;return tx;}};
db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,role TEXT); INSERT INTO users VALUES(1,'creator','creator'),(2,'user','member'); CREATE TABLE messages(id INTEGER PRIMARY KEY,sender_id INTEGER,receiver_id INTEGER,message TEXT);");
// Simulate a V6.2 installation before migration.
db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_orders(
    id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, capture_request_id TEXT NOT NULL,
    product_id TEXT NOT NULL,label TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    paypal_order_id TEXT UNIQUE, approval_url TEXT, capture_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('creating','awaiting_approval','pending_capture','completed','failed')),
    created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(user_id,request_id)
  ); CREATE INDEX IF NOT EXISTS business_paypal_sandbox_owner ON business_paypal_sandbox_orders(user_id,created_at);;
INSERT INTO business_paypal_sandbox_orders(id,user_id,request_id,capture_request_id,product_id,label,amount_cents,paypal_order_id,capture_id,status,created_at,updated_at) VALUES('12345678-1234-1234-1234-000000000099',1,'legacy-request','legacy-capture-request','vip','VIP',299,'LEGACYORDER00001','LEGACYCAPTURE0001','completed',1,1);
`);
process.env.NODE_ENV='development';process.env.PAYPAL_SANDBOX_CUSTOMERS='0';process.env.PAYPAL_CLIENT_ID='fake-client';process.env.PAYPAL_CLIENT_SECRET='fake-secret';process.env.PAYPAL_SANDBOX_ENABLED='1';
process.env.PAYPAL_SANDBOX_WEBHOOKS='0';
const paypalOrders=new Map();const requests=new Map();let createdCount=0,capturedCount=0;let wrongAmount=false,wrongHost=false,loseCapture=false,pending=false,forceCaptureId=null;
let verifyStatus='SUCCESS',verifyCalls=0,verifyFail=false;
const refundRequests=new Map(),refunds=new Map();let refundPosts=0,refundCount=0,loseRefund=false,refundPending=false,badRefund=false;
const clone=x=>JSON.parse(JSON.stringify(x));
const response=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>clone(data)});
global.fetch=async(url,options)=>{
  assert(url.startsWith('https://api-m.sandbox.paypal.com/'));assert.equal(options.redirect,'error');const p=new URL(url).pathname;
  if(p==='/v1/oauth2/token'){assert.equal(options.headers.Authorization,'Basic '+Buffer.from('fake-client:fake-secret').toString('base64'));return response(200,{access_token:'fake-token',expires_in:3600});}
  assert.equal(options.headers.Authorization,'Bearer fake-token');
  if(p==='/v1/notifications/verify-webhook-signature'){
    verifyCalls++;assert.equal(options.method,'POST');const b=JSON.parse(options.body);
    assert.equal(b.webhook_id,'TESTWEBHOOK000001');assert.equal(b.transmission_id,'test-transmission');assert.equal(b.auth_algo,'SHA256withRSA');
    if(verifyFail)return response(503,{});
    return response(200,{verification_status:verifyStatus});
  }
  if(p==='/v2/checkout/orders'&&options.method==='POST'){
    const b=JSON.parse(options.body),key=options.headers['PayPal-Request-Id'];assert.equal(b.intent,'CAPTURE');assert.equal(b.payment_source.paypal.experience_context.shipping_preference,'NO_SHIPPING');assert.equal(b.payment_source.paypal.experience_context.return_url,'http://localhost:3000/business.html?paypal_sandbox=return');
    if(requests.has(key))return response(200,paypalOrders.get(requests.get(key)));
    const id='SANDBOXORDER'+String(++createdCount).padStart(5,'0');const o={id,status:'PAYER_ACTION_REQUIRED',purchase_units:clone(b.purchase_units),links:[{rel:'payer-action',href:'https://'+(wrongHost?'www.paypal.com':'www.sandbox.paypal.com')+'/checkoutnow?token='+id}]};requests.set(key,id);paypalOrders.set(id,o);return response(201,o);
  }
  const refundMatch=p.match(/^\/v2\/payments\/refunds\/([A-Z0-9]+)$/);
  if(refundMatch){const r=refunds.get(refundMatch[1]);return r?response(200,r):response(404,{});}
  const captureMatch=p.match(/^\/v2\/payments\/captures\/([A-Z0-9]+)(\/refund)?$/);
  if(captureMatch){
    const cap=[...paypalOrders.values()].flatMap(o=>o.purchase_units[0].payments?.captures||[]).find(c=>c.id===captureMatch[1]);
    if(!cap)return response(404,{});
    if(!captureMatch[2])return response(200,cap);
    refundPosts++;
    const key=options.headers['PayPal-Request-Id'],b=JSON.parse(options.body);assert(key);assert.deepEqual(b.amount,cap.amount);
    if(refundRequests.has(key))return response(200,refunds.get(refundRequests.get(key)));
    if(cap.status!=='COMPLETED')return response(422,{});
    const id='REFUND'+(++refundCount);
    const r={id,status:refundPending?'PENDING':'COMPLETED',amount:badRefund?{currency_code:'USD',value:'0.01'}:cap.amount,links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/'+cap.id}]};
    refunds.set(id,r);refundRequests.set(key,id);cap.status='REFUNDED';
    if(loseRefund){loseRefund=false;throw Error('network timeout');}
    return response(201,r);
  }
  const match=p.match(/^\/v2\/checkout\/orders\/([A-Z0-9]+)(\/capture)?$/);assert(match);const o=paypalOrders.get(match[1]);if(!o)return response(404,{});
  if(!match[2])return response(200,o);
  if(o.status!=='APPROVED')return response(422,{});
  capturedCount++;o.status='COMPLETED';o.purchase_units[0].payments={captures:[{id:forceCaptureId||'CAPTURE'+capturedCount,status:pending?'PENDING':'COMPLETED',amount:{currency_code:'USD',value:wrongAmount?'0.01':o.purchase_units[0].amount.value}}]};
  if(loseCapture){loseCapture=false;throw Error('network timeout');}return response(201,o);
};
const routes=new Map();const app={get:(p,...f)=>routes.set('GET '+p,f),post:(p,...f)=>routes.set('POST '+p,f)};
const original=Module._load;Module._load=function(name,...args){return name==='./database'?db:original.call(this,name,...args);};let register;try{register=require('../business.js');}finally{Module._load=original;}const start=()=>register(app,(req,res,next)=>req.currentUser?next():res.sendStatus(401),{});start();
async function call(method,path,{uid=1,body={},params={},guard=true,host='localhost:3000',crossSite=false,remoteAddress='127.0.0.1',origin=undefined,headers={}}={}){const f=routes.get(method+' '+path);assert(f);let result;const req={socket:{remoteAddress},currentUser:uid?{id:uid}:null,body,params,is:()=>guard,get:k=>k==='Origin'?origin:k==='Host'?host:k==='X-Business-Action'?(guard?'1':''):k==='Sec-Fetch-Site'?(crossSite?'cross-site':'same-origin'):headers[k]};const res={set(){return this;},status(code){this.code=code;return this;},sendStatus(code){result={code};return this;},json(data){result={code:this.code||200,data};return this;}};let i=0;const pending=[];const next=()=>{const p=f[i++](req,res,next);if(p&&typeof p.then==='function')pending.push(p);return p;};await next();await Promise.all(pending);return result;}
const path='/api/business/paypal-sandbox';const newOrder=(key,productId='vip',opts={})=>call('POST',path,{body:{requestId:key,productId,amount:0.01},...opts});const capture=(id,opts={})=>call('POST',path+'/:id/capture',{params:{id},...opts});const key=n=>'12345678-1234-1234-1234-'+String(n).padStart(12,'0');
(async()=>{
 assert.equal((await call('GET',path,{uid:0})).code,401);assert.equal((await call('GET',path,{uid:2})).code,403);assert.equal((await call('GET',path,{host:'example.com'})).code,404);assert.equal((await call('GET',path,{remoteAddress:'192.0.2.1'})).code,404);assert.equal((await newOrder(key(1),'vip',{crossSite:true})).code,403);assert.equal((await newOrder(key(1),'vip',{guard:false})).code,403);assert.equal((await newOrder(key(1),'invalid')).code,400);
 const initial=(await call('GET',path)).data;
 assert.equal(initial.fulfillmentVersion,1);assert.equal(initial.orders[0].fulfillmentEligible,false);assert.equal(initial.orders[0].grant,null);assert.equal(initial.stats.fulfilledOrders,0);assert.equal(initial.stats.verifiedOrders,1);
 assert.equal((await capture(initial.orders[0].id)).data.order.grant,null);
 const a=(await newOrder(key(1))).data.order;assert.equal(a.amount,'2.99');assert.equal(a.status,'awaiting_approval');assert.equal((await newOrder(key(1))).data.order.id,a.id);assert.equal(createdCount,1);assert.equal((await newOrder(key(1),'premium')).code,409);
 assert.equal((await capture(a.id)).code,409);assert.equal(capturedCount,0);assert.equal((await capture(a.id,{uid:2})).code,403);
 paypalOrders.get(a.paypalOrderId).status='APPROVED';const paid=(await capture(a.id)).data.order;assert.equal(paid.status,'completed');assert.equal(paid.grant.plan,'vip');assert.equal(paid.grant.days,30);assert.equal(paid.grant.coins,0);assert(paid.grant.expiresAt>Date.now()+29*86400000);assert.equal(capturedCount,1);assert.equal((await capture(a.id)).data.order.status,'completed');assert.equal(capturedCount,1);
 const b=(await newOrder(key(2),'coins-100')).data.order;paypalOrders.get(b.paypalOrderId).status='APPROVED';loseCapture=true;assert.equal((await capture(b.id)).code,502);assert.equal((await capture(b.id)).data.order.status,'completed');assert.equal(capturedCount,2);assert.equal((await capture(b.id)).data.order.grant.coins,100);
 const c=(await newOrder(key(3),'premium')).data.order;paypalOrders.get(c.paypalOrderId).status='APPROVED';wrongAmount=true;assert.equal((await capture(c.id)).code,502);assert.notEqual(db.prepare('SELECT status FROM business_paypal_sandbox_orders WHERE id=?').get(c.id).status,'completed');wrongAmount=false;
 wrongHost=true;assert.equal((await newOrder(key(4))).code,502);wrongHost=false;
 const d=(await newOrder(key(5))).data.order;paypalOrders.get(d.paypalOrderId).status='APPROVED';
 const extended=(await capture(d.id)).data.order;assert.equal(extended.grant.expiresAt,paid.grant.expiresAt+30*86400000);
 const e=(await newOrder(key(6),'premium')).data.order;paypalOrders.get(e.paypalOrderId).status='APPROVED';
 const premium=(await capture(e.id)).data.order;assert.equal(premium.grant.plan,'premium');
 // Pending payment must not grant.
 const f=(await newOrder(key(7),'coins-500')).data.order;paypalOrders.get(f.paypalOrderId).status='APPROVED';pending=true;
 const pendingOrder=(await capture(f.id)).data.order;assert.equal(pendingOrder.status,'pending_capture');assert.equal(pendingOrder.grant,null);pending=false;
 paypalOrders.get(f.paypalOrderId).purchase_units[0].payments.captures[0].status='COMPLETED';
 assert.equal((await capture(f.id)).data.order.grant.coins,500);
 // Roll back both completion and grant, then reconcile without double-capturing.
 const g=(await newOrder(key(8),'coins-1000')).data.order;paypalOrders.get(g.paypalOrderId).status='APPROVED';
 db.exec("CREATE TRIGGER reject_completion BEFORE UPDATE ON business_paypal_sandbox_orders WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT,'forced test rollback'); END;");
 assert.equal((await capture(g.id)).code,502);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_grants WHERE order_id=?').get(g.id).n,0);
 assert.notEqual(db.prepare('SELECT status FROM business_paypal_sandbox_orders WHERE id=?').get(g.id).status,'completed');
 db.exec('DROP TRIGGER reject_completion');
 const capturedBeforeRetry=capturedCount;
 assert.equal((await capture(g.id)).data.order.grant.coins,1000);assert.equal(capturedCount,capturedBeforeRetry);
 // Reused capture IDs cannot grant twice.
 const h=(await newOrder(key(9),'coins-100')).data.order;paypalOrders.get(h.paypalOrderId).status='APPROVED';forceCaptureId=paid.captureId;
 assert.equal((await capture(h.id)).code,502);forceCaptureId=null;
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_wallets').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM business_memberships').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM business_ledger').get().n,0);
 const history=(await call('GET',path)).data;assert.equal(history.mode,'sandbox');assert.equal(history.realPaymentsEnabled,false);assert(!JSON.stringify(history).includes('fake-secret'));assert.equal(history.orders.filter(x=>x.status==='completed').length,7);assert.equal(history.stats.fulfilledOrders,6);assert.equal(history.stats.coins,1600);assert.equal(history.stats.activePlan,'premium');assert.equal(history.stats.fulfilledGross,'22.94');assert.equal(history.stats.verifiedGross,'25.93');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_grants').get().n,6);
 // Restart keeps membership expiry and coins stable.
 require('../paypalSandbox.js')(app,db,(_q,_r,n)=>n(),(_q,_r,n)=>n(),(_q,_r,n)=>n());
 assert.equal((await capture(d.id)).data.order.grant.expiresAt,extended.grant.expiresAt);
 assert.equal((await call('GET',path)).data.stats.coins,1600);
 // Enable local multi-customer testing with original role checks.
 process.env.PAYPAL_SANDBOX_CUSTOMERS='1';start();
 const user2=(await call('GET',path,{uid:2})).data;
 assert.equal(user2.viewerId,2);assert.equal(user2.storeVersion,67);assert.equal(user2.stats.coins,0);assert.equal(user2.orders.length,0);
 assert.equal((await call('GET',path,{uid:999})).code,403);
 assert.equal((await call('GET',path,{uid:0})).code,401);
 assert.equal((await call('GET',path,{uid:2,host:'public.example'})).code,404);
 assert.equal((await call('GET',path,{uid:2,remoteAddress:'192.0.2.1'})).code,404);
 assert.equal((await capture(a.id,{uid:2})).code,404);
 assert.equal((await newOrder(key(10),'coins-500',{uid:2,origin:'https://untrusted.example'})).code,403);
 const u2=(await call('POST',path,{uid:2,body:{productId:'coins-500',requestId:key(1),user_id:1,amount:0.01}})).data.order;
 assert.equal(u2.amount,'3.99');assert.notEqual(u2.id,a.id);
 assert.equal((await capture(u2.id,{uid:1})).code,404);
 paypalOrders.get(u2.paypalOrderId).status='APPROVED';
 const done2=(await capture(u2.id,{uid:2})).data.order;assert.equal(done2.grant.coins,500);
 assert.equal((await capture(u2.id,{uid:2})).data.order.grant.coins,500);
 assert.equal((await call('GET',path,{uid:2})).data.stats.coins,500);
 assert.equal((await call('GET',path,{uid:1})).data.stats.coins,1600);
 assert.equal((await call('GET',path+'/admin-report',{uid:2})).code,403);
 const report=(await call('GET',path+'/admin-report')).data;
 assert.equal(report.realPaymentsEnabled,false);assert.equal(report.refundsEnabled,true);assert.equal(report.totals.customers,2);assert.equal(report.totals.fulfilled,7);assert.equal(report.totals.coins,2100);assert(report.orders.some(o=>o.username==='user'&&o.delivered));assert(!JSON.stringify(report).includes('approvalUrl'));assert(!JSON.stringify(report).includes('fake-secret'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_wallets').get().n,0);
 // Refund path: owner only, explicit consent, local Origin, server-set amounts.
 const refund=(id,opts={})=>call('POST',path+'/admin-refund/:id',{params:{id},origin:'http://localhost:3000',body:{confirm:true,amount:0.01,user_id:1},...opts});
 assert.equal((await refund(u2.id,{uid:2})).code,403);
 assert.equal((await refund(u2.id,{uid:0})).code,401);
 assert.equal((await refund(u2.id,{origin:undefined})).code,403);
 assert.equal((await refund(u2.id,{origin:'https://evil.example'})).code,403);
 assert.equal((await refund(u2.id,{guard:false})).code,403);
 assert.equal((await refund(u2.id,{body:{confirm:false}})).code,400);
 assert.equal((await refund(initial.orders[0].id)).code,409);
 assert.equal((await refund(c.id)).code,409);
 assert.equal(refundPosts,0);
 // The owner refunds user 2. A lost response does not deduct anything until confirmed.
 loseRefund=true;
 assert.equal((await refund(u2.id)).code,502);
 assert.equal((await call('GET',path,{uid:2})).data.stats.coins,500);
 assert.equal(refundCount,1);
 start(); // restart persists the same key
 const restored=(await refund(u2.id)).data.refund;
 assert.equal(restored.state,'completed');assert.equal(restored.amount,'3.99');
 assert.equal(refundCount,1);assert.equal(refundPosts,2);
 assert.equal((await refund(u2.id)).data.refund.refundId,restored.refundId);assert.equal(refundPosts,2);
 const u2after=(await call('GET',path,{uid:2})).data;assert.equal(u2after.stats.coins,0);assert.equal(u2after.stats.refundedOrders,1);assert.equal(u2after.orders[0].refund.state,'completed');
 assert.equal((await capture(u2.id,{uid:2})).data.order.refund.state,'completed');assert.equal((await call('GET',path,{uid:2})).data.stats.coins,0);
 assert.equal((await call('GET',path)).data.stats.coins,1600);
 // Refund first VIP purchase. Membership time from the second purchase is preserved, not doubled.
 const rVip=(await refund(a.id)).data.refund;assert.equal(rVip.state,'completed');
 const refreshed=(await call('GET',path)).data;
 const remainingVip=refreshed.orders.find(o=>o.id===d.id).grant;
 assert.equal(remainingVip.expiresAt,remainingVip.createdAt+30*86400000);
 assert.equal(refreshed.stats.activePlan,'premium');
 // Pending refund does not revoke and polls by ID only.
 refundPending=true;
 const rPending=(await refund(b.id)).data.refund;assert.equal(rPending.state,'pending');refundPending=false;
 assert.equal((await call('GET',path)).data.stats.coins,1600);
 const nPosts=refundPosts;assert.equal((await refund(b.id)).data.refund.state,'pending');assert.equal(refundPosts,nPosts);
 refunds.get(rPending.refundId).status='COMPLETED';
 assert.equal((await refund(b.id)).data.refund.state,'completed');assert.equal(refundPosts,nPosts);
 assert.equal((await call('GET',path)).data.stats.coins,1500);
 // Atomic rollback after refund completion, replay safely.
 db.exec("CREATE TRIGGER reject_refund BEFORE UPDATE ON business_paypal_sandbox_refunds WHEN NEW.state='completed' BEGIN SELECT RAISE(ABORT,'forced refund rollback'); END;");
 assert.equal((await refund(g.id)).code,502);
 assert.equal((await call('GET',path)).data.stats.coins,1500);
 db.exec('DROP TRIGGER reject_refund');const refundBeforeRetry=refundCount;
 assert.equal((await refund(g.id)).data.refund.state,'completed');assert.equal(refundCount,refundBeforeRetry);
 assert.equal((await call('GET',path)).data.stats.coins,500);
 // Do not issue a new refund for a payment already partially refunded externally.
 paypalOrders.get(f.paypalOrderId).purchase_units[0].payments.captures[0].status='PARTIALLY_REFUNDED';
 const postsBeforePartial=refundPosts;
 assert.equal((await refund(f.id)).data.error,'refund_review');assert.equal(refundPosts,postsBeforePartial);
 // Malformed PayPal amount must not revoke purchased entitlement.
 badRefund=true;assert.equal((await refund(e.id)).data.error,'refund_review');badRefund=false;
 assert.equal((await call('GET',path)).data.stats.activePlan,'premium');
 assert.equal((await refund(e.id)).data.error,'refund_review');
 const afterReport=(await call('GET',path+'/admin-report')).data;
 assert.equal(afterReport.totals.refunded,4);assert.equal(afterReport.totals.refundedGross,'14.96');
 assert.equal(afterReport.totals.coins,500);assert.equal(afterReport.totals.verified,report.totals.verified);
 assert.equal(afterReport.totals.verifiedGross,report.totals.verifiedGross);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_grants').get().n,7);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_wallets').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_memberships').get().n,0);
 // Reconciliation is owner-only, local, and can read existing provider resources
 // without any monetary POST. Verify success, ambiguous cases, and local repair.
 const check=(id,opts={})=>call('POST',path+'/admin-check/:id',{params:{id},origin:'http://localhost:3000',body:{},...opts});
 assert.equal((await check(u2.id,{uid:2})).code,403);
 assert.equal((await check(u2.id,{origin:undefined})).code,403);
 assert.equal((await check(u2.id,{crossSite:true})).code,403);
 assert.equal((await check(initial.orders[0].id)).code,409);
 assert.equal((await check(u2.id)).data.check.result,'refund_confirmed');
 assert.equal((await check(f.id)).data.check.result,'review'); // externally partial
 assert.equal((await check(e.id)).data.check.result,'review'); // no reliable refund ID
 assert.equal((await check(c.id)).data.check.result,'review'); // incorrect capture amount
 assert.equal((await check(d.id)).data.check.result,'payment_confirmed');
 // Simulate external full sandbox refund, discover the refund ID from verified order.
 const dunit=paypalOrders.get(d.paypalOrderId).purchase_units[0],dcap=dunit.payments.captures[0];
 dcap.status='REFUNDED';
 dunit.payments.refunds=[{id:'EXTREFUND1'}];
 refunds.set('EXTREFUND1',{id:'EXTREFUND1',status:'COMPLETED',amount:dcap.amount,links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/'+dcap.id}]});
 let beforeCheckPosts=[createdCount,capturedCount,refundPosts];
 assert.equal((await check(d.id)).data.check.result,'refund_confirmed');
 assert.equal((await check(d.id)).data.order.refund.refundId,'EXTREFUND1');
 assert.deepEqual([createdCount,capturedCount,refundPosts],beforeCheckPosts);
 assert.equal((await call('GET',path)).data.stats.memberships.find(m=>m.plan==='vip').active,false);
 // A completed remote capture left without a local grant after a network failure.
 const repair=(await newOrder(key(11),'coins-100')).data.order;
 assert.equal((await check(repair.id)).data.check.result,'awaiting_buyer');
 paypalOrders.get(repair.paypalOrderId).status='APPROVED';
 beforeCheckPosts=[createdCount,capturedCount,refundPosts];
 assert.equal((await check(repair.id)).data.check.result,'approved');
 assert.deepEqual([createdCount,capturedCount,refundPosts],beforeCheckPosts);
 loseCapture=true;assert.equal((await capture(repair.id)).code,502);
 beforeCheckPosts=[createdCount,capturedCount,refundPosts];
 assert.equal((await check(repair.id)).data.check.result,'payment_confirmed');
 assert.equal((await check(repair.id)).data.order.grant.coins,100);
 assert.deepEqual([createdCount,capturedCount,refundPosts],beforeCheckPosts);
 assert.equal((await call('GET',path)).data.stats.coins,600);
 // Pending capture is not granted until provider confirms.
 const pend=(await newOrder(key(12),'coins-100')).data.order;
 paypalOrders.get(pend.paypalOrderId).status='APPROVED';pending=true;await capture(pend.id);pending=false;
 beforeCheckPosts=[createdCount,capturedCount,refundPosts];
 assert.equal((await check(pend.id)).data.check.result,'pending');
 assert.equal((await call('GET',path)).data.stats.coins,600);
 paypalOrders.get(pend.paypalOrderId).purchase_units[0].payments.captures[0].status='COMPLETED';
 assert.equal((await check(pend.id)).data.check.result,'payment_confirmed');
 assert.equal((await call('GET',path)).data.stats.coins,700);
 assert.deepEqual([createdCount,capturedCount,refundPosts],beforeCheckPosts);
 // Unknown provider state and unavailable API do not change entitlements.
 const same=paypalOrders.get(pend.paypalOrderId);paypalOrders.delete(pend.paypalOrderId);
 assert.equal((await check(pend.id)).data.check.result,'unavailable');
 paypalOrders.set(pend.paypalOrderId,same);
 assert.equal((await call('GET',path)).data.stats.coins,700);
 start();
 const checkReport=(await call('GET',path+'/admin-report')).data;
 assert.equal(checkReport.reconciliationEnabled,true);
 assert.equal(checkReport.orders.find(o=>o.id===pend.id).check.result,'unavailable');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_wallets').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_memberships').get().n,0);
 // Webhook inbox: real verification is mocked; no live endpoint or real network.
 const wh=path+'/webhook';
 const headers={'PayPal-Transmission-Id':'test-transmission','PayPal-Transmission-Time':'2026-12-20T12:00:00Z','PayPal-Cert-Url':'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-fake','PayPal-Auth-Algo':'SHA256withRSA','PayPal-Transmission-Sig':'ZmFrZQ=='};
 const event=(id,resource,type='PAYMENT.CAPTURE.COMPLETED')=>({id:'WH-'+id,event_type:type,resource});
 const send=(body,opts={})=>call('POST',wh,{uid:0,body,headers,...opts});
 assert.equal((await send(event('DISABLED',{id:'CAPTURE1'}))).code,404);
 process.env.PAYPAL_SANDBOX_WEBHOOKS='1';process.env.PAYPAL_SANDBOX_WEBHOOK_ID='TESTWEBHOOK000001';
 const worker=require('../paypalSandbox.js')(app,db,(q,r,n)=>q.currentUser?n():r.sendStatus(401),(q,r,n)=>q.currentUser.id===1?n():r.sendStatus(403),(q,r,n)=>n());
 const whOrder=(await newOrder(key(13),'coins-100')).data.order;
 paypalOrders.get(whOrder.paypalOrderId).status='APPROVED';loseCapture=true;
 assert.equal((await capture(whOrder.id)).code,502);
 const unit=paypalOrders.get(whOrder.paypalOrderId).purchase_units[0],cap=unit.payments.captures[0];
 const completedEvent=event('COMPLETED1',{id:cap.id,supplementary_data:{related_ids:{order_id:whOrder.paypalOrderId}},amount:cap.amount});
 const initialCoins=(await call('GET',path)).data.stats.coins;
 assert.equal((await send(completedEvent,{headers:{}})).code,400);
 assert.equal((await send(completedEvent,{host:'public.example'})).code,404);
 assert.equal((await send(completedEvent,{remoteAddress:'192.0.2.1'})).code,404);
 assert.equal((await send(completedEvent,{headers:{...headers,'PayPal-Cert-Url':'https://evil.example/file'}})).code,400);
 verifyStatus='FAILURE';assert.equal((await send(completedEvent)).code,403);verifyStatus='SUCCESS';
 verifyFail=true;assert.equal((await send(completedEvent)).code,503);verifyFail=false;
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_webhooks').get().n,0);
 const monetaryBefore=[createdCount,capturedCount,refundPosts];
 assert.equal((await send(completedEvent)).code,204);
 assert.equal((await send(completedEvent)).code,204);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_webhooks').get().n,1);
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins);
 await worker.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins+100);
 assert.equal((await send(completedEvent)).code,204);await worker.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins+100);
 // External full refund when order response omits refund IDs; verify refund by API.
 cap.status='REFUNDED';
 const extRefund='WHREFUND1';refunds.set(extRefund,{id:extRefund,status:'COMPLETED',amount:cap.amount,links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/'+cap.id}]});
 const refundEvent=event('REFUND1',{id:extRefund,links:[{rel:'up',href:'https://api.sandbox.paypal.com/v2/payments/captures/'+cap.id}]},'PAYMENT.CAPTURE.REFUNDED');
 assert.equal((await send(refundEvent)).code,204);await worker.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins);
 assert.equal((await send(event('LATECAP1',completedEvent.resource))).code,204);await worker.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins);
 assert.deepEqual([createdCount,capturedCount,refundPosts],monetaryBefore);
 // Bad capture reference never changes wallet; queued event eventually requires review.
 assert.equal((await send(event('BADCAP1',{id:'WRONGCAPTURE',supplementary_data:{related_ids:{order_id:whOrder.paypalOrderId}}}))).code,204);
 await worker.runWebhookQueue();
 db.prepare("UPDATE business_paypal_sandbox_webhooks SET next_at=0,attempts=7 WHERE event_id=?").run('WH-BADCAP1');
 await worker.runWebhookQueue();
 assert.equal(db.prepare('SELECT state FROM business_paypal_sandbox_webhooks WHERE event_id=?').get('WH-BADCAP1').state,'review');
 const wr=(await call('GET',path+'/admin-report')).data.webhooks;
 assert.equal(wr.enabled,true);assert.equal(wr.counts.total,4);assert.equal(wr.counts.processed,3);assert.equal(wr.counts.review,1);
 assert.equal((await call('GET',path+'/admin-report',{uid:2})).code,403);
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins);
 assert(verifyCalls>=7);
 // Persist a verified event before worker runs; temporarily unavailable provider retries.
 const later=(await newOrder(key(14),'coins-100')).data.order;
 paypalOrders.get(later.paypalOrderId).status='APPROVED';loseCapture=true;
 assert.equal((await capture(later.id)).code,502);
 const providerOrder=paypalOrders.get(later.paypalOrderId);
 const laterResource={id:providerOrder.purchase_units[0].payments.captures[0].id,supplementary_data:{related_ids:{order_id:later.paypalOrderId}}};
 assert.equal((await send(event('RESTART1',laterResource))).code,204);
 paypalOrders.delete(later.paypalOrderId);
 await worker.runWebhookQueue();
 assert.equal(db.prepare('SELECT state FROM business_paypal_sandbox_webhooks WHERE event_id=?').get('WH-RESTART1').state,'queued');
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins);
 paypalOrders.set(later.paypalOrderId,providerOrder);
 db.prepare('UPDATE business_paypal_sandbox_webhooks SET next_at=0 WHERE event_id=?').run('WH-RESTART1');
 const restarted=require('../paypalSandbox.js')(app,db,(q,r,n)=>q.currentUser?n():r.sendStatus(401),(q,r,n)=>q.currentUser.id===1?n():r.sendStatus(403),(q,r,n)=>n());
 await restarted.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins+100);
 assert.equal(db.prepare('SELECT state FROM business_paypal_sandbox_webhooks WHERE event_id=?').get('WH-RESTART1').state,'processed');
 assert.equal((await send(event('RESTART1',laterResource))).code,204);
 await restarted.runWebhookQueue();
 assert.equal((await call('GET',path)).data.stats.coins,initialCoins+100);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_wallets').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM business_memberships').get().n,0);
 // Production mode remains disabled even with both sandbox flags.
 process.env.NODE_ENV='production';start();assert.equal((await call('GET',path,{uid:2})).code,404);assert.equal((await refund(u2.id)).code,404);assert.equal((await check(u2.id)).code,404);assert.equal((await send(completedEvent)).code,404);process.env.NODE_ENV='development';
 // Explicitly disabled when missing credentials/flag.
 process.env.PAYPAL_SANDBOX_CUSTOMERS='0';process.env.PAYPAL_SANDBOX_ENABLED='0';const off=new Map();require('../paypalSandbox.js')({get:(p,...f)=>off.set(p,f),post(){}},db,(_q,_r,n)=>n(),(_q,_r,n)=>n(),(_q,_r,n)=>n());let disabled;const disabledRes={set(){},sendStatus(c){disabled=c;}};const disabledFns=off.get(path);let i=0;const next=()=>disabledFns[i++]({get:()=> 'localhost:3000',socket:{remoteAddress:'127.0.0.1'}},disabledRes,next);next();assert.equal(disabled,404);
 console.log('PASS: sandbox-only URL, auth and role guards, localhost/flag, server-set amounts, duplicate requests, buyer approval, validated capture, retry after timeout, mismatched capture and live redirect rejected, isolated sandbox balances, legacy orders, membership extension, pending payments, atomic rollback, restart and fulfillment deduplication, isolated customer orders and balances, owner-only report, production disabled; full refund, ownership and origin guards, pending polling, network retry, atomic rollback, membership recomputation, partial external refund and mismatched provider result blocked; verification-only reconciliation, confirmed external full refund, pending and interrupted capture recovery, persisted review status, no monetary POST; webhook disabled by default, verification failures blocked, verified-event deduplication, durable queue, external full refund by verified event, delayed event safety, retry and restart, wrong capture review.');
})().catch(e=>{console.error(e);process.exitCode=1;});
