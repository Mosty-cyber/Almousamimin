(function () {

    const indicator = document.createElement("div");

    indicator.className = "typing-indicator";
    indicator.hidden = true;

    indicator.innerHTML = `
        <span>يكتب الآن</span>

        <div class="typing-dots">
            <span></span>
            <span></span>
            <span></span>
        </div>
    `;

    document.body.appendChild(indicator);

    let stopTimer;
    let hideTimer;
    let lastSent = 0;
    let activeReceiver = null;
    let typingSender = null;

    function getReceiver() {

        if (window.getActiveGroupId?.()) {
            return null;
        }

        if (!selectedUser) {
            return null;
        }

        return Number(selectedUser.id);
    }

    function sendTyping(receiverId, typing) {

        if (!receiverId) return;

        request("/typing", {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                receiverId,
                typing
            })

        }).catch(error => {
            console.error("Typing:", error);
        });
    }

    function stopTyping() {

        clearTimeout(stopTimer);

        if (activeReceiver) {
            sendTyping(activeReceiver, false);
        }

        activeReceiver = null;
        lastSent = 0;
    }

    function hideIndicator() {

        indicator.hidden = true;
        typingSender = null;

        clearTimeout(hideTimer);
    }

    function positionIndicator() {

        const rect = messageInput.getBoundingClientRect();

        if (!rect.width || !rect.height) {
            hideIndicator();
            return;
        }

        indicator.style.right =
            Math.max(8, window.innerWidth - rect.right) + "px";

        indicator.style.bottom =
            (window.innerHeight - rect.top + 10) + "px";
    }

    messageInput.addEventListener("input", () => {

        const receiverId = getReceiver();

        if (!receiverId || !messageInput.value.trim()) {
            stopTyping();
            return;
        }

        if (
            activeReceiver &&
            activeReceiver !== receiverId
        ) {
            stopTyping();
        }

        const now = Date.now();

        if (now - lastSent >= 1000) {

            sendTyping(receiverId, true);

            activeReceiver = receiverId;
            lastSent = now;
        }

        clearTimeout(stopTimer);

        stopTimer = setTimeout(stopTyping, 2000);
    });

    messageInput.addEventListener("blur", stopTyping);

    messageInput.addEventListener("keydown", event => {

        if (
            event.key === "Enter" &&
            !event.shiftKey
        ) {
            stopTyping();
        }
    });

    socket.on("private-typing", data => {

        if (
            Number(data.senderId) !== getReceiver()
        ) {
            return;
        }

        if (!data.typing) {
            hideIndicator();
            return;
        }

        typingSender = Number(data.senderId);

        indicator.hidden = false;

        positionIndicator();

        clearTimeout(hideTimer);

        hideTimer = setTimeout(hideIndicator, 3000);
    });

    socket.on("disconnect", hideIndicator);

    window.addEventListener("resize", () => {

        if (!indicator.hidden) {
            positionIndicator();
        }
    });

    setInterval(() => {

        const receiverId = getReceiver();

        if (
            typingSender &&
            typingSender !== receiverId
        ) {
            hideIndicator();
        }

        if (
            activeReceiver &&
            (
                activeReceiver !== receiverId ||
                !messageInput.value.trim()
            )
        ) {
            stopTyping();
        }

    }, 300);

    console.log("Typing Interface Ready");

})();