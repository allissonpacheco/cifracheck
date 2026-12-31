// ==================== 5. ESTADO & PERSISTÊNCIA ====================
const STORAGE_KEY = "caderno_sertanejo_v2_state";

function loadState() {
  createV3SafetyBackup();
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const source = saved ? JSON.parse(saved) : window["__EMBEDDED_RESENHA__"];
    if (source && Array.isArray(source.songs)) {
      const map = new Map(source.songs.map(s => [s.id, s]));
      const initialIds = new Set(INITIAL_SONGS.map(s => s.id));
      const merged = INITIAL_SONGS.map(base => {
        const old = map.get(base.id);
        return old ? {
          ...base,
          ...old,
          rawText: sanitizeV3Text(old.rawText || ""),
          rhythm: RHYTHMS[old.rhythm] ? old.rhythm : base.rhythm,
          bpm: Number(old.bpm) || base.bpm,
          keyOverride: old.keyOverride || "",
          capoMode: old.capoMode || "auto",
          manualCapo: typeof old.manualCapo === "number" ? old.manualCapo : 0,
          extraShift: typeof old.extraShift === "number" ? old.extraShift : 0
        } : { ...base, rawText: "", keyOverride: "", capoMode: "auto", manualCapo: 0, extraShift: 0 };
      });
      const customSongs = source.songs
        .filter(song => song && song.id && !initialIds.has(song.id))
        .map(song => ({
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
      return {
        songs: merged.concat(customSongs),
        selectedId: merged.concat(customSongs).some(s=>s.id===source.selectedId) ? source.selectedId : (merged.concat(customSongs)[0]?.id || ""),
        filter: source.filter || "all",
        opts: { removeBarres: true, stripSlash: true, simplifyExt: true, stripTabs: true, autoFit: true, ...(source.opts || {}) }
      };
    }
  } catch (e) { console.warn("Erro lendo estado inicial:", e); }
  return { songs: INITIAL_SONGS.map(s => ({ ...s, rawText: sanitizeV3Text(s.rawText || ""), keyOverride: "", capoMode: "auto", manualCapo: 0, extraShift: 0 })),
    selectedId: INITIAL_SONGS[0]?.id || "", filter: "all", opts: { removeBarres: true, stripSlash: true, simplifyExt: true, stripTabs: true, autoFit: true } };
}

let state = loadState();
let currentSearch = "";

function saveState() {
  if(window.__CIFRA_STARTUP_SAFE__===false)return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      songs: state.songs.map(s => ({ ...s })),
      selectedId: state.selectedId,
      filter: state.filter,
      opts: state.opts
    }));
  } catch (e) { console.warn("Falha salvando localStorage:", e); }
  if (window.RepertoireManager) window.RepertoireManager.persist();
}

function markSongUpdated(song) {
  if (song) song.updatedAt = new Date().toISOString();
}

function getSong(id) { return state.songs.find(s => s.id === id); }
function getMasterSong(song) { return song?.duplicateOf ? (getSong(song.duplicateOf) || song) : song; }

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// ==================== 6. RENDERIZAÇÃO DA SIDEBAR ====================
function renderSidebar() {
  const uniques = state.songs.filter(s => !s.duplicateOf);
  const readyCount = uniques.filter(s => s.rawText && s.rawText.trim().length > 0).length;
  document.getElementById("progress-label").textContent = `${readyCount} / ${uniques.length}`;
  document.getElementById("progress-fill").style.width = `${Math.round((readyCount / Math.max(1, uniques.length)) * 100)}%`;

  const count = document.getElementById("v5-library-count");
  if (count) count.textContent = state.songs.length + " entradas · " + uniques.length + " únicas";
  const allFilter = document.querySelector('[data-filter="all"]');
  if (allFilter) allFilter.textContent = "Todas (" + state.songs.length + ")";
  const dupFilter = document.querySelector('[data-filter="dup"]');
  if (dupFilter) dupFilter.textContent = "Duplicatas (" + (state.songs.length - uniques.length) + ")";
  const listEl = document.getElementById("song-list");
  const q = currentSearch.trim().toLowerCase();

  const filtered = state.songs.filter(s => {
    const master = getMasterSong(s);
    const hasText = Boolean(master.rawText && master.rawText.trim());
    const proc = hasText ? processSong(master, state.opts) : null;
    if (state.filter === "ready" && !hasText) return false;
    if (state.filter === "pending" && hasText) return false;
    if (state.filter === "dup" && !s.duplicateOf) return false;
    if (state.filter === "capo") {
      const capo = proc ? proc.capo : recommendDefaultCapo(s.origKey);
      if (capo === 0) return false;
    }
    if (q) {
      const hay = `${s.id} f${s.track} ${s.title} ${s.artist} ${s.refArtist} ${s.album} ${s.origKey} ${s.rhythm}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div style="padding:18px;text-align:center;font-size:12px;color:var(--text-muted);">Nenhuma entrada encontrada.</div>`;
    return;
  }

  listEl.innerHTML = filtered.map(s => {
    const master = getMasterSong(s);
    const hasText = Boolean(master.rawText && master.rawText.trim());
    const proc = hasText ? processSong(master, state.opts) : null;
    const isWarn = proc && proc.barres.length > 0;
    const cls = [
      "song-item",
      s.id === state.selectedId ? "active" : "",
      s.duplicateOf ? "is-dup" : "",
      hasText ? (isWarn ? "has-warn" : "is-ready") : ""
    ].join(" ");
    const capoTxt = proc ? (proc.capo ? `Capo ${proc.capo}` : "s/ capo") : s.origKey;
    const dupTxt = s.duplicateOf ? ` → [${s.duplicateOf}]` : "";
    return `
      <button class="${cls}" data-id="${s.id}">
        <div class="song-code">${escapeHtml(s.id)}</div>
        <div class="song-meta">
          <div class="song-title">${escapeHtml(s.title)}${escapeHtml(dupTxt)}</div>
          <div class="song-sub">F${s.track} • ${escapeHtml(s.rhythm)} • ${escapeHtml(capoTxt)} • ${escapeHtml(s.refArtist)}</div>
        </div>
        <div class="song-dot" title="${hasText ? (isWarn ? 'Com pestana residual' : 'Pronta') : 'Aguardando cifra'}"></div>
      </button>
    `;
  }).join("");

  listEl.querySelectorAll(".song-item").forEach(btn => {
    btn.addEventListener("click", () => {
      state.selectedId = btn.dataset.id;
      saveState();
      renderSidebar();
      renderEditor();
    });
  });
}

// ==================== 7. RENDERIZAÇÃO DO EDITOR ====================
function renderEditor() {
  const song = getSong(state.selectedId);
  if (!song) return;
  const master = getMasterSong(song);
  const isDup = Boolean(song.duplicateOf);
  const proc = processSong(master, state.opts);
  const rInfo = RHYTHMS[master.rhythm] || RHYTHMS.B1;

  const headerEl = document.getElementById("editor-header");
  headerEl.innerHTML = `
    <div class="song-header-top">
      <div class="song-header-title">
        <h2>
          <span class="pill pill-accent">Faixa ${song.track} • ${escapeHtml(song.id)}</span>
          ${escapeHtml(song.title)}
          <span class="pill">${escapeHtml(song.scope)}</span>
          ${isDup ? `<span class="pill pill-amber">Duplicata de [${song.duplicateOf}]</span>` : ""}
        </h2>
        <div class="song-header-sub">
          <strong>Playlist:</strong> ${escapeHtml(song.artist)} &nbsp;|&nbsp; <em>${escapeHtml(song.album)}</em> (${escapeHtml(song.duration)})<br/>
          <strong>Cifra ref.:</strong> ${escapeHtml(song.refArtist)} &nbsp;|&nbsp; ${escapeHtml(song.notes)}
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        ${isDup ? `<button class="btn btn-amber btn-sm" id="btn-jump-master">Ir p/ ficha principal [${song.duplicateOf}]</button>` : ""}
        <a class="btn btn-primary btn-sm" href="${escapeHtml(song.cifraUrl || window.CifraCatalog?.chartLink(song) || "https://www.cifraclub.com.br/")}" target="_blank" rel="noopener noreferrer">${song.cifraUrl ? "Abrir no Cifra Club ↗" : "Buscar cifra ↗"}</a>
      </div>
    </div>

    <div class="controls-grid">
      <div class="field">
        <label>Levada de estudo (B1–B4)</label>
        <select id="ctrl-rhythm" ${isDup ? "disabled" : ""}>
          ${Object.values(RHYTHMS).map(r => `<option value="${r.code}" ${master.rhythm === r.code ? "selected" : ""}>${r.code} — ${r.name} (${r.short})</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Andamento (BPM)</label>
        <input type="number" id="ctrl-bpm" min="40" max="200" value="${master.bpm}" ${isDup ? "disabled" : ""} />
      </div>
      <div class="field">
        <label>Tom Original (auto ou manual)</label>
        <select id="ctrl-orig-key" ${isDup ? "disabled" : ""}>
          <option value="" ${!master.keyOverride ? "selected" : ""}>Auto (${escapeHtml(proc.origKey)})</option>
          ${["C","C#","Db","D","Eb","E","F","F#","G","Ab","A","Bb","B","Cm","C#m","Dm","Ebm","Em","Fm","F#m","Gm","Abm","Am","Bbm","Bm"].map(k =>
            `<option value="${k}" ${master.keyOverride === k ? "selected" : ""}>${k}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Capotraste (0–7)</label>
        <select id="ctrl-capo-mode" ${isDup ? "disabled" : ""}>
          <option value="auto" ${master.capoMode !== "manual" ? "selected" : ""}>Auto (melhor Zero Pestana)</option>
          ${[0,1,2,3,4,5,6,7].map(c => `<option value="${c}" ${master.capoMode === "manual" && master.manualCapo === c ? "selected" : ""}>Casa ${c} ${c === 0 ? "(sem capo)" : ""}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Ajuste Extra (Semitons)</label>
        <select id="ctrl-extra-shift" ${isDup ? "disabled" : ""}>
          ${[-3,-2,-1,0,1,2,3].map(s => `<option value="${s}" ${(master.extraShift || 0) === s ? "selected" : ""}>${s === 0 ? "0 (tom fiel)" : (s > 0 ? `+${s} st` : `${s} st`)}</option>`).join("")}
        </select>
      </div>
    </div>

    <div class="toggles-row">
      <label class="toggle-label"><input type="checkbox" id="opt-remove-barres" ${state.opts.removeBarres ? "checked" : ""}/> Remover pestanas (F→F7M, B→B7, Bm→Bm7, Dm7→Dm)</label>
      <label class="toggle-label"><input type="checkbox" id="opt-strip-slash" ${state.opts.stripSlash ? "checked" : ""}/> Simplificar baixos (/F#, /G, /B...)</label>
      <label class="toggle-label"><input type="checkbox" id="opt-simplify-ext" ${state.opts.simplifyExt ? "checked" : ""}/> Limpar tensões complexas</label>
      <label class="toggle-label"><input type="checkbox" id="opt-strip-tabs" ${state.opts.stripTabs ? "checked" : ""}/> Remover tablaturas E|---</label>
      <label class="toggle-label"><input type="checkbox" id="opt-auto-fit" ${state.opts.autoFit ? "checked" : ""}/> Auto-ajustar fonte (zero wrap)</label>
    </div>
  `;

  // Listeners dos controles
  const jumpBtn = document.getElementById("btn-jump-master");
  if (jumpBtn) jumpBtn.addEventListener("click", () => {
    state.selectedId = song.duplicateOf;
    saveState(); renderSidebar(); renderEditor();
  });

  if (!isDup) {
    document.getElementById("ctrl-rhythm").addEventListener("change", e => {
      master.rhythm = e.target.value; markSongUpdated(master); saveState(); renderSidebar(); updatePreviewOnly();
    });
    document.getElementById("ctrl-bpm").addEventListener("input", e => {
      master.bpm = parseInt(e.target.value, 10) || 75; markSongUpdated(master); saveState(); updatePreviewOnly();
    });
    document.getElementById("ctrl-orig-key").addEventListener("change", e => {
      master.keyOverride = e.target.value; markSongUpdated(master); saveState(); renderSidebar(); updatePreviewOnly();
    });
    document.getElementById("ctrl-capo-mode").addEventListener("change", e => {
      if (e.target.value === "auto") master.capoMode = "auto";
      else { master.capoMode = "manual"; master.manualCapo = parseInt(e.target.value, 10); }
      markSongUpdated(master); saveState(); renderSidebar(); updatePreviewOnly();
    });
    document.getElementById("ctrl-extra-shift").addEventListener("change", e => {
      master.extraShift = parseInt(e.target.value, 10); markSongUpdated(master); saveState(); renderSidebar(); updatePreviewOnly();
    });
  }

  ["opt-remove-barres","opt-strip-slash","opt-simplify-ext","opt-strip-tabs","opt-auto-fit"].forEach(id => {
    const keyMap = {
      "opt-remove-barres": "removeBarres",
      "opt-strip-slash": "stripSlash",
      "opt-simplify-ext": "simplifyExt",
      "opt-strip-tabs": "stripTabs",
      "opt-auto-fit": "autoFit"
    };
    document.getElementById(id).addEventListener("change", e => {
      state.opts[keyMap[id]] = e.target.checked;
      saveState(); renderSidebar(); updatePreviewOnly();
    });
  });

  const rawEl = document.getElementById("raw-input");
  rawEl.disabled = isDup;
  rawEl.value = master.rawText || "";
  updatePreviewOnly();
}

function updatePreviewOnly() {
  const song = getSong(state.selectedId);
  const master = getMasterSong(song);
  const proc = processSong(master, state.opts);
  const rInfo = RHYTHMS[master.rhythm] || RHYTHMS.B1;

  // Input stats
  const rawLines = (master.rawText || "").split("\n").filter(Boolean).length;
  document.getElementById("input-stats").textContent =
    `${rawLines} linhas • ${proc.chords.length} acordes únicos${proc.tabRemovedCount ? ` • ${proc.tabRemovedCount} linhas de tab removidas` : ""}`;

  // Audit Banner
  const banner = document.getElementById("live-audit-banner");
  if (proc.empty) {
    banner.className = "audit-banner";
    banner.innerHTML = master.catalog ? "<strong>Sem cifra.</strong> Adicione uma cifra do seu acervo para calcular tom, capo e acordes." : `<strong>Aguardando cifra.</strong> Matemática estimada: <code>${escapeHtml(proc.shapedKey)} + Capo ${proc.capo} = ${escapeHtml(proc.realKey)}</code> • Batida <strong>${rInfo.code}</strong> (${rInfo.short}).`;
  } else {
    const mathStr = `Forma <strong>${escapeHtml(proc.shapedKey)}</strong> + Capo <strong>Casa ${proc.capo}</strong> = Tom Real <strong>${escapeHtml(proc.realKey)}</strong>${proc.extraShift ? ` (ajuste manual: ${proc.extraShift > 0 ? '+' : ''}${proc.extraShift} st)` : ""}`;
    if (proc.barres.length === 0) {
      banner.className = "audit-banner ok";
      banner.innerHTML = `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg> <strong>ZERO PESTANA CONFIRMADO!</strong> &nbsp; ${mathStr}${proc.capo > 5 ? ` &nbsp; <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg> Capo > 5 (exceção)` : ""}` +
        (proc.substs.length ? `<div class="audit-changes">Adaptações: ${escapeHtml(proc.substs.slice(0, 14).join("  •  "))}${proc.substs.length > 14 ? ` (+${proc.substs.length - 14})` : ""}</div>` : "");
    } else {
      banner.className = "audit-banner warn";
      banner.innerHTML = `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg> <strong>Pestana(s) residual(is): ${escapeHtml(proc.barres.join(", "))}</strong> &nbsp; ${mathStr}` +
        (proc.autoHint ? `<br/>💡 Sugestão automática: use <strong>Capo Casa ${proc.autoHint.capo}</strong> (forma ${escapeHtml(proc.autoHint.shapedKey)}) para reduzir pestanas.` : "");
    }
  }

  // Live sheet card
  const fontBase = parseFloat(document.getElementById("opt-font-size")?.value || "9.3");
  const cardHtml = buildSongCardHtml(song, master, proc, fontBase, false);
  document.getElementById("live-preview-container").innerHTML = cardHtml;
}

function buildSongCardHtml(displaySong, masterSong, proc, baseFontPt = 9.3, allowTwoCol = false, compactBadges = false) {
  const rInfo = RHYTHMS[masterSong.rhythm] || RHYTHMS.B1;
  const isDup = Boolean(displaySong.duplicateOf);
  const pendingCatalog=Boolean(displaySong.catalog||masterSong.catalog)&&proc.empty;
  const unknownCatalogKey=pendingCatalog&&!masterSong.keyOverride&&!masterSong.origKey;
  const capoLabel = pendingCatalog ? "Capo a definir" : compactBadges
    ? `Capo ${proc.capo}`
    : proc.capo === 0 ? "Sem capo" : `Capo ${proc.capo}ª casa`;
  const keyBadge = unknownCatalogKey ? "Tom não informado" : compactBadges
    ? `Tom ${proc.realKey}${proc.capo === 0 ? "" : ` (${proc.shapedKey})`}`
    : proc.capo === 0 ? `Tom: ${proc.realKey}` : `Tom: ${proc.realKey} (forma ${proc.shapedKey})`;
  const rhythmBadge = pendingCatalog ? "Levada de estudo" : compactBadges ? rInfo.code : `${rInfo.code}: ${rInfo.short}`;
  const bpmBadge=pendingCatalog?"BPM de estudo a definir":(displaySong.catalog||masterSong.catalog)?String(masterSong.bpm)+" bpm de estudo":String(masterSong.bpm)+" bpm";

  // Cálculo automático de fonte (zero quebra de linha!)
  let fontPt = baseFontPt;
  let useTwoCol = allowTwoCol && !proc.empty && proc.maxLen > 0 && proc.maxLen <= 42 && proc.lines.length >= 16;
  if (state.opts.autoFit && proc.maxLen > 0) {
    const colWidthChars = useTwoCol ? 44 : 88;
    if (proc.maxLen > colWidthChars) {
      if (useTwoCol) {
        useTwoCol = false;
        if (proc.maxLen > 88) fontPt = Math.max(6.4, Math.min(baseFontPt, +(baseFontPt * (86 / proc.maxLen)).toFixed(1)));
      } else {
        fontPt = Math.max(6.4, Math.min(baseFontPt, +(baseFontPt * (86 / proc.maxLen)).toFixed(1)));
      }
    }
  }

  let bodyHtml = "";
  if (proc.empty) {
    bodyHtml = pendingCatalog ? '<div class="cif-placeholder"><strong>Sem cifra.</strong><br>Abra Editar para colar ou importar uma cifra do seu acervo. O tom, capo e as formas serão calculados localmente.</div>' : `<div class="cif-placeholder">
      <strong>Aguardando cifra colada.</strong><br/>
      1. Clique em <em>Abrir no Cifra Club</em> na aba Editor (${escapeHtml(displaySong.refArtist)}) → copie letra + acordes.<br/>
      2. Cole no editor para gerar automaticamente o alinhamento monoespaçado exato, transposição sem pestanas e diagramas SVG.
    </div>`;
  } else {
    bodyHtml = proc.lines.map(l => {
      if (l.type === "blank") return `<span class="cif-line cif-blank"></span>`;
      if (l.type === "sec") return `<span class="cif-line"><span class="cif-sec">${escapeHtml(l.text)}</span></span>`;
      if (l.type === "chord") return renderInteractiveChordLine(l, compactBadges);
      if (l.type === "note") return `<span class="cif-line cif-note">${escapeHtml(l.text)}</span>`;
      return `<span class="cif-line cif-lyric">${escapeHtml(l.text)}</span>`;
    }).join("");
  }

  const svgsHtml = (!proc.empty && proc.chords.length > 0)
    ? `<div class="sheet-chords-strip">${proc.chords.map(c => renderChordSVG(c, "sm")).join("")}</div>`
    : "";

  return `
    <article class="sheet-card">
      <div class="sheet-card-header">
        <div>
          <h3 class="sheet-card-title">
            <span class="tag-id">[${escapeHtml(displaySong.id)}]</span>${escapeHtml(displaySong.title)}
          </h3>
          <div class="sheet-card-artist">
            ${escapeHtml(displaySong.artist)}<span class="stage-song-scope"> • ${escapeHtml(displaySong.scope)}${isDup ? ` • <strong>Ver ficha [${displaySong.duplicateOf}]</strong>` : ""}</span>
          </div>
        </div>
        <div class="sheet-card-badges">
          ${compactBadges&&!pendingCatalog
            ? `<button type="button" class="s-badge teal stage-chip-button" data-stage-tone-open aria-label="Ajustar tom ${escapeHtml(proc.realKey)}">${escapeHtml(keyBadge)}</button>`
            : `<span class="s-badge teal">${escapeHtml(keyBadge)}</span>`}
          ${compactBadges&&!pendingCatalog
            ? `<button type="button" class="s-badge ${proc.capo > 5 ? 'amber' : ''} stage-chip-button" data-stage-tone-open aria-label="Ajustar capo ${proc.capo}">${escapeHtml(capoLabel)}</button>`
            : `<span class="s-badge ${proc.capo > 5 ? 'amber' : ''}">${escapeHtml(capoLabel)}</span>`}
          <span class="s-badge rust">${rhythmBadge}</span>
          <span class="s-badge">${escapeHtml(bpmBadge)}</span>
          ${pendingCatalog?'<span class="s-badge amber">Sem cifra</span>':""}
          ${(!proc.empty && proc.barres.length > 0) ? `<span class="s-badge amber"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg> Pestana</span>` : ""}
        </div>
      </div>
      ${svgsHtml}
      <div class="sheet-body ${useTwoCol ? 'two-col' : ''}" style="font-size:${fontPt}pt;">${bodyHtml}</div>
    </article>
  `;
}

// ==================== 8. RENDERIZAÇÃO DO CADERNO COMPLETO A4 ====================
function renderFullBook() {
  const container = document.getElementById("book-container");
  const incPending = document.getElementById("opt-include-pending").checked;
  const twoCol = document.getElementById("opt-two-col").checked;
  const showCover = document.getElementById("opt-show-cover").checked;
  const showDups = document.getElementById("opt-show-dups").checked;
  const fontBase = parseFloat(document.getElementById("opt-font-size").value || "9.3");

  const uniques = state.songs.filter(s => !s.duplicateOf);
  const readyUniques = uniques.filter(s => s.rawText && s.rawText.trim());
  const usedChordsGlobal = new Set();
  const processedMap = new Map();

  for (const s of uniques) {
    const p = processSong(s, state.opts);
    processedMap.set(s.id, p);
    p.chords.forEach(c => { if (CHORD_SHAPES[c]) usedChordsGlobal.add(c); });
  }

  // Se nenhuma música foi colada ainda, mostra os acordes base do repertório no Guia Rápido
  const dictChords = usedChordsGlobal.size > 0
    ? [...usedChordsGlobal]
    : ["G","D","Em","C","C9","Am","Am7","A","A7","E","E7","Dm","F7M","B7","Bm7","D7","D9","G7","C7","C7M"];

  const legendFooter = Object.values(RHYTHMS).map(r => r.code + ": " + r.short).join("   |   ");
  const todayStr = new Date().toLocaleDateString("pt-BR");

  let html = "";

  if (showCover) {
    // PÁGINA 1: CAPA MINIMALISTA
    html += `
      <div class="a4-page cover-page">
        <div style="margin-top:16mm;">
          <div class="cover-kicker">Edição Pessoal de Estudo • Formato Cifra Club</div>
          <h1 class="cover-title">Caderno Sertanejo<br/>Zero Pestana</h1>
          <p class="cover-sub">
            Repertório organizado com <strong>letra + acorde alinhado na sílaba</strong>, fonte monoespaçada sem quebra automática,
            cálculo exato de capotraste e quatro <strong>levadas de estudo (B1–B4)</strong> para prática, não transcrições rítmicas de gravações.
          </p>
          <div class="cover-stats">
            <div class="cover-stat-box"><div class="cover-stat-num">${new Set(state.songs.map(s=>s.track)).size}</div><div class="cover-stat-lbl">Faixas</div></div>
            <div class="cover-stat-box"><div class="cover-stat-num">${state.songs.length}</div><div class="cover-stat-lbl">Entradas</div></div>
            <div class="cover-stat-box"><div class="cover-stat-num">${readyUniques.length}/${uniques.length}</div><div class="cover-stat-lbl">Únicas Prontas</div></div>
            <div class="cover-stat-box"><div class="cover-stat-num">4</div><div class="cover-stat-lbl">Batidas (B1–B4)</div></div>
          </div>
        </div>
        <div class="cover-footer">
          <strong>Uso exclusivo para prática pessoal.</strong><br/>
          Regra de OURO do Capotraste: <em>Forma Tocado + Casa do Capo = Tom Real Original</em><br/>
          Gerado localmente em ${todayStr} • Cifra Check V5
        </div>
      </div>
    `;

    // PÁGINA 2: GUIA RÁPIDO (B1-B4 + DICIONÁRIO SVG DINÂMICO)
    html += `
      <div class="a4-page">
        <h2 class="a4-section-head">Guia Rápido de Estudo <small>Batidas B1–B4 &amp; Dicionário Aberto</small></h2>
        <div class="rhythm-grid">
          ${Object.values(RHYTHMS).map(r => `
            <div class="rhythm-card">
              <div class="rhythm-head"><span><span class="r-tag">${r.code}</span> • ${r.name}</span><span>${r.short}</span></div>
              <div class="rhythm-arrows">
                ${r.arrows.map(a => `<div class="arrow-box"><span class="arr ${a.cls}">${a.sym}</span><span class="cnt">${a.lbl}</span></div>`).join("")}
              </div>
              <div class="rhythm-desc">${r.desc}</div>
            </div>
          `).join("")}
        </div>
        <div style="font-size:7.3pt; color:var(--text-muted); margin:-6px 0 12px; padding:6px 8px; background:var(--accent-dim); border-left:3px solid var(--accent); border-radius:3px;">
          <strong>Legenda rápida:</strong> &nbsp; <code>↓</code> para baixo &nbsp;|&nbsp; <code>↑</code> para cima &nbsp;|&nbsp; <code>X</code> abafada percussiva &nbsp;|&nbsp;
          Dedos: <strong>1</strong> = indicador, <strong>2</strong> = médio, <strong>3</strong> = anelar, <strong>4</strong> = mínimo &nbsp;|&nbsp; <strong>×</strong> = não tocar &nbsp;|&nbsp; <strong>○</strong> = corda solta.
        </div>

        <h2 class="a4-section-head">Dicionário de Acordes Sem Pestana <small>${usedChordsGlobal.size > 0 ? "Apenas acordes presentes nas cifras coladas" : "Base aberta do repertório (atualiza ao colar cifras)"}</small></h2>
        <div class="dict-grid">
          ${dictChords.map(c => renderChordSVG(c, "lg")).join("")}
        </div>

        <div class="a4-footer">
          <span>Caderno Sertanejo v4.0 — Guia Rápido</span>
          <span>${legendFooter}</span>
        </div>
      </div>
    `;

    // PÁGINA 3: ÍNDICE DUPLO
    const groupMap = new Map();
    for (const s of uniques) {
      const p = processedMap.get(s.id);
      const grpKey = `Capo ${p.capo === 0 ? "0 (sem)" : `Casa ${p.capo}`} • ${s.rhythm}`;
      if (!groupMap.has(grpKey)) groupMap.set(grpKey, []);
      groupMap.get(grpKey).push({ s, p });
    }
    const sortedGroups = [...groupMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    html += `
      <div class="a4-page">
        <h2 class="a4-section-head">Índice 1 — Ordem da Playlist (Faixas do repertório) <small>${state.songs.length} entradas / ${uniques.length} únicas / ${state.songs.length - uniques.length} duplicatas</small></h2>
        <table class="idx-table">
          <thead><tr><th>ID</th><th>Música</th><th>Ref. / Tipo</th><th>Tom / Capo</th><th>Bat.</th><th>Status</th></tr></thead>
          <tbody>
            ${state.songs.map(s => {
              const m = getMasterSong(s);
              const p = processedMap.get(m.id);
              const statusTxt = s.duplicateOf
                ? `→ [${s.duplicateOf}]`
                : (p.empty ? "Pendente" : (p.barres.length ? "Pestana" : "Pronta"));
              const statusIcon = s.duplicateOf
                ? ""
                : (p.empty
                  ? ""
                  : (p.barres.length
                    ? `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg>`
                    : `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>`));
              return `<tr>
                <td class="mono-sm"><strong>${escapeHtml(s.id)}</strong></td>
                <td>${escapeHtml(s.title)}</td>
                <td>${escapeHtml(s.refArtist)} • ${s.scope === "Completa" ? "Comp." : "Trecho"}</td>
                <td class="mono-sm">${escapeHtml(p.realKey)} / C${p.capo}</td>
                <td class="mono-sm">${m.rhythm}</td>
                <td>${statusIcon}${statusTxt}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>

        <div class="a4-footer">
          <span>Caderno Sertanejo v4.0 — Índice da Playlist</span>
          <span>${legendFooter}</span>
        </div>
      </div>

      <div class="a4-page">
        <h2 class="a4-section-head">Índice 2 — Agrupado por Capotraste + Batida <small>Ideal para estudar sem trocar o capo</small></h2>
        <table class="idx-table">
          <thead><tr><th style="width:24%;">Grupo (Capo • Batida)</th><th>Músicas neste grupo</th></tr></thead>
          <tbody>
            ${sortedGroups.map(([gk, items]) => `
              <tr>
                <td><strong>${escapeHtml(gk)}</strong> (${items.length})</td>
                <td>${items.map(({ s, p }) => `<span class="mono-sm"><strong>[${s.id}]</strong></span> ${escapeHtml(s.title)} <span style="color:#64748b;">(${escapeHtml(p.shapedKey)})</span>`).join(" &nbsp;•&nbsp; ")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>

        <div class="a4-footer">
          <span>Caderno Sertanejo v4.0 — Índice por Capo e Batida</span>
          <span>${legendFooter}</span>
        </div>
      </div>
    `;
  }

  // MIOLO — MÚSICAS
  const songsToPrint = state.songs.filter(s => {
    if (s.duplicateOf) return showDups;
    if (incPending) return true;
    const p = processedMap.get(s.id);
    return !p.empty;
  });

  if (songsToPrint.length === 0) {
    html += `
      <div class="a4-page">
        <h2 class="a4-section-head">Miolo de Cifras <small>Nenhuma cifra colada ainda</small></h2>
        <div class="cif-placeholder" style="font-size:10pt; padding:24px;">
          Você ainda não colou nenhuma cifra do Cifra Club.<br/><br/>
          <strong>Como preencher rapidamente:</strong><br/>
          • Volte para <strong>1. Editor da Música</strong>, escolha uma música na lista à esquerda e clique em <em>Abrir no Cifra Club ↗</em>.<br/>
          • Copie a letra com acordes e cole no editor — o app alinha, remove pestanas, calcula o capo e desenha os diagramas SVG automaticamente.<br/>
          • Ou marque <em>"Incluir fichas sem cifra colada"</em> acima para ver o roteiro completo do repertório.
        </div>
        <div class="a4-footer"><span>Caderno Sertanejo v4.0</span><span>${legendFooter}</span></div>
      </div>
    `;
  } else {
    // Agrupa por páginas visualmente organizadas: uma quebra lógica por bloco de cards ou fluxo contínuo imprimível
    html += `<div class="a4-page" style="display:block;">`;
    for (const s of songsToPrint) {
      if (s.duplicateOf) {
        const master = getMasterSong(s);
        const p = processedMap.get(master.id);
        html += `
          <div class="sheet-card" style="padding:7px 11px; background:#f8fafc;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
              <div><strong style="font-size:9.5pt;"><span style="color:var(--accent);font-family:var(--mono);">[${escapeHtml(s.id)}]</span> ${escapeHtml(s.title)}</strong>
              <span style="font-size:7.4pt; color:#64748b;"> — ${escapeHtml(s.artist)} (${escapeHtml(s.album)})</span></div>
              <span class="s-badge amber">DUPLICATA → Consulte ficha [${escapeHtml(s.duplicateOf)}] (${escapeHtml(p.realKey)} / Capo ${p.capo} / ${master.rhythm})</span>
            </div>
          </div>
        `;
      } else {
        const p = processedMap.get(s.id);
        html += buildSongCardHtml(s, s, p, fontBase, twoCol);
      }
    }
    html += `<div class="a4-footer" style="margin-top:12px;"><span>Caderno Sertanejo v4.0 — Miolo de Cifras</span><span>${legendFooter}</span></div></div>`;
  }

  container.innerHTML = html;
}

// ==================== 9. AUDITORIA DE 10 PONTOS ====================
function renderAudit() {
  const uniques = state.songs.filter(s => !s.duplicateOf);
  const ready = uniques.filter(s => s.rawText && s.rawText.trim());
  const procs = ready.map(s => ({ s, p: processSong(s, state.opts) }));

  const barreSongs = procs.filter(x => x.p.barres.length > 0);
  const missingSvg = new Set();
  procs.forEach(x => x.p.chords.forEach(c => { if (!CHORD_SHAPES[c]) missingSvg.add(c); }));
  const badRhythm = state.songs.filter(s => !RHYTHMS[s.rhythm]);
  const longLines = procs.filter(x => x.p.maxLen > 92);
  const capoHigh = procs.filter(x => x.p.capo > 5);
  const tabResidue = procs.filter(x => x.p.lines.some(l => isTabLine(l.text)));
  const mathErrors = procs.filter(x => {
    const sh = getKeyNoteAtOffset(x.p.shapedKey, x.p.capo);
    return sh !== x.p.realKey && NOTE_TO_SEMI[sh.replace("m","")] !== NOTE_TO_SEMI[x.p.realKey.replace("m","")];
  });

  // Checar coerência de capo dentro do mesmo pot-pourri (faixas com ≥ 2 músicas prontas)
  const trackCapos = new Map();
  procs.forEach(x => {
    if (!trackCapos.has(x.s.track)) trackCapos.set(x.s.track, new Set());
    trackCapos.get(x.s.track).add(x.p.capo);
  });
  const mixedTracks = [...trackCapos.entries()].filter(([, set]) => set.size > 1).map(([t]) => `F${t}`);

  const checks = [
    { name: "1. Completude", ok: ready.length === uniques.length, warn: ready.length > 0 && ready.length < uniques.length, desc: `${ready.length}/${uniques.length} músicas únicas com cifra colada + ${state.songs.length - uniques.length} duplicatas vinculadas (${state.songs.length} entradas).` },
    { name: "2. Zero Pestana", ok: barreSongs.length === 0, desc: barreSongs.length === 0 ? "Nenhuma pestana detectada nas cifras prontas." : `Pestana residual em: ${barreSongs.map(x => `${x.s.id} (${x.p.barres.join(",")})`).join("; ")}.` },
    { name: "3. Acordes × SVG", ok: missingSvg.size === 0, desc: missingSvg.size === 0 ? "100% dos acordes prontos possuem diagrama SVG aberto." : `Sem diagrama aberto: ${[...missingSvg].join(", ")}.` },
    { name: "4. Matemática do Capo", ok: mathErrors.length === 0, desc: mathErrors.length === 0 ? "Forma Tocado + Casa do Capo = Tom Real válido em todas as músicas." : `Divergência em: ${mathErrors.map(x => x.s.id).join(", ")}.` },
    { name: "5. Batidas Restritas", ok: badRhythm.length === 0, desc: badRhythm.length === 0 ? "Todas as entradas usam exclusivamente B1, B2, B3 ou B4." : `${badRhythm.length} fora do padrão.` },
    { name: "6. Largura / Sem Wrap", ok: longLines.length === 0, desc: longLines.length === 0 ? "Todas as linhas cabem sem quebra automática com auto-fit." : `Linhas > 92 caract. em: ${longLines.map(x => x.s.id).join(", ")} (fonte reduzida automaticamente).` },
    { name: "7. Limpeza de Tabs", ok: tabResidue.length === 0, desc: tabResidue.length === 0 ? "Nenhuma linha de tablatura residual." : `Tabs restantes em: ${tabResidue.map(x => x.s.id).join(", ")}.` },
    { name: "8. Status Completa/Trecho", ok: true, desc: `${uniques.filter(s => s.scope === "Completa").length} marcadas [Completa] e ${uniques.filter(s => s.scope !== "Completa").length} [Trecho do Pot-Pourri].` },
    { name: "9. Coerência de Pot-Pourri", ok: mixedTracks.length === 0, warn: mixedTracks.length > 0, desc: mixedTracks.length === 0 ? "Nenhuma divergência de capo dentro da mesma faixa." : `Faixas com capos diferentes entre músicas: ${mixedTracks.join(", ")} (use Ajuste Extra/Capo manual se quiser unificar).` },
    { name: "10. Limite de Capo", ok: capoHigh.length === 0, warn: capoHigh.length > 0, desc: capoHigh.length === 0 ? "Todas as cifras prontas usam Capo entre 0 e 5." : `Capo > 5 (exceção ≤7) em: ${capoHigh.map(x => `${x.s.id} (C${x.p.capo})`).join(", ")}.` }
  ];

  document.getElementById("audit-grid").innerHTML = checks.map(c => {
    const badge = c.ok
      ? `<span class="pill pill-emerald"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg> OK</span>`
      : (c.warn
        ? `<span class="pill pill-amber"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg> ATENÇÃO</span>`
        : `<span class="pill pill-rose"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/></svg> PENDENTE</span>`);
    return `<div class="audit-item"><h4><span>${c.name}</span>${badge}</h4><p>${escapeHtml(c.desc)}</p></div>`;
  }).join("");
}

// ==================== 10. EVENTOS E INICIALIZAÇÃO ====================
function switchTab(name) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  document.getElementById("tab-stage").classList.toggle("hidden", name !== "stage");
  document.getElementById("tab-editor").classList.toggle("hidden", name !== "editor");
  document.getElementById("tab-book").classList.toggle("hidden", name !== "book");
  document.getElementById("tab-audit").classList.toggle("hidden", name !== "audit");
  if (name === "stage") renderV3Stage();
  if (name === "book") renderFullBook();
  if (name === "audit") renderAudit();
}

document.querySelectorAll(".tab-btn").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));

document.getElementById("search-box").addEventListener("input", e => {
  currentSearch = e.target.value;
  renderSidebar();
});

document.getElementById("filter-chips").querySelectorAll(".chip").forEach(ch => {
  ch.addEventListener("click", () => {
    document.querySelectorAll(".chip").forEach(x => x.classList.remove("active"));
    ch.classList.add("active");
    state.filter = ch.dataset.filter;
    saveState();
    renderSidebar();
  });
});

document.getElementById("raw-input").addEventListener("input", e => {
  const song = getSong(state.selectedId);
  if (song.duplicateOf) return;
  song.rawText = e.target.value;
  markSongUpdated(song);
  saveState();
  renderSidebar();
  updatePreviewOnly();
});

document.getElementById("btn-demo-g").addEventListener("click", () => {
  const song = getMasterSong(getSong(state.selectedId));
  song.rawText = DEMO_G_TEXT;
  song.keyOverride = "G";
  song.capoMode = "auto";
  song.extraShift = 0;
  markSongUpdated(song);
  saveState(); renderSidebar(); renderEditor();
  toast("Exemplo genérico G/D/Em/C carregado!");
});

document.getElementById("btn-demo-eb").addEventListener("click", () => {
  const song = getMasterSong(getSong(state.selectedId));
  song.rawText = DEMO_EB_TEXT;
  song.keyOverride = "Eb";
  song.capoMode = "auto";
  song.extraShift = 0;
  markSongUpdated(song);
  saveState(); renderSidebar(); renderEditor();
  toast("Teste Eb → C (Capo 3, Zero Pestana) carregado!");
});

document.getElementById("btn-clear-song").addEventListener("click", () => {
  const song = getMasterSong(getSong(state.selectedId));
  song.rawText = "";
  song.keyOverride = "";
  song.extraShift = 0;
  song.capoMode = "auto";
  markSongUpdated(song);
  saveState(); renderSidebar(); renderEditor();
  toast("Cifra da música atual limpa.");
});

document.getElementById("btn-copy-processed").addEventListener("click", async () => {
  const master = getMasterSong(getSong(state.selectedId));
  const proc = processSong(master, state.opts);
  if (proc.empty) return toast("Nada para copiar ainda.");
  const header = `[${master.id}] ${master.title} — Tom: ${proc.realKey} (forma ${proc.shapedKey} | Capo ${proc.capo}) | ${master.rhythm}: ${RHYTHMS[master.rhythm].short}\n\n`;
  const txt = header + proc.lines.map(l => l.text).join("\n");
  try { await navigator.clipboard.writeText(txt); toast("Cifra processada copiada!"); }
  catch { toast("Permissão de clipboard bloqueada; selecione na prévia."); }
});

["opt-include-pending","opt-two-col","opt-show-cover","opt-show-dups","opt-font-size"].forEach(id => {
  document.getElementById(id).addEventListener("change", () => renderFullBook());
});
document.getElementById("btn-refresh-book").addEventListener("click", () => { renderFullBook(); toast("Prévia A4 atualizada!"); });
document.getElementById("btn-print-book").addEventListener("click", () => { renderFullBook(); setTimeout(() => window.print(), 180); });
document.getElementById("btn-quick-pdf").addEventListener("click", () => {
  switchTab("book");
  setTimeout(() => window.print(), 260);
});
document.getElementById("btn-rerun-audit").addEventListener("click", () => { renderAudit(); toast("Auditoria recalculada."); });

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
async function exportBackup() {
  try {
    const audioRecords = window.RepertoireManager ? await window.RepertoireManager.getAllAudio() : [];
    const audioGuides = await Promise.all(audioRecords.map(async record => ({ songId: record.songId, type: record.type || record.blob.type || "audio/webm", updatedAt: record.updatedAt || null, dataBase64: await blobToBase64(record.blob) })));
    // Personal track clips and artwork are separate from the optional cloud-synced guides.
    const mediaRecords = window.CifraRepertoireMedia ? await window.CifraRepertoireMedia.getAll() : [];
    const localMedia = await Promise.all(mediaRecords.filter(record => getSong(record.songId) && record.blob && ["preview","cover"].includes(record.kind)).map(async record => ({
      songId: record.songId, kind: record.kind, name: record.name || "", type: record.type || record.blob.type || "",
      duration: record.duration || 0, updatedAt: record.updatedAt || null, dataBase64: await blobToBase64(record.blob)
    })));
    const backup = { version: "8.1", exportedAt: new Date().toISOString(), ...state, playlists: window.RepertoireManager ? window.RepertoireManager.getPlaylists() : [], audioGuides, localMedia };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "cifracheck-backup-" + new Date().toISOString().slice(0,10) + ".json";
    a.click(); URL.revokeObjectURL(a.href);
    toast("Backup JSON exportado com cifras, playlists, guias e mídia local.");
  } catch (error) {
    console.error("Falha exportando backup:", error);
    toast("Backup interrompido: não foi possível incluir toda a mídia local.");
  }
}


document.getElementById("btn-export-json").addEventListener("click", exportBackup);
document.getElementById("btn-export-json-2").addEventListener("click", exportBackup);

function triggerImport() { document.getElementById("file-import").click(); }
document.getElementById("btn-import-json").addEventListener("click", triggerImport);
document.getElementById("btn-import-json-2").addEventListener("click", triggerImport);

document.getElementById("file-import").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const data = JSON.parse(ev.target.result);
      if (!Array.isArray(data.songs)) throw new Error("Formato inválido");
      const map = new Map(data.songs.map(s => [s.id, s]));
      state.songs = INITIAL_SONGS.map(base => {
        const old = map.get(base.id);
        return old ? {
          ...base,
          ...old,
          rawText: old.rawText || "",
          rhythm: RHYTHMS[old.rhythm] ? old.rhythm : base.rhythm,
          bpm: old.bpm || base.bpm,
          keyOverride: old.keyOverride || "",
          capoMode: old.capoMode || "auto",
          manualCapo: old.manualCapo || 0,
          extraShift: old.extraShift || 0
        } : { ...base, rawText: "", keyOverride: "", capoMode: "auto", manualCapo: 0, extraShift: 0 };
      }).concat(data.songs.filter(song => song && song.id && !INITIAL_SONGS.some(base => base.id === song.id))
        .map(song => ({ ...song, custom: true, rawText: sanitizeV3Text(song.rawText || "") })));
      if (data.opts) state.opts = { ...state.opts, ...data.opts };
      if (Array.isArray(data.playlists) && window.RepertoireManager) window.RepertoireManager.setPlaylists(data.playlists);
      let restoredGuides = 0;
      if (Array.isArray(data.audioGuides) && window.RepertoireManager) {
        for (const guide of data.audioGuides) {
          if (!guide || !guide.songId || typeof guide.dataBase64 !== "string") continue;
          const binary = atob(guide.dataBase64);
          const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
          const blob = new Blob([bytes], { type: guide.type || "audio/webm" });
          await window.RepertoireManager.putAudio(guide.songId, blob, guide.updatedAt || new Date().toISOString());
          restoredGuides++;
        }
      }
      let restoredMedia = 0, skippedMedia = 0;
      if (Array.isArray(data.localMedia) && window.CifraRepertoireMedia) {
        for (const record of data.localMedia) {
          // A backup can be from another device or older version. Validate each entry
          // without allowing a malformed photo/clip to abort restoration of the charts.
          if (!record || !getSong(record.songId) || !["preview","cover"].includes(record.kind) || typeof record.dataBase64 !== "string") { skippedMedia++; continue; }
          const max = record.kind === "cover" ? 2 * 1024 * 1024 : 12 * 1024 * 1024;
          if (record.dataBase64.length > Math.ceil(max / 3) * 4 || (record.kind === "cover" && !["image/jpeg","image/png","image/webp"].includes(record.type)) ||
              (record.kind === "preview" && (!Number.isFinite(Number(record.duration)) || Number(record.duration) < .5 || Number(record.duration) > 30.1))) { skippedMedia++; continue; }
          try {
            const binary = atob(record.dataBase64);
            const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
            if (!bytes.length || bytes.length > max) throw Error("Mídia inválida");
            const blob = new Blob([bytes], { type: record.type || "" });
            await window.CifraRepertoireMedia.restore(record, blob);
            restoredMedia++;
          } catch (_) { skippedMedia++; }
        }
      }
      saveState(); renderSidebar(); renderEditor(); renderAudit();
      if (window.RepertoireManager) window.RepertoireManager.refresh();
      toast("Backup importado: " + restoredGuides + " guia(s), " + restoredMedia + " mídia(s) local(is) restaurada(s)." +
        (skippedMedia ? " " + skippedMedia + " item(ns) de mídia inválido(s) ignorado(s)." : ""));
    } catch (err) {
      toast("Erro ao ler JSON de backup.");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
});

document.getElementById("btn-reset-all").addEventListener("click", () => {
  document.getElementById("confirm-modal").classList.remove("hidden");
});
document.getElementById("modal-cancel").addEventListener("click", () => {
  document.getElementById("confirm-modal").classList.add("hidden");
});
document.getElementById("modal-confirm").addEventListener("click", () => {
  state.songs = state.songs.map(s => ({ ...s, rawText: "", keyOverride: "", capoMode: "auto", manualCapo: 0, extraShift: 0 }));
  saveState(); renderSidebar(); renderEditor(); renderAudit();
  if (window.RepertoireManager) window.RepertoireManager.refresh();
  document.getElementById("confirm-modal").classList.add("hidden");
  toast("Todas as cifras foram limpas.");
});



// ==================== V3 PALCO / OFFLINE ====================
let v3StageMode = "single";
let v3Index = 0;
let v3Font = 14;
let v3AutoTimer = null;
let v3WakeLock = null;
let stageModeActive = false;
const stageToneDrafts = new Map();

function processStageSong(song) {
  const draft = song && stageToneDrafts.get(song.id);
  if (!draft) return processSong(song, state.opts);
  return processSong({
    ...song,
    extraShift: draft.shift,
    capoMode: "manual",
    manualCapo: draft.capo
  }, state.opts);
}

function v3Sequence() {
  return typeof window.songbookPlaylistSequence === "function"
    ? window.songbookPlaylistSequence()
    : state.songs.slice();
}

function v4ModulationAlert(song) {
  return song.id === "24B"
    ? '<div class="modulation-alert" role="note">Modulação: subir capo +1 casa para manter sem pestana</div>'
    : "";
}

let v3PreviousCapo = null;
function v3Move(delta) {
  const seq = v3Sequence();
  if (!seq.length) return;
  const from = Math.max(0, seq.findIndex(song => song.id === state.selectedId));
  const next = Math.max(0, Math.min(seq.length - 1, from + delta));
  if (next === from) return;
  const previousSong=getMasterSong(seq[from]),previousProc=processStageSong(previousSong);
  v3PreviousCapo=previousSong.catalog&&previousProc.empty?null:previousProc.capo;
  v3Index = next;
  state.selectedId = seq[next].id;
  saveState();
  window.RepertoireManager?.rememberLastPlayed();
  renderV3Stage();
  document.getElementById("stage-root").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

function v3CapoRadar(displaySong, proc, index) {
  if(getMasterSong(displaySong)?.catalog&&proc.empty)return '<span class="stage-radar warn">Sem cifra · capo a definir</span>';
  const seq = v3Sequence();
  const before=v3StageMode === "marathon" && index > 0?getMasterSong(seq[index-1]):null;
  const beforeProc=before?processStageSong(before):null;
  const previousCapo=beforeProc?(before.catalog&&beforeProc.empty?null:beforeProc.capo):v3StageMode==="single"?v3PreviousCapo:null;
  const target = proc.capo ? 'Capo na ' + proc.capo + 'ª casa' : 'Sem capo';
  const checkIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
  const warnIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg>';
  if (previousCapo === null || previousCapo === proc.capo) {
    return '<span class="stage-radar ok">' + checkIcon + ' ' + target + '</span>';
  }
  const action = proc.capo === 0 ? "Retire o capo" : previousCapo === 0 ? "Coloque o capo na " + proc.capo + "ª casa" : "Mova o capo para a " + proc.capo + "ª casa";
  return '<span class="stage-radar warn">' + warnIcon + ' ' + action + '</span>';
}

function renderV3Stage() {
  const root = document.getElementById("stage-root");
  if (!root) return;
  const seq = v3Sequence();
  if (!seq.length) return;
  v3Index = Math.max(0, seq.findIndex(s => s.id === state.selectedId));
  if (v3Index < 0) v3Index = 0;

  root.style.setProperty("--stage-font", v3Font + "px");
  let html = '<div class="stage-toolbar"><div class="stage-switch"><button class="chip ' + (v3StageMode === "single" ? "active" : "") + '" id="v3-single">Faixa por Faixa</button><button class="chip ' + (v3StageMode === "marathon" ? "active" : "") + '" id="v3-marathon">Maratona Contínua</button></div></div>';

  if (v3StageMode === "marathon") {
    let lastTrack = null;
    for (let i = 0; i < seq.length; i++) {
      const display = seq[i];
      const master = getMasterSong(display);
      const proc = processStageSong(master);
      if (lastTrack !== display.track) {
        html += '<div class="stage-divider">Faixa / Pot-Pourri ' + display.track + '</div>';
        lastTrack = display.track;
      }
      html += '<article class="stage-card" data-stage-id="' + display.id + '">';
      if (display.duplicateOf) html += '<span class="stage-duplicate"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 1M4 17l2 1a7 7 0 0 0 12.5-3"/></svg> Mesma cifra da [' + display.duplicateOf + ']</span>';
      html += v4ModulationAlert(display);
      html += v3CapoRadar(display, proc, i);
      html += buildSongCardHtml(display, master, proc, 9.3, false, true) + '</article>';
    }
  } else {
    const display = seq[v3Index];
    const master = getMasterSong(display);
    const proc = processStageSong(master);
    html += '<article class="stage-card">';
    if (display.duplicateOf) html += '<span class="stage-duplicate"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 1M4 17l2 1a7 7 0 0 0 12.5-3"/></svg> Mesma cifra da [' + display.duplicateOf + ']</span>';
    html += v4ModulationAlert(display);
    html += v3CapoRadar(display, proc, v3Index);
    html += buildSongCardHtml(display, master, proc, 9.3, false, true);
    html += '</article>';
    if (v3Index < seq.length - 1) {
      const next = seq[v3Index + 1];
      const nextMaster=getMasterSong(next),nextProc = processStageSong(nextMaster);
      const nextPending=nextMaster.catalog&&nextProc.empty;
      html += '<div class="stage-end"><strong>Próxima → [' + next.id + '] ' + escapeHtml(next.title) + '</strong><br>' +
        escapeHtml(next.artist) + ' • ' + (nextPending?'Sem cifra':escapeHtml(next.rhythm) + ' • ' + escapeHtml(nextProc.realKey)) +
        ' • ' + (nextPending?'Capo a definir':nextProc.capo ? '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5m0 3h.01"/></svg> Pôr Capo na ' + nextProc.capo + 'ª casa' : '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg> Sem Capo') +
        '<br><button class="btn play-next" id="stage-next-inline">Tocar Próxima <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button></div>';
    }
  }
  root.innerHTML = html;
  document.getElementById("v3-single").addEventListener("click", () => { v3StageMode = "single"; renderV3Stage(); });
  document.getElementById("v3-marathon").addEventListener("click", () => { v3StageMode = "marathon"; renderV3Stage(); });
  const inline = document.getElementById("stage-next-inline");
  if (inline) inline.addEventListener("click", () => v3Move(1));
  updateV3Mini();
  requestV3WakeLock();
}

function updateV3Mini() {
  const mini = document.getElementById("stage-mini");
  const seq = v3Sequence();
  if (!seq.length) return;
  const s = seq[Math.max(0, Math.min(v3Index, seq.length - 1))];
  const proc = processStageSong(getMasterSong(s));
  const counter = document.querySelector(".stage-position");
  const counterText = (v3Index + 1) + "/" + seq.length;
  if (counter && counter.textContent !== counterText) counter.textContent = counterText;
  const previous = document.getElementById("stage-prev"), next = document.getElementById("stage-next");
  if (previous) previous.disabled = v3Index <= 0;
  if (next) next.disabled = v3Index >= seq.length - 1;
  const wakeDot = document.querySelector(".stage-wake-dot");
  if (wakeDot) {
    const held = stageModeActive && Boolean(v3WakeLock && !v3WakeLock.released);
    wakeDot.classList.toggle("is-awake", held);
    wakeDot.setAttribute("aria-label", held ? "Tela mantida acesa" : "Tela não está bloqueada");
    wakeDot.title = held ? "Tela mantida acesa · tocar para detalhes" : "Tela não está bloqueada · tocar para detalhes";
  }
  if (mini) mini.innerHTML = '<strong>[' + s.id + '] ' + escapeHtml(s.title) + '</strong> &nbsp; ' + escapeHtml(s.rhythm) + ' • ' + (getMasterSong(s)?.catalog&&proc.empty?'Sem cifra':proc.capo ? 'Capo ' + proc.capo : 'Sem Capo') + ' &nbsp; ' + (v3Index + 1) + '/' + seq.length;
}

async function requestV3WakeLock() {
  if (!stageModeActive) {
    const wakeDot = document.querySelector(".stage-wake-dot");
    if (wakeDot) wakeDot.classList.remove("is-awake");
    return;
  }
  try {
    if ("wakeLock" in navigator && (!v3WakeLock || v3WakeLock.released)) {
      v3WakeLock = await navigator.wakeLock.request("screen");
      v3WakeLock.addEventListener("release", () => {
        v3WakeLock = null;
        updateV3Mini();
      }, { once: true });
    }
    updateV3Mini();
  } catch (error) {
    console.warn("Screen Wake Lock indisponível:", error);
    toast("Não foi possível manter a tela ativa neste navegador.");
    updateV3Mini();
  }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) requestV3WakeLock(); });

function stopV3Scroll() {
  if (v3AutoTimer) cancelAnimationFrame(v3AutoTimer);
  v3AutoTimer = null;
  const button = document.getElementById("stage-scroll");
  button.classList.remove("is-running");
  button.innerHTML = '<svg class="ui-icon stage-control-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 9 6-9 6z"/></svg>Scroll';
}

let v3ScrollPos = 0;
function startV3Scroll() {
  stopV3Scroll();
  v3ScrollPos = performance.now();
  const step = now => {
    const dt = now - v3ScrollPos;
    v3ScrollPos = now;
    window.scrollBy(0, Math.min(3, dt / 100));
    v3AutoTimer = requestAnimationFrame(step);
  };
  v3AutoTimer = requestAnimationFrame(step);
  const button = document.getElementById("stage-scroll");
  button.classList.add("is-running");
  button.innerHTML = '<svg class="ui-icon stage-control-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6v12m8-12v12"/></svg>Pausar';
}

function switchV3MobileTab(name) {
  document.querySelectorAll(".bottom-tabs button").forEach(b => b.classList.toggle("active", b.dataset.mobileTab === name));
  if (name === "stage") {
    document.getElementById("tab-editor").classList.add("hidden");
    document.getElementById("tab-book").classList.add("hidden");
    document.getElementById("tab-audit").classList.add("hidden");
    document.getElementById("tab-stage").classList.remove("hidden");
    renderV3Stage();
  } else if (name === "queue") {
    document.getElementById("tab-stage").classList.add("hidden");
    document.getElementById("tab-editor").classList.add("hidden");
    document.getElementById("tab-book").classList.remove("hidden");
    document.getElementById("tab-audit").classList.add("hidden");
  } else if (name === "editor") {
    document.getElementById("tab-stage").classList.add("hidden");
    document.getElementById("tab-editor").classList.remove("hidden");
    document.getElementById("tab-book").classList.add("hidden");
    document.getElementById("tab-audit").classList.add("hidden");
  } else {
    document.getElementById("tab-stage").classList.add("hidden");
    document.getElementById("tab-editor").classList.add("hidden");
    document.getElementById("tab-book").classList.add("hidden");
    document.getElementById("tab-audit").classList.remove("hidden");
  }
}

function exportMobileHtml() {
  const payload = JSON.stringify({
    version: "4.0",
    exportedAt: new Date().toISOString(),
    songs: state.songs.map(s => ({ ...s, rawText: sanitizeV3Text(s.rawText || "") })),
    playlists: window.RepertoireManager ? window.RepertoireManager.getPlaylists() : [],
    selectedId: state.selectedId,
    filter: state.filter,
    opts: state.opts
  });
  const exportedDocument = new DOMParser().parseFromString(
    "<!DOCTYPE html>\n" + document.documentElement.outerHTML,
    "text/html"
  );
  exportedDocument.body.classList.add("manager-home-active");
  exportedDocument.body.classList.remove("manager-stage-active", "stage-live", "playlist-playing");

  exportedDocument.querySelectorAll("script").forEach(script => {
    if (script.id === "embedded-resenha" || /^\s*window(?:\.__EMBEDDED_RESENHA__|\["__EMBEDDED_RESENHA__"\])\s*=/.test(script.textContent)) {
      script.remove();
    }
  });

  const exportCards = Array.from(exportedDocument.querySelectorAll(".glass-card")).filter(card =>
    card.textContent.includes("Exportação Offline para Celular") ||
    card.querySelector("#btn-export-mobile, #btn-resanitize")
  );
  exportCards.slice(1).forEach(card => card.remove());
  if (exportCards[0]) {
    ["btn-export-mobile", "btn-resanitize"].forEach(id => {
      const buttons = exportCards[0].querySelectorAll("#" + id);
      buttons.forEach((button, index) => { if (index > 0) button.remove(); });
    });
  }

  const embeddedScript = exportedDocument.createElement("script");
  embeddedScript.id = "embedded-resenha";
  embeddedScript.textContent = 'window["__EMBEDDED_RESENHA__"]=' + payload.replace(/<\/script/gi, "<\\/script") + ";";
  exportedDocument.head.appendChild(embeddedScript);
  const exported = "<!DOCTYPE html>\n" + exportedDocument.documentElement.outerHTML;
  const blob = new Blob([exported], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "resenha_sertaneja_mobile.html";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("HTML mobile completo exportado!");
}

// app.js imports classic scripts after DOMContentLoaded; bind stage controls
// immediately to the existing HTML, without re-running legacy startup.
document.getElementById("stage-prev").addEventListener("click", () => v3Move(-1));
document.getElementById("stage-next").addEventListener("click", () => v3Move(1));
document.getElementById("stage-font").addEventListener("click", () => {
    v3Font = v3Font >= 18 ? 12 : v3Font + 2;
    renderV3Stage();
});

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".bottom-tabs button").forEach(b => b.addEventListener("click", () => {
    if (["stage", "queue", "editor", "system"].includes(b.dataset.mobileTab)) switchV3MobileTab(b.dataset.mobileTab);
  }));

  if (window.innerWidth <= 1023) switchV3MobileTab("stage");
  const auditPane = document.getElementById("tab-audit");
  if (auditPane && !document.getElementById("btn-export-mobile")) {
    const box = document.createElement("div");
    box.className = "glass-card";
    box.innerHTML = '<div class="pane-head"><h3>Exportação Offline para Celular</h3></div><p>Gera um HTML único com todas as músicas, ajustes e cifras já incorporados.</p><button class="btn btn-primary" id="btn-export-mobile"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 18h4"/></svg>Exportar HTML p/ Celular (Tudo Embutido)</button><button class="btn" id="btn-resanitize" style="margin-left:8px">Re-sanitizar e Re-auditar Todas</button>';
    auditPane.insertBefore(box, auditPane.firstChild);
    document.getElementById("btn-export-mobile").addEventListener("click", exportMobileHtml);
    document.getElementById("btn-resanitize").addEventListener("click", () => {
      state.songs.forEach(s => { s.rawText = sanitizeV3Text(s.rawText || "") });
      saveState();
      renderAudit();
      renderV3Stage();
      toast("Sanitização e auditoria recalculadas.");
    });
  }
});


// Boot

document.querySelectorAll(".chip").forEach(x => x.classList.toggle("active", x.dataset.filter === state.filter));
renderSidebar();
renderEditor();
renderV3Stage();

(() => {
  document.addEventListener("touchstart", () => {}, { passive: true });

  const interactiveSelector = "button, .chip, .song-item, .tab-btn, a.btn";
  const activePointers = new Map();

  document.addEventListener("pointerdown", event => {
    const control = event.target.closest(interactiveSelector);
    if (!control || control.disabled) return;

    control.classList.add("tactile-pressed");
    const bounds = control.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "tap-ripple";
    ripple.style.left = (event.clientX - bounds.left) + "px";
    ripple.style.top = (event.clientY - bounds.top) + "px";
    control.appendChild(ripple);
    ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
    activePointers.set(event.pointerId, control);

    try { navigator.vibrate?.(8); } catch (_) {}
  }, { passive: true });

  const releasePointer = event => {
    const control = activePointers.get(event.pointerId);
    if (!control) return;
    control.classList.remove("tactile-pressed");
    activePointers.delete(event.pointerId);
  };

  document.addEventListener("pointerup", releasePointer, { passive: true });
  document.addEventListener("pointercancel", releasePointer, { passive: true });
})();
