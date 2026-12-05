// Makes the page cross-origin isolated on static hosts that cannot set
// headers (e.g. GitHub Pages): this service worker adds COOP/COEP to every
// same-origin response. Cross-origin isolation lets unkernel run the guest
// on several CPUs (SharedArrayBuffer). Without it the VM still works on one.
if (typeof window === "undefined") {
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
  self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;
    if (new URL(req.url).origin !== self.location.origin) return;
    e.respondWith(
      fetch(req).then((res) => {
        if (res.status === 0 || res.status === 206) return res; // keep range responses untouched
        const headers = new Headers(res.headers);
        headers.set("Cross-Origin-Opener-Policy", "same-origin");
        headers.set("Cross-Origin-Embedder-Policy", "require-corp");
        headers.set("Cross-Origin-Resource-Policy", "same-origin");
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      }),
    );
  });
} else if (!window.crossOriginIsolated && window.isSecureContext && "serviceWorker" in navigator) {
  const src = document.currentScript.src;
  navigator.serviceWorker.register(src).then((reg) => {
    const reload = () => {
      if (sessionStorage.getItem("coi-reloaded")) return; // once only: never loop
      sessionStorage.setItem("coi-reloaded", "1");
      location.reload();
    };
    if (reg.active && !navigator.serviceWorker.controller) reload();
    else reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", (ev) => ev.target.state === "activated" && reload()));
  }).catch((err) => console.warn("COOP/COEP service worker:", err));
}
