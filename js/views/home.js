// Home dashboard: daily goal, streak, level, what to do next.
import { getState, today, dayKey } from '../store.js';
import { levelInfo, liveStreak, dueChars } from '../gamify.js';
import { CHARS, charsForRows, SCRIPTS } from '../data/kana.js';
import { nextLesson, startLesson, startReview, suggestedScript, learnedRows, rowPreview } from '../lessons.js';
import { startPractice } from './practice.js';
import { listFiles } from '../db.js';
import { $, esc, speak } from '../ui.js';

const PROVERBS = [
  ['継続は力なり', 'けいぞくはちからなり', 'Persistence is power.'],
  ['七転び八起き', 'ななころびやおき', 'Fall seven times, get up eight.'],
  ['塵も積もれば山となる', 'ちりもつもればやまとなる', 'Even dust, piled up, becomes a mountain.'],
  ['千里の道も一歩から', 'せんりのみちもいっぽから', 'A journey of a thousand miles begins with a single step.'],
  ['猿も木から落ちる', 'さるもきからおちる', 'Even monkeys fall from trees — everyone makes mistakes.'],
  ['習うより慣れろ', 'ならうよりなれろ', 'Getting used to it beats studying it — practise!'],
  ['石の上にも三年', 'いしのうえにもさんねん', 'Three years on a cold stone — patience wins.'],
  ['急がば回れ', 'いそがばまわれ', 'If you are in a hurry, take the long way round.'],
  ['好きこそ物の上手なれ', 'すきこそもののじょうずなれ', 'What you love, you become good at.'],
  ['雨垂れ石を穿つ', 'あまだれいしをうがつ', 'Dripping rain wears through stone.'],
];

function hash(str) { let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }

export function render(root) {
  const s = getState();
  const hour = new Date().getHours();
  const greet = hour < 11 ? ['おはよう！', 'Good morning'] : hour < 18 ? ['こんにちは！', 'Good afternoon'] : ['こんばんは！', 'Good evening'];
  const t = today();
  const goal = s.settings.dailyGoal;
  const pct = Math.min(100, Math.round((t.xp / goal) * 100));
  const st = liveStreak();
  const lv = levelInfo();
  const script = suggestedScript();
  const lesson = nextLesson(script);
  const due = dueChars().length;
  const proverb = PROVERBS[hash(dayKey()) % PROVERBS.length];

  // kana of the day: from learned rows if any, otherwise from the whole hiragana set
  const learned = [...charsForRows('h', learnedRows('h')), ...charsForRows('k', learnedRows('k'))];
  const kotdPool = learned.length ? learned : CHARS.h.filter(c => c.group === 'basic');
  const kotd = kotdPool[hash(dayKey() + 'k') % kotdPool.length];

  // last 7 days
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const k = dayKey(d);
    return { label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), xp: s.days[k]?.xp || 0, today: i === 6 };
  });
  const maxXP = Math.max(goal, ...week.map(w => w.xp));

  const streakMsg = st.doneToday
    ? `Goal done today — see you tomorrow!`
    : st.count > 0
      ? `Reach your goal today to keep your <b>${st.count}-day</b> streak!`
      : `Reach today's goal to start a streak.`;

  root.innerHTML = `
    <section class="hello">
      <div>
        <div class="hello-jp" lang="ja">${greet[0]}</div>
        <div class="muted">${greet[1]} · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      </div>
    </section>

    <section class="hero card">
      <div class="ring" style="--p:${pct}">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle class="ring-bg" cx="60" cy="60" r="52"/>
          <circle class="ring-fg" cx="60" cy="60" r="52" pathLength="100" style="stroke-dasharray:${pct} 100;${pct ? '' : 'opacity:0'}"/>
        </svg>
        <div class="ring-label"><b>${t.xp}</b><small>/ ${goal} XP</small></div>
      </div>
      <div class="hero-side">
        <div class="streak-big ${st.doneToday ? 'lit' : ''}">
          <span class="flame">🔥</span>
          <span><b>${st.count}</b> day streak</span>
          ${s.streak.freezes ? `<span class="freeze" title="Streak freezes">🧊×${s.streak.freezes}</span>` : ''}
        </div>
        <p class="hero-msg">${streakMsg}</p>
        <div class="level-line">
          <span class="lv-badge">Lv ${lv.level}</span>
          <span class="lv-title"><span lang="ja">${lv.title.jp}</span> ${lv.title.en}</span>
        </div>
        <div class="bar"><i style="width:${(lv.into / lv.need) * 100}%"></i></div>
        <small class="muted">${lv.need - lv.into} XP to level ${lv.level + 1}</small>
      </div>
    </section>

    <section class="next-up">
      ${lesson ? `
        <button class="action-card learn big" data-act="lesson">
          <span class="ac-icon" lang="ja">${lesson.chars[0].char}</span>
          <span class="ac-body"><b>${learnedRows(script).length ? 'Continue learning' : 'Start learning ' + SCRIPTS[script].name}</b>
            <small>Lesson ${lesson.index + 1}: <span lang="ja">${rowPreview(script, lesson.row)}</span></small></span>
          <span class="ac-go">→</span>
        </button>` : `
        <div class="action-card done big"><span class="ac-icon">🏆</span><span class="ac-body"><b>Every kana introduced!</b><small>Keep reviewing to reach mastery.</small></span></div>`}
      <div class="cards-row">
        <button class="action-card review" data-act="review" ${due ? '' : 'disabled'}>
          <span class="ac-icon">🔁</span>
          <span class="ac-body"><b>Review</b><small>${due ? `${due} due now` : 'All caught up ✓'}</small></span>
        </button>
        <button class="action-card quick" data-act="quick">
          <span class="ac-icon">⚡</span>
          <span class="ac-body"><b>Quick 10</b><small>Mixed warm-up</small></span>
        </button>
      </div>
    </section>

    <section class="quests-slot card"></section>

    <div class="home-grid">
      <section class="card garden-slot"></section>
      <section class="card homework-slot"></section>
      <section class="card kotd">
        <h2 class="card-title">Kana of the day</h2>
        <button class="kotd-kana" lang="ja" aria-label="Play sound">${kotd.char}</button>
        <div class="kotd-romaji">${esc(kotd.romaji)}</div>
      </section>

      <section class="card week">
        <h2 class="card-title">This week</h2>
        <div class="week-bars">
          ${week.map(w => `
            <div class="wb ${w.today ? 'today' : ''} ${w.xp >= goal ? 'met' : ''}" title="${w.xp} XP">
              <div class="wb-track"><i style="height:${Math.round((w.xp / maxXP) * 100)}%"></i><span class="wb-goal" style="bottom:${(goal / maxXP) * 100}%"></span></div>
              <small>${w.label}</small>
            </div>`).join('')}
        </div>
      </section>

      <section class="card proverb">
        <h2 class="card-title">Today's proverb</h2>
        <button class="proverb-jp" lang="ja" aria-label="Play sound">${proverb[0]}</button>
        <div class="proverb-kana" lang="ja">${proverb[1]}</div>
        <div class="proverb-en">${proverb[2]}</div>
      </section>

      <section class="card recent-pdf" hidden></section>
    </div>`;

  root.querySelector('.kotd-kana').addEventListener('click', () => speak(kotd.char));
  root.querySelector('.proverb-jp').addEventListener('click', () => speak(proverb[1], 0.85));
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'lesson') startLesson(script);
    if (b.dataset.act === 'review') startReview();
    if (b.dataset.act === 'quick') {
      const pool = learned.length >= 5 ? learned : charsForRows('h', ['a', 'k']);
      startPractice({ script: pool[0].script, chars: pool, mode: 'mix', length: 10, title: 'Quick 10' });
    }
  });

  // Feature widgets (each fails independently)
  const mount = (sel, load) => { const el = root.querySelector(sel); load().catch(e => { console.error(e); if (el) el.hidden = true; }); };
  mount('.quests-slot', () => import('../quests.js').then(m => m.mountQuests(root.querySelector('.quests-slot'), { compact: true })));
  mount('.garden-slot', () => import('../garden.js').then(m => m.mountGarden(root.querySelector('.garden-slot'), { size: 'small' })));
  mount('.homework-slot', () => import('../homework.js').then(m => m.mountHomeworkSummary(root.querySelector('.homework-slot'))));

  // Continue reading the most recently opened PDF
  listFiles().then(files => {
    const recent = files.filter(f => f.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened)[0];
    const el = root.querySelector('.recent-pdf');
    if (!recent || !el) return;
    el.hidden = false;
    el.innerHTML = `
      <h2 class="card-title">Continue reading</h2>
      <a class="pdf-continue" href="#/materials/${encodeURIComponent(recent.id)}">
        <span class="pdf-icon">PDF</span>
        <span><b>${esc(recent.name)}</b><small class="muted">Page ${recent.lastPage || 1}${recent.lesson ? ' · ' + esc(recent.lesson) : ''}</small></span>
      </a>`;
  }).catch(() => {});
}
