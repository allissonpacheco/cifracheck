const SONGS_URL = "./data/songs.json";
const RESENHA_URL = "./data/resenha.json";
const SONGS_CACHE_KEY = "cifracheck-v8-songs-cache";
const RESENHA_CACHE_KEY = "cifracheck-v8-resenha-cache";
function readCache(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
async function readJson(url, cacheKey, validate) {
  try { const controller = new AbortController(); const timer=setTimeout(()=>controller.abort(),3500); let response; try {response=await fetch(url,{cache:"no-cache",signal:controller.signal});} finally {clearTimeout(timer);} if (!response.ok) throw new Error("HTTP " + response.status); const value = await response.json(); if (!validate(value)) throw new Error("Formato JSON inesperado"); try { localStorage.setItem(cacheKey, JSON.stringify(value)); } catch (_) {} return value; }
  catch (networkError) { const cached = readCache(cacheKey); if (validate(cached)) return cached; throw new Error("Falha carregando " + url + ": " + networkError.message); }
}
async function loadProjectData() {
  const [songsResult, resenhaResult] = await Promise.allSettled([
    readJson(SONGS_URL, SONGS_CACHE_KEY, value => Array.isArray(value) && value.every(song => song && typeof song.id === "string" && song.id.length > 0 && typeof song.title === "string") && new Set(value.map(song => song.id)).size === value.length),
    readJson(RESENHA_URL, RESENHA_CACHE_KEY, value => value && Array.isArray(value.songs))
  ]);
  const warnings = [];
  let songs = songsResult.status === "fulfilled" ? songsResult.value : null;
  let resenha = resenhaResult.status === "fulfilled" ? resenhaResult.value : null;
  if (!songs && resenha && Array.isArray(resenha.songs)) songs = resenha.songs;
  if (!songs) {
    songs = [];
    warnings.push({ stage: "songs.json", error: songsResult.reason || new Error("Dados de músicas indisponíveis.") });
  }
  if (!resenha) {
    resenha = { songs: [] };
    warnings.push({ stage: "resenha.json", error: resenhaResult.reason || new Error("Dados da resenha indisponíveis.") });
  }
  window.__CIFRA_CATALOG_READY__ = songsResult.status==="fulfilled" || resenhaResult.status==="fulfilled";
  window.__CIFRACHECK_SONGS__ = songs;
  window.__EMBEDDED_RESENHA__ = resenha;
  return { songs, resenha, warnings };
}
async function migrateLegacyDatabaseV2() {
  return new Promise((resolve, reject) => { const request = indexedDB.open("caderno-sertanejo-offline", 2); request.onsuccess = () => { request.result.close(); resolve(true); }; request.onerror = () => reject(request.error || new Error("Falha abrindo IndexedDB v2")); request.onblocked = () => reject(new Error("Feche as outras abas para migrar o IndexedDB")); });
}

window.CifraData = { loadProjectData, migrateLegacyDatabaseV2 };
