const db = require("./database");

// Create global ban tables

db.exec(`
    CREATE TABLE IF NOT EXISTS global_bans (

        user_id INTEGER PRIMARY KEY,

        banned_by INTEGER NOT NULL,

        reason TEXT NOT NULL,

        banned_at INTEGER NOT NULL,

        expires_at INTEGER,

        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS account_sessions_version (

        user_id INTEGER PRIMARY KEY,

        version INTEGER NOT NULL DEFAULT 0,

        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS global_ban_logs (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        actor_id INTEGER NOT NULL,

        target_id INTEGER NOT NULL,

        action TEXT NOT NULL,

        reason TEXT,

        expires_at INTEGER,

        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
`);

// Available ban durations

const durations = {

    "1h": 60 * 60 * 1000,

    "24h": 24 * 60 * 60 * 1000,

    "7d": 7 * 24 * 60 * 60 * 1000,

    "forever": null
};

// Get account session version

function getSessionVersion(userId) {

    const result = db.prepare(`
        SELECT version
        FROM account_sessions_version
        WHERE user_id = ?
    `).get(userId);

    return result ? result.version : 0;
}

// Invalidate old sessions

function invalidateSessions(userId) {

    db.prepare(`
        INSERT INTO account_sessions_version
        (user_id, version)

        VALUES (?, 1)

        ON CONFLICT(user_id)

        DO UPDATE SET
        version = version + 1
    `).run(userId);
}

// Get active ban

function getActiveBan(userId) {

    if (Number(userId) === 1) {
        return null;
    }

    const ban = db.prepare(`
        SELECT user_id, reason, banned_at, expires_at

        FROM global_bans

        WHERE user_id = ?

        AND (
            expires_at IS NULL
            OR expires_at > ?
        )
    `).get(userId, Date.now());

    if (!ban) return null;

    return {

        userId: ban.user_id,

        reason: ban.reason,

        bannedAt: ban.banned_at,

        expiresAt: ban.expires_at,

        permanent: ban.expires_at === null,

        serverTime: Date.now()
    };
}

// Check account access

function checkSession(sessionUser) {

    if (!sessionUser) {
        return "unauthorized";
    }

    const userId = Number(sessionUser.id);

    if (!Number.isSafeInteger(userId) || userId <= 0) {
        return "unauthorized";
    }

    if (getActiveBan(userId)) {
        return "banned";
    }

    const savedVersion = getSessionVersion(userId);

    const sessionVersion =
        Number(sessionUser.sessionVersion ?? 0);

    if (sessionVersion !== savedVersion) {
        return "expired";
    }

    return "allowed";
}

// Creator administration routes

function registerRoutes(app, io, requireLogin) {

    function requireCreator(req, res, next) {

        try {

            const actor = db.prepare(`
                SELECT id, role
                FROM users
                WHERE id = ?
            `).get(req.currentUser.id);

            if (
                !actor ||
                actor.id !== 1 ||
                actor.role !== "creator"
            ) {

                return res.status(403).json({

                    success: false,

                    message: "هذه الصلاحية خاصة بالمطور"
                });
            }

            next();

        } catch (error) {

            console.error("Creator Check Error:", error);

            res.status(500).json({

                success: false,

                message: "تعذر التحقق من الصلاحيات"
            });
        }
    }

    // Get current ban status

    app.get(
        "/creator/ban-status/:id",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const targetId = Number(req.params.id);

                if (
                    !Number.isSafeInteger(targetId) ||
                    targetId <= 0
                ) {

                    return res.status(400).json({
                        message: "رقم الحساب غير صالح"
                    });
                }

                const ban = getActiveBan(targetId);

                res.set("Cache-Control", "no-store");

                res.json({

                    success: true,

                    banned: Boolean(ban),

                    ban
                });

            } catch (error) {

                console.error("Ban Status Error:", error);

                res.status(500).json({
                    message: "تعذر تحميل حالة الحظر"
                });
            }
        }
    );

    // Ban, unban or force logout

    app.post(
        "/creator/account-action",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const actorId = req.currentUser.id;

                const targetId = Number(
                    req.body.targetId
                );

                const action = req.body.action;

                const duration = req.body.duration;

                const reason =
                    typeof req.body.reason === "string"
                        ? req.body.reason.trim()
                        : "";

                if (
                    !Number.isSafeInteger(targetId) ||
                    targetId <= 0 ||
                    !["ban", "unban", "logout"].includes(action)
                ) {

                    return res.status(400).json({

                        success: false,

                        message: "بيانات غير صحيحة"
                    });
                }

                const target = db.prepare(`
                    SELECT id, role, username
                    FROM users
                    WHERE id = ?
                `).get(targetId);

                if (!target) {

                    return res.status(404).json({

                        success: false,

                        message: "المستخدم غير موجود"
                    });
                }

                // Protect creator

                if (
                    target.id === 1 ||
                    target.role === "creator" ||
                    target.id === actorId
                ) {

                    return res.status(403).json({

                        success: false,

                        message: "حساب المطور محمي"
                    });
                }

                let expiresAt = null;

                if (action === "ban") {

                    if (
                        typeof duration !== "string" ||
                        !Object.hasOwn(durations, duration)
                    ) {

                        return res.status(400).json({
                            message: "مدة الحظر غير صحيحة"
                        });
                    }

                    if (
                        reason.length < 3 ||
                        reason.length > 300
                    ) {

                        return res.status(400).json({

                            message:
                                "سبب الحظر يجب أن يتراوح بين 3 و300 حرف"
                        });
                    }

                    expiresAt = duration === "forever"
                        ? null
                        : Date.now() + durations[duration];
                }

                // Save action and log together

                const executeAction = db.transaction(() => {

                    if (action === "ban") {

                        db.prepare(`
                            INSERT INTO global_bans
                            (
                                user_id,
                                banned_by,
                                reason,
                                banned_at,
                                expires_at
                            )

                            VALUES (?, ?, ?, ?, ?)

                            ON CONFLICT(user_id)

                            DO UPDATE SET

                                banned_by = excluded.banned_by,
                                reason = excluded.reason,
                                banned_at = excluded.banned_at,
                                expires_at = excluded.expires_at
                        `).run(
                            targetId,
                            actorId,
                            reason,
                            Date.now(),
                            expiresAt
                        );

                        invalidateSessions(targetId);
                    }

                    if (action === "unban") {

                        db.prepare(`
                            DELETE FROM global_bans
                            WHERE user_id = ?
                        `).run(targetId);
                    }

                    if (action === "logout") {

                        invalidateSessions(targetId);
                    }

                    db.prepare(`
                        INSERT INTO global_ban_logs
                        (
                            actor_id,
                            target_id,
                            action,
                            reason,
                            expires_at
                        )

                        VALUES (?, ?, ?, ?, ?)
                    `).run(
                        actorId,
                        targetId,
                        action,
                        action === "ban" ? reason : null,
                        expiresAt
                    );
                });

                executeAction();

                // Disconnect active sessions

                if (
                    action === "ban" ||
                    action === "logout"
                ) {

                    const room = "user-" + targetId;

                    io.to(room).emit(
                        "account-access-changed",
                        {
                            action,
                            ban: getActiveBan(targetId)
                        }
                    );

                    io.in(room).disconnectSockets(true);
                }

                const messages = {

                    ban: "تم حظر المستخدم بنجاح",

                    unban: "تم إلغاء الحظر بنجاح",

                    logout: "تم تسجيل الخروج الإجباري بنجاح"
                };

                res.json({

                    success: true,

                    message: messages[action],

                    ban: getActiveBan(targetId)
                });

            } catch (error) {

                console.error(
                    "Global Account Action Error:",
                    error
                );

                res.status(500).json({

                    success: false,

                    message: "تعذر تنفيذ العملية"
                });
            }
        }
    );

    console.log("================================");
    console.log("GLOBAL BAN SYSTEM READY");
    console.log("Temporary Ban: Ready");
    console.log("Permanent Ban: Ready");
    console.log("Force Logout: Ready");
    console.log("Creator Protection: Ready");
    console.log("Administration Logs: Ready");
    console.log("================================");
}

module.exports = {

    registerRoutes,

    getActiveBan,

    getSessionVersion,

    checkSession
};