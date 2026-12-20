(() => {
    const drafts = new Map();
    const active = type => type === "group" ? window.getActiveGroupId?.() : selectedUser?.id;
    function clear(type) {
        drafts.get(type)?.bar.remove();
        drafts.delete(type);
    }
    function excerpt(value) {
        const text = String(value || "").trim().replace(/\s+/g," ") || "مرفق";
        const chars = Array.from(text);
        return chars.length > 110 ? chars.slice(0,110).join("")+"…" : text;
    }
    function begin(type, id, original) {
        if (active(type) !== id || original.is_deleted) return;
        clear(type);
        const form = document.getElementById(type==="group"?"groupMessageForm":"messageForm");
        const field = document.getElementById(type==="group"?"groupMessageInput":"messageInput");
        const bar = document.createElement("div");
        bar.className = "reply-preview";
        bar.innerHTML = '<div class="reply-preview-info"><strong></strong><p dir="auto"></p></div><button class="reply-cancel" type="button" aria-label="إلغاء الرد">×</button>';
        bar.querySelector("strong").textContent = "↩ رد على " + original.fullname;
        bar.querySelector("p").textContent = excerpt(original.message);
        bar.querySelector("button").onclick = () => {clear(type);field.focus({preventScroll:true});};
        const list = form.parentElement.querySelector(".messages");
        const bottom = list.scrollHeight-list.clientHeight-list.scrollTop<90;
        form.before(bar);
        drafts.set(type,{id,originalId:original.id,bar});
        field.focus({preventScroll:true});
        if (bottom) list.scrollTop=list.scrollHeight;
    }
    function render(bubble,message,quote,type,id) {
        bubble.dataset.chatMessage=message.id;
        if (message.is_deleted) return;
        if (quote) {
            const card=document.createElement("button");
            card.type="button";
            card.className="quoted-message";
            card.innerHTML='<strong></strong><p dir="auto"></p>';
            card.querySelector("strong").textContent=quote.deleted?"رسالة محذوفة":"↩ "+quote.fullname;
            card.querySelector("p").textContent=quote.deleted?"حُذفت الرسالة الأصلية":excerpt(quote.originalText);
            card.disabled=Boolean(quote.deleted);
            card.onclick=e=>{
                e.stopPropagation();
                const box=bubble.parentElement;
                const source=box.querySelector('[data-chat-message="'+Number(quote.originalId)+'"]');
                if(!source) return alert("الرسالة الأصلية أقدم من الرسائل المحمّلة حالياً.");
                box.scrollTop+=source.getBoundingClientRect().top-box.getBoundingClientRect().top-
                    Math.max(0,(box.clientHeight-source.offsetHeight)/2);
                source.classList.add("reply-target");
                setTimeout(()=>source.classList.remove("reply-target"),1400);
            };
            bubble.querySelector(".message-author")?.after(card);
        }
        bubble.addEventListener("click",event=>{
            if(event.target.closest("button,a,input,audio,video,img,[role=button],.message-author,.message-reactions,.forward-label") ||
               window.getSelection()?.toString()) return;
            bubble.querySelector(".message-options-btn")?.click();
        });
    }
    async function load(type,id) {
        try {
            const rows=await request("/reply-list/"+type+"/"+id,{cache:"no-store"});
            return new Map(rows.map(row=>[row.messageId,row]));
        } catch (error) {
            console.error("Reply previews unavailable",error);
            return new Map();
        }
    }
    function get(type,id) {
        const draft=drafts.get(type);
        return draft?.id===id ? draft : null;
    }
    function sent(type,draft) {
        if (draft && drafts.get(type)===draft) clear(type);
    }
    window.chatReplies={begin,clear,render,load,get,sent};
})();
