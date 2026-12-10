// Daily quests: 3 small goals a day (stable per date), a bonus chest for finishing all three,
// and a weekly challenge (goal met on 5 different days, Mon–Sun). See docs/ARCHITECTURE.md.
//
//   initQuests()                 called once at boot: generates today's quests, listens to activity
//   mountQuests(el, {compact})   Home (compact) / Study hub (full); re-renders live while mounted
//
// State (owned here): state.quests = {
//   day, list: [{ id, type, target, progress, reward, done }], chestClaimed,
//   weekly: { week, claimed }, totalCompleted, chests, weeklies, updatedAt }
import { getState, save, subscribe, dayKey } from './store.js';
import { addXP, on, registerAchievements, checkAchievements } from './gamify.js';
import { LEARN_PATH, CHARS } from './data/kana.js';
import { esc, toast, confetti, sfx, buzz } from './ui.js';

export const CHEST_XP = 10;
export const WEEKLY_XP = 25;
export const WEEKLY_DAYS = 5;

// ---------------- quest pool ----------------
// tier: easy | medium | varied — one of each is picked per day.
// target(m, ctx): m scales with the daily goal (0.5 / 1 / 1.5 / 2).
// inc(e): how much an activity event advances the quest; step() overrides for "best score" quests.
const nice = n => Math.max(1, n < 10 ? Math.round(n) : Math.round(n / 5) * 5);

export const QUEST_DEFS = {
  'correct-any': {
    tier: 'easy', icon: '✅', route: 'kana', reward: 5,
    target: m => nice(20 * m),
    text: n => `Answer ${n} questions correctly`,
    hint: 'Any practice counts: kana, vocabulary, kanji, reading…',
    inc: e => e.type === 'answer' && e.correct ? 1 : 0,
  },
  'correct-kana': {
    tier: 'easy', icon: 'あ', ja: true, route: 'kana', reward: 5,
    target: m => nice(15 * m),
    text: n => `Get ${n} kana right`,
    hint: 'Lessons, reviews and practice in the Kana tab.',
    inc: e => e.type === 'answer' && e.kind === 'kana' && e.correct ? 1 : 0,
  },
  'correct-vocab': {
    tier: 'easy', icon: '🗂️', route: 'vocab', reward: 5,
    target: m => nice(10 * m),
    text: n => `Get ${n} vocabulary words right`,
    hint: 'Study any flashcard deck.',
    inc: e => e.type === 'answer' && e.kind === 'vocab' && e.correct ? 1 : 0,
  },
  'sessions': {
    tier: 'medium', icon: '🏁', route: 'kana', reward: 10,
    target: m => (m <= 0.5 ? 1 : m <= 1 ? 2 : 3),
    text: n => (n === 1 ? 'Finish a practice session' : `Finish ${n} practice sessions`),
    hint: 'Any session you complete to the end counts.',
    inc: e => (e.type === 'session' ? 1 : 0),
  },
  'perfect': {
    tier: 'medium', icon: '✨', route: 'kana', reward: 10,
    target: () => 1,
    text: () => 'Finish a session with no mistakes',
    hint: 'At least 5 questions. Take your time!',
    inc: e => (e.type === 'session' && e.perfect && (e.questions || 0) >= 5 ? 1 : 0),
  },
  'kanji': {
    tier: 'medium', icon: '漢', ja: true, route: 'kanji', reward: 10,
    target: m => nice(8 * m),
    text: n => `Get ${n} kanji answers right`,
    hint: 'Practise in the Kanji section.',
    inc: e => (e.type === 'answer' && e.kind === 'kanji' && e.correct ? 1 : 0),
  },
  'write': {
    tier: 'medium', icon: '🖌️', route: 'kana', reward: 10,
    target: m => nice(5 * m),
    text: n => `Write ${n} kana or kanji by hand`,
    hint: 'Use “Write” mode in kana practice, or kanji stroke practice.',
    // Kanji writing reports 'kanji-written'; don't also count a kanji 'answer' with mode 'write'.
    inc: e => ((e.type === 'answer' && e.mode === 'write' && e.kind !== 'kanji') || e.type === 'kanji-written' ? 1 : 0),
  },
  'speed': {
    tier: 'medium', icon: '⏱️', route: 'speed', reward: 10,
    target: (m, ctx) => (ctx.speedBest > 0 ? Math.max(5, Math.round(ctx.speedBest * 0.8)) : nice(10 * m)),
    text: n => `Score ${n}+ in the speed challenge`,
    hint: '60 seconds — your best score today counts.',
    progressLabel: (p, t) => `best ${p} / ${t}`,
    step: (q, e) => (e.type === 'speed-score' ? Math.max(q.progress, Number(e.score) || 0) : q.progress),
  },
  'reading': {
    tier: 'varied', icon: '📖', route: 'reading', reward: 10,
    target: m => nice(3 * m),
    text: n => `Read ${n} sentences`,
    hint: 'Short sentences in the Reading section.',
    available: ctx => ctx.readingOk,
    inc: e => (e.type === 'answer' && e.kind === 'reading' ? 1 : 0),
  },
  'speak': {
    tier: 'varied', icon: '🎙️', route: 'speak', reward: 10,
    target: m => nice(5 * m),
    text: n => `Say ${n} words correctly out loud`,
    hint: 'Pronunciation practice with your microphone.',
    available: ctx => ctx.speakOk,
    inc: e => (e.type === 'speak' && e.correct ? 1 : 0),
  },
  'pdf': {
    tier: 'varied', icon: '📄', route: 'materials', reward: 10,
    target: () => 1,
    text: () => 'Study one of your PDFs',
    hint: 'Open a PDF from your teacher and tap “I studied this today”.',
    available: ctx => ctx.pdfOk,
    inc: e => (e.type === 'pdf-study' ? 1 : 0),
  },
  'homework': {
    tier: 'varied', icon: '📝', route: 'homework', reward: 15, weight: 2,
    target: () => 1,
    text: () => 'Finish a homework item',
    hint: 'Tick off something your teacher gave you.',
    available: ctx => ctx.homeworkOpen,
    inc: e => (e.type === 'homework-done' ? 1 : 0),
  },
  'lesson': {
    tier: 'varied', icon: '🌱', route: 'kana', reward: 10,
    target: () => 1,
    text: () => 'Learn a new lesson',
    hint: 'Tap “Learn next” in the Kana tab (or “Continue learning” on Home).',
    available: ctx => ctx.lessonOk,
    inc: e => (e.type === 'lesson' ? 1 : 0),
  },
  'cards': {
    tier: 'varied', icon: '➕', route: 'vocab', reward: 10,
    target: () => 3,
    text: n => `Create ${n} flashcards`,
    hint: 'Add words from class to your own deck.',
    inc: e => (e.type === 'card-created' ? 1 : 0),
  },
};

// ---------------- pure helpers (exported for tests / sync) ----------------
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function goalMultiplier(goal) {
  return goal <= 10 ? 0.5 : goal <= 30 ? 1 : goal <= 60 ? 1.5 : 2;
}

// Deterministic: same day + same context → same 3 quests.
export function generateQuests(day, ctx) {
  const rand = mulberry32(fnv1a(`hibi-quests:${day}`));
  const m = goalMultiplier(ctx.goal || 30);
  const list = [];
  for (const tier of ['easy', 'medium', 'varied']) {
    const pool = [];
    for (const [type, d] of Object.entries(QUEST_DEFS)) {
      if (d.tier !== tier || (d.available && !d.available(ctx))) continue;
      for (let i = 0; i < (d.weight || 1); i++) pool.push(type);
    }
    const r = rand(); // always consume one number per tier so tiers stay independent
    if (!pool.length) continue;
    const type = pool[Math.floor(r * pool.length)];
    const d = QUEST_DEFS[type];
    list.push({ id: `${day}:${type}`, type, target: d.target(m, ctx), progress: 0, reward: d.reward, done: false });
  }
  return list;
}

// New progress value of a quest after an activity event (capped at the target).
export function progressAfter(q, e) {
  const d = QUEST_DEFS[q.type];
  if (!d || q.done) return q.progress;
  const p = d.step ? d.step(q, e) : q.progress + (d.inc(e) || 0);
  return Math.min(q.target, p);
}

export function questText(q) {
  const d = QUEST_DEFS[q.type];
  return d ? d.text(q.target) : 'Quest';
}

// Monday of the week containing `date`, as 'YYYY-MM-DD'.
export function weekStart(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayKey(d);
}
// The 7 dates (Mon..Sun) of that week.
export function weekDates(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i));
}
export function metDaysThisWeek(days, goal, date = new Date()) {
  return weekDates(date).filter(d => (days?.[dayKey(d)]?.xp || 0) >= goal).length;
}

// Two devices can pick different quests on the same day (e.g. one generated before syncing), and the
// sync merge keeps the union of both lists. Keep one quest per tier again: every finished one (its XP
// was paid), otherwise the one furthest along. Deterministic, so both devices end up with the same list.
export function reconcileList(list) {
  if (!Array.isArray(list)) return [];
  const groups = new Map();
  for (const q of list) {
    if (!q || typeof q !== 'object') continue;
    const tier = QUEST_DEFS[q.type]?.tier || `?${q.id}`;
    if (!groups.has(tier)) groups.set(tier, []);
    groups.get(tier).push(q);
  }
  const keep = new Set();
  const ratio = q => (Number(q.progress) || 0) / Math.max(1, Number(q.target) || 1);
  for (const g of groups.values()) {
    const done = g.filter(q => q.done);
    if (done.length) { done.forEach(q => keep.add(q)); continue; }
    keep.add(g.reduce((a, b) => (ratio(b) > ratio(a) || (ratio(b) === ratio(a) && String(b.id) < String(a.id)) ? b : a)));
  }
  const order = q => ['easy', 'medium', 'varied'].indexOf(QUEST_DEFS[q.type]?.tier);
  return list.filter(q => keep.has(q)).sort((a, b) => order(a) - order(b));
}

// Merge two copies of state.quests (e.g. from two devices). Keeps the newest day and the most progress.
export function mergeQuests(a = {}, b = {}) {
  const A = normalize({ ...(a || {}) }), B = normalize({ ...(b || {}) });
  const max = k => Math.max(A[k] || 0, B[k] || 0);
  let out;
  if (A.day === B.day) {
    const byId = new Map(B.list.map(q => [q.id, q]));
    const ids = new Set(A.list.map(q => q.id));
    const list = A.list.map(q => {
      const o = byId.get(q.id);
      return o ? { ...q, progress: Math.max(q.progress, o.progress), done: q.done || o.done } : q;
    }).concat(B.list.filter(q => !ids.has(q.id)));
    out = { ...A, list: reconcileList(list), chestClaimed: A.chestClaimed || B.chestClaimed };
  } else {
    out = { ...((A.day || '') > (B.day || '') ? A : B) };
  }
  const wa = A.weekly, wb = B.weekly;
  out.weekly = wa.week === wb.week ? { week: wa.week, claimed: wa.claimed || wb.claimed }
    : { ...((wa.week || '') > (wb.week || '') ? wa : wb) };
  out.totalCompleted = max('totalCompleted');
  out.chests = max('chests');
  out.weeklies = max('weeklies');
  out.updatedAt = max('updatedAt');
  return out;
}

// Fill in missing fields in place (state.quests starts as {}).
function normalize(q) {
  const okItem = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!Array.isArray(q.list)) q.list = [];
  else if (!q.list.every(okItem)) q.list = q.list.filter(okItem); // drop corrupt entries (e.g. from a bad sync)
  q.day ??= null;
  q.chestClaimed = !!q.chestClaimed;
  if (!q.weekly || typeof q.weekly !== 'object') q.weekly = { week: null, claimed: false };
  q.totalCompleted ||= 0;
  q.chests ||= 0;
  q.weeklies ||= 0;
  return q;
}

// ---------------- achievements ----------------
registerAchievements([
  { id: 'quests-10', icon: '🎯', name: 'Quest taker', desc: 'Complete 10 daily quests', test: s => (s.quests?.totalCompleted || 0) >= 10 },
  { id: 'quests-50', icon: '🏹', name: 'Quest master', desc: 'Complete 50 daily quests', test: s => (s.quests?.totalCompleted || 0) >= 50 },
  { id: 'chests-7', icon: '🎁', name: 'Treasure hunter', desc: 'Open 7 bonus chests', test: s => (s.quests?.chests || 0) >= 7 },
  { id: 'weekly-1', icon: '🏅', name: 'Weekly warrior', desc: 'Complete a weekly challenge', test: s => (s.quests?.weeklies || 0) >= 1 },
]);

// ---------------- runtime ----------------
const mounted = new Set();   // { el, compact }
const justDone = new Map();  // quest id -> time it was completed (for the pop animation)
let chestOpenedAt = 0;
let started = false;
let lastSig = '';

function Q() {
  const s = getState();
  if (!s.quests || typeof s.quests !== 'object' || Array.isArray(s.quests)) s.quests = {};
  return normalize(s.quests);
}

// After a sync merge today's list may hold two quests of the same tier; trim it back (see reconcileList).
function tidy() {
  const q = Q();
  if (q.day !== dayKey() || q.list.length <= 3) return;
  const list = reconcileList(q.list);
  if (list.length === q.list.length) return;
  q.list = list;
  q.updatedAt = Date.now();
  save();
}

// Reading sentences unlock as kana become known; with the first 6 hiragana rows (30 kana) at least
// 6 sentences are readable, enough for a "read N sentences" quest.
const READING_MIN_KANA = 30;

// Things that depend on this device / current progress when picking quests.
export function buildCtx(s) {
  const learned = Array.isArray(s.learned) ? s.learned : [];
  const hw = s.homework && typeof s.homework === 'object' ? Object.values(s.homework) : [];
  return {
    goal: s.settings?.dailyGoal || 30,
    speakOk: typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition),
    readingOk: knownHiragana(s, learned) >= READING_MIN_KANA,
    pdfOk: (s.stats?.pdfsAdded || 0) > 0 || (s.stats?.pdfStudySessions || 0) > 0 || Object.keys(s.repoMaterials || {}).length > 0,
    // Items that were already paid once (xpGiven) don't send 'homework-done' again, so they can't finish the quest.
    homeworkOpen: hw.some(h => h && typeof h === 'object' && h.id && !h.done && !h.xpGiven && !s.deleted?.[h.id]),
    lessonOk: ['h', 'k'].some(sc => LEARN_PATH.some(r => !learned.includes(`${sc}:${r}`))),
    speedBest: speedBest(s.speed),
  };
}

// Hiragana the learner can read: taught through a lesson, or answered correctly at least once
// (same rule as the Reading screen uses to unlock sentences).
function knownHiragana(s, learned) {
  const rows = new Set(learned.filter(x => String(x).startsWith('h:')).map(x => String(x).slice(2)));
  return CHARS.h.filter(c => rows.has(c.row) || (s.srs?.[c.id]?.box || 0) >= 1).length;
}

// state.speed (owned by views/speed.js) = { best: { mode: score }, history: { mode: [{ score, at }] } }.
// Use the best score of the mode played most recently (falls back to the overall best).
export function speedBest(sp) {
  if (!sp || typeof sp !== 'object') return 0;
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const best = sp.best && typeof sp.best === 'object' ? sp.best : {};
  let lastMode = null, lastAt = -1;
  if (sp.history && typeof sp.history === 'object') {
    for (const [mode, list] of Object.entries(sp.history)) {
      if (!Array.isArray(list)) continue;
      for (const e of list) if (e && num(e.at) > lastAt) { lastAt = num(e.at); lastMode = mode; }
    }
  }
  if (lastMode && num(best[lastMode]) > 0) return num(best[lastMode]);
  return Math.max(0, ...Object.values(best).map(num));
}

// Regenerate quests when the date changed. Returns true if it did.
function ensureToday() {
  const q = Q();
  const day = dayKey();
  if (q.day === day && q.list.length) return false;
  // Yesterday's chest was earned but never opened: open it automatically so it isn't lost.
  const pendingChest = q.list.length > 0 && q.list.every(x => x.done) && !q.chestClaimed && q.day && q.day !== day;
  q.day = day;
  q.list = generateQuests(day, buildCtx(getState()));
  q.chestClaimed = false;
  q.updatedAt = Date.now();
  if (pendingChest) {
    q.chests++;
    addXP(CHEST_XP, 'quest-chest'); // saves
    later(() => {
      toast(`<b>Yesterday's bonus chest</b><br>Opened for you: +${CHEST_XP} XP`, { icon: '🎁', timeout: 4500, cls: 'gold' });
      checkAchievements();
    });
  } else save();
  return true;
}

const later = fn => setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, 0);

// Roll this device's quest day over (paying a pending chest) — sync calls this before merging, so a newer day
// pulled from another device can't silently drop an unopened chest. Returns true if the day changed.
export function rolloverQuests() {
  try { return ensureToday(); } catch (e) { console.error(e); return false; }
}

function onActivity(e) {
  if (!e || !e.type) return;
  ensureToday();
  const q = Q();
  const completed = [];
  let changed = false;
  for (const quest of q.list) {
    if (quest.done) continue;
    const p = progressAfter(quest, e);
    if (p === quest.progress) continue;
    quest.progress = p;
    changed = true;
    if (p >= quest.target) { quest.done = true; completed.push(quest); }
  }
  if (!changed) return;
  q.updatedAt = Date.now();
  if (!completed.length) { save(); return; }

  // Mark everything first, then one addXP (which saves → live refresh shows all completions at once).
  const now = Date.now();
  for (const [id, t] of justDone) if (now - t > 10_000) justDone.delete(id); // keep the map small
  for (const quest of completed) justDone.set(quest.id, now);
  q.totalCompleted += completed.length;
  const xp = completed.reduce((a, x) => a + (x.reward || 0), 0);
  if (xp > 0) addXP(xp, 'quest'); else save();
  const allDone = q.list.every(x => x.done);
  later(() => {
    for (const quest of completed) {
      const d = QUEST_DEFS[quest.type];
      toast(`<b>Quest complete!</b><br>${esc(questText(quest))} · +${Number(quest.reward) || 0} XP`,
        { icon: d?.ja ? `<span lang="ja">${esc(d.icon)}</span>` : esc(d?.icon || '🎯'), timeout: 4000, cls: 'gold' });
    }
    if (allDone && !q.chestClaimed) toast(`<b>All ${q.list.length} quests done!</b><br>Open your bonus chest for +${CHEST_XP} XP.`, { icon: '🎁', timeout: 5000, cls: 'gold' });
    confetti(allDone ? 140 : 80);
    buzz([20, 40, 20]);
    checkAchievements();
  });
}

function openChest() {
  const q = Q();
  if (q.chestClaimed || !q.list.length || !q.list.every(x => x.done)) return false;
  q.chestClaimed = true;
  q.chests++;
  q.updatedAt = Date.now();
  chestOpenedAt = Date.now();
  addXP(CHEST_XP, 'quest-chest'); // saves → live refresh shows the opening animation
  try { sfx.levelup(); } catch { /* audio unavailable */ }
  buzz([30, 50, 30]);
  confetti(160);
  toast(`<b>Bonus chest opened!</b><br>+${CHEST_XP} XP — great work today.`, { icon: '🎁', timeout: 4000, cls: 'gold' });
  checkAchievements();
  return true;
}

// Weekly challenge: award once when the daily goal was met on 5 days this week.
function checkWeekly() {
  const s = getState();
  const q = Q();
  const wk = weekStart();
  if (q.weekly.week !== wk) { q.weekly = { week: wk, claimed: false }; q.updatedAt = Date.now(); save(); }
  if (q.weekly.claimed) return;
  if (metDaysThisWeek(s.days, s.settings.dailyGoal) < WEEKLY_DAYS) return;
  q.weekly.claimed = true;
  q.weeklies++;
  q.updatedAt = Date.now();
  addXP(WEEKLY_XP, 'weekly-challenge');
  toast(`<b>Weekly challenge complete!</b><br>${WEEKLY_DAYS} days of practice this week · +${WEEKLY_XP} XP`, { icon: '🏅', timeout: 5000, cls: 'gold' });
  confetti(160);
  checkAchievements();
}

// Re-draw mounted widgets whenever quest state (or this week's goal days) changes — incl. sync.
function signature() {
  const s = getState();
  const met = weekDates().map(d => ((s.days?.[dayKey(d)]?.xp || 0) >= s.settings.dailyGoal ? 1 : 0)).join('');
  return JSON.stringify(s.quests || {}) + met + s.settings.dailyGoal;
}
function refresh(force = false) {
  for (const w of [...mounted]) if (!w.el.isConnected) mounted.delete(w);
  const sig = signature();
  if (!force && sig === lastSig) return;
  lastSig = sig;
  for (const w of mounted) { try { draw(w); } catch (e) { console.error(e); } }
}

// Once a minute: roll over at midnight; while something is mounted also update "new quests in…".
function tick() {
  for (const w of [...mounted]) if (!w.el.isConnected) mounted.delete(w);
  // Roll over at midnight even when no quest widget is on screen (keeps a pending chest from being lost to sync).
  const rolled = ensureToday();
  if (!mounted.size) { if (rolled) later(checkWeekly); return; }
  if (rolled) { refresh(true); later(checkWeekly); return; }
  const left = timeLeft();
  for (const w of mounted) w.el.querySelectorAll('[data-quest-left]').forEach(n => { n.textContent = left; });
}

export function initQuests() {
  if (started) return;
  started = true;
  try { ensureToday(); } catch (e) { console.error(e); }
  on('activity', onActivity);
  on('goal', () => later(checkWeekly));
  subscribe(() => {
    if ((getState().quests?.list?.length || 0) > 3) later(tidy); // synced lists can briefly hold extra quests
    if (mounted.size) refresh();
  });
  later(checkWeekly);
  setInterval(tick, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (ensureToday()) later(checkWeekly);
    refresh(true);
  });
}

export function mountQuests(el, { compact = false } = {}) {
  if (!el) return;
  if (!started) initQuests(); // safety: works even if boot init failed
  ensureToday();
  later(checkWeekly);
  const w = { el, compact, seen: new Set(), chestSeen: 0 };
  mounted.add(w);
  el.addEventListener('click', e => {
    if (e.target.closest('[data-quest-chest]')) { e.preventDefault(); openChest(); }
  });
  lastSig = signature();
  draw(w);
}

// ---------------- rendering ----------------
function timeLeft() {
  const now = new Date();
  const mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const mins = Math.max(1, Math.ceil((mid - now) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

function rowHTML(w, q) {
  // Numbers only into the markup (quest data can arrive from a backup file or a sync).
  q = { ...q, target: Number(q.target) || 0, progress: Number(q.progress) || 0, reward: Number(q.reward) || 0 };
  const d = QUEST_DEFS[q.type] || { icon: '🎯', hint: '' };
  const pct = Math.round((Math.min(q.progress, q.target) / q.target) * 100) || 0;
  const recent = justDone.has(q.id) && Date.now() - justDone.get(q.id) < 4000 && !w.seen.has(q.id);
  if (recent) w.seen.add(q.id);
  const text = esc(questText(q));
  const label = d.progressLabel ? d.progressLabel(q.progress, q.target) : `${q.progress} / ${q.target}`;
  const tag = q.done || !d.route ? 'div' : 'a';
  const href = tag === 'a' ? ` href="#/${esc(d.route)}"` : '';
  return `
    <li>
      <${tag} class="quest-row${q.done ? ' done' : ''}${recent ? ' quest-pop' : ''}"${href}>
        <span class="quest-icon"${d.ja ? ' lang="ja"' : ''} aria-hidden="true">${esc(d.icon)}</span>
        <span class="quest-body">
          <span class="quest-text">${text}</span>
          ${!w.compact && d.hint && !q.done ? `<small class="quest-hint">${esc(d.hint)}</small>` : ''}
          <span class="quest-progress">
            <span class="bar" role="progressbar" aria-label="${text}" aria-valuemin="0" aria-valuemax="${q.target}" aria-valuenow="${Math.min(q.progress, q.target)}"><i style="width:${pct}%"></i></span>
            <small>${esc(label)}</small>
          </span>
        </span>
        <span class="quest-reward">${q.done
          ? `<span class="quest-check" role="img" aria-label="Completed">✓</span>`
          : `<b>+${q.reward}</b><small>XP</small>`}</span>
      </${tag}>
    </li>`;
}

function chestHTML(state) {
  return `<span class="quest-chest ${state}" aria-hidden="true">
      <span class="quest-chest-glow"></span>
      <span class="quest-chest-lid"></span>
      <span class="quest-chest-base"><span class="quest-chest-lock"></span></span>
    </span>`;
}

function draw(w) {
  const { el, compact } = w;
  const s = getState();
  const q = Q();
  if (!q.list.length) { el.hidden = true; return; }
  el.hidden = false;
  el.classList.add('quest-card');
  el.classList.toggle('quest-compact', compact);
  el.setAttribute('aria-label', 'Daily quests');

  const doneCount = q.list.filter(x => x.done).length;
  const allDone = doneCount === q.list.length;
  const chestState = q.chestClaimed ? 'opened' : allDone ? 'ready' : 'locked';
  const animateChest = q.chestClaimed && chestOpenedAt && Date.now() - chestOpenedAt < 4000 && w.chestSeen !== chestOpenedAt;
  if (animateChest) w.chestSeen = chestOpenedAt;
  const chestCls = chestState + (animateChest ? ' opening' : '');

  const head = `
    <div class="quest-head">
      <h2 class="card-title">Daily quests <small class="muted">${doneCount}/${q.list.length}</small></h2>
      ${compact
        ? `<a class="quest-more" href="#/study">All quests →</a>`
        : `<span class="quest-reset muted small" title="Quests reset at midnight">⏳ New in <span data-quest-left>${timeLeft()}</span></span>`}
    </div>`;
  const list = `<ul class="quest-list">${q.list.map(x => rowHTML(w, x)).join('')}</ul>`;

  if (compact) {
    let foot;
    if (chestState === 'ready') {
      foot = `<button type="button" class="quest-chest-row ready" data-quest-chest aria-label="Open bonus chest, plus ${CHEST_XP} XP">
          ${chestHTML(chestCls)}<span class="quest-chest-text"><b>Open bonus chest</b><small>All quests done!</small></span><span class="quest-xp-pill">+${CHEST_XP} XP</span>
        </button>`;
    } else if (chestState === 'opened') {
      foot = `<div class="quest-chest-row opened">${chestHTML(chestCls)}<span class="quest-chest-text"><b>Chest opened ✓</b><small>New quests in <span data-quest-left>${timeLeft()}</span></small></span></div>`;
    } else {
      foot = `<p class="quest-foot muted small">🎁 Finish all ${q.list.length} for a bonus chest (+${CHEST_XP} XP)</p>`;
    }
    el.innerHTML = head + list + foot;
    return;
  }

  // ---- full (Study hub) ----
  const chestMsg = chestState === 'ready'
    ? `<button type="button" class="btn primary small" data-quest-chest>Open chest · +${CHEST_XP} XP</button>`
    : chestState === 'opened'
      ? `<span class="quest-status ok">Opened today · +${CHEST_XP} XP ✓</span>`
      : `<span class="quest-status">${q.list.length - doneCount} quest${q.list.length - doneCount === 1 ? '' : 's'} to go</span>`;
  const chest = `
    <div class="quest-section quest-chest-box ${chestState}">
      ${chestState === 'ready'
        ? `<button type="button" class="quest-chest-btn" data-quest-chest aria-label="Open bonus chest, plus ${CHEST_XP} XP">${chestHTML(chestCls)}</button>`
        : `<span class="quest-chest-btn">${chestHTML(chestCls)}</span>`}
      <div class="quest-section-body">
        <b>Bonus chest</b>
        <p class="muted small">Finish all ${q.list.length} daily quests to unlock it, then tap to open for <b>+${CHEST_XP} XP</b>.</p>
        ${chestMsg}
      </div>
    </div>`;

  // weekly challenge
  const goal = s.settings.dailyGoal;
  const dates = weekDates();
  const todayK = dayKey();
  const todayIdx = dates.findIndex(d => dayKey(d) === todayK);
  const met = dates.map(d => (s.days?.[dayKey(d)]?.xp || 0) >= goal);
  const metCount = met.filter(Boolean).length;
  const claimed = q.weekly.week === weekStart() && q.weekly.claimed;
  const need = Math.max(0, WEEKLY_DAYS - metCount);
  const daysLeft = 7 - todayIdx - (met[todayIdx] ? 1 : 0); // days still available, incl. today if not met yet
  const weeklyMsg = claimed || need === 0
    ? `<span class="quest-status ok">Complete! +${WEEKLY_XP} XP earned 🎉</span>`
    : need > daysLeft
      ? `<span class="quest-status">Out of reach this week — a new challenge starts Monday.</span>`
      : `<span class="quest-status">${need} more day${need === 1 ? '' : 's'} to go${!met[todayIdx] ? ' · reach today\'s goal to count today' : ''}</span>`;
  const weekly = `
    <div class="quest-section quest-weekly${claimed ? ' claimed' : ''}">
      <div class="quest-weekly-head"><b>🏅 Weekly challenge</b><span class="quest-xp-pill">+${WEEKLY_XP} XP</span></div>
      <p class="muted small">Practise on ${WEEKLY_DAYS} different days this week (Mon–Sun). A day counts when you reach your daily goal of ${goal} XP.</p>
      <ol class="quest-days" aria-label="Days with goal reached this week: ${metCount} of 7">
        ${dates.map((d, i) => {
          const xp = s.days?.[dayKey(d)]?.xp || 0;
          const name = d.toLocaleDateString(undefined, { weekday: 'long' });
          return `<li class="quest-day${met[i] ? ' met' : ''}${i === todayIdx ? ' today' : ''}${i > todayIdx ? ' future' : ''}" title="${esc(name)}: ${xp} XP">
            <span class="quest-day-dot" aria-hidden="true">${met[i] ? '✓' : ''}</span>
            <small aria-hidden="true">${esc(d.toLocaleDateString(undefined, { weekday: 'narrow' }))}</small>
            <span class="quest-sr">${esc(name)}: ${met[i] ? 'goal reached' : 'not yet'}</span>
          </li>`;
        }).join('')}
      </ol>
      <div class="quest-progress">
        <span class="bar" role="progressbar" aria-label="Weekly challenge" aria-valuemin="0" aria-valuemax="${WEEKLY_DAYS}" aria-valuenow="${Math.min(metCount, WEEKLY_DAYS)}"><i style="width:${Math.min(100, (metCount / WEEKLY_DAYS) * 100)}%"></i></span>
        <small>${Math.min(metCount, WEEKLY_DAYS)} / ${WEEKLY_DAYS} days</small>
      </div>
      ${weeklyMsg}
    </div>`;

  const stats = `<p class="quest-stats muted small">🏆 ${q.totalCompleted} quest${q.totalCompleted === 1 ? '' : 's'} completed · 🎁 ${q.chests} chest${q.chests === 1 ? '' : 's'} opened${q.weeklies ? ` · 🏅 ${q.weeklies} weekly` : ''}</p>`;

  el.innerHTML = head + `<p class="muted small quest-intro">Three new quests every day — tap one to jump straight in.</p>` + list + chest + weekly + stats;
}
