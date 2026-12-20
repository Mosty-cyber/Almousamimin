const db = require("./database");
const multer = require("multer"), sharp = require("sharp"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const high = new Set(["owner","superadmin","admin","moderator"]);
function allowed(user, membership) { return !!membership && !!user && ((user.id === 1 && user.role === "creator") || high.has(user.role) || high.has(membership.role)); }
module.exports = function(app, io, requireLogin) {
 const folder = path.join(__dirname,"uploads","group-avatars"); fs.mkdirSync(folder,{recursive:true});
 const upload = multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}}).single("avatar");
 const membership = (id,uid) => db.prepare("SELECT role FROM group_members WHERE group_id=? AND user_id=?").get(id,uid);
 const group = id => db.prepare("SELECT image FROM groups WHERE id=?").get(id);
 const valid = name => typeof name === "string" && /^[a-f0-9-]{36}\.webp$/.test(name);
 const remove = name => { if(valid(name)) try {fs.unlinkSync(path.join(folder,name));} catch(e){if(e.code!=="ENOENT") console.error(e);} };
 function authorize(req,res,next){const id=Number(req.params.id); if(!Number.isSafeInteger(id)||id<1) return res.status(400).json({message:"رقم غير صالح"}); if(!allowed(req.currentUser,membership(id,req.currentUser.id))) return res.status(403).json({message:"لا تملك الصلاحية"}); req.avatarGroupId=id; next();}
 function notify(id){for(const row of db.prepare("SELECT user_id FROM group_members WHERE group_id=?").all(id)) io.to("user-"+row.user_id).emit("groups-updated");}
 function save(req,name){const id=req.avatarGroupId; return db.transaction(()=>{const user=db.prepare("SELECT id,role FROM users WHERE id=?").get(req.currentUser.id); if(!allowed(user,membership(id,req.currentUser.id))) return false; const old=group(id); if(!old)return false; db.prepare("UPDATE groups SET image=? WHERE id=?").run(name,id); return old;})();}
 app.get("/group-avatar/:id",requireLogin,(req,res)=>{const id=Number(req.params.id); if(!Number.isSafeInteger(id)||!membership(id,req.currentUser.id))return res.sendStatus(403); const row=group(id); if(!row||!valid(row.image))return res.sendStatus(404); res.set("Cache-Control","private, no-store"); res.sendFile(path.join(folder,row.image));});
 app.post("/group-avatar/:id",requireLogin,authorize,(req,res)=>upload(req,res,async err=>{if(err||!req.file)return res.status(400).json({message:"اختر صورة حتى 5MB"}); let name; try {const img=sharp(req.file.buffer,{limitInputPixels:25000000}); const meta=await img.metadata(); if(!["jpeg","png","webp"].includes(meta.format))return res.status(400).json({message:"صيغة الصورة غير مدعومة"}); const buffer=await img.rotate().resize(512,512,{fit:"cover"}).webp({quality:88}).toBuffer(); name=crypto.randomUUID()+".webp"; await fs.promises.writeFile(path.join(folder,name),buffer,{flag:"wx"}); const old=save(req,name); if(!old){remove(name);return res.status(403).json({message:"لا تملك الصلاحية"});} name=null; remove(old.image); notify(req.avatarGroupId); res.json({success:true});}catch(e){remove(name);console.error(e);res.status(400).json({message:"تعذر حفظ الصورة"});}}));
 app.delete("/group-avatar/:id",requireLogin,authorize,(req,res)=>{try{const old=save(req,null);if(!old)return res.status(403).json({message:"لا تملك الصلاحية"});remove(old.image);notify(req.avatarGroupId);res.json({success:true});}catch(e){console.error(e);res.status(500).json({message:"تعذر حذف الصورة"});}});
};
module.exports.allowed=allowed;
