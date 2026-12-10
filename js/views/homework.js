// Homework page: quick add, list grouped by due date, edit / calendar / delete. Data lives in js/homework.js.
import { getState, subscribe, dayKey } from '../store.js';
import * as db from '../db.js';
import { $, $$, esc, toast, modal, confirmDialog } from '../ui.js';
import {
  listHomework, getHomework, addHomework, updateHomework, removeHomework, completeWithFeedback,
  status, dueLabel, isEarly, tomorrowKey, isValidDay, addToCalendar, HOMEWORK_XP,
} from '../homework.js';

const GROUPS = [
  ['overdue', 'Overdue'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['week', 'This week'],
  ['later', 'Later'],
];
const DONE_SHOWN = 20;
const UI_KEY = 'hibi-hw-ui'; // remembers whether "Done" is expanded (per device)

function loadUI() { try { return { doneOpen: false, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }; } catch { return { doneOpen: false }; } }
function saveUI(ui) { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch {} }

// ---------- PDFs that can be linked: device PDFs (IndexedDB) + repo-synced ones ----------
async function loadPdfs() {
  const [local, repo] = await Promise.all([
    db.listFiles().catch(() => []),
    fetch('materials/index.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : { materials: [] }))
      .then(d => (d.materials || []).filter(m => m.file).map(m => ({ id: 'repo:' + m.file, name: m.title || m.file.replace(/\.pdf$/i, '') })))
      .catch(() => []),
  ]);
  return { local: local.map(f => ({ id: f.id, name: f.name || f.fileName || 'PDF' })), repo };
}

export function render(root) {
  const ui = loadUI();
  let pdfs = null;          // { local, repo } once loaded
  let known = null;         // Set of PDF ids available on this device
  let drawTimer = 0, holdUntil = 0, sig = '';
  const modals = new Set();   // dialogs opened from this page (closed when the route changes)
  const track = m => { if (m) { modals.add(m); const c = m.close; m.close = () => { modals.delete(m); c(); }; } return m; };

  root.innerHTML = `
    <div class="seg mat-switch">
      <a class="seg-btn" href="#/materials">📄 PDFs</a>
      <a class="seg-btn on" href="#/homework" aria-current="page">📝 Homework</a>
    </div>
    <form class="card hw-add" autocomplete="off">
      <input class="hw-add-title" name="title" maxlength="200" required
        placeholder="New homework, e.g. Workbook p. 12–13" aria-label="Homework title" enterkeyhint="done">
      <div class="hw-add-row">
        <label class="hw-add-due"><span>Due</span>
          <input type="date" name="due" required value="${tomorrowKey()}" aria-label="Due date">
        </label>
        <button type="button" class="icon-btn hw-more" title="Add with notes or a PDF" aria-label="Add with notes or a PDF">⋯</button>
        <button type="submit" class="btn primary">＋ Add</button>
      </div>
    </form>
    <div class="hw-list"></div>`;

  const form = $('.hw-add', root);
  const titleIn = $('.hw-add-title', root);
  const dueIn = $('input[name=due]', root);
  const listEl = $('.hw-list', root);

  // ---------- quick add ----------
  form.addEventListener('submit', e => {
    e.preventDefault();
    const title = titleIn.value.trim();
    if (!title) { titleIn.focus(); return; }
    const due = isValidDay(dueIn.value) ? dueIn.value : tomorrowKey();
    try {
      const h = addHomework({ title, due });
      titleIn.value = '';               // keep the date: several items often share a due date
      toast(`Added · ${esc(dueLabel(h, { long: true }))}`, { icon: '📝' });
      scheduleDraw();
      titleIn.focus();
    } catch (err) { toast(esc(err.message), { icon: '⚠️' }); }
  });
  $('.hw-more', root).addEventListener('click', () => {
    editDialog(null, { title: titleIn.value.trim(), due: dueIn.value }, () => { titleIn.value = ''; scheduleDraw(); });
  });

  // ---------- list ----------
  function draw() {
    const refocus = focusKey();
    drawList();
    if (refocus) restoreFocus(refocus);
  }

  // Remember which control of which item had focus, so keyboard users keep their place after a redraw.
  function focusKey() {
    const a = document.activeElement;
    if (!a || !listEl.contains(a)) return null;
    const li = a.closest('.hw-item');
    const kind = a.matches('.hw-check input') ? 'check' : a.matches('.hw-menu > summary') ? 'menu' : a.matches('.hw-title') ? 'title' : a.matches('.hw-g-done > summary') ? 'done' : '';
    return kind ? { id: li?.dataset.id || '', kind } : null;
  }
  function restoreFocus({ id, kind }) {
    const sel = { check: '.hw-check input', menu: '.hw-menu > summary', title: '.hw-title' }[kind];
    const li = id && $$('.hw-item', listEl).find(x => x.dataset.id === id);
    const el = kind === 'done' ? $('.hw-g-done > summary', listEl) : li && sel ? $(sel, li) : null;
    el?.focus({ preventScroll: true });
  }

  function drawList() {
    sig = JSON.stringify(getState().homework || {});
    const today = dayKey();
    const all = listHomework();
    const groups = Object.fromEntries([...GROUPS.map(([k]) => [k, []]), ['done', []]]);
    for (const h of all) groups[status(h, today)].push(h);
    const open = all.length - groups.done.length;
    const early = groups.done.filter(isEarly).length;

    if (!all.length) {
      listEl.innerHTML = `
        <div class="card empty-state hw-empty">
          <div class="hw-empty-icon" aria-hidden="true">📝</div>
          <b>No homework yet</b>
          <p class="muted">When your teacher gives you homework, add it above with its due date.
            Hibi reminds you when it's due, and every finished assignment earns <b>+${HOMEWORK_XP} XP</b>.</p>
          <p class="muted small">Tip: <b>⋯ → Add to calendar</b> puts a reminder on your phone or PC for the evening before.</p>
        </div>`;
      return;
    }

    listEl.innerHTML = `
      <p class="hw-stats muted small">
        <span><b>${open}</b> open</span> · <span><b>${groups.done.length}</b> done</span>${early ? ` · <span>🌅 <b>${early}</b> early</span>` : ''}
      </p>
      ${open ? '' : `<p class="empty-note hw-allclear">🎉 All caught up! Nothing left to do.</p>`}
      ${GROUPS.filter(([k]) => groups[k].length).map(([k, label]) => `
        <section class="hw-group hw-g-${k}">
          <h2 class="section-title">${label} <small class="muted">${groups[k].length}</small></h2>
          <ul class="hw-items">${groups[k].map(itemHTML).join('')}</ul>
        </section>`).join('')}
      ${groups.done.length ? `
        <details class="hw-group hw-g-done" ${ui.doneOpen ? 'open' : ''}>
          <summary class="section-title">Done <small class="muted">${groups.done.length}</small></summary>
          <ul class="hw-items">${groups.done.slice(0, DONE_SHOWN).map(itemHTML).join('')}</ul>
          ${groups.done.length > DONE_SHOWN ? `<p class="muted small">Showing the ${DONE_SHOWN} most recently finished.</p>` : ''}
        </details>` : ''}`;
  }

  function pdfChip(h) {
    if (!h.pdfId || typeof h.pdfId !== 'string') return '';
    const cur = pdfs && [...pdfs.local, ...pdfs.repo].find(x => x.id === h.pdfId);
    const name = `<span class="hw-pdf-name">${esc(cur?.name || h.pdfName || 'Linked PDF')}</span>`;
    const here = !known || h.pdfId.startsWith('repo:') || known.has(h.pdfId);
    return here
      ? `<a class="hw-pdf" href="#/materials/${encodeURIComponent(h.pdfId)}" title="Open PDF"><span aria-hidden="true">📄</span> ${name}</a>`
      : `<span class="hw-pdf is-missing" title="This PDF was added on another device"><span aria-hidden="true">📄</span> ${name}</span>`;
  }

  function itemHTML(h) {
    const st = status(h);
    const notes = String(h.notes ?? '').replace(/\s+/g, ' ').trim();
    return `
      <li class="hw-item s-${st}" data-id="${esc(h.id)}">
        <label class="hw-check">
          <input type="checkbox" ${h.done ? 'checked' : ''} aria-label="${h.done ? 'Mark as not done' : 'Mark as done'}: ${esc(h.title)}">
          <span class="hw-box" aria-hidden="true"></span>
        </label>
        <div class="hw-body">
          <button type="button" class="hw-title" data-act="edit">${esc(h.title)}</button>
          <div class="hw-meta">
            <span class="hw-due s-${st}">${esc(dueLabel(h, { long: true }))}</span>
            ${pdfChip(h)}
          </div>
          ${notes ? `<p class="hw-notes">${esc(notes.slice(0, 160))}</p>` : ''}
        </div>
        <details class="hw-menu">
          <summary class="icon-btn" aria-label="More actions for ${esc(h.title)}" title="More">⋯</summary>
          <div class="hw-menu-pop">
            <button type="button" data-act="edit">✎ Edit</button>
            ${h.done ? '' : `<button type="button" data-act="cal">📅 Add to calendar</button>`}
            <button type="button" data-act="del" class="hw-danger">🗑️ Delete</button>
          </div>
        </details>
      </li>`;
  }

  // Coalesce redraws; holdUntil lets a just-ticked item show its check before it moves group.
  function scheduleDraw() {
    clearTimeout(drawTimer);
    drawTimer = setTimeout(() => { if (root.isConnected) draw(); }, Math.max(0, holdUntil - Date.now()));
  }

  function closeMenus(except = null) {
    $$('.hw-menu[open]', root).forEach(d => { if (d !== except) d.open = false; });
  }

  // ---------- events (delegated once on root) ----------
  root.addEventListener('change', e => {
    const box = e.target.closest('.hw-check input');
    if (!box) return;
    const li = box.closest('.hw-item');
    li.classList.toggle('is-checked', box.checked);
    li.classList.add('is-leaving');
    holdUntil = Date.now() + 550;
    completeWithFeedback(li.dataset.id, box.checked);
    scheduleDraw();
  });

  root.addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.hw-item')?.dataset.id;
    const h = id && getHomework(id);
    closeMenus();
    if (!h) return;
    if (btn.dataset.act === 'edit') editDialog(h, {}, scheduleDraw);
    if (btn.dataset.act === 'cal') track(addToCalendar(h));
    if (btn.dataset.act === 'del') {
      if (!(await confirmDialog(`Delete “${esc(h.title)}”? This cannot be undone.`, { ok: 'Delete', danger: true }))) return;
      removeHomework(h.id);
      toast('Homework deleted', { icon: '🗑️' });
      scheduleDraw();
    }
  });

  // <details> "toggle" doesn't bubble, so listen in the capture phase.
  root.addEventListener('toggle', e => {
    const d = e.target;
    if (d.classList?.contains('hw-g-done')) { ui.doneOpen = d.open; saveUI(ui); return; }
    if (!d.classList?.contains('hw-menu') || !d.open) return;
    closeMenus(d);
    // Open upwards when the pop wouldn't fit below the button: measure against the
    // bottom tab bar's top (phones; it's a side rail from 900px up) and the pop's real height.
    const r = d.getBoundingClientRect();
    const pop = d.querySelector('.hw-menu-pop');
    const tb = document.querySelector('.tabbar');
    const limit = tb && !window.matchMedia('(min-width: 900px)').matches ? tb.getBoundingClientRect().top : window.innerHeight;
    d.classList.toggle('up', limit - r.bottom < (pop ? pop.offsetHeight : 150) + 12);
  }, true);

  const onDocClick = e => { if (!e.target.closest('.hw-menu')) closeMenus(); };
  const onKey = e => {
    if (e.key !== 'Escape') return;
    const open = $('.hw-menu[open]', root);
    if (open) { open.open = false; open.querySelector('summary').focus(); }
  };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);

  // Redraw when homework changes elsewhere (sync, home widget) or the day rolls over.
  const unsub = subscribe(s => { if (JSON.stringify(s.homework || {}) !== sig) scheduleDraw(); });
  const onVis = () => { if (document.visibilityState === 'visible') scheduleDraw(); };
  document.addEventListener('visibilitychange', onVis);

  // Learn which linked PDFs exist on this device, then refresh the chips.
  loadPdfs().then(p => {
    pdfs = p;
    known = new Set(p.local.map(f => f.id));
    if (root.isConnected && listHomework().some(h => h.pdfId)) scheduleDraw();
  });

  draw();
  if (!listHomework().length && matchMedia('(pointer: fine)').matches) titleIn.focus({ preventScroll: true });

  return () => {
    clearTimeout(drawTimer);
    unsub();
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
    [...modals].forEach(m => { if (m.el.isConnected) m.close(); });
  };

  // ---------- add / edit dialog ----------
  // h = existing item (edit) or null (create, with optional preset {title, due}).
  function editDialog(h, preset = {}, onDone) {
    const isNew = !h;
    const v = h || { title: preset.title || '', due: isValidDay(preset.due) ? preset.due : tomorrowKey(), notes: '' };
    const m = track(modal(`
      <h2 class="modal-title">${isNew ? 'New homework' : 'Edit homework'}</h2>
      <form class="form hw-form" autocomplete="off">
        <label>Title<input name="title" maxlength="200" required value="${esc(v.title)}" placeholder="e.g. Workbook p. 12–13"></label>
        <label>Due date<input type="date" name="due" required value="${esc(v.due || tomorrowKey())}"></label>
        <label>Notes<textarea name="notes" rows="4" maxlength="4000" placeholder="What exactly to do, page numbers, questions for your teacher…">${esc(v.notes || '')}</textarea></label>
        <label>Linked PDF <small class="muted">(optional)</small>
          <select name="pdf" class="hw-pdf-select"><option value="">— None —</option>${v.pdfId ? `<option value="${esc(v.pdfId)}" selected>${esc(v.pdfName || 'Linked PDF')}</option>` : ''}</select>
        </label>
        <div class="modal-actions spread">
          ${isNew ? '<span></span>' : '<button type="button" class="btn danger ghost hw-del">Delete</button>'}
          <span>
            <button type="button" class="btn ghost" data-close>Cancel</button>
            <button type="submit" class="btn primary">${isNew ? 'Add' : 'Save'}</button>
          </span>
        </div>
      </form>`));
    const f = $('form', m.el);
    const sel = $('.hw-pdf-select', m.el);
    m.el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); m.close(); } });

    // Fill the PDF picker (device PDFs + synced ones). Keep a link to a PDF from another device.
    const fillPdfs = p => {
      const chosen = sel.value; // the current link, or whatever the user picked meanwhile
      const opt = x => `<option value="${esc(x.id)}" ${x.id === chosen ? 'selected' : ''}>${esc(x.name)}</option>`;
      const has = v.pdfId && [...p.local, ...p.repo].some(x => x.id === v.pdfId);
      sel.innerHTML = `<option value="">— None —</option>
        ${v.pdfId && !has ? `<option value="${esc(v.pdfId)}" ${chosen === v.pdfId ? 'selected' : ''}>${esc(v.pdfName || 'Linked PDF')} (other device)</option>` : ''}
        ${p.local.length ? `<optgroup label="On this device">${p.local.map(opt).join('')}</optgroup>` : ''}
        ${p.repo.length ? `<optgroup label="Synced from GitHub">${p.repo.map(opt).join('')}</optgroup>` : ''}`;
      if (!p.local.length && !p.repo.length && !v.pdfId) sel.insertAdjacentHTML('beforeend', '<option value="" disabled>No PDFs yet — add them under 📄 PDFs</option>');
    };
    if (pdfs) fillPdfs(pdfs);
    else loadPdfs().then(p => { pdfs = p; if (sel.isConnected) fillPdfs(p); });

    f.addEventListener('submit', e => {
      e.preventDefault();
      const data = new FormData(f);
      const pdfId = String(data.get('pdf') || '');
      const pdfName = pdfId ? (sel.selectedOptions[0]?.textContent || '').replace(/ \(other device\)$/, '') : '';
      const fields = { title: data.get('title'), due: data.get('due'), notes: data.get('notes'), pdfId, pdfName };
      if (!isValidDay(fields.due)) { toast('Please pick a due date.', { icon: '⚠️' }); return; }
      try {
        const saved = isNew ? addHomework(fields) : updateHomework(h.id, fields);
        m.close();
        if (saved) toast(isNew ? 'Homework added' : 'Saved', { icon: '📝' });
        else toast('This homework was deleted (maybe on another device).', { icon: '⚠️' });
        onDone?.();
      } catch (err) { toast(esc(err.message), { icon: '⚠️' }); }
    });

    $('.hw-del', m.el)?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Delete “${esc(h.title)}”? This cannot be undone.`, { ok: 'Delete', danger: true }))) return;
      removeHomework(h.id);
      m.close();
      toast('Homework deleted', { icon: '🗑️' });
      onDone?.();
    });

    setTimeout(() => $(isNew && v.title ? 'textarea[name=notes]' : 'input[name=title]', f)?.focus(), 50);
  }
}

// Study hub card line (none for homework).
export function summary() { return ''; }
