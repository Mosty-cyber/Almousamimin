const db = require("./database");

const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Check Database
    // ==============================

    const requiredColumns = {

        group_messages: [
            "id",
            "group_id",
            "sender_id",
            "message",
            "created_at"
        ],

        group_members: [
            "group_id",
            "user_id",
            "role",
            "muted",
            "muted_until"
        ],

        users: [
            "id",
            "fullname",
            "username",
            "role"
        ]

    };

    for (const [table, required] of
        Object.entries(requiredColumns)) {

        const columns = db.prepare(
            "PRAGMA table_info(" + table + ")"
        ).all();

        const names = columns.map(column => column.name);

        const missing = required.filter(
            column => !names.includes(column)
        );

        if (missing.length > 0) {

            console.error(
                "Missing columns in " + table + ":",
                missing.join(", ")
            );

            console.error(
                "Existing columns:",
                names.join(", ")
            );

            console.error("Group messaging disabled");

            return;

        }

    }

    // ==============================
    // Check Group Membership
    // ==============================

    function getMembership(groupId, userId) {

        return db.prepare(`

            SELECT role, muted, muted_until

            FROM group_members

            WHERE group_id = ?

            AND user_id = ?

            AND NOT EXISTS (

                SELECT 1

                FROM group_bans

                WHERE group_id = ?

                AND user_id = ?

            )

        `).get(

            groupId,
            userId,
            groupId,
            userId

        );

    }

    // ==============================
    // Get Group Messages
    // ==============================

    // A per-message receipt is independent of the unread counter's high-water mark.
    db.exec(`
        CREATE TABLE IF NOT EXISTS group_message_views (
            message_id INTEGER NOT NULL REFERENCES group_messages(id) ON DELETE CASCADE,
            viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            seen_at INTEGER NOT NULL,
            PRIMARY KEY(message_id, viewer_id)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS group_views_viewer ON group_message_views(viewer_id);
    `);

    const markView = db.prepare(`
        INSERT INTO group_message_views (message_id, viewer_id, seen_at)
        SELECT id, @viewer, @now FROM group_messages
        WHERE id=@id AND group_id=@group AND sender_id<>@viewer
          AND COALESCE(is_deleted,0)=0
        ON CONFLICT(message_id,viewer_id) DO NOTHING
    `);
    const markBatch = db.transaction((group, viewer, ids) => {
        if (!getMembership(group, viewer)) return false;
        const now = Date.now();
        for (const id of new Set(ids)) markView.run({group,viewer,now,id});
        return true;
    });
    const valid = n => Number.isSafeInteger(n) && n > 0;
    app.post("/group-views/:groupId", requireLogin, (req,res) => {
        const group = Number(req.params.groupId);
        const ids = req.body?.messageIds;
        if (!valid(group) || !Array.isArray(ids) || !ids.length ||
            ids.length > 100 || !ids.every(valid)) {
            return res.status(400).json({message:"بيانات المشاهدة غير صحيحة"});
        }
        if (!markBatch(group, req.currentUser.id, ids)) {
            return res.status(403).json({message:"ليس لديك صلاحية"});
        }
        res.json({success:true});
    });

    app.get("/group-views/:groupId/:id", requireLogin, (req,res) => {
        const group = Number(req.params.groupId), id = Number(req.params.id);
        const sender = req.currentUser.id;
        res.set("Cache-Control","no-store");
        if (!valid(group) || !valid(id) || !getMembership(group,sender) ||
            !db.prepare(`SELECT 1 FROM group_messages WHERE id=? AND group_id=?
                AND sender_id=? AND COALESCE(is_deleted,0)=0`).get(id,group,sender)) {
            return res.status(403).json({message:"قائمة المشاهدات غير متاحة"});
        }
        const viewers = db.prepare(`
            SELECT u.fullname, u.username, v.seen_at
            FROM group_message_views v JOIN users u ON u.id=v.viewer_id
            JOIN group_members gm ON gm.user_id=u.id AND gm.group_id=?
            WHERE v.message_id=? AND u.id<>?
            AND NOT EXISTS (SELECT 1 FROM group_bans b
                WHERE b.user_id=u.id AND b.group_id=gm.group_id)
            ORDER BY v.seen_at DESC, u.id
        `).all(group,id,sender);
        res.json({viewers});
    });

    app.get(
        "/group-messages/:groupId",
        requireLogin,
        (req, res) => {

            try {

                const groupId =
                    Number(req.params.groupId);

                const userId =
                    req.currentUser.id;

                if (!Number.isSafeInteger(groupId) ||
                    groupId < 1) {

                    return res.status(400).json({
                        message: "رقم المجموعة غير صالح"
                    });

                }

                const member =
                    getMembership(groupId, userId);

                if (!member) {

                    return res.status(403).json({

                        message:
                            "أنت لست عضواً في هذه المجموعة"

                    });

                }

                const messages = db.prepare(`

                    SELECT

                        m.id,
                        m.group_id,
                        m.sender_id,
                        m.message,
                        m.created_at,
         m.edited_at,
         m.is_deleted,

                        u.fullname,
                        u.username,

                        u.role AS global_role,

                        gm.role AS group_role

                    FROM group_messages m

                    JOIN users u

                    ON u.id = m.sender_id

                    LEFT JOIN group_members gm

                    ON gm.group_id = m.group_id

                    AND gm.user_id = m.sender_id

                    WHERE m.group_id = ?

                    ORDER BY m.id DESC

                    LIMIT 100

                `).all(groupId);

                const result = messages.reverse().map(
                    message => {

                        let role =
                            message.group_role || "member";

                        if (message.global_role === "creator") {

                            role = "creator";

                        }

                        return {

                            id: message.id,

                            group_id: message.group_id,

                            sender_id: message.sender_id,

                            fullname: message.fullname,

                            username: message.username,

                            message: message.message,

                            created_at: message.created_at,

         edited_at: message.edited_at,

         is_deleted: message.is_deleted,

                            role: role,

                            roleInfo:
                                roles[role] || roles.member

                        };

                    }
                );

                res.json(result);

            } catch (error) {

                console.error(
                    "GET GROUP MESSAGES ERROR:",
                    error
                );

                res.status(500).json({

                    message:
                        "تعذر تحميل رسائل المجموعة"

                });

            }

        }
    );

    // ==============================
    // Send Group Message
    // ==============================

    app.post(
        "/send-group-message",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const groupId =
                    Number(req.body.groupId);

                const message =
                    typeof req.body.message === "string"
                        ? req.body.message.trim()
                        : "";

                if (!Number.isSafeInteger(groupId) ||
                    groupId < 1) {

                    return res.status(400).json({

                        message: "المجموعة غير صالحة"

                    });

                }

                if (!message || message.length > 2000) {

                    return res.status(400).json({

                        message:
                            "الرسالة يجب أن تكون بين حرف و2000 حرف"

                    });

                }

                const member =
                    getMembership(groupId, userId);

                if (!member) {

                    return res.status(403).json({

                        message:
                            "ليس لديك صلاحية الإرسال هنا"

                    });

                }

                // ==============================
                // Check Muted Members
                // ==============================

                if (member.muted) {

                    const mutedUntil = member.muted_until
                        ? Date.parse(member.muted_until)
                        : NaN;

                    if (!Number.isFinite(mutedUntil) ||
                        mutedUntil > Date.now()) {

                        return res.status(403).json({

                            message:
                                "لقد تم كتمك في هذه المجموعة"

                        });

                    }

                    db.prepare(`

                        UPDATE group_members

                        SET muted = 0,
                            muted_until = NULL

                        WHERE group_id = ?

                        AND user_id = ?

                    `).run(groupId, userId);

                }

                // ==============================
                // Save Message
                // ==============================

                const result = db.prepare(`

                    INSERT INTO group_messages

                    (group_id, sender_id, message)

                    VALUES (?, ?, ?)

                `).run(

                    groupId,
                    userId,
                    message

                );

                // ==============================
                // Get Group Members
                // ==============================

                const members = db.prepare(`

                    SELECT user_id

                    FROM group_members

                    WHERE group_id = ?

                `).all(groupId);

                // ==============================
                // Real-Time Updates
                // ==============================

                members.forEach(member => {

                    io.to("user-" + member.user_id)
                        .emit("group-message-updated", {

                            groupId: groupId

                        });

                });

                res.status(201).json({

                    success: true,

                    message: "تم إرسال الرسالة",

                    messageId: result.lastInsertRowid

                });

            } catch (error) {

                console.error(
                    "SEND GROUP MESSAGE ERROR:",
                    error
                );

                res.status(500).json({

                    message:
                        "تعذر إرسال الرسالة إلى المجموعة"

                });

            }

        }
    );

    console.log("================================");
    console.log("GROUP MESSAGING SYSTEM ENABLED");
    console.log("Group Messages: Ready");
    console.log("Group Permissions: Ready");
    console.log("Real-Time Updates: Ready");
    console.log("================================");

};