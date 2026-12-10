// Homework tracker: data helpers on state.homework, app badge + daily reminder, home widget,
// and "Add to calendar" (.ics download with a reminder the evening before).
//
// Record shape (state.homework[id]):
//   { id, title, due: 'YYYY-MM-DD', notes, pdfId?, pdfName?, done, doneAt?, xpGiven?, created, updatedAt }
//   pdfName is a snapshot of the linked PDF's name so other devices can still show it.
//   xpGiven makes sure finishing the same item twice never pays XP twice.
import { getState, save, subscribe, dayKey, daysBetween } from './store.js';
import { addXP, activity, checkAchievements, registerAchievements } from './gamify.js';
import { esc, toast, modal, confetti, sfx, buzz } from './ui.js';

export const HOMEWORK_XP = 10;
const REMINDER_KEY = 'hibi-hw-reminder-day'; // per device, deliberately not in synced state
const TITLE_MAX = 200;
const NOTES_MAX = 4000;

// ---------------- achievements ----------------
registerAchievements([
  { id: 'hw-1', icon: '📝', name: 'Done and dusted', desc: 'Finish your first homework', test: s => doneCount(s) >= 1 },
  { id: 'hw-10', icon: '🎒', name: 'Diligent student', desc: 'Finish 10 homework assignments', test: s => doneCount(s) >= 10 },
  { id: 'hw-early-5', icon: '🌅', name: 'Early bird student', desc: 'Finish 5 homework assignments at least a day before they are due', test: s => earlyCount(s) >= 5 },
]);

function records(s = getState()) {
  return Object.values(s.homework || {}).filter(isRecord);
}
function isRecord(h) {
  return h && typeof h === 'object' && typeof h.id === 'string' && typeof h.title === 'string';
}
function doneCount(s) { return records(s).filter(h => h.done).length; }
function earlyCount(s) { return records(s).filter(isEarly).length; }

// ---------------- dates (all local) ----------------
export function isValidDay(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = parseDay(str);
  return !Number.isNaN(d.getTime()) && dayKey(d) === str;
}
export function parseDay(str) { return new Date(str + 'T00:00:00'); }
export function addDays(str, n) {
  const d = parseDay(str);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export function tomorrowKey(now = new Date()) { return addDays(dayKey(now), 1); }

// Finished at least one calendar day before the due date.
export function isEarly(h) {
  return !!(h && h.done && h.doneAt && isValidDay(h.due) && daysBetween(dayKey(new Date(h.doneAt)), h.due) >= 1);
}

// 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'done'
export function status(h, todayStr = dayKey()) {
  if (h.done) return 'done';
  if (!isValidDay(h.due)) return 'later';
  const diff = daysBetween(todayStr, h.due);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff <= 6) return 'week';
  return 'later';
}

function fmtDate(str, opts = {}) {
  if (!isValidDay(str)) return '';
  const d = parseDay(str);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), ...opts });
}

// Human due label. Short: for chips/widget. Long: for the full list.
export function dueLabel(h, { long = false, todayStr = dayKey() } = {}) {
  const st = status(h, todayStr);
  if (st === 'done') {
    if (!long) return 'Done';
    const when = h.doneAt ? fmtDate(dayKey(new Date(h.doneAt))) : '';
    return `Done${when ? ' ' + when : ''}${isEarly(h) ? ' · early 🌅' : ''}`;
  }
  if (!isValidDay(h.due)) return long ? 'No due date' : '—';
  const diff = daysBetween(todayStr, h.due);
  switch (st) {
    case 'overdue':
      if (!long) return 'Overdue';
      return diff === -1 ? 'Overdue · was due yesterday' : `Overdue · was due ${fmtDate(h.due)} (${-diff} days ago)`;
    case 'today': return long ? 'Due today' : 'Today';
    case 'tomorrow': return long ? 'Due tomorrow' : 'Tomorrow';
    case 'week': {
      const wd = parseDay(h.due).toLocaleDateString(undefined, { weekday: 'long' });
      return long ? `Due ${wd} · in ${diff} days` : wd;
    }
    default: return long ? `Due ${fmtDate(h.due)} · in ${diff} days` : fmtDate(h.due);
  }
}

// ---------------- data helpers ----------------
// Open items first (soonest due, then oldest), then done items (most recently finished first).
export function sortHomework(list) {
  const open = list.filter(h => !h.done).sort((a, b) =>
    String(a.due || '9999').localeCompare(String(b.due || '9999')) || (a.created || 0) - (b.created || 0));
  const done = list.filter(h => h.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return [...open, ...done];
}

export function listHomework() { return sortHomework(records()); }
export function openHomework() { return listHomework().filter(h => !h.done); }
export function getHomework(id) { const h = getState().homework?.[id]; return isRecord(h) ? h : null; }

// Counts per status, e.g. { overdue: 1, today: 2, ... }
export function counts(todayStr = dayKey()) {
  const c = { overdue: 0, today: 0, tomorrow: 0, week: 0, later: 0, done: 0 };
  for (const h of records()) c[status(h, todayStr)]++;
  return c;
}

function cleanTitle(t) { return String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX); }
function cleanNotes(n) { return String(n ?? '').replace(/\r\n?/g, '\n').trim().slice(0, NOTES_MAX); }
function newId() { return 'hw-' + (crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)); }

export function addHomework({ title, due, notes = '', pdfId = '', pdfName = '' } = {}) {
  const t = cleanTitle(title);
  if (!t) throw new Error('Please give the homework a title.');
  const now = Date.now();
  const h = {
    id: newId(),
    title: t,
    due: isValidDay(due) ? due : tomorrowKey(),
    notes: cleanNotes(notes),
    done: false,
    created: now,
    updatedAt: now,
  };
  if (pdfId) { h.pdfId = String(pdfId); h.pdfName = String(pdfName || '').slice(0, TITLE_MAX); }
  const s = getState();
  (s.homework ||= {})[h.id] = h;
  save();
  return h;
}

// patch may contain title, due, notes, pdfId ('' to unlink), pdfName.
export function updateHomework(id, patch = {}) {
  const h = getHomework(id);
  if (!h) return null;
  if ('title' in patch) {
    const t = cleanTitle(patch.title);
    if (!t) throw new Error('Please give the homework a title.');
    h.title = t;
  }
  if ('due' in patch && isValidDay(patch.due)) h.due = patch.due;
  if ('notes' in patch) h.notes = cleanNotes(patch.notes);
  if ('pdfId' in patch) {
    if (patch.pdfId) { h.pdfId = String(patch.pdfId); h.pdfName = String(patch.pdfName ?? h.pdfName ?? '').slice(0, TITLE_MAX); }
    else { delete h.pdfId; delete h.pdfName; }
  }
  h.updatedAt = Date.now();
  save();
  return h;
}

// Mark done / not done. Returns { item, xp } where xp is what was awarded (0 on repeat or undo).
export function toggleDone(id, done) {
  const h = getHomework(id);
  if (!h) return { item: null, xp: 0 };
  const target = done === undefined ? !h.done : !!done;
  if (target === !!h.done) return { item: h, xp: 0 };
  h.done = target;
  h.doneAt = target ? Date.now() : null;
  h.updatedAt = Date.now();
  h.doneChangedAt = h.updatedAt; // sync merges done/doneAt by this, separately from other edits
  let xp = 0;
  if (target && !h.xpGiven) {
    h.xpGiven = true; // set before addXP (which saves) so XP can never be paid twice
    xp = HOMEWORK_XP;
  }
  save();
  if (target) {
    if (xp) {
      addXP(xp, 'homework');
      activity('homework-done');
    }
    try { confetti(50); sfx.done(); buzz([20, 40, 20]); } catch { /* cosmetic only */ }
    checkAchievements();
  }
  return { item: h, xp };
}

export function removeHomework(id) {
  const s = getState();
  if (!s.homework?.[id]) return false;
  delete s.homework[id];
  (s.deleted ||= {})[id] = Date.now();
  save();
  return true;
}

// Shared UI handler: complete/uncomplete with a toast. Used by the widget and the Homework page.
export function completeWithFeedback(id, done) {
  const { item, xp } = toggleDone(id, done);
  if (!item) return null;
  if (item.done) {
    toast(`<b>Homework done!</b>${xp ? ` +${xp} XP` : ''}<br>${esc(item.title)}${isEarly(item) ? '<br>🌅 Finished early — nice!' : ''}`, { icon: '✅' });
  }
  return item;
}

// ---------------- app badge + daily reminder ----------------
let inited = false;
let lastBadge = -1;

function refreshBadge(force = false) {
  const c = counts();
  const n = c.overdue + c.today;
  if (n === lastBadge && !force) return;
  lastBadge = n;
  try {
    if (n > 0 && 'setAppBadge' in navigator) navigator.setAppBadge(n).catch(() => {});
    else if (n === 0 && 'clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {});
  } catch { /* unsupported / not installed */ }
}

function readReminderDay() { try { return localStorage.getItem(REMINDER_KEY); } catch { return null; } }
function writeReminderDay(d) { try { localStorage.setItem(REMINDER_KEY, d); } catch { /* private mode */ } }

// Text for the once-a-day reminder, or '' if nothing is pressing. Exported for testing.
export function reminderHTML(list = openHomework(), todayStr = dayKey()) {
  const by = { overdue: [], today: [], tomorrow: [] };
  for (const h of list) { const st = status(h, todayStr); if (by[st]) by[st].push(h); }
  const total = by.overdue.length + by.today.length + by.tomorrow.length;
  if (!total) return '';
  if (total === 1) {
    const [st, [h]] = Object.entries(by).find(([, v]) => v.length);
    const head = { overdue: 'Overdue homework', today: 'Homework due today', tomorrow: 'Homework due tomorrow' }[st];
    return `<b>${head}</b><br>${esc(h.title)}`;
  }
  const parts = [];
  if (by.overdue.length) parts.push(`${by.overdue.length} overdue`);
  if (by.today.length) parts.push(`${by.today.length} due today`);
  if (by.tomorrow.length) parts.push(`${by.tomorrow.length} due tomorrow`);
  return `<b>Homework reminder</b><br>${parts.join(' · ')}`;
}

function maybeRemind() {
  const today = dayKey();
  if (readReminderDay() === today) return;
  writeReminderDay(today); // checked today, even if there was nothing to say
  if (/^#\/?homework/.test(location.hash)) return; // already looking at it
  const html = reminderHTML();
  if (html) toast(`${html}<br><a href="#/homework">Open homework →</a>`, { icon: '📝', timeout: 7000 });
}

export function initHomework() {
  if (inited) return;
  inited = true;
  refreshBadge(true);
  subscribe(() => refreshBadge());
  setTimeout(maybeRemind, 1500); // let the app settle (and other boot toasts show) first
  // Phones keep PWAs in memory for days: re-check when the app comes back to the front.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshBadge(true);
    maybeRemind();
  });
  setInterval(() => refreshBadge(), 15 * 60_000); // midnight rollover while open
}

// ---------------- home widget ----------------
export function mountHomeworkSummary(el) {
  let sig = '';
  let celebrate = false;
  let unsub = null;
  let tick = 0;
  // The day is part of the signature so "Tomorrow"/"Today"/"Overdue" labels refresh after midnight.
  const sigOf = s => dayKey() + '|' + JSON.stringify(s.homework || {});

  function draw() {
    const open = openHomework();
    sig = sigOf(getState());
    if (!open.length) {
      if (celebrate) {
        el.hidden = false;
        el.innerHTML = `
          <h2 class="card-title">📝 Homework</h2>
          <p class="hw-mini-done">🎉 All homework done!</p>
          <a class="hw-all" href="#/homework">All homework →</a>`;
      } else {
        el.hidden = true;
        el.innerHTML = '';
      }
      return;
    }
    el.hidden = false;
    const shown = open.slice(0, 3);
    el.innerHTML = `
      <h2 class="card-title">📝 Homework <small class="muted">${open.length} open</small></h2>
      <ul class="hw-mini">
        ${shown.map(h => {
          const st = status(h);
          return `
          <li class="hw-mini-item s-${st}" data-id="${esc(h.id)}">
            <label class="hw-check">
              <input type="checkbox" aria-label="Mark “${esc(h.title)}” as done">
              <span class="hw-box" aria-hidden="true"></span>
            </label>
            <a class="hw-mini-body" href="#/homework">
              <b>${esc(h.title)}</b>
              <span class="hw-due s-${st}">${esc(dueLabel(h))}</span>
            </a>
          </li>`;
        }).join('')}
      </ul>
      ${open.length > shown.length ? `<p class="muted small hw-mini-more">+${open.length - shown.length} more</p>` : ''}
      <a class="hw-all" href="#/homework">All homework →</a>`;
  }

  el.addEventListener('change', e => {
    const box = e.target.closest('.hw-check input');
    if (!box) return;
    const li = box.closest('[data-id]');
    if (!li || li.classList.contains('is-leaving')) return;
    box.checked = true;
    box.disabled = true; // a second tap during the fade-out must not un-tick / re-toast
    li.classList.add('is-leaving');
    celebrate = true;
    completeWithFeedback(li.dataset.id, true);
    setTimeout(() => { if (el.isConnected) draw(); }, 550);
  });

  // Re-draw when homework changes elsewhere (e.g. sync) or the day changes; detach once the home view is gone.
  function detach() {
    unsub?.(); unsub = null;
    clearInterval(tick);
    document.removeEventListener('visibilitychange', check);
  }
  function check() {
    if (!el.isConnected) { detach(); return; }
    if (document.visibilityState === 'visible' && sigOf(getState()) !== sig && !el.querySelector('.is-leaving')) draw();
  }
  unsub = subscribe(s => {
    if (!el.isConnected) { detach(); return; }
    const next = sigOf(s);
    if (next !== sig && !el.querySelector('.is-leaving')) draw();
  });
  tick = setInterval(check, 60_000);
  document.addEventListener('visibilitychange', check);

  draw();
}

// ---------------- calendar (.ics) ----------------
const pad = n => String(n).padStart(2, '0');
function icsUTC(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}
const icsDate = day => day.replace(/-/g, '');

// RFC 5545 TEXT escaping (backslash, semicolon, comma, newlines); drop other control chars.
export function icsEscape(str) {
  return String(str ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// Fold lines to max 75 octets (UTF-8), never splitting a character. Continuations start with a space.
export function icsFold(line) {
  const enc = new TextEncoder();
  let out = '', cur = '', bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > 75) { out += cur + '\r\n '; cur = ''; bytes = 1; }
    cur += ch; bytes += b;
  }
  return out + cur;
}

// All-day event on the due date with a reminder at 18:00 local the evening before.
// (For an all-day DTSTART the relative trigger counts from local midnight: -PT6H = 18:00 the day before.)
export function buildICS(h, { now = Date.now(), url = '' } = {}) {
  const due = isValidDay(h.due) ? h.due : tomorrowKey();
  const desc = [h.notes, h.pdfName ? `PDF: ${h.pdfName}` : '', url ? `Open in Hibi: ${url}` : ''].filter(Boolean).join('\n\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hibi//Homework tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsEscape(h.id)}@hibi-homework`,
    `DTSTAMP:${icsUTC(now)}`,
    `CREATED:${icsUTC(h.created || now)}`,
    `LAST-MODIFIED:${icsUTC(h.updatedAt || now)}`,
    // Grows with every edit, so re-importing an edited item updates the event instead of duplicating it.
    `SEQUENCE:${Math.max(0, Math.floor(((h.updatedAt || 0) - (h.created || 0)) / 1000)) || 0}`,
    `DTSTART;VALUE=DATE:${icsDate(due)}`,
    `DTEND;VALUE=DATE:${icsDate(addDays(due, 1))}`,
    `SUMMARY:${icsEscape('📝 Homework: ' + h.title)}`,
    ...(desc ? [`DESCRIPTION:${icsEscape(desc)}`] : []),
    ...(url ? [`URL:${url}`] : []),
    'TRANSP:TRANSPARENT',
    'CATEGORIES:Homework',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('Homework due tomorrow: ' + h.title)}`,
    'TRIGGER:-PT6H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

export function icsFileName(h) {
  const slug = String(h.title || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40).toLowerCase();
  return `homework-${h.due || 'todo'}${slug ? '-' + slug : ''}.ics`;
}

function appURL() {
  try { return location.origin + location.pathname + '#/homework'; } catch { return ''; }
}

export function downloadICS(h) {
  const text = buildICS(h, { url: /^https?:/.test(location.protocol) ? appURL() : '' });
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = icsFileName(h);
  a.rel = 'noopener';
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

// Google Calendar can't import .ics on Android, so offer its "new event" page as well.
export function googleCalendarURL(h) {
  const due = isValidDay(h.due) ? h.due : tomorrowKey();
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: '📝 Homework: ' + h.title,
    dates: `${icsDate(due)}/${icsDate(addDays(due, 1))}`,
    details: [h.notes, h.pdfName ? `PDF: ${h.pdfName}` : ''].filter(Boolean).join('\n\n'),
  });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

// Small chooser: .ics download (with reminder) or Google Calendar.
export function addToCalendar(h) {
  const m = modal(`
    <h2 class="modal-title">📅 Add to calendar</h2>
    <p class="hw-cal-what"><b>${esc(h.title)}</b><br><span class="muted">${esc(fmtDate(h.due, { weekday: 'long' }))}</span></p>
    <div class="hw-cal-options">
      <button type="button" class="btn primary hw-cal-ics">⬇️ Download calendar file</button>
      <small class="muted">Opens in Apple Calendar, Outlook, Samsung Calendar and most calendar apps — with a reminder at <b>18:00 the evening before</b>.</small>
      <a class="btn secondary hw-cal-google" href="${esc(googleCalendarURL(h))}" target="_blank" rel="noopener noreferrer">Google Calendar</a>
      <small class="muted">Uses your Google Calendar's default notifications.</small>
    </div>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>`);
  m.el.querySelector('.hw-cal-ics').addEventListener('click', () => {
    try {
      downloadICS(h);
      toast('Calendar file downloaded — open it to add the event.', { icon: '📅' });
      m.close();
    } catch (e) {
      console.error(e);
      toast('Could not create the calendar file on this device.', { icon: '⚠️' });
    }
  });
  m.el.querySelector('.hw-cal-google').addEventListener('click', () => setTimeout(m.close, 100));
  m.el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); m.close(); } });
  m.el.querySelector('.hw-cal-ics').focus();
  return m;
}
