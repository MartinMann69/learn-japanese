// IndexedDB storage for PDFs and card images added on this device.
const DB_NAME = 'hibi-files';
const VERSION = 2;
let dbPromise;

function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images'); // v2: card images (PDF snips)
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(stores, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  }));
}

const req2p = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function listFiles() {
  const all = await tx(['meta'], 'readonly', t => req2p(t.objectStore('meta').getAll()));
  return all.sort((a, b) => (b.added || 0) - (a.added || 0));
}

export async function addFile(file, extra = {}) {
  const id = (crypto.randomUUID?.() || String(Date.now() + Math.random()));
  const meta = {
    id,
    name: file.name.replace(/\.pdf$/i, ''),
    fileName: file.name,
    size: file.size,
    type: file.type || 'application/pdf',
    added: Date.now(),
    lastOpened: 0,
    lastPage: 1,
    lesson: '',
    notes: '',
    done: false,
    studied: [],
    ...extra,
  };
  await tx(['meta', 'blobs'], 'readwrite', t => {
    t.objectStore('meta').put(meta);
    t.objectStore('blobs').put(file, id);
  });
  return meta;
}

export function getBlob(id) {
  return tx(['blobs'], 'readonly', t => req2p(t.objectStore('blobs').get(id)));
}

export function getMeta(id) {
  return tx(['meta'], 'readonly', t => req2p(t.objectStore('meta').get(id)));
}

export async function updateMeta(id, patch) {
  const meta = await getMeta(id);
  if (!meta) return null;
  Object.assign(meta, patch);
  await tx(['meta'], 'readwrite', t => t.objectStore('meta').put(meta));
  return meta;
}

export function deleteFile(id) {
  return tx(['meta', 'blobs'], 'readwrite', t => {
    t.objectStore('meta').delete(id);
    t.objectStore('blobs').delete(id);
  });
}

// Ask the browser not to evict our storage when space runs low.
export async function requestPersistence() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}

// ---------- card images (e.g. snips cut out of a PDF page) ----------
export async function saveImage(blob) {
  const id = 'img-' + (crypto.randomUUID?.() || String(Date.now() + Math.random()));
  await tx(['images'], 'readwrite', t => t.objectStore('images').put(blob, id));
  return id;
}
export function getImage(id) {
  return tx(['images'], 'readonly', t => req2p(t.objectStore('images').get(id)));
}
export function deleteImage(id) {
  return tx(['images'], 'readwrite', t => t.objectStore('images').delete(id));
}
