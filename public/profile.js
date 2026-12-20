(() => {

    const profileDialog =
        document.createElement("dialog");

    profileDialog.className = "profile-dialog";

    document.body.appendChild(profileDialog);

    // Replace Old Profile Button

    const oldButton =
        document.getElementById("profileBtn");

    const profileButton =
        oldButton.cloneNode(true);

    oldButton.replaceWith(profileButton);

    // ==============================
    // Display Profile Picture
    // ==============================

    function showPicture(element, user) {

        element.replaceChildren();

        const initial =
            Array.from(user.fullname)[0].toUpperCase();

        if (user.avatar) {

            const image = document.createElement("img");

            image.src = user.avatar;

            image.alt = user.fullname;

            image.onerror = () => {

                element.textContent = initial;

            };

            element.appendChild(image);

        } else {

            element.textContent = initial;

        }

    }

    // ==============================
    // Refresh Sidebar Profile
    // ==============================

    async function refreshProfile() {

        const user = await request("/my-profile");

        currentUser = user;

        displayName(
            document.getElementById("fullName"),
            user
        );

        document.getElementById("username")
            .textContent = "@" + user.username;

        const avatar =
            document.getElementById("avatar");

        displayAvatar(avatar, user);

        showPicture(avatar, user);

        const badge =
            document.getElementById("myRole");

        badge.replaceChildren(
            createRoleBadge(user)
        );

        return user;

    }

    // ==============================
    // Open Profile
    // ==============================

    async function openProfile() {

        try {

            const user = await refreshProfile();

            document.getElementById("menu")
                .classList.add("hidden");

            profileDialog.innerHTML = `

                <h2>الملف الشخصي</h2>

                <div class="profile-center">

                    <div class="profile-picture"
                         id="profilePicture">
                    </div>

                    <div id="profileRole"></div>

                    <p class="profile-id"
                       id="profileID">
                    </p>

                </div>

                <input type="file"
                       id="avatarFile"
                       accept="image/jpeg,image/png,image/webp"
                       hidden>

                <button class="profile-button"
                        id="uploadPicture">

                    📷 تغيير الصورة الشخصية

                </button>

                <button class="profile-button profile-delete"
                        id="deletePicture">

                    🗑️ حذف الصورة الشخصية

                </button>

                <form id="editProfileForm">

                    <label for="editFullname">
                        الاسم الكامل
                    </label>

                    <input type="text"
                           id="editFullname"
                           minlength="2"
                           maxlength="100"
                           required>

                    <label for="editUsername">
                        اسم المستخدم
                    </label>

                    <input type="text"
                           id="editUsername"
                           minlength="3"
                           maxlength="30"
                           required>

                    <label for="editBio">
                        نبذة شخصية
                    </label>

                    <textarea
                        id="editBio"
                        maxlength="200"
                        placeholder="اكتب شيئاً عن نفسك..."
                    ></textarea>

                    <p class="profile-counter"
                       id="bioCounter">
                    </p>

                    <button type="submit"
                            class="profile-button profile-save">

                        💾 حفظ التعديلات

                    </button>

                </form>

                <p class="profile-notice"
                   id="profileNotice">
                </p>

                <button class="profile-button"
                        id="closeProfile">

                    إغلاق

                </button>

            `;

            const picture =
                document.getElementById("profilePicture");

            const fileInput =
                document.getElementById("avatarFile");

            const notice =
                document.getElementById("profileNotice");

            const bio =
                document.getElementById("editBio");

            const counter =
                document.getElementById("bioCounter");

            const uploadButton =
                document.getElementById("uploadPicture");

            const deleteButton =
                document.getElementById("deletePicture");

            showPicture(picture, user);

            if (user.role === "creator") {

                picture.classList.add("creator-frame");

            }

            document.getElementById("profileRole")
                .appendChild(createRoleBadge(user));

            document.getElementById("profileID")
                .textContent = "ID: " + user.id;

            document.getElementById("editFullname")
                .value = user.fullname;

            document.getElementById("editUsername")
                .value = user.username;

            bio.value = user.bio || "";

            counter.textContent =
                bio.value.length + " / 200";

            deleteButton.hidden = !user.avatar;

            const gallery = document.createElement('section');
            gallery.className = 'gift-gallery';
            const heading = document.createElement('h3');
            heading.textContent = '🎁 هداياي المستلمة';
            const items = document.createElement('div');
            items.className = 'gift-gallery-items';
            items.textContent = 'جاري التحميل…';
            gallery.append(heading, items);
            profileDialog.append(gallery);
            window.giftCustomization?.(gallery,user.id,true);
            window.businessAppearancePanel?.(gallery);
            fetch('/api/business/gifts', {cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(data=>{
                items.replaceChildren();
                const counts = new Map();
                for(const gift of data.received) counts.set(gift.gift_id,(counts.get(gift.gift_id)||0)+1);
                for(const [id,count] of counts){const g=data.catalog.find(x=>x.id===id);if(!g)continue;const tile=document.createElement('span');tile.textContent=g.emoji+' '+g.name+' × '+count;items.append(tile);}
                if(!items.children.length)items.textContent='لا توجد هدايا بعد';
                else {const note=document.createElement('small');note.textContent='آخر 50 هدية مستلمة';gallery.append(note);}
            }).catch(()=>{items.textContent='تعذر تحميل الهدايا';});
            if (!profileDialog.open) {

                profileDialog.showModal();

            }

            // Biography Counter

            bio.addEventListener("input", () => {

                counter.textContent =
                    bio.value.length + " / 200";

            });

            // Display Status

            function showStatus(text, success) {

                notice.textContent = text;

                notice.style.color =
                    success ? "#22c55e" : "#ff647c";

            }

            // Select Image

            uploadButton.onclick = () => {

                fileInput.click();

            };

            // Upload Image

            fileInput.onchange = async () => {

                const file = fileInput.files[0];

                if (!file) return;

                if (file.size > 5 * 1024 * 1024) {

                    showStatus(
                        "حجم الصورة يجب ألا يتجاوز 5MB",
                        false
                    );

                    fileInput.value = "";

                    return;

                }

                const formData = new FormData();

                formData.append("avatar", file);

                uploadButton.disabled = true;

                showStatus("جاري رفع الصورة...", true);

                try {

                    const result = await request(
                        "/upload-avatar",
                        {
                            method: "POST",
                            body: formData
                        }
                    );

                    showPicture(picture, result.user);

                    deleteButton.hidden = false;

                    await refreshProfile();

                    showStatus(result.message, true);

                } catch (error) {

                    showStatus(error.message, false);

                } finally {

                    uploadButton.disabled = false;

                    fileInput.value = "";

                }

            };

            // Delete Image

            deleteButton.onclick = async () => {

                if (!confirm("هل تريد حذف صورتك الشخصية؟")) {

                    return;

                }

                try {

                    const result = await request(
                        "/delete-avatar",
                        {
                            method: "POST"
                        }
                    );

                    const updated = await refreshProfile();

                    showPicture(picture, updated);

                    deleteButton.hidden = true;

                    showStatus(result.message, true);

                } catch (error) {

                    showStatus(error.message, false);

                }

            };

            // Save Profile

            document.getElementById("editProfileForm")
                .onsubmit = async event => {

                    event.preventDefault();

                    const fullname =
                        document.getElementById(
                            "editFullname"
                        ).value.trim();

                    const username =
                        document.getElementById(
                            "editUsername"
                        ).value.trim();

                    try {

                        const result = await request(
                            "/update-profile",
                            {

                                method: "POST",

                                headers: {

                                    "Content-Type":
                                        "application/json"

                                },

                                body: JSON.stringify({

                                    fullname,
                                    username,
                                    bio: bio.value.trim()

                                })

                            }
                        );

                        await refreshProfile();

                        showPicture(picture, result.user);

                        showStatus(result.message, true);

                    } catch (error) {

                        showStatus(error.message, false);

                    }

                };

            // Close Profile

            document.getElementById("closeProfile")
                .onclick = () => {

                    profileDialog.close();

                };

        } catch (error) {

            alert(error.message);

        }

    }

    // ==============================
    // Profile Events
    // ==============================

    profileButton.onclick = openProfile;

    document.querySelector(".profile")
        .addEventListener("click", openProfile);

    socket.on("profile-updated", data => {

        if (currentUser?.id === data.userId) {

            refreshProfile().catch(console.error);

        }

        loadConversations().catch(console.error);

    });

    window.addEventListener("load", () => {

        refreshProfile().catch(console.error);

    });

    console.log("Profile Interface Ready");

})();