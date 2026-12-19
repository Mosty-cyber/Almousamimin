(function () {

    const message = document.getElementById(
        "maintenanceMessage"
    );

    const statusText = document.getElementById(
        "statusText"
    );

    const refreshBtn = document.getElementById(
        "refreshBtn"
    );

    let checking = false;

    async function checkMaintenance() {

        if (checking) return;

        checking = true;

        try {

            const response = await fetch(
                "/maintenance-status",
                {
                    cache: "no-store",
                    credentials: "same-origin",
                    signal: AbortSignal.timeout(8000)
                }
            );

            if (!response.ok) {
                throw new Error("Server unavailable");
            }

            const data = await response.json();

            if (
                !data.success ||
                typeof data.enabled !== "boolean"
            ) {
                throw new Error("Invalid response");
            }

            if (data.creator) {

                location.replace("/creatorPanel.html");
                return;
            }

            if (!data.enabled) {

                statusText.textContent =
                    "انتهت الصيانة، جارٍ الدخول...";

                location.replace("/index.html");
                return;
            }

            message.textContent = data.message;

            statusText.textContent =
                "سيتم التحقق تلقائياً كل 15 ثانية";

        } catch (error) {

            statusText.textContent =
                "تعذر الاتصال بالخادم، سنحاول مجدداً";

        } finally {

            checking = false;
        }
    }

    refreshBtn.addEventListener(
        "click",
        checkMaintenance
    );

    setInterval(() => {

        if (!document.hidden) {
            checkMaintenance();
        }

    }, 15000);

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {
                checkMaintenance();
            }
        }
    );

    checkMaintenance();

})();