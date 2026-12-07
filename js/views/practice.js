// Full-screen practice sessions: multiple choice, reverse, typing, listening, writing, mixed.
import { getState, save } from '../store.js';
import { CHARS } from '../data/kana.js';
import { recordAnswer, addXP, checkAchievements, srsFor, activity } from '../gamify.js';
import { $, esc, shuffle, sfx, buzz, speak, canSpeak, confirmDialog } from '../ui.js';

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
  if (session.mode === 'listen' && !canSpeak()) session.mode = 'mc';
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
  $('.p-close', ov).addEventListener('click', tryClose);
  document.removeEventListener('keydown', onKey);
  document.addEventListener('keydown', onKey);
}

async function tryClose() {
  if (active && !active.finished && active.asked > 0) {
    const ok = await confirmDialog('Stop this session? Everything you answered so far is already saved.', { ok: 'Stop' });
    if (!ok) return;
  }
  history.back(); // triggers popstate → closeOverlay
}

function closeOverlay() {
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
function onKey(e) { keyHandler?.(e); }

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
      ${c.accept.length > 1 ? `<p class="muted small">Also typed as: ${c.accept.slice(1).map(esc).join(', ')}</p>` : ''}
      <div class="intro-dots">${s.intro.map((_, j) => `<i class="${j === i ? 'on' : j < i ? 'done' : ''}"></i>`).join('')}</div>
      <button class="btn primary big intro-next">${i + 1 < s.intro.length ? 'Next' : 'Start quiz'}</button>
    </div>`;
  $('.intro-card').addEventListener('click', () => speak(c.char));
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
    if (canSpeak()) opts.push('listen');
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
function renderWrite(char) {
  $('.p-stage').innerHTML = `
    <div class="q write-q">
      <p class="eyebrow">Write this ${char.script === 'h' ? 'hiragana' : 'katakana'}</p>
      <div class="write-prompt"><span class="romaji-big">${esc(char.romaji)}</span>
        <button class="icon-btn write-hear" aria-label="Hear it">🔊</button></div>
      <div class="pad-wrap">
        <div class="pad-guide" lang="ja" aria-hidden="true">${char.char}</div>
        <canvas class="pad"></canvas>
      </div>
      <div class="write-tools">
        <button class="btn ghost w-clear">Clear</button>
        <label class="toggle small"><input type="checkbox" class="w-trace"><span>Trace guide</span></label>
        <button class="btn primary w-reveal">Check</button>
      </div>
      <div class="write-grade" hidden>
        <p class="muted">Compare your drawing with the character. Be honest 🙂</p>
        <div class="grade-btns">
          <button class="btn danger big w-no">✗ Not quite</button>
          <button class="btn success big w-yes">✓ Got it</button>
        </div>
      </div>
    </div>`;
  const wrap = $('.pad-wrap'), canvas = $('.pad'), guide = $('.pad-guide');
  const pad = drawingPad(canvas, wrap);
  $('.write-hear').addEventListener('click', () => speak(char.char));
  $('.w-clear').addEventListener('click', pad.clear);
  $('.w-trace').addEventListener('change', e => guide.classList.toggle('trace', e.target.checked));
  const reveal = () => {
    guide.classList.add('reveal');
    $('.write-tools').hidden = true;
    $('.write-grade').hidden = false;
    pad.lock();
    speak(char.char);
  };
  $('.w-reveal').addEventListener('click', reveal);
  const grade = ok => {
    const traced = $('.w-trace').checked;
    // Traced answers still count as practice but not as a memory success.
    answer(ok && !traced, { userGrade: true });
    nextQuestion();
  };
  $('.w-yes').addEventListener('click', () => grade(true));
  $('.w-no').addEventListener('click', () => grade(false));
  keyHandler = e => {
    if ($('.write-grade').hidden) { if (e.key === 'Enter') reveal(); if (e.key === 'Backspace' || e.key === 'Delete') pad.clear(); }
    else { if (e.key === '1' || e.key === 'ArrowLeft') grade(false); if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') grade(true); }
  };
}

function drawingPad(canvas, wrap) {
  const ctx = canvas.getContext('2d');
  let drawing = false, locked = false, last = null;
  const strokes = [];
  const resize = () => {
    const r = wrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  };
  const style = () => {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    ctx.lineWidth = Math.max(6, canvas.clientWidth / 28);
  };
  const redraw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    style();
    for (const s of strokes) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y);
      ctx.stroke();
    }
  };
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', e => {
    if (locked) return;
    drawing = true; canvas.setPointerCapture(e.pointerId);
    last = pos(e); strokes.push([last]); redraw();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drawing) return;
    const p = pos(e);
    strokes[strokes.length - 1].push(p);
    style(); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
  });
  const end = () => { drawing = false; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  new ResizeObserver(resize).observe(wrap);
  return { clear() { strokes.length = 0; redraw(); }, lock() { locked = true; } };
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
  checkAchievements({ sessionDone: true, questions: s.asked, avgMs });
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
  keyHandler = e => { if (e.key === 'Enter') history.back(); };
}
