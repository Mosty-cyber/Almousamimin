(() => {
    "use strict";
    const app = document.querySelector(".app");
    if (!app) return;
    const root = document.documentElement;
    const mobile = matchMedia("(max-width: 768px)");
    const view = window.visualViewport;
    let frame, settle, finalCheck;
    const distance = box => box.scrollHeight - box.clientHeight - box.scrollTop;

    function layout() {
        frame = null;
        if (!mobile.matches) {
            root.classList.remove("chat-viewport", "keyboard-open");
            root.style.removeProperty("--mobile-height");
            root.style.removeProperty("--mobile-top");
            return;
        }
        if (view && Math.abs(view.scale - 1) > 0.01) return;
        const height = view?.height || innerHeight;
        if (height < 1) return;
        // iOS can pan the visual viewport independently of resizing it.
        const top = Math.max(0, view?.offsetTop || 0);
        const list = app.querySelector(".chat-window:not(.hidden) .messages");
        const follow = list && list.clientHeight && distance(list) < 90;
        root.classList.add("chat-viewport");
        root.classList.toggle("keyboard-open", innerHeight - height > 90);
        root.style.setProperty("--mobile-top", top + "px");
        root.style.setProperty("--mobile-height", height + "px");
        if (follow) list.scrollTop = list.scrollHeight;
    }
    function schedule() {
        if (frame == null) frame = requestAnimationFrame(layout);
    }
    function transition() {
        schedule();
        clearTimeout(settle);
        clearTimeout(finalCheck);
        settle = setTimeout(schedule, 280);
        finalCheck = setTimeout(schedule, 650);
    }
    view?.addEventListener("resize", schedule);
    view?.addEventListener("scroll", schedule, {passive:true});
    window.addEventListener("scroll", schedule, {passive:true});
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", transition);
    window.addEventListener("pageshow", transition);
    document.addEventListener("focusin", transition);
    document.addEventListener("focusout", transition);
    schedule();
})();
