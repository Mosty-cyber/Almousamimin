window.groupAvatarUrl = group => "/group-avatar/" + encodeURIComponent(group.id) + "?v=" + encodeURIComponent(group.image || "");
window.renderGroupAvatar = (element, group) => {
    const fallback = Array.from(group.name || "؟")[0].toUpperCase();
    element.textContent = fallback;
    if (!group.image) return;
    const img = document.createElement("img"); img.alt = group.name;
    img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:50%;display:block";
    img.onerror = () => { if (img.parentNode === element) element.textContent = fallback; };
    element.replaceChildren(img); img.src = window.groupAvatarUrl(group);
};
