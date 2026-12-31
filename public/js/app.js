const CLASSIC_SCRIPTS = ["./js/rhythm-patterns.js", "./js/chords.js", "./js/legacy-core.js", "./js/nylon.js", "./js/audio.js", "./js/repertoire-media.js", "./js/catalog.js", "./js/legacy-manager.js", "./js/legacy-navigation.js", "./js/legacy-weather.js", "./js/tuner.js", "./js/v5-tools.js"];

function showStartupFailure(stage, error) {
  const name = error && error.name || "Error";
  const message = error && error.message || String(error);
  console.error(`[etapa:init:${stage}] ${name}: ${message}`, error);
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = `Falha ao carregar ${stage}: ${name}: ${message}`;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 6000);
}

function loadClassicScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    const expectedPath = new URL(src, location.href).pathname;
    let runtimeError = null;
    const timeout=setTimeout(()=>{clean();script.remove();reject(new Error("Tempo limite carregando "+src));},7000);
    const clean = () => {clearTimeout(timeout);window.removeEventListener("error", captureRuntimeError);};
    const captureRuntimeError = event => {
      try {
        if (event.filename && new URL(event.filename, location.href).pathname === expectedPath) {
          runtimeError = event.error || new Error(event.message || "Erro de execu\u00e7\u00e3o no script.");
        }
      } catch (_) {}
    };
    window.addEventListener("error", captureRuntimeError);
    script.onload = () => window.setTimeout(() => {
      clean();
      if (runtimeError) reject(runtimeError);
      else resolve();
    }, 0);
    script.onerror = () => {
      clean();
      reject(new Error(`Falha carregando ${src}`));
    };
    document.head.append(script);
  });
}

async function runStage(stage, task) {
  try {
    return await task();
  } catch (error) {
    showStartupFailure(stage, error);
    return null;
  }
}

async function start() {
  await runStage("data.js", () => import("./data.js"));
  if (!Array.isArray(window.__CIFRACHECK_SONGS__)) window.__CIFRACHECK_SONGS__ = [];
  if (!window.__EMBEDDED_RESENHA__ || !Array.isArray(window.__EMBEDDED_RESENHA__.songs)) window.__EMBEDDED_RESENHA__ = { songs: [] };
  if (window.CifraData) {
    const dataLoad = window.CifraData.loadProjectData();
    const dataResult = await runStage("dados", () => Promise.race([
      dataLoad,
      new Promise((_, reject) => window.setTimeout(() => reject(new Error("Tempo limite carregando songs.json/resenha.json")), 5600))
    ]));
    for (const warning of dataResult && dataResult.warnings || []) showStartupFailure(warning.stage, warning.error);
  }
  for (const src of CLASSIC_SCRIPTS) {
    await runStage(src, () => loadClassicScript(src));
  }
  if (window.CifraData) {
    await runStage("IndexedDB v2", () => window.CifraData.migrateLegacyDatabaseV2());
  }
}

start().catch(error => showStartupFailure("aplicativo", error));
