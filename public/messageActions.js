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

    async function openOptions(
        type,
        messageId,
        conversationId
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

                conversationId

            );

        };

        bubble.appendChild(button);

    };

    console.log("Message Actions Interface Ready");

})();