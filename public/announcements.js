(function () {

    let currentAnnouncement = null;
    let requestVersion = 0;
    let serverOffset = 0;
    let saving = false;

    const types = {

        general: "📢 إعلان عام",

        warning: "⚠️ تحذير من الإدارة",

        important: "🚨 إعلان مهم",

        update: "🎁 تحديث جديد",

        creator: "👑 رسالة من المطوّر"
    };

    // Create announcement dialog

    const dialog = document.createElement("dialog");

    dialog.className = "announcement-dialog";

    dialog.innerHTML = `

        <img
            class="announcement-logo"
            src="/images/logo.jpeg"
            alt="المصمّمين"
        >

        <div
            class="announcement-type"
            id="announcementType"
        ></div>

        <h2
            class="announcement-title"
            id="announcementTitle"
        ></h2>

        <div
            class="announcement-content"
            id="announcementContent"
        ></div>

        <div class="announcement-signature">
            🦅 THE CREATOR
        </div>

        <button
            class="announcement-confirm"
            id="announcementConfirm"
        >
            تم الاطلاع ✓
        </button>

        <div
            class="announcement-error"
            id="announcementError"
        ></div>
    `;

    document.body.appendChild(dialog);

    const title =
        document.getElementById("announcementTitle");

    const content =
        document.getElementById("announcementContent");

    const type =
        document.getElementById("announcementType");

    const confirmButton =
        document.getElementById("announcementConfirm");

    const errorMessage =
        document.getElementById("announcementError");

    // Display announcement

    function displayAnnouncement(announcement) {

        currentAnnouncement = announcement;

        // DYNAMIC ANNOUNCEMENT SIGNATURE

        const signature = dialog.querySelector(
            ".announcement-signature"
        );

        const signatures = {

            creator: {
                name: "🦅 THE CREATOR",
                color: "#FFD700"
            },

            owner: {
                name: "👑 المالك",
                color: "#FF6565"
            },

            superadmin: {
                name: "💎 المدير العام",
                color: "#C77DFF"
            }
        };

        const authorRole =
            announcement.author_role;

        if (signature) {

            const sender = Object.hasOwn(
                signatures,
                authorRole
            )
                ? signatures[authorRole]
                : {
                    name: "إدارة المصمّمين",
                    color: "#75caff"
                };

            signature.textContent = sender.name;

            signature.style.color = sender.color;
        }
        

        const selectedType = Object.hasOwn(
            types,
            announcement.type
        )
            ? announcement.type
            : "general";

        dialog.className =
            "announcement-dialog " + selectedType;

        title.textContent =
            announcement.title;

        content.textContent =
            announcement.content;

        type.textContent =
            types[selectedType];

        errorMessage.textContent = "";

        if (!dialog.open) {
            dialog.showModal();
        }
    }

    // Load announcement from server

    async function loadAnnouncement() {

        const version = ++requestVersion;

        try {

            const response = await fetch(
                "/announcements/current",
                {
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (
                !response.ok ||
                response.redirected
            ) {
                return;
            }

            const data = await response.json();

            if (version !== requestVersion) return;

            serverOffset =
                data.serverTime - Date.now();

            if (!data.announcement) {

                currentAnnouncement = null;

                if (dialog.open) {
                    dialog.close();
                }

                return;
            }

            if (
                currentAnnouncement?.id ===
                data.announcement.id &&
                dialog.open
            ) {
                return;
            }

            displayAnnouncement(data.announcement);

        } catch (error) {

            console.error(
                "Announcement Error:",
                error
            );
        }
    }

    // Confirm announcement

    async function confirmAnnouncement() {

        if (!currentAnnouncement || saving) {
            return;
        }

        saving = true;

        confirmButton.disabled = true;

        const id = currentAnnouncement.id;

        try {

            const response = await fetch(
                "/announcements/read",
                {
                    method: "POST",

                    credentials: "same-origin",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        announcementId: id
                    })
                }
            );

            if (!response.ok || response.redirected) {

                throw new Error(
                    "تعذر تأكيد قراءة الإعلان"
                );
            }

            const data = await response.json();

            if (!data.success) {

                throw new Error(
                    "تعذر تسجيل القراءة"
                );
            }

            if (currentAnnouncement?.id === id) {

                currentAnnouncement = null;

                dialog.close();
            }

            loadAnnouncement();

        } catch (error) {

            errorMessage.textContent =
                "تعذر تسجيل القراءة، حاول مجدداً";

        } finally {

            saving = false;

            confirmButton.disabled = false;
        }
    }

    confirmButton.addEventListener(
        "click",
        confirmAnnouncement
    );

    // Escape closes without recording a read

    dialog.addEventListener("cancel", () => {

        if (saving) return;
    });

    // Real-time updates

    if (typeof socket !== "undefined") {

        socket.on(
            "announcements-updated",
            loadAnnouncement
        );

        socket.on(
            "connect",
            loadAnnouncement
        );
    }

    // Close expired announcements

    setInterval(() => {

        if (
            currentAnnouncement &&
            currentAnnouncement.expires_at !== null &&
            Date.now() + serverOffset >=
            currentAnnouncement.expires_at
        ) {

            currentAnnouncement = null;

            if (dialog.open) {
                dialog.close();
            }
        }

    }, 1000);

    window.addEventListener(
        "focus",
        loadAnnouncement
    );

    setInterval(() => {

        if (!document.hidden) {
            loadAnnouncement();
        }

    }, 30000);

    loadAnnouncement();

    console.log("Announcement Interface Ready");

})();