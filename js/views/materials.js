// Materials tab: PDFs from your teacher. Stored on-device (IndexedDB) or synced via the repo's materials/ folder.
import { getState, save, dayKey } from '../store.js';
import { addXP, checkAchievements, activity } from '../gamify.js';
import * as db from '../db.js';
import { $, $$, esc, fmtBytes, toast, modal, confirmDialog } from '../ui.js';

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
    s.repoMaterials[item.id] = { ...(s.repoMaterials[item.id] || {}), ...patch };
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
  renderList(root);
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

function renderViewer(root, id) {
  let disposed = false;
  let pdf = null, blobUrl = null, zoom = 1, observer = null, pageObserver = null, saveTimer = null;
  const rendered = new Map(); // pageNum -> { task, scale }

  root.classList.add('viewer-mode');
  root.innerHTML = `
    <div class="viewer">
      <div class="viewer-bar">
        <a class="icon-btn" href="#/materials" aria-label="Back">←</a>
        <div class="viewer-title"><b class="v-name">Loading…</b><small class="muted v-page"></small></div>
        <button class="icon-btn v-zoom-out" aria-label="Zoom out">−</button>
        <button class="icon-btn v-zoom-in" aria-label="Zoom in">＋</button>
        <button class="icon-btn v-notes" aria-label="Notes" title="Notes">✎</button>
        <button class="icon-btn v-ext" aria-label="Open in browser viewer" title="Open in browser's own viewer">↗</button>
      </div>
      <div class="viewer-study"></div>
      <div class="viewer-pages"><p class="muted center pad">Loading PDF…</p></div>
    </div>`;

  const pagesEl = $('.viewer-pages', root);
  let item;

  (async () => {
    try {
      item = await getItem(id);
      if (!item) throw new Error('This file was not found on this device.');
      $('.v-name', root).textContent = item.name;
      await patchItem(item, { lastOpened: Date.now() });
      drawStudy();
      const [lib, data] = await Promise.all([loadPdfJs(), getPdfData(item)]);
      if (disposed) return;
      blobUrl = URL.createObjectURL(data);
      pdf = await lib.getDocument({ data: await data.arrayBuffer() }).promise;
      if (disposed) return;
      await layoutPages();
      const start = Math.min(item.lastPage || 1, pdf.numPages);
      if (start > 1) pagesEl.querySelector(`[data-page="${start}"]`)?.scrollIntoView();
    } catch (e) {
      pagesEl.innerHTML = `<div class="empty-state"><p>⚠️ ${esc(e.message || e)}</p><a class="btn" href="#/materials">Back</a></div>`;
    }
  })();

  function drawStudy() {
    const el = $('.viewer-study', root);
    const done = (item.studied || []).includes(dayKey());
    el.innerHTML = done
      ? `<span class="study-done">✓ Studied today · ${(item.studied || []).length}× total</span>`
      : `<button class="btn success small v-study">✓ I studied this today <b>+${STUDY_XP} XP</b></button>`;
    $('.v-study', el)?.addEventListener('click', async () => {
      await patchItem(item, { studied: [...(item.studied || []), dayKey()] });
      getState().stats.pdfStudySessions++;
      save();
      addXP(STUDY_XP, 'study');
      activity('pdf-study');
      checkAchievements();
      toast(`+${STUDY_XP} XP for studying your materials`, { icon: '📚' });
      drawStudy();
    });
  }

  async function layoutPages() {
    const first = await pdf.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    pagesEl.innerHTML = '';
    pagesEl.style.setProperty('--zoom', zoom);
    for (let i = 1; i <= pdf.numPages; i++) {
      const p = document.createElement('div');
      p.className = 'pdf-page';
      p.dataset.page = i;
      p.style.aspectRatio = `${vp.width} / ${vp.height}`;
      p.innerHTML = `<span class="page-num">${i}</span>`;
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
  }

  async function renderPage(n, el) {
    const width = el.clientWidth;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const prev = rendered.get(n);
    if (prev && Math.abs(prev.width - width) < 2) return;
    const page = await pdf.getPage(n);
    if (disposed) return;
    const vp1 = page.getViewport({ scale: 1 });
    const scale = (width / vp1.width) * dpr;
    const vp = page.getViewport({ scale });
    let canvas = el.querySelector('canvas');
    if (!canvas) { canvas = document.createElement('canvas'); el.appendChild(canvas); }
    canvas.width = vp.width; canvas.height = vp.height;
    prev?.task?.cancel?.();
    const task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    rendered.set(n, { task, width });
    try { await task.promise; } catch { /* cancelled */ }
  }

  function releasePage(n, el) {
    const r = rendered.get(n);
    if (!r) return;
    r.task?.cancel?.();
    el.querySelector('canvas')?.remove();
    rendered.delete(n);
  }

  function setZoom(z) {
    zoom = Math.max(0.6, Math.min(3, z));
    pagesEl.style.setProperty('--zoom', zoom);
    rendered.clear();
    $$('.pdf-page', pagesEl).forEach(p => { observer.unobserve(p); observer.observe(p); });
  }

  $('.v-zoom-in', root).addEventListener('click', () => setZoom(zoom + 0.25));
  $('.v-zoom-out', root).addEventListener('click', () => setZoom(zoom - 0.25));
  $('.v-ext', root).addEventListener('click', () => { if (blobUrl) window.open(blobUrl, '_blank'); });
  $('.v-notes', root).addEventListener('click', () => item && editDialog(item, () => { $('.v-name', root).textContent = item.name; }));

  return () => {
    disposed = true;
    observer?.disconnect(); pageObserver?.disconnect();
    clearTimeout(saveTimer);
    rendered.forEach(r => r.task?.cancel?.());
    pdf?.destroy?.();
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  };
}
