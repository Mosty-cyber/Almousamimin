(function () {

    const readMessages = new Set();
    const reportedMessages = new Set();
    const pendingMessages = new Set();
    const visibleMessages = new Set();

    let loadTimer;
    let reportTimer;
    let activeUserId = null;
    let checking = false;

    // Current private conversation

    function getActiveUserId() {

        if (window.getActiveGroupId?.()) {
            return null;
        }

        if (!selectedUser) {
            return null;
        }

        return Number(selectedUser.id);
    }

    // Update blue checkmarks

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

    // Load saved receipts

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
                "Load Receipts Error:",
                error
            );
        }
    }

    // Detect visible messages

    const observer = new IntersectionObserver(
        entries => {

            entries.forEach(entry => {

                if (entry.isIntersecting) {

                    visibleMessages.add(entry.target);

                } else {

                    visibleMessages.delete(entry.target);
                }

                if (!entry.target.isConnected) {

                    visibleMessages.delete(entry.target);
                    observer.unobserve(entry.target);
                }
            });

            scheduleReadCheck();

        },
        {
            threshold: 0.01
        }
    );

    // Save visible messages as read

    async function reportVisibleMessages() {

        if (
            checking ||
            document.hidden ||
            !document.hasFocus()
        ) {
            return;
        }

        const senderId = getActiveUserId();

        if (!senderId) return;

        const ids = new Set();

        for (const bubble of visibleMessages) {

            if (!bubble.isConnected) {

                visibleMessages.delete(bubble);
                observer.unobserve(bubble);

                continue;
            }

            const id = Number(
                bubble.dataset.incomingMessage
            );

            const sender = Number(
                bubble.dataset.receiptSender
            );

            if (sender !== senderId) continue;

            if (!Number.isSafeInteger(id)) continue;

            if (reportedMessages.has(id)) continue;

            if (pendingMessages.has(id)) continue;

            if (!bubble.getClientRects().length) continue;

            ids.add(id);

            if (ids.size >= 100) break;
        }

        if (!ids.size) return;

        checking = true;

        const messageIds = Array.from(ids);

        messageIds.forEach(id => {
            pendingMessages.add(id);
        });

        try {

            const result = await request(
                "/mark-messages-read",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        senderId,
                        messageIds
                    })
                }
            );

            if (!result.success) {
                throw new Error("Read update failed");
            }

            messageIds.forEach(id => {
                reportedMessages.add(id);
            });

            // Refresh unread counter immediately

            window.dispatchEvent(
                new Event("private-receipts-saved")
            );

        } catch (error) {

            console.error(
                "Mark Read Error:",
                error
            );

        } finally {

            messageIds.forEach(id => {
                pendingMessages.delete(id);
            });

            checking = false;
        }
    }

    function scheduleReadCheck() {

        clearTimeout(reportTimer);

        reportTimer = setTimeout(
            reportVisibleMessages,
            250
        );
    }

    // Connect receipts to message bubbles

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

        // My outgoing messages

        if (senderId === Number(currentUser.id)) {

            if (!bubble.querySelector(".read-receipt")) {

                const receipt =
                    document.createElement("span");

                receipt.className = "read-receipt sent";

                receipt.dataset.receiptId = messageId;

                receipt.textContent = "✓";

                receipt.title = "تم الإرسال";

                (bubble.querySelector(".message-time") || bubble).appendChild(receipt);

                if (readMessages.has(messageId)) {

                    updateReceipt(messageId);
                }
            }

            clearTimeout(loadTimer);

            loadTimer = setTimeout(() => {

                loadReceipts(userId);

            }, 150);

        } else {

            // Incoming messages

            bubble.dataset.incomingMessage =
                messageId;

            bubble.dataset.receiptSender =
                senderId;

            observer.observe(bubble);

            scheduleReadCheck();
        }
    };

    // Real-time updates

    socket.on("messages-read", data => {

        if (!Array.isArray(data.messageIds)) return;

        data.messageIds.forEach(id => {
            updateReceipt(id, true);
        });
    });

    socket.on("messages-updated", () => {
        scheduleReadCheck();
    });

    socket.on("connect", () => {

        loadReceipts(getActiveUserId());

        scheduleReadCheck();
    });

    // Window visibility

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

    // Conversation changes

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

    // Retry visible unread messages

    setInterval(reportVisibleMessages, 1500);

    console.log("==============================");
    console.log("READ RECEIPTS V3 READY");
    console.log("Blue Checkmarks: Enabled");
    console.log("Auto Refresh: Enabled");
    console.log("Unread Counter Sync: Enabled");
    console.log("==============================");

})();