const db = require("./database");

async function setupMedia() {

    // ==============================
    // Database Backup
    // ==============================

    const backupName =
        "designers-before-media-" +
        Date.now() +
        ".db";

    await db.backup(backupName);

    console.log("Database backup created");

    // ==============================
    // Create Media Tables
    // ==============================

    const setup = db.transaction(() => {

        db.exec(`

            CREATE TABLE IF NOT EXISTS attachments (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                sender_id INTEGER NOT NULL,

                private_message_id INTEGER,

                group_message_id INTEGER,

                original_name TEXT NOT NULL,

                stored_name TEXT UNIQUE NOT NULL,

                file_type TEXT NOT NULL,

                mime_type TEXT NOT NULL,

                file_size INTEGER NOT NULL,

                created_at DATETIME
                DEFAULT CURRENT_TIMESTAMP,

                CHECK (
                    file_type IN (
                        'image',
                        'video',
                        'document',
                        'audio'
                    )
                ),

                CHECK (
                    file_size > 0
                ),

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

                FOREIGN KEY (sender_id)
                REFERENCES users(id),

                FOREIGN KEY (private_message_id)
                REFERENCES messages(id)
                ON DELETE CASCADE,

                FOREIGN KEY (group_message_id)
                REFERENCES group_messages(id)
                ON DELETE CASCADE

            )

        `);

        // ==============================
        // Private Messages Index
        // ==============================

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            attachment_private_index

            ON attachments(private_message_id)

        `);

        // ==============================
        // Group Messages Index
        // ==============================

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            attachment_group_index

            ON attachments(group_message_id)

        `);

        // ==============================
        // Sender Index
        // ==============================

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            attachment_sender_index

            ON attachments(sender_id)

        `);

    });

    setup();

    // ==============================
    // Check Results
    // ==============================

    const tables = [

        "messages",
        "group_messages",
        "group_members",
        "attachments"

    ];

    for (const table of tables) {

        const columns = db.prepare(

            "PRAGMA table_info(" + table + ")"

        ).all();

        console.log(

            table + " => " +

            columns.map(
                column => column.name
            ).join(", ")

        );

    }

    console.log("================================");
    console.log("MEDIA DATABASE READY");
    console.log("Attachments Table: Ready");
    console.log("Private Attachments Index: Ready");
    console.log("Group Attachments Index: Ready");
    console.log("================================");

}

setupMedia().catch(error => {

    console.error("MEDIA SETUP ERROR:");

    console.error(error);

    process.exitCode = 1;

});