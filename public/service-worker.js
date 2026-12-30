"use strict";
const CACHE_NAME = "cifracheck-shell-v16";
const APP_SHELL = [
 "./", "./index.html", "./app-icon.svg", "./apple-touch-icon.png", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png",
 "./data/resenha.json", "./data/songs.json", "./js/app.js", "./js/audio.js", "./js/nylon.js", "./js/chords.js",
 "./js/data.js", "./js/legacy-core.js", "./js/legacy-manager.js", "./js/legacy-navigation.js",
 "./js/legacy-weather.js", "./js/tuner.js", "./js/tuner-worklet.js", "./js/v5-tools.js",
 "./sounds/nylon/manifest.json", "./sounds/nylon/string-0.mp3", "./sounds/nylon/string-1.mp3", "./sounds/nylon/string-2.mp3", "./sounds/nylon/string-3.mp3", "./sounds/nylon/string-4.mp3", "./sounds/nylon/string-5.mp3",
 "./styles/theme.css", "./styles/tuner.css", "./styles/views.css", "./styles/v5.css"
];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("cifracheck-shell-") && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener("fetch", event => {
 const request=event.request;
 if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
 const url = new URL(request.url);
 // A controlled page reads one shell version; new shell activates after the old tabs close.
 if (request.mode==="navigate") {
   event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match("./index.html")) || fetch(request))); return;
 }
 if (/\/data\/(?:songs|resenha)\.json$/.test(url.pathname)) {
   event.respondWith(fetch(request).then(async response => { if (response.ok) { let c=await caches.open(CACHE_NAME); await c.put(request,response.clone()); } return response; }).catch(async () => (await caches.match(request)) || Response.error())); return;
 }
 event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(request)) || fetch(request)));
});
