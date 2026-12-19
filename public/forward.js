(function () {

    const dialog = document.createElement("dialog");

    dialog.className = "forward-dialog";

    dialog.innerHTML = `
        <div class="forward-header">
            <h2>إعادة توجيه رسالة</h2>
            <button class="forward-close">×</button>
        </div>

        <div class="forward-preview"></div>

        <input
            class="forward-search"
            placeholder="البحث عن مستخدم أو مجموعة..."
            autocomplete="off"
        >

        <div class="forward-tabs">
            <button
                class="forward-tab active"
                data-type="private"
            >
                👤 المحادثات
            </button>

            <button
                class="forward-tab"
                data-type="group"
            >
                👥 المجموعات
            </button>
        </div>

        <div class="forward-list"></div>

        <div class="forward-status"></div>
    `;

    document.body.appendChild(dialog);

    const preview = dialog.querySelector(".forward-preview");
    const search = dialog.querySelector(".forward-search");
    const list = dialog.querySelector(".forward-list");
    const status = dialog.querySelector(".forward-status");
    const tabs = dialog.querySelectorAll(".forward-tab");

    let sourceType = null;
    let messageId = null;
    let targetType = "private";
    let searchTimer;
    let requestNumber = 0;
    let sending = false;

    dialog.querySelector(".forward-close")
        .addEventListener("click", () => {
            if (!sending) dialog.close();
        });

    dialog.addEventListener("cancel", event => {
        if (sending) event.preventDefault();
    });

    window.openForward = function (type, id, text) {

        if (sending) return;

        sourceType = type;
        messageId = id;
        targetType = "private";

        preview.textContent = text;
        search.value = "";
        status.textContent = "";

        tabs.forEach(tab => {
            tab.classList.toggle(
                "active",
                tab.dataset.type === "private"
            );
        });

        dialog.showModal();

        loadTargets();
    };

    tabs.forEach(tab => {

        tab.addEventListener("click", () => {

            if (sending) return;

            targetType = tab.dataset.type;

            tabs.forEach(item => {
                item.classList.remove("active");
            });

            tab.classList.add("active");

            search.value = "";

            loadTargets();
        });
    });

    search.addEventListener("input", () => {

        clearTimeout(searchTimer);

        requestNumber++;

        searchTimer = setTimeout(loadTargets, 300);
    });

    async function loadTargets() {

        if (sending) return;

        const version = ++requestNumber;
        const type = targetType;

        list.replaceChildren();

        status.textContent = "جاري التحميل...";

        try {

            let results = [];

            const query = search.value.trim()
                .replace(/^@/, "");

            if (type === "private") {

                if (query.length >= 2) {

                    results = await request(
                        "/search-users?q=" +
                        encodeURIComponent(query)
                    );

                } else if (query.length === 1) {

                    status.textContent =
                        "اكتب حرفين على الأقل";

                    return;

                } else {

                    results = await request(
                        "/conversations"
                    );
                }

            } else {

                results = await request("/my-groups");

                if (query) {

                    results = results.filter(group =>
                        group.name.toLowerCase()
                            .includes(query.toLowerCase())
                    );
                }
            }

            if (version !== requestNumber) return;

            if (!Array.isArray(results)) {
                throw new Error("تعذر قراءة قائمة المستلمين");
            }

            status.textContent = "";

            results.forEach(item => {

                if (
                    type === "private" &&
                    Number(item.id) === Number(currentUser.id)
                ) {
                    return;
                }

                const name = type === "group"
                    ? item.name
                    : item.fullname || item.username;

                const button = document.createElement("button");

                button.className = "forward-item";

                const avatar = document.createElement("div");

                avatar.className = "forward-avatar";

                avatar.textContent = type === "group"
                    ? "👥"
                    : (name || "?").charAt(0).toUpperCase();

                const info = document.createElement("div");

                info.className = "forward-info";

                const title = document.createElement("strong");

                title.textContent = name;

                const subtitle = document.createElement("small");

                subtitle.textContent = type === "group"
                    ? "مجموعة"
                    : "@" + item.username;

                const arrow = document.createElement("span");

                arrow.className = "forward-arrow";
                arrow.textContent = "➤";

                info.append(title, subtitle);

                button.append(avatar, info, arrow);

                button.addEventListener("click", () => {
                    sendForward(type, item.id, name);
                });

                list.appendChild(button);
            });

            if (!list.children.length) {
                status.textContent = "لا توجد نتائج";
            }

        } catch (error) {

            if (version !== requestNumber) return;

            console.error(error);

            status.textContent =
                error.message || "تعذر تحميل المستلمين";
        }
    }

    async function sendForward(type, id, name) {

        if (sending) return;

        if (!confirm("إعادة توجيه الرسالة إلى " + name + "؟")) {
            return;
        }

        sending = true;
        requestNumber++;

        status.textContent = "جاري الإرسال...";

        try {

            await request("/forward-message", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    sourceType,
                    messageId,
                    targetType: type,
                    targetId: id
                })
            });

            dialog.close();

            alert("✅ تمت إعادة توجيه الرسالة بنجاح");

        } catch (error) {

            console.error(error);

            status.textContent =
                error.message || "فشل إرسال الرسالة";

        } finally {

            sending = false;
        }
    }

    const originalActions = window.bindMessageActions;

    if (typeof originalActions === "function") {

        window.bindMessageActions = function (
            bubble,
            message,
            type,
            conversationId
        ) {

            originalActions(
                bubble,
                message,
                type,
                conversationId
            );

            if (
                Number(message.is_forwarded) === 1 &&
                !Number(message.is_deleted) &&
                !bubble.querySelector(".forward-label")
            ) {

                const label = document.createElement("span");

                label.className = "forward-label";

                label.textContent = "↪ رسالة مُعاد توجيهها";

                bubble.prepend(label);
            }
        };
    }

    console.log("Forward Interface Ready");

})();