(function () {

    const main =
        document.querySelector(".main-content");

    const navigation =
        document.querySelector(".sidebar nav");

    if (!main || !navigation) return;

    let publishing = false;

    // Sidebar button

    const navButton =
        document.createElement("a");

    navButton.href = "#creatorAnnouncements";

    navButton.textContent = "📢 الإعلانات العامة";

    navigation.appendChild(navButton);

    navButton.addEventListener("click", () => {

        navigation.querySelectorAll("a")
            .forEach(item => {

                item.classList.remove("active");
            });

        navButton.classList.add("active");
    });

    navigation.addEventListener("click", event => {

        const link = event.target.closest("a");

        if (link && link !== navButton) {
            navButton.classList.remove("active");
        }
    });

    // Create section

    const section = document.createElement("section");

    section.id = "creatorAnnouncements";

    section.className = "announcement-management";

    section.innerHTML = `

        <h2 class="section-title">
            📢 إرسال إعلان لجميع المستخدمين
        </h2>

        <form class="announcement-form"
              id="publishAnnouncementForm">

            <label for="newAnnouncementTitle">
                عنوان الإعلان
            </label>

            <input
                id="newAnnouncementTitle"
                type="text"
                maxlength="100"
                minlength="2"
                placeholder="اكتب عنوان الإعلان..."
                required
            >

            <label for="newAnnouncementContent">
                محتوى الإعلان
            </label>

            <textarea
                id="newAnnouncementContent"
                maxlength="2000"
                minlength="3"
                placeholder="اكتب رسالتك لجميع المستخدمين..."
                required
            ></textarea>

            <div class="announcement-selects">

                <div>

                    <label for="newAnnouncementType">
                        نوع الإعلان
                    </label>

                    <select id="newAnnouncementType">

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

                        <option value="creator">
                            👑 رسالة المطوّر
                        </option>

                    </select>

                </div>

                <div>

                    <label for="newAnnouncementDuration">
                        مدة الظهور
                    </label>

                    <select id="newAnnouncementDuration">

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

                </div>

            </div>

            <button
                type="submit"
                class="publish-announcement"
                id="publishAnnouncementButton"
            >
                📢 نشر الإعلان للجميع
            </button>

            <div
                id="announcementFeedback"
                class="announcement-admin-feedback"
                role="status"
            ></div>

        </form>

        <h2 class="section-title">
            📋 سجل الإعلانات
        </h2>

        <div id="announcementHistory"></div>
    `;

    const footer = main.querySelector("footer");

    main.insertBefore(section, footer);

    const form =
        document.getElementById(
            "publishAnnouncementForm"
        );

    const title =
        document.getElementById(
            "newAnnouncementTitle"
        );

    const content =
        document.getElementById(
            "newAnnouncementContent"
        );

    const type =
        document.getElementById(
            "newAnnouncementType"
        );

    const duration =
        document.getElementById(
            "newAnnouncementDuration"
        );

    const publishButton =
        document.getElementById(
            "publishAnnouncementButton"
        );

    const feedback =
        document.getElementById(
            "announcementFeedback"
        );

    const history =
        document.getElementById(
            "announcementHistory"
        );

    function showFeedback(message, color) {

        feedback.textContent = message;
        feedback.style.color = color;
    }

    async function api(url, body) {

        const options = {

            credentials: "same-origin",
            cache: "no-store"
        };

        if (body) {

            options.method = "POST";

            options.headers = {
                "Content-Type": "application/json"
            };

            options.body = JSON.stringify(body);
        }

        const response = await fetch(url, options);

        if (response.redirected) {

            throw new Error(
                "يرجى تسجيل الدخول مجدداً"
            );
        }

        const data = await response.json();

        if (!response.ok || !data.success) {

            throw new Error(
                data.message || "حدث خطأ"
            );
        }

        return data;
    }

    // Publish announcement

    form.addEventListener("submit", async event => {

        event.preventDefault();

        if (publishing) return;

        if (
            title.value.trim().length < 2 ||
            content.value.trim().length < 3
        ) {

            showFeedback(
                "يرجى كتابة عنوان ومحتوى الإعلان",
                "#ff7676"
            );

            return;
        }

        const confirmed = confirm(

            "هل تريد نشر هذا الإعلان لجميع المستخدمين؟" +

            "\n\n" + title.value.trim() +

            "\n\nسيتم إيقاف الإعلان السابق إن وجد."
        );

        if (!confirmed) return;

        publishing = true;

        publishButton.disabled = true;

        try {

            const data = await api(
                "/creator/announcement",
                {
                    title: title.value.trim(),

                    content: content.value.trim(),

                    type: type.value,

                    duration: duration.value
                }
            );

            showFeedback(
                "✅ " + data.message,
                "#45e6a3"
            );

            form.reset();

            await loadHistory();

        } catch (error) {

            showFeedback(
                error.message,
                "#ff7777"
            );

        } finally {

            publishing = false;

            publishButton.disabled = false;
        }
    });

    // Cancel announcement

    async function cancelAnnouncement(id) {

        if (!confirm("هل تريد إلغاء هذا الإعلان؟")) {
            return;
        }

        try {

            await api(
                "/creator/announcement/cancel",
                {
                    announcementId: id
                }
            );

            showFeedback(
                "تم إلغاء الإعلان",
                "#45e6a3"
            );

            await loadHistory();

        } catch (error) {

            showFeedback(
                error.message,
                "#ff7777"
            );
        }
    }

    // Load history

    let historyVersion = 0;

    async function loadHistory() {

        const version = ++historyVersion;

        try {

            const data = await api(
                "/creator/announcements"
            );

            if (version !== historyVersion) return;

            history.replaceChildren();

            if (!data.announcements.length) {

                history.textContent =
                    "لا توجد إعلانات سابقة";

                return;
            }

            data.announcements.forEach(item => {

                const card =
                    document.createElement("div");

                card.className =
                    "announcement-history-item";

                const heading =
                    document.createElement("h3");

                heading.textContent = item.title;

                const message =
                    document.createElement("p");

                message.textContent = item.content;

                const details =
                    document.createElement("div");

                details.className =
                    "announcement-history-details";

                const active =
                    Number(item.active) === 1 &&
                    (
                        item.expires_at === null ||
                        item.expires_at > data.serverTime
                    );

                const status =
                    document.createElement("span");

                status.textContent = active
                    ? "🟢 نشط"
                    : "⚫ غير نشط";

                const reads =
                    document.createElement("span");

                reads.textContent =
                    "👁️ " + item.readCount +
                    " تأكيد قراءة";

                const date =
                    document.createElement("span");

                date.textContent = new Date(
                    item.created_at
                ).toLocaleString("ar-LB");

                details.append(status, reads, date);

                card.append(
                    heading,
                    message,
                    details
                );

                if (active) {

                    const button =
                        document.createElement("button");

                    button.className =
                        "cancel-announcement";

                    button.textContent =
                        "إلغاء الإعلان";

                    button.addEventListener(
                        "click",
                        () => cancelAnnouncement(item.id)
                    );

                    card.appendChild(button);
                }

                history.appendChild(card);
            });

        } catch (error) {

            if (version !== historyVersion) return;

            history.textContent = error.message;
        }
    }

    setInterval(() => {

        if (!document.hidden) {
            loadHistory();
        }

    }, 10000);

    loadHistory();

    console.log("Creator Announcements Ready");

})();