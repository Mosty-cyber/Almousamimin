const db = require("./database");

module.exports = function (app, io, requireLogin) {

    function isMember(groupId, userId) {
        return db.prepare(`
            SELECT *
            FROM group_members
            WHERE group_id = ? AND user_id = ?
        `).get(groupId, userId);
    }

    function isBanned(groupId, userId) {
        return db.prepare(`
            SELECT 1
            FROM group_bans
            WHERE group_id = ? AND user_id = ?
        `).get(groupId, userId);
    }

    app.post("/forward-message", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const {
                sourceType,
                messageId,
                targetType,
                targetId
            } = req.body;

            const mid = Number(messageId);
            const tid = Number(targetId);

            if (
                !Number.isSafeInteger(mid) ||
                !Number.isSafeInteger(tid) ||
                mid < 1 ||
                tid < 1 ||
                !["private", "group"].includes(sourceType) ||
                !["private", "group"].includes(targetType)
            ) {
                return res.status(400).json({
                    message: "بيانات غير صحيحة"
                });
            }

            let original;

            // الرسالة الأصلية الخاصة

            if (sourceType === "private") {

                original = db.prepare(`
                    SELECT *
                    FROM messages
                    WHERE id = ?
                    AND (sender_id = ? OR receiver_id = ?)
                    AND COALESCE(is_deleted, 0) = 0
                `).get(mid, userId, userId);

            } else {

                // الرسالة الأصلية من المجموعة

                original = db.prepare(`
                    SELECT *
                    FROM group_messages
                    WHERE id = ?
                    AND COALESCE(is_deleted, 0) = 0
                `).get(mid);

                if (
                    original &&
                    (
                        !isMember(original.group_id, userId) ||
                        isBanned(original.group_id, userId)
                    )
                ) {
                    return res.status(403).json({
                        message: "ليس لديك صلاحية"
                    });
                }
            }

            if (!original) {
                return res.status(404).json({
                    message: "الرسالة غير موجودة"
                });
            }

            const column = sourceType === "private"
                ? "private_message_id"
                : "group_message_id";

            const attachment = db.prepare(`
                SELECT 1 FROM attachments
                WHERE ${column} = ?
            `).get(mid);

            const sticker = db.prepare(`
                SELECT 1 FROM sticker_messages
                WHERE ${column} = ?
            `).get(mid);

            if (
                attachment ||
                sticker ||
                !original.message?.trim()
            ) {
                return res.status(400).json({
                    message: "إعادة التوجيه متاحة للنصوص حالياً"
                });
            }

            // إعادة التوجيه إلى مستخدم

            if (targetType === "private") {

                const receiver = db.prepare(`
                    SELECT id FROM users WHERE id = ?
                `).get(tid);

                if (!receiver || tid === userId) {
                    return res.status(400).json({
                        message: "المستلم غير صالح"
                    });
                }

                db.prepare(`
                    INSERT INTO messages
                    (sender_id, receiver_id, message, is_forwarded)
                    VALUES (?, ?, ?, 1)
                `).run(userId, tid, original.message);

                io.to("user-" + userId)
                    .to("user-" + tid)
                    .emit("messages-updated");

            } else {

                // إعادة التوجيه إلى مجموعة

                const member = isMember(tid, userId);

                if (!member || isBanned(tid, userId)) {
                    return res.status(403).json({
                        message: "لا يمكنك الإرسال لهذه المجموعة"
                    });
                }

                if (Number(member.muted) === 1) {

                    const until = Date.parse(member.muted_until);

                    if (!Number.isFinite(until) || until > Date.now()) {
                        return res.status(403).json({
                            message: "أنت مكتوم في هذه المجموعة"
                        });
                    }
                }

                db.prepare(`
                    INSERT INTO group_messages
                    (group_id, sender_id, message, is_forwarded)
                    VALUES (?, ?, ?, 1)
                `).run(tid, userId, original.message);

                const members = db.prepare(`
                    SELECT user_id FROM group_members
                    WHERE group_id = ?
                `).all(tid);

                members.forEach(member => {
                    io.to("user-" + member.user_id)
                        .emit("group-message-updated", {
                            groupId: tid
                        });
                });
            }

            res.json({
                success: true,
                message: "تمت إعادة توجيه الرسالة بنجاح"
            });

        } catch (error) {

            console.error("Forward Error:", error);

            res.status(500).json({
                message: "تعذرت إعادة توجيه الرسالة"
            });
        }
    });

    console.log("Forward Message System Ready");
};