// Materials tab: PDFs from your teacher. Stored on-device (IndexedDB) or synced via the repo's materials/ folder.
// The viewer can also turn what you select or snip on a page into flashcards (deck per PDF, see cards.js).
import { getState, save, dayKey, subscribe } from '../store.js';
import { addXP, checkAchievements, activity, registerAchievements } from '../gamify.js';
import * as db from '../db.js';
import * as cards from '../cards.js';
import { $, $$, esc, fmtBytes, toast, modal, confirmDialog, buzz } from '../ui.js';

const PDFJS_VERSION = '3.11.174';
const PDFJS_BASE = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}`;
const STUDY_XP = 10;

// ---------- repo-synced materials (materials/index.json) ----------
async function loadRepoMaterials() {
  try {
    const res = await fetch('materials/index.json', { cache: 'no-cache' });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.materials || []).filter(m => m.file).map(m => {
      const id = 'repo:' + m.file;
      const local = getState().repoMaterials?.[id] || {};
      return {
        id, repo: true, file: m.file,
        name: m.title || m.file.replace(/\.pdf$/i, ''),
        lesson: m.lesson || '',
        added: m.added ? Date.parse(m.added) : 0,
        notes: local.notes || '', done: !!local.done, studied: local.studied || [],
        lastOpened: local.lastOpened || 0, lastPage: local.lastPage || 1,
      };
    });
  } catch { return []; }
}

async function patchItem(item, patch) {
  if (item.repo) {
    const s = getState();
    s.repoMaterials ||= {};
    // Per-field edit times so sync can merge notes/done/lastPage field by field (an open on
    // another device must not decide which notes win).
    const old = s.repoMaterials[item.id] || {}, now = Date.now();
    const at = { ...(old.at && typeof old.at === 'object' ? old.at : {}) };
    for (const k of Object.keys(patch)) at[k] = now;
    s.repoMaterials[item.id] = { ...old, ...patch, at, updatedAt: now };
    save();
  } else {
    await db.updateMeta(item.id, patch);
  }
  Object.assign(item, patch);
}

async function getItem(id) {
  if (id.startsWith('repo:')) return (await loadRepoMaterials()).find(m => m.id === id) || null;
  return db.getMeta(id);
}

async function getPdfData(item) {
  if (item.repo) {
    const res = await fetch('materials/' + item.file.split('/').map(encodeURIComponent).join('/'));
    if (!res.ok) throw new Error('Could not download this file.');
    return res.blob();
  }
  return db.getBlob(item.id);
}

// ---------- router ----------
export function render(root, params) {
  const id = params[0] ? decodeURIComponent(params.join('/')) : null;
  if (id) return renderViewer(root, id);
  return renderList(root);
}

// ---------- list ----------
function renderList(root) {
  let filter = '';
  root.innerHTML = `
    <div class="seg mat-switch">
      <a class="seg-btn on" href="#/materials">📄 PDFs</a>
      <a class="seg-btn" href="#/homework">📝 Homework</a>
    </div>
    <div class="mat-head">
      <label class="btn primary add-pdf">
        <input type="file" accept="application/pdf,.pdf" multiple hidden>
        ＋ Add PDF
      </label>
      <input class="search" type="search" placeholder="Search materials…" aria-label="Search materials">
    </div>
    <div class="dropzone" hidden>Drop PDFs here</div>
    <details class="info-box">
      <summary>📱💻 How do PDFs get to all my devices?</summary>
      <p>PDFs you add with <b>＋ Add PDF</b> are saved <b>on this device only</b> (they work offline, but your phone won't see the ones you added on your PC).</p>
      <p>To have a PDF everywhere, put it in the <code>materials/</code> folder of your GitHub repo and list it in <code>materials/index.json</code>. It will appear below under “Synced” on every device. ⚠️ If your repo is public, those files are public too — ask your teacher if that's OK.</p>
    </details>
    <div class="mat-list"><p class="muted">Loading…</p></div>`;

  const input = $('input[type=file]', root);
  input.addEventListener('change', () => { addFiles([...input.files]); input.value = ''; });
  $('.search', root).addEventListener('input', e => { filter = e.target.value.toLowerCase(); draw(); });

  // drag & drop (desktop)
  const dz = $('.dropzone', root);
  const onDrag = e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); dz.hidden = false; } };
  const onLeave = e => { if (e.target === dz || !e.relatedTarget) dz.hidden = true; };
  const onDrop = e => { e.preventDefault(); dz.hidden = true; addFiles([...e.dataTransfer.files]); };
  document.addEventListener('dragover', onDrag);
  document.addEventListener('dragleave', onLeave);
  document.addEventListener('drop', onDrop);

  async function addFiles(files) {
    const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdfs.length) return toast('Only PDF files can be added.', { icon: '⚠️' });
    for (const f of pdfs) {
      try { await db.addFile(f); getState().stats.pdfsAdded++; }
      catch (e) { toast(`Could not save ${esc(f.name)}: ${esc(e.message)}`, { icon: '⚠️' }); }
    }
    save();
    db.requestPersistence();
    toast(`Added ${pdfs.length} PDF${pdfs.length > 1 ? 's' : ''}`, { icon: '📄' });
    checkAchievements();
    draw();
  }

  async function draw() {
    const [local, repo] = await Promise.all([db.listFiles().catch(() => []), loadRepoMaterials()]);
    const match = m => !filter || m.name.toLowerCase().includes(filter) || (m.lesson || '').toLowerCase().includes(filter) || (m.notes || '').toLowerCase().includes(filter);
    const list = $('.mat-list', root);
    if (!list) return;
    const section = (title, items, empty) => `
      <h2 class="section-title">${title} <small class="muted">${items.length}</small></h2>
      ${items.length ? `<div class="mat-items">${items.filter(match).map(itemHTML).join('') || '<p class="muted">No matches.</p>'}</div>` : `<p class="muted empty-note">${empty}</p>`}`;
    list.innerHTML =
      section('On this device', local, 'No PDFs yet. Tap <b>＋ Add PDF</b> to add worksheets or notes from your teacher.') +
      (repo.length ? section('Synced from GitHub', repo, '') : '');
  }

  function itemHTML(m) {
    const studiedToday = (m.studied || []).includes(dayKey());
    return `
      <div class="mat-item ${m.done ? 'is-done' : ''}" data-id="${esc(m.id)}">
        <a class="mat-open" href="#/materials/${encodeURIComponent(m.id)}">
          <span class="pdf-icon">PDF</span>
          <span class="mat-info">
            <b>${esc(m.name)}</b>
            <small class="muted">
              ${m.lesson ? `<span class="tag">${esc(m.lesson)}</span>` : ''}
              ${m.size ? fmtBytes(m.size) + ' · ' : ''}${(m.studied || []).length ? `studied ${(m.studied || []).length}×` : 'not studied yet'}
              ${studiedToday ? ' · ✓ today' : ''}
            </small>
            ${m.notes ? `<small class="mat-notes">${esc(m.notes.slice(0, 120))}</small>` : ''}
          </span>
        </a>
        <button class="icon-btn mat-edit" title="Edit details" aria-label="Edit details">✎</button>
      </div>`;
  }

  root.addEventListener('click', async e => {
    const edit = e.target.closest('.mat-edit');
    if (!edit) return;
    const id = edit.closest('.mat-item').dataset.id;
    const item = await getItem(id);
    if (item) editDialog(item, draw);
  });

  draw();
  return () => {
    document.removeEventListener('dragover', onDrag);
    document.removeEventListener('dragleave', onLeave);
    document.removeEventListener('drop', onDrop);
  };
}

function editDialog(item, onChange) {
  const m = modal(`
    <h2 class="modal-title">Edit details</h2>
    <form class="form">
      ${item.repo ? `<p class="muted small">Synced file — title and lesson come from <code>materials/index.json</code>.</p>` : `
      <label>Name<input name="name" value="${esc(item.name)}" required></label>
      <label>Lesson / tag<input name="lesson" value="${esc(item.lesson || '')}" placeholder="e.g. Lesson 3, Homework, Vocab"></label>`}
      <label>Notes<textarea name="notes" rows="4" placeholder="Your notes about this material…">${esc(item.notes || '')}</textarea></label>
      <label class="toggle"><input type="checkbox" name="done" ${item.done ? 'checked' : ''}><span>Finished with this one</span></label>
      <div class="modal-actions spread">
        ${item.repo ? '<span></span>' : `<button type="button" class="btn danger ghost del">Delete</button>`}
        <span>
          <button type="button" class="btn ghost" data-close>Cancel</button>
          <button type="submit" class="btn primary">Save</button>
        </span>
      </div>
    </form>`);
  const form = m.el.querySelector('form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(form);
    const patch = { notes: f.get('notes'), done: f.get('done') === 'on' };
    if (!item.repo) { patch.name = f.get('name').trim() || item.name; patch.lesson = f.get('lesson').trim(); }
    await patchItem(item, patch);
    m.close();
    onChange?.();
  });
  m.el.querySelector('.del')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Delete “${esc(item.name)}” from this device? This cannot be undone.`, { ok: 'Delete', danger: true }))) return;
    await db.deleteFile(item.id);
    m.close();
    toast('Deleted', { icon: '🗑️' });
    onChange?.();
  });
}

// ---------- viewer ----------
let pdfjsPromise;
function loadPdfJs() {
  pdfjsPromise ||= new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib);
    const sc = document.createElement('script');
    sc.src = `${PDFJS_BASE}/pdf.min.js`;
    sc.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.js`;
      resolve(window.pdfjsLib);
    };
    sc.onerror = () => { pdfjsPromise = null; reject(new Error('Could not load the PDF viewer. Are you offline? Open it once while online so it gets cached.')); };
    document.head.appendChild(sc);
  });
  return pdfjsPromise;
}

// ---------- PDF → flashcards: pure helpers (exported for tests) ----------
const SNIP_MAX_W = 1200, SNIP_MAX_H = 1800;
const JP_CHAR = /[\u3005-\u3007\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/;
const JP_PUNCT = /[\u3000-\u303f]/g;
const KANJI = /[\u3005\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const ONLY_KANA = /^[ぁ-ゖゝゞァ-ヺー-ヾ・]+$/;

// One Japanese character, maybe with punctuation stuck to it ("す。").
const isLoneJp = tok => {
  const core = tok.replace(JP_PUNCT, '');
  return core === '' || ([...core].length === 1 && JP_CHAR.test(core));
};

// Tidy text copied out of a PDF: NFKC fixes half-width kana and stray Kangxi radicals (⼈ → 人),
// whitespace collapses, and letter-spaced Japanese ("た べ る") is joined back up. Real gaps
// between words ("食べる たべる") are kept.
export function cleanSelection(s) {
  let t = String(s ?? '');
  try { t = t.normalize('NFKC'); } catch { /* old engines */ }
  t = t.replace(/\s+/g, ' ').trim();
  const out = [];
  let run = [];
  const flush = () => { if (run.length >= 3) out.push(run.join('')); else out.push(...run); run = []; };
  for (const tok of t.split(' ')) {
    if (tok && isLoneJp(tok)) run.push(tok); else { flush(); out.push(tok); }
  }
  flush();
  return out.join(' ').slice(0, 300);
}

// Best-effort split of a selected line into card fields. Only splits when the shape is clear,
// e.g. "食べる（たべる） to eat", "食べる たべる to eat", "学校 - school"; otherwise all goes to the front.
export function splitCardText(text) {
  const t = cleanSelection(text);
  const whole = { front: t, reading: '', back: '' };
  if (!t || !JP_CHAR.test(t)) return whole;
  const stripNum = s => s.replace(/^\(?\d{1,3}[.):]\s*(?=[^\d\s])/, ''); // "1. 食べる", "(2) 飲む" (not "10:30")
  const stripSep = s => s.replace(/[\s\-–—:=：、,;]+$/, '').replace(/^[\s\-–—:=：、,;]+/, '');
  const latinOnly = s => /[A-Za-z]/.test(s) && !JP_CHAR.test(s);
  const body = stripNum(t);

  // 1) word (reading) meaning   — or —   word (meaning)
  let m = body.match(/^([^()]+?)\s*\(\s*([^()]+?)\s*\)\s*(.*)$/);
  if (m) {
    const front = stripSep(m[1]), reading = m[2].replace(/\s/g, ''), back = stripSep(m[3]);
    if (JP_CHAR.test(front) && !/[A-Za-z]/.test(front)) {
      if (ONLY_KANA.test(reading) && (!back || latinOnly(back))) return { front, reading: reading === front ? '' : reading, back };
      if (!back && latinOnly(m[2])) return { front, reading: '', back: m[2].trim() };
    }
  }
  // 2) Japanese part first, then an English part
  const i = body.search(/[A-Za-z]/);
  if (i <= 0) return whole;
  const jp = stripSep(body.slice(0, i)), back = stripSep(body.slice(i));
  if (!jp || !JP_CHAR.test(jp) || !latinOnly(back) || /\($/.test(jp)) return whole;
  const parts = jp.split(' ');
  if (parts.length === 2 && KANJI.test(parts[0]) && ONLY_KANA.test(parts[1])) return { front: parts[0], reading: parts[1], back };
  if (parts.length > 2) return whole; // unclear shape (e.g. a list of words) – leave it to the learner
  return { front: jp, reading: '', back };
}

// How big to render a snipped region. frac = {x, y, w, h} as fractions of the page,
// baseW/H = page size at scale 1 (PDF points), cssW = on-screen width of the region in CSS px.
export function snipPlan(frac, baseW, baseH, cssW, maxW = SNIP_MAX_W, maxH = SNIP_MAX_H) {
  const rw = Math.max(1e-3, frac.w * baseW), rh = Math.max(1e-3, frac.h * baseH);
  let scale = Math.max(2, (2 * cssW) / rw);     // ≥ 2× what you saw, ≥ 144 dpi
  scale = Math.min(scale, maxW / rw, maxH / rh, 8);
  return {
    scale,
    outW: Math.max(1, Math.round(rw * scale)),
    outH: Math.max(1, Math.round(rh * scale)),
    offsetX: -frac.x * baseW * scale,
    offsetY: -frac.y * baseH * scale,
  };
}

// Number of cards in decks made from PDFs (optionally only picture cards). Reads state only.
export function pdfCardCount(s, picturesOnly = false) {
  const decks = s.decks || {};
  return Object.values(s.cards || {}).filter(c => decks[c.deck]?.source === 'pdf' && (!picturesOnly || c.imageId)).length;
}

registerAchievements([
  { id: 'pdf-cards-10', icon: '🃏', name: 'Card crafter', desc: 'Make 10 flashcards from your PDFs', test: s => pdfCardCount(s) >= 10 },
  { id: 'pdf-snip-1', icon: '✂️', name: 'Snipper', desc: 'Make your first card from a snip of a PDF', test: s => pdfCardCount(s, true) >= 1 },
]);

const canvasToBlob = (canvas, type, q) => new Promise(res => canvas.toBlob(res, type, q));

function renderViewer(root, id) {
  let disposed = false;
  let pdf = null, blobUrl = null, zoom = 1, observer = null, pageObserver = null, resizeObs = null;
  let saveTimer = null, resizeTimer = null, lastPagesWidth = 0;
  let item = null;
  const rendered = new Map(); // pageNum -> { el, width, baseW, task, textTask }

  // card-making state
  let snipOn = false, drag = null, snipBusy = false, dialog = null, selSnapshot = '', lastDeckHtml = '';

  root.classList.add('viewer-mode');
  root.innerHTML = `
    <div class="viewer">
      <div class="viewer-bar pdfc-bar">
        <a class="icon-btn" href="#/materials" aria-label="Back">←</a>
        <div class="viewer-title"><b class="v-name">Loading…</b><small class="muted v-page"></small></div>
        <div class="pdfc-tools" role="group" aria-label="Page tools">
          <button class="icon-btn v-zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
          <button class="icon-btn v-zoom-in" aria-label="Zoom in" title="Zoom in">＋</button>
          <span class="pdfc-sep" aria-hidden="true"></span>
          <button class="icon-btn pdfc-make" aria-label="Make a flashcard" title="Make a flashcard (select text on the page first to fill it in)" disabled>🃏</button>
          <button class="icon-btn pdfc-snip" aria-pressed="false" aria-label="Snip: draw a box on the page to make a picture card" title="Snip: draw a box on the page to make a picture card" disabled>✂️</button>
          <span class="pdfc-deck"></span>
        </div>
        <button class="icon-btn v-notes" aria-label="Notes" title="Notes">✎</button>
        <button class="icon-btn v-ext" aria-label="Open in browser viewer" title="Open in browser's own viewer">↗</button>
        <div class="pdfc-hint" role="status" hidden>
          <span>✂️ Drag a box around a word or picture.</span>
          <button type="button" class="btn small ghost pdfc-hint-done">Done</button>
        </div>
      </div>
      <div class="viewer-study"></div>
      <div class="viewer-pages"><p class="muted center pdfc-loading">Loading PDF…</p></div>
    </div>`;

  const pagesEl = $('.viewer-pages', root);
  const makeBtn = $('.pdfc-make', root);
  const snipBtn = $('.pdfc-snip', root);
  const hintEl = $('.pdfc-hint', root);

  (async () => {
    try {
      item = await getItem(id);
      if (disposed) return;
      if (!item) throw new Error('This file was not found on this device.');
      $('.v-name', root).textContent = item.name;
      await patchItem(item, { lastOpened: Date.now() });
      drawStudy();
      drawDeck();
      makeBtn.disabled = false;
      const [lib, data] = await Promise.all([loadPdfJs(), getPdfData(item)]);
      if (disposed) return;
      if (!data) throw new Error('This file could not be read on this device.');
      blobUrl = URL.createObjectURL(data);
      // isEvalSupported:false — pdf.js < 4.2.67 compiles font glyphs with `new Function` (CVE-2024-4367).
      pdf = await lib.getDocument({ data: await data.arrayBuffer(), isEvalSupported: false }).promise;
      if (disposed) { pdf.destroy?.(); return; }
      await layoutPages();
      if (disposed) return;
      snipBtn.disabled = false;
      const start = Math.min(item.lastPage || 1, pdf.numPages);
      if (start > 1) pagesEl.querySelector(`[data-page="${start}"]`)?.scrollIntoView();
    } catch (e) {
      if (disposed) return;
      snipBtn.disabled = true;
      pagesEl.innerHTML = `<div class="empty-state"><p>⚠️ ${esc(e.message || e)}</p><a class="btn" href="#/materials">Back</a></div>`;
    }
  })();

  function drawStudy() {
    const el = $('.viewer-study', root);
    const done = (item.studied || []).includes(dayKey());
    el.innerHTML = done
      ? `<span class="study-done">✓ Studied today · ${(item.studied || []).length}× total</span>`
      : `<button class="btn success small v-study">✓ I studied this today <b>+${STUDY_XP} XP</b></button>`;
    $('.v-study', el)?.addEventListener('click', async ev => {
      const btn = ev.currentTarget;
      // Guard against a double tap while the IndexedDB write is pending.
      if (btn.disabled || (item.studied || []).includes(dayKey())) return;
      btn.disabled = true;
      const studied = [...(item.studied || []), dayKey()];
      item.studied = studied;
      try { await patchItem(item, { studied }); }
      catch (e) { btn.disabled = false; item.studied = studied.slice(0, -1); throw e; }
      getState().stats.pdfStudySessions++;
      save();
      addXP(STUDY_XP, 'study');
      activity('pdf-study');
      checkAchievements();
      toast(`+${STUDY_XP} XP for studying your materials`, { icon: '📚' });
      drawStudy();
    });
  }

  // "N cards" chip + Study link for this PDF's deck (the deck is only created with the first card).
  function existingDeck() {
    if (!item) return null;
    // Same lookup as cards.deckForPdf (read-only), without counting every deck's cards on each save.
    const d = Object.values(getState().decks || {}).find(x => x.source === 'pdf' && x.pdfId === item.id);
    return d ? cards.getDeck(d.id) : null;
  }
  function drawDeck() {
    const el = $('.pdfc-deck', root);
    if (!el || !item) return;
    const deck = existingDeck();
    const n = deck?.count || 0;
    const did = deck ? encodeURIComponent(deck.id) : '';
    const html = n
      ? `<a class="pill pdfc-chip" href="#/vocab/deck/${did}" title="Open the deck “${esc(deck.name)}”">${n} card${n === 1 ? '' : 's'}</a>
         <a class="pill pdfc-chip pdfc-study" href="#/vocab/study/${did}" title="Study the cards from this PDF">Study</a>`
      : `<span class="pill pdfc-chip is-empty" title="Select text or snip a picture, then tap 🃏 to make your first card">0 cards</span>`;
    if (html !== lastDeckHtml) { el.innerHTML = html; lastDeckHtml = html; } // don't steal focus on unrelated saves
  }

  // ---------- pages ----------
  async function layoutPages() {
    const first = await pdf.getPage(1);
    if (disposed) return;
    const vp = first.getViewport({ scale: 1 });
    pagesEl.innerHTML = '';
    pagesEl.style.setProperty('--zoom', zoom);
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = document.createElement('div');
      p.className = 'pdf-page';
      p.dataset.page = i;
      p.style.aspectRatio = `${vp.width} / ${vp.height}`;
      p.innerHTML = `<span class="page-num" aria-hidden="true">${i}</span>`;
      pagesEl.appendChild(p);
    }
    observer = new IntersectionObserver(entries => {
      for (const en of entries) {
        const n = +en.target.dataset.page;
        if (en.isIntersecting) renderPage(n, en.target); else releasePage(n, en.target);
      }
    }, { root: null, rootMargin: '1200px 0px' });
    pageObserver = new IntersectionObserver(entries => {
      const vis = entries.filter(e => e.isIntersecting).map(e => +e.target.dataset.page);
      if (!vis.length) return;
      const n = Math.min(...vis);
      $('.v-page', root).textContent = `Page ${n} of ${pdf.numPages}`;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => patchItem(item, { lastPage: n }), 800);
    }, { threshold: 0.5 });
    $$('.pdf-page', pagesEl).forEach(p => { observer.observe(p); pageObserver.observe(p); });
    $('.v-page', root).textContent = `Page 1 of ${pdf.numPages}`;

    // Window/rotation resize: keep text layers aligned now, re-render sharp canvases shortly after.
    lastPagesWidth = pagesEl.clientWidth;
    resizeObs = new ResizeObserver(() => {
      const w = pagesEl.clientWidth;
      if (Math.abs(w - lastPagesWidth) < 1) return;
      lastPagesWidth = w;
      syncTextScale();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(refreshPages, 250);
    });
    resizeObs.observe(pagesEl);
  }

  const alive = entry => !disposed && rendered.get(entry.n) === entry;

  function cancelEntry(r) {
    try { r.task?.cancel?.(); } catch { /* ignore */ }
    try { r.textTask?.cancel?.(); } catch { /* ignore */ }
  }

  async function renderPage(n, el) {
    const width = el.clientWidth;
    if (!width || disposed) return;
    const prev = rendered.get(n);
    if (prev && Math.abs(prev.width - width) < 2) return;
    if (prev) cancelEntry(prev);
    const entry = { n, el, width, baseW: 0, task: null, textTask: null };
    rendered.set(n, entry);
    try {
      const page = await pdf.getPage(n);
      if (!alive(entry)) return;
      const vp1 = page.getViewport({ scale: 1 });
      entry.baseW = vp1.width;
      el.style.aspectRatio = `${vp1.width} / ${vp1.height}`; // pages can differ in size
      const cssScale = width / vp1.width;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: cssScale * dpr });
      // Draw into a fresh canvas and swap it in when done: no blank flash, no canvas reuse races.
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      entry.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
      await entry.task.promise;
      if (!alive(entry)) { canvas.width = canvas.height = 0; return; }
      const old = el.querySelector('canvas');
      if (old) { old.replaceWith(canvas); old.width = old.height = 0; } else el.insertBefore(canvas, el.querySelector('.textLayer'));
      await renderTextLayer(page, entry, cssScale);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException' && !/cancel/i.test(e?.message || '')) console.warn('page render failed', n, e);
    }
  }

  // Selectable text over the canvas (PDF.js 3.11 text layer). Positions are in % and sizes use
  // --scale-factor, so the layer follows the page when it is resized or zoomed.
  async function renderTextLayer(page, entry, scale) {
    const lib = window.pdfjsLib;
    if (!lib?.renderTextLayer) return;
    const textContent = await page.getTextContent();
    if (!alive(entry) || !textContent?.items?.length) { entry.el.querySelector('.textLayer')?.remove(); return; }
    const layer = document.createElement('div');
    layer.className = 'textLayer';
    layer.style.setProperty('--scale-factor', scale);
    entry.textTask = lib.renderTextLayer({ textContentSource: textContent, container: layer, viewport: page.getViewport({ scale }), textDivs: [] });
    await entry.textTask.promise;
    if (!alive(entry)) return;
    const end = document.createElement('div');
    end.className = 'endOfContent';
    layer.appendChild(end);
    entry.el.querySelector('.textLayer')?.remove();
    entry.el.appendChild(layer);
    layer.style.setProperty('--scale-factor', entry.el.clientWidth / entry.baseW || scale);
  }

  function syncTextScale() {
    rendered.forEach(r => {
      const layer = r.el.querySelector('.textLayer');
      if (layer && r.baseW) layer.style.setProperty('--scale-factor', r.el.clientWidth / r.baseW);
    });
  }

  function releasePage(n, el) {
    const r = rendered.get(n);
    if (!r) return;
    cancelEntry(r);
    const c = el.querySelector('canvas');
    if (c) { c.width = c.height = 0; c.remove(); } // free canvas memory right away (iOS limits)
    el.querySelector('.textLayer')?.remove();
    rendered.delete(n);
  }

  // Re-check every page: visible ones re-render if their width changed.
  function refreshPages() {
    if (!observer || disposed) return;
    $$('.pdf-page', pagesEl).forEach(p => { observer.unobserve(p); observer.observe(p); });
  }

  function setZoom(z) {
    zoom = Math.max(0.6, Math.min(3, z));
    pagesEl.style.setProperty('--zoom', zoom);
    syncTextScale();
    refreshPages();
  }

  // ---------- make a card from selected text ----------
  function selectedPdfText() {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
    // A drag that starts (or ends) on a page counts, even if it overshoots past the page.
    return pagesEl.contains(sel.anchorNode) || pagesEl.contains(sel.focusNode) ? sel.toString() : '';
  }
  // Snapshot before the tap can clear the selection (phones clear it on touch).
  let selSnapshotAt = 0;
  makeBtn.addEventListener('pointerdown', () => { selSnapshot = selectedPdfText(); selSnapshotAt = Date.now(); });
  makeBtn.addEventListener('mousedown', e => e.preventDefault()); // desktop: keep the selection
  makeBtn.addEventListener('click', () => {
    if (!item) return;
    const text = selectedPdfText() || (Date.now() - selSnapshotAt < 3000 ? selSnapshot : '');
    selSnapshot = '';
    if (snipOn) setSnip(false);
    openCardDialog({ ...splitCardText(text), fromText: !!cleanSelection(text) });
  });

  // ---------- snip mode ----------
  function setSnip(on) {
    snipOn = !!on && !!pdf;
    cancelDrag();
    pagesEl.classList.toggle('pdfc-snipping', snipOn);
    snipBtn.setAttribute('aria-pressed', String(snipOn));
    hintEl.hidden = !snipOn;
    if (snipOn) window.getSelection?.()?.removeAllRanges();
  }
  snipBtn.addEventListener('click', () => setSnip(!snipOn));
  $('.pdfc-hint-done', root).addEventListener('click', () => setSnip(false));

  function cancelDrag() {
    if (!drag) return;
    try { drag.page.releasePointerCapture?.(drag.id); } catch { /* ignore */ }
    drag.box.remove();
    drag = null;
  }

  function dragRect() {
    const r = drag.page.getBoundingClientRect();
    const cx = v => Math.max(0, Math.min(r.width, v)), cy = v => Math.max(0, Math.min(r.height, v));
    const x1 = cx(drag.cx - r.left), y1 = cy(drag.cy - r.top);
    const x0 = cx(drag.x0 * r.width), y0 = cy(drag.y0 * r.height);
    return { left: Math.min(x0, x1), top: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0), pw: r.width, ph: r.height };
  }

  function drawBox() {
    const b = dragRect();
    Object.assign(drag.box.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
  }

  pagesEl.addEventListener('pointerdown', e => {
    if (!snipOn || drag || snipBusy || dialog || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const page = e.target.closest('.pdf-page');
    if (!page) return;
    e.preventDefault();
    const r = page.getBoundingClientRect();
    const box = document.createElement('div');
    box.className = 'pdfc-snipbox';
    page.appendChild(box);
    // start point stored as a fraction of the page so scrolling/zooming mid-drag can't skew it
    drag = { page, id: e.pointerId, box, x0: (e.clientX - r.left) / r.width, y0: (e.clientY - r.top) / r.height, cx: e.clientX, cy: e.clientY };
    try { page.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    drawBox();
  });
  pagesEl.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    drag.cx = e.clientX; drag.cy = e.clientY;
    drawBox();
  });
  pagesEl.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.cx = e.clientX; drag.cy = e.clientY;
    finishSnip();
  });
  pagesEl.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) cancelDrag(); });
  // Long-press on Android / right-click would pop a context menu mid-snip.
  pagesEl.addEventListener('contextmenu', e => { if (snipOn) e.preventDefault(); });

  async function finishSnip() {
    const b = dragRect();
    const page = drag.page, box = drag.box;
    try { page.releasePointerCapture?.(drag.id); } catch { /* ignore */ }
    drag = null;
    if (b.width < 12 || b.height < 12) {
      box.remove();
      toast('Drag to draw a box around what you want on the card.', { icon: '✂️', timeout: 2200 });
      return;
    }
    const n = +page.dataset.page;
    const frac = { x: b.left / b.pw, y: b.top / b.ph, w: b.width / b.pw, h: b.height / b.ph };
    snipBusy = true;
    box.classList.add('is-busy');
    try {
      const blob = await snipBlob(n, frac, b.width, page);
      if (disposed) return;
      if (!blob) throw new Error('empty');
      openCardDialog({ blob, page: n });
    } catch (e) {
      if (!disposed) toast('Could not cut out that part of the page. Please try again.', { icon: '⚠️' });
    } finally {
      snipBusy = false;
      box.remove();
    }
  }

  // Re-render just the selected region at high resolution; fall back to cropping the screen canvas.
  async function snipBlob(n, frac, cssW, pageEl) {
    let canvas;
    try {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const plan = snipPlan(frac, base.width, base.height, cssW);
      canvas = document.createElement('canvas');
      canvas.width = plan.outW; canvas.height = plan.outH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, plan.outW, plan.outH);
      const vp = page.getViewport({ scale: plan.scale, offsetX: plan.offsetX, offsetY: plan.offsetY });
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    } catch (e) {
      if (disposed) throw e;
      const src = pageEl.querySelector('canvas');
      if (!src || !src.width) throw e;
      const sx = frac.x * src.width, sy = frac.y * src.height, sw = Math.max(1, frac.w * src.width), sh = Math.max(1, frac.h * src.height);
      const k = Math.min(1, SNIP_MAX_W / sw, SNIP_MAX_H / sh);
      canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sw * k)); canvas.height = Math.max(1, Math.round(sh * k));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    }
    // PNG keeps text crisp; big photo-like snips are re-encoded as JPEG to save space.
    let blob = await canvasToBlob(canvas, 'image/png');
    if (!blob || blob.size > 700 * 1024) blob = (await canvasToBlob(canvas, 'image/jpeg', 0.86)) || blob;
    canvas.width = canvas.height = 0;
    return blob;
  }

  // ---------- card dialog ----------
  function openCardDialog({ front = '', reading = '', back = '', blob = null, page = null, fromText = false } = {}) {
    if (dialog) return;
    const deck = existingDeck();
    const deckName = deck?.name || item.name;
    const previewUrl = blob ? URL.createObjectURL(blob) : null;
    const opener = document.activeElement;
    let dirty = false, busy = false;
    const m = modal(`
      <h2 class="modal-title">🃏 New flashcard</h2>
      <p class="muted small pdfc-deckline">Saved to the deck <b>${esc(deckName)}</b></p>
      <form class="form pdfc-form" novalidate>
        ${previewUrl ? `<figure class="pdfc-preview"><img src="${previewUrl}" alt="Picture snipped from page ${page}"><figcaption class="muted small">From page ${page} · shown on the front</figcaption></figure>` : ''}
        ${!previewUrl && !fromText ? `<p class="muted small pdfc-tip">Tip: select text on the page before tapping 🃏 to fill this in, or use ✂️ to snip a picture.</p>` : ''}
        <label><span>Front <span class="muted pdfc-opt">${previewUrl ? 'word or phrase · optional' : 'word or phrase'}</span></span>
          <input name="front" lang="ja" value="${esc(front)}" maxlength="300" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. 食べる"></label>
        <label><span>Reading <span class="muted pdfc-opt">kana · optional</span></span>
          <input name="reading" lang="ja" value="${esc(reading)}" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. たべる"></label>
        <label><span>Meaning</span>
          <input name="back" value="${esc(back)}" maxlength="300" autocomplete="off" placeholder="e.g. to eat"></label>
        <label><span>Notes <span class="muted pdfc-opt">optional</span></span>
          <textarea name="notes" rows="2" maxlength="1000" placeholder="Example sentence, lesson, page…"></textarea></label>
        <p class="pdfc-error" role="alert" hidden></p>
        <div class="modal-actions pdfc-actions">
          <button type="button" class="btn ghost" data-close>Cancel</button>
          ${blob ? `<button type="button" class="btn secondary pdfc-next" title="Save and snip another one">Save &amp; next</button>` : ''}
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>`, { onClose: () => {
        dialog = null;
        if (previewUrl) setTimeout(() => URL.revokeObjectURL(previewUrl), 400);
        // Keyboard users land back on the button they came from.
        if (!disposed && opener?.isConnected && root.contains(opener)) opener.focus?.({ preventScroll: true });
      } });
    dialog = m;
    m.el.classList.add('pdfc-modal');
    m.el.setAttribute('aria-label', 'New flashcard');
    const form = $('form', m.el);
    const errEl = $('.pdfc-error', m.el);
    const backdrop = m.el.parentElement;

    // Don't lose typing to a stray tap on the backdrop.
    form.addEventListener('input', () => { dirty = true; errEl.hidden = true; });
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop && (dirty || busy)) {
        e.stopImmediatePropagation();
        m.el.classList.remove('pdfc-nudge'); void m.el.offsetWidth; m.el.classList.add('pdfc-nudge');
      }
    }, true);

    // Focus a sensible field on desktop (on phones, don't pop the keyboard over the preview).
    if (matchMedia('(pointer: fine)').matches) {
      const first = !front && !blob ? 'front' : !back ? 'back' : 'front';
      setTimeout(() => form.elements[first]?.focus(), 50);
    }

    async function submit(next) {
      if (busy) return;
      const f = new FormData(form);
      const val = k => String(f.get(k) || '').replace(/\s+/g, ' ').trim(); // keep what the learner typed
      const fields = { front: val('front'), reading: val('reading'), back: val('back'), notes: String(f.get('notes') || '').trim().slice(0, 1000) };
      if (!fields.front && !blob) {
        errEl.textContent = 'Add a word or phrase for the front (or snip a picture).';
        errEl.hidden = false;
        form.elements.front.focus();
        return;
      }
      busy = true;
      $$('button', form).forEach(b => { b.disabled = true; });
      try {
        if (blob) fields.imageId = await cards.saveImage(blob);
        // Still save if the learner left the viewer while the picture was being stored.
        const d = cards.deckForPdf(item.id, item.name);
        cards.addCard(d.id, fields);
        activity('card-created', { source: 'pdf' });
        checkAchievements();
        buzz();
        toast(`Card added to <b>${esc(d.name)}</b>`, { icon: '🃏' });
        busy = false;
        m.close();
        if (disposed) return;
        if (blob && !next) setSnip(false);
        drawDeck();
      } catch (e) {
        busy = false;
        $$('button', form).forEach(b => { b.disabled = false; });
        errEl.textContent = blob ? 'Could not save the picture. Your device storage may be full.' : 'Could not save the card. Please try again.';
        errEl.hidden = false;
      }
    }
    form.addEventListener('submit', e => { e.preventDefault(); submit(false); });
    $('.pdfc-next', form)?.addEventListener('click', () => submit(true));
  }

  // ---------- keyboard, selection helpers, misc ----------
  function onKey(e) {
    if (e.key !== 'Escape') return;
    if (dialog) { dialog.close(); return; }
    if (drag) { cancelDrag(); return; }
    if (snipOn) setSnip(false);
  }
  document.addEventListener('keydown', onKey);

  // PDF.js trick: while dragging a text selection, stretch .endOfContent so it doesn't jump around.
  function onTextDown(e) {
    const layer = e.target.closest?.('.textLayer');
    if (layer && !snipOn) layer.querySelector('.endOfContent')?.classList.add('active');
  }
  function onTextUp() { $$('.endOfContent.active', pagesEl).forEach(x => x.classList.remove('active')); }
  pagesEl.addEventListener('pointerdown', onTextDown);
  document.addEventListener('pointerup', onTextUp);
  document.addEventListener('pointercancel', onTextUp);

  // Card count can change elsewhere (sync, another tab's edits) — keep the chip fresh.
  let deckRaf = 0;
  const unsub = subscribe(() => { cancelAnimationFrame(deckRaf); deckRaf = requestAnimationFrame(() => { if (!disposed) drawDeck(); }); });

  $('.v-zoom-in', root).addEventListener('click', () => setZoom(zoom + 0.25));
  $('.v-zoom-out', root).addEventListener('click', () => setZoom(zoom - 0.25));
  $('.v-ext', root).addEventListener('click', () => { if (blobUrl) window.open(blobUrl, '_blank'); });
  $('.v-notes', root).addEventListener('click', () => item && editDialog(item, () => { $('.v-name', root).textContent = item.name; }));

  return () => {
    disposed = true;
    dialog?.close();
    cancelDrag();
    unsub();
    cancelAnimationFrame(deckRaf);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerup', onTextUp);
    document.removeEventListener('pointercancel', onTextUp);
    observer?.disconnect(); pageObserver?.disconnect(); resizeObs?.disconnect();
    clearTimeout(saveTimer); clearTimeout(resizeTimer);
    rendered.forEach(r => {
      cancelEntry(r);
      const c = r.el.querySelector('canvas');
      if (c) c.width = c.height = 0;
    });
    rendered.clear();
    pdf?.destroy?.();
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  };
}
