(function () {

    let selectedUser = null;
    let selectedRole = null;
    let saving = false;
    let requestVersion = 0;

    const dialog = document.createElement("dialog");

    dialog.className = "creator-action-dialog";

    dialog.innerHTML = `

        <div class="action-header">

            <h2>👑 إدارة المستخدم</h2>

            <button class="action-close">
                ×
            </button>

        </div>

        <div class="action-profile">

            <div
                class="action-avatar"
                id="actionAvatar"
            ></div>

            <h3 id="actionFullname"></h3>

            <p id="actionUsername"></p>

        </div>

        <div class="action-information">

            <div class="action-info-row">

                <span>رقم الحساب</span>

                <strong id="actionUserId"></strong>

            </div>

            <div class="action-info-row">

                <span>الرتبة الحالية</span>

                <strong id="actionCurrentRole"></strong>

            </div>

            <div class="action-info-row">

                <span>حالة الاتصال</span>

                <strong id="actionOnline"></strong>

            </div>

            <div class="action-info-row">

                <span>تاريخ التسجيل</span>

                <strong id="actionCreated"></strong>

            </div>

        </div>

        <h3 class="role-selection-title">
            اختر الرتبة الجديدة
        </h3>

        <div
            class="creator-role-options"
            id="creatorRoleOptions"
        ></div>

        <button
            class="save-role-btn"
            id="saveCreatorRole"
            disabled
        >
            حفظ الرتبة الجديدة
        </button>

        <div
            class="action-feedback"
            id="actionFeedback"
            role="status"
        ></div>

    `;

    document.body.appendChild(dialog);

    const avatar =
        document.getElementById("actionAvatar");

    const fullname =
        document.getElementById("actionFullname");

    const username =
        document.getElementById("actionUsername");

    const userId =
        document.getElementById("actionUserId");

    const currentRole =
        document.getElementById("actionCurrentRole");

    const online =
        document.getElementById("actionOnline");

    const created =
        document.getElementById("actionCreated");

    const options =
        document.getElementById("creatorRoleOptions");

    const saveButton =
        document.getElementById("saveCreatorRole");

    const feedback =
        document.getElementById("actionFeedback");

    function showFeedback(message, color) {

        feedback.textContent = message;
        feedback.style.color = color;
    }

    // Close dialog

    dialog.querySelector(".action-close")
        .addEventListener("click", () => {

            if (!saving) {
                dialog.close();
            }
        });

    dialog.addEventListener("cancel", event => {

        if (saving) {
            event.preventDefault();
        }
    });

    dialog.addEventListener("close", () => {

        requestVersion++;

        selectedUser = null;
        selectedRole = null;
    });

    // Display available roles

    function renderRoles(roles, user) {

        options.replaceChildren();

        roles.forEach(role => {

            const button =
                document.createElement("button");

            button.type = "button";

            button.className =
                "creator-role-option";

            button.textContent =
                role.icon + " " + role.name;

            button.style.color = role.color;

            if (role.key === user.role) {

                button.disabled = true;

                button.textContent += " ✓";
            }

            button.addEventListener("click", () => {

                if (saving) return;

                options.querySelectorAll("button")
                    .forEach(item => {

                        item.classList.remove("selected");
                    });

                button.classList.add("selected");

                selectedRole = role;

                saveButton.disabled = false;

                showFeedback(
                    "الرتبة المختارة: " + role.name,
                    role.color
                );
            });

            options.appendChild(button);
        });
    }

    // Get account details

    window.openCreatorActions = async function (id) {

        if (saving) return;

        const version = ++requestVersion;

        selectedUser = null;
        selectedRole = null;

        saveButton.disabled = true;

        options.replaceChildren();

        avatar.textContent = "…";
        fullname.textContent = "";
        username.textContent = "";
        userId.textContent = "";
        currentRole.textContent = "";
        online.textContent = "";
        created.textContent = "";

        showFeedback(
            "جاري تحميل بيانات المستخدم...",
            "#ffda75"
        );

        if (!dialog.open) {
            dialog.showModal();
        }

        try {

            const response = await fetch(
                "/creator/user-actions/" + Number(id),
                {
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (response.redirected) {
                throw new Error("يرجى تسجيل الدخول مجدداً");
            }

            const data = await response.json();

            if (version !== requestVersion) return;

            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "تعذر تحميل المستخدم"
                );
            }

            const user = data.user;

            selectedUser = user;

            window.dispatchEvent(
                new CustomEvent(
                    "creator-account-selected",
                    { detail: user }
                )
            );
        

            avatar.textContent = Array.from(
                user.fullname ||
                user.username ||
                "?"
            )[0].toUpperCase();

            fullname.textContent = user.fullname;

            username.textContent =
                "@" + user.username;

            userId.textContent = "#" + user.id;

            currentRole.textContent =
                user.roleInfo.icon +
                " " +
                user.roleInfo.name;

            currentRole.style.color =
                user.roleInfo.color;

            online.textContent = user.online
                ? "متصل الآن"
                : "غير متصل";

            online.style.color = user.online
                ? "#40e99a"
                : "#939eb0";

            created.textContent = user.createdAt
                ? user.createdAt.split(" ")[0]
                    .split("T")[0]
                : "—";

            if (user.protectedAccount) {

                showFeedback(
                    "🦅 حساب المطور محمي",
                    "#ffd700"
                );

                return;
            }

            renderRoles(data.availableRoles, user);

            showFeedback("", "#ffffff");

        } catch (error) {

            if (version !== requestVersion) return;

            showFeedback(
                error.message,
                "#ff6666"
            );
        }
    };

    // Save new role

    saveButton.addEventListener("click", async () => {

        if (
            !selectedUser ||
            !selectedRole ||
            saving
        ) {
            return;
        }

        const confirmed = confirm(

            "هل تريد تغيير رتبة " +
            selectedUser.fullname +

            "\n\nمن: " +
            selectedUser.roleInfo.name +

            "\nإلى: " +
            selectedRole.name +

            "؟"
        );

        if (!confirmed) return;

        saving = true;

        saveButton.disabled = true;

        saveButton.textContent =
            "جاري حفظ التغييرات...";

        try {

            const response = await fetch(
                "/creator/change-role",
                {
                    method: "POST",

                    credentials: "same-origin",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        targetId: selectedUser.id,

                        newRole: selectedRole.key
                    })
                }
            );

            if (response.redirected) {
                throw new Error("يرجى تسجيل الدخول مجدداً");
            }

            const data = await response.json();

            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "فشل تغيير الرتبة"
                );
            }

            showFeedback(
                "✅ تم تغيير الرتبة بنجاح",
                "#42ed9c"
            );

            currentRole.textContent =
                data.roleInfo.icon +
                " " +
                data.roleInfo.name;

            currentRole.style.color =
                data.roleInfo.color;

            window.dispatchEvent(
                new Event("creator-users-refresh")
            );

            selectedRole = null;

            options.replaceChildren();

            setTimeout(() => {

                dialog.close();

                saving = false;

            }, 1200);

        } catch (error) {

            saving = false;

            showFeedback(
                error.message,
                "#ff6666"
            );

            saveButton.disabled = false;
        }

        saveButton.textContent =
            "حفظ الرتبة الجديدة";
    });

    console.log("==============================");
    console.log("CREATOR ACTIONS INTERFACE READY");
    console.log("Role Selection: Ready");
    console.log("Role Management: Ready");
    console.log("==============================");

})();