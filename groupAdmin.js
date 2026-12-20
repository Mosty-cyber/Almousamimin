const db = require("./database");

const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Get Group Member
    // ==============================

    function getMember(groupId, userId) {

        return db.prepare(`

            SELECT
                gm.group_id,
                gm.user_id,
                gm.role,
                gm.muted,
                gm.muted_until,

                u.fullname,
                u.username,
                u.role AS global_role,

                g.owner_id

            FROM group_members gm

            JOIN users u
            ON u.id = gm.user_id

            JOIN groups g
            ON g.id = gm.group_id

            WHERE gm.group_id = ?
            AND gm.user_id = ?

        `).get(groupId, userId);

    }

    // ==============================
    // Get Member Level
    // ==============================

    function getLevel(member) {

        if (!member) return 0;

        if (member.global_role === "creator") {

            return 100;

        }

        if (member.global_role === "owner" || member.user_id === member.owner_id) {

            return 90;

        }

        return roles[member.role]?.level || 0;

    }

    // ==============================
    // Available Roles
    // ==============================

    function availableRoles(actor) {

        const level = getLevel(actor);

        if (level < 70) return [];

        return Object.entries(roles)

            .filter(([key, role]) => {

                return key !== "creator" &&
                       key !== "owner" &&
                       role.level < level;

            })

            .map(([key, role]) => ({

                key,
                name: role.name,
                icon: role.icon,
                color: role.color

            }));

    }

    // ==============================
    // Permissions
    // ==============================

    const staff = new Set(["creator","owner","superadmin","admin","moderator"]);
    function hasGlobalPower(actor,target) {
        return !!actor && !!target && actor.user_id!==target.user_id &&
            target.user_id!==1 && staff.has(actor.global_role) &&
            (actor.global_role!=="creator" || actor.user_id===1) &&
            roles[actor.global_role].level > (roles[target.global_role]?.level ?? 100);
    }

    function canManage(actor, target) {

        if (!actor || !target) return false;

        // Cannot manage yourself

        if (actor.user_id === target.user_id) {

            return false;

        }

        // Protect creator

        if (target.user_id===1 || target.global_role === "creator" ||
            (staff.has(target.global_role) && !hasGlobalPower(actor,target))) {

            return false;

        }

        // Protect group ownership

        if (target.user_id === target.owner_id) {

            return false;

        }

        // Minimum rank: Moderator

        if (getLevel(actor) < 60) {

            return false;

        }

        // Cannot manage equal or higher ranks

        if (getLevel(actor) <= getLevel(target)) {

            return false;

        }

        return true;

    }

    // ==============================
    // Activity Logs
    // ==============================

    function saveLog(
        groupId,
        adminId,
        targetId,
        action,
        details
    ) {

        db.prepare(`

            INSERT INTO group_logs

            (
                group_id,
                admin_id,
                target_id,
                action,
                details
            )

            VALUES (?, ?, ?, ?, ?)

        `).run(

            groupId,
            adminId,
            targetId,
            action,
            details || ""

        );

    }

    // ==============================
    // Notify Group Members
    // ==============================

    function updateGroup(groupId, targetId) {

        const members = db.prepare(`

            SELECT user_id

            FROM group_members

            WHERE group_id = ?

        `).all(groupId);

        const userIds = new Set(

            members.map(member => member.user_id)

        );

        userIds.add(targetId);

        userIds.forEach(userId => {

            io.to("user-" + userId)
                .emit("groups-updated");

            io.to("user-" + userId)
                .emit("group-admin-updated", {

                    groupId: groupId

                });

        });

    }

    // ==============================
    // Get Administration Permissions
    // ==============================

    db.exec(`CREATE TABLE IF NOT EXISTS moderation_notices(
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS moderation_inbox ON moderation_notices(user_id,id)`);

    app.get("/moderation/inbox",requireLogin,(req,res)=>{
        res.set("Cache-Control","no-store");
        res.json(db.prepare("SELECT id,content,created_at FROM moderation_notices WHERE user_id=? ORDER BY id LIMIT 20")
            .all(req.currentUser.id));
    });
    app.post("/moderation/ack",requireLogin,(req,res)=>{
        if(!Number.isSafeInteger(req.body?.id)) return res.status(400).json({message:"رقم غير صالح"});
        db.prepare("DELETE FROM moderation_notices WHERE id=? AND user_id=?").run(req.body.id,req.currentUser.id);
        res.json({success:true});
    });

    function eligibleGroups(actor,target,all) {
        const globalPower=hasGlobalPower(actor,target);
        if(all && !globalPower) return [];
        if(!all && !globalPower) return canManage(actor,target) ? [target.group_id] : [];
        const level=roles[actor.global_role].level;
        const rows=db.prepare(`SELECT gm.group_id,gm.role,g.owner_id FROM group_members gm
            JOIN groups g ON g.id=gm.group_id WHERE gm.user_id=? ORDER BY gm.group_id`).all(target.user_id);
        return rows.filter(row=>(all || row.group_id===target.group_id) &&
            row.owner_id!==target.user_id && (roles[row.role]?.level ?? 100)<level)
            .map(row=>row.group_id);
    }

    app.post("/moderation/action",requireLogin,(req,res)=>{
        const {groupId,userId,scope,action,minutes,preview,token}=req.body||{};
        const reason=typeof req.body?.reason==="string"?req.body.reason.trim():"";
        if(![groupId,userId].every(n=>Number.isSafeInteger(n)&&n>0) ||
           !["one","all"].includes(scope) || !["warn","mute","unmute","kick"].includes(action) ||
           (action==="mute" && ![5,60,1440,0].includes(minutes)) ||
           (action==="warn" && !reason) || reason.length>300)
            return res.status(400).json({message:"تحقق من الإجراء ومدة الكتم ونص التنبيه (حتى 300 حرف)."});
        const actorId=req.currentUser.id;
        const all=scope==="all";
        const result=db.transaction(()=>{
            const actor=getMember(groupId,actorId),target=getMember(groupId,userId);
            if(!actor || !target || actorId===userId ||
               db.prepare("SELECT 1 FROM group_bans WHERE group_id=? AND user_id=?").get(groupId,actorId))
                return {error:"لا يمكنك إدارة هذا العضو"};
            const ids=eligibleGroups(actor,target,all);
            if(!ids.length) return {error:"لا توجد مجموعات تسمح لك بهذا الإجراء"};
            const fingerprint=require("node:crypto").createHash("sha256")
                .update(JSON.stringify([actorId,userId,groupId,scope,action,minutes,reason,ids])).digest("hex");
            if(preview===true) return {count:ids.length,token:fingerprint,username:target.username};
            if(token!==fingerprint) return {error:"تغيّرت الصلاحيات أو المجموعات. راجع الإجراء مجدداً."};
            const until=action==="mute" && minutes?new Date(Date.now()+minutes*60000).toISOString():null;
            const description=action==="mute"?(minutes?"كتم لمدة "+minutes+" دقيقة":"كتم حتى فكّه"):
                action==="kick"?"طرد":action==="unmute"?"فك الكتم":"تنبيه";
            const where=all?"المجموعات المشمولة ("+ids.length+")":
                "مجموعة "+db.prepare("SELECT name FROM groups WHERE id=?").get(groupId).name;
            const content=description+" • "+where+"\nمن الإدارة @"+actor.username+(reason?"\n"+reason:"");
            for(const id of ids){
                if(action==="kick") db.prepare("DELETE FROM group_members WHERE group_id=? AND user_id=?").run(id,userId);
                if(action==="mute" || action==="unmute") db.prepare(
                    "UPDATE group_members SET muted=?,muted_until=? WHERE group_id=? AND user_id=?"
                ).run(action==="mute"?1:0,action==="mute"?until:null,id,userId);
                saveLog(id,actorId,userId,action,JSON.stringify({scope,description,reason}));
            }
            db.prepare("INSERT INTO moderation_notices(user_id,content,created_at) VALUES(?,?,?)")
                .run(userId,content,Date.now());
            return {ids};
        }).immediate();
        if(result.error) return res.status(403).json({message:result.error});
        if(!result.ids) return res.json(result);
        if(action!=="warn") for(const id of result.ids){
            updateGroup(id,userId);
            if(action==="kick") io.to("user-"+userId).emit("removed-from-group",{groupId:id,action});
        }
        io.to("user-"+userId).emit("moderation-notice");
        res.json({success:true,message:"تم تنفيذ الإجراء في "+result.ids.length+" من المجموعات."});
    });

    app.get(
        "/group-admin/:groupId/:userId",
        requireLogin,
        (req, res) => {

            try {

                const groupId =
                    Number(req.params.groupId);

                const targetId =
                    Number(req.params.userId);

                const actorId =
                    req.currentUser.id;

                if (!Number.isSafeInteger(groupId) ||
                    !Number.isSafeInteger(targetId)) {

                    return res.status(400).json({

                        message: "بيانات غير صحيحة"

                    });

                }

                const actor =
                    getMember(groupId, actorId);

                const target =
                    getMember(groupId, targetId);

                if (!actor || !target) {

                    return res.status(403).json({

                        message: "العضو غير موجود"

                    });

                }

                const allowed =
                    canManage(actor, target);

                res.json({

                    canManage: allowed,
                    canModerateAll: hasGlobalPower(actor,target),
                    canModerate: hasGlobalPower(actor,target)
                        ? target.user_id!==target.owner_id && roles[actor.global_role].level>(roles[target.role]?.level??100)
                        : allowed,

                    canChangeRole:
                        allowed && getLevel(actor) >= 70,

                    availableRoles:
                        allowed ? availableRoles(actor) : [],

                    target: {

                        id: target.user_id,

                        fullname: target.fullname,

                        username: target.username,

                        role: target.role,

                        muted: target.muted,

                        muted_until: target.muted_until

                    }

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل الصلاحيات"

                });

            }

        }
    );

    // ==============================
    // Group Administration Actions
    // ==============================

    app.post(
        "/group-admin-action",
        requireLogin,
        (req, res) => {

            try {

                const actorId = req.currentUser.id;

                const groupId =
                    Number(req.body.groupId);

                const targetId =
                    Number(req.body.userId);

                const action = req.body.action;

                if (!Number.isSafeInteger(groupId) ||
                    !Number.isSafeInteger(targetId) ||
                    groupId < 1 || targetId < 1) {

                    return res.status(400).json({

                        message: "بيانات غير صالحة"

                    });

                }

                const actor =
                    getMember(groupId, actorId);

                if (!actor) {

                    return res.status(403).json({

                        message: "أنت لست عضواً في المجموعة"

                    });

                }

                // ==============================
                // Unban
                // ==============================

                if (action === "unban") {

                    if (getLevel(actor) < 70) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية فك الحظر"

                        });

                    }

                    const ban = db.prepare(`

                        SELECT 1

                        FROM group_bans

                        WHERE group_id = ?
                        AND user_id = ?

                    `).get(groupId, targetId);

                    if (!ban) {

                        return res.status(404).json({

                            message: "المستخدم غير محظور"

                        });

                    }

                    const unban = db.transaction(() => {

                        db.prepare(`

                            DELETE FROM group_bans

                            WHERE group_id = ?
                            AND user_id = ?

                        `).run(groupId, targetId);

                        saveLog(
                            groupId,
                            actorId,
                            targetId,
                            "unban",
                            "تم فك الحظر"
                        );

                    });

                    unban();

                    updateGroup(groupId, targetId);

                    return res.json({

                        success: true,
                        message: "تم فك الحظر بنجاح"

                    });

                }

                const target =
                    getMember(groupId, targetId);

                if (!canManage(actor, target)) {

                    return res.status(403).json({

                        message:
                            "ليس لديك صلاحية التحكم بهذا العضو"

                    });

                }

                let resultMessage = "";

                let details = "";

                // Validate Role

                if (action === "role") {

                    const allowed =
                        availableRoles(actor);

                    const validRole = allowed.some(

                        role => role.key === req.body.role

                    );

                    if (!validRole) {

                        return res.status(403).json({

                            message: "لا يمكنك إعطاء هذه الرتبة"

                        });

                    }

                }

                // Validate Mute Duration

                if (action === "mute") {

                    const durations = [5, 60, 1440, 0];

                    if (!durations.includes(req.body.minutes)) {

                        return res.status(400).json({

                            message: "مدة الكتم غير صالحة"

                        });

                    }

                }

                const actions = [
                    "role",
                    "mute",
                    "unmute",
                    "kick",
                    "ban"
                ];

                if (!actions.includes(action)) {

                    return res.status(400).json({

                        message: "عملية غير معروفة"

                    });

                }

                const performAction =
                    db.transaction(() => {

                        switch (action) {

                            // Change Role

                            case "role": {

                                const newRole =
                                    req.body.role;

                                db.prepare(`

                                    UPDATE group_members

                                    SET role = ?

                                    WHERE group_id = ?
                                    AND user_id = ?

                                `).run(

                                    newRole,
                                    groupId,
                                    targetId

                                );

                                details =
                                    target.role + " -> " + newRole;

                                resultMessage =
                                    "تم تغيير رتبة العضو بنجاح";

                                break;

                            }

                            // Mute

                            case "mute": {

                                const minutes =
                                    req.body.minutes;

                                let mutedUntil = null;

                                if (minutes > 0) {

                                    mutedUntil = new Date(

                                        Date.now() +
                                        minutes * 60000

                                    ).toISOString();

                                }

                                db.prepare(`

                                    UPDATE group_members

                                    SET muted = 1,
                                        muted_until = ?

                                    WHERE group_id = ?
                                    AND user_id = ?

                                `).run(

                                    mutedUntil,
                                    groupId,
                                    targetId

                                );

                                details = minutes === 0
                                    ? "Permanent"
                                    : minutes + " minutes";

                                resultMessage =
                                    "تم كتم العضو بنجاح";

                                break;

                            }

                            // Unmute

                            case "unmute": {

                                db.prepare(`

                                    UPDATE group_members

                                    SET muted = 0,
                                        muted_until = NULL

                                    WHERE group_id = ?
                                    AND user_id = ?

                                `).run(groupId, targetId);

                                resultMessage =
                                    "تم فك الكتم بنجاح";

                                break;

                            }

                            // Kick

                            case "kick": {

                                db.prepare(`

                                    DELETE FROM group_members

                                    WHERE group_id = ?
                                    AND user_id = ?

                                `).run(groupId, targetId);

                                resultMessage =
                                    "تم طرد العضو بنجاح";

                                break;

                            }

                            // Ban

                            case "ban": {

                                const reason =
                                    String(req.body.reason || "")
                                    .slice(0, 300);

                                db.prepare(`

                                    INSERT INTO group_bans

                                    (
                                        group_id,
                                        user_id,
                                        banned_by,
                                        reason
                                    )

                                    VALUES (?, ?, ?, ?)

                                `).run(

                                    groupId,
                                    targetId,
                                    actorId,
                                    reason

                                );

                                db.prepare(`

                                    DELETE FROM group_members

                                    WHERE group_id = ?
                                    AND user_id = ?

                                `).run(groupId, targetId);

                                details = reason;

                                resultMessage =
                                    "تم حظر العضو بنجاح";

                                break;

                            }

                        }

                        saveLog(

                            groupId,
                            actorId,
                            targetId,
                            action,
                            details

                        );

                    });

                performAction();

                updateGroup(groupId, targetId);

                if (action === "kick" ||
                    action === "ban") {

                    io.to("user-" + targetId)
                        .emit("removed-from-group", {

                            groupId: groupId,
                            action: action

                        });

                }

                res.json({

                    success: true,
                    message: resultMessage

                });

            } catch (error) {

                console.error(
                    "GROUP ADMIN ERROR:",
                    error
                );

                res.status(500).json({

                    message:
                        "حدث خطأ أثناء تنفيذ العملية"

                });

            }

        }
    );

    // ==============================
    // Get Banned Members
    // ==============================

    app.get(
        "/group-bans/:groupId",
        requireLogin,
        (req, res) => {

            try {

                const groupId =
                    Number(req.params.groupId);

                if (!Number.isSafeInteger(groupId)) {

                    return res.status(400).json({
                        message: "رقم المجموعة غير صحيح"
                    });

                }

                const actor = getMember(
                    groupId,
                    req.currentUser.id
                );

                if (getLevel(actor) < 70) {

                    return res.status(403).json({

                        message:
                            "ليس لديك صلاحية عرض المحظورين"

                    });

                }

                const bannedUsers = db.prepare(`

                    SELECT

                        u.id,
                        u.fullname,
                        u.username,
                        b.reason,
                        b.banned_at

                    FROM group_bans b

                    JOIN users u
                    ON u.id = b.user_id

                    WHERE b.group_id = ?

                    ORDER BY b.banned_at DESC

                `).all(groupId);

                res.json(bannedUsers);

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل المحظورين"

                });

            }

        }
    );

    console.log("================================");
    console.log("GROUP ADMIN SYSTEM ENABLED");
    console.log("Role Management: Ready");
    console.log("Mute System: Ready");
    console.log("Kick System: Ready");
    console.log("Ban System: Ready");
    console.log("================================");

};