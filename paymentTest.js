'use strict';
const { randomUUID } = require('node:crypto');
const catalog = Object.freeze([
  {id:'vip',label:'VIP — 30 يوماً',cents:299},
  {id:'premium',label:'Premium — 30 يوماً',cents:499},
  ...[[100,99],[500,399],[1000,699],[5000,2999],[10000,4999]].map(([coins,cents])=>({id:`coins-${coins}`,label:`${coins} Designer Coins`,cents}))
]);
// This is a closed simulator, NOT a payment provider integration.
module.exports = (app, db, requireLogin, creator, writeGuard) => {
  db.exec(`CREATE TABLE IF NOT EXISTS business_test_payments (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    currency TEXT NOT NULL CHECK(currency='USD'), status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','cancelled')),
    created_at INTEGER NOT NULL, completed_at INTEGER,
    request_id TEXT NOT NULL, UNIQUE(user_id,request_id)
  ); CREATE INDEX IF NOT EXISTS business_test_payments_user ON business_test_payments(user_id,created_at);`);
  const get=db.prepare('SELECT id,product_id,amount_cents,currency,status,created_at,completed_at FROM business_test_payments WHERE id=? AND user_id=?');
  const previous=db.prepare('SELECT id,product_id FROM business_test_payments WHERE user_id=? AND request_id=?');
  const insert=db.prepare("INSERT INTO business_test_payments(id,user_id,product_id,amount_cents,currency,status,created_at,request_id) VALUES(?,?,?,?,'USD','pending',?,?)");
  const history=db.prepare('SELECT id,product_id,amount_cents,currency,status,created_at,completed_at FROM business_test_payments WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 30');
  const update=db.prepare("UPDATE business_test_payments SET status=?,completed_at=? WHERE id=? AND user_id=? AND status='pending'");
  const pending=db.prepare("SELECT COUNT(*) AS n FROM business_test_payments WHERE user_id=? AND status='pending'");
  const recent=db.prepare('SELECT COUNT(*) AS n FROM business_test_payments WHERE user_id=? AND created_at>?');
  const create=db.transaction((uid,product,requestId)=>{
    const prior=previous.get(uid,requestId);
    if(prior){if(prior.product_id!==product.id)throw Error('conflict');return get.get(prior.id,uid);}
    if(pending.get(uid).n>=20||recent.get(uid,Date.now()-3600000).n>=60)throw Error('limit');
    const id=randomUUID();insert.run(id,uid,product.id,product.cents,Date.now(),requestId);return get.get(id,uid);
  });
  app.get('/api/business/test-payments',requireLogin,creator,(req,res)=>{
    res.set('Cache-Control','no-store');res.json({mode:'test',currency:'USD',realPaymentsEnabled:false,catalog,orders:history.all(req.currentUser.id)});
  });
  app.post('/api/business/test-payments',requireLogin,creator,writeGuard,(req,res)=>{
    const {productId,requestId}=req.body||{};
    const product=catalog.find(x=>x.id===productId);
    if(!product||typeof requestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))return res.sendStatus(400);
    try{res.set('Cache-Control','no-store');res.json({mode:'test',order:create.immediate(req.currentUser.id,product,requestId)});}catch(e){if(e.message==='limit')return res.sendStatus(429);if(e.message==='conflict')return res.sendStatus(409);console.error('Test payment create failed');res.sendStatus(500);}
  });
  app.post('/api/business/test-payments/:id/resolve',requireLogin,creator,writeGuard,(req,res)=>{
    const {outcome}=req.body||{},id=req.params.id,uid=req.currentUser.id;
    if(typeof id!=='string'||! /^[a-f0-9-]{36}$/.test(id)||!['succeeded','failed','cancelled'].includes(outcome))return res.sendStatus(400);
    const order=get.get(id,uid);if(!order)return res.sendStatus(404);
    if(order.status===outcome){res.set('Cache-Control','no-store');return res.json({mode:'test',order});}
    if(order.status!=='pending'||!update.run(outcome,Date.now(),id,uid).changes)return res.sendStatus(409);
    res.set('Cache-Control','no-store');res.json({mode:'test',order:get.get(id,uid)});
  });
};
