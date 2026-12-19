
(function () {

    let checking = false;
    let redirecting = false;

    function redirectToMaintenance() {

        if (redirecting) return;

        redirecting = true;

        location.replace("/maintenance.html");
    }

    async function checkMaintenance() {

        if (checking || redirecting) return;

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

            if (!response.ok) return;

            const data = await response.json();

            if (
                data.enabled === true &&
                !data.creator
            ) {

                const onLoginPage =
                    location.pathname === "/" ||
                    location.pathname === "/index.html";

                if (!onLoginPage) {
                    redirectToMaintenance();
                }
            }

        } catch (error) {

            console.error(
                "Maintenance verification failed:",
                error
            );

        } finally {

            checking = false;
        }
    }

    document.addEventListener(
        "visibilitychange",
        () => {

            if (!document.hidden) {
                checkMaintenance();
            }
        }
    );

    window.addEventListener(
        "online",
        checkMaintenance
    );

    setInterval(() => {

        if (!document.hidden) {
            checkMaintenance();
        }

    }, 10000);

    checkMaintenance();

    console.log("MAINTENANCE GUARD READY");

})();
