// Small UI helpers: DOM, toasts, confetti, sounds, haptics, speech.
import { getState } from './store.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

// ---------------- toasts ----------------
export function toast(html, { icon = '', timeout = 3200, cls = '' } = {}) {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.innerHTML = `${icon ? `<span class="toast-icon">${icon}</span>` : ''}<div class="toast-body">${html}</div>`;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); };
  el.addEventListener('click', close);
  if (timeout) setTimeout(close, timeout);
  return close;
}

// ---------------- modal ----------------
const openModals = new Set(); // close functions of the modals currently open
// True while any modal is open (session key handlers ignore keys meant for the dialog).
export function modalOpen() { return openModals.size > 0; }
// Close every open modal (route changes, sessions closing). Pending confirmDialogs resolve to false.
export function closeAllModals() { for (const c of [...openModals]) c(); }

export function modal(html, { onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('show'));
  let closed = false;
  const onEsc = e => {
    if (e.key !== 'Escape') return;
    const all = document.querySelectorAll('.modal-backdrop');
    if (all[all.length - 1] === wrap) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    openModals.delete(close);
    document.removeEventListener('keydown', onEsc, true);
    wrap.classList.remove('show'); setTimeout(() => wrap.remove(), 200); onClose?.();
  };
  openModals.add(close);
  document.addEventListener('keydown', onEsc, true);
  wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  return { el: wrap.firstElementChild, close };
}

export function confirmDialog(message, { ok = 'OK', danger = false } = {}) {
  return new Promise(resolve => {
    let answered = false;
    const m = modal(`
      <p class="modal-text">${message}</p>
      <div class="modal-actions">
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>
      </div>`, { onClose: () => { if (!answered) resolve(false); } });
    const okBtn = m.el.querySelector('[data-ok]');
    okBtn.addEventListener('click', () => { answered = true; resolve(true); m.close(); });
    // Move focus into the dialog, so Enter answers it instead of re-pressing the button that opened it.
    // Destructive dialogs focus Cancel.
    requestAnimationFrame(() => {
      if (!m.el.isConnected) return;
      (danger ? m.el.querySelector('[data-close]') : okBtn)?.focus({ preventScroll: true });
    });
  });
}

// ---------------- confetti ----------------
export function confetti(amount = 120) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const resize = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; };
  resize();
  const colors = ['#e2543c', '#f3b33d', '#3f7fbf', '#5bb27a', '#e88fb4', '#ffffff'];
  const parts = Array.from({ length: amount }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: Math.random() * -14 - 4,
    r: Math.random() * 6 + 4,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    color: colors[(Math.random() * colors.length) | 0],
    petal: Math.random() < 0.35,
  }));
  const t0 = performance.now();
  (function tick() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
      if (p.petal) { ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (performance.now() - t0 < 2800) requestAnimationFrame(tick); else c.remove();
  })();
}

// ---------------- sound effects (synthesised, no files needed) ----------------
let audioCtx;
function tone(freq, start, dur, type = 'sine', vol = 0.15) {
  audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
  const t = audioCtx.currentTime + start;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
export const sfx = {
  correct() { if (!getState().settings.sound) return; tone(880, 0, 0.12, 'triangle'); tone(1320, 0.07, 0.16, 'triangle'); },
  wrong() { if (!getState().settings.sound) return; tone(196, 0, 0.22, 'sawtooth', 0.07); },
  combo() { if (!getState().settings.sound) return; [988, 1319, 1568].forEach((f, i) => tone(f, i * 0.05, 0.12, 'triangle', 0.1)); },
  levelup() { if (!getState().settings.sound) return; [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.25, 'triangle', 0.12)); },
  done() { if (!getState().settings.sound) return; [659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'sine', 0.14)); },
};

export function buzz(pattern = 15) {
  if (getState().settings.haptics && navigator.vibrate) navigator.vibrate(pattern);
}

// ---------------- speech (Japanese text-to-speech) ----------------
let jaVoice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices();
  jaVoice = voices.find(v => /ja[-_]JP/i.test(v.lang) && /google|natural|online/i.test(v.name))
    || voices.find(v => /ja[-_]JP/i.test(v.lang))
    || voices.find(v => /^ja/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}
export function canSpeak() { return 'speechSynthesis' in window && !!jaVoice; }
// Listening questions are possible: a Japanese voice exists and the learner hasn't turned listening off.
export function listeningOn() { return canSpeak() && !getState().settings.noListening; }
export function speak(text, rate = 0.8) {
  if (!('speechSynthesis' in window)) return;
  if (!jaVoice) pickVoice();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  if (jaVoice) u.voice = jaVoice;
  u.rate = rate;
  speechSynthesis.speak(u);
}
