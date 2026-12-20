const access = require("./adminAccess");
const db = require("./database");

const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Group Membership
    // ==============================

    function getMember(groupId, userId) {

        return db.prepare(`

            SELECT
                gm.role,
                gm.muted,
                gm.muted_until,
                g.owner_id

            FROM group_members gm

            JOIN groups g
            ON g.id = gm.group_id

            WHERE gm.group_id = ?

            AND gm.user_id = ?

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
    // Pin Permissions
    // ==============================

    function canPin(user, member) {

        if (!member) return false;

        if (access.isManager(user)) return true;

        if (member.owner_id === user.id) return true;

        return (roles[member.role]?.level || 0) >= 60;

    }

    // ==============================
    // Notify Group
    // ==============================

    function notifyGroup(groupId) {

        const members = db.prepare(`

            SELECT user_id

            FROM group_members

            WHERE group_id = ?

        `).all(groupId);

        members.forEach(member => {

            io.to("user-" + member.user_id)

                .emit("group-message-updated", {

                    groupId

                });

        });

    }

    // ==============================
    // Reply To Message
    // ==============================

    app.post(
        "/reply-message",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const type = req.body.type;

                const conversationId =
                    Number(req.body.conversationId);

                const originalId =
                    Number(req.body.originalId);

                const text =
                    typeof req.body.text === "string"
                        ? req.body.text.trim()
                        : "";

                if (
                    !text ||
                    text.length > 2000 ||
                    !Number.isSafeInteger(originalId) ||
                    !Number.isSafeInteger(conversationId) ||
                    originalId < 1 ||
                    conversationId < 1
                ) {

                    return res.status(400).json({

                        message: "بيانات الرد غير صحيحة"

                    });

                }

                // Private Reply

                if (type === "private") {

                    const original = db.prepare(`

                        SELECT id

                        FROM messages

                        WHERE id = ?

                        AND is_deleted = 0

                        AND (

                            (sender_id = ?
                            AND receiver_id = ?)

                            OR

                            (sender_id = ?
                            AND receiver_id = ?)

                        )

                    `).get(

                        originalId,

                        userId,
                        conversationId,

                        conversationId,
                        userId

                    );

                    if (!original) {

                        return res.status(403).json({

                            message:
                                "الرسالة الأصلية غير متاحة"

                        });

                    }

                    db.prepare(`

                        INSERT INTO messages

                        (
                            sender_id,
                            receiver_id,
                            message,
                            reply_to
                        )

                        VALUES (?, ?, ?, ?)

                    `).run(

                        userId,
                        conversationId,
                        text,
                        originalId

                    );

                    io.to("user-" + userId)

                        .to("user-" + conversationId)

                        .emit("messages-updated");

                }

                // Group Reply

                else if (type === "group") {

                    const member = getMember(

                        conversationId,
                        userId

                    );

                    if (!member) {

                        return res.status(403).json({

                            message: "أنت لست عضواً"

                        });

                    }

                    const until =
                        Date.parse(member.muted_until);

                    if (
                        member.muted &&
                        (!Number.isFinite(until) ||
                        until > Date.now())
                    ) {

                        return res.status(403).json({

                            message: "أنت مكتوم في المجموعة"

                        });

                    }

                    const original = db.prepare(`

                        SELECT id

                        FROM group_messages

                        WHERE id = ?

                        AND group_id = ?

                        AND is_deleted = 0

                    `).get(

                        originalId,
                        conversationId

                    );

                    if (!original) {

                        return res.status(404).json({

                            message:
                                "الرسالة الأصلية غير متاحة"

                        });

                    }

                    db.prepare(`

                        INSERT INTO group_messages

                        (
                            group_id,
                            sender_id,
                            message,
                            reply_to
                        )

                        VALUES (?, ?, ?, ?)

                    `).run(

                        conversationId,
                        userId,
                        text,
                        originalId

                    );

                    notifyGroup(conversationId);

                } else {

                    return res.status(400).json({

                        message: "نوع المحادثة غير صالح"

                    });

                }

                res.json({

                    success: true,

                    message: "تم إرسال الرد"

                });

            } catch (error) {

                console.error("REPLY ERROR:", error);

                res.status(500).json({

                    message: "تعذر إرسال الرد"

                });

            }

        }
    );

    // ==============================
    // Get Reply Information
    // ==============================

    app.get(
        "/reply-list/:type/:id",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const id = Number(req.params.id);

                const type = req.params.type;

                if (!Number.isSafeInteger(id) ||
                    id < 1) {

                    return res.status(400).json({

                        message: "رقم غير صالح"

                    });

                }

                let replies;

                if (type === "private") {

                    replies = db.prepare(`

                        SELECT

                            m.id AS messageId,

                            original.id AS originalId,

                            CASE WHEN original.is_deleted = 0 THEN substr(original.message,1,180) END AS originalText,

                            original.is_deleted AS deleted,

                            u.fullname

                        FROM messages m

                        JOIN messages original

                        ON original.id = m.reply_to

                        JOIN users u

                        ON u.id = original.sender_id

                        WHERE m.is_deleted = 0

                        AND (

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                            OR

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                        )

                        AND (

                            (original.sender_id = ?
                            AND original.receiver_id = ?)

                            OR

                            (original.sender_id = ?
                            AND original.receiver_id = ?)

                        )

                        ORDER BY m.id DESC

                        LIMIT 100

                    `).all(

                        userId,
                        id,

                        id,
                        userId,

                        userId,
                        id,

                        id,
                        userId

                    );

                } else if (type === "group") {

                    const member = getMember(
                        id,
                        userId
                    );

                    if (!member) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية"

                        });

                    }

                    replies = db.prepare(`

                        SELECT

                            m.id AS messageId,

                            original.id AS originalId,

                            CASE WHEN original.is_deleted = 0 THEN substr(original.message,1,180) END AS originalText,

                            original.is_deleted AS deleted,

                            u.fullname

                        FROM group_messages m

                        JOIN group_messages original

                        ON original.id = m.reply_to

                        AND original.group_id = m.group_id

                        JOIN users u

                        ON u.id = original.sender_id

                        WHERE m.group_id = ?

                        AND m.is_deleted = 0

                        ORDER BY m.id DESC

                        LIMIT 100

                    `).all(id);

                } else {

                    return res.status(400).json({

                        message: "نوع غير صالح"

                    });

                }

                res.set("Cache-Control","no-store");
                res.json(replies);

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل الردود"

                });

            }

        }
    );

    // ==============================
    // Pin / Unpin Group Message
    // ==============================

    app.post(
        "/pin-message",
        requireLogin,
        (req, res) => {

            try {

                const user = req.currentUser;

                const groupId =
                    Number(req.body.groupId);

                const messageId =
                    Number(req.body.messageId);

                if (
                    !Number.isSafeInteger(groupId) ||
                    !Number.isSafeInteger(messageId) ||
                    groupId < 1 ||
                    messageId < 1
                ) {

                    return res.status(400).json({

                        message: "بيانات غير صالحة"

                    });

                }

                const member = getMember(

                    groupId,
                    user.id

                );

                if (!canPin(user, member)) {

                    return res.status(403).json({

                        message:
                            "ليس لديك صلاحية تثبيت الرسائل"

                    });

                }

                const message = db.prepare(`

                    SELECT id, is_pinned

                    FROM group_messages

                    WHERE id = ?

                    AND group_id = ?

                    AND is_deleted = 0

                `).get(messageId, groupId);

                if (!message) {

                    return res.status(404).json({

                        message: "الرسالة غير موجودة"

                    });

                }

                const newState =
                    message.is_pinned ? 0 : 1;

                const updatePin = db.transaction(() => {

                    // One pinned message per group

                    db.prepare(`

                        UPDATE group_messages

                        SET is_pinned = 0

                        WHERE group_id = ?

                    `).run(groupId);

                    if (newState === 1) {

                        db.prepare(`

                            UPDATE group_messages

                            SET is_pinned = 1

                            WHERE id = ?

                            AND group_id = ?

                        `).run(messageId, groupId);

                    }

                    db.prepare(`

                        INSERT INTO group_logs

                        (
                            group_id,
                            admin_id,
                            action,
                            details
                        )

                        VALUES (?, ?, ?, ?)

                    `).run(

                        groupId,

                        user.id,

                        newState ? "pin" : "unpin",

                        "Message ID: " + messageId

                    );

                });

                updatePin();

                notifyGroup(groupId);

                res.json({

                    success: true,

                    pinned: Boolean(newState),

                    message: newState

                        ? "تم تثبيت الرسالة"

                        : "تم إلغاء التثبيت"

                });

            } catch (error) {

                console.error("PIN ERROR:", error);

                res.status(500).json({

                    message: "تعذر تثبيت الرسالة"

                });

            }

        }
    );

    // ==============================
    // Get Pinned Message
    // ==============================

    app.get(
        "/pinned-message/:id",
        requireLogin,
        (req, res) => {

            try {

                const groupId =
                    Number(req.params.id);

                const user = req.currentUser;

                if (!Number.isSafeInteger(groupId) ||
                    groupId < 1) {

                    return res.status(400).json({

                        message: "رقم المجموعة غير صالح"

                    });

                }

                const member = getMember(

                    groupId,
                    user.id

                );

                if (!member) {

                    return res.status(403).json({

                        message: "ليس لديك صلاحية"

                    });

                }

                const pinned = db.prepare(`

                    SELECT

                        m.id,
                        m.message,
                        m.created_at,
                        u.fullname

                    FROM group_messages m

                    JOIN users u

                    ON u.id = m.sender_id

                    WHERE m.group_id = ?

                    AND m.is_pinned = 1

                    AND m.is_deleted = 0

                    ORDER BY m.id DESC

                    LIMIT 1

                `).get(groupId);

                res.json({

                    pinned: pinned || null,

                    canPin: canPin(user, member)

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل الرسالة المثبتة"

                });

            }

        }
    );

    console.log("================================");
    console.log("REPLY AND PIN SYSTEM ENABLED");
    console.log("Private Replies: Ready");
    console.log("Group Replies: Ready");
    console.log("Pinned Messages: Ready");
    console.log("================================");

};