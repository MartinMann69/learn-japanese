# Hibi · 日々 — learn Japanese a little every day

A small web app for learning Japanese that runs on **PC and phone**. You can install it like a normal app, it works **offline**, and it is hosted for free on **GitHub Pages**.

**Live app:** https://martinmann69.github.io/learn-japanese/ (once GitHub Pages is turned on, see below)

## What's inside

| Tab | What it does |
| --- | --- |
| **Home** | Daily goal ring, streak 🔥, level, daily quests, bonsai, homework due, kana & proverb of the day |
| **Kana** | Hiragana & katakana chart coloured by mastery. Tap a kana for its workbook page: how to pronounce, a memory hint with picture, example words with pictures, look-alikes, stroke order and a tracing sheet. Guided lessons, reviews, 6 practice modes and **Read words** |
| **Study** | Vocabulary flashcards (17 built-in decks + your own, paste a teacher's list), JLPT N5 kanji with stroke order, reading sentences with furigana, pronunciation practice with the mic, 60-second speed challenge, daily quests |
| **Materials** | Your teacher's PDFs (viewer, notes, "studied today" XP). Select text or ✂ snip a part of a page to make flashcards. Homework tracker with due dates and calendar export |
| **Progress** | Bonsai garden, level & rank, stats, activity heatmap, mastery, tricky characters, achievements |
| **Settings** (⚙ on phones) | Daily goal, sound/voice, theme, install help, **sync between devices** (private GitHub gist), backup/restore |

### Practice modes (kana)
Recognise (あ→a), Recall (a→あ), Type, Listen, Write (handwriting is checked automatically against the real stroke order), Mixed, plus **Read words** (real words made only of the kana you know).

### Motivation 🎯
XP, combos, levels with Japanese ranks, daily goal + streak with streak freezes, daily quests with a bonus chest, a weekly challenge, a bonsai that grows with your goal days (and wilts if you skip), 60+ achievements, speed-challenge high scores.

### Credits
Stroke order data: [KanjiVG](https://kanjivg.tagaini.net/) by Ulrich Apel (CC BY-SA 3.0). Kana memory hints and example words are original to this app.

## Turn on GitHub Pages (one time)

1. On GitHub open the repo → **Settings** → **Pages**
2. **Source:** *Deploy from a branch* → Branch **main**, folder **/ (root)** → **Save**
3. After a minute the app is live at `https://martinmann69.github.io/learn-japanese/`

Every push to `main` updates the app. Installed apps pick up the update automatically (you'll see "A new version is ready").

## Install on your devices
- **Android (Chrome):** open the link → menu ⋮ → *Install app* / *Add to Home screen*
- **iPhone (Safari):** open the link → Share ⬆️ → *Add to Home Screen*
- **PC (Chrome/Edge):** open the link → click the install icon in the address bar

## Your teacher's PDFs on every device

- **＋ Add PDF** in the app saves the file **on that device only** (works offline).
- To have a PDF on **all** devices: put it in [`materials/`](materials/) and add it to [`materials/index.json`](materials/index.json), then push. See [materials/README.md](materials/README.md).
  ⚠️ This repo is **public**, so anything in `materials/` is public too. Check with your teacher first.

## Progress between devices
Turn on **Settings → Sync between devices** on each device (one-time GitHub token, steps are explained in the app). Without sync you can use **Download backup** / **Load backup**. PDFs and snip pictures stay on the device they were added on.

## Run locally
No build step, it's plain HTML/CSS/JavaScript:

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. (The offline service worker is skipped on localhost; add `?sw` to the URL to test it.)

## Project layout
```
index.html             app shell
manifest.webmanifest   install info (name, icons)
sw.js                  service worker (offline cache)
css/app.css            all styles (light + dark)
js/app.js              routing, status chips, global events
js/store.js            saved state (localStorage)
js/gamify.js           XP, levels, streaks, achievements, spaced repetition
js/lessons.js          guided learn path & reviews
js/db.js               PDF storage (IndexedDB)
js/data/kana.js        all hiragana/katakana data
js/views/*.js          one file per tab + the practice screen
materials/             PDFs synced to every device
```
