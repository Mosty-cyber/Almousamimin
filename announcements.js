const access = require("./adminAccess");
const db = require("./database");

module.exports = function (app, io, requireLogin) {

    db.exec(`
        CREATE TABLE IF NOT EXISTS announcements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            type TEXT NOT NULL,
            creator_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            expires_at INTEGER,
            active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS announcement_reads (
            announcement_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            read_at INTEGER NOT NULL,

            PRIMARY KEY (announcement_id, user_id),

            FOREIGN KEY (announcement_id)
            REFERENCES announcements(id)
            ON DELETE CASCADE,

            FOREIGN KEY (user_id)
            REFERENCES users(id)
            ON DELETE CASCADE
        );
    `);

    const durations = {
        "1h": 3600000,
        "6h": 21600000,
        "24h": 86400000,
        "7d": 604800000,
        "forever": null
    };

    const types = [
        "general",
        "warning",
        "important",
        "update",
        "creator"
    ];

    

// ANNOUNCEMENT PERMISSIONS V2

const announcementColumns = db.prepare(
    "PRAGMA table_info(announcements)"
).all();

if (!announcementColumns.some(
    column => column.name === "author_role"
)) {

    db.exec(
        "ALTER TABLE announcements ADD COLUMN author_role TEXT DEFAULT 'creator'"
    );
}

function getAnnouncementActor(id) {

    return db.prepare(
        "SELECT id, username, role FROM users WHERE id = ?"
    ).get(id);
}

function canPublishAnnouncement(user) {

    if (!user) return false;

    if (
        user.id === 1 &&
        user.role === "creator"
    ) {
        return true;
    }

    return ["owner", "superadmin"].includes(user.role);
}

function requireAnnouncementSender(req, res, next) {

    try {

        const actor = getAnnouncementActor(
            req.currentUser.id
        );

        if (!canPublishAnnouncement(actor)) {

            return res.status(403).json({
                success: false,
                message: "لا تملك صلاحية إرسال الإعلانات"
            });
        }

        if (
            req.body.type === "creator" &&
            !access.isManager(actor)
        ) {

            return res.status(403).json({
                success: false,
                message: "الإعلان الذهبي للإدارة العليا"
            });
        }

        const active = db.prepare(
            "SELECT creator_id, author_role FROM announcements WHERE active = 1 AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1"
        ).get(Date.now());

        const levels = {
            creator: 100,
            owner: 90,
            superadmin: 80
        };

        if (
            active &&
            !access.isManager(actor) &&
            active.creator_id !== actor.id &&
            (levels[active.author_role] || 100) >= levels[actor.role]
        ) {

            return res.status(403).json({
                success: false,
                message: "يوجد إعلان نشط من رتبة مساوية أو أعلى"
            });
        }

        req.announcementActor = actor;

        next();

    } catch (error) {

        console.error(error);

        res.status(500).json({
            success: false,
            message: "تعذر التحقق من صلاحية الإعلان"
        });
    }
}

app.get(
    "/announcements/permissions",
    requireLogin,
    (req, res) => {

        const actor = getAnnouncementActor(
            req.currentUser.id
        );

        res.set("Cache-Control", "no-store");

        res.json({
            success: true,
            canPublish: canPublishAnnouncement(actor),
            role: actor?.role || "member"
        });
    }
);


function requireCreator(req, res, next) {

        const user = db.prepare(`
            SELECT id, role
            FROM users
            WHERE id = ?
        `).get(req.currentUser.id);

        if (
            !user ||
            !access.isManager(user)
        ) {
            return res.status(403).json({
                success: false,
                message: "ليس لديك صلاحية"
            });
        }

        next();
    }

    // Publish announcement

    app.post(
        "/creator/announcement",
        requireLogin,
        requireAnnouncementSender,
        (req, res) => {

            try {

                const title =
                    typeof req.body.title === "string"
                        ? req.body.title.trim()
                        : "";

                const content =
                    typeof req.body.content === "string"
                        ? req.body.content.trim()
                        : "";

                const type = req.body.type;
                const duration = req.body.duration;

                if (
                    title.length < 2 ||
                    title.length > 100 ||
                    content.length < 3 ||
                    content.length > 2000 ||
                    !types.includes(type) ||
                    typeof duration !== "string" ||
                    !Object.hasOwn(durations, duration)
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "بيانات الإعلان غير صحيحة"
                    });
                }

                const now = Date.now();

                const expiresAt =
                    duration === "forever"
                        ? null
                        : now + durations[duration];

                const publish = db.transaction(() => {

                    db.prepare(`
                        UPDATE announcements
                        SET active = 0
                        WHERE active = 1
                    `).run();

                    return db.prepare(`
                        INSERT INTO announcements
                        (
                            title,
                            content,
                            type,
                            creator_id,
                            created_at,
                            expires_at,
                            active
                        )
                        VALUES (?, ?, ?, ?, ?, ?, 1)
                    `).run(
                        title,
                        content,
                        type,
                        req.currentUser.id,
                        now,
                        expiresAt
                    );
                });

                
    const publishWithRole = db.transaction(() => {

        const inserted = publish();

        db.prepare(
            "UPDATE announcements SET author_role = ? WHERE id = ?"
        ).run(
            req.announcementActor.role,
            inserted.lastInsertRowid
        );

        return inserted;
    });

    const result = publishWithRole();
    

                io.emit("announcements-updated");

                res.json({
                    success: true,
                    announcementId: result.lastInsertRowid,
                    message: "تم نشر الإعلان بنجاح"
                });

            } catch (error) {

                console.error(error);

                res.status(500).json({
                    success: false,
                    message: "تعذر نشر الإعلان"
                });
            }
        }
    );

    // Get current announcement

    app.get(
        "/announcements/current",
        requireLogin,
        (req, res) => {

            try {

                const announcement = db.prepare(`
                    SELECT a.*
                    FROM announcements a

                    WHERE a.active = 1

                    AND (
                        a.expires_at IS NULL
                        OR a.expires_at > ?
                    )

                    AND NOT EXISTS (
                        SELECT 1
                        FROM announcement_reads r
                        WHERE r.announcement_id = a.id
                        AND r.user_id = ?
                    )

                    ORDER BY a.id DESC
                    LIMIT 1
                `).get(
                    Date.now(),
                    req.currentUser.id
                );

                res.set("Cache-Control", "no-store");

                res.json({
                    success: true,
                    announcement: announcement || null,
                    serverTime: Date.now()
                });

            } catch (error) {

                console.error(error);

                res.status(500).json({
                    success: false,
                    message: "تعذر تحميل الإعلان"
                });
            }
        }
    );

    // Confirm reading

    app.post(
        "/announcements/read",
        requireLogin,
        (req, res) => {

            try {

                const id = Number(
                    req.body.announcementId
                );

                if (!Number.isSafeInteger(id) || id <= 0) {
                    return res.status(400).json({
                        success: false
                    });
                }

                db.prepare(`
                    INSERT OR IGNORE INTO announcement_reads
                    (announcement_id, user_id, read_at)

                    SELECT id, ?, ?
                    FROM announcements

                    WHERE id = ?
                    AND active = 1
                    AND (
                        expires_at IS NULL
                        OR expires_at > ?
                    )
                `).run(
                    req.currentUser.id,
                    Date.now(),
                    id,
                    Date.now()
                );

                io.to(
                    "user-" + req.currentUser.id
                ).emit("announcements-updated");

                res.json({
                    success: true
                });

            } catch (error) {

                console.error(error);

                res.status(500).json({
                    success: false,
                    message: "تعذر تأكيد القراءة"
                });
            }
        }
    );

    // Cancel announcement

    app.post(
        "/creator/announcement/cancel",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const id = Number(
                    req.body.announcementId
                );

                if (!Number.isSafeInteger(id) || id <= 0) {
                    return res.status(400).json({
                        success: false,
                        message: "رقم الإعلان غير صالح"
                    });
                }

                const result = db.prepare(`
                    UPDATE announcements
                    SET active = 0
                    WHERE id = ?
                    AND active = 1
                `).run(id);

                if (!result.changes) {
                    return res.status(404).json({
                        success: false,
                        message: "الإعلان غير نشط"
                    });
                }

                io.emit("announcements-updated");

                res.json({
                    success: true,
                    message: "تم إلغاء الإعلان"
                });

            } catch (error) {

                console.error(error);

                res.status(500).json({
                    success: false,
                    message: "تعذر إلغاء الإعلان"
                });
            }
        }
    );

    // Announcement history

    app.get(
        "/creator/announcements",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const announcements = db.prepare(`
                    SELECT
                        a.*,

                        (
                            SELECT COUNT(*)
                            FROM announcement_reads r
                            WHERE r.announcement_id = a.id
                        ) AS readCount

                    FROM announcements a

                    ORDER BY a.id DESC
                    LIMIT 50
                `).all();

                res.set("Cache-Control", "no-store");

                res.json({
                    success: true,
                    announcements,
                    serverTime: Date.now()
                });

            } catch (error) {

                console.error(error);

                res.status(500).json({
                    success: false,
                    message: "تعذر تحميل سجل الإعلانات"
                });
            }
        }
    );

    console.log("==============================");
    console.log("ANNOUNCEMENT SYSTEM READY");
    console.log("Public Announcements: Ready");
    console.log("Announcement History: Ready");
    console.log("Creator Permissions: Ready");
    console.log("==============================");

};