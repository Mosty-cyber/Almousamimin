(function () {

    const usersSection =
        document.getElementById("users");

    if (!usersSection) return;

    let currentPage = 1;
    let totalPages = 1;
    let searchTimer;
    let requestVersion = 0;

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

    // Create user management section

    const section = document.createElement("section");

    section.className = "creator-users-section";

    section.id = "creatorUserManagement";

    section.innerHTML = `

        <h2 class="section-title">
            إدارة المستخدمين
        </h2>

        <div class="users-container">

            <div class="users-toolbar">

                <input
                    type="search"
                    id="creatorUserSearch"
                    class="creator-search"
                    placeholder="🔍 البحث بالاسم أو اسم المستخدم أو ID"
                    autocomplete="off"
                >

                <div class="users-total">
                    المستخدمون:
                    <span id="creatorUsersTotal">0</span>
                </div>

            </div>

            <div class="users-table-wrapper">

                <table class="creator-users-table">

                    <thead>

                        <tr>
                            <th>ID</th>
                            <th>المستخدم</th>
                            <th>اسم المستخدم</th>
                            <th>الرتبة</th>
                            <th>الحالة</th>
                            <th>تاريخ التسجيل</th>
<th>الإدارة</th>
                        </tr>

                    </thead>

                    <tbody id="creatorUsersBody"></tbody>

                </table>

            </div>

            <div
                class="users-message"
                id="creatorUsersMessage"
            ></div>

            <div class="users-pagination">

                <button id="previousUsersPage">
                    السابق
                </button>

                <span
                    class="users-page-info"
                    id="usersPageInfo"
                >
                    1 / 1
                </span>

                <button id="nextUsersPage">
                    التالي
                </button>

            </div>

        </div>
    `;

    usersSection.after(section);

    const searchInput =
        document.getElementById("creatorUserSearch");

    const tableBody =
        document.getElementById("creatorUsersBody");

    const totalElement =
        document.getElementById("creatorUsersTotal");

    const messageElement =
        document.getElementById("creatorUsersMessage");

    const previousButton =
        document.getElementById("previousUsersPage");

    const nextButton =
        document.getElementById("nextUsersPage");

    const pageInfo =
        document.getElementById("usersPageInfo");

    // Date formatting

    function formatDate(value) {

        if (!value) return "—";

        let dateValue = String(value);

        if (
            /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
                .test(dateValue)
        ) {

            dateValue =
                dateValue.replace(" ", "T") + "Z";
        }

        const date = new Date(dateValue);

        if (isNaN(date.getTime())) return "—";

        return date.toLocaleDateString("ar-LB", {

            day: "numeric",
            month: "short",
            year: "numeric"
        });
    }

    // Create table cell

    function createCell(text) {

        const cell = document.createElement("td");

        cell.textContent = text;

        return cell;
    }

    // Display users

    function renderUsers(users) {

        tableBody.replaceChildren();

        if (!users.length) {

            messageElement.textContent =
                "لا يوجد مستخدمون مطابقون للبحث";

            return;
        }

        messageElement.textContent = "";

        users.forEach(user => {

            const row = document.createElement("tr");

            row.dataset.userId = user.id;

            if (user.isCreator) {

                row.classList.add(
                    "creator-account-row"
                );
            }

            // User ID

            row.appendChild(
                createCell("#" + user.id)
            );

            // Profile

            const profileCell =
                document.createElement("td");

            const profile =
                document.createElement("div");

            profile.className =
                "creator-user-profile";

            const avatar =
                document.createElement("div");

            avatar.className =
                "creator-user-avatar";

            const name =
                document.createElement("div");

            name.className =
                "creator-user-name";

            name.textContent =
                user.fullname || user.username;

            if (user.isCreator) {

                avatar.classList.add(
                    "owner-avatar"
                );

                avatar.textContent = "👑";

                name.style.color = "#ffd36b";

            } else {

                avatar.textContent =
                    Array.from(
                        user.fullname ||
                        user.username ||
                        "?"
                    )[0].toUpperCase();
            }

            profile.append(avatar, name);

            profileCell.appendChild(profile);

            row.appendChild(profileCell);

            // Username

            const usernameCell =
                document.createElement("td");

            const username =
                document.createElement("span");

            username.className = "creator-username";

            username.textContent =
                "@" + user.username;

            usernameCell.appendChild(username);

            row.appendChild(usernameCell);

            // Account role

            const roleCell =
                document.createElement("td");

            const role =
                document.createElement("span");

            role.className = "creator-role";

            const roleKey = Object.hasOwn(
                roleNames,
                user.role
            ) ? user.role : "member";

            role.classList.add(roleKey);

            role.textContent =
                roleNames[roleKey];

            roleCell.appendChild(role);

            row.appendChild(roleCell);

            // Online status

            const statusCell =
                document.createElement("td");

            const status =
                document.createElement("span");

            status.className = user.online
                ? "creator-online"
                : "creator-offline";

            status.textContent = user.online
                ? "متصل الآن"
                : "غير متصل";

            statusCell.appendChild(status);

            row.appendChild(statusCell);

            // Registration date

            row.appendChild(
                createCell(
                    formatDate(user.createdAt)
                )
            );

            

        const actionCell =
            document.createElement("td");

        if (user.isCreator || Number(user.id) === 1) {

            const protectedLabel =
                document.createElement("span");

            protectedLabel.className =
                "protected-account";

            protectedLabel.textContent =
                "🦅 حساب محمي";

            actionCell.appendChild(protectedLabel);

        } else {

            const manageButton =
                document.createElement("button");

            manageButton.type = "button";

            manageButton.className =
                "manage-user-btn";

            manageButton.textContent =
                "⚙️ إدارة";

            manageButton.addEventListener(
                "click",
                () => {
                    window.openCreatorActions(user.id);
                }
            );

            actionCell.appendChild(manageButton);
        }

        row.appendChild(actionCell);

        tableBody.appendChild(row);
    
        });
    }

    // Load users from server

    async function loadUsers() {

        const version = ++requestVersion;

        try {

            const query = searchInput.value.trim();

            const params = new URLSearchParams({

                search: query,

                page: String(currentPage)
            });

            const response = await fetch(
                "/creator/users?" + params.toString(),
                {
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (version !== requestVersion) return;

            if (
                response.status === 401 ||
                response.status === 403 ||
                response.redirected
            ) {

                tableBody.replaceChildren();

                totalElement.textContent = "0";

                messageElement.textContent =
                    "ليس لديك صلاحية الوصول";

                return;
            }

            if (!response.ok) {

                throw new Error(
                    "تعذر تحميل المستخدمين"
                );
            }

            const result = await response.json();

            if (version !== requestVersion) return;

            if (!result.success) {

                throw new Error(
                    "تعذر تحميل المستخدمين"
                );
            }

            totalPages =
                result.pagination.totalPages;

            totalElement.textContent =
                result.pagination.totalUsers;

            pageInfo.textContent =
                currentPage + " / " + totalPages;

            previousButton.disabled =
                currentPage <= 1;

            nextButton.disabled =
                currentPage >= totalPages;

            renderUsers(result.users);

        } catch (error) {

            if (version !== requestVersion) return;

            console.error(
                "Creator Users Error:",
                error
            );

            messageElement.textContent =
                "تعذر تحميل المستخدمين";
        }
    }

    // Search

    searchInput.addEventListener("input", () => {

        clearTimeout(searchTimer);

        requestVersion++;

        currentPage = 1;

        searchTimer = setTimeout(
            loadUsers,
            300
        );
    });

    // Previous page

    previousButton.addEventListener("click", () => {

        if (currentPage > 1) {

            currentPage--;

            loadUsers();
        }
    });

    // Next page

    nextButton.addEventListener("click", () => {

        if (currentPage < totalPages) {

            currentPage++;

            loadUsers();
        }
    });

    // Automatically refresh users

    setInterval(() => {

        if (!document.hidden) {

            loadUsers();
        }

    }, 10000);

    // Initial load

    loadUsers();

    console.log("============================");
    console.log("CREATOR USERS INTERFACE READY");
    console.log("Search: Enabled");
    console.log("Pagination: Enabled");
    console.log("============================");


        window.addEventListener(
            "creator-users-refresh",
            loadUsers
        );
        })();