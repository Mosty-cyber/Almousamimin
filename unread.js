const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Group read progress

    db.exec(`
        CREATE TABLE IF NOT EXISTS group_read_status (
            group_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            last_message_id INTEGER DEFAULT 0,

            PRIMARY KEY (group_id, user_id)
        )
    `);

    // Initialize existing groups

    db.exec(`
        INSERT OR IGNORE INTO group_read_status
        (group_id, user_id, last_message_id)

        SELECT
            members.group_id,
            members.user_id,
            COALESCE(MAX(messages.id), 0)

        FROM group_members members

        LEFT JOIN group_messages messages
        ON messages.group_id = members.group_id

        GROUP BY members.group_id, members.user_id
    `);

    // Get unread counters

    app.get("/unread-counts", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const privateCounts = db.prepare(`
                SELECT
                    m.sender_id AS id,
                    COUNT(*) AS count

                FROM messages m

                LEFT JOIN read_receipts r
                ON r.message_id = m.id
                AND r.reader_id = m.receiver_id

                WHERE m.receiver_id = ?
                AND m.sender_id != ?
                AND COALESCE(m.is_deleted, 0) = 0
                AND r.message_id IS NULL

                GROUP BY m.sender_id
            `).all(userId, userId);

            const groupCounts = db.prepare(`
                SELECT
                    m.group_id AS id,
                    COUNT(*) AS count

                FROM group_messages m

                INNER JOIN group_members members
                ON members.group_id = m.group_id
                AND members.user_id = ?

                LEFT JOIN group_read_status r
                ON r.group_id = m.group_id
                AND r.user_id = members.user_id

                WHERE m.sender_id != ?
                AND COALESCE(m.is_deleted, 0) = 0

                AND m.id > COALESCE(
                    r.last_message_id, 0
                )

                AND (
                    members.joined_at IS NULL
                    OR datetime(m.created_at) >=
                       datetime(members.joined_at)
                )

                AND NOT EXISTS (
                    SELECT 1
                    FROM group_bans bans
                    WHERE bans.group_id = m.group_id
                    AND bans.user_id = members.user_id
                )

                GROUP BY m.group_id
            `).all(userId, userId);

            const totalPrivate = privateCounts.reduce(
                (sum, item) => sum + item.count,
                0
            );

            const totalGroups = groupCounts.reduce(
                (sum, item) => sum + item.count,
                0
            );

            res.set("Cache-Control", "no-store");

            res.json({
                private: privateCounts,
                groups: groupCounts,
                total: totalPrivate + totalGroups
            });

        } catch (error) {

            console.error("Unread Counts Error:", error);

            res.status(500).json({
                message: "تعذر تحميل الرسائل غير المقروءة"
            });
        }
    });

    // Mark group messages as read

    app.post("/mark-group-read", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const groupId = Number(req.body.groupId);

            const messageId = Number(req.body.messageId);

            if (
                !Number.isSafeInteger(groupId) ||
                !Number.isSafeInteger(messageId) ||
                groupId <= 0 ||
                messageId <= 0
            ) {
                return res.status(400).json({
                    message: "بيانات غير صحيحة"
                });
            }

            const member = db.prepare(`
                SELECT 1
                FROM group_members

                WHERE group_id = ?
                AND user_id = ?

                AND NOT EXISTS (
                    SELECT 1 FROM group_bans
                    WHERE group_id = ?
                    AND user_id = ?
                )
            `).get(groupId, userId, groupId, userId);

            if (!member) {
                return res.status(403).json({
                    message: "ليس لديك صلاحية"
                });
            }

            const message = db.prepare(`
                SELECT id
                FROM group_messages
                WHERE id = ?
                AND group_id = ?
            `).get(messageId, groupId);

            if (!message) {
                return res.status(404).json({
                    message: "الرسالة غير موجودة"
                });
            }

            db.prepare(`
                INSERT INTO group_read_status
                (group_id, user_id, last_message_id)

                VALUES (?, ?, ?)

                ON CONFLICT(group_id, user_id)

                DO UPDATE SET last_message_id = MAX(
                    group_read_status.last_message_id,
                    excluded.last_message_id
                )
            `).run(groupId, userId, messageId);

            io.to("user-" + userId)
                .emit("unread-updated");

            res.json({
                success: true
            });

        } catch (error) {

            console.error("Group Read Error:", error);

            res.status(500).json({
                message: "تعذر تحديث حالة القراءة"
            });
        }
    });

    console.log("================================");
    console.log("UNREAD SYSTEM READY");
    console.log("Private Counters: Ready");
    console.log("Group Counters: Ready");
    console.log("================================");

};
