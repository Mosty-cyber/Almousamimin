(() => {

    // ==============================
    // Elements
    // ==============================

    const privateList =
        document.getElementById("chatList");

    const search =
        document.getElementById("searchInput");

    const oldGroupButton =
        document.getElementById("newGroup");

    // Replace old temporary button

    const newGroupButton =
        oldGroupButton.cloneNode(true);

    oldGroupButton.replaceWith(newGroupButton);

    let myGroups = [];

    let groupsVisible = false;

    let groupRequest = 0;

    // ==============================
    // Create Group Tabs
    // ==============================

    const tabs = document.createElement("div");

    tabs.className = "group-tabs";

    tabs.innerHTML = `
        <button id="privateTab" class="selected">
            المحادثات
        </button>

        <button id="groupsTab">
            المجموعات
        </button>
    `;

    privateList.before(tabs);

    const privateTab =
        document.getElementById("privateTab");

    const groupsTab =
        document.getElementById("groupsTab");

    // ==============================
    // Groups List
    // ==============================

    const groupsList = document.createElement("div");

    groupsList.className = "groups-list hidden";

    privateList.after(groupsList);

    // ==============================
    // Create Dialog
    // ==============================

    const dialog = document.createElement("dialog");

    dialog.className = "group-dialog";

    document.body.appendChild(dialog);

    function openDialog() {

        dialog.replaceChildren();

        if (!dialog.open) {

            dialog.showModal();

        }

    }

    function closeDialog() {

        dialog.close();

    }

    // ==============================
    // Create Button Helper
    // ==============================

    function makeButton(text, className, action) {

        const button = document.createElement("button");

        button.type = "button";

        button.className = className;

        button.textContent = text;

        button.addEventListener("click", action);

        return button;

    }

    // ==============================
    // Switch To Groups
    // ==============================

    function showGroups() {

        groupsVisible = true;

        privateList.classList.add("hidden");

        groupsList.classList.remove("hidden");

        groupsTab.classList.add("selected");

        privateTab.classList.remove("selected");

        search.value = "";

        search.placeholder = "ابحث عن مجموعة...";

        loadGroups();

    }

    // ==============================
    // Switch To Private Chats
    // ==============================

    function showPrivateChats() {

        groupsVisible = false;

        groupsList.classList.add("hidden");

        privateList.classList.remove("hidden");

        privateTab.classList.add("selected");

        groupsTab.classList.remove("selected");

        search.value = "";

        search.placeholder = "ابحث باسم المستخدم...";

        loadConversations().catch(console.error);

    }

    groupsTab.addEventListener("click", showGroups);

    privateTab.addEventListener(
        "click",
        showPrivateChats
    );

    document.getElementById("newChat")
        .addEventListener("click", () => {

            showPrivateChats();

            search.focus();

        });

    document.getElementById("startChat")
        .addEventListener("click", () => {

            showPrivateChats();

            search.focus();

        });

    // ==============================
    // Load Groups
    // ==============================

    async function loadGroups() {

        const version = ++groupRequest;

        try {

            const data = await request("/my-groups");

            if (version !== groupRequest) return;

            myGroups = data;

            groupsTab.textContent =
                "المجموعات (" + myGroups.length + ")";

            displayGroups();

        } catch (error) {

            groupsList.textContent = error.message;

        }

    }

    // ==============================
    // Display Groups
    // ==============================

    function displayGroups() {

        groupsList.replaceChildren();

        const query = groupsVisible
            ? search.value.trim().toLowerCase()
            : "";

        const filteredGroups = myGroups.filter(group => {

            return group.name
                .toLowerCase()
                .includes(query);

        });

        if (filteredGroups.length === 0) {

            const empty = document.createElement("p");

            empty.className = "empty-list";

            empty.textContent = query
                ? "لم يتم العثور على مجموعة"
                : "لا توجد مجموعات بعد";

            groupsList.appendChild(empty);

            return;

        }

        filteredGroups.forEach(group => {

            const item = document.createElement("button");

            item.type = "button";

            item.className = "group-item";
item.dataset.unreadGroup = group.id;

            const avatar = document.createElement("div");

            avatar.className = "group-avatar";

            window.renderGroupAvatar(avatar, group);

            const info = document.createElement("div");

            info.className = "group-information";

            const name = document.createElement("h3");

            name.textContent = group.name;

            const count = document.createElement("p");

            count.textContent =
                "👥 " + group.members_count + " عضو";

            info.appendChild(name);

            info.appendChild(count);

            item.appendChild(avatar);

            item.appendChild(info);

            item.addEventListener("click", () => {

                window.openGroupChat(group, openGroupInfo);

            });

            groupsList.appendChild(item);

        });

    }

    // ==============================
    // Search Groups
    // ==============================

    search.addEventListener("input", event => {

        if (groupsVisible) {

            event.stopImmediatePropagation();

            displayGroups();

        }

    }, true);

    // ==============================
    // Create Group Window
    // ==============================

    function openCreateGroup() {

        openDialog();

        dialog.innerHTML = `

            <div class="group-preview"
                 id="groupPreview">
                👥
            </div>

            <h2>إنشاء مجموعة جديدة</h2>

            <form id="createGroupForm">

                <label for="groupName">
                    اسم المجموعة
                </label>

                <input type="text"
                       id="groupName"
                       placeholder="أدخل اسم المجموعة"
                       minlength="2"
                       maxlength="50"
                       required>

                <label for="groupDescription">
                    وصف المجموعة
                </label>

                <textarea
                    id="groupDescription"
                    maxlength="500"
                    placeholder="اكتب وصفاً للمجموعة..."
                ></textarea>

                <button type="submit"
                        class="group-primary"
                        id="createGroupSubmit">

                    + إنشاء المجموعة

                </button>

            </form>

            <button class="group-secondary"
                    id="joinGroupBtn">

                🔗 الانضمام بواسطة رمز

            </button>

            <button class="group-cancel"
                    id="cancelGroup">

                إلغاء

            </button>

            <p class="group-status"
               id="groupStatus"></p>

        `;

        const nameInput =
            document.getElementById("groupName");

        const preview =
            document.getElementById("groupPreview");

        const form =
            document.getElementById("createGroupForm");

        const status =
            document.getElementById("groupStatus");

        const submit =
            document.getElementById("createGroupSubmit");

        nameInput.focus();

        nameInput.addEventListener("input", () => {

            const name = nameInput.value.trim();

            preview.textContent = name
                ? Array.from(name)[0].toUpperCase()
                : "👥";

        });

        document.getElementById("cancelGroup")
            .addEventListener("click", closeDialog);

        document.getElementById("joinGroupBtn")
            .addEventListener("click", openJoinGroup);

        form.addEventListener("submit", async event => {

            event.preventDefault();

            const name = nameInput.value.trim();

            const description =
                document.getElementById(
                    "groupDescription"
                ).value.trim();

            if (name.length < 2) {

                status.textContent =
                    "أدخل اسماً صحيحاً للمجموعة";

                return;

            }

            submit.disabled = true;

            submit.textContent = "جاري الإنشاء...";

            try {

                const result = await request(
                    "/create-group",
                    {

                        method: "POST",

                        headers: {
                            "Content-Type": "application/json"
                        },

                        body: JSON.stringify({

                            name,
                            description

                        })

                    }
                );

                showGroups();

                showInviteCode(
                    result.inviteCode,
                    result.groupId
                );

            } catch (error) {

                status.textContent = error.message;

                submit.disabled = false;

                submit.textContent = "إنشاء المجموعة";

            }

        });

    }

    window.refreshGroupInfo = openGroupInfo;

        newGroupButton.addEventListener(
        "click",
        openCreateGroup
    );

    // ==============================
    // Copy Invite Code
    // ==============================

    async function copyCode(code, button) {

        try {

            await navigator.clipboard.writeText(code);

            button.textContent = "✅ تم النسخ";

        } catch (error) {

            prompt("انسخ رمز الدعوة", code);

        }

    }

    // ==============================
    // Display Invite Code
    // ==============================

    function showInviteCode(code, groupId) {

        openDialog();

        dialog.innerHTML = `

            <div class="group-preview">✓</div>

            <h2>تم إنشاء المجموعة بنجاح</h2>

            <p class="group-description">
                شارك رمز الدعوة مع الأشخاص
                الذين تريد إضافتهم إلى المجموعة
            </p>

            <div class="invite-box">

                <p>رمز الدعوة</p>

                <div id="inviteCode"
                     class="invite-code">
                </div>

            </div>

        `;

        document.getElementById("inviteCode")
            .textContent = code;

        const copyButton = makeButton(

            "📋 نسخ رمز الدعوة",

            "group-primary",

            () => copyCode(code, copyButton)

        );

        const openButton = makeButton(

            "عرض المجموعة",

            "group-secondary",

            () => openGroupInfo(groupId)

        );

        const cancel = makeButton(

            "إغلاق",

            "group-cancel",

            closeDialog

        );

        dialog.appendChild(copyButton);

        dialog.appendChild(openButton);

        dialog.appendChild(cancel);

    }

    // ==============================
    // Join Group
    // ==============================

    function openJoinGroup() {

        openDialog();

        dialog.innerHTML = `

            <div class="group-preview">🔗</div>

            <h2>الانضمام إلى مجموعة</h2>

            <form id="joinGroupForm">

                <label for="joinCode">
                    رمز الدعوة
                </label>

                <input type="text"
                       id="joinCode"
                       placeholder="الصق رمز الدعوة هنا"
                       dir="ltr"
                       required>

                <button type="submit"
                        id="joinSubmit"
                        class="group-primary">

                    الانضمام

                </button>

            </form>

            <button id="backCreate"
                    class="group-secondary">

                رجوع

            </button>

            <button id="cancelJoin"
                    class="group-cancel">

                إلغاء

            </button>

            <p id="joinStatus"
               class="group-status"></p>

        `;

        const codeInput =
            document.getElementById("joinCode");

        const status =
            document.getElementById("joinStatus");

        const submit =
            document.getElementById("joinSubmit");

        codeInput.focus();

        document.getElementById("backCreate")
            .addEventListener("click", openCreateGroup);

        document.getElementById("cancelJoin")
            .addEventListener("click", closeDialog);

        document.getElementById("joinGroupForm")
            .addEventListener("submit", async event => {

                event.preventDefault();

                const inviteCode =
                    codeInput.value.trim();

                if (!inviteCode) return;

                submit.disabled = true;

                submit.textContent = "جاري الانضمام...";

                try {

                    const result = await request(
                        "/join-group",
                        {

                            method: "POST",

                            headers: {
                                "Content-Type": "application/json"
                            },

                            body: JSON.stringify({
                                inviteCode
                            })

                        }
                    );

                    showGroups();

                    await openGroupInfo(result.groupId);

                } catch (error) {

                    status.textContent = error.message;

                    submit.disabled = false;

                    submit.textContent = "الانضمام";

                }

            });

    }

    // ==============================
    // Group Information
    // ==============================

    async function openGroupInfo(groupId) {

        try {

            const data = await request(
                "/groups/" + groupId
            );

            openDialog();

            const group = data.group;

            const avatar = document.createElement("div");

            avatar.className = "group-preview";

            window.renderGroupAvatar(avatar, group);

            const title = document.createElement("h2");

            title.textContent = group.name;

            const description =
                document.createElement("p");

            description.className = "group-description";

            description.textContent =
                group.description || "لا يوجد وصف";

            dialog.appendChild(avatar);
            if (group.image) avatar.addEventListener("click", () => window.open(window.groupAvatarUrl(group), "_blank", "noopener"));
            if (data.canChangeImage) {
                const input = document.createElement("input");
                input.type = "file"; input.accept = "image/jpeg,image/png,image/webp"; input.hidden = true;
                const change = makeButton("📷 تغيير صورة المجموعة", "group-secondary", () => input.click());
                const remove = makeButton("حذف صورة المجموعة", "group-secondary", async () => {
                    if (!confirm("حذف صورة المجموعة؟")) return;
                    change.disabled = remove.disabled = true;
                    try { await request("/group-avatar/" + groupId, {method:"DELETE"}); await openGroupInfo(groupId); }
                    catch(e) { alert(e.message); } finally { change.disabled = remove.disabled = false; }
                });
                input.addEventListener("change", async () => {
                    if (!input.files[0]) return;
                    const body = new FormData(); body.append("avatar", input.files[0]);
                    change.disabled = remove.disabled = true;
                    try { await request("/group-avatar/" + groupId, {method:"POST",body}); await openGroupInfo(groupId); }
                    catch(e) { alert(e.message); } finally { change.disabled = remove.disabled = false; input.value = ""; }
                });
                dialog.append(input, change); if (group.image) dialog.append(remove);
            }

            dialog.appendChild(title);

            dialog.appendChild(description);

            // Invite Code

            if (group.invite_code) {

                const inviteBox =
                    document.createElement("div");

                inviteBox.className = "invite-box";

                const label =
                    document.createElement("p");

                label.textContent = "رمز الدعوة";

                const code =
                    document.createElement("div");

                code.className = "invite-code";

                code.textContent = group.invite_code;

                const copyButton = makeButton(

                    "📋 نسخ الرمز",

                    "group-secondary",

                    () => copyCode(
                        group.invite_code,
                        copyButton
                    )

                );

                inviteBox.appendChild(label);

                inviteBox.appendChild(code);

                inviteBox.appendChild(copyButton);

                dialog.appendChild(inviteBox);

            }

            // Members Title

            const membersTitle =
                document.createElement("h3");

            membersTitle.textContent =
                "👥 الأعضاء (" + data.membersCount + ")";

            dialog.appendChild(membersTitle);

        if (
            window.canOpenManagement?.() ||
            ["owner", "superadmin", "admin"].includes(data.myRole)
        ) {

            const bansButton = makeButton(
                "🚫 قائمة المحظورين",
                "group-secondary",
                () => window.showBannedMembers(groupId)
            );

            dialog.appendChild(bansButton);

        }

            // Display Members

            data.members.forEach(member => {

                const row = document.createElement("div");

                row.className = "group-member";

                const displayRole =
                    member.global_role === "creator"
                        ? "creator"
                        : member.role;

                const displayMember = {

                    ...member,

                    role: displayRole

                };

                const memberAvatar =
                    document.createElement("div");

                displayAvatar(
                    memberAvatar,
                    displayMember
                );

                const info =
                    document.createElement("div");

                info.className = "group-member-info";

                const name =
                    document.createElement("h4");

                displayName(name, displayMember);
                window.bindQuickRole?.(name, groupId, member.id);

                const username =
                    document.createElement("p");

                username.textContent =
                    "@" + member.username;

                info.appendChild(name);

                info.appendChild(username);

                if (member.id === group.owner_id) {

                    const owner =
                        document.createElement("small");

                    owner.textContent = "مالك المجموعة";

                    owner.style.color = "#FFD700";

                    info.appendChild(owner);

                }

                const badge =
                    createRoleBadge(displayMember);

                row.appendChild(memberAvatar);

                row.appendChild(info);

                row.appendChild(badge);

                dialog.appendChild(row);

        window.addManagementButton(
            row,
            groupId,
            member.id
        );

            });

            const close = makeButton(

                "إغلاق",

                "group-secondary",

                closeDialog

            );

            dialog.appendChild(close);

        } catch (error) {

            alert(error.message);

        }

    }

    // ==============================
    // Live Groups Updates
    // ==============================

    socket.on("groups-updated", () => {

        loadGroups();

    });

    socket.on("connect", () => {

        loadGroups();

    });

    // Initial Load

    loadGroups();

})();