(() => {
    window.canOpenManagement = () => Boolean(currentUser &&
        (currentUser.role === "owner" ||
        (currentUser.id === 1 && currentUser.role === "creator")));

    const theme = document.createElement("button");
    theme.type = "button";
    const key = "designers.bubbles";
    function applyTheme(enabled) {
        document.body.classList.toggle("soft-chat", enabled);
        theme.textContent = enabled ? "💬 استخدام شكل الرسائل القديم" : "💬 استخدام الفقاعات الجديدة";
    }
    applyTheme(true);
    try { applyTheme(localStorage.getItem(key) !== "classic"); } catch {}
    theme.onclick = () => {
        const enabled = !document.body.classList.contains("soft-chat");
        applyTheme(enabled);
        try { localStorage.setItem(key, enabled ? "soft" : "classic"); } catch {}
    };
    document.getElementById("closeMenu").before(theme);

    window.bindQuickRole = (node, groupId, id) => {
        if (!currentUser || !["creator","owner","superadmin","admin","moderator"].includes(currentUser.role)
            || id === currentUser.id || id === 1) return;
        node.classList.add("role-link");
        node.tabIndex = 0;
        node.setAttribute("role", "button");
        node.setAttribute("aria-haspopup", "dialog");
        node.title = "إدارة العضو";
        node.onclick = e => {
            e.stopPropagation();
            window.manageGroupMember(groupId,id,node);
        };
        node.onkeydown = e => {
            if (["Enter", " "].includes(e.key)) {
                e.preventDefault();
                node.click();
            }
        };
    };

    window.openMemberRoles = async function(groupId, id, node) {
        const dialog = document.createElement("dialog");
        dialog.className = "quick-roles";
        dialog.dir = "rtl";
        dialog.setAttribute("aria-labelledby", "role-title");
        dialog.innerHTML = `
          <h2 id="role-title">تغيير الرتبة</h2>
          <p class="who"></p>
          <label hidden>نطاق التغيير<select></select></label>
          <label hidden>الرتبة الجديدة<select></select></label>
          <p role="status">جارٍ التحقق من الصلاحيات…</p>
          <button type="button" disabled>حفظ التغيير</button>
          <button type="button">إغلاق</button>`;
        const [scope, rank] = dialog.querySelectorAll("select");
        const [save, close] = dialog.querySelectorAll("button");
        const status = dialog.querySelector("[role=status]");
        let busy = false;
        close.onclick = () => dialog.close();
        dialog.oncancel = e => { if (busy) e.preventDefault(); };
        dialog.onclose = () => dialog.remove();
        document.body.append(dialog);
        dialog.showModal();
        try {
            const [site, group] = await Promise.all([
                request("/creator/user-actions/" + id),
                request("/group-admin/" + groupId + "/" + id).catch(() => null)
            ]);
            if (!dialog.open) return;
            dialog.querySelector(".who").textContent = site.user.fullname + " · @" + site.user.username;
            const scopes = [];
            if (group?.canChangeRole && !site.user.protectedAccount)
                scopes.push({name:"هذه المجموعة فقط", roles:group.availableRoles,
                    current:group.target.role, url:"/group-admin-action",
                    body:role => ({groupId, userId:id, action:"role", role})});
            if (!site.user.protectedAccount && site.availableRoles.length)
                scopes.push({name:"التطبيق بالكامل", roles:site.availableRoles,
                    current:site.user.role, url:"/creator/change-role",
                    body:newRole => ({targetId:id, newRole})});
            if (!scopes.length) {
                status.textContent = "هذا الحساب محمي أو لا توجد رتب متاحة.";
                return;
            }
            scopes.forEach((s,i) => scope.add(new Option(s.name, String(i))));
            scope.parentElement.hidden = rank.parentElement.hidden = false;
            scope.onchange = () => {
                const s = scopes[scope.selectedIndex];
                rank.replaceChildren(new Option("اختر رتبة", ""));
                for (const r of s.roles) {
                    const option = new Option(r.icon + " " + r.name, r.key);
                    option.selected = r.key === s.current;
                    rank.add(option);
                }
                rank.value = s.roles.some(r => r.key === s.current) ? s.current : "";
                status.textContent = s.name === "التطبيق بالكامل"
                    ? "هذه الرتبة تغيّر صلاحيات الحساب في التطبيق كله."
                    : "ستبقى رتبة الحساب العامة كما هي.";
                rank.onchange();
            };
            rank.onchange = () => {
                save.disabled = !rank.value || rank.value === scopes[scope.selectedIndex].current;
            };
            scope.onchange();
            save.onclick = async () => {
                const s = scopes[scope.selectedIndex];
                if (busy || save.disabled || !confirm("تغيير رتبة @" + site.user.username +
                    " إلى " + rank.selectedOptions[0].text + " في " + s.name + "؟")) return;
                busy = save.disabled = close.disabled = scope.disabled = rank.disabled = true;
                try {
                    await request(s.url, {method:"POST", headers:{"Content-Type":"application/json"},
                        body:JSON.stringify(s.body(rank.value))});
                    status.textContent = "تم حفظ الرتبة ✓";
                    save.hidden = true;
                    if (node?.closest("dialog[open]")) window.refreshGroupInfo(groupId);
                } catch (error) {
                    status.textContent = error.message;
                    scope.disabled = rank.disabled = save.disabled = false;
                } finally { busy = close.disabled = false; }
            };
        } catch (error) { status.textContent = error.message; }
    }
})();
