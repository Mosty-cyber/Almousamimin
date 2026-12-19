const db = require("./database");

module.exports = function (app, io, requireLogin) {

    const columns = db.prepare(
        "PRAGMA table_info(users)"
    ).all();

    const hasLastSeen = columns.some(
        column => column.name === "last_seen"
    );

    if (!hasLastSeen) {

        db.exec(`
            ALTER TABLE users
            ADD COLUMN last_seen TEXT
        `);
    }

    function isOnline(userId) {

        const room = io.sockets.adapter.rooms.get(
            "user-" + userId
        );

        return Boolean(room && room.size > 0);
    }

    const saveLastSeen = db.prepare(`
        UPDATE users
        SET last_seen = ?
        WHERE id = ?
    `);

    io.on("connection", socket => {

        socket.on("disconnecting", () => {

            for (const room of socket.rooms) {

                const match = /^user-(\d+)$/.exec(room);

                if (!match) continue;

                const userId = Number(match[1]);

                setTimeout(() => {

                    try {

                        if (!isOnline(userId)) {

                            saveLastSeen.run(
                                new Date().toISOString(),
                                userId
                            );
                        }

                    } catch (error) {

                        console.error(
                            "Last Seen Error:",
                            error
                        );
                    }

                }, 1500);
            }
        });
    });

    app.get(
        "/presence/:userId",
        requireLogin,
        (req, res) => {

            try {

                const userId = Number(req.params.userId);

                if (
                    !Number.isSafeInteger(userId) ||
                    userId <= 0
                ) {

                    return res.status(400).json({
                        message: "مستخدم غير صالح"
                    });
                }

                const user = db.prepare(`
                    SELECT id, last_seen
                    FROM users
                    WHERE id = ?
                `).get(userId);

                if (!user) {

                    return res.status(404).json({
                        message: "المستخدم غير موجود"
                    });
                }

                res.set("Cache-Control", "no-store");

                res.json({
                    userId: user.id,
                    online: isOnline(user.id),
                    lastSeen: user.last_seen
                });

            } catch (error) {

                console.error("Presence Error:", error);

                res.status(500).json({
                    message: "تعذر تحميل حالة المستخدم"
                });
            }
        }
    );

    console.log("==============================");
    console.log("PRESENCE SYSTEM READY");
    console.log("Online Status: Enabled");
    console.log("Last Seen: Enabled");
    console.log("Multi-Window Support: Enabled");
    console.log("==============================");

};