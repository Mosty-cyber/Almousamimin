const access = require("./adminAccess");
const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Verify creator permissions

    function requireCreator(req, res, next) {

        try {

            const actor = db.prepare(`
                SELECT id, role
                FROM users
                WHERE id = ?
            `).get(req.currentUser.id);

            if (
                !actor ||
                !access.isManager(actor)
            ) {

                return res.status(403).json({

                    success: false,

                    message:
                        "سجل العمليات خاص بالمطور فقط"
                });
            }

            next();

        } catch (error) {

            console.error(
                "Logs Permission Error:",
                error
            );

            res.status(500).json({

                success: false,

                message: "تعذر التحقق من الصلاحيات"
            });
        }
    }

    // Combine administration records

    const logsQuery = `

        SELECT

            'role-' || l.id AS log_id,

            l.actor_id,

            l.target_id,

            l.action,

            l.old_value,

            l.new_value,

            NULL AS reason,

            NULL AS expires_at,

            NULL AS announcement_title,

            CAST(
                strftime('%s', l.created_at)
                AS INTEGER
            ) * 1000 AS event_time

        FROM creator_action_logs l

        UNION ALL

        SELECT

            'ban-' || b.id AS log_id,

            b.actor_id,

            b.target_id,

            b.action,

            NULL AS old_value,

            NULL AS new_value,

            b.reason,

            b.expires_at,

            NULL AS announcement_title,

            CAST(
                strftime('%s', b.created_at)
                AS INTEGER
            ) * 1000 AS event_time

        FROM global_ban_logs b

        UNION ALL

        SELECT

            'announcement-' || a.id AS log_id,

            a.creator_id AS actor_id,

            NULL AS target_id,

            'announcement' AS action,

            NULL AS old_value,

            NULL AS new_value,

            NULL AS reason,

            a.expires_at,

            a.title AS announcement_title,

            a.created_at AS event_time

        FROM announcements a
    `;

    // Get administration logs

    app.get(
        "/creator/logs",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const search = String(
                    req.query.search || ""
                )
                    .trim()
                    .replace(/^@/, "")
                    .slice(0, 100);

                const allowedActions = [

                    "all",

                    "change_role",

                    "ban",

                    "unban",

                    "logout",

                    "announcement"
                ];

                const requestedAction =
                    String(req.query.action || "all");

                const action =
                    allowedActions.includes(
                        requestedAction
                    )
                        ? requestedAction
                        : "all";

                const requestedPage =
                    Number(req.query.page);

                const page =
                    Number.isSafeInteger(requestedPage)
                        ? Math.min(
                            Math.max(requestedPage, 1),
                            1000000
                        )
                        : 1;

                const limit = 20;

                const offset = (page - 1) * limit;

                const combinedQuery = `

                    FROM (${logsQuery}) logs

                    LEFT JOIN users actor
                    ON actor.id = logs.actor_id

                    LEFT JOIN users target
                    ON target.id = logs.target_id

                    WHERE (

                        @action = 'all'

                        OR logs.action = @action
                    )

                    AND (

                        @search = ''

                        OR instr(
                            lower(COALESCE(actor.username, '')),
                            lower(@search)
                        ) > 0

                        OR instr(
                            lower(COALESCE(actor.fullname, '')),
                            lower(@search)
                        ) > 0

                        OR instr(
                            lower(COALESCE(target.username, '')),
                            lower(@search)
                        ) > 0

                        OR instr(
                            lower(COALESCE(target.fullname, '')),
                            lower(@search)
                        ) > 0

                        OR instr(
                            lower(COALESCE(
                                logs.announcement_title,
                                ''
                            )),
                            lower(@search)
                        ) > 0

                        OR CAST(
                            logs.target_id AS TEXT
                        ) = @search

                        OR CAST(
                            logs.actor_id AS TEXT
                        ) = @search
                    )
                `;

                const count = db.prepare(`

                    SELECT COUNT(*) AS total

                    ${combinedQuery}

                `).get({
                    action,
                    search
                });

                const logs = db.prepare(`

                    SELECT

                        logs.*,

                        actor.fullname AS actor_name,

                        actor.username AS actor_username,

                        target.fullname AS target_name,

                        target.username AS target_username

                    ${combinedQuery}

                    ORDER BY
                        logs.event_time DESC,
                        logs.log_id DESC

                    LIMIT @limit OFFSET @offset

                `).all({

                    action,

                    search,

                    limit,

                    offset
                });

                res.set("Cache-Control", "no-store");

                res.json({

                    success: true,

                    logs,

                    pagination: {

                        page,

                        limit,

                        total: count.total,

                        totalPages: Math.max(
                            1,
                            Math.ceil(count.total / limit)
                        )
                    }
                });

            } catch (error) {

                console.error(
                    "Creator Logs Error:",
                    error
                );

                res.status(500).json({

                    success: false,

                    message:
                        "تعذر تحميل سجل العمليات الإدارية"
                });
            }
        }
    );

    // Statistics

    app.get(
        "/creator/logs-statistics",
        requireLogin,
        requireCreator,
        (req, res) => {

            try {

                const statistics = db.prepare(`

                    SELECT

                        action,

                        COUNT(*) AS total

                    FROM (${logsQuery})

                    GROUP BY action

                `).all();

                const total = statistics.reduce(
                    (sum, item) => sum + item.total,
                    0
                );

                res.set("Cache-Control", "no-store");

                res.json({

                    success: true,

                    total,

                    statistics
                });

            } catch (error) {

                console.error(
                    "Logs Statistics Error:",
                    error
                );

                res.status(500).json({

                    success: false,

                    message:
                        "تعذر تحميل إحصائيات العمليات"
                });
            }
        }
    );

    console.log("================================");
    console.log("CREATOR LOGS SYSTEM READY");
    console.log("Role History: Ready");
    console.log("Ban History: Ready");
    console.log("Announcement History: Ready");
    console.log("Search and Filters: Ready");
    console.log("================================");

};