# Khandan (خواندن) — Persian Reading & Practice App

A minimalist, reading-only Progressive Web App for learning **Persian (Farsi)** — designed for beginners who want approachable reading passages alongside a structured vocabulary bank and a full Persian verb conjugation studio.

## What's Inside
- **Reading (`خواندن`)**
  - **12 built-in graded starter stories** (offline-ready on day one).
  - **Persian News (via `api/feed.js`)**: BBC Persian, DW Persian, Radio Farda, Radio Zamaneh, and VOA Persian.
  - **Beginner-friendly Wikimedia sources**:
    - **Persian Wikipedia** (`fa.wikipedia.org`) — concise opening intros on everyday topics (animals, birds, seasons, food, astronomy, history, cities, tech).
    - **Persian Wikibooks** (`fa.wikibooks.org`) — pulls from simple educational pages including **Wikijunior (`ویکی‌کودک`)** and **Recipes (`ویکی‌آشپزی`)**.
    - **Persian Wikisource** (`fa.wikisource.org`) — short classic selections (*Golestan of Sa'di*, *Kalila wa Dimna*, etc.).
    - **Persian Wikiquote** (`fa.wikiquote.org`) — proverbs (`ضرب‌المثل`) and concise quotes.
  - **Tap any word** for instant English or Hindi meaning (MyMemory + Wiktionary Persian definitions) + audio + Save to My Words.
  - **Listen mode** (`▶ Listen`) using your device's Persian voice or the built-in backup TTS endpoint (`api/tts.js`).
  - **Font switcher**: Vazirmatn (clear modern), Noto Naskh Arabic, Amiri, or Noto Nastaliq.
- **Practice (`تمرین`)**
  - **Vocabulary (`واژگان`)**: 681 curated words across 15 categories (*Animals, Birds, Food & Drink, Modern & Tech, Pronouns & Questions, Adjectives & Opposites, Time & Calendar, Family & People, Body & Health, Home & Objects, Nature & Weather, Colors & Numbers, Places & Travel, Clothing, Connectors & Adverbs*). Includes a **daily refreshing batch** (`Today's Mix`), **Flashcards**, **4-choice Quiz**, **pronunciation/meaning toggles**, and a **+ Random word** button querying Persian Wiktionary.
  - **Verbs & Forms (`فعل‌ها`)**: 119 verified Persian verbs across 6 groups (*Core Irregular, Daily & Motion, Mind & Speech, Making & Home, Compound Verbs, Classic & Literary*) with a **Grammar Guide**, **Stem Quiz**, and an **8-tense Conjugation Drawer** (*Present, Simple Past, Imperfect, Present Perfect, Past Perfect, Future, Subjunctive, Imperative*) with Affirmative/Negative toggle and audio.

## Deploy to GitHub + Vercel (free, works on iPad & phone)
1. Unzip `khandan-farsi.zip`.
2. Create a new repository on [github.com](https://github.com) and upload everything **inside** the `khandan-farsi` folder (keeping the `api`, `data`, and `icons` folders).
3. On [vercel.com](https://vercel.com), import that repository and click **Deploy**.
4. Open the `https://` URL in Safari (iPad/iPhone: Share → **Add to Home Screen**) or Chrome/Edge (Install app).

## Run locally on your computer
With Node.js 18 or newer:
```bash
cd khandan-farsi
node server.js
```
Then open `http://localhost:3000`.

## Notes
- After editing files in the future, bump `CACHE = 'khandan-v1'` in `sw.js` to `'khandan-v2'` so installed copies drop cached files.
- `api/tts.js` uses Google Translate's unofficial TTS endpoint (`tl=fa`) as a fallback when no local Persian voice is installed.
- `api/feed.js` displays only publisher headlines and short summaries with links back to each original site.
