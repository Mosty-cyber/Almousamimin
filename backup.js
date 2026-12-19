const fs = require("fs");
const path = require("path");
const os = require("os");
const Database = require("better-sqlite3");

const databasePath = path.join(
    __dirname,
    "designers.db"
);

const uploadsPath = path.join(
    __dirname,
    "uploads"
);

const backupRoot = path.join(
    os.homedir(),
    "Designers-Backups"
);

const interval = 24 * 60 * 60 * 1000;

let running = false;

async function createBackup() {

    if (running) return;

    running = true;

    let db;
    let verification;

    try {

        console.log("==============================");
        console.log("STARTING DESIGNERS BACKUP");
        console.log("==============================");

        if (!fs.existsSync(databasePath)) {
            throw new Error("Database not found");
        }

        if (!fs.existsSync(uploadsPath)) {
            throw new Error("Uploads folder not found");
        }

        fs.mkdirSync(backupRoot, {
            recursive: true,
            mode: 0o700
        });

        const timestamp = new Date()
            .toISOString()
            .replace(/[:.]/g, "-");

        const destination = path.join(
            backupRoot,
            "Backup-" + timestamp
        );

        const temporary = destination + ".partial";

        fs.mkdirSync(temporary, {
            mode: 0o700
        });

        const databaseBackup = path.join(
            temporary,
            "designers.db"
        );

        db = new Database(databasePath, {
            readonly: true,
            fileMustExist: true
        });

        await db.backup(databaseBackup);

        db.close();
        db = null;

        console.log("Database backup: SUCCESS");

        fs.cpSync(
            uploadsPath,
            path.join(temporary, "uploads"),
            {
                recursive: true,
                dereference: false,
                filter: source => {
                    if (fs.lstatSync(source).isSymbolicLink()) {
                        throw new Error(
                            "Symbolic link detected in uploads"
                        );
                    }

                    return true;
                }
            }
        );

        console.log("Uploads backup: SUCCESS");

        verification = new Database(
            databaseBackup,
            {
                readonly: true,
                fileMustExist: true
            }
        );

        const integrity = verification.pragma(
            "integrity_check",
            { simple: true }
        );

        if (integrity !== "ok") {
            throw new Error(
                "Database integrity check failed"
            );
        }

        const users = verification.prepare(
            "SELECT COUNT(*) AS total FROM users"
        ).get();

        const messages = verification.prepare(
            "SELECT COUNT(*) AS total FROM messages"
        ).get();

        const groups = verification.prepare(
            "SELECT COUNT(*) AS total FROM groups"
        ).get();

        verification.close();
        verification = null;

        const report = {
            createdAt: new Date().toISOString(),
            databaseIntegrity: integrity,
            users: users.total,
            messages: messages.total,
            groups: groups.total
        };

        fs.writeFileSync(
            path.join(temporary, "backup-info.json"),
            JSON.stringify(report, null, 4),
            { mode: 0o600 }
        );

        fs.renameSync(temporary, destination);

        console.log("Database integrity: OK");
        console.log("Users:", users.total);
        console.log("Messages:", messages.total);
        console.log("Groups:", groups.total);

        console.log("==============================");
        console.log("BACKUP COMPLETED SUCCESSFULLY");
        console.log("Location:", destination);
        console.log("==============================");

        return true;

    } catch (error) {

        console.error(
            "BACKUP FAILED:",
            error.message
        );

        return false;

    } finally {

        if (db && db.open) db.close();

        if (verification && verification.open) {
            verification.close();
        }

        running = false;
    }
}

if (require.main === module) {

    if (process.argv.includes("--auto")) {

        console.log("AUTOMATIC BACKUP ENABLED");
        console.log("Interval: 24 hours");

        createBackup();

        setInterval(createBackup, interval);

    } else {

        createBackup().then(success => {
            if (!success) process.exitCode = 1;
        });
    }
}

module.exports = createBackup;
