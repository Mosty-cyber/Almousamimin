const access = require("./adminAccess");
const db = require("./database");
const crypto = require("crypto");
const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Create Group
    // ==============================

    app.post("/create-group", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const name =
                String(req.body.name || "").trim();

            const description =
                String(req.body.description || "").trim();

            if (name.length < 2 || name.length > 50) {

                return res.status(400).json({
                    message: "اسم المجموعة يجب أن يكون بين حرفين و50 حرفاً"
                });

            }

            if (description.length > 500) {

                return res.status(400).json({
                    message: "الوصف طويل جداً"
                });

            }

            const inviteCode = crypto
                .randomBytes(12)
                .toString("hex");

            const createGroup = db.transaction(() => {

                const result = db.prepare(`

                    INSERT INTO groups
                    (name, description, owner_id, invite_code)

                    VALUES (?, ?, ?, ?)

                `).run(

                    name,
                    description,
                    userId,
                    inviteCode

                );

                const groupId = result.lastInsertRowid;

                // Add Owner

                db.prepare(`

                    INSERT INTO group_members
                    (group_id, user_id, role)

                    VALUES (?, ?, 'owner')

                `).run(groupId, userId);

                // Save Activity

                db.prepare(`

                    INSERT INTO group_logs
                    (group_id, admin_id, action, details)

                    VALUES (?, ?, ?, ?)

                `).run(

                    groupId,
                    userId,
                    "create_group",
                    name

                );

                return groupId;

            });

            const groupId = createGroup();

            io.to("user-" + userId)
                .emit("groups-updated");

            res.status(201).json({

                success: true,

                message: "تم إنشاء المجموعة بنجاح",

                groupId: groupId,

                inviteCode: inviteCode

            });

        } catch (error) {

            console.error(error);

            res.status(500).json({
                message: "حدث خطأ أثناء إنشاء المجموعة"
            });

        }

    });

    // ==============================
    // Get My Groups
    // ==============================

    app.get("/my-groups", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const groups = db.prepare(`

                SELECT
                    g.id,
                    g.name,
                    g.description,
                    g.image,
                    g.owner_id,
                    g.created_at,
                    gm.role,

                    (
                        SELECT COUNT(*)
                        FROM group_members
                        WHERE group_id = g.id
                    ) AS members_count

                FROM groups g

                JOIN group_members gm
                ON gm.group_id = g.id

                WHERE gm.user_id = ?

                ORDER BY g.id DESC

            `).all(userId);

            res.json(groups.map(group => ({

                ...group,

                roleInfo: roles[group.role]

            })));

        } catch (error) {

            console.error(error);

            res.status(500).json({
                message: "تعذر تحميل المجموعات"
            });

        }

    });

    // ==============================
    // Join Group
    // ==============================

    app.post("/join-group", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const inviteCode =
                String(req.body.inviteCode || "")
                .trim()
                .toLowerCase();

            if (!inviteCode) {

                return res.status(400).json({
                    message: "أدخل رمز الدعوة"
                });

            }

            const group = db.prepare(`

                SELECT id, name

                FROM groups

                WHERE invite_code = ?

            `).get(inviteCode);

            if (!group) {

                return res.status(404).json({
                    message: "رمز الدعوة غير صحيح"
                });

            }

            // Check Ban

            const banned = db.prepare(`

                SELECT 1 AS found FROM group_bans

                WHERE group_id = ?
                AND user_id = ?

            `).get(group.id, userId);

            if (banned) {

                return res.status(403).json({
                    message: "أنت محظور من هذه المجموعة"
                });

            }

            // Check Membership

            const existingMember = db.prepare(`

                SELECT 1 AS found FROM group_members

                WHERE group_id = ?
                AND user_id = ?

            `).get(group.id, userId);

            if (existingMember) {

                return res.status(409).json({
                    message: "أنت عضو بالفعل في هذه المجموعة"
                });

            }

            // Add Member

            const joinGroup = db.transaction(() => {

                db.prepare(`

                    INSERT INTO group_members
                    (group_id, user_id, role)

                    VALUES (?, ?, 'member')

                `).run(group.id, userId);

                db.prepare(`

                    INSERT INTO group_logs
                    (group_id, admin_id, target_id, action)

                    VALUES (?, ?, ?, ?)

                `).run(

                    group.id,
                    userId,
                    userId,
                    "join_group"

                );

            });

            joinGroup();

            const members = db.prepare(`

                SELECT user_id

                FROM group_members

                WHERE group_id = ?

            `).all(group.id);

            members.forEach(member => {

                io.to("user-" + member.user_id)
                    .emit("groups-updated");

            });

            res.json({

                success: true,

                message: "تم الانضمام إلى المجموعة بنجاح",

                groupId: group.id,

                groupName: group.name

            });

        } catch (error) {

            console.error(error);

            res.status(500).json({
                message: "تعذر الانضمام إلى المجموعة"
            });

        }

    });

    // ==============================
    // Group Information
    // ==============================

    app.get("/groups/:id", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const groupId = Number(req.params.id);

            if (!Number.isSafeInteger(groupId) ||
                groupId < 1) {

                return res.status(400).json({
                    message: "رقم المجموعة غير صالح"
                });

            }

            const membership = db.prepare(`

                SELECT role, muted, muted_until

                FROM group_members

                WHERE group_id = ?
                AND user_id = ?

            `).get(groupId, userId);

            if (!membership) {

                return res.status(403).json({
                    message: "أنت لست عضواً في المجموعة"
                });

            }

            const group = db.prepare(`

                SELECT id, name, description,
                owner_id, image, created_at, invite_code

                FROM groups

                WHERE id = ?

            `).get(groupId);

            if (!group) {

                return res.status(404).json({
                    message: "المجموعة غير موجودة"
                });

            }

            const members = db.prepare(`

                SELECT
                    u.id,
                    u.fullname,
                    u.username,
                    u.role AS global_role,
                    gm.role,
                    gm.muted,
                    gm.joined_at

                FROM group_members gm

                JOIN users u
                ON u.id = gm.user_id

                WHERE gm.group_id = ?

                ORDER BY gm.joined_at ASC

            `).all(groupId);

            // Invite code for group administrators

            if (roles[membership.role].level < 70 &&
                !access.isManager(req.currentUser)) {

                delete group.invite_code;

            }

            res.json({

                group: group,

                myRole: membership.role,
                canChangeImage: require("./groupAvatars").allowed(req.currentUser, membership),

                membersCount: members.length,

                members: members.map(member => ({

                    ...member,

                    roleInfo:
                        member.global_role === "creator"
                            ? roles.creator
                            : roles[member.role]

                }))

            });

        } catch (error) {

            console.error(error);

            res.status(500).json({
                message: "تعذر تحميل معلومات المجموعة"
            });

        }

    });

    console.log("Group System Enabled");

};