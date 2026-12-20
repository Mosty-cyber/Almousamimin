const access = require("./adminAccess");
const db = require("./database");

module.exports = function (app, io, requireLogin) {

    // Creator authorization

    function requireCreator(req, res, next) {

        try {

            const creator = db.prepare(`
                SELECT id, role
                FROM users
                WHERE id = ?
            `).get(req.currentUser.id);

            if (
                !creator ||
                !access.isManager(creator)
            ) {

                return res.status(403).json({
                    success: false,
                    message: "ليس لديك صلاحية"
                });
            }

            next();

        } catch (error) {

            console.error(
                "Creator authorization error:",
                error
            );

            res.status(500).json({
                success: false,
                message: "تعذر التحقق من الصلاحيات"
            });
        }
    }

    // Check online status

    function isOnline(userId) {

        const room =
            io.sockets.adapter.rooms.get(
                "user-" + userId
            );

        return Boolean(room && room.size > 0);
    }

    // Get registered users

    app.get(
        "/creator/users",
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

                const conditions = `
                    WHERE (
                        @search = ''

                        OR instr(
                            lower(fullname),
                            lower(@search)
                        ) > 0

                        OR instr(
                            lower(username),
                            lower(@search)
                        ) > 0

                        OR CAST(id AS TEXT) = @search
                    )
                `;

                const count = db.prepare(`
                    SELECT COUNT(*) AS total
                    FROM users
                    ${conditions}
                `).get({
                    search
                });

                const users = db.prepare(`
                    SELECT
                        id,
                        fullname,
                        username,
                        role,
                        created_at,
                        last_seen

                    FROM users

                    ${conditions}

                    ORDER BY id ASC

                    LIMIT @limit
                    OFFSET @offset
                `).all({
                    search,
                    limit,
                    offset
                });

                const results = users.map(user => {

                    return {

                        id: user.id,

                        fullname: user.fullname,

                        username: user.username,

                        role: user.role,

                        createdAt: user.created_at,

                        lastSeen: user.last_seen,

                        online: isOnline(user.id),

                        isCreator:
                            user.id === 1 &&
                            user.role === "creator"
                    };
                });

                res.set(
                    "Cache-Control",
                    "no-store"
                );

                res.json({

                    success: true,

                    users: results,

                    pagination: {

                        page,

                        limit,

                        totalUsers: count.total,

                        totalPages: Math.max(
                            1,
                            Math.ceil(count.total / limit)
                        )
                    }
                });

            } catch (error) {

                console.error(
                    "Creator Users Error:",
                    error
                );

                res.status(500).json({
                    success: false,
                    message: "تعذر تحميل المستخدمين"
                });
            }
        }
    );

    console.log("================================");
    console.log("CREATOR USER MANAGEMENT READY");
    console.log("User Search: Ready");
    console.log("User List: Ready");
    console.log("Online Status: Ready");
    console.log("Pagination: Ready");
    console.log("Creator Authorization: Ready");
    console.log("================================");

};