(function () {

    async function loadMaintenancePanel() {

        try {

            const response = await fetch(
                "/creator/maintenance",
                { cache: "no-store" }
            );

            if (!response.ok) return;

            const data = await response.json();

            if (!data.success) return;

            if (
                document.getElementById("maintenancePanel")
            ) return;

            const main = document.querySelector(
                ".main-content"
            );

            if (!main) return;

            const panel = document.createElement("section");

            panel.id = "maintenancePanel";

            panel.innerHTML = `

                <div class="maintenance-title">
                    <h2>🔧 نظام الصيانة</h2>
                    <span>🦅 THE CREATOR</span>
                </div>

                <div id="maintenanceCurrentStatus">
                </div>

                <label for="maintenanceText">
                    رسالة الصيانة
                </label>

                <textarea
                    id="maintenanceText"
                    maxlength="500"
                    placeholder="اكتب رسالة للمستخدمين..."
                ></textarea>

                <div id="maintenanceCounter">
                    0 / 500
                </div>

                <div class="maintenance-actions">

                    <button
                        type="button"
                        id="enableMaintenance">
                        🔴 تفعيل الصيانة
                    </button>

                    <button
                        type="button"
                        id="disableMaintenance">
                        🟢 تشغيل التطبيق
                    </button>

                </div>

                <button
                    type="button"
                    id="saveMaintenanceMessage">
                    💾 حفظ الرسالة
                </button>

                <div id="maintenanceFeedback"
                     role="status">
                </div>

            `;

            const footer = main.querySelector("footer");

            if (footer) {
                footer.before(panel);
            } else {
                main.appendChild(panel);
            }

            const nav = document.querySelector(
                ".sidebar nav"
            );

            if (nav) {

                const link = document.createElement("a");

                link.href = "#maintenancePanel";
                link.textContent = "🔧 نظام الصيانة";

                nav.appendChild(link);
            }

            const status = document.getElementById(
                "maintenanceCurrentStatus"
            );

            const text = document.getElementById(
                "maintenanceText"
            );

            const counter = document.getElementById(
                "maintenanceCounter"
            );

            const feedback = document.getElementById(
                "maintenanceFeedback"
            );

            const enable = document.getElementById(
                "enableMaintenance"
            );

            const disable = document.getElementById(
                "disableMaintenance"
            );

            const save = document.getElementById(
                "saveMaintenanceMessage"
            );

            let enabled = data.enabled;

            let busy = false;

            function updateStatus() {

                status.textContent = enabled
                    ? "🔴 التطبيق في وضع الصيانة"
                    : "🟢 التطبيق يعمل بشكل طبيعي";

                status.className = enabled
                    ? "maintenance-on"
                    : "maintenance-off";

                enable.disabled = busy || enabled;
                disable.disabled = busy || !enabled;
                save.disabled = busy;

                counter.textContent =
                    text.value.length + " / 500";
            }

            text.value = data.message;

            text.addEventListener("input", updateStatus);

            async function changeMaintenance(value) {

                if (busy) return;

                if (!text.value.trim()) {

                    feedback.textContent =
                        "يرجى كتابة رسالة الصيانة";

                    return;
                }

                busy = true;
                updateStatus();

                try {

                    const response = await fetch(
                        "/creator/maintenance",
                        {
                            method: "POST",

                            headers: {
                                "Content-Type":
                                    "application/json"
                            },

                            body: JSON.stringify({
                                enabled: value,
                                message: text.value.trim()
                            })
                        }
                    );

                    const result = await response.json();

                    if (!response.ok || !result.success) {

                        throw new Error(
                            result.message ||
                            "فشل تحديث الصيانة"
                        );
                    }

                    enabled = result.status.enabled;

                    text.value = result.status.message;

                    feedback.style.color = "#00ed9c";

                    feedback.textContent =
                        "✅ تم حفظ إعدادات الصيانة";

                } catch (error) {

                    feedback.style.color = "#ff6262";

                    feedback.textContent =
                        error.message;

                } finally {

                    busy = false;
                    updateStatus();
                }
            }

            enable.addEventListener("click", () => {

                const confirmed = confirm(
                    "هل تريد تفعيل الصيانة؟\n" +
                    "سيتم منع جميع المستخدمين من استخدام التطبيق مؤقتاً."
                );

                if (confirmed) {
                    changeMaintenance(true);
                }
            });

            disable.addEventListener("click", () => {

                const confirmed = confirm(
                    "هل تريد إعادة تشغيل التطبيق للجميع؟"
                );

                if (confirmed) {
                    changeMaintenance(false);
                }
            });

            save.addEventListener("click", () => {
                changeMaintenance(enabled);
            });

            updateStatus();

            console.log(
                "CREATOR MAINTENANCE PANEL READY"
            );

        } catch (error) {

            console.error(
                "Maintenance Panel Error:",
                error
            );
        }
    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            loadMaintenancePanel
        );

    } else {

        loadMaintenancePanel();
    }

})();