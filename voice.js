const db = require("./database");
const multer = require("multer");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

module.exports = function (app, io, requireLogin) {

    // ==============================
    // Audio Folder
    // ==============================

    const audioFolder = path.join(
        __dirname,
        "uploads",
        "audio"
    );

    fs.mkdirSync(audioFolder, {
        recursive: true
    });

    // ==============================
    // Audio Configuration
    // ==============================

    const sampleRate = 16000;

    const maxDuration = 300;

    const maxSize = sampleRate * 2 * maxDuration;

    const upload = multer({

        storage: multer.memoryStorage(),

        limits: {

            fileSize: maxSize,

            files: 1,

            fields: 3

        }

    });

    // ==============================
    // Create WAV Audio
    // ==============================

    function createWav(pcm) {

        const header = Buffer.alloc(44);

        header.write("RIFF", 0);

        header.writeUInt32LE(
            36 + pcm.length,
            4
        );

        header.write("WAVE", 8);

        header.write("fmt ", 12);

        header.writeUInt32LE(16, 16);

        header.writeUInt16LE(1, 20);

        header.writeUInt16LE(1, 22);

        header.writeUInt32LE(sampleRate, 24);

        header.writeUInt32LE(sampleRate * 2, 28);

        header.writeUInt16LE(2, 32);

        header.writeUInt16LE(16, 34);

        header.write("data", 36);

        header.writeUInt32LE(pcm.length, 40);

        return Buffer.concat([header, pcm]);

    }

    // ==============================
    // Check Group Permissions
    // ==============================

    function getMember(groupId, userId) {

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

    function checkPermission(
        senderId,
        receiverId,
        groupId
    ) {

        if (groupId) {

            const member =
                getMember(groupId, senderId);

            if (!member) {

                return "أنت لست عضواً في المجموعة";

            }

            if (member.muted) {

                const until =
                    Date.parse(member.muted_until);

                if (!Number.isFinite(until) ||
                    until > Date.now()) {

                    return "أنت مكتوم في هذه المجموعة";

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
    // Upload Voice Message
    // ==============================

    app.post("/send-voice", requireLogin, (req, res) => {

        upload.single("audio")(req, res, async error => {

            if (error || !req.file) {

                return res.status(400).json({

                    message:
                        "تعذر رفع التسجيل أو تجاوز 5 دقائق"

                });

            }

            let savedPath = null;

            let committed = false;

            try {

                const senderId =
                    req.currentUser.id;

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

                        message: "المحادثة غير صالحة"

                    });

                }

                const permission = checkPermission(

                    senderId,
                    receiverId,
                    groupId

                );

                if (permission) {

                    return res.status(403).json({

                        message: permission

                    });

                }

                const pcm = req.file.buffer;

                if (
                    pcm.length < 3200 ||
                    pcm.length > maxSize ||
                    pcm.length % 2 !== 0
                ) {

                    return res.status(400).json({

                        message: "التسجيل الصوتي غير صالح"

                    });

                }

                const audio = createWav(pcm);

                const filename =
                    crypto.randomUUID() + ".wav";

                savedPath = path.join(
                    audioFolder,
                    filename
                );

                await fs.promises.writeFile(

                    savedPath,

                    audio,

                    { flag: "wx" }

                );

                // Save Voice Message

                const saveVoice = db.transaction(() => {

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

                            (group_id, sender_id, message)

                            VALUES (?, ?, ?)

                        `).run(

                            groupId,
                            senderId,
                            "🎙️ رسالة صوتية"

                        );

                        groupMessageId =
                            result.lastInsertRowid;

                    } else {

                        const result = db.prepare(`

                            INSERT INTO messages

                            (sender_id, receiver_id, message)

                            VALUES (?, ?, ?)

                        `).run(

                            senderId,
                            receiverId,
                            "🎙️ رسالة صوتية"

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

                        "Voice Message.wav",

                        filename,

                        "audio",

                        "audio/wav",

                        audio.length

                    );

                    return attachment.lastInsertRowid;

                });

                const attachmentId = saveVoice();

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

                    message: "تم إرسال التسجيل الصوتي",

                    attachmentId

                });

            } catch (error) {

                if (savedPath && !committed) {

                    await fs.promises.unlink(savedPath)
                        .catch(() => {});

                }

                console.error(
                    "VOICE UPLOAD ERROR:",
                    error
                );

                res.status(500).json({

                    message: "تعذر إرسال التسجيل الصوتي"

                });

            }

        });

    });

    // ==============================
    // Play Voice Message
    // ==============================

    app.get("/voice/:id", requireLogin, (req, res) => {

        try {

            const userId = req.currentUser.id;

            const id = Number(req.params.id);

            if (!Number.isSafeInteger(id) || id < 1) {

                return res.sendStatus(400);

            }

            const file = db.prepare(`

                SELECT

                    a.stored_name,

                    m.sender_id,

                    m.receiver_id,

                    gm.group_id

                FROM attachments a

                LEFT JOIN messages m

                ON m.id = a.private_message_id

                LEFT JOIN group_messages gm

                ON gm.id = a.group_message_id

                WHERE a.id = ?

                AND a.file_type = 'audio'

            `).get(id);

            if (!file) {

                return res.sendStatus(404);

            }

            if (file.group_id) {

                if (!getMember(file.group_id, userId)) {

                    return res.sendStatus(403);

                }

            } else {

                if (
                    file.sender_id !== userId &&
                    file.receiver_id !== userId
                ) {

                    return res.sendStatus(403);

                }

            }

            if (!/^[a-f0-9-]+\.wav$/.test(
                file.stored_name
            )) {

                return res.sendStatus(404);

            }

            const filePath = path.join(

                audioFolder,

                file.stored_name

            );

            if (!fs.existsSync(filePath)) {

                return res.sendStatus(404);

            }

            res.setHeader(
                "Cache-Control",
                "private, no-store"
            );

            res.setHeader(
                "X-Content-Type-Options",
                "nosniff"
            );

            res.type("audio/wav");

            res.sendFile(filePath);

        } catch (error) {

            console.error(error);

            res.sendStatus(500);

        }

    });

    console.log("================================");
    console.log("VOICE SYSTEM ENABLED");
    console.log("Audio Upload: Ready");
    console.log("Audio Playback: Ready");
    console.log("Voice Permissions: Ready");
    console.log("================================");

};