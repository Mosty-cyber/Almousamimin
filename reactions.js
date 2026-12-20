const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Allowed Reactions
    // ==============================

    const emojis = [

        "❤️", "😂", "😮", "😢",
        "😡", "👍", "👎", "🔥",
        "🦅", "😍", "🤣", "💯"

    ];

    // ==============================
    // Group Membership
    // ==============================

    function getMember(groupId, userId) {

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
    // Add or Remove Reaction
    // ==============================

    // Only members of the message's group can inspect its reactions.
    app.get("/group-reactors/:groupId/:messageId", requireLogin, (req,res) => {
        res.set("Cache-Control","no-store");
        const groupId=Number(req.params.groupId);
        const messageId=Number(req.params.messageId);
        if (![groupId,messageId].every(n=>Number.isSafeInteger(n) && n>0)) {
            return res.status(400).json({message:"بيانات الرسالة غير صحيحة"});
        }
        if (!getMember(groupId,req.currentUser.id)) {
            return res.status(403).json({message:"هذه القائمة لأعضاء المجموعة فقط"});
        }
        const message=db.prepare(`SELECT 1 FROM group_messages
            WHERE id=? AND group_id=? AND COALESCE(is_deleted,0)=0`).get(messageId,groupId);
        if (!message) return res.status(404).json({message:"الرسالة غير متاحة"});
        const people=db.prepare(`
            SELECT u.fullname,u.username,r.emoji
            FROM reactions r JOIN users u ON u.id=r.user_id
            WHERE r.group_message_id=? AND r.private_message_id IS NULL
            ORDER BY r.created_at DESC,r.id DESC
        `).all(messageId);
        res.json(people);
    });

    app.post(
        "/react-message",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const type = req.body.type;

                const messageId =
                    Number(req.body.messageId);

                const emoji = req.body.emoji;

                if (!emojis.includes(emoji)) {

                    return res.status(400).json({

                        message: "تفاعل غير صالح"

                    });

                }

                if (!Number.isSafeInteger(messageId) ||
                    messageId < 1) {

                    return res.status(400).json({

                        message: "رقم الرسالة غير صالح"

                    });

                }

                let column;
                let message;

                // Private Messages

                if (type === "private") {

                    column = "private_message_id";

                    message = db.prepare(`

                        SELECT id, sender_id, receiver_id

                        FROM messages

                        WHERE id = ?

                        AND (
                            sender_id = ?
                            OR receiver_id = ?
                        )

                    `).get(

                        messageId,
                        userId,
                        userId

                    );

                    if (!message) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية"

                        });

                    }

                }

                // Group Messages

                else if (type === "group") {

                    column = "group_message_id";

                    message = db.prepare(`

                        SELECT id, group_id

                        FROM group_messages

                        WHERE id = ? AND COALESCE(is_deleted,0)=0

                    `).get(messageId);

                    if (!message) {

                        return res.status(404).json({

                            message: "الرسالة غير موجودة"

                        });

                    }

                    const member = getMember(

                        message.group_id,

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
                        (
                            !Number.isFinite(until) ||
                            until > Date.now()
                        )
                    ) {

                        return res.status(403).json({

                            message: "لا يمكنك التفاعل أثناء الكتم"

                        });

                    }

                } else {

                    return res.status(400).json({

                        message: "نوع المحادثة غير صالح"

                    });

                }

                // Save Reaction

                const toggleReaction = db.transaction(() => {

                    const existing = db.prepare(`

                        SELECT id, emoji

                        FROM reactions

                        WHERE user_id = ?

                        AND ${column} = ?

                    `).get(userId, messageId);

                    if (existing) {

                        if (existing.emoji === emoji) {

                            db.prepare(`

                                DELETE FROM reactions

                                WHERE id = ?

                            `).run(existing.id);

                            return "removed";

                        }

                        db.prepare(`

                            UPDATE reactions

                            SET emoji = ?,
                                created_at = CURRENT_TIMESTAMP

                            WHERE id = ?

                        `).run(emoji, existing.id);

                        return "updated";

                    }

                    db.prepare(`

                        INSERT INTO reactions

                        (user_id, ${column}, emoji)

                        VALUES (?, ?, ?)

                    `).run(

                        userId,
                        messageId,
                        emoji

                    );

                    return "added";

                });

                const action = toggleReaction();

                // Real-Time Updates

                if (type === "private") {

                    io.to("user-" + message.sender_id)

                        .to("user-" + message.receiver_id)

                        .emit("reactions-updated", {

                            type: "private",

                            messageId

                        });

                } else {

                    const members = db.prepare(`

                        SELECT user_id

                        FROM group_members

                        WHERE group_id = ?

                    `).all(message.group_id);

                    members.forEach(member => {

                        io.to("user-" + member.user_id)
                            .emit("reactions-updated", {

                                type: "group",

                                groupId: message.group_id,

                                messageId

                            });

                    });

                }

                res.json({

                    success: true,

                    action

                });

            } catch (error) {

                console.error(
                    "REACTION ERROR:",
                    error
                );

                res.status(500).json({

                    message: "تعذر حفظ التفاعل"

                });

            }

        }
    );

    // ==============================
    // Get Conversation Reactions
    // ==============================

    app.get(
        "/reactions/:type/:id",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const type = req.params.type;

                const id = Number(req.params.id);

                if (!Number.isSafeInteger(id) || id < 1) {

                    return res.status(400).json({

                        message: "رقم المحادثة غير صالح"

                    });

                }

                let reactions;

                if (type === "private") {

                    reactions = db.prepare(`

                        SELECT

                            r.private_message_id AS messageId,

                            r.emoji,

                            COUNT(*) AS total,

                            MAX(r.user_id = ?) AS mine

                        FROM reactions r

                        WHERE r.private_message_id IN (

                            SELECT id

                            FROM messages

                            WHERE

                                (sender_id = ?
                                AND receiver_id = ?)

                            OR

                                (sender_id = ?
                                AND receiver_id = ?)

                            ORDER BY id DESC

                            LIMIT 100

                        )

                        GROUP BY
                            r.private_message_id,
                            r.emoji

                    `).all(

                        userId,
                        userId,
                        id,
                        id,
                        userId

                    );

                } else if (type === "group") {

                    const member =
                        getMember(id, userId);

                    if (!member) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية"

                        });

                    }

                    reactions = db.prepare(`

                        SELECT

                            r.group_message_id AS messageId,

                            r.emoji,

                            COUNT(*) AS total,

                            MAX(r.user_id = ?) AS mine

                        FROM reactions r

                        WHERE r.group_message_id IN (

                            SELECT id

                            FROM group_messages

                            WHERE group_id = ?

                            ORDER BY id DESC

                            LIMIT 100

                        )

                        GROUP BY
                            r.group_message_id,
                            r.emoji

                    `).all(userId, id);

                } else {

                    return res.status(400).json({

                        message: "نوع المحادثة غير صالح"

                    });

                }

                res.json(reactions);

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل التفاعلات"

                });

            }

        }
    );

    console.log("================================");
    console.log("REACTIONS SYSTEM ENABLED");
    console.log("Add Reactions: Ready");
    console.log("Remove Reactions: Ready");
    console.log("Real-Time Reactions: Ready");
    console.log("================================");

};