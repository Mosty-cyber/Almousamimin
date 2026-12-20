"use strict";
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
    let kind;
    try {kind=event.data.json().kind;} catch {}
    const body=kind==="test"?"تم تفعيل إشعارات الهاتف بنجاح":kind==="group"?
        "لديك رسالة جديدة في مجموعة":"لديك رسالة خاصة جديدة";
    event.waitUntil(self.registration.showNotification("المصمّمين",{
        body,icon:"/images/icon-192.png",lang:"ar",dir:"rtl",tag:"designers-"+kind
    }));
});
self.addEventListener("notificationclick",event=>{
    event.notification.close();
    event.waitUntil((async()=>{
        const pages=await self.clients.matchAll({type:"window",includeUncontrolled:true});
        const chat=pages.find(p=>new URL(p.url).pathname==="/chat.html");
        if(chat) return chat.focus();
        return self.clients.openWindow("/chat.html");
    })());
});
