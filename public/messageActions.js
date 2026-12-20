(() => {

    const dialog = document.createElement("dialog");

    dialog.className = "message-action-dialog";

    document.body.appendChild(dialog);

    // ==============================
    // Create Button
    // ==============================

    function addButton(text, action, style = "") {

        const button = document.createElement("button");

        button.type = "button";

        button.className = "action-item " + style;

        button.textContent = text;

        button.onclick = async () => {

            button.disabled = true;

            try {

                await action();

            } catch (error) {

                alert(error.message);

            } finally {

                button.disabled = false;

            }

        };

        dialog.appendChild(button);

        return button;

    }

    // ==============================
    // Send Request
    // ==============================

    async function post(url, data) {

        return request(url, {

            method: "POST",

            headers: {

                "Content-Type": "application/json"

            },

            body: JSON.stringify(data)

        });

    }

    // ==============================
    // Refresh Chat
    // ==============================

    function refreshChat(type, conversationId) {

        if (type === "private") {

            if (selectedUser?.id === conversationId) {

                loadMessages().catch(console.error);

            }

            loadConversations().catch(console.error);

        } else {

            window.refreshGroupMedia?.(conversationId);

        }

    }

    // ==============================
    // Edit Message
    // ==============================

    function editMessage(
        type,
        messageId,
        oldText,
        conversationId
    ) {

        dialog.innerHTML = `

            <h3>✏️ تعديل الرسالة</h3>

            <textarea
                class="edit-message-input"
                id="editedMessage"
                maxlength="2000"
            ></textarea>

        `;

        const input =
            document.getElementById("editedMessage");

        input.value = oldText;

        input.focus();

        addButton("💾 حفظ التعديل", async () => {

            const text = input.value.trim();

            if (!text) {

                alert("لا يمكن إرسال رسالة فارغة");

                return;

            }

            await post("/edit-message", {

                type,

                messageId,

                text

            });

            dialog.close();

            refreshChat(type, conversationId);

        });

        addButton(

            "إلغاء",

            () => dialog.close(),

            "cancel"

        );

    }

    // ==============================
    // Open Message Options
    // ==============================

    // Only report incoming bubbles actually visible in the open conversation.
    const seen = new Set();
    let timer, sending = false;
    const box = document.getElementById("groupMessagesBox");
    function scheduleViews() {
        clearTimeout(timer);
        timer = setTimeout(reportViews, 450);
    }
    async function reportViews() {
        if (!box || sending || document.hidden || !document.hasFocus() ||
            document.querySelector("dialog[open]") || !currentUser) return;
        const group = window.getActiveGroupId?.();
        if (!group || !box.clientHeight) return;
        const frame = box.getBoundingClientRect();
        const ids = [];
        for (const node of box.querySelectorAll("[data-view-message]")) {
            const id = Number(node.dataset.viewMessage);
            if (Number(node.dataset.viewGroup) !== group || seen.has(id)) continue;
            const r = node.getBoundingClientRect();
            const top = Math.max(0, frame.top, r.top);
            const bottom = Math.min(innerHeight, frame.bottom, r.bottom);
            if (!r.width || !r.height || bottom-top < Math.min(80,r.height*0.5)) continue;
            const hit = document.elementFromPoint(r.left+r.width/2,(top+bottom)/2);
            if (hit && node.contains(hit)) ids.push(id);
        }
        if (!ids.length) return;
        sending = true;
        let retry = false;
        try {
            await request("/group-views/"+group, {
                method:"POST", headers:{"Content-Type":"application/json"},
                body:JSON.stringify({messageIds:ids.slice(0,100)})
            });
            for (const id of ids.slice(0,100)) seen.add(id);
            while (seen.size>1500) seen.delete(seen.values().next().value);
        } catch { retry = true; }
        finally {
            sending = false;
            clearTimeout(timer);
            timer = setTimeout(reportViews, retry ? 15000 : 450);
        }
    }
    if (box) {
        new MutationObserver(scheduleViews).observe(box,{childList:true});
        box.addEventListener("scroll",scheduleViews,{passive:true});
        window.addEventListener("focus",scheduleViews);
        window.addEventListener("resize",scheduleViews);
        document.addEventListener("visibilitychange",scheduleViews);
        document.addEventListener("close",scheduleViews,true);
        new ResizeObserver(scheduleViews).observe(box);
    }

    async function showViewers(group,id) {
        const list = document.createElement("dialog");
        list.className = "message-action-dialog group-viewers";
        list.dir = "rtl";
        list.innerHTML = `<h3>من شاهد الرسالة؟</h3>
            <p>أول ظهور للرسالة على شاشة كل عضو</p>
            <section aria-live="polite">جارٍ التحميل…</section>
            <button type="button" class="action-item">تحديث</button>
            <button type="button" class="action-item cancel">إغلاق</button>`;
        const [refresh, close] = list.querySelectorAll("button");
        const body = list.querySelector("section");
        list.onclose = () => list.remove();
        close.onclick = () => list.close();
        refresh.onclick = async () => {
            refresh.disabled = true;
            try {
                const {viewers} = await request("/group-views/"+group+"/"+id,{cache:"no-store"});
                list.querySelector("h3").textContent = "شاهد الرسالة ("+viewers.length+")";
                body.replaceChildren();
                if (!viewers.length) body.textContent = "لم تُسجّل أي مشاهدة بعد.";
                for (const v of viewers) {
                    const row = document.createElement("div");
                    const name = document.createElement("strong");
                    const handle = document.createElement("bdi");
                    const when = document.createElement("time");
                    name.textContent = v.fullname;
                    handle.dir = "ltr";
                    handle.textContent = "@"+v.username;
                    when.textContent = new Date(v.seen_at).toLocaleString("ar-LB",{
                        day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"
                    });
                    row.append(name, handle, when);
                    body.append(row);
                }
            } catch (error) { body.textContent = error.message; }
            finally { refresh.disabled = false; }
        };
        document.body.append(list);
        dialog.close();
        list.showModal();
        await refresh.onclick();
    }

    async function openOptions(
        type,
        messageId,
        conversationId,
        mine, original
    ) {

        try {

            const data = await request(

                "/message-actions/" +
                type + "/" + messageId

            );

            if (data.deleted) return;

            dialog.innerHTML = `

                <h3>خيارات الرسالة</h3>

            `;

            addButton("↩️ رد", () => {
                dialog.close();
                window.chatReplies.begin(type,conversationId,original);
            });

            if (type === "group") {
                addButton("😊 من تفاعل مع الرسالة؟", () => {
                    dialog.close();
                    window.showGroupReactors(conversationId,messageId);
                });
            }
            if (type === "group" && mine) {
                addButton("👁 من شاهد الرسالة؟", () => showViewers(conversationId, messageId));
            }

            // Copy Message

            if (data.isText) {

        addButton("➡️ إعادة توجيه", () => {
            dialog.close();
            window.openForward(type, messageId, data.text);
        });

    

                addButton("📋 نسخ الرسالة", async () => {

                    try {

                        await navigator.clipboard
                            .writeText(data.text);

                        dialog.close();

                    } catch {

                        prompt(
                            "انسخ الرسالة",
                            data.text
                        );

                    }

                });

            }

            // Edit Message

            if (data.canEdit) {

                addButton("✏️ تعديل الرسالة", () => {

                    editMessage(

                        type,

                        messageId,

                        data.text,

                        conversationId

                    );

                });

            }

            // Delete Message

            if (data.canDelete) {

                addButton(

                    "🗑️ حذف للجميع",

                    async () => {

                        const confirmed = confirm(

                            "هل أنت متأكد من حذف الرسالة للجميع؟"

                        );

                        if (!confirmed) return;

                        await post("/delete-message", {

                            type,

                            messageId

                        });

                        dialog.close();

                        refreshChat(type, conversationId);

                    },

                    "delete"

                );

            }

            addButton(

                "إغلاق",

                () => dialog.close(),

                "cancel"

            );

            if (!dialog.open) {

                dialog.showModal();

            }

        } catch (error) {

            alert(error.message);

        }

    }

    // ==============================
    // Attach Actions To Messages
    // ==============================

    window.bindMessageActions = function (
        bubble,
        message,
        type,
        conversationId
    ) {

        if (message.is_deleted) {

            bubble.classList.add("deleted-message");

            return;

        }

        const mine = Number(message.sender_id) === Number(currentUser?.id);
        if (type === "group" && !mine) {
            bubble.dataset.viewMessage = message.id;
            bubble.dataset.viewGroup = conversationId;
        }

        if (message.edited_at) {

            const edited =
                document.createElement("small");

            edited.className = "edited-label";

            edited.textContent = "✏️ تم التعديل";

            bubble.appendChild(edited);

        }

        const button = document.createElement("button");

        button.type = "button";

        button.className = "message-options-btn";

        button.textContent = "⋮";

        button.title = "خيارات الرسالة";

        button.onclick = event => {

            event.stopPropagation();

            openOptions(

                type,

                message.id,

                conversationId, mine, message

            );

        };

        bubble.appendChild(button);

    };

    console.log("Message Actions Interface Ready");

})();