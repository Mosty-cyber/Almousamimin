const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Create notification settings table

    db.exec(`
        CREATE TABLE IF NOT EXISTS notification_mutes (

            user_id INTEGER NOT NULL,

            target_type TEXT NOT NULL
            CHECK(target_type IN ('private', 'group')),

            target_id INTEGER NOT NULL,

            muted_until INTEGER,

            created_at TEXT DEFAULT CURRENT_TIMESTAMP,

            PRIMARY KEY (
                user_id,
                target_type,
                target_id
            ),

            FOREIGN KEY (user_id)
            REFERENCES users(id)
            ON DELETE CASCADE
        )
    `);

    // Available durations

    const durations = {

        "1h": 60 * 60 * 1000,

        "8h": 8 * 60 * 60 * 1000,

        "24h": 24 * 60 * 60 * 1000,

        "7d": 7 * 24 * 60 * 60 * 1000,

        "forever": null
    };

    // Check access to conversation

    function canAccess(userId, type, targetId) {

        if (type === "private") {

            if (userId === targetId) {
                return false;
            }

            return Boolean(

                db.prepare(`
                    SELECT 1
                    FROM users
                    WHERE id = ?
                `).get(targetId)

            );
        }

        if (type === "group") {

            return Boolean(

                db.prepare(`
                    SELECT 1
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
                    targetId,
                    userId,
                    targetId,
                    userId
                )

            );
        }

        return false;
    }

    // Mute or unmute conversation

    app.post(
        "/notification-mute",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const type = req.body.type;

                const targetId = Number(
                    req.body.targetId
                );

                const duration = req.body.duration;

                if (
                    !["private", "group"].includes(type) ||
                    !Number.isSafeInteger(targetId) ||
                    targetId <= 0
                ) {

                    return res.status(400).json({
                        message: "بيانات غير صحيحة"
                    });
                }

                // Remove mute

                if (duration === "off") {

                    db.prepare(`
                        DELETE FROM notification_mutes

                        WHERE user_id = ?
                        AND target_type = ?
                        AND target_id = ?
                    `).run(
                        userId,
                        type,
                        targetId
                    );

                    io.to("user-" + userId).emit(
                        "notification-mutes-updated"
                    );

                    return res.json({
                        success: true,
                        muted: false,
                        message: "تم إلغاء الكتم"
                    });
                }

                // Validate duration

                if (
                    typeof duration !== "string" ||
                    !Object.hasOwn(durations, duration)
                ) {

                    return res.status(400).json({
                        message: "مدة الكتم غير صحيحة"
                    });
                }

                // Validate access

                if (!canAccess(userId, type, targetId)) {

                    return res.status(403).json({
                        message: "ليس لديك صلاحية"
                    });
                }

                const mutedUntil =
                    duration === "forever"
                        ? null
                        : Date.now() + durations[duration];

                // Save preferences

                db.prepare(`
                    INSERT INTO notification_mutes
                    (
                        user_id,
                        target_type,
                        target_id,
                        muted_until
                    )

                    VALUES (?, ?, ?, ?)

                    ON CONFLICT(
                        user_id,
                        target_type,
                        target_id
                    )

                    DO UPDATE SET

                        muted_until = excluded.muted_until,
                        created_at = CURRENT_TIMESTAMP
                `).run(
                    userId,
                    type,
                    targetId,
                    mutedUntil
                );

                io.to("user-" + userId).emit(
                    "notification-mutes-updated"
                );

                res.json({
                    success: true,
                    muted: true,
                    mutedUntil,
                    message: "تم كتم الإشعارات بنجاح"
                });

            } catch (error) {

                console.error(
                    "Notification Mute Error:",
                    error
                );

                res.status(500).json({
                    message: "تعذر تغيير إعدادات الكتم"
                });
            }
        }
    );

    // Get active muted conversations

    app.get(
        "/notification-mutes",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const now = Date.now();

                const mutes = db.prepare(`
                    SELECT
                        target_type,
                        target_id,
                        muted_until

                    FROM notification_mutes

                    WHERE user_id = ?

                    AND (
                        muted_until IS NULL
                        OR muted_until > ?
                    )
                `).all(userId, now);

                res.set("Cache-Control", "no-store");

                res.json({
                    success: true,
                    mutes,
                    serverTime: now
                });

            } catch (error) {

                console.error(
                    "Get Notification Mutes Error:",
                    error
                );

                res.status(500).json({
                    message: "تعذر تحميل إعدادات الكتم"
                });
            }
        }
    );

    console.log("================================");
    console.log("NOTIFICATION MUTE SYSTEM READY");
    console.log("Private Mute: Ready");
    console.log("Group Mute: Ready");
    console.log("Temporary Mute: Ready");
    console.log("Permanent Mute: Ready");
    console.log("================================");

};