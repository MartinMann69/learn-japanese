// Kana data. Each entry: [hiragana, katakana, romaji, ...alternative romaji]
// A null entry is an empty cell in the chart grid.

const ROWS = [
  // ---- basic (gojūon) ----
  { id: 'a',  label: 'あ', group: 'basic', cells: [['あ','ア','a'],['い','イ','i'],['う','ウ','u'],['え','エ','e'],['お','オ','o']] },
  { id: 'k',  label: 'か', group: 'basic', cells: [['か','カ','ka','ca'],['き','キ','ki'],['く','ク','ku','cu'],['け','ケ','ke'],['こ','コ','ko','co']] },
  { id: 's',  label: 'さ', group: 'basic', cells: [['さ','サ','sa'],['し','シ','shi','si'],['す','ス','su'],['せ','セ','se'],['そ','ソ','so']] },
  { id: 't',  label: 'た', group: 'basic', cells: [['た','タ','ta'],['ち','チ','chi','ti'],['つ','ツ','tsu','tu'],['て','テ','te'],['と','ト','to']] },
  { id: 'n',  label: 'な', group: 'basic', cells: [['な','ナ','na'],['に','ニ','ni'],['ぬ','ヌ','nu'],['ね','ネ','ne'],['の','ノ','no']] },
  { id: 'h',  label: 'は', group: 'basic', cells: [['は','ハ','ha'],['ひ','ヒ','hi'],['ふ','フ','fu','hu'],['へ','ヘ','he'],['ほ','ホ','ho']] },
  { id: 'm',  label: 'ま', group: 'basic', cells: [['ま','マ','ma'],['み','ミ','mi'],['む','ム','mu'],['め','メ','me'],['も','モ','mo']] },
  { id: 'y',  label: 'や', group: 'basic', cells: [['や','ヤ','ya'],null,['ゆ','ユ','yu'],null,['よ','ヨ','yo']] },
  { id: 'r',  label: 'ら', group: 'basic', cells: [['ら','ラ','ra','la'],['り','リ','ri','li'],['る','ル','ru','lu'],['れ','レ','re','le'],['ろ','ロ','ro','lo']] },
  { id: 'w',  label: 'わ', group: 'basic', cells: [['わ','ワ','wa'],null,null,null,['を','ヲ','wo','o']] },
  { id: 'nn', label: 'ん', group: 'basic', cells: [['ん','ン','n','nn'],null,null,null,null] },

  // ---- dakuten / handakuten ----
  { id: 'g',  label: 'が', group: 'dakuten', cells: [['が','ガ','ga'],['ぎ','ギ','gi'],['ぐ','グ','gu'],['げ','ゲ','ge'],['ご','ゴ','go']] },
  { id: 'z',  label: 'ざ', group: 'dakuten', cells: [['ざ','ザ','za'],['じ','ジ','ji','zi'],['ず','ズ','zu'],['ぜ','ゼ','ze'],['ぞ','ゾ','zo']] },
  { id: 'd',  label: 'だ', group: 'dakuten', cells: [['だ','ダ','da'],['ぢ','ヂ','ji','di'],['づ','ヅ','zu','du'],['で','デ','de'],['ど','ド','do']] },
  { id: 'b',  label: 'ば', group: 'dakuten', cells: [['ば','バ','ba'],['び','ビ','bi'],['ぶ','ブ','bu'],['べ','ベ','be'],['ぼ','ボ','bo']] },
  { id: 'p',  label: 'ぱ', group: 'dakuten', cells: [['ぱ','パ','pa'],['ぴ','ピ','pi'],['ぷ','プ','pu'],['ぺ','ペ','pe'],['ぽ','ポ','po']] },

  // ---- combinations (yōon) ----
  { id: 'ky', label: 'きゃ', group: 'combo', cells: [['きゃ','キャ','kya'],['きゅ','キュ','kyu'],['きょ','キョ','kyo']] },
  { id: 'sh', label: 'しゃ', group: 'combo', cells: [['しゃ','シャ','sha','sya'],['しゅ','シュ','shu','syu'],['しょ','ショ','sho','syo']] },
  { id: 'ch', label: 'ちゃ', group: 'combo', cells: [['ちゃ','チャ','cha','tya','cya'],['ちゅ','チュ','chu','tyu','cyu'],['ちょ','チョ','cho','tyo','cyo']] },
  { id: 'ny', label: 'にゃ', group: 'combo', cells: [['にゃ','ニャ','nya'],['にゅ','ニュ','nyu'],['にょ','ニョ','nyo']] },
  { id: 'hy', label: 'ひゃ', group: 'combo', cells: [['ひゃ','ヒャ','hya'],['ひゅ','ヒュ','hyu'],['ひょ','ヒョ','hyo']] },
  { id: 'my', label: 'みゃ', group: 'combo', cells: [['みゃ','ミャ','mya'],['みゅ','ミュ','myu'],['みょ','ミョ','myo']] },
  { id: 'ry', label: 'りゃ', group: 'combo', cells: [['りゃ','リャ','rya','lya'],['りゅ','リュ','ryu','lyu'],['りょ','リョ','ryo','lyo']] },
  { id: 'gy', label: 'ぎゃ', group: 'combo', cells: [['ぎゃ','ギャ','gya'],['ぎゅ','ギュ','gyu'],['ぎょ','ギョ','gyo']] },
  { id: 'j',  label: 'じゃ', group: 'combo', cells: [['じゃ','ジャ','ja','zya','jya'],['じゅ','ジュ','ju','zyu','jyu'],['じょ','ジョ','jo','zyo','jyo']] },
  { id: 'by', label: 'びゃ', group: 'combo', cells: [['びゃ','ビャ','bya'],['びゅ','ビュ','byu'],['びょ','ビョ','byo']] },
  { id: 'py', label: 'ぴゃ', group: 'combo', cells: [['ぴゃ','ピャ','pya'],['ぴゅ','ピュ','pyu'],['ぴょ','ピョ','pyo']] },
];

export const GROUPS = [
  { id: 'basic',   name: 'Basic',        jp: '清音', cols: 5 },
  { id: 'dakuten', name: 'Dakuten',      jp: '濁音', cols: 5 },
  { id: 'combo',   name: 'Combinations', jp: '拗音', cols: 3 },
];

export const SCRIPTS = {
  h: { id: 'h', name: 'Hiragana', jp: 'ひらがな' },
  k: { id: 'k', name: 'Katakana', jp: 'カタカナ' },
};

// Build a flat character list for a script.
// Each item: { id, script, char, romaji, accept[], row, group }
function buildChars(script) {
  const out = [];
  for (const row of ROWS) {
    for (const cell of row.cells) {
      if (!cell) continue;
      const [h, k, romaji, ...alts] = cell;
      const char = script === 'h' ? h : k;
      out.push({
        id: `${script}:${char}`,
        script,
        char,
        romaji,
        accept: [romaji, ...alts],
        row: row.id,
        group: row.group,
      });
    }
  }
  return out;
}

export const CHARS = { h: buildChars('h'), k: buildChars('k') };
export const ALL_CHARS = [...CHARS.h, ...CHARS.k];
export const CHAR_BY_ID = Object.fromEntries(ALL_CHARS.map(c => [c.id, c]));

export function rowsFor(script, group) {
  return ROWS.filter(r => !group || r.group === group).map(r => ({
    id: r.id,
    group: r.group,
    label: script === 'h' ? r.cells.find(Boolean)[0] : r.cells.find(Boolean)[1],
    cells: r.cells.map(c => (c ? CHAR_BY_ID[`${script}:${script === 'h' ? c[0] : c[1]}`] : null)),
  }));
}

export function charsForRows(script, rowIds) {
  const set = new Set(rowIds);
  return CHARS[script].filter(c => set.has(c.row));
}

// Order in which the guided "Learn" path introduces rows.
export const LEARN_PATH = [
  'a','k','s','t','n','h','m','y','r','w','nn',
  'g','z','d','b','p',
  'ky','sh','ch','ny','hy','my','ry','gy','j','by','py',
];
export const ROW_LABEL = Object.fromEntries(ROWS.map(r => [r.id, r]));
