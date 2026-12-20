(function () {

    let currentRole = null;
    let publishing = false;

    const roles = {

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

    // Create announcement dialog

    const dialog = document.createElement("dialog");

    dialog.className = "send-announcement-dialog";

    dialog.innerHTML = `

        <div class="send-announcement-header">

            <h2>📢 إرسال إعلان عام</h2>

            <button
                type="button"
                class="send-announcement-close"
            >
                ×
            </button>

        </div>

        <div
            class="announcement-sender-role"
            id="announcementSenderRole"
        ></div>

        <form id="senderAnnouncementForm">

            <label for="senderTitle">
                عنوان الإعلان
            </label>

            <input
                id="senderTitle"
                type="text"
                placeholder="اكتب عنوان الإعلان..."
                minlength="2"
                maxlength="100"
                required
            >

            <label for="senderContent">
                محتوى الإعلان
            </label>

            <textarea
                id="senderContent"
                placeholder="اكتب الإعلان هنا..."
                minlength="3"
                maxlength="2000"
                required
            ></textarea>

            <div
                class="sender-character-count"
                id="senderCharacterCount"
            >
                0 / 2000
            </div>

            <label for="senderType">
                نوع الإعلان
            </label>

            <select id="senderType">

                <option value="general">
                    📢 إعلان عام
                </option>

                <option value="warning">
                    ⚠️ تحذير
                </option>

                <option value="important">
                    🚨 إعلان مهم
                </option>

                <option value="update">
                    🎁 تحديث جديد
                </option>

            </select>

            <label for="senderDuration">
                مدة ظهور الإعلان
            </label>

            <select id="senderDuration">

                <option value="1h">
                    ساعة واحدة
                </option>

                <option value="6h">
                    6 ساعات
                </option>

                <option value="24h" selected>
                    24 ساعة
                </option>

                <option value="7d">
                    أسبوع
                </option>

                <option value="forever">
                    حتى الإلغاء
                </option>

            </select>

            <button
                type="submit"
                class="sender-publish-button"
                id="senderPublishButton"
            >
                📢 إرسال الإعلان للجميع
            </button>

            <div
                class="sender-feedback"
                id="senderFeedback"
                role="status"
            ></div>

        </form>
    `;

    document.body.appendChild(dialog);

    const form =
        document.getElementById(
            "senderAnnouncementForm"
        );

    const title =
        document.getElementById("senderTitle");

    const content =
        document.getElementById("senderContent");

    const type =
        document.getElementById("senderType");

    const duration =
        document.getElementById("senderDuration");

    const publishButton =
        document.getElementById("senderPublishButton");

    const feedback =
        document.getElementById("senderFeedback");

    const roleLabel =
        document.getElementById(
            "announcementSenderRole"
        );

    const counter =
        document.getElementById(
            "senderCharacterCount"
        );

    // Character counter

    content.addEventListener("input", () => {

        counter.textContent =
            content.value.length + " / 2000";
    });

    // Close dialog

    dialog.querySelector(".send-announcement-close")
        .addEventListener("click", () => {

            if (!publishing) {
                dialog.close();
            }
        });

    dialog.addEventListener("cancel", event => {

        if (publishing) {
            event.preventDefault();
        }
    });

    // Feedback messages

    function showFeedback(message, color) {

        feedback.textContent = message;
        feedback.style.color = color;
    }

    // Check permissions

    async function loadPermissions() {

        try {

            const response = await fetch(
                "/announcements/permissions",
                {
                    credentials: "same-origin",
                    cache: "no-store"
                }
            );

            if (!response.ok || response.redirected) {
                throw new Error("Permission check failed");
            }

            const data = await response.json();

            if (
                !data.canPublish ||
                !Object.hasOwn(roles, data.role)
            ) {

                currentRole = null;

                document.getElementById(
                    "sendAnnouncementBtn"
                )?.remove();

                if (dialog.open) {
                    dialog.close();
                }

                return;
            }

            currentRole = data.role;

            createAnnouncementButton();

        } catch (error) {

            console.error(
                "Announcement permissions:",
                error
            );
        }
    }

    // Create menu button

    function createAnnouncementButton() {

        if (
            document.getElementById(
                "sendAnnouncementBtn"
            )
        ) {
            return;
        }

        const closeButton =
            document.getElementById("closeMenu");

        if (!closeButton) return;

        const button =
            document.createElement("button");

        button.id = "sendAnnouncementBtn";

        button.type = "button";

        button.textContent = "📢 إرسال إعلان";

        button.addEventListener("click", () => {

            if (!currentRole) return;

            roleLabel.textContent =
                roles[currentRole].name;

            roleLabel.style.color =
                roles[currentRole].color;

            showFeedback("", "");

            const goldenOption =
                type.querySelector(
                    'option[value="creator"]'
                );

            if (
                ["creator","owner"].includes(currentRole) &&
                !goldenOption
            ) {

                const option =
                    document.createElement("option");

                option.value = "creator";

                option.textContent =
                    "🦅 إعلان ذهبي";

                type.appendChild(option);
            }

            if (
                !["creator","owner"].includes(currentRole) &&
                goldenOption
            ) {

                goldenOption.remove();
            }

            dialog.showModal();
        });

        closeButton.parentNode.insertBefore(
            button,
            closeButton
        );
    }

    // Publish announcement

    form.addEventListener("submit", async event => {

        event.preventDefault();

        if (publishing || !currentRole) return;

        const announcementTitle =
            title.value.trim();

        const announcementContent =
            content.value.trim();

        if (
            announcementTitle.length < 2 ||
            announcementContent.length < 3
        ) {

            showFeedback(
                "يرجى كتابة عنوان ومحتوى الإعلان",
                "#ff7777"
            );

            return;
        }

        const confirmed = confirm(

            "هل تريد إرسال هذا الإعلان لجميع المستخدمين؟" +

            "\n\n" + announcementTitle +

            "\n\nبواسطة: " +

            roles[currentRole].name +

            "\n\nسيتم استبدال الإعلان النشط إذا كانت صلاحياتك تسمح بذلك."
        );

        if (!confirmed) return;

        publishing = true;

        publishButton.disabled = true;

        publishButton.textContent =
            "جاري إرسال الإعلان...";

        try {

            const response = await fetch(
                "/creator/announcement",
                {
                    method: "POST",

                    credentials: "same-origin",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        title: announcementTitle,

                        content: announcementContent,

                        type: type.value,

                        duration: duration.value
                    })
                }
            );

            if (response.redirected) {

                throw new Error(
                    "يرجى تسجيل الدخول مجدداً"
                );
            }

            const data = await response.json();

            if (!response.ok || !data.success) {

                throw new Error(
                    data.message ||
                    "تعذر إرسال الإعلان"
                );
            }

            form.reset();

            counter.textContent = "0 / 2000";

            showFeedback(
                "✅ تم نشر الإعلان بنجاح",
                "#47e5a0"
            );

        } catch (error) {

            showFeedback(
                error.message,
                "#ff7777"
            );

        } finally {

            publishing = false;

            publishButton.disabled = false;

            publishButton.textContent =
                "📢 إرسال الإعلان للجميع";
        }
    });

    // Refresh permissions after role changes

    if (typeof socket !== "undefined") {

        socket.on(
            "roles-updated",
            loadPermissions
        );

        socket.on(
            "account-role-changed",
            loadPermissions
        );

        socket.on(
            "connect",
            loadPermissions
        );
    }

    window.addEventListener(
        "focus",
        loadPermissions
    );

    loadPermissions();

    console.log("==============================");
    console.log("ANNOUNCEMENT SENDER READY");
    console.log("Creator: Supported");
    console.log("Owner: Supported");
    console.log("Super Admin: Supported");
    console.log("==============================");

})();