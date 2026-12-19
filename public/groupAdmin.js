(() => {

    const adminDialog =
        document.createElement("dialog");

    adminDialog.className = "admin-dialog";

    document.body.appendChild(adminDialog);

    // Create Button

    function button(text, action, type = "") {

        const btn = document.createElement("button");

        btn.type = "button";

        btn.className = "admin-action " + type;

        btn.textContent = text;

        btn.addEventListener("click", action);

        adminDialog.appendChild(btn);

        return btn;

    }

    // Close Button

    function addCloseButton() {

        const close = document.createElement("button");

        close.className = "admin-close";

        close.textContent = "إغلاق";

        close.onclick = () => adminDialog.close();

        adminDialog.appendChild(close);

    }

    // Open Dialog

    function openDialog(title) {

        adminDialog.replaceChildren();

        const heading = document.createElement("h2");

        heading.textContent = title;

        adminDialog.appendChild(heading);

        if (!adminDialog.open) {

            adminDialog.showModal();

        }

    }

    // Execute Action

    async function executeAction(
        groupId,
        userId,
        action,
        extra = {}
    ) {

        const buttons =
            adminDialog.querySelectorAll("button");

        buttons.forEach(btn => btn.disabled = true);

        try {

            const result = await request(
                "/group-admin-action",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        groupId,
                        userId,
                        action,
                        ...extra

                    })

                }
            );

            adminDialog.close();

            alert(result.message);

            if (window.refreshGroupInfo) {

                await window.refreshGroupInfo(groupId);

            }

        } catch (error) {

            alert(error.message);

        } finally {

            buttons.forEach(btn => btn.disabled = false);

        }

    }

    // Change Role

    function showRoleOptions(groupId, target, roles) {

        openDialog("👑 تغيير رتبة العضو");

        const name = document.createElement("p");

        name.textContent = target.fullname;

        adminDialog.appendChild(name);

        const select = document.createElement("select");

        roles.forEach(role => {

            const option = document.createElement("option");

            option.value = role.key;

            option.textContent =
                role.icon + " " + role.name;

            option.selected = role.key === target.role;

            select.appendChild(option);

        });

        adminDialog.appendChild(select);

        button("حفظ الرتبة", () => {

            executeAction(
                groupId,
                target.id,
                "role",
                { role: select.value }
            );

        }, "gold");

        addCloseButton();

    }

    // Manage Member

    window.manageGroupMember = async function (
        groupId,
        userId
    ) {

        try {

            const data = await request(
                "/group-admin/" + groupId + "/" + userId
            );

            if (!data.canManage) {

                alert("ليس لديك صلاحية التحكم بهذا العضو");

                return;

            }

            const target = data.target;

            openDialog(target.fullname);

            const username = document.createElement("p");

            username.textContent = "@" + target.username;

            adminDialog.appendChild(username);

            // Roles

            if (data.canChangeRole) {

                button("👑 تغيير الرتبة", () => {

                    showRoleOptions(
                        groupId,
                        target,
                        data.availableRoles
                    );

                }, "gold");

            }

            // Mute Options

            const durations = [

                { time: 5, name: "🔇 كتم 5 دقائق" },

                { time: 60, name: "🔇 كتم لمدة ساعة" },

                { time: 1440, name: "🔇 كتم لمدة 24 ساعة" },

                { time: 0, name: "🔇 كتم دائم" }

            ];

            durations.forEach(duration => {

                button(duration.name, () => {

                    executeAction(

                        groupId,
                        userId,
                        "mute",

                        {
                            minutes: duration.time
                        }

                    );

                });

            });

            if (target.muted) {

                button("🔊 فك الكتم", () => {

                    executeAction(
                        groupId,
                        userId,
                        "unmute"
                    );

                }, "success");

            }

            // Kick

            button("🚪 طرد من المجموعة", () => {

                if (confirm("هل تريد طرد هذا العضو؟")) {

                    executeAction(
                        groupId,
                        userId,
                        "kick"
                    );

                }

            }, "danger");

            // Ban

            button("🚫 حظر من المجموعة", () => {

                const reason = prompt(
                    "أدخل سبب الحظر"
                );

                if (reason === null) return;

                if (confirm("هل تريد تأكيد الحظر؟")) {

                    executeAction(

                        groupId,
                        userId,
                        "ban",

                        { reason }

                    );

                }

            }, "danger");

            addCloseButton();

        } catch (error) {

            alert(error.message);

        }

    };

    // Banned Users

    window.showBannedMembers = async function (groupId) {

        try {

            const users = await request(
                "/group-bans/" + groupId
            );

            openDialog("🚫 الأعضاء المحظورون");

            if (users.length === 0) {

                const empty = document.createElement("p");

                empty.textContent =
                    "لا يوجد أعضاء محظورون";

                adminDialog.appendChild(empty);

            }

            users.forEach(user => {

                button(

                    "فك الحظر عن " + user.fullname,

                    () => {

                        if (confirm("هل تريد فك الحظر؟")) {

                            executeAction(
                                groupId,
                                user.id,
                                "unban"
                            );

                        }

                    },

                    "success"

                );

            });

            addCloseButton();

        } catch (error) {

            alert(error.message);

        }

    };

    // Add Management Button

    window.addManagementButton = async function (
        row,
        groupId,
        userId
    ) {

        try {

            const data = await request(
                "/group-admin/" + groupId + "/" + userId
            );

            if (!data.canManage) return;

            const manage = document.createElement("button");

            manage.className = "manage-member";

            manage.type = "button";

            manage.textContent = "إدارة";

            manage.onclick = () => {

                window.manageGroupMember(groupId, userId);

            };

            row.appendChild(manage);

        } catch (error) {

            console.error(error);

        }

    };

    console.log("Group Administration Interface Ready");

})();