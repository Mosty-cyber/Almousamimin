const db = require("./database");

function getActivePlan(userId) {
    const member = db.prepare(`
        SELECT plan, expires_at
        FROM business_memberships
        WHERE user_id = ?
    `).get(userId);

    if (!member || member.expires_at <= Date.now()) {
        return "free";
    }

    return member.plan;
}

function canUsePremiumSticker(userId, requiredPlan) {
    const user = db.prepare(
        "SELECT id, role FROM users WHERE id = ?"
    ).get(userId);

    if (user && user.id === 1 && user.role === "creator") {
        return true;
    }

    const plan = getActivePlan(userId);

    if (requiredPlan === "free") return true;

    if (requiredPlan === "vip") {
        return plan === "vip" || plan === "premium";
    }

    if (requiredPlan === "premium") {
        return plan === "premium";
    }

    return false;
}

module.exports = {
    getActivePlan,
    canUsePremiumSticker
};
