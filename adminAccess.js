// Accept users rows only. A group owner has no site-wide privileges.
function isManager(user) {
    return !!user && (user.id === 1
        ? user.role === "creator"
        : Number.isSafeInteger(user.id) && user.id > 1 && user.role === "owner");
}

function protectedAccount(actor, target) {
    return !actor || !target || target.id === 1 || actor.id === target.id ||
        target.role === "creator" || (target.role === "owner" && actor.role !== "creator");
}

// Call inside the same transaction as the audit entry.
function storeRole(db, id, role) {
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
    db.prepare(`INSERT INTO global_roles(user_id,role) VALUES (?,?)
        ON CONFLICT(user_id) DO UPDATE SET role=excluded.role, assigned_at=CURRENT_TIMESTAMP`)
        .run(id, role);
}
module.exports = { isManager, protectedAccount, storeRole };
