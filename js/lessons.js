// Guided learning path: introduces one kana row at a time.
import { getState, save } from './store.js';
import { LEARN_PATH, charsForRows, rowsFor } from './data/kana.js';
import { dueChars } from './gamify.js';
import { startPractice } from './views/practice.js';
import { shuffle } from './ui.js';

export function learnedRows(script) {
  return getState().learned.filter(x => x.startsWith(script + ':')).map(x => x.slice(2));
}

export function nextLesson(script) {
  const done = new Set(learnedRows(script));
  const row = LEARN_PATH.find(r => !done.has(r));
  if (!row) return null;
  const chars = charsForRows(script, [row]);
  return { script, row, chars, index: LEARN_PATH.indexOf(row), total: LEARN_PATH.length };
}

// Which script should the home screen suggest? Hiragana first, then katakana.
export function suggestedScript() {
  return nextLesson('h') ? 'h' : 'k';
}

export function startLesson(script, onDone) {
  const lesson = nextLesson(script);
  if (!lesson) return false;
  const previous = charsForRows(script, learnedRows(script));
  const mixIn = shuffle(previous).slice(0, 6);
  startPractice({
    script,
    chars: [...lesson.chars, ...mixIn],
    intro: lesson.chars,
    mode: 'learn',
    length: Math.max(10, lesson.chars.length * 3),
    title: 'Lesson',
    lesson: true,
    onComplete: () => {
      const key = `${script}:${lesson.row}`;
      const st = getState();
      if (!st.learned.includes(key)) st.learned.push(key); // saved by the caller
    },
    onFinish: onDone,
  });
  return true;
}

export function startReview(script = null) {
  const due = dueChars(script);
  if (!due.length) return false;
  startPractice({
    script: script || due[0].script,
    chars: due,
    mode: 'mix',
    length: Math.min(30, Math.max(10, due.length)),
    title: 'Review',
  });
  return true;
}

export function rowPreview(script, rowId) {
  return rowsFor(script).find(r => r.id === rowId)?.cells.filter(Boolean).map(c => c.char).join(' ') || '';
}
