'use strict';
const {randomUUID}=require('node:crypto');
// Sandbox-only: no production URLs, no live balances, no real entitlements.
const DAY=86400000;
const base='https://api-m.sandbox.paypal.com';
const localOrigin='http://localhost:3000';
const products=Object.freeze([
  {id:'vip',label:'VIP — 30 يوماً',cents:299,plan:'vip',days:30,coins:0},
  {id:'premium',label:'Premium — 30 يوماً',cents:499,plan:'premium',days:30,coins:0},
  ...[[100,99],[500,399],[1000,699],[5000,2999],[10000,4999]].map(([coins,cents])=>({id:`coins-${coins}`,label:`${coins} Designer Coins`,cents,coins,plan:null,days:0}))
]);
const money=cents=>(cents/100).toFixed(2);
const orderIdValid=id=>typeof id==='string'&&/^[A-Z0-9]{12,32}$/.test(id);
const paymentIdValid=id=>typeof id==='string'&&/^[A-Z0-9]{1,32}$/.test(id);
const uuidValid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
function approvalLink(order){
  const link=order.links?.find(l=>['approve','payer-action'].includes(l.rel));
  if(!link||!orderIdValid(order.id))throw Error('invalid_approval');
  const u=new URL(link.href);
  if(u.protocol!=='https:'||!['www.sandbox.paypal.com','sandbox.paypal.com'].includes(u.hostname)||u.port||u.username||u.password||u.pathname!=='/checkoutnow'||u.searchParams.get('token')!==order.id)throw Error('invalid_approval');
  return u.href;
}
module.exports=(app,db,requireLogin,creator,writeGuard)=>{
  db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_orders(
    id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, capture_request_id TEXT NOT NULL,
    product_id TEXT NOT NULL,label TEXT NOT NULL,amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    paypal_order_id TEXT UNIQUE, approval_url TEXT, capture_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('creating','awaiting_approval','pending_capture','completed','failed')),
    created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,UNIQUE(user_id,request_id)
  ); CREATE INDEX IF NOT EXISTS business_paypal_sandbox_owner ON business_paypal_sandbox_orders(user_id,created_at);`);
  if(!db.prepare('PRAGMA table_info(business_paypal_sandbox_orders)').all().some(c=>c.name==='fulfillment_version')){
    db.exec('ALTER TABLE business_paypal_sandbox_orders ADD COLUMN fulfillment_version INTEGER NOT NULL DEFAULT 0');
  }
  // Independent sandbox ledger: an order/capture can deliver exactly once.
  db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_grants(
    order_id TEXT PRIMARY KEY REFERENCES business_paypal_sandbox_orders(id) ON DELETE CASCADE,
    capture_id TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    coins INTEGER NOT NULL CHECK(coins>=0), plan TEXT CHECK(plan IN ('vip','premium')),
    days INTEGER NOT NULL CHECK(days>=0), expires_at INTEGER, created_at INTEGER NOT NULL,
    CHECK((coins>0 AND plan IS NULL AND days=0 AND expires_at IS NULL) OR
          (coins=0 AND plan IS NOT NULL AND days>0 AND expires_at IS NOT NULL))
  ); CREATE INDEX IF NOT EXISTS business_paypal_sandbox_grants_owner ON business_paypal_sandbox_grants(user_id,plan,expires_at);`);
  // Append-only grant history; full refunds are recorded separately. Never modify real wallets.
  db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_refunds(
    order_id TEXT PRIMARY KEY REFERENCES business_paypal_sandbox_orders(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL UNIQUE, capture_id TEXT NOT NULL UNIQUE,
    refund_id TEXT UNIQUE, amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    state TEXT NOT NULL CHECK(state IN ('requested','pending','review','completed')),
    created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,completed_at INTEGER
  );`);
  // Latest reconciliation observation; separate from the payment/grant/refund ledger.
  db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_checks(
    order_id TEXT PRIMARY KEY REFERENCES business_paypal_sandbox_orders(id) ON DELETE CASCADE,
    result TEXT NOT NULL CHECK(result IN ('awaiting_buyer','approved','pending','payment_confirmed','refund_confirmed','refund_pending','review','unavailable','voided','failed')),
    checked_at INTEGER NOT NULL
  );`);
  const recentCheck=db.prepare('SELECT result,checked_at AS checkedAt FROM business_paypal_sandbox_checks WHERE order_id=?');
  const saveCheck=db.prepare('INSERT INTO business_paypal_sandbox_checks(order_id,result,checked_at) VALUES(?,?,?) ON CONFLICT(order_id) DO UPDATE SET result=excluded.result,checked_at=excluded.checked_at');
  const refundByOrder=db.prepare('SELECT * FROM business_paypal_sandbox_refunds WHERE order_id=?');
  const refundPublic=r=>r?{state:r.state,refundId:r.refund_id,amount:money(r.amount_cents),updatedAt:r.updated_at}:null;
  const clientId=process.env.PAYPAL_CLIENT_ID||'',secret=process.env.PAYPAL_CLIENT_SECRET||'';
  const enabled=process.env.NODE_ENV!=='production'&&process.env.PAYPAL_SANDBOX_ENABLED==='1'&&!!clientId&&!!secret;
  const customerEnabled=process.env.PAYPAL_SANDBOX_CUSTOMERS==='1';
  const webhookId=process.env.PAYPAL_SANDBOX_WEBHOOK_ID||'';
  const webhookEnabled=enabled&&process.env.PAYPAL_SANDBOX_WEBHOOKS==='1'&&orderIdValid(webhookId);
  // Persist only verified event identities and routing metadata, not payer data or signatures.
  db.exec(`CREATE TABLE IF NOT EXISTS business_paypal_sandbox_webhooks(
    event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,paypal_order_id TEXT,capture_id TEXT,
    refund_id TEXT,state TEXT NOT NULL CHECK(state IN ('queued','processed','review')),
    result TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS business_paypal_sandbox_webhooks_queue
    ON business_paypal_sandbox_webhooks(state,next_at);`);
  const eventById=db.prepare('SELECT * FROM business_paypal_sandbox_webhooks WHERE event_id=?');
  const enqueueEvent=db.prepare("INSERT INTO business_paypal_sandbox_webhooks(event_id,event_type,paypal_order_id,capture_id,refund_id,state,next_at,received_at,updated_at) VALUES(?,?,?,?,?,'queued',?,?,?) ON CONFLICT(event_id) DO NOTHING");
  const nextEvent=db.prepare("SELECT * FROM business_paypal_sandbox_webhooks WHERE state='queued' AND next_at<=? ORDER BY next_at,received_at LIMIT 1");
  const updateEvent=db.prepare('UPDATE business_paypal_sandbox_webhooks SET state=?,result=?,attempts=attempts+1,next_at=?,updated_at=? WHERE event_id=?');
  const webhookCounts=db.prepare("SELECT COUNT(*) total,COALESCE(SUM(state='queued'),0) queued,COALESCE(SUM(state='processed'),0) processed,COALESCE(SUM(state='review'),0) review FROM business_paypal_sandbox_webhooks");
  const webhookRows=db.prepare('SELECT event_id AS eventId,event_type AS eventType,state,result,attempts,received_at AS receivedAt,updated_at AS updatedAt FROM business_paypal_sandbox_webhooks ORDER BY received_at DESC,event_id DESC LIMIT 15');
  const byPayPalOrder=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE paypal_order_id=?');
  const byCapture=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE capture_id=?');
  const byRefundId=db.prepare('SELECT o.* FROM business_paypal_sandbox_orders o JOIN business_paypal_sandbox_refunds r ON o.id=r.order_id WHERE r.refund_id=?');
  const activeUser=db.prepare('SELECT id FROM users WHERE id=?');
  const get=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE id=? AND user_id=?');
  const byRequest=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE request_id=? AND user_id=?');
  const insert=db.prepare("INSERT INTO business_paypal_sandbox_orders(id,user_id,request_id,capture_request_id,product_id,label,amount_cents,status,created_at,updated_at,fulfillment_version) VALUES(?,?,?,?,?,?,?,'creating',?,?,1)");
  const recent=db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_orders WHERE user_id=? AND created_at>?');
  const allRecent=db.prepare('SELECT COUNT(*) n FROM business_paypal_sandbox_orders WHERE created_at>?');
  const list=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 30');
  const attach=db.prepare("UPDATE business_paypal_sandbox_orders SET paypal_order_id=?,approval_url=?,status='awaiting_approval',updated_at=? WHERE id=? AND user_id=? AND status='creating'");
  const mark=db.prepare("UPDATE business_paypal_sandbox_orders SET status=?,capture_id=?,updated_at=? WHERE id=? AND user_id=? AND status<>'completed'");
  const reserve=db.transaction((uid,reqId,p)=>{
    const existing=byRequest.get(reqId,uid);
    if(existing){if(existing.product_id!==p.id)throw Error('request_conflict');return existing;}
    if(recent.get(uid,Date.now()-3600000).n>=30||allRecent.get(Date.now()-3600000).n>=100)throw Error('limit');
    const id=randomUUID(),now=Date.now();insert.run(id,uid,reqId,randomUUID(),p.id,p.label,p.cents,now,now);return get.get(id,uid);
  });
  const grantByOrder=db.prepare('SELECT * FROM business_paypal_sandbox_grants WHERE order_id=?');
  const grantInsert=db.prepare('INSERT INTO business_paypal_sandbox_grants(order_id,capture_id,user_id,product_id,amount_cents,coins,plan,days,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
  const activeGrantFilter="NOT EXISTS (SELECT 1 FROM business_paypal_sandbox_refunds r WHERE r.order_id=g.order_id AND r.state='completed')";
  const planExpiry=db.prepare('SELECT MAX(expires_at) AS expiry FROM business_paypal_sandbox_grants g WHERE user_id=? AND plan=? AND '+activeGrantFilter);
  const grantTotals=db.prepare('SELECT COUNT(*) AS fulfilled,COALESCE(SUM(amount_cents),0) AS gross,COALESCE(SUM(coins),0) AS coins FROM business_paypal_sandbox_grants g WHERE user_id=? AND '+activeGrantFilter);
  const orderTotals=db.prepare("SELECT COUNT(*) AS verified,COALESCE(SUM(amount_cents),0) AS gross FROM business_paypal_sandbox_orders WHERE user_id=? AND status='completed'");
  const refundTotals=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(r.amount_cents),0) cents FROM business_paypal_sandbox_refunds r JOIN business_paypal_sandbox_orders o ON o.id=r.order_id WHERE r.state='completed' AND o.user_id=?");
  const stats=uid=>{
    const t=grantTotals.get(uid),paid=orderTotals.get(uid),now=Date.now();
    const memberships=['vip','premium'].map(plan=>({plan,expiresAt:planExpiry.get(uid,plan).expiry??null})).map(m=>({...m,active:m.expiresAt!==null&&m.expiresAt>now}));
    const refunded=refundTotals.get(uid);
    return {refundedOrders:refunded.n,refundedGross:money(refunded.cents),coins:t.coins,fulfilledOrders:t.fulfilled,fulfilledGross:money(t.gross),verifiedOrders:paid.verified,verifiedGross:money(paid.gross),memberships,activePlan:memberships.find(m=>m.plan==='premium'&&m.active)?.plan||(memberships[0].active?'vip':'free')};
  };
  const safe=(row)=>{
    const g=grantByOrder.get(row.id);
    return {check:recentCheck.get(row.id)||null,refund:refundPublic(refundByOrder.get(row.id)),id:row.id,productId:row.product_id,label:row.label,amount:money(row.amount_cents),currency:'USD',status:row.status,paypalOrderId:row.paypal_order_id,captureId:row.capture_id,approvalUrl:row.status==='awaiting_approval'?row.approval_url:null,createdAt:row.created_at,updatedAt:row.updated_at,fulfillmentEligible:row.fulfillment_version===1,grant:g?{coins:g.coins,plan:g.plan,days:g.days,expiresAt:g.expires_at,createdAt:g.created_at}:null};
  };
  const hostGuard=(req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled||req.get('Host')!=='localhost:3000'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress))return res.sendStatus(404);next();};
  // Ordinary users are admitted only on an explicitly enabled, local test server.
  const storeWriteGuard=(req,res,next)=>{const origin=req.get('Origin');if(origin&&origin!==localOrigin)return res.sendStatus(403);return writeGuard(req,res,next);};
  const customerGuard=(req,res,next)=>{
    if(!customerEnabled)return creator(req,res,next);
    const uid=req.currentUser?.id;
    if(!Number.isSafeInteger(uid)||uid<1||!activeUser.get(uid))return res.sendStatus(403);
    next();
  };
  let cachedToken=null,tokenExpires=0;
  async function token(){
    if(cachedToken&&tokenExpires>Date.now())return cachedToken;
    const r=await fetch(base+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(clientId+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',signal:AbortSignal.timeout(20000),redirect:'error'});
    if(!r.ok)throw Error('paypal_auth');const d=await r.json();if(typeof d.access_token!=='string'||!d.access_token)throw Error('paypal_auth');
    cachedToken=d.access_token;tokenExpires=Date.now()+Math.max(0,Math.min(Number(d.expires_in)||300,3600)-30)*1000;return cachedToken;
  }
  async function remote(path,{method='GET',body,requestId}={}){
    const auth=await token();const headers={Authorization:'Bearer '+auth,'Content-Type':'application/json',Prefer:'return=representation'};
    if(requestId)headers['PayPal-Request-Id']=requestId;
    const r=await fetch(base+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000),redirect:'error'});
    if(r.status===401){cachedToken=null;tokenExpires=0;}
    if(!r.ok){const e=Error('paypal_remote');e.http=r.status;throw e;}return r.json();
  }
  const path='/api/business/paypal-sandbox';
  const inFlight=new Set();
  function replyError(res,e){if(e.message==='limit')return res.sendStatus(429);if(['request_conflict','old_request','busy','not_approved','invalid_state'].includes(e.message))return res.status(409).json({error:e.message});console.error('PayPal sandbox request failed:',e.message==='paypal_auth'?'authentication':e.message==='paypal_remote'?'provider':'validation/network');return res.status(502).json({error:'sandbox_request_failed'});}
  function verifiedUnit(order,row){
    if(order.id!==row.paypal_order_id||!Array.isArray(order.purchase_units)||order.purchase_units.length!==1)throw Error('order_mismatch');
    const unit=order.purchase_units[0];if(unit.reference_id!==row.id||unit.custom_id!==row.id||unit.amount?.currency_code!=='USD'||unit.amount?.value!==money(row.amount_cents))throw Error('order_mismatch');return unit;
  }
  // Atomic local fulfillment. If SQLite fails, both the status and grant roll back.
  // The next capture attempt reads the already-completed PayPal order and retries.
  const settle=db.transaction((id,uid,status,captureId)=>{
    const row=get.get(id,uid);
    if(!row)throw Error('order_missing');
    if(row.status==='completed'){
      if(row.capture_id!==captureId||status!=='completed')throw Error('capture_mismatch');
      if(row.fulfillment_version===1&&!grantByOrder.get(id))throw Error('grant_missing');
      return row;
    }
    if(row.status==='failed')throw Error('invalid_state');
    if(row.capture_id&&row.capture_id!==captureId)throw Error('capture_mismatch');
    if(status==='completed'&&row.fulfillment_version===1){
      const p=products.find(x=>x.id===row.product_id);
      if(!p||p.cents!==row.amount_cents)throw Error('product_mismatch');
      const now=Date.now(),expiry=p.plan?Math.max(now,planExpiry.get(uid,p.plan).expiry||0)+p.days*DAY:null;
      grantInsert.run(id,captureId,uid,p.id,row.amount_cents,p.coins,p.plan,p.days,expiry,now);
    }
    mark.run(status,captureId,Date.now(),id,uid);
    return get.get(id,uid);
  });
  async function reconcile(order,row){
    const unit=verifiedUnit(order,row),captures=unit.payments?.captures||[];
    if(captures.length!==1)throw Error('capture_missing');
    const c=captures[0];if(!paymentIdValid(c.id)||c.amount?.currency_code!=='USD'||c.amount?.value!==money(row.amount_cents))throw Error('capture_mismatch');
    let status;
    if(order.status==='COMPLETED'&&c.status==='COMPLETED')status='completed';
    else if(c.status==='PENDING')status='pending_capture';
    else if(['DECLINED','FAILED','DENIED'].includes(c.status))status='failed';
    else throw Error('capture_unverified');
    return settle.immediate(row.id,row.user_id,status,c.id);
  }
  // One full refund per delivered sandbox order. A durable request ID is persisted
  // BEFORE contacting PayPal. No client-supplied amount, capture ID or user ID.
  const orderAny=db.prepare('SELECT * FROM business_paypal_sandbox_orders WHERE id=?');
  const initRefund=db.prepare("INSERT INTO business_paypal_sandbox_refunds(order_id,request_id,capture_id,amount_cents,state,created_at,updated_at) VALUES(?,?,?,?,'requested',?,?)");
  const saveRefund=db.prepare("UPDATE business_paypal_sandbox_refunds SET refund_id=COALESCE(refund_id,?),state=?,updated_at=?,completed_at=CASE WHEN ?='completed' THEN ? ELSE NULL END WHERE order_id=? AND state<>'completed'");
  const activePlanGrants=db.prepare('SELECT g.* FROM business_paypal_sandbox_grants g WHERE user_id=? AND plan=? AND '+activeGrantFilter+' ORDER BY created_at,order_id');
  const setExpiry=db.prepare('UPDATE business_paypal_sandbox_grants SET expires_at=? WHERE order_id=?');
  const reserveRefund=db.transaction(row=>{
    const existing=refundByOrder.get(row.id);if(existing)return existing;
    const now=Date.now();initRefund.run(row.id,randomUUID(),row.capture_id,row.amount_cents,now,now);
    return refundByOrder.get(row.id);
  });
  const recordRefund=db.transaction((row,refundId,state)=>{
    const saved=refundByOrder.get(row.id);
    if(!saved||saved.capture_id!==row.capture_id||saved.amount_cents!==row.amount_cents||
       (saved.refund_id&&refundId&&saved.refund_id!==refundId))throw Error('refund_mismatch');
    if(saved.state==='completed')return saved;
    const now=Date.now();
    saveRefund.run(refundId,state,now,state,now,row.id);
    if(state==='completed'){
      // Rebuild only active test membership periods in original purchase order.
      // Preserve refunded grants for audit; never extend other users' memberships.
      const g=grantByOrder.get(row.id);
      if(!g)throw Error('grant_missing');
      if(g.plan){
        let expiry=0;
        for(const other of activePlanGrants.all(g.user_id,g.plan)){
          expiry=Math.max(expiry,other.created_at)+other.days*DAY;
          setExpiry.run(expiry,other.order_id);
        }
      }
    }
    return refundByOrder.get(row.id);
  });
  function validRefund(r,row){
    if(!paymentIdValid(r.id)||r.amount?.currency_code!=='USD'||r.amount?.value!==money(row.amount_cents))throw Error('refund_mismatch');
    // Verify PayPal associates this exact refund with our previously verified capture.
    const up=r.links?.find(l=>l.rel==='up');
    if(!up)throw Error('refund_mismatch');
    const u=new URL(up.href);
    if(u.protocol!=='https:'||!['api-m.sandbox.paypal.com','api.sandbox.paypal.com'].includes(u.hostname)||u.username||u.password||u.port||u.pathname!=='/v2/payments/captures/'+row.capture_id)throw Error('refund_mismatch');
    return r;
  }
  async function readCapture(row){
    const order=await remote('/v2/checkout/orders/'+row.paypal_order_id);
    const unit=verifiedUnit(order,row),cs=unit.payments?.captures||[];
    if(cs.length!==1||cs[0].id!==row.capture_id||cs[0].amount?.currency_code!=='USD'||cs[0].amount?.value!==money(row.amount_cents))throw Error('capture_mismatch');
    const c=await remote('/v2/payments/captures/'+row.capture_id);
    if(c.id!==row.capture_id||c.amount?.currency_code!=='USD'||c.amount?.value!==money(row.amount_cents))throw Error('capture_mismatch');
    return c;
  }
  app.post(path+'/admin-refund/:id',requireLogin,creator,hostGuard,storeWriteGuard,async(req,res)=>{
    const id=req.params.id;
    if(!uuidValid(id)||req.body?.confirm!==true)return res.sendStatus(400);
    if(req.get('Origin')!==localOrigin)return res.sendStatus(403);
    const row=orderAny.get(id),g=row&&grantByOrder.get(id);
    if(!row)return res.sendStatus(404);
    if(row.status!=='completed'||!g||row.fulfillment_version!==1||!orderIdValid(row.paypal_order_id)||!paymentIdValid(row.capture_id))return res.sendStatus(409);
    let saved=refundByOrder.get(id);
    if(saved?.state==='completed')return res.json({refund:refundPublic(saved)});
    if(inFlight.has(id))return replyError(res,Error('busy'));
    inFlight.add(id);
    try{
      let result;
      if(saved?.refund_id){
        // Poll, do not issue a second refund, even when PayPal returns failed/pending.
        result=validRefund(await remote('/v2/payments/refunds/'+saved.refund_id),row);
        if(result.id!==saved.refund_id)throw Error('refund_mismatch');
      }else{
        if(saved?.state==='review')return res.status(409).json({error:'refund_review'});
        const capture=await readCapture(row);
        if(!saved&&capture.status!=='COMPLETED')return res.status(409).json({error:'refund_review'});
        if(saved&&(!['COMPLETED','REFUNDED'].includes(capture.status)||Date.now()-saved.created_at>15*60*1000)){
          recordRefund.immediate(row,null,'review');return res.status(409).json({error:'refund_review'});
        }
        saved=reserveRefund.immediate(row);
        // Another worker might have saved a result during the asynchronous preflight.
        if(saved.state==='completed')return res.json({refund:refundPublic(saved)});
        if(saved.refund_id||saved.state==='review')return res.status(409).json({error:'busy'});
        try{
          result=validRefund(await remote('/v2/payments/captures/'+row.capture_id+'/refund',{
            method:'POST',requestId:saved.request_id,body:{amount:{currency_code:'USD',value:money(row.amount_cents)},custom_id:row.id}
          }),row);
        }catch(e){
          // An ambiguous network/5xx result may be retried with the SAME key for 15 minutes.
          // Definitive refusal or mismatched result needs manual review, never a new key.
          if((e.http&&e.http>=400&&e.http<500&&![401,408,409,429].includes(e.http))||e.message==='refund_mismatch'){
            recordRefund.immediate(row,null,'review');return res.status(409).json({error:'refund_review'});
          }
          throw e;
        }
      }
      const state=result.status==='COMPLETED'?'completed':result.status==='PENDING'?'pending':'review';
      const updated=recordRefund.immediate(row,result.id,state);
      return res.json({refund:refundPublic(updated)});
    }catch(e){return replyError(res,e);}finally{inFlight.delete(id);}
  });
  // Reconciliation reads existing provider resources ONLY. No create/capture/refund POST.
  // A successful read can repair local delivery or revoke a fully refunded test grant.
  // Partial/multiple refunds, missing identifiers and inconsistent states require review.
  async function syncExisting(row,{captureHint=null,refundHint=null}={}){
    const order=await remote('/v2/checkout/orders/'+row.paypal_order_id);
    const unit=verifiedUnit(order,row),captures=unit.payments?.captures||[];
    if(!Array.isArray(captures)||captures.length>1)throw Error('capture_mismatch');
    if(captures.length===0){
      if(captureHint||refundHint)return 'review';
      if(row.capture_id||row.status==='completed'||row.status==='pending_capture')return 'review';
      if(order.status==='VOIDED'){
        mark.run('failed',null,Date.now(),row.id,row.user_id);
        return 'voided';
      }
      if(order.status==='APPROVED')return 'approved';
      if(['CREATED','PAYER_ACTION_REQUIRED','SAVED'].includes(order.status))return 'awaiting_buyer';
      return 'review';
    }
    const found=captures[0];
    if(!paymentIdValid(found.id)||(captureHint&&captureHint!==found.id)||(row.capture_id&&row.capture_id!==found.id)||found.amount?.currency_code!=='USD'||found.amount?.value!==money(row.amount_cents))throw Error('capture_mismatch');
    const cap=await remote('/v2/payments/captures/'+found.id);
    if(cap.id!==found.id||cap.amount?.currency_code!=='USD'||cap.amount?.value!==money(row.amount_cents))throw Error('capture_mismatch');
    const saved=refundByOrder.get(row.id),grant=grantByOrder.get(row.id);
    if(saved?.refund_id){
      if(refundHint&&refundHint!==saved.refund_id)return 'review';
      if(!paymentIdValid(saved.refund_id)||!grant||row.status!=='completed')return 'review';
      const r=validRefund(await remote('/v2/payments/refunds/'+saved.refund_id),row);
      if(r.id!==saved.refund_id)throw Error('refund_mismatch');
      if(r.status==='COMPLETED'){recordRefund.immediate(row,r.id,'completed');return 'refund_confirmed';}
      // A previously completed refund is never undone by a stale/inconsistent provider response.
      if(saved.state==='completed')return 'review';
      if(r.status==='PENDING'){recordRefund.immediate(row,r.id,'pending');return 'refund_pending';}
      recordRefund.immediate(row,r.id,'review');return 'review';
    }
    if(cap.status==='PARTIALLY_REFUNDED'||found.status==='PARTIALLY_REFUNDED')return 'review';
    if(cap.status==='REFUNDED'||found.status==='REFUNDED'){
      if(cap.status!=='REFUNDED'||found.status!=='REFUNDED'||!grant||row.status!=='completed')return 'review';
      const rs=unit.payments?.refunds;
      // Do not guess refund IDs, and do not combine partial refunds into an automatic revocation.
      // The signed event may supply a refund ID absent from the order.
      // Verify the actual refund amount, status and original capture by API.
      if(rs!==undefined&&(!Array.isArray(rs)||rs.length>1))return 'review';
      const rid=refundHint||(Array.isArray(rs)&&rs.length===1?rs[0].id:null);
      if(!paymentIdValid(rid)||(Array.isArray(rs)&&rs.length===1&&rs[0].id!==rid))return 'review';
      const r=validRefund(await remote('/v2/payments/refunds/'+rid),row);
      if(r.id!==rid)return 'review';
      if(!['COMPLETED','PENDING'].includes(r.status))return 'review';
      reserveRefund.immediate(row);
      recordRefund.immediate(row,r.id,r.status==='COMPLETED'?'completed':'pending');
      return r.status==='COMPLETED'?'refund_confirmed':'refund_pending';
    }
    if(refundHint)return 'review'; // Refund event not yet reflected in authoritative capture.
    if(saved)return 'review'; // Uncertain refund request with no confirmed refund ID.
    if(found.status!==cap.status)return 'review';
    if(row.status==='completed'){
      return cap.status==='COMPLETED'&&order.status==='COMPLETED'&&grant?'payment_confirmed':'review';
    }
    if(row.status==='failed')return cap.status==='FAILED'||cap.status==='DECLINED'||cap.status==='DENIED'?'failed':'review';
    if(cap.status==='COMPLETED'&&order.status==='COMPLETED'){
      await reconcile(order,row);return 'payment_confirmed';
    }
    if(cap.status==='PENDING'){
      await reconcile(order,row);return 'pending';
    }
    if(['FAILED','DECLINED','DENIED'].includes(cap.status)){
      await reconcile(order,row);return 'failed';
    }
    return 'review';
  }
  const checkFailure=e=>e.http||e.message==='paypal_auth'||e.message==='paypal_remote'||e.name==='TimeoutError'||e.name==='AbortError'||e instanceof TypeError?'unavailable':'review';
  app.post(path+'/admin-check/:id',requireLogin,creator,hostGuard,storeWriteGuard,async(req,res)=>{
    const id=req.params.id;
    if(!uuidValid(id))return res.sendStatus(400);
    if(req.get('Origin')!==localOrigin)return res.sendStatus(403);
    const row=orderAny.get(id);
    if(!row)return res.sendStatus(404);
    if(row.fulfillment_version!==1||!orderIdValid(row.paypal_order_id))return res.sendStatus(409);
    if(inFlight.has(id))return replyError(res,Error('busy'));
    inFlight.add(id);
    try{
      const result=await syncExisting(row);
      saveCheck.run(id,result,Date.now());
      return res.json({check:recentCheck.get(id),order:safe(orderAny.get(id))});
    }catch(e){
      // Inconsistent resources or data are not a reason to credit or debit the test wallet.
      const result=checkFailure(e);
      saveCheck.run(id,result,Date.now());
      return res.json({check:recentCheck.get(id),order:safe(orderAny.get(id))});
    }finally{inFlight.delete(id);}
  });
  // Local-only webhook receiver. A distinct HTTPS ingress forwarding ONLY this
  // route will be required for real delivery testing; never expose the store.
  const captureEvents=new Set(['PAYMENT.CAPTURE.COMPLETED','PAYMENT.CAPTURE.PENDING','PAYMENT.CAPTURE.DENIED','PAYMENT.CAPTURE.DECLINED']);
  const refundEvent='PAYMENT.CAPTURE.REFUNDED';
  function resourceLink(resource,kind){
    for(const link of Array.isArray(resource.links)?resource.links:[]){
      if(link?.rel!=='up'||typeof link.href!=='string')continue;
      try{
        const u=new URL(link.href);
        const prefix=kind==='order'?'/v2/checkout/orders/':'/v2/payments/captures/';
        if(u.protocol==='https:'&&['api.sandbox.paypal.com','api-m.sandbox.paypal.com'].includes(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.startsWith(prefix)){
          const id=u.pathname.slice(prefix.length);
          if(paymentIdValid(id))return id;
        }
      }catch{}
    }
    return null;
  }
  function signatureHeaders(req,event){
    const names={transmission_id:'PayPal-Transmission-Id',transmission_time:'PayPal-Transmission-Time',cert_url:'PayPal-Cert-Url',auth_algo:'PayPal-Auth-Algo',transmission_sig:'PayPal-Transmission-Sig'};
    const v={};for(const [k,h] of Object.entries(names)){const x=req.get(h);if(typeof x!=='string'||!x||x.length>2048)return null;v[k]=x;}
    if(v.auth_algo!=='SHA256withRSA'||!Number.isFinite(Date.parse(v.transmission_time))||!/^[-A-Za-z0-9+/=]+$/.test(v.transmission_sig))return null;
    try{const u=new URL(v.cert_url);if(u.protocol!=='https:'||!['api.sandbox.paypal.com','api-m.sandbox.paypal.com'].includes(u.hostname)||u.username||u.password||u.port||u.search||u.hash||!/^\/v1\/notifications\/certs\/CERT-[A-Za-z0-9-]+$/.test(u.pathname))return null;}catch{return null;}
    return {...v,webhook_id:webhookId,webhook_event:event};
  }
  let receiving=0;
  app.post(path+'/webhook',hostGuard,async(req,res)=>{
    if(!webhookEnabled)return res.sendStatus(404);
    const event=req.body;
    if(!req.is('application/json')||!event||typeof event!=='object'||Array.isArray(event)||
       typeof event.id!=='string'||!/^WH-[A-Z0-9-]{5,100}$/.test(event.id)||
       typeof event.event_type!=='string'||event.event_type.length>100||
       Buffer.byteLength(JSON.stringify(event))>128*1024)return res.sendStatus(400);
    const verification=signatureHeaders(req,event);if(!verification)return res.sendStatus(400);
    if(receiving>=4)return res.sendStatus(503);
    receiving++;
    try{
      // Never trust JSON, a secret URL, user session, or a simulator result as proof.
      const verified=await remote('/v1/notifications/verify-webhook-signature',{method:'POST',body:verification});
      if(verified.verification_status!=='SUCCESS')return res.sendStatus(403);
      const type=event.event_type;
      if(!captureEvents.has(type)&&type!==refundEvent)return res.sendStatus(204);
      const r=event.resource;
      if(!r||typeof r!=='object'||!paymentIdValid(r.id))return res.sendStatus(400);
      const related=r.supplementary_data?.related_ids||{};
      const oid=orderIdValid(related.order_id)?related.order_id:resourceLink(r,'order');
      const cid=type===refundEvent?(paymentIdValid(related.capture_id)?related.capture_id:resourceLink(r,'capture')):r.id;
      const rid=type===refundEvent?r.id:null;
      const now=Date.now();
      enqueueEvent.run(event.id,type,oid,cid,rid,now,now,now);
      // Acknowledge after durable insert; worker retries independently.
      return res.sendStatus(204);
    }catch{return res.sendStatus(503);}finally{receiving--;}
  });
  let workerBusy=false;
  const retryEvent=(e,result)=>{
    const now=Date.now(),final=e.attempts>=7;
    updateEvent.run(final?'review':'queued',result,now+Math.min(300000,2000*2**e.attempts),now,e.event_id);
  };
  async function runWebhookQueue(){
    if(!webhookEnabled||workerBusy)return;
    workerBusy=true;
    let id=null,locked=false,e;
    try{
      e=nextEvent.get(Date.now());if(!e)return;
      // Match only a known local order or previously recorded capture/refund.
      const matches=[e.paypal_order_id&&byPayPalOrder.get(e.paypal_order_id),e.capture_id&&byCapture.get(e.capture_id),e.refund_id&&byRefundId.get(e.refund_id)].filter(Boolean);
      if(!matches.length){retryEvent(e,'order_missing');return;}
      const row=matches[0];id=row.id;
      if(matches.some(x=>x.id!==id)||(e.paypal_order_id&&e.paypal_order_id!==row.paypal_order_id)||
        row.fulfillment_version!==1||!orderIdValid(row.paypal_order_id)){
        updateEvent.run('review','order_mismatch',Date.now(),Date.now(),e.event_id);return;
      }
      if(inFlight.has(id))return;
      inFlight.add(id);locked=true;
      const result=await syncExisting(orderAny.get(id),{captureHint:e.capture_id,refundHint:e.refund_id});
      // Re-read current provider state, so delayed/out-of-order events cannot undo a refund.
      saveCheck.run(id,result,Date.now());
      if(result==='review'){retryEvent(e,result);return;}
      const settled=e.event_type===refundEvent?result==='refund_confirmed':
        ['payment_confirmed','refund_confirmed','failed','voided'].includes(result)||
        (e.event_type==='PAYMENT.CAPTURE.PENDING'&&result==='pending');
      if(!settled){retryEvent(e,result);return;}
      updateEvent.run('processed',result,Date.now(),Date.now(),e.event_id);
    }catch(err){
      if(e){try{const result=checkFailure(err);if(locked)saveCheck.run(id,result,Date.now());retryEvent(e,result);}catch{console.error('Sandbox webhook queue database unavailable');}}
    }finally{if(locked)inFlight.delete(id);workerBusy=false;}
  }
  if(webhookEnabled){const timer=setInterval(()=>{void runWebhookQueue();},2000);timer.unref();}
  // Owner-only all-customer report. No approval URLs, credentials or payer details.
  const reportTotals=db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END),0) AS verified,COALESCE(SUM(CASE WHEN status='completed' THEN amount_cents ELSE 0 END),0) AS gross,COALESCE(SUM(CASE WHEN status IN ('creating','awaiting_approval','pending_capture') THEN 1 ELSE 0 END),0) AS openOrders FROM business_paypal_sandbox_orders");
  const reportGrants=db.prepare('SELECT COUNT(*) AS fulfilled,COUNT(DISTINCT user_id) AS customers,COALESCE(SUM(amount_cents),0) AS gross,COALESCE(SUM(coins),0) AS coins FROM business_paypal_sandbox_grants g WHERE '+activeGrantFilter);
  const reportRefunds=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(amount_cents),0) cents FROM business_paypal_sandbox_refunds WHERE state='completed'");
  const reportRows=db.prepare('SELECT o.id,o.label,o.amount_cents,o.status,o.created_at,o.capture_id,o.paypal_order_id,o.fulfillment_version,u.username,g.order_id AS delivered FROM business_paypal_sandbox_orders o JOIN users u ON u.id=o.user_id LEFT JOIN business_paypal_sandbox_grants g ON g.order_id=o.id ORDER BY o.created_at DESC,o.id DESC LIMIT 50');
  app.get(path+'/admin-report',requireLogin,creator,hostGuard,(req,res)=>{
    const t=reportTotals.get(),g=reportGrants.get(),r=reportRefunds.get();
    res.json({mode:'sandbox',realPaymentsEnabled:false,refundsEnabled:true,reconciliationEnabled:true,webhooks:{enabled:webhookEnabled,localOnly:true,counts:webhookCounts.get(),events:webhookRows.all()},totals:{refunded:r.n,refundedGross:money(r.cents),grossAfterRefunds:money(t.gross-r.cents),orders:t.total,verified:t.verified,verifiedGross:money(t.gross),openOrders:t.openOrders,fulfilled:g.fulfilled,customers:g.customers,fulfilledGross:money(g.gross),coins:g.coins},orders:reportRows.all().map(o=>({id:o.id,username:o.username,label:o.label,amount:money(o.amount_cents),status:o.status,createdAt:o.created_at,captureId:o.capture_id,delivered:!!o.delivered&&refundByOrder.get(o.id)?.state!=='completed',checkEligible:o.fulfillment_version===1&&orderIdValid(o.paypal_order_id),check:recentCheck.get(o.id)||null,refundEligible:!!o.delivered&&o.status==='completed',refund:refundPublic(refundByOrder.get(o.id))}))});
  });
  app.get(path,requireLogin,customerGuard,hostGuard,(req,res)=>res.json({mode:'sandbox',realPaymentsEnabled:false,fulfillmentVersion:1,storeVersion:67,viewerId:req.currentUser.id,products,stats:stats(req.currentUser.id),orders:list.all(req.currentUser.id).map(safe)}));
  app.post(path,requireLogin,customerGuard,hostGuard,storeWriteGuard,async(req,res)=>{
    const p=products.find(x=>x.id===req.body?.productId),key=req.body?.requestId,uid=req.currentUser.id;
    if(!p||!uuidValid(key))return res.sendStatus(400);
    let row,locked=false;
    try{
      row=reserve.immediate(uid,key,p);if(row.paypal_order_id)return res.json({order:safe(row)});
      if(Date.now()-row.created_at>30*60*1000)throw Error('old_request');
      if(inFlight.has(row.id))throw Error('busy');inFlight.add(row.id);locked=true;
      const created=await remote('/v2/checkout/orders',{method:'POST',requestId:row.id,body:{intent:'CAPTURE',purchase_units:[{reference_id:row.id,custom_id:row.id,description:p.label,amount:{currency_code:'USD',value:money(p.cents)}}],payment_source:{paypal:{experience_context:{brand_name:'Almousamimin Sandbox',shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',return_url:localOrigin+'/business.html?paypal_sandbox=return',cancel_url:localOrigin+'/business.html?paypal_sandbox=cancel'}}}}});
      const approval=approvalLink(created);attach.run(created.id,approval,Date.now(),row.id,uid);return res.json({order:safe(get.get(row.id,uid))});
    }catch(e){return replyError(res,e);}finally{if(locked)inFlight.delete(row.id);}
  });
  app.post(path+'/:id/capture',requireLogin,customerGuard,hostGuard,storeWriteGuard,async(req,res)=>{
    const uid=req.currentUser.id,id=req.params.id;if(!uuidValid(id))return res.sendStatus(400);
    const row=get.get(id,uid);if(!row)return res.sendStatus(404);if(!orderIdValid(row.paypal_order_id))return res.sendStatus(409);
    if(row.status==='completed'||row.status==='failed')return res.json({order:safe(row)});
    if(inFlight.has(id))return replyError(res,Error('busy'));inFlight.add(id);
    try{
      const url='/v2/checkout/orders/'+row.paypal_order_id;
      let order=await remote(url);verifiedUnit(order,row);
      if(order.status==='APPROVED'&&!order.purchase_units[0].payments?.captures?.length){
        try{await remote(url+'/capture',{method:'POST',body:{},requestId:row.capture_request_id});}
        catch(e){if(e.http!==422)throw e;}
        // Re-read the authoritative order even after a capture response or replay.
        order=await remote(url);
      }
      if(order.status==='COMPLETED'||order.purchase_units?.[0]?.payments?.captures?.length){const updated=await reconcile(order,row);return res.json({order:safe(updated)});}
      if(['CREATED','PAYER_ACTION_REQUIRED','SAVED','APPROVED'].includes(order.status))throw Error('not_approved');
      throw Error('invalid_state');
    }catch(e){return replyError(res,e);}finally{inFlight.delete(id);}
  });
  return {runWebhookQueue};
};
