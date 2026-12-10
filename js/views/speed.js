// Speed challenge: 60 seconds of 4-option multiple choice with combo multipliers and local high scores.
// State: state.speed = { best: { mode: n }, history: { mode: [{ score, at }] (last 20) }, games, updatedAt }
// Speed answers are NOT recorded in spaced repetition (no recordAnswer) — this is a fun drill only.
import { getState, update } from '../store.js';
import { CHARS } from '../data/kana.js';
import * as kanjiData from '../data/kanji.js';
import { allCards } from '../cards.js';
import { addXP, activity, checkAchievements, registerAchievements } from '../gamify.js';
import { openSession } from '../overlay.js';
import { $, $$, esc, shuffle, sfx, buzz, speak, toast } from '../ui.js';

// ---------------- constants ----------------
export const GAME_MS = 60_000;     // length of a game
export const PENALTY_MS = 3_000;   // time lost on a wrong answer
export const HISTORY_KEEP = 20;    // scores kept per mode
const MIN_ITEMS = 8;               // vocabulary / kanji modes need at least this many items
const MIN_LEARNED_KANA = 10;       // "Learned" kana set needs at least this many characters
const UI_KEY = 'lj-speed-ui';      // per-device UI prefs (selected mode, kana set)

export const MODES = [
  { id: 'hira',  name: 'Hiragana',   icon: 'あ',   desc: 'Kana → romaji',   scripts: ['h'] },
  { id: 'kata',  name: 'Katakana',   icon: 'ア',   desc: 'Kana → romaji',   scripts: ['k'] },
  { id: 'kana',  name: 'Both kana',  icon: 'あア', desc: 'Kana → romaji',   scripts: ['h', 'k'] },
  { id: 'vocab', name: 'Vocabulary', icon: '語',   desc: 'Word → meaning' },
  { id: 'kanji', name: 'Kanji',      icon: '漢',   desc: 'Kanji → meaning' },
];
const MODE_BY_ID = Object.fromEntries(MODES.map(m => [m.id, m]));
const KANA_MODES = ['hira', 'kata', 'kana'];

const KANA_SETS = [
  { id: 'learned', name: 'Learned' },
  { id: 'basic',   name: 'Basic' },
  { id: 'all',     name: 'All' },
];

// ---------------- achievements ----------------
const bestKana = s => Math.max(0, ...KANA_MODES.map(m => Number(s.speed?.best?.[m]) || 0));
registerAchievements([
  { id: 'speed-kana-20', icon: '🏃', name: 'Sprinter',      desc: 'Score 20 points in a kana speed challenge', test: s => bestKana(s) >= 20 },
  { id: 'speed-kana-40', icon: '🚄', name: 'Shinkansen',    desc: 'Score 40 points in a kana speed challenge', test: s => bestKana(s) >= 40 },
  { id: 'speed-kana-60', icon: '🚀', name: 'Kana rocket',   desc: 'Score 60 points in a kana speed challenge', test: s => bestKana(s) >= 60 },
  { id: 'speed-games-10', icon: '⏱️', name: 'Arcade regular', desc: 'Play 10 speed challenges', test: s => (Number(s.speed?.games) || 0) >= 10 },
]);

// ---------------- pure helpers (exported for tests) ----------------

// Points for a correct answer, given the combo *including* this answer: x2 from 10 in a row, x3 from 20.
export function pointsFor(combo) { return combo >= 20 ? 3 : combo >= 10 ? 2 : 1; }

// XP for a finished game.
export function xpFor(correct) { return Math.min(15, Math.floor(Math.max(0, correct) / 3)); }

// Append a score and keep only the newest HISTORY_KEEP entries.
export function pushHistory(list, entry) {
  const arr = Array.isArray(list) ? list.filter(e => e && Number.isFinite(e.score)) : [];
  arr.push(entry);
  return arr.slice(-HISTORY_KEEP);
}

// Normalise an answer/meaning for duplicate & overlap checks ("To eat (polite)" → "eat").
export function normLabel(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/^\s*(to|a|an|the)\s+/, '')
    .replace(/[.!?~…]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Split an English gloss into its separate meanings ("hello / good afternoon" → ['hello', 'good afternoon']).
function meaningParts(text) {
  return String(text ?? '').split(/[,;/、]|\bor\b/).map(normLabel).filter(Boolean);
}

// Question items share one shape:
//   { key, prompt, sub?, answer, conflicts: string[] (normalised), say, kind: 'kana'|'vocab'|'kanji' }

export function kanaItems(chars) {
  return chars.map(c => ({
    key: c.id, prompt: c.char, answer: c.romaji, say: c.char, kind: 'kana',
    conflicts: [...new Set((c.accept || [c.romaji]).map(normLabel))],
  }));
}

// Text-only flashcards (front + back, no image).
export function vocabItems(cards) {
  const out = [];
  for (const c of cards || []) {
    if (!c || c.imageId) continue;
    const front = String(c.front ?? '').trim(), back = String(c.back ?? '').trim();
    if (!front || !back) continue;
    const reading = String(c.reading ?? '').trim();
    out.push({
      key: c.id, prompt: front, sub: reading && reading !== front ? reading : '', answer: back,
      say: reading || front, kind: 'vocab',
      conflicts: [...new Set([normLabel(back), ...meaningParts(back)])].filter(Boolean),
    });
  }
  return out;
}

export function kanjiItems(list) {
  const out = [];
  for (const k of Array.isArray(list) ? list : []) {
    if (!k || typeof k.char !== 'string' || !k.char || !Array.isArray(k.meanings)) continue;
    const meanings = k.meanings.map(m => String(m ?? '').trim()).filter(Boolean);
    if (!meanings.length) continue;
    out.push({
      key: 'kj:' + k.char, prompt: k.char, answer: meanings.slice(0, 2).join(', '),
      say: k.examples?.[0]?.r || k.char, kind: 'kanji',
      conflicts: [...new Set(meanings.flatMap(meaningParts))],
    });
  }
  return out;
}

// Number of distinct answers in a pool (a game needs at least 4).
export function distinctAnswers(items) { return new Set(items.map(i => normLabel(i.answer))).size; }

// Build the 4 options for an item. Distractors come from the pools in order (first = most similar),
// never repeat a label, never overlap with any meaning of the right answer and never share its prompt.
export function makeQuestion(item, pools, n = 3, shuf = shuffle) {
  const used = new Set([normLabel(item.answer)]);
  const conflicts = new Set([normLabel(item.answer), ...(item.conflicts || [])]);
  const picked = [];
  outer:
  for (const pool of pools) {
    for (const c of shuf(pool || [])) {
      if (picked.length >= n) break outer;
      if (c.key === item.key || c.prompt === item.prompt) continue;
      const label = normLabel(c.answer);
      if (!label || used.has(label) || conflicts.has(label)) continue;
      if ((c.conflicts || []).some(x => conflicts.has(x))) continue;
      used.add(label);
      picked.push(c.answer);
    }
  }
  const options = shuf([item.answer, ...picked]);
  return { item, options, correctIndex: options.indexOf(item.answer) };
}

// Pick the next item, avoiding the last few shown.
export function pickItem(pool, recent, rand = Math.random) {
  const avoid = new Set(recent);
  let cands = pool.filter(i => !avoid.has(i.key));
  if (!cands.length) cands = pool;
  return cands[Math.floor(rand() * cands.length)];
}

// ---------------- state ----------------
function speedState(s = getState()) {
  const sp = s.speed && typeof s.speed === 'object' ? s.speed : {};
  return {
    best: sp.best && typeof sp.best === 'object' ? sp.best : {},
    history: sp.history && typeof sp.history === 'object' ? sp.history : {},
    games: Number(sp.games) || 0,
  };
}
const bestFor = mode => Number(speedState().best[mode]) || 0;
const historyFor = mode => (Array.isArray(speedState().history[mode]) ? speedState().history[mode] : []).filter(e => e && Number.isFinite(e.score));

function recordGame(mode, score) {
  update(s => {
    const sp = (s.speed && typeof s.speed === 'object') ? s.speed : (s.speed = {});
    if (!sp.best || typeof sp.best !== 'object') sp.best = {};
    if (!sp.history || typeof sp.history !== 'object') sp.history = {};
    sp.games = (Number(sp.games) || 0) + 1;
    sp.history[mode] = pushHistory(sp.history[mode], { score, at: Date.now() });
    if (score > (Number(sp.best[mode]) || 0)) sp.best[mode] = score;
    sp.updatedAt = Date.now();
  });
}

// ---------------- UI prefs ----------------
function loadUI() {
  try { return { mode: 'hira', kanaSet: 'learned', ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }; }
  catch { return { mode: 'hira', kanaSet: 'learned' }; }
}
function saveUI(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* private mode */ } }

// ---------------- pools per mode ----------------
function learnedChars(script) {
  const rows = new Set((getState().learned || []).filter(x => x.startsWith(script + ':')).map(x => x.slice(2)));
  return CHARS[script].filter(c => rows.has(c.row));
}
function kanaChars(scripts, set) {
  return scripts.flatMap(sc =>
    set === 'learned' ? learnedChars(sc) : set === 'basic' ? CHARS[sc].filter(c => c.group === 'basic') : CHARS[sc]);
}
const learnedAvailable = mode => kanaChars(MODE_BY_ID[mode].scripts, 'learned').length >= MIN_LEARNED_KANA;
// The kana set actually used: "Learned" falls back to "Basic" until enough rows have been taught.
function effectiveSet(mode, set) {
  if (!KANA_SETS.some(s => s.id === set)) set = 'learned';
  return set === 'learned' && !learnedAvailable(mode) ? 'basic' : set;
}

function safeVocab() { try { return vocabItems(allCards()); } catch (e) { console.error(e); return []; } }
function safeKanji() { try { return kanjiItems(kanjiData.KANJI); } catch (e) { console.error(e); return []; } }

// Can this mode be played? → { ok, reason, count }
function availability(mode) {
  if (KANA_MODES.includes(mode)) return { ok: true, reason: '', count: 0 };
  if (mode === 'vocab') {
    const items = safeVocab();
    if (items.length < MIN_ITEMS) return { ok: false, reason: `Needs ${MIN_ITEMS}+ text cards (you have ${items.length})`, count: items.length };
    if (distinctAnswers(items) < 4) return { ok: false, reason: 'Needs cards with more varied meanings', count: items.length };
    return { ok: true, reason: '', count: items.length };
  }
  if (mode === 'kanji') {
    const items = safeKanji();
    if (items.length < MIN_ITEMS || distinctAnswers(items) < 4) return { ok: false, reason: 'Kanji list not available yet', count: items.length };
    return { ok: true, reason: '', count: items.length };
  }
  return { ok: false, reason: 'Unknown mode', count: 0 };
}

// Everything a game needs: the question pool and a wider pool for distractors.
function gameConfig(mode, ui) {
  const m = MODE_BY_ID[mode];
  if (KANA_MODES.includes(mode)) {
    const set = effectiveSet(mode, ui.kanaSet);
    return { mode, name: m.name, kind: 'kana', set, pool: kanaItems(kanaChars(m.scripts, set)), fallback: kanaItems(kanaChars(m.scripts, 'all')) };
  }
  const pool = mode === 'vocab' ? safeVocab() : safeKanji();
  return { mode, name: m.name, kind: mode, pool, fallback: [] };
}

// ---------------- view ----------------
export function render(root) {
  const ui = loadUI();
  if (!MODE_BY_ID[ui.mode]) ui.mode = 'hira';

  function draw() {
    const avail = Object.fromEntries(MODES.map(m => [m.id, availability(m.id)]));
    if (!avail[ui.mode].ok) ui.mode = 'hira';
    const mode = MODE_BY_ID[ui.mode];
    const isKana = KANA_MODES.includes(mode.id);
    const set = isKana ? effectiveSet(mode.id, ui.kanaSet) : null;
    const games = speedState().games;
    const hist = historyFor(mode.id);
    const best = bestFor(mode.id);

    root.innerHTML = `
      <section class="card speed-hero">
        <div class="speed-hero-top">
          <span class="speed-hero-icon" aria-hidden="true">⏱️</span>
          <div>
            <h2 class="speed-hero-title">60-second challenge</h2>
            <p class="muted small">Answer as many as you can before time runs out.</p>
          </div>
        </div>
        <ul class="speed-rules">
          <li><b>+1</b><span>per correct answer</span></li>
          <li><b>×2 · ×3</b><span>at 10 / 20 in a row</span></li>
          <li><b class="speed-neg">−3 s</b><span>per wrong answer</span></li>
        </ul>
      </section>

      <h2 class="section-title">Choose a mode ${games ? `<small class="muted">${games} game${games === 1 ? '' : 's'} played</small>` : ''}</h2>
      <div class="speed-modes" role="group" aria-label="Game mode">
        ${MODES.map(m => {
          const a = avail[m.id], b = bestFor(m.id), on = m.id === mode.id;
          return `
          <button class="speed-mode ${on ? 'on' : ''}" aria-pressed="${on}" data-mode="${m.id}" ${a.ok ? '' : 'disabled'}
            aria-label="${esc(m.name)}${a.ok ? (b ? `, best ${b}` : ', no score yet') : `, unavailable: ${esc(a.reason)}`}">
            <span class="speed-mode-icon" lang="ja" aria-hidden="true">${m.icon}</span>
            <span class="speed-mode-name">${esc(m.name)}</span>
            <span class="speed-mode-best">${a.ok ? (b ? `🏆 ${b}` : esc(m.desc)) : esc(a.reason)}</span>
          </button>`;
        }).join('')}
      </div>

      ${isKana ? `
        <div class="speed-set">
          <span class="muted small" id="speed-set-label">Kana set</span>
          <div class="seg" role="group" aria-labelledby="speed-set-label">
            ${KANA_SETS.map(s => {
              const n = kanaChars(mode.scripts, s.id).length;
              const disabled = s.id === 'learned' && !learnedAvailable(mode.id);
              return `<button class="seg-btn ${s.id === set ? 'on' : ''}" aria-pressed="${s.id === set}" data-set="${s.id}" ${disabled ? 'disabled' : ''}
                title="${disabled ? `Learn at least ${MIN_LEARNED_KANA} kana in the Kana tab first` : ''}">${s.name}<small>${n} kana</small></button>`;
            }).join('')}
          </div>
          ${!learnedAvailable(mode.id) ? `<p class="muted small speed-set-note">“Learned” unlocks after a few lessons in the Kana tab.</p>` : ''}
        </div>` : ''}

      <button class="btn primary big speed-start">Start · ${esc(mode.name)}</button>

      <section class="card speed-stats">
        <h2 class="card-title"><span lang="ja" aria-hidden="true">${mode.icon}</span> ${esc(mode.name)} ${hist.length ? `<small class="muted">last ${Math.min(10, hist.length)} game${hist.length === 1 ? '' : 's'}</small>` : ''}</h2>
        ${hist.length ? `
          <div class="speed-nums">
            <div class="stat"><b>${best}</b><span>best</span></div>
            <div class="stat"><b>${hist[hist.length - 1].score}</b><span>last</span></div>
            <div class="stat"><b>${Math.round(hist.slice(-10).reduce((a, e) => a + e.score, 0) / Math.min(10, hist.length))}</b><span>average</span></div>
          </div>
          ${chartHTML(hist.slice(-10), best)}` : `
          <p class="empty-note">No games in this mode yet — set your first high score!</p>`}
      </section>`;
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t || t.disabled || !root.contains(t)) return;
    if (t.dataset.mode) { ui.mode = t.dataset.mode; saveUI(ui); return draw(); }
    if (t.dataset.set) { ui.kanaSet = t.dataset.set; saveUI(ui); return draw(); }
    if (t.classList.contains('speed-start')) return startGame(ui);
  });

  draw();
}

// Mini bar chart of recent scores (oldest → newest). Only the best and latest bars are labelled; others have tooltips.
function chartHTML(list, best) {
  const max = Math.max(1, best, ...list.map(e => e.score));
  const bestIdx = list.reduce((bi, e, i) => (e.score >= list[bi].score ? i : bi), 0);
  const fmt = at => { try { return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; } };
  return `
    <div class="speed-chart" role="img" aria-label="Recent scores, oldest to newest: ${list.map(e => e.score).join(', ')}">
      ${list.map((e, i) => {
        const last = i === list.length - 1, top = i === bestIdx;
        return `<div class="speed-bar ${last ? 'last' : ''} ${top ? 'top' : ''}" title="${e.score} points${e.at ? ' · ' + esc(fmt(e.at)) : ''}">
          <span class="speed-bar-val">${last || top ? e.score : ''}</span>
          <i style="--h:${Math.max(0.03, e.score / max).toFixed(3)}"></i>
        </div>`;
      }).join('')}
    </div>
    <div class="speed-chart-axis" aria-hidden="true"><small>older</small><small>latest</small></div>`;
}

// One short line for the Study hub card.
export function summary() {
  try {
    const { best, games } = speedState();
    if (!games) return '';
    let top = null;
    for (const m of MODES) { const v = Number(best[m.id]) || 0; if (v > 0 && (!top || v > top.v)) top = { v, name: m.name }; }
    return top ? `Best: ${top.v} (${top.name})` : `${games} game${games === 1 ? '' : 's'} played`;
  } catch { return ''; }
}

// ---------------- game ----------------
// Stops the game of the previous session. openSession() tears an old session down *silently*
// (no onClose), so without this an orphaned game would keep ticking and record a phantom score.
let stopActive = null;

function startGame(ui) {
  const a = availability(ui.mode);
  if (!a.ok) { toast(esc(a.reason), { icon: '⏱️' }); return; }
  const cfg = gameConfig(ui.mode, ui);
  if (cfg.pool.length < 4 || distinctAnswers([...cfg.pool, ...cfg.fallback]) < 4) {
    toast('Not enough questions for this mode yet.', { icon: '⏱️' });
    return;
  }

  // The Start button stays focused under the overlay: Enter/Space during the game would click it again.
  document.activeElement?.blur?.();
  stopActive?.();

  let game = null;
  stopActive = () => game?.stop();
  const session = openSession({
    confirmClose: () => {
      if (!(game && game.running && game.answered > 0)) return false;
      game.pauseForDialog(); // don't let the clock run while the user decides
      return true;
    },
    onClose: () => { game?.stop(); stopActive = null; },
    closeText: 'Stop this game? An unfinished game does not count for your high score.',
  });
  session.root.classList.add('speed-session');

  // One delegated listener per session (the stage is reused by "Play again").
  session.stage.addEventListener('click', e => {
    const b = e.target.closest('.speed-choice');
    if (b && game) game.choose(+b.dataset.i);
  });

  const play = () => { game?.stop(); game = createGame(session, cfg, play); game.countdown(); };
  play();
}

function createGame(session, cfg, playAgain) {
  const g = {
    running: false, over: false,
    score: 0, combo: 0, bestCombo: 0, correct: 0, wrong: 0, answered: 0,
    endAt: 0, pausedAt: 0, raf: 0, timers: new Set(),
    recent: [], times: [], missed: new Map(), q: null,
  };
  const stage = session.stage;
  const later = (fn, ms) => { const id = setTimeout(() => { g.timers.delete(id); fn(); }, ms); g.timers.add(id); };
  let dialogPoll = 0;
  const clearTimers = () => { g.timers.forEach(clearTimeout); g.timers.clear(); cancelAnimationFrame(g.raf); clearInterval(dialogPoll); };

  // The clock pauses while the app is in the background or the "Stop this session?" dialog is open.
  const dialogOpen = () => !!document.querySelector('.modal-backdrop');
  g.pause = () => {
    if (!g.running || g.pausedAt) return;
    g.pausedAt = performance.now();
    cancelAnimationFrame(g.raf);
  };
  g.resume = () => {
    if (!g.running || !g.pausedAt || document.hidden || dialogOpen()) return;
    g.endAt += performance.now() - g.pausedAt;
    g.pausedAt = 0;
    g.raf = requestAnimationFrame(tick);
  };
  const onVis = () => (document.hidden ? g.pause() : g.resume());
  g.pauseForDialog = () => {
    g.pause();
    clearInterval(dialogPoll);
    // confirmDialog has no "cancelled" hook for us, so watch for the dialog to disappear.
    dialogPoll = setInterval(() => {
      if (!g.running) return clearInterval(dialogPoll);
      if (!dialogOpen()) { clearInterval(dialogPoll); g.resume(); }
    }, 150);
  };

  g.stop = () => {
    g.running = false;
    clearTimers();
    document.removeEventListener('visibilitychange', onVis);
    session.setKeys(null);
  };

  // 3 · 2 · 1 · どん！
  g.countdown = () => {
    session.setXP(null);
    session.setCombo(0);
    session.setProgress(1);
    session.root.classList.remove('speed-low');
    stage.innerHTML = `
      <div class="speed-ready">
        <p class="eyebrow">${esc(cfg.name)}${cfg.kind === 'kana' ? ` · ${esc(KANA_SETS.find(s => s.id === cfg.set)?.name || '')} kana` : ''}</p>
        <div class="speed-count" aria-live="assertive"></div>
        <p class="muted small">Keys <b>1</b>–<b>4</b> work too</p>
      </div>`;
    const el = $('.speed-count', stage);
    const steps = ['3', '2', '1', 'どん！'];
    steps.forEach((txt, i) => later(() => {
      el.textContent = txt;
      if (i === 3) el.lang = 'ja';
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      if (i === 3) { sfx.combo(); buzz(20); } else { sfx.correct(); }
    }, i * 650));
    later(begin, steps.length * 650 - 250);
  };

  function begin() {
    stage.innerHTML = `
      <div class="speed-game">
        <div class="speed-hud">
          <div class="speed-hud-time"><b class="speed-time">60</b><small>sec</small></div>
          <div class="speed-hud-mult" aria-live="polite"></div>
          <div class="speed-hud-score"><b class="speed-score">0</b><small>points</small></div>
        </div>
        <div class="speed-q"></div>
      </div>`;
    g.running = true;
    g.endAt = performance.now() + GAME_MS;
    document.addEventListener('visibilitychange', onVis);
    if (document.hidden) g.pause(); // app went to the background during "3 · 2 · 1": start paused
    session.setKeys(e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 4) { e.preventDefault(); g.choose(n - 1); }
    });
    next();
    tick();
  }

  function tick() {
    if (!g.running || g.pausedAt) return;
    const left = g.endAt - performance.now();
    if (left <= 0) return finish();
    session.setProgress(left / GAME_MS);
    const t = $('.speed-time', stage);
    if (t) t.textContent = Math.ceil(left / 1000);
    session.root.classList.toggle('speed-low', left <= 10_000);
    g.raf = requestAnimationFrame(tick);
  }

  function next() {
    if (!g.running) return;
    const item = pickItem(cfg.pool, g.recent);
    g.recent.push(item.key);
    if (g.recent.length > Math.min(4, cfg.pool.length - 1)) g.recent.shift();
    const q = makeQuestion(item, [cfg.pool, cfg.fallback]);
    g.q = { ...q, answered: false, shownAt: performance.now() };
    const len = [...item.prompt].length;
    const prompt = item.kind === 'vocab'
      ? `<div class="speed-word ${len > 5 ? 'long' : ''} ${len > 8 ? 'xlong' : ''}" lang="ja">${esc(item.prompt)}</div>
         ${item.sub ? `<div class="speed-reading" lang="ja">${esc(item.sub)}</div>` : ''}`
      : `<div class="kana-big speed-glyph ${len > 1 ? 'combo' : ''}" lang="ja">${esc(item.prompt)}</div>`;
    $('.speed-q', stage).innerHTML = `
      <div class="speed-qwrap">
        <div class="q-card speed-card">${prompt}</div>
        <div class="choices ${item.kind === 'kana' ? 'romaji' : 'speed-text'}">
          ${q.options.map((label, i) => `
            <button class="choice speed-choice" data-i="${i}" aria-label="${i + 1}: ${esc(label)}">
              <span class="key" aria-hidden="true">${i + 1}</span>
              <span class="choice-label">${esc(label)}</span>
            </button>`).join('')}
        </div>
      </div>`;
  }

  g.choose = i => {
    const q = g.q;
    if (!g.running || g.pausedAt || !q || q.answered || i < 0 || i >= q.options.length) return;
    q.answered = true;
    const ok = i === q.correctIndex;
    g.answered++;
    g.times.push(performance.now() - q.shownAt);
    const buttons = $$('.speed-choice', stage);
    buttons.forEach(b => { b.disabled = true; });
    buttons[q.correctIndex]?.classList.add('correct');
    const card = $('.speed-card', stage);

    if (ok) {
      g.correct++;
      g.combo++;
      g.bestCombo = Math.max(g.bestCombo, g.combo);
      const pts = pointsFor(g.combo);
      g.score += pts;
      if (g.combo === 10 || g.combo === 20) { sfx.combo(); buzz([10, 30, 10]); } else { sfx.correct(); buzz(8); }
      card?.classList.add('is-correct');
      float(card, `+${pts}`, 'good');
    } else {
      g.wrong++;
      g.combo = 0;
      g.endAt -= PENALTY_MS;
      g.missed.set(q.item.key, q.item);
      sfx.wrong();
      buzz([30, 40, 30]);
      buttons[i]?.classList.add('wrong');
      card?.classList.add('is-wrong');
      float(card, '−3 s', 'bad');
    }
    activity('answer', { kind: 'speed', correct: ok });
    hud();
    later(next, ok ? 160 : 600); // wrong answers stay a moment so the right one can be seen
  };

  function hud() {
    const sc = $('.speed-score', stage);
    if (sc) { sc.textContent = g.score; sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
    const mult = pointsFor(g.combo);
    const m = $('.speed-hud-mult', stage);
    if (m) {
      const txt = g.combo >= 10 ? `×${mult}` : '';
      if (m.textContent !== txt) { m.textContent = txt; m.className = `speed-hud-mult x${mult}`; }
    }
    session.setCombo(g.combo);
  }

  function float(host, text, cls) {
    if (!host) return;
    const f = document.createElement('span');
    f.className = `speed-float ${cls}`;
    f.setAttribute('aria-hidden', 'true');
    f.textContent = text;
    host.appendChild(f);
    setTimeout(() => f.remove(), 800);
  }

  function finish() {
    if (g.over) return;
    g.over = true;
    g.stop();
    session.setProgress(0);
    session.root.classList.remove('speed-low');
    session.setCombo(0);

    const actions = [
      { label: 'Change mode', cls: 'ghost', onClick: () => session.close() },
      { label: 'Play again', cls: 'primary', onClick: playAgain },
    ];

    if (!g.answered) {
      session.showResults({
        title: ['時間切れ', "Time's up!"],
        stats: [{ value: '0', label: 'points' }],
        note: 'No answers this time, so nothing was recorded. Tap an answer (or press 1–4) to score.',
        actions,
      });
      guardResults();
      return;
    }

    const prevBest = bestFor(cfg.mode);
    const record = g.score > prevBest;
    recordGame(cfg.mode, g.score);
    activity('speed-score', { score: g.score, mode: cfg.mode });
    activity('session', { kind: 'speed', questions: g.answered, correct: g.correct, perfect: g.wrong === 0 && g.answered >= 5, score: g.score, mode: cfg.mode });
    const xp = xpFor(g.correct);
    addXP(xp, 'speed');
    session.setXP(xp);
    const avgMs = g.times.length ? Math.round(g.times.reduce((a, b) => a + b, 0) / g.times.length) : 0;
    checkAchievements({ sessionDone: true, questions: g.answered, avgMs, timed: g.times.length });

    const acc = Math.round((g.correct / g.answered) * 100);
    const title = record ? ['新記録！', 'New record!']
      : acc >= 90 ? ['すごい！', 'Great run!']
      : acc >= 70 ? ['いいね！', 'Nice!']
      : ['おつかれ！', 'Good effort!'];
    const lines = [];
    if (record) lines.push(prevBest ? `🏆 New record! Previous best: ${prevBest}` : '🏆 Your first high score in this mode!');
    else if (!prevBest) lines.push('No points this time. Take it slower: a wrong answer costs 3 seconds.');
    else lines.push(g.score === prevBest ? `So close — you tied your best of ${prevBest}!` : `Best: ${prevBest} · ${prevBest - g.score} more to beat it`);
    lines.push(xp ? `+${xp} XP · best combo ${g.bestCombo}` : `Best combo ${g.bestCombo} · 3 correct answers earn 1 XP`);

    session.showResults({
      title,
      stats: [
        { value: String(g.score), label: 'points' },
        { value: String(g.correct), label: 'correct' },
        { value: String(g.wrong), label: 'wrong' },
        { value: String(Math.max(prevBest, g.score)), label: 'best' },
      ],
      note: lines.map(esc).join('<br>'),
      review: [...g.missed.values()].slice(0, 12).map(it => ({ big: it.prompt, small: it.answer, onClick: () => speak(it.say) })),
      actions,
      celebrate: record && g.score > 0,
    });
    guardResults();
  }

  // Taps/keys that were meant for the last question must not hit the results buttons.
  function guardResults() {
    const btns = $$('.results-actions .btn', stage);
    btns.forEach(b => { b.disabled = true; });
    session.setKeys(null);
    setTimeout(() => {
      btns.forEach(b => { b.disabled = false; });
      if (!stage.isConnected) return;
      session.setKeys(e => { if (e.key === 'Enter') { e.preventDefault(); playAgain(); } });
    }, 700);
  }

  return g;
}
