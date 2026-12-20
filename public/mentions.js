window.setupMentions = function(input, form) {
    const list = document.createElement("div");
    list.id = "mention-list";
    list.setAttribute("role","listbox");
    list.setAttribute("aria-label","أعضاء المجموعة");
    list.hidden = true;
    form.prepend(list);
    input.setAttribute("role","combobox");
    input.setAttribute("aria-autocomplete","list");
    input.setAttribute("aria-controls",list.id);
    input.setAttribute("autocapitalize","off");
    let generation = 0, roster, loaded = 0, index = -1;
    function close() {
        generation++;
        list.hidden = true;
        list.replaceChildren();
        index = -1;
        input.setAttribute("aria-expanded","false");
        input.removeAttribute("aria-activedescendant");
    }
    function reset() { close(); roster = null; }
    reset();
    function token() {
        const end = input.selectionStart;
        if (end !== input.selectionEnd) return;
        const m = input.value.slice(0,end).match(/(?:^|[^\p{L}\p{N}\p{M}_@])@([\p{L}\p{N}_]{0,30})$/u);
        if (!m) return;
        const rest = input.value.slice(end).match(/^[\p{L}\p{N}_]*/u)[0];
        return {start:end-m[1].length-1,end:end+rest.length,query:m[1].toLowerCase()};
    }
    function choose(member) {
        const t = token();
        if (!t) return close();
        const insert = "@" + member.username + (/^\s/.test(input.value.slice(t.end)) ? "" : " ");
        if (input.value.length + insert.length - (t.end-t.start) > input.maxLength) {
            list.textContent = "لا توجد مساحة كافية للاسم في الرسالة";
            return;
        }
        input.focus({preventScroll:true});
        input.setRangeText(insert,t.start,t.end,"end");
        input.dispatchEvent(new Event("input",{bubbles:true}));
        close();
    }
    async function update() {
        close();
        const t = token(), id = window.getActiveGroupId(), version = generation;
        if (!t || !id || !currentUser || document.activeElement !== input) return;
        if (!roster || Date.now()-loaded > 30000) {
            loaded = Date.now();
            roster = request("/groups/"+id,{cache:"no-store"}).then(data=>data.members);
        }
        let members;
        try { members = await roster; }
        catch { if (version===generation) roster=null; return; }
        if (generation!==version || id!==window.getActiveGroupId()) return;
        const matches = members.filter(m=>m.id!==currentUser.id &&
            (m.username.toLowerCase().includes(t.query) || m.fullname.toLowerCase().includes(t.query)))
            .sort((a,b)=>Number(b.username.toLowerCase().startsWith(t.query))-Number(a.username.toLowerCase().startsWith(t.query)));
        if (!matches.length) return;
        for (const member of matches.slice(0,30)) {
            const option = document.createElement("button");
            option.type="button";
            option.tabIndex=-1;
            option.id="mention-"+member.id;
            option.setAttribute("role","option");
            const name=document.createElement("bdi"), handle=document.createElement("bdi");
            name.textContent=member.fullname;
            handle.dir="ltr";
            handle.textContent="@"+member.username;
            option.append(name,handle);
            option.onpointerdown=e=>e.preventDefault();
            option.onclick=()=>choose(member);
            list.append(option);
        }
        input.setAttribute("aria-expanded","true");
        list.hidden=false;
        list.scrollTop=0;
    }
    input.addEventListener("input",e=>{ if(!e.isComposing) update(); });
    input.addEventListener("compositionend",update);
    input.addEventListener("click",update);
    input.addEventListener("blur",close);
    input.addEventListener("keydown",e=>{
        if (list.hidden || e.isComposing) return;
        const items=list.children;
        if (e.key==="Escape") { e.preventDefault(); close(); }
        else if (["ArrowDown","ArrowUp"].includes(e.key) && items.length) {
            e.preventDefault();
            if(items[index]) items[index].setAttribute("aria-selected","false");
            index = e.key==="ArrowDown" ? (index+1)%items.length : (index<=0?items.length:index)-1;
            const item=items[index];
            item.setAttribute("aria-selected","true");
            input.setAttribute("aria-activedescendant",item.id);
            list.scrollTop=Math.max(0,item.offsetTop-list.clientHeight/2);
        } else if (e.key==="Enter" && items[index]) {
            e.preventDefault();items[index].click();
        } else if (["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) close();
    });
    socket.on("groups-updated",reset);
    const notice=document.createElement("div");
    notice.className="mention-notice";
    notice.hidden=true;
    notice.setAttribute("role","status");
    document.body.append(notice);
    let timer;
    socket.on("group-mentioned",data=>{
        if (document.hidden) return;
        notice.textContent=data.sender+" أشار إليك في "+data.groupName;
        notice.hidden=false;
        clearTimeout(timer);
        timer=setTimeout(()=>notice.hidden=true,4500);
    });
    function highlight(text,message) {
        if (!message.mentions?.length || message.is_deleted) return;
        const names = new Set(message.mentions);
        const value=text.textContent;
        const fragment=document.createDocumentFragment();
        let cursor=0;
        for(const m of value.matchAll(/(?:^|[^\p{L}\p{M}\p{N}_@])@([\p{L}\p{N}_]{3,30})(?![\p{L}\p{M}\p{N}_@])/gu)) {
            const handle=m[1].toLowerCase();
            if(!names.has(handle)) continue;
            const end=m.index+m[0].length;
            fragment.append(value.slice(cursor,end-m[1].length-1));
            const tag=document.createElement("bdi");
            tag.dir="ltr";
            tag.className=handle===currentUser.username.toLowerCase()?"mention mine":"mention";
            tag.textContent="@"+m[1];
            fragment.append(tag);
            cursor=end;
        }
        fragment.append(value.slice(cursor));
        text.replaceChildren(fragment);
    }
    return {reset,close,highlight};
};
