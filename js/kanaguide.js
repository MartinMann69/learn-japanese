// Kana guide: the "workbook page" for every kana (how to pronounce, how to remember, stroke order,
// example words, look-alikes), a 4-step tracing worksheet, and the dakuten / combo / katakana guide cards.
// Content comes from js/data/kana-extras-h.js and js/data/kana-extras-k.js (original to this app).
// Styles: css/features/kanaguide.css (prefix .kg-).
//
//   guideFor(char)                       → { char, script, romaji, entry, kana }
//   renderKanaPage(el, char, {compact})  → { destroy() }        (appends a .kg-page to el)
//   openKanaPage(char, {extraHTML})      → modal
//   openTracing(char)                    → full-screen tracing session
//   guideCardHTML(kind), openGuideCard(kind)   kind: 'dakuten' | 'combo' | 'katakana'
//   introHTML(char), wireIntro(rootEl)   → snippet for lesson intro cards
//
// Everything in the "pure" section only reads data (no DOM / state), so it can be unit-tested in Node.
import { getState, save } from './store.js';
import { CHARS, CHAR_BY_ID, GROUPS, SCRIPTS, rowsFor } from './data/kana.js';
import { KANA_EXTRAS_H, DAKUTEN_GUIDE, COMBO_GUIDE } from './data/kana-extras-h.js';
import { KANA_EXTRAS_K, KATAKANA_GUIDE } from './data/kana-extras-k.js';
import { addXP, recordAnswer, activity, checkAchievements } from './gamify.js';
import { esc, modal, speak, sfx, buzz } from './ui.js';
import { openSession } from './overlay.js';
import { createStrokeAnimator, scoreDrawing, preloadStrokes, userDrawingSVG, KANJIVG_URL } from './strokes.js';

// ======================================================================
// ---- pure:start (data only; no DOM / state access) ----
// ======================================================================

const EXTRAS = { h: KANA_EXTRAS_H, k: KANA_EXTRAS_K };
const KATA_RE = /[゠-ヿ]/;
// Hiragana ↔ katakana counterpart (CHARS.h and CHARS.k are built from the same rows in the same order).
const H2K = {}, K2H = {};
CHARS.h.forEach((c, i) => { const k = CHARS.k[i]; if (k) { H2K[c.char] = k.char; K2H[k.char] = c.char; } });

// 'h' | 'k' for a kana (or kana combo) string.
export function scriptOf(char) {
  const c = String(char ?? '');
  if (CHAR_BY_ID['h:' + c]) return 'h';
  if (CHAR_BY_ID['k:' + c]) return 'k';
  return KATA_RE.test(c) ? 'k' : 'h';
}

// Everything the page needs about one kana. entry/kana are null when unknown.
export function guideFor(char) {
  const c = String(char ?? '');
  const script = scriptOf(c);
  const kana = CHAR_BY_ID[`${script}:${c}`] || null;
  // Own keys only: 'constructor' / 'toString' must not resolve to Object.prototype members.
  const entry = (Object.prototype.hasOwnProperty.call(EXTRAS[script], c) && EXTRAS[script][c]) || null;
  return { char: c, script, romaji: kana ? kana.romaji : '', entry, kana };
}

// Same kana in the other script (あ → ア), or null.
export function counterpart(char) {
  return H2K[char] || K2H[char] || null;
}

// Combos (きゃ) and multi-character strings cannot be auto-checked by the stroke scorer.
export function canAutoCheck(char) {
  const g = guideFor(char);
  return [...g.char].length === 1 && !!g.kana && g.kana.group !== 'combo';
}

export const isCombo = char => [...String(char ?? '')].length > 1;

// Example words of an entry (first n).
export function examplesFor(char, n = Infinity) {
  const e = guideFor(char).entry;
  return e && Array.isArray(e.examples) ? e.examples.slice(0, n) : [];
}

// Look-alikes that actually exist, with their romaji: [{ char, romaji }].
export function similarFor(char) {
  const e = guideFor(char).entry;
  if (!e || !Array.isArray(e.similar)) return [];
  return e.similar.filter(s => s && s !== char).map(s => ({ char: s, romaji: guideFor(s).romaji }));
}

// Label like "Hiragana · か row" / "Katakana · Combinations".
export function rowLabel(char) {
  const g = guideFor(char);
  const name = SCRIPTS[g.script].name;
  if (!g.kana) return name;
  const row = rowsFor(g.script).find(r => r.id === g.kana.row);
  const group = GROUPS.find(x => x.id === g.kana.group);
  if (g.kana.group === 'combo') return `${name} · ${group ? group.name : 'combo'}`;
  return `${name} · ${row ? row.label : ''} row`;
}

// Escape text and mark Japanese runs with lang="ja" (handwriting-style kana font).
const JA_RUN = /[぀-ヿ㐀-䶿一-鿿々〆〜]+/g;
export function jaWrap(text) {
  return esc(text).replace(JA_RUN, m => `<span lang="ja">${m}</span>`);
}

// Escaped word with every occurrence of `char` highlighted.
export function highlightKana(word, char) {
  const w = String(word ?? ''), c = String(char ?? '');
  if (!c || !w.includes(c)) return esc(w);
  return w.split(c).map(esc).join(`<mark class="kg-hl">${esc(c)}</mark>`);
}

// "word (romaji, meaning)" / "word (romaji)" examples mentioned inside guide prose.
export function proseExamples(text) {
  const out = [], seen = new Set();
  const re = /([぀-ヿー]+) \(([a-z' ]+)(?:, ([^)]+))?\)/g;
  let m;
  while ((m = re.exec(String(text ?? '')))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ w: m[1], romaji: m[2], en: m[3] || '' });
  }
  return out;
}

// Base row → changed row pairs for the dakuten card.
const DAKUTEN_ROWS = [['k', 'g'], ['s', 'z'], ['t', 'd'], ['h', 'b']];
export function rowCells(script, rowId) {
  const r = rowsFor(script).find(x => x.id === rowId);
  return r ? r.cells.filter(Boolean) : [];
}

// The four tracing steps (guide opacity class kg-g0..kg-g3).
export const TRACE_STEPS = [
  { label: 'Trace the dark guide', note: 'Go over the grey shape. Follow the stroke order: tap “Show strokes” to watch it.' },
  { label: 'Trace the light guide', note: 'Lighter now. Keep the same order and direction.' },
  { label: 'Trace the faint guide', note: 'Only a hint is left. Try to feel the shape yourself.' },
  { label: 'Now from memory', note: 'No guide. Write it from memory, then press Check.' },
];
// ---- pure:end ----

// ======================================================================
// Speaker buttons (delegated)
// ======================================================================
function sayHandler(e) {
  const b = e.target.closest('[data-say]');
  if (!b || !e.currentTarget.contains(b)) return false;
  speak(b.dataset.say);
  return true;
}

// ======================================================================
// Kana page
// ======================================================================
const STROKE_CREDIT = `<p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a></p>`;

function exampleItem(ex, char) {
  return `
    <li><button type="button" class="kg-ex" data-say="${esc(ex.w)}" aria-label="Play ${esc(ex.w)}: ${esc(ex.en)}">
      <span class="kg-ex-emoji" aria-hidden="true">${esc(ex.emoji || '📝')}</span>
      <span class="kg-ex-body">
        <span class="kg-ex-word"><span lang="ja">${highlightKana(ex.w, char)}</span>${ex.kanji ? `<small class="kg-ex-kanji" lang="ja">${esc(ex.kanji)}</small>` : ''}</span>
        <span class="kg-ex-meta"><span class="kg-ex-romaji">${esc(ex.romaji)}</span><span class="kg-ex-en">${esc(ex.en)}</span></span>
      </span>
      <span class="kg-ex-play" aria-hidden="true">🔊</span>
    </button></li>`;
}

// Markup of a kana page (exported for tests). back: char to offer a "Back to" button for.
export function kanaPageHTML(char, { compact = false, back = null } = {}) {
  const g = guideFor(char);
  const e = g.entry;
  const wide = isCombo(g.char);
  const other = counterpart(g.char);
  const alts = g.kana ? g.kana.accept.slice(1) : [];
  const examples = examplesFor(g.char, compact ? 2 : Infinity);
  const similar = compact ? [] : similarFor(g.char);
  return `
    ${back ? `<button type="button" class="btn ghost small kg-back" data-back>← Back to <span lang="ja">${esc(back)}</span></button>` : ''}
    <header class="kg-head">
      <button type="button" class="kg-kana ${wide ? 'kg-wide' : ''}" lang="ja" data-say="${esc(g.char)}" aria-label="Play ${esc(g.char)}">${esc(g.char)}</button>
      <div class="kg-head-info">
        <span class="kg-eyebrow">${esc(rowLabel(g.char))}</span>
        ${g.romaji ? `<span class="kg-romaji">${esc(g.romaji)}</span>` : ''}
        ${alts.length && !compact ? `<span class="kg-alts">also typed: ${alts.map(esc).join(', ')}</span>` : ''}
        <span class="kg-head-actions">
          <button type="button" class="btn secondary small kg-listen" data-say="${esc(g.char)}">🔊 Listen</button>
          ${other && !compact ? `<button type="button" class="pill kg-other" data-char="${esc(other)}" title="Open the ${g.script === 'h' ? 'katakana' : 'hiragana'} page"><span lang="ja">${esc(other)}</span> ${g.script === 'h' ? 'katakana' : 'hiragana'}</button>` : ''}
        </span>
      </div>
    </header>

    ${e && e.sound && !compact ? `
      <section class="kg-box kg-pron">
        <h3 class="kg-box-title"><span aria-hidden="true">🗣️</span> How to pronounce</h3>
        <p>${jaWrap(e.sound)}</p>
      </section>` : ''}

    ${e && e.mnemonic ? `
      <section class="kg-box kg-mem">
        <h3 class="kg-box-title"><span aria-hidden="true">💡</span> How to remember</h3>
        <div class="kg-scene" aria-hidden="true">
          <span class="kg-scene-kana ${wide ? 'kg-wide' : ''}" lang="ja">${esc(g.char)}</span>
          ${e.scene ? `<span class="kg-scene-emoji">${esc(e.scene)}</span>` : ''}
        </div>
        <p class="kg-mnemonic">${jaWrap(e.mnemonic)}</p>
      </section>` : ''}

    ${compact ? '' : `
      <section class="kg-box kg-strokes kg-loading" aria-live="polite">
        <h3 class="kg-box-title"><span aria-hidden="true">✍️</span> Stroke order</h3>
        <div class="kg-stroke-row">
          <div class="kg-stroke-box ${wide ? 'kg-wide' : ''}"></div>
          <div class="kg-stroke-side">
            <span class="kg-stroke-count muted small">Loading…</span>
            <button type="button" class="btn ghost small kg-replay" hidden>↻ Replay</button>
          </div>
        </div>
        ${STROKE_CREDIT}
      </section>`}

    ${examples.length ? `
      <section class="kg-examples">
        <h3 class="kg-box-title"><span aria-hidden="true">📖</span> Example words <small class="muted">tap to hear</small></h3>
        <ul class="kg-ex-list">${examples.map(ex => exampleItem(ex, g.char)).join('')}</ul>
      </section>` : ''}

    ${similar.length || (e && e.tip && !compact) ? `
      <section class="kg-box kg-similar">
        <h3 class="kg-box-title"><span aria-hidden="true">👀</span> ${similar.length ? 'Don’t mix it up' : 'Tip'}</h3>
        ${similar.length ? `<div class="kg-chips">${similar.map(s => `
          <button type="button" class="kg-chip" data-char="${esc(s.char)}" aria-label="Open ${esc(s.char)} (${esc(s.romaji)})">
            <span lang="ja">${esc(s.char)}</span><small>${esc(s.romaji)}</small>
          </button>`).join('')}</div>` : ''}
        ${e && e.tip ? `<p class="kg-tip">${jaWrap(e.tip)}</p>` : ''}
      </section>` : ''}

    ${compact ? '' : `
      <div class="kg-actions">
        <button type="button" class="btn primary big kg-trace-btn">✏️ Trace &amp; write</button>
      </div>`}`;
}

// Render a kana page into `container` (appends a .kg-page). Look-alike chips swap the page in place.
//   onTrace(char): what "Trace & write" does (default: openTracing). onChange(char): called after a swap.
export function renderKanaPage(container, char, { compact = false, onTrace = null, onChange = null } = {}) {
  const root = document.createElement('div');
  root.className = 'kg-page' + (compact ? ' kg-compact' : '');
  container.appendChild(root);
  let anim = null, token = 0, alive = true, current = char;
  const history = []; // chars visited via look-alike chips (for the Back button)

  const mountStrokes = (my, g) => {
    const sec = root.querySelector('.kg-strokes');
    if (!sec) return;
    const box = sec.querySelector('.kg-stroke-box');
    createStrokeAnimator(box, g.char, { showNumbers: true }).then(a => {
      if (!alive || my !== token || !box.isConnected) { a?.destroy(); return; }
      if (!a) { sec.hidden = true; return; }
      anim = a;
      sec.classList.remove('kg-loading');
      sec.querySelector('.kg-stroke-count').textContent = `${a.count} stroke${a.count === 1 ? '' : 's'}`;
      sec.querySelector('.kg-replay').hidden = false;
      setTimeout(() => { if (anim === a && alive) a.play(); }, 350);
    }).catch(() => { if (my === token) sec.hidden = true; });
  };

  const draw = c => {
    anim?.destroy();
    anim = null;
    const my = ++token;
    current = c;
    const g = guideFor(c);
    root.dataset.char = c;
    root.innerHTML = kanaPageHTML(c, { compact, back: history.length ? history[history.length - 1] : null });
    if (!compact) mountStrokes(my, g);
    if (my > 1) onChange?.(c);
  };

  const go = c => {
    history.push(current);
    draw(c);
    speak(c);
    const box = root.closest('.modal');
    if (box) box.scrollTo?.({ top: 0, behavior: 'smooth' });
    else root.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };

  const onClick = e => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.char) return go(b.dataset.char);
    if (b.hasAttribute('data-back')) { const prev = history.pop(); if (prev) { draw(prev); speak(prev); } return; }
    if (b.classList.contains('kg-replay')) return anim?.play();
    if (b.classList.contains('kg-trace-btn')) return (onTrace || openTracing)(current);
    if (b.dataset.say) speak(b.dataset.say);
  };
  root.addEventListener('click', onClick);
  draw(char);

  return {
    el: root,
    get char() { return current; },
    destroy() {
      alive = false;
      token++;
      anim?.destroy();
      anim = null;
      root.removeEventListener('click', onClick);
      root.remove();
    },
  };
}

// Kana page in a modal. extraHTML (trusted markup from the caller, e.g. mastery stats) goes under the page.
export function openKanaPage(char, { extraHTML = '' } = {}) {
  let page = null;
  const m = modal(`
    <div class="kg-modal">
      <button type="button" class="icon-btn kg-modal-x" data-close aria-label="Close">✕</button>
      <div class="kg-modal-page"></div>
      ${extraHTML ? `<div class="kg-modal-extra">${extraHTML}</div>` : ''}
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>
    </div>`, { onClose: () => page?.destroy() });
  m.el.classList.add('kg-modal-wide');
  const extra = m.el.querySelector('.kg-modal-extra');
  page = renderKanaPage(m.el.querySelector('.kg-modal-page'), char, {
    onTrace: c => { m.close(); openTracing(c); },
    onChange: c => { if (extra) extra.hidden = c !== char; }, // the extra stats belong to the first kana
  });
  if (getState().settings.autoSpeak) setTimeout(() => speak(char), 200);
  return m;
}

// ======================================================================
// Lesson intro snippet
// ======================================================================
export function introHTML(char) {
  const g = guideFor(char);
  const e = g.entry;
  if (!e) return '';
  const ex = (e.examples || []).slice(0, 2);
  return `
    <div class="kg-intro">
      ${e.mnemonic ? `<div class="kg-intro-mem">
        ${e.scene ? `<span class="kg-intro-scene" aria-hidden="true">${esc(e.scene)}</span>` : ''}
        <p>${jaWrap(e.mnemonic)}</p>
      </div>` : ''}
      ${ex.length ? `<div class="kg-intro-ex">${ex.map(w => `
        <button type="button" class="kg-intro-word" data-say="${esc(w.w)}" aria-label="Play ${esc(w.w)}: ${esc(w.en)}">
          <span class="kg-intro-emoji" aria-hidden="true">${esc(w.emoji || '📝')}</span>
          <span class="kg-intro-w" lang="ja">${highlightKana(w.w, g.char)}</span>
          <small>${esc(w.romaji)} · ${esc(w.en)}</small>
        </button>`).join('')}</div>` : ''}
    </div>`;
}

// Speaker handlers for introHTML (or any [data-say] buttons) inside rootEl. Returns an unsubscribe function.
export function wireIntro(rootEl) {
  if (!rootEl) return () => {};
  const h = e => {
    const b = e.target.closest('.kg-intro [data-say], .kg-say[data-say]');
    if (!b || !rootEl.contains(b)) return;
    e.stopPropagation();
    speak(b.dataset.say);
  };
  rootEl.addEventListener('click', h);
  return () => rootEl.removeEventListener('click', h);
}

// ======================================================================
// Guide cards: dakuten, combos, katakana
// ======================================================================
const sayBtn = (text, label = text, cls = '') =>
  `<button type="button" class="kg-say ${cls}" data-say="${esc(text)}" lang="ja" aria-label="Play ${esc(text)}">${esc(label)}</button>`;

function kanaRowHTML(cells) {
  return `<div class="kg-krow">${cells.map(c => `
    <button type="button" class="kg-kcell kg-say" data-say="${esc(c.char)}" aria-label="Play ${esc(c.char)} (${esc(c.romaji)})">
      <span lang="ja">${esc(c.char)}</span><small>${esc(c.romaji)}</small></button>`).join('')}</div>`;
}

function proseChips(text) {
  const list = proseExamples(text);
  if (!list.length) return '';
  return `<div class="kg-word-chips">${list.map(x => `
    <button type="button" class="kg-word-chip kg-say" data-say="${esc(x.w)}" aria-label="Play ${esc(x.w)}">
      <span lang="ja">${esc(x.w)}</span><small>${esc(x.romaji)}${x.en ? ` · ${esc(x.en)}` : ''}</small></button>`).join('')}</div>`;
}

function dakutenHTML(script) {
  const G = DAKUTEN_GUIDE;
  const conv = c => (script === 'k' ? H2K[c] || c : c);
  const rules = (G.rules || []).map((r, i) => {
    const pair = DAKUTEN_ROWS[i];
    return `
      <div class="kg-rule">
        <div class="kg-rule-pair">${sayBtn(conv(r.from), conv(r.from), 'kg-rule-kana')}<span class="kg-arrow" aria-hidden="true">→</span>${sayBtn(conv(r.to), conv(r.to), 'kg-rule-kana is-new')}</div>
        <p>${jaWrap(r.text)}</p>
        ${pair ? `<div class="kg-rule-table">${kanaRowHTML(rowCells(script, pair[0]))}${kanaRowHTML(rowCells(script, pair[1]))}</div>` : ''}
      </div>`;
  }).join('');
  const ha = conv('は'), pa = conv('ぱ');
  return `
    <div class="kg-guide-card kg-gc-dakuten">
      <h2 class="modal-title">${jaWrap(G.title)}</h2>
      <p class="kg-gc-intro">${jaWrap(G.intro)}</p>
      <h3 class="kg-gc-h">゛ Dakuten: voiced sounds</h3>
      <div class="kg-rules">${rules}</div>
      ${G.handakuten ? `
        <h3 class="kg-gc-h">゜ Handakuten: h → p</h3>
        <div class="kg-rule">
          <div class="kg-rule-pair">${sayBtn(ha, ha, 'kg-rule-kana')}<span class="kg-arrow" aria-hidden="true">→</span>${sayBtn(pa, pa, 'kg-rule-kana is-new')}</div>
          <p>${jaWrap(G.handakuten.text)}</p>
          <div class="kg-rule-table">${kanaRowHTML(rowCells(script, 'h'))}${kanaRowHTML(rowCells(script, 'p'))}</div>
        </div>` : ''}
      ${(G.mnemonics || []).length ? `
        <h3 class="kg-gc-h">💡 Memory tricks</h3>
        <ul class="kg-tricks">${G.mnemonics.map(m => `<li><b>${esc(m.pair)}</b><span>${jaWrap(m.text)}</span></li>`).join('')}</ul>` : ''}
    </div>`;
}

function comboHTML(script) {
  const G = COMBO_GUIDE;
  const text = String(G.text || '');
  const cut = text.indexOf('A small っ');
  const paras = cut > 0 ? [text.slice(0, cut).trim(), text.slice(cut).trim()] : [text];
  const rows = rowsFor(script, 'combo');
  return `
    <div class="kg-guide-card kg-gc-combo">
      <h2 class="modal-title">${jaWrap(G.title)}</h2>
      <p class="kg-gc-intro">${jaWrap(paras[0])}</p>
      <div class="kg-combo-grid" role="table" aria-label="Combination kana">
        ${rows.map(r => {
          const cells = r.cells.filter(Boolean);
          const base = [...cells[0].char][0];
          return `<div class="kg-combo-row" role="row">
            <span class="kg-combo-base" lang="ja" role="rowheader">${esc(base)}<small>+</small></span>
            ${cells.map(c => `<button type="button" class="kg-kcell kg-say" role="cell" data-say="${esc(c.char)}" aria-label="Play ${esc(c.char)} (${esc(c.romaji)})"><span lang="ja">${esc(c.char)}</span><small>${esc(c.romaji)}</small></button>`).join('')}
          </div>`;
        }).join('')}
      </div>
      ${paras[1] ? `<h3 class="kg-gc-h"><span lang="ja">っ</span> Small tsu: a tiny pause</h3><p>${jaWrap(paras[1])}</p>` : ''}
      ${proseChips(text)}
    </div>`;
}

function katakanaHTML() {
  const G = KATAKANA_GUIDE;
  const list = G.extendedList || [];
  return `
    <div class="kg-guide-card kg-gc-katakana">
      <h2 class="modal-title">${jaWrap(G.title)}</h2>
      <p class="kg-gc-intro">${jaWrap(G.text)}</p>
      ${G.longVowel ? `<h3 class="kg-gc-h"><span lang="ja">ー</span> The long-vowel dash</h3><p>${jaWrap(G.longVowel)}</p>${proseChips(G.longVowel)}` : ''}
      ${G.smallTsu ? `<h3 class="kg-gc-h"><span lang="ja">ッ</span> Small tsu</h3><p>${jaWrap(G.smallTsu)}</p>${proseChips(G.smallTsu)}` : ''}
      ${G.extended ? `<h3 class="kg-gc-h"><span lang="ja">ティ</span> Extra sounds for loanwords</h3><p>${jaWrap(G.extended)}</p>` : ''}
      ${list.length ? `<ul class="kg-ext-list">${list.map(x => `
        <li><button type="button" class="kg-ext kg-say" data-say="${esc(x.w)}" aria-label="Play ${esc(x.w)}: ${esc(x.en)}">
          <span class="kg-ext-kana" lang="ja">${esc(x.kana)}<small>${esc(x.romaji)}</small></span>
          <span class="kg-ex-emoji" aria-hidden="true">${esc(x.emoji || '')}</span>
          <span class="kg-ex-body"><span class="kg-ex-word" lang="ja">${highlightKana(x.w, x.kana)}</span>
            <span class="kg-ex-meta"><span class="kg-ex-romaji">${esc(x.wRomaji)}</span><span class="kg-ex-en">${esc(x.en)}</span></span></span>
          <span class="kg-ex-play" aria-hidden="true">🔊</span>
        </button></li>`).join('')}</ul>` : ''}
    </div>`;
}

// HTML for a guide card. script ('h' | 'k') picks which kana the dakuten / combo tables show.
export function guideCardHTML(kind, script = kind === 'katakana' ? 'k' : 'h') {
  if (kind === 'dakuten') return dakutenHTML(script === 'k' ? 'k' : 'h');
  if (kind === 'combo') return comboHTML(script === 'k' ? 'k' : 'h');
  if (kind === 'katakana') return katakanaHTML();
  return '';
}

export function openGuideCard(kind, script) {
  const html = guideCardHTML(kind, script);
  if (!html) return null;
  const m = modal(`
    <div class="kg-modal">
      <button type="button" class="icon-btn kg-modal-x" data-close aria-label="Close">✕</button>
      ${html}
      <div class="modal-actions"><button type="button" class="btn primary" data-close>Got it</button></div>
    </div>`);
  m.el.classList.add('kg-modal-wide');
  m.el.addEventListener('click', sayHandler);
  return m;
}

// ======================================================================
// Tracing worksheet (full-screen session)
// ======================================================================
const CHECK_TIMEOUT = 7000;
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null);

export function openTracing(char) {
  const g = guideFor(char);
  const c = g.char;
  if (!c) return null;
  const auto = canAutoCheck(c);
  const wide = isCombo(c);
  const prompt = g.romaji || c;
  let run = null, seq = 0, xpGiven = false;

  const session = openSession({ confirmClose: () => !!run && !run.done && (run.step > 0 || run.drew) });
  session.root.classList.add('kg-trace-session');
  session.setXP(0);
  session.setCombo(0);
  preloadStrokes(c).catch(() => {});

  const begin = () => {
    run = { step: 0, drawings: [null, null, null, null], done: false, recorded: false, pass: false, score: null, drew: false, xp: 0 };
    renderStep();
  };

  const sheetHTML = (current, { final = false } = {}) => `
    <span class="kg-sheet ${final ? 'kg-sheet-final' : ''}" role="list" aria-label="Worksheet">${[0, 1, 2, 3].map(i => {
      const d = run.drawings[i];
      const showGuide = i < 3 && (final || current < 3);
      return `<span role="listitem" class="kg-cell ${i === current ? 'is-current' : ''} ${d && d.length ? 'is-done' : ''}" aria-label="Step ${i + 1}${d && d.length ? ', done' : d ? ', skipped' : ''}">
        ${showGuide ? `<span class="kg-cell-guide kg-g${i} ${wide ? 'kg-wide' : ''}" lang="ja" aria-hidden="true">${esc(c)}</span>` : ''}
        ${d && d.length ? userDrawingSVG(d, { numbers: false, label: `Step ${i + 1}: your drawing` }) : ''}
        <b class="kg-cell-n" aria-hidden="true">${i === 3 ? '★' : i + 1}</b>
      </span>`;
    }).join('')}</span>`;

  function renderStep() {
    const my = ++seq;
    const step = run.step;
    const last = step === 3;
    const stale = () => my !== seq || !canvas.isConnected;
    session.setProgress(step / 4);
    session.stage.innerHTML = `
      <div class="q write-q kg-trace">
        <p class="eyebrow">Step ${step + 1} of 4 · ${esc(TRACE_STEPS[step].label)}</p>
        ${sheetHTML(step)}
        <div class="write-prompt"><span class="romaji-big kg-trace-romaji">${esc(prompt)}</span>
          <button type="button" class="icon-btn kg-hear" aria-label="Hear it">🔊</button></div>
        <div class="pad-wrap kg-pad-wrap">
          <div class="pad-guide kg-guide kg-g${step} ${wide ? 'kg-wide' : ''}" lang="ja" aria-hidden="true">${esc(c)}</div>
          <canvas class="pad" role="img" aria-label="Drawing area: ${last ? 'write' : 'trace'} ${esc(prompt)} here"></canvas>
          <div class="stroke-hint-layer" aria-hidden="true"></div>
        </div>
        <p class="kg-step-note muted small">${esc(TRACE_STEPS[step].note)}</p>
        <div class="write-tools">
          <span class="stroke-tools-left">
            <button type="button" class="btn ghost kg-undo" aria-label="Undo last stroke" title="Undo (Z)" disabled>↶</button>
            <button type="button" class="btn ghost kg-clear" title="Clear (Delete)">Clear</button>
          </span>
          ${last ? '' : `<button type="button" class="btn ghost stroke-hint-btn kg-hint" title="Show stroke order (H)">Show strokes</button>`}
        </div>
        <button type="button" class="btn primary big stroke-check kg-next">${last ? 'Show me' : 'Skip →'}</button>
        <div class="stroke-result" hidden></div>
        <div class="write-grade" hidden>
          <p class="muted">Compare your drawing with the model. Be honest 🙂</p>
          <div class="grade-btns">
            <button type="button" class="btn danger big kg-no">✗ Not quite</button>
            <button type="button" class="btn success big kg-yes">✓ Got it</button>
          </div>
        </div>
      </div>`;
    const S = session.stage;
    const wrap = S.querySelector('.kg-pad-wrap'), canvas = S.querySelector('.pad'), guide = S.querySelector('.kg-guide');
    const layer = S.querySelector('.stroke-hint-layer'), undoBtn = S.querySelector('.kg-undo'), nextBtn = S.querySelector('.kg-next');
    const hintBtn = S.querySelector('.kg-hint'), note = S.querySelector('.kg-step-note');
    let phase = 'draw';
    const pad = drawingPad(canvas, wrap, { onChange: n => {
      if (n) run.drew = true;
      undoBtn.disabled = !n || phase !== 'draw';
      if (phase === 'draw') nextBtn.textContent = last ? (n ? 'Check' : 'Show me') : (n ? 'Next →' : 'Skip →');
    } });

    // Stroke-order animation over the pad (pointer events pass through, so drawing still works).
    let animP = null, hintFade = 0;
    const getAnim = () => (animP ||= createStrokeAnimator(layer, c, { showNumbers: true }).catch(() => null));
    const showHint = async () => {
      if (!hintBtn || phase !== 'draw' || hintBtn.disabled) return;
      hintBtn.disabled = true;
      const a = await getAnim();
      if (stale() || phase !== 'draw') return;
      if (!a) { hintBtn.title = 'Stroke order unavailable offline'; note.textContent = 'Stroke order isn’t available right now (offline?). Just follow the guide.'; return; }
      clearTimeout(hintFade);
      layer.classList.add('on');
      hintBtn.textContent = 'Replay strokes';
      const t0 = Date.now();
      await a.play();
      if (stale()) return;
      hintBtn.disabled = false;
      const hold = Date.now() - t0 < 300 ? 4500 : 1600;
      hintFade = setTimeout(() => { if (phase === 'draw' && !stale()) layer.classList.remove('on'); }, hold);
    };
    hintBtn?.addEventListener('click', showHint);
    S.querySelector('.kg-hear').addEventListener('click', () => speak(c));
    S.querySelector('.kg-clear').addEventListener('click', () => phase === 'draw' && pad.clear());
    undoBtn.addEventListener('click', () => phase === 'draw' && pad.undo());

    const closeTools = () => {
      S.querySelector('.write-tools').hidden = true;
      nextBtn.hidden = true;
      note.hidden = true;
      pad.lock();
    };

    // Steps 1–3: keep the drawing and move on.
    const advance = () => {
      if (phase !== 'draw') return;
      phase = 'done';
      run.drawings[step] = pad.getStrokes();
      run.step++;
      renderStep();
    };

    // Step 4: record the result once (XP only for a pass, once per tracing session).
    const record = pass => {
      if (run.recorded) return;
      run.recorded = true;
      run.pass = pass;
      if (g.kana) recordAnswer(g.kana.id, pass);
      const st = getState().stats;
      st.writingDone = (st.writingDone || 0) + 1;
      save();
      if (pass) {
        sfx.correct(); buzz(10);
        if (!xpGiven) { xpGiven = true; run.xp = 2; addXP(2, 'trace'); session.setXP(2); }
      } else { sfx.wrong(); buzz([30, 40, 30]); }
      activity('answer', { kind: 'kana', correct: pass, mode: 'write' });
      checkAchievements();
    };

    const continueBar = (onGo, extraKeys = null) => {
      const bar = document.createElement('div');
      bar.className = 'p-continue';
      bar.innerHTML = `<button type="button" class="btn primary big">Continue</button>`;
      S.appendChild(bar);
      const btn = bar.querySelector('button');
      let gone = false;
      const goOn = () => { if (gone || stale()) return; gone = true; session.setKeys(null); onGo(); };
      btn.addEventListener('click', goOn);
      session.setKeys(null);
      setTimeout(() => {
        if (gone || stale()) return;
        session.setKeys(e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goOn(); }
          else extraKeys?.(e);
        });
        btn.focus({ preventScroll: true });
      }, 200);
    };

    // Nothing drawn on step 4 → show how it is written.
    const giveUp = async () => {
      phase = 'result';
      closeTools();
      record(false);
      note.hidden = false;
      note.textContent = 'No problem: here’s how it’s written. Try the worksheet again!';
      continueBar(finish); // right away: loading stroke data offline can take a while
      const a = await getAnim();
      if (stale()) return;
      // KanjiVG strokes and the font glyph don't line up exactly: show one model, not both.
      if (a) { clearTimeout(hintFade); layer.classList.add('on'); a.play(); }
      else guide.classList.add('kg-reveal');
    };

    // Fallback for combos / offline: honest self-grade next to the model.
    const selfGrade = async strokes => {
      phase = 'grade';
      closeTools();
      wrap.hidden = true;
      const box = S.querySelector('.stroke-result');
      box.hidden = false;
      box.innerHTML = compareHTML(strokes, []);
      S.querySelector('.write-grade').hidden = false;
      speak(c);
      const grade = ok => {
        if (phase !== 'grade' || stale()) return;
        phase = 'done';
        record(ok);
        finish();
      };
      S.querySelector('.kg-yes').addEventListener('click', () => grade(true));
      S.querySelector('.kg-no').addEventListener('click', () => grade(false));
      session.setKeys(e => {
        if (e.key === '1' || e.key === 'ArrowLeft') grade(false);
        if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') grade(true);
      });
      mountModel(box, null);
    };

    const compareHTML = (strokes, perStroke) => `
      <div class="stroke-compare">
        <figure class="stroke-pane">
          <div class="stroke-pane-box stroke-mine">${userDrawingSVG(strokes, { perStroke, label: 'Your drawing' })}</div>
          <figcaption>Yours</figcaption>
        </figure>
        <figure class="stroke-pane">
          <div class="stroke-pane-box stroke-model"></div>
          <figcaption><span lang="ja">${esc(c)}</span>&nbsp;stroke order
            <button type="button" class="icon-btn stroke-replay" aria-label="Replay stroke order" title="Replay (R)" hidden>↻</button></figcaption>
        </figure>
      </div>`;

    // Animated model in the right-hand pane (falls back to the font glyph).
    const mountModel = async (box, res) => {
      const model = box.querySelector('.stroke-model');
      const replayBtn = box.querySelector('.stroke-replay');
      const a = await createStrokeAnimator(model, c, { showNumbers: true }).catch(() => null);
      if (stale()) { a?.destroy(); return null; }
      if (!a) { model.innerHTML = `<span class="stroke-pane-fallback ${wide ? 'kg-wide' : ''}" lang="ja">${esc(c)}</span>`; return null; }
      res?.perStroke?.forEach(p => { if (!p.ok) a.mark(p.index, 'bad'); });
      replayBtn.hidden = false;
      replayBtn.addEventListener('click', () => a.play());
      a.play();
      return a;
    };

    const showResult = (res, strokes) => {
      phase = 'result';
      closeTools();
      clearTimeout(hintFade);
      layer.classList.remove('on');
      wrap.hidden = true;
      run.score = res.score;
      const canOverride = !res.pass && (res.reason === 'count' || res.reason === 'shape');
      const title = res.pass ? 'Correct!'
        : ({ count: 'Stroke count is off', order: 'Check the stroke order', direction: 'Check the stroke direction' })[res.reason] || 'Not quite';
      const box = S.querySelector('.stroke-result');
      box.hidden = false;
      box.innerHTML = `
        ${compareHTML(strokes, res.perStroke || [])}
        <div class="stroke-verdict ${res.pass ? 'is-pass' : 'is-fail'}" role="status">
          <div class="stroke-score" aria-label="Score ${esc(res.score)} out of 100"><b>${esc(res.score)}</b><small>/100</small></div>
          <div class="stroke-verdict-body"><b>${esc(title)}</b><p>${esc(res.feedback || '')}</p></div>
        </div>
        ${canOverride ? `<button type="button" class="btn ghost small stroke-override" title="O">I think I got it right</button>` : ''}
        ${STROKE_CREDIT}`;
      if (!canOverride) record(!!res.pass);
      let model = null;
      const override = () => { if (run.recorded || stale()) return; record(true); session.setKeys(null); finish(); };
      box.querySelector('.stroke-override')?.addEventListener('click', override);
      continueBar(() => { record(false); finish(); }, e => {
        if ((e.key === 'o' || e.key === 'O') && canOverride) override();
        if (e.key === 'r' || e.key === 'R') model?.play();
      });
      mountModel(box, res).then(a => { model = a; });
    };

    const check = async () => {
      if (phase !== 'draw') return;
      const strokes = pad.getStrokes();
      if (!strokes.length) return giveUp();
      phase = 'checking';
      run.drawings[3] = strokes;
      pad.lock();
      undoBtn.disabled = true;
      nextBtn.disabled = true;
      nextBtn.textContent = 'Checking…';
      const res = auto ? await withTimeout(scoreDrawing(c, strokes), CHECK_TIMEOUT) : null;
      if (stale()) return;
      nextBtn.disabled = false;
      if (!res || res.reason === 'empty') return selfGrade(strokes);
      showResult(res, strokes);
    };

    nextBtn.addEventListener('click', () => (last ? check() : advance()));
    session.setKeys(e => {
      if (phase !== 'draw') return;
      const k = e.key;
      if (k === 'Enter') { e.preventDefault(); last ? check() : advance(); }
      else if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); pad.clear(); }
      else if (k === 'z' || k === 'Z') { e.preventDefault(); pad.undo(); }
      else if ((k === 'h' || k === 'H') && !last) showHint();
    });
  }

  function finish() {
    run.done = true;
    seq++;
    session.setProgress(1);
    const pass = run.pass;
    session.showResults({
      title: pass ? ['よくできました', 'Nicely done!'] : ['おつかれ！', 'Good practice!'],
      stats: [
        { value: run.score == null ? (pass ? '✓' : '–') : `${run.score}`, label: run.score == null ? 'self-check' : 'score' },
        { value: `+${run.xp}`, label: 'XP' },
      ],
      note: `${sheetHTML(-1, { final: true })}<span class="kg-final-text">${pass
        ? `You wrote <span lang="ja">${esc(c)}</span> from memory!`
        : `Keep going: trace it a few more times and <span lang="ja">${esc(c)}</span> will stick.`}</span>`,
      actions: [
        { label: 'Again', cls: 'secondary', onClick: begin },
        { label: 'Done', cls: 'primary', onClick: () => session.close() },
      ],
      celebrate: pass && run.score != null && run.score >= 90,
    });
  }

  begin();
  return session;
}

// Canvas drawing pad (same behaviour as kana Write mode): strokes normalised to 0..1 of the square pad.
function drawingPad(canvas, wrap, { onChange = null } = {}) {
  const ctx = canvas.getContext('2d');
  canvas.style.padding = '0';
  let locked = false, pointer = null, w = 1, h = 1;
  const strokes = [];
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
    if (!r.width || !r.height) return;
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
      if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.003) continue;
      s.push(p);
      line(last, p);
    }
  });
  const end = e => { if (e.pointerId === pointer) { pointer = null; changed(); } };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  const ro = new ResizeObserver(resize);
  ro.observe(wrap);
  return {
    clear() { if (locked) return; pointer = null; strokes.length = 0; redraw(); changed(); },
    undo() { if (locked || pointer !== null) return; strokes.pop(); redraw(); changed(); },
    lock() { locked = true; pointer = null; },
    getStrokes: () => strokes.map(s => s.map(p => ({ x: p.x, y: p.y }))),
    get count() { return strokes.length; },
  };
}
