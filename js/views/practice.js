// Full-screen practice sessions: multiple choice, reverse, typing, listening, writing, mixed.
import { getState, save } from '../store.js';
import { CHARS } from '../data/kana.js';
import { recordAnswer, addXP, checkAchievements, srsFor, activity, registerAchievements } from '../gamify.js';
import { scoreDrawing, createStrokeAnimator, preloadStrokes, userDrawingSVG, KANJIVG_URL } from '../strokes.js';
import { $, esc, shuffle, sfx, buzz, speak, canSpeak, listeningOn, confirmDialog, modal, modalOpen, closeAllModals } from '../ui.js';
import { update } from '../store.js';
import { introHTML, wireIntro } from '../kanaguide.js';

export const MODES = {
  mc:      { name: 'Recognise', icon: 'あ→a', desc: 'See the kana, pick the reading' },
  reverse: { name: 'Recall',    icon: 'a→あ', desc: 'See the reading, pick the kana' },
  type:    { name: 'Type',      icon: '⌨️',  desc: 'Type the reading in romaji' },
  listen:  { name: 'Listen',    icon: '🔊',  desc: 'Hear it, pick the kana' },
  write:   { name: 'Write',     icon: '🖌️', desc: 'Draw it from memory' },
  mix:     { name: 'Mixed',     icon: '🎲',  desc: 'A bit of everything' },
};

// Characters that look alike — used to make wrong answers more challenging.
const LOOKALIKES = [
  'さち', 'きさ', 'ぬめ', 'ねれわ', 'るろ', 'はほ', 'いり', 'こに', 'うつ', 'あお', 'まも', 'けは', 'たな', 'ソンリ', 'シツ', 'クケタ', 'ウワフ', 'コユロ',
  'マア', 'ヌス', 'チテ', 'ルレ', 'ナメ', 'ノメ', 'セヒ', 'ラヲ', 'エユ', 'カヤ', 'ぱば', 'パバ', 'ぴび', 'ピビ', 'ぷぶ', 'プブ', 'ぺべ', 'ペベ', 'ぽぼ', 'ポボ',
];
const LOOK = {};
for (const g of LOOKALIKES) for (const ch of g) LOOK[ch] = [...(LOOK[ch] || []), ...[...g].filter(x => x !== ch)];

const normalize = s => s.trim().toLowerCase().replace(/[\s'’-]/g, '');

let active = null; // current session (only one at a time)

export function startPractice(opts, reuseOverlay = false) {
  const s = getState();
  const session = {
    script: opts.script || 'h',
    chars: opts.chars,
    mode: opts.mode || 'mc',
    length: opts.length || s.settings.sessionLength,
    title: opts.title || 'Practice',
    lesson: !!opts.lesson,
    intro: opts.intro || [],
    newIds: new Set((opts.intro || []).map(c => c.id)),
    mustAsk: shuffle(opts.intro || []), // every new character is asked at least once
    onFinish: opts.onFinish,
    onComplete: opts.onComplete,
    asked: 0, correct: 0, combo: 0, bestCombo: 0, xp: 0,
    times: [], wrongIds: new Map(), retry: [], recent: [],
    startedAt: Date.now(),
    finished: false,
  };
  if (session.mode === 'listen' && !listeningOn()) session.mode = 'mc';
  active = session;
  openOverlay(!reuseOverlay);
  if (session.intro.length) renderIntro(0);
  else nextQuestion();
}

// ---------------- overlay & history ----------------
function openOverlay(push = true) {
  const ov = $('#overlay');
  ov.hidden = false;
  ov.innerHTML = `
    <div class="practice">
      <div class="p-top">
        <button class="icon-btn p-close" aria-label="Close">✕</button>
        <div class="p-bar"><i></i></div>
        <div class="p-combo" hidden></div>
        <div class="p-xp">0 XP</div>
      </div>
      <div class="p-stage"></div>
    </div>`;
  document.body.classList.add('no-scroll');
  if (push) history.pushState({ overlay: true }, '');
  document.activeElement?.blur?.(); // keys must not reach the page underneath
  $('.p-close', ov).addEventListener('click', tryClose);
  document.removeEventListener('keydown', onKey);
  document.addEventListener('keydown', onKey);
}

let closing = false;
async function tryClose() {
  if (closing) return; // no stacked "Stop?" dialogs
  closing = true;
  const s = active;
  try {
    if (s && !s.finished && s.asked > 0) {
      const ok = await confirmDialog('Stop this session? Everything you answered so far is already saved.', { ok: 'Stop' });
      if (!ok) return;
    }
    // A back press during the dialog may already have closed this session: don't pop another history entry.
    if (s && active === s && !$('#overlay').hidden) history.back(); // triggers popstate → closeOverlay
  } finally { closing = false; }
}

function closeOverlay() {
  closeAllModals(); // e.g. a "Stop?" dialog left open by the back button
  const ov = $('#overlay');
  ov.hidden = true;
  ov.innerHTML = '';
  document.body.classList.remove('no-scroll');
  document.removeEventListener('keydown', onKey);
  const s = active;
  active = null;
  s?.onFinish?.(s);
  window.dispatchEvent(new HashChangeEvent('hashchange')); // re-render the page underneath
}

window.addEventListener('popstate', () => { if (active && !$('#overlay').hidden) closeOverlay(); });

let keyHandler = null;
function onKey(e) { if (!modalOpen()) keyHandler?.(e); } // keys belong to an open dialog, not the question

function updateTop() {
  const s = active;
  const pct = Math.min(100, (s.asked / s.length) * 100);
  $('.p-bar i').style.width = pct + '%';
  const c = $('.p-combo');
  c.hidden = s.combo < 3;
  c.innerHTML = `🔥 ${s.combo}`;
  c.classList.toggle('hot', s.combo >= 10);
  $('.p-xp').textContent = `${s.xp} XP`;
}

// ---------------- lesson intro cards ----------------
function renderIntro(i) {
  const s = active;
  const c = s.intro[i];
  keyHandler = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); next(); } };
  const next = () => (i + 1 < s.intro.length ? renderIntro(i + 1) : nextQuestion());
  $('.p-bar i').style.width = '0%';
  $('.p-stage').innerHTML = `
    <div class="intro">
      <p class="eyebrow">New character ${i + 1} of ${s.intro.length}</p>
      <button class="intro-card" aria-label="Play sound">
        <span class="kana-big" lang="ja">${c.char}</span>
        <span class="intro-romaji">${esc(c.romaji)}</span>
        <span class="speak-hint">🔊 tap to hear</span>
      </button>
      ${introHTML(c.char)}
      ${c.accept.length > 1 ? `<p class="muted small">Also typed as: ${c.accept.slice(1).map(esc).join(', ')}</p>` : ''}
      <div class="intro-dots">${s.intro.map((_, j) => `<i class="${j === i ? 'on' : j < i ? 'done' : ''}"></i>`).join('')}</div>
      <button class="btn primary big intro-next">${i + 1 < s.intro.length ? 'Next' : 'Start quiz'}</button>
    </div>`;
  $('.intro-card').addEventListener('click', () => speak(c.char));
  wireIntro($('.intro'));
  $('.intro-next').addEventListener('click', next);
  if (getState().settings.autoSpeak) setTimeout(() => speak(c.char), 250);
}

// ---------------- question selection ----------------
function pickChar() {
  const s = active;
  // Wrong answers come back after a short gap.
  s.retry.forEach(r => r.wait--);
  const ready = s.retry.findIndex(r => r.wait <= 0);
  if (ready >= 0) return s.retry.splice(ready, 1)[0].char;
  if (s.mustAsk.length) return s.mustAsk.shift();

  const recent = new Set(s.recent);
  let pool = s.chars.filter(c => !recent.has(c.id));
  if (!pool.length) pool = s.chars;
  const weights = pool.map(c => {
    const box = srsFor(c.id).box;
    let w = Math.pow(7 - box, 1.4);
    if (s.newIds.has(c.id)) w *= 2.5;
    return w;
  });
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

function distractors(answer, n = 3) {
  const s = active;
  const used = new Set([answer.romaji]);
  const out = [];
  const add = c => { if (c && !used.has(c.romaji)) { used.add(c.romaji); out.push(c); } };
  const fullScript = CHARS[answer.script];
  // one look-alike (if any) to keep it honest
  if (Math.random() < 0.6) {
    const looks = shuffle(LOOK[answer.char] || []).map(ch => fullScript.find(c => c.char === ch));
    add(looks[0]);
  }
  for (const c of shuffle(s.chars.filter(x => x.script === answer.script))) { if (out.length >= n) break; add(c); }
  if (out.length < n) {
    const same = shuffle(fullScript.filter(c => c.group === answer.group));
    for (const c of same) { if (out.length >= n) break; add(c); }
  }
  for (const c of shuffle(fullScript)) { if (out.length >= n) break; add(c); }
  return out.slice(0, n);
}

function nextQuestion() {
  const s = active;
  if (s.asked >= s.length) return finish();
  const char = pickChar();
  s.recent.push(char.id);
  if (s.recent.length > Math.min(3, s.chars.length - 1)) s.recent.shift();
  let mode = s.mode;
  if (mode === 'mix' || mode === 'learn') {
    const opts = mode === 'learn' ? ['mc', 'mc', 'reverse'] : ['mc', 'mc', 'reverse', 'type'];
    if (listeningOn() && !s.noListen) opts.push('listen');
    mode = opts[(Math.random() * opts.length) | 0];
  }
  s.current = { char, mode, shownAt: Date.now(), answered: false };
  updateTop();
  ({ mc: renderChoice, reverse: renderChoice, listen: renderChoice, type: renderType, write: renderWrite })[mode](char, mode);
}

// ---------------- answering ----------------
function answer(correct, { userGrade = false } = {}) {
  const s = active;
  const q = s.current;
  if (q.answered) return;
  q.answered = true;
  const ms = Date.now() - q.shownAt;
  s.asked++;
  recordAnswer(q.char.id, correct, userGrade ? 0 : ms);
  const st = getState().stats;
  if (correct) {
    s.correct++;
    s.combo++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    if (!userGrade) s.times.push(ms);
    let gain = q.mode === 'write' ? 2 : 1;
    if (s.combo >= 10) gain += 1;
    s.xp += gain;
    if (q.mode === 'listen') st.listeningCorrect++;
    if (q.mode === 'type') st.typingCorrect++;
    if (s.combo > 0 && s.combo % 10 === 0) sfx.combo(); else sfx.correct();
    buzz(10);
    addXP(gain, 'answer');
  } else {
    s.combo = 0;
    s.wrongIds.set(q.char.id, q.char);
    s.retry.push({ char: q.char, wait: 2 + ((Math.random() * 3) | 0) });
    sfx.wrong();
    buzz([30, 40, 30]);
  }
  if (q.mode === 'write') st.writingDone++;
  st.bestCombo = Math.max(st.bestCombo, s.combo);
  save();
  activity('answer', { kind: 'kana', correct, mode: q.mode });
  updateTop();
  if (getState().settings.autoSpeak && q.mode !== 'listen') speak(q.char.char);
  return ms;
}

function showContinue(onGo, delay = 0) {
  const bar = document.createElement('div');
  bar.className = 'p-continue';
  bar.innerHTML = `<button class="btn primary big">Continue</button>`;
  $('.p-stage').appendChild(bar);
  const go = () => { keyHandler = null; onGo(); };
  setTimeout(() => {
    bar.querySelector('button').addEventListener('click', go);
    keyHandler = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    bar.querySelector('button').focus({ preventScroll: true });
  }, delay);
}

// ---------------- multiple choice (mc / reverse / listen) ----------------
function renderChoice(char, mode) {
  const options = shuffle([char, ...distractors(char)]);
  const showKana = mode === 'mc';
  const prompt = mode === 'mc'
    ? `<div class="kana-big" lang="ja">${char.char}</div>`
    : mode === 'reverse'
      ? `<div class="romaji-big">${esc(char.romaji)}</div>`
      : `<button class="listen-btn" aria-label="Play again">🔊</button>`;
  $('.p-stage').innerHTML = `
    <div class="q">
      <p class="eyebrow">${mode === 'mc' ? 'What is this?' : mode === 'reverse' ? 'Which kana is this?' : 'Which kana do you hear?'}</p>
      <div class="q-card ${mode}">${prompt}<div class="q-reveal"></div></div>
      ${mode === 'listen' ? `<button class="btn ghost small cant-listen">🔇 Can't listen right now</button>` : ''}
      <div class="choices ${showKana ? 'romaji' : 'kana'}">
        ${options.map((o, i) => `
          <button class="choice" data-id="${o.id}">
            <span class="key">${i + 1}</span>
            <span class="choice-label" ${showKana ? '' : 'lang="ja"'}>${showKana ? esc(o.romaji) : o.char}</span>
          </button>`).join('')}
      </div>
    </div>`;
  if (mode === 'listen') {
    const play = () => speak(char.char, 0.75);
    $('.listen-btn').addEventListener('click', play);
    setTimeout(play, 200);
    $('.cant-listen').addEventListener('click', () => cantListen(char));
  }
  const buttons = [...document.querySelectorAll('.choice')];
  const choose = btn => {
    if (active.current.answered) return;
    const picked = options.find(o => o.id === btn.dataset.id);
    const ok = picked.romaji === char.romaji;
    answer(ok);
    buttons.forEach(b => {
      b.disabled = true;
      const o = options.find(x => x.id === b.dataset.id);
      if (o.romaji === char.romaji) b.classList.add('correct');
    });
    if (!ok) btn.classList.add('wrong');
    const reveal = $('.q-reveal');
    reveal.innerHTML = mode === 'mc' ? '' : `<span lang="ja">${char.char}</span> · ${esc(char.romaji)}`;
    $('.q-card').classList.add(ok ? 'is-correct' : 'is-wrong');
    if (ok) setTimeout(nextQuestion, mode === 'listen' ? 800 : 550);
    else showContinue(nextQuestion, 150);
  };
  buttons.forEach(b => b.addEventListener('click', () => choose(b)));
  keyHandler = e => {
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= buttons.length) choose(buttons[n - 1]);
    if (mode === 'listen' && (e.key === 'r' || e.key === ' ')) { e.preventDefault(); speak(char.char, 0.75); }
  };
}

// "Can't listen right now": swap this question for a reading one (no penalty) and stop asking listening questions.
function cantListen(char) {
  const s = active;
  if (!s || s.current?.answered || s.current?.char !== char) return;
  speechSynthesis?.cancel?.();
  s.noListen = true;
  if (s.mode === 'listen') s.mode = 'mc';
  s.current = { char, mode: 'mc', shownAt: Date.now(), answered: false };
  renderChoice(char, 'mc');
  const m = modal(`
    <h2 class="modal-title">🔇 No listening</h2>
    <p class="modal-text">No more listening questions in this session. Turn them off for good too? (You can switch them back on in Settings.)</p>
    <div class="modal-actions">
      <button class="btn ghost" data-close>Just this session</button>
      <button class="btn primary" data-always>Always</button>
    </div>`);
  m.el.querySelector('[data-always]').addEventListener('click', () => {
    update(st => { st.settings.noListening = true; });
    m.close();
  });
}

// ---------------- typing ----------------
function renderType(char) {
  $('.p-stage').innerHTML = `
    <div class="q">
      <p class="eyebrow">Type the reading</p>
      <div class="q-card"><div class="kana-big" lang="ja">${char.char}</div><div class="q-reveal"></div></div>
      <form class="type-form" autocomplete="off">
        <input class="type-input" type="text" inputmode="latin" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="romaji…" aria-label="Reading in romaji">
        <div class="type-actions">
          <button type="button" class="btn ghost skip">I don't know</button>
          <button type="submit" class="btn primary">Check</button>
        </div>
      </form>
    </div>`;
  const input = $('.type-input');
  const form = $('.type-form');
  const accepts = char.accept.map(normalize);
  keyHandler = null;
  const resolve = ok => {
    answer(ok);
    input.readOnly = true;
    input.classList.add(ok ? 'correct' : 'wrong');
    $('.q-card').classList.add(ok ? 'is-correct' : 'is-wrong');
    $('.q-reveal').innerHTML = ok ? '' : `Answer: <b>${esc(char.romaji)}</b>`;
    form.querySelector('.type-actions').hidden = true;
    if (ok) setTimeout(nextQuestion, 500);
    else showContinue(nextQuestion, 200);
  };
  input.addEventListener('input', () => {
    if (active.current.answered) return;
    if (accepts.includes(normalize(input.value))) resolve(true);
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (active.current.answered) return;
    const v = normalize(input.value);
    if (!v) return;
    resolve(accepts.includes(v));
  });
  $('.skip').addEventListener('click', () => { if (!active.current.answered) resolve(false); });
  input.focus({ preventScroll: true });
}

// ---------------- writing ----------------
// Draw from memory. Single kana are checked automatically against KanjiVG stroke data (count, order,
// direction, shape); combos or offline fall back to an honest self-grade.

registerAchievements([
  { id: 'stroke-first', icon: '✍️', name: 'Clean strokes', desc: 'Pass an automatic stroke check without hints', test: (s, ctx) => !!ctx?.strokePass },
  { id: 'stroke-95', icon: '🖋️', name: 'Textbook hand', desc: 'Score 95 or more in a stroke check', test: (s, ctx) => !!ctx?.strokePass && ctx.strokeScore >= 95 },
  { id: 'stroke-run-10', icon: '🎏', name: 'Steady brush', desc: 'Pass 10 stroke checks in a row in one session', test: (s, ctx) => (ctx?.strokeRun || 0) >= 10 },
]);

const STROKE_CHECK_TIMEOUT = 7000;
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null);

function renderWrite(char) {
  const q = active.current;
  const single = [...char.char].length === 1;
  $('.p-stage').innerHTML = `
    <div class="q write-q">
      <p class="eyebrow">Write this ${char.script === 'h' ? 'hiragana' : 'katakana'}</p>
      <div class="write-prompt"><span class="romaji-big">${esc(char.romaji)}</span>
        <button class="icon-btn write-hear" aria-label="Hear it">🔊</button></div>
      <div class="pad-wrap">
        <div class="pad-guide" lang="ja" aria-hidden="true">${char.char}</div>
        <canvas class="pad" role="img" aria-label="Drawing area: write ${esc(char.romaji)} here"></canvas>
        <div class="stroke-hint-layer" aria-hidden="true"></div>
      </div>
      <div class="write-tools">
        <span class="stroke-tools-left">
          <button class="btn ghost w-undo" aria-label="Undo last stroke" title="Undo (Z)" disabled>↶</button>
          <button class="btn ghost w-clear" title="Clear (Delete)">Clear</button>
        </span>
        <button class="btn ghost stroke-hint-btn w-hint" title="Show stroke order (H)">Show strokes</button>
        <label class="toggle small"><input type="checkbox" class="w-trace"><span>Trace guide</span></label>
      </div>
      <p class="stroke-hint-note muted small" hidden></p>
      <button class="btn primary big stroke-check w-reveal">Show me</button>
      <div class="stroke-result" hidden></div>
      <div class="write-grade" hidden>
        <p class="muted">Compare your drawing with the character. Be honest 🙂</p>
        <div class="grade-btns">
          <button class="btn danger big w-no">✗ Not quite</button>
          <button class="btn success big w-yes">✓ Got it</button>
        </div>
      </div>
    </div>`;
  const wrap = $('.pad-wrap'), canvas = $('.pad'), guide = $('.pad-guide'), layer = $('.stroke-hint-layer');
  const hintBtn = $('.w-hint'), undoBtn = $('.w-undo'), checkBtn = $('.w-reveal'), note = $('.stroke-hint-note');
  let phase = 'draw';      // draw → checking → result | grade
  // With nothing drawn, the main button gives up and shows the answer — say so instead of "Check".
  const pad = drawingPad(canvas, wrap, { onChange: n => {
    undoBtn.disabled = !n || phase !== 'draw';
    if (phase === 'draw') checkBtn.textContent = n ? 'Check' : 'Show me';
  } });
  let hinted = false;      // "Show strokes" used → can't count as remembered
  let traced = false;      // trace guide switched on at any point (same rule)
  let hintAnimP = null, hintAnim = null, hintFade = 0;
  const stale = () => !active || active.current !== q || !canvas.isConnected;
  const assisted = () => hinted || traced;
  const showNote = text => { note.textContent = text; note.hidden = false; };

  // Warm the stroke data so Check and the hint feel instant (works offline once cached by the service worker).
  preloadStrokes(char.char).then(ok => {
    if (ok || stale()) return;
    hintBtn.disabled = true;
    hintBtn.title = 'Stroke order needs an internet connection the first time';
  });

  $('.write-hear').addEventListener('click', () => speak(char.char));
  $('.w-clear').addEventListener('click', () => phase === 'draw' && pad.clear());
  undoBtn.addEventListener('click', () => phase === 'draw' && pad.undo());
  $('.w-trace').addEventListener('change', e => {
    guide.classList.toggle('trace', e.target.checked);
    if (e.target.checked) traced = true;
    if (e.target.checked) showNote('Tracing is great practice — it just won’t count as remembered.');
  });

  // Plays the animated stroke order over the pad (pointer-events pass through, so drawing still works).
  const getAnim = () => (hintAnimP ||= createStrokeAnimator(layer, char.char, { showNumbers: true }).then(a => (hintAnim = a)));
  const showHint = async () => {
    if (phase !== 'draw' || hintBtn.disabled) return;
    hintBtn.disabled = true;
    const anim = await getAnim();
    // Checked (or moved on) while the data was loading → the hint was never seen, so it doesn't count.
    if (stale() || phase !== 'draw') return;
    if (!anim) {
      hintBtn.title = 'Stroke order unavailable offline';
      showNote('Stroke order isn’t available right now (offline?). Try the trace guide instead.');
      return;
    }
    // Only a hint that was actually shown stops the answer counting as remembered.
    hinted = true;
    showNote('Hint used — this one won’t count as remembered, but keep practising!');
    clearTimeout(hintFade);
    layer.classList.add('on');
    hintBtn.textContent = 'Replay strokes';
    const t0 = Date.now();
    await anim.play();
    if (stale()) return;
    hintBtn.disabled = phase !== 'draw';
    // Reduced motion shows everything at once → keep it up longer so it can be studied.
    const hold = Date.now() - t0 < 300 ? 4500 : 1600;
    hintFade = setTimeout(() => { if (phase === 'draw') layer.classList.remove('on'); }, hold);
  };
  hintBtn.addEventListener('click', showHint);

  // Hide the drawing tools once the answer is being checked.
  const closeTools = () => {
    $('.write-tools').hidden = true;
    checkBtn.hidden = true;
    note.hidden = true;
    pad.lock();
  };

  // Nothing drawn → treat as "I don't know": show how it's written.
  const giveUp = async () => {
    phase = 'result';
    closeTools();
    answer(false, { userGrade: true });
    active.strokeRun = 0;
    const anim = await getAnim();
    if (stale()) return;
    if (anim) { clearTimeout(hintFade); layer.classList.add('on'); anim.play(); }
    else guide.classList.add('reveal');
    showNote('No problem — here’s how it’s written. It will come back soon.');
    writeContinue(nextQuestion);
  };

  // Fallback: honest self-grade (combos, offline, or stroke data missing).
  const selfGrade = async () => {
    phase = 'grade';
    closeTools();
    $('.write-grade').hidden = false;
    speak(char.char);
    keyHandler = e => {
      if (e.key === '1' || e.key === 'ArrowLeft') grade(false);
      if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') grade(true);
    };
    const anim = await getAnim();
    if (stale() || phase !== 'grade') return;
    if (anim) { clearTimeout(hintFade); layer.classList.add('on'); anim.play(); }
    else guide.classList.add('reveal');
  };
  const grade = ok => {
    if (phase !== 'grade' || q.answered) return;
    phase = 'done';
    // Traced / hinted answers still count as practice but not as a memory success.
    answer(ok && !assisted(), { userGrade: true });
    nextQuestion();
  };
  $('.w-yes').addEventListener('click', () => grade(true));
  $('.w-no').addEventListener('click', () => grade(false));

  const check = async () => {
    if (phase !== 'draw' || q.answered) return;
    const strokes = pad.getStrokes();
    if (!strokes.length) return giveUp();
    phase = 'checking';
    pad.lock();
    undoBtn.disabled = true;
    checkBtn.disabled = true;
    checkBtn.textContent = 'Checking…';
    const res = single ? await withTimeout(scoreDrawing(char.char, strokes), STROKE_CHECK_TIMEOUT) : null;
    if (stale()) return;
    checkBtn.disabled = false;
    checkBtn.textContent = 'Check';
    if (!res || res.reason === 'empty') return selfGrade();
    showResult(res, strokes);
  };
  checkBtn.addEventListener('click', check);

  // Auto-check result: your drawing vs the animated model, score and feedback.
  const showResult = async (res, strokes) => {
    phase = 'result';
    closeTools();
    clearTimeout(hintFade);
    hintAnim?.stop();
    layer.classList.remove('on');
    wrap.hidden = true;
    const help = assisted();
    const counts = res.pass && !help;
    const canOverride = !res.pass && !help && (res.reason === 'count' || res.reason === 'shape');
    const title = res.pass ? (help ? 'Good shape — with help' : 'Correct!')
      : ({ count: 'Stroke count is off', order: 'Check the stroke order', direction: 'Check the stroke direction' })[res.reason] || 'Not quite';
    const box = $('.stroke-result');
    box.hidden = false;
    box.innerHTML = `
      <div class="stroke-compare">
        <figure class="stroke-pane">
          <div class="stroke-pane-box stroke-mine">${userDrawingSVG(strokes, { perStroke: res.perStroke, label: 'Your drawing' })}</div>
          <figcaption>Yours</figcaption>
        </figure>
        <figure class="stroke-pane">
          <div class="stroke-pane-box stroke-model"></div>
          <figcaption><span lang="ja">${char.char}</span>&nbsp;stroke order
            <button class="icon-btn stroke-replay" aria-label="Replay stroke order" title="Replay (R)" hidden>↻</button></figcaption>
        </figure>
      </div>
      <div class="stroke-verdict ${res.pass ? (help ? 'is-assisted' : 'is-pass') : 'is-fail'}" role="status">
        <div class="stroke-score" aria-label="Score ${res.score} out of 100"><b>${res.score}</b><small>/100</small></div>
        <div class="stroke-verdict-body">
          <b>${esc(title)}</b>
          <p>${esc(res.feedback)}</p>
          ${res.pass && help ? `<p class="muted small">You used a hint, so it won’t count as remembered this time.</p>` : ''}
        </div>
      </div>
      ${canOverride ? `<button class="btn ghost small stroke-override" title="O">I think I got it right</button>` : ''}
      <p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a></p>`;

    // Record the answer. When the override is on offer, wait for the learner's choice (Continue = wrong).
    const commit = ok => {
      if (q.answered) return;
      answer(ok, { userGrade: true });
      if (ok && res.pass && !help) {
        active.strokeRun = (active.strokeRun || 0) + 1;
        checkAchievements({ strokePass: true, strokeScore: res.score, strokeRun: active.strokeRun });
      } else active.strokeRun = 0;
    };
    if (!canOverride) commit(counts);

    const override = () => {
      if (q.answered) return;
      commit(true); // some handwriting legitimately differs from the reference
      keyHandler = null;
      nextQuestion();
    };
    box.querySelector('.stroke-override')?.addEventListener('click', override);

    const model = box.querySelector('.stroke-model');
    const replayBtn = box.querySelector('.stroke-replay');
    let anim = null;
    const replay = () => anim?.play();
    writeContinue(() => { commit(false); nextQuestion(); }, e => {
      if ((e.key === 'o' || e.key === 'O') && canOverride) override();
      if (e.key === 'r' || e.key === 'R') replay();
    });
    anim = await createStrokeAnimator(model, char.char, { showNumbers: true });
    if (stale()) { anim?.destroy(); return; }
    if (!anim) { model.innerHTML = `<span class="stroke-pane-fallback" lang="ja">${char.char}</span>`; return; }
    res.perStroke.forEach(p => { if (!p.ok) anim.mark(p.index, 'bad'); });
    replayBtn.hidden = false;
    replayBtn.addEventListener('click', replay);
    anim.play();
  };

  keyHandler = e => {
    if (phase !== 'draw') return;
    const k = e.key;
    if (k === 'Enter') { e.preventDefault(); check(); }
    else if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); pad.clear(); }
    else if (k === 'z' || k === 'Z') { e.preventDefault(); pad.undo(); }
    else if (k === 'h' || k === 'H') showHint();
  };
}

// Continue bar for the write result (Enter/Space continue; extra keys e.g. O = override, R = replay).
function writeContinue(onGo, extraKeys = null) {
  const bar = document.createElement('div');
  bar.className = 'p-continue';
  bar.innerHTML = `<button class="btn primary big">Continue</button>`;
  $('.p-stage').appendChild(bar);
  const btn = bar.querySelector('button');
  let gone = false;
  const go = () => { if (gone) return; gone = true; keyHandler = null; onGo(); };
  btn.addEventListener('click', go);
  keyHandler = null;
  setTimeout(() => {
    if (!btn.isConnected || gone) return;
    keyHandler = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      else extraKeys?.(e);
    };
    btn.focus({ preventScroll: true });
  }, 200);
}

// Canvas drawing pad. Records strokes normalised to 0..1 of the (square) pad so they survive resizes
// and can be scored. One pointer at a time (palm / second finger ignored).
function drawingPad(canvas, wrap, { onChange = null } = {}) {
  const ctx = canvas.getContext('2d');
  // The generic `.pad` utility class in app.css adds padding; on a canvas that shrinks the drawing surface
  // inside its box, so lines would land away from the finger. The pad must have none.
  canvas.style.padding = '0';
  let locked = false, pointer = null, w = 1, h = 1;
  const strokes = []; // [[{x, y}]] in 0..1
  const changed = () => onChange?.(strokes.length);
  const style = () => {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    ctx.lineWidth = Math.max(6, w / 28);
  };
  const line = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w + (a === b ? 0.1 : 0), b.y * h); ctx.stroke(); };
  const redraw = () => {
    ctx.clearRect(0, 0, w, h);
    style();
    for (const s of strokes) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
      if (s.length === 1) ctx.lineTo(s[0].x * w + 0.1, s[0].y * h);
      ctx.stroke();
    }
  };
  const resize = () => {
    if (!wrap.isConnected) return ro.disconnect();
    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return; // hidden
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth || r.width; h = canvas.clientHeight || r.height;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  };
  const clamp = v => Math.max(0, Math.min(1, v));
  const pos = e => {
    const r = canvas.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / (r.width || 1)), y: clamp((e.clientY - r.top) / (r.height || 1)) };
  };
  canvas.addEventListener('pointerdown', e => {
    if (locked || pointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    pointer = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const p = pos(e);
    strokes.push([p]);
    style(); line(p, p);
    changed();
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer) return;
    const s = strokes[strokes.length - 1];
    if (!s) return;
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) {
      const p = pos(ev), last = s[s.length - 1];
      if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.003) continue; // skip tiny jitter
      s.push(p);
      line(last, p); // style was set on pointerdown / redraw
    }
  });
  const end = e => { if (e.pointerId === pointer) { pointer = null; changed(); } };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  const ro = new ResizeObserver(resize);
  ro.observe(wrap);
  return {
    // Clearing mid-stroke (Delete key, or a second finger on Clear) also ends the stroke being drawn.
    clear() { if (locked) return; pointer = null; strokes.length = 0; redraw(); changed(); },
    undo() { if (locked || pointer !== null) return; strokes.pop(); redraw(); changed(); },
    lock() { locked = true; pointer = null; },
    unlock() { locked = false; },
    getStrokes: () => strokes.map(s => s.map(p => ({ x: p.x, y: p.y }))),
    get count() { return strokes.length; },
  };
}

// ---------------- results ----------------
function finish() {
  const s = active;
  s.finished = true;
  keyHandler = null;
  const st = getState().stats;
  const perfect = s.correct === s.asked && s.asked > 0;
  st.sessions++;
  if (perfect) st.perfectSessions++;
  if (s.lesson) st.lessonsDone++;
  s.onComplete?.(s);
  save();
  activity('session', { kind: 'kana', questions: s.asked, correct: s.correct, perfect });
  if (s.lesson) activity('lesson', { kind: 'kana' });
  const bonus = 5 + (perfect ? 5 : 0);
  s.xp += bonus;
  addXP(bonus, 'session');
  const avgMs = s.times.length ? Math.round(s.times.reduce((a, b) => a + b, 0) / s.times.length) : 0;
  checkAchievements({ sessionDone: true, questions: s.asked, avgMs, timed: s.times.length });
  sfx.done();
  updateTop();
  const acc = s.asked ? Math.round((s.correct / s.asked) * 100) : 0;
  const mins = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
  const wrong = [...s.wrongIds.values()];
  const cheer = perfect ? ['完璧！', 'Perfect!'] : acc >= 85 ? ['すごい！', 'Great job!'] : acc >= 60 ? ['いいね！', 'Nice work!'] : ['がんばって！', 'Keep going!'];
  $('.p-stage').innerHTML = `
    <div class="results">
      <div class="results-hero">
        <div class="results-jp" lang="ja">${cheer[0]}</div>
        <div class="results-en">${cheer[1]}</div>
      </div>
      <div class="results-grid">
        <div class="stat"><b>${acc}%</b><span>accuracy</span></div>
        <div class="stat"><b>+${s.xp}</b><span>XP</span></div>
        <div class="stat"><b>${s.bestCombo}</b><span>best combo</span></div>
        <div class="stat"><b>${avgMs ? (avgMs / 1000).toFixed(1) + 's' : mins + 'm'}</b><span>${avgMs ? 'per answer' : 'time'}</span></div>
      </div>
      ${perfect ? `<p class="bonus">✨ Perfect session bonus +5 XP</p>` : ''}
      ${wrong.length ? `
        <div class="mistakes">
          <h3>To review</h3>
          <div class="mistake-list">${wrong.map(c => `<button class="mistake" data-char="${c.char}"><span lang="ja">${c.char}</span><small>${esc(c.romaji)}</small></button>`).join('')}</div>
        </div>` : ''}
      <div class="results-actions">
        ${wrong.length ? `<button class="btn secondary big r-mistakes">Practise mistakes</button>` : ''}
        <button class="btn ghost big r-again">Again</button>
        <button class="btn primary big r-done">Done</button>
      </div>
    </div>`;
  if (perfect || acc >= 90) import('../ui.js').then(m => m.confetti(perfect ? 140 : 70));
  document.querySelectorAll('.mistake').forEach(b => b.addEventListener('click', () => speak(b.dataset.char)));
  const restart = chars => {
    startPractice({ script: s.script, chars, mode: s.mode, length: s.length, title: s.title, onFinish: s.onFinish }, true);
  };
  $('.r-again').addEventListener('click', () => restart(s.chars));
  $('.r-mistakes')?.addEventListener('click', () => restart(wrong.length >= 2 ? wrong : [...wrong, ...s.chars.filter(c => !s.wrongIds.has(c.id)).slice(0, 3)]));
  $('.r-done').addEventListener('click', () => history.back());
  // Enter = Done, unless a button has focus (then Enter activates that button natively).
  keyHandler = e => {
    if (e.key !== 'Enter' || e.target?.closest?.('button, a, input, textarea, select')) return;
    e.preventDefault();
    history.back();
  };
}
