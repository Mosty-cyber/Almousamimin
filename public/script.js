const socket = io();

socket.on("connect", () => {
    console.log("Connected successfully");
});

// Elements

const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

const message = document.getElementById("message");

// Show Login

loginTab.addEventListener("click", () => {

    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");

    loginTab.classList.add("active");
    registerTab.classList.remove("active");

    message.textContent = "";

});

// Show Register

registerTab.addEventListener("click", () => {

    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");

    registerTab.classList.add("active");
    loginTab.classList.remove("active");

    message.textContent = "";

});

// Password Visibility

function togglePassword(id, button) {

    const password = document.getElementById(id);

    if (password.type === "password") {

        password.type = "text";
        button.textContent = "إخفاء";

    } else {

        password.type = "password";
        button.textContent = "إظهار";

    }

}

// Display Messages

function showMessage(text, success) {

    message.textContent = text;

    if (success) {
        message.style.color = "#22c55e";
    } else {
        message.style.color = "#ef4444";
    }

}

// Register

registerForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const fullname =
        document.getElementById("fullName").value;

    const username =
        document.getElementById("registerUsername").value;

    const email =
        document.getElementById("email").value;

    const password =
        document.getElementById("registerPassword").value;

    const confirmPassword =
        document.getElementById("confirmPassword").value;

    if (password !== confirmPassword) {

        showMessage("كلمتا المرور غير متطابقتين", false);

        return;
    }

    try {

        const response = await fetch("/register", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                fullname,
                username,
                email,
                password
            })

        });

        const data = await response.json();

        if (response.ok) {

            registerForm.reset();

            loginTab.click();

            document.getElementById("loginUsername").value =
                username;

        }

        showMessage(data.message, response.ok);

    } catch (error) {

        showMessage("تعذر الاتصال بالسيرفر", false);

    }

});

// Login

loginForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const username =
        document.getElementById("loginUsername").value;

    const password =
        document.getElementById("loginPassword").value;

    try {

        const response = await fetch("/login", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                username,
                password
            })

        });

        const data = await response.json();

        if (response.ok) {

            loginForm.reset();

            showWelcome(data.user);

        } else {

            showMessage(data.message, false);

        }

    } catch (error) {

        showMessage("تعذر الاتصال بالسيرفر", false);

    }

});

// Welcome Page

function showWelcome(user) {

    window.location.replace("/chat.html");

}

// Check Session

async function checkSession() {

    try {

        const response = await fetch("/me");

        const data = await response.json();

        if (data.user) {

            showWelcome(data.user);

        }

    } catch (error) {

        showMessage("تعذر الاتصال بالسيرفر", false);

    }

}

checkSession();