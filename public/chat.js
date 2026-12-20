const socket = io();

let currentUser = null;
let selectedUser = null;

const menu = document.getElementById("menu");
const searchInput = document.getElementById("searchInput");
const chatList = document.getElementById("chatList");
const messagesBox = document.getElementById("messages");
const messageInput = document.getElementById("messageInput");
const messageForm = document.getElementById("messageForm");
const adminPanelBtn = document.getElementById("adminPanelBtn");

let messageRequest = 0;
let listRequest = 0;

// ==============================
// API Requests
// ==============================

async function request(url, options = {}) {

    const response = await fetch(url, options);

    if (response.status === 401) {

        window.location.replace("/");

        throw new Error("انتهت جلسة تسجيل الدخول");

    }

    const data = await response.json();

    if (!response.ok) {

        throw new Error(data.message || "حدث خطأ");

    }

    return data;

}

// ==============================
// Create Role Badge
// ==============================

function createRoleBadge(user) {

    const badge = document.createElement("span");

    badge.className = "role-badge role-" + user.role;

    if (user.roleInfo) {

        badge.textContent =
            user.roleInfo.icon + " " + user.roleInfo.name;

    } else {

        badge.textContent = "👤 العضو";

    }

    return badge;

}

// ==============================
// Create Username
// ==============================

function displayName(element, user) {

    element.replaceChildren();
    window.businessDecorate?.(element,user,"name");

    const name = document.createElement("span");

    name.textContent = user.fullname;

    if (user.role === "creator") {

        name.className = "creator-name";

    }

    element.appendChild(name);

    if (user.role === "creator") {

        const verified = document.createElement("span");

        verified.className = "verified-badge";

        verified.textContent = "✓";

        element.appendChild(verified);

    }

}

// ==============================
// Avatar Design
// ==============================

function displayAvatar(element, user) {

    element.className = "avatar";
    window.businessDecorate?.(element,user,"avatar");

    element.textContent =
        user.fullname.charAt(0).toUpperCase();

    if (user.role === "creator") {

        element.classList.add("creator-avatar");

    }

}

// ==============================
// Load Current User
// ==============================

async function loadUser() {

    const data = await request("/me");

    if (!data.user) {

        window.location.replace("/");

        return;

    }

    currentUser = data.user;
    window.dispatchEvent(new Event("account-loaded"));

    displayName(
        document.getElementById("fullName"),
        currentUser
    );

    displayAvatar(
        document.getElementById("avatar"),
        currentUser
    );

    document.getElementById("username").textContent =
        "@" + currentUser.username;

    const myRole = document.getElementById("myRole");

    myRole.replaceChildren();

    myRole.appendChild(createRoleBadge(currentUser));

    if (currentUser.roleInfo?.level >= 70) {

        adminPanelBtn.classList.remove("hidden");

    } else {

        adminPanelBtn.classList.add("hidden");

    }

    await loadConversations();

}

loadUser().catch(error => alert(error.message));

// ==============================
// Display Conversations
// ==============================

function displayUsers(users) {

    chatList.innerHTML = "";

    if (users.length === 0) {

        const empty = document.createElement("p");

        empty.className = "empty-list";

        empty.textContent = searchInput.value.trim()
            ? "لم يتم العثور على مستخدم"
            : "لا توجد محادثات بعد";

        chatList.appendChild(empty);

        return;

    }

    users.forEach(user => {

        const item = document.createElement("div");

        item.className = "chat-item";
item.dataset.unreadUser = user.id;

        if (selectedUser?.id === user.id) {

            item.classList.add("active");

        }

        const avatar = document.createElement("div");

        displayAvatar(avatar, user);

        const info = document.createElement("div");

        info.className = "chat-info";

        const name = document.createElement("h3");

        displayName(name, user);

        const preview = document.createElement("p");

        preview.textContent =
            user.message || "@" + user.username;

        info.appendChild(name);

        info.appendChild(createRoleBadge(user));

        info.appendChild(preview);

        item.appendChild(avatar);

        item.appendChild(info);

        item.addEventListener("click", () => {

            openChat(user);

        });

        chatList.appendChild(item);

    });

}

// ==============================
// Load Conversations
// ==============================

async function loadConversations() {

    const version = ++listRequest;

    const search = searchInput.value.trim();

    let users;

    if (search) {

        users = await request(
            "/search-users?q=" + encodeURIComponent(search)
        );

    } else {

        users = await request("/conversations");

    }

    if (version === listRequest) {

        displayUsers(users);

    }

}

// ==============================
// Search Users
// ==============================

searchInput.addEventListener("input", () => {

    loadConversations().catch(console.error);

});

// ==============================
// Chat Header
// ==============================

function updateChatHeader(user) {

    displayName(
        document.getElementById("chatName"),
        user
    );

    displayAvatar(
        document.getElementById("chatAvatar"),
        user
    );

    const chatRole = document.getElementById("chatRole");

    chatRole.replaceChildren();

    chatRole.appendChild(createRoleBadge(user));

    document.getElementById("chatStatus").textContent =
        "@" + user.username;

}

// ==============================
// Open Chat
// ==============================

function openChat(user) {
    window.chatReplies.clear("private");

    selectedUser = user;

    searchInput.value = "";

    messageInput.value = "";

    messagesBox.innerHTML = "";

    document.querySelector(".app")
        .classList.add("chat-open");

    document.getElementById("welcome")
        .classList.add("hidden");

    document.getElementById("chatWindow")
        .classList.remove("hidden");

    updateChatHeader(user);

    loadMessages().catch(error => alert(error.message));

    loadConversations().catch(console.error);

    messageInput.focus({preventScroll: true});

}

// ==============================
// Load Messages
// ==============================

async function loadMessages() {

    if (!selectedUser || !currentUser) return;

    const version = ++messageRequest;

    const userId = selectedUser.id;

    const [messages,quotes] = await Promise.all([
        request("/messages/" + userId), window.chatReplies.load("private",userId)
    ]);

 const mediaFiles = await window.loadChatAttachments('private', userId);

    if (version !== messageRequest ||
        selectedUser?.id !== userId) {

        return;

    }

    messagesBox.innerHTML = "";

    if (messages.length === 0) {

        const empty = document.createElement("p");

        empty.className = "empty-list";

        empty.textContent =
            "ابدأ المحادثة بإرسال رسالة";

        messagesBox.appendChild(empty);

    }

    messages.forEach(message => {

        const bubble = document.createElement("div");

        if (message.sender_id === currentUser.id) {

            bubble.className = "sent";

        } else {

            bubble.className = "received";

        }

        if (message.role === "creator") {

            bubble.classList.add("creator-message");

        }

        const author = document.createElement("div");

        author.className = "message-author";

        const name = document.createElement("span");

        displayName(name, message);

        author.appendChild(createRoleBadge(message));

        author.appendChild(name);

        const text = document.createElement("p");

        text.textContent = message.message;

        text.dir = "auto";

        const time = document.createElement("small");

        time.className = "message-time";

        const date = new Date(
            message.created_at.replace(" ", "T") + "Z"
        );

        time.textContent = date.toLocaleTimeString(
            "ar-LB",
            {
                hour: "2-digit",
                minute: "2-digit"
            }
        );

        bubble.appendChild(author);

        bubble.appendChild(text);

        window.renderChatMedia(
            bubble,
            text,
            mediaFiles.get(message.id)
        );

        if(message.verified_gift && !message.is_deleted){
            const catalog={rose:['🌹','وردة'],heart:['❤️','قلب'],bear:['🧸','دبدوب'],ring:['💍','خاتم'],crown:['👑','تاج'],diamond:['💎','ألماسة'],car:['🏎️','سيارة'],rocket:['🚀','صاروخ'],castle:['🏰','قصر']};
            const gift=catalog[message.verified_gift];
            if(gift){const card=document.createElement('div');card.className='verified-gift-card';const emoji=document.createElement('strong');emoji.textContent=gift[0];const label=document.createElement('div');label.textContent='هدية: '+gift[1];const price=document.createElement('small');price.textContent=message.gift_price+' 🪙 — هدية مؤكدة';card.append(emoji,label,price);text.hidden=true;text.style.display='none';bubble.append(card);}
        }
        bubble.appendChild(time);

        window.chatReplies.render(bubble,message,quotes.get(message.id),"private",userId);
        window.bindMessageActions(
            bubble,
            message,
            "private",
            userId
        );

        window.bindMessageReactions(
            bubble,
            message.id,
            "private",
            userId
        );

        window.telegramDecorate?.(messagesBox,bubble,message,false);
        messagesBox.appendChild(bubble);

    });

    messagesBox.scrollTop = messagesBox.scrollHeight;

}

// ==============================
// Send Messages
// ==============================

messageForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const message = messageInput.value.trim();

    if (!message || !selectedUser) return;

    const receiverId = selectedUser.id;
    const reply = window.chatReplies.get("private",receiverId);

    messageInput.value = "";

    try {

        await request(reply ? "/reply-message" : "/send-message", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify(reply ? {
                type:"private",conversationId:receiverId,originalId:reply.originalId,text:message
            } : {receiverId,message})

        });

    } catch (error) {

        if (selectedUser?.id === receiverId &&
            !messageInput.value) {

            messageInput.value = message;

        }

        alert(error.message);

        return;

    }

    window.chatReplies.sent("private",reply);
    if (selectedUser?.id !== receiverId) return;
    loadMessages().catch(console.error);

    loadConversations().catch(console.error);

    messageInput.focus({preventScroll: true});

});

// ==============================
// Real-Time Messages
// ==============================

socket.on("messages-updated", () => {

    loadConversations().catch(console.error);

    if (selectedUser) {

        loadMessages().catch(console.error);

    }

});

// ==============================
// Real-Time Role Updates
// ==============================

socket.on("roles-updated", async () => {

    try {

        await loadUser();

        if (selectedUser) {

            const id = selectedUser.id;

            const data = await request("/users/" + id);

            if (selectedUser?.id === id) {

                selectedUser = data.user;

                updateChatHeader(selectedUser);

                await loadMessages();

            }

        }

    } catch (error) {

        console.error(error);

    }

});

// ==============================
// Reconnect
// ==============================

socket.on("connect", () => {

    console.log("Connected to server");

    if (currentUser) {

        loadConversations().catch(console.error);

        loadMessages().catch(console.error);

    }

});

// ==============================
// New Chat
// ==============================

function startNewChat() {

    searchInput.focus();

    searchInput.placeholder = "اكتب اسم المستخدم هنا...";

}

document.getElementById("newChat")
    .addEventListener("click", startNewChat);

document.getElementById("startChat")
    .addEventListener("click", startNewChat);

// ==============================
// Back Button
// ==============================

document.getElementById("backBtn")
    .addEventListener("click", () => {

        selectedUser = null;

        document.querySelector(".app")
            .classList.remove("chat-open");

        document.getElementById("chatWindow")
            .classList.add("hidden");

        document.getElementById("welcome")
            .classList.remove("hidden");

        loadConversations().catch(console.error);

    });

// ==============================
// Menu
// ==============================

document.getElementById("menuBtn")
    .addEventListener("click", () => {

        menu.classList.toggle("hidden");

    });

document.getElementById("closeMenu")
    .addEventListener("click", () => {

        menu.classList.add("hidden");

    });

// ==============================
// User Profile
// ==============================

document.getElementById("profileBtn")
    .addEventListener("click", () => {

        if (!currentUser) return;

        alert(
            "الاسم: " + currentUser.fullname +
            "\nاسم المستخدم: @" + currentUser.username +
            "\nالرتبة: " + currentUser.roleInfo.name +
            "\nID: " + currentUser.id
        );

        menu.classList.add("hidden");

    });

// ==============================
// Administration Panel
// ==============================

async function openAdminPanel() {

    if (!currentUser ||
        currentUser.roleInfo.level < 70) {

        alert("ليس لديك صلاحية");

        return;

    }

    menu.classList.add("hidden");

    const username = prompt(
        "أدخل اسم المستخدم الذي تريد تغيير رتبته"
    );

    if (!username || !username.trim()) return;

    try {

        const search = username.trim()
            .replace(/^@/, "")
            .toLowerCase();

        const users = await request(
            "/search-users?q=" + encodeURIComponent(search)
        );

        const target = users.find(
            user => user.username === search
        );

        if (!target) {

            alert("لم يتم العثور على المستخدم");

            return;

        }

        await openRoleManager(target.id);

    } catch (error) {

        alert(error.message);

    }

}

adminPanelBtn.addEventListener(
    "click",
    openAdminPanel
);

// ==============================
// Role Manager Window
// ==============================

async function openRoleManager(userId) {

    try {

        const data = await request("/users/" + userId);

        const user = data.user;

        const availableRoles = data.availableRoles;

        if (availableRoles.length === 0) {

            alert("لا يمكنك تعديل رتبة هذا المستخدم");

            return;

        }

        const dialog = document.createElement("dialog");

        dialog.style.cssText = `
            background: #101a2e;
            color: white;
            border: 1px solid #0066ff;
            border-radius: 22px;
            padding: 30px;
            width: 380px;
            max-width: 92%;
            margin: auto;
            text-align: center;
            box-shadow: 0 0 40px #0066ff44;
        `;

        const title = document.createElement("h2");

        title.textContent = "👑 إدارة الرتب";

        title.style.marginBottom = "20px";

        const name = document.createElement("h3");

        name.textContent = user.fullname;

        name.style.marginBottom = "10px";

        const username = document.createElement("p");

        username.textContent = "@" + user.username;

        username.style.color = "#94a3b8";

        username.style.marginBottom = "12px";

        const currentRole = createRoleBadge(user);

        const select = document.createElement("select");

        select.style.cssText = `
            width: 100%;
            padding: 15px;
            margin: 20px 0;
            background: #1b2941;
            color: white;
            border: 1px solid #334155;
            border-radius: 12px;
            font-size: 16px;
            cursor: pointer;
        `;

        availableRoles.forEach(role => {

            const option = document.createElement("option");

            option.value = role.key;

            option.textContent =
                role.icon + " " + role.name;

            if (role.key === user.role) {

                option.selected = true;

            }

            select.appendChild(option);

        });

        const saveBtn = document.createElement("button");

        saveBtn.textContent = "حفظ الرتبة";

        saveBtn.style.cssText = `
            width: 100%;
            padding: 14px;
            background: #0066ff;
            color: white;
            font-size: 16px;
            border-radius: 12px;
            margin-bottom: 10px;
        `;

        const cancelBtn = document.createElement("button");

        cancelBtn.textContent = "إلغاء";

        cancelBtn.style.cssText = `
            width: 100%;
            padding: 14px;
            background: #27344c;
            color: white;
            font-size: 16px;
            border-radius: 12px;
        `;

        saveBtn.addEventListener("click", async () => {

            const newRole = select.value;

            if (newRole === user.role) {

                dialog.close();

                return;

            }

            const selectedRole =
                select.options[select.selectedIndex].textContent;

            const confirmed = confirm(
                "هل تريد تغيير رتبة " +
                user.fullname +
                " إلى " +
                selectedRole +
                "؟"
            );

            if (!confirmed) return;

            saveBtn.disabled = true;

            try {

                const result = await request("/change-role", {

                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        userId: user.id,

                        role: newRole

                    })

                });

                dialog.close();

                alert(result.message);

                await loadConversations();

                if (selectedUser?.id === user.id) {

                    selectedUser = result.user;

                    updateChatHeader(result.user);

                    await loadMessages();

                }

            } catch (error) {

                alert(error.message);

                saveBtn.disabled = false;

            }

        });

        cancelBtn.addEventListener("click", () => {

            dialog.close();

        });

        dialog.addEventListener("close", () => {

            dialog.remove();

        });

        dialog.appendChild(title);
        dialog.appendChild(name);
        dialog.appendChild(username);
        dialog.appendChild(currentRole);
        dialog.appendChild(select);
        dialog.appendChild(saveBtn);
        dialog.appendChild(cancelBtn);

        document.body.appendChild(dialog);

        dialog.showModal();

    } catch (error) {

        alert(error.message);

    }

}

// ==============================
// Settings
// ==============================

document.getElementById("settingsBtn")
    .addEventListener("click", () => {

        alert("الإعدادات قريباً");

    });

// ==============================
// Groups
// ==============================

document.getElementById("newGroup")
    .addEventListener("click", () => {

        alert("سنضيف المجموعات في المرحلة القادمة");

    });

// ==============================
// Attachments
// ==============================

document.getElementById("attachBtn")
    .addEventListener("click", () => {

        alert("إرسال الصور والملفات قريباً");

    });

// ==============================
// Logout
// ==============================

document.getElementById("logoutBtn")
    .addEventListener("click", async () => {

        try {

            await request("/logout", {

                method: "POST"

            });

            socket.disconnect();

            window.location.replace("/");

        } catch (error) {

            alert(error.message);

        }

    });