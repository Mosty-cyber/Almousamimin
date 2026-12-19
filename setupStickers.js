const db = require("./database");

async function setupStickers() {

    // ==============================
    // Database Backup
    // ==============================

    const backupName =
        "designers-before-stickers-" +
        Date.now() +
        ".db";

    await db.backup(backupName);

    console.log("Database backup created");

    const setup = db.transaction(() => {

        // ==============================
        // Sticker Packs
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS sticker_packs (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                owner_id INTEGER NOT NULL,

                name TEXT NOT NULL,

                description TEXT DEFAULT '',

                share_code TEXT UNIQUE NOT NULL,

                is_official INTEGER NOT NULL DEFAULT 0,

                is_public INTEGER NOT NULL DEFAULT 0,

                created_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (owner_id)
                REFERENCES users(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Stickers
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS stickers (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                pack_id INTEGER NOT NULL,

                uploader_id INTEGER NOT NULL,

                filename TEXT UNIQUE NOT NULL,

                emoji TEXT DEFAULT '',

                is_animated INTEGER DEFAULT 0,

                created_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (pack_id)
                REFERENCES sticker_packs(id)
                ON DELETE CASCADE,

                FOREIGN KEY (uploader_id)
                REFERENCES users(id)

            )

        `);

        // ==============================
        // Installed Sticker Packs
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS user_sticker_packs (

                user_id INTEGER NOT NULL,

                pack_id INTEGER NOT NULL,

                installed_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (user_id, pack_id),

                FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE,

                FOREIGN KEY (pack_id)
                REFERENCES sticker_packs(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Favorite Stickers
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS favorite_stickers (

                user_id INTEGER NOT NULL,

                sticker_id INTEGER NOT NULL,

                created_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (user_id, sticker_id),

                FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE,

                FOREIGN KEY (sticker_id)
                REFERENCES stickers(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Recently Used Stickers
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS recent_stickers (

                user_id INTEGER NOT NULL,

                sticker_id INTEGER NOT NULL,

                used_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (user_id, sticker_id),

                FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE,

                FOREIGN KEY (sticker_id)
                REFERENCES stickers(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Sticker Messages
        // ==============================

        db.exec(`

            CREATE TABLE IF NOT EXISTS sticker_messages (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                sticker_id INTEGER,

                private_message_id INTEGER UNIQUE,

                group_message_id INTEGER UNIQUE,

                created_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                CHECK (

                    (
                        private_message_id IS NOT NULL
                        AND group_message_id IS NULL
                    )

                    OR

                    (
                        private_message_id IS NULL
                        AND group_message_id IS NOT NULL
                    )

                ),

                FOREIGN KEY (sticker_id)
                REFERENCES stickers(id)
                ON DELETE SET NULL,

                FOREIGN KEY (private_message_id)
                REFERENCES messages(id)
                ON DELETE CASCADE,

                FOREIGN KEY (group_message_id)
                REFERENCES group_messages(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Performance Indexes
        // ==============================

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            stickers_pack_index

            ON stickers(pack_id)

        `);

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            sticker_owner_index

            ON sticker_packs(owner_id)

        `);

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            recent_stickers_index

            ON recent_stickers(user_id, used_at)

        `);

    });

    setup();

    // ==============================
    // Check Tables
    // ==============================

    const tables = [

        "sticker_packs",

        "stickers",

        "user_sticker_packs",

        "favorite_stickers",

        "recent_stickers",

        "sticker_messages"

    ];

    console.log("================================");

    tables.forEach(table => {

        const result = db.prepare(`

            SELECT name

            FROM sqlite_master

            WHERE type = 'table'

            AND name = ?

        `).get(table);

        console.log(

            table + ": " +

            (result ? "READY" : "ERROR")

        );

    });

    console.log("================================");
    console.log("STICKER DATABASE READY");
    console.log("================================");

}

setupStickers().catch(error => {

    console.error("STICKER SETUP ERROR:");

    console.error(error);

    process.exitCode = 1;

});