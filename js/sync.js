// Automatic progress sync between devices through a secret GitHub Gist.
//
//   initSync()              boot: wires triggers (store changes, tab visibility, online) and syncs ~2 s after start
//   renderSyncSettings(el)  the "Sync between devices" card inside Settings
//   syncNow({ manual })     run one sync cycle now → Promise<{ ok, pulled, pushed, kind?, error? }>
//   mergeStates(a, b, {device}) PURE merge of two app states (unit-tested in Node); a = local when device is given
//
// Credentials live ONLY in localStorage 'hibi-sync' = { token, gistId, lastSync, lastRemoteUpdatedAt }.
// The token is never part of the synced state, never logged and never put in a URL (Authorization header only).
//
// Sync cycle: pull gist → mergeStates(local, remote) → replaceState if something new arrived → PATCH the gist if it
// is missing something. The merge only ever takes the max / union / newer value, so a device that overwrote the gist
// with slightly stale data heals on the other device's next sync (that device still has its own data locally).
import { getState, save, subscribe, replaceState } from './store.js';
import { registerAchievements, checkAchievements, checkGoal } from './gamify.js';
import { esc, toast, confirmDialog } from './ui.js';
import { rolloverQuests } from './quests.js';
import * as db from './db.js';

// ===== MERGE START (pure: no DOM, no store; extracted and unit-tested in Node) =====
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isPrim = v => v === null || (typeof v !== 'object' && typeof v !== 'function');
const toNum = v => (isNum(v) ? v : 0);
const asArr = v => (Array.isArray(v) ? v : []);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// 'YYYY-MM-DD' → 20261207 (0 when missing) so days compare as numbers.
const dayNum = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? +d.replace(/-/g, '') : 0);

// Canonical JSON (sorted keys) — used for equality checks and deterministic tie-breaks.
export function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(x => (x === undefined ? 'null' : canon(x))).join(',') + ']';
  if (isObj(v)) {
    return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined && typeof v[k] !== 'function')
      .map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  return JSON.stringify(v) ?? 'null';
}
function cmpCanon(x, y) { const a = canon(x), b = canon(y); return a < b ? -1 : a > b ? 1 : 0; }

// Winner of two values: first ranker (higher wins) that differs decides; final tie-break is deterministic.
function pick(x, y, ...rankers) {
  if (x === undefined) return y;
  if (y === undefined) return x;
  for (const r of rankers) {
    const d = toNum(r(x)) - toNum(r(y));
    if (d) return d > 0 ? x : y;
  }
  return cmpCanon(x, y) >= 0 ? x : y;
}

// Keys of n (in order) followed by keys only o has. '__proto__' is never copied.
function keysOf(n, o) {
  const ks = Object.keys(n).filter(k => k !== '__proto__');
  for (const k of Object.keys(o)) if (k !== '__proto__' && !hasOwn(n, k)) ks.push(k);
  return ks;
}

// Union of two arrays, order: n's items then o's new ones (objects compared by content).
function unionArr(n, o) {
  const out = [], seen = new Set();
  for (const v of [...n, ...o]) {
    const k = isPrim(v) ? v : '\u0000' + canon(v);
    if (seen.has(k)) continue;
    seen.add(k); out.push(v);
  }
  return out;
}

// Generic deep merge, n = value from the newer state, o = from the older one.
// Objects recurse, numbers → max, arrays of primitives → union, anything else → newer.
// opts.boolOr: booleans → either true. opts.byId: arrays of {id} objects merge per id.
function mergeGeneric(n, o, opts = {}) {
  if (n === undefined) return o;
  if (o === undefined) return n;
  if (isObj(n) && isObj(o)) {
    const out = {};
    for (const k of keysOf(n, o)) out[k] = mergeGeneric(n[k], o[k], opts);
    return out;
  }
  if (isNum(n) && isNum(o)) return Math.max(n, o);
  if (Array.isArray(n) && Array.isArray(o)) {
    if (n.every(isPrim) && o.every(isPrim)) return unionArr(n, o);
    if (opts.byId && [...n, ...o].every(v => isObj(v) && v.id != null)) {
      const byId = new Map();
      for (const v of n) if (!byId.has(v.id)) byId.set(v.id, v);
      for (const v of o) byId.set(v.id, byId.has(v.id) ? mergeGeneric(byId.get(v.id), v, opts) : v);
      return [...byId.values()];
    }
    return n;
  }
  if (opts.boolOr && typeof n === 'boolean' && typeof o === 'boolean') return n || o;
  return n;
}

// Merge two id → record maps with fn(newerSide, olderSide) for ids present on both sides.
function mergeMap(n, o, fn) {
  if (!isObj(n) || !isObj(o)) return mergeGeneric(n, o);
  const out = {};
  for (const k of keysOf(n, o)) {
    out[k] = !hasOwn(o, k) ? n[k] : !hasOwn(n, k) ? o[k] : fn(n[k], o[k]);
  }
  return out;
}

// Earliest real timestamp (0 / missing counts as "unknown").
function minTs(x, y) {
  if (isNum(x) && isNum(y)) return x <= 0 ? y : y <= 0 ? x : Math.min(x, y);
  return mergeGeneric(x, y);
}

const pickEdited = (x, y) => pick(x, y, r => r?.updatedAt, r => r?.created);
const pickSrs = (x, y) => pick(x, y, r => r?.lastSeen, r => r?.seen);

// 'YYYY-MM-DD' shifted by k calendar days (UTC arithmetic, so no DST surprises).
function shiftDay(d, k) {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + k)).toISOString().slice(0, 10);
}

// Streak: the state with the later lastDay wins (tie: larger current); best = max.
// Bridge: if the winner's run began the day right after the loser's last goal day, and the winning device never
// saw that day's goal (e.g. PC practised yesterday, phone today before syncing), the two runs are one streak.
function mergeStreak(N, O) {
  const n = N.streak, o = O.streak;
  if (!isObj(n) || !isObj(o)) return mergeGeneric(n, o);
  const w = pick(n, o, s => dayNum(s.lastDay), s => s.current, s => s.freezes);
  const l = w === n ? o : n, W = w === n ? N : O;
  let current = toNum(w.current);
  if (dayNum(w.lastDay) && dayNum(l.lastDay) && current > 0 && toNum(l.current) > 0 &&
      shiftDay(l.lastDay, 1) === shiftDay(w.lastDay, -(current - 1))) {
    const goal = toNum(W.settings?.dailyGoal) || 30;
    const seen = isObj(W.days) ? W.days[l.lastDay] : null;
    if (!(isObj(seen) && toNum(seen.xp) >= goal)) current += toNum(l.current);
  }
  const out = { ...l, ...w };
  if (hasOwn(w, 'current') || current) out.current = current;
  out.best = Math.max(toNum(n.best), toNum(o.best), current);
  return out;
}

// Settings: per field, the device that changed it last wins (settings.changedAt[field], stamped by this module).
// Fields nobody stamped come from the older install (smaller createdAt) — so a fresh phone never overwrites a
// long-used PC's goals — then from the settings with the newer settings.updatedAt.
function mergeSettings(N, O) {
  const sn = N.settings, so = O.settings;
  if (!isObj(sn) || !isObj(so)) return mergeGeneric(sn, so);
  const tn = toNum(sn.updatedAt), to = toNum(so.updatedAt);
  const cn = toNum(N.createdAt) || Infinity, co = toNum(O.createdAt) || Infinity;
  const nBase = cn !== co ? cn < co : tn !== to ? tn > to : true; // N is already the deterministic tie winner
  const chN = isObj(sn.changedAt) ? sn.changedAt : {}, chO = isObj(so.changedAt) ? so.changedAt : {};
  const out = {};
  for (const k of keysOf(sn, so)) {
    if (k === 'updatedAt' || k === 'changedAt') continue;
    const a = toNum(chN[k]), b = toNum(chO[k]);
    const useN = a !== b ? a > b : nBase;
    const v = useN ? (sn[k] !== undefined ? sn[k] : so[k]) : (so[k] !== undefined ? so[k] : sn[k]);
    if (v !== undefined) out[k] = v;
  }
  if (isObj(sn.changedAt) || isObj(so.changedAt)) out.changedAt = mergeMap(chN, chO, (x, y) => Math.max(toNum(x), toNum(y)));
  if (hasOwn(sn, 'updatedAt') || hasOwn(so, 'updatedAt')) out.updatedAt = Math.max(tn, to);
  return out;
}

// Repo PDFs: newer record (updatedAt, then lastOpened) wins its fields; lastOpened max; studied union.
function mergeRepoItem(x, y) {
  if (!isObj(x) || !isObj(y)) return pick(x, y);
  const newer = pick(x, y, r => r.updatedAt, r => r.lastOpened);
  const older = newer === x ? y : x;
  const out = { ...older, ...newer };
  if (hasOwn(x, 'lastOpened') || hasOwn(y, 'lastOpened')) out.lastOpened = Math.max(toNum(x.lastOpened), toNum(y.lastOpened));
  if (Array.isArray(x.studied) || Array.isArray(y.studied)) out.studied = unionArr(asArr(newer.studied), asArr(older.studied));
  // User edits carry per-field times (at[field], stamped by materials.js): the later edit of each field wins, so just
  // opening the PDF on another device (lastOpened) never decides notes / done / lastPage.
  const ax = isObj(x.at) ? x.at : {}, ay = isObj(y.at) ? y.at : {};
  for (const k of ['notes', 'done', 'lastPage']) {
    const a = toNum(ax[k]), b = toNum(ay[k]);
    if (a === b) continue;
    const src = a > b ? x : y;
    if (hasOwn(src, k)) out[k] = src[k];
  }
  if (isObj(x.at) || isObj(y.at)) out.at = mergeMap(ax, ay, (p, q) => Math.max(toNum(p), toNum(q)));
  return out;
}

// Homework: the newest edit wins the record, but done/doneAt follow the newest done-toggle (doneChangedAt, stamped
// by homework.js; older records fall back to doneAt), and xpGiven stays true once XP was paid on any device.
function mergeHomeworkItem(x, y) {
  const w = pickEdited(x, y);
  if (!isObj(w)) return w;
  const r = { ...w };
  if (x?.xpGiven || y?.xpGiven) r.xpGiven = true;
  if (isObj(x) && isObj(y)) {
    const dt = h => toNum(h.doneChangedAt ?? (h.done ? h.doneAt : 0));
    const d = dt(x) !== dt(y) ? (dt(x) > dt(y) ? x : y) : w;
    if (d !== w) {
      r.done = !!d.done;
      r.doneAt = d.doneAt ?? null;
      if (d.doneChangedAt != null) r.doneChangedAt = d.doneChangedAt;
    }
  }
  return r;
}

// ---- additive counters: a per-device grow-only counter (G-counter) in state.sync.ctr ----
// Max-merging counters loses progress made on two devices between syncs (20 XP on each → 20, not 40). So each
// device records its own cumulative contribution in sync.ctr[deviceId] ('legacy' holds what existed before this
// scheme); entries merge by max and the totals everyone reads (stats.xp, days[k].xp, quests.chests, …) are their
// sum. This survives blind uploads and lost responses, because the record of who added what travels in the state.
// Only done when mergeStates gets { device } (the sync engine); otherwise counters keep the plain max rule.
const NOT_ADDITIVE = /^(best|max|min|longest)|At$/;
const ADDITIVE_SECTIONS = { quests: ['totalCompleted', 'chests', 'weeklies'], speed: ['games'], speak: ['attempts', 'correct'],
  kanji: ['written', 'lessons'], reading: ['correct'] };
const CTR_DAYS = 60; // per-device day counters are kept this many days back; older days keep their totals (max)

// The counters of a state as a nested object of numbers (days before cutoff, a dayNum, are left out).
function counterVec(s, cutoff = 0) {
  const nums = (o, filter) => {
    const r = {};
    if (isObj(o)) for (const [k, v] of Object.entries(o)) if (k !== '__proto__' && isNum(v) && !(filter && NOT_ADDITIVE.test(k))) r[k] = v;
    return r;
  };
  const out = { stats: nums(s.stats, true), days: {} };
  if (isObj(s.days)) for (const [k, d] of Object.entries(s.days)) if (dayNum(k) && dayNum(k) >= cutoff && isObj(d)) out.days[k] = nums(d);
  for (const [sec, keys] of Object.entries(ADDITIVE_SECTIONS)) {
    const o = isObj(s[sec]) ? s[sec] : {};
    out[sec] = {};
    for (const k of keys) if (isNum(o[k])) out[sec][k] = o[k];
  }
  return out;
}
// Element-wise op over nested number objects (missing = 0).
function vecOp(a, b, f) {
  const A = isObj(a) ? a : {}, B = isObj(b) ? b : {}, out = {};
  for (const k of keysOf(A, B)) {
    if (isObj(A[k]) || isObj(B[k])) out[k] = vecOp(A[k], B[k], f);
    else if (isNum(A[k]) || isNum(B[k])) out[k] = f(toNum(A[k]), toNum(B[k]));
  }
  return out;
}
const vecMax = (a, b) => vecOp(a, b, Math.max);
const vecAdd = (a, b) => vecOp(a, b, (x, y) => x + y);
const vecSub = (a, b) => vecOp(a, b, (x, y) => Math.max(0, x - y));
const ctrOf = s => (isObj(s.sync) && isObj(s.sync.ctr) ? s.sync.ctr : null);
const isZero = v => (isObj(v) ? Object.values(v).every(isZero) : !toNum(v));

// res = merged state (already a fresh clone), a = this device's state, b = the remote one.
function mergeCounters(res, a, b, device) {
  const ca = ctrOf(a), cb = ctrOf(b);
  let newest = '';
  for (const s of [a, b]) if (isObj(s.days)) for (const k of Object.keys(s.days)) if (dayNum(k) && k > newest) newest = k;
  const cutoff = newest ? dayNum(shiftDay(newest, -CTR_DAYS)) : 0;
  const trim = v => {
    if (isObj(v) && isObj(v.days)) for (const k of Object.keys(v.days)) if (dayNum(k) < cutoff) delete v.days[k];
    return v;
  };
  const ctr = {};
  if (!ca && !cb) {
    ctr.legacy = counterVec(res, cutoff); // first sync under this scheme: the old max totals become the shared base
  } else {
    for (const d of keysOf(ca || {}, cb || {})) if (d !== device) ctr[d] = trim(vecMax(ca?.[d], cb?.[d]));
    // What this device added itself: its totals minus what it knows the others added.
    let others = {};
    for (const [d, v] of Object.entries(ca || ctr)) if (d !== device) others = vecAdd(others, v);
    const own = trim(vecMax(vecMax(vecSub(counterVec(a, cutoff), others), ca?.[device]), cb?.[device]));
    if (!isZero(own) || hasOwn(ca || {}, device) || hasOwn(cb || {}, device)) ctr[device] = own; // no empty entries
  }
  // Keep the entries compact: zero counters and empty groups are the same as missing ones.
  const prune = v => {
    for (const k of Object.keys(v)) {
      if (isObj(v[k])) { prune(v[k]); if (!Object.keys(v[k]).length) delete v[k]; }
      else if (!toNum(v[k])) delete v[k];
    }
    return v;
  };
  for (const v of Object.values(ctr)) prune(v);
  let total = {};
  for (const v of Object.values(ctr)) total = vecAdd(total, v);
  // Totals = the sum; never below the plain max (protects against a state written by an older app version).
  const put = (obj, sums) => { for (const [k, v] of Object.entries(sums)) if (isNum(v)) obj[k] = Math.max(toNum(obj[k]), v); };
  if (!isObj(res.stats)) res.stats = {};
  put(res.stats, total.stats || {});
  if (!isObj(res.days)) res.days = {};
  for (const [k, d] of Object.entries(total.days || {})) {
    if (!isObj(res.days[k])) res.days[k] = { xp: 0, answered: 0, correct: 0 };
    put(res.days[k], d);
  }
  for (const sec of Object.keys(ADDITIVE_SECTIONS)) {
    if (!total[sec] || !Object.keys(total[sec]).length) continue;
    if (!isObj(res[sec])) res[sec] = {};
    put(res[sec], total[sec]);
  }
  res.sync = { ...(isObj(res.sync) ? res.sync : {}), ctr };
}

// Quests (same rules as quests.js mergeQuests): a later day replaces the older one, the same day merges per quest
// (progress max, done = either); the weekly challenge merges per week; lifetime counters take the max.
function mergeQuests(n, o) {
  if (!isObj(n) || !isObj(o)) return mergeGeneric(n, o);
  const dn = dayNum(n.day ?? n.date), dd = dayNum(o.day ?? o.date);
  const out = dn !== dd ? { ...(dn > dd ? n : o) } : mergeGeneric(n, o, { boolOr: true, byId: true });
  const wn = n.weekly, wo = o.weekly;
  if (isObj(wn) && isObj(wo)) {
    const kn = String(wn.week ?? ''), ko = String(wo.week ?? '');
    out.weekly = kn !== ko ? { ...(kn > ko ? wn : wo) } : mergeGeneric(wn, wo, { boolOr: true });
  } else if (isObj(wn) || isObj(wo)) out.weekly = isObj(wn) ? wn : wo;
  for (const k of ['totalCompleted', 'chests', 'weeklies', 'updatedAt']) {
    if (isNum(n[k]) || isNum(o[k])) out[k] = Math.max(toNum(n[k]), toNum(o[k]));
  }
  return out;
}

// Speed history entries are unique by 'at': union, oldest first, keep the last 20.
function mergeHistory(x, y) {
  const byAt = new Map();
  for (const h of [...asArr(x), ...asArr(y)]) {
    const k = isObj(h) && h.at != null ? 'at:' + h.at : 'v:' + canon(h);
    if (!byAt.has(k)) byAt.set(k, h);
    else if (isObj(h) && cmpCanon(h, byAt.get(k)) > 0) byAt.set(k, h); // same 'at', different data: deterministic
  }
  return [...byAt.values()].sort((a, b) => toNum(a?.at) - toNum(b?.at) || cmpCanon(a, b)).slice(-20);
}

// Speed: best per mode max, games max (generic), history ({ mode: [...] } or a flat list) merged with mergeHistory.
function mergeSpeed(n, o) {
  if (!isObj(n) || !isObj(o)) return mergeGeneric(n, o);
  const out = mergeGeneric(n, o);
  if (isObj(n.best) && isObj(o.best)) {
    out.best = mergeMap(n.best, o.best, (x, y) => (isObj(x) && isObj(y) && ('score' in x || 'score' in y)
      ? pick(x, y, r => r.score) : mergeGeneric(x, y)));
  }
  const hn = n.history, ho = o.history;
  if (isObj(hn) && isObj(ho)) out.history = mergeMap(hn, ho, mergeHistory);
  else if (Array.isArray(hn) && Array.isArray(ho)) out.history = mergeHistory(hn, ho);
  return out;
}

// Reading: read = union (earliest timestamp), correct = max (generic).
function mergeReading(n, o) {
  if (!isObj(n) || !isObj(o)) return mergeGeneric(n, o);
  const out = mergeGeneric(n, o);
  if (isObj(n.read) && isObj(o.read)) out.read = mergeMap(n.read, o.read, minTs);
  return out;
}

// Remove decks / cards / homework whose tombstone is at least as new as the record, cards left behind in a deleted
// deck (edited on another device after the deck was deleted there), and the SRS records of cards that are gone.
// Card ids are never reused, so a tombstoned card that no longer exists never comes back: its SRS can go.
function pruneDeleted(s) {
  const del = isObj(s.deleted) ? s.deleted : {};
  for (const key of ['decks', 'cards', 'homework']) {
    const coll = s[key];
    if (!isObj(coll)) continue;
    for (const [id, rec] of Object.entries(coll)) {
      const ts = del[id];
      if (isNum(ts) && ts >= toNum(rec?.updatedAt ?? rec?.created)) delete coll[id];
    }
  }
  const decks = isObj(s.decks) ? s.decks : {};
  const gone = new Set();
  if (isObj(s.cards)) {
    for (const [id, c] of Object.entries(s.cards)) {
      const d = isObj(c) ? c.deck : null;
      if (typeof d === 'string' && isNum(del[d]) && !hasOwn(decks, d)) {
        delete s.cards[id]; gone.add(id);
        if (isObj(s.deleted)) s.deleted[id] = Math.max(toNum(del[id]), del[d]); // so every device drops it (and its SRS)
      }
    }
  }
  if (isObj(s.srs)) {
    const cards = isObj(s.cards) ? s.cards : {};
    for (const id of [...Object.keys(del), ...gone]) {
      if (!hasOwn(cards, id) && hasOwn(s.srs, 'c:' + id)) delete s.srs['c:' + id];
    }
  }
}

// Merge two complete app states. Pure: inputs are never modified, the result shares no objects with them.
// Commutative (the "newer" state is chosen by updatedAt with a deterministic tie-break) and idempotent — except
// that with opts.device (a = this device's state) additive counters are merged as per-device G-counters (above).
export function mergeStates(a, b, { device = null } = {}) {
  if (!isObj(a) && !isObj(b)) return {};
  if (!isObj(b)) return clone(a);
  if (!isObj(a)) return clone(b);
  const ua = toNum(a.updatedAt), ub = toNum(b.updatedAt);
  const aNewer = ua !== ub ? ua > ub : cmpCanon(a, b) >= 0;
  const N = aNewer ? a : b, O = aNewer ? b : a;

  // Baseline for every key (unknown keys included), then the specific rules below.
  const out = mergeGeneric(N, O);
  const set = (k, v) => { if (v !== undefined) out[k] = v; };
  set('srs', mergeMap(N.srs, O.srs, pickSrs));
  set('days', mergeGeneric(N.days, O.days));                       // per day: max of each number
  set('stats', mergeGeneric(N.stats, O.stats));                    // max per field
  set('achievements', mergeMap(N.achievements, O.achievements, minTs));
  set('learned', Array.isArray(N.learned) && Array.isArray(O.learned) ? unionArr(N.learned, O.learned) : mergeGeneric(N.learned, O.learned));
  set('streak', mergeStreak(N, O));
  set('settings', mergeSettings(N, O));
  set('repoMaterials', mergeMap(N.repoMaterials, O.repoMaterials, mergeRepoItem));
  for (const k of ['decks', 'cards']) set(k, mergeMap(N[k], O[k], pickEdited));
  // homework: newest edit wins, but once XP was paid on any device it stays paid
  set('homework', mergeMap(N.homework, O.homework, mergeHomeworkItem));
  set('deleted', mergeMap(N.deleted, O.deleted, (x, y) => Math.max(toNum(x), toNum(y))));
  set('quests', mergeQuests(N.quests, O.quests));
  set('speed', mergeSpeed(N.speed, O.speed));
  set('reading', mergeReading(N.reading, O.reading));
  // speak (attempts/correct/words max), kanji.learnedGroups (union), garden.stageSeen (max): generic rules cover them.
  if (isNum(N.createdAt) || isNum(O.createdAt)) out.createdAt = minTs(N.createdAt, O.createdAt);
  out.updatedAt = Math.max(ua, ub);

  const res = clone(out);
  if (typeof device === 'string' && device) mergeCounters(res, a, b, device); // a = this device's state
  pruneDeleted(res);
  return res;
}

// Same data, ignoring the top-level updatedAt (which every save bumps).
export function sameData(x, y) {
  return canon({ ...(x || {}), updatedAt: 0 }) === canon({ ...(y || {}), updatedAt: 0 });
}
// ===== MERGE END =====

// ---------------- config (localStorage, this device only) ----------------
const CFG_KEY = 'hibi-sync';
const API = 'https://api.github.com';
const GIST_DESC = 'Hibi progress sync';
const FILE = 'hibi-sync.json';
const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=Hibi%20sync';
const TOKENS_PAGE = 'https://github.com/settings/tokens';
const BOOT_DELAY = 2000;
const PUSH_DEBOUNCE = 20_000;   // after the last change
const PUSH_MAX_WAIT = 90_000;   // …but never postpone a pending push longer than this
const PERIODIC = 5 * 60_000;    // gentle pull while the app stays open and visible
const KEEPALIVE_MAX = 63 * 1024; // browsers cap keepalive bodies at 64 KB
const REQUEST_TIMEOUT = 20_000;

function loadCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    return c && typeof c.token === 'string' && c.token ? c : null;
  } catch { return null; }
}
function saveCfg(patch) {
  const c = { token: '', gistId: null, lastSync: 0, lastRemoteUpdatedAt: null, ...(loadCfg() || {}), ...patch };
  try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* storage full or blocked */ }
  return c;
}
function clearCfg() { try { localStorage.removeItem(CFG_KEY); } catch { /* ignore */ } }

// Stable id of this browser profile, the key of its entry in state.sync.ctr (see mergeCounters).
const DEVICE_KEY = 'hibi-device';
let deviceFallback = null;
function deviceId() {
  const fresh = () => 'd' + (globalThis.crypto?.randomUUID?.() || (Math.random().toString(36).slice(2) + Date.now().toString(36))).replace(/-/g, '').slice(0, 16);
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^d[0-9a-z]+$/.test(id)) { id = fresh(); localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return (deviceFallback ||= fresh()); }
}
// A copy of the state with this device's own counter entry brought up to date (for uploads without a merge).
function withOwnCounters(s) {
  const r = clone(s);
  mergeCounters(r, s, s, deviceId());
  return r;
}
export function isSyncConnected() { return !!loadCfg(); }

// ---------------- achievements ----------------
registerAchievements([
  { id: 'sync-on', icon: '🔗', name: 'In sync', desc: 'Sync your progress between devices', test: (s, ctx) => !!ctx?.syncDone },
  { id: 'sync-both', icon: '📱', name: 'Phone and PC', desc: 'Bring progress over from your other device', test: (s, ctx) => !!ctx?.syncPulled },
]);

// ---------------- GitHub API ----------------
class SyncError extends Error {
  constructor(kind, detail = '', extra = {}) { super(kind + (detail ? ': ' + detail : '')); this.kind = kind; this.detail = detail; Object.assign(this, extra); }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

function headers(token, json = false) {
  const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function gh(path, token, { method = 'GET', body } = {}) {
  if (!navigator.onLine) throw new SyncError('offline');
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: headers(token, body !== undefined),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: method === 'GET' ? 'no-cache' : 'no-store', // revalidate (ETag) — never a stale cached gist
      signal: timeoutSignal(REQUEST_TIMEOUT),
    });
  } catch (e) {
    throw new SyncError(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'offline');
  }
  if (res.ok) return res;
  throw await errorFrom(res);
}

async function errorFrom(res) {
  let msg = '';
  try { msg = (await res.json())?.message || ''; } catch { /* not JSON */ }
  const remaining = res.headers.get('x-ratelimit-remaining');
  const reset = +res.headers.get('x-ratelimit-reset') * 1000;
  const retryAfter = +res.headers.get('retry-after') * 1000;
  if (res.status === 401) return new SyncError('auth', msg);
  if (res.status === 429 || (res.status === 403 && (remaining === '0' || retryAfter || /rate limit/i.test(msg)))) {
    const retryAt = retryAfter ? Date.now() + retryAfter : reset > Date.now() ? reset : Date.now() + 60_000;
    return new SyncError('rate', msg, { retryAt });
  }
  if (res.status === 403) return new SyncError('scope', msg);
  if (res.status === 404) return new SyncError('notfound', msg);
  if (res.status >= 500) return new SyncError('server', msg);
  return new SyncError('other', msg || `HTTP ${res.status}`);
}

// Look through the user's gists (a few pages) for ours. Also validates the token.
// If there are several (two devices connected at the same moment and each created one), every device picks the
// OLDEST one, so they all end up on the same gist (cycle() re-checks once per app start).
async function findGist(token) {
  const hits = [];
  for (let page = 1; page <= 5; page++) {
    const res = await gh(`/gists?per_page=100&page=${page}`, token);
    if (page === 1 && token.startsWith('ghp_')) {
      // Classic tokens report their scopes; without 'gist' we could read but never save.
      const scopes = res.headers.get('x-oauth-scopes');
      if (scopes !== null && !scopes.split(',').map(s => s.trim()).includes('gist')) throw new SyncError('scope');
    }
    const list = await res.json();
    if (!Array.isArray(list)) break;
    hits.push(...list.filter(g => g && g.id && g.description === GIST_DESC && g.files && g.files[FILE]));
    if (list.length < 100) break;
  }
  hits.sort((x, y) => String(x.created_at ?? '').localeCompare(String(y.created_at ?? '')) || String(x.id).localeCompare(String(y.id)));
  return hits[0] || null;
}

// File content: wrapped as { app: 'hibi', format: 1, savedAt, state }.
function payload(state) { return JSON.stringify({ app: 'hibi', format: 1, savedAt: Date.now(), state }); }
function parsePayload(text) {
  try {
    const o = JSON.parse(text);
    if (isObj(o) && o.app === 'hibi' && isObj(o.state)) return o.state;
    if (isObj(o) && (o.stats || o.srs)) return o; // plain state (e.g. an uploaded backup)
  } catch { /* damaged file: treated as empty and rewritten from this device */ }
  return null;
}

async function fetchRaw(url, token) {
  // Only ever send the token to GitHub's own hosts.
  let host = '';
  try { host = new URL(url).hostname; } catch { /* invalid */ }
  if (!/(^|\.)(github\.com|githubusercontent\.com)$/.test(host)) throw new SyncError('other', 'unexpected file address');
  const get = async withAuth => {
    const res = await fetch(url, { headers: withAuth ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store', signal: timeoutSignal(REQUEST_TIMEOUT) });
    if (!res.ok) throw await errorFrom(res);
    return res.text();
  };
  try { return await get(true); } catch (e) {
    if (e instanceof SyncError && e.kind !== 'notfound') throw e;
  }
  try { return await get(false); } // secret raw URLs also work without auth (if the CDN refused the header)
  catch (e) { throw e instanceof SyncError ? e : new SyncError(e?.name === 'TimeoutError' ? 'timeout' : 'offline'); }
}

async function readGist(token, id) {
  const g = await (await gh(`/gists/${encodeURIComponent(id)}`, token)).json();
  const f = g?.files?.[FILE];
  if (!f) throw new SyncError('notfound');
  const text = f.truncated || typeof f.content !== 'string' ? await fetchRaw(f.raw_url, token) : f.content;
  return { state: parsePayload(text), updatedAt: g.updated_at || null };
}

async function createGist(token, state) {
  const g = await (await gh('/gists', token, { method: 'POST', body: { description: GIST_DESC, public: false, files: { [FILE]: { content: payload(state) } } } })).json();
  return { id: g.id, updatedAt: g.updated_at || null };
}

async function writeGist(token, id, state) {
  const g = await (await gh(`/gists/${encodeURIComponent(id)}`, token, { method: 'PATCH', body: { files: { [FILE]: { content: payload(state) } } } })).json();
  return g.updated_at || null;
}

// ---------------- sync engine ----------------
const status = { busy: false, error: null, kind: null };
let inFlight = null, queued = false;
let dirty = false, dirtySince = 0;
let applying = false;       // true while we replace the state ourselves (no push scheduled for that)
let pushTimer = null;
let blockedUntil = 0;       // rate-limit back-off
let syncedOnce = false;     // a full pull happened this session (needed before a blind push on hide)
let gistChecked = false;    // the gist list was checked this session (findGist), see cycle()
let authToastShown = false;
let settingsSnap = null;    // per-field snapshot used to stamp settings.changedAt
let started = false;
let hidePushing = false;    // a keepalive push is on its way (visibilitychange + pagehide both fire)

const overlayOpen = () => { const ov = document.getElementById('overlay'); return !!ov && !ov.hidden; };

function schedulePush(ms = PUSH_DEBOUNCE) {
  if (!loadCfg()) return;
  clearTimeout(pushTimer);
  const wait = dirtySince ? Math.min(ms, Math.max(1000, dirtySince + PUSH_MAX_WAIT - Date.now())) : ms;
  pushTimer = setTimeout(() => syncNow(), wait);
}
// A study session is open: look again in a while (no max-wait clamp, or this would poll every second).
function retryLater(ms = 10_000) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => syncNow(), ms);
}

// Run one sync cycle (or queue one if a cycle is already running).
export function syncNow({ manual = false } = {}) {
  if (!loadCfg()) return Promise.resolve({ ok: false, kind: 'disconnected' });
  if (inFlight) { queued = true; return inFlight; }
  inFlight = (async () => {
    try { return await cycle(manual); }
    finally {
      inFlight = null;
      if (queued) { queued = false; setTimeout(() => syncNow(), 0); }
    }
  })();
  return inFlight;
}

async function cycle(manual) {
  const cfg = loadCfg();
  if (!cfg) return { ok: false, kind: 'disconnected' };
  if (!navigator.onLine) { setStatus({ error: null, kind: 'offline' }); return { ok: false, kind: 'offline' }; }
  if (!manual && Date.now() < blockedUntil) return { ok: false, kind: 'rate' };
  // Never swap the state under a running study session — try again shortly.
  if (!manual && overlayOpen()) { retryLater(); return { ok: false, kind: 'busy' }; }

  clearTimeout(pushTimer);
  const wasDirty = dirty, wasSince = dirtySince;
  dirty = false; dirtySince = 0;
  setStatus({ busy: true });
  const token = cfg.token;
  try {
    // 1. pull
    let gistId = cfg.gistId, remote = null, remoteUpdatedAt = cfg.lastRemoteUpdatedAt || null;
    if (gistId && !gistChecked) {
      // Once per app start: make sure we use the same gist as the other devices (see findGist).
      const found = await findGist(token);
      if (found && found.id !== gistId) gistId = found.id;
      gistChecked = true;
    }
    if (gistId) {
      try { ({ state: remote, updatedAt: remoteUpdatedAt } = await readGist(token, gistId)); }
      catch (e) { if (e.kind === 'notfound') gistId = null; else throw e; } // gist deleted → look again / recreate
    }
    if (!gistId) {
      const found = await findGist(token);
      gistChecked = true;
      if (found) { gistId = found.id; ({ state: remote, updatedAt: remoteUpdatedAt } = await readGist(token, gistId)); }
    }
    if (!loadCfg()) return { ok: false, kind: 'disconnected' }; // disconnected meanwhile

    // 2. merge (synchronous from here until the push request, so no local change can slip in between)
    let pulled = false;
    // A study session may have started while we were waiting for GitHub: never swap the state under it.
    if (overlayOpen()) {
      if (wasDirty) { dirty = true; dirtySince = wasSince || Date.now(); }
      retryLater();
      return { ok: false, kind: 'busy' };
    }
    // Roll this device's quest day over first, so a newer day from the other device can't drop an unopened chest.
    rolloverQuests();
    if (remote) {
      const local = getState();
      const merged = mergeStates(local, remote, { device: deviceId() });
      const strip = x => ({ ...x, sync: undefined });
      if (!sameData(strip(merged), strip(local))) { applyMerged(merged); pulled = true; }
      else if (canon(merged.sync ?? null) !== canon(local.sync ?? null)) {
        // Only the per-device counter bookkeeping changed: store it without re-rendering the page.
        applying = true;
        try { local.sync = merged.sync; save(); } finally { applying = false; }
      }
    }

    // Sync achievements are unlocked before the push so they travel in the same upload (no extra push for them).
    applying = true;
    try { checkAchievements({ syncDone: true, syncPulled: pulled }); } finally { applying = false; }

    // 3. push if GitHub is missing anything
    const snapshot = remote ? clone(getState()) : withOwnCounters(getState());
    if (!remote && canon(snapshot.sync ?? null) !== canon(getState().sync ?? null)) {
      // keep the counter bookkeeping we upload, so the next cycle doesn't see a difference and upload again
      applying = true;
      try { getState().sync = clone(snapshot.sync); save(); snapshot.updatedAt = getState().updatedAt; } finally { applying = false; }
    }
    let pushed = false;
    if (!gistId) {
      const g = await createGist(token, snapshot);
      gistId = g.id; remoteUpdatedAt = g.updatedAt; pushed = true;
    } else if (!remote || !sameData(snapshot, remote)) {
      remoteUpdatedAt = (await writeGist(token, gistId, snapshot)) || remoteUpdatedAt; pushed = true;
    }
    if (!loadCfg()) return { ok: false, kind: 'disconnected' };
    saveCfg({ gistId, lastSync: Date.now(), lastRemoteUpdatedAt: remoteUpdatedAt });
    syncedOnce = true;
    blockedUntil = 0; authToastShown = false; // a working sync lifts any earlier back-off
    setStatus({ busy: false, error: null, kind: null });
    return { ok: true, pulled, pushed };
  } catch (e) {
    const err = e instanceof SyncError ? e : new SyncError('other', e?.message || '');
    if (wasDirty) { dirty = true; dirtySince = wasSince || Date.now(); }
    if (err.kind === 'rate') blockedUntil = err.retryAt || Date.now() + 60_000;
    if (err.kind === 'auth' || err.kind === 'scope') blockedUntil = Infinity; // stop retrying until reconnected (Sync now still tries)
    setStatus({ busy: false, error: err, kind: err.kind });
    if ((err.kind === 'auth' || err.kind === 'scope') && !manual && !authToastShown) {
      authToastShown = true;
      toast('<b>Sync stopped</b><br>GitHub no longer accepts your token. Open Settings to connect again.', { icon: '🔗', timeout: 7000 });
    }
    return { ok: false, kind: err.kind, error: err };
  } finally {
    if (status.busy) setStatus({ busy: false });
  }
}

// Install the merged state without treating it as a local change, then refresh the page if that's safe.
function applyMerged(merged) {
  const images = st => new Set(Object.values(isObj(st?.cards) ? st.cards : {}).map(c => c?.imageId).filter(Boolean));
  const before = images(getState());
  applying = true;
  try {
    replaceState(merged);
    // Merged XP (or a lower goal from the other device) may reach today's goal without any local addXP crossing it.
    if (checkGoal()) save();
  } finally { applying = false; }
  // Card images live only in this device's IndexedDB: drop the ones whose cards were deleted on another device.
  const after = images(getState());
  for (const id of before) if (!after.has(id)) db.deleteImage(id).catch(() => { /* ignore */ });
  settingsSnap = snapSettings(getState().settings);
  rerenderIfSafe();
}

function rerenderIfSafe() {
  if (overlayOpen() || document.querySelector('.modal-backdrop')) return;
  // Pages with work in progress that a re-render would throw away (the PDF viewer reloads the PDF and loses the
  // page/snip). Other views can opt in with a data-sync-hold attribute. New data shows on the next page change.
  if (document.querySelector('#view .viewer-mode, #view [data-sync-hold]')) return;
  const ae = document.activeElement;
  // Don't wipe something the learner is typing; the new data shows on the next page change.
  if (ae && ae.matches?.('textarea, select, [contenteditable=""], [contenteditable="true"], input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range])')) return;
  const y = window.scrollY, view = document.getElementById('view'), vy = view?.scrollTop || 0;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  window.scrollTo(0, y);
  if (view) view.scrollTop = vy;
}

// Leaving the page: best-effort push with fetch keepalive (no pull — there may be no time for it).
function pushOnHide() {
  const cfg = loadCfg();
  // (Allowed during a study session: this only uploads, it never swaps the state under the session.)
  if (!cfg || !cfg.gistId || !dirty || !syncedOnce || hidePushing || !navigator.onLine) return;
  const snapshot = withOwnCounters(getState());
  const body = JSON.stringify({ files: { [FILE]: { content: payload(snapshot) } } });
  if (new Blob([body]).size > KEEPALIVE_MAX) return; // too big for keepalive → next visible sync handles it
  clearTimeout(pushTimer);
  hidePushing = true;
  const saved = getState().updatedAt;
  try {
    fetch(`${API}/gists/${encodeURIComponent(cfg.gistId)}`, { method: 'PATCH', headers: headers(cfg.token, true), body, keepalive: true, cache: 'no-store' })
      .then(res => {
        // Only clear 'dirty' if nothing changed while the request was on its way.
        if (res.ok && loadCfg()) { if (getState().updatedAt === saved) { dirty = false; dirtySince = 0; } saveCfg({ lastSync: Date.now() }); }
      })
      .catch(() => { /* next visible sync retries */ })
      .finally(() => { hidePushing = false; });
  } catch { hidePushing = false; /* keepalive unsupported */ }
}

// ---------------- settings stamping ----------------
// settings.js doesn't record when a setting changed; stamp settings.changedAt[field] so the merge can tell
// which device changed it last.
function snapSettings(st) {
  const o = {};
  for (const [k, v] of Object.entries(isObj(st) ? st : {})) if (k !== 'updatedAt' && k !== 'changedAt') o[k] = canon(v);
  return o;
}
function stampSettings(s) {
  const now = snapSettings(s.settings);
  if (!settingsSnap) { settingsSnap = now; return false; }
  const changed = Object.keys({ ...now, ...settingsSnap }).filter(k => now[k] !== settingsSnap[k]);
  settingsSnap = now;
  if (!changed.length || !isObj(s.settings)) return false;
  const t = Date.now();
  s.settings.changedAt = isObj(s.settings.changedAt) ? s.settings.changedAt : {};
  for (const k of changed) s.settings.changedAt[k] = t;
  s.settings.updatedAt = t;
  return true;
}

// ---------------- boot ----------------
export function initSync() {
  if (started) return;
  started = true;
  settingsSnap = snapSettings(getState().settings);

  subscribe(s => {
    if (applying) return;
    if (stampSettings(s)) { save(); return; } // save() runs this listener again, which then schedules the push
    if (!loadCfg()) return;
    if (!dirty) { dirty = true; dirtySince = Date.now(); }
    schedulePush();
  });

  document.addEventListener('visibilitychange', () => {
    if (!loadCfg()) return;
    if (document.visibilityState === 'visible') {
      const last = loadCfg()?.lastSync || 0;
      if (dirty || Date.now() - last > 15_000) syncNow();
    } else {
      pushOnHide();
    }
  });
  window.addEventListener('pagehide', () => { if (loadCfg()) pushOnHide(); });
  window.addEventListener('online', () => { notify(); if (loadCfg()) syncNow(); });
  window.addEventListener('offline', notify);
  window.addEventListener('storage', e => { if (e.key === CFG_KEY) notify(); }); // connected/disconnected in another tab
  setInterval(() => {
    if (loadCfg() && document.visibilityState === 'visible' && !overlayOpen()) syncNow();
  }, PERIODIC);

  if (loadCfg()) setTimeout(() => syncNow(), BOOT_DELAY);
}

// ---------------- settings UI ----------------
let mounted = null, tick = null;

function setStatus(patch) { Object.assign(status, patch); notify(); }
function notify() {
  if (!mounted || !mounted.isConnected) return;
  const mode = loadCfg() ? 'on' : 'off';
  if (mode === 'on' || mounted.dataset.mode !== mode) draw();
}

function ago(ms) {
  if (!ms) return 'not yet';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 90) return 'a minute ago';
  if (s < 45 * 60) return `${Math.round(s / 60)} minutes ago`;
  if (s < 90 * 60) return 'an hour ago';
  if (s < 22 * 3600) return `${Math.round(s / 3600)} hours ago`;
  if (s < 36 * 3600) return 'yesterday';
  return `${Math.round(s / 86400)} days ago`;
}

function friendly(e) {
  const kind = e?.kind || 'other';
  switch (kind) {
    case 'auth': return 'GitHub did not accept this token. It may be mistyped, expired or deleted. Make a new token (step 1) and try again.';
    case 'scope': return 'This token is not allowed to save gists. Make a new token and keep the “gist” box ticked.';
    case 'rate': {
      const mins = e.retryAt ? Math.max(1, Math.ceil((e.retryAt - Date.now()) / 60_000)) : 0;
      return `GitHub asked Hibi to slow down (too many requests). Sync will try again ${mins ? `in about ${mins} minute${mins === 1 ? '' : 's'}` : 'later'}.`;
    }
    case 'offline': return 'You seem to be offline. Hibi will sync when you are back online.';
    case 'timeout': return 'GitHub took too long to answer. Hibi will try again soon.';
    case 'server': return 'GitHub is having problems right now. Hibi will try again later.';
    case 'shape': return 'That does not look like a GitHub token. It is a long code that starts with “ghp_”. Copy the whole code and paste it again.';
    case 'empty': return 'Paste your token into the box first.';
    default: return `Sync did not work this time. Hibi will try again later.${e?.detail ? ` (GitHub says: ${e.detail})` : ''}`;
  }
}

const setupHTML = () => `
  <h2 class="card-title" id="sync-title">Sync between devices <small class="muted">phone ⇄ PC</small></h2>
  <p class="sync-intro muted">Keep the same progress on your phone and your PC, automatically. Hibi saves a copy in a
    <b>secret gist</b> (a private note) in your free GitHub account. It is not listed anywhere public.</p>
  <ol class="sync-steps">
    <li class="sync-step">
      <span class="sync-num" aria-hidden="true">1</span>
      <div class="sync-step-body">
        <b>Make a key (token) on GitHub</b>
        <p class="small muted">Open the link and sign in (or make a free account). The <b>gist</b> box is already ticked, so leave
          the other boxes empty. Choose an <b>Expiration</b> (for example <i>No expiration</i> or <i>1 year</i>), press
          <b>Generate token</b> at the bottom, then copy the code that starts with <code>ghp_</code>.</p>
        <a class="btn secondary small sync-open" href="${esc(TOKEN_URL)}" target="_blank" rel="noopener noreferrer">Open GitHub ↗</a>
      </div>
    </li>
    <li class="sync-step">
      <span class="sync-num" aria-hidden="true">2</span>
      <div class="sync-step-body">
        <label class="sync-label" for="sync-token"><b>Paste the token here</b></label>
        <form class="sync-form" novalidate>
          <div class="sync-input-row">
            <input id="sync-token" class="sync-token" type="password" name="hibi-sync-token" autocomplete="off"
              autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ghp_…" aria-describedby="sync-form-error">
            <button type="button" class="icon-btn sync-eye" aria-label="Show token" aria-pressed="false" title="Show / hide">👁</button>
          </div>
          <button type="submit" class="btn primary sync-connect">Connect</button>
          <p class="sync-error" id="sync-form-error" role="alert" hidden></p>
        </form>
      </div>
    </li>
    <li class="sync-step">
      <span class="sync-num" aria-hidden="true">3</span>
      <div class="sync-step-body">
        <b>Do the same on your other device</b>
        <p class="small muted">Open Hibi there → Settings → <i>Sync between devices</i>, and connect with the <b>same GitHub
          account</b>. GitHub shows a token only once, so it's fine to make a second one there.</p>
      </div>
    </li>
  </ol>
  <p class="sync-note small muted">🔒 Your token is saved only on this device and is only ever sent to GitHub.<br>
    📄 PDFs and snipped images stay on each device. Progress, cards, homework and settings sync.</p>`;

function connectedHTML() {
  const cfg = loadCfg();
  const offline = !navigator.onLine;
  const err = status.error;
  const cls = status.busy ? 'busy' : err ? 'err' : offline ? 'off' : 'ok';
  const head = status.busy ? 'Syncing…' : err ? 'Sync problem' : offline ? 'Offline' : 'Connected';
  const sub = offline && !status.busy ? 'Hibi will sync when you are back online.' : `Last synced <span class="sync-when">${ago(cfg.lastSync)}</span>`;
  const needsNewToken = err && (err.kind === 'auth' || err.kind === 'scope');
  return `
  <h2 class="card-title" id="sync-title">Sync between devices</h2>
  <div class="sync-status ${cls}" role="status" aria-live="polite">
    <span class="sync-dot" aria-hidden="true"></span>
    <div class="sync-status-text"><b>${head}</b><small class="muted">${sub}</small></div>
  </div>
  ${err ? `<p class="sync-error" role="alert">${esc(friendly(err))}${needsNewToken ? ' Press <b>Disconnect</b>, then connect again with a new token.' : ''}</p>` : ''}
  <div class="btn-row sync-actions">
    <button type="button" class="btn primary sync-now${status.busy ? ' is-busy' : ''}" ${status.busy ? 'aria-disabled="true"' : ''}><span class="sync-ico" aria-hidden="true">🔄</span> Sync now</button>
    <button type="button" class="btn danger ghost sync-disconnect">Disconnect</button>
  </div>
  <p class="sync-note small muted">Hibi syncs by itself when you open it, shortly after you practise, and when you switch
    away. PDFs and snipped images stay on each device.</p>`;
}

function draw() {
  const el = mounted;
  if (!el) return;
  const on = !!loadCfg();
  // Keep keyboard focus on the same control after re-drawing (e.g. Sync now → Syncing… → done).
  const ae = document.activeElement;
  const focusCls = ae && el.contains(ae) ? ['sync-now', 'sync-disconnect', 'sync-connect', 'sync-token', 'sync-eye'].find(c => ae.classList.contains(c)) : null;
  el.dataset.mode = on ? 'on' : 'off';
  el.innerHTML = on ? connectedHTML() : setupHTML();
  if (focusCls) {
    const target = el.querySelector('.' + focusCls) || el.querySelector(on ? '.sync-now' : '.sync-token');
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}

function showFormError(e) {
  const p = mounted?.querySelector('.sync-form-error, #sync-form-error');
  const input = mounted?.querySelector('.sync-token');
  if (input) input.setAttribute('aria-invalid', e ? 'true' : 'false');
  if (!p) return;
  p.hidden = !e;
  p.textContent = e ? friendly(e) : '';
}

const cleanToken = v => String(v || '').trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '');
const looksLikeToken = t => /^[A-Za-z0-9_]{30,255}$/.test(t);

async function connect(el) {
  const input = el.querySelector('.sync-token'), btn = el.querySelector('.sync-connect');
  const token = cleanToken(input.value);
  if (!token) { showFormError({ kind: 'empty' }); input.focus(); return; }
  if (!looksLikeToken(token)) { showFormError({ kind: 'shape' }); input.focus(); return; }
  if (!navigator.onLine) { showFormError({ kind: 'offline' }); return; }
  showFormError(null);
  btn.disabled = true; input.disabled = true; btn.textContent = 'Connecting…';
  let error = null;
  try {
    const found = await findGist(token);         // checks the token before anything is saved
    saveCfg({ token, gistId: found ? found.id : null, lastSync: 0, lastRemoteUpdatedAt: null });
    status.error = null; status.kind = null; authToastShown = false; blockedUntil = 0; gistChecked = true;
    const r = await syncNow({ manual: true });     // creates the gist on the first device
    if (!r.ok && (r.kind === 'auth' || r.kind === 'scope')) { clearCfg(); throw r.error; }
    if (r.ok) toast(r.pulled ? '<b>Connected!</b><br>Progress from your other device was combined with this one.'
      : found ? '<b>Connected!</b><br>Everything is in sync.'
        : '<b>Connected!</b><br>Now do the same on your other device.', { icon: '🔗', timeout: 5000 });
  } catch (e) {
    error = e instanceof SyncError ? e : new SyncError('other', e?.message || '');
  }
  if (!mounted?.isConnected) return;
  if (mounted.dataset.mode !== (loadCfg() ? 'on' : 'off')) draw();
  if (error && !loadCfg()) {
    showFormError(error);
    const b = mounted.querySelector('.sync-connect'), i = mounted.querySelector('.sync-token');
    if (b) { b.disabled = false; b.textContent = 'Connect'; }
    if (i) { i.disabled = false; if (!i.value) i.value = token; i.focus({ preventScroll: true }); }
  } else {
    draw();
    mounted.querySelector('.sync-now')?.focus({ preventScroll: true });
  }
}

async function disconnect() {
  const ok = await confirmDialog(`Stop syncing on <b>this device</b>?<br><br>Your progress stays here, and the copy on GitHub is kept,
    so you can connect again any time. To stop everywhere, disconnect on your other device too. You can also delete the token on
    <a href="${TOKENS_PAGE}" target="_blank" rel="noopener noreferrer">GitHub</a>.`, { ok: 'Disconnect', danger: true });
  if (!ok) return;
  clearCfg();
  clearTimeout(pushTimer);
  dirty = false; dirtySince = 0; syncedOnce = false; blockedUntil = 0; gistChecked = false;
  status.error = null; status.kind = null;
  draw();
  toast('Sync turned off on this device', { icon: '🔌' });
}

function bind(el) {
  el.addEventListener('submit', e => {
    if (!e.target.closest('.sync-form')) return;
    e.preventDefault();
    connect(el);
  });
  el.addEventListener('input', e => { if (e.target.closest('.sync-token')) showFormError(null); });
  el.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b || !el.contains(b)) return;
    if (b.classList.contains('sync-eye')) {
      const input = el.querySelector('.sync-token');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.setAttribute('aria-pressed', String(show));
      b.setAttribute('aria-label', show ? 'Hide token' : 'Show token');
      input.focus();
    } else if (b.classList.contains('sync-now')) {
      if (status.busy || b.getAttribute('aria-disabled') === 'true') return; // a sync is already running
      b.setAttribute('aria-disabled', 'true');
      b.classList.add('is-busy');
      const r = await syncNow({ manual: true });
      if (r.ok) toast(r.pulled ? 'Synced: new progress from your other device' : 'All synced ✓', { icon: '🔄' });
      draw();
    } else if (b.classList.contains('sync-disconnect')) {
      disconnect();
    }
  });
}

export function renderSyncSettings(el) {
  if (!el) return;
  mounted = el;
  el.hidden = false;
  el.classList.add('sync-card');
  el.setAttribute('aria-labelledby', 'sync-title');
  draw();
  if (!el.dataset.syncBound) { el.dataset.syncBound = '1'; bind(el); }
  // Keep "Last synced … ago" fresh while Settings is open.
  clearInterval(tick);
  tick = setInterval(() => {
    if (!mounted?.isConnected) { clearInterval(tick); tick = null; return; }
    const w = mounted.querySelector('.sync-when');
    const cfg = loadCfg();
    if (w && cfg) w.textContent = ago(cfg.lastSync);
  }, 30_000);
}
