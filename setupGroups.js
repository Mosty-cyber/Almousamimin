const db = require("./database");

db.pragma("foreign_keys = ON");

// ==============================
// Setup Groups
// ==============================

const setupGroups = db.transaction(() => {

    // Groups Table

    db.exec(`
        CREATE TABLE IF NOT EXISTS groups (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            name TEXT NOT NULL,

            description TEXT DEFAULT '',

            image TEXT DEFAULT NULL,

            owner_id INTEGER NOT NULL,

            invite_code TEXT UNIQUE NOT NULL,

            created_at DATETIME
            DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (owner_id)
            REFERENCES users(id)

        )
    `);

    // Group Members Table

    db.exec(`
        CREATE TABLE IF NOT EXISTS group_members (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            group_id INTEGER NOT NULL,

            user_id INTEGER NOT NULL,

            role TEXT NOT NULL DEFAULT 'member',

            is_muted INTEGER DEFAULT 0,

            muted_until DATETIME DEFAULT NULL,

            joined_at DATETIME
            DEFAULT CURRENT_TIMESTAMP,

            UNIQUE(group_id, user_id),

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
            ),

            FOREIGN KEY (group_id)
            REFERENCES groups(id)
            ON DELETE CASCADE,

            FOREIGN KEY (user_id)
            REFERENCES users(id)
            ON DELETE CASCADE

        )
    `);

    // Group Messages Table

    db.exec(`
        CREATE TABLE IF NOT EXISTS group_messages (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            group_id INTEGER NOT NULL,

            sender_id INTEGER NOT NULL,

            message TEXT NOT NULL,

            is_pinned INTEGER DEFAULT 0,

            created_at DATETIME
            DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (group_id)
            REFERENCES groups(id)
            ON DELETE CASCADE,

            FOREIGN KEY (sender_id)
            REFERENCES users(id)

        )
    `);

    // Banned Members Table

    db.exec(`
        CREATE TABLE IF NOT EXISTS group_bans (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            group_id INTEGER NOT NULL,

            user_id INTEGER NOT NULL,

            banned_by INTEGER NOT NULL,

            reason TEXT DEFAULT '',

            banned_at DATETIME
            DEFAULT CURRENT_TIMESTAMP,

            UNIQUE(group_id, user_id),

            FOREIGN KEY (group_id)
            REFERENCES groups(id)
            ON DELETE CASCADE,

            FOREIGN KEY (user_id)
            REFERENCES users(id)
            ON DELETE CASCADE,

            FOREIGN KEY (banned_by)
            REFERENCES users(id)

        )
    `);

    // Group Activity Logs

    db.exec(`
        CREATE TABLE IF NOT EXISTS group_logs (

            id INTEGER PRIMARY KEY AUTOINCREMENT,

            group_id INTEGER NOT NULL,

            admin_id INTEGER NOT NULL,

            target_id INTEGER,

            action TEXT NOT NULL,

            details TEXT DEFAULT '',

            created_at DATETIME
            DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (group_id)
            REFERENCES groups(id)
            ON DELETE CASCADE,

            FOREIGN KEY (admin_id)
            REFERENCES users(id),

            FOREIGN KEY (target_id)
            REFERENCES users(id)

        )
    `);

    // Only One Owner Per Group

    db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS
        unique_group_owner

        ON group_members(group_id)

        WHERE role = 'owner'
    `);

    // Messages Index

    db.exec(`
        CREATE INDEX IF NOT EXISTS
        group_messages_index

        ON group_messages(group_id, id)
    `);

    // Members Index

    db.exec(`
        CREATE INDEX IF NOT EXISTS
        group_members_index

        ON group_members(user_id, group_id)
    `);

});

// Run Setup

setupGroups();

// Display Tables

const tables = db.prepare(`
    SELECT name
    FROM sqlite_master
    WHERE type = 'table'
    AND name NOT LIKE 'sqlite_%'
    ORDER BY name
`).all();

console.table(tables);

console.log("================================");
console.log("GROUP SYSTEM CREATED SUCCESSFULLY");
console.log("Groups Table: OK");
console.log("Group Members Table: OK");
console.log("Group Messages Table: OK");
console.log("Group Bans Table: OK");
console.log("Group Logs Table: OK");
console.log("================================");