const db = require("./database");

async function setupProfiles() {

    // Backup Database

    const backupName =
        "designers-before-profiles-" +
        Date.now() +
        ".db";

    await db.backup(backupName);

    console.log("Database backup created");

    // Existing Columns

    const columns = db.prepare(`
        PRAGMA table_info(users)
    `).all();

    const names = columns.map(
        column => column.name
    );

    // Update Database

    const updateDatabase = db.transaction(() => {

        // Profile Picture

        if (!names.includes("avatar")) {

            db.exec(`
                ALTER TABLE users
                ADD COLUMN avatar TEXT DEFAULT NULL
            `);

            console.log("Avatar column added");

        }

        // Biography

        if (!names.includes("bio")) {

            db.exec(`
                ALTER TABLE users
                ADD COLUMN bio TEXT DEFAULT ''
            `);

            console.log("Bio column added");

        }

        // Last Seen

        if (!names.includes("last_seen")) {

            db.exec(`
                ALTER TABLE users
                ADD COLUMN last_seen DATETIME DEFAULT NULL
            `);

            console.log("Last seen column added");

        }

        // Profile Privacy

        if (!names.includes("show_last_seen")) {

            db.exec(`
                ALTER TABLE users
                ADD COLUMN show_last_seen
                INTEGER NOT NULL DEFAULT 1
            `);

            console.log("Privacy column added");

        }

        // Profile Update Time

        if (!names.includes("updated_at")) {

            db.exec(`
                ALTER TABLE users
                ADD COLUMN updated_at DATETIME DEFAULT NULL
            `);

            console.log("Updated at column added");

        }

    });

    updateDatabase();

    // Check Results

    const updatedColumns = db.prepare(`
        PRAGMA table_info(users)
    `).all();

    console.table(

        updatedColumns.map(column => ({

            name: column.name,
            type: column.type

        }))

    );

    console.log("================================");
    console.log("PROFILE DATABASE READY");
    console.log("Avatar Storage: Ready");
    console.log("Biography Storage: Ready");
    console.log("Last Seen Storage: Ready");
    console.log("Privacy Storage: Ready");
    console.log("================================");

}

setupProfiles().catch(error => {

    console.error("PROFILE SETUP ERROR:");

    console.error(error);

    process.exitCode = 1;

});