const roles = {

    creator: {
        name: "THE CREATOR",
        level: 100,
        color: "#FFD700",
        icon: "🦅"
    },

    owner: {
        name: "المالك",
        level: 90,
        color: "#FF3131",
        icon: "👑"
    },

    superadmin: {
        name: "المدير العام",
        level: 80,
        color: "#B026FF",
        icon: "💎"
    },

    admin: {
        name: "المدير",
        level: 70,
        color: "#008CFF",
        icon: "🛡️"
    },

    moderator: {
        name: "المشرف",
        level: 60,
        color: "#FF8800",
        icon: "⚔️"
    },

    assistant: {
        name: "المساعد",
        level: 50,
        color: "#00FF88",
        icon: "🔰"
    },

    vip: {
        name: "المميز",
        level: 40,
        color: "#FFE600",
        icon: "⭐"
    },

    member: {
        name: "العضو",
        level: 10,
        color: "#FFFFFF",
        icon: "👤"
    }

};

// Check Role Permissions

function canChangeRole(actor, target, newRole) {

    if (!actor || !target || typeof newRole !== "string" || target.id === 1 ||
        (actor.role === "creator" && actor.id !== 1)) {
        return false;
    }

    if (!Object.hasOwn(roles, actor.role) ||
        !Object.hasOwn(roles, target.role) ||
        !Object.hasOwn(roles, newRole)) {

        return false;
    }

    const actorRole = roles[actor.role];
    const targetRole = roles[target.role];
    const requestedRole = roles[newRole];

    // Cannot change your own role

    if (actor.id === target.id) {
        return false;
    }

    // Protect the creator

    if (target.role === "creator") {
        return false;
    }

    // Nobody can assign creator

    if (newRole === "creator") {
        return false;
    }

    // Only admin and higher can assign roles

    if (actorRole.level < 70) {
        return false;
    }

    // Cannot control equal or higher ranks

    if (targetRole.level >= actorRole.level) {
        return false;
    }

    // Cannot give equal or higher ranks

    if (requestedRole.level >= actorRole.level) {
        return false;
    }

    return true;
}

// Get available roles

function getAvailableRoles(actor, target) {

    return Object.keys(roles).filter(role => {

        return canChangeRole(actor, target, role);

    });

}

module.exports = {

    roles,
    canChangeRole,
    getAvailableRoles

};