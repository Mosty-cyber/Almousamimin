(function () {

    const dialog = document.querySelector(
        ".creator-action-dialog"
    );

    if (!dialog) {

        console.error(
            "Creator action dialog not found"
        );

        return;
    }

    let targetId = null;
    let targetName = "";
    let currentBan = null;
    let busy = false;
    let requestVersion = 0;
    let serverOffset = 0;

    const section = document.createElement("section");

    section.className = "ban-management";

    section.hidden = true;

    section.innerHTML = `

        <h3>🚫 إدارة الحظر والحساب</h3>

        <div
            id="banStatusBox"
            class="ban-status-box"
        ></div>

        <div id="banForm">

            <label for="banDuration">
                مدة الحظر
            </label>

            <select
                id="banDuration"
                class="ban-duration-select"
            >

                <option value="1h">
                    🕐 ساعة واحدة
                </option>

                <option value="24h">
                    📅 24 ساعة
                </option>

                <option value="7d">
                    🗓️ أسبوع
                </option>

                <option value="forever">
                    ⛔ حظر دائم
                </option>

            </select>

            <label for="banReason">
                سبب الحظر
            </label>

            <textarea
                id="banReason"
                class="ban-reason-input"
                placeholder="اكتب سبب الحظر هنا..."
                maxlength="300"
            ></textarea>

            <span
                class="ban-character-count"
                id="banCharacterCount"
            >
                0 / 300
            </span>

            <button
                id="banUserButton"
                class="ban-action-button ban-user-button"
                type="button"
            >
                🚫 حظر المستخدم
            </button>

        </div>

        <button
            id="unbanUserButton"
            class="ban-action-button unban-user-button"
            type="button"
            hidden
        >
            ✅ إلغاء الحظر
        </button>

        <button
            id="forceLogoutButton"
            class="ban-action-button force-logout-button"
            type="button"
        >
            🚪 تسجيل خروج من جميع الأجهزة
        </button>

        <div
            id="banActionFeedback"
            class="ban-action-feedback"
            role="status"
        ></div>
    `;

    dialog.appendChild(section);

    const statusBox =
        document.getElementById("banStatusBox");

    const banForm =
        document.getElementById("banForm");

    const duration =
        document.getElementById("banDuration");

    const reason =
        document.getElementById("banReason");

    const characterCount =
        document.getElementById("banCharacterCount");

    const banButton =
        document.getElementById("banUserButton");

    const unbanButton =
        document.getElementById("unbanUserButton");

    const logoutButton =
        document.getElementById("forceLogoutButton");

    const feedback =
        document.getElementById("banActionFeedback");

    // Character counter

    reason.addEventListener("input", () => {

        characterCount.textContent =
            reason.value.length + " / 300";
    });

    // Status messages

    function showMessage(message, color) {

        feedback.textContent = message;
        feedback.style.color = color;
    }

    // Disable buttons during requests

    function setBusy(value) {

        busy = value;

        banButton.disabled = value;
        unbanButton.disabled = value;
        logoutButton.disabled = value;

        duration.disabled = value;
        reason.disabled = value;
    }

    // Remaining ban time

    function formatRemainingTime(expiresAt) {

        if (expiresAt === null) {
            return "حظر دائم";
        }

        const remaining =
            expiresAt - (Date.now() + serverOffset);

        if (remaining <= 0) {
            return "انتهت مدة الحظر";
        }

        const seconds = Math.floor(
            remaining / 1000
        );

        const days = Math.floor(
            seconds / 86400
        );

        const hours = Math.floor(
            (seconds % 86400) / 3600
        );

        const minutes = Math.floor(
            (seconds % 3600) / 60
        );

        const secs = seconds % 60;

        const parts = [];

        if (days) {
            parts.push(days + " يوم");
        }

        if (hours) {
            parts.push(hours + " ساعة");
        }

        if (minutes) {
            parts.push(minutes + " دقيقة");
        }

        parts.push(secs + " ثانية");

        return parts.join(" و ");
    }

    // Update account status

    function renderBanStatus() {

        if (
            currentBan &&
            currentBan.expiresAt !== null &&
            currentBan.expiresAt <=
                Date.now() + serverOffset
        ) {
            currentBan = null;
        }

        if (currentBan) {

            statusBox.className =
                "ban-status-box banned-account";

            statusBox.textContent =
                "🚫 الحساب محظور" +
                "\nالسبب: " +
                currentBan.reason +
                "\nالمدة المتبقية: " +
                formatRemainingTime(
                    currentBan.expiresAt
                );

            banForm.hidden = true;
            unbanButton.hidden = false;
            logoutButton.hidden = true;

        } else {

            statusBox.className =
                "ban-status-box active-account";

            statusBox.textContent =
                "✅ الحساب غير محظور";

            banForm.hidden = false;
            unbanButton.hidden = true;
            logoutButton.hidden = false;
        }
    }

    // Load account ban information

    async function loadBanStatus(id, name) {

        const version = ++requestVersion;

        targetId = Number(id);

        targetName = name;

        currentBan = null;

        reason.value = "";

        duration.value = "1h";

        characterCount.textContent = "0 / 300";

        showMessage("", "");

        if (
            !Number.isSafeInteger(targetId) ||
            targetId <= 1
        ) {

            section.hidden = true;
            return;
        }

        section.hidden = false;

        statusBox.className = "ban-status-box";

        statusBox.textContent =
            "جاري تحميل حالة الحساب...";

        setBusy(true);

        try {

            const response = await fetch(
                "/creator/ban-status/" + targetId,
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
                    "تعذر تحميل حالة الحساب"
                );
            }

            currentBan = data.ban;

            serverOffset = currentBan
                ? currentBan.serverTime - Date.now()
                : 0;

            renderBanStatus();

            setBusy(false);

        } catch (error) {

            if (version !== requestVersion) return;

            statusBox.textContent =
                "تعذر التحقق من حالة الحساب";

            showMessage(
                error.message,
                "#ff6666"
            );

            setBusy(true);
        }
    }

    // Listen for selected account

    window.addEventListener(
        "creator-account-selected",
        event => {

            const user = event.detail;

            if (!user || user.protectedAccount) {

                section.hidden = true;

                return;
            }

            loadBanStatus(
                user.id,
                user.fullname || user.username
            );
        }
    );

    // Execute administration action

    async function executeAction(action) {

        if (
            busy ||
            !targetId ||
            targetId === 1
        ) {
            return;
        }

        if (
            action === "ban" &&
            reason.value.trim().length < 3
        ) {

            showMessage(
                "يرجى كتابة سبب الحظر",
                "#ff7777"
            );

            reason.focus();

            return;
        }

        const selectedDuration =
            duration.options[
                duration.selectedIndex
            ].textContent.trim();

        let confirmation = "";

        if (action === "ban") {

            confirmation =
                "هل تريد حظر " +
                targetName +
                "؟\n\nالمدة: " +
                selectedDuration +
                "\nالسبب: " +
                reason.value.trim();
        }

        if (action === "unban") {

            confirmation =
                "هل تريد إلغاء حظر " +
                targetName +
                "؟";
        }

        if (action === "logout") {

            confirmation =
                "هل تريد تسجيل خروج " +
                targetName +
                " من جميع الأجهزة؟";
        }

        if (!confirm(confirmation)) return;

        const version = requestVersion;

        setBusy(true);

        showMessage(
            "جاري تنفيذ العملية...",
            "#ffd36b"
        );

        try {

            const response = await fetch(
                "/creator/account-action",
                {
                    method: "POST",

                    credentials: "same-origin",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        targetId,

                        action,

                        duration: duration.value,

                        reason: reason.value.trim()
                    })
                }
            );

            if (response.redirected) {
                throw new Error("انتهت جلسة تسجيل الدخول");
            }

            const data = await response.json();

            if (version !== requestVersion) return;

            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "فشل تنفيذ العملية"
                );
            }

            currentBan = data.ban;

            serverOffset = currentBan
                ? currentBan.serverTime - Date.now()
                : 0;

            renderBanStatus();

            showMessage(
                "✅ " + data.message,
                "#48e99d"
            );

            reason.value = "";

            characterCount.textContent = "0 / 300";

            window.dispatchEvent(
                new Event("creator-users-refresh")
            );

        } catch (error) {

            if (version !== requestVersion) return;

            showMessage(
                error.message,
                "#ff6666"
            );

        } finally {

            if (version === requestVersion) {
                setBusy(false);
            }
        }
    }

    // Connect buttons

    banButton.addEventListener("click", () => {
        executeAction("ban");
    });

    unbanButton.addEventListener("click", () => {
        executeAction("unban");
    });

    logoutButton.addEventListener("click", () => {
        executeAction("logout");
    });

    // Reset when dialog closes

    dialog.addEventListener("close", () => {

        requestVersion++;

        targetId = null;
        targetName = "";
        currentBan = null;

        section.hidden = true;
    });

    // Countdown

    setInterval(() => {

        if (
            dialog.open &&
            !section.hidden &&
            currentBan &&
            !busy
        ) {

            renderBanStatus();
        }

    }, 1000);

    console.log("==============================");
    console.log("GLOBAL BAN INTERFACE READY");
    console.log("Ban Controls: Ready");
    console.log("Countdown: Ready");
    console.log("Force Logout: Ready");
    console.log("==============================");

})();