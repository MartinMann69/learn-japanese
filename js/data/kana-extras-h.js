// Hiragana extras: pronunciation notes, original memory hints, example words.
// Plain data, owned by the kana guide feature. Keys match CHARS.h in ./kana.js exactly.
// Entry: { sound, mnemonic, scene, examples: [{ w, kanji?, romaji, en, emoji }], similar: [], tip? }
//   - w:      the example word written in hiragana (for を: a short phrase using the particle)
//   - kanji:  the usual written form, when the word is normally written with kanji (or katakana)
//   - romaji: Hepburn, long vowels as ou / uu / ee (no macrons)
// All mnemonics are original to this app.

export const KANA_EXTRAS_H = {
  // ---------------------------------------------------------------- あ row
  'あ': {
    sound: 'Like the "a" in "father", but short. Open your mouth wide and relaxed.',
    mnemonic: 'A tightrope walker crosses the high bar, then the rope drops and she spins into a big loop below. The crowd gasps: "Ahh!"',
    scene: '🎪😮',
    examples: [
      { w: 'あめ', kanji: '雨', romaji: 'ame', en: 'rain', emoji: '☔' },
      { w: 'あさ', kanji: '朝', romaji: 'asa', en: 'morning', emoji: '🌅' },
      { w: 'あか', kanji: '赤', romaji: 'aka', en: 'red', emoji: '🟥' },
    ],
    similar: ['お', 'め', 'ぬ'],
    tip: 'お has a separate dash at the top right, and its long line bends round to become the loop itself. In あ the loop is its own stroke, drawn right across the long line.',
  },
  'い': {
    sound: 'Like the "ee" in "see", but short and crisp.',
    mnemonic: 'Two chopsticks have just landed on the table, side by side. Time to "eat!"',
    scene: '🥢😋',
    examples: [
      { w: 'いぬ', kanji: '犬', romaji: 'inu', en: 'dog', emoji: '🐕' },
      { w: 'いえ', kanji: '家', romaji: 'ie', en: 'house, home', emoji: '🏠' },
      { w: 'いちご', romaji: 'ichigo', en: 'strawberry', emoji: '🍓' },
    ],
    similar: ['り', 'こ'],
    tip: 'In り the right stroke is much longer and flows downward. In こ the two strokes lie flat.',
  },
  'う': {
    sound: 'Like the "oo" in "food", but short and with relaxed lips (do not round or push them forward).',
    mnemonic: 'A little ghost drifts past: the dash on top is its tiny top hat and the big curve is its floaty body. It moans: "Uuuu..."',
    scene: '👻🎩',
    examples: [
      { w: 'うみ', kanji: '海', romaji: 'umi', en: 'sea', emoji: '🌊' },
      { w: 'うし', kanji: '牛', romaji: 'ushi', en: 'cow', emoji: '🐄' },
      { w: 'うさぎ', romaji: 'usagi', en: 'rabbit', emoji: '🐇' },
    ],
    similar: ['ら', 'つ', 'ろ'],
    tip: 'う has a short flat dash on top. ら has a slanted dash and its curve starts with a straight drop on the left.',
  },
  'え': {
    sound: 'Like the "e" in "get".',
    mnemonic: 'A dancer mid-step: the dash is her head, the zigzag is her arm and bent knee, and the long sweep is her leg sliding out. She counts the beat: "Eh, eh, eh!"',
    scene: '💃🎵',
    examples: [
      { w: 'えき', kanji: '駅', romaji: 'eki', en: 'train station', emoji: '🚉' },
      { w: 'えび', kanji: '海老', romaji: 'ebi', en: 'shrimp', emoji: '🦐' },
      { w: 'えんぴつ', kanji: '鉛筆', romaji: 'enpitsu', en: 'pencil', emoji: '✏️' },
    ],
    similar: ['ん', 'そ', 'ろ'],
    tip: 'え has a separate dash on top and a small tail at the bottom right. ん has no dash and ends with an upward hook.',
  },
  'お': {
    sound: 'Like the "o" in "more" without the r, short and round.',
    mnemonic: 'A golfer’s club (the long line) swings through the crossbar, the ball loops around and bounces off into the top-right corner (the dot). "Oh! Nice shot!"',
    scene: '⛳😮',
    examples: [
      { w: 'おかね', kanji: 'お金', romaji: 'okane', en: 'money', emoji: '💴' },
      { w: 'おちゃ', kanji: 'お茶', romaji: 'ocha', en: 'green tea', emoji: '🍵' },
      { w: 'おにぎり', romaji: 'onigiri', en: 'rice ball', emoji: '🍙' },
    ],
    similar: ['あ', 'す', 'む'],
    tip: 'Look for the separate dot at the top right: お has it, あ does not.',
  },

  // ---------------------------------------------------------------- か row
  'か': {
    sound: '"ka", like the start of "car" without the r.',
    mnemonic: 'A karate fighter’s bent leg (the hooked stroke) smashes through a board, and a splinter flies off to the right. "KA!"',
    scene: '🥋💥',
    examples: [
      { w: 'かさ', kanji: '傘', romaji: 'kasa', en: 'umbrella', emoji: '☂️' },
      { w: 'かお', kanji: '顔', romaji: 'kao', en: 'face', emoji: '😊' },
      { w: 'かばん', romaji: 'kaban', en: 'bag', emoji: '👜' },
    ],
    similar: ['が', 'や'],
    tip: 'The little stroke on the right stands alone. Add the two marks ゛ and か becomes が (ga). At the end of a sentence か turns it into a question.',
  },
  'き': {
    sound: '"ki", like "key" but shorter.',
    mnemonic: 'A king’s sceptre: two golden bars across the staff and a curly grip at the bottom. He raises it high and booms: "I am the KI-ng!"',
    scene: '👑🙇',
    examples: [
      { w: 'き', kanji: '木', romaji: 'ki', en: 'tree', emoji: '🌳' },
      { w: 'きつね', romaji: 'kitsune', en: 'fox', emoji: '🦊' },
      { w: 'きいろ', kanji: '黄色', romaji: 'kiiro', en: 'yellow', emoji: '💛' },
    ],
    similar: ['さ', 'ち', 'ま'],
    tip: 'き has TWO crossbars, さ only one. When you write it by hand the bottom curve is a separate stroke; many fonts join it to the line above. Both are correct.',
  },
  'く': {
    sound: '"ku". The u is light and often almost silent, so it can sound like a quick "k".',
    mnemonic: 'A floor cushion folded in half, seen from the side. Fold it, flop onto it: "ku-shion!" (クッション is the Japanese word for cushion.)',
    scene: '🛋️😌',
    examples: [
      { w: 'くつ', kanji: '靴', romaji: 'kutsu', en: 'shoes', emoji: '👟' },
      { w: 'くるま', kanji: '車', romaji: 'kuruma', en: 'car', emoji: '🚗' },
      { w: 'くも', kanji: '雲', romaji: 'kumo', en: 'cloud', emoji: '☁️' },
    ],
    similar: ['へ', 'ぐ'],
    tip: 'く opens to the right like "<". へ is a flat little hill "^".',
  },
  'け': {
    sound: '"ke", like the "ke" in "kettle".',
    mnemonic: 'A kebab stand: the post on the left holds up a long skewer on the right, with a chunk of meat stuck across it. "Ke-bab, please!"',
    scene: '🍢🔥',
    examples: [
      { w: 'けむり', kanji: '煙', romaji: 'kemuri', en: 'smoke', emoji: '💨' },
      { w: 'けいたい', kanji: '携帯', romaji: 'keitai', en: 'mobile phone', emoji: '📱' },
      { w: 'けが', kanji: '怪我', romaji: 'kega', en: 'injury', emoji: '🩹' },
    ],
    similar: ['は', 'ほ', 'に'],
    tip: 'け ends with a plain long stroke. は and ほ end with a little loop at the bottom right.',
  },
  'こ': {
    sound: '"ko", like the start of "core" without the r.',
    mnemonic: 'Two coins lying on a table, one above the other. Count them: "Ko-in, ko-in."',
    scene: '🪙🪙',
    examples: [
      { w: 'こども', kanji: '子供', romaji: 'kodomo', en: 'child', emoji: '🧒' },
      { w: 'こめ', kanji: '米', romaji: 'kome', en: 'rice (uncooked)', emoji: '🌾' },
      { w: 'こえ', kanji: '声', romaji: 'koe', en: 'voice', emoji: '🗣️' },
    ],
    similar: ['い', 'に'],
    tip: 'こ lies down (two horizontal strokes); い stands up (two vertical strokes).',
  },

  // ---------------------------------------------------------------- さ row
  'さ': {
    sound: '"sa", like the "sa" in "salsa".',
    mnemonic: 'A salsa dancer: the cross is her arm thrown up high, and the curve below is her skirt swirling around. "Saaa-lsa!"',
    scene: '💃🎶',
    examples: [
      { w: 'さかな', kanji: '魚', romaji: 'sakana', en: 'fish', emoji: '🐟' },
      { w: 'さくら', kanji: '桜', romaji: 'sakura', en: 'cherry blossom', emoji: '🌸' },
      { w: 'さる', kanji: '猿', romaji: 'saru', en: 'monkey', emoji: '🐒' },
    ],
    similar: ['き', 'ち', 'ざ'],
    tip: 'さ has one crossbar (き has two). ち looks like さ flipped: its curve bulges to the right instead of opening to the right.',
  },
  'し': {
    sound: 'Like English "she". Written "shi", not "si".',
    mnemonic: 'A ski jump: shoot straight down and swoosh up at the end. Your skis hiss on the snow: "shiii!"',
    scene: '🎿❄️',
    examples: [
      { w: 'しお', kanji: '塩', romaji: 'shio', en: 'salt', emoji: '🧂' },
      { w: 'しろ', kanji: '白', romaji: 'shiro', en: 'white', emoji: '⚪' },
      { w: 'しか', kanji: '鹿', romaji: 'shika', en: 'deer', emoji: '🦌' },
    ],
    similar: ['つ', 'じ', 'ん'],
    tip: 'し goes down and curves up to the right. つ is a sideways curve going across. With ゛ it becomes じ (ji).',
  },
  'す': {
    sound: '"su". The u is often whispered, so です sounds like "dess".',
    mnemonic: 'A soup ladle hanging on a kitchen rail: the rail is the bar, the handle loops once and the ladle dangles down. Time for soup!',
    scene: '🥄🍲',
    examples: [
      { w: 'すし', kanji: '寿司', romaji: 'sushi', en: 'sushi', emoji: '🍣' },
      { w: 'すいか', romaji: 'suika', en: 'watermelon', emoji: '🍉' },
      { w: 'すき', kanji: '好き', romaji: 'suki', en: 'to like', emoji: '❤️' },
    ],
    similar: ['お', 'む', 'ず'],
    tip: 'す has no dots. お and む both have an extra dot on the right.',
  },
  'せ': {
    sound: '"se", like the "se" in "set".',
    mnemonic: 'Someone holding a selfie stick (the long bar) with both hands, one hand curling under it. "Se-lfie time!"',
    scene: '🤳📸',
    examples: [
      { w: 'せんせい', kanji: '先生', romaji: 'sensei', en: 'teacher', emoji: '🧑‍🏫' },
      { w: 'せかい', kanji: '世界', romaji: 'sekai', en: 'world', emoji: '🌍' },
      { w: 'せみ', romaji: 'semi', en: 'cicada', emoji: '🦗' },
    ],
    similar: ['さ', 'や', 'ぜ'],
    tip: 'せ has one long bar crossed by two downstrokes: the right one is short with a tiny hook, the left one drops and bends right along the bottom.',
  },
  'そ': {
    sound: '"so", like the start of "sore" without the r.',
    mnemonic: 'A soft-serve ice cream: the zigzag is the swirl on top and the long curve is a drip running down the side. In Japan it is called ソフトクリーム (sofuto kuriimu).',
    scene: '🍦',
    examples: [
      { w: 'そら', kanji: '空', romaji: 'sora', en: 'sky', emoji: '🌤️' },
      { w: 'そば', romaji: 'soba', en: 'buckwheat noodles', emoji: '🍜' },
      { w: 'そと', kanji: '外', romaji: 'soto', en: 'outside', emoji: '🏞️' },
    ],
    similar: ['て', 'ろ', 'ぞ'],
    tip: 'Some fonts split the top zigzag into two pieces. Both versions are correct.',
  },

  // ---------------------------------------------------------------- た row
  'た': {
    sound: '"ta". Tongue touches just behind the top teeth, with less puff of air than an English t.',
    mnemonic: 'A taco stand: the cross on the left is the signpost, and the two strokes on the right are two tacos stacked up. "Ta-co time!"',
    scene: '🌮🌮',
    examples: [
      { w: 'たまご', kanji: '卵', romaji: 'tamago', en: 'egg', emoji: '🥚' },
      { w: 'たこ', romaji: 'tako', en: 'octopus', emoji: '🐙' },
      { w: 'たべもの', kanji: '食べ物', romaji: 'tabemono', en: 'food', emoji: '🍱' },
    ],
    similar: ['な', 'に', 'だ'],
    tip: 'た’s right side is two plain strokes (like こ). な has a loop at the bottom right.',
  },
  'ち': {
    sound: 'Like the "chee" in "cheese", but short. Written "chi", not "ti".',
    mnemonic: 'A fat little chick in profile: a tiny cross-shaped crest on its head and a big round belly bulging to the right. "Chi-chi-chi!"',
    scene: '🐤',
    examples: [
      { w: 'ちず', kanji: '地図', romaji: 'chizu', en: 'map', emoji: '🗺️' },
      { w: 'ちいさい', kanji: '小さい', romaji: 'chiisai', en: 'small', emoji: '🐜' },
      { w: 'ちかてつ', kanji: '地下鉄', romaji: 'chikatetsu', en: 'subway', emoji: '🚇' },
    ],
    similar: ['さ', 'ら', 'ぢ'],
    tip: 'ち’s belly bulges to the right (like a 5); さ’s curve opens to the right.',
  },
  'つ': {
    sound: '"tsu", like the "ts" at the end of "cats" plus a short u. Practise "cats-u, cats-u".',
    mnemonic: 'The round back of a cat curled up for a nap, seen from the side. Shh, let the ca-ts-u sleep.',
    scene: '🐈💤',
    examples: [
      { w: 'つき', kanji: '月', romaji: 'tsuki', en: 'moon', emoji: '🌙' },
      { w: 'つめ', kanji: '爪', romaji: 'tsume', en: 'nail (finger/toe)', emoji: '💅' },
      { w: 'つくえ', kanji: '机', romaji: 'tsukue', en: 'desk', emoji: '🪑' },
    ],
    similar: ['し', 'う', 'づ'],
    tip: 'Written small (っ) it is not read at all: it makes a tiny pause that doubles the next consonant, as in きって (kitte, stamp).',
  },
  'て': {
    sound: '"te", like the "te" in "ten".',
    mnemonic: 'て even means "hand" (手)! Picture an arm stretched along the top and a hand hanging down from it, ready to grab something.',
    scene: '✋',
    examples: [
      { w: 'て', kanji: '手', romaji: 'te', en: 'hand', emoji: '✋' },
      { w: 'てがみ', kanji: '手紙', romaji: 'tegami', en: 'letter (mail)', emoji: '✉️' },
      { w: 'てんき', kanji: '天気', romaji: 'tenki', en: 'weather', emoji: '⛅' },
    ],
    similar: ['そ', 'ろ', 'で'],
    tip: 'て is one smooth stroke: across, then down and curving back left. そ zigzags first.',
  },
  'と': {
    sound: '"to", like the start of "torn" without the r.',
    mnemonic: 'A tortoise peeking out: the curve is the side of its shell and the little slanted stroke is its head poking out. Slow and steady, the "to-rtoise" wins.',
    scene: '🐢',
    examples: [
      { w: 'とり', kanji: '鳥', romaji: 'tori', en: 'bird', emoji: '🐦' },
      { w: 'とけい', kanji: '時計', romaji: 'tokei', en: 'clock, watch', emoji: '🕐' },
      { w: 'ともだち', kanji: '友達', romaji: 'tomodachi', en: 'friend', emoji: '👫' },
    ],
    similar: ['ど', 'こ'],
    tip: 'As a particle と means "and" or "with": いぬとねこ = dogs and cats.',
  },

  // ---------------------------------------------------------------- な row
  'な': {
    sound: '"na", like the "na" in "banana".',
    mnemonic: 'A cowboy holds up a cross-shaped stick and swings a lasso (the loop at the bottom right). The horse he is catching neighs: "Naaay!"',
    scene: '🤠🐴',
    examples: [
      { w: 'なつ', kanji: '夏', romaji: 'natsu', en: 'summer', emoji: '☀️' },
      { w: 'なべ', kanji: '鍋', romaji: 'nabe', en: 'pot, hot pot', emoji: '🍲' },
      { w: 'なまえ', kanji: '名前', romaji: 'namae', en: 'name', emoji: '📛' },
    ],
    similar: ['た', 'ほ'],
    tip: 'な has a loop at the bottom right; た does not.',
  },
  'に': {
    sound: '"ni", like "knee" but short.',
    mnemonic: 'A ninja (the tall stroke on the left) flicks two flat throwing blades to the right. "Ni-n-ja!"',
    scene: '🥷💨',
    examples: [
      { w: 'にく', kanji: '肉', romaji: 'niku', en: 'meat', emoji: '🍖' },
      { w: 'にわ', kanji: '庭', romaji: 'niwa', en: 'garden', emoji: '🏡' },
      { w: 'にほん', kanji: '日本', romaji: 'nihon', en: 'Japan', emoji: '🗾' },
    ],
    similar: ['こ', 'け', 'た'],
    tip: 'に = a standing line + こ. け has a long stroke on the right instead of こ.',
  },
  'ぬ': {
    sound: '"nu", like "noo" in "noodle" but short.',
    mnemonic: 'A plush toy dangling from a bag: two crossed strings, a big round body and a little curled tail at the end. A plush toy is a ぬいぐるみ (nuigurumi)!',
    scene: '🧸🎒',
    examples: [
      { w: 'ぬいぐるみ', romaji: 'nuigurumi', en: 'stuffed toy, plush', emoji: '🧸' },
      { w: 'いぬ', kanji: '犬', romaji: 'inu', en: 'dog', emoji: '🐕' },
      { w: 'ぬる', kanji: '塗る', romaji: 'nuru', en: 'to paint, to spread on', emoji: '🖌️' },
    ],
    similar: ['め', 'ね', 'あ'],
    tip: 'ぬ = め with a small loop at the end. If there is no loop, it is め.',
  },
  'ね': {
    sound: '"ne", like the "ne" in "net".',
    mnemonic: 'A fishing net: the pole stands on the left, the net swings out to the right and curls up at the end with a fish caught inside. "Ne-t full of fish!"',
    scene: '🎣🐟',
    examples: [
      { w: 'ねこ', kanji: '猫', romaji: 'neko', en: 'cat', emoji: '🐈' },
      { w: 'ねずみ', romaji: 'nezumi', en: 'mouse', emoji: '🐭' },
      { w: 'ねる', kanji: '寝る', romaji: 'neru', en: 'to sleep', emoji: '😴' },
    ],
    similar: ['れ', 'わ', 'ぬ'],
    tip: 'ね ends in a loop, れ ends with a kick to the right, わ ends with a round back. At the end of a sentence ね means "right?" or "isn’t it?".',
  },
  'の': {
    sound: '"no", like the start of "north".',
    mnemonic: 'A whirlpool spinning in the water. A swimmer shouts: "NO! Don’t swim into it!"',
    scene: '🌀🏊',
    examples: [
      { w: 'のみもの', kanji: '飲み物', romaji: 'nomimono', en: 'drink', emoji: '🥤' },
      { w: 'のりもの', kanji: '乗り物', romaji: 'norimono', en: 'vehicle, ride', emoji: '🚌' },
      { w: 'のり', kanji: '海苔', romaji: 'nori', en: 'dried seaweed', emoji: '🍙' },
    ],
    similar: ['め', 'ぬ', 'あ'],
    tip: 'の is a very common particle meaning "of" or "\'s": わたしの = my, mine.',
  },

  // ---------------------------------------------------------------- は row
  'は': {
    sound: '"ha", like the "ha" in "hard". As the topic particle は it is read "wa".',
    mnemonic: 'A hat rack: the pole stands on the left, and on the right a hat hangs from a hook by its looped strap. "Ha-ng your hat here!"',
    scene: '🎩🧥',
    examples: [
      { w: 'はな', kanji: '花', romaji: 'hana', en: 'flower', emoji: '🌸' },
      { w: 'はし', kanji: '箸', romaji: 'hashi', en: 'chopsticks', emoji: '🥢' },
      { w: 'はさみ', romaji: 'hasami', en: 'scissors', emoji: '✂️' },
    ],
    similar: ['ほ', 'け', 'ば', 'ぱ'],
    tip: 'は has one crossbar, ほ has two. In こんにちは and わたしは the は is the particle, so it is read "wa".',
  },
  'ひ': {
    sound: '"hi", like "he" but breathier, close to the "ch" in German "ich".',
    mnemonic: 'A hippo yawning: the deep curve is its huge open mouth and the little bumps on either side are its ears. "Hi-ppo!"',
    scene: '🦛',
    examples: [
      { w: 'ひと', kanji: '人', romaji: 'hito', en: 'person', emoji: '🧍' },
      { w: 'ひ', kanji: '火', romaji: 'hi', en: 'fire', emoji: '🔥' },
      { w: 'ひこうき', kanji: '飛行機', romaji: 'hikouki', en: 'airplane', emoji: '✈️' },
    ],
    similar: ['び', 'ぴ'],
    tip: 'ひ is one stroke. Two marks make it び (bi), a small circle makes it ぴ (pi).',
  },
  'ふ': {
    sound: 'Between "h" and "f": blow gently through slightly rounded lips, as if cooling hot soup. Your top teeth do NOT touch your lip.',
    mnemonic: 'Blowing out birthday candles: the swoosh in the middle is your puff of air, the dots on both sides are flames flickering away. "Fuuu!"',
    scene: '🎂🌬️',
    examples: [
      { w: 'ふね', kanji: '船', romaji: 'fune', en: 'ship, boat', emoji: '🚢' },
      { w: 'ふゆ', kanji: '冬', romaji: 'fuyu', en: 'winter', emoji: '⛄' },
      { w: 'ふく', kanji: '服', romaji: 'fuku', en: 'clothes', emoji: '👕' },
    ],
    similar: ['ぶ', 'ぷ'],
    tip: 'Romaji is "fu" (sometimes typed "hu"). Keep the sound soft: it is a puff, not a hard English f.',
  },
  'へ': {
    sound: '"he", like the "he" in "help". As the direction particle へ it is read "e".',
    mnemonic: 'A tiny hill. Two hikers meet at the very top and wave: "Hey!"',
    scene: '⛰️👋',
    examples: [
      { w: 'へや', kanji: '部屋', romaji: 'heya', en: 'room', emoji: '🛏️' },
      { w: 'へび', kanji: '蛇', romaji: 'hebi', en: 'snake', emoji: '🐍' },
      { w: 'へいわ', kanji: '平和', romaji: 'heiwa', en: 'peace', emoji: '☮️' },
    ],
    similar: ['く', 'べ', 'ぺ'],
    tip: 'Hiragana へ and katakana ヘ look almost identical. The particle へ ("to, towards") is read "e": がっこうへ = to school.',
  },
  'ほ': {
    sound: '"ho", like the start of "horn" without the r.',
    mnemonic: 'A hockey goal: the post on the left, two sticks lined up on the right, and the puck swirling in a loop at the bottom. "Ho-ckey!"',
    scene: '🏒🥅',
    examples: [
      { w: 'ほし', kanji: '星', romaji: 'hoshi', en: 'star', emoji: '⭐' },
      { w: 'ほん', kanji: '本', romaji: 'hon', en: 'book', emoji: '📖' },
      { w: 'ほね', kanji: '骨', romaji: 'hone', en: 'bone', emoji: '🦴' },
    ],
    similar: ['は', 'ま', 'け'],
    tip: 'ほ has two crossbars on the right and its line does not poke out above the top one. は has only one crossbar, with the line poking through.',
  },

  // ---------------------------------------------------------------- ま row
  'ま': {
    sound: '"ma", like the "ma" in "mama".',
    mnemonic: 'A ship’s mast with two sails across it, and the rope coiled in a loop at its foot. Hoist the "ma-st"!',
    scene: '⛵',
    examples: [
      { w: 'まど', kanji: '窓', romaji: 'mado', en: 'window', emoji: '🪟' },
      { w: 'まち', kanji: '町', romaji: 'machi', en: 'town', emoji: '🏘️' },
      { w: 'まつり', kanji: '祭り', romaji: 'matsuri', en: 'festival', emoji: '🏮' },
    ],
    similar: ['も', 'ほ', 'よ'],
    tip: 'ま’s line goes down through two bars and ends in a loop. も’s line curves up at the bottom with no loop. よ has only one bar.',
  },
  'み': {
    sound: '"mi", like "me" but short.',
    mnemonic: 'A singer warming up: the loop is the microphone cable, the long stroke is the mic stand. "Mi-mi-mi-miii!"',
    scene: '🎤🎶',
    examples: [
      { w: 'みず', kanji: '水', romaji: 'mizu', en: 'water', emoji: '💧' },
      { w: 'みみ', kanji: '耳', romaji: 'mimi', en: 'ear', emoji: '👂' },
      { w: 'みせ', kanji: '店', romaji: 'mise', en: 'shop', emoji: '🏪' },
    ],
    similar: ['ゆ'],
    tip: 'み has a loop on the left and a short crossing stroke on the right. ゆ is round with a long line through the middle.',
  },
  'む': {
    sound: '"mu". The u is light; it can sound like a quick "m".',
    mnemonic: 'A French horn: the loop is the coiled brass tube, the tail sweeping right is the bell, and the dot is a deep note puffing out: "Muuu."',
    scene: '🎺🎶',
    examples: [
      { w: 'むし', kanji: '虫', romaji: 'mushi', en: 'insect, bug', emoji: '🐛' },
      { w: 'むら', kanji: '村', romaji: 'mura', en: 'village', emoji: '🏡' },
      { w: 'むすこ', kanji: '息子', romaji: 'musuko', en: 'son', emoji: '👦' },
    ],
    similar: ['す', 'お'],
    tip: 'む has a loop, a tail to the right, and a dot. す has no dot; お’s dot sits at the top right and it has no tail.',
  },
  'め': {
    sound: '"me", like the "me" in "met".',
    mnemonic: 'A medal hanging from crossed ribbons: the short stroke and the long stroke cross at the top, and the long one swings round into the round medal. "Me-dal for you!"',
    scene: '🏅🎀',
    examples: [
      { w: 'め', kanji: '目', romaji: 'me', en: 'eye', emoji: '👁️' },
      { w: 'めがね', kanji: '眼鏡', romaji: 'megane', en: 'glasses', emoji: '👓' },
      { w: 'ゆめ', kanji: '夢', romaji: 'yume', en: 'dream', emoji: '💭' },
    ],
    similar: ['ぬ', 'の', 'あ'],
    tip: 'め ends open; ぬ ends with an extra little loop. Handy fact: the word め itself means "eye" (目).',
  },
  'も': {
    sound: '"mo", like the start of "more" without the r.',
    mnemonic: 'Two flat slices of mochi (rice cake) speared on a skewer that curls up at the bottom. Mo-chi, mo-chi, munch!',
    scene: '🍡',
    examples: [
      { w: 'もも', kanji: '桃', romaji: 'momo', en: 'peach', emoji: '🍑' },
      { w: 'もり', kanji: '森', romaji: 'mori', en: 'forest', emoji: '🌲' },
      { w: 'もの', kanji: '物', romaji: 'mono', en: 'thing', emoji: '📦' },
    ],
    similar: ['ま', 'し'],
    tip: 'も’s line hooks up to the right at the bottom with no loop. As a particle も means "also": わたしも = me too.',
  },

  // ---------------------------------------------------------------- や row
  'や': {
    sound: '"ya", like the "ya" in "yard".',
    mnemonic: 'Yarn and a knitting needle: the long slanted stroke is the needle, the curve is yarn wrapped around it, and the dash is a loose end. "Ya-rn!"',
    scene: '🧶',
    examples: [
      { w: 'やま', kanji: '山', romaji: 'yama', en: 'mountain', emoji: '⛰️' },
      { w: 'やさい', kanji: '野菜', romaji: 'yasai', en: 'vegetables', emoji: '🥕' },
      { w: 'やきとり', kanji: '焼き鳥', romaji: 'yakitori', en: 'grilled chicken skewers', emoji: '🍢' },
    ],
    similar: ['か', 'せ'],
    tip: 'Written small (ゃ) after an i-sound kana, it makes a combo: き + ゃ = きゃ (kya).',
  },
  'ゆ': {
    sound: 'Like English "you", but short.',
    mnemonic: 'Someone soaking in a round hot tub, leaning back on a tall pole: "Ahh, you should try this!" Fun fact: hot-spring curtains in Japan show a big ゆ (湯, hot water).',
    scene: '♨️🛁',
    examples: [
      { w: 'ゆき', kanji: '雪', romaji: 'yuki', en: 'snow', emoji: '❄️' },
      { w: 'ゆび', kanji: '指', romaji: 'yubi', en: 'finger', emoji: '☝️' },
      { w: 'ゆうびんきょく', kanji: '郵便局', romaji: 'yuubinkyoku', en: 'post office', emoji: '🏤' },
    ],
    similar: ['よ', 'み'],
    tip: 'Written small (ゅ) it forms combos like きゅ (kyu) and しゅ (shu).',
  },
  'よ': {
    sound: '"yo", like the "yo" in "yogurt".',
    mnemonic: 'A yoga tree pose: stand tall (the long line), stretch one arm out to the side (the short bar) and bend your knee into a loop at the bottom. "Yo-ga time!"',
    scene: '🧘',
    examples: [
      { w: 'よる', kanji: '夜', romaji: 'yoru', en: 'night', emoji: '🌃' },
      { w: 'よむ', kanji: '読む', romaji: 'yomu', en: 'to read', emoji: '📖' },
      { w: 'ようふく', kanji: '洋服', romaji: 'youfuku', en: 'clothes (Western style)', emoji: '👗' },
    ],
    similar: ['ま', 'ほ', 'ゆ'],
    tip: 'よ has one bar on the right side only; ま has two bars crossing the line. At the end of a sentence よ adds "I tell you!".',
  },

  // ---------------------------------------------------------------- ら row
  'ら': {
    sound: '"ra", but the r is a quick tap of the tongue behind the top teeth, somewhere between r, l and d. Never roll it or growl it.',
    mnemonic: 'An old radio: the slanted dash is its antenna sticking up, and the round curve below is the speaker. Turn on the "ra-dio"!',
    scene: '📻',
    examples: [
      { w: 'らくだ', romaji: 'rakuda', en: 'camel', emoji: '🐫' },
      { w: 'らいねん', kanji: '来年', romaji: 'rainen', en: 'next year', emoji: '📅' },
      { w: 'さくら', kanji: '桜', romaji: 'sakura', en: 'cherry blossom', emoji: '🌸' },
    ],
    similar: ['ち', 'う', 'ろ'],
    tip: 'ら starts with a separate slanted dash, then a line that drops and curves. う has a flat dash; ち has a full cross on top.',
  },
  'り': {
    sound: '"ri", with the quick tongue tap: somewhere between "ree", "lee" and "dee".',
    mnemonic: 'A river running between two banks: a short bank on the left and a long one on the right that the water follows downstream. "Ri-ver!"',
    scene: '🏞️',
    examples: [
      { w: 'りんご', romaji: 'ringo', en: 'apple', emoji: '🍎' },
      { w: 'りす', romaji: 'risu', en: 'squirrel', emoji: '🐿️' },
      { w: 'くすり', kanji: '薬', romaji: 'kusuri', en: 'medicine', emoji: '💊' },
    ],
    similar: ['い', 'こ'],
    tip: 'In り the right stroke is longer and flows down. In い both strokes are short and similar.',
  },
  'る': {
    sound: '"ru", with the quick tongue tap (between ru, lu and du).',
    mnemonic: 'A shoelace: it zigzags down the shoe and ends in a little loop. Laces tied, ready, run!',
    scene: '👟🏃',
    examples: [
      { w: 'はる', kanji: '春', romaji: 'haru', en: 'spring (season)', emoji: '🌷' },
      { w: 'くるま', kanji: '車', romaji: 'kuruma', en: 'car', emoji: '🚗' },
      { w: 'さる', kanji: '猿', romaji: 'saru', en: 'monkey', emoji: '🐒' },
    ],
    similar: ['ろ', 'ら'],
    tip: 'る ends in a loop, ろ does not. Many verbs end in る: たべる (to eat), みる (to see).',
  },
  'れ': {
    sound: '"re", with the quick tongue tap (between re, le and de).',
    mnemonic: 'Someone leaning on a tall lamppost to relax, one arm crossing in front and a foot kicking out to the right.',
    scene: '🦵😎',
    examples: [
      { w: 'れきし', kanji: '歴史', romaji: 'rekishi', en: 'history', emoji: '📜' },
      { w: 'れいぞうこ', kanji: '冷蔵庫', romaji: 'reizouko', en: 'refrigerator', emoji: '🧊' },
      { w: 'これ', romaji: 'kore', en: 'this (thing)', emoji: '👉' },
    ],
    similar: ['ね', 'わ', 'ぬ'],
    tip: 'れ ends with a kick out to the right; ね ends with a loop; わ ends with a round back.',
  },
  'ろ': {
    sound: '"ro", with the quick tongue tap (between ro, lo and do).',
    mnemonic: 'A rocking horse seen from the side: the zigzag is its head and neck, the big curve is the rocker underneath. It rocks: ro, ro, ro. No loop at the end (that would be る).',
    scene: '🐴🎠',
    examples: [
      { w: 'ろうそく', romaji: 'rousoku', en: 'candle', emoji: '🕯️' },
      { w: 'いろ', kanji: '色', romaji: 'iro', en: 'colour', emoji: '🎨' },
      { w: 'ふろ', kanji: '風呂', romaji: 'furo', en: 'bath', emoji: '🛁' },
    ],
    similar: ['る', 'ら', 'う'],
    tip: 'ろ = る without the loop.',
  },

  // ---------------------------------------------------------------- わ / を / ん
  'わ': {
    sound: '"wa", like the "wa" in "water" (British), lips only slightly rounded.',
    mnemonic: 'The tall line is a pier post; a wave rushes in, curls around it and rolls back. The swimmers scream: "Waaah!"',
    scene: '🌊😱',
    examples: [
      { w: 'わたし', kanji: '私', romaji: 'watashi', en: 'I, me', emoji: '🙋' },
      { w: 'わに', romaji: 'wani', en: 'crocodile', emoji: '🐊' },
      { w: 'かわ', kanji: '川', romaji: 'kawa', en: 'river', emoji: '🏞️' },
    ],
    similar: ['ね', 'れ', 'ぬ'],
    tip: 'わ ends with a round back and no loop or kick. Don’t mix it up with the particle は, which is also read "wa".',
  },
  'を': {
    sound: 'Read exactly like お ("o") in modern Japanese. The romaji "wo" (and typing "wo" on a keyboard) comes from an older pronunciation.',
    mnemonic: 'Someone carrying a heavy box on their shoulder (the cross at the top) and walking off with it. を marks the OBJECT: the thing the action is done to.',
    scene: '📦🚶',
    examples: [
      { w: 'ほんをよむ', kanji: '本を読む', romaji: 'hon o yomu', en: 'to read a book', emoji: '📖' },
      { w: 'みずをのむ', kanji: '水を飲む', romaji: 'mizu o nomu', en: 'to drink water', emoji: '💧' },
      { w: 'てをあらう', kanji: '手を洗う', romaji: 'te o arau', en: 'to wash your hands', emoji: '🧼' },
    ],
    similar: ['お', 'ち'],
    tip: 'を is (almost) only used as a particle, never inside normal words. Sound = お, job = "object marker".',
  },
  'ん': {
    sound: 'A nasal "n" that is a whole beat on its own. Before b/p/m it sounds like "m" (さんぽ), before k/g like the "ng" in "sing", and at the end of a word it is a soft hum in the nose.',
    mnemonic: 'Someone slumped with their chin on their hand, thinking hard and humming "Nnnn..."',
    scene: '🤔',
    examples: [
      { w: 'みかん', romaji: 'mikan', en: 'mandarin orange', emoji: '🍊' },
      { w: 'でんしゃ', kanji: '電車', romaji: 'densha', en: 'train', emoji: '🚃' },
      { w: 'ほん', kanji: '本', romaji: 'hon', en: 'book', emoji: '📖' },
    ],
    similar: ['え', 'そ'],
    tip: 'ん never starts a word. Give it its own full beat: せんせい has four beats, se-n-se-i. Type "nn" to get ん.',
  },

  // ---------------------------------------------------------------- dakuten: が row
  'が': {
    sound: '"ga" with a hard g as in "go". Voiced: your throat hums (か + voice). Some speakers soften it to a nasal "nga" in the middle of words.',
    mnemonic: 'The karate kick from か, but now the fighter is dripping two drops of sweat (゛) and roars even louder: "GA!"',
    scene: '🥋💦',
    examples: [
      { w: 'がっこう', kanji: '学校', romaji: 'gakkou', en: 'school', emoji: '🏫' },
      { w: 'がいこく', kanji: '外国', romaji: 'gaikoku', en: 'foreign country', emoji: '🌍' },
      { w: 'めがね', kanji: '眼鏡', romaji: 'megane', en: 'glasses', emoji: '👓' },
    ],
    similar: ['か'],
    tip: 'Note the small っ in がっこう: hold a tiny pause before the k (gak-kou). が is also a particle marking the subject.',
  },
  'ぎ': {
    sound: '"gi" with a hard g, as in "geese" (not soft like "giraffe").',
    mnemonic: 'The king’s sceptre from き, now with two jewels (゛) glinting at the top. What a gift!',
    scene: '👑💎',
    examples: [
      { w: 'ぎんこう', kanji: '銀行', romaji: 'ginkou', en: 'bank', emoji: '🏦' },
      { w: 'かぎ', kanji: '鍵', romaji: 'kagi', en: 'key', emoji: '🔑' },
      { w: 'うさぎ', romaji: 'usagi', en: 'rabbit', emoji: '🐇' },
    ],
    similar: ['き', 'ざ'],
  },
  'ぐ': {
    sound: '"gu", like "goo" but short, with a voiced g.',
    mnemonic: 'The folded cushion from く gets two buttons (゛) sewn on. Now it looks goo-d as new!',
    scene: '🛋️🔘',
    examples: [
      { w: 'かぐ', kanji: '家具', romaji: 'kagu', en: 'furniture', emoji: '🛋️' },
      { w: 'どうぐ', kanji: '道具', romaji: 'dougu', en: 'tool', emoji: '🔧' },
      { w: 'ぐるぐる', romaji: 'guruguru', en: 'round and round (sound word)', emoji: '🌀' },
    ],
    similar: ['く', 'べ'],
  },
  'げ': {
    sound: '"ge", like the "ge" in "get".',
    mnemonic: 'The kebab stand from け, now with two sizzling sparks (゛). Get in line!',
    scene: '🍢✨',
    examples: [
      { w: 'げんき', kanji: '元気', romaji: 'genki', en: 'healthy, full of energy', emoji: '💪' },
      { w: 'げつようび', kanji: '月曜日', romaji: 'getsuyoubi', en: 'Monday', emoji: '📅' },
      { w: 'かげ', kanji: '影', romaji: 'kage', en: 'shadow', emoji: '👤' },
    ],
    similar: ['け', 'ば'],
  },
  'ご': {
    sound: '"go", like the start of "gore" without the r.',
    mnemonic: 'The two coins from こ get two more tiny coins (゛) on top. Now you have enough to go shopping!',
    scene: '🪙🛍️',
    examples: [
      { w: 'ごはん', kanji: 'ご飯', romaji: 'gohan', en: 'cooked rice, meal', emoji: '🍚' },
      { w: 'ご', kanji: '五', romaji: 'go', en: 'five', emoji: '5️⃣' },
      { w: 'りんご', romaji: 'ringo', en: 'apple', emoji: '🍎' },
    ],
    similar: ['こ', 'に'],
  },

  // ---------------------------------------------------------------- dakuten: ざ row
  'ざ': {
    sound: '"za", like the "za" in "pizza" said with a buzzing z (not "ts").',
    mnemonic: 'The salsa dancer from さ has danced so long she needs a nap: the two marks are her sleepy "Zz". "Zaaa..."',
    scene: '💃💤',
    examples: [
      { w: 'ざっし', kanji: '雑誌', romaji: 'zasshi', en: 'magazine', emoji: '📰' },
      { w: 'ひざ', kanji: '膝', romaji: 'hiza', en: 'knee', emoji: '🦵' },
      { w: 'ざんねん', kanji: '残念', romaji: 'zannen', en: 'what a pity', emoji: '😞' },
    ],
    similar: ['さ', 'ぎ', 'ち'],
  },
  'じ': {
    sound: '"ji", like the "jee" in "jeep". Written "ji" (not "zi").',
    mnemonic: 'The ski jump from し, but now two snowflakes (゛) fly off as you land. Jump, jump: "Jiii!"',
    scene: '🎿🏅',
    examples: [
      { w: 'じかん', kanji: '時間', romaji: 'jikan', en: 'time', emoji: '⏰' },
      { w: 'じしょ', kanji: '辞書', romaji: 'jisho', en: 'dictionary', emoji: '📕' },
      { w: 'じてんしゃ', kanji: '自転車', romaji: 'jitensha', en: 'bicycle', emoji: '🚲' },
    ],
    similar: ['し', 'ぢ'],
    tip: 'ぢ has exactly the same sound but is rare. When you hear "ji", write じ almost every time.',
  },
  'ず': {
    sound: '"zu", a buzzing z plus a short u. Many speakers start it with a light "d", like "dzu".',
    mnemonic: 'The soup ladle from す, and two drops (゛) of soup splash off. Zup, zup!',
    scene: '🥄💧',
    examples: [
      { w: 'みず', kanji: '水', romaji: 'mizu', en: 'water', emoji: '💧' },
      { w: 'ちず', kanji: '地図', romaji: 'chizu', en: 'map', emoji: '🗺️' },
      { w: 'すずめ', kanji: '雀', romaji: 'suzume', en: 'sparrow', emoji: '🐦' },
    ],
    similar: ['す', 'づ'],
    tip: 'づ has the same sound but is rare. When you hear "zu", write ず almost every time.',
  },
  'ぜ': {
    sound: '"ze", like the "ze" in "zest".',
    mnemonic: 'The selfie stick from せ, plus two sparkles (゛): the photo is so good it gets zero filters.',
    scene: '🤳✨',
    examples: [
      { w: 'ぜんぶ', kanji: '全部', romaji: 'zenbu', en: 'all, everything', emoji: '💯' },
      { w: 'かぜ', kanji: '風', romaji: 'kaze', en: 'wind', emoji: '🌬️' },
      { w: 'ぜったい', kanji: '絶対', romaji: 'zettai', en: 'absolutely, definitely', emoji: '✅' },
    ],
    similar: ['せ', 'ざ'],
    tip: 'かぜ also means "a cold" (風邪). Context tells you which.',
  },
  'ぞ': {
    sound: '"zo", like the start of "zorro" with a buzzing z.',
    mnemonic: 'The soft-serve from そ gets two chocolate chips (゛) on top, and the kids zoom over to grab it!',
    scene: '🍦🍫',
    examples: [
      { w: 'ぞう', kanji: '象', romaji: 'zou', en: 'elephant', emoji: '🐘' },
      { w: 'かぞく', kanji: '家族', romaji: 'kazoku', en: 'family', emoji: '👪' },
      { w: 'なぞなぞ', romaji: 'nazonazo', en: 'riddle', emoji: '❓' },
    ],
    similar: ['そ', 'ぜ'],
  },

  // ---------------------------------------------------------------- dakuten: だ row
  'だ': {
    sound: '"da", like the "da" in "dark". Voiced version of た.',
    mnemonic: 'The taco stand from た with two dashes of hot sauce (゛). One bite and you dance!',
    scene: '🌮🌶️',
    examples: [
      { w: 'だいがく', kanji: '大学', romaji: 'daigaku', en: 'university', emoji: '🎓' },
      { w: 'からだ', kanji: '体', romaji: 'karada', en: 'body', emoji: '🧍' },
      { w: 'ひだり', kanji: '左', romaji: 'hidari', en: 'left', emoji: '⬅️' },
    ],
    similar: ['た', 'な'],
  },
  'ぢ': {
    sound: 'Sounds exactly like じ ("ji"). It is rare: you mostly see it when ち gets voiced in a compound word or after another ち.',
    mnemonic: 'The fat chick from ち gets two tiny feathers (゛). It is such a rare bird that you will hardly ever spot one.',
    scene: '🐤🪶',
    examples: [
      { w: 'はなぢ', kanji: '鼻血', romaji: 'hanaji', en: 'nosebleed (はな nose + ち blood)', emoji: '🩸' },
      { w: 'ちぢむ', kanji: '縮む', romaji: 'chijimu', en: 'to shrink', emoji: '🤏' },
    ],
    similar: ['ち', 'じ', 'さ'],
    tip: 'Romaji "ji" (sometimes "di" for typing). In everyday writing じ is used almost always; ぢ appears only in words like はなぢ and ちぢむ.',
  },
  'づ': {
    sound: 'Sounds exactly like ず ("zu"). It is rare: you mostly see it when つ gets voiced in a compound word or after another つ.',
    mnemonic: 'The sleeping cat from つ, with two little paw prints (゛) beside it. A rare sight: the cat almost never wakes up.',
    scene: '🐈🐾',
    examples: [
      { w: 'つづく', kanji: '続く', romaji: 'tsuzuku', en: 'to continue', emoji: '▶️' },
      { w: 'みかづき', kanji: '三日月', romaji: 'mikazuki', en: 'crescent moon (つき moon)', emoji: '🌙' },
      { w: 'てづくり', kanji: '手作り', romaji: 'tezukuri', en: 'handmade (つくる to make)', emoji: '🧶' },
    ],
    similar: ['つ', 'ず'],
    tip: 'Romaji "zu" (sometimes "du" for typing). When you hear "zu", write ず unless the word comes from つ like these.',
  },
  'で': {
    sound: '"de", like the "de" in "desk".',
    mnemonic: 'The hand from て, now holding two dice (゛). Roll them: who goes first?',
    scene: '✋🎲',
    examples: [
      { w: 'でんわ', kanji: '電話', romaji: 'denwa', en: 'telephone', emoji: '☎️' },
      { w: 'でぐち', kanji: '出口', romaji: 'deguchi', en: 'exit', emoji: '🚪' },
      { w: 'でんしゃ', kanji: '電車', romaji: 'densha', en: 'train', emoji: '🚃' },
    ],
    similar: ['て', 'そ'],
    tip: 'で is also a very common particle: "at, by, with" (バスでいく = go by bus).',
  },
  'ど': {
    sound: '"do", like the start of "door" without the r.',
    mnemonic: 'The tortoise from と, with two drops of water (゛) on its shell: it just dove out of the pond.',
    scene: '🐢💧',
    examples: [
      { w: 'どうぶつ', kanji: '動物', romaji: 'doubutsu', en: 'animal', emoji: '🐾' },
      { w: 'どこ', romaji: 'doko', en: 'where?', emoji: '❓' },
      { w: 'まど', kanji: '窓', romaji: 'mado', en: 'window', emoji: '🪟' },
    ],
    similar: ['と'],
  },

  // ---------------------------------------------------------------- dakuten: ば row
  'ば': {
    sound: '"ba", like "ba" in "bar" without the r. Voiced: lips together, throat humming, then open.',
    mnemonic: 'The hat rack from は, and two bees (゛) buzz around the hat. "Bzz... ba!"',
    scene: '🎩🐝',
    examples: [
      { w: 'ばら', romaji: 'bara', en: 'rose', emoji: '🌹' },
      { w: 'ことば', kanji: '言葉', romaji: 'kotoba', en: 'word, language', emoji: '💬' },
      { w: 'ばしょ', kanji: '場所', romaji: 'basho', en: 'place', emoji: '📍' },
    ],
    similar: ['は', 'ぱ', 'ほ', 'け'],
    tip: 'Two marks (゛) = b. Small circle (゜) = p. Look closely at the top right corner.',
  },
  'び': {
    sound: '"bi", like "bee" but short.',
    mnemonic: 'The yawning hippo from ひ, with two drops (゛) spraying up as it blows into the water. "Bi-bi-bi!"',
    scene: '🦛💦',
    examples: [
      { w: 'びっくり', romaji: 'bikkuri', en: 'surprised', emoji: '😲' },
      { w: 'へび', kanji: '蛇', romaji: 'hebi', en: 'snake', emoji: '🐍' },
      { w: 'えび', kanji: '海老', romaji: 'ebi', en: 'shrimp', emoji: '🦐' },
    ],
    similar: ['ひ', 'ぴ'],
    tip: 'Note the small っ in びっくり: a short pause before the k (bik-kuri).',
  },
  'ぶ': {
    sound: '"bu", like "boo" but short.',
    mnemonic: 'The birthday-candle puff from ふ, but now with two balloons (゛) floating up. Party time: "Boo-yah!"',
    scene: '🎂🎈',
    examples: [
      { w: 'ぶた', kanji: '豚', romaji: 'buta', en: 'pig', emoji: '🐖' },
      { w: 'ぶどう', romaji: 'budou', en: 'grapes', emoji: '🍇' },
      { w: 'しんぶん', kanji: '新聞', romaji: 'shinbun', en: 'newspaper', emoji: '🗞️' },
    ],
    similar: ['ふ', 'ぷ'],
  },
  'べ': {
    sound: '"be", like the "be" in "bed".',
    mnemonic: 'The little hill from へ, with two birds (゛) perched on top. Their bento is on the hilltop!',
    scene: '⛰️🍱',
    examples: [
      { w: 'べんとう', kanji: '弁当', romaji: 'bentou', en: 'boxed lunch', emoji: '🍱' },
      { w: 'たべる', kanji: '食べる', romaji: 'taberu', en: 'to eat', emoji: '🍽️' },
      { w: 'べんきょう', kanji: '勉強', romaji: 'benkyou', en: 'study', emoji: '📚' },
    ],
    similar: ['へ', 'ぺ', 'ぐ'],
  },
  'ぼ': {
    sound: '"bo", like the start of "board" without the r.',
    mnemonic: 'The hockey goal from ほ, and two pucks (゛) fly in at once. Bonus point!',
    scene: '🏒🎯',
    examples: [
      { w: 'ぼうし', kanji: '帽子', romaji: 'boushi', en: 'hat, cap', emoji: '🧢' },
      { w: 'ぼく', kanji: '僕', romaji: 'boku', en: 'I, me (casual, mostly men/boys)', emoji: '👦' },
      { w: 'さくらんぼ', romaji: 'sakuranbo', en: 'cherries', emoji: '🍒' },
    ],
    similar: ['ほ', 'ぽ', 'ば'],
  },

  // ---------------------------------------------------------------- handakuten: ぱ row
  'ぱ': {
    sound: '"pa", like the "pa" in "papa", with a softer puff of air than English p.',
    mnemonic: 'The hat rack from は, and a ping-pong ball (゜) bounces off the hat: "Pa!"',
    scene: '🎩🏓',
    examples: [
      { w: 'はっぱ', kanji: '葉っぱ', romaji: 'happa', en: 'leaf', emoji: '🍃' },
      { w: 'かんぱい', kanji: '乾杯', romaji: 'kanpai', en: 'cheers! (toast)', emoji: '🍻' },
      { w: 'ぱちぱち', romaji: 'pachipachi', en: 'clap clap (sound word)', emoji: '👏' },
    ],
    similar: ['は', 'ば', 'ほ'],
    tip: 'In はっぱ the small っ makes a short pause before the p: hap-pa.',
  },
  'ぴ': {
    sound: '"pi", like "pea" but short.',
    mnemonic: 'The yawning hippo from ひ swallows one round pea (゜). "Pi!"',
    scene: '🦛🟢',
    examples: [
      { w: 'ぴかぴか', romaji: 'pikapika', en: 'sparkling, shiny', emoji: '✨' },
      { w: 'えんぴつ', kanji: '鉛筆', romaji: 'enpitsu', en: 'pencil', emoji: '✏️' },
      { w: 'ぴよぴよ', romaji: 'piyopiyo', en: 'cheep cheep (chick sound)', emoji: '🐤' },
    ],
    similar: ['ひ', 'び'],
  },
  'ぷ': {
    sound: '"pu", like "poo" but short.',
    mnemonic: 'The candle puff from ふ blows one perfect smoke ring (゜) into the air: "Puu!"',
    scene: '🎂⭕',
    examples: [
      { w: 'てんぷら', kanji: '天ぷら', romaji: 'tenpura', en: 'tempura (battered and fried food)', emoji: '🍤' },
      { w: 'きっぷ', kanji: '切符', romaji: 'kippu', en: 'ticket', emoji: '🎫' },
      { w: 'たっぷり', romaji: 'tappuri', en: 'plenty, lots of', emoji: '🍯' },
    ],
    similar: ['ふ', 'ぶ'],
  },
  'ぺ': {
    sound: '"pe", like the "pe" in "pet".',
    mnemonic: 'The little hill from へ, with a single round pebble (゜) at the top.',
    scene: '⛰️⚪',
    examples: [
      { w: 'ぺこぺこ', romaji: 'pekopeko', en: 'starving (very hungry)', emoji: '🤤' },
      { w: 'ぺらぺら', romaji: 'perapera', en: 'fluent (in a language)', emoji: '🗣️' },
    ],
    similar: ['へ', 'べ'],
    tip: 'Hiragana ぺ and katakana ペ look almost the same. おなかがぺこぺこ = "I’m starving!"',
  },
  'ぽ': {
    sound: '"po", like the start of "port" without the r.',
    mnemonic: 'The hockey goal from ほ, and the puck becomes a popping popcorn kernel (゜).',
    scene: '🏒🍿',
    examples: [
      { w: 'さんぽ', kanji: '散歩', romaji: 'sanpo', en: 'a walk, stroll', emoji: '🚶' },
      { w: 'たんぽぽ', romaji: 'tanpopo', en: 'dandelion', emoji: '🌼' },
      { w: 'しっぽ', kanji: '尻尾', romaji: 'shippo', en: 'tail (animal)', emoji: '🦊' },
    ],
    similar: ['ほ', 'ぼ'],
    tip: 'In さんぽ the ん sounds like "m" because a p follows: "sampo".',
  },

  // ---------------------------------------------------------------- combinations (small ゃ ゅ ょ)
  'きゃ': {
    sound: '"kya": say "k" and "ya" together in one quick beat, like the start of "cute" but with "a". Not ki-ya.',
    mnemonic: 'き + small ゃ: the き loses its "i" and glides straight into "ya". Two kana, one beat.',
    scene: '😱🛍️',
    examples: [
      { w: 'おきゃくさん', kanji: 'お客さん', romaji: 'okyakusan', en: 'customer, guest', emoji: '🛍️' },
      { w: 'きゃあ', romaji: 'kyaa', en: 'eek! (a scream)', emoji: '😱' },
    ],
    similar: ['ぎゃ', 'きゅ', 'きょ'],
    tip: 'Keep the ゃ small. With a big や, きや would be two beats: ki-ya.',
  },
  'きゅ': {
    sound: '"kyu", like the English letter "Q" (but short unless followed by う).',
    mnemonic: 'き + small ゅ = the letter Q! きゅう (nine) sounds just like "Q".',
    scene: '9️⃣🥒',
    examples: [
      { w: 'きゅう', kanji: '九', romaji: 'kyuu', en: 'nine', emoji: '9️⃣' },
      { w: 'きゅうり', romaji: 'kyuuri', en: 'cucumber', emoji: '🥒' },
      { w: 'きゅうきゅうしゃ', kanji: '救急車', romaji: 'kyuukyuusha', en: 'ambulance', emoji: '🚑' },
    ],
    similar: ['ぎゅ', 'きゃ', 'きょ'],
    tip: 'きゅう has a long vowel: hold the u for two beats (kyuu).',
  },
  'きょ': {
    sound: '"kyo", one beat, as in the start of "Tokyo".',
    mnemonic: 'き + small ょ: the "i" melts away and you get "kyo", as in とうきょう (Tokyo).',
    scene: '📅🗼',
    examples: [
      { w: 'きょう', kanji: '今日', romaji: 'kyou', en: 'today', emoji: '📅' },
      { w: 'きょうしつ', kanji: '教室', romaji: 'kyoushitsu', en: 'classroom', emoji: '🏫' },
      { w: 'とうきょう', kanji: '東京', romaji: 'toukyou', en: 'Tokyo', emoji: '🗼' },
    ],
    similar: ['ぎょ', 'きゃ', 'きゅ'],
    tip: 'Tokyo is really とうきょう: both o’s are long (to-o-kyo-o, four beats).',
  },
  'しゃ': {
    sound: '"sha", like the "sha" in "shark". Written "sha" (not "sya").',
    mnemonic: 'し + small ゃ: "shi" drops its "i" and slides into "a": "sha".',
    scene: '🚃📷',
    examples: [
      { w: 'でんしゃ', kanji: '電車', romaji: 'densha', en: 'train', emoji: '🚃' },
      { w: 'しゃしん', kanji: '写真', romaji: 'shashin', en: 'photo', emoji: '📷' },
      { w: 'かいしゃ', kanji: '会社', romaji: 'kaisha', en: 'company', emoji: '🏢' },
    ],
    similar: ['じゃ', 'しゅ', 'しょ'],
  },
  'しゅ': {
    sound: '"shu", like "shoe" but short.',
    mnemonic: 'し + small ゅ = "shu". Think of a tiny "shoe" sound: one beat.',
    scene: '📝🎨',
    examples: [
      { w: 'しゅくだい', kanji: '宿題', romaji: 'shukudai', en: 'homework', emoji: '📝' },
      { w: 'しゅみ', kanji: '趣味', romaji: 'shumi', en: 'hobby', emoji: '🎨' },
      { w: 'かしゅ', kanji: '歌手', romaji: 'kashu', en: 'singer', emoji: '🎤' },
    ],
    similar: ['じゅ', 'しゃ', 'しょ'],
  },
  'しょ': {
    sound: '"sho", like the start of "short" without the r.',
    mnemonic: 'し + small ょ = "sho", as in "show": one quick beat.',
    scene: '📚🍽️',
    examples: [
      { w: 'としょかん', kanji: '図書館', romaji: 'toshokan', en: 'library', emoji: '📚' },
      { w: 'しょくどう', kanji: '食堂', romaji: 'shokudou', en: 'cafeteria, dining hall', emoji: '🍽️' },
      { w: 'じしょ', kanji: '辞書', romaji: 'jisho', en: 'dictionary', emoji: '📕' },
    ],
    similar: ['じょ', 'しゃ', 'しゅ'],
  },
  'ちゃ': {
    sound: '"cha", like the "cha" in "charge" without the r.',
    mnemonic: 'ち + small ゃ = "cha", the sound of お茶 (ocha, tea).',
    scene: '🍵👶',
    examples: [
      { w: 'おちゃ', kanji: 'お茶', romaji: 'ocha', en: 'green tea', emoji: '🍵' },
      { w: 'ちゃわん', kanji: '茶碗', romaji: 'chawan', en: 'rice bowl', emoji: '🍚' },
      { w: 'あかちゃん', kanji: '赤ちゃん', romaji: 'akachan', en: 'baby', emoji: '👶' },
    ],
    similar: ['ちゅ', 'ちょ', 'じゃ'],
    tip: '〜ちゃん is a cute name ending for children and close friends.',
  },
  'ちゅ': {
    sound: '"chu", like "chew" but short.',
    mnemonic: 'ち + small ゅ = "chu", like a quick "chew".',
    scene: '⚠️💉',
    examples: [
      { w: 'ちゅうい', kanji: '注意', romaji: 'chuui', en: 'caution, attention', emoji: '⚠️' },
      { w: 'ちゅうしゃ', kanji: '注射', romaji: 'chuusha', en: 'injection, shot', emoji: '💉' },
      { w: 'ちゅうもん', kanji: '注文', romaji: 'chuumon', en: 'order (in a restaurant)', emoji: '🧾' },
    ],
    similar: ['ちゃ', 'ちょ', 'じゅ'],
  },
  'ちょ': {
    sound: '"cho", like the start of "chorus".',
    mnemonic: 'ち + small ょ = "cho". You will say ちょっと ("a little") all the time.',
    scene: '🤏🦋',
    examples: [
      { w: 'ちょっと', romaji: 'chotto', en: 'a little, a moment', emoji: '🤏' },
      { w: 'ちょうちょ', romaji: 'choucho', en: 'butterfly', emoji: '🦋' },
      { w: 'ちょきん', kanji: '貯金', romaji: 'chokin', en: 'savings', emoji: '💰' },
    ],
    similar: ['ちゃ', 'ちゅ', 'じょ'],
    tip: 'ちょっと has a small っ: pause briefly before the t (chot-to).',
  },
  'にゃ': {
    sound: '"nya", one beat, like the "ña" in Spanish "España" or "gna" in "lasagna".',
    mnemonic: 'に + small ゃ = "nya", exactly how a Japanese cat meows: にゃあ!',
    scene: '🐱',
    examples: [
      { w: 'にゃあ', romaji: 'nyaa', en: 'meow', emoji: '🐱' },
      { w: 'こんにゃく', romaji: 'konnyaku', en: 'konjac jelly (a jelly-like food)', emoji: '🍢' },
    ],
    similar: ['にゅ', 'にょ'],
  },
  'にゅ': {
    sound: '"nyu", like the "nu" in British "new".',
    mnemonic: 'に + small ゅ = "nyu", like saying "new" quickly.',
    scene: '🥛🏥',
    examples: [
      { w: 'ぎゅうにゅう', kanji: '牛乳', romaji: 'gyuunyuu', en: 'milk', emoji: '🥛' },
      { w: 'にゅういん', kanji: '入院', romaji: 'nyuuin', en: 'being admitted to hospital', emoji: '🏥' },
      { w: 'にゅうがく', kanji: '入学', romaji: 'nyuugaku', en: 'starting school', emoji: '🎒' },
    ],
    similar: ['にゃ', 'にょ'],
  },
  'にょ': {
    sound: '"nyo", one beat. A rare sound, mostly in sound words.',
    mnemonic: 'に + small ょ = "nyo". Picture a snake going にょろにょろ (wiggle-wiggle).',
    scene: '🐍🌱',
    examples: [
      { w: 'にょろにょろ', romaji: 'nyoronyoro', en: 'wriggling (like a snake)', emoji: '🐍' },
      { w: 'にょきにょき', romaji: 'nyokinyoki', en: 'sprouting up one after another', emoji: '🌱' },
    ],
    similar: ['にゃ', 'にゅ'],
  },
  'ひゃ': {
    sound: '"hya", one beat: breathe out "h" and glide into "ya".',
    mnemonic: 'ひ + small ゃ = "hya", the start of ひゃく (one hundred).',
    scene: '💯💴',
    examples: [
      { w: 'ひゃく', kanji: '百', romaji: 'hyaku', en: 'one hundred', emoji: '💯' },
      { w: 'ひゃくえん', kanji: '百円', romaji: 'hyakuen', en: '100 yen', emoji: '💴' },
    ],
    similar: ['びゃ', 'ぴゃ'],
    tip: '300 is さんびゃく and 600 is ろっぴゃく: the h changes to b or p!',
  },
  'ひゅ': {
    sound: '"hyu", like "Hugh" or "hue" but short. Rare, mostly in sound words.',
    mnemonic: 'ひ + small ゅ = "hyu", the whistle of the wind: ひゅうひゅう.',
    scene: '🌬️💨',
    examples: [
      { w: 'ひゅうひゅう', romaji: 'hyuuhyuu', en: 'whistling (of the wind)', emoji: '🌬️' },
      { w: 'ひゅっと', romaji: 'hyutto', en: 'with a whoosh, swiftly', emoji: '💨' },
    ],
    similar: ['びゅ', 'ぴゅ'],
  },
  'ひょ': {
    sound: '"hyo", one beat.',
    mnemonic: 'ひ + small ょ = "hyo". Picture a leopard (ひょう) leaping in one quick bound.',
    scene: '🐆🧊',
    examples: [
      { w: 'ひょう', romaji: 'hyou', en: 'leopard', emoji: '🐆' },
      { w: 'ひょうざん', kanji: '氷山', romaji: 'hyouzan', en: 'iceberg', emoji: '🧊' },
    ],
    similar: ['びょ', 'ぴょ'],
  },
  'みゃ': {
    sound: '"mya", one beat. A rare sound.',
    mnemonic: 'み + small ゃ = "mya". Feel your pulse (みゃく) going mya-mya-mya.',
    scene: '💓🏔️',
    examples: [
      { w: 'みゃく', kanji: '脈', romaji: 'myaku', en: 'pulse', emoji: '💓' },
      { w: 'さんみゃく', kanji: '山脈', romaji: 'sanmyaku', en: 'mountain range', emoji: '🏔️' },
    ],
    similar: ['みゅ', 'みょ'],
  },
  'みゅ': {
    sound: '"myu", like the start of "music". Very rare in native words: you will mostly meet it in katakana (ミュージック).',
    mnemonic: 'み + small ゅ = "myu", as in "music". In hiragana it is almost only seen when loanwords are spelled out for children.',
    scene: '🎵🎭',
    examples: [
      { w: 'みゅーじっく', kanji: 'ミュージック', romaji: 'myuujikku', en: 'music (normally written in katakana)', emoji: '🎵' },
      { w: 'みゅーじかる', kanji: 'ミュージカル', romaji: 'myuujikaru', en: 'musical (normally written in katakana)', emoji: '🎭' },
    ],
    similar: ['みゃ', 'みょ'],
    tip: 'Learn to read it, but do not worry about writing it in hiragana: real words with みゅ use katakana.',
  },
  'みょ': {
    sound: '"myo", one beat.',
    mnemonic: 'み + small ょ = "myo", as in みょうじ (your family name).',
    scene: '📛🤨',
    examples: [
      { w: 'みょうじ', kanji: '名字', romaji: 'myouji', en: 'family name, surname', emoji: '📛' },
      { w: 'きみょう', kanji: '奇妙', romaji: 'kimyou', en: 'strange, odd', emoji: '🤨' },
    ],
    similar: ['みゃ', 'みゅ'],
  },
  'りゃ': {
    sound: '"rya": a quick tongue tap gliding into "ya", all in one beat. Rare.',
    mnemonic: 'り + small ゃ = "rya". It mostly appears in りゃく (abbreviation), which is fitting: it is a squeezed sound.',
    scene: '✂️🔤',
    examples: [
      { w: 'りゃく', kanji: '略', romaji: 'ryaku', en: 'abbreviation', emoji: '🔤' },
      { w: 'しょうりゃく', kanji: '省略', romaji: 'shouryaku', en: 'omission, shortening', emoji: '✂️' },
    ],
    similar: ['りゅ', 'りょ'],
  },
  'りゅ': {
    sound: '"ryu": tongue tap + "yu", one beat. Not "ri-yu".',
    mnemonic: 'り + small ゅ = "ryu", the sound of a dragon (りゅう).',
    scene: '🐉🎓',
    examples: [
      { w: 'りゅう', kanji: '竜', romaji: 'ryuu', en: 'dragon', emoji: '🐉' },
      { w: 'りゅうがくせい', kanji: '留学生', romaji: 'ryuugakusei', en: 'international student', emoji: '🎓' },
    ],
    similar: ['りゃ', 'りょ'],
  },
  'りょ': {
    sound: '"ryo": tongue tap + "yo", one beat. Practise slowly: "r(i)yo" then squeeze.',
    mnemonic: 'り + small ょ = "ryo", as in りょこう (a trip) and りょうり (cooking).',
    scene: '🧳🍳',
    examples: [
      { w: 'りょこう', kanji: '旅行', romaji: 'ryokou', en: 'trip, travel', emoji: '🧳' },
      { w: 'りょうり', kanji: '料理', romaji: 'ryouri', en: 'cooking, dish', emoji: '🍳' },
      { w: 'りょうしん', kanji: '両親', romaji: 'ryoushin', en: 'parents', emoji: '👪' },
    ],
    similar: ['りゃ', 'りゅ'],
  },
  'ぎゃ': {
    sound: '"gya", one beat with a hard g.',
    mnemonic: 'ぎ + small ゃ = "gya". Just きゃ with the voicing marks: kya → gya.',
    scene: '🔄🏆',
    examples: [
      { w: 'ぎゃく', kanji: '逆', romaji: 'gyaku', en: 'opposite, reverse', emoji: '🔄' },
      { w: 'ぎゃくてん', kanji: '逆転', romaji: 'gyakuten', en: 'turnaround, comeback win', emoji: '🏆' },
    ],
    similar: ['きゃ', 'ぎゅ', 'ぎょ'],
  },
  'ぎゅ': {
    sound: '"gyu", one beat with a hard g.',
    mnemonic: 'ぎ + small ゅ = "gyu". ぎゅっと means "tightly", like a big hug.',
    scene: '🥛🤗',
    examples: [
      { w: 'ぎゅうにく', kanji: '牛肉', romaji: 'gyuuniku', en: 'beef', emoji: '🥩' },
      { w: 'ぎゅうにゅう', kanji: '牛乳', romaji: 'gyuunyuu', en: 'milk', emoji: '🥛' },
      { w: 'ぎゅっと', romaji: 'gyutto', en: 'tightly (a hug, a squeeze)', emoji: '🤗' },
    ],
    similar: ['きゅ', 'ぎゃ', 'ぎょ'],
  },
  'ぎょ': {
    sound: '"gyo", one beat with a hard g.',
    mnemonic: 'ぎ + small ょ = "gyo", as in ぎょうざ (gyoza dumplings).',
    scene: '🥟🐠',
    examples: [
      { w: 'ぎょうざ', kanji: '餃子', romaji: 'gyouza', en: 'gyoza dumplings', emoji: '🥟' },
      { w: 'きんぎょ', kanji: '金魚', romaji: 'kingyo', en: 'goldfish', emoji: '🐠' },
    ],
    similar: ['きょ', 'ぎゃ', 'ぎゅ'],
  },
  'じゃ': {
    sound: '"ja", like the "ja" in "jar" (English j, not German "ja"). Written "ja" (not "zya").',
    mnemonic: 'じ + small ゃ = "ja". じゃあね = "see ya!"',
    scene: '👋✊',
    examples: [
      { w: 'じゃあね', romaji: 'jaa ne', en: 'see you! bye! (casual)', emoji: '👋' },
      { w: 'じゃんけん', romaji: 'janken', en: 'rock-paper-scissors', emoji: '✊' },
      { w: 'じゃがいも', romaji: 'jagaimo', en: 'potato', emoji: '🥔' },
    ],
    similar: ['しゃ', 'じゅ', 'じょ'],
  },
  'じゅ': {
    sound: '"ju", like the start of "juice" but short.',
    mnemonic: 'じ + small ゅ = "ju", as in じゅう (ten).',
    scene: '🔟👩‍🏫',
    examples: [
      { w: 'じゅう', kanji: '十', romaji: 'juu', en: 'ten', emoji: '🔟' },
      { w: 'じゅぎょう', kanji: '授業', romaji: 'jugyou', en: 'class, lesson', emoji: '👩‍🏫' },
      { w: 'じゅんばん', kanji: '順番', romaji: 'junban', en: 'turn, order', emoji: '🔢' },
    ],
    similar: ['しゅ', 'じゃ', 'じょ'],
  },
  'じょ': {
    sound: '"jo", like the start of "jog" with a rounder o.',
    mnemonic: 'じ + small ょ = "jo", as in じょうず (skilful). Practise until you are じょうず!',
    scene: '👍👩',
    examples: [
      { w: 'じょうず', kanji: '上手', romaji: 'jouzu', en: 'skilful, good at', emoji: '👍' },
      { w: 'じょせい', kanji: '女性', romaji: 'josei', en: 'woman', emoji: '👩' },
    ],
    similar: ['しょ', 'じゃ', 'じゅ'],
  },
  'びゃ': {
    sound: '"bya", one beat. Rare; you mostly meet it in numbers.',
    mnemonic: 'び + small ゃ = "bya". ひゃく (hundred) turns into びゃく after さん: さんびゃく (300).',
    scene: '💯💴',
    examples: [
      { w: 'さんびゃく', kanji: '三百', romaji: 'sanbyaku', en: 'three hundred', emoji: '💯' },
      { w: 'さんびゃくえん', kanji: '三百円', romaji: 'sanbyakuen', en: '300 yen', emoji: '💴' },
    ],
    similar: ['ひゃ', 'ぴゃ'],
  },
  'びゅ': {
    sound: '"byu", like the start of "beautiful". Rare, mostly in sound words and katakana loanwords.',
    mnemonic: 'び + small ゅ = "byu", the sound of something zooming past: びゅん!',
    scene: '🌬️🏎️',
    examples: [
      { w: 'びゅうびゅう', romaji: 'byuubyuu', en: 'howling (of strong wind)', emoji: '🌬️' },
      { w: 'びゅんびゅん', romaji: 'byunbyun', en: 'zooming past', emoji: '🏎️' },
    ],
    similar: ['ひゅ', 'ぴゅ'],
  },
  'びょ': {
    sound: '"byo", one beat. Careful: びょういん (hospital) vs びよういん (beauty salon)!',
    mnemonic: 'び + small ょ = "byo". A small ょ sends you to the hospital, a big よ to the hairdresser.',
    scene: '🏥🤒',
    examples: [
      { w: 'びょういん', kanji: '病院', romaji: 'byouin', en: 'hospital', emoji: '🏥' },
      { w: 'びょうき', kanji: '病気', romaji: 'byouki', en: 'illness, sick', emoji: '🤒' },
      { w: 'びょう', kanji: '秒', romaji: 'byou', en: 'second (of time)', emoji: '⏱️' },
    ],
    similar: ['ひょ', 'ぴょ'],
    tip: 'びょういん = byo-u-i-n (4 beats), びよういん = bi-yo-u-i-n (5 beats).',
  },
  'ぴゃ': {
    sound: '"pya", one beat. Rare; mostly in numbers.',
    mnemonic: 'ぴ + small ゃ = "pya". ひゃく (hundred) turns into ぴゃく after ろく and はち: ろっぴゃく, はっぴゃく.',
    scene: '6️⃣8️⃣',
    examples: [
      { w: 'ろっぴゃく', kanji: '六百', romaji: 'roppyaku', en: 'six hundred', emoji: '6️⃣' },
      { w: 'はっぴゃく', kanji: '八百', romaji: 'happyaku', en: 'eight hundred', emoji: '8️⃣' },
    ],
    similar: ['ひゃ', 'びゃ'],
    tip: 'Both have a small っ: pause before the p (rop-pyaku).',
  },
  'ぴゅ': {
    sound: '"pyu", like the start of "pure". Rare: sound words and katakana loanwords (コンピューター).',
    mnemonic: 'ぴ + small ゅ = "pyu", a squirt of water from a water pistol: ぴゅっ!',
    scene: '💦💻',
    examples: [
      { w: 'ぴゅうっと', romaji: 'pyuutto', en: 'with a squirt or a sudden whoosh', emoji: '💦' },
      { w: 'こんぴゅーたー', kanji: 'コンピューター', romaji: 'konpyuutaa', en: 'computer (normally written in katakana)', emoji: '💻' },
    ],
    similar: ['ひゅ', 'びゅ'],
  },
  'ぴょ': {
    sound: '"pyo", one beat.',
    mnemonic: 'ぴ + small ょ = "pyo". A rabbit hops ぴょんぴょん (boing, boing).',
    scene: '🐇🎤',
    examples: [
      { w: 'ぴょんぴょん', romaji: 'pyonpyon', en: 'hopping (sound word)', emoji: '🐇' },
      { w: 'はっぴょう', kanji: '発表', romaji: 'happyou', en: 'presentation, announcement', emoji: '🎤' },
    ],
    similar: ['ひょ', 'びょ'],
  },
};

export const DAKUTEN_GUIDE = {
  title: 'Dakuten ゛ and handakuten ゜',
  intro: 'Two tiny marks turn kana you already know into new sounds, so there are no new shapes to learn. The two little strokes ゛ (dakuten) make a sound "voiced": your throat buzzes. The small circle ゜ (handakuten) turns h into p.',
  rules: [
    { from: 'か', to: 'が', text: 'k → g: か き く け こ become が ぎ ぐ げ ご (ga gi gu ge go).' },
    { from: 'さ', to: 'ざ', text: 's → z: さ し す せ そ become ざ じ ず ぜ ぞ (za ji zu ze zo). Note し → じ is "ji".' },
    { from: 'た', to: 'だ', text: 't → d: た ち つ て と become だ ぢ づ で ど (da ji zu de do). ぢ and づ sound like じ and ず and are rare.' },
    { from: 'は', to: 'ば', text: 'h → b: は ひ ふ へ ほ become ば び ぶ べ ぼ (ba bi bu be bo).' },
  ],
  handakuten: {
    text: 'Only the は row takes the little circle: は ひ ふ へ ほ become ぱ ぴ ぷ ぺ ぽ (pa pi pu pe po). Why h? Long ago this row was pronounced with p and f sounds, and the circle brings the p back.',
  },
  mnemonics: [
    { pair: 'k → g', text: 'Put two fingers on your throat. Whisper "k": nothing moves. Now hum the same sound: "g" makes your throat buzz. The two strokes ゛ are like the little buzz lines drawn next to a vibrating phone.' },
    { pair: 's → z', text: 'A hissing snake falls asleep: "sss" turns into "zzz". The two strokes are its sleepy "Zz" bubble.' },
    { pair: 't → d', text: 'Tap the table with a fingernail: t-t-t. Now thump it with your fist: d-d-d. Same spot, heavier and buzzier.' },
    { pair: 'h → b', text: 'Start with a breath "h", close your lips and add your voice: "b". Imagine the two strokes as two bees buzzing beside は: ば.' },
    { pair: 'h → p', text: 'The little circle is your lips pressed into a tight ring. Let the air pop out: p!' },
  ],
};

export const COMBO_GUIDE = {
  title: 'Small ゃ ゅ ょ and small っ',
  text: 'Take a kana that ends in "i" (き し ち に ひ み り and their ゛/゜ versions) and add a SMALL ゃ, ゅ or ょ. The "i" disappears and the two kana melt into one quick beat: き + ゃ = きゃ (kya), し + ょ = しょ (sho), ち + ゅ = ちゅ (chu). Size matters! びょういん (byouin, hospital) has a small ょ, but びよういん (biyouin, beauty salon) has a big よ and one beat more. '
    + 'A small っ is not read at all. It is a tiny silent pause that doubles the next consonant, like the break in the middle of "bookcase": きって (kitte, stamp), がっこう (gakkou, school), ちょっと (chotto, a little). Compare おと (oto, sound) with おっと (otto, husband): that little pause changes the word.',
};
