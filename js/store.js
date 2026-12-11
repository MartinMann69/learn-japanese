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
    noListening: false,  // can't play sound right now: no listening questions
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
    return fromSaved(JSON.parse(raw));
  } catch {
    return DEFAULTS();
  }
}

// Deep-merge saved data over defaults so new fields get sensible values. The defaults double as a type schema:
// a field whose default is a number / boolean / string only accepts that type (backups and synced data are
// untrusted, and these values end up in markup), and a section whose default is an object only accepts an object.
function merge(base, saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(saved)) {
    if (k === '__proto__') continue;
    const b = base[k];
    if (b && typeof b === 'object' && !Array.isArray(b)) out[k] = merge(b, v);
    else if (typeof b === 'number') out[k] = v !== null && v !== '' && Number.isFinite(+v) ? +v : b;
    else if (typeof b === 'boolean') out[k] = typeof v === 'boolean' ? v : b;
    else if (typeof b === 'string') out[k] = typeof v === 'string' ? v : b;
    else if (Array.isArray(b)) out[k] = Array.isArray(v) ? v : b;
    else out[k] = v; // null defaults (streak.lastDay) and unknown keys
  }
  return out;
}

// merge() over defaults plus the per-day counters (a map, so not covered by the default schema).
function fromSaved(obj) {
  const s = merge(DEFAULTS(), obj);
  for (const [k, d] of Object.entries(s.days)) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) { delete s.days[k]; continue; }
    for (const f of ['xp', 'answered', 'correct']) d[f] = Number(d[f]) || 0;
  }
  return s;
}

// Another tab / window of the app saved: pick its state up (without saving again) so this tab's next save()
// doesn't overwrite that progress with stale data. The 'storage' event never fires in the tab that saved.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', e => {
    if (e.key !== KEY) return;
    try { state = e.newValue ? fromSaved(JSON.parse(e.newValue)) : DEFAULTS(); } catch { return; }
    listeners.forEach(fn => fn(state));
  });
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
  state = fromSaved(data);
  save();
}

export function resetAll() { state = DEFAULTS(); save(); }

// Replace the whole state (used by sync after merging with another device).
export function replaceState(obj) { state = fromSaved(obj); save(); }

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
