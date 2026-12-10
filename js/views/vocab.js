// Vocabulary: flashcard decks (built-in, your own, cards snipped from PDFs) with spaced repetition.
// Routes: #/vocab · #/vocab/deck/<id> · #/vocab/study/<id> · #/vocab/study/due
// All deck/card data goes through js/cards.js; progress = recordAnswer(srsKey(card), correct, ms).
import { getState, save, subscribe } from '../store.js';
import { recordAnswer, addXP, checkAchievements, srsFor, activity, registerAchievements, MASTERY_LABELS } from '../gamify.js';
import { $, $$, esc, shuffle, toast, modal, confirmDialog, sfx, buzz, speak } from '../ui.js';
import { openSession, continueButton } from '../overlay.js';
import * as cards from '../cards.js';

// ======================================================================
// ---- pure:start (no DOM / state access below this line until pure:end; unit-tested in Node)
// ======================================================================
const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆ヶ]/;
const JAPANESE_RE = /[ぁ-ゖァ-ヺ㐀-䶿一-鿿々ー]/;
export const hasKanji = s => KANJI_RE.test(s || '');
export const hasJapanese = s => JAPANESE_RE.test(s || '');
// Only hiragana / katakana (plus long-vowel mark, middle dot and spaces).
export const isKanaText = s => /^[ぁ-ゖァ-ヺー・\s]+$/.test(String(s || '').trim());
export const toHiragana = s => String(s ?? '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

// Romaji → kana table (Hepburn first so it wins when converting back to romaji).
const R2K = {};
('a あ i い u う e え o お ka か ki き ku く ke け ko こ ga が gi ぎ gu ぐ ge げ go ご ' +
 'sa さ shi し si し su す se せ so そ za ざ ji じ zi じ zu ず ze ぜ zo ぞ ' +
 'ta た chi ち tsu つ te て to と da だ de で do ど na な ni に nu ぬ ne ね no の ' +
 'ha は hi ひ fu ふ hu ふ he へ ho ほ ba ば bi び bu ぶ be べ bo ぼ pa ぱ pi ぴ pu ぷ pe ぺ po ぽ ' +
 'ma ま mi み mu む me め mo も ya や yu ゆ yo よ ra ら ri り ru る re れ ro ろ wa わ wo を ' +
 'kya きゃ kyu きゅ kyo きょ gya ぎゃ gyu ぎゅ gyo ぎょ sha しゃ shu しゅ sho しょ sya しゃ syu しゅ syo しょ ' +
 'ja じゃ ju じゅ jo じょ jya じゃ jyu じゅ jyo じょ zya じゃ zyu じゅ zyo じょ ' +
 'cha ちゃ chu ちゅ cho ちょ tya ちゃ tyu ちゅ tyo ちょ cya ちゃ cyu ちゅ cyo ちょ ' +
 'nya にゃ nyu にゅ nyo にょ hya ひゃ hyu ひゅ hyo ひょ bya びゃ byu びゅ byo びょ pya ぴゃ pyu ぴゅ pyo ぴょ ' +
 'mya みゃ myu みゅ myo みょ rya りゃ ryu りゅ ryo りょ dya ぢゃ dyu ぢゅ dyo ぢょ ' +
 'she しぇ je じぇ che ちぇ fa ふぁ fi ふぃ fe ふぇ fo ふぉ fyu ふゅ wi うぃ we うぇ ye いぇ ' +
 'va ゔぁ vi ゔぃ vu ゔ ve ゔぇ vo ゔぉ thi てぃ dhi でぃ tsa つぁ ' +
 'xa ぁ xi ぃ xu ぅ xe ぇ xo ぉ la ぁ li ぃ lu ぅ le ぇ lo ぉ xya ゃ xyu ゅ xyo ょ lya ゃ lyu ゅ lyo ょ ' +
 'xtsu っ xtu っ ltu っ ltsu っ xwa ゎ').split(' ').forEach((v, i, a) => { if (i % 2 === 0) R2K[v] = a[i + 1]; });
// ti/di/tu/du: Hepburn uses them for loanword sounds (ティ…); Kunrei/IME users mean ち/ぢ/つ/づ.
const HEP = { ti: 'てぃ', di: 'でぃ', tu: 'とぅ', du: 'どぅ' };
const KUN = { ti: 'ち', di: 'ぢ', tu: 'つ', du: 'づ' };
const MACRONS = { 'ā': 'aa', 'â': 'aa', 'ī': 'ii', 'î': 'ii', 'ū': 'uu', 'û': 'uu', 'ē': 'ee', 'ê': 'ee', 'ō': 'ou', 'ô': 'ou' };

function romajiWord(s, kunrei, ime) {
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i], n1 = s[i + 1], n2 = s[i + 2];
    if (c === "'" || c === '’') { i++; continue; }
    if (c === '-') { out += 'ー'; i++; continue; }
    if (c === 'n') {
      if (n1 === "'" || n1 === '’') { out += 'ん'; i += 2; continue; }
      // Hepburn "konnichiwa" (n + ni); IME users type "nn" for ん ("kinnyoubi").
      if (n1 === 'n') { out += 'ん'; i += !ime && n2 && /[aiueoy]/.test(n2) ? 1 : 2; continue; }
      if (!n1 || !/[aiueoy]/.test(n1)) { out += 'ん'; i++; continue; }
    }
    if (c === 'm' && (n1 === 'b' || n1 === 'p' || n1 === 'm')) { out += 'ん'; i++; continue; } // shimbun
    if (c === 't' && n1 === 'c' && n2 === 'h') { out += 'っ'; i++; continue; }                  // matcha
    if (/[bcdfghjklpqrstvwxyz]/.test(c) && c === n1) { out += 'っ'; i++; continue; }           // kitte
    let hit = null;
    for (let len = 4; len >= 1 && !hit; len--) {
      const chunk = s.substr(i, len);
      const k = (kunrei ? KUN : HEP)[chunk] || R2K[chunk];
      if (k) hit = [k, len];
    }
    if (hit) { out += hit[0]; i += hit[1]; } else { out += c; i++; }
  }
  return out;
}
// Hepburn romaji (also Kunrei/IME spellings, macrons, n') → hiragana. Kana in the input pass through.
export function romajiToKana(input, { kunrei = false, ime = false } = {}) {
  const s = String(input ?? '').toLowerCase().normalize('NFC').replace(/[āâīîūûēêōô]/g, c => MACRONS[c]);
  return s.split(/[\s　.,!?;:。、！？]+/).filter(Boolean).map(w => romajiWord(w, kunrei, ime)).join('');
}

const VOWEL = {};
['aあかがさざただなはばぱまやらわぁゃゎ', 'iいきぎしじちぢにひびぴみりぃ', 'uうくぐすずつづぬふぶぷむゆるぅゅゔ',
  'eえけげせぜてでねへべぺめれぇ', 'oおこごそぞとどのほぼぽもよろをぉょ'].forEach(row => { for (const ch of row.slice(1)) VOWEL[ch] = row[0]; });
const VOWEL_KANA = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お' };

// Spelling-insensitive form for comparing answers: hiragana, no spaces/punctuation, ー spelled out,
// おう≡おお and えい≡ええ (so "ohayou"/"ohayoo"/"ohayō" and "sensei"/"sensee" all match), ぢ/づ → じ/ず.
export function looseKana(s) {
  const src = toHiragana(s).replace(/[\s　・、。,.!?！？「」『』()（）〜~'’"]/g, '').replace(/ぢ/g, 'じ').replace(/づ/g, 'ず');
  let out = '', prev = '';
  for (const ch of src) {
    let c = ch;
    if (c === 'ー') { if (!prev) continue; c = VOWEL_KANA[prev]; }
    else if (c === 'う' && prev === 'o') c = 'お';
    else if (c === 'い' && prev === 'e') c = 'え';
    out += c;
    prev = VOWEL[c] || '';
  }
  return out;
}
// Drops repeated vowels (long vowels) — used to recognise "arigato" for ありがとう as *almost* right.
export function collapseVowels(s) {
  let out = '', prev = '';
  for (const c of s) {
    if (VOWEL_KANA[VOWEL[c]] === c && VOWEL[c] === prev) continue;
    out += c;
    prev = VOWEL[c] || '';
  }
  return out;
}
// Particles written は/へ/を but said wa/e/o (at the end of a longer word or before a space; を anywhere).
// Only used for cards without romaji. A lone は (歯 "tooth") or はは (母) is not a particle.
// (No regex lookbehind: older iOS Safari can't parse it.)
const particleVariant = r => String(r).replace(/([^はへ])([はへ])(?=\s|$)/g, (_, a, p) => a + (p === 'は' ? 'わ' : 'え')).replace(/を/g, 'お');

// Grade a typed reading (romaji or kana). → { ok, close, kana } — close = right apart from vowel length.
export function checkTyped(input, reading, romaji = '') {
  const raw = String(input ?? '').trim();
  if (!raw || !reading) return { ok: false, close: false, kana: '' };
  const latin = /[a-zāâīîūûēêōô]/i.test(raw);
  const kana = latin ? romajiToKana(raw) : toHiragana(raw);
  const users = latin ? [kana, romajiToKana(raw, { kunrei: true }), romajiToKana(raw, { kunrei: true, ime: true })] : [kana];
  // The card's own romaji knows which は are particles; otherwise guess.
  const targets = new Set([looseKana(reading), looseKana(romaji ? romajiToKana(romaji) : particleVariant(reading))]);
  const U = users.map(looseKana);
  if (U.some(u => targets.has(u))) return { ok: true, close: false, kana };
  // Romaji without the ん-apostrophe ("kinyoubi" for きんようび, "tenin" for てんいん) is spelled the
  // same as the target once apostrophes are dropped — accept it.
  const flat = k => (latin ? kanaToRomaji(k).replace(/'/g, '') : k);
  if (latin) {
    const TR = new Set([...targets].map(flat));
    if (U.some(u => u && TR.has(flat(u)))) return { ok: true, close: false, kana };
  }
  // Only vowel length wrong ("arigato") → almost right. Not for very short words ("i" for いい).
  const T2 = new Set([...targets].filter(t => [...t].length >= 3).flatMap(t => [collapseVowels(t), flat(collapseVowels(t))]));
  if (U.some(u => u && (T2.has(collapseVowels(u)) || T2.has(flat(collapseVowels(u)))))) return { ok: true, close: true, kana };
  return { ok: false, close: false, kana };
}

// Kana → Hepburn romaji (for cards without a romaji field). Long vowels from ー get macrons.
const K2R = {};
for (const [r, k] of Object.entries(R2K)) if (!(k in K2R) && !/^[xl]/.test(r)) K2R[k] = r;
Object.assign(K2R, { 'ぢ': 'ji', 'づ': 'zu', 'を': 'o', 'ぢゃ': 'ja', 'ぢゅ': 'ju', 'ぢょ': 'jo', 'てぃ': 'ti', 'でぃ': 'di', 'とぅ': 'tu', 'どぅ': 'du',
  'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o', 'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo' });
const matchK = s => (s.length >= 2 && K2R[s.slice(0, 2)] ? [K2R[s.slice(0, 2)], 2] : K2R[s[0]] ? [K2R[s[0]], 1] : null);
const MACRON_OF = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };
export function kanaToRomaji(kana) {
  const s = toHiragana(kana);
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === 'っ') { const r = matchK(s.slice(i + 1)); if (r) out += r[0].startsWith('ch') ? 't' : r[0][0]; i++; continue; }
    if (c === 'ん') { const r = matchK(s.slice(i + 1)); out += 'n' + (r && /^[aiueoy]/.test(r[0]) ? "'" : ''); i++; continue; }
    if (c === 'ー') { const last = out.slice(-1); out = MACRON_OF[last] ? out.slice(0, -1) + MACRON_OF[last] : out; i++; continue; }
    const r = matchK(s.slice(i));
    if (r) { out += r[0]; i += r[1]; } else { out += c; i++; }
  }
  return out;
}

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escHTML = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Word with furigana over each kanji run: 食べ物 + たべもの → <ruby>食<rt>た</rt></ruby>べ<ruby>物<rt>もの</rt></ruby>.
// Falls back to one ruby over the whole word when the kana parts can't be aligned. Output is escaped.
export function rubyHTML(front, reading) {
  const f = String(front || ''), r = String(reading || '').replace(/\s+/g, '');
  if (!hasKanji(f) || !r || !isKanaText(r)) return escHTML(f);
  const segs = [];
  for (const ch of f) {
    const k = KANJI_RE.test(ch), last = segs[segs.length - 1];
    if (last && last.k === k) last.t += ch; else segs.push({ k, t: ch });
  }
  let pattern = '^';
  for (const s of segs) {
    if (s.k) pattern += '(.+?)';
    else {
      const lit = escRe(toHiragana(s.t).replace(/\s+/g, ''));
      pattern += isKanaText(s.t) ? lit : `(?:${lit})?`; // punctuation/latin may be missing from the reading
    }
  }
  const m = new RegExp(pattern + '$').exec(toHiragana(r));
  if (!m) return `<ruby>${escHTML(f)}<rt>${escHTML(r)}</rt></ruby>`;
  let g = 1;
  return segs.map(s => (s.k ? `<ruby>${escHTML(s.t)}<rt>${escHTML(m[g++])}</rt></ruby>` : escHTML(s.t))).join('');
}

// ---------- import / export ----------
const HEADER_KEYS = {
  front: ['front', 'word', 'japanese', 'kanji', 'term', 'expression'],
  reading: ['reading', 'kana', 'hiragana', 'furigana', 'yomi'],
  romaji: ['romaji', 'romanization', 'romanisation'],
  back: ['meaning', 'back', 'english', 'translation', 'definition', 'meanings'],
  notes: ['notes', 'note', 'example', 'comment', 'comments'],
};
// Splits one line on a delimiter, honouring "double quoted" cells ("" = a literal quote).
function splitLine(line, delim) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && !cur.trim()) { q = true; cur = ''; }
    else if (line.startsWith(delim, i)) { out.push(cur); cur = ''; i += delim.length - 1; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
function detectDelim(line) {
  const bare = line.replace(/"(?:[^"]|"")*"/g, '');
  for (const d of ['\t', ';', '；', '|', ',', '，', ' = ', ' - ', ' – ', ' — ']) if (bare.includes(d)) return d;
  return null;
}
// Could `kana` be the reading of `front`? Kana-only words must match; for kanji words the kana parts
// (okurigana) must line up. Used to tell a romaji reading ("mizu") from an English meaning ("no", "tea").
function readingFits(front, kana) {
  const f = String(front || '').trim();
  if (!hasJapanese(f)) return true; // can't tell (e.g. columns swapped)
  if (isKanaText(f)) {
    const a = looseKana(f), b = looseKana(kana);
    return a === b || collapseVowels(a) === collapseVowels(b);
  }
  if (!hasKanji(f)) return true;
  let pattern = '^';
  for (const ch of f) {
    if (KANJI_RE.test(ch)) { if (!pattern.endsWith('.+')) pattern += '.+'; }
    else if (/[ぁ-ゖァ-ヺー]/.test(ch)) pattern += escRe(toHiragana(ch));
  }
  return new RegExp(pattern + '$').test(toHiragana(String(kana).replace(/\s+/g, '')));
}
// Reading given in romaji ("mizu")? → hiragana, if it converts cleanly (and fits the word, when given).
function readingFrom(s, front = '') {
  if (!s) return { reading: '', romaji: '' };
  if (isKanaText(s)) return { reading: s, romaji: '' };
  if (/^[a-zāâīîūûēêōô' \-]+$/i.test(s)) {
    const k = romajiToKana(s);
    if (isKanaText(k) && (!front || readingFits(front, k))) return { reading: k, romaji: s.toLowerCase() };
  }
  return null;
}
// Teacher's list → card fields. Lines: "front ; reading ; meaning [; notes]" (tab, comma, | and " - " work too;
// the reading is optional). A header row (e.g. our own CSV export) maps columns by name.
export function parseImport(text, max = 500) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  const rows = [], skipped = [];
  let header = null, headerDelim = null, first = true;
  lines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('//')) return;
    const delim = headerDelim || detectDelim(t);
    const parts = delim ? splitLine(t, delim) : [t];
    if (first) {
      first = false;
      const low = parts.map(p => p.toLowerCase());
      const idxOf = keys => low.findIndex(p => keys.includes(p));
      if (idxOf(HEADER_KEYS.front) >= 0 && idxOf(HEADER_KEYS.back) >= 0) {
        header = Object.fromEntries(Object.entries(HEADER_KEYS).map(([k, keys]) => [k, idxOf(keys)]));
        headerDelim = delim;
        return;
      }
    }
    let row;
    if (header) {
      // (strip the ' our CSV export puts before a leading = + - @, see toCSV)
      const get = k => (header[k] >= 0 ? (parts[header[k]] || '').replace(/^'(?=[=+\-@\t])/, '') : '');
      row = { front: get('front'), reading: get('reading'), romaji: get('romaji'), back: get('back'), notes: get('notes') };
      const rd = readingFrom(row.reading);
      if (rd) { row.reading = rd.reading; row.romaji ||= rd.romaji; }
    } else if (parts.length < 2) {
      skipped.push({ line: idx + 1, text: t, reason: 'no meaning (use “word ; meaning”)' });
      return;
    } else if (parts.length === 2) {
      row = { front: parts[0], reading: '', romaji: '', back: parts[1], notes: '' };
    } else {
      const joiner = delim === ',' || delim === '，' ? ', ' : '; ';
      const rd = parts[1] === '' ? { reading: '', romaji: '' } : readingFrom(parts[1], parts[0]);
      if (rd && (joiner === '; ' || isKanaText(parts[1]) || parts[1] === '' || hasJapanese(parts[0]))) {
        row = { front: parts[0], reading: rd.reading, romaji: rd.romaji, back: parts[2], notes: '' };
        if (parts.length > 3) {
          if (joiner === ', ') row.back = parts.slice(2).join(', ');
          else row.notes = parts.slice(3).filter(Boolean).join('; ');
        }
      } else if (joiner === ', ') {
        row = { front: parts[0], reading: '', romaji: '', back: parts.slice(1).join(', '), notes: '' };
      } else {
        row = { front: parts[0], reading: '', romaji: '', back: parts[1], notes: parts.slice(2).filter(Boolean).join('; ') };
      }
    }
    // "water ; 水" written the other way round → swap.
    if (!hasJapanese(row.front) && hasJapanese(row.back) && !row.reading) [row.front, row.back] = [row.back, row.front];
    if (!row.front && row.reading) row.front = row.reading;
    if (!row.front) { skipped.push({ line: idx + 1, text: t, reason: 'no Japanese word' }); return; }
    if (!row.back) { skipped.push({ line: idx + 1, text: t, reason: 'no meaning' }); return; }
    if (rows.length >= max) { skipped.push({ line: idx + 1, text: t, reason: `limit of ${max} cards per import` }); return; }
    rows.push(row);
  });
  return { rows, skipped };
}

export function toCSV(list) {
  const q = v => {
    let s = String(v ?? '').replace(/\r?\n/g, ' ');
    // Spreadsheets run a cell starting with = + - @ (or tab / CR) as a formula: prefix ' so it stays text.
    const risky = /^[=+\-@\t\r]/.test(s);
    if (risky) s = "'" + s;
    return risky || /[",;\t]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = list.map(c => [c.front, c.reading, c.romaji, c.back, c.notes].map(q).join(','));
  return ['front,reading,romaji,meaning,notes', ...rows].join('\r\n') + '\r\n';
}
// ======================================================================
// ---- pure:end
// ======================================================================

// ---------------- achievements ----------------
const familiarCount = s => Object.entries(s.srs || {}).reduce((n, [k, r]) => n + (k.startsWith('c:') && r.box >= 3 ? 1 : 0), 0);
registerAchievements([
  { id: 'vocab-50', icon: '🗂️', name: 'Word collector', desc: 'Get 50 vocabulary words to “Familiar”', test: s => familiarCount(s) >= 50 },
  { id: 'vocab-200', icon: '📇', name: 'Word hoard', desc: 'Get 200 vocabulary words to “Familiar”', test: s => familiarCount(s) >= 200 },
  { id: 'vocab-500', icon: '🏮', name: 'Walking dictionary', desc: 'Get 500 vocabulary words to “Familiar”', test: s => familiarCount(s) >= 500 },
  { id: 'vocab-own-deck', icon: '✏️', name: 'My own deck', desc: 'Create your first vocabulary deck', test: s => Object.values(s.decks || {}).some(d => d.source === 'user') },
  { id: 'vocab-own-25', icon: '🧺', name: 'Card maker', desc: 'Make 25 flashcards of your own', test: s => Object.keys(s.cards || {}).length >= 25 },
]);

// ---------------- small helpers ----------------
const DECK_ICONS = {
  'b.greetings': '👋', 'b.classroom': '🙋', 'b.numbers': '🔢', 'b.time': '🕒', 'b.family': '👪', 'b.people': '🧑‍🏫',
  'b.food': '🍙', 'b.colours': '🎨', 'b.body': '🖐️', 'b.animals': '🐾', 'b.house': '🏠', 'b.school': '📚',
  'b.places': '🚉', 'b.weather': '⛅', 'b.verbs': '🏃', 'b.adjectives': '✨', 'b.katakana': 'カ',
};
const MAX_NEW = 8;           // new words introduced per session
const MIN_BONUS_QUESTIONS = 5; // tiny sessions (e.g. 1 mistake) don't earn the session bonus
const key = c => cards.srsKey(c);
const display = c => c.front || c.reading || '';
const sayText = c => (isKanaText(c.reading) ? c.reading : hasJapanese(c.front) ? c.front : '');
const romajiOf = c => c.romaji || (isKanaText(c.reading || c.front) ? kanaToRomaji(c.reading || c.front) : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const deckHref = id => `#/vocab/deck/${encodeURIComponent(id)}`;
// A card needs something to show on each side.
const studyable = c => !!(c.imageId || c.front || c.reading) && !!(c.back || c.imageId);
const sizeClass = s => ([...s].length > 12 ? 'xlong' : [...s].length > 6 ? 'long' : '');

function fmtIn(ms) {
  const min = ms / 60000;
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h`;
  return plural(Math.round(min / 1440), 'day');
}
function nextReviewIn() {
  const now = Date.now();
  let best = Infinity;
  for (const c of cards.allCards()) { const r = srsFor(key(c)); if (r.seen && r.due > now) best = Math.min(best, r.due); }
  return best === Infinity ? null : best - now;
}
function overallStats() {
  let seen = 0, familiar = 0, mastered = 0;
  for (const c of cards.allCards()) {
    const r = srsFor(key(c));
    if (r.seen) seen++;
    if (r.box >= 3) familiar++;
    if (r.box >= 5) mastered++;
  }
  return { seen, familiar, mastered };
}
// Thumbnails: images live in IndexedDB on the device that made them (not synced).
// Picture ids known to be missing on this device (synced cards made elsewhere).
const imgMissing = new Set();
// Can this card be studied here? A card whose picture is missing still works if it has a word and a meaning.
const usableHere = c => !c.imageId || !imgMissing.has(c.imageId) || (!!display(c) && !!c.back);
const hasPicHere = c => !!c.imageId && !imgMissing.has(c.imageId);
// onMissing(img): optional handler for a missing picture marked data-q (the question of a flip card).
function loadImages(scope, onMissing = null) {
  $$('img[data-img]', scope).forEach(async img => {
    const id = img.dataset.img;
    img.removeAttribute('data-img');
    const url = await cards.getImageURL(id).catch(() => null);
    if (!url) imgMissing.add(id);
    if (!img.isConnected) return;
    if (url) img.src = url;
    else if (onMissing && img.hasAttribute('data-q')) onMissing(img);
    else img.replaceWith(Object.assign(document.createElement('span'), {
      className: img.className + ' vocab-noimg', textContent: '🖼️', title: 'Picture not available on this device',
    }));
  });
}

// ======================================================================
// Router
// ======================================================================
export function render(root, params = []) {
  const [sub, ...rest] = params;
  let id = rest.join('/');
  try { id = decodeURIComponent(id); } catch { /* malformed %-escape: use as is */ }
  if (sub === 'deck' && id) return renderDeck(root, id);
  if (sub === 'study' && id === 'due') {
    // Replace the URL first so closing the session doesn't restart it.
    history.replaceState(history.state, '', '#/vocab');
    const cleanup = renderList(root);
    if (!startStudy({ due: true })) toast('Nothing is due right now — nice work!', { icon: '🎉' });
    return cleanup;
  }
  if (sub === 'study' && id) {
    if (!cards.getDeck(id)) return renderDeck(root, id); // shows "not found"
    history.replaceState(history.state, '', deckHref(id));
    const cleanup = renderDeck(root, id);
    if (!startStudy({ deckId: id })) toast('No cards to study in this deck yet.', { icon: 'ℹ️' });
    return cleanup;
  }
  return renderList(root);
}

// Redraw when the state changes from elsewhere (sync from another device, PDF snips…), but never
// while a study session or dialog is open or while the user is typing on this page.
function liveRedraw(root, draw) {
  let timer = 0;
  const unsub = subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!root.isConnected) return;
      const ov = document.getElementById('overlay');
      if ((ov && !ov.hidden) || document.querySelector('.modal-backdrop')) return;
      const a = document.activeElement;
      if (a && root.contains(a) && a.matches('input, textarea, select')) return;
      draw();
    }, 400);
  });
  return () => { clearTimeout(timer); unsub(); };
}

export function summary() {
  try {
    const due = cards.dueCards().filter(studyable).length;
    const mine = Object.keys(getState().decks || {}).length;
    const parts = [];
    if (due) parts.push(`${due} due`);
    else {
      const { familiar } = overallStats();
      if (familiar) parts.push(`${plural(familiar, 'word')} familiar`);
    }
    if (mine) parts.push(`${mine} own deck${mine === 1 ? '' : 's'}`);
    if (!parts.length) {
      const b = cards.listDecks().filter(d => d.builtin);
      parts.push(`${b.length} decks · ${b.reduce((a, d) => a + d.count, 0)} words`);
    }
    return parts.join(' · ');
  } catch (e) { console.error(e); return ''; }
}

// ======================================================================
// Deck list
// ======================================================================
function deckTile(d) {
  const p = cards.deckProgress(d.id);
  const fresh = p.total - p.seen;
  const pdf = d.source === 'pdf';
  return `
    <a class="vocab-deck" href="${deckHref(d.id)}">
      <span class="vocab-deck-icon ${pdf ? 'pdf' : ''}" aria-hidden="true" ${d.builtin && DECK_ICONS[d.id] === 'カ' ? 'lang="ja"' : ''}>${pdf ? 'PDF' : d.builtin ? DECK_ICONS[d.id] || '🗂️' : '📝'}</span>
      <span class="vocab-deck-body">
        <span class="vocab-deck-name"><b>${esc(d.name)}</b>${pdf ? '<span class="vocab-badge pdf">PDF</span>' : ''}</span>
        ${d.jp ? `<small lang="ja">${esc(d.jp)}</small>` : ''}
        <span class="vocab-deck-bar"><span class="bar"><i style="width:${p.percent}%"></i></span><small>${p.percent}%</small></span>
        <small class="vocab-deck-meta">${plural(p.total, 'word')}${p.due ? ` · <b class="vocab-due-n">${p.due} due</b>` : ''}${fresh && p.total ? ` · ${fresh} new` : ''}</small>
      </span>
    </a>`;
}

function renderList(root) {
  function draw() {
    const decks = cards.listDecks();
    const builtins = decks.filter(d => d.builtin), mine = decks.filter(d => !d.builtin);
    const due = cards.dueCards().filter(studyable).length;
    const next = due ? null : nextReviewIn();
    const st = overallStats();
    const words = builtins.reduce((a, d) => a + d.count, 0);
    const builtinHTML = `
      <h2 class="section-title">Built-in decks <small class="muted">${builtins.length} decks · ${words} words · beginner (N5)</small></h2>
      <div class="vocab-grid">${builtins.map(deckTile).join('')}</div>`;
    const mineHTML = `
      <div class="vocab-section-head">
        <h2 class="section-title">My decks ${mine.length ? `<small class="muted">${mine.length}</small>` : ''}</h2>
        <div class="vocab-head-btns">
          <button class="btn small secondary" data-act="import">⇪ Import list</button>
          <button class="btn small primary" data-act="new-deck">＋ New deck</button>
        </div>
      </div>
      ${mine.length ? `<div class="vocab-grid">${mine.map(deckTile).join('')}</div>` : `
        <p class="empty-note muted">Make your own deck — for example the word list from your teacher's last lesson.
        Paste it with <b>Import list</b> (one word per line) or add cards one by one.
        Cards you snip from PDFs in <a href="#/materials">Materials</a> show up here too.</p>`}`;

    root.innerHTML = `
      <button class="action-card big review vocab-due" data-act="due" ${due ? '' : 'disabled'}>
        <span class="ac-icon">🔁</span>
        <span class="ac-body"><b>Review due${due ? ` (${due})` : ''}</b>
          <small>${due ? `${plural(due, 'card')} ready to review` : next ? `All caught up — next review in ${fmtIn(next)}` : 'Study a deck to start your reviews'}</small></span>
        ${due ? '<span class="ac-go" aria-hidden="true">→</span>' : ''}
      </button>
      <div class="vocab-stats">
        <div class="stat"><b>${st.seen}</b><span>words started</span></div>
        <div class="stat"><b>${st.familiar}</b><span>familiar</span></div>
        <div class="stat"><b>${st.mastered}</b><span>strong</span></div>
      </div>
      ${mine.length ? mineHTML + builtinHTML : builtinHTML + mineHTML}`;
  }

  root.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'due') { if (!startStudy({ due: true })) { toast('Nothing is due right now.', { icon: '🎉' }); draw(); } }
    if (b.dataset.act === 'new-deck') newDeckDialog();
    if (b.dataset.act === 'import') importDialog({ onDone: draw });
  });
  draw();
  return liveRedraw(root, draw);
}

function newDeckDialog() {
  const m = modal(`
    <h2 class="modal-title">New deck</h2>
    <form class="form">
      <label>Name<input name="deckname" maxlength="80" autocomplete="off" placeholder="e.g. Lesson 3 · food words" required></label>
      <p class="muted small">Tip: got a word list from your teacher? Use <b>Import list</b> to add it in one go.</p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Create</button></div>
    </form>`);
  const form = $('form', m.el);
  const input = form.elements.deckname;
  setTimeout(() => input.focus(), 50);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    const d = cards.createDeck(name);
    checkAchievements();
    m.close();
    location.hash = deckHref(d.id);
  });
}

// Paste/load a word list → new or existing deck.
function importDialog({ deckId = null, onDone } = {}) {
  const mine = cards.listDecks().filter(d => !d.builtin);
  const m = modal(`
    <h2 class="modal-title">Import a word list</h2>
    <form class="form vocab-import">
      <p class="muted small vocab-import-help">One word per line: <code lang="ja">word ; reading ; meaning</code>.
        Tabs, commas or <code>|</code> work too, and the reading is optional (<code lang="ja">先生 ; teacher</code>).
        Readings may be typed in romaji. Copy from your teacher's list, a spreadsheet or a CSV file.</p>
      <label>Words<textarea name="text" rows="7" lang="ja" spellcheck="false" placeholder="水 ; みず ; water&#10;食べる ; たべる ; to eat&#10;先生 ; teacher"></textarea></label>
      <label class="btn ghost small vocab-file">📂 Load a file…<input type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" hidden></label>
      ${deckId ? '' : `
        <label>Add to<select name="dest">
          <option value="">A new deck</option>
          ${mine.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}
        </select></label>
        <label class="vocab-newname">Deck name<input name="deckname" maxlength="80" autocomplete="off" placeholder="e.g. Lesson 3 vocabulary"></label>`}
      <div class="vocab-preview" aria-live="polite"></div>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" data-go disabled>Import</button></div>
    </form>`, { onClose: () => onDone?.() });
  const form = $('form', m.el);
  const { text: textEl, dest, deckname } = form.elements;
  const preview = $('.vocab-preview', m.el);
  const go = $('[data-go]', m.el);
  let parsed = { rows: [], skipped: [] };

  const refresh = () => {
    parsed = parseImport(textEl.value);
    const { rows, skipped } = parsed;
    go.disabled = !rows.length;
    go.textContent = rows.length ? `Import ${plural(rows.length, 'card')}` : 'Import';
    if (dest) form.querySelector('.vocab-newname').hidden = !!dest.value;
    if (!textEl.value.trim()) { preview.innerHTML = ''; return; }
    preview.innerHTML = `
      <p class="small"><b>${rows.length}</b> card${rows.length === 1 ? '' : 's'} found${skipped.length ? ` · <span class="vocab-warn">${skipped.length} line${skipped.length === 1 ? '' : 's'} skipped</span>` : ''}</p>
      ${rows.length ? `<div class="vocab-preview-wrap"><table class="vocab-preview-table">
        <thead><tr><th>Word</th><th>Reading</th><th>Meaning</th></tr></thead>
        <tbody>${rows.slice(0, 5).map(r => `<tr><td lang="ja">${esc(r.front)}</td><td lang="ja">${esc(r.reading)}</td><td>${esc(r.back)}</td></tr>`).join('')}</tbody>
      </table></div>${rows.length > 5 ? `<p class="muted small">…and ${rows.length - 5} more</p>` : ''}` : ''}
      ${skipped.length ? `<details class="vocab-skipped"><summary class="small">Why were lines skipped?</summary><ul class="small">
        ${skipped.slice(0, 20).map(s => `<li>Line ${s.line}: <span lang="ja">${esc(s.text.slice(0, 40))}</span> — ${esc(s.reason)}</li>`).join('')}</ul></details>` : ''}`;
  };
  textEl.addEventListener('input', refresh);
  dest?.addEventListener('change', refresh);
  $('input[type=file]', m.el).addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) { toast('That file is too big for a word list (max 2 MB).', { icon: '⚠️' }); return; }
    try { textEl.value = await file.text(); refresh(); } catch { toast('Could not read that file.', { icon: '⚠️' }); }
    e.target.value = '';
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!parsed.rows.length) return;
    let target = deckId || dest?.value;
    if (!target) { target = cards.createDeck(deckname.value.trim() || 'Imported words').id; checkAchievements(); }
    // Skip words that are already in the deck.
    const k = c => `${c.front}|${c.back}`.toLowerCase();
    const have = new Set(cards.getCards(target).map(k));
    let added = 0, dup = 0;
    for (const r of parsed.rows) {
      if (have.has(k(r))) { dup++; continue; }
      have.add(k(r));
      cards.addCard(target, { front: r.front, reading: r.reading, romaji: r.romaji, back: r.back, notes: r.notes });
      activity('card-created', { source: 'user' });
      added++;
    }
    checkAchievements();
    toast(`Imported ${plural(added, 'card')}${dup ? ` · ${dup} already in the deck` : ''}`, { icon: '📥' });
    const here = location.hash === deckHref(target);
    m.close();
    if (!here) location.hash = deckHref(target);
  });
  setTimeout(() => textEl.focus(), 50);
}

function exportDeck(deck) {
  const list = cards.getCards(deck.id);
  const blob = new Blob(['﻿' + toCSV(list)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (deck.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'deck') + '.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast(`Exported ${plural(list.length, 'card')} as CSV`, { icon: '📤' });
}

// ======================================================================
// One deck
// ======================================================================
function renderDeck(root, id) {
  let query = '';

  function draw() {
    const deck = cards.getDeck(id);
    if (!deck) {
      root.innerHTML = `
        <a class="btn ghost small vocab-back" href="#/vocab">← All decks</a>
        <div class="card empty-state"><span style="font-size:2.4rem">🗂️</span><b>Deck not found</b>
          <p class="muted">It may have been deleted (maybe on another device).</p><a class="btn primary" href="#/vocab">Go to Vocabulary</a></div>`;
      return;
    }
    const p = cards.deckProgress(id);
    const fresh = p.total - p.seen;
    const editable = !deck.builtin;
    const pdf = deck.source === 'pdf';
    const studyLabel = !p.total ? 'Study' : p.due || fresh
      ? `Study · ${[p.due ? `${p.due} due` : '', fresh ? `${Math.min(fresh, MAX_NEW)} new` : ''].filter(Boolean).join(' · ')}`
      : 'Practise again';
    root.innerHTML = `
      <a class="btn ghost small vocab-back" href="#/vocab">← All decks</a>
      <section class="card vocab-head">
        <div class="vocab-head-top">
          <span class="vocab-deck-icon big ${pdf ? 'pdf' : ''}" aria-hidden="true" ${DECK_ICONS[id] === 'カ' ? 'lang="ja"' : ''}>${pdf ? 'PDF' : deck.builtin ? DECK_ICONS[id] || '🗂️' : '📝'}</span>
          <div class="vocab-head-title">
            <h2>${esc(deck.name)}</h2>
            <div class="vocab-head-sub">
              ${deck.jp ? `<span lang="ja">${esc(deck.jp)}</span>` : ''}
              <span class="vocab-badge ${deck.builtin ? 'builtin' : pdf ? 'pdf' : ''}">${deck.builtin ? 'Built-in' : pdf ? 'From a PDF' : 'My deck'}</span>
            </div>
          </div>
        </div>
        <div class="vocab-deck-bar"><span class="bar big"><i style="width:${p.percent}%"></i></span><b>${p.percent}%</b></div>
        <div class="vocab-head-stats">
          <div><b>${p.total}</b><span>words</span></div>
          <div><b>${fresh}</b><span>new</span></div>
          <div class="${p.due ? 'is-due' : ''}"><b>${p.due}</b><span>due</span></div>
          <div><b>${p.mastered}</b><span>strong</span></div>
        </div>
        <button class="btn primary big vocab-study" data-act="study" ${p.total ? '' : 'disabled'}>${esc(studyLabel)}</button>
        <div class="vocab-tools">
          ${editable ? `
            <button class="btn small secondary" data-act="import">⇪ Import list</button>
            <button class="btn small ghost" data-act="rename">Rename</button>` : ''}
          ${pdf && deck.pdfId ? `<a class="btn small ghost" href="#/materials/${encodeURIComponent(deck.pdfId)}">📄 Open PDF</a>` : ''}
          <button class="btn small ghost" data-act="export" ${p.total ? '' : 'disabled'}>⇩ Export CSV</button>
          ${editable ? `<button class="btn small danger ghost" data-act="delete-deck">Delete deck</button>` : ''}
        </div>
        ${deck.builtin ? '<p class="muted small vocab-ro">Built-in decks are read-only. Tap a word to hear it.</p>' : ''}
      </section>
      <section class="vocab-cards">
        <div class="vocab-search-row">
          <input type="search" class="search vocab-search" placeholder="Search ${plural(p.total, 'word')}…" aria-label="Search this deck" value="${esc(query)}">
          ${editable ? '<button class="btn primary" data-act="add">＋ Add card</button>' : ''}
        </div>
        <ul class="vocab-list"></ul>
      </section>`;
    drawList();
  }

  function drawList() {
    const ul = $('.vocab-list', root);
    if (!ul) return;
    const deck = cards.getDeck(id);
    const all = cards.getCards(id);
    const q = toHiragana(query.trim().toLowerCase());
    const qKana = /[a-z]/.test(q) ? romajiToKana(q) : '';
    const list = !q ? all : all.filter(c => {
      const hay = toHiragana(`${c.front} ${c.reading} ${romajiOf(c)} ${c.back} ${c.notes}`.toLowerCase());
      return hay.includes(q) || (qKana && isKanaText(qKana) && toHiragana(c.reading || c.front).includes(qKana));
    });
    if (!all.length) {
      ul.innerHTML = `<li class="empty-note muted">${deck?.builtin ? 'This deck is empty.' : 'No cards yet. Add your first word with <b>＋ Add card</b>, or paste a whole list with <b>Import list</b>.'}</li>`;
      return;
    }
    if (!list.length) { ul.innerHTML = `<li class="empty-note muted">No words match “${esc(query)}”.</li>`; return; }
    ul.innerHTML = list.map(c => {
      const r = srsFor(key(c));
      const word = display(c);
      return `
        <li><button class="vocab-row" data-card="${esc(c.id)}">
          ${c.imageId ? `<img class="vocab-thumb" data-img="${esc(c.imageId)}" alt="">` : ''}
          <span class="vocab-row-text">
            <span class="vocab-row-word">${word ? `<b lang="ja">${esc(word)}</b>` : ''}${c.reading && c.reading !== word ? `<small lang="ja">${esc(c.reading)}</small>` : ''}</span>
            <span class="vocab-row-mean">${esc(c.back) || '<i class="muted">no meaning yet</i>'}</span>
          </span>
          <span class="vocab-m m${r.box}" title="Mastery">${MASTERY_LABELS[r.box]}</span>
        </button></li>`;
    }).join('');
    loadImages(ul);
  }

  root.addEventListener('input', e => {
    if (e.target.matches('.vocab-search')) { query = e.target.value; drawList(); }
  });
  root.addEventListener('click', async e => {
    const row = e.target.closest('.vocab-row');
    if (row) {
      const card = cards.getCard(row.dataset.card);
      if (!card) return draw();
      if (card.builtin) return cardDetail(card);
      return cardEditor(id, card, draw);
    }
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const deck = cards.getDeck(id);
    if (!deck) return draw();
    switch (b.dataset.act) {
      case 'study': if (!startStudy({ deckId: id })) toast('No cards to study in this deck yet.', { icon: 'ℹ️' }); break;
      case 'add': cardEditor(id, null, draw); break;
      case 'import': importDialog({ deckId: id, onDone: draw }); break;
      case 'export': exportDeck(deck); break;
      case 'rename': renameDialog(deck, draw); break;
      case 'delete-deck': {
        const n = deck.count;
        const ok = await confirmDialog(`Delete the deck <b>${esc(deck.name)}</b>${n ? ` and its ${plural(n, 'card')}` : ''}? Their progress will be lost. This can't be undone.`, { ok: 'Delete deck', danger: true });
        if (!ok) return;
        await cards.deleteDeck(id);
        toast(`Deleted “${esc(deck.name)}”`, { icon: '🗑️' });
        location.hash = '#/vocab';
        break;
      }
    }
  });
  draw();
  return liveRedraw(root, draw);
}

function renameDialog(deck, onDone) {
  const m = modal(`
    <h2 class="modal-title">Rename deck</h2>
    <form class="form">
      <label>Name<input name="deckname" maxlength="80" autocomplete="off" value="${esc(deck.name)}" required></label>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div>
    </form>`);
  const form = $('form', m.el);
  const input = form.elements.deckname;
  setTimeout(() => input.select(), 50);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return input.focus();
    cards.renameDeck(deck.id, name);
    m.close();
    onDone();
  });
}

// Read-only detail for built-in words.
function cardDetail(card) {
  const r = srsFor(key(card));
  const acc = r.seen ? Math.round((r.correct / r.seen) * 100) : null;
  const say = sayText(card);
  if (say) speak(say);
  const m = modal(`
    <div class="vocab-detail">
      <button class="vocab-word ${sizeClass(display(card))}" lang="ja" data-say aria-label="Play sound">${rubyHTML(display(card), card.reading)}</button>
      ${romajiOf(card) ? `<div class="vocab-romaji">${esc(romajiOf(card))}</div>` : ''}
      <div class="vocab-meaning">${esc(card.back)}</div>
      ${card.notes ? `<p class="vocab-notes">${esc(card.notes)}</p>` : ''}
      <div class="cd-stats">
        <div><b>${MASTERY_LABELS[r.box]}</b><span>mastery</span></div>
        <div><b>${r.seen}</b><span>seen</span></div>
        <div><b>${acc === null ? '–' : acc + '%'}</b><span>accuracy</span></div>
        <div><b>${r.seen && r.due > Date.now() ? fmtIn(r.due - Date.now()) : r.seen ? 'now' : '–'}</b><span>next review</span></div>
      </div>
      <div class="modal-actions"><button class="btn ghost" data-say>🔊 Listen</button><button class="btn primary" data-close>Close</button></div>
    </div>`);
  $$('[data-say]', m.el).forEach(b => b.addEventListener('click', () => say && speak(say)));
}

// Add (card = null) or edit one of your own cards.
function cardEditor(deckId, card, onDone) {
  let added = 0;
  const m = modal(`
    <div class="vocab-edit-head">
      <h2 class="modal-title">${card ? 'Edit card' : 'Add card'}</h2>
      ${card && sayText(card) ? '<button type="button" class="icon-btn" data-say aria-label="Listen">🔊</button>' : ''}
    </div>
    ${card?.imageId ? `<div class="vocab-edit-img"><img data-img="${esc(card.imageId)}" alt="Picture on this card"></div>` : ''}
    <form class="form vocab-form" novalidate>
      <label>Word <small class="muted">as written (kanji or kana)</small>
        <input name="front" lang="ja" maxlength="120" autocomplete="off" value="${esc(card?.front || '')}" placeholder="e.g. 水"></label>
      <label>Reading <small class="muted">kana — romaji is turned into hiragana</small>
        <input name="reading" lang="ja" maxlength="120" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(card?.reading || '')}" placeholder="e.g. みず or mizu"></label>
      <label>Meaning
        <input name="back" maxlength="200" autocomplete="off" value="${esc(card?.back || '')}" placeholder="e.g. water"></label>
      <label>Notes <small class="muted">optional</small>
        <textarea name="notes" rows="2" maxlength="500" placeholder="Example sentence, ます form, tips…">${esc(card?.notes || '')}</textarea></label>
      <p class="vocab-form-err" role="alert" hidden></p>
      <div class="modal-actions spread">
        <span>${card ? '<button type="button" class="btn danger ghost" data-del>Delete</button>' : '<small class="muted vocab-added" aria-live="polite"></small>'}</span>
        <span><button type="button" class="btn ghost" data-close>${card ? 'Cancel' : 'Done'}</button><button class="btn primary">${card ? 'Save' : 'Add card'}</button></span>
      </div>
    </form>`, { onClose: () => onDone?.() });
  const form = $('form', m.el);
  const err = $('.vocab-form-err', m.el);
  loadImages(m.el);
  $('[data-say]', m.el)?.addEventListener('click', () => speak(sayText(card)));
  let typedRomaji = card?.romaji || '';

  // Romaji typed into the reading field becomes hiragana when you leave it.
  form.reading.addEventListener('blur', () => {
    const v = form.reading.value.trim();
    if (!v || hasJapanese(v)) return;
    const rd = readingFrom(v);
    if (rd && rd.romaji) { form.reading.value = rd.reading; typedRomaji = rd.romaji; }
  });
  form.reading.addEventListener('input', () => { typedRomaji = ''; });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    let front = form.front.value.trim(), reading = form.reading.value.trim();
    const back = form.back.value.trim(), notes = form.notes.value.trim();
    const rd = reading && !hasJapanese(reading) ? readingFrom(reading) : null;
    if (rd?.romaji) { reading = rd.reading; typedRomaji = rd.romaji; }
    if (!front && reading && !card?.imageId) front = reading;
    const fail = (msg, field) => { err.textContent = msg; err.hidden = false; field?.focus(); };
    if (!front && !card?.imageId) return fail('Please enter the Japanese word.', form.front);
    if (!back && !card?.imageId) return fail('Please enter what it means.', form.back);
    if (reading && !isKanaText(reading)) return fail('The reading should be in hiragana/katakana (or romaji).', form.reading);
    err.hidden = true;
    const fields = { front, reading, back, notes, romaji: typedRomaji };
    if (card) {
      cards.updateCard(card.id, fields);
      m.close();
      return;
    }
    cards.addCard(deckId, { ...fields, imageId: null });
    activity('card-created', { source: 'user' });
    checkAchievements();
    added++;
    $('.vocab-added', m.el).textContent = `✓ ${plural(added, 'card')} added`;
    form.reset();
    typedRomaji = '';
    form.front.focus();
  });
  $('[data-del]', m.el)?.addEventListener('click', async () => {
    const ok = await confirmDialog('Delete this card? Its progress will be lost.', { ok: 'Delete', danger: true });
    if (!ok) return;
    await cards.deleteCard(card.id);
    m.close();
  });
  setTimeout(() => (card ? form.back : form.front).focus({ preventScroll: true }), 60);
}

// ======================================================================
// Study session
// ======================================================================
// Which cards to study: due reviews first, a few new words, then (if there's room) the weakest
// not-yet-due cards as extra practice so a deck can always be studied.
function buildPlan({ deckId = null, due = false }, length) {
  const now = Date.now();
  const R = c => srsFor(key(c));
  const byDue = (a, b) => R(a).due - R(b).due;
  const ok = c => studyable(c) && usableHere(c);
  if (due) return cards.dueCards().filter(ok).sort(byDue).slice(0, length).map(card => ({ card, isNew: false }));
  const all = cards.getCards(deckId).filter(ok);
  const dueList = all.filter(c => R(c).seen && R(c).due <= now).sort(byDue).slice(0, length);
  let room = length - dueList.length;
  const fresh = all.filter(c => !R(c).seen).slice(0, Math.max(0, Math.min(room, MAX_NEW)));
  room -= fresh.length;
  const extra = room > 0 ? all.filter(c => R(c).seen && R(c).due > now).sort((a, b) => (R(a).box - R(b).box) || byDue(a, b)).slice(0, room) : [];
  // Reviews shuffled; new words spread out between them.
  const base = shuffle([...dueList, ...extra]).map(card => ({ card, isNew: false }));
  const gap = fresh.length ? Math.floor(base.length / (fresh.length + 1)) : 0;
  const out = base.slice(0, gap);
  let b = gap;
  for (const card of fresh) { out.push({ card, isNew: true }); out.push(...base.slice(b, b + gap)); b += gap; }
  out.push(...base.slice(b));
  return out;
}

// opts: { deckId } | { due: true }. Returns false if there was nothing to study.
function startStudy(opts) {
  const length = Math.max(5, Number(getState().settings.sessionLength) || 20);
  const first = buildPlan(opts, length);
  if (!first.length) return false;
  // Find out early which pictures this device doesn't have (cards synced from another device).
  for (const { card } of first) {
    if (card.imageId && !imgMissing.has(card.imageId)) {
      cards.getImageURL(card.imageId).then(u => { if (!u) imgMissing.add(card.imageId); }).catch(() => {});
    }
  }

  let run = null, closed = false;
  const sess = openSession({ confirmClose: () => !!run && run.asked > 0 && !run.finished, onClose: () => { closed = true; } });
  const alive = () => !closed && sess.stage.isConnected;
  const sib = new Map();
  const siblings = deckId => {
    if (!sib.has(deckId)) sib.set(deckId, cards.getCards(deckId).filter(c => !c.imageId && c.back && display(c)));
    return sib.get(deckId);
  };
  const autoSpeak = () => getState().settings.autoSpeak;

  function begin(items) {
    run = {
      queue: items.map(x => ({ ...x, tries: 0 })), asked: 0, correct: 0, combo: 0, bestCombo: 0, xp: 0,
      times: [], wrong: new Map(), studied: new Set(), introduced: new Set(),
      newTotal: items.filter(x => x.isNew).length, finished: false, q: null,
    };
    sess.setXP(0);
    sess.setCombo(0);
    next();
  }
  const progress = () => sess.setProgress(run.asked / Math.max(1, run.asked + run.queue.length));
  function next() {
    if (!alive()) return;
    progress();
    if (!run.queue.length) return finish();
    const item = run.queue.shift();
    if (item.isNew && !run.introduced.has(item.card.id)) { run.introduced.add(item.card.id); return intro(item); }
    ask(item);
  }
  const requeue = (item, gap, patch) => run.queue.splice(Math.min(gap, run.queue.length), 0, { ...item, ...patch });

  // ---------- distractors & question type ----------
  const backKey = c => String(c.back || '').trim().toLowerCase();
  const dispKey = c => toHiragana(display(c)).trim();
  function distractors(card, reverse) {
    const out = [], used = new Set([reverse ? dispKey(card) : backKey(card)]);
    for (const c of shuffle(siblings(card.deck))) {
      if (c.id === card.id) continue;
      const k = reverse ? dispKey(c) : backKey(c);
      if (!k || used.has(k)) continue;
      if (backKey(c) === backKey(card) || dispKey(c) === dispKey(card)) continue; // would be a second right answer
      used.add(k);
      out.push(c);
      if (out.length === 3) break;
    }
    return out;
  }
  function pickMode(item, box, dm, dr, canType, long) {
    if (hasPicHere(item.card)) return 'flip';
    const canMC = dm.length === 3, canRMC = dr.length === 3 && !!display(item.card);
    if (item.isNew && !item.reinforced && !item.tries) return canMC ? 'mc' : 'flip';
    const w = box <= 1 ? { mc: 3, rmc: 1, type: 0.6, flip: 1 }
      : box <= 3 ? { mc: 1.5, rmc: 2, type: 2, flip: 1 }
        : { mc: 0.6, rmc: 1.5, type: 3, flip: 1.5 };
    if (!canMC) w.mc = 0;
    if (!canRMC) w.rmc = 0;
    if (!canType) w.type = 0; else if (long) w.type *= 0.4;
    if (item.lastMode && Object.values(w).filter(Boolean).length > 1) w[item.lastMode] *= 0.3; // vary retries
    const total = Object.values(w).reduce((a, b) => a + b, 0);
    if (!total) return 'flip';
    let r = Math.random() * total;
    for (const [m, x] of Object.entries(w)) { r -= x; if (r <= 0) return m; }
    return 'flip';
  }

  function ask(item) {
    const card = item.card, box = srsFor(key(card)).box;
    if (!usableHere(card)) { run.q = null; return next(); } // picture-only card whose picture isn't on this device
    const target = card.reading || card.front;
    const canType = isKanaText(target);
    const pic = hasPicHere(card);
    const dm = pic ? [] : distractors(card, false);
    const dr = pic ? [] : distractors(card, true);
    const mode = pickMode(item, box, dm, dr, canType, [...looseKana(target)].length > 10);
    const q = { item, card, box, mode, shownAt: Date.now(), done: false };
    run.q = q;
    sess.setKeys(null);
    if (mode === 'mc' || mode === 'rmc') askChoice(q, mode === 'mc' ? dm : dr);
    else if (mode === 'type') askType(q);
    else askFlip(q);
  }

  // ---------- grading (XP, SRS, events) ----------
  function grade(q, ok, { self = false, spoken = false } = {}) {
    if (q.done) return;
    q.done = true;
    const card = q.card, ms = Date.now() - q.shownAt;
    run.asked++;
    run.studied.add(card.id);
    recordAnswer(key(card), ok, self ? 0 : ms);
    const st = getState().stats;
    if (ok) {
      run.correct++;
      run.combo++;
      run.bestCombo = Math.max(run.bestCombo, run.combo);
      if (!self) run.times.push(ms);
      const gain = 1 + (run.combo >= 10 ? 1 : 0);
      run.xp += gain;
      if (q.mode === 'type') st.typingCorrect = (st.typingCorrect || 0) + 1;
      if (run.combo % 10 === 0) sfx.combo(); else sfx.correct();
      buzz(10);
      addXP(gain, 'vocab');
      // New words come back once more later in the session.
      if (q.item.isNew && !q.item.reinforced) requeue(q.item, 4 + ((Math.random() * 3) | 0), { reinforced: true, lastMode: q.mode });
    } else {
      run.combo = 0;
      run.wrong.set(card.id, card);
      if (q.item.tries < 2) requeue(q.item, 2 + ((Math.random() * 3) | 0), { tries: q.item.tries + 1, lastMode: q.mode });
      sfx.wrong();
      buzz([30, 40, 30]);
    }
    st.bestCombo = Math.max(st.bestCombo || 0, run.combo);
    save();
    activity('answer', { kind: 'vocab', correct: ok });
    sess.setXP(run.xp);
    sess.setCombo(run.combo);
    if (!spoken && autoSpeak() && sayText(card)) speak(sayText(card));
  }
  const after = (q, ok, delay = 900) => {
    if (ok) setTimeout(() => { if (alive() && run.q === q) next(); }, delay);
    else continueButton(sess, next);
  };

  // ---------- pieces of HTML ----------
  const wordHTML = (c, furigana) => {
    const w = display(c);
    return `<div class="vocab-word ${sizeClass(w)}" lang="ja">${furigana ? rubyHTML(w, c.reading) : esc(w)}</div>`;
  };
  const answerHTML = c => {
    const w = display(c), rom = romajiOf(c);
    return `
      <div class="vocab-answer">
        ${w ? `<span class="vocab-answer-word" lang="ja">${rubyHTML(w, c.reading)}</span>` : ''}
        ${rom ? `<span class="vocab-romaji">${esc(rom)}</span>` : ''}
        ${c.back ? `<span class="vocab-meaning">${esc(c.back)}</span>` : ''}
        ${!w && !c.back ? '<span class="muted small">No answer written on this card yet — add one in the deck.</span>' : ''}
      </div>`;
  };
  const sayBtn = c => (sayText(c) ? '<button type="button" class="icon-btn vocab-say" aria-label="Listen">🔊</button>' : '');
  const wireSay = c => $$('.vocab-say', sess.stage).forEach(b => b.addEventListener('click', () => speak(sayText(c))));

  // ---------- new word intro ----------
  function intro(item) {
    const c = item.card, rom = romajiOf(c);
    const n = run.introduced.size;
    sess.stage.innerHTML = `
      <div class="intro vocab-intro">
        <p class="eyebrow">New word ${n} of ${run.newTotal}</p>
        <div class="intro-card vocab-intro-card">
          ${c.imageId ? `<img class="vocab-img" data-img="${esc(c.imageId)}" alt="Picture of the word">` : ''}
          ${display(c) ? wordHTML(c, true) : ''}
          ${c.reading && c.reading !== display(c) ? `<div class="vocab-reading" lang="ja">${esc(c.reading)}</div>` : ''}
          ${rom ? `<div class="vocab-romaji">${esc(rom)}</div>` : ''}
          <div class="vocab-meaning">${esc(c.back)}</div>
          ${c.notes ? `<p class="vocab-notes">${esc(c.notes)}</p>` : ''}
          ${sayText(c) ? '<button type="button" class="btn ghost small vocab-say">🔊 Listen</button>' : ''}
        </div>
        <button class="btn primary big intro-next">Got it</button>
      </div>`;
    loadImages(sess.stage);
    wireSay(c);
    const go = () => { sess.setKeys(null); ask(item); };
    $('.intro-next', sess.stage).addEventListener('click', go);
    sess.setKeys(e => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); go(); }
      else if ((e.key === 's' || e.key === 'r') && sayText(c)) speak(sayText(c));
    });
    if (autoSpeak() && sayText(c)) setTimeout(() => { if (alive()) speak(sayText(c)); }, 250);
  }

  // ---------- multiple choice (word → meaning, meaning → word) ----------
  function askChoice(q, wrongs) {
    const c = q.card, reverse = q.mode === 'rmc';
    const furigana = q.box < 3;
    const opts = shuffle([c, ...wrongs]);
    const label = o => {
      if (!reverse) return `<span class="choice-label">${esc(o.back)}</span>`;
      const w = display(o);
      return `<span class="choice-label" lang="ja">${esc(w)}</span>${furigana && o.reading && o.reading !== w ? `<small class="vocab-choice-sub" lang="ja">${esc(o.reading)}</small>` : ''}`;
    };
    sess.stage.innerHTML = `
      <div class="q vocab-q">
        <p class="eyebrow">${reverse ? 'Which word means this?' : 'What does this mean?'}</p>
        <div class="q-card">
          ${reverse ? `<div class="vocab-q-en">${esc(c.back)}</div>` : wordHTML(c, furigana)}
          <div class="q-reveal"></div>
        </div>
        <div class="choices ${reverse ? 'vocab-choices-ja' : 'vocab-choices-en'}">
          ${opts.map((o, i) => `<button class="choice" data-i="${i}"><span class="key">${i + 1}</span>${label(o)}</button>`).join('')}
        </div>
      </div>`;
    const buttons = $$('.choice', sess.stage);
    const choose = btn => {
      if (q.done) return;
      const ok = opts[+btn.dataset.i].id === c.id;
      grade(q, ok);
      buttons.forEach(b => { b.disabled = true; if (opts[+b.dataset.i].id === c.id) b.classList.add('correct'); });
      if (!ok) btn.classList.add('wrong');
      $('.q-card', sess.stage).classList.add(ok ? 'is-correct' : 'is-wrong');
      $('.q-reveal', sess.stage).innerHTML = answerHTML(c);
      sess.setKeys(null);
      after(q, ok, 1100);
    };
    buttons.forEach(b => b.addEventListener('click', () => choose(b)));
    sess.setKeys(e => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= buttons.length) choose(buttons[n - 1]);
    });
  }

  // ---------- typing (romaji or kana) ----------
  function askType(q) {
    const c = q.card, target = c.reading || c.front;
    const produce = !hasKanji(display(c)) && q.box >= 3; // kana words you know well: English → Japanese
    sess.stage.innerHTML = `
      <div class="q vocab-q">
        <p class="eyebrow">${produce ? 'Type it in Japanese' : 'Type the reading'}</p>
        <div class="q-card">
          ${produce ? `<div class="vocab-q-en">${esc(c.back)}</div>` : `${wordHTML(c, false)}<div class="vocab-hint">${esc(c.back)}</div>`}
          <div class="q-reveal"></div>
        </div>
        <form class="type-form" autocomplete="off">
          <input class="type-input vocab-type-input" type="text" lang="ja" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"
            placeholder="romaji or かな" aria-label="Reading in romaji or kana">
          <div class="vocab-type-preview" lang="ja" aria-live="polite"></div>
          <div class="type-actions">
            <button type="button" class="btn ghost skip">I don't know</button>
            <button type="submit" class="btn primary">Check</button>
          </div>
        </form>
      </div>`;
    const input = $('.type-input', sess.stage), form = $('.type-form', sess.stage), pv = $('.vocab-type-preview', sess.stage);
    const resolve = (ok, close = false) => {
      if (q.done) return;
      grade(q, ok);
      input.readOnly = true;
      input.classList.add(ok ? 'correct' : 'wrong');
      $('.q-card', sess.stage).classList.add(ok ? 'is-correct' : 'is-wrong');
      $('.q-reveal', sess.stage).innerHTML = `${close ? `<p class="vocab-close">Almost perfect — watch the long vowel:</p>` : ''}${answerHTML(c)}`;
      form.querySelector('.type-actions').hidden = true;
      pv.hidden = true;
      after(q, ok && !close, 1000); // a near miss waits for Continue so the spelling can be read
    };
    // Live preview + auto-accept an exact answer. Not while a Japanese IME is still composing
    // (the text isn't final yet); compositionend re-runs the check.
    const live = e => {
      if (q.done || e?.isComposing) return;
      const v = input.value.trim();
      const latin = /[a-z]/i.test(v);
      const res = checkTyped(v, target, c.romaji);
      pv.textContent = latin && res.kana ? `→ ${res.kana}` : '';
      if (res.ok && !res.close) resolve(true);
    };
    input.addEventListener('input', live);
    input.addEventListener('compositionend', () => live());
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (q.done || !input.value.trim()) return;
      const res = checkTyped(input.value, target, c.romaji);
      resolve(res.ok, res.close);
    });
    $('.skip', sess.stage).addEventListener('click', () => resolve(false));
    setTimeout(() => { if (!q.done) input.focus({ preventScroll: true }); }, 60);
  }

  // ---------- flip card with self-grade (the only mode for picture cards) ----------
  function askFlip(q) {
    const c = q.card;
    const furigana = false;
    const pic = hasPicHere(c);
    sess.stage.innerHTML = `
      <div class="q vocab-q">
        <p class="eyebrow">${pic ? 'What is this?' : 'Do you know this word?'}</p>
        <div class="q-card vocab-flip">
          ${pic ? `<img class="vocab-img" data-q data-img="${esc(c.imageId)}" alt="Card picture">` : wordHTML(c, furigana)}
          <div class="vocab-flip-back" hidden>
            ${answerHTML(c)}
            ${c.notes ? `<p class="vocab-notes">${esc(c.notes)}</p>` : ''}
            ${sayBtn(c)}
          </div>
        </div>
        <button class="btn primary big vocab-show">Show answer</button>
        <div class="vocab-grade" hidden>
          <button class="btn danger big" data-g="0">✗ Again <small class="vocab-k">1</small></button>
          <button class="btn success big" data-g="1">✓ Good <small class="vocab-k">2</small></button>
        </div>
      </div>`;
    // The picture turned out to be missing here (card synced from another device): ask the word instead,
    // or skip a picture-only card rather than make the learner grade a blank placeholder.
    loadImages(sess.stage, img => {
      if (!alive() || run.q !== q || q.done) return;
      if (usableHere(c)) {
        img.outerHTML = wordHTML(c, furigana);
        const eb = $('.eyebrow', sess.stage);
        if (eb) eb.textContent = 'Do you know this word?';
      } else {
        q.done = true;
        sess.setKeys(null);
        next();
      }
    });
    wireSay(c);
    const showBtn = $('.vocab-show', sess.stage), gradeBox = $('.vocab-grade', sess.stage);
    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      $('.vocab-flip-back', sess.stage).hidden = false;
      showBtn.hidden = true;
      gradeBox.hidden = false;
      if (autoSpeak() && sayText(c)) speak(sayText(c));
      $('[data-g="1"]', sess.stage).focus({ preventScroll: true });
    };
    const rate = ok => {
      if (!shown || q.done) return;
      grade(q, ok, { self: true, spoken: true });
      sess.setKeys(null);
      $('.q-card', sess.stage).classList.add(ok ? 'is-correct' : 'is-wrong');
      gradeBox.querySelectorAll('button').forEach(b => { b.disabled = true; });
      setTimeout(() => { if (alive() && run.q === q) next(); }, ok ? 350 : 600);
    };
    showBtn.addEventListener('click', show);
    $('.vocab-flip', sess.stage).addEventListener('click', e => { if (!e.target.closest('button')) show(); });
    gradeBox.addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) rate(b.dataset.g === '1'); });
    sess.setKeys(e => {
      if (!shown) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } return; }
      if (e.key === '1' || e.key === 'ArrowLeft') rate(false);
      else if (e.key === '2' || e.key === 'ArrowRight') rate(true);
      else if ((e.key === ' ' || e.key === 'Enter') && !e.target.closest?.('button')) { e.preventDefault(); rate(true); } // focused button: native click
    });
    showBtn.focus({ preventScroll: true });
  }

  // ---------- results ----------
  function finish() {
    run.finished = true;
    sess.setKeys(null);
    sess.setProgress(1);
    const perfect = run.asked > 0 && run.correct === run.asked;
    const st = getState().stats;
    st.sessions++;
    if (perfect) st.perfectSessions++;
    save();
    activity('session', { kind: 'vocab', questions: run.asked, correct: run.correct, perfect });
    let bonus = 0;
    if (run.asked >= MIN_BONUS_QUESTIONS) {
      bonus = 5 + (perfect ? 5 : 0);
      run.xp += bonus;
      addXP(bonus, 'session');
    }
    sess.setXP(run.xp);
    const avgMs = run.times.length ? Math.round(run.times.reduce((a, b) => a + b, 0) / run.times.length) : 0;
    checkAchievements({ sessionDone: true, questions: run.asked, avgMs, timed: run.times.length });
    const acc = run.asked ? Math.round((run.correct / run.asked) * 100) : 0;
    const wrong = [...run.wrong.values()];
    const learned = run.introduced.size;
    const cheer = perfect ? ['完璧！', 'Perfect!'] : acc >= 85 ? ['すごい！', 'Great job!'] : acc >= 60 ? ['いいね！', 'Nice work!'] : ['がんばって！', 'Keep going!'];
    const notes = [];
    if (perfect && bonus) notes.push('✨ Perfect session bonus +5 XP');
    if (learned) notes.push(`🌱 ${plural(learned, 'new word')} learned`);
    const more = opts.due ? cards.dueCards().filter(studyable).length > 0 : true;
    const actions = [];
    if (wrong.length) actions.push({ label: 'Practise mistakes', cls: 'secondary', onClick: () => begin(wrong.map(card => ({ card, isNew: false }))) });
    if (more) actions.push({ label: opts.due ? 'Review more' : 'Keep going', cls: 'ghost', onClick: () => { const p = buildPlan(opts, length); if (p.length) begin(p); else sess.close(); } });
    actions.push({ label: 'Done', cls: 'primary', onClick: () => sess.close() });
    sess.showResults({
      title: cheer,
      stats: [
        { value: `${acc}%`, label: 'accuracy' },
        { value: `+${run.xp}`, label: 'XP' },
        { value: String(run.studied.size), label: run.studied.size === 1 ? 'word' : 'words' },
        { value: String(run.bestCombo), label: 'best combo' },
      ],
      note: notes.join('<br>'),
      review: wrong.map(c => ({ big: display(c) || '🖼️', small: c.back || c.reading, onClick: () => sayText(c) && speak(sayText(c)) })),
      actions,
      celebrate: perfect || acc >= 90,
    });
  }

  begin(first);
  return true;
}
