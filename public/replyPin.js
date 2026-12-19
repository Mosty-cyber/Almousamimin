(function () {

    const readMessages = new Set();
    const reportedMessages = new Set();
    const pendingMessages = new Set();

    let loadTimer;
    let reportTimer;
    let activeUserId = null;

    function getActiveUserId() {

        if (window.getActiveGroupId?.()) {
            return null;
        }

        if (!selectedUser) {
            return null;
        }

        return Number(selectedUser.id);
    }

    // Update message checkmarks

    function updateReceipt(messageId, animate = false) {

        const id = Number(messageId);

        readMessages.add(id);

        const elements = document.querySelectorAll(
            `[data-receipt-id="${id}"]`
        );

        elements.forEach(element => {

            element.textContent = "✓✓";

            element.classList.remove("sent");
            element.classList.add("read");

            element.title = "تمت القراءة";

            if (animate) {

                element.classList.add("just-read");

                setTimeout(() => {
                    element.classList.remove("just-read");
                }, 400);
            }
        });
    }

    // Load previously read messages

    async function loadReceipts(userId) {

        if (!userId) return;

        try {

            const receipts = await request(
                "/read-receipts/" + userId
            );

            if (!Array.isArray(receipts)) return;

            receipts.forEach(receipt => {
                updateReceipt(receipt.message_id);
            });

        } catch (error) {

            console.error(
                "Load Read Receipts Error:",
                error
            );
        }
    }

    // Check if a message is visible

    function isVisible(element) {

        if (!element.isConnected) return false;

        const rect = element.getBoundingClientRect();

        if (!rect.width || !rect.height) {
            return false;
        }

        let top = Math.max(rect.top, 0);
        let bottom = Math.min(
            rect.bottom,
            window.innerHeight
        );

        let left = Math.max(rect.left, 0);
        let right = Math.min(
            rect.right,
            window.innerWidth
        );

        let parent = element.parentElement;

        while (parent) {

            const style = getComputedStyle(parent);

            if (
                style.visibility === "hidden" ||
                style.display === "none"
            ) {
                return false;
            }

            const bounds = parent.getBoundingClientRect();

            if (style.overflowY !== "visible") {
                top = Math.max(top, bounds.top);
                bottom = Math.min(bottom, bounds.bottom);
            }

            if (style.overflowX !== "visible") {
                left = Math.max(left, bounds.left);
                right = Math.min(right, bounds.right);
            }

            parent = parent.parentElement;
        }

        return (
            bottom - top >= Math.min(30, rect.height) &&
            right > left
        );
    }

    // Send read status to server

    async function reportVisibleMessages() {

        if (
            document.hidden ||
            !document.hasFocus()
        ) {
            return;
        }

        const senderId = getActiveUserId();

        if (!senderId) return;

        const bubbles = document.querySelectorAll(
            "[data-incoming-message]"
        );

        const ids = [];

        for (const bubble of bubbles) {

            const id = Number(
                bubble.dataset.incomingMessage
            );

            const sender = Number(
                bubble.dataset.receiptSender
            );

            if (sender !== senderId) continue;

            if (reportedMessages.has(id)) continue;

            if (pendingMessages.has(id)) continue;

            if (!isVisible(bubble)) continue;

            ids.push(id);

            if (ids.length >= 100) break;
        }

        if (!ids.length) return;

        ids.forEach(id => pendingMessages.add(id));

        try {

            await request("/mark-messages-read", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    senderId,
                    messageIds: ids
                })
            });

            ids.forEach(id => {
                reportedMessages.add(id);
            });

        } catch (error) {

            console.error(
                "Mark Messages Read Error:",
                error
            );

        } finally {

            ids.forEach(id => {
                pendingMessages.delete(id);
            });
        }
    }

    function scheduleReadCheck() {

        clearTimeout(reportTimer);

        reportTimer = setTimeout(
            reportVisibleMessages,
            350
        );
    }

    // Attach checkmarks to private messages

    const originalActions = window.bindMessageActions;

    if (typeof originalActions !== "function") {

        console.error(
            "Message actions are not loaded"
        );

        return;
    }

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

        if (type !== "private") return;

        if (Number(message.is_deleted)) return;

        const messageId = Number(message.id);
        const senderId = Number(message.sender_id);
        const userId = Number(conversationId);

        if (
            !Number.isSafeInteger(messageId) ||
            !Number.isSafeInteger(senderId)
        ) {
            return;
        }

        // Messages sent by me

        if (senderId === Number(currentUser.id)) {

            if (!bubble.querySelector(".read-receipt")) {

                const receipt = document.createElement("span");

                receipt.className = "read-receipt sent";

                receipt.dataset.receiptId = messageId;

                receipt.textContent = "✓";

                receipt.title = "تم الإرسال";

                bubble.appendChild(receipt);

                if (readMessages.has(messageId)) {
                    updateReceipt(messageId);
                }
            }

            clearTimeout(loadTimer);

            loadTimer = setTimeout(() => {
                loadReceipts(userId);
            }, 150);

        } else {

            // Messages received from another user

            bubble.dataset.incomingMessage = messageId;

            bubble.dataset.receiptSender = senderId;

            scheduleReadCheck();
        }
    };

    // Real-time socket updates

    socket.on("messages-read", data => {

        if (!Array.isArray(data.messageIds)) {
            return;
        }

        data.messageIds.forEach(id => {
            updateReceipt(id, true);
        });
    });

    socket.on("connect", () => {

        loadReceipts(getActiveUserId());

        scheduleReadCheck();
    });

    // Detect when the user returns to the chat

    window.addEventListener("focus", () => {

        loadReceipts(getActiveUserId());

        scheduleReadCheck();
    });

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {

                loadReceipts(getActiveUserId());

                scheduleReadCheck();
            }
        }
    );

    document.addEventListener(
        "scroll",
        scheduleReadCheck,
        true
    );

    window.addEventListener(
        "resize",
        scheduleReadCheck
    );

    // Detect conversation changes

    setInterval(() => {

        const userId = getActiveUserId();

        if (userId !== activeUserId) {

            activeUserId = userId;

            if (userId) {
                loadReceipts(userId);
                scheduleReadCheck();
            }
        }

    }, 500);

    console.log("Read Receipts Interface Ready");

})();