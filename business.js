const db = require('./database');
module.exports = function(app, requireLogin, io) {
  db.exec(`CREATE TABLE IF NOT EXISTS business_wallets (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    coins INTEGER NOT NULL DEFAULT 0 CHECK(coins >= 0 AND coins <= 9007199254740991)
  ); CREATE TABLE IF NOT EXISTS business_memberships (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL CHECK(plan IN ('vip','premium')),
    expires_at INTEGER NOT NULL
  );`);
  const wallet = db.prepare('SELECT coins FROM business_wallets WHERE user_id=?');
  const membership = db.prepare('SELECT plan, expires_at FROM business_memberships WHERE user_id=?');
  app.get('/api/business/me', requireLogin, (req,res) => {
    const id = req.currentUser.id;
    const member = membership.get(id);
    const active = member && member.expires_at > Date.now();
    res.set('Cache-Control','no-store');
    res.json({coins: wallet.get(id)?.coins ?? 0, plan: active ? member.plan : 'free', expiresAt: active ? member.expires_at : null, paymentsEnabled:false});
  });
  // Public cosmetic badges only; no balances or expiry dates are exposed.
  app.post('/api/business/badges', requireLogin, (req,res) => {
    const ids=req.body?.ids;
    if(!Array.isArray(ids)||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1))return res.sendStatus(400);
    const result={}; const now=Date.now();
    for(const id of new Set(ids)){const m=membership.get(id);result[id]=m&&m.expires_at>now?m.plan:'free';}
    res.set('Cache-Control','no-store');res.json(result);
  });
  db.exec(`CREATE TABLE IF NOT EXISTS business_ledger (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, actor_id INTEGER NOT NULL,
    delta INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, created_at INTEGER NOT NULL
  )`);
  const user = db.prepare('SELECT id, username, role FROM users WHERE id=?');
  const lookup = db.prepare('SELECT id, username FROM users WHERE username=?');
  const log = db.prepare('INSERT INTO business_ledger(user_id,actor_id,delta,action,detail,created_at) VALUES(?,?,?,?,?,?)');
  const credit = db.prepare(`INSERT INTO business_wallets(user_id,coins) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET coins=coins+excluded.coins`);
  const debit = db.prepare('UPDATE business_wallets SET coins=coins-? WHERE user_id=? AND coins>=?');
  const setPlan = db.prepare(`INSERT INTO business_memberships(user_id,plan,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET plan=excluded.plan,expires_at=excluded.expires_at`);
  function creator(req,res,next){const u=user.get(req.currentUser.id);if(!u||u.id!==1||u.role!=='creator')return res.sendStatus(403);next();}
  function writeGuard(req,res,next){if(!req.is('application/json')||req.get('X-Business-Action')!=='1'||req.get('Sec-Fetch-Site')==='cross-site')return res.sendStatus(403);next();}
  db.exec(`CREATE TABLE IF NOT EXISTS business_appearance (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, color TEXT NOT NULL, frame TEXT NOT NULL, theme TEXT NOT NULL)`);
  for(const k of ['bubble','effect'])if(!db.prepare('PRAGMA table_info(business_appearance)').all().some(c=>c.name===k))db.exec(`ALTER TABLE business_appearance ADD COLUMN ${k} TEXT NOT NULL DEFAULT 'default'`);
  const appearance=db.prepare('SELECT color,frame,theme,bubble,effect FROM business_appearance WHERE user_id=?');
  const choices={color:{vip:['default','gold','sky','green','pink'],premium:['default','gold','sky','green','pink','purple','red','cyan','aurora','sunset']},frame:{vip:['default','gold','sky'],premium:['default','gold','sky','purple','glow']},theme:{vip:['default','midnight','ocean'],premium:['default','midnight','ocean','royal','galaxy']},bubble:{vip:['default'],premium:['default','violet','ocean','rose']},effect:{vip:['default','halo'],premium:['default','halo','sparkle']}};
  function activePlan(id){const m=membership.get(id);return m&&m.expires_at>Date.now()?m.plan:'free';}
  function cosmetics(id){const plan=activePlan(id),saved=appearance.get(id)||{};const out={plan};for(const k of Object.keys(choices))out[k]=choices[k][plan]?.includes(saved[k])?saved[k]:'default';return out;}
  app.get('/api/business/appearance',requireLogin,(req,res)=>{res.set('Cache-Control','no-store');res.json(cosmetics(req.currentUser.id));});
  app.post('/api/business/appearance',requireLogin,writeGuard,(req,res)=>{const id=req.currentUser.id,plan=activePlan(id);if(plan==='free')return res.sendStatus(403);const {color,frame,theme,bubble='default',effect='default'}=req.body||{};if(!Object.entries({color,frame,theme,bubble,effect}).every(([k,v])=>choices[k][plan].includes(v)))return res.sendStatus(400);db.prepare('INSERT INTO business_appearance(user_id,color,frame,theme,bubble,effect) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET color=excluded.color,frame=excluded.frame,theme=excluded.theme,bubble=excluded.bubble,effect=excluded.effect').run(id,color,frame,theme,bubble,effect);res.json(cosmetics(id));});
  app.post('/api/business/appearance/batch',requireLogin,(req,res)=>{const ids=req.body?.ids;if(!Array.isArray(ids)||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1))return res.sendStatus(400);const out={};for(const id of new Set(ids)){const {color,frame,effect}=cosmetics(id);out[id]={color,frame,effect};}res.set('Cache-Control','no-store');res.json(out);});
  app.get('/api/business/admin',requireLogin,creator,(req,res)=>{res.set('Cache-Control','no-store');res.json({ok:true});});
  const adjust=db.transaction((actor,target,action,amount,plan,days)=>{
    if(action==='credit'){if((wallet.get(target)?.coins||0)+amount>1000000000)throw Error('limit');credit.run(target,amount);log.run(target,actor,amount,action,'test credit',Date.now());}
    else if(action==='debit'){if(!debit.run(amount,target,amount).changes)throw Error('balance');log.run(target,actor,-amount,action,'test debit',Date.now());}
    else if(action==='membership'){setPlan.run(target,plan,Date.now()+days*86400000);log.run(target,actor,0,action,plan+':'+days,Date.now());}
    else {db.prepare('DELETE FROM business_memberships WHERE user_id=?').run(target);log.run(target,actor,0,'revoke','membership',Date.now());}
  });
  app.post('/api/business/admin',requireLogin,creator,writeGuard,(req,res)=>{
    const {username,action,amount,plan,days}=req.body||{};
    if(typeof username!=='string'||username.length>100||!['credit','debit','membership','revoke'].includes(action))return res.sendStatus(400);
    if(['credit','debit'].includes(action)&&(!Number.isSafeInteger(amount)||amount<1||amount>100000))return res.sendStatus(400);
    if(action==='membership'&&(!['vip','premium'].includes(plan)||!Number.isSafeInteger(days)||days<1||days>365))return res.sendStatus(400);
    const target=lookup.get(username.trim());if(!target)return res.sendStatus(404);
    try{adjust(req.currentUser.id,target.id,action,amount,plan,days);res.json({ok:true});}catch(e){res.status(409).json({ok:false});}
  });
  app.get('/api/business/ledger',requireLogin,(req,res)=>{res.set('Cache-Control','no-store');res.json(db.prepare('SELECT delta,action,detail,created_at FROM business_ledger WHERE user_id=? ORDER BY id DESC LIMIT 30').all(req.currentUser.id));});
  const gifts = [{id:'rose',name:'وردة',emoji:'🌹',price:10},{id:'heart',name:'قلب',emoji:'❤️',price:25},{id:'bear',name:'دبدوب',emoji:'🧸',price:50},{id:'ring',name:'خاتم',emoji:'💍',price:100},{id:'crown',name:'تاج',emoji:'👑',price:250},{id:'diamond',name:'ألماسة',emoji:'💎',price:500},{id:'car',name:'سيارة',emoji:'🏎️',price:1000},{id:'rocket',name:'صاروخ',emoji:'🚀',price:2500},{id:'castle',name:'قصر',emoji:'🏰',price:5000}];
  db.exec(`CREATE TABLE IF NOT EXISTS business_gifts (id INTEGER PRIMARY KEY, sender_id INTEGER NOT NULL, recipient_id INTEGER NOT NULL, gift_id TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0), request_id TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(sender_id,request_id)); CREATE INDEX IF NOT EXISTS business_gifts_recipient ON business_gifts(recipient_id,id);`);
  db.exec(`CREATE TABLE IF NOT EXISTS business_gift_messages (message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE, gift_id INTEGER NOT NULL UNIQUE REFERENCES business_gifts(id));`);
  db.exec(`CREATE TABLE IF NOT EXISTS business_gift_preferences (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)), pinned TEXT); CREATE INDEX IF NOT EXISTS business_gifts_sender ON business_gifts(sender_id);`);
  const prefs=db.prepare('SELECT visible,pinned FROM business_gift_preferences WHERE user_id=?');
  const counts=db.prepare('SELECT gift_id,COUNT(*) AS count FROM business_gifts WHERE recipient_id=? GROUP BY gift_id');
  app.get('/api/business/gallery/:id',requireLogin,(req,res)=>{
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1||!user.get(id))return res.sendStatus(404);
    const pref=prefs.get(id)||{visible:0,pinned:null};const own=id===req.currentUser.id;
    res.set('Cache-Control','no-store');res.json({catalog:gifts,visible:!!pref.visible,pinned:own||pref.visible?pref.pinned:null,counts:own||pref.visible?counts.all(id):[]});
  });
  app.post('/api/business/gallery',requireLogin,writeGuard,(req,res)=>{
    const {visible,pinned}=req.body||{},id=req.currentUser.id;
    if(typeof visible!=='boolean'||(pinned!==null&&(!gifts.some(g=>g.id===pinned)||!counts.all(id).some(g=>g.gift_id===pinned))))return res.sendStatus(400);
    db.prepare('INSERT INTO business_gift_preferences(user_id,visible,pinned) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET visible=excluded.visible,pinned=excluded.pinned').run(id,Number(visible),pinned);res.json({ok:true});
  });
  app.post('/api/business/pins',requireLogin,(req,res)=>{
    const ids=req.body?.ids;if(!Array.isArray(ids)||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1))return res.sendStatus(400);
    const out={};for(const id of new Set(ids)){const pref=prefs.get(id);if(pref?.visible||id===req.currentUser.id){const gift=gifts.find(g=>g.id===pref?.pinned);if(gift)out[id]=gift.emoji;}}res.set('Cache-Control','no-store');res.json(out);
  });
  app.get('/api/business/leaderboard',requireLogin,(req,res)=>{
    const rank=column=>db.prepare(`SELECT u.username,COUNT(*) AS count FROM business_gifts g JOIN users u ON u.id=g.${column} JOIN business_gift_preferences p ON p.user_id=u.id AND p.visible=1 GROUP BY u.id ORDER BY count DESC,u.id LIMIT 20`).all();
    res.set('Cache-Control','no-store');res.json({sent:rank('sender_id'),received:rank('recipient_id')});
  });
  app.get('/api/business/admin/stats',requireLogin,creator,(req,res)=>{
    const now=Date.now();
    const scalar=(sql,...args)=>db.prepare(sql).pluck().get(...args);
    res.set('Cache-Control','no-store');
    res.json({users:scalar('SELECT COUNT(*) FROM users'),vip:scalar("SELECT COUNT(*) FROM business_memberships WHERE plan='vip' AND expires_at>?",now),premium:scalar("SELECT COUNT(*) FROM business_memberships WHERE plan='premium' AND expires_at>?",now),expired:scalar('SELECT COUNT(*) FROM business_memberships WHERE expires_at<=?',now),coins:scalar('SELECT COALESCE(SUM(coins),0) FROM business_wallets'),gifts:scalar('SELECT COUNT(*) FROM business_gifts'),giftCoins:scalar('SELECT COALESCE(SUM(price),0) FROM business_gifts'),testCredits:scalar("SELECT COALESCE(SUM(delta),0) FROM business_ledger WHERE action='credit'"),paymentsEnabled:false,transactions:db.prepare('SELECT l.action,l.delta,l.detail,l.created_at,u.username FROM business_ledger l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 50').all(),memberships:db.prepare('SELECT u.username,m.plan,m.expires_at FROM business_memberships m JOIN users u ON u.id=m.user_id ORDER BY m.expires_at DESC LIMIT 100').all()});
  });
  const prior=db.prepare('SELECT id,recipient_id,gift_id FROM business_gifts WHERE sender_id=? AND request_id=?');
  const sendGift=db.transaction((sender,target,gift,key,privateChat)=>{
    const existing=prior.get(sender,key);
    if(existing){if(existing.recipient_id!==target||existing.gift_id!==gift.id)throw Error('duplicate');return false;}
    if(!debit.run(gift.price,sender,gift.price).changes)throw Error('balance');
    const now=Date.now();
    const inserted=db.prepare('INSERT INTO business_gifts(sender_id,recipient_id,gift_id,price,request_id,created_at) VALUES(?,?,?,?,?,?)').run(sender,target,gift.id,gift.price,key,now);
    log.run(sender,sender,-gift.price,'gift',gift.id,now);
    if(privateChat){
      const msg=db.prepare('INSERT INTO messages(sender_id,receiver_id,message) VALUES(?,?,?)').run(sender,target,'🎁 '+gift.name);
      db.prepare('INSERT INTO business_gift_messages(message_id,gift_id) VALUES(?,?)').run(msg.lastInsertRowid,inserted.lastInsertRowid);
    }
    return true;
  });
  app.get('/api/business/gifts',requireLogin,(req,res)=>{const id=req.currentUser.id;res.set('Cache-Control','no-store');res.json({catalog:gifts,received:db.prepare('SELECT g.gift_id,g.price,g.created_at,u.username FROM business_gifts g LEFT JOIN users u ON u.id=g.sender_id WHERE g.recipient_id=? ORDER BY g.id DESC LIMIT 50').all(id),sent:db.prepare('SELECT g.gift_id,g.price,g.created_at,u.username FROM business_gifts g LEFT JOIN users u ON u.id=g.recipient_id WHERE g.sender_id=? ORDER BY g.id DESC LIMIT 50').all(id)});});
  app.post('/api/business/gifts',requireLogin,writeGuard,(req,res)=>{
    const {username,giftId,requestId,privateChat}=req.body||{};
    if(typeof username!=='string'||username.length>100||typeof requestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))return res.sendStatus(400);
    const gift=gifts.find(g=>g.id===giftId),target=lookup.get(username.trim()),sender=req.currentUser.id;
    if(!gift||!target||target.id===sender)return res.sendStatus(400);
    try{const created=sendGift.immediate(sender,target.id,gift,requestId,privateChat===true);if(created)io.to("user-"+target.id).emit("business-gift-received",{emoji:gift.emoji,name:gift.name});if(created&&privateChat===true)io.to("user-"+sender).to("user-"+target.id).emit("messages-updated");res.json({ok:true,coins:wallet.get(sender)?.coins||0});}catch(e){res.status(409).json({ok:false,error:e.message==='balance'?'balance':'conflict'});}
  });

  require('./paymentTest')(app, db, requireLogin, creator, writeGuard);
  require('./paypalSandbox')(app, db, requireLogin, creator, writeGuard);
};
