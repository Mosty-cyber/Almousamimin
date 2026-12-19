(function () {

    let audioContext = null;
    let initialized = false;
    let lastPrivateId = 0;
    let checking = false;
    let pendingCheck = false;
    let lastSoundTime = 0;

    const groupIds = new Map();

    // Sound preferences

    function getSoundKey() {
        return "designers_sound_" + currentUser.id;
    }

    function soundEnabled() {
        return localStorage.getItem(getSoundKey()) !== "off";
    }

    // Activate audio after user interaction

    async function activateAudio() {

        try {

            if (!audioContext) {

                const AudioClass =
                    window.AudioContext ||
                    window.webkitAudioContext;

                if (!AudioClass) return;

                audioContext = new AudioClass();
            }

            if (audioContext.state === "suspended") {
                await audioContext.resume();
            }

        } catch (error) {
            console.error("Audio activation error:", error);
        }
    }

    document.addEventListener("pointerdown", activateAudio);
    document.addEventListener("keydown", activateAudio);

    // Create notification tone

    function createTone(frequency, start, duration) {

        const oscillator =
            audioContext.createOscillator();

        const gain =
            audioContext.createGain();

        oscillator.type = "sine";

        oscillator.frequency.setValueAtTime(
            frequency,
            start
        );

        gain.gain.setValueAtTime(
            0.0001,
            start
        );

        gain.gain.exponentialRampToValueAtTime(
            0.12,
            start + 0.025
        );

        gain.gain.exponentialRampToValueAtTime(
            0.0001,
            start + duration
        );

        oscillator.connect(gain);

        gain.connect(audioContext.destination);

        oscillator.start(start);
        oscillator.stop(start + duration);

        oscillator.onended = () => {
            oscillator.disconnect();
            gain.disconnect();
        };
    }

    // Designers notification sound

    function playNotificationSound() {

        if (!soundEnabled()) return;

        if (!audioContext) return;

        if (audioContext.state !== "running") return;

        const now = Date.now();

        if (now - lastSoundTime < 700) return;

        lastSoundTime = now;

        const time = audioContext.currentTime;

        createTone(740, time, 0.24);
        createTone(988, time + 0.13, 0.32);
    }

    // Create settings button

    function createSoundButton() {

        if (
            document.getElementById("notificationSoundBtn")
        ) {
            return;
        }

        const closeButton =
            document.getElementById("closeMenu");

        if (!closeButton) return;

        const button = document.createElement("button");

        button.id = "notificationSoundBtn";
        button.type = "button";

        const label = document.createElement("span");

        label.className = "notification-sound-label";

        const toggle = document.createElement("span");

        toggle.className = "notification-switch";

        button.append(label, toggle);

        closeButton.parentNode.insertBefore(
            button,
            closeButton
        );

        function updateButton() {

            const enabled = soundEnabled();

            label.textContent = enabled
                ? "🔔 صوت الإشعارات"
                : "🔕 صوت الإشعارات";

            toggle.classList.toggle(
                "enabled",
                enabled
            );

            button.setAttribute(
                "aria-pressed",
                String(enabled)
            );
        }

        button.addEventListener("click", async () => {

            const enabled = !soundEnabled();

            localStorage.setItem(
                getSoundKey(),
                enabled ? "on" : "off"
            );

            updateButton();

            if (enabled) {

                await activateAudio();

                playNotificationSound();
            }
        });

        updateButton();
    }

    // Check for new messages

    

// MUTE ENGINE V2

const privateNotificationIds = new Map();

async function checkNotifications() {

    if (checking) {

        pendingCheck = true;
        return;
    }

    checking = true;

    try {

        const data = await request(
            "/notification-status"
        );

        if (
            !Array.isArray(data.privateMessages) ||
            !Array.isArray(data.groups)
        ) {
            throw new Error(
                "Invalid notification response"
            );
        }

        let hasNewMessage = false;

        // Private conversations

        for (const item of data.privateMessages) {

            const senderId = Number(item.senderId);
            const messageId = Number(item.lastId);

            const oldId =
                privateNotificationIds.get(senderId) || 0;

            const muted = Number(item.muted) === 1;

            if (
                initialized &&
                messageId > oldId &&
                !muted
            ) {
                hasNewMessage = true;
            }

            privateNotificationIds.set(
                senderId,
                Math.max(oldId, messageId)
            );
        }

        // Group conversations

        for (const group of data.groups) {

            const groupId = Number(group.group_id);
            const messageId = Number(group.lastId);

            const oldId = groupIds.get(groupId) || 0;

            const muted = Number(group.muted) === 1;

            if (
                initialized &&
                messageId > oldId &&
                !muted
            ) {
                hasNewMessage = true;
            }

            groupIds.set(
                groupId,
                Math.max(oldId, messageId)
            );
        }

        // Notify only for unmuted conversations

        if (initialized && hasNewMessage) {

            window.dispatchEvent(
                new Event("designers-new-message")
            );

            playNotificationSound();
        }

        initialized = true;

    } catch (error) {

        console.error(
            "Notification Engine Error:",
            error
        );

    } finally {

        checking = false;

        if (pendingCheck) {

            pendingCheck = false;

            setTimeout(checkNotifications, 150);
        }
    }
}

socket.on(
    "notification-mutes-updated",
    checkNotifications
);

console.log("Mute Notification Engine V2 Ready");

function startNotifications() {

        createSoundButton();

        checkNotifications();

        // Private messages

        socket.on(
            "messages-updated",
            checkNotifications
        );

        // Group messages

        socket.on(
            "group-message-updated",
            checkNotifications
        );

        // Reconnection

        socket.on("connect", () => {
            checkNotifications();
        });

        // Backup check

        setInterval(checkNotifications, 15000);

        console.log("==============================");
        console.log("NOTIFICATION INTERFACE READY");
        console.log("Sound System: Ready");
        console.log("Private Messages: Ready");
        console.log("Group Messages: Ready");
        console.log("==============================");
    }

    // Wait for account information

    const accountCheck = setInterval(() => {

        if (
            typeof currentUser !== "undefined" &&
            currentUser &&
            currentUser.id &&
            typeof socket !== "undefined" &&
            typeof request === "function"
        ) {

            clearInterval(accountCheck);

            startNotifications();
        }

    }, 300);

})();