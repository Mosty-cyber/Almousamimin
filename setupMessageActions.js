const db = require("./database");

async function setupMessageActions() {

    // ==============================
    // Database Backup
    // ==============================

    const backupName =
        "designers-before-actions-" +
        Date.now() +
        ".db";

    await db.backup(backupName);

    console.log("Database backup created");

    // ==============================
    // Update Message Tables
    // ==============================

    const tables = [

        "messages",

        "group_messages"

    ];

    const update = db.transaction(() => {

        for (const table of tables) {

            const columns = db.prepare(

                `PRAGMA table_info(${table})`

            ).all();

            const names = columns.map(

                column => column.name

            );

            // Edited Message

            if (!names.includes("edited_at")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN edited_at
                    DATETIME DEFAULT NULL

                `);

                console.log(
                    table + ": edited_at added"
                );

            }

            // Deleted Message

            if (!names.includes("is_deleted")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN is_deleted
                    INTEGER NOT NULL DEFAULT 0

                `);

                console.log(
                    table + ": is_deleted added"
                );

            }

            // Deleted By

            if (!names.includes("deleted_by")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN deleted_by
                    INTEGER DEFAULT NULL

                `);

                console.log(
                    table + ": deleted_by added"
                );

            }

            // Deleted Time

            if (!names.includes("deleted_at")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN deleted_at
                    DATETIME DEFAULT NULL

                `);

                console.log(
                    table + ": deleted_at added"
                );

            }

            // Reply To Message

            if (!names.includes("reply_to")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN reply_to
                    INTEGER DEFAULT NULL

                `);

                console.log(
                    table + ": reply_to added"
                );

            }

            // Forwarded Message

            if (!names.includes("is_forwarded")) {

                db.exec(`

                    ALTER TABLE ${table}

                    ADD COLUMN is_forwarded
                    INTEGER NOT NULL DEFAULT 0

                `);

                console.log(
                    table + ": is_forwarded added"
                );

            }

        }

        // ==============================
        // Group Pinned Messages
        // ==============================

        const groupColumns = db.prepare(`

            PRAGMA table_info(group_messages)

        `).all();

        const hasPinned = groupColumns.some(

            column => column.name === "is_pinned"

        );

        if (!hasPinned) {

            db.exec(`

                ALTER TABLE group_messages

                ADD COLUMN is_pinned
                INTEGER NOT NULL DEFAULT 0

            `);

            console.log("Pinned messages column added");

        }

        // ==============================
        // Reply Indexes
        // ==============================

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            private_reply_index

            ON messages(reply_to)

        `);

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            group_reply_index

            ON group_messages(reply_to)

        `);

    });

    update();

    console.log("================================");

    for (const table of tables) {

        const columns = db.prepare(

            `PRAGMA table_info(${table})`

        ).all();

        console.log(

            table + " => " +

            columns.map(
                column => column.name
            ).join(", ")

        );

    }

    console.log("================================");
    console.log("MESSAGE ACTIONS DATABASE READY");
    console.log("Editing Columns: Ready");
    console.log("Deletion Columns: Ready");
    console.log("Reply Columns: Ready");
    console.log("Forwarding Columns: Ready");
    console.log("Pinning Columns: Ready");
    console.log("================================");

}

setupMessageActions().catch(error => {

    console.error("SETUP ERROR:");

    console.error(error);

    process.exitCode = 1;

});