// Flashcards: built-in vocab decks + your own decks (incl. cards made from PDFs).
// Shared by Vocabulary, Kanji-free card study, PDF→cards, Speak and Sync. See docs/ARCHITECTURE.md.
import { getState, save } from './store.js';
import { BUILTIN_DECKS } from './data/vocab.js';
import { srsFor } from './gamify.js';
import * as db from './db.js';

// A normalised card: { id, deck, front, reading, romaji, back, notes, imageId, builtin }
// Spaced-repetition progress lives in state.srs under srsKey(card) and is updated with
// gamify.recordAnswer(srsKey(card), correct, ms).
export const srsKey = card => 'c:' + (typeof card === 'string' ? card : card.id);

const uid = p => p + '-' + (crypto.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2)));

function builtinCards(deck) {
  return deck.cards.map(c => ({
    id: `b.${deck.id}.${c.id}`, deck: 'b.' + deck.id, front: c.front, reading: c.reading || c.front,
    romaji: c.romaji || '', back: c.back, notes: c.notes || '', imageId: null, builtin: true,
  }));
}
const BUILTIN = BUILTIN_DECKS.map(d => ({
  id: 'b.' + d.id, name: d.name, jp: d.jp || '', level: d.level || '', source: 'builtin', builtin: true, cards: builtinCards(d),
}));

// ---------- decks ----------
export function listDecks() {
  const user = Object.values(getState().decks).sort((a, b) => (a.created || 0) - (b.created || 0));
  return [...BUILTIN.map(({ cards, ...d }) => ({ ...d, count: cards.length })), ...user.map(d => ({ ...d, count: getCards(d.id).length }))];
}
export function getDeck(id) {
  const b = BUILTIN.find(d => d.id === id);
  if (b) { const { cards, ...d } = b; return { ...d, count: cards.length }; }
  const d = getState().decks[id];
  return d ? { ...d, count: getCards(id).length } : null;
}
export function createDeck(name, extra = {}) {
  const now = Date.now();
  const deck = { id: uid('d'), name: name.trim() || 'My deck', source: 'user', created: now, updatedAt: now, ...extra };
  getState().decks[deck.id] = deck;
  save();
  return deck;
}
// Find (or create) the deck that collects cards made from a given PDF.
export function deckForPdf(pdfId, pdfName) {
  const found = Object.values(getState().decks).find(d => d.source === 'pdf' && d.pdfId === pdfId);
  return found || createDeck(pdfName || 'PDF cards', { source: 'pdf', pdfId });
}
export function renameDeck(id, name) {
  const d = getState().decks[id];
  if (!d) return;
  d.name = name.trim() || d.name; d.updatedAt = Date.now();
  save();
}
export async function deleteDeck(id) {
  const s = getState();
  if (!s.decks[id]) return;
  for (const c of getCards(id)) await deleteCard(c.id, { silent: true });
  delete s.decks[id];
  s.deleted[id] = Date.now();
  save();
}

// ---------- cards ----------
export function getCards(deckId) {
  const b = BUILTIN.find(d => d.id === deckId);
  if (b) return b.cards;
  return Object.values(getState().cards).filter(c => c.deck === deckId).sort((a, b) => (a.created || 0) - (b.created || 0)).map(normal);
}
export function allCards() {
  return [...BUILTIN.flatMap(d => d.cards), ...Object.values(getState().cards).map(normal)];
}
export function getCard(id) {
  for (const d of BUILTIN) { const c = d.cards.find(x => x.id === id); if (c) return c; }
  const c = getState().cards[id];
  return c ? normal(c) : null;
}
function normal(c) {
  return { id: c.id, deck: c.deck, front: c.front || '', reading: c.reading || '', romaji: c.romaji || '', back: c.back || '', notes: c.notes || '', imageId: c.imageId || null, builtin: false, created: c.created, updatedAt: c.updatedAt };
}
export function addCard(deckId, fields) {
  const now = Date.now();
  const card = { id: uid('c'), deck: deckId, front: '', reading: '', romaji: '', back: '', notes: '', imageId: null, ...fields, created: now, updatedAt: now };
  getState().cards[card.id] = card;
  const d = getState().decks[deckId];
  if (d) d.updatedAt = now;
  save();
  return normal(card);
}
export function updateCard(id, patch) {
  const c = getState().cards[id];
  if (!c) return null;
  Object.assign(c, patch, { updatedAt: Date.now() });
  save();
  return normal(c);
}
export async function deleteCard(id, { silent = false } = {}) {
  const s = getState();
  const c = s.cards[id];
  if (!c) return;
  if (c.imageId) { try { await db.deleteImage(c.imageId); } catch {} }
  delete s.cards[id];
  delete s.srs[srsKey(id)];
  s.deleted[id] = Date.now();
  if (!silent) save();
}

// ---------- study helpers ----------
export function dueCards(deckIds = null) {
  const now = Date.now();
  const set = deckIds && new Set(deckIds);
  return allCards().filter(c => (!set || set.has(c.deck)) && (() => { const r = srsFor(srsKey(c)); return r.seen > 0 && r.due <= now; })());
}
export function newCards(deckId) {
  return getCards(deckId).filter(c => srsFor(srsKey(c)).seen === 0);
}
export function deckProgress(deckId) {
  const cards = getCards(deckId), now = Date.now();
  let seen = 0, mastered = 0, due = 0;
  for (const c of cards) {
    const r = srsFor(srsKey(c));
    if (r.seen) seen++;
    if (r.box >= 5) mastered++;
    if (r.seen && r.due <= now) due++;
  }
  return { total: cards.length, seen, mastered, due, percent: cards.length ? Math.round((cards.reduce((a, c) => a + srsFor(srsKey(c)).box, 0) / (cards.length * 6)) * 100) : 0 };
}

// ---------- images (stored per device in IndexedDB; not synced) ----------
export const saveImage = db.saveImage;
const urlCache = new Map();
export async function getImageURL(imageId) {
  if (!imageId) return null;
  if (urlCache.has(imageId)) return urlCache.get(imageId);
  const blob = await db.getImage(imageId).catch(() => null);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(imageId, url);
  return url;
}
