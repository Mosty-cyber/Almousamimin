(() => {

    // ==============================
    // Variables
    // ==============================

    let recorder = null;
    let stream = null;
    let chunks = [];
    let audioBlob = null;
    let previewUrl = null;
    let timer = null;
    let startTime = 0;
    let destination = null;
    let cancelled = false;
    let uploading = false;

    const maxSeconds = 300;

    const dialog = document.createElement("dialog");

    dialog.className = "voice-dialog";

    document.body.appendChild(dialog);

    // ==============================
    // Create Microphone Buttons
    // ==============================

    function createMicrophone(formId, type) {

        const form = document.getElementById(formId);

        if (!form) return;

        const button = document.createElement("button");

        button.type = "button";

        button.className = "voice-button";

        button.textContent = "🎙️";

        button.title = "تسجيل رسالة صوتية";

        button.setAttribute(
            "aria-label",
            "تسجيل رسالة صوتية"
        );

        const sendButton =
            form.querySelector(".send-btn");

        form.insertBefore(button, sendButton);

        button.onclick = () => {

            let id;

            if (type === "private") {

                id = selectedUser?.id;

            } else {

                id = window.getActiveGroupId?.();

            }

            if (!id) {

                alert("افتح محادثة أولاً");

                return;

            }

            destination = {

                type,

                id

            };

            startRecording();

        };

    }

    createMicrophone("messageForm", "private");

    createMicrophone("groupMessageForm", "group");

    // ==============================
    // Format Time
    // ==============================

    function formatTime(seconds) {

        const minutes = Math.floor(seconds / 60);

        const remaining = seconds % 60;

        return String(minutes).padStart(2, "0") +
            ":" +
            String(remaining).padStart(2, "0");

    }

    // ==============================
    // Release Microphone
    // ==============================

    function releaseMicrophone() {

        clearInterval(timer);

        if (stream) {

            stream.getTracks().forEach(track => {

                track.stop();

            });

            stream = null;

        }

    }

    // ==============================
    // Start Recording
    // ==============================

    async function startRecording() {

        if (
            uploading ||
            recorder?.state === "recording"
        ) return;

        if (!navigator.mediaDevices?.getUserMedia ||
            !window.MediaRecorder) {

            alert("المتصفح لا يدعم التسجيل في هذه الصفحة");

            return;

        }

        try {

            cancelled = false;

            chunks = [];

            audioBlob = null;

            stream = await navigator.mediaDevices
                .getUserMedia({

                    audio: {

                        echoCancellation: true,

                        noiseSuppression: true,

                        channelCount: 1

                    }

                });

            const formats = [

                "audio/webm;codecs=opus",

                "audio/mp4",

                "audio/webm"

            ];

            const selectedFormat = formats.find(

                format => MediaRecorder
                    .isTypeSupported(format)

            );

            recorder = selectedFormat

                ? new MediaRecorder(stream, {

                    mimeType: selectedFormat

                })

                : new MediaRecorder(stream);

            recorder.ondataavailable = event => {

                if (event.data.size > 0) {

                    chunks.push(event.data);

                }

            };

            recorder.onstop = () => {

                releaseMicrophone();

                if (cancelled) return;

                audioBlob = new Blob(chunks, {

                    type: recorder.mimeType

                });

                if (!audioBlob.size) {

                    alert("لم يتم تسجيل صوت");

                    dialog.close();

                    return;

                }

                showPreview();

            };

            recorder.onerror = () => {

                cancelRecording();

                alert("حدث خطأ أثناء التسجيل");

            };

            dialog.innerHTML = `

                <h2>تسجيل رسالة صوتية</h2>

                <div class="voice-record-icon">
                    🎙️
                </div>

                <div class="voice-timer" id="voiceTimer">
                    00:00
                </div>

                <div class="voice-waves">

                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>

                </div>

                <p class="voice-status">
                    جاري التسجيل...
                </p>

                <button class="voice-stop"
                        id="stopRecording">

                    ⏹ إيقاف التسجيل

                </button>

                <button class="voice-delete"
                        id="cancelRecording">

                    🗑️ إلغاء التسجيل

                </button>

            `;

            if (!dialog.open) {

                dialog.showModal();

            }

            document.getElementById("stopRecording")
                .onclick = stopRecording;

            document.getElementById("cancelRecording")
                .onclick = cancelRecording;

            recorder.start();

            startTime = Date.now();

            timer = setInterval(() => {

                const seconds = Math.floor(

                    (Date.now() - startTime) / 1000

                );

                const display =
                    document.getElementById("voiceTimer");

                if (display) {

                    display.textContent =
                        formatTime(seconds);

                }

                if (seconds >= maxSeconds) {

                    stopRecording();

                }

            }, 250);

        } catch (error) {

            console.error(error);

            releaseMicrophone();

            if (dialog.open) dialog.close();

            alert(
                "تعذر تشغيل الميكروفون. تأكد من السماح باستخدامه"
            );

        }

    }

    // ==============================
    // Stop Recording
    // ==============================

    function stopRecording() {

        clearInterval(timer);

        if (recorder &&
            recorder.state === "recording") {

            recorder.stop();

        }

    }

    // ==============================
    // Cancel Recording
    // ==============================

    function cancelRecording() {

        cancelled = true;

        if (recorder &&
            recorder.state !== "inactive") {

            recorder.stop();

        }

        releaseMicrophone();

        if (previewUrl) {

            URL.revokeObjectURL(previewUrl);

            previewUrl = null;

        }

        audioBlob = null;

        chunks = [];

        if (dialog.open) {

            dialog.close();

        }

    }

    dialog.addEventListener("cancel", event => {

        event.preventDefault();

        if (!uploading) {

            cancelRecording();

        }

    });

    // ==============================
    // Preview Audio
    // ==============================

    function showPreview() {

        if (previewUrl) {

            URL.revokeObjectURL(previewUrl);

        }

        previewUrl = URL.createObjectURL(audioBlob);

        dialog.innerHTML = `

            <h2>🎙️ معاينة التسجيل</h2>

            <audio controls id="voicePreview"></audio>

            <p class="voice-status" id="voiceStatus">
                يمكنك الاستماع قبل الإرسال
            </p>

            <button class="voice-send"
                    id="sendVoice">

                إرسال التسجيل

            </button>

            <button class="voice-delete"
                    id="deleteVoice">

                🗑️ حذف التسجيل

            </button>

        `;

        document.getElementById("voicePreview")
            .src = previewUrl;

        document.getElementById("sendVoice")
            .onclick = sendVoice;

        document.getElementById("deleteVoice")
            .onclick = cancelRecording;

    }

    // ==============================
    // Convert Audio
    // ==============================

    async function convertAudio(blob) {

        const AudioContextClass =
            window.AudioContext ||
            window.webkitAudioContext;

        const context = new AudioContextClass();

        try {

            const data = await blob.arrayBuffer();

            const decoded =
                await context.decodeAudioData(data);

            const sampleRate = 16000;

            const length = Math.min(

                Math.ceil(decoded.duration * sampleRate),

                sampleRate * maxSeconds

            );

            const offline = new OfflineAudioContext(

                1,

                length,

                sampleRate

            );

            const source = offline.createBufferSource();

            source.buffer = decoded;

            source.connect(offline.destination);

            source.start();

            const rendered =
                await offline.startRendering();

            const samples =
                rendered.getChannelData(0);

            const buffer = new ArrayBuffer(
                samples.length * 2
            );

            const view = new DataView(buffer);

            for (let i = 0; i < samples.length; i++) {

                const sample = Math.max(

                    -1,

                    Math.min(1, samples[i])

                );

                view.setInt16(

                    i * 2,

                    sample < 0

                        ? sample * 32768

                        : sample * 32767,

                    true

                );

            }

            return new Blob([buffer], {

                type: "application/octet-stream"

            });

        } finally {

            await context.close();

        }

    }

    // ==============================
    // Send Audio
    // ==============================

    async function sendVoice() {

        if (!audioBlob ||
            !destination ||
            uploading) return;

        const status =
            document.getElementById("voiceStatus");

        const sendButton =
            document.getElementById("sendVoice");

        const deleteButton =
            document.getElementById("deleteVoice");

        uploading = true;

        sendButton.disabled = true;

        deleteButton.disabled = true;

        try {

            status.textContent = "جاري معالجة الصوت...";

            const pcm = await convertAudio(audioBlob);

            const formData = new FormData();

            formData.append(

                "audio",

                pcm,

                "recording.pcm"

            );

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

            status.textContent = "جاري إرسال التسجيل...";

            await request("/send-voice", {

                method: "POST",

                body: formData

            });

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

            cancelRecording();

        } catch (error) {

            console.error(error);

            status.textContent =
                "تعذر الإرسال: " + error.message;

            status.style.color = "#ff647c";

        } finally {

            uploading = false;

            sendButton.disabled = false;

            deleteButton.disabled = false;

        }

    }

    // ==============================
    // Display Voice Messages
    // ==============================

    const originalRenderMedia =
        window.renderChatMedia;

    window.renderChatMedia =
        function (bubble, text, file) {

            if (!file || file.file_type !== "audio") {

                return originalRenderMedia(
                    bubble,
                    text,
                    file
                );

            }

            text.hidden = true;

            const container =
                document.createElement("div");

            container.className = "voice-message";

            const header =
                document.createElement("div");

            header.className = "voice-message-title";

            const title =
                document.createElement("span");

            title.textContent = "🎙️ رسالة صوتية";

            const audio =
                document.createElement("audio");

            audio.controls = true;

            audio.preload = "metadata";

            audio.src = "/voice/" + file.id;

            const speed =
                document.createElement("button");

            speed.type = "button";

            speed.className = "voice-speed";

            const speeds = [1, 1.5, 2];

            let index = 0;

            speed.textContent = "1x";

            speed.onclick = () => {

                index = (index + 1) % speeds.length;

                audio.playbackRate = speeds[index];

                speed.textContent =
                    speeds[index] + "x";

            };

            // Stop Other Voice Messages

            audio.addEventListener("play", () => {

                document.querySelectorAll(
                    ".voice-message audio"
                ).forEach(other => {

                    if (other !== audio) {

                        other.pause();

                    }

                });

            });

            header.appendChild(title);

            header.appendChild(speed);

            container.appendChild(header);

            container.appendChild(audio);

            bubble.appendChild(container);

        };

    window.addEventListener(
        "pagehide",
        cancelRecording
    );

    console.log("Voice Interface Ready");

})();