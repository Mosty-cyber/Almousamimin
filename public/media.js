(() => {

    // ==============================
    // Media Dialog
    // ==============================

    const dialog = document.createElement("dialog");

    dialog.className = "media-dialog";

    document.body.appendChild(dialog);

    const viewer = document.createElement("dialog");

    viewer.className = "image-viewer";

    document.body.appendChild(viewer);

    let selectedFile = null;

    let destination = null;

    let previewURL = null;

    let uploading = false;

    // ==============================
    // Format File Size
    // ==============================

    function formatSize(bytes) {

        if (bytes < 1024) {

            return bytes + " B";

        }

        if (bytes < 1024 * 1024) {

            return (bytes / 1024).toFixed(1) + " KB";

        }

        return (
            bytes / (1024 * 1024)
        ).toFixed(2) + " MB";

    }

    // ==============================
    // Clear Preview
    // ==============================

    function clearPreview() {

        if (previewURL) {

            URL.revokeObjectURL(previewURL);

            previewURL = null;

        }

        selectedFile = null;

    }

    dialog.addEventListener("close", () => {

        clearPreview();

    });

    dialog.addEventListener("cancel", event => {

        if (uploading) {

            event.preventDefault();

        }

    });

    // ==============================
    // Open Media Menu
    // ==============================

    function openMediaMenu(type, id) {

        if (!id || uploading) return;

        destination = {

            type: type,

            id: id

        };

        clearPreview();

        dialog.innerHTML = `

            <h2>إرسال مرفق</h2>

            <div class="media-options">

                <button class="media-option"
                        id="chooseImage">

                    <span class="media-icon image-icon">
                        🖼️
                    </span>

                    صورة

                </button>

                <button class="media-option"
                        id="chooseVideo">

                    <span class="media-icon video-icon">
                        🎥
                    </span>

                    فيديو

                </button>

                <button class="media-option"
                        id="chooseCamera">

                    <span class="media-icon camera-icon">
                        📷
                    </span>

                    الكاميرا

                </button>

                <button class="media-option"
                        id="chooseDocument">

                    <span class="media-icon document-icon">
                        📄
                    </span>

                    مستند

                </button>

            </div>

            <button class="media-cancel"
                    id="cancelMedia">

                إلغاء

            </button>

        `;

        if (!dialog.open) {

            dialog.showModal();

        }

        document.getElementById("chooseImage")
            .onclick = () => {

                chooseFile(
                    "image/jpeg,image/png,image/webp",
                    "image"
                );

            };

        document.getElementById("chooseVideo")
            .onclick = () => {

                chooseFile(
                    "video/mp4,video/webm,video/quicktime",
                    "video"
                );

            };

        document.getElementById("chooseCamera")
            .onclick = () => {

                chooseFile(
                    "image/*",
                    "image",
                    true
                );

            };

        document.getElementById("chooseDocument")
            .onclick = () => {

                chooseFile(
                    ".pdf,.docx,.xlsx",
                    "document"
                );

            };

        document.getElementById("cancelMedia")
            .onclick = () => dialog.close();

    }

    // ==============================
    // Choose File
    // ==============================

    function chooseFile(
        accept,
        type,
        camera = false
    ) {

        const input = document.createElement("input");

        input.type = "file";

        input.accept = accept;

        if (camera) {

            input.setAttribute(
                "capture",
                "environment"
            );

        }

        input.onchange = () => {

            const file = input.files[0];

            if (!file) return;

            const limits = {

                image: 10,

                video: 50,

                document: 20

            };

            if (
                file.size >
                limits[type] * 1024 * 1024
            ) {

                alert(
                    "الحد الأقصى " +
                    limits[type] +
                    " MB"
                );

                return;

            }

            selectedFile = file;

            showPreview(type);

        };

        input.click();

    }

    // ==============================
    // File Preview
    // ==============================

    function showPreview(type) {

        dialog.innerHTML = `

            <h2>معاينة الملف</h2>

            <div class="media-preview"
                 id="mediaPreview">
            </div>

            <p class="media-file-name"
               id="mediaFileName"></p>

            <p class="media-file-size"
               id="mediaFileSize"></p>

            <progress
                class="media-progress"
                id="mediaProgress"
                value="0"
                max="100"
                hidden>
            </progress>

            <p class="media-status"
               id="mediaStatus"></p>

            <button class="media-send"
                    id="confirmMedia">

                إرسال

            </button>

            <button class="media-cancel"
                    id="backMedia">

                رجوع

            </button>

        `;

        const preview =
            document.getElementById("mediaPreview");

        document.getElementById("mediaFileName")
            .textContent = selectedFile.name;

        document.getElementById("mediaFileSize")
            .textContent = formatSize(selectedFile.size);

        if (type === "image") {

            previewURL =
                URL.createObjectURL(selectedFile);

            const image =
                document.createElement("img");

            image.src = previewURL;

            image.alt = "معاينة الصورة";

            preview.appendChild(image);

        } else if (type === "video") {

            previewURL =
                URL.createObjectURL(selectedFile);

            const video =
                document.createElement("video");

            video.src = previewURL;

            video.controls = true;

            video.playsInline = true;

            preview.appendChild(video);

        } else {

            preview.textContent = "📄";

            preview.style.fontSize = "80px";

        }

        document.getElementById("confirmMedia")
            .onclick = uploadMedia;

        document.getElementById("backMedia")
            .onclick = () => {

                openMediaMenu(
                    destination.type,
                    destination.id
                );

            };

    }

    // ==============================
    // Upload Media
    // ==============================

    function uploadMedia() {

        if (!selectedFile ||
            !destination ||
            uploading) return;

        const formData = new FormData();

        formData.append("file", selectedFile);

        if (destination.type === "private") {

            formData.append(
                "receiverId",
                destination.id
            );

        } else {

            formData.append(
                "groupId",
                destination.id
            );

        }

        const progress =
            document.getElementById("mediaProgress");

        const status =
            document.getElementById("mediaStatus");

        const sendButton =
            document.getElementById("confirmMedia");

        const backButton =
            document.getElementById("backMedia");

        uploading = true;

        sendButton.disabled = true;

        backButton.disabled = true;

        progress.hidden = false;

        status.textContent = "جاري رفع الملف...";

        const xhr = new XMLHttpRequest();

        xhr.open("POST", "/upload-media");

        xhr.timeout = 180000;

        xhr.upload.onprogress = event => {

            if (event.lengthComputable) {

                const percent = Math.round(

                    event.loaded /
                    event.total * 100

                );

                progress.value = percent;

                status.textContent =
                    "جاري الرفع " + percent + "%";

                if (percent === 100) {

                    status.textContent =
                        "جاري معالجة الملف...";

                }

            }

        };

        function resetUpload() {

            uploading = false;

            sendButton.disabled = false;

            backButton.disabled = false;

        }

        xhr.onload = () => {

            resetUpload();

            let result;

            try {

                result = JSON.parse(xhr.responseText);

            } catch {

                status.textContent =
                    "استجابة غير متوقعة من السيرفر";

                return;

            }

            if (xhr.status >= 200 &&
                xhr.status < 300) {

                dialog.close();

                if (destination.type === "private") {

                    if (selectedUser?.id === destination.id) {

                        loadMessages()
                            .catch(console.error);

                    }

                    loadConversations()
                        .catch(console.error);

                } else {

                    window.refreshGroupMedia?.(
                        destination.id
                    );

                }

            } else {

                status.textContent =
                    result.message || "فشل رفع الملف";

                status.style.color = "#ff647c";

            }

        };

        xhr.onerror = () => {

            resetUpload();

            status.textContent =
                "تعذر الاتصال بالسيرفر";

        };

        xhr.ontimeout = () => {

            resetUpload();

            status.textContent =
                "انتهت مهلة رفع الملف";

        };

        xhr.send(formData);

    }

    // ==============================
    // Full Screen Image
    // ==============================

    function openImage(url) {

        viewer.replaceChildren();

        const image = document.createElement("img");

        image.src = url;

        image.alt = "الصورة بالحجم الكامل";

        const close =
            document.createElement("button");

        close.className = "image-close";

        close.textContent = "إغلاق";

        close.onclick = () => viewer.close();

        viewer.appendChild(image);

        viewer.appendChild(
            document.createElement("br")
        );

        viewer.appendChild(close);

        viewer.showModal();

    }

    // ==============================
    // Load Attachments
    // ==============================

    window.loadChatAttachments =
        async function (type, id) {

            try {

                const files = await request(
                    "/media-list/" + type + "/" + id
                );

                return new Map(

                    files.map(file => [

                        file.messageId,

                        file

                    ])

                );

            } catch (error) {

                console.error("Media list error:", error);

                return new Map();

            }

        };

    // ==============================
    // Display Media In Chat
    // ==============================

    window.renderChatMedia =
        function (bubble, text, file) {

            if (!file) return;

            text.hidden = true;

            const container =
                document.createElement("div");

            container.className = "chat-media";

            const url = "/media/" + file.id;

            if (file.file_type === "image") {

                const image =
                    document.createElement("img");

                image.className = "chat-image";

                image.src = url;

                image.alt = file.original_name;

                image.loading = "lazy";

                image.onclick = () => openImage(url);

                container.appendChild(image);

            } else if (file.file_type === "video") {

                const video =
                    document.createElement("video");

                video.className = "chat-video";

                video.src = url;

                video.controls = true;

                video.playsInline = true;

                video.preload = "metadata";

                container.appendChild(video);

            } else {

                const documentLink =
                    document.createElement("a");

                documentLink.className = "chat-document";

                documentLink.href =
                    url + "?download=1";

                const icon =
                    document.createElement("span");

                icon.className = "document-symbol";

                icon.textContent = "📄";

                const info =
                    document.createElement("div");

                info.className = "document-info";

                const name =
                    document.createElement("p");

                name.textContent = file.original_name;

                const size =
                    document.createElement("small");

                size.textContent =
                    formatSize(file.file_size);

                info.appendChild(name);

                info.appendChild(size);

                documentLink.appendChild(icon);

                documentLink.appendChild(info);

                container.appendChild(documentLink);

            }

            const download =
                document.createElement("a");

            download.className = "media-download";

            download.href = url + "?download=1";

            download.textContent =
                "⬇ تحميل • " + formatSize(file.file_size);

            container.appendChild(download);

            bubble.appendChild(container);

        };

    // ==============================
    // Private Attachment Button
    // ==============================

    const oldPrivateButton =
        document.getElementById("attachBtn");

    if (oldPrivateButton) {

        const newButton =
            oldPrivateButton.cloneNode(true);

        oldPrivateButton.replaceWith(newButton);

        newButton.onclick = () => {

            if (!selectedUser) return;

            openMediaMenu(
                "private",
                selectedUser.id
            );

        };

    }

    // ==============================
    // Group Attachment Button
    // ==============================

    const oldGroupButton =
        document.getElementById("groupAttachBtn");

    if (oldGroupButton) {

        const newButton =
            oldGroupButton.cloneNode(true);

        oldGroupButton.replaceWith(newButton);

        newButton.onclick = () => {

            const groupId =
                window.getActiveGroupId?.();

            if (!groupId) return;

            openMediaMenu("group", groupId);

        };

    }

    console.log("Media Interface Ready");

})();