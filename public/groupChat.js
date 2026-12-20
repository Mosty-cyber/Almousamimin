(() => {

    let activeGroup = null;

        window.getActiveGroupId = function () {

            return activeGroup?.id || null;

        };

        window.refreshGroupMedia = function (id) {

            if (activeGroup?.id === id) {

                loadGroupMessages(true)
                    .catch(console.error);

            }

        };
    let infoFunction = null;
    let requestNumber = 0;

    const appContainer =
        document.querySelector(".app");

    const chatArea =
        document.querySelector(".chat-area");

    const welcome =
        document.getElementById("welcome");

    const privateWindow =
        document.getElementById("chatWindow");

    // ==============================
    // Create Group Chat Window
    // ==============================

    const groupWindow =
        document.createElement("div");

    groupWindow.className = "chat-window hidden";

    groupWindow.id = "groupChatWindow";

    groupWindow.innerHTML = `

        <div class="chat-header">

            <button id="groupBackBtn"
                    style="background:transparent;
                    color:white;
                    font-size:25px;">
                →
            </button>

            <div class="avatar"
                 id="groupChatAvatar">
                👥
            </div>

            <div id="groupHeaderInfo"
                 style="flex:1; cursor:pointer;">

                <h3 id="groupChatName"></h3>

                <p id="groupChatMembers"
                   style="color:#00c3ff;
                   font-size:13px;
                   margin-top:5px;">
                </p>

            </div>

            <button id="groupInfoBtn"
                    style="background:transparent;
                    color:white;
                    font-size:25px;">
                ⋮
            </button>

        </div>

        <div class="messages"
             id="groupMessagesBox">
        </div>

        <form class="message-box"
              id="groupMessageForm">

            <button type="button"
                    id="groupAttachBtn"
                    style="background:transparent;
                    font-size:23px;">
                📎
            </button>

            <input
                type="text"
                id="groupMessageInput"
                placeholder="اكتب رسالة للمجموعة..."
                maxlength="2000"
                autocomplete="off"
                required>

            <button type="submit"
                    class="send-btn">

                إرسال

            </button>

        </form>

    `;

    chatArea.appendChild(groupWindow);

    const groupMessagesBox =
        document.getElementById("groupMessagesBox");

    const groupMessageInput =
        document.getElementById("groupMessageInput");

    const groupMessageForm =
        document.getElementById("groupMessageForm");

    // ==============================
    // Open Group
    // ==============================

    const mentions = window.setupMentions(groupMessageInput, groupMessageForm);

    window.openGroupChat = async function (
        group,
        openInfo
    ) {

        window.chatReplies.clear("group");
        mentions.reset();
        activeGroup = group;

        infoFunction = openInfo;

        selectedUser = null;

        appContainer.classList.add("chat-open");

        welcome.classList.add("hidden");

        privateWindow.classList.add("hidden");

        groupWindow.classList.remove("hidden");

        document.getElementById("groupChatName")
            .textContent = group.name;

        window.renderGroupAvatar(document.getElementById("groupChatAvatar"), group);

        document.getElementById("groupChatMembers")
            .textContent =
                "👥 " + group.members_count + " عضو";

        groupMessagesBox.replaceChildren();

        groupMessageInput.value = "";

        try {

            await loadGroupMessages(true);

            groupMessageInput.focus({preventScroll: true});
            if (activeGroup?.id === group.id && localStorage.getItem("groupEntryEffects") !== "off") {
                fetch("/api/group-entry/" + group.id, {method:"POST", headers:{"Content-Type":"application/json","X-Business-Action":"1"},body:"{}"}).catch(console.error);
            }


        } catch (error) {

            alert(error.message);

        }

    };

    const entryToggle = document.createElement("button");
    entryToggle.type = "button";
    entryToggle.style.cssText = "background:transparent;color:inherit;font-size:18px";
    function updateEntryToggle() {
        const enabled = localStorage.getItem("groupEntryEffects") !== "off";
        entryToggle.textContent = enabled ? "✨" : "🔕";
        entryToggle.title = enabled ? "تعطيل تأثيرات الدخول" : "تفعيل تأثيرات الدخول";
        entryToggle.setAttribute("aria-label", entryToggle.title);
    }
    entryToggle.onclick = () => {localStorage.setItem("groupEntryEffects", localStorage.getItem("groupEntryEffects") === "off" ? "on" : "off");updateEntryToggle();};
    updateEntryToggle();
    document.getElementById("groupInfoBtn").before(entryToggle);
    socket.on("business-group-entry", data => {
        if (activeGroup?.id !== data.groupId || groupWindow.classList.contains("hidden") || localStorage.getItem("groupEntryEffects") === "off") return;
        const colors = {vip:"#e9b949",premium:"#b88cff",creator:"#60d9ff"};
        if (!colors[data.plan]) return;
        groupWindow.querySelector(".business-entry-toast")?.remove();
        const toast = document.createElement("div");
        toast.className = "business-entry-toast";
        toast.setAttribute("role","status");
        toast.style.setProperty("--entry-color",colors[data.plan]);
        toast.textContent = ({vip:"👑",premium:"💎",creator:"⚡"}[data.plan]) + " " + data.name + " دخل المجموعة";
        groupMessagesBox.before(toast);
        setTimeout(() => toast.remove(), 3000);
    });

    // ==============================
    // Load Group Messages
    // ==============================

    async function loadGroupMessages(forceScroll = false) {

        if (!activeGroup || !currentUser) return;

        const groupId = activeGroup.id;

        const version = ++requestNumber;

        const [messages,quotes] = await Promise.all([
            request("/group-messages/" + groupId), window.chatReplies.load("group",groupId)
        ]);

 const mediaFiles = await window.loadChatAttachments('group', groupId);

        if (version !== requestNumber ||
            activeGroup?.id !== groupId) {

            return;

        }

        const nearBottom =
            groupMessagesBox.scrollHeight -
            groupMessagesBox.scrollTop -
            groupMessagesBox.clientHeight < 100;

        groupMessagesBox.replaceChildren();

        // Empty Group

        if (messages.length === 0) {

            const empty = document.createElement("p");

            empty.className = "empty-list";

            empty.textContent =
                "👋 كن أول من يرسل رسالة في المجموعة";

            groupMessagesBox.appendChild(empty);

            return;

        }

        // Display Messages

        messages.forEach(message => {

            const bubble = document.createElement("div");

            const isMine =
                message.sender_id === currentUser.id;

            bubble.className =
                isMine ? "sent" : "received";

            if (message.role === "creator") {

                bubble.classList.add("creator-message");

            }

            // Author Information

            const author =
                document.createElement("div");

            author.className = "message-author";

            const authorName =
                document.createElement("span");

            displayName(authorName, message);
            window.bindQuickRole?.(authorName, groupId, message.sender_id);

            const roleBadge =
                createRoleBadge(message);

            author.appendChild(roleBadge);

            author.appendChild(authorName);

            // Message Text

            const text = document.createElement("p");

            text.textContent = message.message;

            text.dir = "auto";
            mentions.highlight(text,message);

            // Message Time

            const time =
                document.createElement("small");

            time.className = "message-time";

            const date = new Date(
                message.created_at.replace(" ", "T") + "Z"
            );

            time.textContent =
                date.toLocaleTimeString("ar-LB", {

                    hour: "2-digit",
                    minute: "2-digit"

                });

            bubble.appendChild(author);

            bubble.appendChild(text);

        window.renderChatMedia(
            bubble,
            text,
            mediaFiles.get(message.id)
        );

            bubble.appendChild(time);

        window.chatReplies.render(bubble,message,quotes.get(message.id),"group",groupId);
        window.bindMessageActions(
            bubble,
            message,
            "group",
            groupId
        );

        window.bindMessageReactions(
            bubble,
            message.id,
            "group",
            groupId
        );

            window.telegramDecorate?.(groupMessagesBox,bubble,message,true);
        groupMessagesBox.appendChild(bubble);

        });

        // Auto Scroll

        if (nearBottom || forceScroll) {

            groupMessagesBox.scrollTop =
                groupMessagesBox.scrollHeight;

        }

    }

    // ==============================
    // Send Group Messages
    // ==============================

    groupMessageForm.addEventListener(
        "submit",
        async event => {

            event.preventDefault();

            if (!activeGroup) return;

            const message =
                groupMessageInput.value.trim();

            if (!message) return;

            const groupId = activeGroup.id;

            const reply = window.chatReplies.get("group",groupId);
            mentions.close();
            groupMessageInput.value = "";

            try {

                await request("/send-group-message", {

                    method: "POST",

                    headers: {

                        "Content-Type": "application/json"

                    },

                    body: JSON.stringify({

                        groupId: groupId,

                        replyTo: reply?.originalId,
                        message: message

                    })

                });

            } catch (error) {

                if (activeGroup?.id === groupId &&
                    !groupMessageInput.value) {

                    groupMessageInput.value = message;

                }

                alert(error.message);

                return;

            }

            window.chatReplies.sent("group",reply);
            if (activeGroup?.id === groupId) {

                loadGroupMessages(true)
                    .catch(console.error);

                groupMessageInput.focus({preventScroll: true});

            }

        }
    );

    // ==============================
    // Real-Time Group Messages
    // ==============================

    socket.on("group-message-updated", data => {

        if (activeGroup &&
            activeGroup.id === data.groupId) {

            loadGroupMessages()
                .catch(console.error);

        }

    });

    // ==============================
    // Update Members Count
    // ==============================

    socket.on("groups-updated", async () => {

        if (!activeGroup) return;

        const groupId = activeGroup.id;

        try {

            const data = await request(
                "/groups/" + groupId
            );

            if (activeGroup?.id !== groupId) return;
            activeGroup.image = data.group.image;
            window.renderGroupAvatar(document.getElementById("groupChatAvatar"), data.group);

            document.getElementById("groupChatMembers")
                .textContent =
                    "👥 " + data.membersCount + " عضو";

        } catch (error) {

            console.error(error);

        }

    });

    // ==============================
    // Reconnect
    // ==============================

    socket.on("connect", () => {

        if (activeGroup) {

            loadGroupMessages()
                .catch(console.error);

        }

    });

    // ==============================
    // Group Information
    // ==============================

    function showGroupInformation() {

        if (activeGroup && infoFunction) {

            infoFunction(activeGroup.id);

        }

    }

    document.getElementById("groupHeaderInfo")
        .addEventListener(
            "click",
            showGroupInformation
        );

    document.getElementById("groupInfoBtn")
        .addEventListener(
            "click",
            showGroupInformation
        );

    // ==============================
    // Close Group
    // ==============================

    function closeGroupChat() {

        if (!activeGroup) return;

        window.chatReplies.clear("group");
        mentions.reset();
        activeGroup = null;

        infoFunction = null;

        requestNumber++;

        groupWindow.classList.add("hidden");

        appContainer.classList.remove("chat-open");

        welcome.classList.remove("hidden");

        groupMessagesBox.replaceChildren();

        groupMessageInput.value = "";

    }

    document.getElementById("groupBackBtn")
        .addEventListener("click", closeGroupChat);

    // ==============================
    // Switch To Private Messages
    // ==============================

    document.getElementById("privateTab")
        ?.addEventListener("click", closeGroupChat);

    document.getElementById("newChat")
        ?.addEventListener("click", closeGroupChat);

    document.getElementById("chatList")
        .addEventListener("click", event => {

            if (event.target.closest(".chat-item")) {

                closeGroupChat();

            }

        }, true);

    // ==============================
    // Attachments
    // ==============================

    document.getElementById("groupAttachBtn")
        .addEventListener("click", () => {

            alert("إرسال الصور والملفات قريباً");

        });

    socket.on("removed-from-group", data => {

            if (activeGroup?.id === data.groupId) {

                closeGroupChat();

                document.querySelectorAll("dialog[open]")
                    .forEach(dialog => dialog.close());

                alert(
                    data.action === "ban"
                    ? "تم حظرك من المجموعة"
                    : "تم طردك من المجموعة"
                );

            }

        });

        window.addEventListener("account-loaded", () => {
            if (activeGroup) loadGroupMessages().catch(console.error);
        });

        socket.on("group-admin-updated", data => {

            if (activeGroup?.id === data.groupId) {

                loadGroupMessages()
                    .catch(console.error);

            }

        });

        console.log("Group Chat Interface Ready");

})();