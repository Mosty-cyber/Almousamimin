(function () {

    "use strict";

    const root = document.documentElement;

    const mobileQuery = window.matchMedia(
        "(max-width: 768px)"
    );

    let animationFrame = null;

    function updateMobileHeight() {

        if (!mobileQuery.matches) {

            root.style.removeProperty(
                "--mobile-height"
            );

            return;
        }

        const viewport = window.visualViewport;

        if (
            viewport &&
            Math.abs(viewport.scale - 1) > 0.01
        ) {
            return;
        }

        const height = viewport
            ? viewport.height
            : window.innerHeight;

        const messages =
            document.getElementById("messages");

        let nearBottom = false;

        if (messages && messages.clientHeight > 0) {

            const distance =
                messages.scrollHeight -
                messages.scrollTop -
                messages.clientHeight;

            nearBottom = distance < 90;
        }

        root.style.setProperty(
            "--mobile-height",
            Math.round(height) + "px"
        );

        if (messages && nearBottom) {

            requestAnimationFrame(() => {

                messages.scrollTop =
                    messages.scrollHeight;
            });
        }
    }

    function scheduleUpdate() {

        if (animationFrame !== null) {
            cancelAnimationFrame(animationFrame);
        }

        animationFrame = requestAnimationFrame(() => {

            animationFrame = null;

            updateMobileHeight();
        });
    }

    window.addEventListener(
        "resize",
        scheduleUpdate
    );

    window.addEventListener(
        "orientationchange",
        () => {

            scheduleUpdate();

            setTimeout(scheduleUpdate, 350);
        }
    );

    if (window.visualViewport) {

        window.visualViewport.addEventListener(
            "resize",
            scheduleUpdate
        );
    }

    document.addEventListener(
        "focusin",
        event => {

            if (
                event.target.matches(
                    "input, textarea"
                )
            ) {

                scheduleUpdate();

                setTimeout(scheduleUpdate, 350);
            }
        }
    );

    document.addEventListener(
        "focusout",
        () => {

            setTimeout(scheduleUpdate, 350);
        }
    );

    window.addEventListener(
        "pageshow",
        scheduleUpdate
    );

    scheduleUpdate();

    console.log("============================");
    console.log("MOBILE INTERFACE READY");
    console.log("Responsive Layout: Enabled");
    console.log("Viewport Adjustment: Enabled");
    console.log("============================");

})();