// Full-screen study session shell shared by all feature quizzes (vocab, kanji, reading, speak, speed…).
// Same look & behaviour as kana practice: top bar with ✕ / progress / combo / XP, Android back button closes it.
//
//   const s = openSession({ confirmClose: () => answered > 0, onClose: () => {...} });
//   s.stage.innerHTML = '...';     // render question UI into the stage (use classes .q, .q-card, .choices, .choice…)
//   s.setProgress(0.4); s.setXP(12); s.setCombo(5);
//   s.setKeys(e => {...});         // keyboard handler for the current question (null to clear)
//   s.showResults({...});          // standard results screen
//   s.close();                     // closes (same as ✕ / back button)
import { $, esc, confirmDialog, confetti, sfx, modalOpen, closeAllModals } from './ui.js';

let current = null;

export function openSession({ confirmClose = () => false, onClose = null, closeText = 'Stop this session? Everything you answered so far is already saved.' } = {}) {
  // Opened from inside another session (e.g. kanji "Next lesson"): take over its history entry instead of pushing
  // a second one, or every chained session leaves a dead Back press behind.
  const reuse = !!current && history.state?.overlay === true;
  if (current) current._teardown(true);
  const ov = $('#overlay');
  ov.hidden = false;
  ov.innerHTML = `
    <div class="practice">
      <div class="p-top">
        <button class="icon-btn p-close" aria-label="Close">✕</button>
        <div class="p-bar"><i></i></div>
        <div class="p-combo" hidden></div>
        <div class="p-xp"></div>
      </div>
      <div class="p-stage"></div>
    </div>`;
  document.body.classList.add('no-scroll');
  if (reuse) history.replaceState({ overlay: true }, '');
  else history.pushState({ overlay: true }, '');
  // Keys must not reach the page underneath (e.g. Enter re-clicking the Start button that opened this session).
  document.activeElement?.blur?.();

  let keyHandler = null;
  const onKey = e => {
    // While a dialog is open (e.g. "Stop this session?") keys belong to it, not to the question behind it.
    if (modalOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); requestClose(); return; }
    keyHandler?.(e);
  };
  document.addEventListener('keydown', onKey);

  const api = {
    root: $('.practice', ov),
    stage: $('.p-stage', ov),
    setProgress(p) { $('.p-bar i', ov).style.width = Math.max(0, Math.min(1, p)) * 100 + '%'; },
    setXP(n) { $('.p-xp', ov).textContent = n == null ? '' : `${n} XP`; },
    setCombo(n) {
      const c = $('.p-combo', ov);
      c.hidden = !(n >= 3);
      c.textContent = `🔥 ${n}`;
      c.classList.toggle('hot', n >= 10);
    },
    setKeys(fn) { keyHandler = fn; },
    close() { history.back(); },
    // Standard results screen.
    //   title: ['完璧！','Perfect!'], stats: [{ value: '90%', label: 'accuracy' }], note: 'html',
    //   review: [{ big: '水', small: 'water', onClick }], actions: [{ label, cls: 'primary'|'secondary'|'ghost', onClick }]
    showResults({ title = ['おつかれ！', 'Well done!'], stats = [], note = '', review = [], actions = null, celebrate = false } = {}) {
      keyHandler = null;
      sfx.done();
      if (celebrate) confetti(120);
      const acts = actions || [{ label: 'Done', cls: 'primary', onClick: () => api.close() }];
      api.stage.innerHTML = `
        <div class="results">
          <div class="results-hero"><div class="results-jp" lang="ja">${esc(title[0])}</div><div class="results-en">${esc(title[1] || '')}</div></div>
          ${stats.length ? `<div class="results-grid">${stats.map(s => `<div class="stat"><b>${esc(s.value)}</b><span>${esc(s.label)}</span></div>`).join('')}</div>` : ''}
          ${note ? `<p class="bonus">${note}</p>` : ''}
          ${review.length ? `<div class="mistakes"><h3>To review</h3><div class="mistake-list">${review.map((r, i) => `<button class="mistake" data-i="${i}"><span lang="ja">${esc(r.big)}</span><small>${esc(r.small || '')}</small></button>`).join('')}</div></div>` : ''}
          <div class="results-actions">${acts.map((a, i) => `<button class="btn big ${a.cls || 'ghost'}" data-a="${i}">${esc(a.label)}</button>`).join('')}</div>
        </div>`;
      api.stage.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => review[+b.dataset.i].onClick?.()));
      api.stage.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', () => acts[+b.dataset.a].onClick?.()));
      // Enter = last action, unless a button / field has focus (then Enter activates that one natively).
      keyHandler = e => {
        if (e.key !== 'Enter' || e.target?.closest?.('button, a, input, textarea, select')) return;
        e.preventDefault();
        acts[acts.length - 1].onClick?.();
      };
    },
    _teardown(silent = false) {
      closeAllModals(); // dialogs opened from the session (confirm, quick info) go with it
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
      ov.hidden = true;
      ov.innerHTML = '';
      document.body.classList.remove('no-scroll');
      if (current === api) current = null;
      if (!silent) {
        onClose?.();
        window.dispatchEvent(new HashChangeEvent('hashchange')); // refresh the page underneath
      }
    },
  };

  const onPop = () => api._teardown();
  window.addEventListener('popstate', onPop);
  let asking = false;
  async function requestClose() {
    if (asking) return;
    asking = true;
    try {
      if (confirmClose() && !(await confirmDialog(closeText, { ok: 'Stop' }))) return;
      if (current === api) api.close();
    } finally { asking = false; }
  }
  $('.p-close', ov).addEventListener('click', requestClose);
  current = api;
  return api;
}

// Small helper: a "Continue" button pinned under the question (Enter/Space also work).
export function continueButton(session, onGo, label = 'Continue') {
  const bar = document.createElement('div');
  bar.className = 'p-continue';
  bar.innerHTML = `<button class="btn primary big">${esc(label)}</button>`;
  session.stage.appendChild(bar);
  const btn = bar.querySelector('button');
  const go = () => { session.setKeys(null); onGo(); };
  setTimeout(() => {
    btn.addEventListener('click', go);
    session.setKeys(e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    btn.focus({ preventScroll: true });
  }, 120);
}
