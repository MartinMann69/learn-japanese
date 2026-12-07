# Hibi · 日々 — learn Japanese a little every day

A small web app for learning Japanese that runs on **PC and phone**. You can install it like a normal app, it works **offline**, and it is hosted for free on **GitHub Pages**.

**Live app:** https://martinmann69.github.io/learn-japanese/ (once GitHub Pages is turned on, see below)

## What's inside

| Tab | What it does |
| --- | --- |
| **Home** | Daily goal ring, streak 🔥, level, "continue learning", review, quick 10, kana of the day, proverb of the day, this week's chart |
| **Kana** | Hiragana & katakana chart (basic, dakuten, combinations). Each cell is coloured by how well you know it. Select rows and practise in 6 modes |
| **Materials** | Add PDFs from your teacher and read them in the app (PDF.js viewer, remembers your page, notes, tags, "studied today" for XP) |
| **Progress** | Level & rank, stats, activity heatmap, mastery per group, tricky characters, achievements |
| **Settings** | Daily goal, session length, sound/voice, theme, install help, backup/restore progress |

### Practice modes
- **Recognise** — see あ, pick "a"
- **Recall** — see "a", pick あ
- **Type** — type the romaji (accepts alternatives like *si/shi*, *tu/tsu*)
- **Listen** — hear it (Japanese text-to-speech), pick the kana
- **Write** — draw it from memory on a grid, then compare and grade yourself (optional trace guide)
- **Mixed** — a bit of everything

**Learn path:** guided lessons introduce one row at a time (あ row → か row → …), show each new character, then quiz you while mixing in what you already know.

**Spaced repetition:** every character has a mastery level (New → Mastered). Characters come back for **Review** right when you're about to forget them. Wrong answers come back again a few questions later in the same session.

### Motivation 🎯
- XP for every answer, combo bonus, session & perfect-session bonus
- Daily XP goal with streak; **streak freezes** (earn one every 7 days) save your streak if you miss a day
- Levels with Japanese ranks (入門 Newcomer → 先生 Sensei)
- 29 achievements, confetti, sounds, haptics
- Activity heatmap and weekly chart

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
Progress is stored in each browser. Use **Settings → Download backup** on one device and **Load backup** on the other.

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
