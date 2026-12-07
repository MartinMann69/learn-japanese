// Stroke-order data (KanjiVG) + animation + drawing check — placeholder. See docs/ARCHITECTURE.md.
export const KANJIVG_BASE = 'https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20250816/kanji/';
export async function loadStrokes(char) { return null; }
export async function strokeCount(char) { return 0; }
export async function createStrokeAnimator(container, char, opts = {}) { return null; }
export async function scoreDrawing(char, strokes) { return null; }
