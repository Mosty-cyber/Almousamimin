(function () {

    const dashboard =
        document.getElementById("dashboard");

    // Add creator button inside chat menu

    if (!dashboard) {

        function syncPanel() {

            if (
                typeof currentUser === "undefined" ||
                !currentUser ||
                !currentUser.id
            ) {
                return;
            }

            const closeButton =
                document.getElementById("closeMenu");

            if (!closeButton) return;


            if (!window.canOpenManagement?.()) {
                document.getElementById("creatorPanelButton")?.remove();
                return;
            }

            if (
                document.getElementById(
                    "creatorPanelButton"
                )
            ) {
                return;
            }

            const button =
                document.createElement("button");

            button.id = "creatorPanelButton";
            button.type = "button";

            button.textContent =
                "👑 لوحة التحكم";

            button.style.cssText = `
                width: 100%;
                padding: 15px;
                margin-bottom: 10px;
                background: linear-gradient(
                    135deg,
                    #493511,
                    #201706
                );
                color: #ffda73;
                border: 1px solid #d9a735;
                border-radius: 14px;
                font-size: 15px;
                font-weight: bold;
                cursor: pointer;
                box-shadow: 0 0 15px #ffc40020;
            `;

            button.addEventListener("click", () => {

                window.open(
                    "/creatorPanel.html",
                    "_blank",
                    "noopener"
                );
            });

            closeButton.parentNode.insertBefore(
                button,
                closeButton
            );

        }
        window.addEventListener("account-loaded", syncPanel);
        syncPanel();

        return;
    }

    fetch("/me", {cache:"no-store"}).then(res => res.json()).then(({user}) => {
        if (!user) return;
        document.querySelector(".creator-banner h2").textContent = user.fullname;
        document.querySelector(".creator-banner p").textContent = "@" + user.username;
        document.querySelector(".creator-badge").textContent =
            user.role === "owner" ? "👑 المالك" : "🦅 THE CREATOR";
    }).catch(console.error);

    // Dashboard elements

    const loadingScreen =
        document.getElementById("loadingScreen");

    const loadingMessage =
        document.getElementById("loadingMessage");

    const refreshButton =
        document.getElementById("refreshButton");

    const errorMessage =
        document.getElementById("errorMessage");

    const serverStatus =
        document.getElementById("serverStatus");

    const rolesList =
        document.getElementById("rolesList");

    let loading = false;
    let authorized = false;
    let refreshTimer;

    // Arabic role names

    const roleNames = {

        creator: "👑 THE CREATOR",

        owner: "👑 المالك",

        superadmin: "⭐ المدير العام",

        super_admin: "⭐ المدير العام",

        admin: "🛡️ المدير",

        moderator: "⚔️ المشرف",

        assistant: "🔰 المساعد",

        vip: "💎 عضو مميز",

        member: "👤 عضو"
    };

    // Format numbers

    function formatNumber(value) {

        return new Intl.NumberFormat(
            "en-US"
        ).format(Number(value) || 0);
    }

    // Update statistics

    function updateNumber(id, value) {

        const element =
            document.getElementById(id);

        if (!element) return;

        const formatted = formatNumber(value);

        if (element.textContent !== formatted) {

            element.textContent = formatted;

            if (
                !window.matchMedia(
                    "(prefers-reduced-motion: reduce)"
                ).matches
            ) {

                element.animate(
                    [
                        {
                            opacity: 0.4,
                            transform: "translateY(5px)"
                        },
                        {
                            opacity: 1,
                            transform: "translateY(0)"
                        }
                    ],
                    {
                        duration: 300
                    }
                );
            }
        }
    }

    // Format server uptime

    function formatUptime(seconds) {

        const days = Math.floor(
            seconds / 86400
        );

        const hours = Math.floor(
            (seconds % 86400) / 3600
        );

        const minutes = Math.floor(
            (seconds % 3600) / 60
        );

        const remainingSeconds =
            seconds % 60;

        const parts = [];

        if (days > 0) {
            parts.push(days + " يوم");
        }

        if (hours > 0) {
            parts.push(hours + " ساعة");
        }

        if (minutes > 0) {
            parts.push(minutes + " دقيقة");
        }

        parts.push(
            remainingSeconds + " ثانية"
        );

        return parts.join(" و ");
    }

    // Display roles

    function renderRoles(roles) {

        rolesList.replaceChildren();

        roles.forEach(item => {

            const row =
                document.createElement("div");

            row.className = "role-row";

            const name =
                document.createElement("strong");

            const count =
                document.createElement("span");

            count.className = "role-count";

            name.textContent =
                Object.hasOwn(roleNames, item.role)
                    ? roleNames[item.role]
                    : item.role;

            count.textContent =
                formatNumber(item.total);

            row.append(name, count);

            rolesList.appendChild(row);
        });
    }

    // Display dashboard information

    function renderStatistics(stats) {

        const fields = [

            "totalUsers",
            "onlineUsers",
            "todayUsers",
            "totalMessages",
            "privateMessages",
            "totalGroups",
            "groupMessages",
            "todayMessages",
            "groupBans",
            "totalAttachments",
            "totalStickers"
        ];

        fields.forEach(field => {

            updateNumber(
                field,
                stats[field]
            );
        });

        document.getElementById(
            "storageMB"
        ).textContent =
            formatNumber(stats.storageMB) + " MB";

        document.getElementById(
            "serverUptime"
        ).textContent =
            formatUptime(stats.serverUptime);

        document.getElementById(
            "lastUpdate"
        ).textContent =
            new Date(stats.updatedAt)
                .toLocaleTimeString("ar-LB");

        renderRoles(stats.roles);

        serverStatus.textContent =
            "متصل بالسيرفر";

        serverStatus.parentElement.style.color =
            "#46e69c";

        errorMessage.textContent = "";
    }

    // Deny unauthorized access

    function denyAccess() {

        authorized = false;

        clearInterval(refreshTimer);

        dashboard.hidden = true;

        loadingScreen.hidden = false;

        loadingMessage.textContent =
            "⛔ ليس لديك صلاحية الدخول إلى لوحة التحكم";

        loadingMessage.style.color = "#ff6464";
    }

    // Load real statistics

    async function loadStatistics() {

        if (loading) return;

        loading = true;

        refreshButton.disabled = true;

        try {

            const response = await fetch(
                "/creator/statistics",
                {
                    method: "GET",
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (
                response.status === 401 ||
                response.status === 403 ||
                response.redirected
            ) {

                denyAccess();

                return;
            }

            if (!response.ok) {

                throw new Error(
                    "تعذر الاتصال بلوحة التحكم"
                );
            }

            const result = await response.json();

            if (!result.success) {

                throw new Error(
                    "تعذر تحميل الإحصائيات"
                );
            }

            renderStatistics(result.statistics);

            authorized = true;

            loadingScreen.hidden = true;

            dashboard.hidden = false;

        } catch (error) {

            console.error(
                "Creator dashboard error:",
                error
            );

            if (!authorized) {

                loadingMessage.textContent =
                    "تعذر تحميل لوحة التحكم، جاري إعادة المحاولة...";

                loadingMessage.style.color =
                    "#ffb74d";

            } else {

                serverStatus.textContent =
                    "انقطع الاتصال بالسيرفر";

                serverStatus.parentElement.style.color =
                    "#ff6363";

                errorMessage.textContent =
                    "تعذر تحديث البيانات. تظهر آخر إحصائيات محفوظة.";
            }

        } finally {

            loading = false;

            refreshButton.disabled = false;
        }
    }

    // Manual refresh

    refreshButton.addEventListener(
        "click",
        loadStatistics
    );

    // Sidebar navigation

    const navigationLinks =
        document.querySelectorAll(
            ".sidebar nav a"
        );

    navigationLinks.forEach(link => {

        link.addEventListener("click", () => {

            navigationLinks.forEach(item => {

                item.classList.remove("active");
            });

            link.classList.add("active");
        });
    });

    // Automatically refresh every 5 seconds

    refreshTimer = setInterval(() => {

        if (!document.hidden) {

            loadStatistics();
        }

    }, 5000);

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {

                loadStatistics();
            }
        }
    );

    // Initial load

    loadStatistics();

    console.log("==============================");
    console.log("THE CREATOR DASHBOARD READY");
    console.log("Auto Refresh: Enabled");
    console.log("==============================");

})();