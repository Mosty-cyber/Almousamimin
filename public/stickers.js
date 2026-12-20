(() => {

    const dialog = document.createElement("dialog");

    dialog.className = "sticker-dialog";

    document.body.appendChild(dialog);

    let destination = null;

    let content;

    let sending = false;

    // ==============================
    // Helpers
    // ==============================

    function createButton(text, action, style) {

        const button =
            document.createElement("button");

        button.type = "button";

        button.textContent = text;

        button.className =
            style || "sticker-primary";

        button.onclick = async () => {

            button.disabled = true;

            try {

                await action();

            } catch (error) {

                alert(error.message);

            } finally {

                button.disabled = false;

            }

        };

        return button;

    }

    async function post(url, data) {

        return request(url, {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify(data)

        });

    }

    function emptyMessage(text) {

        const message = document.createElement("p");

        message.textContent = text;

        content.appendChild(message);

    }

    // ==============================
    // Add Sticker Buttons
    // ==============================

    function addStickerButton(formId, type) {

        const form = document.getElementById(formId);

        if (!form) return;

        const button =
            document.createElement("button");

        button.type = "button";

        button.className = "sticker-btn";

        button.textContent = "🖼️";

        button.title = "الملصقات";

        const input = form.querySelector("input");

        form.insertBefore(button, input);

        button.onclick = () => {

            const id = type === "private"

                ? selectedUser?.id

                : window.getActiveGroupId?.();

            if (!id) return;

            destination = { type, id };

            openStickers();

        };

    }

    addStickerButton("messageForm", "private");

    addStickerButton("groupMessageForm", "group");

    // ==============================
    // Open Stickers
    // ==============================

    function openStickers() {

        dialog.innerHTML = `

            <h2>🖼️ الملصقات</h2>

            <div class="sticker-tabs"
                 id="stickerTabs">
            </div>

            <div id="stickerContent"></div>

        `;

        content =
            document.getElementById("stickerContent");

        const tabs =
            document.getElementById("stickerTabs");

        const sections = [

            ["📦 حزمي", loadMyPacks],

            ["⭐ المفضلة", loadFavorites],

            ["🕐 الأخيرة", loadRecent],

            ["🦅 الرسمية", loadOfficial],

            ["🔍 استكشاف", explorePacks],

            ["➕ إنشاء", createPack],

            ["🔗 إضافة", installByCode]

        ];

        sections.forEach(section => {

            const button = createButton(

                section[0],

                async () => {

                    tabs.querySelectorAll("button")
                        .forEach(btn => {

                            btn.classList.remove("active");

                        });

                    button.classList.add("active");

                    await section[1]();

                },

                "sticker-tab"

            );

            tabs.appendChild(button);

        });

        dialog.appendChild(

            createButton(

                "إغلاق",

                () => dialog.close(),

                "sticker-secondary"

            )

        );

        if (!dialog.open) {

            dialog.showModal();

        }

        tabs.firstElementChild.click();

    }

    // ==============================
    // Send Sticker
    // ==============================

    async function sendSticker(stickerId) {

        if (!destination || sending) return;

        sending = true;

        const target = { ...destination };

        try {

            const data = { stickerId };

            if (target.type === "private") {

                data.receiverId = target.id;

            } else {

                data.groupId = target.id;

            }

            await post("/send-sticker", data);

            dialog.close();

            if (target.type === "private") {

                if (selectedUser?.id === target.id) {

                    loadMessages().catch(console.error);

                }

                loadConversations()
                    .catch(console.error);

            } else {

                window.refreshGroupMedia?.(target.id);

            }

        } catch (error) {

            alert(error.message);

        } finally {

            sending = false;

        }

    }

    // ==============================
    // Display Stickers
    // ==============================

    function displayStickers(stickers) {

        if (!stickers.length) {

            emptyMessage("لا توجد ملصقات بعد");

            return;

        }

        const grid = document.createElement("div");

        grid.className = "sticker-grid";

        stickers.forEach(sticker => {

            const item = document.createElement("div");

            item.className = "sticker-item";

            const image = document.createElement("img");

            image.src =
                "/sticker-image/" + sticker.id;

            image.alt = "ملصق";

            image.loading = "lazy";

            image.onclick = () => {

                sendSticker(sticker.id);

            };

            const favorite = createButton(

                sticker.favorite ? "⭐" : "☆",

                async () => {

                    const result = await post(

                        "/favorite-sticker",

                        {
                            stickerId: sticker.id
                        }

                    );

                    favorite.textContent =
                        result.favorite ? "⭐" : "☆";

                },

                "sticker-favorite"

            );

            item.appendChild(image);

            item.appendChild(favorite);

            grid.appendChild(item);

        });

        content.appendChild(grid);

    }

    // ==============================
    // My Packs
    // ==============================

    async function loadMyPacks() {

        const packs =
            await request("/my-sticker-packs");

        content.replaceChildren();

        if (!packs.length) {

            emptyMessage(
                "لم تنشئ أي حزمة بعد"
            );

            content.appendChild(

                createButton(
                    "➕ إنشاء أول حزمة",
                    createPack
                )

            );

            return;

        }

        packs.forEach(pack => {

            displayPackRow(pack, false);

        });

    }

    // ==============================
    // Display Pack Row
    // ==============================

    function displayPackRow(pack, install) {

        const row = document.createElement("div");

        row.className = "sticker-pack";

        const info = document.createElement("div");

        const name = document.createElement("div");

        name.className = "sticker-pack-name";

        name.textContent =

            (pack.is_official ? "🦅 " : "📦 ") +

            pack.name;

        const count = document.createElement("p");

        count.textContent =
            pack.sticker_count + " ملصق";

        info.appendChild(name);

        info.appendChild(count);

        const button = createButton(

            install ? "إضافة" : "فتح",

            async () => {

                if (install) {

                    const result = await post(

                        "/install-sticker-pack",

                        {
                            packId: pack.id
                        }

                    );

                    alert(result.message);

                    await loadMyPacks();

                } else {

                    await openPack(pack);

                }

            },

            "pack-open"

        );

        row.appendChild(info);

        row.appendChild(button);

        content.appendChild(row);

    }

    // ==============================
    // Create Pack
    // ==============================

    function createPack() {

        content.innerHTML = `

            <h3>إنشاء حزمة ملصقات</h3>

            <form id="newStickerPackForm">

                <label>اسم الحزمة</label>

                <input type="text"
                       id="stickerPackName"
                       placeholder="اسم الحزمة"
                       minlength="2"
                       maxlength="50"
                       required>

                <label>وصف الحزمة</label>

                <textarea
                    id="stickerPackDescription"
                    maxlength="300"
                    placeholder="وصف اختياري"
                ></textarea>

                <label>

                    <input type="checkbox"
                           id="publicStickerPack">

                    حزمة عامة

                </label>

                <div id="officialOption"></div>

                <button type="submit"
                        class="sticker-primary">

                    إنشاء الحزمة

                </button>

            </form>

        `;

        if (currentUser?.id === 1 && currentUser?.role === "creator") {

            document.getElementById("officialOption")
                .innerHTML = `

                    <label>

                        <input type="checkbox"
                               id="officialStickerPack">

                        🦅 حزمة رسمية للتطبيق

                    </label>

                `;

        }

        const form =
            document.getElementById("newStickerPackForm");

        form.onsubmit = async event => {

            event.preventDefault();

            const submit =
                form.querySelector("button");

            submit.disabled = true;

            try {

                const name =
                    document.getElementById(
                        "stickerPackName"
                    ).value.trim();

                const description =
                    document.getElementById(
                        "stickerPackDescription"
                    ).value.trim();

                const isPublic =
                    document.getElementById(
                        "publicStickerPack"
                    ).checked;

                const isOfficial =
                    document.getElementById(
                        "officialStickerPack"
                    )?.checked || false;


                const requiredPlan = isOfficial
                    ? document.getElementById("requiredStickerPlan")?.value || "free"
                    : "free";

                const result = await post(

                    "/create-sticker-pack",

                    {
                        name,
                        description,
                        isPublic,
                        isOfficial,
                        requiredPlan
                    }

                );

                alert(result.message);

                await loadMyPacks();

            } catch (error) {

                alert(error.message);

            } finally {

                submit.disabled = false;

            }

        };

    }

    // ==============================
    // Open Sticker Pack
    // ==============================

    async function openPack(pack) {

        const stickers = await request(

            "/sticker-pack/" + pack.id

        );

        content.replaceChildren();

        const title = document.createElement("h3");

        title.textContent = pack.name;

        content.appendChild(title);

        if (pack.description) {

            emptyMessage(pack.description);

        }

        if (pack.owner_id === currentUser.id) {

            content.appendChild(

                createButton(

                    "➕ رفع ملصقات",

                    () => uploadStickers(pack)

                )

            );

            content.appendChild(

                createButton(

                    "🔗 نسخ رمز المشاركة",

                    async () => {

                        try {

                            await navigator.clipboard
                                .writeText(pack.share_code);

                            alert("تم نسخ رمز المشاركة");

                        } catch {

                            prompt(
                                "انسخ رمز المشاركة",
                                pack.share_code
                            );

                        }

                    },

                    "sticker-secondary"

                )

            );

        }

        displayStickers(stickers);

        if (
            pack.owner_id === currentUser.id ||
            window.canOpenManagement?.()
        ) {

            content.appendChild(

                createButton(

                    "🗑️ حذف الحزمة",

                    async () => {

                        const confirmed = confirm(
                            "حذف الحزمة وملصقاتها نهائياً؟ " +
                            "ستختفي أيضاً صورها من الرسائل السابقة."
                        );

                        if (!confirmed) return;

                        await post(

                            "/delete-sticker-pack",

                            {
                                packId: pack.id
                            }

                        );

                        await loadMyPacks();

                    },

                    "sticker-danger"

                )

            );

        }

    }

    // ==============================
    // Upload Stickers
    // ==============================

    function uploadStickers(pack) {

        const input = document.createElement("input");

        input.type = "file";

        input.accept =
            "image/png,image/jpeg,image/webp";

        input.multiple = true;

        input.onchange = async () => {

            const files = Array.from(input.files);

            if (!files.length) return;

            let uploaded = 0;

            let failed = 0;
            const errors = new Set();

            content.replaceChildren();

            const status = document.createElement("p");

            content.appendChild(status);

            for (const file of files) {

                status.textContent =
                    "جاري رفع الملصقات " +
                    (uploaded + failed + 1) +
                    " / " +
                    files.length;

                if (file.size > 5 * 1024 * 1024) {

                    failed++;

                    continue;

                }

                const data = new FormData();

                data.append("packId", pack.id);

                data.append("sticker", file);

                try {

                    await request(

                        "/upload-sticker",

                        {
                            method: "POST",
                            body: data
                        }

                    );

                    uploaded++;

                } catch (error) {

                    console.error(error);
                    errors.add(error.message);
                    failed++;

                }

            }

            alert(

                "تم رفع " + uploaded + " ملصق" +

                (failed
                    ? "\nتعذر رفع " + failed + "\n" + [...errors].join("\n")
                    : "")

            );

            await openPack(pack);

        };

        input.click();

    }

    // ==============================
    // Favorites
    // ==============================

    async function loadFavorites() {

        const stickers =
            await request("/favorite-stickers");

        content.replaceChildren();

        displayStickers(stickers);

    }

    // ==============================
    // Recent Stickers
    // ==============================

    async function loadRecent() {

        const [stickers, favorites] = await Promise.all([

            request("/recent-stickers"),

            request("/favorite-stickers")

        ]);

        const favoriteIds =
            new Set(favorites.map(item => item.id));

        stickers.forEach(sticker => {

            sticker.favorite =
                favoriteIds.has(sticker.id);

        });

        content.replaceChildren();

        displayStickers(stickers);

    }

    // ==============================
    // Official Packs
    // ==============================

    async function loadOfficial() {

        const packs =
            await request("/explore-stickers");

        content.replaceChildren();

        const official = packs.filter(

            pack => pack.is_official

        );

        if (!official.length) {

            emptyMessage("لا توجد حزم رسمية بعد");

            return;

        }

        official.forEach(pack => {

            displayPackRow(pack, true);

        });

    }

    // ==============================
    // Explore Packs
    // ==============================

    async function explorePacks() {

        content.replaceChildren();

        const input = document.createElement("input");

        input.placeholder = "ابحث عن حزمة...";

        content.appendChild(input);

        const results = document.createElement("div");

        content.appendChild(results);

        let searchVersion = 0;

        async function searchPacks() {

            const version = ++searchVersion;

            const packs = await request(

                "/explore-stickers?q=" +

                encodeURIComponent(input.value.trim())

            );

            if (version !== searchVersion) return;

            results.replaceChildren();

            if (!packs.length) {

                results.textContent =
                    "لم يتم العثور على حزم";

                return;

            }

            packs.forEach(pack => {

                const row = document.createElement("div");

                row.className = "sticker-pack";

                const name =
                    document.createElement("span");

                name.textContent =
                    (pack.is_official ? "🦅 " : "") +
                    pack.name +
                    " (" + pack.sticker_count + ")";

                row.appendChild(name);

                row.appendChild(

                    createButton(

                        "إضافة",

                        async () => {

                            const result = await post(

                                "/install-sticker-pack",

                                {
                                    packId: pack.id
                                }

                            );

                            alert(result.message);

                            await loadMyPacks();

                        },

                        "pack-open"

                    )

                );

                results.appendChild(row);

            });

        }

        input.oninput = () => {

            searchPacks().catch(console.error);

        };

        await searchPacks();

    }

    // ==============================
    // Install By Code
    // ==============================

    function installByCode() {

        content.innerHTML = `

            <h3>🔗 إضافة حزمة</h3>

            <input type="text"
                   id="stickerShareCode"
                   placeholder="أدخل رمز المشاركة"
                   dir="ltr">

        `;

        content.appendChild(

            createButton(

                "إضافة الحزمة",

                async () => {

                    const code =
                        document.getElementById(
                            "stickerShareCode"
                        ).value.trim();

                    if (!code) {

                        alert("أدخل رمز المشاركة");

                        return;

                    }

                    const result = await post(

                        "/install-sticker-pack",

                        { code }

                    );

                    alert(result.message);

                    await loadMyPacks();

                }

            )

        );

    }

    // ==============================
    // Load Sticker Messages
    // ==============================

    const originalLoadAttachments =
        window.loadChatAttachments;

    window.loadChatAttachments =
        async function (type, id) {

            const media =
                await originalLoadAttachments(type, id);

            try {

                const stickers = await request(

                    "/sticker-messages/" +
                    type + "/" + id

                );

                stickers.forEach(sticker => {

                    media.set(sticker.messageId, {

                        id: sticker.id,

                        sticker_id: sticker.sticker_id,

                        file_type: "sticker"

                    });

                });

            } catch (error) {

                console.error(error);

            }

            return media;

        };

    // ==============================
    // Display Sticker Messages
    // ==============================

    const originalRender =
        window.renderChatMedia;

    window.renderChatMedia =
        function (bubble, text, file) {

            if (!file ||
                file.file_type !== "sticker") {

                return originalRender(

                    bubble,

                    text,

                    file

                );

            }

            if (!file.sticker_id) {

                text.textContent =
                    "هذا الملصق لم يعد متاحاً";

                return;

            }

            text.hidden = true;

            bubble.classList.add("sticker-message");

            const image = document.createElement("img");

            image.src = "/sent-sticker/" + file.id;

            image.className = "chat-sticker";

            image.alt = "ملصق";

            image.loading = "lazy";

            image.onerror = () => {

                image.remove();

                text.hidden = false;

                text.textContent =
                    "تعذر تحميل الملصق";

            };

            bubble.appendChild(image);

        };

    console.log("Sticker Interface Ready");

})();

document.addEventListener("change", function(event) {
    if (event.target.id !== "officialStickerPack") return;

    let field = document.getElementById("stickerPlanField");

    if (!field) {
        field = document.createElement("div");
        field.id = "stickerPlanField";
        field.style.margin = "12px 0";

        field.innerHTML = `
            <label for="requiredStickerPlan">
                العضوية المطلوبة
            </label>
            <select id="requiredStickerPlan"
                style="width:100%;padding:10px;margin-top:6px;border-radius:8px;">
                <option value="free">Free - الجميع</option>
                <option value="vip">VIP - 👑</option>
                <option value="premium">Premium - 💎</option>
            </select>
        `;

        const label = event.target.closest("label");
        (label || event.target).after(field);
    }

    field.hidden = !event.target.checked;
});
