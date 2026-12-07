// Persistent app state (progress, settings, SRS) kept in localStorage.
const KEY = 'lj-state-v1';

const DEFAULTS = () => ({
  version: 1,
  createdAt: Date.now(),
  settings: {
    dailyGoal: 30,       // XP per day
    sessionLength: 20,   // questions per practice session
    sound: true,         // sound effects
    autoSpeak: true,     // speak kana after answering
    haptics: true,
    theme: 'auto',       // auto | light | dark
    showRomajiOnChart: true,
  },
  stats: {
    xp: 0,
    answered: 0,
    correct: 0,
    sessions: 0,
    perfectSessions: 0,
    writingDone: 0,
    listeningCorrect: 0,
    typingCorrect: 0,
    bestCombo: 0,
    pdfsAdded: 0,
    pdfStudySessions: 0,
    lessonsDone: 0,
  },
  days: {},              // 'YYYY-MM-DD' -> { xp, answered, correct }
  streak: { current: 0, best: 0, lastDay: null, freezes: 0 },
  srs: {},               // charId -> { box, due, seen, correct, wrong, lastSeen }
  achievements: {},      // id -> timestamp unlocked
  learned: [],           // row ids introduced through the Learn path (per script: 'h:a')
  repoMaterials: {},     // per-device notes/progress for PDFs synced from the repo

  // ---- feature sections (each owned by one module, see docs/ARCHITECTURE.md) ----
  decks: {},             // cards.js  — user decks: id -> { id, name, source: 'user'|'pdf', pdfId?, created, updatedAt }
  cards: {},             // cards.js  — user cards: id -> { id, deck, front, reading, back, notes, imageId?, created, updatedAt }
  deleted: {},           // tombstones for sync: id -> timestamp (cards, decks, homework items)
  homework: {},          // homework.js — id -> { id, title, due, notes, pdfId?, done, doneAt?, created, updatedAt }
  quests: {},            // quests.js
  speed: {},             // views/speed.js
  reading: {},           // views/reading.js
  speak: {},             // views/speak.js
  kanji: {},             // views/kanji.js
  garden: {},            // garden.js
  updatedAt: 0,          // last local change (used by sync)
});

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS();
    return merge(DEFAULTS(), JSON.parse(raw));
  } catch {
    return DEFAULTS();
  }
}

// Deep-merge saved data over defaults so new fields get sensible values.
function merge(base, saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return saved ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(saved)) {
    out[k] = base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

export function getState() { return state; }

export function save() {
  state.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('save failed', e); }
  listeners.forEach(fn => fn(state));
}

export function update(fn) { fn(state); save(); }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function exportJSON() { return JSON.stringify(state, null, 2); }

export function importJSON(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || !data.stats) throw new Error('This file does not look like a Hibi backup.');
  state = merge(DEFAULTS(), data);
  save();
}

export function resetAll() { state = DEFAULTS(); save(); }

// Replace the whole state (used by sync after merging with another device).
export function replaceState(obj) { state = merge(DEFAULTS(), obj); save(); }

export function defaults() { return DEFAULTS(); }

// ---------- dates ----------
export function dayKey(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
export function daysBetween(a, b) {
  const pa = new Date(a + 'T00:00:00'), pb = new Date(b + 'T00:00:00');
  return Math.round((pb - pa) / 86400000);
}
export function today() {
  const k = dayKey();
  return state.days[k] || { xp: 0, answered: 0, correct: 0 };
}
