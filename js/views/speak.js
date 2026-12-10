// Speak: pronunciation practice.
//  - Mic check: the browser's speech recognition (Web Speech API, ja-JP) turns what you say into text,
//    which is compared with the target (kana-normalised, kanji-aware, fuzzy).
//  - Shadowing: listen (TTS) → repeat out loud → grade yourself. Works everywhere, also offline.
// State: state.speak = { attempts, correct, words: { [targetText]: bestScore 0..1 }, updatedAt }.
import { getState, save } from '../store.js';
import { addXP, recordAnswer, srsFor, checkAchievements, registerAchievements, activity } from '../gamify.js';
import { esc, shuffle, sfx, buzz, speak as tts, toast } from '../ui.js';
import { openSession, continueButton } from '../overlay.js';
import { listDecks, getCards, allCards, srsKey } from '../cards.js';
import { SENTENCES } from '../data/reading.js';

// =====================================================================================
// Pure logic (no DOM) — normalisation, kana conversion, scoring. Exported for unit tests.
// =====================================================================================

export const PASS = 0.8;          // similarity needed to count as correct
export const MAX_TRIES = 3;       // mic tries per item before the answer is shown

// Punctuation, symbols and whitespace ignored when comparing (applied after NFKC, so full-width
// forms like ！？（） are already folded to ASCII). The long-vowel mark ー is kept on purpose.
const PUNCT_RE = /[\s　、。，．,.!?¡¿・･「」『』【】〔〕［］[\](){}｛｝<>＜＞〈〉《》"'“”‘’`´…‥〜～~:;：；\-‐‑–—_/\\|｜*＊#＃♪♫☆★○●◎◯※]/g;
const KANJI_RE = /[㐀-䶿一-鿿豈-﫿々〆〇]/;
const JA_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿々〇ｦ-ﾟ]/;
const KANA_ONLY_RE = /^[぀-ゟー]+$/;

export const hasKanji = s => KANJI_RE.test(String(s ?? ''));

// Katakana → hiragana (ァ..ヶ map 1:1 by an offset of 0x60). ー is left alone.
export function kataToHira(s) {
  return String(s ?? '')
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/ヽ/g, 'ゝ').replace(/ヾ/g, 'ゞ');
}

// Comparable form: NFKC, lower case, no spaces/punctuation, hiragana. Homophone kana are folded
// (ぢ=じ, づ=ず, を=お) because a recogniser cannot hear the difference.
export function normKana(s) {
  return kataToHira(String(s ?? '').normalize('NFKC').toLowerCase().replace(PUNCT_RE, ''))
    .replace(/ぢ/g, 'じ').replace(/づ/g, 'ず').replace(/を/g, 'お');
}

// ー → the kana that spells the long vowel after the kana before it, the way hiragana writes it
// (こーひー → こうひい, けーき → けいき, らーめん → らあめん), so ー and spelled-out vowels compare equal.
const VOWEL_OF = {};
for (const [v, cs] of [
  ['あ', 'あかがさざただなはばぱまやらわぁゃゎゕ'], ['い', 'いきぎしじちぢにひびぴみりぃ'],
  ['う', 'うくぐすずつづぬふぶぷむゆるぅゅゔ'], ['い', 'えけげせぜてでねへべぺめれぇゖ'],
  ['う', 'おこごそぞとどのほぼぽもよろをぉょ'],
]) for (const c of cs) VOWEL_OF[c] = v;

export function expandChoon(s) {
  let out = '';
  for (const c of String(s ?? '')) {
    if (c === 'ー') { const v = VOWEL_OF[[...out].pop()]; if (v) out += v; } // dropped after ん/っ/kanji
    else out += c;
  }
  return out;
}

export const normCmp = s => expandChoon(normKana(s));

export function levenshtein(a, b) {
  const x = [...String(a ?? '')], y = [...String(b ?? '')];
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

// 0..1 — 1 means identical.
export function similarity(a, b) {
  const la = [...String(a ?? '')].length, lb = [...String(b ?? '')].length;
  if (!la || !lb) return 0;
  return 1 - levenshtein(a, b) / Math.max(la, lb);
}

// Arabic numerals → kana (recognisers often write 3 or 3時 instead of さん / さんじ).
const DIG = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
function under10k(n) {
  const th = Math.floor(n / 1000), h = Math.floor(n / 100) % 10, t = Math.floor(n / 10) % 10, o = n % 10;
  let out = '';
  if (th) out += th === 1 ? 'せん' : th === 3 ? 'さんぜん' : th === 8 ? 'はっせん' : DIG[th] + 'せん';
  if (h) out += h === 1 ? 'ひゃく' : h === 3 ? 'さんびゃく' : h === 6 ? 'ろっぴゃく' : h === 8 ? 'はっぴゃく' : DIG[h] + 'ひゃく';
  if (t) out += (t === 1 ? '' : DIG[t]) + 'じゅう';
  if (o) out += DIG[o];
  return out;
}
export function numToKana(str) {
  const s = String(str ?? '');
  if (!/^\d+$/.test(s)) return s;
  if (s.length > 8 || (s.length > 1 && s[0] === '0')) return [...s].map(d => (d === '0' ? 'ぜろ' : DIG[+d])).join('');
  const n = +s;
  if (n === 0) return 'ぜろ';
  const man = Math.floor(n / 10000);
  return (man ? under10k(man) + 'まん' : '') + under10k(n % 10000);
}

// Arabic numerals → kanji numerals (7 → 七, 12 → 十二, 300 → 三百) so counter words with irregular
// readings (七時 しちじ, 二人 ふたり, 三日 みっか) can be looked up like any kanji word.
const KDIG = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
function kanjiUnder10k(n) {
  const th = Math.floor(n / 1000), h = Math.floor(n / 100) % 10, t = Math.floor(n / 10) % 10, o = n % 10;
  const unit = (d, u) => (d ? (d > 1 ? KDIG[d] : '') + u : '');
  return unit(th, '千') + unit(h, '百') + unit(t, '十') + KDIG[o];
}
export function numToKanji(str) {
  const s = String(str ?? '');
  if (!/^\d+$/.test(s) || s.length > 8 || (s.length > 1 && s[0] === '0')) return s;
  const n = +s;
  if (n === 0) return '〇';
  const man = Math.floor(n / 10000);
  return (man ? kanjiUnder10k(man) + '万' : '') + kanjiUnder10k(n % 10000);
}

// Words a recogniser tends to write in kanji although beginners (and our decks) write them in kana.
// Value = reading or list of possible readings (most likely first). Item-specific readings
// (sentence parts, card front → reading) are added on top of this per item.
export const COMMON_READINGS = {
  '私': ['わたし', 'わたくし'], '僕': 'ぼく', '俺': 'おれ', '貴方': 'あなた', '彼': 'かれ', '彼女': 'かのじょ',
  '皆さん': 'みなさん', '皆': ['みな', 'みんな'],
  '今日は': ['こんにちは', 'きょうは'], '今晩は': 'こんばんは', '今日': 'きょう', '今晩': 'こんばん', '今朝': 'けさ',
  '今': 'いま', '明日': ['あした', 'あす'], '昨日': 'きのう', '毎日': 'まいにち', '今年': 'ことし', '今週': 'こんしゅう',
  '来週': 'らいしゅう', '先週': 'せんしゅう', '今度': 'こんど', '朝': 'あさ', '昼': 'ひる', '夜': 'よる', '晩': 'ばん',
  'お早う': 'おはよう', '有難う': 'ありがとう', '有り難う': 'ありがとう', '御免なさい': 'ごめんなさい',
  'ご免なさい': 'ごめんなさい', '御免': 'ごめん', '済みません': 'すみません', '宜しく': 'よろしく',
  'お願い': 'おねがい', '願い': 'ねがい', '頂きます': 'いただきます', '戴きます': 'いただきます',
  '御馳走様': 'ごちそうさま', 'ご馳走様': 'ごちそうさま', '下さい': 'ください', '失礼': 'しつれい',
  'お休みなさい': 'おやすみなさい', '休み': 'やすみ', '行って来ます': 'いってきます', '行ってきます': 'いってきます',
  '行ってらっしゃい': 'いってらっしゃい', '只今': 'ただいま', 'お帰りなさい': 'おかえりなさい', '帰り': 'かえり',
  '初めまして': 'はじめまして', '始めまして': 'はじめまして', 'お疲れ様': 'おつかれさま', '疲れ': 'つかれ',
  '様': 'さま', 'お目出度う': 'おめでとう', '御目出度う': 'おめでとう', '誕生日': 'たんじょうび', '邪魔': 'じゃま',
  '頑張': 'がんば', '気を付けて': 'きをつけて', '結構': 'けっこう', '大変': 'たいへん',
  '元気': 'げんき', '大丈夫': 'だいじょうぶ', '本当': 'ほんとう', '上手': 'じょうず', '下手': 'へた',
  '先生': 'せんせい', '学生': 'がくせい', '学校': 'がっこう', '大学': 'だいがく', '教室': 'きょうしつ',
  '日本語': 'にほんご', '日本': ['にほん', 'にっぽん'], '英語': 'えいご', '言葉': 'ことば', '名前': 'なまえ',
  '友達': 'ともだち', '家族': 'かぞく', '子供': 'こども', '男': 'おとこ', '女': 'おんな', '人': ['ひと', 'じん', 'にん'],
  '質問': 'しつもん', '宿題': 'しゅくだい', '教科書': 'きょうかしょ', '練習': 'れんしゅう', '答え': 'こたえ',
  '意味': 'いみ', '勉強': 'べんきょう', '休憩': 'きゅうけい', '始め': 'はじめ', '終わり': 'おわり',
  '何時': 'なんじ', '何人': ['なんにん', 'なにじん'], '何歳': 'なんさい', '何': ['なに', 'なん'], '誰': 'だれ', '何処': 'どこ',
  '水': 'みず', 'お茶': 'おちゃ', '茶': 'ちゃ', '本': 'ほん', '猫': 'ねこ', '犬': 'いぬ', '車': 'くるま', '雨': 'あめ',
  '天気': 'てんき', '山': 'やま', '川': 'かわ', '花': 'はな', '仕事': 'しごと', '会社': 'かいしゃ', '電車': 'でんしゃ',
  '駅': 'えき', '家': ['いえ', 'うち'], '部屋': 'へや', '店': 'みせ', 'お手洗い': 'おてあらい', '手洗い': 'てあらい',
  '好き': 'すき', '大好き': 'だいすき', '嫌い': 'きらい', '美味しい': 'おいしい', '可愛い': 'かわいい',
  '綺麗': 'きれい', '面白い': 'おもしろい', '楽しい': 'たのしい', '暑い': 'あつい', '寒い': 'さむい',
  '大きい': 'おおきい', '小さい': 'ちいさい', '新しい': 'あたらしい', '古い': 'ふるい', '高い': 'たかい',
  '安い': 'やすい', '良い': ['いい', 'よい'], '悪い': 'わるい', '凄い': 'すごい', '静か': 'しずか', '同じ': 'おなじ',
  '違い': 'ちがい', '一寸': 'ちょっと', '少し': 'すこし', '沢山': 'たくさん', '早く': 'はやく',
  '分かり': 'わかり', '分かっ': 'わかっ', '分から': 'わから', '解り': 'わかり', '判り': 'わかり',
  '出来': 'でき', '御座います': 'ございます', '致します': 'いたします', '食べ': 'たべ', '飲み': 'のみ', '飲ん': 'のん',
  '行き': 'いき', '来ます': 'きます', '読み': 'よみ', '読ん': 'よん', '書き': 'かき', '話し': 'はなし',
  '聞き': 'きき', '聞い': 'きい', '聞こえ': 'きこえ', '見ます': 'みます', '見て': 'みて', '起き': 'おき', '寝': 'ね',
  '前': 'まえ', '次': 'つぎ', '後': ['あと', 'うしろ', 'ご'], '先': 'さき',
  '時間': 'じかん', '時': ['じ', 'とき'], '分': ['ふん', 'ぷん'], '半': 'はん', '円': 'えん', '年': ['ねん', 'とし'],
  '月': ['がつ', 'げつ', 'つき'], '曜日': 'ようび', '日': ['にち', 'ひ', 'び', 'か'], '歳': 'さい', '才': 'さい',
  '度': ['ど', 'たび'], '一度': 'いちど', '何時間': 'なんじかん', '何分': 'なんぷん', '何月': 'なんがつ', '何日': 'なんにち',
  '何年': 'なんねん', '何本': 'なんぼん', '何回': 'なんかい', '今月': 'こんげつ', '来月': 'らいげつ', '先月': 'せんげつ',
  '言い': 'いい', '言っ': 'いっ', '言う': 'いう', '待っ': 'まっ', '待ち': 'まち', '書い': 'かい', '書く': 'かく',
  '遅れ': 'おくれ', '致し': 'いたし', '行っ': 'いっ', '行く': 'いく', '来て': 'きて', '買い': 'かい', '買っ': 'かっ',
  '帰っ': 'かえっ', '帰る': 'かえる', '教え': 'おしえ', '知っ': 'しっ', '知り': 'しり', '会い': 'あい', '休ん': 'やすん',
  '物': 'もの', 'ご飯': 'ごはん', '御飯': 'ごはん',
  // Kana words from the beginner sentences / decks that recognisers usually write in kanji.
  '海': 'うみ', '空': 'そら', '青': 'あお', '青い': 'あおい', '赤': 'あか', '赤い': 'あかい', '白い': 'しろい', '黒い': 'くろい',
  '春': 'はる', '夏': 'なつ', '秋': 'あき', '冬': 'ふゆ', '暑い': 'あつい', '熱い': 'あつい', '寿司': 'すし', '鮨': 'すし',
  '傘': 'かさ', '椅子': 'いす', 'お菓子': 'おかし', '菓子': 'かし', '素敵': 'すてき', '助け': 'たすけ', '幾ら': 'いくら',
  '左様なら': 'さようなら', '降っ': 'ふっ', '降り': 'ふり', '降る': 'ふる', '忘れ': 'わすれ', '浴び': 'あび',
  '弾き': 'ひき', '弾く': 'ひく', '来まし': 'きまし', '来た': 'きた', '来ない': 'こない', '田中': 'たなか', '鞄': 'かばん',
  '晩ご飯': 'ばんごはん', '晩御飯': 'ばんごはん', '朝ご飯': 'あさごはん', '朝御飯': 'あさごはん', '鉛筆': 'えんぴつ',
  '早い': 'はやい', '速い': 'はやい', '空い': ['すい', 'あい'], '男の子': 'おとこのこ', '女の子': 'おんなのこ',
  '一緒': 'いっしょ', '見まし': 'みまし', '見たい': 'みたい',
  '父': 'ちち', '母': 'はは', '兄': 'あに', '姉': 'あね', '弟': 'おとうと', '妹': 'いもうと', '祖父': 'そふ', '祖母': 'そぼ',
  'お父さん': 'おとうさん', 'お母さん': 'おかあさん', 'お兄さん': 'おにいさん', 'お姉さん': 'おねえさん',
  // Counters with irregular readings (digits from the recogniser are also tried as kanji numerals).
  '四時': 'よじ', '七時': ['しちじ', 'ななじ'], '九時': 'くじ',
  '一分': 'いっぷん', '三分': 'さんぷん', '四分': 'よんぷん', '六分': 'ろっぷん', '八分': ['はっぷん', 'はちふん'],
  '十分': ['じゅっぷん', 'じっぷん', 'じゅうぶん'],
  '四月': 'しがつ', '七月': 'しちがつ', '九月': 'くがつ',
  '一人': 'ひとり', '二人': 'ふたり', '四人': 'よにん', '七人': ['しちにん', 'ななにん'],
  '一日': ['ついたち', 'いちにち'], '二日': 'ふつか', '三日': 'みっか', '四日': 'よっか', '五日': 'いつか', '六日': 'むいか',
  '七日': 'なのか', '八日': 'ようか', '九日': 'ここのか', '十日': 'とおか', '十四日': 'じゅうよっか', '二十日': 'はつか',
  '二十四日': 'にじゅうよっか',
  '一つ': 'ひとつ', '二つ': 'ふたつ', '三つ': 'みっつ', '四つ': 'よっつ', '五つ': 'いつつ', '六つ': 'むっつ',
  '七つ': 'ななつ', '八つ': 'やっつ', '九つ': 'ここのつ',
  '一歳': 'いっさい', '八歳': 'はっさい', '十歳': ['じゅっさい', 'じっさい'], '二十歳': ['はたち', 'にじゅっさい'],
  '一本': 'いっぽん', '三本': 'さんぼん', '六本': 'ろっぽん', '八本': 'はっぽん', '十本': ['じゅっぽん', 'じっぽん'],
  '一回': 'いっかい', '六回': 'ろっかい', '八回': ['はっかい', 'はちかい'], '十回': ['じゅっかい', 'じっかい'],
  '四年': 'よねん', '四円': 'よえん',
  '一': 'いち', '二': 'に', '三': 'さん', '四': ['よん', 'し'], '五': 'ご', '六': 'ろく', '七': ['なな', 'しち'],
  '八': 'はち', '九': ['きゅう', 'く'], '十': 'じゅう', '百': 'ひゃく', '千': 'せん', '万': 'まん', '〇': ['ぜろ', 'れい'],
};

const reEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const uniq = arr => [...new Set(arr)];
const MAX_VARIANTS = 16;

// Kanji word → kana readings gathered from the app's own data ([written, reading] pairs from cards,
// sentence parts and glossaries). Also adds the stem of words with okurigana (食べる/たべる → 食/た,
// 赤い/あかい → 赤/あか) so conjugated forms the recogniser writes (食べました, 赤く) convert too.
export function readingsFromPairs(pairs) {
  const out = {};
  const put = (k, v) => {
    if (!k || !v || !KANJI_RE.test(k) || KANJI_RE.test(v)) return;
    const list = (out[k] ||= []);
    if (!list.includes(v)) list.push(v);
  };
  for (const pair of pairs || []) {
    const w = normKana(pair?.[0]), r = normKana(pair?.[1]);
    if (!w || !r || !KANA_ONLY_RE.test(r)) continue;   // skip readings typed in romaji etc.
    put(w, r);
    const f = [...w], rd = [...r];
    let cut = 0;
    while (f.length > 1 && rd.length > 1 && !KANJI_RE.test(f[f.length - 1]) && f[f.length - 1] === rd[rd.length - 1]) { f.pop(); rd.pop(); cut++; }
    if (cut && KANJI_RE.test(f[f.length - 1])) put(f.join(''), rd.join(''));
  }
  return out;
}

// Returns fn(text) → list of normalised kana spellings of text, with known kanji words and numbers
// replaced. Longest words win (日本語 before 日本 before 日). Item-specific readings come first, then
// `extra` (readings from the app's data), then COMMON_READINGS. Ambiguous words produce several
// variants (capped); when `hints` (the target's kana forms) are given, only readings that occur in a
// hint are kept (今日は → きょうは for 「きょうはあつい」 but こんにちは for 「こんにちは」).
// Digits are read both as plain numbers (12日 → じゅうににち) and as kanji numerals looked up in the
// dictionary (7時 → 七時 → しちじ).
export function makeKanaConverter(readings = {}, hints = [], extra = null) {
  const dict = {};
  const add = (k, v) => {
    const nk = normKana(k);
    if (!nk || !v || !KANJI_RE.test(nk)) return;
    const vals = [].concat(v).map(normKana).filter(Boolean);
    if (vals.length) dict[nk] = uniq([...vals, ...(dict[nk] || [])]); // later sources take priority
  };
  for (const [k, v] of Object.entries(COMMON_READINGS)) add(k, v);
  for (const [k, v] of Object.entries(extra || {})) add(k, v);
  for (const [k, v] of Object.entries(readings || {})) add(k, v);
  const keys = Object.keys(dict).sort((a, b) => [...b].length - [...a].length);
  const re = new RegExp(`${keys.map(reEscape).join('|')}${keys.length ? '|' : ''}\\d+`, 'gu');
  const hintList = (hints || []).filter(Boolean);
  const pick = opts => {
    if (opts.length < 2 || !hintList.length) return opts;
    const hit = opts.filter(o => hintList.some(h => h.includes(o)));
    return hit.length ? hit : opts;
  };
  const convert = s => {
    let variants = [''];
    let last = 0;
    const append = opts => {
      const next = [];
      for (const v of variants) for (const o of opts) if (next.length < MAX_VARIANTS) next.push(v + o);
      variants = next;
    };
    for (const m of s.matchAll(re)) {
      append([s.slice(last, m.index)]);
      const w = m[0];
      append(/^\d+$/.test(w) ? [numToKana(w)] : pick(dict[w]));
      last = m.index + w.length;
    }
    append([s.slice(last)]);
    return variants.map(normKana);
  };
  return text => {
    const s = normKana(text);
    if (!s) return [];
    const out = convert(s);
    if (/\d/.test(s)) out.push(...convert(s.replace(/\d+/g, numToKanji)));
    return uniq(out).filter(Boolean);
  };
}

// The written target can hold alternatives ("はい / ええ") or notes in brackets ("おちゃ（お茶）").
export function targetForms(...texts) {
  return uniq(texts
    .flatMap(t => String(t ?? '').split(/[/／;；]/))
    .map(t => normKana(t.replace(/[（(][^)）]*[)）]/g, '')))
    .filter(Boolean));
}

// Combine SpeechRecognition results (array of results, each an array of alternative transcripts)
// into whole-utterance alternatives.
export function combineAlternatives(results) {
  const rs = (results || []).map(r => (r || []).map(t => String(t ?? '').trim()).filter(Boolean)).filter(r => r.length);
  if (!rs.length) return [];
  if (rs.length === 1) return uniq(rs[0]);
  const n = Math.max(...rs.map(r => r.length));
  return uniq(Array.from({ length: n }, (_, k) => rs.map(r => r[Math.min(k, r.length - 1)]).join('')));
}

// Similarity where kanji the dictionary doesn't know still count for something: each such kanji in
// `cand` may stand for 1–3 kana of `target` at `cost` per kana (half a mistake), so one unknown word
// in a sentence doesn't sink an otherwise perfect answer, while a word made only of unknown kanji
// stays below the pass mark.
export function kanjiAwareSimilarity(cand, target, cost = 0.5) {
  const x = [...String(cand ?? '')], y = [...String(target ?? '')];
  const n = x.length, m = y.length;
  if (!n || !m) return 0;
  const isK = y.map(c => KANJI_RE.test(c));
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const wild = KANJI_RE.test(x[i - 1]);
    const cur = [i];
    for (let j = 1; j <= m; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      if (wild) for (let k = 1; k <= 3 && k <= j && !isK[j - k]; k++) v = Math.min(v, prev[j - k] + cost * k);
      cur[j] = v;
    }
    prev = cur;
  }
  return Math.max(0, 1 - prev[m] / Math.max(n, m));
}

// Score what the recogniser heard against a target.
//   alternatives: transcripts (best first); target: { front, reading, readings: { kanjiWord: reading } }
//   extra: more { kanjiWord: reading(s) } (e.g. readingsFromPairs over the app's data)
//   → { correct, score 0..1, heard (transcript), heardKana (kana form used), exact }
export function scoreSpeech(alternatives, { front = '', reading = '', readings = {} } = {}, extra = null) {
  const exact = targetForms(front, reading);
  const kanaHints = exact.filter(t => !KANJI_RE.test(t));
  const conv = makeKanaConverter(readings, kanaHints.length ? kanaHints : exact, extra);
  const targets = uniq([...exact, ...exact.flatMap(conv)].map(expandChoon)).filter(Boolean);
  let best = { correct: false, score: 0, heard: '', heardKana: '', exact: false };
  for (const alt of (alternatives || []).map(a => String(a ?? '').trim()).filter(Boolean)) {
    const a = normKana(alt);
    if (!a) continue;
    // Exact match with the written form (incl. kanji) or the reading.
    if (exact.includes(a)) return { correct: true, score: 1, heard: alt, heardKana: a, exact: true };
    const cands = uniq([a, ...conv(alt)]);
    for (const c of cands) {
      const cc = expandChoon(c);
      for (const t of targets) {
        const sc = cc === t ? 1 : KANJI_RE.test(cc) ? kanjiAwareSimilarity(cc, t) : similarity(cc, t);
        if (sc > best.score) best = { correct: false, score: sc, heard: alt, heardKana: c, exact: false };
      }
    }
    if (best.score >= 1) break;
  }
  if (!best.heard) best.heard = String((alternatives || [])[0] ?? '').trim();
  best.correct = best.score >= PASS - 1e-9;
  return best;
}

// Which characters of the (kana) reading were heard? → [{ ch, ok: true|false|null }] (null = punctuation).
export function diffKana(reading, heardKana) {
  const chars = [...String(reading ?? '')];
  const norm = chars.map(c => normKana(c));
  const idx = [], t = [];
  norm.forEach((n, i) => { if (n.length === 1) { idx.push(i); t.push(n); } });
  const h = [...String(heardKana ?? '')];
  const n = t.length, m = h.length;
  const d = Array.from({ length: n + 1 }, (_, i) => { const r = new Array(m + 1).fill(0); r[0] = i; return r; });
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (t[i - 1] === h[j - 1] ? 0 : 1));
  }
  const ok = new Array(n).fill(false);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (t[i - 1] === h[j - 1] ? 0 : 1)) { ok[i - 1] = t[i - 1] === h[j - 1]; i--; j--; }
    else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { ok[i - 1] = false; i--; }
    else j--;
  }
  const byChar = new Map(idx.map((ci, k) => [ci, ok[k]]));
  return chars.map((ch, ci) => ({ ch, ok: byChar.has(ci) ? byChar.get(ci) : null }));
}

// ---------- kana → Hepburn romaji ----------
const ROMA = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa', ゕ: 'ka', ゖ: 'ke',
};
const PUNCT_ROMA = { '。': '.', '、': ',', '，': ',', '．': '.', '！': '!', '？': '?', '「': '"', '」': '"', '『': '"', '』': '"', '・': ' ', '　': ' ', '〜': '~', '～': '~', '…': '…' };
const WHOLE_ROMA = { こんにちは: 'konnichiwa', こんばんは: 'konbanwa' };
const MACRON = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };
// Modified Hepburn: aa → ā, uu → ū, ee → ē, ou/oo → ō (ii and ei stay as they are).
const LONG_AFTER = { あ: 'a', う: 'ou', え: 'e', お: 'o' };
const PARTICLE_ROMA = { は: 'wa', へ: 'e', を: 'o', には: 'ni wa', では: 'de wa', とは: 'to wa', へは: 'e wa' };

export function kanaToRomaji(kana) {
  const s = kataToHira(String(kana ?? '').normalize('NFKC').trim());
  if (WHOLE_ROMA[s]) return WHOLE_ROMA[s];
  const cs = [...s];
  let out = '';
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], nx = cs[i + 1];
    if (c === 'っ') {
      const r = ROMA[nx];
      if (r) out += r.startsWith('ch') ? 't' : r[0];
      continue;
    }
    if (c === 'ー') { out = out.replace(/[aeiou]$/, v => MACRON[v]); continue; } // コーヒー → kōhī
    let r = ROMA[c];
    if (r === undefined) { out += PUNCT_ROMA[c] ?? c; continue; }
    if (c === 'ん') {
      const nr = ROMA[nx];
      out += nr && /^[aeiouy]/.test(nr) && !'ゃゅょぁぃぅぇぉ'.includes(nx) ? "n'" : 'n';
      continue;
    }
    if ('ゃゅょ'.includes(nx) && r.length > 1 && r.endsWith('i')) {
      const base = r.slice(0, -1), v = ROMA[nx].slice(1);
      r = /^(sh|ch|j)$/.test(base) ? base + v : base + 'y' + v; i++;
    } else if ('ぁぃぅぇぉ'.includes(nx) && r.length > 1) {
      r = r.slice(0, -1) + ROMA[nx]; i++;           // ファ fa, ティ ti, シェ she, トゥ tu
    } else if ('ぁぃぅぇぉ'.includes(nx) && c === 'う') {
      r = 'w' + ROMA[nx]; i++;                        // ウィ wi, ウェ we, ウォ wo
    } else if (LONG_AFTER[c] && /[aeiou]$/.test(out) && LONG_AFTER[c].includes(out.slice(-1)) && cs[i - 1] !== 'っ') {
      out = out.slice(0, -1) + MACRON[out.slice(-1)];  // long vowels: ありがとう arigatō, おかあさん okāsan
      continue;
    }
    out += r;
  }
  return out;
}

const HONORIFIC = new Set(['さん', 'くん', 'ちゃん', 'さま']);
// Romaji for a sentence given as parts: particles read wa/e/o, words separated by spaces.
export function sentenceRomaji(parts) {
  let out = '';
  for (const p of parts || []) {
    const text = String(p?.[0] ?? '');
    const r = PARTICLE_ROMA[text] ?? kanaToRomaji(p?.[1] || text);
    if (!r.trim()) continue;
    if (/^[.,!?"~…]+$/.test(r)) out += r;
    else if (HONORIFIC.has(text) && /\p{L}$/u.test(out)) out += '-' + r;   // Tanaka-san
    else out += (out && !/[\s"]$/.test(out) ? ' ' : '') + r.trim();
  }
  return out.replace(/\p{L}/u, ch => ch.toUpperCase());
}

// <ruby> furigana for one word; kana shared at the start/end (okurigana) stays outside the ruby.
// Kana inside the word is matched too, so each kanji run gets its own furigana
// (男の子 → 男[おとこ]の子[こ], 行って来ます → 行[い]って来[き]ます).
const KANJI_RUN_RE = /[㐀-䶿一-鿿豈-﫿々〆〇]+|[^㐀-䶿一-鿿豈-﫿々〆〇]+/g;
export function rubyWord(front, reading) {
  const f = [...String(front ?? '')], r = [...String(reading ?? '')];
  if (!hasKanji(front) || !r.length || front === reading) return esc(front);
  const runs = String(front).match(KANJI_RUN_RE) || [];
  if (runs.length > 1) {
    const re = new RegExp(`^${runs.map(x => (hasKanji(x) ? '(.+?)' : `(${reEscape(kataToHira(x))})`)).join('')}$`, 'u');
    const m = kataToHira(r.join('')).match(re);
    if (m) {
      let pos = 0;   // kataToHira keeps lengths, so slice the original reading by the matched lengths
      return runs.map((x, k) => {
        const len = [...m[k + 1]].length, rt = r.slice(pos, pos + len).join('');
        pos += len;
        return hasKanji(x) ? `<ruby>${esc(x)}<rt>${esc(rt)}</rt></ruby>` : esc(x);
      }).join('');
    }
  }
  let pre = '', post = '';
  while (f.length > 1 && r.length > 1 && f[0] === r[0] && !KANJI_RE.test(f[0])) { pre += f.shift(); r.shift(); }
  while (f.length > 1 && r.length > 1 && f[f.length - 1] === r[r.length - 1] && !KANJI_RE.test(f[f.length - 1])) { post = f.pop() + post; r.pop(); }
  return `${esc(pre)}<ruby>${esc(f.join(''))}<rt>${esc(r.join(''))}</rt></ruby>${esc(post)}`;
}

// =====================================================================================
// Items (cards and sentences → one shape)
//   { kind, key, front, reading, romaji, meaning, html, readings, card? }
// =====================================================================================

const GREETING_DECKS = ['b.greetings', 'b.classroom'];
const SESSION_WORDS = 10;
const SESSION_SENTENCES = 6;
const XP_PER_ITEM = 2;

export function cardItem(c) {
  let front = String(c?.front ?? '').trim();
  let reading = String(c?.reading ?? '').trim();
  let meaning = String(c?.back ?? '').trim();
  // Cards written "English → Japanese" (front 'dog', reading 'いぬ'): say the Japanese side.
  if (!JA_RE.test(front) && JA_RE.test(reading)) { meaning ||= front; front = reading; }
  if (!front || !JA_RE.test(front)) return null;              // image-only or non-Japanese card
  if (!reading || !JA_RE.test(reading)) reading = hasKanji(front) ? '' : front;
  const said = reading || front;
  if ([...normKana(said)].length < 2) return null; // single sounds are unreliable for recognition
  return {
    kind: 'card', key: front, front, reading: said,
    romaji: c.romaji || (reading && !hasKanji(reading) ? kanaToRomaji(reading) : ''),
    meaning, html: rubyWord(front, reading),
    readings: hasKanji(front) && reading ? { [front]: reading } : {}, card: c,
  };
}

export function sentenceItem(s) {
  const parts = (s?.parts || []).filter(p => Array.isArray(p) && p[0] != null && String(p[0]) !== '');
  if (!parts.length) return null;
  const front = parts.map(p => String(p[0])).join('');
  const reading = parts.map(p => String(p[1] || p[0])).join('');
  const readings = {};
  for (const p of parts) if (p[1] && hasKanji(p[0])) readings[p[0]] = p[1];
  for (const w of s.words || []) if (w?.w && w?.r && hasKanji(w.w)) readings[w.w] = w.r;
  return {
    kind: 'sentence', key: front, front, reading, romaji: sentenceRomaji(parts), meaning: s.en || '',
    html: parts.map(p => (p[1] && hasKanji(p[0]) ? rubyWord(p[0], p[1]) : esc(p[0]))).join(''),
    readings, level: s.level || 1,
  };
}

function safeCards(deckId) {
  try { return getCards(deckId) || []; } catch (e) { console.warn('speak: deck unavailable', deckId, e); return []; }
}
function itemsFromCards(cards) {
  const seen = new Set();
  return cards.map(cardItem).filter(it => it && !seen.has(it.key) && seen.add(it.key));
}
// Readings of kanji words found anywhere in the app's cards and sentences, so a recogniser writing
// 海は青い for the kana target うみはあおい is still understood. Built once per session.
function appReadings() {
  const pairs = [];
  try { for (const c of allCards()) pairs.push([c.front, c.reading]); } catch (e) { console.warn('speak: cards unavailable', e); }
  for (const s of Array.isArray(SENTENCES) ? SENTENCES : []) {
    for (const p of s?.parts || []) if (Array.isArray(p) && p[1]) pairs.push([p[0], p[1]]);
    for (const w of s?.words || []) if (w?.w && w?.r) pairs.push([w.w, w.r]);
  }
  try { return readingsFromPairs(pairs); } catch { return {}; }
}
function allSentences() {
  const list = Array.isArray(SENTENCES) ? SENTENCES : [];
  return list.map(s => { try { return sentenceItem(s); } catch { return null; } }).filter(Boolean);
}

// =====================================================================================
// State, achievements, summary
// =====================================================================================

function speakState() {
  const s = getState();
  const sp = (s.speak && typeof s.speak === 'object') ? s.speak : (s.speak = {});
  sp.attempts ||= 0;
  sp.correct ||= 0;
  if (!sp.words || typeof sp.words !== 'object') sp.words = {};
  return sp;
}
const spokenCount = s => Object.values(s?.speak?.words || {}).filter(v => v >= PASS - 1e-9).length;
const isSpoken = key => (getState().speak?.words?.[key] ?? 0) >= PASS - 1e-9;

registerAchievements([
  { id: 'speak-10', icon: '🎙️', name: 'First words', desc: 'Pronounce 10 different words or phrases correctly', test: s => spokenCount(s) >= 10 },
  { id: 'speak-100', icon: '🗣️', name: 'Smooth talker', desc: 'Pronounce 100 different words or phrases correctly', test: s => spokenCount(s) >= 100 },
]);

export function summary() {
  const n = spokenCount(getState());
  return n ? `${n} word${n === 1 ? '' : 's'} spoken` : 'Mic practice';
}

// =====================================================================================
// Browser support
// =====================================================================================

const getRecognizer = () => (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
const hasTTS = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
const stopTTS = () => { try { if (hasTTS()) speechSynthesis.cancel(); } catch { /* ignore */ } };

const UI_KEY = 'lj-speak-ui';
function loadUI() {
  const def = { mode: 'mic', romaji: true, level: 'all' };
  try { return { ...def, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }; } catch { return def; }
}
function saveUI(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* ignore */ } }

// Friendly explanations for SpeechRecognition error codes.
const ERRORS = {
  'not-allowed': {
    icon: '🔒', title: 'Microphone access is blocked', fatal: true,
    html: `<ul>
      <li><b>Android (Chrome):</b> tap the icon left of the address bar → <i>Permissions</i> → <i>Microphone</i> → Allow.</li>
      <li><b>iPhone:</b> Settings → Safari → Microphone → Allow, and Settings → Privacy &amp; Security → Speech Recognition → allow Safari.</li>
      <li><b>Windows (Chrome / Edge):</b> click the icon left of the address bar → Microphone → Allow, then reload. Also check Windows Settings → Privacy &amp; security → Microphone.</li>
    </ul>`,
  },
  'service-not-allowed': {
    icon: '🔒', title: 'Speech recognition is turned off', fatal: true,
    html: `<p>On iPhone, turn on <i>Settings → General → Keyboard → Enable Dictation</i>. If you opened Hibi from your home screen, try it in Safari instead. In other browsers, allow the microphone for this site.</p>`,
  },
  'audio-capture': {
    icon: '🎙️', title: 'No microphone found', fatal: true,
    html: '<p>Plug in or turn on a microphone, and make sure no other app is using it.</p>',
  },
  network: {
    icon: '📶', title: 'Speech checking needs the internet', fatal: true,
    html: '<p>Chrome and Edge send your voice to an online service to recognise it. Connect to the internet and try again — or switch to Shadowing, which works offline.</p>',
  },
  'language-not-supported': {
    icon: '🌐', title: 'Japanese recognition isn’t available here', fatal: true,
    html: '<p>This browser cannot recognise Japanese. Try Chrome or Edge, or practise with Shadowing.</p>',
  },
  'no-speech': {
    icon: '👂', title: 'I didn’t hear anything',
    html: '<p>Tap the mic and start speaking right away. Speak a little louder or move closer to the microphone.</p>',
  },
  aborted: {
    icon: '⏹️', title: 'Listening stopped',
    html: '<p>The microphone was interrupted (maybe by another app or tab). Tap the mic when you’re ready.</p>',
  },
  'start-failed': {
    icon: '⚠️', title: 'The microphone didn’t start',
    html: '<p>Wait a moment and tap the mic again. If it keeps failing, reload the page.</p>',
  },
  unknown: { icon: '⚠️', title: 'Something went wrong', html: '<p>Tap the mic to try again.</p>' },
};

// =====================================================================================
// Start screen
// =====================================================================================

export function render(root) {
  const ui = loadUI();
  const supported = !!getRecognizer();

  function buildSets() {
    const greet = itemsFromCards(GREETING_DECKS.flatMap(safeCards));
    const sentences = allSentences();
    let decks = [];
    try {
      decks = listDecks().filter(d => !GREETING_DECKS.includes(d.id))
        .map(d => ({ id: d.id, name: d.name, jp: d.jp || '', items: itemsFromCards(safeCards(d.id)) }));
    } catch (e) { console.warn('speak: could not list decks', e); }
    return { greet, sentences, decks };
  }

  const progress = items => {
    const done = items.filter(it => isSpoken(it.key)).length;
    return { done, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
  };

  const setCard = ({ id, icon, title, sub, items, jp = false, big = false }) => {
    const p = progress(items);
    return `
      <button class="action-card speak-set ${big ? 'big' : ''}" data-set="${esc(id)}" ${items.length ? '' : 'disabled'}>
        <span class="ac-icon" ${jp ? 'lang="ja"' : ''}>${icon}</span>
        <span class="ac-body">
          <b>${esc(title)}</b>
          <small>${esc(sub)}</small>
          ${items.length ? `<span class="speak-set-progress"><span class="bar"><i style="width:${p.pct}%"></i></span><small>${p.done}/${items.length}</small></span>` : ''}
        </span>
        ${items.length ? '<span class="ac-go" aria-hidden="true">→</span>' : ''}
      </button>`;
  };

  let sets = null;

  function draw() {
    sets = buildSets();
    const mode = supported ? ui.mode : 'shadow';
    const sp = getState().speak || {};
    const attempts = sp.attempts || 0;
    const acc = attempts ? Math.round(((sp.correct || 0) / attempts) * 100) : 0;
    const levels = uniq(sets.sentences.map(s => s.level)).sort((a, b) => a - b);
    const level = levels.includes(+ui.level) ? +ui.level : 'all';
    const sentenceItems = level === 'all' ? sets.sentences : sets.sentences.filter(s => s.level === level);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

    root.innerHTML = `
      <section class="card speak-hero">
        <div class="speak-hero-top">
          <span class="speak-hero-icon" aria-hidden="true">🎙️</span>
          <div>
            <h2 class="card-title">Say it out loud</h2>
            <p class="muted small speak-hero-text">${mode === 'mic'
              ? 'Read the word or sentence aloud and Hibi checks your pronunciation.'
              : 'Listen to the model, repeat it out loud, then grade yourself.'}</p>
          </div>
        </div>
        ${supported ? '' : `
          <div class="speak-note" role="note">
            <b>Your browser can’t check speech.</b>
            Mic checking works in Chrome (Android and Windows), Edge, and Safari on iPhone (iOS 14.5+).
            You can still practise with <b>Shadowing</b>: listen, repeat out loud, then grade yourself.
          </div>`}
        ${supported && offline && mode === 'mic' ? `
          <div class="speak-note" role="note"><b>You’re offline.</b> In Chrome and Edge, speech checking needs the internet. Shadowing works offline.</div>` : ''}
        ${hasTTS() ? '' : `<div class="speak-note" role="note"><b>No text-to-speech on this device</b>, so “Listen” stays silent. Ask your teacher to model the sounds.</div>`}
        <div class="seg speak-mode" role="radiogroup" aria-label="Practice mode">
          <button class="seg-btn ${mode === 'mic' ? 'on' : ''}" role="radio" aria-checked="${mode === 'mic'}" data-mode="mic" ${supported ? '' : 'disabled'}>
            <span>🎙️ Mic check</span><small>${supported ? 'Hibi listens' : 'Not supported here'}</small>
          </button>
          <button class="seg-btn ${mode === 'shadow' ? 'on' : ''}" role="radio" aria-checked="${mode === 'shadow'}" data-mode="shadow">
            <span>👂 Shadowing</span><small>Listen &amp; repeat</small>
          </button>
        </div>
        <div class="stats-grid speak-stats">
          <div class="stat"><b>${spokenCount(getState())}</b><span>words spoken</span></div>
          <div class="stat"><b>${attempts}</b><span>attempts</span></div>
          <div class="stat"><b>${attempts ? acc + '%' : '–'}</b><span>accuracy</span></div>
        </div>
      </section>

      <h2 class="section-title">Choose what to practise</h2>
      <div class="speak-sets">
        ${setCard({ id: 'greet', icon: '👋', title: 'Greetings & phrases', sub: sets.greet.length ? `${sets.greet.length} everyday phrases` : 'No phrases available yet', items: sets.greet, big: true })}
        <div class="speak-sentences">
          ${setCard({ id: 'sentences', icon: '文', jp: true, title: 'Sentences', sub: sets.sentences.length ? `${sentenceItems.length} short sentence${sentenceItems.length === 1 ? '' : 's'}${level === 'all' ? '' : ` · level ${level}`}` : 'Coming soon', items: sentenceItems, big: true })}
          ${levels.length > 1 ? `
            <div class="speak-levels" role="group" aria-label="Sentence level">
              <span class="muted small">Level:</span>
              <button class="pill ${level === 'all' ? 'on' : ''}" data-level="all" aria-pressed="${level === 'all'}">All</button>
              ${levels.map(l => `<button class="pill ${level === l ? 'on' : ''}" data-level="${l}" aria-pressed="${level === l}">${l}</button>`).join('')}
            </div>` : ''}
        </div>
      </div>

      <h2 class="section-title">Your vocabulary decks</h2>
      ${sets.decks.length ? `
        <div class="speak-sets">
          ${sets.decks.map(d => setCard({ id: 'deck:' + d.id, icon: '🗂️', title: d.name, sub: d.items.length ? `${d.items.length} word${d.items.length === 1 ? '' : 's'} to say` : 'No text cards to say', items: d.items })).join('')}
        </div>` : `<p class="empty-note muted">No vocabulary decks yet. Make one in <a href="#/vocab">Vocabulary</a> and practise saying its words here.</p>`}

      <details class="info-box speak-info">
        <summary>How it works &amp; tips</summary>
        <p><b>Mic check</b> uses your browser’s speech recognition to turn what you say into text and compares it with the target. In Chrome and Edge your voice is sent to Google / Microsoft for recognition; Safari uses Apple’s service. Hibi does not record or store audio.</p>
        <p><b>Tips:</b> speak at a normal pace in a quiet place, about 20 cm from the mic. Whole words and sentences are recognised far better than single sounds. You get ${MAX_TRIES} tries per item.</p>
        <p><b>No Japanese voice for “Listen”?</b> Windows: Settings → Time &amp; language → Speech → Add voices → Japanese. Android: Settings → Text-to-speech → install Japanese for Google’s engine. iPhone: Settings → Accessibility → Spoken Content → Voices → Japanese.</p>
      </details>`;
  }

  const onClick = e => {
    const t = e.target.closest('button');
    if (!t || t.disabled || !root.contains(t)) return;
    if (t.dataset.mode) { ui.mode = t.dataset.mode; saveUI(ui); return draw(); }
    if (t.dataset.level) { ui.level = t.dataset.level; saveUI(ui); return draw(); }
    if (t.dataset.set) {
      const id = t.dataset.set;
      const mode = supported ? ui.mode : 'shadow';
      if (id === 'greet') return startSession({ title: 'Greetings & phrases', items: sets.greet, size: SESSION_WORDS }, mode);
      if (id === 'sentences') {
        const lv = ui.level === 'all' ? 'all' : +ui.level;
        const items = lv === 'all' ? sets.sentences : sets.sentences.filter(s => s.level === lv);
        return startSession({ title: 'Sentences', items: items.length ? items : sets.sentences, size: SESSION_SENTENCES }, mode);
      }
      if (id.startsWith('deck:')) {
        const d = sets.decks.find(x => x.id === id.slice(5));
        if (d) return startSession({ title: d.name, items: d.items, size: SESSION_WORDS }, mode);
      }
    }
  };
  root.addEventListener('click', onClick);

  const onNet = () => draw();
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  draw();
  return () => {
    window.removeEventListener('online', onNet);
    window.removeEventListener('offline', onNet);
  };
}

// =====================================================================================
// Practice session (full-screen overlay)
// =====================================================================================

function pickItems(items, size) {
  const fresh = shuffle(items.filter(it => !isSpoken(it.key)));
  const known = shuffle(items.filter(it => isSpoken(it.key)));
  return [...fresh, ...known].slice(0, size);
}

function startSession(set, startMode) {
  if (!set.items?.length) { toast('Nothing to practise in this set yet.', { icon: 'ℹ️' }); return; }
  const ui = loadUI();
  let mode = startMode === 'mic' && getRecognizer() ? 'mic' : 'shadow';
  let run = null;          // per-round state
  let alive = true;        // false once the overlay is closed
  let rec = null;          // active SpeechRecognition
  let recCancel = null;    // aborts the active recognition quietly
  let dict = null;         // kanji → kana readings from the app's data (built on first mic answer)

  const s = openSession({
    confirmClose: () => !!run && run.done > 0 && !run.finished,
    onClose: () => { alive = false; recCancel?.(); stopTTS(); },
  });

  function begin(list = null) {
    run = {
      list: list ? shuffle(list) : pickItems(set.items, set.size),
      i: 0, done: 0, correct: 0, firstTry: 0, xp: 0, combo: 0, bestCombo: 0, missed: [], skipped: 0, finished: false,
    };
    s.setXP(0); s.setCombo(0);
    showItem();
  }

  function showItem() {
    if (!alive) return;
    recCancel?.();
    if (run.i >= run.list.length) return finish();
    const q = { item: run.list[run.i], tries: 0, resolved: false };
    s.setProgress(run.i / run.list.length);
    if (mode === 'mic') renderMic(q); else renderShadow(q);
  }

  const next = () => { run.i++; showItem(); };

  // ---------- shared pieces ----------
  function itemHTML(item) {
    const len = [...item.front].length;
    const size = len <= 6 ? 'speak-s' : len <= 14 ? 'speak-m' : 'speak-l';
    return `
      <div class="q-card speak-card">
        <div class="speak-target ${size}" lang="ja">${item.html}</div>
        ${item.romaji ? `<div class="speak-romaji" ${ui.romaji ? '' : 'hidden'}>${esc(item.romaji)}</div>` : ''}
        ${item.meaning ? `<div class="speak-meaning">${esc(item.meaning)}</div>` : ''}
      </div>
      <div class="speak-tools">
        <button type="button" class="btn secondary speak-listen" ${hasTTS() ? '' : 'disabled title="No text-to-speech on this device"'}>🔊 Listen</button>
        <button type="button" class="btn ghost speak-slow" ${hasTTS() ? '' : 'disabled'} aria-label="Listen slowly">🐢 Slow</button>
        ${item.romaji ? `<label class="toggle small speak-rtoggle"><input type="checkbox" ${ui.romaji ? 'checked' : ''}><span>Romaji</span></label>` : ''}
      </div>`;
  }

  function wireTools(item, beforePlay = () => {}) {
    const st = s.stage;
    const play = rate => { beforePlay(); tts(item.reading, rate); };
    st.querySelector('.speak-listen')?.addEventListener('click', () => play(0.8));
    st.querySelector('.speak-slow')?.addEventListener('click', () => play(0.55));
    st.querySelector('.speak-rtoggle input')?.addEventListener('change', e => setRomaji(e.target.checked));
    return play;
  }

  function setRomaji(on) {
    ui.romaji = on;
    const saved = loadUI(); saved.romaji = on; saveUI(saved);
    const r = s.stage.querySelector('.speak-romaji');
    if (r) r.hidden = !on;
    const cb = s.stage.querySelector('.speak-rtoggle input');
    if (cb) cb.checked = on;
  }

  const typing = e => e.target instanceof Element && !!e.target.closest('input, textarea, select');

  // ---------- recording what happened ----------
  function resolve(q, correct, score, { auto = false } = {}) {
    if (q.resolved) return;
    q.resolved = true;
    recCancel?.();
    const item = q.item;
    const sp = speakState();
    sp.attempts++;
    if (correct) sp.correct++;
    const prev = sp.words[item.key];
    const sc = Math.round(Math.max(0, Math.min(1, score)) * 100) / 100;
    if (prev === undefined || sc > prev) sp.words[item.key] = sc;
    sp.updatedAt = Date.now();
    // Pronunciation is not recall: never demote a vocab card for an ASR miss / Skip,
    // and never mark an unintroduced card as seen (that would skip vocab's intro).
    if (item.card && correct && srsFor(srsKey(item.card)).seen > 0) recordAnswer(srsKey(item.card), true);
    run.done++;
    let gain = 0;
    if (correct) {
      run.correct++;
      if (q.tries <= 1) run.firstTry++;
      run.combo++;
      run.bestCombo = Math.max(run.bestCombo, run.combo);
      gain = q.tries <= 2 ? XP_PER_ITEM : 0;   // 2 XP on the first or second try
      run.xp += gain;
      if (run.combo % 10 === 0) sfx.combo(); else sfx.correct();
      buzz(10);
    } else {
      run.combo = 0;
      run.missed.push(item);
      sfx.wrong();
      buzz([30, 40, 30]);
    }
    save();
    if (gain) addXP(gain, 'speak');
    activity('speak', { correct });
    activity('answer', { kind: 'speak', correct });
    checkAchievements();
    s.setCombo(run.combo); s.setXP(run.xp);
    s.setProgress((run.i + 1) / run.list.length);
    const card = s.stage.querySelector('.speak-card');
    card?.classList.add(correct ? 'is-correct' : 'is-wrong');
    if (auto) { s.setKeys(null); setTimeout(() => { if (alive) next(); }, correct ? 450 : 250); return; }
    // Model answer — but not if the learner already moved on (it would play into the next mic take).
    const r0 = run, at = run.i;
    if (getState().settings.autoSpeak || !correct) setTimeout(() => { if (alive && run === r0 && run.i === at && !run.finished && !rec) tts(item.reading, 0.8); }, 350);
    s.stage.querySelector('.speak-skip-row')?.remove();
    continueButton(s, next, run.i + 1 < run.list.length ? 'Next' : 'See results');
  }

  // ---------- mic mode ----------
  function renderMic(q) {
    const item = q.item;
    s.stage.innerHTML = `
      <div class="q speak-q">
        <p class="eyebrow">Say it out loud · ${run.i + 1} / ${run.list.length}</p>
        ${itemHTML(item)}
        <div class="speak-mic-wrap">
          <button type="button" class="speak-mic" aria-label="Tap to speak" aria-pressed="false">
            <span class="speak-mic-icon" aria-hidden="true">🎙️</span>
          </button>
          <div class="speak-status" aria-live="polite">Tap to speak</div>
          <div class="speak-tries" aria-hidden="true">${Array.from({ length: MAX_TRIES }, () => '<i></i>').join('')}</div>
        </div>
        <div class="speak-feedback" aria-live="polite"></div>
        <div class="speak-skip-row"><button type="button" class="btn ghost small speak-skip">Skip</button></div>
      </div>`;
    const st = s.stage;
    const mic = st.querySelector('.speak-mic');
    const status = st.querySelector('.speak-status');
    const feedback = st.querySelector('.speak-feedback');
    const play = wireTools(item, () => recCancel?.());

    const setListening = on => {
      mic.classList.toggle('is-listening', on);
      mic.setAttribute('aria-pressed', String(on));
      mic.setAttribute('aria-label', on ? 'Stop listening' : 'Tap to speak');
      status.textContent = on ? 'Listening… speak now' : (q.resolved ? '' : 'Tap to speak');
    };
    let userStop = false;   // the learner tapped the mic again to stop listening
    const markTries = () => st.querySelectorAll('.speak-tries i').forEach((d, k) => d.classList.toggle('used', k < q.tries));

    function showError(code) {
      const er = ERRORS[code] || ERRORS.unknown;
      feedback.innerHTML = `
        <div class="speak-error ${er.fatal ? 'is-fatal' : ''}">
          <p class="speak-error-title"><span aria-hidden="true">${er.icon}</span> ${esc(er.title)}</p>
          ${er.html}
          ${er.fatal ? '<button type="button" class="btn secondary small speak-to-shadow">Switch to Shadowing</button>' : ''}
        </div>`;
      feedback.querySelector('.speak-to-shadow')?.addEventListener('click', () => {
        mode = 'shadow';
        renderShadow({ item, tries: 0, resolved: false });
      });
    }

    function evaluate(alts) {
      dict ||= appReadings();
      const res = scoreSpeech(alts, item, dict);
      q.tries++;
      markTries();
      const pct = Math.round(res.score * 100);
      const finalFail = !res.correct && q.tries >= MAX_TRIES;
      const msg = res.correct
        ? (res.score >= 0.95 ? 'Perfect! <span lang="ja">かんぺき！</span>' : 'Great — that’s it!')
        : finalFail ? 'Let’s move on. Listen to the model and say it once more.'
          : res.score >= 0.6 ? `Close! Listen once more and try again. (${MAX_TRIES - q.tries} ${MAX_TRIES - q.tries === 1 ? 'try' : 'tries'} left)`
            : `Not quite. Tap 🔊 Listen, then try again. (${MAX_TRIES - q.tries} ${MAX_TRIES - q.tries === 1 ? 'try' : 'tries'} left)`;
      const canDiff = !res.correct && KANA_ONLY_RE.test(normKana(item.reading)) && KANA_ONLY_RE.test(res.heardKana || '');
      const diff = canDiff ? diffKana(item.reading, res.heardKana) : null;
      feedback.innerHTML = `
        <div class="speak-said ${res.correct ? 'is-correct' : 'is-wrong'}">
          <div class="speak-said-row">
            <span class="speak-said-label">You said</span>
            <span class="speak-said-text" lang="ja">${esc(res.heard) || '…'}</span>
          </div>
          <div class="speak-meter" role="img" aria-label="${pct}% match"><span class="bar"><i style="width:${pct}%"></i></span><b>${pct}%</b></div>
          <p class="speak-msg">${msg}</p>
          ${diff ? `<div class="speak-diff" lang="ja" aria-label="Sounds that matched are green, the others red">${diff.map(d => `<span class="${d.ok === null ? '' : d.ok ? 'ok' : 'miss'}">${esc(d.ch)}</span>`).join('')}</div>` : ''}
          ${finalFail ? `<p class="speak-answer"><span lang="ja">${esc(item.reading)}</span>${item.romaji ? ` · ${esc(item.romaji)}` : ''}</p>` : ''}
        </div>`;
      if (res.correct || finalFail) {
        mic.disabled = true;
        status.textContent = '';
        resolve(q, res.correct, res.score);
      } else {
        sfx.wrong();
        buzz(20);
      }
    }

    function listen() {
      const SR = getRecognizer();
      if (!SR) { mode = 'shadow'; return renderShadow(q); }
      stopTTS();
      feedback.innerHTML = '';
      userStop = false;
      let r;
      try { r = new SR(); } catch { return showError('start-failed'); }
      r.lang = 'ja-JP';
      r.interimResults = true;
      r.maxAlternatives = 5;
      r.continuous = false;
      let finalAlts = null, interim = '', error = null, cancelled = false, timer = 0;
      const done = () => { clearTimeout(timer); if (rec === r) { rec = null; recCancel = null; } };
      recCancel = () => { cancelled = true; done(); try { r.abort(); } catch { /* ignore */ } if (alive && mic.isConnected) setListening(false); };
      r.onresult = e => {
        const res = Array.from({ length: e.results.length }, (_, i) => e.results[i]);
        interim = res.map(x => x[0]?.transcript || '').join('');
        if (interim && !cancelled) status.textContent = `「${interim}」`;
        if (res.length && res.every(x => x.isFinal)) {
          finalAlts = combineAlternatives(res.map(x => Array.from({ length: x.length }, (_, k) => x[k].transcript)));
        }
      };
      r.onerror = e => { error = e.error || 'unknown'; };
      r.onend = () => {
        done();
        if (cancelled || !alive || q.resolved || !mic.isConnected) return;
        setListening(false);
        if (finalAlts?.length) evaluate(finalAlts);
        else if (interim.trim()) evaluate([interim]);          // Safari sometimes never marks results final
        else if (error === 'aborted' && userStop) showError('no-speech'); // stopped before speaking
        else showError(error || 'no-speech');            // incl. 'aborted' not caused by us
      };
      rec = r;
      try { r.start(); } catch { done(); return showError('start-failed'); }
      setListening(true);
      timer = setTimeout(() => { try { r.stop(); } catch { /* ignore */ } }, 12000); // safety net
    }

    const toggle = () => {
      if (q.resolved || mic.disabled) return;
      if (rec) { userStop = true; try { rec.stop(); } catch { /* ignore */ } status.textContent = 'Checking…'; return; }
      listen();
    };
    mic.addEventListener('click', toggle);
    st.querySelector('.speak-skip').addEventListener('click', () => {
      if (q.resolved) return;
      recCancel?.();
      if (q.tries > 0) {   // tried but gave up: counts as a miss, show the answer
        feedback.insertAdjacentHTML('beforeend', `<p class="speak-answer"><span lang="ja">${esc(item.reading)}</span>${item.romaji ? ` · ${esc(item.romaji)}` : ''}</p>`);
        mic.disabled = true;
        return resolve(q, false, 0);
      }
      run.skipped++;
      next();
    });
    s.setKeys(e => {
      if (e.repeat || typing(e)) return;
      const onButton = e.target instanceof Element && e.target.closest('button, label');
      if ((e.key === ' ' || e.key === 'Enter') && !onButton) { e.preventDefault(); toggle(); }
      else if (e.key === 'l' || e.key === 'L') play(0.8);
      else if (e.key === 'r' || e.key === 'R') setRomaji(!ui.romaji);
    });
  }

  // ---------- shadowing mode ----------
  function renderShadow(q) {
    const item = q.item;
    s.stage.innerHTML = `
      <div class="q speak-q">
        <p class="eyebrow">Shadowing · ${run.i + 1} / ${run.list.length}</p>
        ${itemHTML(item)}
        <ol class="speak-steps">
          <li><b>Listen</b> to the model.</li>
          <li><b>Repeat</b> it out loud — copy the rhythm and pitch.</li>
          <li><b>Grade</b> yourself honestly.</li>
        </ol>
        <div class="grade-btns speak-grade">
          <button type="button" class="btn danger big speak-no">✗ Not yet</button>
          <button type="button" class="btn success big speak-yes">✓ Sounded right</button>
        </div>
      </div>`;
    const play = wireTools(item);
    const steps = s.stage.querySelector('.speak-steps');
    if (hasTTS()) setTimeout(() => { if (alive && !q.resolved && steps.isConnected) play(0.8); }, 300); // model first
    const grade = ok => { q.tries = 1; resolve(q, ok, ok ? PASS : 0, { auto: true }); };
    s.stage.querySelector('.speak-yes').addEventListener('click', () => grade(true));
    s.stage.querySelector('.speak-no').addEventListener('click', () => grade(false));
    s.setKeys(e => {
      if (e.repeat || typing(e) || q.resolved) return;
      if (e.key === '1' || e.key === 'ArrowLeft') grade(false);
      else if (e.key === '2' || e.key === 'ArrowRight') grade(true);
      else if (e.key === 'l' || e.key === 'L') play(0.8);
      else if (e.key === 'r' || e.key === 'R') setRomaji(!ui.romaji);
    });
  }

  // ---------- results ----------
  function finish() {
    run.finished = true;
    recCancel?.();
    s.setProgress(1);
    const again = { label: 'New round', cls: 'ghost', onClick: () => begin() };
    const close = { label: 'Done', cls: 'primary', onClick: () => s.close() };
    if (!run.done) {
      s.showResults({ title: ['またね', 'Nothing practised this time'], note: 'You skipped every item. Try again when you can speak out loud.', actions: [again, close] });
      return;
    }
    const perfect = run.correct === run.done;
    activity('session', { kind: 'speak', questions: run.done, correct: run.correct, perfect, mode });
    const bonus = 5 + (perfect ? 5 : 0);
    run.xp += bonus;
    addXP(bonus, 'session');
    s.setXP(run.xp);
    checkAchievements({ sessionDone: true, questions: run.done });
    const acc = Math.round((run.correct / run.done) * 100);
    const title = perfect ? ['完璧！', 'Perfect!'] : acc >= 80 ? ['じょうず！', 'Great pronunciation!'] : acc >= 50 ? ['いいね！', 'Nice work!'] : ['がんばって！', 'Keep practising!'];
    const short = t => ([...t].length > 14 ? [...t].slice(0, 13).join('') + '…' : t);
    const missed = run.missed;
    s.showResults({
      title,
      celebrate: perfect || acc >= 90,
      stats: [
        { value: `${acc}%`, label: 'accuracy' },
        { value: `${run.correct}/${run.done}`, label: mode === 'mic' ? 'said right' : 'felt right' },
        { value: String(mode === 'mic' ? run.firstTry : run.bestCombo), label: mode === 'mic' ? 'first try' : 'best streak' },
        { value: `+${run.xp}`, label: 'XP' },
      ],
      note: perfect ? '✨ Perfect session bonus +5 XP' : run.skipped ? `${run.skipped} skipped` : '',
      review: missed.map(it => ({ big: short(it.front), small: it.meaning || it.romaji, onClick: () => tts(it.reading, 0.8) })),
      actions: [
        ...(missed.length ? [{ label: 'Practise these again', cls: 'secondary', onClick: () => begin(missed) }] : []),
        again, close,
      ],
    });
  }

  begin();
}
