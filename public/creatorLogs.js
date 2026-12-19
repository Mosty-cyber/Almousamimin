(function () {

    const main =
        document.querySelector(".main-content");

    const navigation =
        document.querySelector(".sidebar nav");

    if (!main || !navigation) return;

    let currentPage = 1;
    let totalPages = 1;
    let searchTimer;
    let requestVersion = 0;

    const roleNames = {

        creator: "🦅 THE CREATOR",

        owner: "👑 المالك",

        superadmin: "💎 المدير العام",

        admin: "🛡️ المدير",

        moderator: "⚔️ المشرف",

        assistant: "🔰 المساعد",

        vip: "⭐ المميز",

        member: "👤 العضو"
    };

    const actionTypes = {

        change_role: {
            name: "تغيير رتبة",
            icon: "👑"
        },

        ban: {
            name: "حظر مستخدم",
            icon: "🚫"
        },

        unban: {
            name: "إلغاء الحظر",
            icon: "✅"
        },

        logout: {
            name: "تسجيل خروج إجباري",
            icon: "🚪"
        },

        announcement: {
            name: "نشر إعلان عام",
            icon: "📢"
        }
    };

    // Sidebar navigation

    const navButton =
        document.createElement("a");

    navButton.href = "#creatorLogs";

    navButton.textContent =
        "📋 سجل العمليات";

    navigation.appendChild(navButton);

    navigation.addEventListener(
        "click",
        event => {

            const link =
                event.target.closest("a");

            if (!link) return;

            navigation.querySelectorAll("a")
                .forEach(item => {

                    item.classList.toggle(
                        "active",
                        item === link
                    );
                });
        }
    );

    // Create logs section

    const section =
        document.createElement("section");

    section.id = "creatorLogs";

    section.className = "logs-section";

    section.innerHTML = `

        <h2 class="section-title">
            سجل العمليات الإدارية
        </h2>

        <div class="logs-summary">

            <div class="log-summary-card">
                <p>📋 إجمالي العمليات</p>
                <strong id="logsTotal">0</strong>
            </div>

            <div class="log-summary-card">
                <p>👑 تغييرات الرتب</p>
                <strong id="logsRoles">0</strong>
            </div>

            <div class="log-summary-card">
                <p>🚫 عمليات الحظر</p>
                <strong id="logsBans">0</strong>
            </div>

            <div class="log-summary-card">
                <p>✅ إلغاء الحظر</p>
                <strong id="logsUnbans">0</strong>
            </div>

            <div class="log-summary-card">
                <p>🚪 تسجيل الخروج الإجباري</p>
                <strong id="logsLogout">0</strong>
            </div>

            <div class="log-summary-card">
                <p>📢 الإعلانات المنشورة</p>
                <strong id="logsAnnouncements">0</strong>
            </div>

        </div>

        <div class="logs-container">

            <div class="logs-toolbar">

                <input
                    type="search"
                    class="logs-search"
                    id="logsSearch"
                    placeholder="🔍 البحث بالاسم أو ID أو عنوان الإعلان..."
                    autocomplete="off"
                >

                <select
                    class="logs-filter"
                    id="logsFilter"
                >

                    <option value="all">
                        جميع العمليات
                    </option>

                    <option value="change_role">
                        👑 تغيير الرتب
                    </option>

                    <option value="ban">
                        🚫 الحظر
                    </option>

                    <option value="unban">
                        ✅ إلغاء الحظر
                    </option>

                    <option value="logout">
                        🚪 تسجيل الخروج الإجباري
                    </option>

                    <option value="announcement">
                        📢 الإعلانات
                    </option>

                </select>

                <button
                    class="logs-refresh"
                    id="logsRefresh"
                >
                    ↻ تحديث
                </button>

            </div>

            <div id="logsResults"></div>

            <div class="logs-pagination">

                <button id="logsPrevious">
                    السابق
                </button>

                <span id="logsPageInfo">
                    1 / 1
                </span>

                <button id="logsNext">
                    التالي
                </button>

            </div>

        </div>
    `;

    main.insertBefore(
        section,
        main.querySelector("footer")
    );

    const results =
        document.getElementById("logsResults");

    const search =
        document.getElementById("logsSearch");

    const filter =
        document.getElementById("logsFilter");

    const refresh =
        document.getElementById("logsRefresh");

    const previous =
        document.getElementById("logsPrevious");

    const next =
        document.getElementById("logsNext");

    const pageInfo =
        document.getElementById("logsPageInfo");

    // API request

    async function getData(url) {

        const response = await fetch(url, {

            credentials: "same-origin",

            cache: "no-store"
        });

        if (
            response.redirected ||
            response.status === 401 ||
            response.status === 403
        ) {

            throw new Error(
                "ليس لديك صلاحية الوصول"
            );
        }

        const data = await response.json();

        if (!response.ok || !data.success) {

            throw new Error(
                data.message ||
                "تعذر تحميل البيانات"
            );
        }

        return data;
    }

    // Date format

    function formatDate(timestamp) {

        if (!timestamp) return "—";

        return new Date(
            Number(timestamp)
        ).toLocaleString("ar-LB", {

            year: "numeric",

            month: "long",

            day: "numeric",

            hour: "2-digit",

            minute: "2-digit",

            second: "2-digit"
        });
    }

    function getRoleName(role) {

        return Object.hasOwn(roleNames, role)
            ? roleNames[role]
            : role || "غير محدد";
    }

    // Create action description

    function getDescription(log) {

        const actor = log.actor_username
            ? "@" + log.actor_username
            : "#" + log.actor_id;

        const target = log.target_username
            ? "@" + log.target_username
            : "#" + log.target_id;

        switch (log.action) {

            case "change_role":

                return (
                    "بواسطة: " + actor +
                    "\nالمستخدم: " + target +
                    "\nالرتبة السابقة: " +
                    getRoleName(log.old_value) +
                    "\nالرتبة الجديدة: " +
                    getRoleName(log.new_value)
                );

            case "ban":

                return (
                    "بواسطة: " + actor +
                    "\nالمستخدم: " + target +
                    "\nالسبب: " +
                    (log.reason || "غير محدد") +
                    "\nانتهاء الحظر: " +
                    (
                        log.expires_at
                            ? formatDate(log.expires_at)
                            : "حظر دائم"
                    )
                );

            case "unban":

                return (
                    "بواسطة: " + actor +
                    "\nتم إلغاء حظر: " + target
                );

            case "logout":

                return (
                    "بواسطة: " + actor +
                    "\nتم تسجيل خروج: " + target
                );

            case "announcement":

                return (
                    "بواسطة: " + actor +
                    "\nعنوان الإعلان: " +
                    log.announcement_title
                );

            default:

                return "عملية إدارية";
        }
    }

    // Display records

    function renderLogs(logs) {

        results.replaceChildren();

        if (!logs.length) {

            const empty =
                document.createElement("div");

            empty.className = "logs-empty";

            empty.textContent =
                "لا توجد عمليات مطابقة";

            results.appendChild(empty);

            return;
        }

        logs.forEach(log => {

            const knownAction = Object.hasOwn(
                actionTypes,
                log.action
            );

            const action = knownAction
                ? actionTypes[log.action]
                : {
                    name: "عملية إدارية",
                    icon: "📋"
                };

            const card =
                document.createElement("div");

            card.className = "log-record";

            if (knownAction) {
                card.classList.add(log.action);
            }

            const icon =
                document.createElement("div");

            icon.className = "log-record-icon";

            icon.textContent = action.icon;

            const info =
                document.createElement("div");

            info.className = "log-record-info";

            const title =
                document.createElement("h3");

            title.className = "log-record-title";

            title.textContent = action.name;

            const description =
                document.createElement("div");

            description.className =
                "log-record-description";

            description.textContent =
                getDescription(log);

            const date =
                document.createElement("div");

            date.className = "log-record-date";

            date.textContent =
                "🕐 " + formatDate(log.event_time);

            info.append(
                title,
                description,
                date
            );

            card.append(icon, info);

            results.appendChild(card);
        });
    }

    // Load statistics

    async function loadStatistics() {

        try {

            const data = await getData(
                "/creator/logs-statistics"
            );

            const counts = new Map();

            data.statistics.forEach(item => {

                counts.set(
                    item.action,
                    item.total
                );
            });

            document.getElementById(
                "logsTotal"
            ).textContent = data.total;

            document.getElementById(
                "logsRoles"
            ).textContent =
                counts.get("change_role") || 0;

            document.getElementById(
                "logsBans"
            ).textContent =
                counts.get("ban") || 0;

            document.getElementById(
                "logsUnbans"
            ).textContent =
                counts.get("unban") || 0;

            document.getElementById(
                "logsLogout"
            ).textContent =
                counts.get("logout") || 0;

            document.getElementById(
                "logsAnnouncements"
            ).textContent =
                counts.get("announcement") || 0;

        } catch (error) {

            console.error(
                "Logs Statistics Error:",
                error
            );
        }
    }

    // Load operations

    async function loadLogs() {

        const version = ++requestVersion;

        try {

            const params = new URLSearchParams({

                page: String(currentPage),

                action: filter.value,

                search: search.value.trim()
            });

            const data = await getData(
                "/creator/logs?" + params.toString()
            );

            if (version !== requestVersion) return;

            totalPages =
                data.pagination.totalPages;

            pageInfo.textContent =
                currentPage + " / " + totalPages;

            previous.disabled =
                currentPage <= 1;

            next.disabled =
                currentPage >= totalPages;

            renderLogs(data.logs);

        } catch (error) {

            if (version !== requestVersion) return;

            results.textContent = error.message;
        }
    }

    // Search

    search.addEventListener("input", () => {

        clearTimeout(searchTimer);

        requestVersion++;

        currentPage = 1;

        searchTimer = setTimeout(
            loadLogs,
            300
        );
    });

    // Filter

    filter.addEventListener("change", () => {

        currentPage = 1;

        loadLogs();
    });

    // Refresh button

    refresh.addEventListener("click", () => {

        loadLogs();

        loadStatistics();
    });

    // Pagination

    previous.addEventListener("click", () => {

        if (currentPage > 1) {

            currentPage--;

            loadLogs();
        }
    });

    next.addEventListener("click", () => {

        if (currentPage < totalPages) {

            currentPage++;

            loadLogs();
        }
    });

    // Automatic updates

    setInterval(() => {

        if (!document.hidden) {

            loadLogs();

            loadStatistics();
        }

    }, 15000);

    loadStatistics();

    loadLogs();

    console.log("CREATOR LOGS INTERFACE READY");

})();