const { canUsePremiumSticker } = require("./premiumStickers");
const db = require("./database");
const path = require("path");
const fs = require("fs");

module.exports = function (app, io, requireLogin) {

    // Check Group Membership

    function getMember(groupId, userId) {

        return db.prepare(`

            SELECT role, muted, muted_until

            FROM group_members

            WHERE group_id = ?

            AND user_id = ?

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

    // Send Sticker

    app.post(
        "/send-sticker",
        requireLogin,
        async (req, res) => {

            try {

                const senderId = req.currentUser.id;

                const stickerId =
                    Number(req.body.stickerId);

                const receiverId =
                    Number(req.body.receiverId || 0);

                const groupId =
                    Number(req.body.groupId || 0);

                if (
                    !Number.isSafeInteger(stickerId) ||
                    stickerId < 1 ||
                    !Number.isSafeInteger(receiverId) ||
                    !Number.isSafeInteger(groupId) ||
                    receiverId < 0 ||
                    groupId < 0 ||
                    Boolean(groupId) === Boolean(receiverId)
                ) {

                    return res.status(400).json({

                        message: "بيانات غير صحيحة"

                    });

                }

                const sticker = db.prepare(`

                    SELECT s.id, s.filename, p.required_plan

                    FROM stickers s

                    JOIN sticker_packs p
                    ON p.id = s.pack_id

                    WHERE s.id = ?

                    AND (

                        p.owner_id = ?

                        OR p.is_public = 1

                        OR p.is_official = 1

                        OR EXISTS (

                            SELECT 1
                            FROM user_sticker_packs usp

                            WHERE usp.pack_id = p.id

                            AND usp.user_id = ?

                        )

                    )

                `).get(stickerId, senderId, senderId);

                if (!sticker) {

                    return res.status(403).json({

                        message: "الملصق غير متاح"

                    });

                }


                if (!canUsePremiumSticker(
                    senderId,
                    sticker.required_plan
                )) {
                    return res.status(403).json({
                        message: "هذا الملصق يتطلب عضوية مدفوعة"
                    });
                }

                if (!canUsePremiumSticker(senderId, "vip")) {
                    const stickerPath = require("path").join(
                        __dirname, "uploads", "stickers",
                        sticker.filename
                    );

                    const info = await require("sharp")(
                        stickerPath
                    ).metadata();

                    if ((info.pages || 1) > 1) {
                        return res.status(403).json({
                            message: "إرسال الملصقات المتحركة متاح فقط لأعضاء VIP و Premium"
                        });
                    }
                }

                if (groupId) {

                    const member =
                        getMember(groupId, senderId);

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

                } else {

                    const receiver = db.prepare(`

                        SELECT id FROM users

                        WHERE id = ?

                    `).get(receiverId);

                    if (!receiver ||
                        receiverId === senderId) {

                        return res.status(400).json({

                            message: "المستلم غير صالح"

                        });

                    }

                }

                const save = db.transaction(() => {

                    let privateMessageId = null;
                    let groupMessageId = null;

                    if (groupId) {

                        const result = db.prepare(`

                            INSERT INTO group_messages

                            (group_id, sender_id, message)

                            VALUES (?, ?, ?)

                        `).run(

                            groupId,
                            senderId,
                            "🖼️ ملصق"

                        );

                        groupMessageId =
                            result.lastInsertRowid;

                    } else {

                        const result = db.prepare(`

                            INSERT INTO messages

                            (sender_id, receiver_id, message)

                            VALUES (?, ?, ?)

                        `).run(

                            senderId,
                            receiverId,
                            "🖼️ ملصق"

                        );

                        privateMessageId =
                            result.lastInsertRowid;

                    }

                    db.prepare(`

                        INSERT INTO sticker_messages

                        (
                            sticker_id,
                            private_message_id,
                            group_message_id
                        )

                        VALUES (?, ?, ?)

                    `).run(

                        stickerId,
                        privateMessageId,
                        groupMessageId

                    );

                    db.prepare(`

                        INSERT INTO recent_stickers

                        (user_id, sticker_id, used_at)

                        VALUES (?, ?, CURRENT_TIMESTAMP)

                        ON CONFLICT(user_id, sticker_id)

                        DO UPDATE SET
                        used_at = CURRENT_TIMESTAMP

                    `).run(senderId, stickerId);

                });

                save();

                // Real-Time Updates

                if (groupId) {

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

                } else {

                    io.to("user-" + senderId)

                        .to("user-" + receiverId)

                        .emit("messages-updated");

                }

                res.json({

                    success: true,

                    message: "تم إرسال الملصق"

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر إرسال الملصق"

                });

            }

        }
    );

    // Get Sticker Messages

    app.get(
        "/sticker-messages/:type/:id",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const type = req.params.type;

                const id = Number(req.params.id);

                if (!Number.isSafeInteger(id) || id < 1) {

                    return res.sendStatus(400);

                }

                let stickers;

                if (type === "private") {

                    stickers = db.prepare(`

                        SELECT

                            sm.id,
                            sm.sticker_id,
                            sm.private_message_id AS messageId

                        FROM sticker_messages sm

                        JOIN messages m

                        ON m.id = sm.private_message_id

                        WHERE

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                        OR

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                        ORDER BY m.id DESC

                        LIMIT 100

                    `).all(userId, id, id, userId);

                } else if (type === "group") {

                    if (!getMember(id, userId)) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية"

                        });

                    }

                    stickers = db.prepare(`

                        SELECT

                            sm.id,
                            sm.sticker_id,
                            sm.group_message_id AS messageId

                        FROM sticker_messages sm

                        JOIN group_messages gm

                        ON gm.id = sm.group_message_id

                        WHERE gm.group_id = ?

                        ORDER BY gm.id DESC

                        LIMIT 100

                    `).all(id);

                } else {

                    return res.sendStatus(400);

                }

                res.json(stickers);

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل الملصقات"

                });

            }

        }
    );

    // Display Sent Sticker

    app.get(
        "/sent-sticker/:id",
        requireLogin,
        (req, res) => {

            const id = Number(req.params.id);

            const userId = req.currentUser.id;

            if (!Number.isSafeInteger(id) || id < 1) {

                return res.sendStatus(400);

            }

            const sticker = db.prepare(`

                SELECT

                    s.filename,
                    m.sender_id,
                    m.receiver_id,
                    gm.group_id

                FROM sticker_messages sm

                JOIN stickers s
                ON s.id = sm.sticker_id

                LEFT JOIN messages m
                ON m.id = sm.private_message_id

                LEFT JOIN group_messages gm
                ON gm.id = sm.group_message_id

                WHERE sm.id = ?

            `).get(id);

            if (!sticker) {

                return res.sendStatus(404);

            }

            if (sticker.group_id) {

                if (!getMember(sticker.group_id, userId)) {

                    return res.sendStatus(403);

                }

            } else if (

                sticker.sender_id !== userId &&
                sticker.receiver_id !== userId

            ) {

                return res.sendStatus(403);

            }

            if (!/^[a-f0-9-]+\.webp$/.test(
                sticker.filename
            )) {

                return res.sendStatus(404);

            }

            const file = path.join(

                __dirname,
                "uploads",
                "stickers",
                sticker.filename

            );

            if (!fs.existsSync(file)) {

                return res.sendStatus(404);

            }

            res.setHeader(
                "Cache-Control",
                "private, no-store"
            );

            res.type("image/webp");

            res.sendFile(file);

        }
    );

    console.log("STICKER MESSAGING ENABLED");

};