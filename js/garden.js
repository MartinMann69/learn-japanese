// Bonsai garden: a little tree that grows with every day you reach your daily goal.
//
//   mountGarden(el, { size: 'small' | 'large' })   Home card (small) / Progress page (large)
//
// Growth  = number of "goal days" (days in state.days with xp >= settings.dailyGoal). Cumulative, and the
//           highest stage ever reached is remembered in state.garden.stageSeen, so growth is never lost.
// Health  = happy (goal met today) · thirsty (streak alive, not yet watered) · wilted (streak lapsed)
//           · fresh (never reached a goal yet). Wilting recovers as soon as today's goal is met.
// Season  = real month (spring blossoms, summer green, autumn red leaves, winter snow) for leafy stages.
// The tree's shape is seeded from state.createdAt, so it is identical on every render.
import { getState, save, subscribe, dayKey } from './store.js';
import { liveStreak, on, registerAchievements, checkAchievements } from './gamify.js';
import { esc, toast, confetti } from './ui.js';

// ---------------------------------------------------------------- stages & rules (pure)
export const STAGES = [
  { min: 0,   jp: '種',         kana: 'たね',           romaji: 'tane',           en: 'Seed' },
  { min: 1,   jp: '芽',         kana: 'め',             romaji: 'me',             en: 'Sprout' },
  { min: 3,   jp: '苗木',       kana: 'なえぎ',         romaji: 'naegi',          en: 'Sapling' },
  { min: 7,   jp: '若木',       kana: 'わかぎ',         romaji: 'wakagi',         en: 'Young tree' },
  { min: 14,  jp: '小さな盆栽', kana: 'ちいさなぼんさい', romaji: 'chiisana bonsai', en: 'Small bonsai' },
  { min: 30,  jp: '盆栽',       kana: 'ぼんさい',       romaji: 'bonsai',         en: 'Bonsai' },
  { min: 60,  jp: '花盛り',     kana: 'はなざかり',     romaji: 'hanazakari',     en: 'In full bloom' },
  { min: 100, jp: '古木',       kana: 'こぼく',         romaji: 'koboku',         en: 'Ancient bonsai' },
];
export const MAX_STAGE = STAGES.length - 1;

export const SEASONS = {
  spring: { jp: '春', kana: 'はる', en: 'Spring' },
  summer: { jp: '夏', kana: 'なつ', en: 'Summer' },
  autumn: { jp: '秋', kana: 'あき', en: 'Autumn' },
  winter: { jp: '冬', kana: 'ふゆ', en: 'Winter' },
};

const goalOf = settings => Math.max(1, Number(settings?.dailyGoal) || 30);

// Number of days on which the daily goal was reached.
export function growthPoints(days, goal) {
  const g = Math.max(1, Number(goal) || 30);
  let n = 0;
  for (const d of Object.values(days || {})) if ((Number(d?.xp) || 0) >= g) n++;
  return n;
}

export function stageForPoints(points) {
  let st = 0;
  STAGES.forEach((s, i) => { if (points >= s.min) st = i; });
  return st;
}

const clampStage = n => (Number.isFinite(n) ? Math.max(0, Math.min(MAX_STAGE, Math.floor(n))) : 0);

// Displayed stage: never lower than the highest stage already reached.
export function stageFor(points, stageSeen) {
  return Math.max(stageForPoints(points), clampStage(stageSeen));
}

// Progress toward the next stage, or null when fully grown.
export function nextStageInfo(points, stage) {
  if (stage >= MAX_STAGE) return null;
  const from = STAGES[stage].min, to = STAGES[stage + 1].min;
  return {
    stage: stage + 1,
    need: Math.max(1, to - points),
    pct: Math.max(0, Math.min(1, (points - from) / (to - from))),
  };
}

export function healthFor({ goalToday, streakCount, hadGoalBefore }) {
  if (goalToday) return 'happy';
  if (streakCount > 0) return 'thirsty';
  return hadGoalBefore ? 'wilted' : 'fresh';
}

// Northern-hemisphere seasons (Japan): Mar–May spring, Jun–Aug summer, Sep–Nov autumn, Dec–Feb winter.
export function seasonFor(month0) {
  if (month0 >= 2 && month0 <= 4) return 'spring';
  if (month0 >= 5 && month0 <= 7) return 'summer';
  if (month0 >= 8 && month0 <= 10) return 'autumn';
  return 'winter';
}

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function mulberry32(a) {
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- SVG drawing (pure)
const f = n => Math.round(n * 10) / 10;
const lerp = (a, b, t) => a + (b - a) * t;

// Pot geometry. Early stages live in a terracotta nursery pot, later ones in a shallow glazed bonsai pot.
const POTS = {
  nursery: {
    baseY: 154, rimTop: 156, left: 86, right: 154, groundY: 198,
    svg: `<ellipse class="garden-shadow" cx="120" cy="200" rx="40" ry="3.5"/>
      <path class="garden-pot" d="M90 164 L150 164 L144.5 198 L95.5 198 Z"/>
      <path class="garden-pot-shade" d="M136 164 L150 164 L144.5 198 L133 198 Z"/>
      <path class="garden-soil" d="M91 159 Q120 146 149 159 Z"/>`,
    rim: `<rect class="garden-pot-rim" x="86" y="156" width="68" height="9" rx="3"/>
      <rect class="garden-pot-hi" x="90" y="158" width="38" height="1.6" rx=".8"/>`,
  },
  bonsai: {
    baseY: 167, rimTop: 170, left: 60, right: 180, groundY: 199,
    svg: `<ellipse class="garden-shadow" cx="120" cy="201" rx="66" ry="3.5"/>
      <rect class="garden-pot-foot" x="76" y="192" width="13" height="7" rx="1.5"/>
      <rect class="garden-pot-foot" x="151" y="192" width="13" height="7" rx="1.5"/>
      <path class="garden-pot" d="M63 176 L177 176 L170 194 L70 194 Z"/>
      <path class="garden-pot-shade" d="M150 176 L177 176 L170 194 L148 194 Z"/>
      <rect class="garden-pot-band" x="70" y="183" width="100" height="1.4" rx=".7"/>
      <path class="garden-soil" d="M66 171.5 Q120 158 174 171.5 Z"/>`,
    rim: `<rect class="garden-pot-rim" x="60" y="170" width="120" height="7" rx="2.5"/>
      <rect class="garden-pot-hi" x="66" y="171.6" width="62" height="1.4" rx=".7"/>`,
  },
};
// Soil surface height at x (the soil is a quadratic mound peeking over the rim).
function soilY(potKey, x) {
  const [x0, w, y0, k] = potKey === 'nursery' ? [91, 58, 159, 26] : [66, 108, 171.5, 27];
  const t = Math.max(0, Math.min(1, (x - x0) / w));
  return y0 - k * t * (1 - t);
}

// Visible area per stage (keeps the tiny early stages from looking lost in a big frame).
const VIEWS = { 0: '50 78 140 128.3', 1: '50 78 140 128.3', 2: '40 60 160 146.7' };
const FULL_VIEW = '0 0 240 220';

// Hand-crafted tree templates. x is relative to the pot centre, y relative to the soil (negative = up).
// Pads: a = branch anchor on the trunk, p = foliage pad centre, s = pad size.
const TREES = {
  3: { w: [8, 2.5], trunk: [[0, 0], [-8, -18], [6, -38], [-4, -58], [2, -74]],
    pads: [{ a: [-6, -22], p: [-32, -34], s: 15 }, { a: [5, -40], p: [28, -52], s: 14 }, { a: [2, -74], p: [2, -82], s: 17 }] },
  4: { w: [13, 3.5], trunk: [[0, 0], [-12, -18], [4, -40], [-8, -62], [0, -82]], roots: true,
    pads: [{ a: [-10, -20], p: [-44, -28], s: 19 }, { a: [3, -42], p: [38, -52], s: 18 }, { a: [-6, -62], p: [-32, -72], s: 15 }, { a: [0, -82], p: [0, -91], s: 21 }] },
  5: { w: [18, 4], trunk: [[0, 0], [-16, -16], [6, -38], [-10, -62], [2, -86], [0, -100]], roots: true, moss: 1,
    pads: [{ a: [-14, -18], p: [-58, -26], s: 22 }, { a: [5, -40], p: [50, -48], s: 21 }, { a: [-9, -62], p: [-42, -73], s: 18 },
      { a: [1, -84], p: [32, -93], s: 16 }, { a: [0, -100], p: [0, -109], s: 24 }] },
  6: { w: [19, 4], trunk: [[0, 0], [-16, -16], [6, -38], [-10, -62], [2, -86], [0, -100]], roots: true, moss: 1,
    pads: [{ a: [-14, -18], p: [-60, -26], s: 24 }, { a: [5, -40], p: [52, -48], s: 23 }, { a: [-9, -62], p: [-44, -74], s: 20 },
      { a: [1, -84], p: [34, -94], s: 18 }, { a: [0, -100], p: [0, -111], s: 26 }] },
  7: { w: [25, 5], trunk: [[0, 0], [-20, -14], [8, -34], [-14, -58], [6, -82], [-4, -104]], roots: true, moss: 2, lantern: -78,
    jin: [[[8, -36], [22, -54], [30, -72]], [[22, -54], [14, -68]]],
    pads: [{ a: [-18, -16], p: [-66, -24], s: 24 }, { a: [7, -36], p: [60, -30], s: 19 }, { a: [-13, -58], p: [-52, -69], s: 21 },
      { a: [6, -80], p: [46, -92], s: 22 }, { a: [-4, -100], p: [-36, -110], s: 17 }, { a: [-4, -104], p: [-4, -116], s: 27 }] },
};
// Sapling leaves: [x, y, angle°, length]
const SAPLING = {
  stem: [[0, 0], [2, -14], [-3, -28], [1, -44]],
  leaves: [[2, -14, -22, 7], [1, -16, -160, 6.5], [-3, -28, -158, 8], [-2, -30, -28, 7], [1, -44, -150, 8], [1, -44, -30, 8], [1, -45, -88, 9]],
};

// Catmull-Rom spline through points, sampled `per` times per segment.
function spline(pts, per = 6) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Tapered limb drawn as round-capped segments of decreasing width.
function limb(pts, w0, w1, cls, per = 6) {
  const s = spline(pts, per);
  let d = '';
  for (let i = 0; i < s.length - 1; i++) {
    const w = lerp(w0, w1, i / (s.length - 1));
    d += `<path d="M${f(s[i][0])} ${f(s[i][1])}L${f(s[i + 1][0])} ${f(s[i + 1][1])}" stroke-width="${f(w)}"/>`;
  }
  return `<g class="${cls}" fill="none" stroke-linecap="round">${d}</g>`;
}

function barkHighlight(pts, w0, w1) {
  const s = spline(pts, 6);
  const d = s.map((p, i) => `${i ? 'L' : 'M'}${f(p[0] - lerp(w0, w1, i / (s.length - 1)) * 0.24)} ${f(p[1])}`).join('');
  return `<path class="garden-bark" d="${d}" stroke-width="${f(Math.max(1, w0 * 0.16))}" fill="none" stroke-linecap="round"/>`;
}

// Cloud-like foliage pad (geometry only; consumes a fixed amount of randomness).
function makePad(rng, cx, cy, s, side) {
  const n = 4 + Math.floor(rng() * 3);
  const bumps = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI + ((i + 0.5) / n) * Math.PI + (rng() - 0.5) * 0.3;
    bumps.push({ x: cx + Math.cos(a) * s * 0.72, y: cy + Math.sin(a) * s * 0.34, r: s * (0.36 + rng() * 0.14) });
  }
  const flowers = [];
  for (let i = 0; i < 6; i++) flowers.push({ x: cx + (rng() * 2 - 1) * s * 0.74, y: cy - s * 0.14 + (rng() * 2 - 1) * s * 0.3 });
  return { cx, cy, s, side, bumps, flowers, tint: rng() < 0.5 ? 'a' : 'b', delay: f(rng() * 4) };
}

function flowerSVG(x, y, kind, big) {
  if (kind === 'berry') return `<circle class="garden-berry" cx="${f(x)}" cy="${f(y)}" r="${big ? 2.3 : 2}"/>`;
  const r = big ? 3 : 2.5;
  return `<circle class="garden-flower" cx="${f(x)}" cy="${f(y)}" r="${r}"/><circle class="garden-flower-c" cx="${f(x)}" cy="${f(y)}" r="${f(r * 0.36)}"/>`;
}

function padSVG(p, { flowerKind, flowerCount, snow }) {
  const origin = `transform-origin:${f(p.cx)}px ${f(p.cy)}px`;
  let inner = `<ellipse class="garden-leaf-d" cx="${f(p.cx)}" cy="${f(p.cy + p.s * 0.05)}" rx="${f(p.s)}" ry="${f(p.s * 0.42)}"/>`;
  inner += p.bumps.map(b => `<circle class="garden-leaf-d" cx="${f(b.x)}" cy="${f(b.y)}" r="${f(b.r)}"/>`).join('');
  inner += p.bumps.map(b => `<circle class="garden-leaf-l" cx="${f(b.x - b.r * 0.18)}" cy="${f(b.y - b.r * 0.24)}" r="${f(b.r * 0.62)}"/>`).join('');
  if (flowerKind && flowerCount) inner += p.flowers.slice(0, flowerCount).map(fl => flowerSVG(fl.x, fl.y, flowerKind, flowerCount > 3)).join('');
  if (snow) inner += p.bumps.filter(b => b.y < p.cy).map(b => `<ellipse class="garden-snow" cx="${f(b.x - b.r * 0.1)}" cy="${f(b.y - b.r * 0.72)}" rx="${f(b.r * 0.66)}" ry="${f(b.r * 0.26)}"/>`).join('');
  return `<g class="garden-pad garden-tint-${p.tint}" style="--side:${p.side};${origin}">
    <g class="garden-pad-in" style="animation-delay:-${p.delay}s;${origin}">${inner}</g></g>`;
}

function lanternSVG(x, g, winter) {
  return `<g class="garden-lantern">
    <circle class="garden-moss" cx="${f(x - 7)}" cy="${f(g - 1)}" r="2.6"/><circle class="garden-moss-l" cx="${f(x + 7)}" cy="${f(g - 1)}" r="2.2"/>
    <rect class="garden-stone-d" x="${f(x - 6)}" y="${f(g - 3)}" width="12" height="3" rx="1"/>
    <rect class="garden-stone" x="${f(x - 2.2)}" y="${f(g - 12)}" width="4.4" height="9.5"/>
    <rect class="garden-stone-d" x="${f(x - 5.5)}" y="${f(g - 14)}" width="11" height="2.4" rx=".8"/>
    <rect class="garden-stone" x="${f(x - 4)}" y="${f(g - 21)}" width="8" height="7.2"/>
    <rect class="garden-lantern-light" x="${f(x - 2)}" y="${f(g - 19.4)}" width="4" height="4"/>
    <path class="garden-stone-d" d="M${f(x - 9.5)} ${f(g - 20.6)} Q${f(x)} ${f(g - 28)} ${f(x + 9.5)} ${f(g - 20.6)} Z"/>
    <circle class="garden-stone" cx="${f(x)}" cy="${f(g - 27.6)}" r="1.9"/>
    ${winter ? `<path class="garden-snow-line" d="M${f(x - 7.5)} ${f(g - 22.2)} Q${f(x)} ${f(g - 28.6)} ${f(x + 7.5)} ${f(g - 22.2)}"/>` : ''}
  </g>`;
}

function sparkleSVG(x, y, r, delay) {
  const d = `M${f(x)} ${f(y - r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}Q${f(x)} ${f(y)} ${f(x)} ${f(y + r)}Q${f(x)} ${f(y)} ${f(x - r)} ${f(y)}Q${f(x)} ${f(y)} ${f(x)} ${f(y - r)}Z`;
  return `<path class="garden-sparkle" d="${d}" style="animation-delay:${delay}s;transform-origin:${f(x)}px ${f(y)}px"/>`;
}

const DROP_PATH = 'M0 -6.5C2.6 -2.6 4.2 -0.4 4.2 1.8A4.2 4.2 0 0 1 -4.2 1.8C-4.2 -0.4 -2.6 -2.6 0 -6.5Z';

// Watering can that tilts and pours onto the soil (only visible while .garden-watering is set).
function canSVG(pot) {
  const sx = pot.right - 18, sy = pot.baseY;
  const ox = sx + 23, oy = sy - 36;
  const drops = [0, 1, 2, 3].map(i => `<circle class="garden-pour" cx="${f(sx + (i % 2 ? 1.2 : -1))}" cy="${f(oy + 2)}" r="1.7" style="animation-delay:${0.45 + i * 0.16}s"/>`).join('');
  return `<g class="garden-can-wrap" aria-hidden="true">
    <g transform="translate(${f(ox)} ${f(oy)})"><g class="garden-can">
      <path class="garden-can-handle" d="M5 -8 Q17 -15 12 5" fill="none"/>
      <path class="garden-can-body" d="M-9 2 L-22 -6 L-21 -8.4 L-8 -2 Z"/>
      <ellipse class="garden-can-body" cx="-22" cy="-7.4" rx="1.8" ry="3" transform="rotate(-30 -22 -7.4)"/>
      <rect class="garden-can-body" x="-10" y="-8" width="20" height="16" rx="3.5"/>
      <rect class="garden-can-hi" x="-7" y="-5.5" width="4" height="10" rx="2"/>
    </g></g>${drops}</g>`;
}

// Falling petals / autumn leaves / snow inside the given box.
function fallingSVG(kind, count, box, groundY, rng) {
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = lerp(box.x0, box.x1, rng()), y = lerp(box.y0, box.y0 + (box.y1 - box.y0) * 0.6, rng());
    const dx = (rng() - 0.3) * 30, dy = groundY - y + 2;
    const dur = f(6 + rng() * 5), delay = f(rng() * dur);
    const shape = kind === 'snow'
      ? `<circle cx="${f(x)}" cy="${f(y)}" r="${f(1.1 + rng() * 0.8)}"/>`
      : `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${kind === 'leaf' ? 2.6 : 2.2}" ry="${kind === 'leaf' ? 1.5 : 1.3}"/>`;
    out += `<g class="garden-fall garden-fall-${kind}" style="--dx:${f(dx)}px;--dy:${f(dy)}px;animation-duration:${dur}s;animation-delay:-${delay}s">${shape}</g>`;
  }
  return out;
}

// Full SVG markup for a bonsai. Pure: same inputs → same markup.
export function bonsaiSVG({ stage = 0, health = 'fresh', season = 'summer', seed = 1, size = 'small', label = '' } = {}) {
  stage = clampStage(stage);
  const leafy = stage >= 2;
  const potKey = stage <= 2 ? 'nursery' : 'bonsai';
  const pot = POTS[potKey];
  const cx = 120, by = pot.baseY;
  const mir = seed & 1 ? 1 : -1;                                   // which way the tree leans
  const rng = mulberry32((seed ^ Math.imul(stage + 1, 2654435761)) >>> 0);
  const fx = rng2 => (x, j = 0) => cx + (x + (rng2() - 0.5) * j) * mir;
  const X = fx(rng);
  const Y = y => by + y;
  const wilted = health === 'wilted';
  const winter = leafy && season === 'winter';

  let back = '', plant = '', front = '', box = { x0: 100, x1: 140, y0: by - 16, y1: by };

  if (stage === 0) {
    // A seed peeking out of the soil.
    plant = `<g class="garden-seed-g">
      <ellipse class="garden-seed" cx="${cx + 2 * mir}" cy="${by - 0.6}" rx="5.4" ry="3.6" transform="rotate(${-18 * mir} ${cx + 2 * mir} ${by - 0.6})"/>
      <path class="garden-seed-hi" d="M${cx + 2 * mir - 2.6} ${by - 2.4} q2 -1.4 4.4 -0.6" fill="none"/>
      ${health === 'happy' ? `<path class="garden-stem" d="M${cx + 3 * mir} ${by - 3.6} q${mir} -3 ${-1.2 * mir} -5" fill="none" stroke-width="1.4"/>` : ''}
    </g>`;
    if (wilted) front += `<path class="garden-crack" d="M${cx - 15} ${by + 0.8} l3.5 -1.3 l3 1 M${cx + 9} ${by + 0.8} l3 -1.2 l3.5 0.9" fill="none"/>`;
  } else if (stage === 1) {
    // Sprout: a stem with two seed leaves.
    const tx = cx + 1.5 * mir, ty = by - 18;
    const coty = (side, rot) => `<g class="garden-coty" style="--side:${side};transform-origin:${f(tx)}px ${f(ty)}px">
      <ellipse class="garden-sprout-leaf" cx="${f(tx + side * 6.4)}" cy="${f(ty - 1.6)}" rx="6.6" ry="3.4" transform="rotate(${rot} ${f(tx + side * 6.4)} ${f(ty - 1.6)})"/>
      <path class="garden-sprout-vein" d="M${f(tx + side * 1.5)} ${f(ty - 0.6)} L${f(tx + side * 10)} ${f(ty - 2.6)}" fill="none"/></g>`;
    plant = `<g class="garden-sprout">
      <path class="garden-stem" d="M${cx} ${by + 1} Q${cx - 2 * mir} ${by - 9} ${f(tx)} ${f(ty)}" fill="none" stroke-width="2.2"/>
      ${coty(-1, 12)}${coty(1, -12)}
      <ellipse class="garden-sprout-bud" cx="${f(tx)}" cy="${f(ty - 3)}" rx="1.6" ry="2.6"/></g>`;
    box = { x0: cx - 18, x1: cx + 18, y0: ty - 8, y1: by };
  } else if (stage === 2) {
    // Sapling: a thin stem with individual leaves.
    const pts = SAPLING.stem.map(([x, y], i) => [i ? X(x, 3) : X(x), Y(y)]);
    plant += limb([[pts[0][0], by + 2], ...pts.slice(1)], 3.2, 1.5, 'garden-trunk');
    const showBlossom = season === 'spring' && !wilted;
    SAPLING.leaves.forEach(([x, y, ang, len], i) => {
      const lx = X(x), ly = Y(y);
      const a = mir === 1 ? ang : 180 - ang;
      const c = Math.cos(a * Math.PI / 180);
      const side = Math.abs(c) < 0.26 ? 0 : Math.sign(c);
      const L = len * (0.9 + rng() * 0.2);
      // outer g droops (CSS), middle g places the leaf, inner path flutters around its base (0,0)
      plant += `<g class="garden-leafg garden-tint-${i % 2 ? 'b' : 'a'}" style="--side:${side};transform-origin:${f(lx)}px ${f(ly)}px">
        <g transform="translate(${f(lx)} ${f(ly)}) rotate(${f(a)})"><path class="garden-leaf" style="animation-delay:-${f(rng() * 4)}s" d="M0 0Q${f(L / 2)} ${f(-L * 0.36)} ${f(L)} 0Q${f(L / 2)} ${f(L * 0.36)} 0 0Z"/></g></g>`;
    });
    if (showBlossom) plant += flowerSVG(X(1) - 3 * mir, Y(-50), 'flower', false) + flowerSVG(X(-3) + 5 * mir, Y(-33), 'flower', false);
    box = { x0: cx - 20, x1: cx + 20, y0: by - 56, y1: by - 10 };
  } else {
    // Real bonsai stages.
    const t = TREES[stage];
    const trunk = t.trunk.map(([x, y], i) => [i ? X(x, 4) : X(x), Y(y)]);
    trunk[0][1] = by + 2;
    const topY = t.trunk[t.trunk.length - 1][1];
    const wAt = y => lerp(t.w[0], t.w[1], Math.max(0, Math.min(1, y / topY)));

    if (t.roots) {                                                // nebari: surface roots
      const w = t.w[0];
      [[-1, 1.5], [1, 1.25], [-1, 0.75]].forEach(([s, k]) => {
        plant += limb([[cx + s * w * 0.25, by + 0.5], [cx + s * w * (0.6 + 0.6 * k), by + 2.4]], w * 0.42 * k, 1.2, 'garden-trunk', 3);
      });
    }
    plant += limb(trunk, t.w[0], t.w[1], 'garden-trunk', 7);
    if (t.w[0] >= 12) plant += barkHighlight(trunk, t.w[0], t.w[1]);
    if (t.jin) t.jin.forEach((pts, i) => { plant += limb(pts.map(([x, y]) => [X(x), Y(y)]), i ? 2 : 3.4, 1.1, 'garden-jin', 5); });

    const pads = t.pads.map(pd => {
      const px = X(pd.p[0], 6), py = Y(pd.p[1]) + (rng() - 0.5) * 6, s = pd.s * (0.92 + rng() * 0.16);
      const ax = X(pd.a[0]), ay = Y(pd.a[1]);
      const rel = (px - cx) * 1;
      const side = Math.abs(rel) < 8 ? 0 : Math.sign(rel);
      return { pd, ax, ay, pad: makePad(rng, px, py, s, side) };
    });
    // branches first so the pads hide their tips
    for (const { pd, ax, ay, pad } of pads) {
      if (pd.a[0] === pd.p[0] && Math.abs(pd.a[1] - pd.p[1]) < 14) continue;     // apex sits on the trunk
      const mx = (ax + pad.cx) / 2, my = (ay + pad.cy) / 2 - 5;
      plant += limb([[ax, ay], [mx, my], [pad.cx, pad.cy + pad.s * 0.12]], Math.max(1.6, wAt(pd.a[1]) * 0.45), 1.3, 'garden-trunk', 5);
    }
    let flowerKind = null, flowerCount = 0;
    if (!wilted) {
      if (stage >= 6) { flowerKind = season === 'autumn' ? 'berry' : 'flower'; flowerCount = 6; }
      else if (season === 'spring') { flowerKind = 'flower'; flowerCount = 3; }
    }
    plant += `<g class="garden-canopy">${pads.map(({ pad }) => padSVG(pad, { flowerKind, flowerCount, snow: winter })).join('')}</g>`;

    box = {
      x0: Math.min(...pads.map(p => p.pad.cx - p.pad.s)), x1: Math.max(...pads.map(p => p.pad.cx + p.pad.s)),
      y0: Math.min(...pads.map(p => p.pad.cy - p.pad.s * 0.8)), y1: Math.max(...pads.map(p => p.pad.cy + p.pad.s * 0.4)),
    };

    if (t.moss) {                                                  // moss on the soil
      const spots = t.moss === 2 ? [-42, -34, -25, 20, 30, 38, 44] : [-38, -29, 26, 36];
      front += spots.map((x, i) => {
        const mx = cx + x * mir + (rng() - 0.5) * 3;
        return `<circle class="${i % 2 ? 'garden-moss-l' : 'garden-moss'}" cx="${f(mx)}" cy="${f(soilY(potKey, mx) + 0.2)}" r="${f(2.2 + rng() * 1.6)}"/>`;
      }).join('');
    }
    if (t.lantern) back += lanternSVG(cx + t.lantern * mir, pot.groundY + 1, season === 'winter');
  }

  // fallen leaves when wilted
  if (wilted && leafy) {
    front += [[-30, 20], [18, -25], [38, 50]].map(([x, r]) => {
      const lx = cx + x * mir * (potKey === 'nursery' ? 0.45 : 1), ly = soilY(potKey, lx) + 0.4;
      return `<ellipse class="garden-fallen" cx="${f(lx)}" cy="${f(ly)}" rx="3" ry="1.3" transform="rotate(${r} ${f(lx)} ${f(ly)})"/>`;
    }).join('');
  }

  // snow on the pot rim
  const rimSnow = winter && stage >= 3 ? `<rect class="garden-snow" x="${pot.left + 4}" y="${pot.rimTop - 1}" width="${pot.right - pot.left - 8}" height="1.8" rx=".9"/>` : '';

  // falling particles
  const prng = mulberry32((seed + stage * 7919) >>> 0);
  const n = size === 'large' ? 7 : 4;
  let fall = '';
  const fallBox = { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1 };
  if (season === 'spring' && stage >= 2 && !wilted) fall = fallingSVG('petal', n, fallBox, pot.rimTop, prng);
  else if (season === 'summer' && stage >= 6 && !wilted) fall = fallingSVG('petal', n - 1, fallBox, pot.rimTop, prng);
  else if (season === 'autumn' && stage >= 3) fall = fallingSVG('leaf', n, fallBox, pot.rimTop, prng);
  else if (season === 'winter' && stage >= 2) fall = fallingSVG('snow', n + 2, { ...fallBox, y0: Math.max(12, fallBox.y0 - 20) }, pot.rimTop, prng);

  // health extras
  let extras = '';
  if (health === 'happy') {
    const pts = [[box.x0 - 4, box.y0 + 4, 4.2], [box.x1 + 4, box.y0 + 10, 3.4], [box.x1 - 2, box.y1 - 2, 2.8], [box.x0 + 6, box.y1 + 2, 3]];
    extras += pts.map(([x, y, r], i) => sparkleSVG(x, y, r, f(i * 0.45))).join('');
  } else {
    extras += `<g class="garden-drop-hint" transform="translate(${pot.right + 8} ${pot.rimTop - 18})"><path class="garden-drop" d="${DROP_PATH}"/></g>`;
  }

  const view = VIEWS[stage] || FULL_VIEW;
  const cls = ['garden-svg', `garden-st${stage}`, `garden-${health}`, leafy ? `garden-${season}` : ''].filter(Boolean).join(' ');
  return `<svg class="${cls}" viewBox="${view}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMax meet">
  ${back}
  ${pot.svg}
  <g class="garden-plant" style="transform-origin:${cx}px ${by}px">${plant}</g>
  ${front}
  ${pot.rim}
  ${rimSnow}
  <g class="garden-fx" aria-hidden="true">${fall}${extras}</g>
  ${canSVG(pot)}
</svg>`;
}

// ---------------------------------------------------------------- state → model
// stageOverride: show an earlier stage (used while watering, before the tree visibly grows).
function stateModel(stageOverride = null) {
  const s = getState();
  const goal = goalOf(s.settings);
  const k = dayKey();
  const points = growthPoints(s.days, goal);
  const real = stageFor(points, s.garden?.stageSeen);
  const stage = stageOverride == null ? real : Math.min(real, clampStage(stageOverride));
  const ls = liveStreak();
  const todayXP = Number(s.days?.[k]?.xp) || 0;
  const goalToday = todayXP >= goal || ls.doneToday;
  const hadGoalBefore = (s.streak?.best || 0) > 0 || Object.entries(s.days || {}).some(([d, v]) => d < k && (Number(v?.xp) || 0) >= goal);
  return {
    day: k, goal, points, stage, todayXP,
    health: healthFor({ goalToday, streakCount: ls.count, hadGoalBefore }),
    season: seasonFor(new Date().getMonth()),
    seed: hashSeed(s.createdAt || 'hibi'),
    next: nextStageInfo(points, stage),
  };
}

export function currentStage(s = getState()) {
  return stageFor(growthPoints(s.days, goalOf(s.settings)), s.garden?.stageSeen);
}

// ---------------------------------------------------------------- achievements
registerAchievements([
  { id: 'garden-3', icon: '🌳', name: 'Green thumb', desc: 'Grow your bonsai into a young tree', test: s => currentStage(s) >= 3 },
  { id: 'garden-5', icon: '🪴', name: 'Bonsai keeper', desc: 'Grow your seed into a full bonsai', test: s => currentStage(s) >= 5 },
  { id: 'garden-7', icon: '🏮', name: 'Ancient roots', desc: 'Grow an ancient bonsai', test: s => currentStage(s) >= 7 },
]);

// ---------------------------------------------------------------- text
const STATUS = {
  happy: { icon: '✓', text: 'Watered today ✓' },
  thirsty: { icon: '💧', text: 'Thirsty — reach today\'s goal to water it 💧' },
  wilted: { icon: '🥀', text: 'Wilting — your streak lapsed. Reach today\'s goal to revive it 💧' },
  fresh: { icon: '💧', text: 'Reach today\'s goal to water it 💧' },
};
const HEALTH_WORD = { happy: 'watered and happy', thirsty: 'thirsty', wilted: 'wilting', fresh: 'waiting for water' };

function ariaLabel(m, health) {
  const st = STAGES[m.stage];
  return `Your bonsai: ${st.en} (${st.jp}), ${HEALTH_WORD[health]}.${m.stage >= 2 ? ` ${SEASONS[m.season].en}.` : ''}`;
}

function statusText(m) {
  if (m.health === 'fresh' && m.stage === 0) return 'Reach today\'s goal to water your seed 💧';
  return STATUS[m.health].text;
}

function smallHTML(m, health) {
  const st = STAGES[m.stage];
  return `
    <h2 class="card-title">Bonsai <small class="muted" lang="ja">盆栽</small></h2>
    <a class="garden-tree" href="#/progress" aria-label="${esc(ariaLabel(m, health))} Open details on the Progress page.">
      ${bonsaiSVG({ stage: m.stage, health, season: m.season, seed: m.seed, size: 'small', label: ariaLabel(m, health) })}
    </a>
    <div class="garden-name-sm"><b>${esc(st.en)}</b> · <span lang="ja">${esc(st.jp)}</span></div>
    <p class="garden-status garden-status-${m.health} small">${esc(statusText(m))}</p>`;
}

function largeHTML(m, health, rulesOpen) {
  const st = STAGES[m.stage], se = SEASONS[m.season];
  const nx = m.next, ns = nx ? STAGES[nx.stage] : null;
  const pips = STAGES.map((_, i) => `<i class="${i < m.stage ? 'done' : i === m.stage ? 'on' : ''}"></i>`).join('');
  const xpLeft = Math.max(0, m.goal - m.todayXP);
  return `
    <h2 class="card-title">Bonsai garden <small class="muted" lang="ja">盆栽</small></h2>
    <div class="garden-body">
      <div class="garden-tree garden-tree-lg">
        ${bonsaiSVG({ stage: m.stage, health, season: m.season, seed: m.seed, size: 'large', label: ariaLabel(m, health) })}
      </div>
      <div class="garden-info">
        <p class="eyebrow">Stage ${m.stage + 1} of ${STAGES.length}${m.stage >= 2 ? ` · <span lang="ja">${esc(se.jp)}</span> ${esc(se.en)}` : ''}</p>
        <div class="garden-name"><span class="garden-jp" lang="ja">${esc(st.jp)}</span><span class="garden-kana" lang="ja">${esc(st.kana)}</span></div>
        <div class="garden-en">${esc(st.en)} · <i>${esc(st.romaji)}</i></div>
        <div class="garden-pips" aria-hidden="true">${pips}</div>
        ${nx ? `
          <div class="garden-next">
            <div class="bar" role="progressbar" aria-label="Growth toward ${esc(ns.en)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(nx.pct * 100)}"><i style="width:${(nx.pct * 100).toFixed(1)}%"></i></div>
            <small class="muted"><b>${nx.need}</b> more goal day${nx.need === 1 ? '' : 's'} to grow into <span lang="ja">${esc(ns.jp)}</span> · ${esc(ns.en)}</small>
          </div>` : `<p class="garden-next muted small">Fully grown — keep it watered and healthy! 🏮</p>`}
        <p class="garden-status garden-status-${m.health}">${esc(statusText(m))}
          ${m.health !== 'happy' ? `<small class="muted">${m.todayXP} / ${m.goal} XP today · ${xpLeft} to go</small>` : ''}</p>
        <small class="muted">${m.points} goal day${m.points === 1 ? '' : 's'} so far</small>
      </div>
    </div>
    <details class="garden-rules" ${rulesOpen ? 'open' : ''}>
      <summary>How your bonsai grows</summary>
      <ul>
        <li>Every day you reach your daily goal (<b>${m.goal} XP</b>) is a <b>goal day</b>. Each goal day helps the bonsai grow — growth is never lost.</li>
        <li>Reaching the goal waters it 💧. Until then it gets thirsty.</li>
        <li>If your streak breaks, the bonsai wilts 🥀 — but it recovers as soon as you reach today's goal. A streak freeze 🧊 keeps it from wilting.</li>
        <li>It follows the seasons: blossoms in spring, deep green in summer, red leaves in autumn and snow in winter.</li>
      </ul>
      <ol class="garden-stages">
        ${STAGES.map((s, i) => `
          <li class="${i === m.stage ? 'on' : i < m.stage ? 'done' : ''}">
            <span class="garden-stages-jp" lang="ja">${esc(s.jp)}</span>
            <span class="garden-stages-en"><b>${esc(s.en)}</b><small class="muted"><span lang="ja">${esc(s.kana)}</span> · ${esc(s.romaji)}</small></span>
            <small class="garden-stages-days muted">${s.min === 0 ? 'start' : `${s.min} day${s.min === 1 ? '' : 's'}`}</small>
          </li>`).join('')}
      </ol>
    </details>`;
}

// ---------------------------------------------------------------- widget runtime
// Watering request: { day, prev: health before the goal, from: stage shown before the goal (or null) }.
const instances = new Set();
let pendingWater = null;           // goal reached while no widget was on screen (e.g. inside a study session)
let unsubStore = null, tick = null;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const overlayOpen = () => { const ov = document.getElementById('overlay'); return !!ov && !ov.hidden; };

function signature(m, size) {
  return [m.day, m.stage, m.health, m.season, m.seed, size === 'large' ? `${m.points}|${m.todayXP}|${m.goal}` : ''].join('|');
}

// health / stage: temporary overrides used by the watering animation.
function draw(inst, { health = null, stage = null, revive = false } = {}) {
  const m = stateModel(stage);
  const h = health || m.health;
  const det = inst.el.querySelector('details.garden-rules');
  const rulesOpen = det ? det.open : m.points < 3;
  inst.el.innerHTML = inst.size === 'large' ? largeHTML(m, h, rulesOpen) : smallHTML(m, h);
  inst.sig = health || stage != null ? '' : signature(m, inst.size);
  if (revive) inst.el.querySelector('.garden-svg')?.classList.add('garden-revive');
  return m;
}

function prune() {
  for (const inst of [...instances]) {
    if (inst.el.isConnected) continue;
    inst.io?.disconnect();
    inst.timers.forEach(clearTimeout);
    instances.delete(inst);
  }
  if (!instances.size) {
    unsubStore?.(); unsubStore = null;
    clearInterval(tick); tick = null;
  }
}

// Re-draw widgets whose content changed (new data, sync, day rollover).
function refresh() {
  prune();
  if (!instances.size || overlayOpen()) return;
  // Runs inside store.save() listeners: never let a drawing error break the caller's save.
  try {
    let m = null;
    for (const inst of instances) {
      if (inst.animating || inst.holding) continue;
      m ||= stateModel();
      if (signature(m, inst.size) !== inst.sig) draw(inst);
    }
  } catch (e) { console.error('garden', e); }
}

// Toast + confetti once when the bonsai reaches a new stage; also unlocks garden achievements.
function celebrateGrowth() {
  const s = getState();
  const g = (s.garden && typeof s.garden === 'object') ? s.garden : (s.garden = {});
  const stage = currentStage(s);
  if (typeof g.stageSeen !== 'number') {                         // first run: remember silently
    g.stageSeen = stage; g.updatedAt = Date.now();
    save();
  } else if (stage > g.stageSeen) {
    g.stageSeen = stage; g.updatedAt = Date.now();
    save();
    const st = STAGES[stage];
    confetti(110);
    toast(`<b>Your bonsai grew! 🌱</b><br>It is now <span lang="ja">${esc(st.jp)}</span> · ${esc(st.en)}`, { icon: '🌱', timeout: 5000, cls: 'gold' });
  }
  checkAchievements();
}

// Watering can pours on the tree as it looked before the goal, then it perks up (and grows, if it reached a new stage).
function playWater(inst) {
  const w = inst.wantWater;
  if (!w || !inst.el.isConnected) return;
  if (inst.io && !inst.visible) return;                          // wait until it scrolls into view
  inst.wantWater = null;
  inst.holding = false;
  const finish = () => { if (inst.afterWater) { inst.afterWater = false; celebrateGrowth(); } };
  if (w.day !== dayKey() || reducedMotion() || overlayOpen()) { draw(inst); finish(); return; }
  inst.animating = true;
  draw(inst, { health: w.prev, stage: w.from });
  inst.el.querySelector('.garden-svg')?.classList.add('garden-watering');
  inst.timers.push(setTimeout(() => {
    inst.animating = false;
    if (!inst.el.isConnected) return;
    draw(inst, { revive: true });
    inst.timers.push(setTimeout(finish, 400));
  }, 1700));
}

// Health just before the goal was met (to show the tree being watered from that state).
// Called from the 'goal' event, i.e. after gamify already bumped the streak for today.
function healthBeforeGoal() {
  const s = getState();
  const goal = goalOf(s.settings), k = dayKey();
  if ((s.streak?.current || 0) > 1) return 'thirsty';
  const before = Object.entries(s.days || {}).some(([d, v]) => d < k && (Number(v?.xp) || 0) >= goal);
  return before ? 'wilted' : 'fresh';
}

// Stage the tree showed just before today's goal was met. If the garden has never recorded a stageSeen
// (first goal ever, reached before the widget had a chance to remember it), remember that "before" stage now,
// so celebrateGrowth() still announces this growth instead of recording it silently.
function stageBeforeGoal() {
  const s = getState();
  const goal = goalOf(s.settings);
  const points = growthPoints(s.days, goal);
  const todayCounts = (Number(s.days?.[dayKey()]?.xp) || 0) >= goal;
  const g = (s.garden && typeof s.garden === 'object') ? s.garden : (s.garden = {});
  const before = stageForPoints(Math.max(0, points - (todayCounts ? 1 : 0)));
  if (typeof g.stageSeen !== 'number') { g.stageSeen = before; g.updatedAt = Date.now(); }   // addXP saves right after
  return stageFor(points - (todayCounts ? 1 : 0), g.stageSeen);
}

on('goal', () => {
  // Fired inside addXP before it saves: capture the "before" picture now.
  const w = { day: dayKey(), prev: healthBeforeGoal(), from: stageBeforeGoal() };
  prune();
  if (!instances.size || overlayOpen() || document.hidden) { pendingWater = w; return; }
  // Hold on-screen widgets so the save() that follows doesn't flash the watered tree before the animation.
  for (const inst of instances) { inst.wantWater = w; inst.holding = inst.visible; }
  setTimeout(() => {
    for (const inst of instances) { playWater(inst); inst.holding = false; }
    setTimeout(celebrateGrowth, 2100);
  }, 0);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    prune();
    if (pendingWater && instances.size && !overlayOpen()) {      // goal reached while the app was in the background
      const w = pendingWater;
      pendingWater = null;
      for (const inst of instances) { inst.wantWater = w; playWater(inst); }
      setTimeout(celebrateGrowth, 2100);
    }
    refresh();
  });
}

export function mountGarden(el, { size = 'small' } = {}) {
  if (!el) return;
  prune();
  const inst = { el, size: size === 'large' ? 'large' : 'small', sig: '', wantWater: null, visible: false, io: null,
    timers: [], animating: false, holding: false, afterWater: false };
  el.hidden = false;
  el.classList.add('garden', `garden-${inst.size}`);
  try {
    draw(inst);
  } catch (e) {
    console.error('garden', e);
    el.hidden = true;
    return;
  }
  instances.add(inst);
  unsubStore ||= subscribe(refresh);
  tick ||= setInterval(refresh, 60_000);                         // day rollover while the app stays open

  // Goal reached while we weren't on screen → water it as soon as the widget is visible.
  if (pendingWater) {
    if (pendingWater.day === dayKey()) inst.wantWater = pendingWater;
    pendingWater = null;
  }
  if (typeof IntersectionObserver === 'function') {
    inst.io = new IntersectionObserver(entries => {
      inst.visible = entries.some(e => e.isIntersecting);
      if (inst.visible) playWater(inst);
    }, { threshold: 0.35 });
    inst.io.observe(el);
  } else {
    inst.visible = true;
    inst.timers.push(setTimeout(() => playWater(inst), 300));
  }
  // Growth toast: right away, or once the watering animation has shown the tree growing.
  inst.timers.push(setTimeout(() => {
    if (!el.isConnected || overlayOpen()) return;
    if (inst.animating || (inst.wantWater && inst.visible)) inst.afterWater = true;
    else celebrateGrowth();
  }, 900));
}
