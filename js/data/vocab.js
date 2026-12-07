// Built-in vocabulary decks. Owned by the Vocabulary feature.
// Format (keep it stable — cards.js and other features read it):
//   { id, name, jp, level, cards: [ { id, front, reading, romaji, back } ] }
//   - id:      short stable slug, unique inside the deck (never rename: progress is keyed on it)
//   - front:   how the word is written (kanji/kana), e.g. '水'
//   - reading: the word in kana, e.g. 'みず'
//   - romaji:  e.g. 'mizu'
//   - back:    English meaning(s), e.g. 'water'
export const BUILTIN_DECKS = [
  {
    id: 'greetings', name: 'Greetings', jp: 'あいさつ', level: 'N5',
    cards: [
      { id: 'konnichiwa', front: 'こんにちは', reading: 'こんにちは', romaji: 'konnichiwa', back: 'hello / good afternoon' },
      { id: 'arigatou', front: 'ありがとう', reading: 'ありがとう', romaji: 'arigatou', back: 'thank you' },
    ],
  },
];
