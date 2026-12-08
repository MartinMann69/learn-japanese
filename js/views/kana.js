// Kana tab: chart with mastery colours, row selection and practice launcher.
import { getState } from '../store.js';
import { GROUPS, SCRIPTS, rowsFor, charsForRows, CHARS } from '../data/kana.js';
import { srsFor, MASTERY_LABELS, masteryPercent, dueChars } from '../gamify.js';
import { startPractice, MODES } from './practice.js';
import { nextLesson, startLesson, startReview, rowPreview } from '../lessons.js';
import { $, $$, esc, speak, canSpeak, modal } from '../ui.js';
import { createStrokeAnimator, KANJIVG_URL } from '../strokes.js';

const UI_KEY = 'lj-kana-ui';
function loadUI() {
  try { return { script: 'h', mode: 'mc', rows: { h: ['a'], k: ['a'] }, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }; }
  catch { return { script: 'h', mode: 'mc', rows: { h: ['a'], k: ['a'] } }; }
}
function saveUI(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch {} }

export function render(root) {
  const ui = loadUI();

  function draw() {
    const script = ui.script;
    const sel = new Set(ui.rows[script] || []);
    const lesson = nextLesson(script);
    const due = dueChars(script).length;
    const showRomaji = getState().settings.showRomajiOnChart;

    root.innerHTML = `
      <div class="seg script-toggle" role="tablist">
        ${Object.values(SCRIPTS).map(s => `
          <button role="tab" class="seg-btn ${s.id === script ? 'on' : ''}" data-script="${s.id}">
            <span lang="ja">${s.jp}</span><small>${s.name} · ${masteryPercent(s.id)}%</small>
          </button>`).join('')}
      </div>

      <div class="cards-row">
        ${lesson ? `
          <button class="action-card learn" data-act="lesson">
            <span class="ac-icon" lang="ja">${lesson.chars[0].char}</span>
            <span class="ac-body"><b>Learn next</b><small lang="ja">${rowPreview(script, lesson.row)}</small></span>
            <span class="ac-meta">${lesson.index + 1}/${lesson.total}</span>
          </button>` : `
          <div class="action-card done"><span class="ac-icon">🎉</span><span class="ac-body"><b>All ${SCRIPTS[script].name} introduced!</b><small>Keep reviewing to master them.</small></span></div>`}
        <button class="action-card review" data-act="review" ${due ? '' : 'disabled'}>
          <span class="ac-icon">🔁</span>
          <span class="ac-body"><b>Review</b><small>${due ? `${due} character${due > 1 ? 's' : ''} due` : 'Nothing due right now'}</small></span>
        </button>
      </div>

      <div class="quick-select">
        <span class="muted small">Select:</span>
        <button class="pill" data-q="basic">Basic</button>
        <button class="pill" data-q="dakuten">Dakuten</button>
        <button class="pill" data-q="combo">Combos</button>
        <button class="pill" data-q="all">All</button>
        <button class="pill" data-q="weak">Weakest</button>
        <button class="pill" data-q="none">Clear</button>
      </div>

      ${GROUPS.map(g => `
        <section class="chart-group">
          <h2 class="section-title"><span lang="ja">${g.jp}</span> ${g.name}
            <small class="muted">${masteryPercent(script, c => c.group === g.id)}% mastered</small></h2>
          <div class="chart cols-${g.cols}">
            ${rowsFor(script, g.id).map(row => `
              <div class="chart-row ${sel.has(row.id) ? 'selected' : ''}" data-row="${row.id}">
                <button class="row-toggle" data-row="${row.id}" aria-pressed="${sel.has(row.id)}" title="Select row">
                  <span class="check">${sel.has(row.id) ? '✓' : ''}</span>
                </button>
                ${row.cells.map(c => c ? `
                  <button class="cell m${srsFor(c.id).box}" data-id="${c.id}" title="${esc(c.romaji)} · ${MASTERY_LABELS[srsFor(c.id).box]}">
                    <span class="cell-kana" lang="ja">${c.char}</span>
                    ${showRomaji ? `<span class="cell-romaji">${esc(c.romaji)}</span>` : ''}
                  </button>` : `<span class="cell empty"></span>`).join('')}
              </div>`).join('')}
          </div>
        </section>`).join('')}

      <div class="legend">
        ${MASTERY_LABELS.map((l, i) => `<span><i class="m${i}"></i>${l}</span>`).join('')}
      </div>

      <div class="launcher">
        <div class="launcher-inner">
          <div class="mode-picker">
            ${Object.entries(MODES).map(([id, m]) => `
              <button class="mode ${ui.mode === id ? 'on' : ''}" data-mode="${id}" ${id === 'listen' && !canSpeak() ? 'disabled title="No Japanese voice found on this device"' : ''}>
                <span class="mode-icon">${m.icon}</span><span class="mode-name">${m.name}</span>
              </button>`).join('')}
          </div>
          <button class="btn primary big start" ${sel.size ? '' : 'disabled'}>
            Start · ${charsForRows(script, [...sel]).length} kana
          </button>
        </div>
      </div>`;
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    const script = ui.script;
    if (t.dataset.script) { ui.script = t.dataset.script; saveUI(ui); return draw(); }
    if (t.classList.contains('row-toggle')) {
      const rows = new Set(ui.rows[script] || []);
      rows.has(t.dataset.row) ? rows.delete(t.dataset.row) : rows.add(t.dataset.row);
      ui.rows[script] = [...rows]; saveUI(ui); return draw();
    }
    if (t.dataset.q) {
      const all = rowsFor(script);
      let rows = [];
      if (t.dataset.q === 'all') rows = all.map(r => r.id);
      else if (t.dataset.q === 'none') rows = [];
      else if (t.dataset.q === 'weak') {
        // the 4 rows with the lowest average mastery that have been seen at least once (or all new ones)
        const scored = all.map(r => {
          const cs = r.cells.filter(Boolean);
          return { id: r.id, avg: cs.reduce((a, c) => a + srsFor(c.id).box, 0) / cs.length, seen: cs.some(c => srsFor(c.id).seen) };
        });
        const pool = scored.filter(r => r.seen);
        rows = (pool.length ? pool : scored).sort((a, b) => a.avg - b.avg).slice(0, 4).map(r => r.id);
      } else {
        const cur = new Set(ui.rows[script] || []);
        const ids = all.filter(r => r.group === t.dataset.q).map(r => r.id);
        const allOn = ids.every(id => cur.has(id));
        ids.forEach(id => (allOn ? cur.delete(id) : cur.add(id)));
        rows = [...cur];
      }
      ui.rows[script] = rows; saveUI(ui); return draw();
    }
    if (t.dataset.mode) { ui.mode = t.dataset.mode; saveUI(ui); $$('.mode', root).forEach(m => m.classList.toggle('on', m === t)); return; }
    if (t.classList.contains('cell') && t.dataset.id) return showCell(t.dataset.id);
    if (t.classList.contains('start')) {
      const chars = charsForRows(script, ui.rows[script] || []);
      if (!chars.length) return;
      return startPractice({ script, chars, mode: ui.mode, title: MODES[ui.mode].name });
    }
    if (t.dataset.act === 'lesson') return startLesson(script);
    if (t.dataset.act === 'review') return startReview(script);
  });

  draw();
}

function showCell(id) {
  const c = CHARS[id[0]].find(x => x.id === id);
  const r = srsFor(id);
  const acc = r.seen ? Math.round((r.correct / r.seen) * 100) : null;
  const other = CHARS[c.script === 'h' ? 'k' : 'h'].find(x => x.romaji === c.romaji && x.row === c.row);
  speak(c.char);
  let anim = null, closed = false;
  const m = modal(`
    <div class="cell-detail">
      <button class="kana-huge" lang="ja" aria-label="Play sound">${c.char}</button>
      <div class="cd-romaji">${esc(c.accept.join(' / '))}</div>
      ${other ? `<div class="muted">${c.script === 'h' ? 'Katakana' : 'Hiragana'}: <span lang="ja" class="cd-other">${other.char}</span></div>` : ''}
      <div class="stroke-cell loading" aria-live="polite">
        <div class="stroke-cell-box ${[...c.char].length > 1 ? 'wide' : ''}"></div>
        <div class="stroke-cell-bar">
          <span class="muted small stroke-cell-count">Stroke order…</span>
          <button class="btn ghost small stroke-cell-replay" hidden aria-label="Replay stroke order">↻ Replay</button>
        </div>
        <p class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a></p>
      </div>
      <div class="cd-stats">
        <div><b>${MASTERY_LABELS[r.box]}</b><span>mastery</span></div>
        <div><b>${r.seen}</b><span>seen</span></div>
        <div><b>${acc === null ? '–' : acc + '%'}</b><span>accuracy</span></div>
        <div><b>${r.avgMs ? (r.avgMs / 1000).toFixed(1) + 's' : '–'}</b><span>avg time</span></div>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-close>Close</button>
        <button class="btn primary" data-write>Practise writing</button>
      </div>
    </div>`, { onClose: () => { closed = true; anim?.destroy(); } });
  m.el.querySelector('.kana-huge').addEventListener('click', () => speak(c.char));
  // Animated stroke order (KanjiVG); the block disappears if the data can't be loaded (e.g. first visit offline).
  const strokeCell = m.el.querySelector('.stroke-cell');
  createStrokeAnimator(strokeCell.querySelector('.stroke-cell-box'), c.char, { showNumbers: true }).then(a => {
    if (closed || !strokeCell.isConnected) { a?.destroy(); return; }
    if (!a) { strokeCell.hidden = true; return; }
    anim = a;
    strokeCell.classList.remove('loading');
    strokeCell.querySelector('.stroke-cell-count').textContent = `${a.count} stroke${a.count === 1 ? '' : 's'}`;
    const replay = strokeCell.querySelector('.stroke-cell-replay');
    replay.hidden = false;
    replay.addEventListener('click', () => a.play());
    setTimeout(() => { if (!closed) a.play(); }, 300);
  });
  m.el.querySelector('[data-write]').addEventListener('click', () => {
    m.close();
    const rowChars = CHARS[c.script].filter(x => x.row === c.row);
    startPractice({ script: c.script, chars: [c, ...rowChars.filter(x => x.id !== c.id)], mode: 'write', length: 5, title: 'Write' });
  });
}
