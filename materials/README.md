# Materials synced to every device

PDFs in this folder show up in the app's **Materials** tab under "Synced from GitHub" on every device.

1. Copy the PDF into this folder, e.g. `materials/lesson-01.pdf`
2. Add an entry to `index.json`:

```json
{
  "materials": [
    { "file": "lesson-01.pdf", "title": "Lesson 1 – Greetings", "lesson": "Lesson 1", "added": "2026-12-07" }
  ]
}
```

3. Commit and push. The app picks it up next time it's opened.

⚠️ If the repository is public, these files are public too.
