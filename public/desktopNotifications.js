(function () {

    let lastNotification = null;

    // Check browser support

    function supported() {

        return (
            "Notification" in window &&
            window.isSecureContext
        );
    }

    // Save settings for each user

    function settingsKey() {

        return "designers_desktop_" + currentUser.id;
    }

    function isEnabled() {

        return (
            supported() &&
            Notification.permission === "granted" &&
            localStorage.getItem(settingsKey()) === "on"
        );
    }

    // Display desktop notification

    function showNotification(test = false) {

        if (!isEnabled()) return;

        if (
            !test &&
            !document.hidden &&
            document.hasFocus()
        ) {
            return;
        }

        try {

            if (lastNotification) {
                lastNotification.close();
            }

            const notification = new Notification(
                "المصمّمين",
                {
                    body: test
                        ? "تم تفعيل الإشعارات بنجاح ✅"
                        : "لديك رسالة جديدة 📩",

                    icon: "/images/logo.jpeg",

                    badge: "/images/icon-512.png",

                    tag: "designers-" + currentUser.id,

                    dir: "rtl",

                    lang: "ar",

                    silent: true
                }
            );

            lastNotification = notification;

            notification.onclick = function () {

                window.focus();

                notification.close();
            };

            notification.onclose = function () {

                if (lastNotification === notification) {
                    lastNotification = null;
                }
            };

            setTimeout(() => {
                notification.close();
            }, 8000);

        } catch (error) {

            console.error(
                "Desktop notification error:",
                error
            );

            if (test) {

                alert(
                    "تعذر عرض الإشعار على هذا الجهاز"
                );
            }
        }
    }

    // Create notification settings button

    function createNotificationButton() {

        if (
            document.getElementById(
                "desktopNotificationBtn"
            )
        ) {
            return;
        }

        const closeButton =
            document.getElementById("closeMenu");

        if (!closeButton) return;

        const button = document.createElement("button");

        button.id = "desktopNotificationBtn";

        button.type = "button";

        const label = document.createElement("span");

        label.className = "desktop-notification-label";

        const toggle = document.createElement("span");

        toggle.className = "desktop-notification-switch";

        button.append(label, toggle);

        closeButton.parentNode.insertBefore(
            button,
            closeButton
        );

        function updateButton() {

            const enabled = isEnabled();

            label.textContent = enabled
                ? "🔔 إشعارات الجهاز"
                : "🔕 إشعارات الجهاز";

            toggle.classList.toggle(
                "enabled",
                enabled
            );

            button.setAttribute(
                "aria-pressed",
                String(enabled)
            );
        }

        button.addEventListener("click", async () => {

            if (!supported()) {

                alert(
                    "الإشعارات غير متاحة في هذا المتصفح أو الاتصال"
                );

                return;
            }

            if (isEnabled()) {

                localStorage.setItem(
                    settingsKey(),
                    "off"
                );

                if (lastNotification) {
                    lastNotification.close();
                }

                updateButton();

                return;
            }

            try {

                let permission = Notification.permission;

                if (permission === "default") {

                    permission =
                        await Notification.requestPermission();
                }

                if (permission === "granted") {

                    localStorage.setItem(
                        settingsKey(),
                        "on"
                    );

                    updateButton();

                    showNotification(true);

                } else if (permission === "denied") {

                    alert(
                        "الإشعارات محظورة. فعّلها من إعدادات الموقع في Chrome."
                    );
                }

            } catch (error) {

                console.error(
                    "Permission Error:",
                    error
                );
            }
        });

        window.addEventListener("focus", updateButton);

        updateButton();
    }

    // Listen for incoming messages

    window.addEventListener(
        "designers-new-message",
        () => {

            if (
                typeof currentUser !== "undefined" &&
                currentUser?.id
            ) {
                showNotification();
            }
        }
    );

    // Close notification when returning

    window.addEventListener("focus", () => {

        if (lastNotification) {
            lastNotification.close();
        }
    });

    // Wait for account information

    const timer = setInterval(() => {

        if (
            typeof currentUser !== "undefined" &&
            currentUser &&
            currentUser.id &&
            document.getElementById("closeMenu")
        ) {

            clearInterval(timer);

            createNotificationButton();

            console.log("==========================");
            console.log("DESKTOP NOTIFICATIONS READY");
            console.log("==========================");
        }

    }, 300);

})();