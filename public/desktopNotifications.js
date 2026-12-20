(() => {
    const button=document.createElement("button");
    button.id="desktopNotificationBtn";
    button.type="button";
    button.innerHTML='<span class="desktop-notification-label"></span><span class="desktop-notification-switch"></span>';
    const label=button.firstChild;
    const toggle=button.lastChild;
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
    const installed=matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    const supported=isSecureContext && "Notification" in window &&
        "serviceWorker" in navigator && "PushManager" in window;
    let registration, key, enabled=false, busy=false, started=false, syncTime=0;
    function draw(){
        label.textContent=enabled?"🔔 إشعارات الهاتف":"🔕 إشعارات الهاتف";
        toggle.classList.toggle("enabled",enabled);
        button.setAttribute("aria-pressed",String(enabled));
        button.disabled=busy;
    }
    function visibility(){
        if(socket.connected) socket.emit("push-visibility",!document.hidden && document.hasFocus());
    }
    socket.on("connect",visibility);
    for(const name of ["focus","blur","pageshow"]) window.addEventListener(name,visibility);
    document.addEventListener("visibilitychange",visibility);
    async function device(action,subscription){
        const response=await fetch("/push/device",{method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({action,subscription})});
        const data=await response.json().catch(()=>({}));
        if(!response.ok) throw Error(data.message || "تعذّر تسجيل الجهاز. أعد فتح التطبيق.");
        return data.enabled;
    }
    async function prepare(){
        const response=await fetch("/push/key",{cache:"no-store"});
        if(!response.ok) throw Error("خدمة إشعارات الهاتف غير متاحة على الخادم حالياً.");
        const data=await response.json();
        key=Uint8Array.from(atob(data.key.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
        await navigator.serviceWorker.register("/push-worker.js",{scope:"/"});
        registration=await navigator.serviceWorker.ready;
    }
    async function sync(){
        if(!supported || busy || (ios && !installed)) return;
        busy=true; draw();
        try {
            if(!registration) await prepare();
            const sub=await registration.pushManager.getSubscription();
            enabled=!!sub && Notification.permission==="granted" && await device("sync",sub);
            syncTime=Date.now();
        } catch { enabled=false; }
        finally {busy=false;draw();}
    }
    button.onclick=async()=>{
        if(ios && !installed) return alert("افتح الموقع في Safari ثم مشاركة ← إضافة إلى الشاشة الرئيسية. افتح التطبيق من الأيقونة وفعّل الإشعارات.");
        if(!supported) return alert("إشعارات الهاتف غير مدعومة هنا. على الآيفون استخدم iOS 16.4 أو أحدث وافتح التطبيق من الشاشة الرئيسية.");
        if(busy) return;
        busy=true;draw();
        try {
            if(!registration) {await prepare();alert("الخدمة جاهزة. اضغط مجدداً لتفعيل الإشعارات.");return;}
            const manager=registration.pushManager;
            if(enabled){
                const sub=await manager.getSubscription();
                if(sub) {await device("disable",sub);enabled=false;await sub.unsubscribe();}
                enabled=false;
                return;
            }
            const permission=await Notification.requestPermission();
            if(permission!=="granted") return alert("اسمح بالإشعارات للتطبيق من إعدادات الجهاز.");
            let sub=await manager.getSubscription();
            if(sub && sub.options.applicationServerKey &&
                String(new Uint8Array(sub.options.applicationServerKey))!==String(key)){
                await sub.unsubscribe();sub=null;
            }
            sub ||= await manager.subscribe({userVisibleOnly:true,applicationServerKey:key});
            enabled=await device("enable",sub);
            syncTime=Date.now();
        } catch(error){alert(error.message || "تعذر تفعيل إشعارات الهاتف.");}
        finally {busy=false;draw();}
    };
    function start(){
        if(started || !currentUser?.id) return;
        started=true;
        document.getElementById("closeMenu").before(button);
        draw();visibility();sync();
    }
    window.addEventListener("account-loaded",start);
    start();
    document.addEventListener("visibilitychange",()=>{
        if(started && !document.hidden && Date.now()-syncTime>60000) sync();
    });
    setInterval(()=>{if(started && !document.hidden) sync();}, 30*60*1000);
})();
