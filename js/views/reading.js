// Reading practice: short sentences that only use the kana the learner already knows.
// List of levels (locked sentences blurred, with a hint about what to learn next), a browse
// modal, and full-screen reading sessions: read → (furigana / romaji / audio / glossary) → pick the meaning.
//
// State: state.reading = { read: { [sentenceId]: timestamp }, correct: n }
// SRS:   each sentence also gets a spaced-repetition record 'rd:<id>' (via recordAnswer) so
//        sentences you missed come back in later sessions.
import { getState, save } from '../store.js';
import { SENTENCES, COMMON_WORDS, LEVELS } from '../data/reading.js';
import { CHAR_BY_ID, LEARN_PATH, rowsFor } from '../data/kana.js';
import { srsFor, recordAnswer, addXP, activity, checkAchievements, registerAchievements } from '../gamify.js';
import { learnedRows } from '../lessons.js';
import { openSession, continueButton } from '../overlay.js';
import { esc, shuffle, toast, modal, sfx, buzz, speak, canSpeak } from '../ui.js';

const SESSION_LEN = 10;       // main "Start reading session" button
const LEVEL_SESSION_LEN = 15; // "Read this level"
const SRS_PREFIX = 'rd:';
const BY_ID = Object.fromEntries(SENTENCES.map(s => [s.id, s]));

// =====================================================================
// Pure helpers (exported for unit tests — no DOM / state access)
// =====================================================================

// Punctuation and spacing that never needs to be "known".
const PUNCT_CHARS = '、。，．？！?!,.・「」『』（）()〜～…　 ';
export const isPunct = text => [...text].every(ch => PUNCT_CHARS.includes(ch));

// Small kana are read with the base row they come from.
const SMALL = {
  'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'ゎ': 'わ',
  'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ', 'ヮ': 'ワ', 'ヵ': 'カ', 'ヶ': 'ケ',
};
const isHira = ch => ch >= 'ぁ' && ch <= 'ゖ';
const isKata = ch => ch >= 'ァ' && ch <= 'ヺ';
const KANJI_RE = /[\p{Script=Han}々〆]/u;
export const hasKanji = text => KANJI_RE.test(text);

// Katakana → hiragana (ー and everything else unchanged).
export function toHira(str) {
  return [...str].map(ch => (ch >= 'ァ' && ch <= 'ヶ' ? String.fromCharCode(ch.charCodeAt(0) - 0x60) : ch)).join('');
}

// All the kana a learner has to read: kana parts as written + readings of kanji parts.
export function sentenceKana(s) {
  return s.parts.map(([text, reading]) => reading || text).join('');
}

// Character ids ('h:あ' / 'k:ア') that must be known to read the sentence. Small kana map to their base kana.
export function requiredKana(s) {
  const ids = new Set();
  for (const ch of sentenceKana(s)) {
    if (ch === 'ー' || PUNCT_CHARS.includes(ch)) continue;
    const base = SMALL[ch] || ch;
    if (isHira(base)) ids.add('h:' + base);
    else if (isKata(base)) ids.add('k:' + base);
  }
  return [...ids];
}

// Row key 'h:y' for a char id ('h:や'), or null if unknown.
export function rowKeyOf(id) {
  const c = CHAR_BY_ID[id];
  return c ? `${c.script}:${c.row}` : null;
}

// Build a "does the learner know this kana?" checker.
//   rowsByScript: { h: ['a','k',…], k: [...] }  (lessons.learnedRows)
//   boxOf(id) → SRS box of 'h:あ' (srsFor(id).box)
export function makeKnown(rowsByScript, boxOf) {
  const rows = { h: new Set(rowsByScript.h || []), k: new Set(rowsByScript.k || []) };
  const cache = new Map();
  return id => {
    if (cache.has(id)) return cache.get(id);
    const c = CHAR_BY_ID[id];
    const ok = !!c && (rows[c.script].has(c.row) || (boxOf(id) || 0) >= 1);
    cache.set(id, ok);
    return ok;
  };
}

export const missingKana = (s, known) => requiredKana(s).filter(id => !known(id));
export const isUnlocked = (s, known) => missingKana(s, known).length === 0;
export const missingRows = (s, known) => [...new Set(missingKana(s, known).map(rowKeyOf).filter(Boolean))];

// Position of a row in the learning path (hiragana first, then katakana).
export function rowOrder(key) {
  const [script, row] = key.split(':');
  const i = LEARN_PATH.indexOf(row);
  return (script === 'h' ? 0 : 100) + (i < 0 ? 99 : i);
}
const byOrder = (a, b) => rowOrder(a) - rowOrder(b);

// Given the missing-row lists of locked sentences, suggest the smallest set of rows to learn next.
// → { rows: ['h:y'], count: 4 } (count = sentences that would unlock) or null.
export function unlockHint(missingLists) {
  const lists = missingLists.filter(m => m && m.length);
  if (!lists.length) return null;
  const candidates = new Map();
  for (const m of lists) {
    const rows = [...new Set(m)].sort(byOrder);
    candidates.set(rows.join('|'), rows);
  }
  let best = null;
  for (const rows of candidates.values()) {
    const set = new Set(rows);
    const count = lists.filter(m => m.every(r => set.has(r))).length;
    const last = rowOrder(rows[rows.length - 1]);
    const better = !best
      || rows.length < best.rows.length
      || (rows.length === best.rows.length && (count > best.count || (count === best.count && last < best.last)));
    if (better) best = { rows, count, last };
  }
  return { rows: best.rows, count: best.count };
}

// ---------- kana → Hepburn romaji ----------
const ROMA = {
  'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
  'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
  'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
  'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
  'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
  'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
  'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
  'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
  'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
  'わ': 'wa', 'ゐ': 'i', 'ゑ': 'e', 'を': 'o',
  'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
  'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
  'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
  'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
  'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
  'ゔ': 'vu',
  'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o', 'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo', 'ゎ': 'wa',
};
// Extended (mostly katakana) combinations with small vowels.
const EXT = {
  'てぃ': 'ti', 'でぃ': 'di', 'とぅ': 'tu', 'どぅ': 'du', 'てゅ': 'tyu', 'でゅ': 'dyu',
  'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo', 'ふゅ': 'fyu',
  'うぃ': 'wi', 'うぇ': 'we', 'うぉ': 'wo', 'いぇ': 'ye',
  'しぇ': 'she', 'ちぇ': 'che', 'じぇ': 'je',
  'つぁ': 'tsa', 'つぃ': 'tsi', 'つぇ': 'tse', 'つぉ': 'tso',
  'ゔぁ': 'va', 'ゔぃ': 'vi', 'ゔぇ': 've', 'ゔぉ': 'vo',
  'くぁ': 'kwa', 'ぐぁ': 'gwa',
};
const PUNCT_ROMA = { '、': ', ', '，': ', ', '。': '. ', '．': '. ', '？': '? ', '?': '? ', '！': '! ', '!': '! ', '・': ' ', '　': ' ', '「': '"', '」': '"', '…': '… ' };

// Convert kana (hiragana or katakana) to Hepburn romaji.
// Small っ doubles the next consonant (っち → tchi), ー repeats the previous vowel (コーヒー → koohii),
// ん before a vowel or y gets an apostrophe (きんえん → kin'en).
export function kanaToRomaji(input) {
  const s = toHira(input);
  const toks = [];
  for (let i = 0; i < s.length;) {
    const two = s.slice(i, i + 2);
    const c = s[i], n = s[i + 1];
    if (EXT[two]) { toks.push(EXT[two]); i += 2; continue; }
    // Yōon: consonant + i kana followed by small ゃゅょ
    if (n && 'ゃゅょ'.includes(n) && ROMA[c] && ROMA[c].length > 1 && ROMA[c].endsWith('i')) {
      const r = ROMA[c];
      const stem = (r === 'shi' || r === 'chi' || r === 'ji') ? r.slice(0, -1) : r.slice(0, -1) + 'y';
      toks.push(stem + ROMA[n].slice(1)); i += 2; continue;
    }
    if (c === 'っ' || c === 'ー' || c === 'ん') toks.push(c);
    else if (ROMA[c]) toks.push(ROMA[c]);
    else toks.push(PUNCT_ROMA[c] ?? c);
    i++;
  }
  let out = '';
  toks.forEach((t, k) => {
    const next = toks[k + 1] || '';
    if (t === 'っ') {
      if (/^[bcdfghjklmpqrstvwxyz]/.test(next)) out += next.startsWith('ch') ? 't' : next[0];
      return;
    }
    if (t === 'ー') {
      const last = out.slice(-1);
      if ('aeiou'.includes(last) && last) out += last;
      return;
    }
    if (t === 'ん') { out += /^[aeiouy]/.test(next) ? "n'" : 'n'; return; }
    out += t;
  });
  return out;
}

// Whole words with an irregular reading of は.
const ROMAJI_EXCEPTIONS = { 'こんにちは': 'konnichiwa', 'こんばんは': 'konbanwa' };
// Particles read differently from how they are written (only when they stand alone as a part).
const PARTICLE_ROMAJI = { 'は': 'wa', 'へ': 'e', 'を': 'o' };
const PARTICLE_SPEECH = { 'は': 'わ', 'へ': 'え' }; // を is always read "o" — leave it as written

export function partRomaji(part) {
  const [text, reading] = part;
  const kana = reading || text;
  if (ROMAJI_EXCEPTIONS[kana]) return ROMAJI_EXCEPTIONS[kana];
  if (!reading && PARTICLE_ROMAJI[text]) return PARTICLE_ROMAJI[text];
  return kanaToRomaji(kana);
}

// Romaji for a whole sentence: words separated by spaces, punctuation attached, name suffixes hyphenated.
export function sentenceRomaji(parts) {
  let out = '';
  for (const p of parts) {
    const t = p[0];
    if (isPunct(t)) { out = out.trimEnd() + [...t].map(ch => PUNCT_ROMA[ch] ?? '').join(''); continue; }
    if (t === 'さん' && !p[1] && out) { out = out.trimEnd() + '-san '; continue; }
    out += partRomaji(p) + ' ';
  }
  out = out.trim();
  return out.charAt(0).toUpperCase() + out.slice(1);
}

// Text handed to speech synthesis: kanji parts as their (furigana) reading so the audio matches
// what is shown, and the particles は/へ as pronounced (わ/え) so kana-only sentences sound right.
export function speechText(parts) {
  return parts.map(([text, reading]) => {
    if (reading) return reading;
    if (PARTICLE_SPEECH[text]) return PARTICLE_SPEECH[text];
    return isPunct(text) ? text.replace(/[ 　]/g, '') : text;
  }).join('');
}

// ---------- furigana ----------
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Split a kanji part into ruby segments so okurigana stays outside the furigana:
//   ('食べます','たべます') → [{t:'食', r:'た'}, {t:'べます'}]
//   ('男の子','おとこのこ') → [{t:'男',r:'おとこ'},{t:'の'},{t:'子',r:'こ'}]
export function rubySegments(text, reading) {
  if (!reading || !hasKanji(text)) return [{ t: text }];
  const chunks = text.match(/[\p{Script=Han}々〆]+|[^\p{Script=Han}々〆]+/gu) || [text];
  if (chunks.length > 1) {
    const re = new RegExp('^' + chunks.map(c => (hasKanji(c) ? '(.+?)' : escRe(toHira(c)))).join('') + '$', 'u');
    const m = toHira(reading).match(re);
    if (m) {
      let g = 1;
      return chunks.map(c => (hasKanji(c) ? { t: c, r: m[g++] } : { t: c }));
    }
  }
  return [{ t: text, r: reading }];
}

// ---------- glossary ----------
// Meaning for the part at index i: the sentence's own glossary first, then common particles/endings.
export function glossFor(s, i) {
  const p = s.parts[i];
  if (!p || isPunct(p[0])) return null;
  const t = p[0];
  const own = (s.words || []).find(x => x.w === t);
  if (own) return { w: t, r: own.r, m: own.m };
  if (p[1]) return null;
  const prev = s.parts[i - 1]?.[0] || '';
  let key = t;
  if (t === 'が' && /(です|でした|ます|ません)$/.test(prev)) key = 'が:but';
  if (t === 'から') {
    if (/(です|でした|ます|ません)$/.test(prev)) key = 'から:so';
    else if (prev.length > 1 && /[てで]$/.test(prev)) key = 'から:after';
  }
  return COMMON_WORDS[key] ? { w: t, r: t, m: COMMON_WORDS[key] } : null;
}

// ---------- quiz & session building ----------
// Four English options: the right one + 3 translations from the same level (similar length first), then nearby levels.
export function pickChoices(sentence, all = SENTENCES, mix = shuffle) {
  const used = new Set([sentence.en]);
  const out = [];
  const take = list => { for (const x of list) { if (out.length >= 3) break; if (!used.has(x.en)) { used.add(x.en); out.push(x.en); } } };
  const len = sentence.en.length;
  const same = all.filter(x => x.level === sentence.level && x.id !== sentence.id)
    .sort((a, b) => Math.abs(a.en.length - len) - Math.abs(b.en.length - len));
  take(mix(same.slice(0, 8)));
  for (let d = 1; d <= 3 && out.length < 3; d++) take(mix(all.filter(x => Math.abs(x.level - sentence.level) === d)));
  take(mix(same.slice(8)));
  return mix([sentence.en, ...out]);
}

// Pick sentences for a session: due reviews first, then never-read ones (easiest first), then the least recently seen.
//   pool: unlocked sentences · srsOf(id) → { seen, due, lastSeen } · read: { id: ts }
export function buildSession(pool, { srsOf, read = {}, now = Date.now(), n = SESSION_LEN, mix = shuffle } = {}) {
  const info = pool.map(s => ({ s, r: srsOf(SRS_PREFIX + s.id) }));
  const due = info.filter(x => x.r.seen > 0 && x.r.due <= now)
    .sort((a, b) => a.r.box - b.r.box || a.r.due - b.r.due); // weakest first
  const dueIds = new Set(due.map(x => x.s.id));
  const fresh = info.filter(x => !dueIds.has(x.s.id) && !read[x.s.id] && !x.r.seen)
    .sort((a, b) => a.s.level - b.s.level || a.s.id.localeCompare(b.s.id));
  const freshIds = new Set(fresh.map(x => x.s.id));
  const rest = info.filter(x => !dueIds.has(x.s.id) && !freshIds.has(x.s.id))
    .sort((a, b) => (a.r.lastSeen || read[a.s.id] || 0) - (b.r.lastSeen || read[b.s.id] || 0));
  return mix([...due, ...fresh, ...rest].slice(0, n).map(x => x.s));
}

// =====================================================================
// State & achievements
// =====================================================================

function readingState() {
  const s = getState();
  if (!s.reading || typeof s.reading !== 'object') s.reading = {};
  s.reading.read ||= {};
  if (typeof s.reading.correct !== 'number') s.reading.correct = 0;
  return s.reading;
}
const readMap = () => getState().reading?.read || {};
const readCount = s => Object.keys(s.reading?.read || {}).filter(id => BY_ID[id]).length;

registerAchievements([
  { id: 'reading-10', icon: '📖', name: 'First pages', desc: 'Understand 10 different sentences in Reading', test: s => readCount(s) >= 10 },
  { id: 'reading-50', icon: '📰', name: 'Avid reader', desc: 'Understand 50 different sentences in Reading', test: s => readCount(s) >= 50 },
  { id: 'reading-all', icon: '🏮', name: 'Every last line', desc: `Understand all ${SENTENCES.length} Reading sentences`, test: s => readCount(s) >= SENTENCES.length },
]);

// The live "is this kana known?" checker for the current learner.
function knownChecker() {
  return makeKnown({ h: learnedRows('h'), k: learnedRows('k') }, id => srsFor(id).box);
}

function isDue(s, now = Date.now()) {
  const r = srsFor(SRS_PREFIX + s.id);
  return r.seen > 0 && r.due <= now;
}

// =====================================================================
// UI preferences (per device)
// =====================================================================
const UI_KEY = 'lj-reading-ui';
function loadUI() {
  const d = { furigana: true, romaji: false, level: 0 };
  try { return { ...d, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }; } catch { return d; }
}
function saveUI(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* private mode */ } }

// =====================================================================
// Rendering helpers
// =====================================================================
const sentenceText = s => s.parts.map(p => p[0]).join('');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const hasSpeech = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
// Speak Japanese; tell the learner once if the device has no Japanese voice (audio would be silent or wrong).
let voiceWarned = false;
function say(text, rate) {
  speak(text, rate);
  if (!canSpeak() && !voiceWarned) {
    voiceWarned = true;
    toast('No Japanese voice found on this device. Install one in your system settings to hear sentences.', { icon: '🔇', timeout: 5000 });
  }
}

function rubyHTML(text, reading) {
  return rubySegments(text, reading)
    .map(seg => (seg.r ? `<ruby>${esc(seg.t)}<rp>(</rp><rt>${esc(seg.r)}</rt><rp>)</rp></ruby>` : esc(seg.t)))
    .join('');
}

// Sentence markup: each part is a span (or a button when it has a glossary entry).
function sentenceHTML(s, { tappable = true } = {}) {
  return s.parts.map((p, i) => {
    const [text, reading] = p;
    if (isPunct(text)) return `<span class="reading-punct">${esc(text)}</span>`;
    const inner = rubyHTML(text, reading);
    if (tappable && glossFor(s, i)) {
      return `<button type="button" class="reading-part reading-word" data-i="${i}" aria-label="${esc(text)} — show meaning">${inner}</button>`;
    }
    return `<span class="reading-part">${inner}</span>`;
  }).join('');
}

// Row names for hints: "the や row", "the や and ラ rows".
const ROW_LABELS = {};
function rowLabel(key) {
  if (!(key in ROW_LABELS)) {
    const [script, row] = key.split(':');
    ROW_LABELS[key] = rowsFor(script).find(r => r.id === row)?.label || row;
  }
  return ROW_LABELS[key];
}
function rowsPhrase(keys) {
  const labels = keys.map(k => `<span lang="ja">${esc(rowLabel(k))}</span>`);
  const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  return `the ${list} row${keys.length > 1 ? 's' : ''}`;
}
function hintHTML(hint) {
  return hint ? `Learn ${rowsPhrase(hint.rows)} to unlock ${plural(hint.count, 'more sentence')}.` : '';
}

// Reader block (sentence + romaji line + glossary panel) and its toolbar.
function readerHTML(s, ui) {
  return `
    <div class="reading-sentence ${ui.furigana ? '' : 'reading-no-furi'}" lang="ja">${sentenceHTML(s)}</div>
    <div class="reading-romaji" ${ui.romaji ? '' : 'hidden'}>${esc(sentenceRomaji(s.parts))}</div>
    <div class="reading-gloss" hidden aria-live="polite"></div>`;
}
function toolsHTML(s, ui) {
  const kanji = s.parts.some(p => p[1]);
  const voice = hasSpeech() ? '' : 'disabled title="Speech is not available on this device"';
  return `
    <div class="reading-tools" role="toolbar" aria-label="Reading tools">
      ${kanji ? `<button type="button" class="pill reading-tool" data-tool="furigana" aria-pressed="${!!ui.furigana}" title="Furigana (F)"><span lang="ja">ふりがな</span></button>` : ''}
      <button type="button" class="pill reading-tool" data-tool="romaji" aria-pressed="${!!ui.romaji}" title="Romaji (R)">Romaji</button>
      <button type="button" class="pill reading-tool" data-tool="play" ${voice} aria-label="Play sentence" title="Play (P)">🔊 Play</button>
      <button type="button" class="pill reading-tool" data-tool="slow" ${voice} aria-label="Play sentence slowly" title="Slow (S)">🐢 Slow</button>
    </div>`;
}

// One delegated click handler for reader tools + glossary words inside `scope`.
// getSentence() returns the sentence currently shown (scope content may be re-rendered).
function readerController(scope, getSentence, ui) {
  const api = {
    play(rate = 0.9) {
      const s = getSentence();
      if (!s) return;
      if (!hasSpeech()) { toast('Speech is not available on this device.', { icon: '🔇' }); return; }
      say(speechText(s.parts), rate);
    },
    toggle(tool) {
      if (tool === 'furigana') {
        const sent = scope.querySelector('.reading-sentence');
        if (!sent || !getSentence()?.parts.some(p => p[1])) return;
        ui.furigana = !ui.furigana;
        sent.classList.toggle('reading-no-furi', !ui.furigana);
      } else if (tool === 'romaji') {
        const line = scope.querySelector('.reading-romaji');
        if (!line) return;
        ui.romaji = !ui.romaji;
        line.hidden = !ui.romaji;
      } else return;
      saveUI(ui);
      const btn = scope.querySelector(`[data-tool="${tool}"]`);
      if (btn) btn.setAttribute('aria-pressed', String(!!ui[tool]));
    },
    showWord(i) {
      const s = getSentence();
      const panel = scope.querySelector('.reading-gloss');
      const btn = scope.querySelector(`.reading-word[data-i="${i}"]`);
      if (!s || !panel) return;
      const wasOn = btn?.classList.contains('on');
      scope.querySelectorAll('.reading-word.on').forEach(b => b.classList.remove('on'));
      if (wasOn) { panel.hidden = true; return; }
      const g = glossFor(s, i);
      if (!g) return;
      btn?.classList.add('on');
      const part = s.parts[i];
      const reading = part[1] || g.r;
      panel.innerHTML = `
        <div class="reading-gloss-main">
          <span class="reading-gloss-word" lang="ja">${esc(g.w)}</span>
          <span class="reading-gloss-read">${reading !== g.w ? `<span lang="ja">${esc(reading)}</span> · ` : ''}<i>${esc(partRomaji(part))}</i></span>
          <span class="reading-gloss-mean">${esc(g.m)}</span>
        </div>
        ${hasSpeech() ? `<button type="button" class="icon-btn reading-gloss-say" data-say="${i}" aria-label="Hear ${esc(g.w)}">🔊</button>` : ''}`;
      panel.hidden = false;
    },
  };
  scope.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t || t.disabled || !scope.contains(t)) return;
    if (t.dataset.tool === 'play') return api.play(0.9);
    if (t.dataset.tool === 'slow') return api.play(0.55);
    if (t.dataset.tool) return api.toggle(t.dataset.tool);
    if (t.classList.contains('reading-word')) return api.showWord(+t.dataset.i);
    if (t.dataset.say != null) {
      const p = getSentence()?.parts[+t.dataset.say];
      if (p) say(speechText([p]), 0.8);
    }
  });
  return api;
}

// Keyboard shortcuts shared by the browse modal and sessions.
function readerKeys(e, ctl) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const k = e.key.toLowerCase();
  if (k === 'f') { ctl.toggle('furigana'); return true; }
  if (k === 'r') { ctl.toggle('romaji'); return true; }
  if (k === 'p') { ctl.play(0.9); return true; }
  if (k === 's') { ctl.play(0.55); return true; }
  return false;
}

// =====================================================================
// Browse modal (tap a sentence in the list)
// =====================================================================
function openBrowse(s, ui, onClose) {
  const m = modal(`
    <div class="reading-modal">
      <p class="eyebrow">Level ${s.level} · ${readMap()[s.id] ? 'read ✓' : 'not read yet'}</p>
      <div class="reading-card reading-card-modal">
        ${readerHTML(s, ui)}
        <div class="reading-en" hidden>${esc(s.en)}</div>
      </div>
      ${toolsHTML(s, ui)}
      <p class="muted small reading-tip">Tap a dotted word to see what it means.</p>
      <div class="modal-actions">
        <button class="btn ghost" data-close>Close</button>
        <button class="btn primary reading-show-en">Show translation</button>
      </div>
    </div>`, { onClose: () => { document.removeEventListener('keydown', onKey); onClose?.(); } });
  let closed = false;
  const close = () => { if (!closed) { closed = true; m.close(); } };
  const ctl = readerController(m.el, () => s, ui);
  const showEn = m.el.querySelector('.reading-show-en');
  showEn.addEventListener('click', () => {
    m.el.querySelector('.reading-en').hidden = false;
    showEn.disabled = true;
  });
  const onKey = e => {
    if (e.key === 'Escape') { close(); return; }
    if (e.target.closest?.('input, textarea')) return;
    if (readerKeys(e, ctl)) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  showEn.focus({ preventScroll: true });
  return { close };
}

// =====================================================================
// Reading session (full-screen overlay)
// =====================================================================
function startSession(items, refill) {
  if (!items.length) return;
  const ui = loadUI();
  let run = null;
  let cur = null;
  const sess = openSession({ confirmClose: () => !!run && run.asked > 0 && !run.finished });
  const ctl = readerController(sess.stage, () => cur, ui);

  function begin(list) {
    run = { items: list, i: 0, asked: 0, correct: 0, combo: 0, bestCombo: 0, xp: 0, missed: [], times: [], finished: false };
    sess.setXP(0);
    sess.setCombo(0);
    next();
  }

  function next() {
    if (run.i >= run.items.length) return finish();
    cur = run.items[run.i];
    renderRead();
  }

  function renderRead() {
    const n = run.items.length;
    let answered = false;
    const shownAt = Date.now();
    sess.setProgress(run.i / n);
    sess.stage.innerHTML = `
      <div class="q reading-q">
        <p class="eyebrow">Sentence ${run.i + 1} of ${n} · Level ${cur.level}</p>
        <div class="q-card reading-card">
          ${readerHTML(cur, ui)}
          <div class="reading-en" hidden></div>
        </div>
        ${toolsHTML(cur, ui)}
        <p class="muted small reading-tip">Read it out loud, then check the meaning. Tap dotted words for help.</p>
        <div class="reading-actions">
          <button type="button" class="btn primary big reading-check">What does it mean? →</button>
          <button type="button" class="btn ghost reading-reveal">Not sure? Show translation</button>
        </div>
        <div class="choices reading-choices" role="group" aria-label="Choose the translation" hidden></div>
      </div>`;
    const stage = sess.stage;
    const card = stage.querySelector('.reading-card');
    const enEl = stage.querySelector('.reading-en');
    const actions = stage.querySelector('.reading-actions');
    const box = stage.querySelector('.reading-choices');
    let options = [];

    const showEnglish = ok => {
      enEl.innerHTML = `${ok ? '' : '<span class="reading-en-label">Meaning:</span> '}${esc(cur.en)}`;
      enEl.hidden = false;
    };

    // Grade the answer, award XP and report activity.
    const grade = (ok, revealed = false) => {
      answered = true;
      const ms = Date.now() - shownAt;
      run.asked++;
      run.i++;
      run.times.push(ms);
      recordAnswer(SRS_PREFIX + cur.id, ok, ms);
      if (ok) {
        run.correct++;
        run.combo++;
        run.bestCombo = Math.max(run.bestCombo, run.combo);
        const gain = 1 + (run.combo >= 10 ? 1 : 0);
        run.xp += gain;
        const rs = readingState();
        rs.read[cur.id] = Date.now();
        rs.correct++;
        if (run.combo > 0 && run.combo % 10 === 0) sfx.combo(); else sfx.correct();
        buzz(10);
        addXP(gain, 'answer');
      } else {
        run.combo = 0;
        run.missed.push(cur);
        if (!revealed) { sfx.wrong(); buzz([30, 40, 30]); }
      }
      save();
      activity('answer', { kind: 'reading', correct: ok });
      checkAchievements();
      sess.setXP(run.xp);
      sess.setCombo(run.combo);
      sess.setProgress(run.i / run.items.length);
      card.classList.add(ok ? 'is-correct' : revealed ? 'is-revealed' : 'is-wrong');
      showEnglish(ok);
      if (getState().settings.autoSpeak && canSpeak()) {
        const said = cur; // skip if the learner already moved on
        setTimeout(() => { if (cur === said) speak(speechText(said.parts), 0.9); }, 250);
      }
      continueButton(sess, next, run.i >= run.items.length ? 'See results' : 'Continue');
    };

    const choose = idx => {
      if (answered || !options[idx]) return;
      const ok = options[idx] === cur.en;
      const btns = [...box.querySelectorAll('.choice')];
      btns.forEach((b, j) => {
        b.disabled = true;
        if (options[j] === cur.en) b.classList.add('correct');
      });
      if (!ok) btns[idx].classList.add('wrong');
      grade(ok);
    };

    const showQuiz = () => {
      if (answered || !box.hidden) return;
      options = pickChoices(cur);
      actions.hidden = true;
      box.innerHTML = options.map((o, j) => `
        <button type="button" class="choice" data-j="${j}">
          <span class="key">${j + 1}</span><span class="choice-label">${esc(o)}</span>
        </button>`).join('');
      box.hidden = false;
      box.querySelectorAll('.choice').forEach(b => b.addEventListener('click', () => choose(+b.dataset.j)));
      box.querySelector('.choice')?.focus({ preventScroll: true });
      sess.setKeys(e => {
        if (answered) return;
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) { e.preventDefault(); choose(n - 1); return; }
        if (readerKeys(e, ctl)) e.preventDefault();
      });
    };

    const reveal = () => {
      if (answered) return;
      actions.hidden = true;
      grade(false, true);
    };

    stage.querySelector('.reading-check').addEventListener('click', showQuiz);
    stage.querySelector('.reading-reveal').addEventListener('click', reveal);
    sess.setKeys(e => {
      if (answered) return;
      if (e.key === 'Enter') {
        // Let Enter activate a focused glossary word / tool / reveal button (keyboard users);
        // otherwise it opens the quiz.
        const focused = e.target?.closest?.('button');
        if (focused && stage.contains(focused) && !focused.classList.contains('reading-check')) return;
        e.preventDefault(); showQuiz(); return;
      }
      if (readerKeys(e, ctl)) e.preventDefault();
    });
  }

  function finish() {
    run.finished = true;
    cur = null;
    const perfect = run.asked > 0 && run.correct === run.asked;
    activity('session', { kind: 'reading', questions: run.asked, correct: run.correct, perfect });
    if (run.asked > 0) {
      const bonus = 5 + (perfect ? 5 : 0);
      run.xp += bonus;
      addXP(bonus, 'session');
    }
    const avgMs = run.times.length ? Math.round(run.times.reduce((a, b) => a + b, 0) / run.times.length) : 0;
    checkAchievements({ sessionDone: true, questions: run.asked, avgMs });
    sess.setXP(run.xp);
    sess.setProgress(1);
    sess.setCombo(0);
    const acc = run.asked ? Math.round((run.correct / run.asked) * 100) : 0;
    const title = perfect ? ['完璧！', 'Perfect reading!'] : acc >= 80 ? ['すごい！', 'Great reading!'] : acc >= 50 ? ['いいね！', 'Nice work!'] : ['がんばって！', 'Keep at it!'];
    const missed = run.missed;
    sess.showResults({
      title,
      stats: [
        { value: `${acc}%`, label: 'understood' },
        { value: `+${run.xp}`, label: 'XP' },
        { value: String(readCount(getState())), label: 'sentences read' },
        { value: String(run.bestCombo), label: 'best combo' },
      ],
      note: perfect ? '✨ Perfect session bonus +5 XP' : '',
      celebrate: perfect,
      actions: [
        { label: 'Read more', cls: 'ghost', onClick: again },
        { label: 'Done', cls: 'primary', onClick: () => sess.close() },
      ],
    });
    // Missed sentences with their translations (tap to hear them).
    if (missed.length) {
      const block = document.createElement('div');
      block.className = 'reading-missed';
      block.innerHTML = `
        <h3>To review</h3>
        <ul>${missed.map((s, i) => `
          <li><button type="button" class="reading-missed-item" data-m="${i}" aria-label="Hear: ${esc(s.en)}">
            <span class="reading-missed-ja ${ui.furigana ? '' : 'reading-no-furi'}" lang="ja">${sentenceHTML(s, { tappable: false })}</span>
            <span class="reading-missed-en">${esc(s.en)}</span>
          </button></li>`).join('')}</ul>`;
      const acts = sess.stage.querySelector('.results-actions');
      acts?.parentNode.insertBefore(block, acts);
      block.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => {
        if (hasSpeech()) say(speechText(missed[+b.dataset.m].parts), 0.85);
      }));
    }
  }

  function again() {
    const list = refill();
    if (!list.length) return sess.close();
    begin(list);
  }

  begin(items);
}

// =====================================================================
// View
// =====================================================================

// Unlocked sentences + per-sentence missing rows for the current learner.
function computeInfo() {
  const known = knownChecker();
  return SENTENCES.map(s => {
    const missing = missingKana(s, known);
    return { s, unlocked: !missing.length, rows: [...new Set(missing.map(rowKeyOf).filter(Boolean))] };
  });
}

function sessionFrom(pool, n) {
  return buildSession(pool, { srsOf: srsFor, read: readMap(), n });
}

export function render(root) {
  const ui = loadUI();
  let browse = null; // open browse modal (closed when leaving the page)
  if (ui.level && !LEVELS.some(l => l.level === ui.level)) ui.level = 0;

  // First visit: open the lowest level that still has unread, unlocked sentences.
  if (!ui.level) {
    const info = computeInfo();
    const read = readMap();
    ui.level = LEVELS.find(l => info.some(x => x.s.level === l.level && x.unlocked && !read[x.s.id]))?.level || 1;
  }

  function draw() {
    const info = computeInfo();
    const read = readMap();
    const unlocked = info.filter(x => x.unlocked).map(x => x.s);
    const total = SENTENCES.length;
    const readN = readCount(getState());
    const now = Date.now();
    const dueN = unlocked.filter(s => isDue(s, now)).length;
    const sessionN = Math.min(SESSION_LEN, unlocked.length);
    const globalHint = unlockHint(info.filter(x => !x.unlocked).map(x => x.rows));

    const lv = LEVELS.find(l => l.level === ui.level) || LEVELS[0];
    const levelInfo = info.filter(x => x.s.level === lv.level);
    const lvUnlocked = levelInfo.filter(x => x.unlocked).length;
    const lvRead = levelInfo.filter(x => read[x.s.id]).length;
    const lvHint = unlockHint(levelInfo.filter(x => !x.unlocked).map(x => x.rows));
    const lvHasKanji = levelInfo.some(x => x.s.parts.some(p => p[1]));

    root.innerHTML = `
      <section class="card reading-hero">
        <div class="reading-hero-head">
          <span class="reading-hero-icon" lang="ja" aria-hidden="true">読</span>
          <div>
            <h2 class="reading-hero-title">Reading practice</h2>
            <p class="muted small">Short sentences that only use the kana you already know.</p>
          </div>
        </div>
        <div class="reading-stats">
          <div class="stat"><b>${unlocked.length}<small>/${total}</small></b><span>unlocked</span></div>
          <div class="stat"><b>${readN}</b><span>understood</span></div>
          <div class="stat"><b>${dueN}</b><span>to review</span></div>
        </div>
        ${unlocked.length ? `
          <button class="btn primary big reading-start" data-act="start">Start reading session (${sessionN})</button>
          ${globalHint ? `<p class="reading-next small">🔓 Next: ${hintHTML(globalHint)}</p>` : `<p class="reading-next small">🎉 Every sentence is unlocked!</p>`}` : `
          <p class="empty-note">Reading unlocks as you learn kana.${globalHint ? ` ${hintHTML(globalHint)}` : ''}</p>
          <a class="btn primary big reading-start" href="#/kana">Learn kana →</a>`}
      </section>

      <div class="seg reading-levels" role="tablist" aria-label="Reading levels">
        ${LEVELS.map(l => {
          const items = info.filter(x => x.s.level === l.level);
          const on = l.level === lv.level;
          return `<button role="tab" class="seg-btn ${on ? 'on' : ''}" aria-selected="${on}" data-level="${l.level}">
            <span lang="ja">${esc(l.jp)}</span><small>${items.filter(x => x.unlocked).length}/${items.length}</small>
          </button>`;
        }).join('')}
      </div>

      <section class="reading-level" role="tabpanel" aria-label="Level ${lv.level}">
        <div class="reading-level-head">
          <div class="reading-level-info">
            <h2 class="section-title">Level ${lv.level} · ${esc(lv.name)} <small class="muted">${lvRead}/${levelInfo.length} read</small></h2>
            <p class="muted small">${esc(lv.desc)}</p>
          </div>
          <button class="btn secondary small" data-act="level" ${lvUnlocked ? '' : 'disabled'}>Read this level</button>
        </div>
        ${lvHasKanji ? `
          <label class="toggle small reading-furi-toggle"><input type="checkbox" data-act="furigana" ${ui.furigana ? 'checked' : ''}><span>Show furigana (<span lang="ja">ふりがな</span>)</span></label>` : ''}
        ${lvHint ? `<p class="reading-hint">🔒 ${hintHTML(lvHint)} <a class="link" href="#/kana">Go to Kana</a></p>` : ''}
        <ul class="reading-list ${ui.furigana ? '' : 'reading-no-furi'}">
          ${levelInfo.map(x => x.unlocked ? `
            <li class="reading-item ${read[x.s.id] ? 'is-read' : ''}">
              <button type="button" class="reading-item-btn" data-open="${x.s.id}">
                <span class="reading-item-text" lang="ja">${sentenceHTML(x.s, { tappable: false })}</span>
                <span class="reading-item-mark" role="img" aria-label="${read[x.s.id] ? 'Read' : 'Not read yet'}">${read[x.s.id] ? '✓' : '›'}</span>
              </button>
            </li>` : `
            <li class="reading-item locked">
              <button type="button" class="reading-item-btn" data-locked="${x.s.id}" aria-label="Locked sentence. Learn ${esc(x.rows.map(rowLabel).join(', '))} to unlock.">
                <span class="reading-item-text" lang="ja" aria-hidden="true">${esc(sentenceText(x.s))}</span>
                <span class="reading-item-mark" aria-hidden="true">🔒</span>
              </button>
            </li>`).join('')}
        </ul>
      </section>`;
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    if (t.dataset.level) {
      ui.level = +t.dataset.level;
      saveUI(ui);
      return draw();
    }
    if (t.dataset.act === 'start') {
      const pool = computeInfo().filter(x => x.unlocked).map(x => x.s);
      const refill = () => sessionFrom(computeInfo().filter(x => x.unlocked).map(x => x.s), SESSION_LEN);
      return startSession(sessionFrom(pool, SESSION_LEN), refill);
    }
    if (t.dataset.act === 'level') {
      const level = ui.level;
      const pool = () => computeInfo().filter(x => x.unlocked && x.s.level === level).map(x => x.s);
      return startSession(sessionFrom(pool(), LEVEL_SESSION_LEN), () => sessionFrom(pool(), LEVEL_SESSION_LEN));
    }
    if (t.dataset.open) {
      const s = BY_ID[t.dataset.open];
      // Redraw on close (furigana choice may have changed) and give focus back to the list item.
      if (s) browse = openBrowse(s, ui, () => {
        browse = null;
        if (!root.isConnected) return;
        draw();
        root.querySelector(`[data-open="${s.id}"]`)?.focus({ preventScroll: true });
      });
      return;
    }
    if (t.dataset.locked) {
      const x = computeInfo().find(i => i.s.id === t.dataset.locked);
      if (x) toast(`Learn ${rowsPhrase(x.rows)} to unlock this sentence.`, { icon: '🔒' });
    }
  });

  root.addEventListener('change', e => {
    if (e.target.dataset?.act !== 'furigana') return;
    ui.furigana = e.target.checked;
    saveUI(ui);
    root.querySelector('.reading-list')?.classList.toggle('reading-no-furi', !ui.furigana);
  });

  draw();
  // Route change (e.g. Android back while the browse modal is open): close it and drop its key listener.
  return () => { browse?.close(); };
}

// One short line for the Study hub card.
export function summary() {
  try {
    const known = knownChecker();
    const n = SENTENCES.filter(s => isUnlocked(s, known)).length;
    if (!n) return 'Learn a few kana rows to unlock sentences';
    const due = SENTENCES.filter(s => isUnlocked(s, known) && isDue(s)).length;
    return `${plural(n, 'sentence')} unlocked${due ? ` · ${due} to review` : ''}`;
  } catch {
    return '';
  }
}
