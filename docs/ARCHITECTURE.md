# Hibi — architecture & module contracts

Plain HTML/CSS/JS (ES modules), **no build step, no npm packages**. Served as static files by GitHub Pages. Must work on phones (touch, 360px wide) and desktop (mouse/keyboard), in light and dark mode, offline after first load.

## Core modules (shared — treat as read-only unless you own them)

| File | What it gives you |
| --- | --- |
| `js/store.js` | `getState()`, `save()`, `update(fn)`, `subscribe(fn)`, `dayKey(date?)` → `'YYYY-MM-DD'` (local), `daysBetween(a,b)`, `today()`, `replaceState(obj)`, `defaults()` |
| `js/gamify.js` | `addXP(n, reason)`, `recordAnswer(srsId, correct, ms?)` (spaced repetition + stats + per-day counters), `srsFor(srsId)` → `{box 0..6, due, seen, correct, wrong, lastSeen}`, `MASTERY_LABELS`, `levelInfo()`, `liveStreak()` → `{count, doneToday, atRisk}`, `checkAchievements(ctx?)`, `registerAchievements([...])`, `on(evt, fn)` (returns unsubscribe), `activity(type, data)` |
| `js/ui.js` | `$`, `$$`, `esc(str)` (**always escape user text**), `shuffle`, `toast(html, {icon})`, `modal(html)` → `{el, close}`, `confirmDialog(msg, {ok, danger})` → Promise<bool>, `confetti()`, `sfx.correct/wrong/combo/levelup/done()`, `buzz()`, `speak(text, rate?)` (Japanese TTS), `canSpeak()` |
| `js/overlay.js` | `openSession({confirmClose, onClose, closeText})` → full-screen study session (Esc / ✕ / back button close it; see file header), `continueButton(session, onGo)` |
| `js/cards.js` | Flashcards: built-in decks (from `js/data/vocab.js`) + user decks. `listDecks()`, `getDeck(id)`, `createDeck(name, extra)`, `deckForPdf(pdfId, name)`, `renameDeck`, `deleteDeck`, `getCards(deckId)`, `allCards()`, `getCard(id)`, `addCard(deckId, {front, reading, romaji, back, notes, imageId})`, `updateCard`, `deleteCard`, `dueCards(deckIds?)`, `newCards(deckId)`, `deckProgress(deckId)`, `srsKey(card)` → `'c:'+id`, `saveImage(blob)` → imageId, `getImageURL(imageId)` |
| `js/db.js` | IndexedDB: PDFs (`listFiles`, `getMeta`, `getBlob`, `updateMeta`…) and card images (`saveImage`, `getImage`, `deleteImage`) |
| `js/data/kana.js` | `CHARS.h/k`, `ALL_CHARS`, `CHAR_BY_ID`, `rowsFor`, `charsForRows`, `LEARN_PATH` |
| `js/lessons.js` | `learnedRows(script)` → row ids the user has been taught, `nextLesson`, `startLesson`, `startReview` |
| `js/views/practice.js` | Kana practice engine (`startPractice`, `MODES`) |
| `js/strokes.js` | KanjiVG stroke data, animator, handwriting scoring (see below; also exports `scoreStrokes`, `preloadStrokes`, `userDrawingSVG`, `KANJIVG_CREDIT`) |
| `js/kanaguide.js` | Kana workbook page (`renderKanaPage`, `openKanaPage`), tracing worksheet (`openTracing`), guide cards (`openGuideCard`), lesson intro snippet (`introHTML`/`wireIntro`); content in `js/data/kana-extras-h.js` / `-k.js` |
| `js/kanawords.js` | Words reading practice (`startWordReading`, `wordsAvailable`, `wordPool`) |
| `js/sync.js` | Gist sync; pure `mergeStates(a, b)`, `isSyncConnected()`, `syncNow()` |

### Routing
Hash routes `#/name/param…`. `js/app.js` maps names to view modules. Each view exports `render(root, params)` (may return a cleanup function) and optionally `summary()` → short string for the Study hub card. `root` is a fresh `<div class="view view-NAME">` each time; re-render by calling your own draw function, not `render` again (listeners on `root` would stack).

Routes: `home kana study vocab kanji reading speak speed materials homework progress settings`.

### State
`getState()` is one object persisted to localStorage (and synced across devices by `js/sync.js`). Each feature owns **one top-level key** and only writes there (plus `srs`, `stats`, `days` through gamify helpers):

| Key | Owner |
| --- | --- |
| `decks`, `cards`, `deleted` | `js/cards.js` |
| `homework` | `js/homework.js` / `js/views/homework.js` |
| `quests` | `js/quests.js` |
| `speed` | `js/views/speed.js` |
| `reading` | `js/views/reading.js` |
| `speak` | `js/views/speak.js` |
| `kanji` | `js/views/kanji.js` |
| `garden` | `js/garden.js` |

Rules for sync-friendliness: records that can be edited on two devices carry `updatedAt` (ms). Deleting a record writes `state.deleted[id] = Date.now()`. Never store large blobs in state (images/PDFs go to IndexedDB). Call `save()` after mutating.

**SRS id prefixes** (keys in `state.srs`): kana `h:あ` / `k:ア`, cards `c:<cardId>`, kanji `kj:<kanji>`, reading sentences `rd:<sentenceId>`.

Feature state shapes: `kanji = { learnedGroups: [], added: { [kanji]: ts }, written, lessons }`, `homework[id].xpGiven` (sync keeps it true once paid), `speed = { best: {mode: n}, history: {mode: [{score, at}]}, games, updatedAt }`, `quests` (see quests.js `mergeQuests`), `settings.changedAt/updatedAt` are written by sync.js (ignore them elsewhere).

**Sync counters:** `state.sync.ctr[deviceId]` (owned by js/sync.js) holds per-device grow-only counters so XP, day XP and sessions earned on two devices add up after a merge (`mergeStates(a, b, { device })`). Other modules keep using `addXP`/`recordAnswer`; don't write `state.sync`.

**Other shared helpers added in review:** `gamify.checkGoal()` (re-evaluate today's goal, e.g. after changing the daily goal), `ui.modalOpen()` / `closeAllModals()` (route changes close dialogs), `cards.addCard()` returns `null` for unknown/built-in deck ids. Homework records carry `doneChangedAt`; repo PDF records carry per-field edit times `at{field}`.

**Session counters:** kana, kanji and vocab update `stats.sessions/perfectSessions` themselves; for every other kind `activity('session', …)` does it centrally in gamify.js.

### Activity events
Every learning feature reports what happens via `activity(type, data)` from gamify; quests/garden listen with `on('activity', e => …)` where `e = { type, ...data }`.

| type | data |
| --- | --- |
| `answer` | `{ kind, correct }` — kind ∈ `kana vocab kanji reading speak speed` |
| `session` | `{ kind, questions, correct, perfect }` |
| `lesson` | `{ kind }` |
| `card-created` | `{ source: 'user' \| 'pdf' }` |
| `pdf-study` | `{}` |
| `homework-done` | `{}` |
| `speed-score` | `{ score, mode }` |
| `kanji-written` | `{ score }` |
| `speak` | `{ correct }` |

Kana tracing reports `answer { kind: 'kana', mode: 'write' }`; the Words reading mode reports `answer { kind: 'kana', mode: 'words' }` and `session { kind: 'reading-words' }`.

XP guidelines (keep the economy balanced; daily goals are 10/30/60/100 XP): **1 XP per correct answer** (+1 when combo ≥ 10), writing/speaking 2 XP, session complete +5, perfect +5, homework done +10, PDF study +10, quest reward 5–15. Use `addXP()`; it handles streaks, levels and toasts.

### Widget slots (mount functions)
| Function | Where |
| --- | --- |
| `quests.js` → `initQuests()`, `mountQuests(el, {compact})` | boot; Home (compact), Study hub (full) |
| `garden.js` → `mountGarden(el, {size: 'small'\|'large'})` | Home (small), Progress (large) |
| `homework.js` → `initHomework()`, `mountHomeworkSummary(el)` | boot; Home |
| `sync.js` → `initSync()`, `renderSyncSettings(el)` | boot; Settings |

`el` is an empty `<section class="card …">`. Set `el.hidden = true` if there is nothing to show.

### Stroke data (`js/strokes.js`)
KanjiVG SVGs (CC BY-SA 3.0, credit "Stroke data: KanjiVG by Ulrich Apel") from `https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20250816/kanji/<5-digit lowercase hex>.svg` (e.g. あ → `03042.svg`, 日 → `065e5.svg`). Coordinates are in a 109×109 box. Cached offline by the service worker.

```js
loadStrokes(char)                      // → Promise<{ char, strokes: string[] /* path d, in order */, viewBox: '0 0 109 109' } | null>
strokeCount(char)                      // → Promise<number> (0 if unknown)
createStrokeAnimator(container, char, { speed = 1, showNumbers = true, loop = false })
                                       // → Promise<{ el, play(), stop(), reset(), showAll(), destroy() } | null>
scoreDrawing(char, userStrokes)        // userStrokes: Array<Array<{x, y}>> normalised to 0..1 of the drawing square
                                       // → Promise<{ score: 0..100, pass: boolean, expected: n, got: n,
                                       //            perStroke: [{ index, ok, issue? }], feedback: string } | null>
```

### Styling
Base styles and design tokens live in `css/app.css` (colours `--bg --surface --surface-2 --ink --muted --line --accent --accent-soft --indigo --indigo-soft --success --success-soft --danger --danger-soft --gold --gold-soft`, `--radius`, `--shadow`, fonts `--font-ui` / `--font-kana`). Reuse existing classes: `.card .card-title .section-title .btn(.primary|.secondary|.success|.danger|.ghost|.big|.small) .icon-btn .pill .tag .seg .seg-btn(.on) .toggle .bar .action-card .ac-icon .ac-body .cards-row .stats-grid .stat .q .q-card .kana-big .romaji-big .choices .choice(.correct|.wrong) .eyebrow .muted .small .empty-note .form .modal-title .modal-actions`. Each feature has its own stylesheet `css/features/<feature>.css` (already linked in `index.html`); prefix your classes to avoid clashes. Japanese text gets `lang="ja"` (uses the handwriting-style kana font).

### Offline
`sw.js` precaches every app file listed in `SHELL`. **If you add a new file, tell the integrator** (don't edit `sw.js` yourself).

### Testing
No system Node, but VS Code's bundled Node works:
`C:/Users/marti/AppData/Local/Temp/claude/s/993835350686/scratchpad/node.sh <args>` and `…/checkjs.sh [files]` (syntax check). Modules that touch `window`/`localStorage` at import time can't be imported in Node; test pure logic in a separate scratch script.
