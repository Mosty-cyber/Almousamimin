const db = require("./database");
const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Get Group Member
    // ==============================

    function getMember(groupId, userId) {

        return db.prepare(`

            SELECT

                gm.user_id,
                gm.role,
                gm.muted,
                gm.muted_until,

                u.role AS global_role,

                g.owner_id

            FROM group_members gm

            JOIN users u
            ON u.id = gm.user_id

            JOIN groups g
            ON g.id = gm.group_id

            WHERE gm.group_id = ?
            AND gm.user_id = ?

            AND NOT EXISTS (

                SELECT 1 FROM group_bans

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
    // Get Role Level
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
    // Get Message Permissions
    // ==============================

    function getMessageInfo(type, messageId, userId) {

        let message;

        let canEdit = false;

        let canDelete = false;

        if (type === "private") {

            message = db.prepare(`

                SELECT *

                FROM messages

                WHERE id = ?

                AND (
                    sender_id = ?
                    OR receiver_id = ?
                )

            `).get(messageId, userId, userId);

            if (!message) return null;

            canEdit = message.sender_id === userId;

            canDelete = message.sender_id === userId;

        } else if (type === "group") {

            message = db.prepare(`

                SELECT *

                FROM group_messages

                WHERE id = ?

            `).get(messageId);

            if (!message) return null;

            const actor = getMember(

                message.group_id,
                userId

            );

            if (!actor) return null;

            const target = getMember(

                message.group_id,
                message.sender_id

            );

            const author = db.prepare(`

                SELECT role FROM users

                WHERE id = ?

            `).get(message.sender_id);

            const until =
                Date.parse(actor.muted_until);

            const muted = actor.muted && (

                !Number.isFinite(until) ||
                until > Date.now()

            );

            canEdit =

                message.sender_id === userId &&
                !muted;

            canDelete =

                message.sender_id === userId ||

                (
                    getLevel(actor) >= 60 &&
                    getLevel(actor) > getLevel(target) &&
                    author?.role !== "creator" &&
                    (author?.role !== "owner" || actor.global_role === "creator")
                );

        } else {

            return null;

        }

        const column = type === "private"

            ? "private_message_id"

            : "group_message_id";

        // Check Attachments

        const attachment = db.prepare(`

            SELECT 1 FROM attachments

            WHERE ${column} = ?

        `).get(messageId);

        // Check Stickers

        const sticker = db.prepare(`

            SELECT 1 FROM sticker_messages

            WHERE ${column} = ?

        `).get(messageId);

        const isText = !attachment && !sticker;

        if (!isText || message.is_deleted) {

            canEdit = false;

            canDelete = false;

        }

        return {

            message,
            canEdit,
            canDelete,
            isText

        };

    }

    // ==============================
    // Real-Time Updates
    // ==============================

    function notifyUsers(type, message) {

        if (type === "private") {

            io.to("user-" + message.sender_id)

                .to("user-" + message.receiver_id)

                .emit("messages-updated");

        } else {

            const members = db.prepare(`

                SELECT user_id

                FROM group_members

                WHERE group_id = ?

            `).all(message.group_id);

            members.forEach(member => {

                io.to("user-" + member.user_id)

                    .emit("group-message-updated", {

                        groupId: message.group_id

                    });

            });

        }

    }

    // ==============================
    // Get Message Actions
    // ==============================

    app.get(
        "/message-actions/:type/:id",
        requireLogin,
        (req, res) => {

            try {

                const type = req.params.type;

                const id = Number(req.params.id);

                if (!Number.isSafeInteger(id) || id < 1) {

                    return res.status(400).json({

                        message: "رقم الرسالة غير صالح"

                    });

                }

                const result = getMessageInfo(

                    type,
                    id,
                    req.currentUser.id

                );

                if (!result) {

                    return res.status(403).json({

                        message: "الرسالة غير متاحة"

                    });

                }

                res.json({

                    canEdit: result.canEdit,

                    canDelete: result.canDelete,

                    isText: result.isText,

                    deleted:
                        Boolean(result.message.is_deleted),

                    text: result.message.message

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل الخيارات"

                });

            }

        }
    );

    // ==============================
    // Edit Message
    // ==============================

    app.post(
        "/edit-message",
        requireLogin,
        (req, res) => {

            try {

                const type = req.body.type;

                const messageId =
                    Number(req.body.messageId);

                const text =
                    typeof req.body.text === "string"
                        ? req.body.text.trim()
                        : "";

                if (
                    !Number.isSafeInteger(messageId) ||
                    messageId < 1 ||
                    !text ||
                    text.length > 2000
                ) {

                    return res.status(400).json({

                        message: "الرسالة غير صالحة"

                    });

                }

                const result = getMessageInfo(

                    type,
                    messageId,
                    req.currentUser.id

                );

                if (!result || !result.canEdit) {

                    return res.status(403).json({

                        message: "لا يمكنك تعديل هذه الرسالة"

                    });

                }

                const table = type === "private"

                    ? "messages"

                    : "group_messages";

                db.prepare(`

                    UPDATE ${table}

                    SET message = ?,
                        edited_at = CURRENT_TIMESTAMP

                    WHERE id = ?

                `).run(text, messageId);

                notifyUsers(type, result.message);

                res.json({

                    success: true,

                    message: "تم تعديل الرسالة"

                });

            } catch (error) {

                console.error("EDIT MESSAGE ERROR:", error);

                res.status(500).json({

                    message: "تعذر تعديل الرسالة"

                });

            }

        }
    );

    // ==============================
    // Delete Message
    // ==============================

    app.post(
        "/delete-message",
        requireLogin,
        (req, res) => {

            try {

                const type = req.body.type;

                const messageId =
                    Number(req.body.messageId);

                const userId = req.currentUser.id;

                if (!Number.isSafeInteger(messageId) ||
                    messageId < 1) {

                    return res.status(400).json({

                        message: "رقم الرسالة غير صالح"

                    });

                }

                const result = getMessageInfo(

                    type,
                    messageId,
                    userId

                );

                if (!result || !result.canDelete) {

                    return res.status(403).json({

                        message: "لا يمكنك حذف هذه الرسالة"

                    });

                }

                const table = type === "private"

                    ? "messages"

                    : "group_messages";

                const column = type === "private"

                    ? "private_message_id"

                    : "group_message_id";

                const removeMessage =
                    db.transaction(() => {

                        db.prepare(`

                            UPDATE ${table}

                            SET

                                message = ?,

                                is_deleted = 1,

                                deleted_by = ?,

                                deleted_at =
                                    CURRENT_TIMESTAMP,

                                edited_at = NULL

                            WHERE id = ?

                        `).run(

                            "🚫 تم حذف هذه الرسالة",

                            userId,

                            messageId

                        );

                        db.prepare(`

                            DELETE FROM reactions

                            WHERE ${column} = ?

                        `).run(messageId);

                        if (type === "group") {

                            db.prepare(`

                                UPDATE group_messages

                                SET is_pinned = 0

                                WHERE id = ?

                            `).run(messageId);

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

                                result.message.group_id,

                                userId,

                                result.message.sender_id,

                                "delete_message",

                                "Message ID: " + messageId

                            );

                        }

                    });

                removeMessage();

                notifyUsers(type, result.message);

                res.json({

                    success: true,

                    message: "تم حذف الرسالة"

                });

            } catch (error) {

                console.error("DELETE MESSAGE ERROR:", error);

                res.status(500).json({

                    message: "تعذر حذف الرسالة"

                });

            }

        }
    );

    console.log("================================");
    console.log("MESSAGE ACTIONS ENABLED");
    console.log("Edit Messages: Ready");
    console.log("Delete Messages: Ready");
    console.log("Message Permissions: Ready");
    console.log("================================");

};