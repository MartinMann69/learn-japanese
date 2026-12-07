// Progress tab: level, stats, activity heatmap, mastery, achievements, weak spots.
import { getState, dayKey } from '../store.js';
import { levelInfo, liveStreak, ACHIEVEMENTS, masteryPercent, srsFor, MASTERY_LABELS } from '../gamify.js';
import { GROUPS, SCRIPTS, ALL_CHARS } from '../data/kana.js';
import { esc, speak } from '../ui.js';

export function render(root) {
  const s = getState();
  const lv = levelInfo();
  const st = liveStreak();
  const acc = s.stats.answered ? Math.round((s.stats.correct / s.stats.answered) * 100) : 0;
  const unlocked = ACHIEVEMENTS.filter(a => s.achievements[a.id]);

  // heatmap: last 20 weeks, columns are weeks (Mon..Sun)
  const weeks = 20;
  const end = new Date();
  const start = new Date(); start.setDate(end.getDate() - (weeks * 7 - 1));
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // back to Monday
  const cells = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const k = dayKey(d);
    const xp = s.days[k]?.xp || 0;
    const lvl = xp === 0 ? 0 : xp < s.settings.dailyGoal / 2 ? 1 : xp < s.settings.dailyGoal ? 2 : xp < s.settings.dailyGoal * 2 ? 3 : 4;
    cells.push(`<i class="h${lvl}" title="${d.toLocaleDateString()}: ${xp} XP"></i>`);
  }
  const activeDays = Object.values(s.days).filter(d => d.xp > 0).length;

  // weakest seen characters
  const weak = ALL_CHARS
    .map(c => ({ c, r: srsFor(c.id) }))
    .filter(x => x.r.seen >= 2)
    .map(x => ({ ...x, acc: x.r.correct / x.r.seen }))
    .sort((a, b) => a.acc - b.acc || a.r.box - b.r.box)
    .slice(0, 12)
    .filter(x => x.acc < 0.95);

  root.innerHTML = `
    <section class="card level-card">
      <div class="lc-badge"><small>Level</small><b>${lv.level}</b></div>
      <div class="lc-body">
        <div class="lc-title"><span lang="ja">${lv.title.jp}</span> · ${lv.title.en}</div>
        <div class="bar big"><i style="width:${(lv.into / lv.need) * 100}%"></i></div>
        <small class="muted">${lv.into} / ${lv.need} XP · ${s.stats.xp.toLocaleString()} XP total</small>
      </div>
    </section>

    <section class="card garden-slot garden-large"></section>

    <section class="stats-grid">
      <div class="stat card"><b>🔥 ${st.count}</b><span>current streak</span></div>
      <div class="stat card"><b>🏅 ${s.streak.best}</b><span>best streak</span></div>
      <div class="stat card"><b>🧊 ${s.streak.freezes}</b><span>streak freezes</span></div>
      <div class="stat card"><b>${s.stats.correct.toLocaleString()}</b><span>correct answers</span></div>
      <div class="stat card"><b>${acc}%</b><span>accuracy</span></div>
      <div class="stat card"><b>${s.stats.sessions}</b><span>sessions</span></div>
    </section>

    <section class="card">
      <h2 class="card-title">Activity <small class="muted">${activeDays} active day${activeDays === 1 ? '' : 's'}</small></h2>
      <div class="heatmap-wrap"><div class="heatmap">${cells.join('')}</div></div>
      <div class="heat-legend muted small">less <i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i> more</div>
    </section>

    <section class="card">
      <h2 class="card-title">Mastery</h2>
      ${Object.values(SCRIPTS).map(sc => `
        <div class="mastery-block">
          <div class="mb-head"><span lang="ja">${sc.jp}</span> ${sc.name}<b>${masteryPercent(sc.id)}%</b></div>
          ${GROUPS.map(g => {
            const p = masteryPercent(sc.id, c => c.group === g.id);
            return `<div class="mb-row"><span>${g.name}</span><div class="bar"><i style="width:${p}%"></i></div><small>${p}%</small></div>`;
          }).join('')}
        </div>`).join('')}
    </section>

    ${weak.length ? `
    <section class="card">
      <h2 class="card-title">Tricky characters</h2>
      <div class="weak-list">
        ${weak.map(x => `<button class="weak" data-char="${x.c.char}" title="${MASTERY_LABELS[x.r.box]}"><span lang="ja">${x.c.char}</span><small>${esc(x.c.romaji)} · ${Math.round(x.acc * 100)}%</small></button>`).join('')}
      </div>
    </section>` : ''}

    <section class="card">
      <h2 class="card-title">Achievements <small class="muted">${unlocked.length} / ${ACHIEVEMENTS.length}</small></h2>
      <div class="ach-grid">
        ${ACHIEVEMENTS.map(a => {
          const at = s.achievements[a.id];
          return `<div class="ach ${at ? 'got' : ''}" title="${at ? 'Unlocked ' + new Date(at).toLocaleDateString() : 'Locked'}">
            <span class="ach-icon" ${/^[぀-ヿ]$/.test(a.icon) ? 'lang="ja"' : ''}>${at ? a.icon : '🔒'}</span>
            <b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div>`;
        }).join('')}
      </div>
    </section>`;

  import('../garden.js').then(m => m.mountGarden(root.querySelector('.garden-slot'), { size: 'large' }))
    .catch(e => { console.error(e); const el = root.querySelector('.garden-slot'); if (el) el.hidden = true; });

  // show the most recent weeks first on narrow screens
  requestAnimationFrame(() => { const hw = root.querySelector('.heatmap-wrap'); if (hw) hw.scrollLeft = hw.scrollWidth; });

  root.addEventListener('click', e => {
    const w = e.target.closest('.weak');
    if (w) speak(w.dataset.char);
  });
}
