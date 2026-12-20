(() => {

    // ==============================
    // Available Emojis
    // ==============================

    const emojis = [

        "😀", "😃", "😄", "😁", "😆", "😅", "😂",
        "🤣", "😊", "😇", "🙂", "🙃", "😉", "😌",
        "😍", "🥰", "😘", "😋", "😎", "🤩", "🥳",
        "😏", "😒", "😞", "😔", "😟", "😕", "🙁",
        "😢", "😭", "😤", "😠", "😡", "🤬", "🤯",
        "😳", "🥺", "😱", "😴", "🤔", "🤫", "🫡",
        "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤",
        "🤍", "🤎", "💔", "💕", "💖", "💘", "💞",
        "🔥", "💯", "✨", "⭐", "🌟", "⚡", "💎",
        "👍", "👎", "👏", "🙌", "🙏", "🤝", "💪",
        "👀", "👑", "🦅", "🦁", "🐺", "🐯", "🐼",
        "🌹", "🌷", "🌸", "🌺", "🍀", "🌙", "☀️",
        "🎉", "🎊", "🎁", "🎂", "🏆", "🥇", "🎯",
        "⚽", "🎮", "🎧", "💻", "📱", "🚀", "🏎️",
        "🇱🇧", "🇬🇪", "🇸🇦", "🇦🇪", "🇮🇶", "🇪🇬", "🇸🇾"

    ];

    // ==============================
    // Allowed Reactions
    // ==============================

    const reactions = [

        "❤️", "😂", "😮", "😢",
        "😡", "👍", "👎", "🔥",
        "🦅", "😍", "🤣", "💯"

    ];

    let activePopup = null;

    const pendingRequests = new Map();

    const scheduledLoads = new Set();

    // ==============================
    // Close Popup
    // ==============================

    function closePopup() {

        if (activePopup) {

            activePopup.remove();

            activePopup = null;

        }

    }

    document.addEventListener("click", event => {

        if (
            activePopup &&
            !activePopup.contains(event.target)
        ) {

            closePopup();

        }

    });

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {

            closePopup();

        }

    });

    window.addEventListener("resize", closePopup);

    // ==============================
    // Popup Position
    // ==============================

    function positionPopup(popup, x, y) {

        const rect = popup.getBoundingClientRect();

        const left = Math.max(

            10,

            Math.min(

                x,

                window.innerWidth - rect.width - 10

            )

        );

        const top = Math.max(

            10,

            Math.min(

                y - rect.height - 10,

                window.innerHeight - rect.height - 10

            )

        );

        popup.style.left = left + "px";

        popup.style.top = top + "px";

    }

    // ==============================
    // Emoji Picker
    // ==============================

    function openEmojiPicker(button, input) {

        closePopup();

        const popup = document.createElement("div");

        popup.className = "emoji-picker";

        const title = document.createElement("h3");

        title.textContent = "الإيموجي";

        const grid = document.createElement("div");

        grid.className = "emoji-grid";

        emojis.forEach(emoji => {

            const item = document.createElement("button");

            item.type = "button";

            item.className = "emoji-item";

            item.textContent = emoji;

            item.onclick = event => {

                event.stopPropagation();

                const start = input.selectionStart;

                const end = input.selectionEnd;

                const newValue =

                    input.value.slice(0, start) +

                    emoji +

                    input.value.slice(end);

                if (
                    input.maxLength > 0 &&
                    newValue.length > input.maxLength
                ) {

                    return;

                }

                input.value = newValue;

                input.focus();

                const cursor = start + emoji.length;

                input.setSelectionRange(
                    cursor,
                    cursor
                );

                input.dispatchEvent(
                    new Event("input", {
                        bubbles: true
                    })
                );

            };

            grid.appendChild(item);

        });

        popup.appendChild(title);

        popup.appendChild(grid);

        document.body.appendChild(popup);

        activePopup = popup;

        const rect = button.getBoundingClientRect();

        positionPopup(

            popup,

            rect.left - 120,

            rect.top

        );

    }

    // ==============================
    // Add Emoji Button
    // ==============================

    function addEmojiButton(formId, inputId) {

        const form = document.getElementById(formId);

        const input = document.getElementById(inputId);

        if (!form || !input) return;

        if (form.querySelector(".emoji-button")) return;

        const button = document.createElement("button");

        button.type = "button";

        button.className = "emoji-button";

        button.textContent = "😊";

        button.title = "الإيموجي";

        button.setAttribute(
            "aria-label",
            "اختيار إيموجي"
        );

        form.insertBefore(button, input);

        button.onclick = event => {

            event.stopPropagation();

            if (
                activePopup?.classList.contains(
                    "emoji-picker"
                )
            ) {

                closePopup();

                return;

            }

            openEmojiPicker(button, input);

        };

    }

    addEmojiButton(
        "messageForm",
        "messageInput"
    );

    addEmojiButton(
        "groupMessageForm",
        "groupMessageInput"
    );

    // ==============================
    // Send Reaction
    // ==============================

    const sending = new Set();

    async function sendReaction(
        type,
        conversationId,
        messageId,
        emoji
    ) {

        const key = type + "-" + messageId;

        if (sending.has(key)) return;

        sending.add(key);

        try {

            await request("/react-message", {

                method: "POST",

                headers: {

                    "Content-Type": "application/json"

                },

                body: JSON.stringify({

                    type,

                    messageId,

                    emoji

                })

            });

            await loadReactions(type, conversationId);

        } catch (error) {

            alert(error.message);

        } finally {

            sending.delete(key);

        }

    }

    // ==============================
    // Reaction Menu
    // ==============================

    function openReactionMenu(
        type,
        conversationId,
        messageId,
        x,
        y
    ) {

        closePopup();

        const popup = document.createElement("div");

        popup.className = "reaction-popup";

        reactions.forEach(emoji => {

            const button = document.createElement("button");

            button.type = "button";

            button.className = "reaction-option";

            button.textContent = emoji;

            button.onclick = event => {

                event.stopPropagation();

                closePopup();

                sendReaction(

                    type,

                    conversationId,

                    messageId,

                    emoji

                );

            };

            popup.appendChild(button);

        });

        document.body.appendChild(popup);

        activePopup = popup;

        positionPopup(popup, x, y);

    }

    // ==============================
    // Add Reactions To Message
    // ==============================

    window.bindMessageReactions = function (
        bubble,
        messageId,
        type,
        conversationId
    ) {

        if (type==="group" && bubble.classList.contains("deleted-message")) return;
        bubble.dataset.messageId = messageId;

        bubble.dataset.chatType = type;

        bubble.dataset.conversationId = conversationId;

        const container = document.createElement("div");

        container.className = "message-reactions";

        const addButton = document.createElement("button");

        addButton.type = "button";

        addButton.className = "add-reaction-btn";

        addButton.textContent = "😊 +";

        addButton.title = "إضافة تفاعل";

        addButton.onclick = event => {

            event.stopPropagation();

            const rect =
                addButton.getBoundingClientRect();

            openReactionMenu(

                type,

                conversationId,

                messageId,

                rect.left - 100,

                rect.top

            );

        };

        bubble.appendChild(container);

        bubble.appendChild(addButton);

        // Right Click

        bubble.addEventListener(
            "contextmenu",
            event => {

                if (
                    event.target.closest(
                        "video, audio, a, button"
                    )
                ) return;

                event.preventDefault();

                openReactionMenu(

                    type,

                    conversationId,

                    messageId,

                    event.clientX - 100,

                    event.clientY

                );

            }
        );

        // Mobile Long Press

        let pressTimer;

        let startX = 0;

        let startY = 0;

        bubble.addEventListener(
            "touchstart",
            event => {

                if (
                    event.target.closest(
                        "video, audio, a, button"
                    )
                ) return;

                if (event.touches.length !== 1) return;

                startX = event.touches[0].clientX;

                startY = event.touches[0].clientY;

                clearTimeout(pressTimer);

                pressTimer = setTimeout(() => {

                    openReactionMenu(

                        type,

                        conversationId,

                        messageId,

                        startX - 120,

                        startY

                    );

                }, 550);

            },
            { passive: true }
        );

        bubble.addEventListener(
            "touchmove",
            event => {

                const touch = event.touches[0];

                if (
                    !touch ||
                    Math.abs(touch.clientX - startX) > 10 ||
                    Math.abs(touch.clientY - startY) > 10
                ) {

                    clearTimeout(pressTimer);

                }

            },
            { passive: true }
        );

        bubble.addEventListener("touchend", () => {

            clearTimeout(pressTimer);

        });

        bubble.addEventListener("touchcancel", () => {

            clearTimeout(pressTimer);

        });

        scheduleReactionLoad(
            type,
            conversationId
        );

    };

    // ==============================
    // Schedule Reactions
    // ==============================

    function scheduleReactionLoad(type, id) {

        const key = type + "-" + id;

        if (scheduledLoads.has(key)) return;

        scheduledLoads.add(key);

        queueMicrotask(() => {

            scheduledLoads.delete(key);

            loadReactions(type, id)
                .catch(console.error);

        });

    }

    // ==============================
    // Load Reactions
    // ==============================

    async function loadReactions(type, id) {

        if (!id) return;

        const key = type + "-" + id;

        const version =
            (pendingRequests.get(key) || 0) + 1;

        pendingRequests.set(key, version);

        const data = await request(

            "/reactions/" + type + "/" + id

        );

        if (pendingRequests.get(key) !== version) {

            return;

        }

        const boxes = document.querySelectorAll(

            '[data-chat-type="' + type + '"]' +

            '[data-conversation-id="' + id + '"]'

        );

        const grouped = new Map();

        data.forEach(reaction => {

            if (!grouped.has(reaction.messageId)) {

                grouped.set(reaction.messageId, []);

            }

            grouped.get(reaction.messageId)
                .push(reaction);

        });

        boxes.forEach(bubble => {

            const container = bubble.querySelector(
                ".message-reactions"
            );

            if (!container) return;

            container.replaceChildren();

            const messageId = Number(
                bubble.dataset.messageId
            );

            const items = grouped.get(messageId) || [];

            items.forEach(reaction => {

                const badge =
                    document.createElement("button");

                badge.type = "button";

                badge.className = "reaction-badge";

                if (reaction.mine) {

                    badge.classList.add("mine");

                }

                const emoji =
                    document.createElement("span");

                emoji.textContent = reaction.emoji;

                const count =
                    document.createElement("span");

                count.className = "reaction-count";

                count.textContent = reaction.total;

                badge.appendChild(emoji);

                badge.appendChild(count);

                badge.onclick = event => {

                    event.stopPropagation();

                    sendReaction(

                        type,

                        id,

                        messageId,

                        reaction.emoji

                    );

                };

                container.appendChild(badge);

            });
            if (type==="group" && items.length) {
                const who=document.createElement("button");
                who.type="button";
                who.className="reactor-link";
                who.textContent="من تفاعل؟";
                who.onclick=event=>{
                    event.stopPropagation();
                    window.showGroupReactors(id,messageId);
                };
                container.append(who);
            }


        });

    }

    // ==============================
    // Real-Time Updates
    // ==============================

    let openList = null;
    window.showGroupReactors = function(groupId,messageId) {
        if (window.getActiveGroupId?.() !== groupId) return;
        openList?.dialog.close();
        const dialog = document.createElement("dialog");
        dialog.className = "reactor-list";
        dialog.dir = "rtl";
        dialog.setAttribute("aria-label","من تفاعل مع الرسالة؟");
        dialog.innerHTML = `
            <header><h3>من تفاعل مع الرسالة؟</h3>
            <button type="button" aria-label="إغلاق">×</button></header>
            <nav aria-label="تصفية حسب التفاعل"></nav>
            <section aria-live="polite">جارٍ التحميل…</section>`;
        const filters=dialog.querySelector("nav"), body=dialog.querySelector("section");
        let selected="",version=0,people=[];
        function render() {
            const counts=new Map();
            for (const person of people) counts.set(person.emoji,(counts.get(person.emoji)||0)+1);
            if (!counts.has(selected)) selected="";
            filters.replaceChildren();
            for (const [key,n] of [["",people.length],...counts]) {
                const button=document.createElement("button");
                button.type="button";
                button.textContent=(key||"الكل")+" "+n;
                button.setAttribute("aria-pressed",String(selected===key));
                button.onclick=()=>{selected=key;body.scrollTop=0;render();};
                filters.append(button);
            }
            const rows=document.createDocumentFragment();
            for (const p of people) {
                if (selected && p.emoji!==selected) continue;
                const row=document.createElement("div");
                const name=document.createElement("bdi"),handle=document.createElement("bdi"),emoji=document.createElement("span");
                name.textContent=p.fullname;
                handle.dir="ltr";
                handle.textContent="@"+p.username;
                emoji.textContent=p.emoji;
                row.append(name,handle,emoji);
                rows.append(row);
            }
            if (!people.length) rows.append("لا توجد تفاعلات على هذه الرسالة بعد.");
            body.replaceChildren(rows);
        }
        async function refresh() {
            const seq=++version;
            if (window.getActiveGroupId?.()!==groupId) return dialog.close();
            try {
                const data=await request("/group-reactors/"+groupId+"/"+messageId,{cache:"no-store"});
                if(seq!==version || !dialog.open) return;
                people=data;
                render();
            } catch(error) {
                if(seq!==version || !dialog.open) return;
                filters.replaceChildren();
                body.textContent=error.message;
            }
        }
        dialog.querySelector("header button").onclick=()=>dialog.close();
        dialog.onclose=()=>{
            if(openList?.dialog===dialog) openList=null;
            dialog.remove();
        };
        openList={dialog,groupId,messageId,refresh};
        document.body.append(dialog);
        dialog.showModal();
        refresh();
    };
    socket.on("group-message-updated",data=>{
        if(openList?.groupId===data.groupId) openList?.refresh();
    });
    socket.on("connect",()=>openList?.refresh());

    socket.on("reactions-updated", data => {
        if (data.type==="group" && openList && openList.groupId===data.groupId &&
            openList.messageId===data.messageId) openList.refresh();

        if (
            data.type === "private" &&
            selectedUser
        ) {

            scheduleReactionLoad(
                "private",
                selectedUser.id
            );

        }

        if (
            data.type === "group" &&
            window.getActiveGroupId?.() === data.groupId
        ) {

            scheduleReactionLoad(
                "group",
                data.groupId
            );

        }

    });

    console.log("Emoji and Reaction Interface Ready");

})();