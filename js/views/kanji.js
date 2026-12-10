// Kanji (JLPT N5): overview with mastery grid, detail pages with stroke-order animation,
// group lessons (intro cards → quiz), spaced-repetition review and handwriting practice.
//
// Routes:  #/kanji            overview
//          #/kanji/<kanji>    detail page for one kanji
// State:   state.kanji = { learnedGroups: [groupId], added: { [kanji]: ts }, written: n, lessons: n }
//          `added` = "Add to review": the kanji counts as due while added[k] > its SRS lastSeen
//          (a map instead of a list so it stays sync-friendly — nothing ever has to be removed).
// SRS:     'kj:<kanji>' via recordAnswer / srsFor (one record per kanji, shared by every question type).
import { getState, save } from '../store.js';
import { KANJI, GROUPS } from '../data/kanji.js';
import { srsFor, recordAnswer, addXP, activity, checkAchievements, registerAchievements, MASTERY_LABELS } from '../gamify.js';
import { openSession, continueButton } from '../overlay.js';
import { createStrokeAnimator, scoreDrawing, preloadStrokes, userDrawingSVG, KANJIVG_URL } from '../strokes.js';
import { esc, shuffle, sfx, buzz, speak, modal, toast } from '../ui.js';

const SRS = 'kj:';
const BY_CHAR = Object.fromEntries(KANJI.map(k => [k.char, k]));
const GROUP_BY_ID = Object.fromEntries(GROUPS.map(g => [g.id, g]));
const REVIEW_MAX = 20;          // kanji per review session
const STROKE_CHECK_TIMEOUT = 8000;

// Kanji that are easy to mix up — used as tougher distractors when picking the kanji.
const LOOKALIKES = ['日目白百', '人入八', '右左石', '木本休体', '天大夫', '今会', '午年牛', '土上士', '千十干', '話語読', '間聞門', '母毎', '口田中', '外夕', '見貝', '万方', '先生', '東車', '気汽', '学字', '少小'];
const LOOK = {};
for (const g of LOOKALIKES) for (const ch of g) LOOK[ch] = [...(LOOK[ch] || []), ...[...g].filter(x => x !== ch && BY_CHAR[x])];

// =====================================================================
// Pure helpers (exported for unit tests — no DOM / state access)
// =====================================================================

export const srsId = ch => SRS + ch;

// Katakana → hiragana.
export const toHira = s => String(s || '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

// 'た.べる' → 'たべる', '-び' → 'び' (for speech and romaji).
export const plainReading = r => String(r || '').replace(/[.\-]/g, '');

const ROMA = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
};
const MACRON = { a: 'ā', u: 'ū', o: 'ō' };

// Kana → Hepburn romaji with macrons for long vowels (とうきょう → tōkyō, がっこう → gakkō, せんえん → sen'en).
export function romaji(kana) {
  const s = toHira(plainReading(kana));
  const toks = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (n && 'ゃゅょ'.includes(n) && c !== 'い' && ROMA[c]?.endsWith('i')) {
      const r = ROMA[c];
      toks.push((/^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) : r.slice(0, -1) + 'y') + ROMA[n].slice(1));
      i++;
    } else if (c === 'っ' || c === 'ー') toks.push(c);
    else toks.push(ROMA[c] ?? c);
  }
  let out = '';
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], next = toks[k + 1] || '';
    if (t === 'っ') { if (/^[bcdfghjkmpqrstvwyz]/.test(next)) out += next.startsWith('ch') ? 't' : next[0]; continue; }
    if (t === 'ー') { const v = out.slice(-1); if (MACRON[v]) out = out.slice(0, -1) + MACRON[v]; continue; }
    if (t === 'n' && /^[aiueoy]/.test(next)) { out += "n'"; continue; }
    // Long vowels: ou / oo → ō, uu → ū, aa → ā (only when the next kana is the bare vowel).
    const last = t.slice(-1);
    if ((last === 'o' && (next === 'u' || next === 'o')) || (last === 'u' && next === 'u') || (last === 'a' && next === 'a')) {
      out += t.slice(0, -1) + MACRON[last];
      k++;
      continue;
    }
    out += t;
  }
  return out;
}

// Pairs whose English glosses are too close to tell apart in a quiz (front/ahead, before/previous,
// say/talk, go out/outside) — treated like a shared meaning so they never compete as answers.
const NEAR = ['前先', '言話', '出外'];
const NEAR_SET = new Set(NEAR.flatMap(p => [p, [...p].reverse().join('')]));

// Do two kanji share any meaning? (Then neither can be a distractor for the other.)
export function meaningsOverlap(a, b) {
  if (NEAR_SET.has(a.char + b.char)) return true;
  const set = new Set(a.meanings.map(m => m.toLowerCase()));
  return b.meanings.some(m => set.has(m.toLowerCase()));
}

function shuffleWith(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Kanji → pick the meaning. Returns shuffled [{ label, ok }] (answer + n distractors, all distinct).
export function meaningOptions(k, n = 3, rand = Math.random, pool = KANJI) {
  const usable = c => c !== k && !meaningsOverlap(c, k);
  const same = shuffleWith(pool.filter(c => c.group === k.group && usable(c)), rand);
  const other = shuffleWith(pool.filter(c => c.group !== k.group && usable(c)), rand);
  const used = new Set([k.meanings[0].toLowerCase()]);
  const out = [];
  const add = c => {
    const l = c.meanings[0];
    if (out.length < n && !used.has(l.toLowerCase())) { used.add(l.toLowerCase()); out.push({ label: l, ok: false }); }
  };
  same.slice(0, 2).forEach(add);
  other.forEach(add);
  same.forEach(add);
  return shuffleWith([{ label: k.meanings[0], ok: true }, ...out], rand);
}

// Meaning → pick the kanji. Returns shuffled [{ k, ok }]. Look-alikes and same-group kanji come first.
export function kanjiOptions(k, n = 3, rand = Math.random, pool = KANJI) {
  const usable = c => c && c !== k && !meaningsOverlap(c, k);
  const out = [];
  const add = c => { if (out.length < n && usable(c) && !out.includes(c)) out.push(c); };
  const inPool = new Set(pool);
  const looks = shuffleWith((LOOK[k.char] || []).map(ch => BY_CHAR[ch]).filter(c => inPool.has(c)), rand);
  if (looks.length && rand() < 0.7) add(looks[0]);
  shuffleWith(pool.filter(c => c.group === k.group), rand).slice(0, 2).forEach(add);
  shuffleWith(pool, rand).forEach(add);
  return shuffleWith([{ k, ok: true }, ...out.map(c => ({ k: c, ok: false }))], rand);
}

// Every example word with its kanji (words shared by two kanji appear twice — harmless).
const ALL_EXAMPLES = KANJI.flatMap(k => k.examples.map(e => ({ ...e, k })));

// Example word → pick its reading. Distractors: readings of other words, preferring similar length,
// the same lesson group (e.g. げつようび vs すいようび) and a shared first kana. All distinct.
export function readingOptions(ex, k, n = 3, rand = Math.random) {
  const len = [...ex.r].length;
  const scored = ALL_EXAMPLES
    .filter(e => e.r !== ex.r && e.w !== ex.w)
    .map(e => ({
      r: e.r,
      s: (Math.abs([...e.r].length - len) <= 1 ? 2 : 0) + (e.k.group === k.group ? 1.5 : 0) + (e.r[0] === ex.r[0] ? 1 : 0) + rand() * 1.5,
    }))
    .sort((a, b) => b.s - a.s);
  const out = [];
  for (const c of scored) { if (out.length >= n) break; if (!out.includes(c.r)) out.push(c.r); }
  return shuffleWith([{ label: ex.r, ok: true }, ...out.map(r => ({ label: r, ok: false }))], rand);
}

// Avoid asking about the same kanji twice in a row (best effort).
export function spreadOut(items) {
  const a = [...items];
  for (let i = 1; i < a.length; i++) {
    if (a[i].k !== a[i - 1].k) continue;
    const j = a.findIndex((x, idx) => idx > i && x.k !== a[i - 1].k && (!a[idx - 1] || a[idx - 1].k !== a[i].k) && (!a[idx + 1] || a[idx + 1].k !== a[i].k));
    if (j > 0) [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Lesson quiz: recognise every new kanji first, then recall / readings / a little review, writing last.
export function buildLessonItems(groupKanji, previous = [], rand = Math.random) {
  const n = groupKanji.length;
  const meaning = shuffleWith(groupKanji, rand).map(k => ({ k, type: 'meaning' }));
  const recall = groupKanji.map(k => ({ k, type: 'recall' }));
  const reading = shuffleWith(groupKanji.filter(k => k.examples.length), rand).slice(0, Math.ceil(n / 3)).map(k => ({ k, type: 'reading' }));
  const review = shuffleWith(previous, rand).slice(0, 2).map(k => ({ k, type: rand() < 0.5 ? 'meaning' : 'recall' }));
  // Writing: two of the simpler kanji of the group.
  const simple = [...groupKanji].sort((a, b) => a.strokes - b.strokes).slice(0, Math.min(4, n));
  const write = shuffleWith(simple, rand).slice(0, Math.min(2, n)).map(k => ({ k, type: 'write' }));
  return spreadOut([...meaning, ...shuffleWith([...recall, ...reading, ...review], rand), ...write]);
}

// One question type for a kanji, based on how well it is known.
export function pickType(k, box, rand = Math.random, { allowWrite = true } = {}) {
  if (box <= 0) return 'meaning';
  const w = [['meaning', 35], ['recall', 30], ['reading', k.examples.length ? 25 : 0], ['write', allowWrite && box >= 2 ? 10 : 0]];
  let r = rand() * w.reduce((a, [, x]) => a + x, 0);
  for (const [t, x] of w) { r -= x; if (r < 0) return t; }
  return 'meaning';
}

// Due kanji: SRS due, or added with "Add to review" since it was last answered. Most overdue first.
export function dueKanji(getSrs, added = {}, now = Date.now(), pool = KANJI) {
  return pool
    .map(k => ({ k, r: getSrs(srsId(k.char)), a: added[k.char] || 0 }))
    .filter(({ r, a }) => (r.seen > 0 && r.due <= now) || a > (r.lastSeen || 0))
    .sort((x, y) => (x.r.seen ? x.r.due : x.a) - (y.r.seen ? y.r.due : y.a))
    .map(x => x.k);
}

// =====================================================================
// State helpers
// =====================================================================

function ks() {
  const s = getState();
  const k = (s.kanji && typeof s.kanji === 'object') ? s.kanji : (s.kanji = {});
  if (!Array.isArray(k.learnedGroups)) k.learnedGroups = [];
  if (!k.added || typeof k.added !== 'object' || Array.isArray(k.added)) k.added = {};
  if (typeof k.written !== 'number') k.written = 0;
  if (typeof k.lessons !== 'number') k.lessons = 0;
  return k;
}
const boxOf = k => srsFor(srsId(k.char)).box;
const groupKanji = id => KANJI.filter(k => k.group === id);
const groupLearned = id => ks().learnedGroups.includes(id);
const isLearned = k => groupLearned(k.group) || boxOf(k) >= 1;
const learnedKanji = () => KANJI.filter(isLearned);
const familiarCount = () => KANJI.filter(k => boxOf(k) >= 3).length;
const nextGroup = () => GROUPS.find(g => !groupLearned(g.id)) || null;
const currentDue = () => dueKanji(srsFor, ks().added);
const isQueued = k => (ks().added[k.char] || 0) > (srsFor(srsId(k.char)).lastSeen || 0);
const groupMastery = id => {
  const list = groupKanji(id);
  return list.length ? Math.round(list.reduce((a, k) => a + boxOf(k), 0) / (list.length * 6) * 100) : 0;
};

// =====================================================================
// Achievements
// =====================================================================

registerAchievements([
  { id: 'kanji-first', icon: '漢', name: 'First kanji', desc: 'Finish your first kanji lesson', test: s => (s.kanji?.lessons || 0) >= 1 || (s.kanji?.learnedGroups?.length || 0) >= 1 },
  { id: 'kanji-20', icon: '字', name: 'Kanji collector', desc: 'Get 20 kanji to “Familiar”', test: () => familiarCount() >= 20 },
  { id: 'kanji-n5', icon: '🗾', name: 'N5 kanji', desc: 'Get every JLPT N5 kanji to “Familiar”', test: () => familiarCount() >= KANJI.length },
  { id: 'kanji-write-25', icon: '✒️', name: 'Brush master', desc: 'Write 25 kanji correctly', test: s => (s.kanji?.written || 0) >= 25 },
]);

// =====================================================================
// Small shared renderers
// =====================================================================

// Kun reading with okurigana de-emphasised: た.べる → た<span>べる</span>.
function kunHTML(r) {
  const suffix = r.startsWith('-');
  const [stem, okuri] = r.replace(/^-/, '').split('.');
  return `${suffix ? '<span class="kanji-okuri">-</span>' : ''}${esc(stem)}${okuri ? `<span class="kanji-okuri">${esc(okuri)}</span>` : ''}`;
}

// Word with the target kanji highlighted.
const wordHTML = (w, ch) => esc(w).split(ch).join(`<b class="kanji-hl">${esc(ch)}</b>`);

// The reading that best answers "how is this kanji said on its own" (used for reveals, TTS and the
// writing prompt): the reading of a one-kanji example word (本 → ほん, 円 → えん), else a fixed choice
// where the first kun reading would mislead (一 is いち, not the bound form ひと; 語 is ご, not かたる),
// else the first kun reading, else the first on reading.
const MAIN_READING = {
  一: 'いち', 二: 'に', 三: 'さん', 四: 'よん', 五: 'ご', 六: 'ろく', 七: 'なな', 八: 'はち', 九: 'きゅう', 十: 'じゅう',
  半: 'はん', 分: 'ふん', 天: 'てん', 大: 'だい', 社: 'しゃ', 語: 'ご', 生: 'せい', 学: 'がく',
};
export function mainReading(k) {
  const solo = k.examples.find(e => e.w === k.char);
  if (solo) return solo.r;
  if (MAIN_READING[k.char]) return MAIN_READING[k.char];
  return k.kun.length ? plainReading(k.kun[0]) : toHira(k.on[0] || '');
}

function readingsHTML(k, { buttons = true } = {}) {
  const item = (label, html, say) => buttons
    ? `<button type="button" class="kanji-reading" data-say="${esc(say)}" aria-label="${esc(label)}: ${esc(say)} — play"><span lang="ja">${html}</span><small>${esc(romaji(say))}</small></button>`
    : `<span class="kanji-reading"><span lang="ja">${html}</span><small>${esc(romaji(say))}</small></span>`;
  const row = (title, sub, list) => `
    <div class="kanji-reading-row">
      <dt>${title} <small>${sub}</small></dt>
      <dd>${list.length ? list.join('') : '<span class="muted small">—</span>'}</dd>
    </div>`;
  return `<dl class="kanji-readings">
    ${row('On', 'Chinese reading', k.on.map(o => item('On reading', esc(o), toHira(o))))}
    ${row('Kun', 'Japanese reading', k.kun.map(r => item('Kun reading', kunHTML(r), plainReading(r))))}
  </dl>`;
}

function exampleHTML(e, ch) {
  return `<button type="button" class="kanji-example" data-say="${esc(e.r)}" aria-label="${esc(e.w)}, ${esc(e.r)}: ${esc(e.m)} — play">
    <span class="kanji-ex-word" lang="ja">${wordHTML(e.w, ch)}</span>
    <span class="kanji-ex-body"><span class="kanji-ex-reading" lang="ja">${esc(e.r)}</span><small>${esc(romaji(e.r))}</small><span class="kanji-ex-meaning">${esc(e.m)}</span></span>
    <span class="kanji-ex-speak" aria-hidden="true">🔊</span>
  </button>`;
}

// Tap-to-hear for every [data-say] inside el.
function bindSpeech(el) {
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-say]');
    if (b && el.contains(b)) speak(b.dataset.say);
  });
}

// Animated stroke order into box (a .kanji-anim-box). The static kanji stays if data is unavailable.
// Returns a promise of the animator (or null). alive() → false stops a late result from attaching.
function mountAnimator(box, k, { autoplay = true, onReady = null, alive = () => box.isConnected } = {}) {
  return createStrokeAnimator(box, k.char, { showNumbers: true }).then(a => {
    if (!alive() || !box.isConnected) { a?.destroy(); return null; }
    box.classList.remove('loading');
    if (!a) { box.classList.add('static'); return null; }
    box.classList.add('animated');
    onReady?.(a);
    if (autoplay) setTimeout(() => { if (alive() && box.isConnected) a.play(); }, 250);
    else a.showAll();
    return a;
  });
}

const animBoxHTML = (k, cls = '') => `
  <div class="stroke-cell-box kanji-anim-box loading ${cls}" role="img" aria-label="${esc(k.char)}: stroke order">
    <span class="kanji-anim-fallback" lang="ja" aria-hidden="true">${esc(k.char)}</span>
  </div>`;

function relTime(ts) {
  const d = ts - Date.now();
  if (d <= 0) return 'now';
  const h = d / 3600_000;
  if (h < 1) return `in ${Math.max(1, Math.round(d / 60_000))} min`;
  if (h < 36) return `in ${Math.round(h)} h`;
  return `in ${Math.round(h / 24)} days`;
}

// =====================================================================
// View
// =====================================================================

export function render(root, params = []) {
  let ch = null;
  try { ch = params[0] ? decodeURIComponent(params[0]) : null; } catch { ch = params[0] || null; }
  if (ch && BY_CHAR[ch]) return renderDetail(root, BY_CHAR[ch]);
  renderOverview(root, ch);
}

// One short line shown on the Study hub card.
export function summary() {
  const learned = learnedKanji().length;
  const due = currentDue().length;
  return `${learned} of ${KANJI.length} learned${due ? ` · ${due} due` : ''}`;
}

// ---------------- overview ----------------
function renderOverview(root, unknown = null) {
  function draw() {
    const learned = learnedKanji().length;
    const familiar = familiarCount();
    const mastered = KANJI.filter(k => boxOf(k) >= 6).length;
    const due = currentDue().length;
    const next = nextGroup();
    const nextIdx = next ? GROUPS.indexOf(next) : -1;
    const nextList = next ? groupKanji(next.id) : [];
    const pct = Math.round(learned / KANJI.length * 100);

    root.innerHTML = `
      ${unknown ? `<p class="empty-note">“<span lang="ja">${esc(unknown)}</span>” isn’t in the N5 kanji list yet.</p>` : ''}
      <section class="card kanji-summary" aria-label="Kanji progress">
        <div class="kanji-sum-head">
          <div class="kanji-sum-text">
            <p class="eyebrow">JLPT N5 kanji</p>
            <p class="kanji-sum-title"><b>${learned}</b> of ${KANJI.length} learned</p>
          </div>
          <span class="kanji-sum-mark" lang="ja" aria-hidden="true">漢字</span>
        </div>
        <div class="bar big" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Kanji learned"><i style="width:${pct}%"></i></div>
        <div class="kanji-sum-stats">
          <span><b>${familiar}</b> familiar</span>
          <span><b>${mastered}</b> mastered</span>
          <span><b>${due}</b> due</span>
        </div>
      </section>

      <div class="cards-row kanji-actions">
        ${next ? `
          <button class="action-card learn" data-act="learn" data-group="${esc(next.id)}">
            <span class="ac-icon" lang="ja">${esc(nextList[0]?.char || '漢')}</span>
            <span class="ac-body"><b>${learned ? 'Learn next' : 'Start here'}: ${esc(next.name)}</b><small lang="ja">${nextList.map(k => esc(k.char)).join(' ')}</small></span>
            <span class="ac-meta">${nextIdx + 1}/${GROUPS.length}</span>
          </button>` : `
          <div class="action-card done"><span class="ac-icon">🎉</span><span class="ac-body"><b>All N5 kanji introduced!</b><small>Keep reviewing to master them.</small></span></div>`}
        <button class="action-card review" data-act="review" ${due ? '' : 'disabled'}>
          <span class="ac-icon">🔁</span>
          <span class="ac-body"><b>Review</b><small>${due ? `${due} kanji due` : learned ? 'Nothing due right now' : 'Learn a group first'}</small></span>
        </button>
      </div>
      <button class="action-card quick kanji-write-card" data-act="write" ${learned ? '' : 'disabled'}>
        <span class="ac-icon" aria-hidden="true">✍️</span>
        <span class="ac-body"><b>Writing practice</b><small>${learned ? 'Draw 5 kanji you know from their meaning' : 'Unlocks after your first lesson'}</small></span>
      </button>

      ${GROUPS.map((g, gi) => {
        const list = groupKanji(g.id);
        const done = groupLearned(g.id);
        return `
        <section class="kanji-group" aria-labelledby="kg-${gi}">
          <div class="kanji-group-head">
            <h2 class="section-title" id="kg-${gi}"><span lang="ja">${esc(g.jp)}</span> ${esc(g.name)}
              <small class="muted">${done ? '✓ learned · ' : ''}${groupMastery(g.id)}% mastered</small></h2>
            <button class="btn small ${done ? 'ghost' : 'secondary'}" data-act="${done ? 'practise' : 'learn'}" data-group="${esc(g.id)}">${done ? 'Practise' : 'Learn'}</button>
          </div>
          <div class="kanji-grid">
            ${list.map(k => {
              const b = boxOf(k);
              return `<a class="kanji-tile m${b}" href="#/kanji/${encodeURIComponent(k.char)}" title="${esc(k.meanings.join(', '))} · ${MASTERY_LABELS[b]}" aria-label="${esc(k.char)}: ${esc(k.meanings[0])}, ${MASTERY_LABELS[b]}">
                <span class="kanji-tile-char" lang="ja">${esc(k.char)}</span><small>${esc(k.meanings[0])}</small></a>`;
            }).join('')}
          </div>
        </section>`;
      }).join('')}

      <div class="legend">${MASTERY_LABELS.map((l, i) => `<span><i class="m${i}"></i>${l}</span>`).join('')}</div>
      <p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a> (CC BY-SA 3.0)</p>`;
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('button[data-act]');
    if (!t || t.disabled) return;
    const act = t.dataset.act;
    if (act === 'learn') startLesson(t.dataset.group);
    else if (act === 'practise') startGroupPractice(t.dataset.group);
    else if (act === 'review') startReview();
    else if (act === 'write') startWritingPractice();
  });

  draw();
}

// ---------------- detail ----------------
function renderDetail(root, k) {
  const idx = KANJI.indexOf(k);
  const prev = KANJI[idx - 1], next = KANJI[idx + 1];
  const group = GROUP_BY_ID[k.group];
  const inGroup = groupKanji(k.group);
  let anim = null, dead = false, drawn = false;

  function draw() {
    const r = srsFor(srsId(k.char));
    const acc = r.seen ? Math.round(r.correct / r.seen * 100) : null;
    const queued = isQueued(k);
    const dueNow = (r.seen > 0 && r.due <= Date.now()) || queued;
    const nextReview = !r.seen ? (queued ? 'queued' : '–') : dueNow ? 'due now' : relTime(r.due);

    root.innerHTML = `
      <nav class="kanji-detail-nav" aria-label="Kanji navigation">
        <a class="btn ghost small" href="#/kanji">← All kanji</a>
        <span class="kanji-detail-pos muted small">${esc(group.name)} · ${inGroup.indexOf(k) + 1}/${inGroup.length}</span>
        <span class="kanji-detail-step">
          ${prev ? `<a class="icon-btn" href="#/kanji/${encodeURIComponent(prev.char)}" aria-label="Previous kanji: ${esc(prev.char)}" title="Previous (←)">‹</a>` : '<span class="icon-btn kanji-step-off" aria-hidden="true">‹</span>'}
          ${next ? `<a class="icon-btn" href="#/kanji/${encodeURIComponent(next.char)}" aria-label="Next kanji: ${esc(next.char)}" title="Next (→)">›</a>` : '<span class="icon-btn kanji-step-off" aria-hidden="true">›</span>'}
        </span>
      </nav>

      <section class="card kanji-hero">
        <div class="kanji-hero-anim">
          ${animBoxHTML(k, 'kanji-anim-lg')}
          <div class="stroke-cell-bar">
            <span class="muted small">${k.strokes} stroke${k.strokes === 1 ? '' : 's'}</span>
            <button class="btn ghost small kanji-replay" hidden aria-label="Replay stroke order">↻ Replay</button>
          </div>
        </div>
        <div class="kanji-hero-info">
          <h2 class="kanji-meanings">${esc(k.meanings.join(', '))}</h2>
          <div class="kanji-pills">
            <span class="kanji-mastery m${r.box}">${MASTERY_LABELS[r.box]}</span>
            <span class="tag">JLPT N5</span>
            <span class="tag">${k.strokes} strokes</span>
          </div>
          ${readingsHTML(k)}
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Example words <small class="muted">tap to hear</small></h2>
        <div class="kanji-examples">${k.examples.map(e => exampleHTML(e, k.char)).join('')}</div>
      </section>

      <section class="card">
        <h2 class="card-title">Your progress</h2>
        <div class="cd-stats kanji-stats">
          <div><b>${MASTERY_LABELS[r.box]}</b><span>mastery</span></div>
          <div><b>${r.seen}</b><span>answers</span></div>
          <div><b>${acc === null ? '–' : acc + '%'}</b><span>accuracy</span></div>
          <div><b>${esc(nextReview)}</b><span>next review</span></div>
        </div>
      </section>

      <div class="kanji-detail-actions">
        <button class="btn primary big" data-act="write">✍️ Practise writing</button>
        <button class="btn secondary big" data-act="add" ${dueNow ? 'disabled' : ''}>${dueNow ? '✓ In your review' : '＋ Add to review'}</button>
      </div>
      <p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a> (CC BY-SA 3.0)</p>`;

    const box = root.querySelector('.kanji-anim-box');
    const replay = root.querySelector('.kanji-replay');
    anim?.destroy();
    anim = null;
    mountAnimator(box, k, {
      autoplay: !drawn,
      alive: () => !dead,
      onReady: a => { anim = a; replay.hidden = false; },
    });
    replay.addEventListener('click', () => anim?.play());
    box.addEventListener('click', () => anim?.play());
    drawn = true;
  }

  bindSpeech(root);
  root.addEventListener('click', e => {
    const t = e.target.closest('button[data-act]');
    if (!t || t.disabled) return;
    if (t.dataset.act === 'write') startWritingPractice(k);
    if (t.dataset.act === 'add') {
      ks().added[k.char] = Date.now();
      save();
      toast(`<span lang="ja">${esc(k.char)}</span> added to your review`, { icon: '🔁' });
      draw();
    }
  });

  // ← / → step through kanji (not while typing, in a modal or in a session).
  const onKey = e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (!document.getElementById('overlay')?.hidden || document.querySelector('.modal-backdrop')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const to = e.key === 'ArrowLeft' ? prev : e.key === 'ArrowRight' ? next : null;
    if (to) { e.preventDefault(); location.hash = `#/kanji/${encodeURIComponent(to.char)}`; }
  };
  document.addEventListener('keydown', onKey);

  draw();
  return () => { dead = true; anim?.destroy(); document.removeEventListener('keydown', onKey); };
}

// Quick info modal (from the results screen).
function quickInfo(k) {
  let anim = null, closed = false;
  const m = modal(`
    <div class="kanji-quick">
      ${animBoxHTML(k)}
      <div class="kanji-meanings">${esc(k.meanings.join(', '))}</div>
      ${readingsHTML(k)}
      <div class="kanji-examples">${k.examples.slice(0, 2).map(e => exampleHTML(e, k.char)).join('')}</div>
      <div class="modal-actions"><button class="btn primary" data-close>Close</button></div>
    </div>`, { onClose: () => { closed = true; anim?.destroy(); } });
  bindSpeech(m.el);
  // Keep keys inside the modal: the session underneath maps Enter to "Done". Escape closes.
  m.el.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); m.close(); }
  });
  m.el.querySelector('[data-close]').focus({ preventScroll: true });
  mountAnimator(m.el.querySelector('.kanji-anim-box'), k, { alive: () => !closed, onReady: a => { anim = a; } });
}

// =====================================================================
// Session starters
// =====================================================================

function startLesson(groupId) {
  const list = groupKanji(groupId);
  if (!list.length) return;
  const previous = learnedKanji().filter(k => k.group !== groupId);
  runSession({
    kind: 'lesson', group: groupId, intro: list,
    items: buildLessonItems(list, previous),
  });
}

function startGroupPractice(groupId) {
  const list = groupKanji(groupId);
  if (!list.length) return;
  // Two different question types per kanji.
  const items = list.flatMap(k => {
    const a = pickType(k, Math.max(1, boxOf(k)));
    let b = pickType(k, Math.max(1, boxOf(k)));
    for (let i = 0; i < 5 && b === a; i++) b = pickType(k, Math.max(1, boxOf(k)));
    return [{ k, type: a }, { k, type: b }];
  });
  runSession({ kind: 'practice', items: spreadOut(shuffle(items)).slice(0, 20) });
}

function startReview() {
  const due = currentDue().slice(0, REVIEW_MAX);
  if (!due.length) { toast('Nothing to review right now — great job!', { icon: '✨' }); return; }
  runSession({ kind: 'review', items: spreadOut(shuffle(due).map(k => ({ k, type: pickType(k, boxOf(k)) }))) });
}

// Writing: one kanji (twice, with two others from its group in between) or 5 of the weakest learned ones.
function startWritingPractice(k = null) {
  let items;
  if (k) {
    const others = shuffle(groupKanji(k.group).filter(x => x !== k && isLearned(x))).slice(0, 2);
    items = [k, ...others, k].map(x => ({ k: x, type: 'write' }));
  } else {
    const pool = learnedKanji();
    if (!pool.length) return;
    const weighted = shuffle(pool).sort((a, b) => boxOf(a) - boxOf(b)).slice(0, Math.min(10, pool.length));
    items = shuffle(weighted).slice(0, 5).map(x => ({ k: x, type: 'write' }));
  }
  runSession({ kind: 'write', items: spreadOut(items) });
}

// =====================================================================
// Session runner (full-screen overlay)
// =====================================================================

function runSession({ kind, items, intro = [], group = null }) {
  let run = null;
  let closed = false;
  const sess = openSession({
    confirmClose: () => !!run && run.asked > 0 && !run.finished,
    onClose: () => { closed = true; },
  });
  const stage = sess.stage;
  const $s = sel => stage.querySelector(sel);
  const alive = q => !closed && run && run.current === q && stage.isConnected;

  // lesson = this run completes the group lesson (false for "Practise mistakes" re-runs).
  function begin(list, introList = [], lesson = false) {
    run = { items: list, queue: list.map(x => ({ ...x })), asked: 0, correct: 0, combo: 0, bestCombo: 0, xp: 0, missed: new Map(), times: [], finished: false, current: null, lesson };
    sess.setXP(0);
    sess.setCombo(0);
    sess.setProgress(0);
    if (introList.length) showIntro(introList, 0);
    else next();
  }

  const progress = () => sess.setProgress(run.asked / Math.max(1, run.asked + run.queue.length));

  // ---------- intro cards ----------
  function showIntro(list, i) {
    const k = list[i];
    run.current = { intro: i };
    const ex = k.examples[0];
    sess.setProgress(0);
    stage.innerHTML = `
      <div class="intro kanji-intro">
        <p class="eyebrow">New kanji ${i + 1} of ${list.length} · ${esc(GROUP_BY_ID[k.group]?.name || '')}</p>
        <div class="kanji-intro-card">
          ${animBoxHTML(k, 'kanji-anim-md')}
          <button class="btn ghost small kanji-replay" hidden aria-label="Replay stroke order">↻ Replay · ${k.strokes} stroke${k.strokes === 1 ? '' : 's'}</button>
          <div class="kanji-intro-meaning">${esc(k.meanings.join(', '))}</div>
          ${readingsHTML(k)}
          ${ex ? `<div class="kanji-examples">${exampleHTML(ex, k.char)}</div>` : ''}
        </div>
        <div class="intro-dots" aria-hidden="true">${list.map((_, j) => `<i class="${j === i ? 'on' : j < i ? 'done' : ''}"></i>`).join('')}</div>
        <div class="kanji-intro-nav">
          ${i > 0 ? '<button class="btn ghost big kanji-intro-back">Back</button>' : ''}
          <button class="btn primary big intro-next">${i + 1 < list.length ? 'Next' : 'Start quiz'}</button>
        </div>
      </div>`;
    const token = run.current;
    let anim = null;
    mountAnimator($s('.kanji-anim-box'), k, {
      alive: () => !closed && run.current === token,
      onReady: a => { anim = a; const b = $s('.kanji-replay'); if (b) b.hidden = false; },
    });
    $s('.kanji-replay').addEventListener('click', () => anim?.play());
    $s('.kanji-anim-box').addEventListener('click', () => anim?.play());
    bindSpeech($s('.kanji-intro-card'));
    const go = d => {
      const j = i + d;
      if (j < 0) return; // already on the first card: keep it (and its animation) as is
      anim?.destroy();
      if (j < list.length) showIntro(list, j); else next();
    };
    $s('.intro-next').addEventListener('click', () => go(1));
    $s('.kanji-intro-back')?.addEventListener('click', () => go(-1));
    $s('.intro-next').focus({ preventScroll: true });
    sess.setKeys(e => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'r' || e.key === 'R') anim?.play();
    });
    if (getState().settings.autoSpeak && ex) setTimeout(() => { if (!closed && run.current === token) speak(ex.r); }, 600);
  }

  // ---------- question flow ----------
  function next() {
    if (closed) return;
    sess.setKeys(null);
    if (!run.queue.length) return finish();
    const q = run.queue.shift();
    q.shownAt = Date.now();
    q.answered = false;
    run.current = q;
    progress();
    ({ meaning: askMeaning, recall: askRecall, reading: askReading, write: askWrite })[q.type](q);
  }

  // Record an answer: SRS, XP, combo, retry queue, activity. xp = base XP for a correct answer.
  function grade(q, ok, { xp = 1, timed = true } = {}) {
    if (q.answered) return;
    q.answered = true;
    const ms = Date.now() - q.shownAt;
    run.asked++;
    recordAnswer(srsId(q.k.char), ok, timed ? ms : 0);
    const st = getState().stats;
    if (ok) {
      run.correct++;
      run.combo++;
      run.bestCombo = Math.max(run.bestCombo, run.combo);
      if (timed) run.times.push(ms);
      const gain = xp + (run.combo >= 10 ? 1 : 0);
      run.xp += gain;
      if (run.combo % 10 === 0) sfx.combo(); else sfx.correct();
      buzz(10);
      addXP(gain, 'answer');
    } else {
      run.combo = 0;
      run.missed.set(q.k.char, q.k);
      // Missed questions come back once, a few questions later.
      if (!q.retry) run.queue.splice(Math.min(run.queue.length, 2 + ((Math.random() * 2) | 0)), 0, { k: q.k, type: q.type, ex: q.ex, retry: true });
      sfx.wrong();
      buzz([30, 40, 30]);
    }
    st.bestCombo = Math.max(st.bestCombo || 0, run.combo);
    save();
    activity('answer', { kind: 'kanji', correct: ok, mode: q.type });
    checkAchievements();
    sess.setXP(run.xp);
    sess.setCombo(run.combo);
    progress();
  }

  // Generic multiple-choice question.
  //   options: [{ html, ok, aria }], cls: extra class for .choices, reveal: HTML shown after answering
  function choiceQuestion(q, { eyebrow, prompt, options, cls = '', reveal = '', onAnswered = null }) {
    stage.innerHTML = `
      <div class="q kanji-q">
        <p class="eyebrow">${eyebrow}</p>
        <div class="q-card kanji-q-card">${prompt}<div class="q-reveal kanji-reveal" aria-live="polite"></div></div>
        <div class="choices ${cls}" role="group" aria-label="Answers">
          ${options.map((o, i) => `
            <button class="choice" data-i="${i}" ${o.aria ? `aria-label="${esc(o.aria)}"` : ''}>
              <span class="key">${i + 1}</span><span class="choice-label">${o.html}</span>
            </button>`).join('')}
        </div>
      </div>`;
    const buttons = [...stage.querySelectorAll('.choice')];
    const choose = i => {
      if (q.answered || !options[i]) return;
      const ok = options[i].ok;
      grade(q, ok);
      buttons.forEach((b, j) => { b.disabled = true; if (options[j].ok) b.classList.add('correct'); });
      if (!ok) buttons[i].classList.add('wrong');
      $s('.q-card').classList.add(ok ? 'is-correct' : 'is-wrong');
      $s('.kanji-reveal').innerHTML = reveal;
      onAnswered?.(ok);
      if (ok) { sess.setKeys(null); setTimeout(() => { if (alive(q)) next(); }, 900); }
      else continueButton(sess, () => { if (alive(q)) next(); });
    };
    buttons.forEach((b, i) => b.addEventListener('click', () => choose(i)));
    sess.setKeys(e => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= buttons.length) { e.preventDefault(); choose(n - 1); }
    });
  }

  const revealKanji = k => `<span lang="ja" class="kanji-reveal-char">${esc(k.char)}</span> ${esc(k.meanings.join(', '))} · <span lang="ja">${esc(mainReading(k))}</span>`;

  // Kanji → meaning
  function askMeaning(q) {
    const k = q.k;
    choiceQuestion(q, {
      eyebrow: 'What does this kanji mean?',
      prompt: `<div class="kana-big kanji-big" lang="ja">${esc(k.char)}</div>`,
      options: meaningOptions(k).map(o => ({ html: esc(o.label), ok: o.ok })),
      cls: 'kanji-choices-text',
      reveal: `${esc(k.meanings.join(', '))} · <span lang="ja">${esc(mainReading(k))}</span>`,
      onAnswered: () => { if (getState().settings.autoSpeak) speak(mainReading(k)); },
    });
  }

  // Meaning → kanji
  function askRecall(q) {
    const k = q.k;
    choiceQuestion(q, {
      eyebrow: 'Which kanji means…',
      prompt: `<div class="kanji-q-meaning">${esc(k.meanings.join(', '))}</div>`,
      options: kanjiOptions(k).map(o => ({ html: `<span lang="ja">${esc(o.k.char)}</span>`, ok: o.ok, aria: o.k.char })),
      cls: 'kana',
      reveal: revealKanji(k),
      onAnswered: () => { if (getState().settings.autoSpeak) speak(mainReading(k)); },
    });
  }

  // Example word → reading
  function askReading(q) {
    const k = q.k;
    const ex = q.ex || (q.ex = k.examples[(Math.random() * k.examples.length) | 0]);
    if (!ex) return askMeaning(q);
    choiceQuestion(q, {
      eyebrow: 'How do you read this word?',
      prompt: `<div class="kanji-word-big" lang="ja">${wordHTML(ex.w, k.char)}</div><div class="kanji-word-meaning muted">${esc(ex.m)}</div>`,
      options: readingOptions(ex, k).map(o => ({ html: `<span lang="ja">${esc(o.label)}</span>`, ok: o.ok, aria: o.label })),
      cls: 'kanji-choices-reading',
      reveal: `<span lang="ja">${esc(ex.r)}</span> · ${esc(romaji(ex.r))}`,
      onAnswered: () => { if (getState().settings.autoSpeak) speak(ex.r); },
    });
  }

  // ---------- writing ----------
  // Draw from the meaning. Checked automatically against KanjiVG stroke data; offline or without
  // data it falls back to an honest self-grade. Hints / trace guide = practice, not "remembered".
  function askWrite(q) {
    const k = q.k;
    stage.innerHTML = `
      <div class="q write-q kanji-write-q">
        <p class="eyebrow">Write the kanji</p>
        <div class="kanji-write-prompt">
          <div class="kanji-q-meaning">${esc(k.meanings.join(', '))}</div>
          <div class="muted small"><span lang="ja">${esc(mainReading(k))}</span> · ${k.strokes} stroke${k.strokes === 1 ? '' : 's'}</div>
        </div>
        <div class="pad-wrap">
          <div class="pad-guide" lang="ja" aria-hidden="true">${esc(k.char)}</div>
          <canvas class="kanji-pad" role="img" aria-label="Drawing area: write the kanji for ${esc(k.meanings[0])}"></canvas>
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
        <button class="btn primary big stroke-check w-check">I don’t know</button>
        <div class="stroke-result" hidden></div>
        <div class="write-grade" hidden>
          <p class="muted">Compare your drawing with the kanji. Be honest 🙂</p>
          <div class="grade-btns">
            <button class="btn danger big w-no">✗ Not quite</button>
            <button class="btn success big w-yes">✓ Got it</button>
          </div>
        </div>
      </div>`;
    const wrap = $s('.pad-wrap'), canvas = $s('.kanji-pad'), guide = $s('.pad-guide'), layer = $s('.stroke-hint-layer');
    const hintBtn = $s('.w-hint'), undoBtn = $s('.w-undo'), checkBtn = $s('.w-check'), note = $s('.stroke-hint-note');
    let phase = 'draw'; // draw → checking → result | grade → done
    const pad = drawingPad(canvas, wrap, {
      onChange: n => {
        undoBtn.disabled = !n || phase !== 'draw';
        if (phase === 'draw') checkBtn.textContent = n ? 'Check' : 'I don’t know'; // empty pad → show the answer
      },
    });
    let hinted = false, traced = false;
    let hintAnimP = null, hintAnim = null, hintFade = 0;
    const stale = () => !alive(q) || !canvas.isConnected;
    const assisted = () => hinted || traced;
    const showNote = text => { note.textContent = text; note.hidden = false; };

    // Warm the stroke data (works offline once the service worker has cached it).
    preloadStrokes(k.char).then(ok => {
      if (ok || stale()) return;
      hintBtn.disabled = true;
      hintBtn.title = 'Stroke order needs an internet connection the first time';
    });

    $s('.w-clear').addEventListener('click', () => phase === 'draw' && pad.clear());
    undoBtn.addEventListener('click', () => phase === 'draw' && pad.undo());
    $s('.w-trace').addEventListener('change', e => {
      guide.classList.toggle('trace', e.target.checked);
      if (e.target.checked) { traced = true; showNote('Tracing is great practice — it just won’t count as remembered.'); }
    });

    const getAnim = () => (hintAnimP ||= createStrokeAnimator(layer, k.char, { showNumbers: true }).then(a => (hintAnim = a)));
    const showHint = async () => {
      if (phase !== 'draw' || hintBtn.disabled) return;
      hinted = true;
      hintBtn.disabled = true;
      showNote('Hint used — this one won’t count as remembered, but keep practising!');
      const anim = await getAnim();
      if (stale()) return;
      if (!anim) {
        showNote('Stroke order isn’t available right now (offline?). Try the trace guide instead.');
        return;
      }
      clearTimeout(hintFade);
      layer.classList.add('on');
      hintBtn.textContent = 'Replay strokes';
      const t0 = Date.now();
      await anim.play();
      if (stale()) return;
      hintBtn.disabled = phase !== 'draw';
      const hold = Date.now() - t0 < 300 ? 4500 : 1600; // reduced motion → keep it up longer
      hintFade = setTimeout(() => { if (phase === 'draw') layer.classList.remove('on'); }, hold);
    };
    hintBtn.addEventListener('click', showHint);

    const closeTools = () => {
      $s('.write-tools').hidden = true;
      checkBtn.hidden = true;
      note.hidden = true;
      pad.lock();
    };

    // Count the attempt (stats, quest event) and grade it.
    const commit = (ok, score = null) => {
      if (q.answered) return;
      const st = getState().stats;
      st.writingDone = (st.writingDone || 0) + 1;
      if (ok) ks().written++;
      activity('kanji-written', { score });
      grade(q, ok, { xp: 2, timed: false });
    };

    // Nothing drawn → "I don't know": show how it's written.
    const giveUp = async () => {
      phase = 'result';
      closeTools();
      grade(q, false, { timed: false });
      showNote('No problem — here’s how it’s written. It will come back soon.');
      // Continue right away — don't make it wait for the stroke data to download.
      continueButton(sess, () => { if (alive(q)) next(); });
      const anim = await getAnim();
      if (stale()) return;
      if (anim) { clearTimeout(hintFade); layer.classList.add('on'); anim.play(); } else guide.classList.add('reveal');
    };

    // Fallback: honest self-grade (offline / no stroke data).
    const selfGrade = async () => {
      phase = 'grade';
      closeTools();
      $s('.write-grade').hidden = false;
      if (getState().settings.autoSpeak) speak(mainReading(k));
      sess.setKeys(e => {
        if (e.key === '1' || e.key === 'ArrowLeft') selfAnswer(false);
        if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') selfAnswer(true);
      });
      const anim = await getAnim();
      if (stale() || phase !== 'grade') return;
      if (anim) { clearTimeout(hintFade); layer.classList.add('on'); anim.play(); } else guide.classList.add('reveal');
    };
    const selfAnswer = ok => {
      if (phase !== 'grade' || q.answered) return;
      phase = 'done';
      commit(ok && !assisted());
      next();
    };
    $s('.w-yes').addEventListener('click', () => selfAnswer(true));
    $s('.w-no').addEventListener('click', () => selfAnswer(false));

    const check = async () => {
      if (phase !== 'draw' || q.answered) return;
      const strokes = pad.getStrokes();
      if (!strokes.length) return giveUp();
      phase = 'checking';
      pad.lock();
      undoBtn.disabled = true;
      checkBtn.disabled = true;
      checkBtn.textContent = 'Checking…';
      const res = await Promise.race([scoreDrawing(k.char, strokes), new Promise(r => setTimeout(() => r(null), STROKE_CHECK_TIMEOUT))]).catch(() => null);
      if (stale()) return;
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check';
      if (!res || res.reason === 'empty') return selfGrade();
      showResult(res, strokes);
    };
    checkBtn.addEventListener('click', check);

    // Auto-check result: your drawing next to the animated model, score and feedback.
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
      const box = $s('.stroke-result');
      box.hidden = false;
      box.innerHTML = `
        <div class="stroke-compare">
          <figure class="stroke-pane">
            <div class="stroke-pane-box">${userDrawingSVG(strokes, { perStroke: res.perStroke, label: 'Your drawing' })}</div>
            <figcaption>Yours</figcaption>
          </figure>
          <figure class="stroke-pane">
            <div class="stroke-pane-box kanji-model"></div>
            <figcaption><span lang="ja">${esc(k.char)}</span>&nbsp;stroke order
              <button class="icon-btn stroke-replay" aria-label="Replay stroke order" hidden>↻</button></figcaption>
          </figure>
        </div>
        <div class="stroke-verdict ${res.pass ? (help ? 'is-assisted' : 'is-pass') : 'is-fail'}" role="status">
          <div class="stroke-score" aria-label="Score ${res.score} out of 100"><b>${res.score}</b><small>/100</small></div>
          <div class="stroke-verdict-body">
            <b>${esc(title)}</b>
            <p>${esc(res.feedback)}</p>
            ${res.pass && help ? '<p class="muted small">You used a hint, so it won’t count as remembered this time.</p>' : ''}
          </div>
        </div>
        ${canOverride ? '<button class="btn ghost small stroke-override">I think I got it right</button>' : ''}
        <p class="kanji-write-answer"><span lang="ja">${esc(k.char)}</span> ${esc(k.meanings.join(', '))} · <span lang="ja">${esc(mainReading(k))}</span></p>
        <p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a></p>`;

      // When the override is offered, wait for the learner's choice (Continue = wrong).
      if (!canOverride) commit(counts, res.score);
      box.querySelector('.stroke-override')?.addEventListener('click', () => {
        if (q.answered) return;
        commit(true, res.score); // some handwriting legitimately differs from the reference
        if (alive(q)) next();
      });
      continueButton(sess, () => { commit(false, res.score); if (alive(q)) next(); });

      const model = box.querySelector('.kanji-model');
      const anim = await createStrokeAnimator(model, k.char, { showNumbers: true });
      if (stale() && q.answered && run.current !== q) { anim?.destroy(); return; }
      if (!model.isConnected) { anim?.destroy(); return; }
      if (!anim) { model.innerHTML = `<span class="stroke-pane-fallback" lang="ja">${esc(k.char)}</span>`; return; }
      res.perStroke.forEach(p => { if (!p.ok) anim.mark(p.index, 'bad'); });
      const replay = box.querySelector('.stroke-replay');
      replay.hidden = false;
      replay.addEventListener('click', () => anim.play());
      anim.play();
    };

    sess.setKeys(e => {
      if (phase !== 'draw') return;
      const key = e.key;
      if (key === 'Enter') { e.preventDefault(); check(); }
      else if (key === 'Backspace' || key === 'Delete') { e.preventDefault(); pad.clear(); }
      else if (key === 'z' || key === 'Z') { e.preventDefault(); pad.undo(); }
      else if (key === 'h' || key === 'H') showHint();
    });
  }

  // ---------- results ----------
  function finish() {
    run.finished = true;
    run.current = null;
    const st = getState().stats;
    const perfect = run.asked > 0 && run.correct === run.asked;
    const lessonDone = run.lesson && kind === 'lesson' && group;
    if (run.asked > 0) {
      st.sessions = (st.sessions || 0) + 1;
      if (perfect) st.perfectSessions = (st.perfectSessions || 0) + 1;
    }
    let newlyLearned = false;
    if (lessonDone) {
      const k = ks();
      if (!k.learnedGroups.includes(group)) { k.learnedGroups.push(group); newlyLearned = true; }
      k.lessons++;
      st.lessonsDone = (st.lessonsDone || 0) + 1;
    }
    save();
    activity('session', { kind: 'kanji', questions: run.asked, correct: run.correct, perfect });
    if (lessonDone) activity('lesson', { kind: 'kanji' });
    if (run.asked > 0) {
      const bonus = 5 + (perfect ? 5 : 0);
      run.xp += bonus;
      addXP(bonus, 'session');
    }
    const avgMs = run.times.length ? Math.round(run.times.reduce((a, b) => a + b, 0) / run.times.length) : 0;
    checkAchievements({ sessionDone: true, questions: run.asked, avgMs, timed: run.times.length });
    sess.setXP(run.xp);
    sess.setProgress(1);
    sess.setCombo(0);

    const acc = run.asked ? Math.round(run.correct / run.asked * 100) : 0;
    const title = perfect ? ['完璧！', 'Perfect!'] : acc >= 85 ? ['すごい！', 'Great job!'] : acc >= 60 ? ['いいね！', 'Nice work!'] : ['がんばって！', 'Keep going!'];
    const missed = [...run.missed.values()];
    const g = group && GROUP_BY_ID[group];
    const notes = [];
    if (lessonDone && g) notes.push(`${newlyLearned ? '🎓 New kanji learned' : '🎓 Lesson repeated'}: <span lang="ja">${esc(g.jp)}</span> · ${esc(g.name)}`);
    if (perfect) notes.push('✨ Perfect session bonus +5 XP');
    const nextG = lessonDone ? nextGroup() : null;
    const actions = [];
    if (missed.length) {
      actions.push({
        label: 'Practise mistakes', cls: 'secondary',
        onClick: () => begin(spreadOut(shuffle(missed.flatMap(k => [{ k, type: 'meaning' }, { k, type: 'recall' }])))),
      });
    }
    if (nextG) actions.push({ label: `Next lesson: ${nextG.name}`, cls: 'ghost', onClick: () => startLesson(nextG.id) });
    actions.push({ label: 'Done', cls: 'primary', onClick: () => sess.close() });
    sess.showResults({
      title,
      stats: [
        { value: `${acc}%`, label: 'accuracy' },
        { value: `+${run.xp}`, label: 'XP' },
        { value: String(run.bestCombo), label: 'best combo' },
        { value: String(learnedKanji().length), label: 'kanji learned' },
      ],
      note: notes.join('<br>'),
      review: missed.map(k => ({ big: k.char, small: k.meanings[0], onClick: () => quickInfo(k) })),
      actions,
      celebrate: perfect || newlyLearned,
    });
  }

  begin(items, intro, kind === 'lesson');
}

// =====================================================================
// Drawing pad: strokes normalised to 0..1 of the (square) pad; one pointer at a time.
// =====================================================================

function drawingPad(canvas, wrap, { onChange = null } = {}) {
  const ctx = canvas.getContext('2d');
  let locked = false, pointer = null, w = 1, h = 1;
  const strokes = [];
  const changed = () => onChange?.(strokes.length);
  const style = () => {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    ctx.lineWidth = Math.max(5, w / 34); // a bit thinner than kana: kanji have more strokes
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
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = pos(e);
    strokes.push([p]);
    style(); line(p, p);
    changed();
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer) return;
    const s = strokes[strokes.length - 1];
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) {
      const p = pos(ev), last = s[s.length - 1];
      if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.003) continue;
      s.push(p);
      style(); line(last, p);
    }
  });
  const end = e => { if (e.pointerId === pointer) { pointer = null; changed(); } };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
  const ro = new ResizeObserver(resize);
  ro.observe(wrap);
  return {
    clear() { if (locked) return; strokes.length = 0; redraw(); changed(); },
    undo() { if (locked || pointer !== null) return; strokes.pop(); redraw(); changed(); },
    lock() { locked = true; pointer = null; },
    getStrokes: () => strokes.map(s => s.map(p => ({ x: p.x, y: p.y }))),
  };
}
