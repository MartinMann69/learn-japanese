// "Words" reading practice: read real words written only with the kana you know
// (like the "let's practice reading" pages of a kana workbook).
//
//   wordPool(script, { learnedOnly })   → [{ w, romaji, en, emoji, kanji? }]
//   wordsAvailable(script)              → number (for button labels)
//   startWordReading(script, { count }) → opens a full-screen session (false + toast if too few words)
//
// Words come from the example words of js/data/kana-extras-*.js plus built-in vocabulary cards whose reading
// is pure hiragana / katakana. No state of its own: progress shows up through addXP and activity events only.
import { getState } from './store.js';
import { KANA_EXTRAS_H } from './data/kana-extras-h.js';
import { KANA_EXTRAS_K } from './data/kana-extras-k.js';
import { BUILTIN_DECKS } from './data/vocab.js';
import { srsFor, addXP, activity, checkAchievements } from './gamify.js';
import { learnedRows } from './lessons.js';
import { requiredKana, makeKnown } from './views/reading.js';
import { checkTyped } from './views/vocab.js';
import { openSession, continueButton } from './overlay.js';
import { esc, shuffle, toast, speak, sfx, buzz } from './ui.js';

export const MIN_WORDS = 6;
const MAX_VOCAB_LEN = 10; // kana; longer set phrases are left to the Vocabulary decks

// ======================================================================
// ---- pure:start (no DOM / state access; unit-tested in Node) ----
// ======================================================================
const WORD_RE = { h: /^[ぁ-ゖー]+$/, k: /^[ァ-ヺー]+$/ };
export const isScriptWord = (w, script) => !!WORD_RE[script] && WORD_RE[script].test(String(w ?? ''));

// All candidate words for a script, deduplicated by spelling (extras first: they have emoji).
export function buildWordList(script, extras = {}, decks = []) {
  const out = [], seen = new Set();
  const add = o => { if (!o.w || seen.has(o.w)) return; seen.add(o.w); out.push(o); };
  for (const [from, e] of Object.entries(extras || {})) {
    for (const ex of (e && e.examples) || []) {
      if (!isScriptWord(ex.w, script) || !ex.romaji) continue;
      add({ w: ex.w, romaji: ex.romaji, en: ex.en || '', emoji: ex.emoji || '', ...(ex.kanji ? { kanji: ex.kanji } : {}), from });
    }
  }
  for (const d of decks || []) {
    for (const c of d.cards || []) {
      const r = String(c.reading || '').trim();
      if (!r || !c.back || [...r].length > MAX_VOCAB_LEN || !isScriptWord(r, script)) continue;
      add({ w: r, romaji: c.romaji || '', en: c.back, emoji: '', ...(c.front && c.front !== r ? { kanji: c.front } : {}) });
    }
  }
  return out;
}

// Can this word be read with the known kana? known(id) → bool for 'h:あ' / 'k:ア' ids.
// Small ゃゅょっ (and ァィゥェォ) count as their base kana (や / つ / ア…), so they need those rows; ー is always fine.
export function wordReadable(w, known) {
  return requiredKana({ parts: [[String(w ?? '')]] }).every(id => known(id));
}
export const filterReadable = (list, known) => list.filter(x => wordReadable(x.w, known));

// Grade a typed reading (romaji or kana). → { ok, close } — close = only the vowel length is off.
export function gradeReading(input, word) {
  const r = checkTyped(input, word.w, word.romaji || '');
  return { ok: r.ok && !r.close, close: !!r.close };
}

// Four meaning options (the word + 3 others with different meanings), shuffled; null if not enough.
export function meaningOptions(word, pool, mix = shuffle) {
  const used = new Set([word.en]);
  const others = [];
  for (const x of mix(pool)) {
    if (x.w === word.w || !x.en || used.has(x.en)) continue;
    used.add(x.en);
    others.push(x);
    if (others.length === 3) break;
  }
  return others.length === 3 ? mix([word, ...others]) : null;
}

// Every 4th question can be "pick the meaning" (retries are always typed).
export const isMeaningTurn = (index, retry = false) => !retry && index % 4 === 3;
// ---- pure:end ----

const allCache = {};
function allWords(script) {
  return (allCache[script] ||= buildWordList(script, script === 'k' ? KANA_EXTRAS_K : KANA_EXTRAS_H, BUILTIN_DECKS));
}

export function wordPool(script, { learnedOnly = true } = {}) {
  const s = script === 'k' ? 'k' : 'h';
  const all = allWords(s);
  if (!learnedOnly) return all.slice();
  const known = makeKnown({ h: learnedRows('h'), k: learnedRows('k') }, id => srsFor(id).box);
  return filterReadable(all, known);
}

export function wordsAvailable(script) {
  return wordPool(script).length;
}

// ======================================================================
// Session
// ======================================================================
export function startWordReading(script, { count = 12 } = {}) {
  const s = script === 'k' ? 'k' : 'h';
  const first = wordPool(s);
  if (first.length < MIN_WORDS) {
    toast(`<b>Learn a few more rows first</b><br>Words practice needs at least ${MIN_WORDS} words you can read with the ${s === 'h' ? 'hiragana' : 'katakana'} you know (right now: ${first.length}).`, { icon: '📖' });
    return false;
  }
  document.activeElement?.blur?.();
  let run = null;
  const session = openSession({ confirmClose: () => !!run && run.asked > 0 && !run.finished });
  session.root.classList.add('kgw-session');

  function begin() {
    const pool = wordPool(s);
    const list = shuffle(pool).slice(0, Math.max(1, Math.min(count, pool.length)));
    run = {
      pool, queue: list.map(word => ({ word, retry: false })), i: 0, seq: 0,
      asked: 0, correct: 0, wrong: 0, combo: 0, bestCombo: 0, xp: 0, missed: new Map(), finished: false,
    };
    session.setXP(0);
    session.setCombo(0);
    next();
  }

  function next() {
    if (run.i >= run.queue.length) return finish();
    const item = run.queue[run.i];
    session.setProgress(run.i / run.queue.length);
    const opts = isMeaningTurn(run.i, item.retry) && item.word.en ? meaningOptions(item.word, run.pool) : null;
    if (opts) renderMeaning(item, opts); else renderType(item);
  }

  const wordHTML = w => `<div class="kgw-word" lang="ja" style="--kgw-len:${Math.max(2, [...w.w].length)}">${esc(w.w)}</div>`;
  const eyebrow = (item, ask) => `Word ${run.i + 1} of ${run.queue.length}${item.retry ? ' · again' : ''} · ${ask}`;

  // Score one answer and reveal meaning / romaji / emoji.
  function settle(item, correct, { typed = '', auto = false } = {}) {
    run.asked++;
    const w = item.word;
    if (correct) {
      run.correct++;
      run.combo++;
      run.bestCombo = Math.max(run.bestCombo, run.combo);
      const gain = 1 + (run.combo >= 10 ? 1 : 0);
      run.xp += gain;
      addXP(gain, 'words');
      if (run.combo > 0 && run.combo % 10 === 0) sfx.combo(); else sfx.correct();
      buzz(10);
    } else {
      run.wrong++;
      run.combo = 0;
      run.missed.set(w.w, w);
      if (!item.retry) run.queue.splice(Math.min(run.queue.length, run.i + 3), 0, { word: w, retry: true }); // comes back once
      sfx.wrong();
      buzz([30, 40, 30]);
    }
    session.setXP(run.xp);
    session.setCombo(run.combo);
    activity('answer', { kind: 'kana', correct, mode: 'words' });
    if (getState().settings.autoSpeak) speak(w.w);

    const stage = session.stage;
    stage.querySelector('.kgw-card')?.classList.add(correct ? 'is-correct' : 'is-wrong');
    const rev = stage.querySelector('.kgw-reveal');
    if (rev) {
      rev.hidden = false;
      rev.innerHTML = `
        <div class="kgw-meaning">
          ${w.emoji ? `<span class="kgw-emoji" aria-hidden="true">${esc(w.emoji)}</span>` : ''}
          <span class="kgw-meaning-body">
            <b class="kgw-romaji">${esc(w.romaji)}</b>
            <span class="kgw-en">${esc(w.en)}</span>
            ${w.kanji ? `<span class="kgw-kanji muted small">usually written <span lang="ja">${esc(w.kanji)}</span></span>` : ''}
          </span>
          <button type="button" class="icon-btn kgw-say" aria-label="Hear it">🔊</button>
        </div>
        ${!correct && typed ? `<p class="kgw-typed muted small">You answered: ${esc(typed)}</p>` : ''}`;
      rev.querySelector('.kgw-say').addEventListener('click', () => speak(w.w));
    }
    run.i++;
    // After an auto-accept the learner often presses Enter out of habit a moment later: don't let that
    // keypress skip straight past the reveal.
    const r = run, my = run.seq;
    const showContinue = () => { if (run === r && my === run.seq && !run.finished && session.stage.isConnected) continueButton(session, next); };
    if (auto) setTimeout(showContinue, 350); else showContinue();
  }

  function renderType(item) {
    const my = ++run.seq;
    const w = item.word;
    session.stage.innerHTML = `
      <div class="q kgw-q">
        <p class="eyebrow">${esc(eyebrow(item, 'How do you read it?'))}</p>
        <div class="q-card kgw-card">${wordHTML(w)}<div class="kgw-reveal" hidden></div></div>
        <form class="type-form kgw-form" autocomplete="off">
          <input class="type-input kgw-input" type="text" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"
            enterkeyhint="done" placeholder="type it in romaji or kana" aria-label="Reading of the word">
          <p class="kgw-hint muted small" aria-live="polite"></p>
          <div class="type-actions">
            <button type="button" class="btn ghost kgw-idk">I don’t know</button>
            <button type="submit" class="btn primary kgw-check">Check</button>
          </div>
        </form>
      </div>`;
    const form = session.stage.querySelector('.kgw-form');
    const input = form.querySelector('.kgw-input');
    const hint = form.querySelector('.kgw-hint');
    let done = false, warned = false;
    const end = (correct, typed = '', { auto = false } = {}) => {
      if (done || my !== run.seq) return;
      done = true;
      input.disabled = true;
      input.classList.add(correct ? 'correct' : 'wrong');
      form.querySelector('.type-actions').hidden = true;
      hint.textContent = '';
      settle(item, correct, { typed, auto });
    };
    // Auto-accept as soon as it's right. Not while a Japanese IME is still composing (the text isn't final);
    // compositionend re-runs the check.
    const live = e => {
      if (done || e?.isComposing) return;
      if (gradeReading(input.value, w).ok) end(true, '', { auto: true });
    };
    input.addEventListener('input', live);
    input.addEventListener('compositionend', () => live());
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (done) return;
      const val = input.value.trim();
      if (!val) { input.focus(); return; }
      const r = gradeReading(val, w);
      if (r.ok) return end(true);
      if (r.close && !warned) {
        warned = true;
        hint.textContent = 'So close! Check the long vowels (ou, ee, ー…).';
        input.focus();
        return;
      }
      end(false, val);
    });
    form.querySelector('.kgw-idk').addEventListener('click', () => end(false));
    session.setKeys(null); // the form handles Enter
    setTimeout(() => { if (!done && my === run.seq) input.focus({ preventScroll: true }); }, 60);
  }

  function renderMeaning(item, opts) {
    const my = ++run.seq;
    const w = item.word;
    session.stage.innerHTML = `
      <div class="q kgw-q">
        <p class="eyebrow">${esc(eyebrow(item, 'What does it mean?'))}</p>
        <div class="q-card kgw-card">${wordHTML(w)}<div class="kgw-reveal" hidden></div></div>
        <div class="choices kgw-choices" role="group" aria-label="Choose the meaning">
          ${opts.map((o, k) => `
            <button type="button" class="choice kgw-choice" data-k="${k}">
              <span class="key">${k + 1}</span>
              ${o.emoji ? `<span class="kgw-choice-emoji" aria-hidden="true">${esc(o.emoji)}</span>` : ''}
              <span class="kgw-choice-en">${esc(o.en)}</span>
            </button>`).join('')}
        </div>
      </div>`;
    const btns = [...session.stage.querySelectorAll('.kgw-choice')];
    let done = false;
    const pick = k => {
      if (done || my !== run.seq || !opts[k]) return;
      done = true;
      session.setKeys(null);
      const ok = opts[k].w === w.w;
      btns.forEach((b, j) => {
        b.disabled = true;
        if (opts[j].w === w.w) b.classList.add('correct');
        else if (j === k) b.classList.add('wrong');
      });
      settle(item, ok, { typed: ok ? '' : opts[k].en });
    };
    btns.forEach(b => b.addEventListener('click', () => pick(+b.dataset.k)));
    session.setKeys(e => { if (/^[1-4]$/.test(e.key)) { e.preventDefault(); pick(+e.key - 1); } });
  }

  function finish() {
    run.finished = true;
    run.seq++;
    session.setProgress(1);
    const q = run.asked, c = run.correct;
    const perfect = q > 0 && run.wrong === 0;
    if (q > 0) { addXP(5, 'session'); run.xp += 5; }
    if (perfect) { addXP(5, 'perfect'); run.xp += 5; }
    session.setXP(run.xp);
    activity('session', { kind: 'reading-words', questions: q, correct: c, perfect });
    checkAchievements({ sessionDone: true, questions: q });
    const missed = [...run.missed.values()];
    session.showResults({
      title: perfect ? ['完璧！', 'Perfect reading!'] : ['よくできました', 'Nice reading!'],
      stats: [
        { value: `${q ? Math.round((c / q) * 100) : 0}%`, label: 'accuracy' },
        { value: `${c}/${q}`, label: 'correct' },
        { value: `${run.bestCombo}`, label: 'best combo' },
        { value: `+${run.xp}`, label: 'XP' },
      ],
      note: perfect ? '✨ No mistakes: +5 bonus XP' : '',
      review: missed.map(w => ({ big: w.w, small: `${w.romaji} · ${w.en}`, onClick: () => speak(w.w) })),
      actions: [
        { label: 'Again', cls: 'secondary', onClick: begin },
        { label: 'Done', cls: 'primary', onClick: () => session.close() },
      ],
      celebrate: perfect,
    });
  }

  begin();
  return true;
}
