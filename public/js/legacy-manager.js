(() => {
  "use strict";

  const DB_NAME = "caderno-sertanejo-offline";
  const DB_VERSION = 2;
  const PLAYLIST_MIGRATION_VERSION = 2;
  const PLAYLIST_MIGRATION_KEY = "playlist-migration-v2";
  const DEFAULT_PLAYLISTS = [
    { id: "sertanejo", name: "Sertanejo", songIds: INITIAL_SONGS.map(song => song.id) },
    { id: "missa", name: "Missa", songIds: [] },
    { id: "adoracao", name: "Adoração / Santíssimo", songIds: [] },
    { id: "classicos-religiosos", name: "Clássicos Religiosos", songIds: [] },
    { id: "geral", name: "Geral", songIds: [] }
  ];
  const COMMON_TAGS = ["Entrada", "Comunhão", "Adoração", "Louvor", "Oferta", "Final"];
  const HOME_LAST_KEY = "cifracheck-last-played";
  const DB = { handle: null, available: false, opening: null };
  let storageReadFailed=false, initialReadComplete=false;
  let playlists = DEFAULT_PLAYLISTS.map(list => ({ ...list, songIds: list.songIds.slice() }));
  let deletedPlaylistIds = [];
  let playbackContext = null;
  let libraryQuickFilter = "all";
  let homeSearchTimer = 0;
  let syncConfig = { url: "", anonKey: "" };
  let authSession = null;
  let saveTimer = 0;
  let cloudTimer = 0;
  let syncing = false;
  let applyingRemote = false;
  let suppressNextPersistSync = false;
  let currentGuideRecorder = null;
  let currentGuideStream = null;
  let currentGuideSongId = "";
  let currentGuideTimer = 0;
  let currentGuideAudio = null;
  let currentGuideAudioSongId = "";
  let currentGuideUrl = "";
  let guideStartPending = false;
  let guideRequestGeneration = 0;
  let formShift = 0;
  let formCatalogSelection=null,catalogController=null;
  let guidePlaybackToken = 0;
  let currentLocalPreview = null, currentLocalPreviewSong = "", localPreviewUrl = "", localPreviewGeneration = 0,localPreviewTimer=0;
  const media = () => window.CifraRepertoireMedia;
  function stopLocalPreview() {
    localPreviewGeneration++;
    if(localPreviewTimer){clearInterval(localPreviewTimer);localPreviewTimer=0;}
    if(currentLocalPreview){currentLocalPreview.pause();currentLocalPreview.removeAttribute("src");currentLocalPreview.load();}
    if(localPreviewUrl)URL.revokeObjectURL(localPreviewUrl);
    currentLocalPreview=null;currentLocalPreviewSong="";localPreviewUrl="";
    document.querySelectorAll("[data-preview-progress]").forEach(bar=>bar.value=0);
    document.querySelectorAll("[data-preview-play]").forEach(button=>button.textContent="▶ Ouvir prévia salva");
    updateLibraryPreviewButtons();
  }
  async function toggleLocalPreview(song,record){
    const songId=song.id;
    if(currentLocalPreview&&currentLocalPreviewSong===songId){
      if(currentLocalPreview.paused)await currentLocalPreview.play();else currentLocalPreview.pause();
      updateLibraryPreviewButtons();return;
    }
    stopLocalPreview();stopGuidePlayback();window.CifraAudioPreview?.stop?.();window.CifraV5Tools?.stop?.();
    window.CifraAudio?.setSessionType("playback");
    const generation=localPreviewGeneration;
    localPreviewUrl=URL.createObjectURL(record.blob);
    const player=new Audio(localPreviewUrl);
    currentLocalPreview=player;currentLocalPreviewSong=songId;
    player.addEventListener("ended",()=>{if(generation===localPreviewGeneration)stopLocalPreview()},{once:true});
    const updateProgress=()=>{
      if(generation!==localPreviewGeneration)return;
      // Existing files are retained intact; recognition playback is limited
      // to five seconds even for a legacy thirty-second saved excerpt.
      const duration=Math.min(5,Number.isFinite(player.duration)&&player.duration>0?player.duration:5);
      if(player.currentTime>=duration-.015){stopLocalPreview();return;}
      document.querySelectorAll("[data-preview-progress]").forEach(bar=>{if(bar.dataset.previewProgress===songId)bar.value=duration>0?player.currentTime/duration:0});
    };
    player.addEventListener("timeupdate",updateProgress);localPreviewTimer=setInterval(updateProgress,55);
    try{await player.play();if(generation===localPreviewGeneration)updateLibraryPreviewButtons();}
    catch(error){if(generation===localPreviewGeneration){stopLocalPreview();throw error;}}
  }
  function updateLibraryPreviewButtons(){
    document.querySelectorAll("[data-library-preview],[data-stage-preview]").forEach(b=>{
      const songId=b.dataset.libraryPreview||b.dataset.stagePreview;
      const playing=songId===currentLocalPreviewSong&&currentLocalPreview&&!currentLocalPreview.paused;
      b.classList.toggle("is-playing",Boolean(playing));
      b.setAttribute("aria-pressed",String(Boolean(playing)));
      if(b.dataset.libraryPreview){
        const icon=playing?'<svg viewBox="0 0 24 24" class="ui-icon"><path d="M9 5v14m6-14v14"/></svg>':'<svg viewBox="0 0 24 24" class="ui-icon"><path d="m9 5 11 7-11 7z"/></svg>';
        if(b.innerHTML!==icon)b.innerHTML=icon;
      }else {const text=playing?"Pausar prévia":"Prévia da faixa";if(b.textContent!==text)b.textContent=text;}
    });
  }

  function stopGuidePlayback() {
    guidePlaybackToken++;
    document.querySelectorAll('[data-guide-action="play"]').forEach(button=>button.textContent="Ouvir");
    document.querySelectorAll(".v5-guide-progress").forEach(p=>p.value=0);
    if (currentGuideAudio) {
      currentGuideAudio.pause();
      currentGuideAudio = null;
    }
    if (currentGuideUrl) URL.revokeObjectURL(currentGuideUrl);
    currentGuideUrl = "";
    currentGuideAudioSongId = "";
    updateLibraryPreviewButtons();
  }

  function randomId(prefix) {
    const suffix = window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    return prefix + "-" + suffix;
  }

  function personalSongId() {
    let id;
    do {
      id = "P" + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    } while (state.songs.some(song => song.id === id));
    return id;
  }

  function openDatabase() {
    if (DB.opening) return DB.opening;
    DB.opening = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB não está disponível neste navegador."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      let expired=false;const deadline=setTimeout(()=>{expired=true;reject(new Error("Tempo limite abrindo armazenamento local."));},4500);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("kv")) database.createObjectStore("kv", { keyPath: "key" });
        if (!database.objectStoreNames.contains("audio")) database.createObjectStore("audio", { keyPath: "songId" });
      };
      request.onsuccess = () => {
        clearTimeout(deadline);if(expired){request.result.close();return;}
        DB.handle = request.result;
        DB.available = true;
        DB.handle.onversionchange = () => DB.handle.close();
        resolve(DB.handle);
      };
      request.onerror = () => {clearTimeout(deadline);reject(request.error || new Error("Não foi possível abrir o banco local."))};
      request.onblocked = () => {clearTimeout(deadline);expired=true;reject(new Error("O banco local está bloqueado por outra aba aberta."))};
    }).catch(error => {
      DB.available = false;
      console.error("Falha abrindo IndexedDB:", error);
      throw error;
    });
    return DB.opening;
  }

  async function dbRequest(storeName, operation, value) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, operation === "get" || operation === "getAll" ? "readonly" : "readwrite");
      const timeout=setTimeout(()=>{try{transaction.abort()}catch(_){}reject(new Error("Tempo limite no armazenamento local."));},4500);
      const store = transaction.objectStore(storeName);
      const request = operation === "get" ? store.get(value)
        : operation === "getAll" ? store.getAll()
          : operation === "delete" ? store.delete(value)
            : store.put(value);
      let result;
      request.onsuccess = () => { result = request.result; };
      transaction.oncomplete = () => {clearTimeout(timeout);resolve(result)};
      request.onerror = () => {clearTimeout(timeout);reject(request.error || new Error("Falha no armazenamento local."))};
      transaction.onerror = () => {clearTimeout(timeout);reject(transaction.error || new Error("Falha na transação local."))};
      transaction.onabort = () => {clearTimeout(timeout);reject(transaction.error || new Error("Transação local cancelada."))};
    });
  }

  async function getValue(key) {
    try {
      const record = await dbRequest("kv", "get", key);
      return record ? record.value : null;
    } catch (error) {
      if(!initialReadComplete)storageReadFailed=true;
      console.warn("Falha lendo IndexedDB:", error);
      const fallback = localStorage.getItem("caderno-manager-" + key);
      return fallback ? JSON.parse(fallback) : null;
    }
  }

  async function putValue(key, value) {
    if(initialReadComplete&&window.__CIFRA_STARTUP_SAFE__===false)throw Error("Reabra com internet antes de alterar os dados locais.");
    try {
      await dbRequest("kv", "put", { key, value });
    } catch (error) {
      console.error("Falha gravando IndexedDB:", error);
      localStorage.setItem("caderno-manager-" + key, JSON.stringify(value));
      throw error;
    }
  }

  async function migrateDefaultPlaylistMembership() {
    const appliedVersion = Number(await getValue(PLAYLIST_MIGRATION_KEY)) || 0;
    if (appliedVersion >= PLAYLIST_MIGRATION_VERSION) return;

    const defaultIds = INITIAL_SONGS.map(song => song.id);
    const defaultIdSet = new Set(defaultIds);
    const availableIds = new Set(state.songs.map(song => song.id));
    let seed = playlists.find(playlist => playlist && playlist.id === "sertanejo");
    if (!seed) {
      seed = { id: "sertanejo", name: "Sertanejo", songIds: [] };
      playlists.unshift(seed);
    }

    playlists = playlists.filter(playlist => playlist && playlist.id).map(playlist => {
      const ids = Array.isArray(playlist.songIds) ? playlist.songIds : [];
      const customIds = [...new Set(ids.filter(id => !defaultIdSet.has(id) && availableIds.has(id)))];
      return {
        ...playlist,
        name: String(playlist.name || (playlist.id === "sertanejo" ? "Sertanejo" : "Playlist")).slice(0, 60),
        songIds: playlist.id === "sertanejo"
          ? [...defaultIds.filter(id => availableIds.has(id)), ...customIds]
          : customIds
      };
    });
    deletedPlaylistIds = deletedPlaylistIds.filter(id => id !== "sertanejo");
    await putValue("playlists", playlists);
    await putValue(PLAYLIST_MIGRATION_KEY, PLAYLIST_MIGRATION_VERSION);
  }

  async function getAudio(songId) {
    const record = await dbRequest("audio", "get", songId);
    return record || null;
  }

  async function putAudio(songId, blob, updatedAt = new Date().toISOString()) {
    await dbRequest("audio", "put", { songId, blob, type: blob.type || "audio/webm", updatedAt });
  }

  async function deleteAudio(songId) {
    await dbRequest("audio", "delete", songId);
  }

  async function getAllAudio() {
    return dbRequest("audio", "getAll");
  }

  function snapshot() {
    return {
      songs: state.songs.map(song => ({ ...song })),
      selectedId: state.selectedId,
      filter: state.filter,
      opts: { ...state.opts },
      playlists: playlists.map(list => ({ ...list, songIds: list.songIds.slice() })),
      deletedPlaylistIds: deletedPlaylistIds.slice()
    };
  }

  function scheduleCloudSync() {
    if (window.__CIFRA_STARTUP_SAFE__===false || applyingRemote || !navigator.onLine || !authSession || !syncConfig.url || !syncConfig.anonKey) return;
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(() => syncNow().catch(error => {
      console.error("Sincronização automática falhou:", error);
      setSyncStatus("Falha na sincronização automática: " + error.message, true);
    }), 2200);
  }

  function persist() {
    if(window.__CIFRA_STARTUP_SAFE__===false)return;
    const shouldSync = !suppressNextPersistSync;
    suppressNextPersistSync = false;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const data = snapshot();
      putValue("snapshot", data).then(() => {
        if (shouldSync) scheduleCloudSync();
      }).catch(error => {
        console.error("Não foi possível persistir o repertório:", error);
        setLocalStatus("Erro ao salvar offline. O backup localStorage continua ativo.");
      });
    }, 120);
  }

  function normalizeSavedSongs(records) {
    const input = Array.isArray(records) ? records : [];
    const map = new Map(input.filter(song => song && song.id).map(song => [song.id, song]));
    const initialIds = new Set(INITIAL_SONGS.map(song => song.id));
    const builtIns = INITIAL_SONGS.map(base => {
      const saved = map.get(base.id);
      if (!saved) return { ...base, rawText: "", keyOverride: "", capoMode: "auto", manualCapo: 0, extraShift: 0 };
      return {
        ...base,
        ...saved,
        rawText: sanitizeV3Text(saved.rawText || ""),
        rhythm: RHYTHMS[saved.rhythm] ? saved.rhythm : base.rhythm,
        bpm: Number(saved.bpm) || base.bpm,
        keyOverride: saved.keyOverride || "",
        capoMode: saved.capoMode || "auto",
        manualCapo: Number(saved.manualCapo) || 0,
        extraShift: Number(saved.extraShift) || 0
      };
    });
    const custom = input.filter(song => song && song.id && !initialIds.has(song.id)).map(song => ({
      ...song,
      custom: true,
      rawText: sanitizeV3Text(song.rawText || ""),
      rhythm: RHYTHMS[song.rhythm] ? song.rhythm : "B1",
      bpm: Number(song.bpm) || 90,
      keyOverride: song.keyOverride || "",
      capoMode: song.capoMode || "auto",
      manualCapo: Number(song.manualCapo) || 0,
      extraShift: Number(song.extraShift) || 0,
      tag: song.tag || ""
    }));
    return builtIns.concat(custom);
  }

  function setLocalStatus(message) {
    const status = document.getElementById("manager-local-status");
    if (status) status.textContent = message;
  }

  function setSyncStatus(message, isError = false) {
    const status = document.getElementById("manager-sync-status");
    if (status) {
      status.textContent = message;
      status.classList.toggle("manager-status-error", isError);
    }
  }

  function managerView(name) {
    if(name!=="song-form")catalogController?.cancel();
    stopLocalPreview();
    if (name !== "tuner" && window.GuitarTuner) window.GuitarTuner.stop();
    window.CifraAudioPreview?.stop?.();
    if (name !== "tools" && window.CifraV5Tools) window.CifraV5Tools.stop();
    if (name !== "tuner") document.getElementById("manager-tuner-view")?.querySelector(".v5-stage-return")?.remove();
    if (name !== "tools") document.getElementById("manager-tools-view")?.querySelector(".v5-stage-return")?.remove();
    closeStageToneSheet();
    closeStageChordSheet();
    if (stageModeActive) toggleStageMode();
    const scrollToggle = document.getElementById("stage-scroll");
    if (scrollToggle && scrollToggle.classList.contains("is-running")) scrollToggle.click();
    guideRequestGeneration++;
    if (currentGuideRecorder) stopGuideRecording();
    stopGuidePlayback();
    playbackContext = null;
    syncPlaylistPlayback();
    document.body.classList.add("manager-home-active");
    document.body.classList.remove("manager-settings-active");
    document.body.classList.remove("manager-stage-active");
    document.body.classList.remove("manager-tools-active");
    document.body.classList.toggle("manager-tuner-active", name === "tuner");
    document.querySelectorAll(".manager-view").forEach(view => view.classList.add("hidden"));
    document.querySelectorAll("[data-manager-view]").forEach(button => button.classList.toggle("active", button.dataset.managerView === name));
    document.querySelectorAll(".manager-tab").forEach(button => {
      button.setAttribute("aria-selected", String(button.dataset.managerView === name));
    });
    const activeRoute = name === "home" ? "home" : name === "playlists" ? "playlists" : name === "tuner" ? "tools" :
      name === "sync" ? "settings" : name === "tools" ? "tools" :
      (name === "library" || name === "song-form") ? "library" : "";
    document.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
      const current = button.dataset.globalRoute === activeRoute;
      button.classList.toggle("active", current);
      if (current) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    const viewId = {
      home: "manager-home-view",
      library: "manager-library-view",
      playlists: "manager-playlists-view",
      tuner: "manager-tuner-view",
      "song-form": "manager-song-form-view",
      sync: "manager-sync-view",
      tools: "manager-tools-view"
    }[name] || "manager-library-view";
    document.getElementById(viewId).classList.remove("hidden");
    document.querySelectorAll(".bottom-tabs button").forEach(button => {
      button.classList.toggle("active", button.dataset.mobileTab === name);
    });
    renderLibrary();
    if (name === "home") renderHome();
    if (name === "playlists") renderPlaylists();
    if (name === "sync") populateSyncForm();
  }

  function setStageView() {
    stopLocalPreview();
    if (window.GuitarTuner) window.GuitarTuner.stop();
    document.body.classList.remove("manager-home-active");
    document.body.classList.remove("manager-settings-active");
    document.body.classList.remove("manager-tuner-active");
    document.body.classList.remove("manager-tools-active");
    document.body.classList.add("manager-stage-active");
    switchTab("stage");
    document.querySelectorAll(".bottom-tabs button").forEach(button => button.classList.remove("active"));
    document.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
      const current = button.dataset.globalRoute === "library";
      button.classList.toggle("active", current);
      if (current) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    syncPlaylistPlayback();
  }

  function setLegacyView(name) {
    if (window.GuitarTuner) window.GuitarTuner.stop();
    document.body.classList.remove("manager-home-active", "manager-stage-active");
    document.body.classList.remove("manager-tuner-active", "manager-settings-active");
    document.body.classList.add("manager-tools-active");
    document.querySelectorAll(".global-nav-item[data-global-route]").forEach(button => {
      const current = button.dataset.globalRoute === "settings";
      button.classList.toggle("active", current);
      if (current) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    switchTab(name);
    const workspace = document.querySelector(".workspace");
    if (workspace && !document.getElementById("manager-legacy-back")) {
      const navigation = document.createElement("div");
      navigation.className = "manager-legacy-back";
      navigation.innerHTML = '<button type="button" class="btn" id="manager-legacy-back">‹ Meu Repertório</button>' +
        '<span class="manager-song-tag">Ferramentas clássicas</span>';
      workspace.prepend(navigation);
      navigation.querySelector("button").addEventListener("click", () => managerView("library"));
    }
  }

  function spotifySearch(song) {
    const query = [song.title, song.artist].filter(Boolean).join(" ");
    return "https://open.spotify.com/search/" + encodeURIComponent(query);
  }

  function songTag(song) {
    return String(song.tag || "").trim();
  }

  function renderTagFilter() {
    const select = document.getElementById("manager-tag-filter");
    if (!select) return;
    const previous = select.value;
    const tags = [...new Set(COMMON_TAGS.concat(state.songs.map(songTag).filter(Boolean)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    select.innerHTML = '<option value="">Todas as tags</option>' + tags.map(tag =>
      '<option value="' + escapeHtml(tag) + '">' + escapeHtml(tag) + "</option>"
    ).join("");
    select.value = tags.includes(previous) ? previous : "";
  }

  let homeResenhaIndex = new Date().getDate() % 20;
  const HOME_RESENHA = [
    { type: "Piada", text: "Por que o violonista levou uma escada ao ensaio? Para alcançar as notas mais altas." },
    { type: "Dica", text: "Ao trocar de acorde, mantenha os dedos próximos às cordas. Menos caminho deixa a mudança mais limpa." },
    { type: "Curiosidade", text: "O violão de seis cordas reúne notas de três oitavas diferentes em sua afinação padrão." },
    { type: "Piada", text: "O acorde foi ao médico: estava com uma pestana presa." },
    { type: "Dica", text: "Comece a batida devagar com metrônomo e aumente o BPM só quando o movimento estiver relaxado." },
    { type: "Curiosidade", text: "A palavra 'sertanejo' vem de sertão e passou a nomear diferentes tradições musicais brasileiras." },
    { type: "Piada", text: "O violão não conta segredo: ele sempre deixa escapar um acorde." },
    { type: "Dica", text: "Para um som mais definido, pressione a corda logo atrás do traste, sem apertar além do necessário." },
    { type: "Curiosidade", text: "A viola caipira costuma ter dez cordas organizadas em cinco pares." },
    { type: "Piada", text: "O músico perdeu o ônibus, mas chegou no tom: foi de carona com o acorde." },
    { type: "Dica", text: "Treine a troca entre dois acordes por um minuto e conte quantas vezes soa limpo; repita amanhã." },
    { type: "Curiosidade", text: "Um capotraste encurta o comprimento vibrante das cordas e eleva a altura das notas." },
    { type: "Piada", text: "A corda mais tímida do violão? A mi, porque vive dizendo 'mi deixa'." },
    { type: "Dica", text: "Abafe as cordas que não devem soar: isso ajuda a manter cada acorde claro e controlado." },
    { type: "Curiosidade", text: "A madeira, o formato do corpo e as cordas influenciam juntos o timbre de um violão." },
    { type: "Piada", text: "O acorde chegou atrasado ao ensaio. Disse que perdeu o compasso." },
    { type: "Dica", text: "Uma batida consistente começa no pulso: conte em voz alta antes de acrescentar variações." },
    { type: "Curiosidade", text: "O formato de canção com estrofes e refrão aparece em tradições musicais de muitas épocas." },
    { type: "Piada", text: "O afinador perguntou à corda: 'Você está bem?' Ela respondeu: 'Quase no tom!'" },
    { type: "Dica", text: "Afine novamente depois de algumas músicas: cordas novas ou mudanças de temperatura podem alterar a afinação." }
  ];

  function readHomeLastPlayed() {
    try {
      return JSON.parse(localStorage.getItem(HOME_LAST_KEY) || "null");
    } catch (error) {
      console.warn("Última música salva inválida:", error);
      return null;
    }
  }

  // Keep the new visual stats derived from the same state as the library.
  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = String(value);
  }

  function renderHome() {
    const greeting = document.getElementById("home-greeting");
    const hour = new Date().getHours();
    if (greeting) greeting.textContent = (hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite") + ", Pacheco";

    setText("home-stat-songs", state.songs.length);
    setText("home-stat-ready", state.songs.filter(song => String(getMasterSong(song)?.rawText || "").trim()).length);
    setText("home-stat-favorites", state.songs.filter(song => song.favorite).length);

    const entry = HOME_RESENHA[homeResenhaIndex % HOME_RESENHA.length];
    const category = document.getElementById("home-resenha-category");
    const text = document.getElementById("home-resenha-text");
    if (category) category.textContent = entry.type;
    if (text) text.textContent = entry.text;

    const last = readHomeLastPlayed();
    const lastSong = last && state.songs.find(song => song.id === last.songId);
    const title = document.getElementById("home-last-title");
    const meta = document.getElementById("home-last-meta");
    const progress = document.getElementById("home-progress-fill");
    const label = document.getElementById("home-progress-label");
    if (title) title.textContent = lastSong ? lastSong.title : "Seu repertório espera";
    if (meta) meta.textContent = lastSong
      ? [lastSong.artist, lastSong.keyOverride || lastSong.origKey || (lastSong.catalog?"Tom não informado":"Tom original"), Number(lastSong.manualCapo) ? "Capo " + lastSong.manualCapo : ""].filter(Boolean).join(" · ")
      : "Escolha uma música para começar.";
    const total = last && Number(last.total) > 0 ? Number(last.total) : state.songs.length;
    const position = last && Number(last.position) > 0 ? Number(last.position) : (lastSong ? state.songs.findIndex(song => song.id === lastSong.id) + 1 : 0);
    if (progress) progress.style.width = (total ? Math.min(100, position / total * 100) : 0) + "%";
    if (label) label.textContent = (last && last.playlistName ? last.playlistName : "Repertório") + " · " + position + "/" + total;

    const populatedPlaylists = playlists.filter(item => Array.isArray(item.songIds) && item.songIds.length);
    const dailyChoices = populatedPlaylists.length ? populatedPlaylists : playlists;
    const playlist = dailyChoices.length
      ? dailyChoices[(new Date().getDate() - 1) % dailyChoices.length]
      : null;
    const dailyTitle = document.getElementById("home-daily-title");
    const dailySubtitle = document.getElementById("home-daily-subtitle");
    const dailyButton = document.getElementById("home-daily-playlist");
    if (dailyTitle) dailyTitle.textContent = playlist ? playlist.name : "Playlist do dia";
    if (dailySubtitle) dailySubtitle.textContent = playlist
      ? (playlist.songIds || []).length + " músicas · abrir sequência"
      : "Crie uma playlist para começar";
    if (dailyButton) dailyButton.dataset.playlistId = playlist ? playlist.id : "";
  }

  function setLibraryQuickFilter(filter) {
    libraryQuickFilter = filter || "all";
    document.querySelectorAll(".quick-filter[data-quick-filter]").forEach(button => {
      button.classList.toggle("active", button.dataset.quickFilter === libraryQuickFilter);
    });
    renderLibrary();
  }

  function toggleSongFavorite(songId) {
    const song = state.songs.find(item => item.id === songId);
    if (!song) return false;
    song.favorite = !song.favorite;
    markSongUpdated(song);
    saveState();
    renderLibrary();
    renderHome();
    return song.favorite;
  }

  function renderLibrary() {
    const list = document.getElementById("manager-song-list");
    const search = document.getElementById("manager-library-search");
    const filter = document.getElementById("manager-tag-filter");
    if (!list || !search || !filter) return;
    renderTagFilter();
    setText("settings-song-count", state.songs.length + (state.songs.length === 1 ? " música" : " músicas") + " · funciona offline neste aparelho");
    const normalizeSearch = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
    const query = normalizeSearch(search.value.trim());
    const tag = filter.value;
    const results = state.songs.filter(song => {
      if (libraryQuickFilter === "favorites" && !song.favorite) return false;
      if (/^B[1-4]$/.test(libraryQuickFilter) && song.rhythm !== libraryQuickFilter) return false;
      if (tag && songTag(song) !== tag) return false;
      if (!query) return true;
      const corpus = normalizeSearch([song.title, song.artist, song.rawText, song.origKey, song.keyOverride, song.tag, song.rhythm, song.bpm, song.practice && song.practice.status].join(" "));
      return corpus.includes(query);
    });
    setText("library-result-count", results.length + (results.length === 1 ? " música" : " músicas"));
    if (!results.length) {
      list.innerHTML = '<div class="manager-empty">Nenhuma música corresponde à busca.</div>';
      return;
    }
    list.innerHTML = results.map(song => {
      const pendingCatalog=Boolean(song.catalog)&&!String(getMasterSong(song)?.rawText||"").trim();
      const badge = pendingCatalog?"Sem cifra":song.practice && song.practice.status === "mastered" ? "Dominada" : song.practice && song.practice.status === "learning" ? "Treinando" : song.id === "24B" ? "Modulação"
        : !String(getMasterSong(song)?.rawText || "").trim() ? "Rascunho" : "";
      const key = song.keyOverride || song.origKey || (pendingCatalog?"Tom não informado":"Tom automático");
      const playlistChoices = playlists.map(playlist =>
        '<label class="manager-playlist-check"><input type="checkbox" data-playlist-toggle="' + escapeHtml(song.id) +
        '" data-playlist-id="' + escapeHtml(playlist.id) + '" ' + (playlist.songIds.includes(song.id) ? "checked" : "") +
        '><span>' + escapeHtml(playlist.name) + "</span></label>"
      ).join("");
      const favoriteLabel = song.favorite ? "★ Favorita" : "☆ Favoritar";
      return '<article class="manager-song-row' + (song.favorite ? ' is-favorite' : '') + '" data-song-row="' + escapeHtml(song.id) + '">' +
        '<button type="button" class="manager-song-open" data-open-song="' + escapeHtml(song.id) + '">' +
        '<span class="v6-song-cover" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><path d="M9 18V6l12-3v12M9 18c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2zm12-3c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2z"/></svg></span>' +
        '<span class="manager-song-meta"><strong>' + escapeHtml(song.title) + "</strong><small>" +
        escapeHtml(song.artist || "Artista não informado") + " · " + escapeHtml(key) + (song.bpm&&!pendingCatalog ? " · " + escapeHtml(song.bpm) + (song.catalog?" BPM estudo":" BPM") : "") + "</small></span>" +
        (badge ? '<span class="manager-song-tag manager-song-tag-exception">' + escapeHtml(badge) + "</span>" : "") +
        "</button>" +
        '<div class="manager-song-actions">' +
        '<button type="button" class="manager-icon-button v51-preview-button" data-library-preview="' + escapeHtml(song.id) + '" aria-label="Prévia de ' + escapeHtml(song.title) + '" title="Ouvir ou adicionar prévia" aria-pressed="false"><svg viewBox="0 0 24 24" class="ui-icon"><path d="m9 5 11 7-11 7z"/></svg></button>' +
        '<button type="button" class="manager-icon-button" data-edit-song="' + escapeHtml(song.id) +
        '" aria-label="Editar ' + escapeHtml(song.title) + '" title="Editar"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4 15.6 5 4.8 15.8 4 20z"/></svg></button>' +
        '<details class="manager-menu manager-song-menu"><summary class="manager-menu-trigger" aria-label="Mais opções para ' +
        escapeHtml(song.title) + '">•••</summary><div class="manager-menu-panel"><strong>Playlists</strong>' +
        playlistChoices +
        '<button type="button" class="btn" data-toggle-favorite="' + escapeHtml(song.id) + '" aria-pressed="' + String(Boolean(song.favorite)) + '">' + favoriteLabel + '</button>' +
        '<button type="button" class="btn" data-preview-manage="' + escapeHtml(song.id) + '">Prévia e capa</button>' +
        '<button type="button" class="btn" data-edit-song="' + escapeHtml(song.id) + '">Editar</button>' +
        '<button type="button" class="btn btn-danger" data-delete-song="' + escapeHtml(song.id) + '" ' +
        (song.custom ? "" : 'disabled title="As cifras originais são protegidas"') + ">Excluir</button></div></details>" +
        "</div></article>";
    }).join("");
    for(const row of list.querySelectorAll("[data-song-row]")){
      const song=results.find(item=>item.id===row.dataset.songRow);
      if(!song)continue;
      media()?.hydrateCover(row.querySelector(".v6-song-cover"),song);
      media()?.hasPreview(song.id).then(saved=>{
        if(!row.isConnected)return;
        const button=row.querySelector("[data-library-preview]");
        button?.classList.toggle("has-preview",saved);
        if(button)button.title=saved?"Ouvir prévia salva":"Ouvir original ou adicionar prévia";
      }).catch(()=>{});
    }
    updateLibraryPreviewButtons();
  }

  function renderPlaylists() {
    const root = document.getElementById("manager-playlist-list");
    if (!root) return;
    if (!playlists.length) {
      root.innerHTML = '<div class="manager-empty">Ainda não há playlists. Crie uma setlist acima.</div>';
      return;
    }
    root.innerHTML = playlists.map(playlist => {
      const songs = (Array.isArray(playlist.songIds) ? playlist.songIds : [])
        .map(id => state.songs.find(song => song.id === id)).filter(Boolean);
      const durations = songs.map(song => { const m = String(song.duration || "").match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/); return m ? Number(m[1] || 0)*3600+Number(m[2])*60+Number(m[3]) : 0; });
      const totalSeconds = durations.reduce((a,b)=>a+b,0);
      const durationLabel = totalSeconds ? " · " + Math.round(totalSeconds/60) + " min" + (durations.some(x=>!x)?" (parcial)":"") : "";
      const rows = songs.length ? songs.map((song, index) =>
        '<div class="manager-playlist-song" draggable="true" data-v5-playlist="' + escapeHtml(playlist.id) + '" data-v5-song="' + escapeHtml(song.id) + '"><span class="v5-drag-handle" aria-hidden="true">⠿</span><span class="manager-playlist-position">' + (index + 1) + '</span><strong>' +
        escapeHtml(song.title) + '</strong><div class="manager-inline-actions">' +
        '<button type="button" class="btn" data-move-song="up" data-playlist-id="' + escapeHtml(playlist.id) + '" data-song-id="' + escapeHtml(song.id) + '" aria-label="Mover para cima" ' + (index === 0 ? "disabled" : "") + '>↑</button>' +
        '<button type="button" class="btn" data-move-song="down" data-playlist-id="' + escapeHtml(playlist.id) + '" data-song-id="' + escapeHtml(song.id) + '" aria-label="Mover para baixo" ' + (index === songs.length - 1 ? "disabled" : "") + '>↓</button>' +
        '<button type="button" class="btn" data-remove-from-list="' + escapeHtml(playlist.id) + '" data-song-id="' + escapeHtml(song.id) + '">Remover</button>' +
        "</div></div>"
      ).join("") : '<div class="manager-empty">Setlist vazia. Adicione músicas pela biblioteca.</div>';
      return '<article class="manager-playlist-card" data-playlist-card="' + escapeHtml(playlist.id) + '">' +
         '<div class="manager-playlist-head"><span class="v6-playlist-cover" aria-hidden="true"><svg viewBox="0 0 24 24" class="ui-icon"><path d="M3 5h15M3 10h15M3 15h9m5-2 5 4-5 4z"/></svg></span><div class="manager-playlist-title"><h3>'  + escapeHtml(playlist.name) +
        '</h3><small class="manager-playlist-count">' + songs.length + (songs.length === 1 ? " música" : " músicas") + durationLabel +
        "</small></div><div class=\"manager-inline-actions\">" +
        '<button type="button" class="btn btn-primary" data-playlist-play="' + escapeHtml(playlist.id) + '" ' +
        (songs.length ? "" : "disabled") + ">Tocar</button>" +
        '<button type="button" class="btn" data-playlist-share="' + escapeHtml(playlist.id) + '">Compartilhar</button>' +
        '<details class="manager-menu manager-playlist-menu"><summary class="manager-menu-trigger" aria-label="Opções da playlist ' +
        escapeHtml(playlist.name) + '">•••</summary><div class="manager-menu-panel">' +
        '<label class="manager-playlist-rename">Renomear<input aria-label="Nome da playlist" data-playlist-name="' +
        escapeHtml(playlist.id) + '" maxlength="60" value="' + escapeHtml(playlist.name) + '"></label>' +
        '<button type="button" class="btn" data-save-playlist-name="' + escapeHtml(playlist.id) + '">Salvar nome</button>' +
        '<button type="button" class="btn btn-danger" data-delete-playlist="' + escapeHtml(playlist.id) + '" ' +
        (playlist.id === "sertanejo" ? 'disabled title="Playlist padrão protegida"' : "") + ">Excluir</button>" +
        "</div></details></div></div>" +
        (songs.length
          ? '<details class="manager-playlist-tracks"><summary>Ver músicas e ordem</summary><button type="button" class="btn v5-sort-setlist" data-v5-sort="' + escapeHtml(playlist.id) + '">Organizar por capo / tom</button><div class="manager-playlist-songs">' + rows + "</div></details>"
          : '<p class="manager-playlist-empty">Playlist vazia</p>') +
        "</article>";
    }).join("");
  }

  function selectedFormPlaylistIds() {
    return [...document.querySelectorAll("#manager-song-playlists input[data-form-playlist]:checked")]
      .map(input => input.dataset.formPlaylist);
  }

  function renderSongPlaylistChoices(selectedIds = []) {
    const root = document.getElementById("manager-song-playlists");
    if (!root) return;
    const selected = new Set(selectedIds);
    root.innerHTML = playlists.map(playlist =>
      '<label class="manager-playlist-chip"><input type="checkbox" data-form-playlist="' + escapeHtml(playlist.id) +
      '" ' + (selected.has(playlist.id) ? "checked" : "") + '><span>' + escapeHtml(playlist.name) + "</span></label>"
    ).join("");
  }

  function playlistChanged(playlist) {
    playlist.updatedAt = new Date().toISOString();
    putValue("playlists", playlists).catch(error => console.error("Falha salvando playlists:", error));
    persist();
    renderLibrary();
    renderPlaylists();
  }

  function setSongPlaylistMembership(songId, playlistId, included) {
    const playlist = playlists.find(item => item.id === playlistId);
    if (!playlist || !state.songs.some(song => song.id === songId)) return;
    if (!Array.isArray(playlist.songIds)) playlist.songIds = [];
    const exists = playlist.songIds.includes(songId);
    if (included === exists) return;
    playlist.songIds = included
      ? [...playlist.songIds, songId]
      : playlist.songIds.filter(id => id !== songId);
    playlistChanged(playlist);
  }

  function createPlaylistFromSongForm() {
    const input = document.getElementById("manager-form-playlist-name");
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    const selected = new Set(selectedFormPlaylistIds());
    let playlist = playlists.find(item => item.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
    if (!playlist) {
      playlist = { id: randomId("playlist"), name: name.slice(0, 60), songIds: [], updatedAt: new Date().toISOString() };
      playlists.push(playlist);
      playlistChanged(playlist);
    }
    selected.add(playlist.id);
    renderSongPlaylistChoices([...selected]);
    input.value = "";
    toast("Playlist selecionada para esta música.");
  }

  function beginSongForm(song) {
    const form = document.getElementById("manager-song-form");
    const target = song && song.duplicateOf ? getMasterSong(song) : song;
    formCatalogSelection=window.CifraCatalog?.selectedMetadata(target?.catalog)||null;
    catalogController?.reset(target);
    form.reset();
    document.getElementById("manager-editing-id").value = target ? target.id : "";
    document.getElementById("manager-form-title").textContent = target ? "Editar música" : "Nova música";
    document.getElementById("manager-song-title").value = target ? target.title || "" : "";
    document.getElementById("manager-song-artist").value = target ? target.artist || "" : "";
    document.getElementById("manager-song-key").value = target ? target.keyOverride || target.origKey || "" : "";
    document.getElementById("manager-song-tag").value = target ? target.tag || "" : "";
    document.getElementById("manager-song-spotify").value = target ? target.spotifyUrl || "" : "";
    document.getElementById("manager-song-lyrics").value = target ? target.rawText || "" : "";
    document.getElementById("manager-form-playlist-name").value = "";
    document.getElementById("manager-import-raw").value = "";
    document.getElementById("manager-import-panel").classList.add("hidden");
    delete document.getElementById("manager-import-panel").dataset.importApplied;
    document.getElementById("manager-import-warning").classList.add("hidden");
    document.getElementById("manager-import-toggle").setAttribute("aria-expanded", "false");
    const rhythm = target && RHYTHMS[target.rhythm] ? target.rhythm : "B1";
    document.getElementById("manager-import-rhythm").value = rhythm;
    if(document.getElementById("manager-song-rhythm"))document.getElementById("manager-song-rhythm").value=rhythm;
    if(document.getElementById("manager-song-bpm"))document.getElementById("manager-song-bpm").value=target&&Number(target.bpm)>0?Number(target.bpm):90;
    renderSongPlaylistChoices(target ? playlists.filter(playlist => playlist.songIds.includes(target.id)).map(playlist => playlist.id) : []);
    formShift = target ? Number(target.extraShift) || 0 : 0;
    updateTransposeLabel();
    managerView("song-form");
    updateFormPreview();
  }

  function formSongCandidate() {
    const existingId = document.getElementById("manager-editing-id").value;
    const existing = existingId ? state.songs.find(song => song.id === existingId) : null;
    const title = document.getElementById("manager-song-title").value.trim();
    const artist = document.getElementById("manager-song-artist").value.trim();
    const key = document.getElementById("manager-song-key").value.trim();
    const spotifyInput = document.getElementById("manager-song-spotify").value.trim();
    const spotifyUrl = spotifyInput || spotifySearch({ title, artist });
    const catalog=window.CifraCatalog?.selectedMetadata(formCatalogSelection);
    const selectedCatalog=catalog&&window.CifraCatalog.normalize(catalog.title)===window.CifraCatalog.normalize(title)&&window.CifraCatalog.normalize(catalog.artist)===window.CifraCatalog.normalize(artist)?catalog:null;
    return {
      ...(existing || {}),
      id: existing ? existing.id : personalSongId(),
      track: existing ? existing.track : Math.max(0, ...state.songs.map(song => Number(song.track) || 0)) + 1,
      title,
      artist,
      album: selectedCatalog?.album || (existing ? existing.album || "Repertório pessoal" : "Repertório pessoal"),
      duration: selectedCatalog?.duration ? window.CifraCatalog.formatDuration(selectedCatalog.duration) : (existing ? existing.duration || "" : ""),
      catalog: selectedCatalog || undefined,
      refArtist: (existing && existing.artist === artist && existing.refArtist) || artist || "",
      cifraUrl: existing ? existing.cifraUrl || "" : "",
      spotifyUrl,
      tag: document.getElementById("manager-song-tag").value.trim(),
      origKey: key || (existing && existing.origKey) || (selectedCatalog?"":"C"),
      keyOverride: key || "",
      rhythm: RHYTHMS[document.getElementById("manager-song-rhythm")?.value] ? document.getElementById("manager-song-rhythm").value
        : (existing && RHYTHMS[existing.rhythm] ? existing.rhythm : "B1"),
      bpm: Number(document.getElementById("manager-song-bpm")?.value)>0 ? Math.max(30,Math.min(300,Number(document.getElementById("manager-song-bpm").value))) : existing && Number(existing.bpm) ? Number(existing.bpm) : 90,
      scope: existing ? existing.scope || "Pessoal" : "Pessoal",
      notes: existing ? existing.notes || "" : "Música do repertório pessoal",
      rawText: sanitizeV3Text(document.getElementById("manager-song-lyrics").value),
      capoMode: existing ? existing.capoMode || "auto" : "auto",
      manualCapo: existing ? Number(existing.manualCapo) || 0 : 0,
      extraShift: formShift,
      custom: existing ? Boolean(existing.custom) : true,
      updatedAt: new Date().toISOString()
    };
  }

  function updateTransposeLabel() {
    const label = document.getElementById("manager-transpose-label");
    if (label) label.textContent = formShift === 0 ? "Tom original" : (formShift > 0 ? "+" : "") + formShift + " semitom(ns)";
  }

  function updateFormPreview() {
    const root = document.getElementById("manager-song-preview");
    if (!root) return;
    const song = formSongCandidate();
    if (!song.rawText) {
      root.innerHTML = '<div class="manager-empty">A prévia com cifra aparece aqui assim que você colar o texto.</div>';
      return;
    }
    const processed = processSong(song, state.opts);
    root.innerHTML = '<div class="paper-frame">' + buildSongCardHtml(song, song, processed, 9.3, false) + "</div>";
  }

  function parseRawImport(rawText,expected=null) {
    const expanded = String(rawText || "").replace(/[\u200B\u200C\u200D\uFEFF\u2060]/g, "")
      .replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n")
      .split("\n").map(line => line.replace(/\t/g, "    "));
    const initial = expanded.map(line => line.trim()).filter(Boolean).slice(0, 12);
    const titleMatch = expanded.find(line => /^\s*(?:t[ií]tulo|m[uú]sica)\s*:/i.test(line));
    const artistMatch = expanded.find(line => /^\s*(?:artista|int[eé]rprete|cantor(?:a)?)\s*:/i.test(line));
    const keyMatch = expanded.find(line => /^\s*(?:tom|tonalidade)\s*:/i.test(line));
    let title = titleMatch ? titleMatch.replace(/^\s*(?:t[ií]tulo|m[uú]sica)\s*:\s*/i, "").trim() : "";
    let artist = artistMatch ? artistMatch.replace(/^\s*(?:artista|int[eé]rprete|cantor(?:a)?)\s*:\s*/i, "").trim() : "";
    let key = keyMatch && keyMatch.match(/([A-G](?:#|b)?m?)(?=\s|$|[),])/i) ? keyMatch.match(/([A-G](?:#|b)?m?)(?=\s|$|[),])/i)[1] : "";
    const metadata = /^(?:t[ií]tulo|m[uú]sica|artista|int[eé]rprete|cantor(?:a)?|tom|tonalidade|capotraste|composi[cç][aã]o)\s*:/i;
    const section = /^\s*\[[^\]]+\]\s*$/;
    const menuOrPromo = /^(?:cifra club|buscar|entrar|cadastre-se|criar conta|in[ií]cio|mais cifras|outras cifras|ver todas|tom:|capotraste:|composi[cç][aã]o:|revisar composi[cç][aã]o|cifra verificada|aprenda a tocar|como tocar|aula de viol[aã]o|letra e m[uú]sica|an[uú]ncio|publicidade|compartilhar|facebook|instagram|youtube|spotify|letras\.|www\.|https?:\/\/|©|todos os direitos reservados)/i;
    const tabOrInstruction = /^(?:[EADGB]\|[-0-9hbp~/\\^x()*\s|]+|e\|[-0-9hbp~/\\^x()*\s|]+|(?:solo|tablatura|tab)\s*:)/i;
    let lines = expanded.filter(line => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (metadata.test(trimmed)) return false;
      if (/^intro\s*:\s*$/i.test(trimmed)) return false;
      if (menuOrPromo.test(trimmed) || tabOrInstruction.test(trimmed)) return false;
      if (/^(?:[↓↑×x\s]{5,}|p\.m\.|frase\s*[34])$/i.test(trimmed)) return false;
      if (isTabLine(trimmed)) return false;
      return true;
    });
    const firstSection = lines.findIndex(line => section.test(line));
    const headerCandidates = (firstSection < 0 ? lines : lines.slice(0, firstSection))
      .map(line => line.trim())
      .filter(line => line && !isChordLine(line) && !metadata.test(line) && !menuOrPromo.test(line));
    const inferredHeader = new Set();
    if(expected&&window.CifraCatalog){
      // In a selected recording do not mistake the first lines of lyrics for
      // metadata; strip only exact known title/artist from the header.
      const names=[expected.title,expected.artist].filter(Boolean).map(window.CifraCatalog.normalize);
      for(const candidate of headerCandidates.slice(0,2))if(names.includes(window.CifraCatalog.normalize(candidate)))inferredHeader.add(candidate);
      title=expected.title;artist=expected.artist;
    }else{
      if (!title && headerCandidates.length) title = headerCandidates[0].replace(/^\[|\]$/g, "");
      const artistCandidateIndex = titleMatch ? 0 : 1;
      if (!artist && headerCandidates[artistCandidateIndex]) artist = headerCandidates[artistCandidateIndex];
      let inferredIndex = 0;
      if (!titleMatch && headerCandidates[inferredIndex]) inferredHeader.add(headerCandidates[inferredIndex++]);
      if (!artistMatch && headerCandidates[inferredIndex]) inferredHeader.add(headerCandidates[inferredIndex]);
    }
    if (inferredHeader.size) {
      lines = lines.filter((line, index) => {
        if (firstSection >= 0 && index >= firstSection) return true;
        return !inferredHeader.has(line.trim());
      });
    }
    if (!key) {
      const detected = expanded.join("\n").match(/(?:tom|tonalidade)\s*:\s*([A-G](?:#|b)?m?)/i);
      if (detected) key = detected[1];
    }
    lines = lines.map(line => line.replace(/[ \t]+$/, ""));
    const clean = sanitizeV3Text(lines.join("\n"));
    const lower = expanded.join("\n").toLocaleLowerCase("pt-BR");
    const rhythmMetadata = expanded.find(line=>/^\s*(?:batida|ritmo|compasso)\s*:/i.test(line));
    const hint = String(rhythmMetadata || "").toLocaleLowerCase("pt-BR");
    const explicitRhythm = hint.match(/\b(b[1-4])\b/);
    // Only explicit user-supplied rhythm metadata suggests a generic practice
    // pulse. Never infer from a song's title or lyrics.
    const rhythm = explicitRhythm ? explicitRhythm[1].toUpperCase() :
      /\b(vaneira|vanera|vaner[aã]o|abafad[oa])\b/.test(hint) ? "B4" :
      /\b(guar[aâ]nia|guarania|valsa)\b|3\s*\/\s*4/.test(hint) ? "B2" :
      /\b(pop|animad[oa])\b/.test(hint) ? "B3" : /\b(balada)\b/.test(hint) ? "B1" : "";
    return { title, artist, key, clean, rhythm, sourceLines: initial.length };
  }

  function updateImportPreview() {
    const text = document.getElementById("manager-song-lyrics").value;
    const original = document.getElementById("manager-import-original");
    const zero = document.getElementById("manager-import-zero");
    const warning = document.getElementById("manager-import-warning");
    if (!text.trim()) {
      original.textContent = "";
      zero.textContent = "";
      warning.classList.add("hidden");
      return;
    }
    const song = formSongCandidate();
    const processed = processSong({ ...song, capoMode: "auto" }, state.opts);
    original.textContent = song.rawText;
    zero.textContent = processed.lines.map(line => line.text).join("\n") +
      "\n\nCapo sugerido: " + processed.capo + " · Forma " + processed.shapedKey +
      (processed.barres.length ? "\nPestanas restantes: " + processed.barres.join(", ") : "\nZero pestana");
    if (processed.barres.length) {
      warning.textContent = "Restam pestanas (" + processed.barres.join(", ") + "). Uma modulação ou acorde fora do conjunto aberto pode impedir o capo de zerar todas as posições; a harmonia original foi preservada.";
      warning.classList.remove("hidden");
    } else {
      warning.classList.add("hidden");
    }
  }

  function applyRawImport() {
    const raw = document.getElementById("manager-import-raw").value;
    if (!raw.trim()) {
      document.getElementById("manager-import-raw").focus();
      return;
    }
    const parsed = parseRawImport(raw,formCatalogSelection);
    if (!parsed.clean) {
      toast("Não encontrei cifra aproveitável no texto colado.");
      return;
    }
    if (parsed.title) document.getElementById("manager-song-title").value = parsed.title;
    if (parsed.artist) document.getElementById("manager-song-artist").value = parsed.artist;
    if (parsed.key) document.getElementById("manager-song-key").value = parsed.key;
    document.getElementById("manager-song-lyrics").value = parsed.clean;
    // Keep the user's current selection when importing over an existing chart.
    if(parsed.rhythm && !document.getElementById("manager-editing-id").value){
      document.getElementById("manager-import-rhythm").value=parsed.rhythm;
      if(document.getElementById("manager-song-rhythm"))document.getElementById("manager-song-rhythm").value=parsed.rhythm;
    }
    const panel = document.getElementById("manager-import-panel");
    panel.dataset.importApplied = "true";
    updateFormPreview();
    updateImportPreview();
    toast("Cifra limpa e prévia atualizada.");
  }

  function saveSong(openAfterSave) {
    const form = document.getElementById("manager-song-form");
    if (!form.reportValidity()) return;
    const song = formSongCandidate();
    if(!document.getElementById("manager-editing-id").value&&song.catalog){
      const same=window.CifraCatalog?.findExisting(song.catalog,state.songs);
      if(same){toast("Esta gravação já está no seu repertório.");beginSongForm(same);return;}
    }
    const selectedPlaylists = new Set(selectedFormPlaylistIds());
    const index = state.songs.findIndex(item => item.id === song.id);
    if (index >= 0) state.songs[index] = song;
    else state.songs.push(song);
    let playlistMembershipChanged = false;
    playlists.forEach(playlist => {
      const current = Array.isArray(playlist.songIds) ? playlist.songIds : [];
      // Editing tempo/lyrics must not move a song already in a setlist.
      const included = selectedPlaylists.has(playlist.id);
      const next = included
        ? (current.includes(song.id) ? current.slice() : [...current, song.id])
        : current.filter(id => id !== song.id);
      if (next.length !== current.length || next.some((id, itemIndex) => id !== current[itemIndex])) {
        playlist.songIds = next;
        playlist.updatedAt = new Date().toISOString();
        playlistMembershipChanged = true;
      }
    });
    if (playlistMembershipChanged) {
      putValue("playlists", playlists).catch(error => console.error("Falha salvando playlists da música:", error));
    }
    state.selectedId = song.id;
    saveState();
    renderSidebar();
    renderLibrary();
    renderPlaylists();
    toast("Música salva neste aparelho.");
    if (openAfterSave) openSong(song.id);
    else managerView("library");
  }

  function deletePersonalSong(songId) {
    const song = state.songs.find(item => item.id === songId);
    if (!song || !song.custom || !window.confirm('Excluir "' + song.title + '" deste aparelho?')) return;
    if (currentGuideAudioSongId === songId) stopGuidePlayback();
    if (currentGuideRecorder && currentGuideSongId === songId) stopGuideRecording();
    state.songs = state.songs.filter(item => item.id !== songId);
    playlists.forEach(playlist => {
      const next = (Array.isArray(playlist.songIds) ? playlist.songIds : []).filter(id => id !== songId);
      if (next.length !== (playlist.songIds || []).length) {
        playlist.songIds = next;
        playlist.updatedAt = new Date().toISOString();
      }
    });
    if (state.selectedId === songId) state.selectedId = INITIAL_SONGS[0].id;
    if (playbackContext) {
      playbackContext = null;
      syncPlaylistPlayback();
    }
    saveState();
    putValue("playlists", playlists).catch(error => console.error("Falha salvando playlists após excluir música:", error));
    deleteAudio(songId).catch(error => console.error("Falha excluindo guia de áudio:", error));
    media()?.deleteSong(songId).catch(error=>console.warn("Não foi possível excluir mídia local:",error));
    renderSidebar();
    renderLibrary();
    renderPlaylists();
    toast("Música excluída deste aparelho.");
  }

  function openSong(songId, playlistId = "", playlistIndex = -1) {
    const song = state.songs.find(item => item.id === songId);
    if (!song) return;
    state.selectedId = song.id;
    playbackContext = playlistId ? { playlistId, index: playlistIndex } : null;
    saveState();
    if (playbackContext) {
      const playlist = playlists.find(item => item.id === playlistId);
      if (playlist) playbackContext.index = playlist.songIds.indexOf(song.id);
    }
    v3PreviousCapo = null;
    rememberLastPlayed(song);
    setStageView();
    renderSidebar();
    syncPlaylistPlayback();
  }

  function rememberLastPlayed(song = getSong(state.selectedId)) {
    if (!song) return;
    const activePlaylist = playbackContext && playlists.find(item => item.id === playbackContext.playlistId);
    const songPosition = activePlaylist
      ? Math.max(0, activePlaylist.songIds.indexOf(song.id)) + 1
      : Math.max(0, state.songs.findIndex(item => item.id === song.id)) + 1;
    try {
      localStorage.setItem(HOME_LAST_KEY, JSON.stringify({
        songId: song.id,
        playlistId: activePlaylist ? activePlaylist.id : "",
        playlistName: activePlaylist ? activePlaylist.name : "",
        position: songPosition,
        total: activePlaylist ? activePlaylist.songIds.length : state.songs.length,
        updatedAt: Date.now()
      }));
    } catch (error) {
      console.warn("Não foi possível salvar a última música tocada:", error);
    }
  }

  function currentPlaylistSongs() {
    if (!playbackContext) return null;
    const playlist = playlists.find(item => item.id === playbackContext.playlistId);
    if (!playlist) return null;
    return playlist.songIds.map(id => state.songs.find(song => song.id === id)).filter(Boolean);
  }

  function syncPlaylistPlayback() {
    if(document.body.classList.contains("manager-stage-active")&&currentLocalPreviewSong&&![...document.querySelectorAll("[data-stage-preview]")].some(button=>button.dataset.stagePreview===currentLocalPreviewSong))stopLocalPreview();
    if (currentGuideRecorder && currentGuideSongId !== state.selectedId) stopGuideRecording();
    if (currentGuideAudio && currentGuideAudioSongId !== state.selectedId) stopGuidePlayback();
    const bar = document.getElementById("manager-playlist-playback");
    const sequence = currentPlaylistSongs();
    if (!bar || !playbackContext || !sequence || !sequence.length || document.body.classList.contains("manager-home-active")) {
      if (bar) bar.classList.add("hidden");
      document.body.classList.remove("playlist-playing");
      return;
    }
    const index = Math.max(0, sequence.findIndex(song => song.id === state.selectedId));
    playbackContext.index = index;
    const playlist = playlists.find(item => item.id === playbackContext.playlistId);
    const playbackSignature = JSON.stringify([playbackContext.playlistId, index, sequence.length, playlist?.name || ""]);
    if (bar.dataset.signature !== playbackSignature) {
      bar.dataset.signature = playbackSignature;
      bar.innerHTML = '<button type="button" class="btn" data-playlist-step="-1" ' + (index <= 0 ? "disabled" : "") + '>‹ Anterior</button>' +
        '<span class="manager-playlist-position">' + (index + 1) + "/" + sequence.length + '</span>' +
        '<button type="button" class="btn btn-primary" data-playlist-step="1" ' + (index >= sequence.length - 1 ? "disabled" : "") + '>Próxima ›</button>' +
        '<small>' + escapeHtml(playlist ? playlist.name : "") + "</small>";
    }
    bar.classList.remove("hidden");
    document.body.classList.add("playlist-playing");
  }

  function movePlaylistSong(playlistId, songId, direction) {
    const playlist = playlists.find(item => item.id === playlistId);
    if (!playlist) return;
    const index = playlist.songIds.indexOf(songId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= playlist.songIds.length) return;
    [playlist.songIds[index], playlist.songIds[next]] = [playlist.songIds[next], playlist.songIds[index]];
    playlistChanged(playlist);
  }

  function toggleStageMode() {
    stageModeActive = !stageModeActive;
    document.body.classList.toggle("stage-live", stageModeActive);
    document.querySelectorAll(".manager-stage-mode").forEach(button => {
      button.classList.toggle("is-running", stageModeActive);
      button.setAttribute("aria-pressed", String(stageModeActive));
    });
    if (stageModeActive) requestV3WakeLock();
    else if (v3WakeLock) {
      v3WakeLock.release().catch(error => console.warn("Falha liberando Screen Wake Lock:", error));
      v3WakeLock = null;
    }
    updateV3Mini();
  }

  function stageSongFromCard(card) {
    const label = card.querySelector(".tag-id");
    const match = label && label.textContent.match(/\[([^\]]+)\]/);
    const display = match ? state.songs.find(song => song.id === match[1]) : getSong(state.selectedId);
    return display ? getMasterSong(display) : null;
  }

  function syncStageScrollAction() {
    const scroll = document.getElementById("stage-scroll");
    const action = document.querySelector(".manager-stage-scroll");
    if (!scroll || !action) return;
    const running = scroll.classList.contains("is-running");
    action.classList.toggle("is-running", running);
    const label = running ? "Pausar rolagem" : "Rolar";
    if (action.textContent !== label) action.textContent = label;
  }

  function injectAudioGuide(card, song) {
    if (card.querySelector(".manager-audio-guide")) return;
    const sheet = card.querySelector(".sheet-card");
    const header = sheet && sheet.querySelector(".sheet-card-header");
    if (!header) return;
    const guide = document.createElement("details");
    guide.className = "manager-audio-guide";
    guide.dataset.songId = song.id;
    guide.setAttribute("aria-label", "Guia de áudio da música");
    guide.innerHTML = '<summary aria-label="Abrir gravador de guia"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4m-4 0h8"/></svg><span>Guia</span></summary>' +
      '<div class="manager-guide-controls"><small>Guia de áudio · até 15 s</small>' +
      '<button type="button" class="btn btn-primary" data-guide-action="record" data-song-id="' + escapeHtml(song.id) + '">Gravar guia</button>' +
      '<button type="button" class="btn" data-guide-action="play" data-song-id="' + escapeHtml(song.id) + '" disabled>Ouvir</button>' +
      '<button type="button" class="btn" data-guide-action="delete" data-song-id="' + escapeHtml(song.id) + '" disabled>Excluir</button></div>';
    const preview = sheet.querySelector(".preview-strip");
    (preview || header).insertAdjacentElement("afterend", guide);
    getAudio(song.id).then(record => {
      if (!guide.isConnected) return;
      const play = guide.querySelector('[data-guide-action="play"]');
      const remove = guide.querySelector('[data-guide-action="delete"]');
      play.disabled = !record;
      remove.disabled = !record;
      guide.querySelector("small").textContent = record ? "Guia gravado · até 15 s" : "Guia de áudio · até 15 s";
    }).catch(error => {
      console.error("Falha verificando o guia de áudio:", error);
      guide.querySelector("small").textContent = "Armazenamento de áudio indisponível";
    });
  }

  function injectStageTools() {
    const root = document.getElementById("stage-root");
    if (!root) return;
    const toolbar = root.querySelector(".stage-toolbar");
    if (toolbar && !toolbar.querySelector(".manager-stage-actions")) {
      const actions = document.createElement("div");
      actions.className = "manager-stage-actions";
      actions.innerHTML = '<button type="button" data-stage-action="back"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>Voltar</button>' +
        '<div class="stage-counter"><span class="stage-position">1</span><button type="button" class="stage-wake-dot" data-stage-action="wake-status" aria-label="Tela não está bloqueada" title="Tela não está bloqueada"></button></div>' +
        '<button type="button" data-stage-action="edit" aria-label="Editar música" title="Editar música"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16.5-.8 4.3 4.3-.8L19.8 7.7a2.1 2.1 0 0 0-3-3L4 16.5Z"/><path d="m14.8 6.7 3 3"/></svg></button>' +
        '<details class="stage-more-menu"><summary aria-label="Mais controles" title="Mais controles">•••</summary><div class="stage-more-panel">' +
        '<div class="stage-switch-holder"></div>' +
        '<button type="button" data-stage-action="countdown" aria-pressed="true">Contagem 3 · 2 · 1: ligada</button>' +
        '<button type="button" class="manager-stage-mode" data-stage-action="mode"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 8l14 8M5 16l14-8"/></svg>Manter tela acesa</button>' +
          '<button type="button" data-stage-action="favorite">☆ Favoritar</button>' +
        '<button type="button" data-stage-action="v5-tuner">Afinador</button><button type="button" data-stage-action="v5-practice">Modo ensaio</button><button type="button" data-stage-action="v5-metronome">Metrônomo</button>' +
        '<div class="stage-font-tools"><button type="button" data-stage-action="font-down">Fonte A−</button><button type="button" data-stage-action="font-up">Fonte A+</button></div>' +
        '<button type="button" data-stage-action="chords">Mostrar / ocultar acordes</button>' +
        '<button type="button" data-global-action="theme">Tema</button>' +
        '<a data-stage-action="spotify" target="_blank" rel="noopener"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M7 10c4-1 8-.5 11 1M8 13c3-.7 6-.3 9 .9M9 16c2-.4 4-.1 6 .7"/></svg>Spotify / extras</a>' +
        '</div></details>';
      const countdownAction = actions.querySelector('[data-stage-action="countdown"]');
      const countdownEnabled = !window.CifraStageScroll || window.CifraStageScroll.isCountdownEnabled();
      countdownAction.setAttribute("aria-pressed", String(countdownEnabled));
      countdownAction.textContent = "Contagem 3 · 2 · 1: " + (countdownEnabled ? "ligada" : "desligada");
      const currentSong = getSong(state.selectedId);
      actions.querySelector('[data-stage-action="spotify"]').href = currentSong && currentSong.spotifyUrl || spotifySearch(currentSong || { title: "", artist: "" });
      toolbar.appendChild(actions);
      const stageSwitch = toolbar.querySelector(".stage-switch");
      const switchHolder = actions.querySelector(".stage-switch-holder");
      if (stageSwitch && switchHolder) switchHolder.appendChild(stageSwitch);
    }
    const activeSong = getSong(state.selectedId);
    const favoriteAction = toolbar && toolbar.querySelector('[data-stage-action="favorite"]');
    if (favoriteAction && activeSong) {
      const label = activeSong.favorite ? "★ Favorita" : "☆ Favoritar";
      if (favoriteAction.textContent !== label) favoriteAction.textContent = label;
    }
    syncStageScrollAction();
    root.querySelectorAll(".stage-card").forEach(card => {
      const body = card.querySelector(".sheet-body");
      if (body) {
        body.style.removeProperty("font-size");
        const baseFontSize = parseFloat(getComputedStyle(body).fontSize);
        const availableWidth = body.clientWidth;
        const widestChordLine = Array.from(body.querySelectorAll(".cif-chord-positioned"))
          .reduce((width, line) => Math.max(width, line.scrollWidth), 0);
        if (availableWidth > 0 && widestChordLine > availableWidth) {
          body.style.setProperty("font-size", (baseFontSize * availableWidth / widestChordLine) + "px", "important");
        }
      }
      const song = stageSongFromCard(card);
      if (song) injectAudioGuide(card, song);
      const displayId=card.querySelector(".tag-id")?.textContent.match(/\[([^\]]+)\]/)?.[1]||state.selectedId;
      const displaySong=getSong(displayId);
      const header=card.querySelector(".sheet-card-header");
      if(header&&displaySong&&!card.querySelector("[data-stage-preview]")){
        const wrapper=document.createElement("div");wrapper.className="v61-stage-media";
        const picture=document.createElement("span");picture.className="v6-song-cover v61-stage-cover";picture.setAttribute("aria-hidden","true");picture.innerHTML='<svg viewBox="0 0 24 24" class="ui-icon"><path d="M9 18V6l12-3v12M9 18c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2zm12-3c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2z"/></svg>';
        const button=document.createElement("button");button.type="button";button.className="v61-stage-preview";button.dataset.stagePreview=displaySong.id;
        button.textContent="Prévia da faixa";button.setAttribute("aria-pressed","false");button.title="Ouvir original ou prévia salva";
        const manage=document.createElement("button");manage.type="button";manage.className="v61-stage-preview";manage.dataset.stageMediaManage=displaySong.id;manage.textContent="Capa / mídia";
        wrapper.append(picture,button,manage);header.append(wrapper);
        media()?.hydrateCover(picture,displaySong);
      }
      const sheet = card.querySelector(".sheet-card");
      const strip = sheet && sheet.querySelector(".sheet-chords-strip");
      if (strip && !strip.closest(".stage-chords-details")) {
        const details = document.createElement("details");
        details.className = "stage-chords-details";
        details.innerHTML = "<summary>Acordes</summary>";
        strip.before(details);
        details.appendChild(strip);
      }
      const preview = sheet && sheet.querySelector(".preview-strip");
      const guide = sheet && sheet.querySelector(".manager-audio-guide");
      if (preview && guide && !sheet.querySelector(".stage-audio-tools")) {
        const tools = document.createElement("div");
        tools.className = "stage-audio-tools";
        preview.before(tools);
        tools.append(preview, guide);
      }
    });
    updateV3Mini();
    syncPlaylistPlayback();
  }

  function stopGuideRecording() {
    clearTimeout(currentGuideTimer);
    currentGuideTimer = 0;
    if (currentGuideRecorder && currentGuideRecorder.state !== "inactive") currentGuideRecorder.stop();
  }

  async function recordGuide(songId, button) {
    stopLocalPreview();
    if (currentGuideRecorder && currentGuideSongId === songId) {
      stopGuideRecording();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast("Gravação indisponível. Abra o app por HTTPS ou localhost e permita o microfone.");
      return;
    }
    try {
      await openDatabase();
    } catch (error) {
      console.error("IndexedDB indisponível para salvar o guia:", error);
      toast("O armazenamento local de áudio não está disponível.");
      return;
    }
    if (guideStartPending || currentGuideRecorder) {
      toast("A gravação anterior está finalizando. Tente novamente em instantes.");
      return;
    }
    stopGuidePlayback();
    guideStartPending = true;
    const requestGeneration = ++guideRequestGeneration;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (requestGeneration !== guideRequestGeneration) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      currentGuideStream = stream;
      const mimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type))
        : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks = [];
      currentGuideRecorder = recorder;
      currentGuideStream = stream;
      currentGuideSongId = songId;
      button.textContent = "Parar gravação";
      button.classList.add("manager-audio-recording");
      const startedAt = Date.now();
      const ticker = setInterval(() => {
        if (recorder.state === "recording") button.textContent = "Parar · " + Math.min(15, Math.floor((Date.now() - startedAt) / 1000)) + "/15 s";
      }, 250);
      recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onerror = event => {
        clearInterval(ticker);
        console.error("Falha no MediaRecorder:", event.error || event);
        toast("Falha ao gravar o guia de áudio.");
      };
      recorder.onstop = async () => {
        clearInterval(ticker);
        clearTimeout(currentGuideTimer);
        stream.getTracks().forEach(track => track.stop());
        currentGuideRecorder = null;
        currentGuideStream = null;
        currentGuideSongId = "";
        button.textContent = "Gravar guia";
        button.classList.remove("manager-audio-recording");
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) return;
        try {
          const updatedAt = new Date().toISOString();
          await putAudio(songId, blob, updatedAt);
          const song = state.songs.find(item => item.id === songId);
          if (song) {
            song.audioUpdatedAt = updatedAt;
            song.audioDeletedAt = "";
            markSongUpdated(song);
            saveState();
          }
          injectStageTools();
          toast("Guia de áudio salvo offline.");
        } catch (error) {
          console.error("Falha salvando guia de áudio:", error);
          toast("Não foi possível salvar o guia neste aparelho.");
        }
      };
      recorder.start(250);
      currentGuideTimer = setTimeout(() => stopGuideRecording(), 15000);
    } catch (error) {
      if (currentGuideStream && !currentGuideRecorder) {
        currentGuideStream.getTracks().forEach(track => track.stop());
        currentGuideStream = null;
      }
      console.error("Não foi possível acessar o microfone:", error);
      toast("A gravação precisa de permissão de microfone e HTTPS ou localhost.");
    } finally {
      guideStartPending = false;
    }
  }

  async function playGuide(songId) {
    stopLocalPreview();
    if(currentGuideAudioSongId===songId&&currentGuideAudio){const player=currentGuideAudio;const playing=!player.paused;if(playing)player.pause();else await player.play().catch(()=>toast("Não foi possível retomar o guia."));document.querySelectorAll(".manager-audio-guide").forEach(guide=>{if(guide.dataset.songId===songId){const b=guide.querySelector('[data-guide-action="play"]');if(b)b.textContent=player.paused?"Ouvir":"Pausar";}});updateLibraryPreviewButtons();return;}
    try {
      const request=++guidePlaybackToken;
      const record = await getAudio(songId);
      if(request!==guidePlaybackToken)return;
      if (!record) {
        toast("Não há guia gravado para esta música.");
        injectStageTools();
        return;
      }
      stopGuidePlayback();
      window.CifraAudioPreview?.stop?.();
      window.CifraAudio?.setSessionType("playback");
      currentGuideUrl = URL.createObjectURL(record.blob);
      currentGuideAudio = new Audio(currentGuideUrl);
      const player=currentGuideAudio;
      const controls=[...document.querySelectorAll(".manager-audio-guide")].filter(el=>el.dataset.songId===songId);
      for(const guide of controls){const button=guide.querySelector('[data-guide-action="play"]');if(button)button.textContent="Pausar";let progress=guide.querySelector(".v5-guide-progress");if(!progress){progress=document.createElement("progress");progress.className="v5-guide-progress";progress.max=1;progress.value=0;guide.querySelector(".manager-guide-controls")?.append(progress);}player.addEventListener("timeupdate",()=>{if(Number.isFinite(player.duration)&&player.duration>0)progress.value=player.currentTime/player.duration});player.addEventListener("ended",()=>{if(button)button.textContent="Ouvir";progress.value=0});}
      currentGuideAudioSongId = songId;
      currentGuideAudio.onended = () => {
        currentGuideAudio = null;
        URL.revokeObjectURL(currentGuideUrl);
        currentGuideUrl = "";
        currentGuideAudioSongId = "";
        updateLibraryPreviewButtons();
      };
      await currentGuideAudio.play();
      updateLibraryPreviewButtons();
    } catch (error) {
      console.error("Falha reproduzindo guia:", error);
      stopGuidePlayback();
      toast("Não foi possível reproduzir o guia de áudio.");
    }
  }

  async function removeGuide(songId) {
    if (!window.confirm("Excluir o guia de áudio desta música?")) return;
    try {
      if (currentGuideAudioSongId === songId) stopGuidePlayback();
      await deleteAudio(songId);
      const song = state.songs.find(item => item.id === songId);
      if (song) {
        song.audioDeletedAt = new Date().toISOString();
        song.audioUpdatedAt = "";
        song.audioPath = "";
        markSongUpdated(song);
        saveState();
      }
      injectStageTools();
      toast("Guia de áudio excluído.");
    } catch (error) {
      console.error("Falha excluindo guia:", error);
      toast("Não foi possível excluir o guia de áudio.");
    }
  }

  async function supabaseFetch(path, options = {}) {
    const baseUrl = syncConfig.url.replace(/\/+$/, "");
    const token = await accessToken();
    const response = await fetch(baseUrl + path, {
      ...options,
      headers: {
        apikey: syncConfig.anonKey,
        Authorization: "Bearer " + token,
        ...(options.body instanceof Blob ? { "Content-Type": options.body.type || "application/octet-stream" } : {}),
        ...(options.headers || {})
      }
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error("Supabase " + response.status + ": " + (detail || response.statusText));
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async function accessToken() {
    if (!authSession || !authSession.access_token) throw new Error("Conecte-se à conta Supabase antes de sincronizar.");
    if (Number(authSession.expires_at) * 1000 > Date.now() + 60000) return authSession.access_token;
    if (!authSession.refresh_token) throw new Error("Sessão expirada. Conecte-se novamente.");
    const response = await fetch(syncConfig.url.replace(/\/+$/, "") + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: syncConfig.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: authSession.refresh_token })
    });
    if (!response.ok) throw new Error("A sessão Supabase expirou. Faça login novamente.");
    authSession = await response.json();
    authSession.expires_at = authSession.expires_at || Math.floor(Date.now() / 1000) + authSession.expires_in;
    await putValue("session", authSession);
    return authSession.access_token;
  }

  async function uploadGuide(song, userId, audioRecord, remoteRow) {
    const remoteTime = Date.parse(remoteRow && remoteRow.audio_updated_at || "") || 0;
    const localTime = Date.parse(audioRecord.updatedAt || song.audioUpdatedAt || "") || 0;
    if (remoteRow && remoteRow.audio_path && localTime <= remoteTime) return remoteRow.audio_path;
    const extension = /mp4/i.test(audioRecord.blob.type) ? "m4a" : /mpeg|mp3/i.test(audioRecord.blob.type) ? "mp3" : /wav/i.test(audioRecord.blob.type) ? "wav" : /ogg/i.test(audioRecord.blob.type) ? "ogg" : "webm";
    const objectPath = userId + "/" + song.id + "." + extension;
    await supabaseFetch("/storage/v1/object/audio-guides/" + objectPath.split("/").map(encodeURIComponent).join("/"), {
      method: "POST",
      headers: { "x-upsert": "true", "Content-Type": audioRecord.blob.type || "application/octet-stream" },
      body: audioRecord.blob
    });
    return objectPath;
  }

  async function restoreGuide(song, userId) {
    if (!song.audioPath || await getAudio(song.id)) return;
    const objectPath = song.audioPath.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(syncConfig.url.replace(/\/+$/, "") + "/storage/v1/object/authenticated/audio-guides/" + objectPath, {
      headers: { apikey: syncConfig.anonKey, Authorization: "Bearer " + await accessToken() }
    });
    if (!response.ok) throw new Error("Falha baixando áudio (" + response.status + ").");
    await putAudio(song.id, await response.blob(), song.audioUpdatedAt || song.updatedAt);
  }

  async function syncSongs(userId) {
    const rows = await supabaseFetch("/rest/v1/songs?select=id,data,updated_at,audio_path,audio_updated_at", { method: "GET" }) || [];
    const remoteById = new Map(rows.map(row => [row.id, row]));
    const audioRecords = await getAllAudio();
    const audioById = new Map(audioRecords.map(record => [record.songId, record]));
    const toPush = [];
    let changed = false;
    for (const row of rows) {
      const localIndex = state.songs.findIndex(song => song.id === row.id);
      const local = localIndex >= 0 ? state.songs[localIndex] : null;
      const remoteTime = Date.parse(row.updated_at || "") || 0;
      const localTime = Date.parse(local && local.updatedAt || "") || 0;
      if (!local || remoteTime > localTime) {
        const restored = { ...(local || {}), ...(row.data || {}), id: row.id, updatedAt: row.updated_at, audioPath: row.audio_path || "" };
        if (localIndex >= 0) state.songs[localIndex] = restored;
        else state.songs.push(restored);
        changed = true;
      }
    }
    for (const song of state.songs) {
      const remote = remoteById.get(song.id);
      const remoteTime = Date.parse(remote && remote.updated_at || "") || 0;
      const localTime = Date.parse(song.updatedAt || "") || 0;
      if (remote && remoteTime > localTime) continue;
      const audio = audioById.get(song.id);
      let audioPath = song.audioPath || (remote && remote.audio_path) || "";
      if (audio && (!remote || (Date.parse(audio.updatedAt || "") || 0) > (Date.parse(remote.audio_updated_at || "") || 0))) {
        audioPath = await uploadGuide(song, userId, audio, remote);
        song.audioPath = audioPath;
        song.audioUpdatedAt = audio.updatedAt;
      } else if (song.audioDeletedAt && remote && remote.audio_path &&
        (Date.parse(song.audioDeletedAt) || 0) > (Date.parse(remote.audio_updated_at || "") || 0)) {
        await supabaseFetch("/storage/v1/object/audio-guides/" + remote.audio_path.split("/").map(encodeURIComponent).join("/"), { method: "DELETE" });
        audioPath = "";
      }
      if (!remote || localTime > remoteTime || audioPath !== (remote && remote.audio_path || "")) {
        const updatedAt = song.updatedAt || new Date().toISOString();
        song.updatedAt = updatedAt;
        toPush.push({
          user_id: userId,
          id: song.id,
          data: { ...song },
          updated_at: updatedAt,
          audio_path: audioPath || null,
          audio_updated_at: song.audioUpdatedAt || null
        });
      }
      if (remote && remote.audio_path && (!audio || (Date.parse(remote.audio_updated_at || "") || 0) > (Date.parse(audio && audio.updatedAt || "") || 0))) {
        song.audioPath = remote.audio_path;
        song.audioUpdatedAt = remote.audio_updated_at || "";
        await restoreGuide(song, userId);
      }
    }
    if (toPush.length) {
      await supabaseFetch("/rest/v1/songs?on_conflict=user_id,id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal", "Content-Type": "application/json" },
        body: JSON.stringify(toPush)
      });
    }
    if (changed || toPush.length) {
      suppressNextPersistSync = true;
      applyingRemote = true;
      saveState();
      applyingRemote = false;
    }
  }

  async function syncPlaylists(userId) {
    const remoteLists = await supabaseFetch("/rest/v1/playlists?select=id,name,updated_at", { method: "GET" }) || [];
    const remoteItems = await supabaseFetch("/rest/v1/playlist_songs?select=playlist_id,song_id,position", { method: "GET" }) || [];
    const itemsByPlaylist = new Map();
    remoteItems.forEach(item => {
      if (!itemsByPlaylist.has(item.playlist_id)) itemsByPlaylist.set(item.playlist_id, []);
      itemsByPlaylist.get(item.playlist_id).push(item);
    });
    const remoteMap = new Map(remoteLists.map(list => [list.id, list]));
    const localMap = new Map(playlists.map(list => [list.id, list]));
    for (const remote of remoteLists) {
      const local = localMap.get(remote.id);
      const remoteTime = Date.parse(remote.updated_at || "") || 0;
      const localTime = Date.parse(local && local.updatedAt || "") || 0;
      if (!local || remoteTime > localTime) {
        const songIds = (itemsByPlaylist.get(remote.id) || []).sort((a, b) => a.position - b.position).map(item => item.song_id);
        const imported = { id: remote.id, name: remote.name, songIds, updatedAt: remote.updated_at };
        const index = playlists.findIndex(list => list.id === remote.id);
        if (index >= 0) playlists[index] = imported;
        else playlists.push(imported);
      }
    }
    const listsToPush = playlists.filter(list => {
      const remote = remoteMap.get(list.id);
      return !remote || (Date.parse(list.updatedAt || "") || 0) > (Date.parse(remote.updated_at || "") || 0);
    });
    if (listsToPush.length) {
      await supabaseFetch("/rest/v1/playlists?on_conflict=user_id,id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal", "Content-Type": "application/json" },
        body: JSON.stringify(listsToPush.map(list => ({
          user_id: userId, id: list.id, name: list.name, updated_at: list.updatedAt || new Date().toISOString()
        })))
      });
      for (const list of listsToPush) {
        await supabaseFetch("/rest/v1/playlist_songs?playlist_id=eq." + encodeURIComponent(list.id), { method: "DELETE" });
        if (list.songIds.length) {
          await supabaseFetch("/rest/v1/playlist_songs?on_conflict=user_id,playlist_id,song_id", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal", "Content-Type": "application/json" },
            body: JSON.stringify(list.songIds.map((songId, position) => ({
              user_id: userId, playlist_id: list.id, song_id: songId, position
            })))
          });
        }
      }
    }
    for (const id of deletedPlaylistIds) {
      await supabaseFetch("/rest/v1/playlists?id=eq." + encodeURIComponent(id), { method: "DELETE" });
    }
    deletedPlaylistIds = [];
    applyingRemote = true;
    await putValue("playlists", playlists);
    await putValue("deleted-playlists", deletedPlaylistIds);
    suppressNextPersistSync = true;
    persist();
    applyingRemote = false;
  }

  async function syncNow() {
    if(window.__CIFRA_STARTUP_SAFE__===false){setSyncStatus("Reabra o Cifra Check com internet antes de sincronizar.",true);return;}
    if (syncing) return;
    if (!navigator.onLine) {
      setSyncStatus("Offline. As alterações permanecem salvas neste aparelho.");
      return;
    }
    if (!syncConfig.url || !syncConfig.anonKey || !authSession) {
      setSyncStatus("Configure o projeto e conecte sua conta para ativar a nuvem.");
      return;
    }
    syncing = true;
    setSyncStatus("Sincronizando cifras, playlists e guias de áudio…");
    try {
      const session = authSession;
      await accessToken();
      const userId = (authSession && authSession.user && authSession.user.id) || (session.user && session.user.id);
      if (!userId) throw new Error("A sessão Supabase não contém um identificador de usuário.");
      await syncSongs(userId);
      await syncPlaylists(userId);
      setSyncStatus("Sincronização concluída · " + new Date().toLocaleTimeString());
      renderLibrary();
      renderPlaylists();
    } catch (error) {
      console.error("Sincronização Supabase falhou:", error);
      setSyncStatus(error.message, true);
      throw error;
    } finally {
      syncing = false;
    }
  }

  function populateSyncForm() {
    document.getElementById("manager-supabase-url").value = syncConfig.url || "";
    document.getElementById("manager-supabase-key").value = syncConfig.anonKey || "";
    document.getElementById("manager-supabase-password").value = "";
    if (authSession && authSession.user) setSyncStatus("Conectado como " + (authSession.user.email || authSession.user.id));
  }

  async function connectSupabase(event) {
    event.preventDefault();
    const url = document.getElementById("manager-supabase-url").value.trim().replace(/\/+$/, "");
    const anonKey = document.getElementById("manager-supabase-key").value.trim();
    const email = document.getElementById("manager-supabase-email").value.trim();
    const password = document.getElementById("manager-supabase-password").value;
    try {
      const parsedUrl = new URL(url);
      if (!/^https?:$/.test(parsedUrl.protocol) || !anonKey || !email || !password) {
        throw new Error("Informe URL, publishable/anon key, e-mail e senha.");
      }
      syncConfig = { url, anonKey };
      await putValue("sync-config", syncConfig);
      localStorage.setItem("caderno-manager-sync-config", JSON.stringify(syncConfig));
      setSyncStatus("Autenticando…");
      const response = await fetch(url + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      if (!response.ok) throw new Error("Login Supabase " + response.status + ": " + (await response.text()));
      authSession = await response.json();
      authSession.expires_at = authSession.expires_at || Math.floor(Date.now() / 1000) + authSession.expires_in;
      await putValue("session", authSession);
      document.getElementById("manager-supabase-password").value = "";
      await syncNow();
    } catch (error) {
      console.error("Falha conectando ao Supabase:", error);
      setSyncStatus(error.message, true);
      toast("Não foi possível conectar ao Supabase.");
    }
  }

  async function disconnectSupabase() {
    authSession = null;
    await putValue("session", null);
    setSyncStatus("Conta desconectada. Os dados locais continuam disponíveis.");
  }

  function updateFormButtons() {
    catalogController=window.CifraCatalog?.attach(document.getElementById("catalog-search"),{
      getSongs:()=>state.songs,
      onExisting:song=>{beginSongForm(song);toast(song.rawText?"Música já salva com cifra.":"Música já está no repertório. Adicione a cifra do seu acervo.");},
      onSelect:result=>{
        const same=window.CifraCatalog.findExisting(result,state.songs);
        if(same){beginSongForm(same);return;}
        formCatalogSelection=window.CifraCatalog.selectedMetadata(result);
        document.getElementById("manager-song-title").value=result.title;
        document.getElementById("manager-song-artist").value=result.artist;
        document.getElementById("manager-song-spotify").value=window.CifraCatalog.spotifyLink(result);
        updateFormPreview();
      },
      onQuickSave:()=>saveSong(false)
    });
    const chartFile=document.getElementById("catalog-chart-file");
    document.getElementById("catalog-chart-file-button")?.addEventListener("click",()=>chartFile?.click());
    chartFile?.addEventListener("change",async()=>{
      const file=chartFile.files?.[0];if(!file)return;
      try{if(file.size>1024*1024)throw Error("Escolha uma cifra em texto de até 1 MB.");
        if(!/\.(txt|crd)$/i.test(file.name)&&file.type!=="text/plain")throw Error("Escolha um arquivo de texto .txt ou .crd.");
        const text=await file.text();if(!text.trim()||text.includes("\u0000"))throw Error("Arquivo de cifra vazio ou inválido.");
        document.getElementById("manager-import-raw").value=text;applyRawImport();
      }catch(error){toast(error.message||"Não foi possível importar a cifra.");}finally{chartFile.value="";}
    });
    const title = document.getElementById("manager-song-title");
    const artist = document.getElementById("manager-song-artist");
    const lyrics = document.getElementById("manager-song-lyrics");
    [title, artist, lyrics].forEach(input => input.addEventListener("input", () => {
      if(formCatalogSelection&&window.CifraCatalog&&(input===title||input===artist)){
        const n=window.CifraCatalog.normalize;
        if(n(formCatalogSelection.title)!==n(title.value)||n(formCatalogSelection.artist)!==n(artist.value)){formCatalogSelection=null;catalogController?.clearSelection();}
      }
      updateFormPreview();
      if (document.getElementById("manager-import-panel").dataset.importApplied === "true") updateImportPreview();
    }));
    ["manager-song-key", "manager-song-tag", "manager-song-spotify", "manager-song-bpm", "manager-song-rhythm"].forEach(id =>
      document.getElementById(id)?.addEventListener("input", () => {
        if(id==="manager-song-rhythm")document.getElementById("manager-import-rhythm").value=document.getElementById(id).value;
        updateFormPreview();
        if (document.getElementById("manager-import-panel").dataset.importApplied === "true") updateImportPreview();
      })
    );
    document.getElementById("manager-transpose-down").addEventListener("click", () => {
      formShift = Math.max(-12, formShift - 1);
      updateTransposeLabel();
      updateFormPreview();
      if (document.getElementById("manager-import-panel").dataset.importApplied === "true") updateImportPreview();
    });
    document.getElementById("manager-transpose-up").addEventListener("click", () => {
      formShift = Math.min(12, formShift + 1);
      updateTransposeLabel();
      updateFormPreview();
      if (document.getElementById("manager-import-panel").dataset.importApplied === "true") updateImportPreview();
    });
    document.getElementById("manager-simplify").addEventListener("click", () => {
      state.opts.simplifyExt = true;
      state.opts.stripSlash = true;
      saveState();
      updateFormPreview();
      toast("Tensões e baixos invertidos serão simplificados na cifra processada.");
    });
    document.getElementById("manager-song-form").addEventListener("submit", event => {
      event.preventDefault();
      saveSong(false);
    });
    document.getElementById("manager-save-open").addEventListener("click", () => saveSong(true));
    const importToggle = document.getElementById("manager-import-toggle");
    importToggle.addEventListener("click", () => {
      const panel = document.getElementById("manager-import-panel");
      const open = panel.classList.toggle("hidden") === false;
      importToggle.setAttribute("aria-expanded", String(open));
      if (open) document.getElementById("manager-import-raw").focus();
    });
    document.getElementById("manager-import-parse").addEventListener("click", applyRawImport);
    document.getElementById("manager-import-raw").addEventListener("paste", () => {
      window.setTimeout(() => {
        const panel = document.getElementById("manager-import-panel");
        if (!panel.classList.contains("hidden")) applyRawImport();
      }, 0);
    });
    document.getElementById("manager-import-rhythm").addEventListener("change", () => {
      document.getElementById("manager-import-panel").dataset.importApplied = "true";
      if(document.getElementById("manager-song-rhythm"))document.getElementById("manager-song-rhythm").value=document.getElementById("manager-import-rhythm").value;
      updateFormPreview();updateImportPreview();
    });
  }

  let chordSheetState = null;
  let stageToneSheetSongId = "";

  function activeStageSong() {
    const sequence = v3Sequence();
    const display = sequence[Math.max(0, Math.min(v3Index, sequence.length - 1))];
    return display ? getMasterSong(display) : getSong(state.selectedId);
  }

  function stageSongForElement(element) {
    const card = element && element.closest(".stage-card");
    const tag = card && card.querySelector(".tag-id");
    const match = tag && tag.textContent.match(/\[([^\]]+)\]/);
    const song = match && getSong(match[1]);
    return song ? getMasterSong(song) : activeStageSong();
  }

  function renderStageToneSheet(song) {
    if (!song) return;
    const draft = stageToneDrafts.get(song.id);
    if (!draft) return;
    const processed = processStageSong(song);
    document.getElementById("stage-sheet-real-key").textContent = "Tom " + processed.realKey;
    document.getElementById("stage-sheet-shape-key").textContent = "Forma " + processed.shapedKey + " · Capo " + processed.capo;
    document.getElementById("stage-capo-summary").textContent = processed.barres.length
      ? processed.barres.length + " pestana(s) na seleção"
      : "sem pestanas na seleção";
    document.getElementById("stage-capo-options").innerHTML = Array.from({ length: 8 }, (_, capo) => {
      const candidate = processSong({ ...song, extraShift: draft.shift, capoMode: "manual", manualCapo: capo }, state.opts);
      const count = candidate.barres.length;
      return '<button type="button" class="stage-capo-option ' + (capo === draft.capo ? "active " : "") +
        (count ? "has-barre" : "no-barre") + '" data-stage-capo="' + capo + '">' +
        "<strong>" + (capo ? capo + "ª" : "0") + "</strong><small>" +
        (count ? count + " pestana(s)" : "sem pestana") + "</small></button>";
    }).join("");
  }

  function openStageToneSheet(element) {
    const song = stageSongForElement(element);
    if (!song) return;
    stageToneSheetSongId = song.id;
    let draft = stageToneDrafts.get(song.id);
    if (!draft) {
      const processed = processSong(song, state.opts);
      draft = { shift: Number(song.extraShift) || 0, capo: processed.capo };
      stageToneDrafts.set(song.id, draft);
    }
    renderStageToneSheet(song);
    document.getElementById("stage-tone-sheet").classList.remove("hidden");
  }

  function closeStageToneSheet() {
    document.getElementById("stage-tone-sheet").classList.add("hidden");
    stageToneSheetSongId = "";
  }

  function updateStageToneDraft(delta, capo) {
    const song = getSong(stageToneSheetSongId) || activeStageSong();
    if (!song) return;
    let draft = stageToneDrafts.get(song.id);
    if (!draft) {
      const processed = processSong(song, state.opts);
      draft = { shift: Number(song.extraShift) || 0, capo: processed.capo };
      stageToneDrafts.set(song.id, draft);
    }
    if (delta !== null) draft.shift = Math.max(-12, Math.min(12, draft.shift + delta));
    if (capo !== null) draft.capo = Math.max(0, Math.min(7, capo));
    renderStageToneSheet(song);
    renderV3Stage();
  }

  function restoreStageTone() {
    const song = getSong(stageToneSheetSongId) || activeStageSong();
    if (song) stageToneDrafts.delete(song.id);
    closeStageToneSheet();
    renderV3Stage();
    toast("Tom e capo originais restaurados.");
  }

  function saveStageTone() {
    const song = getSong(stageToneSheetSongId) || activeStageSong();
    const draft = song && stageToneDrafts.get(song.id);
    if (!song || !draft) return;
    song.extraShift = draft.shift;
    song.capoMode = "manual";
    song.manualCapo = draft.capo;
    markSongUpdated(song);
    stageToneDrafts.delete(song.id);
    saveState();
    closeStageToneSheet();
    renderSidebar();
    renderV3Stage();
    toast("Tom e capo salvos nesta música.");
  }

  function openStageChordSheet(chord, element) {
    const song = stageSongForElement(element);
    if (!song || !chord) return;
    const processed = processStageSong(song);
    const simplified = simplifyAndAvoidBarre(chord, { ...state.opts, removeBarres: true }).out;
    chordSheetState = { chord, capo: processed.capo, songId: song.id };
    document.getElementById("stage-chord-title").textContent = chord;
    document.getElementById("stage-chord-alternative").textContent =
      simplified !== chord ? "Variação simplificada sem pestana: " + simplified : "Diagrama da forma exibida na cifra";
    const generatedShape = CHORD_SHAPES[chord] ? null : generatedChordShape(chord);
    document.getElementById("stage-chord-diagram").innerHTML = renderChordSVG(chord, "xl", generatedShape);
    document.getElementById("stage-chord-note").textContent = processed.capo
      ? "O som inclui o capo na " + processed.capo + "ª casa."
      : "Tom de concerto, sem capo.";
    document.getElementById("stage-chord-sheet").classList.remove("hidden");
  }

  function closeStageChordSheet() {
    document.getElementById("stage-chord-sheet").classList.add("hidden");
    chordSheetState = null;
    if (window.CifraAudioPreview) window.CifraAudioPreview.stopChord();
  }

  async function openLibraryPreview(songId,manage=false){
    const song=getSong(songId);if(!song)return;
    if(!media()){toast("Mídia indisponível nesta versão. Reabra o aplicativo.");return;}
    try{
      const record=await media().getPreview(song.id);
      const visibleLibrary=!document.getElementById("manager-library-view").classList.contains("hidden");
      if(!visibleLibrary&&!document.body.classList.contains("manager-stage-active"))return;
      if(record&&!manage){
        try{await toggleLocalPreview(song,record);return;}
        catch(error){/* Some iOS versions require a second, direct user gesture. */}
      }
      showPreviewOptions(song,record);
    }catch(error){toast("Não foi possível consultar a prévia neste aparelho.");}
  }
  function refreshLocalCover(song){
    renderLibrary();
    for(const wrapper of document.querySelectorAll(".v61-stage-media")){
      if(wrapper.querySelector("[data-stage-preview]")?.dataset.stagePreview!==song.id)continue;
      const picture=wrapper.querySelector(".v61-stage-cover");
      if(!picture)continue;
      picture.querySelectorAll(".v61-cover-image").forEach(image=>image.remove());
      picture.classList.remove("has-cover","v61-portrait");
      media()?.hydrateCover(picture,song);
    }
  }
  function showPreviewOptions(song,record){
    document.querySelector(".v51-preview-dialog")?.close();
    stopLocalPreview();stopGuidePlayback();window.CifraAudioPreview?.stop?.();
    const dialog=document.createElement("dialog");dialog.className="v51-preview-dialog v61-media-dialog";
    const match=media().findArtwork(song);
    const describeArtwork=selection=>selection?.kind==="local"?"Capa personalizada salva neste aparelho.":selection?(selection.kind==="portrait"
      ? escapeHtml(media().artworkCaption(selection))+' · <a href="'+escapeHtml(selection.source)+'" rel="noopener noreferrer" target="_blank">Wikimedia Commons ↗</a> · <a href="'+escapeHtml(selection.licenseUrl)+'" rel="noopener noreferrer" target="_blank">Licença ↗</a>'
      : escapeHtml(media().artworkCaption(selection))+' · <a href="'+escapeHtml(selection.source)+'" rel="noopener noreferrer" target="_blank">MusicBrainz / CAA ↗</a>')
      :"Adicione uma imagem do seu acervo (JPG, PNG ou WebP).";
    const artworkAttribution=describeArtwork(match);
    const safeSpotify=typeof song.spotifyUrl==="string"&&/^https:\/\/open\.spotify\.com\/(?:track|album|search)\//i.test(song.spotifyUrl)?song.spotifyUrl:media().serviceLink(song);
    const originalHref=escapeHtml(safeSpotify);
    const originalLabel=/^https:\/\/open\.spotify\.com\/track\//i.test(safeSpotify)?"Abrir faixa no Spotify ↗":"Buscar música no Spotify ↗";
    const refHref=escapeHtml(media().serviceLink(song,true));
    const catalog=window.CifraCatalog?.selectedMetadata(song.catalog);
    const catalogLinks=catalog?'<a class="v5-action" href="'+escapeHtml(catalog.metadataUrl)+'" target="_blank" rel="noopener noreferrer">Dados da gravação ('+escapeHtml(window.CifraCatalog.providerName(catalog))+') ↗</a><a class="v5-action" href="'+escapeHtml(window.CifraCatalog.chartLink(song))+'" target="_blank" rel="noopener noreferrer">Buscar cifra ↗</a>':"";
    const refButton=song.refArtist&&song.refArtist!==song.artist?'<a class="v5-action" href="'+refHref+'" target="_blank" rel="noopener noreferrer">Buscar versão de referência ↗</a>':"";
    dialog.innerHTML='<div class="v51-preview-dialog-head"><span class="v51-preview-kicker">MÍDIA DA FAIXA</span><button type="button" class="v5-action" data-preview-close aria-label="Fechar">×</button></div>'+
      '<div class="v61-media-song"><div class="v6-song-cover v61-dialog-cover" aria-hidden="true"><svg viewBox="0 0 24 24" class="ui-icon"><path d="M9 18V6l12-3v12M9 18c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2zm12-3c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2z"/></svg></div><div><h2>'+escapeHtml(song.title)+'</h2><small>'+escapeHtml(song.artist||"Artista não informado")+'</small></div></div>'+
      '<section class="v61-media-section"><strong>Prévia da música</strong><p>'+(record?'Prévia real de até 5 segundos do áudio salvo neste aparelho. Não é o guia gravado nem a batida de treino.':'Nenhum trecho da faixa foi salvo. Escolha um áudio do seu acervo e recorte até 5 segundos para reconhecer a música, inclusive offline.')+'</p>'+
      (record?'<button type="button" class="v5-action primary" data-preview-play>▶ Ouvir prévia salva</button><progress class="v61-preview-progress" data-preview-progress="'+escapeHtml(song.id)+'" max="1" value="0"></progress><div class="v61-media-actions"><button type="button" class="v5-action" data-preview-download>Baixar arquivo</button><button type="button" class="v5-action" data-preview-delete>Remover prévia</button></div>':"")+
      '<button type="button" class="v5-action '+(!record?'primary':'')+'" data-preview-import>'+(record?"Trocar o trecho salvo":"Importar áudio e escolher 5 s")+'</button>'+
      '<div class="catalog-crop" data-preview-crop hidden><p data-preview-crop-name></p><label>Escolha o início dos 5 segundos<input type="range" min="0" max="0" value="0" step="0.1" data-preview-start aria-label="Início da prévia em segundos"></label><output class="catalog-crop-output" data-preview-crop-output>0:00 – 0:05</output><button type="button" class="v5-action" data-preview-audition>▶ Ouvir estes 5 segundos</button><button type="button" class="v5-action primary" data-preview-save-crop>Salvar prévia de 5 s</button></div>'+
      '<a class="v5-action v61-original-link" href="'+originalHref+'" target="_blank" rel="noopener noreferrer">'+originalLabel+'</a>'+refButton+catalogLinks+'</section>'+
      '<section class="v61-media-section"><strong>Capa da faixa</strong><p class="v61-cover-source">'+artworkAttribution+'</p><button type="button" class="v5-action" data-cover-import>Escolher capa</button><div class="v61-media-actions"><button type="button" class="v5-action" data-cover-download hidden>Baixar capa</button><button type="button" class="v5-action" data-cover-delete hidden>Remover capa local</button></div></section>'+
      '<section class="v61-media-section v61-practice-separate"><strong>Treino e guia</strong><p>Separados da prévia da música.</p><button type="button" class="v5-action" data-preview-record>Abrir guia de gravação</button><button type="button" class="v5-action" data-preview-harmony>Treinar harmonia e batida</button></section>'+
      '<p class="v61-media-local-note">Prévia e capa importadas ficam neste aparelho e entram no backup JSON manual; não são enviadas ao Supabase.</p><p role="status" class="v51-preview-status"></p>'+
      '<input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm,.aac,.flac" data-preview-audio-input hidden><input type="file" accept="image/jpeg,image/png,image/webp" data-preview-cover-input hidden>';
    document.body.append(dialog);dialog.showModal();dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    const label=dialog.querySelector(".v51-preview-status");
    dialog.querySelector("[data-preview-close]").onclick=()=>dialog.close();
    media().hydrateCover(dialog.querySelector(".v61-dialog-cover"),song,selection=>{if(dialog.isConnected)dialog.querySelector(".v61-cover-source").innerHTML=describeArtwork(selection);});
    media().getCover(song.id).then(local=>{
      if(!dialog.isConnected||!local)return;
      dialog.querySelector(".v61-cover-source").textContent="Capa personalizada salva neste aparelho.";
      const download=dialog.querySelector("[data-cover-download]"),remove=dialog.querySelector("[data-cover-delete]");
      download.hidden=false;remove.hidden=false;download.onclick=()=>media().download(local);
      remove.onclick=async()=>{if(!window.confirm("Remover apenas a capa personalizada desta faixa?"))return;try{await media().deleteCover(song.id);dialog.close();refreshLocalCover(song);toast("Capa personalizada removida.");}catch(error){label.textContent=error.message;}};
    }).catch(()=>{});
    dialog.querySelector("[data-preview-harmony]").onclick=()=>{dialog.close();openSong(song.id);toast("Use os controles de treino da cifra no palco.");};
    dialog.querySelector("[data-preview-record]").onclick=()=>{dialog.close();openSong(song.id);const guide=[...document.querySelectorAll(".manager-audio-guide")].find(g=>g.dataset.songId===(getMasterSong(song)?.id||song.id));if(guide){guide.open=true;guide.scrollIntoView({block:"center"});}};
    if(record){
      const play=dialog.querySelector("[data-preview-play]");
      play.onclick=async()=>{try{await toggleLocalPreview(song,record);play.textContent=currentLocalPreview&&!currentLocalPreview.paused?"Ⅱ Pausar prévia":"▶ Ouvir prévia salva";if(currentLocalPreview)currentLocalPreview.addEventListener("ended",()=>{play.textContent="▶ Ouvir prévia salva"},{once:true});}catch(error){label.textContent="O aparelho não conseguiu reproduzir este trecho."}};
      dialog.querySelector("[data-preview-download]").onclick=()=>media().download(record);
      dialog.querySelector("[data-preview-delete]").onclick=async()=>{
        if(!window.confirm("Excluir somente a prévia importada desta faixa? O guia gravado será preservado."))return;
        try{stopLocalPreview();await media().deletePreview(song.id);dialog.close();renderLibrary();toast("Prévia removida. Guia preservado.");}catch(error){label.textContent=error.message;}
      };
    }
    const input=dialog.querySelector("[data-preview-audio-input]");dialog.querySelector("[data-preview-import]").onclick=()=>input.click();
    let sourceFile=null,sourceLength=0,audition=null,auditionUrl="",auditionTimer=0;
    const crop=dialog.querySelector("[data-preview-crop]"),start=dialog.querySelector("[data-preview-start]"),cropOutput=dialog.querySelector("[data-preview-crop-output]"),auditionButton=dialog.querySelector("[data-preview-audition]"),cropSave=dialog.querySelector("[data-preview-save-crop]");
    const timeLabel=seconds=>Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0")+","+Math.floor((seconds%1)*10);
    function stopAudition(dispose=false){
      if(auditionTimer){clearInterval(auditionTimer);auditionTimer=0;}
      if(audition)audition.pause();auditionButton.textContent="▶ Ouvir estes 5 segundos";
      if(dispose){if(audition){audition.removeAttribute("src");audition.load();}if(auditionUrl)URL.revokeObjectURL(auditionUrl);audition=null;auditionUrl="";}
    }
    dialog.addEventListener("close",()=>stopAudition(true),{once:true});
    function updateCrop(){
      const offset=Number(start.value)||0;
      cropOutput.textContent=timeLabel(offset)+" – "+timeLabel(Math.min(sourceLength,offset+5));
    }
    start.addEventListener("input",()=>{stopAudition();updateCrop();});
    auditionButton.onclick=()=>{
      if(!audition)return;
      if(!audition.paused){stopAudition();return;}
      if(audition.readyState<1){label.textContent="Carregando o áudio. Toque novamente para ouvir.";return;}
      stopLocalPreview();stopGuidePlayback();window.CifraAudioPreview?.stop?.();window.CifraV5Tools?.stop?.();
      window.CifraAudio?.setSessionType("playback");
      const offset=Number(start.value)||0,end=Math.min(sourceLength,offset+5);
      audition.currentTime=offset;
      // play() invoked directly in the click gesture for Safari.
      audition.play().then(()=>{
        if(!dialog.open){stopAudition();return;}
        auditionButton.textContent="Ⅱ Parar trecho";label.textContent="";
        auditionTimer=setInterval(()=>{if(!audition||audition.ended||audition.currentTime>=end-.015)stopAudition()},55);
      }).catch(()=>{label.textContent="Toque novamente para autorizar o áudio deste arquivo.";stopAudition();});
    };
    async function persistClip(blob,duration,name){
      if(record&&!window.confirm("Substituir somente a prévia importada desta faixa? O guia gravado continua intacto."))return false;
      stopAudition(true);stopLocalPreview();await media().putPreview(song.id,blob,{duration,name});
      dialog.close();toast("Prévia de até 5 segundos salva neste aparelho.");renderLibrary();return true;
    }
    cropSave.onclick=async()=>{
      if(!sourceFile)return;
      const chosen=sourceFile,generation=input._catalogFileGeneration;
      const importButton=dialog.querySelector("[data-preview-import]");
      cropSave.disabled=true;auditionButton.disabled=true;start.disabled=true;importButton.disabled=true;stopAudition();
      label.textContent="Recortando os cinco segundos do seu arquivo…";
      try{
        const excerpt=await media().cropPreview(chosen,Number(start.value)||0);
        if(!dialog.open||input._catalogFileGeneration!==generation)return;
        const saved=await persistClip(excerpt.blob,excerpt.duration,excerpt.name);
        if(!saved)label.textContent="Prévia anterior preservada.";
      }catch(error){label.textContent=error.message||"Não foi possível recortar este áudio.";}
      finally{cropSave.disabled=false;auditionButton.disabled=false;start.disabled=false;importButton.disabled=false;}
    };
    input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      const generation=Symbol();input._catalogFileGeneration=generation;
      stopAudition(true);sourceFile=null;crop.hidden=true;
      label.textContent="Lendo o áudio do aparelho…";
      try{
        const duration=await media().sourceDuration(file);
        if(!dialog.open||input._catalogFileGeneration!==generation)return;
        if(duration<=5){const saved=await persistClip(file,duration,file.name);if(!saved)label.textContent="Prévia anterior preservada.";return;}
        sourceFile=file;sourceLength=duration;start.max=String(Math.max(0,duration-5));start.value="0";crop.hidden=false;
        dialog.querySelector("[data-preview-crop-name]").textContent=file.name;updateCrop();
        auditionUrl=URL.createObjectURL(file);audition=new Audio(auditionUrl);audition.preload="metadata";
        label.textContent="Arraste para escolher o trecho de reconhecimento.";
        crop.scrollIntoView({block:"nearest"});
      }catch(error){label.textContent=error.message||"Não foi possível abrir o áudio.";}
      finally{if(input._catalogFileGeneration===generation)input.value="";}
    };
    const coverInput=dialog.querySelector("[data-preview-cover-input]");dialog.querySelector("[data-cover-import]").onclick=()=>coverInput.click();
    coverInput.onchange=async()=>{const file=coverInput.files[0];if(!file)return;try{await media().validateCover(file);if(!dialog.open)return;await media().putCover(song.id,file,{name:file.name});dialog.close();refreshLocalCover(song);toast("Capa salva neste aparelho.");}catch(error){label.textContent=error.message||"Não foi possível importar a capa.";}finally{coverInput.value="";}};
  }
  function handleLibraryClick(event) {
    const previewButton=event.target.closest("[data-library-preview]");
    if(previewButton){openLibraryPreview(previewButton.dataset.libraryPreview);return;}
    const manage=event.target.closest("[data-preview-manage]");
    if(manage){manage.closest("details")?.removeAttribute("open");openLibraryPreview(manage.dataset.previewManage,true);return;}

    const favoriteButton = event.target.closest("[data-toggle-favorite]");
    if (favoriteButton) {
      toggleSongFavorite(favoriteButton.dataset.toggleFavorite);
      return;
    }
    const openButton = event.target.closest("[data-open-song]");
    if (openButton) {
      openSong(openButton.dataset.openSong);
      return;
    }
    const editButton = event.target.closest("[data-edit-song]");
    if (editButton) {
      beginSongForm(state.songs.find(song => song.id === editButton.dataset.editSong));
      return;
    }
    const deleteButton = event.target.closest("[data-delete-song]");
    if (deleteButton) {
      deletePersonalSong(deleteButton.dataset.deleteSong);
      return;
    }
    const row = event.target.closest("[data-song-row]");
    if (row && !event.target.closest("button, input, summary, details, label, a")) {
      openSong(row.dataset.songRow);
    }
  }

  async function sharePlaylist(playlist) {
    const songs = (Array.isArray(playlist.songIds) ? playlist.songIds : [])
      .map(id => state.songs.find(song => song.id === id)).filter(Boolean);
    const lines = [playlist.name, ...songs.map((song, index) => {
      const processed = processStageSong(song);
      const capo = processed.capo ? "Capo " + processed.capo : "Capo 0";
      return (index + 1) + ". " + song.title + " — " + song.artist + " (" +
        processed.realKey + " · " + capo + " · " + (song.rhythm || "B1") + ")";
    })];
    const text = lines.join("\n");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: playlist.name, text });
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
        console.warn("Compartilhamento nativo indisponível; tentando copiar a setlist:", error);
      }
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
      } else {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("O navegador recusou a cópia da setlist.");
      }
      toast("Setlist copiada");
    } catch (error) {
      console.error("Falha compartilhando ou copiando a setlist:", error);
      toast("Não foi possível copiar a setlist neste navegador.");
    }
  }

  function handlePlaylistClick(event) {
    const sort = event.target.closest("[data-v5-sort]");
    if (sort) {
      const list = playlists.find(x => x.id === sort.dataset.v5Sort);
      if (!list) return;
      const original = list.songIds.slice();
      const info = original.map((id,index)=>{ const song=getSong(id); const proc=song && processSong(getMasterSong(song),state.opts);return {id,index,capo:proc?.capo??99,key:proc?.realKey||"",title:song?.title||id};});
      info.sort((a,b)=>a.capo-b.capo||a.key.localeCompare(b.key)||a.index-b.index);
      const preview=info.map((x,i)=>(i+1)+". "+x.title+" · Capo "+(x.capo===99?"?":x.capo)+" · "+x.key).join("\n");
      if(window.confirm("Nova ordem sugerida. Aplicar?\n\n"+preview)){ list.songIds=info.map(x=>x.id);playlistChanged(list);toast("Setlist reorganizada.");}
      return;
    }
    const saveName = event.target.closest("[data-save-playlist-name]");
    if (saveName) {
      const playlist = playlists.find(item => item.id === saveName.dataset.savePlaylistName);
      const input = document.querySelector('[data-playlist-name="' + CSS.escape(saveName.dataset.savePlaylistName) + '"]');
      if (playlist && input && input.value.trim()) {
        playlist.name = input.value.trim();
        playlistChanged(playlist);
        toast("Nome da playlist atualizado.");
      }
      return;
    }
    const play = event.target.closest("[data-playlist-play]");
    if (play) {
      const playlist = playlists.find(item => item.id === play.dataset.playlistPlay);
      const firstSong = playlist && playlist.songIds.map(id => state.songs.find(song => song.id === id)).find(Boolean);
      if (firstSong) openSong(firstSong.id, playlist.id, 0);
      return;
    }
    const share = event.target.closest("[data-playlist-share]");
    if (share) {
      const playlist = playlists.find(item => item.id === share.dataset.playlistShare);
      if (playlist) sharePlaylist(playlist);
      return;
    }
    const remove = event.target.closest("[data-delete-playlist]");
    if (remove) {
      const playlist = playlists.find(item => item.id === remove.dataset.deletePlaylist);
      if (!playlist || !window.confirm('Excluir a playlist "' + playlist.name + '"? As músicas serão mantidas.')) return;
      playlists = playlists.filter(item => item.id !== playlist.id);
      deletedPlaylistIds.push(playlist.id);
      if (playbackContext && playbackContext.playlistId === playlist.id) {
        playbackContext = null;
        syncPlaylistPlayback();
      }
      putValue("deleted-playlists", deletedPlaylistIds).catch(error => console.error("Falha registrando exclusão:", error));
      playlistChanged({ id: "", updatedAt: new Date().toISOString() });
      return;
    }
    const move = event.target.closest("[data-move-song]");
    if (move) {
      movePlaylistSong(move.dataset.playlistId, move.dataset.songId, move.dataset.moveSong === "up" ? -1 : 1);
      return;
    }
    const removeSong = event.target.closest("[data-remove-from-list]");
    if (removeSong) {
      const playlist = playlists.find(item => item.id === removeSong.dataset.removeFromList);
      if (!playlist) return;
      playlist.songIds = playlist.songIds.filter(id => id !== removeSong.dataset.songId);
      playlistChanged(playlist);
    }
  }

  function handleStageClick(event) {
    const mediaManage=event.target.closest("[data-stage-media-manage]");
    if(mediaManage){openLibraryPreview(mediaManage.dataset.stageMediaManage,true);return;}
    const mediaButton=event.target.closest("[data-stage-preview]");
    if(mediaButton){openLibraryPreview(mediaButton.dataset.stagePreview);return;}
    const toneButton = event.target.closest("[data-stage-tone-open]");
    if (toneButton) {
      openStageToneSheet(toneButton);
      return;
    }
    const chordButton = event.target.closest("[data-stage-chord]");
    if (chordButton) {
      openStageChordSheet(chordButton.dataset.stageChord, chordButton);
      return;
    }
    const action = event.target.closest("[data-stage-action]");
    if (action) {
      if (action.dataset.stageAction === "back") {
        playbackContext = null;
        syncPlaylistPlayback();
        managerView("library");
      } else if (action.dataset.stageAction === "mode") {
        toggleStageMode();
      } else if (action.dataset.stageAction === "wake-status") {
        const held = stageModeActive && Boolean(v3WakeLock && !v3WakeLock.released);
        toast(held
          ? "Tela mantida acesa enquanto o palco está aberto."
          : stageModeActive
            ? "Este navegador não disponibilizou o bloqueio de tela."
            : "Tela não está bloqueada. Use “Manter tela acesa” no menu.");
      } else if (action.dataset.stageAction === "countdown") {
        if (window.CifraStageScroll) window.CifraStageScroll.setCountdownEnabled(action.getAttribute("aria-pressed") !== "true");
      } else if (action.dataset.stageAction === "favorite") {
        const song = getSong(state.selectedId);
        const isFavorite = song && toggleSongFavorite(song.id);
        action.textContent = isFavorite ? "★ Favorita" : "☆ Favoritar";
      } else if (action.dataset.stageAction.startsWith("v5-")) {
        const kind=action.dataset.stageAction.slice(3), savedContext=playbackContext?{...playbackContext}:null, songId=state.selectedId, savedScroll=window.scrollY;
        window.CifraV5Tools?.open(kind);
        const view=document.getElementById(kind==="tuner"?"manager-tuner-view":"manager-tools-view");
        if(view){const old=view.querySelector(".v5-stage-return");if(old)old.remove();const back=document.createElement("button");back.className="v5-action v5-stage-return";back.type="button";back.textContent="‹ Voltar ao palco";view.prepend(back);back.addEventListener("click",()=>{back.remove();window.CifraV5Tools?.close();openSong(songId,savedContext?.playlistId||"",savedContext?.index??-1);requestAnimationFrame(()=>window.scrollTo(0,savedScroll));},{once:true});}
      } else if (action.dataset.stageAction === "scroll") {
        const control = document.getElementById("stage-scroll");
        if (control) {
          control.click();
          action.classList.toggle("is-running", control.classList.contains("is-running"));
          action.textContent = control.classList.contains("is-running") ? "Pausar rolagem" : "Rolar";
        }
      } else if (action.dataset.stageAction === "speed-down" || action.dataset.stageAction === "speed-up") {
        const buttons = document.querySelectorAll(".scroll-speed-control .speed-step");
        const target = action.dataset.stageAction === "speed-down" ? buttons[0] : buttons[1];
        if (target) target.click();
      } else if (action.dataset.stageAction === "edit") {
        beginSongForm(getSong(state.selectedId));
      } else if (action.dataset.stageAction === "spotify") {
        const song = getSong(state.selectedId);
        action.href = song && song.spotifyUrl || spotifySearch(song || { title: "", artist: "" });
      } else if (action.dataset.stageAction === "font-down" || action.dataset.stageAction === "font-up") {
        v3Font = Math.max(11, Math.min(19, v3Font + (action.dataset.stageAction === "font-up" ? 1 : -1)));
        renderV3Stage();
      } else if (action.dataset.stageAction === "chords") {
        const details = document.querySelectorAll(".stage-chords-details");
        const shouldOpen = Array.from(details).some(item => !item.open);
        details.forEach(item => { item.open = shouldOpen; });
      }
      return;
    }
    const step = event.target.closest("[data-playlist-step]");
    if (step) v3Move(Number(step.dataset.playlistStep));

    const guideButton = event.target.closest("[data-guide-action]");
    if (guideButton) {
      const songId = guideButton.dataset.songId;
      if (guideButton.dataset.guideAction === "record") recordGuide(songId, guideButton);
      else if (guideButton.dataset.guideAction === "play") playGuide(songId);
      else if (guideButton.dataset.guideAction === "delete") removeGuide(songId);
    }
  }

  async function initializeManager() {
    document.body.classList.add("manager-home-active");
    let storageReady=false;
    try {
      await openDatabase();
      const [storedSnapshot,storedPlaylists,storedConfig,storedSession,storedDeleted]=await Promise.all(["snapshot","playlists","sync-config","session","deleted-playlists"].map(getValue));
      if (storedSnapshot && Array.isArray(storedSnapshot.songs)) {
        state = {
          ...state,
          ...storedSnapshot,
          songs: normalizeSavedSongs(storedSnapshot.songs),
          opts: { ...state.opts, ...(storedSnapshot.opts || {}) }
        };
      }
      if (Array.isArray(storedPlaylists)) playlists = storedPlaylists;
      else if (storedSnapshot && Array.isArray(storedSnapshot.playlists)) playlists = storedSnapshot.playlists;
      else if (window["__EMBEDDED_RESENHA__"] && Array.isArray(window["__EMBEDDED_RESENHA__"].playlists)) {
        playlists = window["__EMBEDDED_RESENHA__"].playlists;
      }
      if (Array.isArray(storedDeleted)) deletedPlaylistIds = storedDeleted;
      if (storedConfig) syncConfig = storedConfig;
      if (storedSession) authSession = storedSession;
      if(window.__CIFRA_CATALOG_READY__&&!storageReadFailed)await migrateDefaultPlaylistMembership();
      storageReady=true;
      setLocalStatus("Disponível offline neste aparelho.");
    } catch (error) {
      setLocalStatus("Disponível offline neste navegador; algumas funções podem ser limitadas.");
      console.error("Inicialização offline limitada:", error);
    }
    window.__CIFRA_STARTUP_SAFE__=storageReady && !storageReadFailed && Boolean(window.__CIFRA_CATALOG_READY__);
    initialReadComplete=true;
    renderSidebar();
    renderLibrary();
    renderPlaylists();
    renderEditor();
    renderV3Stage();
    managerView("home");
    injectStageTools();
    window.dispatchEvent(new Event("cifra-ready"));
    if(!window.__CIFRA_STARTUP_SAFE__){setLocalStatus("Dados locais ainda não disponíveis. Reabra com internet antes de editar.");toast("Modo de recuperação: reabra com internet antes de editar. Seus dados não foram apagados.");}
    else persist();
    if (authSession && navigator.onLine) scheduleCloudSync();
  }

  document.querySelectorAll("[data-manager-view]").forEach(button => {
    button.addEventListener("click", () => {
      const view = button.dataset.managerView;
      if (view === "song-form") beginSongForm(null);
      else managerView(view);
    });
  });
  document.querySelectorAll(".bottom-tabs button").forEach(button => {
    button.addEventListener("click", () => {
      const view = button.dataset.mobileTab;
      if (view === "song-form") beginSongForm(null);
      else managerView(view);
    });
  });
  document.getElementById("manager-library-search").addEventListener("input", renderLibrary);
  document.getElementById("manager-tag-filter").addEventListener("change", renderLibrary);
  document.querySelector(".manager-quick-filters").addEventListener("click", event => {
    const button = event.target.closest("[data-quick-filter]");
    if (button) setLibraryQuickFilter(button.dataset.quickFilter);
  });
  document.getElementById("manager-home-search-form").addEventListener("submit", event => {
    event.preventDefault();
    clearTimeout(homeSearchTimer);
    const query = document.getElementById("manager-home-search").value.trim();
    const search = document.getElementById("manager-library-search");
    search.value = query;
    setLibraryQuickFilter("all");
    managerView("library");
    search.focus({ preventScroll: true });
  });
  document.getElementById("manager-home-search").addEventListener("input", event => {
    clearTimeout(homeSearchTimer);
    if (!event.target.value.trim()) return;
    homeSearchTimer = setTimeout(() => {
      const search = document.getElementById("manager-library-search");
      search.value = document.getElementById("manager-home-search").value.trim();
      setLibraryQuickFilter("all");
      managerView("library");
      search.focus({ preventScroll: true });
    }, 420);
  });
  document.getElementById("manager-home-view").addEventListener("click", event => {
    const route = event.target.closest("[data-home-route]");
    if (route) {
      managerView(route.dataset.homeRoute);
      return;
    }
    const action = event.target.closest("[data-home-action]");
    if (action) {
      if (action.dataset.homeAction === "favorites") {
        document.getElementById("manager-library-search").value = "";
        document.getElementById("manager-tag-filter").value = "";
        setLibraryQuickFilter("favorites");
        managerView("library");
      } else if (action.dataset.homeAction === "random") {
        const candidates = state.songs;
        if (candidates.length) openSong(candidates[Math.floor(Math.random() * candidates.length)].id);
      } else if (action.dataset.homeAction === "continue") {
        const last = readHomeLastPlayed();
        const song = last && state.songs.find(item => item.id === last.songId);
        const playlist = last && playlists.find(item => item.id === last.playlistId);
        if (song) openSong(song.id, playlist && playlist.songIds.includes(song.id) ? playlist.id : "");
        else if (state.songs.length) openSong(state.songs[0].id);
      } else if (action.dataset.homeAction === "daily") {
        const playlist = playlists.find(item => item.id === action.dataset.playlistId);
        const firstSong = playlist && playlist.songIds.map(id => state.songs.find(song => song.id === id)).find(Boolean);
        if (firstSong) openSong(firstSong.id, playlist.id, 0);
        else managerView("playlists");
      }
      return;
    }
    const rhythm = event.target.closest("[data-home-rhythm]");
    if (rhythm) {
      document.getElementById("manager-library-search").value = "";
      document.getElementById("manager-tag-filter").value = "";
      setLibraryQuickFilter(rhythm.dataset.homeRhythm);
      managerView("library");
    }
  });
  document.getElementById("home-resenha-next").addEventListener("click", () => {
    homeResenhaIndex = (homeResenhaIndex + 1) % HOME_RESENHA.length;
    renderHome();
  });
  document.getElementById("manager-song-list").addEventListener("click", handleLibraryClick);
  document.getElementById("manager-song-list").addEventListener("change", event => {
    const checkbox = event.target.closest("[data-playlist-toggle]");
    if (checkbox) setSongPlaylistMembership(checkbox.dataset.playlistToggle, checkbox.dataset.playlistId, checkbox.checked);
  });
  document.getElementById("manager-playlist-list").addEventListener("click", handlePlaylistClick);
  document.getElementById("manager-tools-view").addEventListener("click", event => {
    const button = event.target.closest("[data-legacy-tab]");
    if (button) setLegacyView(button.dataset.legacyTab);
  });
  document.getElementById("manager-playlist-form").addEventListener("submit", event => {
    event.preventDefault();
    const input = document.getElementById("manager-playlist-name");
    const name = input.value.trim();
    if (!name) return;
    const playlist = { id: randomId("playlist"), name, songIds: [], updatedAt: new Date().toISOString() };
    playlists.push(playlist);
    input.value = "";
    playlistChanged(playlist);
    toast("Playlist criada.");
  });
  document.getElementById("manager-form-playlist-create").addEventListener("click", createPlaylistFromSongForm);
  document.getElementById("manager-sync-form").addEventListener("submit", connectSupabase);
  document.getElementById("manager-sync-now").addEventListener("click", () => syncNow().catch(() => {}));
  document.getElementById("manager-sync-disconnect").addEventListener("click", () => disconnectSupabase().catch(error => {
    console.error("Falha desconectando Supabase:", error);
    setSyncStatus("Não foi possível limpar a sessão local.", true);
  }));
  document.getElementById("manager-playlist-playback").addEventListener("click", event => {
    const button = event.target.closest("[data-playlist-step]");
    if (button && !button.disabled) v3Move(Number(button.dataset.playlistStep));
  });
  document.getElementById("stage-root").addEventListener("click", handleStageClick);
  let v5Drag=null;
  const v5ListRoot=document.getElementById("manager-playlist-list");
  v5ListRoot.addEventListener("dragstart",event=>{const row=event.target.closest("[data-v5-playlist]");if(!row)return;v5Drag={list:row.dataset.v5Playlist,song:row.dataset.v5Song};event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain","setlist");row.classList.add("v5-dragging");});
  v5ListRoot.addEventListener("dragover",event=>{const row=event.target.closest("[data-v5-playlist]");if(v5Drag&&row?.dataset.v5Playlist===v5Drag.list){event.preventDefault();event.dataTransfer.dropEffect="move";}});
  v5ListRoot.addEventListener("drop",event=>{const row=event.target.closest("[data-v5-playlist]");if(!v5Drag||row?.dataset.v5Playlist!==v5Drag.list)return;event.preventDefault();const list=playlists.find(x=>x.id===v5Drag.list);const from=list?.songIds.indexOf(v5Drag.song),to=list?.songIds.indexOf(row.dataset.v5Song);if(from>=0&&to>=0&&from!==to){const [id]=list.songIds.splice(from,1);list.songIds.splice(to,0,id);playlistChanged(list);}v5Drag=null;});
  v5ListRoot.addEventListener("dragend",()=>{v5Drag=null;v5ListRoot.querySelectorAll(".v5-dragging").forEach(x=>x.classList.remove("v5-dragging"))});
  window.RepertoireManager = {
    persist,
    syncNow,
    getAudio,
    getAllAudio,
    putAudio,
    stopLocalPreview,
    navigate: managerView,
    rememberLastPlayed,
    refresh: () => {
      renderLibrary();
      renderPlaylists();
      renderV3Stage();
    },
    getPlaylists: () => playlists.map(list => ({ ...list, songIds: list.songIds.slice() })),
    setPlaylists: saved => {
      playlists = saved.filter(item => item && item.id && item.name).map(item => ({
        ...item,
        name: String(item.name).slice(0, 60),
        songIds: Array.isArray(item.songIds) ? item.songIds.filter(id => state.songs.some(song => song.id === id)) : []
      }));
      deletedPlaylistIds = [];
      putValue("playlists", playlists).catch(error => console.error("Falha importando playlists:", error));
      persist();
      renderPlaylists();
    }
  };
  updateFormButtons();
  document.getElementById("stage-tone-sheet").addEventListener("click", event => {
    if (event.target === event.currentTarget || event.target.closest("[data-stage-sheet-close]")) {
      closeStageToneSheet();
      return;
    }
    const transpose = event.target.closest("[data-stage-transpose]");
    if (transpose) {
      updateStageToneDraft(Number(transpose.dataset.stageTranspose), null);
      return;
    }
    const capo = event.target.closest("[data-stage-capo]");
    if (capo) updateStageToneDraft(null, Number(capo.dataset.stageCapo));
  });
  document.getElementById("stage-tone-restore").addEventListener("click", restoreStageTone);
  document.getElementById("stage-tone-save").addEventListener("click", saveStageTone);
  document.getElementById("stage-chord-sheet").addEventListener("click", event => {
    if (event.target === event.currentTarget || event.target.closest("[data-chord-sheet-close]")) closeStageChordSheet();
  });
  document.getElementById("stage-chord-hear").addEventListener("click", () => {
    if (chordSheetState && window.CifraAudioPreview) {
      window.CifraAudioPreview.playChord(chordSheetState.chord, chordSheetState.capo);
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeStageToneSheet();
      closeStageChordSheet();
    }
  });
  // Countdown, audio progress and artwork update inside their own controls.
  // Do not re-measure chord layout on every small UI update.
  let stageInjectionPending = false;
  const stageUi = ".preview-strip,.manager-stage-actions,.manager-audio-guide,.v61-stage-media,.stage-chords-details,.stage-audio-tools";
  const observer = new MutationObserver(records => {
    if(stageInjectionPending || !records.some(record => !record.target.closest?.(stageUi))) return;
    stageInjectionPending = true;
    requestAnimationFrame(() => { stageInjectionPending = false; injectStageTools(); });
  });
  observer.observe(document.getElementById("stage-root"), { childList: true, subtree: true });
  window.addEventListener("resize", () => requestAnimationFrame(injectStageTools));
  const scrollToggle = document.getElementById("stage-scroll");
  if (scrollToggle) new MutationObserver(syncStageScrollAction).observe(scrollToggle, { attributes: true, attributeFilter: ["class"] });
  window.songbookPlaylistSequence = () => {
    const songs = currentPlaylistSongs();
    return songs || state.songs.slice();
  };
  window.addEventListener("online", () => syncNow().catch(() => {}));
  window.addEventListener("offline", () => setSyncStatus("Offline. As alterações serão sincronizadas ao reconectar."));
  window.addEventListener("pagehide", () => {
    stopLocalPreview();
    guideRequestGeneration++;
    if (currentGuideRecorder) stopGuideRecording();
    stopGuidePlayback();
  });

  try {
    syncConfig = JSON.parse(localStorage.getItem("caderno-manager-sync-config") || "null") || syncConfig;
  } catch (error) {
    console.warn("Configuração local do Supabase inválida:", error);
    localStorage.removeItem("caderno-manager-sync-config");
  }
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./service-worker.js").then(() => {
      setLocalStatus("Disponível offline neste aparelho.");
    }).catch(error => {
      console.error("Falha registrando service worker:", error);
      setLocalStatus("Disponível offline neste aparelho; a instalação offline não pôde ser atualizada.");
    });
  }
  initializeManager();
})();
