"use strict";
const CACHE_NAME = "cifracheck-shell-v26";
const APP_SHELL = [
 "./", "./app-icon.svg", "./studio-hero.webp", "./tuner-kirei.webp", "./apple-touch-icon.png", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png",
 "./data/resenha.json", "./data/songs.json", "./js/app.js", "./js/rhythm-patterns.js", "./js/audio.js", "./js/nylon.js", "./js/chords.js",
 "./js/data.js", "./js/legacy-core.js", "./js/repertoire-media.js", "./js/catalog.js", "./js/legacy-manager.js", "./js/legacy-navigation.js",
 "./js/legacy-weather.js", "./js/tuner.js", "./js/tuner-worklet.js", "./js/v5-tools.js",
 "./sounds/nylon/manifest.json", "./sounds/nylon/string-0.mp3", "./sounds/nylon/string-1.mp3", "./sounds/nylon/string-2.mp3", "./sounds/nylon/string-3.mp3", "./sounds/nylon/string-4.mp3", "./sounds/nylon/string-5.mp3",
 "./styles/theme.css", "./styles/tuner.css", "./styles/views.css", "./styles/v5.css", "./styles/v6-tokens.css", "./styles/v6-shell.css", "./styles/v6-studio.css", "./styles/v61-media.css", "./styles/v62-tuner.css", "./styles/v63-glass.css", "./styles/v63-tuner.css", "./styles/v64-catalog.css"
];
// Install UI atomically; audio, catalog and decorative art failures must not prevent PWA recovery.
const OPTIONAL = APP_SHELL.filter(path=>path.startsWith("./sounds/")||path.startsWith("./data/")||["./studio-hero.webp","./tuner-kirei.webp"].includes(path));
const CORE = APP_SHELL.filter(path=>!OPTIONAL.includes(path));
const deadline = (promise,ms) => Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error("timeout")),ms))]);
async function fetchAndCache(cache,path){
 const response=await deadline(fetch(new Request(path,{cache:"reload",redirect:"error"})),6000);
 if(!response.ok||response.redirected)throw Error("Resposta inválida para "+path+": "+response.status);
 await cache.put(path,response);
}
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE_NAME);
 await Promise.all(CORE.map(path=>fetchAndCache(cache,path)));
 // Retain previous cached data if a fresh request fails. Only app-cache entries are touched.
 await Promise.allSettled(OPTIONAL.map(async path=>{
   try{await fetchAndCache(cache,path)}catch(error){
     const previous=await caches.match(path);if(previous)await cache.put(path,previous);
   }
 }));
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 // Keep the immediately preceding version for suspended iOS clients.
 const names=await caches.keys();
 await Promise.all(names.filter(key=>key.startsWith("cifracheck-shell-")&&key!==CACHE_NAME&&key!=="cifracheck-shell-v16"&&key!=="cifracheck-shell-v17"&&key!=="cifracheck-shell-v18"&&key!=="cifracheck-shell-v19"&&key!=="cifracheck-shell-v20"&&key!=="cifracheck-shell-v21"&&key!=="cifracheck-shell-v22"&&key!=="cifracheck-shell-v23"&&key!=="cifracheck-shell-v24"&&key!=="cifracheck-shell-v25").map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
 const request=event.request;
 if(request.method!=="GET"||new URL(request.url).origin!==self.location.origin)return;
 const url=new URL(request.url);
 // Live metadata requests are not app-shell assets. The catalog module owns its offline fallback.
 if(url.pathname.startsWith("/api/catalog/"))return;
 if(request.mode==="navigate"){
   // Cloudflare redirects /index.html to /. Serving the followed response from
   // CacheStorage violates Safari's manual navigation redirect mode.
   event.respondWith((async()=>{
     const cache=await caches.open(CACHE_NAME);
     const cached=await cache.match("./");
     if(cached&&cached.ok&&!cached.redirected)return cached;
     // Only request the canonical URL; never follow a redirect for an app launch.
     try{
       const response=await deadline(fetch(new Request(new URL("./",self.registration.scope),{cache:"no-cache",redirect:"error"})),5000);
       if(response.ok&&!response.redirected)return response;
     }catch(_){}
     // Earlier releases also cached "/" separately. Use only a clean response.
     const previous=await caches.match("./");
     if(previous&&previous.ok&&!previous.redirected)return previous;
     return new Response("Abra o Cifra Check novamente com internet.",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
   })());return;
 }
 if(/\/data\/(?:songs|resenha)\.json$/.test(url.pathname)){
   event.respondWith((async()=>{
     const cache=await caches.open(CACHE_NAME);
     try{const response=await deadline(fetch(request),2500);if(response.ok){await cache.put(request,response.clone());return response;}}
     catch(_){}
     return (await cache.match(request,{ignoreSearch:true}))||(await caches.match(request,{ignoreSearch:true}))||Response.error();
   })());return;
 }
 // Cached shell never mixes code from an incomplete new release.
 event.respondWith((async()=>{
   const cache=await caches.open(CACHE_NAME),cached=await cache.match(request);
   if(cached)return cached;
   try{const response=await fetch(request);if(response.ok&&!response.redirected&&(url.pathname.startsWith("/sounds/nylon/")||["/studio-hero.webp","/tuner-kirei.webp"].includes(url.pathname)))await cache.put(request,response.clone());return response;}
   catch(_){return (await caches.match(request))||Response.error();}
 })());
});
