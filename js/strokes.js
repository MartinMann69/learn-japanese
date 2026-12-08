// Stroke-order data (KanjiVG), stroke animation and automatic handwriting check.
// Contract: docs/ARCHITECTURE.md → "Stroke data". Used by kana Write mode, the kana chart and the Kanji feature.
//
// Everything above the "DOM" section is pure (no window/document at import time) so it can be unit-tested in Node.
// Stroke data: KanjiVG by Ulrich Apel, CC BY-SA 3.0 — https://kanjivg.tagaini.net

export const KANJIVG_BASE = 'https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20250816/kanji/';
export const KANJIVG_CREDIT = 'Stroke data: KanjiVG by Ulrich Apel (CC BY-SA 3.0)';
export const KANJIVG_URL = 'https://kanjivg.tagaini.net';
const BOX = 109;            // KanjiVG coordinates live in a 109×109 square
const N = 24;               // points per stroke when comparing
const FETCH_TIMEOUT = 8000; // ms

// ======================================================================
// SVG path parsing & sampling (pure)
// ======================================================================

const CMD_RE = /[MmLlHhVvCcSsQqTtZzAa]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

// Parse a path `d` string into a flat polyline (array of {x, y}) in absolute coordinates.
// Curves are flattened with enough steps for smooth sampling. Arcs (unused by KanjiVG) become straight lines.
export function flattenPath(d) {
  const tokens = String(d || '').match(CMD_RE) || [];
  const pts = [];
  let i = 0, cmd = null;
  let x = 0, y = 0, sx = 0, sy = 0;        // current point, subpath start
  let cx = null, cy = null, qx = null, qy = null; // last cubic / quadratic control points (for S / T)
  const isCmd = t => /^[A-Za-z]$/.test(t);
  const num = () => parseFloat(tokens[i++]);
  const push = (px, py) => { const last = pts[pts.length - 1]; if (!last || last.x !== px || last.y !== py) pts.push({ x: px, y: py }); };
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    const poly = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
    const steps = Math.max(4, Math.min(40, Math.ceil(poly / 1.5)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      push(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
           u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
    }
  };
  const quad = (x1, y1, x2, y2) => {
    const poly = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(4, Math.min(40, Math.ceil(poly / 1.5)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      push(u * u * x + 2 * u * t * x1 + t * t * x2, u * u * y + 2 * u * t * y1 + t * t * y2);
    }
  };
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; } // junk before first command
    const up = cmd.toUpperCase(), rel = cmd !== up;
    if (up === 'Z') {
      x = sx; y = sy; push(x, y); cx = cy = qx = qy = null;
      cmd = null; // numbers straight after Z are invalid: skip them (and never loop forever)
      continue;
    }
    // Not enough numbers left → stop
    if (i + ARGS[up] > tokens.length || tokens.slice(i, i + ARGS[up]).some(isCmd)) break;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let nextC = null, nextQ = null;
    switch (up) {
      case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; push(x, y); cmd = rel ? 'l' : 'L'; break;
      case 'L': x = ox + num(); y = oy + num(); push(x, y); break;
      case 'H': x = ox + num(); push(x, y); break;
      case 'V': y = oy + num(); push(x, y); break;
      case 'C': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
        cubic(x1, y1, x2, y2, x3, y3); x = x3; y = y3; nextC = [x2, y2]; break;
      }
      case 'S': {
        const x1 = cx === null ? x : 2 * x - cx, y1 = cy === null ? y : 2 * y - cy;
        const x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
        cubic(x1, y1, x2, y2, x3, y3); x = x3; y = y3; nextC = [x2, y2]; break;
      }
      case 'Q': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        quad(x1, y1, x2, y2); x = x2; y = y2; nextQ = [x1, y1]; break;
      }
      case 'T': {
        const x1 = qx === null ? x : 2 * x - qx, y1 = qy === null ? y : 2 * y - qy;
        const x2 = ox + num(), y2 = oy + num();
        quad(x1, y1, x2, y2); x = x2; y = y2; nextQ = [x1, y1]; break;
      }
      case 'A': { i += 5; x = ox + num(); y = oy + num(); push(x, y); break; }
    }
    [cx, cy] = nextC || [null, null];
    [qx, qy] = nextQ || [null, null];
  }
  return pts;
}

export function polylineLength(pts) {
  let len = 0;
  for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  return len;
}

// Resample a polyline to n points evenly spaced along its length.
export function resample(pts, n = N) {
  if (!pts || !pts.length) return [];
  if (pts.length === 1 || n < 2) return Array.from({ length: Math.max(1, n) }, () => ({ x: pts[0].x, y: pts[0].y }));
  const total = polylineLength(pts);
  if (total === 0) return Array.from({ length: n }, () => ({ x: pts[0].x, y: pts[0].y }));
  const step = total / (n - 1);
  const out = [{ x: pts[0].x, y: pts[0].y }];
  let k = 1, prev = pts[0], acc = 0, target = step;
  while (out.length < n - 1 && k < pts.length) {
    const p = pts[k];
    const seg = Math.hypot(p.x - prev.x, p.y - prev.y);
    if (acc + seg >= target && seg > 0) {
      const t = (target - acc) / seg;
      const q = { x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t };
      out.push(q);
      acc = target; prev = q; target += step;
    } else { acc += seg; prev = p; k++; }
  }
  const last = pts[pts.length - 1];
  while (out.length < n) out.push({ x: last.x, y: last.y });
  return out;
}

// d string → n evenly spaced points (in the path's own coordinates).
export function samplePath(d, n = N) { return resample(flattenPath(d), n); }
export function pathLength(d) { return polylineLength(flattenPath(d)); }

// ======================================================================
// KanjiVG file handling (pure)
// ======================================================================

// あ → '03042.svg'. Takes the first code point only.
export function fileFor(char) {
  const cp = String(char || '').codePointAt(0);
  if (!cp) return null;
  return cp.toString(16).toLowerCase().padStart(5, '0') + '.svg';
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`)) || tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`));
  return m ? m[1] : null;
};

// Parse a KanjiVG SVG → { strokes: [d…] in stroke order, numbers: [{x, y}] label positions (may be empty) }.
export function parseKanjiVG(svgText) {
  const text = String(svgText || '');
  const found = [];
  for (const m of text.matchAll(/<path\b[^>]*>/g)) {
    const id = attr(m[0], 'id') || '';
    const d = attr(m[0], 'd');
    const n = id.match(/-s(\d+)$/);
    if (n && d) found.push({ n: +n[1], d });
  }
  found.sort((a, b) => a.n - b.n);
  const numbers = [];
  for (const m of text.matchAll(/<text\b[^>]*transform\s*=\s*"matrix\(([^)]*)\)"[^>]*>\s*(\d+)\s*<\/text>/g)) {
    const v = m[1].trim().split(/[\s,]+/).map(Number);
    if (v.length === 6 && v.every(Number.isFinite)) numbers.push({ n: +m[2], x: v[4], y: v[5] });
  }
  numbers.sort((a, b) => a.n - b.n);
  return { strokes: found.map(f => f.d), numbers: numbers.length === found.length ? numbers.map(({ x, y }) => ({ x, y })) : [] };
}

// ======================================================================
// Loading (fetch + in-memory cache). Never throws.
// ======================================================================

const cache = new Map(); // char → Promise<data|null>

function loadOne(char) {
  if (cache.has(char)) return cache.get(char);
  const p = (async () => {
    const file = fileFor(char);
    if (!file || typeof fetch !== 'function') return null;
    let res;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT) : null;
    try {
      res = await fetch(KANJIVG_BASE + file, ctrl ? { signal: ctrl.signal } : undefined);
    } catch {
      cache.delete(char); // network problem → allow a retry later
      return null;
    } finally { if (timer) clearTimeout(timer); }
    if (!res.ok) {
      if (res.status !== 404) cache.delete(char); // 404 = KanjiVG has no data: remember that
      return null;
    }
    try {
      const { strokes, numbers } = parseKanjiVG(await res.text());
      if (!strokes.length) return null;
      return { char, strokes, numbers, viewBox: `0 0 ${BOX} ${BOX}` };
    } catch { cache.delete(char); return null; }
  })();
  cache.set(char, p);
  return p;
}

// One character → { char, strokes: [d…], viewBox } | null. Multi-character strings → null.
export async function loadStrokes(char) {
  const chars = [...String(char || '')];
  if (chars.length !== 1) return null;
  const d = await loadOne(chars[0]);
  return d ? { char: d.char, strokes: [...d.strokes], viewBox: d.viewBox } : null;
}

export async function strokeCount(char) {
  const d = await loadStrokes(char);
  return d ? d.strokes.length : 0;
}

// Warm the cache (works for combos like きゃ too). Resolves true when every character is available.
export async function preloadStrokes(text) {
  const chars = [...String(text || '')];
  if (!chars.length) return false;
  const all = await Promise.all(chars.map(loadOne));
  return all.every(Boolean);
}

// ======================================================================
// Scoring (pure core + async wrapper)
// ======================================================================

// Joined/split strokes that are a normal handwriting style for these kana
// (e.g. き written with 3 strokes, り with 1, そ with 2).
const VARIANT_CHARS = new Set(['き', 'さ', 'そ', 'り', 'ふ']);

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function bbox(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const p of s) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// Centre on the bounding box and scale so the larger side = 1 (aspect kept).
// minSize (in input units) stops thin shapes (一, a dot) from exploding.
function normalise(strokes, minSize) {
  const b = bbox(strokes);
  const size = Math.max(b.w, b.h, minSize);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return strokes.map(s => s.map(p => ({ x: (p.x - cx) / size, y: (p.y - cy) / size })));
}

const meanDist = (a, b) => a.reduce((sum, p, k) => sum + dist(p, b[k]), 0) / a.length;

// A stroke that ends where it started (e.g. the handakuten circle in ぱ). People start and turn these
// either way, so loops are compared ignoring start point and direction.
const isLoop = s => s.length > 3 && dist(s[0], s[s.length - 1]) < 0.25 * polylineLength(s);
function loopDist(u, e) {
  const ring = s => resample([...s, s[0]], N + 1).slice(0, N); // closed, evenly spaced, duplicate end dropped
  const er = ring(e), ur = ring(u);
  let best = Infinity;
  for (const r of [ur, [...ur].reverse()]) {
    for (let s = 0; s < N; s++) {
      let sum = 0;
      for (let k = 0; k < N; k++) sum += dist(r[(k + s) % N], er[k]);
      best = Math.min(best, sum / N);
    }
  }
  return best;
}
// Distance between a user stroke and an expected stroke (both resampled to N points).
const strokeDist = (u, e) => (isLoop(e) && isLoop(u) ? Math.min(meanDist(u, e), loopDist(u, e)) : meanDist(u, e));

// Order-independent shape similarity (symmetric mean nearest-point distance) of two normalised drawings.
function chamfer(a, b) {
  const cloud = strokes => {
    const total = strokes.reduce((s, st) => s + polylineLength(st), 0) || 1;
    return strokes.flatMap(st => resample(st, Math.max(3, Math.round(64 * polylineLength(st) / total))));
  };
  const A = cloud(a), B = cloud(b);
  const one = (P, Q) => P.reduce((s, p) => s + Math.min(...Q.map(q => dist(p, q))), 0) / P.length;
  return (one(A, B) + one(B, A)) / 2;
}

// Thresholds in normalised units (character's larger side = 1). Tuned to be lenient for finger drawing.
const T = {
  ok: 0.19,       // max mean point distance for a stroke to count as right
  perfect: 0.045, // mean distance that still scores 100
  zero: 0.32,     // mean distance that scores 0
  revGain: 0.06,  // reversed when the backwards match is this much better…
  revMinLen: 0.12,// …and the stroke is long enough to have a direction
  endpoint: 0.3,  // start/end further than this → mention it
};

const strokeScore = d => Math.max(0, Math.min(1, 1 - (d - T.perfect) / (T.zero - T.perfect)));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Compare drawings with the same number of strokes. exp/usr: arrays of point arrays (any coordinate space).
function compareSameCount(expRaw, usrRaw) {
  const exp = normalise(expRaw, BOX * 0.12).map(s => resample(s, N));
  const usr = normalise(usrRaw, 0.12).map(s => resample(s, N));
  const n = exp.length;
  const fwd = usr.map(u => exp.map(e => strokeDist(u, e))); // fwd[i][j]: user stroke i vs expected stroke j
  const perStroke = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const u = usr[i], e = exp[i];
    const d = fwd[i][i];
    const dRev = meanDist([...u].reverse(), e);
    const len = polylineLength(e);
    const st = { index: i, ok: true, d: +d.toFixed(3) };
    // Reversed: the backwards match is clearly better and good enough. (Loops have no direction to get wrong.)
    if (len >= T.revMinLen && !isLoop(e) && dRev + T.revGain < d && dRev <= T.ok) {
      Object.assign(st, { ok: false, issue: 'reversed', message: `Stroke ${i + 1} goes the other way.` });
      sum += strokeScore(dRev) * 0.5;
    } else if (d > T.ok) {
      // Does this user stroke match another expected stroke much better? → order problem.
      let bestJ = -1, best = Infinity;
      for (let j = 0; j < n; j++) if (j !== i && fwd[i][j] < best) { best = fwd[i][j]; bestJ = j; }
      if (bestJ >= 0 && best <= T.ok && best + 0.05 < d) {
        Object.assign(st, { ok: false, issue: 'order', shouldBe: bestJ, message: `Your stroke ${i + 1} looks like stroke ${bestJ + 1} — check the order.` });
        sum += strokeScore(best) * 0.5;
      } else {
        const sd = dist(u[0], e[0]), ed = dist(u[N - 1], e[N - 1]);
        let issue = 'shape', message = `Stroke ${i + 1} doesn't match the shape.`;
        if (isLoop(e)) { /* a loop has no fixed start/end: keep the generic shape message */ }
        else if (sd > T.endpoint && ed <= T.endpoint) { issue = 'start'; message = `Stroke ${i + 1} starts in the wrong place.`; }
        else if (ed > T.endpoint && sd <= T.endpoint) { issue = 'end'; message = `Stroke ${i + 1} ends in the wrong place.`; }
        Object.assign(st, { ok: false, issue, message });
        sum += strokeScore(d);
      }
    } else sum += strokeScore(d);
    perStroke.push(st);
  }
  const shape = chamfer(exp, usr);
  const shapeScore = strokeScore(shape * 1.6);
  const score = Math.round(100 * (0.8 * (sum / n) + 0.2 * shapeScore));
  const bad = perStroke.filter(s => !s.ok);
  const reason = !bad.length ? (score >= 60 ? null : 'shape')
    : bad.some(s => s.issue === 'order') ? 'order'
    : bad.some(s => s.issue === 'reversed') ? 'direction' : 'shape';
  return { score, pass: !bad.length && score >= 60, perStroke, reason, shapeScore };
}

function joinStrokes(strokes, k) {
  return [...strokes.slice(0, k), [...strokes[k], ...strokes[k + 1]], ...strokes.slice(k + 2)];
}

// Pure scorer. expected: array of path d strings (KanjiVG) or point arrays; user: point arrays in 0..1.
export function scoreStrokes(expected, userStrokes, { char = '' } = {}) {
  const expPts = expected.map(s => (typeof s === 'string' ? flattenPath(s) : s)).filter(s => s.length);
  const usr = (userStrokes || []).map(s => (s || []).filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))).filter(s => s.length);
  const exp = expPts.length, got = usr.length;
  const base = { expected: exp, got };
  if (!exp) return null;
  if (!got) return { ...base, score: 0, pass: false, perStroke: [], reason: 'empty', feedback: 'Nothing drawn yet.' };

  if (got !== exp) {
    // Handwriting variants: a joined or split stroke is fine for a few kana.
    if (VARIANT_CHARS.has(char) && Math.abs(got - exp) === 1) {
      let best = null;
      if (got === exp - 1) for (let k = 0; k < exp - 1; k++) {
        const r = compareSameCount(joinStrokes(expPts, k), usr);
        if (!best || r.score > best.score) best = { ...r, note: `strokes ${k + 1} and ${k + 2} joined` };
      } else for (let k = 0; k < got - 1; k++) {
        const r = compareSameCount(expPts, joinStrokes(usr, k));
        if (!best || r.score > best.score) best = { ...r, note: `stroke ${k + 1} split in two` };
      }
      if (best?.pass) {
        return {
          ...base, score: best.score, pass: true, perStroke: [], reason: null, variant: true,
          feedback: `Nice — you wrote it with ${plural(got, 'stroke')} (${best.note}), a common handwriting style. The standard form has ${plural(exp, 'stroke')}.`,
        };
      }
    }
    // Rough shape similarity so the learner knows if it was close.
    const shape = chamfer(normalise(expPts, BOX * 0.12), normalise(usr, 0.12));
    const shapeScore = strokeScore(shape * 1.6);
    const close = shapeScore >= 0.6;
    return {
      ...base, score: Math.round(shapeScore * 55), pass: false, perStroke: [], reason: 'count', shapeScore,
      feedback: `This character has ${plural(exp, 'stroke')} — you drew ${got}.` +
        (close ? ' The shape looks close, so check which strokes are joined or split.' : ' Watch the stroke order and try again.'),
    };
  }

  const r = compareSameCount(expPts, usr);
  let feedback;
  if (r.pass) {
    feedback = r.score >= 90 ? 'Excellent — clean strokes in the right order and direction!'
      : r.score >= 72 ? 'Nice — every stroke is in the right order and direction.'
      : 'Good enough — the strokes are in the right order. Keep refining the shape.';
  } else {
    // Merge "stroke i looks like j" + "stroke j looks like i" into one swap message.
    const msgs = [], done = new Set();
    for (const st of r.perStroke.filter(x => !x.ok)) {
      if (done.has(st.index)) continue;
      const other = st.issue === 'order' && r.perStroke[st.shouldBe];
      if (other && other.issue === 'order' && other.shouldBe === st.index) {
        const [a, b] = [st.index, other.index].sort((x, y) => x - y);
        msgs.push(`Strokes ${a + 1} and ${b + 1} are swapped — watch the order.`);
        done.add(other.index);
      } else msgs.push(st.message);
    }
    if (!msgs.length) msgs.push('The order is right, but the overall shape is quite far off.');
    feedback = msgs.slice(0, 3).join(' ') + (msgs.length > 3 ? ` (+${msgs.length - 3} more)` : '');
    if (r.reason === 'shape' && r.score >= 60) feedback += ' Close, though!';
  }
  return { ...base, score: r.score, pass: r.pass, perStroke: r.perStroke.map(({ d, ...s }) => s), reason: r.reason, feedback };
}

// Contract API. Returns null when stroke data is unavailable or for multi-character strings.
export async function scoreDrawing(char, userStrokes) {
  try {
    const data = await loadStrokes(char);
    if (!data) return null;
    return scoreStrokes(data.strokes, userStrokes, { char: data.char });
  } catch (e) {
    console.warn('scoreDrawing failed', e);
    return null;
  }
}

// ======================================================================
// SVG markup builders (pure strings)
// ======================================================================

const escAttr = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = v => Math.round(v * 100) / 100;

// Markup for one or more characters laid side by side. datas: [{ strokes, numbers }].
export function buildAnimatorSVG(datas, { label = '', ghost = true } = {}) {
  const width = BOX * datas.length;
  let ghostPaths = '', live = '', dots = '', nums = '';
  let idx = 0;
  datas.forEach((data, c) => {
    const ox = c * BOX;
    data.strokes.forEach((d, k) => {
      const pts = flattenPath(d);
      const len = Math.max(1, polylineLength(pts));
      const start = pts[0] || { x: 0, y: 0 };
      const numPos = data.numbers?.[k] || { x: start.x - 7, y: start.y - 2 };
      const tr = ox ? ` transform="translate(${ox} 0)"` : '';
      ghostPaths += `<path d="${escAttr(d)}"${tr}/>`;
      live += `<path class="stroke-path" data-i="${idx}" data-len="${r2(len)}" d="${escAttr(d)}"${tr} style="stroke-dasharray:${r2(len + 2)} ${r2(len + 2)};stroke-dashoffset:${r2(len + 2)}"/>`;
      dots += `<circle class="stroke-dot" data-i="${idx}" cx="${r2(start.x + ox)}" cy="${r2(start.y)}" r="2.6"/>`;
      nums += `<text class="stroke-num" data-i="${idx}" x="${r2(Math.min(width - 4, Math.max(1, numPos.x + ox)))}" y="${r2(Math.min(BOX - 1, Math.max(7, numPos.y)))}">${idx + 1}</text>`;
      idx++;
    });
  });
  return `<svg class="stroke-svg" viewBox="0 0 ${width} ${BOX}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escAttr(label)}">` +
    `<title>${escAttr(label)}</title>` +
    (ghost ? `<g class="stroke-ghost">${ghostPaths}</g>` : '') +
    `<g class="stroke-live">${live}</g><g class="stroke-dots">${dots}</g><g class="stroke-nums">${nums}</g></svg>`;
}

// A learner's drawing (0..1 coords) as SVG in the same 109 box, coloured per stroke from perStroke (ok / bad).
export function userDrawingSVG(userStrokes, { perStroke = [], numbers = true, label = 'Your drawing' } = {}) {
  const S = BOX;
  const body = (userStrokes || []).filter(s => s && s.length).map((s, i) => {
    const info = perStroke.find(p => p.index === i);
    const cls = info ? (info.ok ? 'is-ok' : 'is-bad') : '';
    const pts = s.length === 1 ? [s[0], { x: s[0].x + 0.002, y: s[0].y }] : s;
    const poly = pts.map(p => `${r2(p.x * S)},${r2(p.y * S)}`).join(' ');
    const n = numbers ? `<text class="stroke-num ${cls}" x="${r2(Math.min(S - 5, Math.max(2, s[0].x * S - 7)))}" y="${r2(Math.min(S - 2, Math.max(8, s[0].y * S - 2)))}">${i + 1}</text>` : '';
    return `<polyline class="stroke-user ${cls}" points="${poly}"/>${n}`;
  }).join('');
  return `<svg class="stroke-svg" viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escAttr(label)}"><title>${escAttr(label)}</title>${body}</svg>`;
}

// ======================================================================
// DOM: animated stroke order
// ======================================================================

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// → Promise<{ el, play(), stop(), reset(), showAll(), destroy(), mark(i, state), count } | null>
export async function createStrokeAnimator(container, char, { speed = 1, showNumbers = true, loop = false, ghost = true, credit = false } = {}) {
  try {
    const chars = [...String(char || '')];
    if (!container || !chars.length || typeof document === 'undefined') return null;
    const datas = await Promise.all(chars.map(loadOne));
    if (datas.some(d => !d)) return null;
    const total = datas.reduce((a, d) => a + d.strokes.length, 0);

    const el = document.createElement('figure');
    // Reduced motion shows every stroke at once, so the numbers are what tells the order: always keep them.
    el.className = 'stroke-anim' + (showNumbers || reducedMotion() ? '' : ' no-nums');
    const label = `Stroke order for ${char}: ${total} stroke${total === 1 ? '' : 's'}. ${KANJIVG_CREDIT}`;
    el.innerHTML = buildAnimatorSVG(datas, { label, ghost }) +
      (credit ? `<figcaption class="stroke-credit">Stroke data: <a href="${KANJIVG_URL}" target="_blank" rel="noopener">KanjiVG</a></figcaption>` : '');
    container.appendChild(el);

    const paths = [...el.querySelectorAll('.stroke-path')];
    const dots = [...el.querySelectorAll('.stroke-dot')];
    const nums = [...el.querySelectorAll('.stroke-num')];
    const lens = paths.map(p => +p.dataset.len + 2);
    // Timeline: each stroke takes time proportional to its length, with a short pause between strokes.
    const sp = Math.max(0.2, speed);
    const plan = [];
    let t = 150;
    for (const len of lens) {
      const dur = (260 + len * 7) / sp;
      plan.push({ start: t, end: t + dur });
      t += dur + 200 / sp;
    }
    const totalMs = t;

    let raf = 0, timer = 0, playing = false, resolveRun = null;
    const setStroke = (i, state, frac = 0) => {
      const p = paths[i];
      p.classList.toggle('is-current', state === 'current');
      p.classList.toggle('is-done', state === 'done');
      p.classList.toggle('is-todo', state === 'todo');
      p.style.strokeDashoffset = state === 'done' ? 0 : state === 'todo' ? lens[i] : lens[i] * (1 - frac);
      dots[i].classList.toggle('on', state === 'current' || (state === 'done' && el.classList.contains('all')));
      nums[i].classList.toggle('on', state !== 'todo');
      nums[i].classList.toggle('is-current', state === 'current');
    };
    const halt = () => {
      cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0;
      playing = false;
      const r = resolveRun; resolveRun = null; r?.();
    };
    // One pass of the timeline; loops if asked.
    const run = () => {
      el.classList.remove('all');
      paths.forEach((_, i) => setStroke(i, 'todo'));
      const t0 = performance.now();
      const tick = now => {
        if (!el.isConnected) return halt();
        const e = now - t0;
        plan.forEach((s, i) => {
          if (e >= s.end) setStroke(i, 'done');
          else if (e >= s.start) setStroke(i, 'current', (e - s.start) / (s.end - s.start));
          else setStroke(i, 'todo');
        });
        if (e < totalMs) { raf = requestAnimationFrame(tick); return; }
        raf = 0;
        el.classList.add('all');
        paths.forEach((_, i) => setStroke(i, 'done'));
        if (loop) {
          const r = resolveRun; resolveRun = null; r?.();
          timer = setTimeout(() => { timer = 0; if (playing && el.isConnected) run(); }, 1400);
        } else halt();
      };
      raf = requestAnimationFrame(tick);
    };
    const api = {
      el,
      count: total,
      get playing() { return playing; },
      // Animate all strokes. Resolves when the (first) run finishes or the animation is stopped.
      play() {
        halt();
        if (reducedMotion()) { api.showAll(); return Promise.resolve(); }
        playing = true;
        return new Promise(resolve => { resolveRun = resolve; run(); });
      },
      stop() { halt(); },
      reset() { halt(); el.classList.remove('all'); paths.forEach((_, i) => setStroke(i, 'todo')); },
      showAll() { halt(); el.classList.add('all'); paths.forEach((_, i) => setStroke(i, 'done')); },
      // Highlight a stroke: 'bad' | 'ok' | null (clear).
      mark(i, state) {
        if (!paths[i]) return;
        paths[i].classList.toggle('is-bad', state === 'bad');
        paths[i].classList.toggle('is-ok', state === 'ok');
        nums[i].classList.toggle('is-bad', state === 'bad');
      },
      destroy() { halt(); el.remove(); },
    };
    if (reducedMotion()) api.showAll(); else api.reset();
    return api;
  } catch (e) {
    console.warn('createStrokeAnimator failed', e);
    return null;
  }
}
