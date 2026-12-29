const SONGS_URL = "./data/songs.json";
const RESENHA_URL = "./data/resenha.json";
const SONGS_CACHE_KEY = "cifracheck-v8-songs-cache";
const RESENHA_CACHE_KEY = "cifracheck-v8-resenha-cache";
function readCache(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } }
async function readJson(url, cacheKey, validate) {
  try { const response = await fetch(url, { cache: "no-cache" }); if (!response.ok) throw new Error("HTTP " + response.status); const value = await response.json(); if (!validate(value)) throw new Error("Formato JSON inesperado"); try { localStorage.setItem(cacheKey, JSON.stringify(value)); } catch (_) {} return value; }
  catch (networkError) { const cached = readCache(cacheKey); if (validate(cached)) return cached; throw new Error("Falha carregando " + url + ": " + networkError.message); }
}
async function loadProjectData() {
  const songs = await readJson(SONGS_URL, SONGS_CACHE_KEY, value => Array.isArray(value) && value.length === 54 && new Set(value.map(song => song.id)).size === 54);
  const resenha = await readJson(RESENHA_URL, RESENHA_CACHE_KEY, value => value && Array.isArray(value.songs));
  window.__CIFRACHECK_SONGS__ = songs; window.__EMBEDDED_RESENHA__ = resenha; return { songs, resenha };
}
async function migrateLegacyDatabaseV2() {
  return new Promise((resolve, reject) => { const request = indexedDB.open("caderno-sertanejo-offline", 2); request.onsuccess = () => { request.result.close(); resolve(true); }; request.onerror = () => reject(request.error || new Error("Falha abrindo IndexedDB v2")); request.onblocked = () => reject(new Error("Feche as outras abas para migrar o IndexedDB")); });
}

window.CifraData = { loadProjectData, migrateLegacyDatabaseV2 };
