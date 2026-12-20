(() => {

    const adminDialog =
        document.createElement("dialog");

    adminDialog.className = "admin-dialog";

    document.body.appendChild(adminDialog);

    // Create Button

    function button(text, action, type = "") {

        const btn = document.createElement("button");

        btn.type = "button";

        btn.className = "admin-action " + type;

        btn.textContent = text;

        btn.addEventListener("click", action);

        adminDialog.appendChild(btn);

        return btn;

    }

    // Close Button

    function addCloseButton() {

        const close = document.createElement("button");

        close.className = "admin-close";

        close.textContent = "إغلاق";

        close.onclick = () => adminDialog.close();

        adminDialog.appendChild(close);

    }

    // Open Dialog

    function openDialog(title) {

        adminDialog.replaceChildren();

        const heading = document.createElement("h2");

        heading.textContent = title;

        adminDialog.appendChild(heading);

        if (!adminDialog.open) {

            adminDialog.showModal();

        }

    }

    // Execute Action

    async function executeAction(
        groupId,
        userId,
        action,
        extra = {}
    ) {

        const buttons =
            adminDialog.querySelectorAll("button");

        buttons.forEach(btn => btn.disabled = true);

        try {

            const result = await request(
                "/group-admin-action",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({

                        groupId,
                        userId,
                        action,
                        ...extra

                    })

                }
            );

            adminDialog.close();

            alert(result.message);

            if (window.refreshGroupInfo) {

                await window.refreshGroupInfo(groupId);

            }

        } catch (error) {

            alert(error.message);

        } finally {

            buttons.forEach(btn => btn.disabled = false);

        }

    }

    // Change Role

    function showRoleOptions(groupId, target, roles) {

        openDialog("👑 تغيير رتبة العضو");

        const name = document.createElement("p");

        name.textContent = target.fullname;

        adminDialog.appendChild(name);

        const select = document.createElement("select");

        roles.forEach(role => {

            const option = document.createElement("option");

            option.value = role.key;

            option.textContent =
                role.icon + " " + role.name;

            option.selected = role.key === target.role;

            select.appendChild(option);

        });

        adminDialog.appendChild(select);

        button("حفظ الرتبة", () => {

            executeAction(
                groupId,
                target.id,
                "role",
                { role: select.value }
            );

        }, "gold");

        addCloseButton();

    }

    // Manage Member

    window.manageGroupMember = async function (
        groupId,
        userId, node
    ) {

        try {

            const data = await request(
                "/group-admin/" + groupId + "/" + userId
            );

            if (!data.canManage && !data.canModerate && !data.canModerateAll) {

                alert("ليس لديك صلاحية التحكم بهذا العضو");

                return;

            }

            const target = data.target;

            openDialog(target.fullname);

            const username = document.createElement("p");

            username.textContent = "@" + target.username;

            adminDialog.appendChild(username);

            // Roles

            if (window.canOpenManagement()) {
                button("👑 تغيير الرتبة العامة أو رتبة المجموعة", () => {
                    adminDialog.close();
                    window.openMemberRoles(groupId,userId,node);
                }, "gold");
            } else if (data.canChangeRole) {

                button("👑 تغيير الرتبة", () => {

                    showRoleOptions(
                        groupId,
                        target,
                        data.availableRoles
                    );

                }, "gold");

            }

            if(data.canModerate || data.canModerateAll) {
                const scope=document.createElement("select");
                scope.setAttribute("aria-label","نطاق إجراء الإشراف");
                if(data.canModerate) scope.add(new Option("هذه المجموعة فقط","one"));
                if(!data.canModerate) scope.add(new Option("هذه المجموعة محمية، اختر النطاق",""));
                if(data.canModerateAll) scope.add(new Option("كل مجموعات العضو المسموح بها","all"));
                const section=document.createElement("div");
                section.className="moderation-controls";
                section.innerHTML='<strong>نطاق التنبيه والكتم والطرد</strong>';
                section.append(scope);
                const note=document.createElement("p");
                note.textContent="يُستثنى ما يملكه العضو من مجموعات وأي رتبة مساوية أو أعلى.";
                section.append(note);
                adminDialog.append(section);
                const reason=document.createElement("textarea");
                reason.placeholder="سبب الإجراء (مطلوب للتنبيه)";
                reason.maxLength=300;
                reason.rows=2;
                section.append(reason);
                async function run(action,title,minutes) {
                    if(!scope.value) return alert("اختر نطاق الإجراء أولاً");
                    const payload={groupId,userId,scope:scope.value,action,minutes,reason:reason.value.trim()};
                    if(action==="warn" && !payload.reason) {
                        reason.focus();return alert("اكتب نص التنبيه أولاً");
                    }
                    const controls=adminDialog.querySelectorAll("button,select,textarea");
                    controls.forEach(el=>el.disabled=true);
                    const post=extra=>request("/moderation/action",{method:"POST",
                        headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,...extra})});
                    try {
                        const preview=await post({preview:true});
                        if(!adminDialog.open || !scope.isConnected) return;
                        const where=payload.scope==="all"?"كل المجموعات المسموح بها، حتى التي لا تنتمي إليها":"هذه المجموعة فقط";
                        if(!confirm([title+" — @"+preview.username,where,"عدد المجموعات: "+preview.count,
                            payload.reason,action==="kick"?"الطرد يزيل العضوية والرتبة المحلية ولا يمنع العودة.":"",
                            "هل تؤكد التنفيذ؟"].filter(Boolean).join("\n"))) return;
                        const result=await post({token:preview.token});
                        adminDialog.close();
                        alert(result.message);
                        if(document.querySelector(".group-dialog[open]")) await window.refreshGroupInfo?.(groupId);
                    } catch(error) {alert(error.message);}
                    finally { controls.forEach(el=>el.disabled=false); }
                }
                button("⚠️ إرسال تنبيه",()=>run("warn","تنبيه"),"gold");
                const duration=document.createElement("select");
                duration.setAttribute("aria-label","مدة الكتم");
                for(const [time,text] of [[5,"5 دقائق"],[60,"ساعة"],[1440,"24 ساعة"],[0,"حتى فك الكتم"]])
                    duration.add(new Option(text,String(time)));
                adminDialog.append(duration);
                button("🔇 كتم",()=>run("mute","كتم لمدة "+duration.selectedOptions[0].text,Number(duration.value)));
                button("🔊 فك الكتم",()=>run("unmute","فك الكتم"),"success");
                button("🚪 طرد",()=>run("kick","طرد"),"danger");
            }
            // Ban

            if(data.canManage) button("🚫 حظر من هذه المجموعة فقط", () => {

                const reason = prompt(
                    "أدخل سبب الحظر"
                );

                if (reason === null) return;

                if (confirm("هل تريد تأكيد الحظر؟")) {

                    executeAction(

                        groupId,
                        userId,
                        "ban",

                        { reason }

                    );

                }

            }, "danger");

            addCloseButton();

        } catch (error) {

            alert(error.message);

        }

    };

    // Banned Users

    window.showBannedMembers = async function (groupId) {

        try {

            const users = await request(
                "/group-bans/" + groupId
            );

            openDialog("🚫 الأعضاء المحظورون");

            if (users.length === 0) {

                const empty = document.createElement("p");

                empty.textContent =
                    "لا يوجد أعضاء محظورون";

                adminDialog.appendChild(empty);

            }

            users.forEach(user => {

                button(

                    "فك الحظر عن " + user.fullname,

                    () => {

                        if (confirm("هل تريد فك الحظر؟")) {

                            executeAction(
                                groupId,
                                user.id,
                                "unban"
                            );

                        }

                    },

                    "success"

                );

            });

            addCloseButton();

        } catch (error) {

            alert(error.message);

        }

    };

    // Add Management Button

    window.addManagementButton = async function (
        row,
        groupId,
        userId
    ) {

        try {

            const data = await request(
                "/group-admin/" + groupId + "/" + userId
            );

            if (!data.canManage && !data.canModerate && !data.canModerateAll) return;

            const manage = document.createElement("button");

            manage.className = "manage-member";

            manage.type = "button";

            manage.textContent = "إدارة";

            manage.onclick = () => {

                window.manageGroupMember(groupId, userId,row);

            };

            row.appendChild(manage);

        } catch (error) {

            console.error(error);

        }

    };

    let fetching=false,again=false;
    async function inbox() {
        if(!currentUser?.id || document.hidden) return;
        if(fetching) {again=true;return;}
        fetching=true;
        try {
            const rows=await request("/moderation/inbox",{cache:"no-store"});
            if(!rows.length || document.hidden) return;
            const row=rows[0];
            const notice=document.createElement("dialog");
            notice.className="admin-dialog";
            notice.dir="rtl";
            notice.innerHTML='<h2>إشعار من الإدارة</h2><p></p><small></small><button type="button" class="admin-action success">قرأت الإشعار</button>';
            notice.querySelector("p").textContent=row.content;
            notice.querySelector("small").textContent=new Date(row.created_at).toLocaleString("ar");
            document.body.append(notice);
            const ok=notice.querySelector("button");
            await new Promise(resolve=>{
                notice.onclose=()=>{notice.remove();resolve();};
                ok.onclick=async()=>{
                    ok.disabled=true;
                    try{
                        await request("/moderation/ack",{method:"POST",headers:{"Content-Type":"application/json"},
                            body:JSON.stringify({id:row.id})});
                        if(rows.length>1) again=true;
                        notice.close();
                    }catch(e){ok.disabled=false;alert(e.message);}
                };
                notice.showModal();
            });
        } catch(e){ console.warn("Moderation inbox",e.message); }
        finally {fetching=false;if(again){again=false;setTimeout(inbox,200);}}
    }
    socket.on("moderation-notice",()=>setTimeout(inbox,300));
    socket.on("connect",inbox);
    window.addEventListener("account-loaded",inbox);
    document.addEventListener("visibilitychange",inbox);
    inbox();


})();