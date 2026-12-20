"use strict";
const web = require("web-push");
const { createHash, createECDH } = require("node:crypto");
const sid = value => createHash("sha256").update(value).digest("hex");
function parseSubscription(value) {
    try {
        const {endpoint, keys:{p256dh,auth}} = value;
        if (![endpoint,p256dh,auth].every(x=>typeof x==="string") || endpoint.length>4096) return;
        const u=new URL(endpoint);
        if (u.protocol!=="https:" || u.port || u.username || u.password || u.hash ||
            !["web.push.apple.com","fcm.googleapis.com","updates.push.services.mozilla.com"].includes(u.hostname)) return;
        if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return;
        const point=Buffer.from(p256dh,"base64url");
        if (point[0]!==4) return;
        const check=createECDH("prime256v1");
        check.generateKeys();
        check.computeSecret(point);
        return {endpoint:u.href,keys:{p256dh,auth}};
    } catch { return; }
}

module.exports=function setup(app,io,db,login,ban,limit) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS push_identity (
            id INTEGER PRIMARY KEY CHECK(id=1), pub TEXT NOT NULL, priv TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS push_devices (
            endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            subscription TEXT NOT NULL, session_hash TEXT NOT NULL, version INTEGER NOT NULL, expires INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS push_user_idx ON push_devices(user_id);
        CREATE TEMP TABLE push_events(kind TEXT, author INTEGER,target INTEGER);
        CREATE TEMP TRIGGER push_private AFTER INSERT ON main.messages
          WHEN NEW.sender_id<>NEW.receiver_id AND COALESCE(NEW.is_deleted,0)=0
          BEGIN INSERT INTO push_events VALUES('private',NEW.sender_id,NEW.receiver_id); END;
        CREATE TEMP TRIGGER push_group AFTER INSERT ON main.group_messages
          WHEN COALESCE(NEW.is_deleted,0)=0
          BEGIN INSERT INTO push_events VALUES('group',NEW.sender_id,NEW.group_id); END;
    `);
    const identity=db.prepare("SELECT pub,priv FROM push_identity WHERE id=1");
    if (!identity.get()) {
        const k=web.generateVAPIDKeys();
        db.prepare("INSERT OR IGNORE INTO push_identity VALUES(1,?,?)").run(k.publicKey,k.privateKey);
    }
    const {pub,priv}=identity.get();
    web.setVapidDetails("https://almousamimin.alwaysdata.net/",pub,priv);
    const remove=db.prepare("DELETE FROM push_devices WHERE endpoint=? AND session_hash=?");
    const lookup=db.prepare("SELECT * FROM push_devices WHERE endpoint=?");
    const devices=db.prepare(`
        SELECT d.endpoint,d.session_hash FROM push_devices d
        WHERE d.user_id<>@author AND d.expires>@now
        AND ((@kind='private' AND d.user_id=@target) OR
          (@kind='group' AND EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_id=@target AND gm.user_id=d.user_id)
           AND NOT EXISTS(SELECT 1 FROM group_bans b WHERE b.group_id=@target AND b.user_id=d.user_id)))
        AND NOT EXISTS(SELECT 1 FROM notification_mutes n WHERE n.user_id=d.user_id
          AND n.target_type=@kind AND n.target_id=CASE WHEN @kind='private' THEN @author ELSE @target END
          AND (n.muted_until IS NULL OR n.muted_until>@now))
    `);
    async function send(row,kind) {
        try {
            if(!row || row.expires<=Date.now() || ban.checkSession({id:row.user_id,sessionVersion:row.version})!=="allowed") return false;
            await web.sendNotification(JSON.parse(row.subscription),JSON.stringify({kind}),{TTL:300,timeout:10000});
            return true;
        } catch(error) {
            if ([404,410].includes(error.statusCode)) remove.run(row.endpoint,row.session_hash);
            console.warn("Push unavailable",error.statusCode || error.code || "delivery");
            return false;
        }
    }
    const pending=new Map();
    let active=0;
    function pump() {
        while(active<4 && pending.size) {
            const [key,item]=pending.entries().next().value;
            pending.delete(key);
            const row=lookup.get(key);
            if(!row || row.session_hash!==item.session_hash) continue;
            const ids=io.sockets.adapter.rooms.get("user-"+row.user_id);
            if(ids && [...ids].some(id=>{
                const socket=io.sockets.sockets.get(id);
                return socket?.data.pushVisible && socket.request.sessionID && sid(socket.request.sessionID)===row.session_hash;
            })) continue;
            active++;
            send(row,item.kind).finally(()=>{active--;pump();});
        }
    }
    io.on("connection",socket=>{
        socket.on("push-visibility",visible=>{socket.data.pushVisible=visible===true;});
    });
    // TEMP triggers on the application's SQLite connection roll back with failed sends.
    const events=db.prepare("SELECT * FROM push_events");
    const clear=db.prepare("DELETE FROM push_events");
    function drain() {
        try {
            const rows=events.all();
            if (!rows.length) return;
            clear.run();
            for(const event of rows) {
                for(const device of devices.all({...event,now:Date.now()})) {
                    pending.set(device.endpoint,{kind:event.kind,session_hash:device.session_hash});
                }
            }
            pump();
        } catch { console.warn("Push queue unavailable"); }
    }
    app.use((req,res,next)=>{
        if(req.method==="POST") {
            if(req.path==="/logout") db.prepare("DELETE FROM push_devices WHERE session_hash=?").run(sid(req.sessionID));
            res.once("finish",drain);
            res.once("close",drain);
        }
        next();
    });
    app.get("/push/key",login,(req,res)=>{
        res.set("Cache-Control","no-store");
        res.json({key:pub});
    });
    app.post("/push/device",login,limit,async(req,res)=>{
        if(!req.is("application/json") || req.get("Sec-Fetch-Site")==="cross-site") return res.sendStatus(403);
        const {action,subscription}=req.body || {};
        const sub=parseSubscription(subscription);
        if(!sub || !["enable","disable","sync"].includes(action)) return res.status(400).json({message:"جهاز غير مدعوم"});
        const user=req.currentUser.id, token=sid(req.sessionID);
        const old=lookup.get(sub.endpoint);
        if(action==="disable"){
            db.prepare("DELETE FROM push_devices WHERE endpoint=? AND user_id=?").run(sub.endpoint,user);
            return res.json({enabled:false});
        }
        if(action==="sync" && (!old || old.user_id!==user)) return res.json({enabled:false});
        db.prepare("DELETE FROM push_devices WHERE expires<=?").run(Date.now());
        if(!lookup.get(sub.endpoint) && db.prepare("SELECT count(*) n FROM push_devices WHERE user_id=?").get(user).n>=8)
            return res.status(409).json({message:"وصلت إلى حد الأجهزة المفعّلة"});
        db.prepare(`INSERT OR REPLACE INTO push_devices
            (endpoint,user_id,subscription,session_hash,version,expires) VALUES (?,?,?,?,?,?)`)
            .run(sub.endpoint,user,JSON.stringify(sub),token,req.session.user.sessionVersion||0,
                Date.now()+(req.session.cookie.maxAge || 86400000));
        if(action==="enable" && !await send(lookup.get(sub.endpoint),"test")){
            remove.run(sub.endpoint,token);
            return res.status(502).json({message:"تعذر إرسال إشعار التجربة. حاول مجدداً."});
        }
        res.json({enabled:true});
    });
};
