const { canUsePremiumSticker } = require("./premiumStickers");
const access = require("./adminAccess");
const db = require("./database");
const multer = require("multer");
const sharp = require("sharp");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

module.exports = function (app, io, requireLogin) {
    if (!db.prepare("PRAGMA table_info(sticker_packs)").all().some(c => c.name === "required_plan")) {
        db.exec("ALTER TABLE sticker_packs ADD COLUMN required_plan TEXT NOT NULL DEFAULT 'free' CHECK(required_plan IN ('free','vip','premium'))");
    }


    // ==============================
    // Stickers Folder
    // ==============================

    const folder = path.join(
        __dirname,
        "uploads",
        "stickers"
    );

    fs.mkdirSync(folder, {
        recursive: true
    });

    // ==============================
    // Upload Settings
    // ==============================

    const upload = multer({

        storage: multer.memoryStorage(),

        limits: {

            fileSize: 5 * 1024 * 1024,

            files: 1,

            fields: 5

        }

    });

    // ==============================
    // Check Pack Access
    // ==============================

    function canAccessPack(packId, userId) {
        const pack = db.prepare(
            "SELECT required_plan FROM sticker_packs WHERE id = ?"
        ).get(packId);

        if (!pack || !canUsePremiumSticker(
            userId, pack.required_plan
        )) {
            return false;
        }


        return db.prepare(`

            SELECT p.id

            FROM sticker_packs p

            WHERE p.id = ?

            AND (

                p.owner_id = ?

                OR p.is_public = 1

                OR p.is_official = 1

                OR EXISTS (

                    SELECT 1

                    FROM user_sticker_packs usp

                    WHERE usp.pack_id = p.id

                    AND usp.user_id = ?

                )

            )

        `).get(packId, userId, userId);

    }

    // ==============================
    // Create Sticker Pack
    // ==============================

    app.post(
        "/create-sticker-pack",
        requireLogin,
        (req, res) => {

            try {

                const user = req.currentUser;

                const name =
                    String(req.body.name || "").trim();

                const description =
                    String(req.body.description || "").trim();

                const isOfficial =
                    req.body.isOfficial === true;

                const isPublic =
                    req.body.isPublic === true;

                if (name.length < 2 ||
                    name.length > 50) {

                    return res.status(400).json({

                        message:
                            "اسم الحزمة يجب أن يكون بين حرفين و50 حرفاً"

                    });

                }

                if (description.length > 300) {

                    return res.status(400).json({

                        message: "الوصف طويل جداً"

                    });

                }

                // Only Creator Can Create Official Packs

                if (isOfficial &&
                    !(user.id === 1 && user.role === "creator")) {

                    return res.status(403).json({

                        message:
                            "الحزم الرسمية خاصة بالمبرمج فقط"

                    });

                }


                const requiredPlan =
                    req.body.requiredPlan || "free";

                if (!["free", "vip", "premium"].includes(requiredPlan)) {
                    return res.sendStatus(400);
                }

                if (requiredPlan !== "free" &&
                    (!isOfficial || !(user.id === 1 && user.role === "creator"))) {
                    return res.sendStatus(403);
                }

                const code = crypto
                    .randomBytes(16)
                    .toString("hex");

                const createPack = db.transaction(() => {

                    const result = db.prepare(`

                        INSERT INTO sticker_packs

                        (
                            owner_id,
                            name,
                            description,
                            share_code,
                            is_official,
                            is_public,
                            required_plan
                        )

                        VALUES (?, ?, ?, ?, ?, ?, ?)

                    `).run(

                        user.id,

                        name,

                        description,

                        code,

                        isOfficial ? 1 : 0,

                        isPublic || isOfficial ? 1 : 0,
                        requiredPlan

                    );

                    const packId =
                        result.lastInsertRowid;

                    db.prepare(`

                        INSERT INTO user_sticker_packs

                        (user_id, pack_id)

                        VALUES (?, ?)

                    `).run(user.id, packId);

                    return packId;

                });

                const packId = createPack();

                io.to("user-" + user.id)
                    .emit("stickers-updated");

                res.status(201).json({

                    success: true,

                    message: "تم إنشاء الحزمة بنجاح",

                    packId,

                    shareCode: code

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر إنشاء الحزمة"

                });

            }

        }
    );

    // ==============================
    // My Sticker Packs
    // ==============================

    app.get(
        "/my-sticker-packs",
        requireLogin,
        (req, res) => {

            const userId = req.currentUser.id;

            const packs = db.prepare(`

                SELECT
                    p.id,
                    p.name,
                    p.description,
                    p.owner_id,
                    p.is_official,
                    p.is_public,

                    CASE
                        WHEN p.owner_id = ?
                        THEN p.share_code
                        ELSE NULL
                    END AS share_code,

                    (
                        SELECT COUNT(*)
                        FROM stickers s
                        WHERE s.pack_id = p.id
                    ) AS sticker_count

                FROM sticker_packs p

                WHERE

                    p.owner_id = ?

                    OR EXISTS (

                        SELECT 1

                        FROM user_sticker_packs usp

                        WHERE usp.pack_id = p.id

                        AND usp.user_id = ?

                    )

                ORDER BY
                    p.is_official DESC,
                    p.id DESC

            `).all(userId, userId, userId);

            res.json(packs);

        }
    );

    // ==============================
    // Explore Sticker Packs
    // ==============================

    app.get(
        "/explore-stickers",
        requireLogin,
        (req, res) => {

            const search =
                String(req.query.q || "").trim();

            const packs = db.prepare(`

                SELECT

                    p.id,
                    p.name,
                    p.description,
                    p.is_official,

                    u.fullname AS creator_name,

                    (
                        SELECT COUNT(*)

                        FROM stickers s

                        WHERE s.pack_id = p.id

                    ) AS sticker_count

                FROM sticker_packs p

                JOIN users u

                ON u.id = p.owner_id

                WHERE

                    (p.is_public = 1 OR p.is_official = 1)

                    AND instr(
                        lower(p.name),
                        lower(?)
                    ) > 0

                ORDER BY

                    p.is_official DESC,
                    p.id DESC

                LIMIT 100

            `).all(search);

            res.json(packs);

        }
    );

    // ==============================
    // Upload Sticker
    // ==============================

    app.post(
        "/upload-sticker",
        requireLogin,
        (req, res) => {

            upload.single("sticker")(
                req,
                res,
                async error => {

                    if (error || !req.file) {

                        return res.status(400).json({

                            message:
                                "اختر صورة لا يتجاوز حجمها 5MB"

                        });

                    }

                    let savedPath = null;

                    let committed = false;

                    try {

                        const userId =
                            req.currentUser.id;

                        const packId =
                            Number(req.body.packId);

                        if (!Number.isSafeInteger(packId) ||
                            packId < 1) {

                            return res.status(400).json({

                                message: "الحزمة غير صالحة"

                            });

                        }

                        const pack = db.prepare(`

                            SELECT id, owner_id

                            FROM sticker_packs

                            WHERE id = ?

                        `).get(packId);

                        if (!pack ||
                            pack.owner_id !== userId) {

                            return res.status(403).json({

                                message:
                                    "لا يمكنك تعديل هذه الحزمة"

                            });

                        }

                        const image = sharp(

                            req.file.buffer,

                            {
                                animated: true,
                                limitInputPixels: 25000000
                            }

                        );

                        const metadata =
                            await image.metadata();

                        if ((metadata.pages || 1) > 60) {
                            return res.status(400).json({
                                message: "الحد الأقصى 60 إطاراً للملصق المتحرك"
                            });
                        }



                        if (!["jpeg", "png", "webp"]
                            .includes(metadata.format)) {

                            return res.status(400).json({

                                message:
                                    "الصور المدعومة JPG وPNG وWEBP"

                            });

                        }

                        const filename =
                            crypto.randomUUID() + ".webp";

                        savedPath = path.join(
                            folder,
                            filename
                        );

                        // Convert To Sticker

                        const isAnimated = (metadata.pages || 1) > 1;

                        if (isAnimated && !canUsePremiumSticker(userId, "vip")) {
                            return res.status(403).json({
                                message: "رفع الملصقات المتحركة متاح فقط لأعضاء VIP و Premium"
                            });
                        }

                        if (isAnimated && (
                            metadata.format !== "webp" ||
                            metadata.width !== 512 ||
                            metadata.pageHeight !== 512
                        )) {
                            return res.status(400).json({
                                message: "الملصق المتحرك يجب أن يكون WebP بحجم 512x512"
                            });
                        }

                        const buffer = isAnimated
                            ? req.file.buffer
                            : await image

                            .rotate()

                            .resize(512, 512, {

                                fit: "contain",

                                background: {

                                    r: 0,

                                    g: 0,

                                    b: 0,

                                    alpha: 0

                                }

                            })

                            .webp({

                                quality: 90

                            })

                            .toBuffer();

                        await fs.promises.writeFile(

                            savedPath,

                            buffer,

                            { flag: "wx" }

                        );

                        const result = db.prepare(`

                            INSERT INTO stickers

                            (
                                pack_id,
                                uploader_id,
                                filename,
                                emoji
                            )

                            SELECT id, ?, ?, ?

                            FROM sticker_packs

                            WHERE id = ?

                            AND owner_id = ?

                        `).run(

                            userId,

                            filename,

                            String(req.body.emoji || "")
                                .slice(0, 20),

                            packId,

                            userId

                        );

                        if (!result.changes) {

                            throw new Error(
                                "Pack unavailable"
                            );

                        }

                        committed = true;

                        io.to("user-" + userId)
                            .emit("stickers-updated");

                        res.status(201).json({

                            success: true,

                            message:
                                "تم رفع الملصق بنجاح",

                            stickerId:
                                result.lastInsertRowid

                        });

                    } catch (error) {

                        if (savedPath && !committed) {

                            await fs.promises.unlink(
                                savedPath
                            ).catch(() => {});

                        }

                        console.error(error);

                        res.status(500).json({

                            message: "تعذر رفع الملصق"

                        });

                    }

                }
            );

        }
    );

    // ==============================
    // Get Stickers Inside Pack
    // ==============================

    app.get(
        "/sticker-pack/:id",
        requireLogin,
        (req, res) => {

            const packId = Number(req.params.id);

            const userId = req.currentUser.id;

            if (!Number.isSafeInteger(packId) ||
                !canAccessPack(packId, userId)) {

                return res.status(403).json({

                    message: "لا يمكنك فتح هذه الحزمة"

                });

            }

            const stickers = db.prepare(`

                SELECT

                    s.id,
                    s.pack_id,
                    s.emoji,
                    s.is_animated,

                    EXISTS (

                        SELECT 1

                        FROM favorite_stickers f

                        WHERE f.sticker_id = s.id

                        AND f.user_id = ?

                    ) AS favorite

                FROM stickers s

                WHERE s.pack_id = ?

                ORDER BY s.id DESC

            `).all(userId, packId);

            res.json(stickers);

        }
    );

    // ==============================
    // Display Sticker Image
    // ==============================

    app.get(
        "/sticker-image/:id",
        requireLogin,
        (req, res) => {

            const stickerId = Number(req.params.id);

            if (!Number.isSafeInteger(stickerId)) {

                return res.sendStatus(400);

            }

            const sticker = db.prepare(`

                SELECT id, filename, pack_id

                FROM stickers

                WHERE id = ?

            `).get(stickerId);

            if (!sticker) {

                return res.sendStatus(404);

            }

            if (!canAccessPack(
                sticker.pack_id,
                req.currentUser.id
            )) {

                return res.sendStatus(403);

            }

            if (!/^[a-f0-9-]+\.webp$/
                .test(sticker.filename)) {

                return res.sendStatus(404);

            }

            const filePath = path.join(

                folder,

                sticker.filename

            );

            if (!fs.existsSync(filePath)) {

                return res.sendStatus(404);

            }

            res.setHeader(
                "Cache-Control",
                "private, no-cache"
            );

            res.setHeader(
                "X-Content-Type-Options",
                "nosniff"
            );

            res.type("image/webp");

            res.sendFile(filePath);

        }
    );

    // ==============================
    // Install Sticker Pack
    // ==============================

    app.post(
        "/install-sticker-pack",
        requireLogin,
        (req, res) => {

            const userId = req.currentUser.id;

            const code =
                String(req.body.code || "")
                    .trim().toLowerCase();

            const packId = Number(req.body.packId);

            let pack;

            if (code) {

                pack = db.prepare(`

                    SELECT id, name

                    FROM sticker_packs

                    WHERE share_code = ?

                `).get(code);

            } else if (Number.isSafeInteger(packId)) {

                pack = db.prepare(`

                    SELECT id, name

                    FROM sticker_packs

                    WHERE id = ?

                    AND (
                        is_public = 1
                        OR is_official = 1
                    )

                `).get(packId);

            }

            if (!pack) {

                return res.status(404).json({

                    message: "الحزمة أو رمز المشاركة غير صحيح"

                });

            }


            const tier = db.prepare(
                "SELECT required_plan FROM sticker_packs WHERE id = ?"
            ).get(pack.id);

            if (!tier || !canUsePremiumSticker(
                userId, tier.required_plan
            )) {
                return res.status(403).json({
                    message: "هذه الحزمة تتطلب عضوية مدفوعة"
                });
            }

            db.prepare(`

                INSERT OR IGNORE INTO user_sticker_packs

                (user_id, pack_id)

                VALUES (?, ?)

            `).run(userId, pack.id);

            io.to("user-" + userId)
                .emit("stickers-updated");

            res.json({

                success: true,

                message: "تمت إضافة الحزمة إلى حسابك",

                packId: pack.id

            });

        }
    );

    // ==============================
    // Favorite Sticker
    // ==============================

    app.post(
        "/favorite-sticker",
        requireLogin,
        (req, res) => {

            const userId = req.currentUser.id;

            const stickerId =
                Number(req.body.stickerId);

            if (!Number.isSafeInteger(stickerId)) {

                return res.status(400).json({

                    message: "رقم الملصق غير صالح"

                });

            }

            const sticker = db.prepare(`

                SELECT id, pack_id

                FROM stickers

                WHERE id = ?

            `).get(stickerId);

            if (!sticker ||
                !canAccessPack(sticker.pack_id, userId)) {

                return res.status(403).json({

                    message: "الملصق غير متاح"

                });

            }

            const existing = db.prepare(`

                SELECT 1

                FROM favorite_stickers

                WHERE user_id = ?

                AND sticker_id = ?

            `).get(userId, stickerId);

            if (existing) {

                db.prepare(`

                    DELETE FROM favorite_stickers

                    WHERE user_id = ?

                    AND sticker_id = ?

                `).run(userId, stickerId);

            } else {

                db.prepare(`

                    INSERT INTO favorite_stickers

                    (user_id, sticker_id)

                    VALUES (?, ?)

                `).run(userId, stickerId);

            }

            io.to("user-" + userId)
                .emit("stickers-updated");

            res.json({

                success: true,

                favorite: !existing

            });

        }
    );

    // ==============================
    // Get Favorite Stickers
    // ==============================

    app.get(
        "/favorite-stickers",
        requireLogin,
        (req, res) => {

            const stickers = db.prepare(`

                SELECT

                    s.id,
                    s.pack_id,
                    s.emoji,
                    1 AS favorite

                FROM favorite_stickers f

                JOIN stickers s

                ON s.id = f.sticker_id

                WHERE f.user_id = ?

                ORDER BY f.created_at DESC

            `).all(req.currentUser.id);

            res.json(stickers);

        }
    );

    // ==============================
    // Recently Used Stickers
    // ==============================

    app.get(
        "/recent-stickers",
        requireLogin,
        (req, res) => {

            const stickers = db.prepare(`

                SELECT

                    s.id,
                    s.pack_id,
                    s.emoji

                FROM recent_stickers r

                JOIN stickers s

                ON s.id = r.sticker_id

                WHERE r.user_id = ?

                ORDER BY r.used_at DESC

                LIMIT 30

            `).all(req.currentUser.id);

            res.json(stickers);

        }
    );

    // ==============================
    // Delete Sticker Pack
    // ==============================

    app.post(
        "/delete-sticker-pack",
        requireLogin,
        (req, res) => {

            try {

                const user = req.currentUser;

                const packId = Number(req.body.packId);

                if (!Number.isSafeInteger(packId)) {

                    return res.status(400).json({

                        message: "رقم الحزمة غير صالح"

                    });

                }

                const pack = db.prepare(`

                    SELECT id, owner_id

                    FROM sticker_packs

                    WHERE id = ?

                `).get(packId);

                if (!pack) {

                    return res.status(404).json({

                        message: "الحزمة غير موجودة"

                    });

                }

                if (pack.owner_id !== user.id &&
                    !access.isManager(user)) {

                    return res.status(403).json({

                        message: "ليس لديك صلاحية الحذف"

                    });

                }

                const files = db.prepare(`

                    SELECT filename

                    FROM stickers

                    WHERE pack_id = ?

                `).all(packId);

                db.prepare(`

                    DELETE FROM sticker_packs

                    WHERE id = ?

                `).run(packId);

                for (const file of files) {

                    if (/^[a-f0-9-]+\.webp$/
                        .test(file.filename)) {

                        fs.unlink(

                            path.join(folder, file.filename),

                            error => {

                                if (error &&
                                    error.code !== "ENOENT") {

                                    console.error(error);

                                }

                            }

                        );

                    }

                }

                io.emit("stickers-updated");

                res.json({

                    success: true,

                    message: "تم حذف الحزمة بنجاح"

                });

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر حذف الحزمة"

                });

            }

        }
    );

    console.log("================================");
    console.log("STICKER SYSTEM ENABLED");
    console.log("Sticker Packs: Ready");
    console.log("Official Packs: Ready");
    console.log("Sticker Upload: Ready");
    console.log("Favorites: Ready");
    console.log("Pack Sharing: Ready");
    console.log("================================");

};