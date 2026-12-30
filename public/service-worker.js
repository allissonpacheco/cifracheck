"use strict";
const CACHE_NAME = "cifracheck-shell-v12";
const APP_SHELL = [
  "./app-icon.svg",
  "./apple-touch-icon.png",
  "./data/resenha.json",
  "./data/songs.json",
  "./index.html",
  "./js/app.js",
  "./js/audio.js",
  "./js/chords.js",
  "./js/data.js",
  "./js/legacy-core.js",
  "./js/legacy-manager.js",
  "./js/legacy-navigation.js",
  "./js/legacy-weather.js",
  "./js/tuner.js",
  "./manifest.webmanifest",
  "./styles/theme.css",
  "./styles/tuner.css",
  "./styles/views.css",
  "./js/tuner-worklet.js",
  "./service-worker.js"
];
self.addEventListener("install", event => { self.skipWaiting(); event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))); });
self.addEventListener("activate", event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const url = new URL(request.url);
  const networkFirst = request.mode === "navigate" || /\.(?:html|css|js|json|webmanifest)$/i.test(url.pathname);
  if (networkFirst) {
    event.respondWith(fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put(request, copy)); } return response; }).catch(async () => (await caches.match(request)) || (request.mode === "navigate" ? caches.match("./index.html") : Response.error())));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => { if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put(request, copy)); } return response; })));
});
