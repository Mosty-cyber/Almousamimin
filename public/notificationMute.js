(function () {

    const mutedConversations = new Map();

    let currentType = null;
    let currentTarget = null;
    let serverOffset = 0;
    let saving = false;
    let version = 0;

    // Create dialog

    const dialog = document.createElement("dialog");

    dialog.className = "mute-dialog";

    dialog.innerHTML = `

        <div class="mute-icon">🔕</div>

        <h2>إعدادات الإشعارات</h2>

        <div class="mute-target-name"></div>

        <div class="mute-current-status"></div>

        <div class="mute-options">

            <button class="mute-option" data-duration="1h">
                🕐 كتم لمدة ساعة
            </button>

            <button class="mute-option" data-duration="8h">
                🕗 كتم لمدة 8 ساعات
            </button>

            <button class="mute-option" data-duration="24h">
                📅 كتم لمدة 24 ساعة
            </button>

            <button class="mute-option" data-duration="7d">
                🗓️ كتم لمدة أسبوع
            </button>

            <button
                class="mute-option permanent"
                data-duration="forever"
            >
                🔇 كتم إلى الأبد
            </button>

            <button
                class="mute-option unmute"
                data-duration="off"
            >
                🔔 إلغاء الكتم
            </button>

        </div>

        <div class="mute-feedback"></div>

        <button class="mute-close">
            إغلاق
        </button>
    `;

    document.body.appendChild(dialog);

    const targetName =
        dialog.querySelector(".mute-target-name");

    const status =
        dialog.querySelector(".mute-current-status");

    const feedback =
        dialog.querySelector(".mute-feedback");

    const options =
        dialog.querySelectorAll(".mute-option");

    // Create unique conversation key

    function getKey(type, id) {
        return type + "-" + Number(id);
    }

    // Check mute status

    function isMuted(type, id) {

        const key = getKey(type, id);

        if (!mutedConversations.has(key)) {
            return false;
        }

        const until = mutedConversations.get(key);

        if (until === null) {
            return true;
        }

        if (Date.now() + serverOffset >= until) {

            mutedConversations.delete(key);

            return false;
        }

        return true;
    }

    window.isNotificationMuted = isMuted;

    // Format remaining time

    function remainingTime(until) {

        if (until === null) {
            return "مكتوم إلى الأبد";
        }

        const remaining =
            until - (Date.now() + serverOffset);

        if (remaining <= 0) {
            return "الإشعارات مفعلة";
        }

        const minutes =
            Math.ceil(remaining / 60000);

        const days =
            Math.floor(minutes / 1440);

        const hours =
            Math.floor((minutes % 1440) / 60);

        const mins = minutes % 60;

        const parts = [];

        if (days) {
            parts.push(days + " يوم");
        }

        if (hours) {
            parts.push(hours + " ساعة");
        }

        if (mins) {
            parts.push(mins + " دقيقة");
        }

        return "ينتهي الكتم بعد " + parts.join(" و ");
    }

    // Update dialog

    function updateDialog() {

        if (!currentTarget) return;

        const key = getKey(
            currentType,
            currentTarget
        );

        if (isMuted(currentType, currentTarget)) {

            status.textContent =
                "🔕 " +
                remainingTime(
                    mutedConversations.get(key)
                );

            status.style.color = "#ffb66b";

        } else {

            status.textContent = "🔔 الإشعارات مفعلة";

            status.style.color = "#50e8ab";
        }
    }

    // Open dialog

    function openMuteDialog(type, id, name) {

        if (saving) return;

        currentType = type;

        currentTarget = Number(id);

        targetName.textContent = name;

        feedback.textContent = "";

        updateDialog();

        if (!dialog.open) {
            dialog.showModal();
        }
    }

    window.openMuteDialog = openMuteDialog;

    // Save mute settings

    async function saveMute(duration) {

        if (saving) return;

        saving = true;

        options.forEach(button => {
            button.disabled = true;
        });

        feedback.style.color = "#a7c8e9";
        feedback.textContent = "جاري الحفظ...";

        try {

            const result = await request(
                "/notification-mute",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        type: currentType,
                        targetId: currentTarget,
                        duration
                    })
                }
            );

            if (!result.success) {
                throw new Error("تعذر حفظ الإعدادات");
            }

            const key = getKey(
                currentType,
                currentTarget
            );

            if (result.muted) {

                mutedConversations.set(
                    key,
                    result.mutedUntil
                );

            } else {

                mutedConversations.delete(key);
            }

            updateDialog();

            renderMuteButtons();

            feedback.style.color = "#50e8ab";

            feedback.textContent =
                "✅ " + result.message;

            await loadMutes();

        } catch (error) {

            console.error("Mute Error:", error);

            feedback.style.color = "#ff7777";

            feedback.textContent =
                error.message || "تعذر حفظ الإعدادات";

        } finally {

            saving = false;

            options.forEach(button => {
                button.disabled = false;
            });
        }
    }

    options.forEach(button => {

        button.addEventListener("click", () => {

            saveMute(button.dataset.duration);
        });
    });

    dialog.querySelector(".mute-close")
        .addEventListener("click", () => {

            if (!saving) dialog.close();
        });

    dialog.addEventListener("cancel", event => {

        if (saving) event.preventDefault();
    });

    // Load muted conversations

    async function loadMutes() {

        const requestVersion = ++version;

        try {

            const data = await request(
                "/notification-mutes"
            );

            if (requestVersion !== version) return;

            if (!data.success) return;

            serverOffset = data.serverTime - Date.now();

            mutedConversations.clear();

            data.mutes.forEach(item => {

                mutedConversations.set(
                    getKey(
                        item.target_type,
                        item.target_id
                    ),
                    item.muted_until
                );
            });

            renderMuteButtons();

            if (dialog.open) {
                updateDialog();
            }

        } catch (error) {

            console.error(
                "Load Notification Mutes Error:",
                error
            );
        }
    }

    // Add mute icons

    function createMuteButton(item, type, id) {

        let icon = item.querySelector(
            ".conversation-mute-icon"
        );

        if (!icon) {

            icon = document.createElement("span");

            icon.className = "conversation-mute-icon";

            icon.setAttribute("role", "button");
            icon.tabIndex = 0;

            function handleOpen(event) {

                event.preventDefault();
                event.stopPropagation();

                const nameElement = item.querySelector(
                    ".chat-info h3, .chat-info strong, " +
                    ".group-information h3"
                );

                const name = nameElement
                    ? nameElement.textContent
                    : type === "group"
                        ? "المجموعة"
                        : "المحادثة";

                openMuteDialog(type, id, name);
            }

            icon.addEventListener("click", handleOpen);

            icon.addEventListener("keydown", event => {

                if (
                    event.key === "Enter" ||
                    event.key === " "
                ) {
                    handleOpen(event);
                }
            });

            item.appendChild(icon);
        }

        const muted = isMuted(type, id);

        const symbol = muted ? "🔕" : "🔔";

        if (icon.textContent !== symbol) {
            icon.textContent = symbol;
        }

        icon.classList.toggle("muted", muted);

        icon.title = muted
            ? "إدارة الكتم"
            : "إعدادات الإشعارات";

        icon.setAttribute("aria-label", icon.title);
    }

    function renderMuteButtons() {

        document.querySelectorAll(
            ".chat-item[data-unread-user]"
        ).forEach(item => {

            createMuteButton(
                item,
                "private",
                Number(item.dataset.unreadUser)
            );
        });

        document.querySelectorAll(
            ".group-item[data-unread-group]"
        ).forEach(item => {

            createMuteButton(
                item,
                "group",
                Number(item.dataset.unreadGroup)
            );
        });
    }

    // Detect new items in the sidebar

    const observer = new MutationObserver(records => {

        for (const record of records) {

            for (const node of record.addedNodes) {

                if (!(node instanceof Element)) continue;

                if (
                    node.matches(".chat-item, .group-item") ||
                    node.querySelector(".chat-item, .group-item")
                ) {

                    renderMuteButtons();

                    return;
                }
            }
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

    socket.on(
        "notification-mutes-updated",
        loadMutes
    );

    socket.on("connect", loadMutes);

    window.addEventListener("focus", loadMutes);

    setInterval(() => {

        renderMuteButtons();

        if (dialog.open) {
            updateDialog();
        }

    }, 10000);

    loadMutes();

    renderMuteButtons();

    console.log("Notification Mute Interface Ready");

})();