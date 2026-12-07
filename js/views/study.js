// Study hub: entry point to vocabulary, kanji, reading, speaking, speed challenge and quests.
import { $, esc } from '../ui.js';

const ITEMS = [
  { route: 'vocab',   icon: '🗂️', name: 'Vocabulary',      desc: 'Flashcards: built-in decks and your own' },
  { route: 'kanji',   icon: '漢', name: 'Kanji',           desc: 'JLPT N5 kanji with stroke order', ja: true },
  { route: 'reading', icon: '📖', name: 'Reading',         desc: 'Short sentences with the kana you know' },
  { route: 'speak',   icon: '🎙️', name: 'Speak',           desc: 'Pronunciation practice with your mic' },
  { route: 'speed',   icon: '⏱️', name: 'Speed challenge', desc: '60 seconds — beat your high score' },
];

export function render(root) {
  root.innerHTML = `
    <section class="quests-slot card"></section>
    <div class="study-grid">
      ${ITEMS.map(it => `
        <a class="action-card study-card" href="#/${it.route}" data-route="${it.route}">
          <span class="ac-icon" ${it.ja ? 'lang="ja"' : ''}>${it.icon}</span>
          <span class="ac-body"><b>${esc(it.name)}</b><small>${esc(it.desc)}</small><small class="study-summary"></small></span>
          <span class="ac-go">→</span>
        </a>`).join('')}
    </div>`;
  import('../quests.js').then(m => m.mountQuests($('.quests-slot', root), { compact: false })).catch(e => { console.error(e); $('.quests-slot', root).hidden = true; });
  for (const it of ITEMS) {
    import(`./${it.route}.js`).then(m => {
      const text = m.summary?.();
      const el = root.querySelector(`[data-route="${it.route}"] .study-summary`);
      if (el && text) el.textContent = text;
    }).catch(e => console.error(e));
  }
}
