const db = require("./database");
const multer = require("multer");
const sharp = require("sharp");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Upload Folders
    // ==============================

    const folders = {

        image: path.join(
            __dirname, "uploads", "images"
        ),

        video: path.join(
            __dirname, "uploads", "videos"
        ),

        document: path.join(
            __dirname, "uploads", "documents"
        )

    };

    for (const folder of Object.values(folders)) {

        fs.mkdirSync(folder, {
            recursive: true
        });

    }

    // ==============================
    // Upload Configuration
    // ==============================

    const upload = multer({

        storage: multer.memoryStorage(),

        limits: {

            fileSize: 50 * 1024 * 1024,

            files: 1,

            fields: 5

        }

    });

    // ==============================
    // Allowed File Types
    // ==============================

    const allowedTypes = {

        jpg: {
            type: "image",
            max: 10
        },

        png: {
            type: "image",
            max: 10
        },

        webp: {
            type: "image",
            max: 10
        },

        mp4: {
            type: "video",
            max: 50
        },

        webm: {
            type: "video",
            max: 50
        },

        mov: {
            type: "video",
            max: 50
        },

        pdf: {
            type: "document",
            max: 20
        },

        docx: {
            type: "document",
            max: 20
        },

        xlsx: {
            type: "document",
            max: 20
        }

    };

    // ==============================
    // Check Group Membership
    // ==============================

    function getMembership(groupId, userId) {

        return db.prepare(`

            SELECT role, muted, muted_until

            FROM group_members

            WHERE group_id = ?

            AND user_id = ?

            AND NOT EXISTS (

                SELECT 1

                FROM group_bans

                WHERE group_id = ?

                AND user_id = ?

            )

        `).get(

            groupId,
            userId,
            groupId,
            userId

        );

    }

    // ==============================
    // Check Sending Permissions
    // ==============================

    function checkPermission(
        senderId,
        receiverId,
        groupId
    ) {

        if (groupId) {

            const member =
                getMembership(groupId, senderId);

            if (!member) {

                return "أنت لست عضواً في المجموعة";

            }

            if (member.muted) {

                const until =
                    Date.parse(member.muted_until);

                if (!Number.isFinite(until) ||
                    until > Date.now()) {

                    return "لا يمكنك الإرسال أثناء الكتم";

                }

            }

        } else {

            const receiver = db.prepare(`

                SELECT id FROM users

                WHERE id = ?

            `).get(receiverId);

            if (!receiver || receiverId === senderId) {

                return "المستلم غير صالح";

            }

        }

        return null;

    }

    // ==============================
    // Upload Media
    // ==============================

    app.post("/upload-media", requireLogin, (req, res) => {

        upload.single("file")(req, res, async error => {

            if (error) {

                return res.status(400).json({

                    message:
                        "تعذر رفع الملف أو حجمه كبير جداً"

                });

            }

            if (!req.file) {

                return res.status(400).json({

                    message: "اختر ملفاً أولاً"

                });

            }

            let savedPath = null;

            let committed = false;

            try {

                const senderId = req.currentUser.id;

                const receiverId =
                    Number(req.body.receiverId || 0);

                const groupId =
                    Number(req.body.groupId || 0);

                if (
                    !Number.isSafeInteger(receiverId) ||
                    !Number.isSafeInteger(groupId) ||
                    receiverId < 0 ||
                    groupId < 0 ||
                    Boolean(receiverId) === Boolean(groupId)
                ) {

                    return res.status(400).json({

                        message: "حدد محادثة واحدة صحيحة"

                    });

                }

                const permissionError =
                    checkPermission(

                        senderId,
                        receiverId,
                        groupId

                    );

                if (permissionError) {

                    return res.status(403).json({

                        message: permissionError

                    });

                }

                // Detect File Type

                const { fileTypeFromBuffer } =
                    await import("file-type");

                const detected =
                    await fileTypeFromBuffer(
                        req.file.buffer
                    );

                if (!detected ||
                    !Object.hasOwn(
                        allowedTypes,
                        detected.ext
                    )) {

                    return res.status(400).json({

                        message: "نوع الملف غير مدعوم"

                    });

                }

                const config =
                    allowedTypes[detected.ext];

                if (
                    req.file.size >
                    config.max * 1024 * 1024
                ) {

                    return res.status(400).json({

                        message:
                            "الحد الأقصى لهذا الملف " +
                            config.max + " MB"

                    });

                }

                let buffer = req.file.buffer;

                let extension = detected.ext;

                let mimeType = detected.mime;

                // Process Images

                if (config.type === "image") {

                    buffer = await sharp(buffer, {

                        limitInputPixels: 30000000

                    })

                    .rotate()

                    .resize({

                        width: 1920,

                        height: 1920,

                        fit: "inside",

                        withoutEnlargement: true

                    })

                    .webp({
                        quality: 88
                    })

                    .toBuffer();

                    extension = "webp";

                    mimeType = "image/webp";

                }

                // Generate Unique Filename

                const filename =
                    crypto.randomUUID() +
                    "." + extension;

                savedPath = path.join(

                    folders[config.type],

                    filename

                );

                await fs.promises.writeFile(

                    savedPath,

                    buffer,

                    { flag: "wx" }

                );

                const originalBase = path.parse(
                    path.basename(req.file.originalname)
                ).name
                    .replace(/[\x00-\x1f\x7f]/g, "")
                    .slice(0, 120);

                const originalName =
                    (originalBase || "file") +
                    "." + extension;

                const labels = {

                    image: "🖼️ صورة",

                    video: "🎥 فيديو",

                    document: "📄 مستند"

                };

                const preview = labels[config.type];

                // Save Message and Attachment

                const saveMedia = db.transaction(() => {

                    const latestPermission =
                        checkPermission(

                            senderId,
                            receiverId,
                            groupId

                        );

                    if (latestPermission) {

                        throw new Error(latestPermission);

                    }

                    let privateMessageId = null;

                    let groupMessageId = null;

                    if (groupId) {

                        const result = db.prepare(`

                            INSERT INTO group_messages

                            (
                                group_id,
                                sender_id,
                                message
                            )

                            VALUES (?, ?, ?)

                        `).run(

                            groupId,
                            senderId,
                            preview

                        );

                        groupMessageId =
                            result.lastInsertRowid;

                    } else {

                        const result = db.prepare(`

                            INSERT INTO messages

                            (
                                sender_id,
                                receiver_id,
                                message
                            )

                            VALUES (?, ?, ?)

                        `).run(

                            senderId,
                            receiverId,
                            preview

                        );

                        privateMessageId =
                            result.lastInsertRowid;

                    }

                    const attachment = db.prepare(`

                        INSERT INTO attachments

                        (
                            sender_id,
                            private_message_id,
                            group_message_id,
                            original_name,
                            stored_name,
                            file_type,
                            mime_type,
                            file_size
                        )

                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)

                    `).run(

                        senderId,

                        privateMessageId,

                        groupMessageId,

                        originalName,

                        filename,

                        config.type,

                        mimeType,

                        buffer.length

                    );

                    return attachment.lastInsertRowid;

                });

                const attachmentId = saveMedia();

                committed = true;

                // Real-Time Updates

                if (groupId) {

                    const members = db.prepare(`

                        SELECT user_id

                        FROM group_members

                        WHERE group_id = ?

                    `).all(groupId);

                    members.forEach(member => {

                        io.to("user-" + member.user_id)
                            .emit("group-message-updated", {

                                groupId

                            });

                    });

                } else {

                    io.to("user-" + senderId)

                        .to("user-" + receiverId)

                        .emit("messages-updated");

                }

                res.status(201).json({

                    success: true,

                    message: "تم إرسال الملف بنجاح",

                    attachmentId

                });

            } catch (error) {

                if (savedPath && !committed) {

                    await fs.promises.unlink(savedPath)
                        .catch(() => {});

                }

                console.error(
                    "MEDIA UPLOAD ERROR:",
                    error
                );

                res.status(500).json({

                    message: "تعذر معالجة الملف أو إرساله"

                });

            }

        });

    });

    // ==============================
    // Get Attachments
    // ==============================

    app.get(
        "/media-list/:type/:id",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const id = Number(req.params.id);

                const type = req.params.type;

                if (!Number.isSafeInteger(id) || id < 1) {

                    return res.status(400).json({

                        message: "رقم المحادثة غير صالح"

                    });

                }

                let attachments;

                if (type === "group") {

                    if (!getMembership(id, userId)) {

                        return res.status(403).json({

                            message: "ليس لديك صلاحية"

                        });

                    }

                    attachments = db.prepare(`

                        SELECT

                            a.id,
                            a.group_message_id AS messageId,
                            a.original_name,
                            a.file_type,
                            a.mime_type,
                            a.file_size

                        FROM attachments a

                        JOIN group_messages m

                        ON m.id = a.group_message_id

                        WHERE m.group_id = ?

                        ORDER BY m.id DESC

                        LIMIT 100

                    `).all(id);

                } else if (type === "private") {

                    attachments = db.prepare(`

                        SELECT

                            a.id,
                            a.private_message_id AS messageId,
                            a.original_name,
                            a.file_type,
                            a.mime_type,
                            a.file_size

                        FROM attachments a

                        JOIN messages m

                        ON m.id = a.private_message_id

                        WHERE

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                        OR

                            (m.sender_id = ?
                            AND m.receiver_id = ?)

                        ORDER BY m.id DESC

                        LIMIT 100

                    `).all(

                        userId,
                        id,
                        id,
                        userId

                    );

                } else {

                    return res.status(400).json({

                        message: "نوع المحادثة غير صالح"

                    });

                }

                res.json(attachments);

            } catch (error) {

                console.error(error);

                res.status(500).json({

                    message: "تعذر تحميل المرفقات"

                });

            }

        }
    );

    // ==============================
    // View and Download Media
    // ==============================

    app.get(
        "/media/:id",
        requireLogin,
        (req, res) => {

            try {

                const userId = req.currentUser.id;

                const attachmentId = Number(req.params.id);

                if (!Number.isSafeInteger(attachmentId) ||
                    attachmentId < 1) {

                    return res.sendStatus(400);

                }

                const file = db.prepare(`

                    SELECT

                        a.*,

                        m.sender_id AS private_sender,

                        m.receiver_id AS private_receiver,

                        gm.group_id

                    FROM attachments a

                    LEFT JOIN messages m

                    ON m.id = a.private_message_id

                    LEFT JOIN group_messages gm

                    ON gm.id = a.group_message_id

                    WHERE a.id = ?

                `).get(attachmentId);

                if (!file) {

                    return res.sendStatus(404);

                }

                if (file.group_id) {

                    const member = getMembership(

                        file.group_id,
                        userId

                    );

                    if (!member) {

                        return res.sendStatus(403);

                    }

                } else {

                    if (
                        file.private_sender !== userId &&
                        file.private_receiver !== userId
                    ) {

                        return res.sendStatus(403);

                    }

                }

                const folder = folders[file.file_type];

                if (!folder ||
                    !/^[a-f0-9-]+\.[a-z0-9]+$/
                        .test(file.stored_name)) {

                    return res.sendStatus(404);

                }

                const filePath = path.join(

                    folder,
                    file.stored_name

                );

                if (!fs.existsSync(filePath)) {

                    return res.sendStatus(404);

                }

                res.setHeader(
                    "X-Content-Type-Options",
                    "nosniff"
                );

                res.setHeader(
                    "Cache-Control",
                    "private, no-store"
                );

                if (
                    file.file_type === "document" ||
                    req.query.download === "1"
                ) {

                    return res.download(

                        filePath,
                        file.original_name

                    );

                }

                res.type(file.mime_type);

                res.sendFile(filePath);

            } catch (error) {

                console.error(error);

                res.sendStatus(500);

            }

        }
    );

    console.log("================================");
    console.log("MEDIA SYSTEM ENABLED");
    console.log("Image Upload: Ready");
    console.log("Video Upload: Ready");
    console.log("Document Upload: Ready");
    console.log("Media Permissions: Ready");
    console.log("================================");

};