// Settings: goals, sound, theme, backup/restore (move progress between devices), install.
import { getState, update, save, exportJSON, importJSON, resetAll, dayKey } from '../store.js';
import { checkGoal } from '../gamify.js';
import { $, toast, confirmDialog, canSpeak, speak, esc } from '../ui.js';

export function render(root) {
  function draw() {
  const s = getState().settings;
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

  root.innerHTML = `
    <section class="card">
      <h2 class="card-title">Daily goal</h2>
      <div class="seg goal-seg">
        ${[[10, 'Casual', '~2 min'], [30, 'Regular', '~5 min'], [60, 'Serious', '~10 min'], [100, 'Intense', '~20 min']].map(([v, n, t]) => `
          <button class="seg-btn ${s.dailyGoal === v ? 'on' : ''}" data-goal="${v}"><b>${n}</b><small>${v} XP · ${t}</small></button>`).join('')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Practice</h2>
      <label class="row-setting">Questions per session
        <select data-set="sessionLength">${[10, 20, 30, 50].map(n => `<option ${s.sessionLength === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </label>
      <label class="toggle"><input type="checkbox" data-set="noListening" ${s.noListening ? 'checked' : ''}><span>🔇 Can't listen (e.g. phone too quiet) — skip listening questions</span></label>
      <label class="toggle"><input type="checkbox" data-set="autoSpeak" ${s.autoSpeak ? 'checked' : ''}><span>Say each kana out loud after answering</span></label>
      <label class="toggle"><input type="checkbox" data-set="sound" ${s.sound ? 'checked' : ''}><span>Sound effects</span></label>
      <label class="toggle"><input type="checkbox" data-set="haptics" ${s.haptics ? 'checked' : ''}><span>Vibration (phones)</span></label>
      <label class="toggle"><input type="checkbox" data-set="showRomajiOnChart" ${s.showRomajiOnChart ? 'checked' : ''}><span>Show romaji on the kana chart</span></label>
      <p class="muted small">Japanese voice: ${canSpeak() ? '✅ available' : '❌ not found — install a Japanese voice in your system settings to use Listen mode'}
        ${canSpeak() ? ` · <button class="link test-voice">test</button>` : ''}</p>
    </section>

    <section class="card">
      <h2 class="card-title">Appearance</h2>
      <div class="seg">
        ${[['auto', '🌗 Auto'], ['light', '☀️ Light'], ['dark', '🌙 Dark']].map(([v, n]) => `<button class="seg-btn ${s.theme === v ? 'on' : ''}" data-theme-set="${v}">${n}</button>`).join('')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Install on your devices</h2>
      ${isStandalone ? `<p>✅ You're using the installed app.</p>` : `
        <p class="muted">Install Hibi like a normal app — it then opens full-screen and works offline.</p>
        <button class="btn primary install-btn" hidden>Install app</button>
        <ul class="howto">
          <li><b>Android (Chrome):</b> menu ⋮ → <i>Add to Home screen</i> / <i>Install app</i></li>
          <li><b>iPhone (Safari):</b> Share ⬆️ → <i>Add to Home Screen</i>${isIOS ? ' ← that\'s you' : ''}</li>
          <li><b>PC (Chrome / Edge):</b> install icon ⊕ at the right end of the address bar</li>
        </ul>`}
    </section>

    <section class="card sync-slot"></section>

    <section class="card">
      <h2 class="card-title">Move progress between devices</h2>
      <p class="muted">No sync set up? You can also download a backup here and load it on the other device.</p>
      <div class="btn-row">
        <button class="btn secondary export">⬇️ Download backup</button>
        <label class="btn secondary">⬆️ Load backup<input type="file" accept="application/json,.json" class="import" hidden></label>
      </div>
      <p class="muted small">PDFs added on a device are not part of the backup.</p>
    </section>

    <section class="card danger-zone">
      <h2 class="card-title">Danger zone</h2>
      <button class="btn danger ghost reset">Reset all progress</button>
    </section>

    <p class="muted small center">Hibi · 日々 — a little Japanese every day.</p>`;
    if (window.__installPrompt) { const ib = $('.install-btn', root); if (ib) ib.hidden = false; }
    import('../sync.js').then(m => m.renderSyncSettings(root.querySelector('.sync-slot')))
      .catch(e => { console.error(e); const el = root.querySelector('.sync-slot'); if (el) el.hidden = true; });
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.goal) {
      update(st => { st.settings.dailyGoal = +b.dataset.goal; });
      if (checkGoal()) save(); // a lowered goal that today's XP already meets counts for the streak right away
      return draw();
    }
    if (b.dataset.themeSet) { update(st => { st.settings.theme = b.dataset.themeSet; }); return draw(); }
    if (b.classList.contains('test-voice')) speak('こんにちは。ひらがな、カタカナ。');
    if (b.classList.contains('export')) {
      const blob = new Blob([exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `hibi-backup-${dayKey()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Backup downloaded', { icon: '⬇️' });
    }
    if (b.classList.contains('reset')) {
      let synced = false;
      try { synced = (await import('../sync.js')).isSyncConnected?.() || false; } catch {}
      const warn = synced ? '<br><br>⚠️ Sync is on: disconnect sync on <b>all</b> your devices first, or your progress will come back from the other device.' : '';
      if (await confirmDialog('Reset <b>all</b> progress, XP, streaks and achievements? This cannot be undone. (PDFs are kept.)' + warn, { ok: 'Reset everything', danger: true })) {
        resetAll();
        toast('Progress reset', { icon: '🧹' });
        draw();
      }
    }
    if (b.classList.contains('install-btn') && window.__installPrompt) {
      window.__installPrompt.prompt();
      await window.__installPrompt.userChoice;
      window.__installPrompt = null;
      b.hidden = true;
    }
  });

  root.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.set) {
      update(st => { st.settings[t.dataset.set] = t.type === 'checkbox' ? t.checked : +t.value; });
    }
    if (t.classList.contains('import') && t.files[0]) {
      try {
        const text = await t.files[0].text();
        if (!(await confirmDialog('Replace the progress on this device with the backup?', { ok: 'Load backup' }))) return;
        importJSON(text);
        toast('Backup loaded', { icon: '✅' });
        draw();
      } catch (err) {
        toast(esc(err.message), { icon: '⚠️' });
      } finally { t.value = ''; }
    }
  });

  draw();
}
