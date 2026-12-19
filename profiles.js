const db = require("./database");
const multer = require("multer");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const { roles } = require("./roles");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Avatar Directory
    // ==============================

    const avatarFolder = path.join(
        __dirname,
        "uploads",
        "avatars"
    );

    fs.mkdirSync(avatarFolder, {
        recursive: true
    });

    // ==============================
    // Upload Configuration
    // ==============================

    const upload = multer({

        storage: multer.memoryStorage(),

        limits: {

            fileSize: 5 * 1024 * 1024,

            files: 1

        }

    });

    // ==============================
    // Get Profile
    // ==============================

    function getProfile(userId) {

        const user = db.prepare(`

            SELECT
                id,
                fullname,
                username,
                role,
                avatar,
                bio,
                created_at,
                updated_at

            FROM users

            WHERE id = ?

        `).get(userId);

        if (!user) return null;

        return {

            id: user.id,

            fullname: user.fullname,

            username: user.username,

            role: user.role,

            roleInfo: roles[user.role],

            avatar: user.avatar
                ? "/avatar/" + user.id + "?v=" + user.avatar
                : null,

            bio: user.bio || "",

            created_at: user.created_at,

            updated_at: user.updated_at

        };

    }

    // ==============================
    // Remove Old Avatar
    // ==============================

    function removeAvatar(filename) {

        if (!filename) return;

        if (!/^[a-f0-9-]+\.webp$/.test(filename)) {

            return;

        }

        const filePath = path.join(
            avatarFolder,
            filename
        );

        fs.unlink(filePath, error => {

            if (error && error.code !== "ENOENT") {

                console.error(error);

            }

        });

    }

    // ==============================
    // My Profile
    // ==============================

    app.get("/my-profile", requireLogin, (req, res) => {

        const user = getProfile(req.currentUser.id);

        res.json(user);

    });

    // ==============================
    // Other User Profile
    // ==============================

    app.get("/profile/:id", requireLogin, (req, res) => {

        const userId = Number(req.params.id);

        if (!Number.isSafeInteger(userId) ||
            userId < 1) {

            return res.status(400).json({
                message: "رقم المستخدم غير صالح"
            });

        }

        const user = getProfile(userId);

        if (!user) {

            return res.status(404).json({
                message: "المستخدم غير موجود"
            });

        }

        res.json(user);

    });

    // ==============================
    // Display Avatar
    // ==============================

    app.get("/avatar/:id", requireLogin, (req, res) => {

        const userId = Number(req.params.id);

        if (!Number.isSafeInteger(userId) ||
            userId < 1) {

            return res.sendStatus(400);

        }

        const user = db.prepare(`

            SELECT avatar FROM users
            WHERE id = ?

        `).get(userId);

        if (!user || !user.avatar) {

            return res.sendStatus(404);

        }

        if (!/^[a-f0-9-]+\.webp$/.test(user.avatar)) {

            return res.sendStatus(404);

        }

        const filePath = path.join(
            avatarFolder,
            user.avatar
        );

        if (!fs.existsSync(filePath)) {

            return res.sendStatus(404);

        }

        res.setHeader("Cache-Control", "private, no-cache");

        res.setHeader("X-Content-Type-Options", "nosniff");

        res.sendFile(filePath);

    });

    // ==============================
    // Update Profile
    // ==============================

    app.post("/update-profile", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const fullname =
                String(req.body.fullname || "").trim();

            const username =
                String(req.body.username || "")
                .trim().toLowerCase();

            const bio =
                String(req.body.bio || "").trim();

            if (fullname.length < 2 ||
                fullname.length > 100) {

                return res.status(400).json({

                    message:
                        "الاسم يجب أن يكون بين حرفين و100 حرف"

                });

            }

            if (!/^[\p{L}\p{N}_]{3,30}$/u.test(username)) {

                return res.status(400).json({

                    message: "اسم المستخدم غير صالح"

                });

            }

            if (bio.length > 200) {

                return res.status(400).json({

                    message: "النبذة يجب ألا تتجاوز 200 حرف"

                });

            }

            const existing = db.prepare(`

                SELECT id FROM users

                WHERE username = ?
                AND id != ?

            `).get(username, userId);

            if (existing) {

                return res.status(409).json({

                    message: "اسم المستخدم مستخدم مسبقاً"

                });

            }

            db.prepare(`

                UPDATE users

                SET fullname = ?,
                    username = ?,
                    bio = ?,
                    updated_at = CURRENT_TIMESTAMP

                WHERE id = ?

            `).run(

                fullname,
                username,
                bio,
                userId

            );

            io.emit("profile-updated", {
                userId
            });

            res.json({

                success: true,

                message: "تم تحديث الملف الشخصي بنجاح",

                user: getProfile(userId)

            });

        } catch (error) {

            console.error(error);

            res.status(500).json({

                message: "تعذر تحديث الملف الشخصي"

            });

        }

    });

    // ==============================
    // Upload Avatar
    // ==============================

    app.post("/upload-avatar", requireLogin, (req, res) => {

        upload.single("avatar")(req, res, async error => {

            if (error) {

                return res.status(400).json({

                    message:
                        "تعذر رفع الصورة. الحد الأقصى 5MB"

                });

            }

            if (!req.file) {

                return res.status(400).json({

                    message: "اختر صورة أولاً"

                });

            }

            let newFilename;

            try {

                const userId = req.currentUser.id;

                const image = sharp(req.file.buffer, {

                    limitInputPixels: 25000000

                });

                const metadata = await image.metadata();

                if (!["jpeg", "png", "webp"]
                    .includes(metadata.format)) {

                    return res.status(400).json({

                        message: "اختر صورة JPG أو PNG أو WEBP"

                    });

                }

                const processed = await image

                    .rotate()

                    .resize(512, 512, {
                        fit: "cover"
                    })

                    .webp({
                        quality: 88
                    })

                    .toBuffer();

                newFilename =
                    crypto.randomUUID() + ".webp";

                const destination = path.join(
                    avatarFolder,
                    newFilename
                );

                await fs.promises.writeFile(
                    destination,
                    processed,
                    { flag: "wx" }
                );

                const oldUser = db.prepare(`

                    SELECT avatar FROM users
                    WHERE id = ?

                `).get(userId);

                db.prepare(`

                    UPDATE users

                    SET avatar = ?,
                        updated_at = CURRENT_TIMESTAMP

                    WHERE id = ?

                `).run(newFilename, userId);

                newFilename = null;

                removeAvatar(oldUser.avatar);

                io.emit("profile-updated", {
                    userId
                });

                res.json({

                    success: true,

                    message: "تم رفع الصورة بنجاح",

                    user: getProfile(userId)

                });

            } catch (error) {

                if (newFilename) {

                    removeAvatar(newFilename);

                }

                console.error(error);

                res.status(400).json({

                    message:
                        "تعذر معالجة الصورة، جرّب صورة أخرى"

                });

            }

        });

    });

    // ==============================
    // Delete Avatar
    // ==============================

    app.post("/delete-avatar", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const user = db.prepare(`

                SELECT avatar FROM users

                WHERE id = ?

            `).get(userId);

            db.prepare(`

                UPDATE users

                SET avatar = NULL,
                    updated_at = CURRENT_TIMESTAMP

                WHERE id = ?

            `).run(userId);

            removeAvatar(user.avatar);

            io.emit("profile-updated", {
                userId
            });

            res.json({

                success: true,

                message: "تم حذف الصورة الشخصية"

            });

        } catch (error) {

            console.error(error);

            res.status(500).json({

                message: "تعذر حذف الصورة"

            });

        }

    });

    console.log("================================");
    console.log("PROFILE SYSTEM ENABLED");
    console.log("Avatar Upload: Ready");
    console.log("Profile Editor: Ready");
    console.log("Biography: Ready");
    console.log("================================");

};