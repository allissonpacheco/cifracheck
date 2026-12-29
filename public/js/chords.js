const INITIAL_SONGS = window.__CIFRACHECK_SONGS__;

// ==================== 1. DADOS BASE (26 FAIXAS / 54 ENTRADAS / 49 ÚNICAS) ====================


const RHYTHMS = {
  B1: {
    code: "B1",
    name: "Balada / Sofrência",
    short: "↓ ↓ ↑ ↑ ↓ ↓",
    count: "1   2  e  3  e   4",
    arrows: [
      { sym: "↓", cls: "dn", lbl: "1" },
      { sym: "↓", cls: "dn", lbl: "2" },
      { sym: "↑", cls: "up", lbl: "e" },
      { sym: "↑", cls: "up", lbl: "3" },
      { sym: "↓", cls: "dn", lbl: "e" },
      { sym: "↓", cls: "dn", lbl: "4" }
    ],
    desc: "Padrão 4/4 lento/médio (65–105 bpm). Um ciclo por acorde longo; em trocas rápidas, divida em 2 puxadas ↓ ↓."
  },
  B2: {
    code: "B2",
    name: "Guarânia (3/4)",
    short: "↓ ↑ ↑",
    count: "1   2   3",
    arrows: [
      { sym: "↓", cls: "dn", lbl: "1" },
      { sym: "↑", cls: "up", lbl: "2" },
      { sym: "↑", cls: "up", lbl: "3" }
    ],
    desc: "Valssinha sertaneja 3/4. Uso exclusivo em Boate Azul (Faixa 17A, ~98 bpm). Acentue levemente o tempo 1."
  },
  B3: {
    code: "B3",
    name: "Animada / Universitária",
    short: "↓ ↓ ↑ ↑ ↓ ↑",
    count: "1   2  e  3  e  4  e",
    arrows: [
      { sym: "↓", cls: "dn", lbl: "1" },
      { sym: "↓", cls: "dn", lbl: "2" },
      { sym: "↑", cls: "up", lbl: "e" },
      { sym: "↑", cls: "up", lbl: "3" },
      { sym: "↓", cls: "dn", lbl: "4" },
      { sym: "↑", cls: "up", lbl: "e" }
    ],
    desc: "Levada pop-sertaneja para cima (112–148 bpm). Em versos calmos pode reduzir para ↓ ↓."
  },
  B4: {
    code: "B4",
    name: "Vaneira (com abafado)",
    short: "↓ ↑ X ↑ ↓ ↑",
    count: "1  e  2  e  3  e",
    arrows: [
      { sym: "↓", cls: "dn", lbl: "1" },
      { sym: "↑", cls: "up", lbl: "e" },
      { sym: "X", cls: "mt", lbl: "2" },
      { sym: "↑", cls: "up", lbl: "e" },
      { sym: "↓", cls: "dn", lbl: "3" },
      { sym: "↑", cls: "up", lbl: "e" }
    ],
    desc: "Vaneirão gaúcho/sertanejo (82–124 bpm). X = batida percussiva abafando as cordas com a lateral da mão."
  }
};

// ==================== 2. DICIONÁRIO DE ACORDES ABERTOS (ZERO PESTANA) ====================
// strings: [E6, A5, D4, G3, B2, e1] (-1 = X, 0 = O, >0 = casa)
const CHORD_SHAPES = {
  "G":    { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3] },
  "G7":   { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1] },
  "G7M":  { frets: [3, 2, 0, 0, 0, 2], fingers: [2, 1, 0, 0, 0, 3] },
  "G6":   { frets: [3, 2, 0, 0, 0, 0], fingers: [2, 1, 0, 0, 0, 0] },
  "D":    { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2] },
  "D7":   { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3] },
  "D9":   { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0] },
  "D4":   { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 3, 4] },
  "D7M":  { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 2, 3] },
  "Em":   { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
  "Em7":  { frets: [0, 2, 2, 0, 3, 0], fingers: [0, 1, 2, 0, 3, 0] },
  "C":    { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0] },
  "C7":   { frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0] },
  "C7M":  { frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0] },
  "C9":   { frets: [-1, 3, 2, 0, 3, 3], fingers: [0, 2, 1, 0, 3, 4] },
  "Am":   { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0] },
  "Am7":  { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0] },
  "A":    { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0] },
  "A7":   { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0] },
  "A9":   { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 2, 3, 0, 0] },
  "A7M":  { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0] },
  "E":    { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
  "E7":   { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0] },
  "Dm":   { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1] },
  "F7M":  { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0], note: "subst. F" },
  "B7":   { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4], note: "subst. B" },
  "Bm7":  { frets: [-1, 2, 0, 2, 0, 2], fingers: [0, 1, 0, 2, 0, 3], note: "subst. Bm" },
  "Bm11": { frets: [-1, 2, 0, 2, 3, 0], fingers: [0, 1, 0, 2, 3, 0], note: "alt. Bm" }
};

const OPEN_CHORD_KEYS = new Set(Object.keys(CHORD_SHAPES));

// Pure open (preferidos no cálculo de capo sobre substituições)
const PURE_OPEN_ROOTS = new Set(["G","G7","G7M","G6","D","D7","D9","D4","D7M","Em","Em7","C","C7","C7M","C9","Am","Am7","A","A7","A9","A7M","E","E7","Dm"]);

// Lista negra explícita de pestanas (raiz canônica em sustenido + qualidade)
const BARRE_ROOTS_MAJOR = new Set(["F","F#","G#","A#","B","C#","D#"]);
const BARRE_ROOTS_MINOR = new Set(["F","F#","G","G#","A#","B","C","C#","D#"]);

const NOTES_SHARP = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const NOTES_FLAT  = ["C","Db","D","Eb","E","F","Gb","G","Ab","A","Bb","B"];
const NOTE_TO_SEMI = {
  "C":0,"B#":0,"C#":1,"Db":1,"D":2,"D#":3,"Eb":3,"E":4,"Fb":4,
  "F":5,"E#":5,"F#":6,"Gb":6,"G":7,"G#":8,"Ab":8,"A":9,"A#":10,"Bb":10,"B":11,"Cb":11
};
// Sharp vs flat preference based on target key root
const FLAT_KEY_ROOTS = new Set(["F","Bb","Eb","Ab","Db","Gb","Dm","Gm","Cm","Fm","Bbm","Ebm"]);

// Exemplos genéricos (NÃO são letras protegidas — exemplo estrutural do próprio usuário)
const DEMO_G_TEXT = `[Verso 1]  (Batida B1: ↓ ↓ ↑ ↑ ↓ ↓  |  1 ciclo por acorde)
          G                 D
Quando a noite cai devagar aqui na estrada
      Em                C
E o silêncio traz de volta a tua voz
         G                  D        (troca rápida: D → Em)
Eu já tentei mudar o rumo dessa história
      Em       C             D
Mas meu peito insiste em lembrar de nós

[Pré-Refrão]  (Pausa: 1 puxada ↓ forte em "mas")
         C               G
[PAUSA ↓] Mas se você voltar pra casa
      D                   Em
Deixa aberta a janela do luar
        C                 D
Que o violão ainda guarda o teu abraço
          G               D
Pronto pra tudo de novo começar`;

const DEMO_EB_TEXT = `Tom: Eb
[Intro] Eb  Bb  Cm  Ab

[Verso 1]
     Eb                  Bb
Na varanda o vento traz saudade antiga
     Cm                  Ab
E a estrada longa lembra o teu olhar
     Eb                  Bb
Se eu soubesse o caminho de volta pra vida
     Cm        Bb        Eb
Não deixaria o tempo te levar

[Refrão]
          Eb        Bb
Porque saudade não pede licença
          Cm        Ab
Quando a noite cai devagar
          Fm        Bb
E o coração só quer tua presença
          Ab   Bb   Eb
Pra nunca mais precisar chorar`;

// ==================== 3. MOTOR DE PARSING, TRANSPOSIÇÃO E ZERO-PESTANA ====================
const CHORD_TOKEN_RE = /^[A-G][#b]?(?:m|maj|min|dim|aug|sus|add|M|º|°|ø)?[0-9]*(?:(?:\([^)]*\)|[+#\-bM][0-9]*|º|°|ø))*(?:\/[A-G][#b]?)?$/;
const VALID_CHORD_RE = /^([A-G][#b]?)(m(?!aj)|min)?((?:\([^)]*\)|[^\/])*)(?:\/([A-G][#b]?))?$/;

function isValidChordToken(tok) {
  if (!tok) return false;
  let clean = tok.replace(/^[\[(,]+|[\],.:;!?*]+$/g, "");
  while (clean.endsWith(")") && !clean.includes("(")) clean = clean.slice(0, -1);
  if (!clean) return false;
  if (!CHORD_TOKEN_RE.test(clean)) return false;
  return /^[A-G][#b]?/.test(clean);
}

function isTabLine(line) {
  const t = line.trim();
  if (/^[eEBGDA]\|[-0-9hbp\/\\~xX()^.\s|]{3,}/.test(t)) return true;
  if (/^Parte\s+\d+\s+de\s+\d+/i.test(t)) return true;
  if (/^\[Tab\b/i.test(t)) return true;
  return false;
}

function isSectionHeader(line) {
  const t = line.trim();
  if (/^\[[^\]]+\]/.test(t) && !/\[PAUSA/i.test(t)) return true;
  if (/^(Intro|Verso|Pré-?Refrão|Refrão|Ponte|Solo|Final|Interlúdio|Primeira Parte|Segunda Parte|Terceira Parte|Dedilhado|Ritmo Padrão|Refrão Final)\b.*:?$/i.test(t)) return true;
  if (/^(Composição|Revisar composição|Menu de versões|Acordes para violão)/i.test(t)) return true;
  return false;
}

function isChordLine(line) {
  const raw = line.replace(/\t/g, "    ");
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (isTabLine(trimmed)) return false;
  if (/^\[PAUSA/i.test(trimmed)) return false;
  // Linha só com cabeçalho de seção sem acordes
  if (/^\[[^\]]+\]$/.test(trimmed)) return false;

  // Remove comentários finais como (troca rápida: ...) ou 2x / x2 e colchetes/parênteses EXTERNOS (sem quebrar C7(4/9), F7M(2)/C, Abm7(5-))
  let stripped = trimmed
    .replace(/\((?:troca|riff|frase|pausa|solo|base|tab)[^)]*\)/gi, "")
    .replace(/\b\d+x\b/gi, "").replace(/<-.*$/g, "")
    .replace(/->|←|→/g, " ")
    .replace(/[\[\]|]/g, " ")
    .replace(/(^|\s)\(+/g, "$1")
    .replace(/\)+(?=\s|$)/g, (match, offset, str) => {
      // Só remove ')' se o token imediatamente antes NÃO contiver '(' aberto
      const before = str.slice(0, offset).split(/\s+/).pop() || "";
      return before.includes("(") ? match : "";
    })
    .trim();

  // Remove prefixo tipo "Intro:" ou "[Intro]"
  stripped = stripped.replace(/^(Intro|Solo|Interlúdio|Final|Base|Ponte|Refrão|Repete|No fim)\s*:?\s*/i, "").trim();
  if (!stripped) return false;

  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;

  let chordCount = 0;
  let singleVowelWords = 0;
  for (const tok of tokens) {
    if (isValidChordToken(tok)) {
      chordCount++;
      if (tok === "A" || tok === "E" || tok === "Em") singleVowelWords++;
    } else {
      // Se contém palavras comuns em português, não é linha só de acordes
      if (tok.length >= 2 || !/^[.,;:!?-]+$/.test(tok)) {
        return false;
      }
    }
  }
  // Proteção: "E a" / "A " isolado com pontuação falharia acima; exige pelo menos 1 acorde
  // Se houver só 1 token "A" ou "E", aceita se for linha inteira com recuo ou sem maiúscula? Em Cifra Club "A" sozinho numa linha é acorde!
  return chordCount >= 1;
}

function normalizeNoteName(note, preferFlat) {
  const semi = NOTE_TO_SEMI[note];
  if (semi === undefined) return note;
  return preferFlat ? NOTES_FLAT[semi] : NOTES_SHARP[semi];
}

function parseChordParts(chordStr) {
  const clean = chordStr.trim();
  const m = clean.match(VALID_CHORD_RE);
  if (!m) return null;
  const root = m[1];
  const minor = m[2] ? "m" : "";
  const rest = m[3] || "";
  const bass = m[4] || null;
  if (NOTE_TO_SEMI[root] === undefined) return null;
  return { root, minor, rest, bass, raw: clean };
}

function transposeChordRaw(chordStr, semitones, preferFlat) {
  const p = parseChordParts(chordStr);
  if (!p) return chordStr;
  const newSemi = (NOTE_TO_SEMI[p.root] + semitones % 12 + 12) % 12;
  const newRoot = preferFlat ? NOTES_FLAT[newSemi] : NOTES_SHARP[newSemi];
  let newBass = "";
  if (p.bass && NOTE_TO_SEMI[p.bass] !== undefined) {
    const bSemi = (NOTE_TO_SEMI[p.bass] + semitones % 12 + 12) % 12;
    newBass = "/" + (preferFlat ? NOTES_FLAT[bSemi] : NOTES_SHARP[bSemi]);
  }
  return `${newRoot}${p.minor}${p.rest}${newBass}`;
}

function simplifyAndAvoidBarre(chordStr, opts) {
  const p = parseChordParts(chordStr);
  if (!p) return { out: chordStr, reason: null, isBarre: false, isOpenSubst: false };

  let root = p.root;
  let minor = p.minor;
  let rest = p.rest;
  let bass = p.bass;
  const orig = chordStr;
  const notes = [];

  // 1. Remover baixos invertidos (slash chords)
  if (bass && opts.stripSlash) {
    bass = null;
    notes.push("baixo");
  }

  // 2. Simplificar extensões raras e tensões complexas
  if (opts.simplifyExt && rest) {
    const rOrig = rest;
    // Diminutos / meio-diminutos
    if (/[º°ø]/.test(rest) || /dim/i.test(rest) || /\(5-\)/.test(rest)) {
      if (opts.removeBarres) {
        // Aproxima para dominante aberta ou menor simples (ex.: D#º -> B7 ou Em; C#º -> E7)
        const s = NOTE_TO_SEMI[root];
        // Acorde diminuto costuma funcionar como dominante um terço maior abaixo
        const domRoot = NOTES_SHARP[(s + 8) % 12];
        if (!BARRE_ROOTS_MAJOR.has(domRoot) || domRoot === "B") {
          root = domRoot;
          minor = "";
          rest = "7";
        } else {
          rest = "";
        }
        notes.push("dim→dom");
      }
    } else if (/^7M|^maj7/i.test(rest)) {
      rest = "7M";
      if (!CHORD_SHAPES[`${root}${minor}${rest}`] && root !== "F") rest = "";
    } else if (/^7\(/.test(rest) || /^7\/|^7\+/.test(rest)) {
      rest = "7";
    } else if (/^7$/.test(rest)) {
      rest = "7";
    } else if (/^9/.test(rest) || /^add9|^5\(9\)|^2/.test(rest)) {
      rest = (["C","D","A"].includes(root) && !minor) ? "9" : "";
    } else if (/^4/.test(rest) || /^sus4/.test(rest)) {
      rest = (root === "D" && !minor) ? "4" : "";
    } else if (/^6/.test(rest)) {
      rest = (root === "G" && !minor) ? "6" : "";
    } else if (/^5\+|^5\b|^aug/.test(rest)) {
      rest = "";
    } else if (/^m7/.test(rest)) {
      rest = "7";
    } else if (/^m/.test(rest)) {
      rest = "";
    } else if (!CHORD_SHAPES[`${root}${minor}${rest}`]) {
      // Fallback: mantém apenas 7 se contiver 7, senão tríade pura
      if (/7/.test(rest) && !/7M/.test(rest)) rest = "7";
      else rest = "";
    }
    if (rest !== rOrig && notes.length === 0) notes.push("ext");
  }

  let candidate = `${root}${minor}${rest}` + (bass ? `/${bass}` : "");
  // Normalizar raiz enarmônica para checagem no dicionário (Db -> C#, Bb -> A#, etc.)
  const canonRoot = NOTES_SHARP[NOTE_TO_SEMI[root]];
  let canon = `${canonRoot}${minor}${rest}`;
  let isOpenSubst = false;

  // 3. Substituições abertas sem pestana
  if (opts.removeBarres) {
    if (canon === "F" || canon === "F7" || canon === "F9" || canon === "F4" || canon === "F6") {
      candidate = "F7M"; isOpenSubst = true; notes.push("F→F7M");
    } else if (canon === "B" || canon === "B4" || canon === "B9" || canon === "B7M") {
      candidate = "B7"; isOpenSubst = true; notes.push("B→B7");
    } else if (canon === "Bm" || canon === "Bm6" || canon === "Bm7M") {
      candidate = "Bm7"; isOpenSubst = true; notes.push("Bm→Bm7");
    } else if (canon === "Dm7" || canon === "Dm9") {
      candidate = "Dm"; isOpenSubst = true; notes.push("Dm7→Dm");
    } else if (canon === "E7M" || canon === "E9" || canon === "E4") {
      candidate = "E";
    } else if (canon === "A4" || canon === "A2") {
      candidate = "A9";
    } else if (canon === "D2") {
      candidate = "D9";
    } else if (canon === "D7M") {
      candidate = "D7M";
    } else if (canon === "C4" || canon === "C2" || canon === "C9") {
      candidate = (canon === "C9") ? "C9" : "C";
    } else if (canon === "G4" || canon === "G2" || canon === "G9") {
      candidate = "G";
    }
  }

  // Checar se ainda é pestana!
  const finalP = parseChordParts(candidate);
  const fCanonRoot = finalP ? NOTES_SHARP[NOTE_TO_SEMI[finalP.root]] : canonRoot;
  const fKey = finalP ? `${fCanonRoot}${finalP.minor}${finalP.rest}` : canon;
  const isBarre = !CHORD_SHAPES[fKey] && (
    (finalP && finalP.minor === "m" && BARRE_ROOTS_MINOR.has(fCanonRoot)) ||
    (finalP && finalP.minor === "" && BARRE_ROOTS_MAJOR.has(fCanonRoot)) ||
    !OPEN_CHORD_KEYS.has(fKey)
  );
  // Mais preciso: marca pestana se não estiver no dicionário aberto (CHORD_SHAPES)
  const finalIsBarre = !CHORD_SHAPES[fKey];

  return {
    out: CHORD_SHAPES[fKey] ? fKey : candidate,
    reason: candidate !== orig ? `${orig} → ${CHORD_SHAPES[fKey] ? fKey : candidate}` : null,
    isBarre: finalIsBarre,
    isOpenSubst,
    isPureOpen: PURE_OPEN_ROOTS.has(fKey)
  };
}

function extractRawChords(text) {
  const chords = [];
  const lines = (text || "").replace(/\r/g, "").split("\n");
  for (const line of lines) {
    if (!isChordLine(line)) continue;
    const expanded = line.replace(/\t/g, "    ");
    const re = /([A-G][#b]?(?:m|maj|min|dim|aug|sus|add|M|º|°|ø)?[0-9]*(?:(?:\([^)]*\)|[+#\-bM][0-9]*|º|°|ø))*(?:\/[A-G][#b]?)?)/g;
    let m;
    while ((m = re.exec(expanded)) !== null) {
      const tok = m[1];
      const before = m.index > 0 ? expanded[m.index - 1] : " ";
      const after = m.index + tok.length < expanded.length ? expanded[m.index + tok.length] : " ";
      if (/[\s(\[|]/.test(before) && /[\s)\]|,.:;]/.test(after)) {
        if (parseChordParts(tok)) chords.push(tok);
      }
    }
  }
  return chords;
}

function detectKeyFromText(text, fallbackKey) {
  const m = (text || "").match(/^\s*Tom\s*:\s*([A-G][#b]?m?)/im);
  if (m && NOTE_TO_SEMI[m[1].replace("m","")] !== undefined) return m[1];
  const chords = extractRawChords(text);
  if (chords.length > 0) {
    const p = parseChordParts(chords[0]);
    if (p) return p.root + p.minor;
  }
  return fallbackKey || "G";
}

function detectCapoFromText(text) {
  const m = (text || "").match(/Capotraste\s*:\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function getKeyNoteAtOffset(origKey, semitones) {
  const isMinor = origKey.endsWith("m");
  const root = isMinor ? origKey.slice(0, -1) : origKey;
  if (NOTE_TO_SEMI[root] === undefined) return origKey;
  const newSemi = (NOTE_TO_SEMI[root] + semitones % 12 + 12) % 12;
  const preferFlat = FLAT_KEY_ROOTS.has(origKey) && semitones === 0;
  return (preferFlat ? NOTES_FLAT[newSemi] : NOTES_SHARP[newSemi]) + (isMinor ? "m" : "");
}

function scoreCapoCandidate(origKey, rawChords, capo, extraShift, opts) {
  const totalShift = extraShift - capo; // formas tocadas = tom_real - capo
  const shapedKey = getKeyNoteAtOffset(origKey, totalShift);
  const preferFlat = false; // acordes abertos usam sustenidos padrão (F7M, B7, Bm7, etc.)
  let barreCount = 0;
  let substCount = 0;
  const unique = new Set();
  const barres = new Set();

  for (const ch of rawChords) {
    const t = transposeChordRaw(ch, totalShift, preferFlat);
    const res = simplifyAndAvoidBarre(t, opts);
    unique.add(res.out);
    if (res.isBarre) { barreCount++; barres.add(res.out); }
    if (res.isOpenSubst) substCount++;
  }

  let score = 0;
  score -= barreCount * 1000;      // prioridade máxima: ZERO pestana!
  score -= barres.size * 500;
  score -= substCount * 4;         // prefere formas 100% puras (G, D, Em, C, Am)
  if (capo === 0) score += 22;     // pequeno bônus sem capo se empatar
  if (capo > 5) score -= (capo - 5) * 45; // evita capo > 5 se houver alternativa ≤ 5
  if (["G","C","D","Em","Am"].includes(shapedKey)) score += 35; // famílias clássicas do sertanejo
  if (["A","E"].includes(shapedKey)) score += 16;
  score -= unique.size * 1.5;

  return { capo, totalShift, shapedKey, barreCount, barres: [...barres], substCount, score };
}

function processSong(song, globalOpts) {
  const raw = song.rawText || "";
  if (!raw.trim()) {
    const origKey = song.origKey || "G";
    const manualCapo = song.capoMode === "manual" ? (song.manualCapo || 0) : null;
    const extraShift = song.extraShift || 0;
    const estCapo = manualCapo !== null ? manualCapo : recommendDefaultCapo(origKey);
    const shapedKey = getKeyNoteAtOffset(origKey, extraShift - estCapo);
    return {
      empty: true,
      origKey,
      realKey: getKeyNoteAtOffset(origKey, extraShift),
      shapedKey,
      capo: estCapo,
      extraShift,
      chords: [],
      barres: [],
      substs: [],
      lines: [],
      maxLen: 0,
      hasTabRemoved: false
    };
  }

  const detectedKey = detectKeyFromText(raw, song.origKey);
  const origKey = song.keyOverride || detectedKey || song.origKey || "G";
  const extraShift = song.extraShift || 0;
  const opts = {
    removeBarres: globalOpts.removeBarres,
    stripSlash: globalOpts.stripSlash,
    simplifyExt: globalOpts.simplifyExt,
    stripTabs: globalOpts.stripTabs
  };

  // Filtrar linhas iniciais de cabeçalho do site e tablaturas
  const rawLines = raw.replace(/\r/g, "").split("\n");
  let tabRemovedCount = 0;
  const keptLines = [];
  for (let i = 0; i < rawLines.length; i++) {
    const l = rawLines[i].replace(/\t/g, "    ");
    if (opts.stripTabs && isTabLine(l)) { tabRemovedCount++; continue; }
    if (/^\s*(Tom\s*:|Capotraste\s*:|Composição\s*:|Revisar composição)/i.test(l)) continue;
    keptLines.push(l);
  }
  const cleanRaw = keptLines.join("\n");
  const rawChords = extractRawChords(cleanRaw);

  // Calcular melhor capo automático (0..7)
  let best;
  if (song.capoMode === "manual") {
    best = scoreCapoCandidate(origKey, rawChords, song.manualCapo || 0, extraShift, opts);
  } else {
    let candidates = [];
    for (let c = 0; c <= 7; c++) {
      candidates.push(scoreCapoCandidate(origKey, rawChords, c, extraShift, opts));
    }
    candidates.sort((a, b) => b.score - a.score);
    best = candidates[0];
  }

  // Também calcular sugestão automática caso manual tenha pestana
  let autoHint = null;
  if (best.barres.length > 0 && song.capoMode === "manual") {
    let cands = [];
    for (let c = 0; c <= 7; c++) cands.push(scoreCapoCandidate(origKey, rawChords, c, extraShift, opts));
    cands.sort((a, b) => b.score - a.score);
    if (cands[0].barres.length < best.barres.length) autoHint = cands[0];
  }

  // Transformar cada linha preservando EXATAMENTE as colunas sobre as sílabas!
  const usedChords = [];
  const usedSet = new Set();
  const substMap = new Map();
  const outLines = [];
  let maxLen = 0;
  let lastBlank = true;

  for (const line of keptLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (!lastBlank && outLines.length > 0) {
        outLines.push({ type: "blank", text: "" });
        lastBlank = true;
      }
      continue;
    }
    lastBlank = false;

    if (isSectionHeader(line)) {
      outLines.push({ type: "sec", text: trimmed });
      if (trimmed.length > maxLen) maxLen = trimmed.length;
      continue;
    }

    if (isChordLine(line)) {
      const re = /([A-G][#b]?(?:m|maj|min|dim|aug|sus|add|M|º|°|ø)?[0-9]*(?:(?:\([^)]*\)|[+#\-bM][0-9]*|º|°|ø))*(?:\/[A-G][#b]?)?)/g;
      const matches = [];
      let m;
      while ((m = re.exec(line)) !== null) {
        const tok = m[1];
        const before = m.index > 0 ? line[m.index - 1] : " ";
        const after = m.index + tok.length < line.length ? line[m.index + tok.length] : " ";
        if (/[\s(\[|]/.test(before) && /[\s)\]|,.:;]/.test(after) && parseChordParts(tok)) {
          matches.push({ idx: m.index, raw: tok, end: m.index + tok.length });
        }
      }

      if (matches.length > 0) {
        let outLine = "";
        let cursor = 0;
        const chordPositions = [];
        for (const mt of matches) {
          // Copiar texto/espaços antes do acorde, ajustando se o acorde anterior mudou de tamanho
          const gapRaw = line.slice(cursor, mt.idx);
          const targetCol = mt.idx;
          if (outLine.length < targetCol) {
            // Se é trecho só de espaços, alinha exatamente na coluna targetCol!
            if (/^\s*$/.test(gapRaw)) {
              outLine += " ".repeat(targetCol - outLine.length);
            } else {
              outLine += gapRaw;
            }
          } else if (outLine.length >= targetCol) {
            if (/^\s+$/.test(gapRaw)) {
              // Evitar colisão de acordes: garante pelo menos 1 espaço se anterior cresceu
              if (outLine.length > 0 && !/\s$/.test(outLine)) outLine += " ";
            } else {
              outLine += gapRaw;
            }
          }

          const trans = transposeChordRaw(mt.raw, best.totalShift, false);
          const simp = simplifyAndAvoidBarre(trans, opts);
          chordPositions.push({ col: mt.idx, chord: simp.out });
          outLine += simp.out;
          if (!usedSet.has(simp.out)) { usedSet.add(simp.out); usedChords.push(simp.out); }
          if (simp.reason && !substMap.has(mt.raw)) {
            substMap.set(mt.raw, trans !== mt.raw ? `${mt.raw} → ${trans} → ${simp.out}` : simp.reason);
          } else if (trans !== mt.raw && !substMap.has(mt.raw) && simp.out !== trans) {
            substMap.set(mt.raw, `${mt.raw} → ${simp.out}`);
          }
          cursor = mt.end;
        }
        outLine += line.slice(cursor);
        // Aparar espaços à direita
        outLine = outLine.replace(/\s+$/, "");
        outLines.push({ type: "chord", text: outLine, positions: chordPositions });
        if (outLine.length > maxLen) maxLen = outLine.length;
        continue;
      }
    }

    // Linha de letra (ou pausa)
    outLines.push({ type: /^\[PAUSA/i.test(trimmed) ? "note" : "lyric", text: line.replace(/\s+$/, "") });
    if (line.replace(/\s+$/, "").length > maxLen) maxLen = line.replace(/\s+$/, "").length;
  }

  // Remover branco final
  while (outLines.length > 0 && outLines[outLines.length - 1].type === "blank") outLines.pop();

  return {
    empty: false,
    origKey,
    realKey: getKeyNoteAtOffset(origKey, extraShift),
    shapedKey: best.shapedKey,
    capo: best.capo,
    extraShift,
    chords: usedChords,
    barres: best.barres,
    substs: [...substMap.values()],
    lines: outLines,
    maxLen,
    tabRemovedCount,
    autoHint
  };
}

function recommendDefaultCapo(key) {
  const map = {
    "C":0, "G":0, "D":0, "Am":0, "Em":0,
    "Eb":3, "Bb":3, "F":5, "Fm":1, "Cm":3,
    "E":4, "B":4, "Bm":2, "A":2, "F#":6, "Db":4
  };
  return map[key] !== undefined ? map[key] : 0;
}

// ==================== 4. GERADOR DE DIAGRAMA SVG DE ACORDE ====================
function generatedChordShape(name) {
  const parsed = parseChordParts(name);
  if (!parsed) return null;
  const root = NOTE_TO_SEMI[parsed.root];
  if (root === undefined) return null;
  const quality = parsed.rest || "";
  let intervals = parsed.minor ? [0, 3, 7] : [0, 4, 7];
  if (/[°ºø]|dim/i.test(quality)) intervals = [0, 3, 6];
  else if (/aug|\+/.test(quality)) intervals = [0, 4, 8];
  if (/7M|maj7/i.test(quality)) intervals.push(11);
  else if (/7|9/.test(quality)) intervals.push(10);
  if (/9/.test(quality)) intervals.push(2);
  if (/sus4/i.test(quality)) intervals = intervals.filter(interval => interval !== 4).concat(5);
  const tones = new Set(intervals.map(interval => (root + interval) % 12));
  const tuning = [40, 45, 50, 55, 59, 64];
  const candidates = tuning.map(open => [-1, 0, 1, 2, 3, 4, 5, 6, 7]
    .filter(fret => fret < 0 || tones.has((open + fret) % 12)));
  let best = null;
  const frets = [];
  function search(stringIndex, usedTones) {
    if (stringIndex === candidates.length) {
      const sounding = frets.filter(fret => fret >= 0);
      if (sounding.length < 3 || !usedTones.has(root)) return;
      const positive = frets.filter(fret => fret > 0);
      const span = positive.length ? Math.max(...positive) - Math.min(...positive) : 0;
      if (span > 4) return;
      const third = (root + (parsed.minor ? 3 : 4)) % 12;
      const hasThird = frets.some((fret, index) => fret >= 0 && (tuning[index] + fret) % 12 === third);
      if (!hasThird) return;
      const score = positive.reduce((sum, fret) => sum + fret, 0) + span * 2.5 +
        Math.max(0, 5 - sounding.length) * 2 + (usedTones.size < Math.min(3, tones.size) ? 12 : 0);
      if (!best || score < best.score) {
        let nextFinger = 1;
        const fingerByFret = new Map();
        const fingers = frets.map(fret => {
          if (fret <= 0) return 0;
          if (!fingerByFret.has(fret)) fingerByFret.set(fret, nextFinger++);
          return fingerByFret.get(fret);
        });
        best = { score, shape: { frets: frets.slice(), fingers } };
      }
      return;
    }
    for (const fret of candidates[stringIndex]) {
      frets.push(fret);
      const nextTones = new Set(usedTones);
      if (fret >= 0) nextTones.add((tuning[stringIndex] + fret) % 12);
      search(stringIndex + 1, nextTones);
      frets.pop();
    }
  }
  search(0, new Set());
  return best && best.shape;
}

function renderChordSVG(name, size = "sm", diagramShape = null) {
  const shape = diagramShape || CHORD_SHAPES[name];
  const isXL = size === "xl";
  const isLarge = size === "lg" || isXL;
  const w = isXL ? 180 : size === "lg" ? 66 : 48;
  const h = isXL ? 225 : size === "lg" ? 90 : 66;
  const padL = isXL ? 30 : size === "lg" ? 11 : 8;
  const padT = isXL ? 54 : size === "lg" ? 28 : 22;
  const gridW = w - padL * 2;
  const visibleFrets = isXL ? 5 : 4;
  const gridH = isXL ? 150 : size === "lg" ? 44 : 32;
  const sx = gridW / 5;
  const sy = gridH / visibleFrets;

  let svg = `<svg class="chord-svg-card" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">`;
  // Nome do acorde
  const titleColor = shape ? "var(--chord-stage)" : "var(--danger)";
  svg += `<text x="${w/2}" y="${isXL ? 20 : size==='lg'?16:13}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="${isXL ? 17 : size==='lg'?10:8}" font-weight="800" fill="${titleColor}">${escapeHtml(name)}</text>`;

  if (!shape) {
    svg += `<rect x="${padL}" y="${padT}" width="${gridW}" height="${gridH}" fill="var(--rose-dim)" stroke="var(--danger)" stroke-dasharray="${isXL ? "5,4" : "3,2"}"/>`;
    svg += `<text x="${w/2}" y="${padT + gridH/2 + 3}" text-anchor="middle" font-size="${isXL ? 11 : 6.5}" font-weight="700" fill="var(--danger)">SEM DIAGRAMA</text>`;
    svg += `</svg>`;
    return svg;
  }

  const positiveFrets = shape.frets.filter(fret => fret > 0);
  const firstFret = positiveFrets.length && Math.max(...positiveFrets) > visibleFrets
    ? Math.min(...positiveFrets)
    : 1;
  const lastFret = firstFret + visibleFrets - 1;
  // Nut (pestana do braço)
  if (firstFret === 1) {
    svg += `<rect x="${padL - 0.5}" y="${padT}" width="${gridW + 1}" height="${isXL ? 5 : size==='lg'?3:2.2}" fill="var(--text)"/>`;
  } else {
    svg += `<text x="${padL - 8}" y="${padT + sy * .65}" text-anchor="end" font-family="ui-monospace, monospace" font-size="${isXL ? 10 : 6}" fill="var(--text-muted)">${firstFret}fr</text>`;
  }

  // Trastes horizontais
  for (let f = 1; f <= visibleFrets; f++) {
    const y = padT + f * sy;
    svg += `<line x1="${padL}" y1="${y}" x2="${padL + gridW}" y2="${y}" stroke="#cbd5e1" stroke-width="${isXL ? 1.5 : .9}"/>`;
  }
  // Cordas verticais
  for (let s = 0; s < 6; s++) {
    const x = padL + s * sx;
    svg += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + gridH}" stroke="#64748b" stroke-width="${isXL ? (s < 3 ? 1.7 : 1.25) : (s < 3 ? 0.95 : 0.7)}"/>`;
  }

  // Bolinhas, X, O
  for (let s = 0; s < 6; s++) {
    const x = padL + s * sx;
    const fret = shape.frets[s];
    const fing = shape.fingers[s];
    if (firstFret === 1 && fret === -1) {
      svg += `<text x="${x}" y="${padT - (isXL ? 11 : 2.5)}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="${isXL ? 15 : size==='lg'?7.2:5.6}" font-weight="700" fill="var(--danger)">×</text>`;
    } else if (firstFret === 1 && fret === 0) {
      svg += `<circle cx="${x}" cy="${padT - (isXL ? 10 : 4.2)}" r="${isXL ? 5 : size==='lg'?2.3:1.8}" fill="none" stroke="#93a7c6" stroke-width="${isXL ? 1.8 : .9}"/>`;
    } else if (fret >= firstFret && fret <= lastFret) {
      const cy = padT + (fret - firstFret + 0.5) * sy;
      const r = isXL ? 10 : size === "lg" ? 4.3 : 3.2;
      svg += `<circle cx="${x}" cy="${cy}" r="${r}" fill="var(--chord-stage)"/>`;
      if (fing > 0) {
        svg += `<text x="${x}" y="${cy + (isXL ? 4 : size==='lg'?2.2:1.7)}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="${isXL ? 12 : size==='lg'?5.8:4.4}" font-weight="800" fill="#ffffff">${fing}</text>`;
      }
    }
  }

  if (size === "lg" && shape.note) {
    svg += `<text x="${w/2}" y="${h - 2}" text-anchor="middle" font-family="ui-sans-serif, sans-serif" font-size="6" font-weight="600" fill="#64748b">${escapeHtml(shape.note)}</text>`;
  } else if (isXL) {
    for (let fret = firstFret; fret <= lastFret; fret++) {
      svg += `<text x="${w - padL + 10}" y="${padT + (fret - firstFret + .72) * sy}" font-family="ui-monospace, monospace" font-size="9" fill="var(--text-muted)">${fret}</text>`;
    }
  }
  svg += `</svg>`;
  return svg;
}

function renderInteractiveChordLine(line, interactive) {
  if (line && Array.isArray(line.positions) && line.positions.length) {
    const width = Math.max(line.text.length, ...line.positions.map(item => item.col + item.chord.length));
    const tokens = line.positions.map(item => {
      const chord = escapeHtml(item.chord);
      return interactive
        ? '<button type="button" class="cif-chord-button cif-chord-token" style="left:' + item.col +
          'ch" data-stage-chord="' + chord + '" aria-label="Ver e ouvir acorde ' + chord + '">' + chord + "</button>"
        : '<span class="cif-chord-token" style="left:' + item.col + 'ch">' + chord + "</span>";
    }).join("");
    return '<span class="cif-line cif-chord cif-chord-positioned" style="width:' + width + 'ch">' + tokens + "</span>";
  }
  const text = typeof line === "string" ? line : line.text;
  const re = /([A-G][#b]?(?:m|maj|min|dim|aug|sus|add|M|º|°|ø)?[0-9]*(?:(?:\([^)]*\)|[+#\-bM][0-9]*|º|°|ø))*(?:\/[A-G][#b]?)?)/g;
  let html = "";
  let cursor = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (!parseChordParts(match[1])) continue;
    html += escapeHtml(text.slice(cursor, match.index));
    html += '<button type="button" class="cif-chord-button" data-stage-chord="' + escapeHtml(match[1]) +
      '" aria-label="Ver e ouvir acorde ' + escapeHtml(match[1]) + '">' + escapeHtml(match[1]) + "</button>";
    cursor = match.index + match[1].length;
  }
  return html + escapeHtml(text.slice(cursor));
}

function sanitizeV3Text(text) {
  let s = String(text || "")
    .replace(/[\u200B\u200C\u200D\uFEFF\u2060]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\t/g, "    ")
    .replace(/\r\n?/g, "\n");
  const badTech = /^(?:P\.M\.|frase\s*[34]|[↓↑×X\s]+)$/i;
  s = s.split("\n").filter((line, i) => {
    const t = line.trim();
    if (/\(Cifra verificada\)/i.test(t) && i < 8) return false;
    if (/^om?:\s*[A-G]/i.test(t) && i < 8) return false;
    if (/^\[Tab\b/i.test(t) || /^Parte\s+\d+\s+de\s+\d+/i.test(t)) return false;
    if (/^[EADGBEeadgbe]\|[-0-9hbp~/\\^x()*\s|]+$/.test(t)) return false;
    if (badTech.test(t)) return false;
    return true;
  }).join("\n");
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

function createV3SafetyBackup() {
  try {
    if (!localStorage.getItem("caderno_v2_backup_pre_v3")) {
      const prior = localStorage.getItem("caderno_sertanejo_v2_state");
      if (prior) localStorage.setItem("caderno_v2_backup_pre_v3", prior);
    }
  } catch (_) {}
}


window.CifraChords = { isValidChordToken, transposeChord: transposeChordRaw, processSong, renderChordSVG };
