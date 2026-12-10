// App shell: routing, status chips, global event reactions, service worker.
import { getState, subscribe, today } from './store.js';
import { on, levelInfo, liveStreak, checkAchievements } from './gamify.js';
import { $, $$, toast, confetti, sfx, esc, closeAllModals } from './ui.js';
import * as home from './views/home.js';
import * as kana from './views/kana.js';
import * as materials from './views/materials.js';
import * as progress from './views/progress.js';
import * as settings from './views/settings.js';
import * as study from './views/study.js';
import * as vocab from './views/vocab.js';
import * as kanji from './views/kanji.js';
import * as reading from './views/reading.js';
import * as speak from './views/speak.js';
import * as speed from './views/speed.js';
import * as homework from './views/homework.js';
import { initQuests } from './quests.js';
import { initHomework } from './homework.js';
import { initSync } from './sync.js';
import './garden.js'; // registers garden achievements + listens for the daily goal

// tab: which bottom/side tab is highlighted for the route
const ROUTES = {
  home:      { view: home,      title: 'おかえり',        tab: 'home' },
  kana:      { view: kana,      title: 'Kana',            tab: 'kana' },
  study:     { view: study,     title: 'Study',           tab: 'study' },
  vocab:     { view: vocab,     title: 'Vocabulary',      tab: 'study' },
  kanji:     { view: kanji,     title: 'Kanji',           tab: 'study' },
  reading:   { view: reading,   title: 'Reading',         tab: 'study' },
  speak:     { view: speak,     title: 'Speak',           tab: 'study' },
  speed:     { view: speed,     title: 'Speed challenge', tab: 'study' },
  materials: { view: materials, title: 'Materials',       tab: 'materials' },
  homework:  { view: homework,  title: 'Homework',        tab: 'materials' },
  progress:  { view: progress,  title: 'Progress',        tab: 'progress' },
  settings:  { view: settings,  title: 'Settings',        tab: 'settings' },
};

let cleanup = null;
let lastHash = null;

function route() {
  const [name, ...rest] = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const r = ROUTES[name] || ROUTES.home;
  const key = ROUTES[name] ? name : 'home';
  // Leaving the page (back button, link): its dialogs go too. Synthetic hashchanges that only re-render the
  // same page (overlay closed, sync) keep them.
  if (location.hash !== lastHash) closeAllModals();
  lastHash = location.hash;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === r.tab));
  $('.gear')?.classList.toggle('active', key === 'settings');
  $('#page-title').textContent = typeof r.title === 'function' ? r.title() : r.title;
  const view = $('#view');
  // Fresh container per route so event listeners never pile up.
  const host = document.createElement('div');
  host.className = `view view-${key}`;
  view.replaceChildren(host);
  try {
    cleanup = r.view.render(host, rest) || null;
  } catch (e) {
    console.error(e);
    host.innerHTML = `<div class="card"><p>⚠️ Something went wrong on this page.</p><pre class="muted small">${esc(e.message)}</pre></div>`;
  }
  view.scrollTop = 0;
  window.scrollTo(0, 0);
}

function renderChips() {
  const s = getState();
  const st = liveStreak();
  const lv = levelInfo();
  // Numbers only into the markup (state can come from a backup file or a sync).
  const todayXP = Number(today().xp) || 0;
  const goal = Number(s.settings.dailyGoal) || 30;
  const count = Number(st.count) || 0;
  const pct = Math.min(100, Math.round((todayXP / goal) * 100));
  $('#status-chips').innerHTML = `
    <a href="#/progress" class="chip streak ${st.doneToday ? 'lit' : ''} ${st.atRisk ? 'risk' : ''}" title="${st.doneToday ? 'Daily goal done!' : st.atRisk ? 'Practise today to keep your streak' : 'Start a streak today'}">
      <span class="chip-icon">🔥</span><b>${count}</b>
    </a>
    <a href="#/progress" class="chip goal" title="Today: ${todayXP} / ${goal} XP">
      <span class="mini-ring" style="--p:${pct}"></span><b>${todayXP}</b><small>/${goal}</small>
    </a>
    <a href="#/progress" class="chip level" title="${esc(lv.title.en)}">
      <span class="chip-icon lv">Lv</span><b>${lv.level}</b>
    </a>`;
}

// ---------- global reactions to progress events ----------
on('levelup', ({ level, title }) => {
  sfx.levelup();
  confetti(160);
  toast(`<b>Level ${level}!</b><br>You are now <span lang="ja">${title.jp}</span> · ${title.en}`, { icon: '⬆️', timeout: 5000, cls: 'gold' });
});
on('goal', ({ streak }) => {
  confetti(100);
  toast(`<b>Daily goal reached!</b><br>Streak: ${streak} day${streak === 1 ? '' : 's'} 🔥`, { icon: '🎯', timeout: 5000, cls: 'gold' });
});
on('achievement', a => {
  toast(`<b>Achievement unlocked</b><br>${esc(a.name)} — ${esc(a.desc)}`, { icon: a.icon, timeout: 5000, cls: 'gold' });
});
on('freezeEarned', ({ freezes }) => toast(`<b>Streak freeze earned!</b><br>You have ${freezes}. It saves your streak if you miss a day.`, { icon: '🧊', timeout: 5000 }));
on('freezeUsed', ({ used }) => toast(`<b>Streak saved!</b><br>Used ${used} streak freeze${used > 1 ? 's' : ''}.`, { icon: '🧊', timeout: 5000 }));

// ---------- theme ----------
let lastTheme;
function applyTheme() {
  const t = getState().settings.theme;
  if (t === lastTheme) return;
  lastTheme = t;
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
  // Status bar / toolbar colour follows the in-app theme, not just the OS scheme.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    if (m.dataset.media === undefined) { m.dataset.media = m.getAttribute('media') || ''; m.dataset.color = m.getAttribute('content') || ''; }
    if (t === 'auto') {
      if (m.dataset.media) m.setAttribute('media', m.dataset.media);
      m.setAttribute('content', m.dataset.color);
    } else {
      m.removeAttribute('media');
      m.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || m.dataset.color);
    }
  });
}

// ---------- boot ----------
subscribe(() => { renderChips(); applyTheme(); });
window.addEventListener('hashchange', route);
applyTheme();
renderChips();
route();
checkAchievements();
for (const init of [initQuests, initHomework, initSync]) { try { init(); } catch (e) { console.error(e); } }
// Keep the streak chip honest if the app stays open past midnight.
setInterval(renderChips, 60_000);

// ---------- service worker (offline + installable) ----------
// (skipped on localhost during development unless ?sw is in the URL)
const isDev = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !location.search.includes('sw');
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !isDev) {
  // First install: clients.claim() also fires controllerchange — that must not reload the page mid-task.
  const hadController = !!navigator.serviceWorker.controller;
  // Never offer / apply an update while a study session or a dialog is open (the reload would throw it away).
  const busy = () => !$('#overlay').hidden || !!document.querySelector('.modal-backdrop');
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      const offerUpdate = () => {
        if (busy()) { setTimeout(offerUpdate, 5000); return; }
        toast('A new version is ready. <u>Tap to update</u>', { icon: '✨', timeout: 0 });
        $('#toasts').lastElementChild?.addEventListener('click', () => { if (!busy()) nw.postMessage('skipWaiting'); });
      };
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) offerUpdate();
      });
    });
  }).catch(e => console.warn('SW registration failed', e));
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || busy()) return;
    reloaded = true;
    location.reload();
  });
}

// ---------- install prompt (Android / desktop Chrome & Edge) ----------
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  window.__installPrompt = e;
  document.documentElement.classList.add('can-install');
});
