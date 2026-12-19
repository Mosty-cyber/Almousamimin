const Database = require("better-sqlite3");

const db = new Database("designers.db");

db.pragma("foreign_keys = ON");

// ==============================
// Users Table
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fullname TEXT NOT NULL,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

// ==============================
// Messages Table
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL,
        receiver_id INTEGER NOT NULL,
        message TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (sender_id) REFERENCES users(id),
        FOREIGN KEY (receiver_id) REFERENCES users(id)
    )
`);

db.exec(`
    CREATE INDEX IF NOT EXISTS messages_users
    ON messages(sender_id, receiver_id, id)
`);

// ==============================
// Global Roles Table
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS global_roles (

        user_id INTEGER PRIMARY KEY,

        role TEXT NOT NULL DEFAULT 'member',

        assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

        CHECK (
            role IN (
                'creator',
                'owner',
                'superadmin',
                'admin',
                'moderator',
                'assistant',
                'vip',
                'member'
            )
        ),

        CHECK (
            role != 'creator' OR user_id = 1
        )
    )
`);

// ==============================
// Groups Table
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS groups (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        name TEXT NOT NULL,

        description TEXT DEFAULT '',

        image TEXT,

        owner_id INTEGER NOT NULL,

        invite_code TEXT UNIQUE,

        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (owner_id) REFERENCES users(id)

    )
`);

// ==============================
// Group Members
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS group_members (

        group_id INTEGER NOT NULL,

        user_id INTEGER NOT NULL,

        role TEXT NOT NULL DEFAULT 'member',

        muted INTEGER DEFAULT 0,

        joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        PRIMARY KEY (group_id, user_id),

        FOREIGN KEY (group_id) REFERENCES groups(id)
        ON DELETE CASCADE,

        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE,

        CHECK (
            role IN (
                'owner',
                'superadmin',
                'admin',
                'moderator',
                'assistant',
                'vip',
                'member'
            )
        )

    )
`);

// ==============================
// Group Messages
// ==============================

db.exec(`
    CREATE TABLE IF NOT EXISTS group_messages (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        group_id INTEGER NOT NULL,

        sender_id INTEGER NOT NULL,

        message TEXT NOT NULL,

        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (group_id) REFERENCES groups(id)
        ON DELETE CASCADE,

        FOREIGN KEY (sender_id) REFERENCES users(id)

    )
`);

// ==============================
// Assign Member Role
// ==============================

db.exec(`
    INSERT OR IGNORE INTO global_roles (user_id, role)

    SELECT id, 'member' FROM users
`);

// Automatically assign new users

db.exec(`
    CREATE TRIGGER IF NOT EXISTS new_user_role

    AFTER INSERT ON users

    BEGIN

        INSERT OR IGNORE INTO global_roles
        (user_id, role)

        VALUES (NEW.id, 'member');

    END;
`);

console.log("Database connected successfully");

console.log("Roles system ready");

console.log("Groups system ready");

module.exports = db;