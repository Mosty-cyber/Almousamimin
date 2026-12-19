(function () {

    const originalTitle = document.title;

    const privateCounts = new Map();
    const groupCounts = new Map();

    const lastGroupRead = new Map();

    let loading = false;
    let reloadNeeded = false;
    let refreshTimer;
    let markingGroup = false;

    // Create or update unread badge

    function updateBadge(item, count) {

        let badge = item.querySelector(".unread-badge");

        if (!count || count <= 0) {

            if (badge) badge.remove();

            item.classList.remove("has-unread");

            return;
        }

        if (!badge) {

            badge = document.createElement("span");

            badge.className = "unread-badge";

            item.appendChild(badge);
        }

        const oldCount = Number(
            badge.dataset.count || 0
        );

        badge.dataset.count = count;

        const text = count > 99
            ? "99+"
            : String(count);

        if (badge.textContent !== text) {
            badge.textContent = text;
        }

        badge.title =
            count + " رسالة غير مقروءة";

        item.classList.add("has-unread");

        if (count > oldCount) {

            badge.classList.add("new-message");

            setTimeout(() => {
                badge.classList.remove("new-message");
            }, 450);
        }
    }

    // Update private conversations and groups

    function renderBadges() {

        document.querySelectorAll(
            ".chat-item[data-unread-user]"
        ).forEach(item => {

            const id = Number(item.dataset.unreadUser);

            updateBadge(
                item,
                privateCounts.get(id) || 0
            );
        });

        document.querySelectorAll(
            ".group-item[data-unread-group]"
        ).forEach(item => {

            const id = Number(item.dataset.unreadGroup);

            updateBadge(
                item,
                groupCounts.get(id) || 0
            );
        });
    }

    // Load unread counters

    async function loadUnreadCounts() {

        if (loading) {

            reloadNeeded = true;

            return;
        }

        loading = true;

        try {

            const data = await request(
                "/unread-counts"
            );

            privateCounts.clear();
            groupCounts.clear();

            data.private.forEach(item => {

                privateCounts.set(
                    Number(item.id),
                    Number(item.count)
                );
            });

            data.groups.forEach(item => {

                groupCounts.set(
                    Number(item.id),
                    Number(item.count)
                );
            });

            const total = Number(data.total);

            document.title = total > 0
                ? `(${total > 99 ? "99+" : total}) ${originalTitle}`
                : originalTitle;

            renderBadges();

        } catch (error) {

            console.error(
                "Unread Counts Error:",
                error
            );

        } finally {

            loading = false;

            if (reloadNeeded) {

                reloadNeeded = false;

                scheduleRefresh();
            }
        }
    }

    function scheduleRefresh() {

        clearTimeout(refreshTimer);

        refreshTimer = setTimeout(
            loadUnreadCounts,
            250
        );
    }

    // Track visible group messages

    const visibleMessages = new Set();

    const observer = new IntersectionObserver(entries => {

        entries.forEach(entry => {

            if (entry.isIntersecting) {

                visibleMessages.add(entry.target);

            } else {

                visibleMessages.delete(entry.target);

                if (!entry.target.isConnected) {
                    observer.unobserve(entry.target);
                }
            }
        });

    }, {
        threshold: 0.01
    });

    const originalActions = window.bindMessageActions;

    if (typeof originalActions === "function") {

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

            if (type !== "group") return;

            bubble.dataset.unreadGroupId =
                conversationId;

            bubble.dataset.unreadMessageId =
                message.id;

            observer.observe(bubble);
        };
    }

    // Mark visible group messages as read

    async function markVisibleGroup() {

        if (
            document.hidden ||
            !document.hasFocus() ||
            markingGroup
        ) {
            return;
        }

        const groupId = Number(
            window.getActiveGroupId?.()
        );

        if (!groupId) return;

        let latestId = 0;

        for (const bubble of visibleMessages) {

            if (!bubble.isConnected) {

                observer.unobserve(bubble);

                visibleMessages.delete(bubble);

                continue;
            }

            if (
                Number(bubble.dataset.unreadGroupId)
                !== groupId
            ) {
                continue;
            }

            const messageId = Number(
                bubble.dataset.unreadMessageId
            );

            if (Number.isSafeInteger(messageId)) {

                latestId = Math.max(
                    latestId,
                    messageId
                );
            }
        }

        if (!latestId) return;

        if (
            latestId <=
            (lastGroupRead.get(groupId) || 0)
        ) {
            return;
        }

        markingGroup = true;

        try {

            await request("/mark-group-read", {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    groupId,
                    messageId: latestId
                })
            });

            lastGroupRead.set(groupId, latestId);

            scheduleRefresh();

        } catch (error) {

            console.error(
                "Mark Group Read Error:",
                error
            );

        } finally {

            markingGroup = false;
        }
    }

    // Detect newly rendered conversation items

    const listObserver = new MutationObserver(records => {

        for (const record of records) {

            for (const node of record.addedNodes) {

                if (!(node instanceof Element)) continue;

                if (
                    node.matches(
                        ".chat-item, .group-item"
                    ) ||
                    node.querySelector(
                        ".chat-item, .group-item"
                    )
                ) {

                    renderBadges();

                    return;
                }
            }
        }
    });

    listObserver.observe(document.body, {
        childList: true,
        subtree: true
    });

    // Socket events

    socket.on("messages-updated", scheduleRefresh);

    socket.on("group-message-updated", scheduleRefresh);

    socket.on("groups-updated", scheduleRefresh);

    socket.on("unread-updated", scheduleRefresh);

    socket.on("connect", scheduleRefresh);

    window.addEventListener(
        "private-receipts-saved",
        scheduleRefresh
    );

    window.addEventListener("focus", scheduleRefresh);

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {
                scheduleRefresh();
            }
        }
    );

    setInterval(markVisibleGroup, 800);

    setInterval(loadUnreadCounts, 15000);

    loadUnreadCounts();

    console.log("Unread Interface Ready");

})();