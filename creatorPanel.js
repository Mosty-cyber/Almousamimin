const access = require("./adminAccess");
const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Creator authorization

    function requireCreator(req, res, next) {

        try {

            const user = db.prepare(`
                SELECT id, username, role
                FROM users
                WHERE id = ?
            `).get(req.currentUser.id);

            if (
                !user ||
                !access.isManager(user)
            ) {

                return res.status(403).json({
                    success: false,
                    message: "هذه اللوحة خاصة بمطور التطبيق"
                });
            }

            next();

        } catch (error) {

            console.error("Creator Access Error:", error);

            res.status(500).json({
                success: false,
                message: "تعذر التحقق من الصلاحيات"
            });
        }
    }

    // Count online users

    function getOnlineUsers() {

        const online = new Set();

        for (const [room, sockets] of
            io.sockets.adapter.rooms) {

            const match = /^user-(\d+)$/.exec(room);

            if (match && sockets.size > 0) {

                online.add(Number(match[1]));
            }
        }

        return online.size;
    }

    // Dashboard statistics

    app.get(
        "/creator/statistics",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const totalUsers = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM users
                `).get().total;

                const totalGroups = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM groups
                `).get().total;

                const privateMessages = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM messages
                    WHERE COALESCE(is_deleted, 0) = 0
                `).get().total;

                const groupMessages = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM group_messages
                    WHERE COALESCE(is_deleted, 0) = 0
                `).get().total;

                const todayUsers = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM users
                    WHERE date(created_at, 'localtime')
                    = date('now', 'localtime')
                `).get().total;

                const todayPrivateMessages =
                    db.prepare(`
                        SELECT COUNT(*) AS total
                        FROM messages

                        WHERE date(created_at, 'localtime')
                        = date('now', 'localtime')

                        AND COALESCE(is_deleted, 0) = 0
                    `).get().total;

                const todayGroupMessages =
                    db.prepare(`
                        SELECT COUNT(*) AS total
                        FROM group_messages

                        WHERE date(created_at, 'localtime')
                        = date('now', 'localtime')

                        AND COALESCE(is_deleted, 0) = 0
                    `).get().total;

                const totalAttachments = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM attachments
                `).get().total;

                const storage = db.prepare(`
                    SELECT COALESCE(
                        SUM(file_size), 0
                    ) AS total

                    FROM attachments
                `).get().total;

                const totalStickers = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM sticker_messages
                `).get().total;

                const groupBans = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM group_bans
                `).get().total;

                const roles = db.prepare(`
                    SELECT role, COUNT(*) AS total
                    FROM users
                    GROUP BY role
                    ORDER BY total DESC
                `).all();

                res.set("Cache-Control", "no-store");

                res.json({

                    success: true,

                    statistics: {

                        totalUsers,

                        onlineUsers: getOnlineUsers(),

                        totalGroups,

                        privateMessages,

                        groupMessages,

                        totalMessages:
                            privateMessages + groupMessages,

                        todayUsers,

                        todayMessages:
                            todayPrivateMessages +
                            todayGroupMessages,

                        totalAttachments,

                        storageMB: Number(
                            (storage / 1024 / 1024).toFixed(2)
                        ),

                        totalStickers,

                        groupBans,

                        roles,

                        serverUptime:
                            Math.floor(process.uptime()),

                        updatedAt:
                            new Date().toISOString()
                    }
                });

            } catch (error) {

                console.error(
                    "Creator Statistics Error:",
                    error
                );

                res.status(500).json({
                    success: false,
                    message: "تعذر تحميل الإحصائيات"
                });
            }
        }
    );

    console.log("================================");
    console.log("THE CREATOR CONTROL PANEL");
    console.log("Creator Authorization: Ready");
    console.log("Statistics System: Ready");
    console.log("Online Users Counter: Ready");
    console.log("================================");

};