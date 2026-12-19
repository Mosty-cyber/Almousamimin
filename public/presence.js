(function () {

    const statusElement =
        document.getElementById("chatStatus");

    if (!statusElement) {
        console.error("Chat status element not found");
        return;
    }

    let previousUserId = null;
    let requestVersion = 0;

    function getActiveUser() {

        if (window.getActiveGroupId?.()) {
            return null;
        }

        if (!selectedUser) {
            return null;
        }

        return Number(selectedUser.id);
    }

    // Format last seen in Arabic

    function formatLastSeen(value) {

        if (!value) {
            return "غير متصل";
        }

        let dateValue = String(value);

        if (
            /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
                .test(dateValue)
        ) {

            dateValue = dateValue.replace(" ", "T") + "Z";
        }

        const date = new Date(dateValue);

        if (isNaN(date.getTime())) {
            return "غير متصل";
        }

        const now = new Date();

        const seconds = Math.max(
            0,
            Math.floor((now - date) / 1000)
        );

        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);

        if (seconds < 60) {
            return "آخر ظهور منذ لحظات";
        }

        if (minutes === 1) {
            return "آخر ظهور منذ دقيقة";
        }

        if (minutes === 2) {
            return "آخر ظهور منذ دقيقتين";
        }

        if (minutes < 11) {
            return `آخر ظهور منذ ${minutes} دقائق`;
        }

        if (minutes < 60) {
            return `آخر ظهور منذ ${minutes} دقيقة`;
        }

        if (hours === 1) {
            return "آخر ظهور منذ ساعة";
        }

        if (hours === 2) {
            return "آخر ظهور منذ ساعتين";
        }

        if (hours < 11) {
            return `آخر ظهور منذ ${hours} ساعات`;
        }

        if (hours < 24) {
            return `آخر ظهور منذ ${hours} ساعة`;
        }

        const yesterday = new Date();

        yesterday.setDate(yesterday.getDate() - 1);

        const time = date.toLocaleTimeString("ar-LB", {
            hour: "2-digit",
            minute: "2-digit"
        });

        if (
            date.toDateString() === yesterday.toDateString()
        ) {
            return `آخر ظهور أمس الساعة ${time}`;
        }

        const formattedDate =
            date.toLocaleDateString("ar-LB", {
                day: "numeric",
                month: "long",
                year: "numeric"
            });

        return `آخر ظهور ${formattedDate}، ${time}`;
    }

    // Display online status

    function showOnline() {

        statusElement.classList.remove(
            "presence-offline"
        );

        statusElement.classList.add(
            "presence-online"
        );

        statusElement.textContent = "متصل الآن";
    }

    // Display offline status

    function showOffline(lastSeen) {

        statusElement.classList.remove(
            "presence-online"
        );

        statusElement.classList.add(
            "presence-offline"
        );

        statusElement.textContent =
            formatLastSeen(lastSeen);
    }

    // Update presence

    async function updatePresence() {

        const userId = getActiveUser();

        if (!userId || document.hidden) {
            return;
        }

        const version = ++requestVersion;

        try {

            const data = await request(
                "/presence/" + userId
            );

            if (
                version !== requestVersion ||
                getActiveUser() !== userId
            ) {
                return;
            }

            if (data.online) {
                showOnline();
            } else {
                showOffline(data.lastSeen);
            }

        } catch (error) {

            console.error("Presence Error:", error);

            if (
                version === requestVersion &&
                getActiveUser() === userId
            ) {
                statusElement.classList.remove(
                    "presence-online",
                    "presence-offline"
                );

                statusElement.textContent =
                    "تعذر تحديث حالة الاتصال";
            }
        }
    }

    // Detect conversation changes

    setInterval(() => {

        const userId = getActiveUser();

        if (userId !== previousUserId) {

            previousUserId = userId;

            requestVersion++;

            statusElement.classList.remove(
                "presence-online",
                "presence-offline"
            );

            if (userId) {
                updatePresence();
            }
        }

    }, 500);

    // Refresh every 5 seconds

    setInterval(updatePresence, 5000);

    socket.on("connect", () => {
        updatePresence();
    });

    socket.on("disconnect", () => {

        requestVersion++;

        if (getActiveUser()) {

            statusElement.classList.remove(
                "presence-online",
                "presence-offline"
            );

            statusElement.textContent =
                "جاري إعادة الاتصال...";
        }
    });

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {
                updatePresence();
            }
        }
    );

    window.addEventListener("focus", updatePresence);

    console.log("Presence Interface Ready");

})();