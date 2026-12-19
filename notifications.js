const db = require("./database");

module.exports = function (app, io, requireLogin) {

    app.get(
        "/notification-status",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;
                const now = Date.now();

                // Private notifications

                const privateMessages = db.prepare(`
                    SELECT
                        m.sender_id AS senderId,
                        MAX(m.id) AS lastId,

                        CASE
                            WHEN mute.target_id IS NOT NULL
                            AND (
                                mute.muted_until IS NULL
                                OR mute.muted_until > ?
                            )
                            THEN 1
                            ELSE 0
                        END AS muted

                    FROM messages m

                    LEFT JOIN notification_mutes mute
                    ON mute.user_id = m.receiver_id
                    AND mute.target_type = 'private'
                    AND mute.target_id = m.sender_id

                    WHERE m.receiver_id = ?
                    AND m.sender_id != ?
                    AND COALESCE(m.is_deleted, 0) = 0

                    GROUP BY m.sender_id
                `).all(now, userId, userId);

                // Group notifications

                const groups = db.prepare(`
                    SELECT
                        members.group_id AS group_id,
                        COALESCE(MAX(m.id), 0) AS lastId,

                        CASE
                            WHEN mute.target_id IS NOT NULL
                            AND (
                                mute.muted_until IS NULL
                                OR mute.muted_until > ?
                            )
                            THEN 1
                            ELSE 0
                        END AS muted

                    FROM group_members members

                    LEFT JOIN group_messages m
                    ON m.group_id = members.group_id
                    AND m.sender_id != members.user_id
                    AND COALESCE(m.is_deleted, 0) = 0
                    AND (
                        members.joined_at IS NULL
                        OR datetime(m.created_at) >=
                           datetime(members.joined_at)
                    )

                    LEFT JOIN notification_mutes mute
                    ON mute.user_id = members.user_id
                    AND mute.target_type = 'group'
                    AND mute.target_id = members.group_id

                    WHERE members.user_id = ?

                    AND NOT EXISTS (
                        SELECT 1
                        FROM group_bans bans

                        WHERE bans.group_id = members.group_id
                        AND bans.user_id = members.user_id
                    )

                    GROUP BY members.group_id
                `).all(now, userId);

                const privateLastId =
                    privateMessages.reduce(
                        (max, item) =>
                            Math.max(max, item.lastId),
                        0
                    );

                res.set("Cache-Control", "no-store");

                res.json({
                    success: true,
                    privateLastId,
                    privateMessages,
                    groups,
                    serverTime: now
                });

            } catch (error) {

                console.error(
                    "Notification Status Error:",
                    error
                );

                res.status(500).json({
                    message: "تعذر تحميل حالة الإشعارات"
                });
            }
        }
    );

    console.log("==============================");
    console.log("NOTIFICATION SYSTEM V2 READY");
    console.log("Private Mute Support: Enabled");
    console.log("Group Mute Support: Enabled");
    console.log("==============================");

};