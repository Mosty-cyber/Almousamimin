(function () {

    let redirecting = false;
    let checking = false;

    const isChatPage =
        location.pathname.endsWith("/chat.html");

    function openBanPage() {

        if (redirecting) return;

        redirecting = true;

        location.replace("/banned.html");
    }

    function logoutAccount() {

        if (redirecting) return;

        redirecting = true;

        alert(
            "تم تسجيل خروجك من الحساب. يرجى تسجيل الدخول مجدداً."
        );

        location.replace("/index.html");
    }

    // Check account access

    async function checkAccess() {

        if (
            !isChatPage ||
            checking ||
            redirecting
        ) {
            return;
        }

        checking = true;

        try {

            const response = await fetch(
                "/account-access-status",
                {
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (!response.ok) return;

            const data = await response.json();

            if (data.banned) {

                openBanPage();

                return;
            }

            if (data.sessionExpired) {

                logoutAccount();
            }

        } catch (error) {

            console.error(
                "Account access check failed:",
                error
            );

        } finally {

            checking = false;
        }
    }

    // Detect banned login responses

    const originalFetch =
        window.fetch.bind(window);

    window.fetch = async function (...args) {

        const response = await originalFetch(...args);

        try {

            const url = new URL(
                response.url,
                location.origin
            );

            if (
                url.origin === location.origin &&
                response.status === 403 &&
                (
                    url.pathname === "/login" ||
                    url.pathname === "/me" ||
                    isChatPage
                )
            ) {

                const data = await response.clone().json();

                if (data.banned === true) {

                    openBanPage();
                }
            }

            if (
                isChatPage &&
                url.origin === location.origin &&
                response.status === 401
            ) {

                const data = await response.clone().json();

                if (data.sessionExpired === true) {

                    logoutAccount();
                }
            }

        } catch (error) {

            // Ignore non-JSON responses
        }

        return response;
    };

    // Real-time account changes

    window.addEventListener("DOMContentLoaded", () => {

        if (!isChatPage) return;

        if (typeof socket !== "undefined") {

            socket.on(
                "account-access-changed",
                data => {

                    if (data.action === "ban") {

                        openBanPage();
                    }

                    if (data.action === "logout") {

                        logoutAccount();
                    }
                }
            );

            socket.on("connect_error", error => {

                if (error.data?.banned) {

                    openBanPage();
                }

                if (error.data?.sessionExpired) {

                    logoutAccount();
                }
            });

            socket.on("disconnect", () => {

                setTimeout(checkAccess, 500);
            });
        }

        checkAccess();

        setInterval(checkAccess, 10000);

        window.addEventListener(
            "focus",
            checkAccess
        );

        console.log("Account Access Monitor Ready");
    });

})();