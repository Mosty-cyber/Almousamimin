const access = require("./adminAccess");
const db = require("./database");

// ==============================
// Maintenance Database
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS maintenance_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 0,
        message TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

db.prepare(`
    INSERT OR IGNORE INTO maintenance_settings
    (id, enabled, message)
    VALUES (1, 0, ?)
`).run(
    "نعمل حالياً على تحسين التطبيق، سنعود قريباً."
);

// ==============================
// Get Maintenance Status
// ==============================

function getStatus() {

    const settings = db.prepare(`
        SELECT enabled, message, updated_at
        FROM maintenance_settings
        WHERE id = 1
    `).get();

    return {
        enabled: settings.enabled === 1,
        message: settings.message,
        updatedAt: settings.updated_at
    };
}

// ==============================
// Creator Verification
// ==============================

function isCreator(userId) {

    if (!userId) return false;

    const user = db.prepare(`
        SELECT id, role
        FROM users
        WHERE id = ?
    `).get(userId);

    return Boolean(
        user &&
        access.isManager(user)
    );
}

// ==============================
// Maintenance Protection
// ==============================

function protect(req, res, next) {

    const allowedRoutes = [
        "/login",
        "/logout",
        "/maintenance-status",
        "/account-access-status"
    ];

    if (allowedRoutes.includes(req.path)) {
        return next();
    }

    const status = getStatus();

    if (!status.enabled) {
        return next();
    }

    const userId = req.session?.user?.id;

    if (isCreator(userId)) {
        return next();
    }

    return res.status(503).json({
        success: false,
        maintenance: true,
        message: status.message
    });
}

// ==============================
// Socket Protection
// ==============================

function protectSocket(socket, next) {

    const status = getStatus();

    const userId =
        socket.request.session?.user?.id;

    if (
        status.enabled &&
        !isCreator(userId)
    ) {

        return next(
            new Error("MAINTENANCE_MODE")
        );
    }

    next();
}

// ==============================
// Register Routes
// ==============================

function registerRoutes(app, io, requireLogin) {

    // Public maintenance status

    app.get("/maintenance-status", (req, res) => {

        const status = getStatus();

        res.set("Cache-Control", "no-store");

        res.json({
            success: true,
            ...status,
            creator: isCreator(
                req.session?.user?.id
            )
        });
    });

    // Creator settings

    app.get(
        "/creator/maintenance",
        requireLogin,
        (req, res) => {

            if (!isCreator(req.currentUser.id)) {

                return res.status(403).json({
                    success: false,
                    message: "ليس لديك صلاحية"
                });
            }

            res.json({
                success: true,
                ...getStatus()
            });
        }
    );

    // Enable or disable maintenance

    app.post(
        "/creator/maintenance",
        requireLogin,
        (req, res) => {

            try {

                if (!isCreator(req.currentUser.id)) {

                    return res.status(403).json({
                        success: false,
                        message: "هذه الخاصية خاصة بالمبرمج"
                    });
                }

                const { enabled, message } =
                    req.body || {};

                if (typeof enabled !== "boolean") {

                    return res.status(400).json({
                        success: false,
                        message: "حالة الصيانة غير صحيحة"
                    });
                }

                if (
                    typeof message !== "string" ||
                    !message.trim() ||
                    message.trim().length > 500
                ) {

                    return res.status(400).json({
                        success: false,
                        message: "يجب كتابة رسالة من 1 إلى 500 حرف"
                    });
                }

                db.prepare(`
                    UPDATE maintenance_settings
                    SET enabled = ?,
                        message = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = 1
                `).run(
                    enabled ? 1 : 0,
                    message.trim()
                );

                const status = getStatus();

                io.emit(
                    "maintenance-updated",
                    status
                );

                if (enabled) {

                    for (
                        const socket of
                        io.of("/").sockets.values()
                    ) {

                        if (
                            !isCreator(socket.data.userId)
                        ) {
                            socket.disconnect(true);
                        }
                    }
                }

                console.log(
                    enabled
                        ? "MAINTENANCE ENABLED"
                        : "MAINTENANCE DISABLED"
                );

                res.json({
                    success: true,
                    status,
                    message: enabled
                        ? "تم تفعيل وضع الصيانة"
                        : "تم إيقاف وضع الصيانة"
                });

            } catch (error) {

                console.error(
                    "Maintenance Error:",
                    error
                );

                res.status(500).json({
                    success: false,
                    message: "تعذر تحديث وضع الصيانة"
                });
            }
        }
    );

    console.log("==============================");
    console.log("MAINTENANCE SYSTEM READY");
    console.log("Creator Access: Enabled");
    console.log("Maintenance:", getStatus().enabled);
    console.log("==============================");
}

module.exports = {
    getStatus,
    isCreator,
    protect,
    protectSocket,
    registerRoutes
};