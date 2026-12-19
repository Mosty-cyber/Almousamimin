const db = require("./database");

const {
    roles,
    canChangeRole,
    getAvailableRoles
} = require("./roles");

module.exports = function (app, io, requireLogin) {

    // Create administration logs

    db.exec(`
        CREATE TABLE IF NOT EXISTS creator_action_logs (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            actor_id INTEGER NOT NULL,

            target_id INTEGER NOT NULL,

            action TEXT NOT NULL,

            old_value TEXT,

            new_value TEXT,

            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Verify creator account

    function requireCreator(req, res, next) {

        try {

            const actor = db.prepare(`
                SELECT id, username, fullname, role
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
                    message: "هذه الصلاحية خاصة بمطور التطبيق"
                });
            }

            req.creatorAccount = actor;

            next();

        } catch (error) {

            console.error(
                "Creator permission error:",
                error
            );

            res.status(500).json({
                success: false,
                message: "تعذر التحقق من الصلاحيات"
            });
        }
    }

    // Get account information

    app.get(
        "/creator/user-actions/:id",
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
                        success: false,
                        message: "رقم المستخدم غير صالح"
                    });
                }

                const target = db.prepare(`
                    SELECT
                        id,
                        fullname,
                        username,
                        role,
                        created_at,
                        last_seen

                    FROM users
                    WHERE id = ?
                `).get(targetId);

                if (!target) {

                    return res.status(404).json({
                        success: false,
                        message: "المستخدم غير موجود"
                    });
                }

                const protectedAccount =
                    target.id === 1 ||
                    target.role === "creator";

                const availableRoles = protectedAccount
                    ? []
                    : getAvailableRoles(
                        req.creatorAccount,
                        target
                    ).map(key => ({

                        key,

                        name: roles[key].name,

                        level: roles[key].level,

                        color: roles[key].color,

                        icon: roles[key].icon
                    }));

                const room =
                    io.sockets.adapter.rooms.get(
                        "user-" + target.id
                    );

                const currentRole =
                    Object.hasOwn(roles, target.role)
                        ? roles[target.role]
                        : roles.member;

                res.set("Cache-Control", "no-store");

                res.json({

                    success: true,

                    user: {

                        id: target.id,

                        fullname: target.fullname,

                        username: target.username,

                        role: target.role,

                        roleInfo: currentRole,

                        createdAt: target.created_at,

                        lastSeen: target.last_seen,

                        online: Boolean(
                            room && room.size > 0
                        ),

                        protectedAccount
                    },

                    availableRoles
                });

            } catch (error) {

                console.error(
                    "Creator User Actions Error:",
                    error
                );

                res.status(500).json({
                    success: false,
                    message: "تعذر تحميل بيانات المستخدم"
                });
            }
        }
    );

    // Change user role

    app.post(
        "/creator/change-role",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const actorId = req.creatorAccount.id;

                const targetId = Number(
                    req.body.targetId
                );

                const newRole = req.body.newRole;

                if (
                    !Number.isSafeInteger(targetId) ||
                    targetId <= 0 ||
                    typeof newRole !== "string" ||
                    !Object.hasOwn(roles, newRole)
                ) {

                    return res.status(400).json({
                        success: false,
                        message: "بيانات الرتبة غير صحيحة"
                    });
                }

                // Protect creator account

                if (
                    targetId === 1 ||
                    targetId === actorId ||
                    newRole === "creator"
                ) {

                    return res.status(403).json({
                        success: false,
                        message: "رتبة المطور محمية"
                    });
                }

                // Update role and save log together

                const changeRole = db.transaction(() => {

                    const actor = db.prepare(`
                        SELECT id, role
                        FROM users
                        WHERE id = ?
                    `).get(actorId);

                    const target = db.prepare(`
                        SELECT id, fullname, username, role
                        FROM users
                        WHERE id = ?
                    `).get(targetId);

                    if (!target) {

                        return {
                            success: false,
                            status: 404,
                            message: "المستخدم غير موجود"
                        };
                    }

                    if (
                        !actor ||
                        actor.id !== 1 ||
                        actor.role !== "creator" ||
                        !canChangeRole(
                            actor,
                            target,
                            newRole
                        )
                    ) {

                        return {
                            success: false,
                            status: 403,
                            message: "لا تملك صلاحية تغيير هذه الرتبة"
                        };
                    }

                    if (target.role === newRole) {

                        return {
                            success: false,
                            status: 400,
                            message: "المستخدم يمتلك هذه الرتبة بالفعل"
                        };
                    }

                    const oldRole = target.role;

                    db.prepare(`
                        UPDATE users
                        SET role = ?
                        WHERE id = ?
                    `).run(newRole, targetId);

                    db.prepare(`
                        INSERT INTO creator_action_logs
                        (
                            actor_id,
                            target_id,
                            action,
                            old_value,
                            new_value
                        )

                        VALUES (?, ?, ?, ?, ?)
                    `).run(
                        actorId,
                        targetId,
                        "change_role",
                        oldRole,
                        newRole
                    );

                    return {

                        success: true,

                        targetId,

                        oldRole,

                        newRole,

                        roleInfo: roles[newRole]
                    };
                });

                const result = changeRole();

                if (!result.success) {

                    return res.status(
                        result.status
                    ).json(result);
                }

                // Notify connected clients

                io.emit("roles-updated");

                io.to("user-" + targetId).emit(
                    "account-role-changed",
                    {
                        role: newRole,
                        roleInfo: roles[newRole]
                    }
                );

                res.json({

                    success: true,

                    message: "تم تغيير الرتبة بنجاح",

                    targetId,

                    newRole,

                    roleInfo: roles[newRole]
                });

            } catch (error) {

                console.error(
                    "Change Role Error:",
                    error
                );

                res.status(500).json({
                    success: false,
                    message: "تعذر تغيير رتبة المستخدم"
                });
            }
        }
    );

    console.log("================================");
    console.log("CREATOR ACTIONS SYSTEM READY");
    console.log("Role Management: Ready");
    console.log("Creator Protection: Enabled");
    console.log("Administration Logs: Ready");
    console.log("Real-Time Updates: Ready");
    console.log("================================");

};