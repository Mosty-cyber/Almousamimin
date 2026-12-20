require("dotenv").config({ quiet: true });

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const crypto = require("crypto");

const db = require("./database");

const {
    roles,
    canChangeRole,
    getAvailableRoles
} = require("./roles");

const app = express();

// ALWAYSDATA PROXY CONFIG

if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}



// ====================================
// DESIGNERS SECURITY SYSTEM
// ====================================

const designersHelmet = require("helmet");

const {
    rateLimit: designersRateLimit
} = require("express-rate-limit");

const designersProduction =
    process.env.NODE_ENV === "production";

if (
    !process.env.SESSION_SECRET ||
    process.env.SESSION_SECRET.length < 64
) {
    throw new Error("Invalid SESSION_SECRET");
}

app.disable("x-powered-by");

app.use(designersHelmet({

    strictTransportSecurity:
        designersProduction
            ? { maxAge: 31536000 }
            : false,

    contentSecurityPolicy: {

        reportOnly: !designersProduction,

        directives: {
            defaultSrc: ["'self'"],

            scriptSrc: ["'self'"],

            styleSrc: [
                "'self'",
                "'unsafe-inline'"
            ],

            imgSrc: [
                "'self'",
                "data:",
                "blob:"
            ],

            mediaSrc: [
                "'self'",
                "blob:",
                "data:"
            ],

            connectSrc: [
                "'self'",
                ...(designersProduction ? [] : [
                    "ws://localhost:3000",
                    "ws://127.0.0.1:3000"
                ])
            ],

            objectSrc: ["'none'"],

            frameAncestors: ["'none'"],

            baseUri: ["'self'"],

            upgradeInsecureRequests:
                designersProduction ? [] : null
        }
    },

    crossOriginResourcePolicy: {
        policy: "same-origin"
    }
}));

// Login protection

const designersLoginLimiter = designersRateLimit({

    windowMs: 15 * 60 * 1000,

    limit: 10,

    standardHeaders: "draft-7",

    legacyHeaders: false,

    skipSuccessfulRequests: true,

    message: {
        success: false,
        message:
            "محاولات تسجيل دخول كثيرة، حاول بعد 15 دقيقة"
    }
});

// Registration protection

const designersRegisterLimiter = designersRateLimit({

    windowMs: 60 * 60 * 1000,

    limit: 5,

    standardHeaders: "draft-7",

    legacyHeaders: false,

    message: {
        success: false,
        message:
            "تم تجاوز عدد طلبات التسجيل، حاول لاحقاً"
    }
});

console.log("=================================");
console.log("DESIGNERS SECURITY SYSTEM READY");
console.log("Helmet: Enabled");
console.log("Login Protection: Enabled");
console.log("Registration Protection: Enabled");
console.log("Environment Secret: Configured");
console.log("Production:", designersProduction);
console.log("=================================");


const server = http.createServer(app);
const io = new Server(server);

// ==============================
// Middleware
// ==============================

app.use(express.static("public"));
app.use(express.json());

// ==============================
// Session
// ==============================

const sessionMiddleware = session({

    secret: process.env.SESSION_SECRET,

    resave: false,
    saveUninitialized: false,

    cookie: {
        secure: designersProduction,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    }

});

app.use(sessionMiddleware);

io.engine.use(sessionMiddleware);

// ==============================
// Maintenance System
// ==============================

const maintenance = require("./maintenance");

app.use(maintenance.protect);

io.use(maintenance.protectSocket);



// ==============================
// User Information
// ==============================

function getUser(id) {

    return db.prepare(`
        SELECT id, fullname, username, role
        FROM users
        WHERE id = ?
    `).get(id);

}

function publicUser(user) {

    return {
        id: user.id,
        fullname: user.fullname,
        username: user.username,
        role: user.role,
        roleInfo: roles[user.role]
    };

}

// ==============================
// Authentication
// ==============================


    // GLOBAL BAN INTEGRATION V1

    const globalBan = require("./globalBan");

    function requireLogin(req, res, next) {

        if (req.session.user) {

            const access = globalBan.checkSession(
                req.session.user
            );

            if (access === "banned") {

                return res.status(403).json({

                    success: false,

                    banned: true,

                    ban: globalBan.getActiveBan(
                        req.session.user.id
                    ),

                    message: "تم حظر حسابك"
                });
            }

            if (access !== "allowed") {

                return res.status(401).json({

                    success: false,

                    sessionExpired: true,

                    message: "انتهت جلستك، يرجى تسجيل الدخول"
                });
            }
        }
    

    if (!req.session.user) {

        return res.status(401).json({
            message: "يجب تسجيل الدخول"
        });

    }

    const user = getUser(req.session.user.id);

    if (!user) {

        return res.status(401).json({
            message: "الحساب غير موجود"
        });

    }

    req.currentUser = user;

    next();

}

// ==============================
// Register
// ==============================

// Optional device push. Chat continues to work if the host disables push.
try {
    require("./push")(app,io,db,requireLogin,globalBan,
        designersRateLimit({windowMs:60000,limit:30,standardHeaders:true,legacyHeaders:false}));
    console.log("WEB PUSH READY");
} catch (error) {
    console.error("Push startup failed:",error.code || error.message);
}

app.post("/register", designersRegisterLimiter, async (req, res) => {

    try {

        const fullname =
            String(req.body.fullname || "").trim();

        const username =
            String(req.body.username || "")
            .trim().toLowerCase();

        const email =
            String(req.body.email || "")
            .trim().toLowerCase();

        const password = req.body.password;

        if (!fullname || fullname.length > 100 ||
            !username || !email ||
            typeof password !== "string") {

            return res.status(400).json({
                message: "يرجى تعبئة الحقول بشكل صحيح"
            });

        }

        if (!/^[\p{L}\p{N}_]{3,30}$/u.test(username)) {

            return res.status(400).json({
                message: "اسم المستخدم غير صالح"
            });

        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {

            return res.status(400).json({
                message: "البريد الإلكتروني غير صالح"
            });

        }

        if (password.length < 8 ||
            Buffer.byteLength(password) > 72) {

            return res.status(400).json({
                message: "كلمة المرور يجب أن تكون 8 أحرف على الأقل ولا تتجاوز 72 بايت"
            });

        }

        const existingUser = db.prepare(`
            SELECT id FROM users
            WHERE username = ? OR email = ?
        `).get(username, email);

        if (existingUser) {

            return res.status(409).json({
                message: "اسم المستخدم أو البريد الإلكتروني مستخدم مسبقاً"
            });

        }

        const hashedPassword =
            await bcrypt.hash(password, 12);

        db.prepare(`
            INSERT INTO users
            (fullname, username, email, password, role)
            VALUES (?, ?, ?, ?, 'member')
        `).run(
            fullname,
            username,
            email,
            hashedPassword
        );

        res.status(201).json({
            message: "تم إنشاء الحساب بنجاح"
        });

    } catch (error) {

        console.error(error);

        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {

            return res.status(409).json({
                message: "الحساب مستخدم مسبقاً"
            });

        }

        res.status(500).json({
            message: "حدث خطأ أثناء إنشاء الحساب"
        });

    }

});

// ==============================
// Login
// ==============================

app.post("/login", designersLoginLimiter, async (req, res) => {

    try {

        const username =
            String(req.body.username || "")
            .trim().toLowerCase();

        const password = req.body.password;

        const user = db.prepare(`
            SELECT * FROM users
            WHERE username = ?
        `).get(username);

        if (!user ||
            typeof password !== "string" ||
            Buffer.byteLength(password) > 72) {

            return res.status(401).json({
                message: "اسم المستخدم أو كلمة المرور غير صحيحة"
            });

        }

        const validPassword =
            await bcrypt.compare(password, user.password);

        if (!validPassword) {

            return res.status(401).json({
                message: "اسم المستخدم أو كلمة المرور غير صحيحة"
            });

        }

        
    

        // Maintenance login protection

        const maintenanceState = maintenance.getStatus();

        if (
            maintenanceState.enabled &&
            !maintenance.isCreator(user.id)
        ) {

            return res.status(503).json({
                success: false,
                maintenance: true,
                message: maintenanceState.message
            });
        }

        const activeAccountBan =
        globalBan.getActiveBan(user.id);

    if (activeAccountBan) {
        req.session.banNoticeId = user.id;

        return res.status(403).json({

            success: false,

            banned: true,

            ban: activeAccountBan,

            message: "تم حظر حسابك من التطبيق"
        });
    }

    const accountLoginVersion =
        globalBan.getSessionVersion(user.id);

    req.session.regenerate((error) => {
    

            if (error) {

                return res.status(500).json({
                    message: "تعذر تسجيل الدخول"
                });

            }

            
    const newAccountSession = {

        id: user.id,

        sessionVersion: accountLoginVersion
    };

    const loginAccess =
        globalBan.checkSession(newAccountSession);

    if (loginAccess !== "allowed") {

        return res.status(403).json({

            success: false,

            banned: loginAccess === "banned",

            message: "تعذر تسجيل الدخول، تحقق من حالة الحساب"
        });
    }

    req.session.user = newAccountSession;
    

            res.json({
                message: "تم تسجيل الدخول بنجاح",
                user: publicUser(user)
            });

        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "حدث خطأ أثناء تسجيل الدخول"
        });

    }

});

// ==============================
// Current User
// ==============================


    app.get("/me", (req, res) => {

        if (req.session.user) {

            const access =
                globalBan.checkSession(req.session.user);

            if (access === "banned") {

                return res.status(403).json({

                    user: null,

                    banned: true,

                    ban: globalBan.getActiveBan(
                        req.session.user.id
                    ),

                    message: "تم حظر حسابك"
                });
            }

            if (access !== "allowed") {

                return res.json({

                    user: null,

                    sessionExpired: true
                });
            }
        }
    

    if (!req.session.user) {

        return res.json({ user: null });

    }

    const user = getUser(req.session.user.id);

    res.json({
        user: user ? publicUser(user) : null
    });

});

// ==============================
// Logout
// ==============================

app.post("/logout", (req, res) => {

    const sessionId = req.sessionID;

    req.session.destroy((error) => {

        if (error) {

            return res.status(500).json({
                message: "تعذر تسجيل الخروج"
            });

        }

        io.in("session-" + sessionId)
            .disconnectSockets(true);

        res.clearCookie("connect.sid");

        res.json({
            message: "تم تسجيل الخروج بنجاح"
        });

    });

});

// ==============================
// Search Users
// ==============================

app.get("/search-users", requireLogin, (req, res) => {

    const search = String(req.query.q || "")
        .trim()
        .replace(/^@/, "")
        .toLowerCase();

    if (search.length < 2) {

        return res.json([]);

    }

    const users = db.prepare(`
        SELECT id, fullname, username, role
        FROM users

        WHERE instr(username, ?) > 0
        AND id != ?

        LIMIT 20
    `).all(search, req.currentUser.id);

    res.json(users.map(publicUser));

});

// ==============================
// Get User Profile
// ==============================

app.get("/users/:id", requireLogin, (req, res) => {

    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {

        return res.status(400).json({
            message: "رقم المستخدم غير صالح"
        });

    }

    const target = getUser(id);

    if (!target) {

        return res.status(404).json({
            message: "المستخدم غير موجود"
        });

    }

    const availableRoles =
        getAvailableRoles(req.currentUser, target);

    res.json({

        user: publicUser(target),

        availableRoles: availableRoles.map(key => ({
            key: key,
            ...roles[key]
        }))

    });

});

// ==============================
// Change User Role
// ==============================

app.post("/change-role", requireLogin, (req, res) => {

    const actor = req.currentUser;

    const targetId = Number(req.body.userId);

    const newRole = req.body.role;

    if (!Number.isSafeInteger(targetId) ||
        typeof newRole !== "string" ||
        !Object.hasOwn(roles, newRole)) {

        return res.status(400).json({
            message: "بيانات الرتبة غير صحيحة"
        });

    }

    const target = getUser(targetId);

    if (!target) {

        return res.status(404).json({
            message: "المستخدم غير موجود"
        });

    }

    if (!canChangeRole(actor, target, newRole)) {

        return res.status(403).json({
            message: "ليس لديك صلاحية لتغيير هذه الرتبة"
        });

    }

    db.transaction(() => {
        require("./adminAccess").storeRole(db, targetId, newRole);
        db.prepare(`INSERT INTO creator_action_logs
            (actor_id,target_id,action,old_value,new_value)
            VALUES (?,?,'change_role',?,?)`).run(actor.id,targetId,target.role,newRole);
    })();
    io.to("user-" + targetId).emit("account-role-changed", {
        role: newRole, roleInfo: roles[newRole]
    });

    io.emit("roles-updated");

    res.json({

        message: "تم تغيير الرتبة بنجاح",

        user: publicUser(getUser(targetId))

    });

});

// ==============================
// Get Conversations
// ==============================

app.get("/conversations", requireLogin, (req, res) => {

    const userId = req.currentUser.id;

    const conversations = db.prepare(`

        SELECT
            u.id,
            u.fullname,
            u.username,
            u.role,
            m.message,
            m.created_at

        FROM users u

        JOIN messages m ON m.id = (

            SELECT MAX(id)

            FROM messages

            WHERE
                (sender_id = ? AND receiver_id = u.id)

            OR

                (sender_id = u.id AND receiver_id = ?)

        )

        ORDER BY m.id DESC

    `).all(userId, userId);

    res.json(conversations.map(user => ({

        ...publicUser(user),

        message: user.message,

        created_at: user.created_at

    })));

});

// ==============================
// Get Messages
// ==============================

app.get("/messages/:id", requireLogin, (req, res) => {

    const myId = req.currentUser.id;

    const otherId = Number(req.params.id);

    if (!Number.isSafeInteger(otherId) ||
        otherId < 1) {

        return res.status(400).json({
            message: "مستخدم غير صالح"
        });

    }

    const messages = db.prepare(`

        SELECT
            m.id,
            m.sender_id,
            m.receiver_id,
            m.message,
            m.created_at,
         m.edited_at,
         m.is_deleted,
            bg.gift_id AS verified_gift, bg.price AS gift_price,
            u.fullname,
            u.username,
            u.role

        FROM messages m
        LEFT JOIN business_gift_messages gm ON gm.message_id=m.id
        LEFT JOIN business_gifts bg ON bg.id=gm.gift_id AND bg.sender_id=m.sender_id AND bg.recipient_id=m.receiver_id

        JOIN users u ON u.id = m.sender_id

        WHERE
            (m.sender_id = ? AND m.receiver_id = ?)

        OR

            (m.sender_id = ? AND m.receiver_id = ?)

        ORDER BY m.id DESC

        LIMIT 100

    `).all(myId, otherId, otherId, myId);

    res.json(messages.reverse().map(message => ({

        ...message,

        roleInfo: roles[message.role]

    })));

});

// ==============================
// Send Messages
// ==============================

app.post("/send-message", requireLogin, (req, res) => {

    const senderId = req.currentUser.id;

    const receiverId = Number(req.body.receiverId);

    const message =
        String(req.body.message || "").trim();

    if (!message || message.length > 2000) {

        return res.status(400).json({
            message: "الرسالة غير صالحة"
        });

    }

    if (!Number.isSafeInteger(receiverId) ||
        receiverId < 1 ||
        receiverId === senderId) {

        return res.status(400).json({
            message: "المستلم غير صالح"
        });

    }

    const receiver = getUser(receiverId);

    if (!receiver) {

        return res.status(404).json({
            message: "المستخدم غير موجود"
        });

    }

    const result = db.prepare(`

        INSERT INTO messages

        (sender_id, receiver_id, message)

        VALUES (?, ?, ?)

    `).run(senderId, receiverId, message);

    io.to("user-" + receiverId)
        .to("user-" + senderId)
        .emit("messages-updated");

    res.json({

        success: true,

        id: result.lastInsertRowid

    });

});

// ==============================
// Socket Authentication
// ==============================

io.use((socket, next) => {

    
    const sessionUser = socket.request.session?.user;

    if (sessionUser) {

        const access =
            globalBan.checkSession(sessionUser);

        if (access !== "allowed") {

            const error = new Error(
                "Account access denied"
            );

            error.data = {

                banned: access === "banned",

                sessionExpired: access === "expired"
            };

            return next(error);
        }
    }
    

    if (!sessionUser) {

        return next(new Error("Unauthorized"));

    }

    const user = getUser(sessionUser.id);

    if (!user) {

        return next(new Error("Unauthorized"));

    }

    socket.data.userId = user.id;

    next();

});

// ==============================
// Socket Connection
// ==============================

io.on("connection", (socket) => {

    const userId = socket.data.userId;

    socket.join("user-" + userId);

    socket.join("session-" + socket.request.sessionID);

    console.log("User connected:", userId);

    socket.on("disconnect", () => {

        console.log("User disconnected:", userId);

    });

});

// ==============================
// Start Server
// ==============================

require("./groups")(app, io, requireLogin);
require("./groupAvatars")(app, io, requireLogin);
require("./business")(app, requireLogin, io);

require("./groupMessages")(app, io, requireLogin);

require("./groupAdmin")(app, io, requireLogin);

require("./profiles")(app, io, requireLogin);

require("./presence")(app, io, requireLogin);

require("./media")(app, io, requireLogin);

require("./voice")(app, io, requireLogin);

require("./reactions")(app, io, requireLogin);

require("./stickers")(app, io, requireLogin);

require("./stickerMessages")(app, io, requireLogin);

require("./messageActions")(app, io, requireLogin);

require("./replyPin")(app, io, requireLogin);

require("./forward")(app, io, requireLogin);

require("./typing")(app, io, requireLogin);

require("./readReceipts")(app, io, requireLogin);

require("./notifications")(app, io, requireLogin);

require("./unread")(app, io, requireLogin);

require("./notificationMute")(app, io, requireLogin);

require("./creatorPanel")(app, io, requireLogin);

require("./creatorUsers")(app, io, requireLogin);

require("./creatorActions")(app, io, requireLogin);


    globalBan.registerRoutes(
        app,
        io,
        requireLogin
    );

    

    // ACCOUNT ACCESS STATUS V1

    app.get("/account-access-status", (req, res) => {

        try {

            res.set("Cache-Control", "no-store");

            const sessionUser = req.session.user;

            const accountId =
                req.session.banNoticeId ||
                sessionUser?.id;

            if (!accountId) {

                return res.json({

                    banned: false,

                    authenticated: false,

                    sessionExpired: false
                });
            }

            const ban =
                globalBan.getActiveBan(accountId);

            if (ban) {

                return res.json({

                    banned: true,

                    ban
                });
            }

            const access = sessionUser
                ? globalBan.checkSession(sessionUser)
                : "unauthorized";

            const expired =
                Boolean(req.session.banNoticeId) ||
                access === "expired";

            if (req.session.banNoticeId) {

                delete req.session.banNoticeId;
            }

            return res.json({

                banned: false,

                expired,

                authenticated:
                    access === "allowed",

                sessionExpired:
                    access === "expired"
            });

        } catch (error) {

            console.error(
                "Account Access Error:",
                error
            );

            res.status(500).json({

                message: "تعذر التحقق من الحساب"
            });
        }
    });

    
require("./announcements")(app, io, requireLogin);

require("./creatorLogs")(app, io, requireLogin);



// ==============================
// Maintenance Routes
// ==============================

maintenance.registerRoutes(
    app,
    io,
    requireLogin
);


// =====================================
// DESIGNERS HOSTING CONFIG
// =====================================

const designersPort = Number(
    process.env.PORT || 3000
);

const designersHost =
    process.env.IP ||
    process.env.HOST ||
    "127.0.0.1";

if (
    !Number.isInteger(designersPort) ||
    designersPort < 1 ||
    designersPort > 65535
) {
    throw new Error("Invalid server port");
}

console.log("Hosting configuration ready");
console.log("Host:", designersHost);
console.log("Port:", designersPort);

server.listen(designersPort, designersHost, () => {

    console.log("================================");
    console.log("DESIGNERS SERVER");
    console.log("Role System Enabled");
    console.log("http://localhost:3000");
    console.log("================================");

});