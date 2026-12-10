// XP, levels, streaks, achievements and spaced repetition.
import { getState, save, dayKey, daysBetween } from './store.js';
import { CHARS, CHAR_BY_ID } from './data/kana.js';

// ---------------- events ----------------
const handlers = {};
export function on(evt, fn) { (handlers[evt] ||= []).push(fn); return () => { handlers[evt] = handlers[evt].filter(f => f !== fn); }; }
function emit(evt, data) { (handlers[evt] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }

// Report learning activity so quests, garden etc. can react. See docs/ARCHITECTURE.md for types:
//   activity('answer',  { kind, correct })                       kind: kana|vocab|kanji|reading|speak|speed
//   activity('session', { kind, questions, correct, perfect })
//   activity('lesson',  { kind })            activity('card-created', { source })
//   activity('pdf-study')                    activity('homework-done')
//   activity('speed-score', { score, mode }) activity('kanji-written', { score })
const SELF_COUNTED = new Set(['kana', 'kanji', 'vocab']); // these views bump stats.sessions themselves
export function activity(type, data = {}) {
  if (type === 'session' && !SELF_COUNTED.has(data.kind) && data.questions > 0) {
    const st = getState().stats;
    st.sessions++;
    if (data.perfect) st.perfectSessions++;
    save();
    checkAchievements();
  }
  emit('activity', { type, ...data });
}

// ---------------- levels ----------------
// XP needed to go from level L to L+1 grows slowly: 50, 75, 100, ...
export function xpToNext(level) { return 50 + 25 * (level - 1); }

export function levelInfo(xp = getState().stats.xp) {
  let level = 1, rest = xp;
  while (rest >= xpToNext(level)) { rest -= xpToNext(level); level++; }
  return { level, into: rest, need: xpToNext(level), title: rankTitle(level) };
}

const RANKS = [
  [1,  '入門', 'Newcomer'],
  [3,  '初心者', 'Beginner'],
  [6,  '見習い', 'Apprentice'],
  [10, '学生', 'Student'],
  [15, '中級', 'Intermediate'],
  [20, '上級', 'Advanced'],
  [30, '先輩', 'Senpai'],
  [40, '達人', 'Expert'],
  [55, '師範', 'Master'],
  [75, '先生', 'Sensei'],
];
export function rankTitle(level) {
  let r = RANKS[0];
  for (const rank of RANKS) if (level >= rank[0]) r = rank;
  return { jp: r[1], en: r[2] };
}

// ---------------- XP & streak ----------------
export function addXP(amount, reason = '') {
  if (amount <= 0) return;
  const s = getState();
  const before = levelInfo(s.stats.xp).level;
  const k = dayKey();
  const day = (s.days[k] ||= { xp: 0, answered: 0, correct: 0 });
  day.xp += amount;
  s.stats.xp += amount;

  checkGoal();
  const after = levelInfo(s.stats.xp).level;
  if (after > before) emit('levelup', { level: after, title: rankTitle(after) });
  emit('xp', { amount, reason });
  save();
}

// Count today for the streak once today's XP reaches the goal. Decided from the streak itself (not from "XP before
// vs after"), so it also works after the goal was lowered (settings, sync) or XP arrived through a sync merge.
// Fires at most once per day (bumpStreak sets lastDay). Does not save — the caller does.
export function checkGoal() {
  const s = getState(), k = dayKey();
  if ((s.days[k]?.xp || 0) >= s.settings.dailyGoal && s.streak.lastDay !== k) {
    bumpStreak(k);
    emit('goal', { streak: s.streak.current });
    return true;
  }
  return false;
}

function bumpStreak(todayKey) {
  const st = getState().streak;
  if (st.lastDay === todayKey) return;
  if (!st.lastDay) {
    st.current = 1;
  } else {
    const gap = daysBetween(st.lastDay, todayKey);
    const missed = gap - 1;
    if (gap === 1) st.current += 1;
    else if (missed > 0 && missed <= st.freezes) {
      st.freezes -= missed;
      st.current += 1;
      emit('freezeUsed', { used: missed });
    } else st.current = 1;
  }
  st.lastDay = todayKey;
  st.best = Math.max(st.best, st.current);
  if (st.current % 7 === 0 && st.freezes < 2) {
    st.freezes += 1;
    emit('freezeEarned', { freezes: st.freezes });
  }
}

// Streak as it should be displayed right now (it may have lapsed).
export function liveStreak() {
  const st = getState().streak;
  if (!st.lastDay) return { count: 0, doneToday: false, atRisk: false };
  const gap = daysBetween(st.lastDay, dayKey());
  if (gap === 0) return { count: st.current, doneToday: true, atRisk: false };
  if (gap - 1 <= st.freezes) return { count: st.current, doneToday: false, atRisk: true };
  return { count: 0, doneToday: false, atRisk: false };
}

// ---------------- spaced repetition ----------------
// Leitner boxes 0..6. Box 0 = never answered correctly.
const INTERVALS_H = [0, 0.25, 4, 24, 72, 168, 504]; // hours until next review
export const MASTERY_LABELS = ['New', 'Seen', 'Learning', 'Familiar', 'Good', 'Strong', 'Mastered'];

export function srsFor(id) {
  return getState().srs[id] || { box: 0, due: 0, seen: 0, correct: 0, wrong: 0, lastSeen: 0 };
}

export function recordAnswer(id, correct, ms = 0) {
  const s = getState();
  const r = (s.srs[id] ||= { box: 0, due: 0, seen: 0, correct: 0, wrong: 0, lastSeen: 0 });
  r.seen++;
  r.lastSeen = Date.now();
  if (correct) {
    r.correct++;
    // Only move up once the review is actually due (cramming doesn't over-promote).
    if (r.box === 0 || Date.now() >= r.due - 60_000) r.box = Math.min(6, r.box + 1);
  } else {
    r.wrong++;
    r.box = Math.max(r.box > 0 ? 1 : 0, r.box - 2);
  }
  r.due = Date.now() + INTERVALS_H[r.box] * 3600_000;
  if (ms) r.avgMs = r.avgMs ? Math.round(r.avgMs * 0.7 + ms * 0.3) : ms;

  const k = dayKey();
  const day = (s.days[k] ||= { xp: 0, answered: 0, correct: 0 });
  day.answered++;
  s.stats.answered++;
  if (correct) { day.correct++; s.stats.correct++; }
}

export function dueChars(script = null) {
  const s = getState(), now = Date.now();
  return Object.entries(s.srs)
    .filter(([id, r]) => r.seen > 0 && r.due <= now && (!script || id.startsWith(script + ':')) && CHAR_BY_ID[id])
    .map(([id]) => CHAR_BY_ID[id]);
}

export function masteryPercent(script, filter = () => true) {
  const list = CHARS[script].filter(filter);
  if (!list.length) return 0;
  const sum = list.reduce((a, c) => a + srsFor(c.id).box, 0);
  return Math.round((sum / (list.length * 6)) * 100);
}

// ---------------- achievements ----------------
const allBasic = (script, minBox) => CHARS[script].filter(c => c.group === 'basic').every(c => srsFor(c.id).box >= minBox);
const allChars = (script, minBox) => CHARS[script].every(c => srsFor(c.id).box >= minBox);

export const ACHIEVEMENTS = [
  { id: 'first-steps', icon: '👣', name: 'First steps', desc: 'Finish your first practice session', test: s => s.stats.sessions >= 1 },
  { id: 'lesson-1', icon: '🌱', name: 'Seedling', desc: 'Complete your first Learn lesson', test: s => s.stats.lessonsDone >= 1 },
  { id: 'lesson-10', icon: '🌿', name: 'Growing', desc: 'Complete 10 Learn lessons', test: s => s.stats.lessonsDone >= 10 },
  { id: 'correct-100', icon: '💯', name: 'Hundred', desc: 'Answer 100 questions correctly', test: s => s.stats.correct >= 100 },
  { id: 'correct-1000', icon: '🏯', name: 'Thousand', desc: 'Answer 1,000 questions correctly', test: s => s.stats.correct >= 1000 },
  { id: 'correct-5000', icon: '🗻', name: 'Mount Fuji', desc: 'Answer 5,000 questions correctly', test: s => s.stats.correct >= 5000 },
  { id: 'perfect', icon: '✨', name: 'Flawless', desc: 'Finish a session with no mistakes', test: s => s.stats.perfectSessions >= 1 },
  { id: 'perfect-10', icon: '💎', name: 'Precision', desc: 'Finish 10 perfect sessions', test: s => s.stats.perfectSessions >= 10 },
  { id: 'combo-15', icon: '🔥', name: 'On fire', desc: 'Get a 15-answer combo', test: s => s.stats.bestCombo >= 15 },
  { id: 'combo-50', icon: '☄️', name: 'Unstoppable', desc: 'Get a 50-answer combo', test: s => s.stats.bestCombo >= 50 },
  { id: 'streak-3', icon: '📅', name: 'Habit forming', desc: 'Reach a 3-day streak', test: s => s.streak.best >= 3 },
  { id: 'streak-7', icon: '🗓️', name: 'One week', desc: 'Reach a 7-day streak', test: s => s.streak.best >= 7 },
  { id: 'streak-30', icon: '🌙', name: 'One month', desc: 'Reach a 30-day streak', test: s => s.streak.best >= 30 },
  { id: 'streak-100', icon: '🎌', name: 'Hundred days', desc: 'Reach a 100-day streak', test: s => s.streak.best >= 100 },
  { id: 'hira-basic', icon: 'あ', name: 'Hiragana reader', desc: 'Get every basic hiragana to “Familiar”', test: () => allBasic('h', 3) },
  { id: 'kata-basic', icon: 'ア', name: 'Katakana reader', desc: 'Get every basic katakana to “Familiar”', test: () => allBasic('k', 3) },
  { id: 'hira-all', icon: '🌸', name: 'Hiragana master', desc: 'Get every hiragana (incl. combos) to “Strong”', test: () => allChars('h', 5) },
  { id: 'kata-all', icon: '🎋', name: 'Katakana master', desc: 'Get every katakana (incl. combos) to “Strong”', test: () => allChars('k', 5) },
  { id: 'writer', icon: '🖌️', name: 'Calligrapher', desc: 'Practise writing 50 characters', test: s => s.stats.writingDone >= 50 },
  { id: 'listener', icon: '👂', name: 'Good ears', desc: '100 correct listening answers', test: s => s.stats.listeningCorrect >= 100 },
  { id: 'typist', icon: '⌨️', name: 'Typist', desc: '200 correct typed answers', test: s => s.stats.typingCorrect >= 200 },
  { id: 'pdf-1', icon: '📄', name: 'Homework', desc: 'Add a PDF from your teacher', test: s => s.stats.pdfsAdded >= 1 },
  { id: 'pdf-study-10', icon: '📚', name: 'Bookworm', desc: 'Study your materials on 10 occasions', test: s => s.stats.pdfStudySessions >= 10 },
  { id: 'level-5', icon: '⭐', name: 'Level 5', desc: 'Reach level 5', test: s => levelInfo(s.stats.xp).level >= 5 },
  { id: 'level-10', icon: '🌟', name: 'Level 10', desc: 'Reach level 10', test: s => levelInfo(s.stats.xp).level >= 10 },
  { id: 'level-25', icon: '👑', name: 'Level 25', desc: 'Reach level 25', test: s => levelInfo(s.stats.xp).level >= 25 },
  { id: 'night-owl', icon: '🦉', name: 'Night owl', desc: 'Practise after 11 pm', test: (s, ctx) => ctx?.sessionDone && new Date().getHours() >= 23 },
  { id: 'early-bird', icon: '🐦', name: 'Early bird', desc: 'Practise before 7 am', test: (s, ctx) => ctx?.sessionDone && new Date().getHours() < 7 },
  { id: 'speedy', icon: '⚡', name: 'Lightning', desc: 'Average under 1.5 s per answer in a 20+ question session', test: (s, ctx) => ctx?.sessionDone && ctx.questions >= 20 && ctx.avgMs > 0 && ctx.avgMs < 1500 && (ctx.timed == null || ctx.timed >= 20) },
];

// Feature modules add their own achievements at import time.
export function registerAchievements(list) {
  for (const a of list) if (!ACHIEVEMENTS.some(x => x.id === a.id)) ACHIEVEMENTS.push(a);
}

export function checkAchievements(ctx = null) {
  const s = getState();
  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    if (s.achievements[a.id]) continue;
    try {
      if (a.test(s, ctx)) { s.achievements[a.id] = Date.now(); unlocked.push(a); }
    } catch { /* ignore */ }
  }
  if (unlocked.length) {
    save();
    unlocked.forEach(a => emit('achievement', a));
  }
  return unlocked;
}
