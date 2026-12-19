const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Create read receipts table

    db.exec(`
        CREATE TABLE IF NOT EXISTS read_receipts (
            message_id INTEGER PRIMARY KEY,
            reader_id INTEGER NOT NULL,
            read_at DATETIME DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (message_id)
                REFERENCES messages(id)
                ON DELETE CASCADE,

            FOREIGN KEY (reader_id)
                REFERENCES users(id)
                ON DELETE CASCADE
        )
    `);

    // Mark messages as read

    app.post("/mark-messages-read", requireLogin, (req, res) => {

        try {

            const readerId = req.currentUser.id;

            const senderId = Number(req.body.senderId);

            const messageIds = req.body.messageIds;

            if (
                !Number.isSafeInteger(senderId) ||
                senderId <= 0 ||
                senderId === readerId ||
                !Array.isArray(messageIds) ||
                messageIds.length > 100 ||
                messageIds.length === 0 ||
                !messageIds.every(id =>
                    Number.isSafeInteger(id) && id > 0
                )
            ) {
                return res.status(400).json({
                    message: "بيانات غير صحيحة"
                });
            }

            const insertReceipt = db.prepare(`
                INSERT OR IGNORE INTO read_receipts
                    (message_id, reader_id)

                SELECT id, receiver_id
                FROM messages

                WHERE id = ?
                AND sender_id = ?
                AND receiver_id = ?
                AND COALESCE(is_deleted, 0) = 0
            `);

            const saveReceipts = db.transaction(() => {

                const updatedIds = [];

                for (const id of messageIds) {

                    const result = insertReceipt.run(
                        id,
                        senderId,
                        readerId
                    );

                    if (result.changes > 0) {
                        updatedIds.push(id);
                    }
                }

                return updatedIds;
            });

            const updatedIds = saveReceipts();

            // Notify sender instantly

            if (updatedIds.length > 0) {

                io.to("user-" + senderId).emit(
                    "messages-read",
                    {
                        readerId,
                        messageIds: updatedIds
                    }
                );
            }

            res.json({
                success: true,
                updatedIds
            });

        } catch (error) {

            console.error("Read Receipt Error:", error);

            res.status(500).json({
                message: "تعذر تحديث حالة القراءة"
            });
        }
    });

    // Get previously read messages

    app.get(
        "/read-receipts/:userId",
        requireLogin,
        (req, res) => {

            try {

                const senderId = req.currentUser.id;

                const receiverId = Number(req.params.userId);

                if (
                    !Number.isSafeInteger(receiverId) ||
                    receiverId <= 0 ||
                    receiverId === senderId
                ) {
                    return res.status(400).json({
                        message: "مستخدم غير صالح"
                    });
                }

                const receipts = db.prepare(`
                    SELECT
                        r.message_id,
                        r.read_at

                    FROM read_receipts r

                    INNER JOIN messages m
                        ON m.id = r.message_id

                    WHERE m.sender_id = ?
                    AND m.receiver_id = ?
                    AND r.reader_id = ?
                    AND COALESCE(m.is_deleted, 0) = 0

                    ORDER BY r.message_id DESC

                    LIMIT 200
                `).all(
                    senderId,
                    receiverId,
                    receiverId
                );

                res.json(receipts);

            } catch (error) {

                console.error("Get Receipts Error:", error);

                res.status(500).json({
                    message: "تعذر تحميل حالة القراءة"
                });
            }
        }
    );

    console.log("==============================");
    console.log("READ RECEIPTS SYSTEM READY");
    console.log("Read Status: Enabled");
    console.log("Real-Time Receipts: Enabled");
    console.log("==============================");

};