const db = require("./database");

async function setupReactions() {

    // ==============================
    // Database Backup
    // ==============================

    const backup =
        "designers-before-reactions-" +
        Date.now() +
        ".db";

    await db.backup(backup);

    console.log("Database backup created");

    // ==============================
    // Create Reactions Table
    // ==============================

    const setup = db.transaction(() => {

        db.exec(`

            CREATE TABLE IF NOT EXISTS reactions (

                id INTEGER PRIMARY KEY AUTOINCREMENT,

                user_id INTEGER NOT NULL,

                private_message_id INTEGER,

                group_message_id INTEGER,

                emoji TEXT NOT NULL,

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

                FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE,

                FOREIGN KEY (private_message_id)
                REFERENCES messages(id)
                ON DELETE CASCADE,

                FOREIGN KEY (group_message_id)
                REFERENCES group_messages(id)
                ON DELETE CASCADE

            )

        `);

        // One Reaction Per Private Message

        db.exec(`

            CREATE UNIQUE INDEX IF NOT EXISTS
            unique_private_reaction

            ON reactions(
                user_id,
                private_message_id
            )

            WHERE private_message_id IS NOT NULL

        `);

        // One Reaction Per Group Message

        db.exec(`

            CREATE UNIQUE INDEX IF NOT EXISTS
            unique_group_reaction

            ON reactions(
                user_id,
                group_message_id
            )

            WHERE group_message_id IS NOT NULL

        `);

        // Performance Indexes

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            private_reactions_index

            ON reactions(private_message_id)

        `);

        db.exec(`

            CREATE INDEX IF NOT EXISTS
            group_reactions_index

            ON reactions(group_message_id)

        `);

    });

    setup();

    console.log("================================");
    console.log("REACTIONS DATABASE READY");
    console.log("Private Reactions: Ready");
    console.log("Group Reactions: Ready");
    console.log("Reaction Indexes: Ready");
    console.log("================================");

}

setupReactions().catch(error => {

    console.error(error);

    process.exitCode = 1;

});