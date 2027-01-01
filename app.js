import { VOCAB, VOCAB_CATEGORIES } from './data/vocab.js';
import { VERBS, VERB_GROUPS } from './data/verbs.js';
import { STARTERS } from './data/starters.js';

const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('kh.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kh.' + k, JSON.stringify(v)); } catch { /* storage full/blocked */ } },
};

const safeDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
const settings = {
  size: 23,
  rate: 0.9,
  voice: 'auto',
  gloss: 'en',
  font: 'vazirmatn',
  theme: safeDark ? 'dark' : 'light',
  ...store.get('settings', {}),
};

let data = store.get('articles', { day: '', items: [] });
let savedArticles = store.get('savedArticles', []);
let savedWords = store.get('savedWords', []);
let learnedVocab = new Set(store.get('learnedVocab', []));
let learnedVerbs = new Set(store.get('learnedVerbs', []));

let activeTab = 'read';
let practiceSub = 'vocab';
let filter = 'All';
let article = null;
let words = [];

const today = () => new Date().toLocaleDateString('en-CA');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = w => String(w || '')
  .replace(/[\u064B-\u065F\u0670\u0610-\u061A]/g, '')
  .replace(/[^\u0621-\u06D3\u06D5\u200cA-Za-z0-9\u06F0-\u06F9]/g, '')
  .replace(/^\u200c+|\u200c+$/g, '');

async function getJSON(url, ms = 9000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

const seededShuffle = (arr, seedStr) => {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rng = () => {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const shuffle = a => [...a].sort(() => Math.random() - 0.5);

/* ---------- Reading Sources (Beginner-Friendly Persian) ---------- */
const FA_WIKI = 'https://fa.wikipedia.org';
const FA_BOOKS = 'https://fa.wikibooks.org';
const FA_SOURCE = 'https://fa.wikisource.org';
const FA_QUOTE = 'https://fa.wikiquote.org';

const WIKI_TOPICS = [
  'گربه', 'سگ', 'اسب', 'شیر', 'آهو', 'گنجشک', 'کبوتر', 'طوطی', 'بلبل', 'جغد', 'عقاب', 'لک‌لک', 'پروانه', 'زنبور عسل',
  'چای', 'قهوه', 'نان', 'انار', 'سیب', 'پسته', 'زعفران', 'نوروز', 'بهار', 'پاییز', 'باران', 'برف', 'خورشید', 'ماه',
  'ستاره', 'رنگین‌کمان', 'رودخانه', 'دریاچه', 'کویر', 'جنگل', 'دوچرخه', 'قطار', 'کتابخانه', 'زبان فارسی', 'هوش مصنوعی',
];

const wikiApi = (base, p) =>
  getJSON(base + '/w/api.php?' + new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...p }));

function extractParagraphs(text, minLen = 35, maxWords = 260) {
  const out = [];
  let n = 0;
  for (const raw of String(text || '').split(/\n+/)) {
    const p = raw
      .replace(/\{[^{}]*\}|\[\d+\]/g, '')
      .replace(/\(\s*[;،,]*\s*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^=+\s*(منابع|جستارهای وابسته|پیوند به بیرون|پانویس|یادداشت)/.test(p)) break;
    if (p.startsWith('=') || p.length < minLen || !/[\u0600-\u06FF]/.test(p)) continue;
    out.push(p);
    n += p.split(/\s+/).length;
    if (n >= maxWords) break;
  }
  return out;
}

function estimateLevel(subject, body) {
  if (subject === 'Wikisource') return 'Classic';
  if (subject === 'Starter' || subject === 'Proverbs') return 'Easy';
  const text = body.join(' ');
  const sents = text.split(/[.!؟?]/).filter(s => s.trim().length > 5);
  const wordsCount = text.split(/\s+/).length;
  const avg = sents.length ? wordsCount / sents.length : 18;
  return avg <= 16 ? 'Easy' : 'Medium';
}

async function fetchPageExtract(base, pageid, extra, minLen = 35, minWords = 45, maxWords = 260) {
  const j = await wikiApi(base, {
    action: 'query',
    prop: 'extracts|info',
    explaintext: '1',
    exintro: base === FA_WIKI ? '1' : undefined,
    inprop: 'url',
    pageids: pageid,
  });
  const p = j.query?.pages?.[0];
  if (!p || !p.extract) return null;
  const body = extractParagraphs(p.extract, minLen, maxWords);
  const count = body.join(' ').split(/\s+/).filter(Boolean).length;
  if (count < minWords) return null;
  return {
    id: base + '#' + pageid,
    title: p.title,
    body,
    link: p.fullurl || '',
    ...extra,
    level: extra.level || estimateLevel(extra.subject, body),
  };
}

async function loadWikipedia(seen) {
  const picks = shuffle(WIKI_TOPICS).slice(0, 8);
  const res = await Promise.allSettled(picks.map(async q => {
    const j = await wikiApi(FA_WIKI, {
      action: 'query', list: 'search', srsearch: q, srlimit: '6', srnamespace: '0',
    });
    const list = (j.query?.search || []).filter(s => !seen.has(FA_WIKI + '#' + s.pageid));
    for (const s of list.slice(0, 2)) {
      const a = await fetchPageExtract(FA_WIKI, s.pageid, {
        subject: 'Wikipedia', source: 'Persian Wikipedia', licence: 'CC BY-SA',
      }, 35, 45, 240);
      if (a) return a;
    }
    return null;
  }));
  return res.map(r => r.value).filter(Boolean);
}

async function loadWikibooks() {
  const queries = shuffle(['ویکی‌کودک', 'ویکی‌آشپزی', 'ویکی‌کودک:حیوانات', 'ویکی‌کودک:نجوم', 'دستور پخت']).slice(0, 2);
  const out = [];
  for (const q of queries) {
    try {
      const j = await wikiApi(FA_BOOKS, {
        action: 'query', list: 'search', srsearch: q, srlimit: '15', srnamespace: '0',
      });
      const picks = shuffle(j.query?.search || []).slice(0, 4);
      const got = await Promise.allSettled(picks.map(s => fetchPageExtract(FA_BOOKS, s.pageid, {
        subject: 'Wikibooks',
        source: q.includes('کودک') ? 'Wikijunior Persian' : 'Wikibooks Persian',
        licence: 'CC BY-SA',
      }, 20, 35, 260)));
      out.push(...got.map(r => r.value).filter(Boolean));
    } catch { /* ignore individual query error */ }
  }
  return out.slice(0, 5);
}

async function loadWikisource() {
  const queries = shuffle(['گلستان سعدی حکایت', 'کلیله و دمنه باب', 'قابوس‌نامه', 'رباعیات خیام', 'حکایت مثنوی']).slice(0, 2);
  const out = [];
  for (const q of queries) {
    try {
      const j = await wikiApi(FA_SOURCE, {
        action: 'query', list: 'search', srsearch: q, srlimit: '15', srnamespace: '0',
      });
      const picks = shuffle(j.query?.search || []).slice(0, 4);
      const got = await Promise.allSettled(picks.map(s => fetchPageExtract(FA_SOURCE, s.pageid, {
        subject: 'Wikisource', source: 'Persian Wikisource', licence: 'Public Domain / CC BY-SA', level: 'Classic',
      }, 25, 40, 260)));
      out.push(...got.map(r => r.value).filter(Boolean));
    } catch { /* ignore */ }
  }
  return out.slice(0, 4);
}

async function loadWikiquote() {
  try {
    const j = await wikiApi(FA_QUOTE, {
      action: 'query', list: 'search', srsearch: 'ضرب‌المثل‌های فارسی', srlimit: '6', srnamespace: '0',
    });
    const picks = shuffle(j.query?.search || []).slice(0, 2);
    const got = await Promise.allSettled(picks.map(async s => {
      const j2 = await wikiApi(FA_QUOTE, {
        action: 'query', prop: 'extracts|info', explaintext: '1', inprop: 'url', pageids: s.pageid,
      });
      const p = j2.query?.pages?.[0];
      if (!p?.extract) return null;
      const lines = p.extract.split(/\n+/)
        .map(l => l.replace(/^[\s*•\-–]+/, '').trim())
        .filter(l => l.length >= 12 && l.length <= 160 && !l.startsWith('=') && /[\u0600-\u06FF]/.test(l));
      const sample = shuffle(lines).slice(0, 8);
      if (sample.length < 3) return null;
      return {
        id: FA_QUOTE + '#' + s.pageid + '-' + today(),
        title: p.title + ' (گزیده)',
        body: sample,
        link: p.fullurl || '',
        subject: 'Proverbs',
        source: 'Persian Wikiquote',
        licence: 'CC BY-SA',
        level: 'Easy',
      };
    }));
    return got.map(r => r.value).filter(Boolean);
  } catch {
    return [];
  }
}

async function loadNews() {
  const j = await getJSON('api/feed', 16000);
  return (j.items || []).map(i => {
    const body = [i.title, i.summary].filter((t, n, a) => t && a.indexOf(t) === n);
    return {
      id: i.link || i.title,
      title: i.title,
      body,
      link: i.link,
      source: i.source,
      subject: 'News',
      level: estimateLevel('News', body),
      date: i.date,
    };
  });
}

function allArticles() {
  return [...STARTERS, ...(data.items || [])];
}

let loading = false;
async function refresh() {
  if (loading) return;
  loading = true;
  $('status').textContent = 'Fetching fresh Persian articles…';
  $('refreshBtn').disabled = true;
  const seen = new Set(store.get('seen', []));
  const [w, b, s, q, n] = await Promise.allSettled([
    loadWikipedia(seen),
    loadWikibooks(),
    loadWikisource(),
    loadWikiquote(),
    loadNews(),
  ]);
  const wiki = w.status === 'fulfilled' ? w.value : [];
  const books = b.status === 'fulfilled' ? b.value : [];
  const source = s.status === 'fulfilled' ? s.value : [];
  const quotes = q.status === 'fulfilled' ? q.value : [];
  const news = n.status === 'fulfilled' ? n.value : [];
  const fresh = [...wiki, ...books, ...quotes, ...source, ...news];

  const missing = [
    !wiki.length && 'Wikipedia',
    !books.length && 'Wikibooks',
    !source.length && 'Wikisource',
    !quotes.length && 'Wikiquote',
    !news.length && 'news feeds',
  ].filter(Boolean);

  if (fresh.length) {
    const old = (data.items || []).filter(a =>
      (!wiki.length && a.subject === 'Wikipedia') ||
      (!books.length && a.subject === 'Wikibooks') ||
      (!source.length && a.subject === 'Wikisource') ||
      (!quotes.length && a.subject === 'Proverbs') ||
      (!news.length && a.subject === 'News')
    );
    data = { day: today(), items: [...fresh, ...old] };
    store.set('articles', data);
    store.set('seen', [...seen, ...wiki.map(a => a.id)].slice(-400));
    $('status').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${fresh.length} online items + ${STARTERS.length} starters` + (missing.length ? ` · unavailable: ${missing.join(', ')}` : '');
  } else {
    $('status').textContent = `Offline or sources unreachable — showing ${STARTERS.length} built-in starter texts.`;
  }
  loading = false;
  $('refreshBtn').disabled = false;
  renderList();
}

const daily = () => { if (data.day !== today()) refresh(); };

/* ---------- Views ---------- */
function showView(view) {
  stopListening(); closePop();
  $('readingView').hidden = !(view === 'list' || view === 'reader');
  $('practiceView').hidden = view !== 'practice';
  $('page').hidden = view !== 'page';
  if (view === 'list' || view === 'reader') {
    $('list').hidden = view !== 'list';
    $('reader').hidden = view !== 'reader';
  }
  $('dock').hidden = view !== 'reader';
  if (view !== 'reader') exitFull();
  scrollTo(0, 0);
}

function makeArticleCard(a) {
  const b = document.createElement('button');
  b.className = 'card';
  const wc = a.body.join(' ').split(/\s+/).filter(Boolean).length;
  const preview = a.body[a.subject === 'News' && a.body.length > 1 ? 1 : 0] || a.body[0] || '';
  b.innerHTML = `
    <div class="card-meta">
      <span><span class="card-src">${esc(a.subject)}</span> · ${esc(a.source)} · ${wc}w</span>
      <span class="badge ${esc(a.level || 'Easy')}">${esc(a.level || 'Easy')}</span>
    </div>
    <h3 lang="fa" dir="rtl">${esc(a.title)}</h3>
    <p lang="fa" dir="rtl">${esc(preview)}</p>`;
  b.onclick = () => openArticle(a);
  return b;
}

function renderList() {
  const items = allArticles();
  const order = ['All', 'Starter', 'Proverbs', 'Wikibooks', 'Wikipedia', 'News', 'Wikisource'];
  const present = new Set(items.map(a => a.subject));
  const subjects = order.filter(s => s === 'All' || present.has(s));
  if (!subjects.includes(filter)) filter = 'All';
  $('chips').replaceChildren(...subjects.map(s => {
    const b = document.createElement('button');
    b.className = 'pill' + (s === filter ? ' on' : '');
    b.textContent = s === 'All' ? `All (${items.length})` : s;
    b.onclick = () => { filter = s; renderList(); };
    return b;
  }));
  const filtered = items.filter(a => filter === 'All' || a.subject === filter);
  $('cards').replaceChildren(...filtered.map(makeArticleCard));
}

const wrapWords = text => text.split(/\s+/).filter(Boolean).map(t => `<span class="w">${esc(t)}</span>`).join(' ');

function openArticle(a) {
  article = a;
  showView('reader');
  $('title').innerHTML = wrapWords(a.title);
  $('body').innerHTML = a.body.map(p => `<p>${wrapWords(p)}</p>`).join('');
  words = [...$('body').querySelectorAll('.w')];
  const readMins = Math.max(1, Math.round(words.length / 75));
  $('meta').textContent = `${a.subject} · ${a.source} · ${a.level || 'Easy'} · ${words.length} words · ~${readMins} min reading · tap any word for meaning`;
  const orig = a.link && /^https?:/.test(a.link)
    ? ` · <a href="${esc(a.link)}" target="_blank" rel="noopener">Read original ↗</a>`
    : '';
  $('credit').innerHTML = (a.subject === 'News'
    ? `Headline and short summary from ${esc(a.source)}.`
    : `${esc(a.source)}${a.licence ? ` (${esc(a.licence)})` : ''}.`) + orig;
  $('save').textContent = savedArticles.some(s => s.id === a.id) ? '★ Saved' : '☆ Save';
}

/* ---------- Word Meanings (Tap-to-lookup) ---------- */
const meaningsCache = new Map(Object.entries(store.get('meanings', {})));
let currentWord = null;

const faStems = w => [...new Set([
  w,
  w.replace(/\u200c?(ها|های|هایی|ان|ات|تر|ترین)$/, ''),
  w.replace(/(م|ت|ش|مان|تان|شان)$/, ''),
  w.replace(/^می\u200c/, ''),
])].filter(x => x.length > 1);

async function translateFa(w) {
  const j = await getJSON('https://api.mymemory.translated.net/get?' + new URLSearchParams({
    q: w, langpair: 'fa|' + settings.gloss,
  }), 6000);
  const t = j.responseData?.translatedText;
  if (j.responseStatus != 200 || !t || t.trim() === w.trim()) throw new Error('none');
  return t;
}

async function dictFa(w) {
  for (const s of faStems(w)) {
    try {
      const j = await getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(s), 5000);
      const defs = Object.values(j).flat()
        .filter(e => e.language === 'Persian')
        .flatMap(e => e.definitions.map(d => ({
          pos: e.partOfSpeech,
          text: String(d.definition || '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').trim(),
        })))
        .filter(d => d.text)
        .slice(0, 3);
      if (defs.length) return { base: s, defs };
    } catch { /* try next stem */ }
  }
  throw new Error('none');
}

async function lookupWord(wRaw, el = null, hintGloss = '') {
  const w = clean(wRaw);
  if (!w) return;
  document.querySelector('.sel')?.classList.remove('sel');
  if (el) el.classList.add('sel');
  currentWord = { word: w, gloss: hintGloss };
  const mine = currentWord;
  $('word').textContent = w;
  $('pop').hidden = false;
  const key = settings.gloss + ':' + w;
  const found = meaningsCache.get(key) || (hintGloss ? { h: hintGloss } : {});

  const paint = busy => {
    if (currentWord !== mine) return;
    $('meaning').innerHTML =
      (found.h ? `<p><b>${esc(found.h)}</b> <small>(curated gloss)</small></p>` : '') +
      (found.t ? `<p><b>${esc(found.t)}</b> <small>(machine translation)</small></p>` : '') +
      (found.d ? `<p><small>Wiktionary (<span lang="fa">${esc(found.d.base)}</span>)</small></p>` +
        found.d.defs.map(d => `<p><i>${esc(d.pos)}</i> — ${esc(d.text)}</p>`).join('') : '') +
      (busy ? '<p><small>Looking up…</small></p>' : (!found.h && !found.t && !found.d ? '<p>No meaning found offline/online.</p>' : '')) +
      (!busy ? `<p class="small"><a target="_blank" rel="noopener" href="https://fa.wiktionary.org/wiki/${encodeURIComponent(w)}">ویکی‌واژه ↗</a> · <a target="_blank" rel="noopener" href="https://abadis.ir/fatofa/${encodeURIComponent(w)}/">آبادایس ↗</a></p>` : '');
    mine.gloss = found.t || found.d?.defs?.[0]?.text || found.h || '';
  };

  if (meaningsCache.has(key)) return paint(false);
  paint(true);
  await Promise.allSettled([
    translateFa(w).then(t => { found.t = t; paint(true); }),
    dictFa(w).then(d => { found.d = d; paint(true); }),
  ]);
  if (found.t || found.d) {
    meaningsCache.set(key, found);
    store.set('meanings', Object.fromEntries([...meaningsCache].slice(-400)));
  }
  paint(false);
}
function closePop() { $('pop').hidden = true; currentWord = null; document.querySelector('.sel')?.classList.remove('sel'); }

/* ---------- Audio / TTS ---------- */
const synth = window.speechSynthesis;
const audio = new Audio();
let playing = false, paused = false, run = 0;

const persianVoices = () => (synth?.getVoices() || []).filter(v => /^fa/i.test(v.lang));
function fillVoices() {
  const list = [['auto', 'Automatic'], ...persianVoices().map(v => [v.name, v.name]), ['online', 'Online voice (backup)']];
  $('voice').replaceChildren(...list.map(([v, t]) => new Option(t, v)));
  $('voice').value = list.some(x => x[0] === settings.voice) ? settings.voice : 'auto';
}
function deviceVoice() {
  const v = persianVoices();
  if (settings.voice === 'online') return null;
  return v.find(x => x.name === settings.voice) || v.find(x => /natural|neural|online/i.test(x.name)) || v[0] || null;
}

function speakOne(text) {
  const cleanTxt = String(text || '').trim().slice(0, 195);
  if (!cleanTxt) return Promise.resolve();
  return new Promise((ok, fail) => {
    const voice = deviceVoice();
    if (voice) {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(cleanTxt);
      Object.assign(u, { voice, lang: voice.lang, rate: +settings.rate });
      u.onend = ok;
      u.onerror = e => (e.error === 'interrupted' || e.error === 'canceled') ? ok() : fail(e);
      synth.speak(u);
    } else {
      audio.src = 'api/tts?q=' + encodeURIComponent(cleanTxt);
      audio.playbackRate = +settings.rate;
      audio.onended = ok;
      audio.onerror = fail;
      audio.play().catch(fail);
    }
  });
}

function sentenceChunks() {
  const out = []; let group = [], len = 0;
  words.forEach((el, i) => {
    group.push(el); len += el.textContent.length + 1;
    const next = words[i + 1];
    if (!next || /[.؟!؛]$/.test(el.textContent) || next.parentNode !== el.parentNode || len + next.textContent.length > 170) {
      out.push(group); group = []; len = 0;
    }
  });
  return out;
}

async function listenArticle() {
  if (playing) {
    paused = !paused;
    if (deviceVoice()) paused ? synth.pause() : synth.resume();
    else paused ? audio.pause() : audio.play().catch(() => {});
    $('play').textContent = paused ? '▶ Resume' : '⏸ Pause';
    return;
  }
  stopListening();
  const mine = run;
  playing = true;
  $('play').textContent = '⏸ Pause';
  try {
    for (const span of sentenceChunks()) {
      if (mine !== run) return;
      span.forEach(s => s.classList.add('now'));
      span[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
      await speakOne(span.map(s => s.textContent).join(' '));
      span.forEach(s => s.classList.remove('now'));
    }
  } catch {
    if (mine === run) alert('No Persian voice is available right now. Check your internet connection or install a Persian voice in device settings.');
  }
  if (mine === run) stopListening();
}

function stopListening() {
  run++; playing = false; paused = false;
  synth?.cancel();
  audio.pause();
  $('play').textContent = '▶ Listen';
  words.forEach(s => s.classList.remove('now'));
}

/* ---------- Practice: Vocabulary ---------- */
let vocabCat = 'Today';
let vocabMode = 'cards';
let showTr = true;
let showMean = true;
let batchSalt = 0;
let flashIdx = 0;
let flashFlipped = false;
let flashDeck = [];
let quizState = { score: 0, total: 0, dir: 'fa-en', item: null, options: [], answered: false };

function getVocabPool() {
  const q = $('vocabSearch').value.trim().toLowerCase();
  if (q) {
    return VOCAB.filter(v =>
      v.fa.includes(q) ||
      v.tr.toLowerCase().includes(q) ||
      v.en.toLowerCase().includes(q) ||
      v.cat.toLowerCase().includes(q)
    );
  }
  if (vocabCat === 'Today') {
    const picked = seededShuffle(VOCAB, today() + '#' + batchSalt);
    return picked.slice(0, 20);
  }
  if (vocabCat === 'Learned') return VOCAB.filter(v => learnedVocab.has(v.id));
  if (vocabCat === 'All') return VOCAB;
  return VOCAB.filter(v => v.cat === vocabCat);
}

function renderVocabCats() {
  const chips = [
    ['Today', "Today's Mix"],
    ['All', `All (${VOCAB.length})`],
    ...VOCAB_CATEGORIES.map(c => [c.id, c.id]),
    ['Learned', `Learned (${learnedVocab.size})`],
  ];
  $('vocabCats').replaceChildren(...chips.map(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'pill' + (id === vocabCat ? ' on' : '');
    b.textContent = label;
    b.onclick = () => {
      vocabCat = id;
      $('vocabSearch').value = '';
      flashDeck = [];
      flashIdx = 0;
      quizState.item = null;
      renderVocab();
    };
    return b;
  }));
}

function renderVocabStats() {
  const pct = Math.round((learnedVocab.size / VOCAB.length) * 100);
  $('vocabStats').textContent = `${VOCAB.length} Persian words · ${learnedVocab.size} learned (${pct}%) · Daily mix refreshes each day`;
}

function renderVocab() {
  renderVocabStats();
  renderVocabCats();
  const pool = getVocabPool();
  const box = $('vocabBody');

  if (!pool.length) {
    box.innerHTML = `<p class="muted">No words match this filter yet.</p>`;
    return;
  }

  if (vocabMode === 'cards') {
    const grid = document.createElement('div');
    grid.className = 'vocab-grid';
    pool.forEach(v => {
      const done = learnedVocab.has(v.id);
      const card = document.createElement('div');
      card.className = 'vcard' + (done ? ' learned' : '');
      card.innerHTML = `
        <div class="vtop">
          <span class="vcat">${esc(v.cat)}</span>
        </div>
        <div class="vfa" lang="fa" dir="rtl">${esc(v.fa)}</div>
        ${showTr ? `<div class="vtr">${esc(v.tr)}</div>` : ''}
        <div class="ven ${showMean ? '' : 'hidden-blur'}" title="${showMean ? '' : 'Tap to reveal'}">${esc(v.en)}</div>
        ${v.note ? `<div class="vnote ${showMean ? '' : 'hidden-blur'}">${esc(v.note)}</div>` : ''}
        <div class="vacts">
          <button class="mini speak-v" title="Hear pronunciation">🔊</button>
          <button class="mini save-v" title="Save to My Words">${savedWords.some(x => x.word === v.fa) ? '★' : '☆'}</button>
          <button class="mini learn-v ${done ? 'done' : ''}" title="Mark learned">${done ? '✓' : 'Learn'}</button>
        </div>`;
      card.querySelectorAll('.hidden-blur').forEach(el => el.onclick = () => el.classList.toggle('peek'));
      card.querySelector('.speak-v').onclick = () => speakOne(v.fa).catch(() => {});
      card.querySelector('.save-v').onclick = e => {
        const exists = savedWords.some(x => x.word === v.fa);
        savedWords = exists ? savedWords.filter(x => x.word !== v.fa) : [{ word: v.fa, gloss: `${v.en} (${v.tr})` }, ...savedWords];
        store.set('savedWords', savedWords);
        e.currentTarget.textContent = exists ? '☆' : '★';
      };
      card.querySelector('.learn-v').onclick = () => {
        done ? learnedVocab.delete(v.id) : learnedVocab.add(v.id);
        store.set('learnedVocab', [...learnedVocab]);
        renderVocab();
      };
      grid.append(card);
    });
    box.replaceChildren(grid);
    return;
  }

  if (vocabMode === 'flash') {
    if (!flashDeck.length || flashDeck.some(x => !pool.some(p => p.id === x.id))) {
      flashDeck = shuffle(pool);
      flashIdx = 0;
      flashFlipped = false;
    }
    const item = flashDeck[flashIdx % flashDeck.length];
    const done = learnedVocab.has(item.id);
    box.innerHTML = `
      <div class="flash-wrap">
        <p class="muted">Card ${(flashIdx % flashDeck.length) + 1} of ${flashDeck.length} · Tap card to flip</p>
        <div class="flashcard" id="fCard">
          <span class="vcat">${esc(item.cat)}</span>
          <div class="vfa" lang="fa" dir="rtl">${esc(item.fa)}</div>
          ${(showTr || flashFlipped) ? `<div class="vtr">${esc(item.tr)}</div>` : ''}
          ${flashFlipped ? `<div class="ven" style="font-size:22px">${esc(item.en)}</div>${item.note ? `<div class="vnote">${esc(item.note)}</div>` : ''}` : `<div class="small">Tap to reveal meaning</div>`}
        </div>
        <div class="flash-controls">
          <button class="pill" id="fSpeak">🔊 Listen</button>
          <button class="pill" id="fPrev">← Prev</button>
          <button class="pill ${done ? 'on' : ''}" id="fGot">${done ? '✓ Learned' : 'Got it ✓'}</button>
          <button class="pill" id="fNext">Next →</button>
        </div>
      </div>`;
    $('fCard').onclick = () => { flashFlipped = !flashFlipped; renderVocab(); };
    $('fSpeak').onclick = () => speakOne(item.fa).catch(() => {});
    $('fPrev').onclick = () => { flashIdx = (flashIdx - 1 + flashDeck.length) % flashDeck.length; flashFlipped = false; renderVocab(); };
    $('fNext').onclick = () => { flashIdx = (flashIdx + 1) % flashDeck.length; flashFlipped = false; renderVocab(); };
    $('fGot').onclick = () => {
      learnedVocab.add(item.id);
      store.set('learnedVocab', [...learnedVocab]);
      flashIdx = (flashIdx + 1) % flashDeck.length;
      flashFlipped = false;
      renderVocab();
    };
    return;
  }

  // Quiz mode
  if (pool.length < 4) {
    box.innerHTML = `<p class="muted">Choose a category with at least 4 words to run a quiz.</p>`;
    return;
  }
  if (!quizState.item || !pool.some(p => p.id === quizState.item.id)) nextVocabQuestion(pool);
  const qItem = quizState.item;
  const isFaToEn = quizState.dir === 'fa-en';
  box.innerHTML = `
    <div class="quiz-box">
      <div class="practice-head" style="margin:0">
        <span class="small">Score: <b>${quizState.score} / ${quizState.total}</b></span>
        <button class="pill" id="qDir">${isFaToEn ? 'Persian → English' : 'English → Persian'}</button>
      </div>
      <div class="quiz-q ${isFaToEn ? '' : 'en'}" ${isFaToEn ? 'lang="fa" dir="rtl"' : ''}>
        ${esc(isFaToEn ? qItem.fa : qItem.en)}
      </div>
      ${isFaToEn && showTr ? `<div class="vtr" style="text-align:center">${esc(qItem.tr)}</div>` : ''}
      <div class="quiz-opts" id="qOpts"></div>
      <div style="text-align:center;margin-top:12px">
        <button class="pill" id="qSpeak">🔊 Hear word</button>
        ${quizState.answered ? `<button class="primary" id="qNext" style="margin-left:8px;padding:7px 20px">Next →</button>` : ''}
      </div>
    </div>`;
  $('qDir').onclick = () => { quizState.dir = isFaToEn ? 'en-fa' : 'fa-en'; nextVocabQuestion(pool); renderVocab(); };
  $('qSpeak').onclick = () => speakOne(qItem.fa).catch(() => {});
  const optsWrap = $('qOpts');
  quizState.options.forEach(opt => {
    const b = document.createElement('button');
    b.className = 'quiz-opt';
    if (!isFaToEn) { b.lang = 'fa'; b.dir = 'rtl'; }
    b.textContent = isFaToEn ? opt.en : opt.fa;
    if (quizState.answered) {
      b.disabled = true;
      if (opt.id === qItem.id) b.classList.add('right');
      else if (opt.id === quizState.picked) b.classList.add('wrong');
    }
    b.onclick = () => {
      quizState.answered = true;
      quizState.picked = opt.id;
      quizState.total++;
      if (opt.id === qItem.id) {
        quizState.score++;
        learnedVocab.add(qItem.id);
        store.set('learnedVocab', [...learnedVocab]);
      }
      renderVocab();
    };
    optsWrap.append(b);
  });
  $('qNext')?.addEventListener('click', () => { nextVocabQuestion(pool); renderVocab(); });
}

function nextVocabQuestion(pool) {
  const item = pool[Math.floor(Math.random() * pool.length)];
  const distractors = shuffle(VOCAB.filter(v => v.id !== item.id && v.cat === item.cat)).slice(0, 3);
  if (distractors.length < 3) {
    distractors.push(...shuffle(VOCAB.filter(v => v.id !== item.id && !distractors.includes(v))).slice(0, 3 - distractors.length));
  }
  quizState = { ...quizState, item, options: shuffle([item, ...distractors]), answered: false, picked: null };
}

async function fetchRandomWiktionaryWord() {
  const el = $('vocabExtra');
  el.hidden = false;
  el.textContent = 'Fetching a fresh Persian word from Wiktionary…';
  try {
    const j = await wikiApi('https://fa.wiktionary.org', {
      action: 'query', list: 'random', rnnamespace: '0', rnlimit: '6',
    });
    const pick = (j.query?.random || []).find(x => /^[\u0600-\u06FF\u200c\s]{2,22}$/.test(x.title));
    if (!pick) throw new Error('none');
    const w = pick.title.trim();
    let gloss = '';
    try { gloss = await translateFa(w); } catch { /* leave blank */ }
    el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div>
        <small class="vcat">Random from fa.wiktionary.org</small>
        <div lang="fa" dir="rtl" style="font-size:24px;font-weight:700">${esc(w)}</div>
        <div class="small">${gloss ? esc(gloss) : 'Tap Look up for details'}</div>
      </div>
      <div style="display:flex;gap:6px">
        <button class="pill" id="rwLook">Look up</button>
        <button class="pill" id="rwSay">🔊</button>
        <button class="pill" id="rwClose">✕</button>
      </div>
    </div>`;
    $('rwLook').onclick = () => lookupWord(w, null, gloss);
    $('rwSay').onclick = () => speakOne(w).catch(() => {});
    $('rwClose').onclick = () => { el.hidden = true; };
  } catch {
    el.textContent = 'Could not reach Persian Wiktionary right now. Try again when online.';
  }
}

/* ---------- Practice: Verbs & Conjugation Engine ---------- */
const PERSONS = [
  ['من', 'man', 'I'],
  ['تو', 'to', 'you (sg.)'],
  ['او', 'u', 'he / she'],
  ['ما', 'mā', 'we'],
  ['شما', 'shomā', 'you (pl./polite)'],
  ['آن‌ها', 'ānhā', 'they'],
];
const TENSES = [
  ['present', 'Present'],
  ['past', 'Simple Past'],
  ['imperfect', 'Imperfect'],
  ['perf', 'Pres. Perfect'],
  ['pluperf', 'Past Perfect'],
  ['future', 'Future'],
  ['subj', 'Subjunctive'],
  ['imp', 'Imperative'],
];

const VOWEL_ENDINGS_PRES = ['م', 'ی', 'د', 'یم', 'ید', 'ند'];
const VOWEL_ENDINGS_PRES_TR = ['am', 'i', 'ad', 'im', 'id', 'and'];
const ENDINGS_PAST = ['م', 'ی', '', 'یم', 'ید', 'ند'];
const ENDINGS_PAST_TR = ['am', 'i', '', 'im', 'id', 'and'];

function joinStem(stem, ending) {
  if (!ending) return stem;
  if (stem === 'آ' || stem.endsWith('ا') || stem === 'گو') {
    return stem + 'ی' + ending;
  }
  return stem + ending;
}

function joinStemTr(stemTr, endingTr) {
  if (!endingTr) return stemTr;
  if (stemTr.endsWith('ā') || stemTr === 'gu') return stemTr + 'y' + endingTr;
  if (stemTr === 'āy') return stemTr + endingTr;
  if (stemTr === 'av') return stemTr + endingTr;
  return stemTr + endingTr;
}

function addBe(stem, isCompound = false) {
  if (isCompound && stem === 'کن') return 'کن';
  if (stem === 'آ') return 'بیا';
  if (stem.startsWith('آ')) return 'بیا' + stem.slice(1);
  if (stem.startsWith('ای')) return 'بای' + stem.slice(2);
  if (stem.startsWith('ا')) return 'بی' + stem.slice(1);
  if (stem === 'رو') return 'برو';
  if (stem === 'خور') return 'بخور';
  return 'ب' + stem;
}

function addNa(stem) {
  if (stem === 'آ') return 'نیا';
  if (stem.startsWith('آ')) return 'نیا' + stem.slice(1);
  if (stem.startsWith('ای')) return 'نای' + stem.slice(2);
  if (stem.startsWith('ا')) return 'نی' + stem.slice(1);
  return 'ن' + stem;
}

function conjugateVerb(v, tense, neg) {
  const isBudan = v.inf === 'بودن';
  const isDashtan = v.inf === 'داشتن' || v.type === 'compound-dashtan';
  const isCompound = v.type === 'compound' || v.type === 'compound-dashtan';
  const isPreverb = v.type === 'preverb';
  const pre = isCompound || isPreverb ? (v.preverb || '') : '';
  const bPast = v.basePast || v.past;
  const bPres = v.basePres || v.pres;
  const bPastTr = isCompound || isPreverb ? v.pastTr.split(' ').slice(-1)[0].replace(/^bar/, '') : v.pastTr;
  const bPresTr = isCompound || isPreverb ? v.presTr.split(' ').slice(-1)[0].replace(/^bar/, '') : v.presTr;
  const preTr = isCompound ? v.tr.split(' ')[0] + ' ' : (isPreverb ? 'bar' : '');
  const pp = bPast + 'ه';

  // Special case: بودن
  if (isBudan) {
    if (tense === 'present') {
      const aff = [['هستم', 'hastam'], ['هستی', 'hasti'], ['است / هست', 'ast / hast'], ['هستیم', 'hastim'], ['هستید', 'hastid'], ['هستند', 'hastand']];
      const ng = [['نیستم', 'nistam'], ['نیستی', 'nisti'], ['نیست', 'nist'], ['نیستیم', 'nistim'], ['نیستید', 'nistid'], ['نیستند', 'nistand']];
      return PERSONS.map((p, i) => ({ pron: p, fa: (neg ? ng : aff)[i][0], tr: (neg ? ng : aff)[i][1] }));
    }
    if (tense === 'imp') {
      return [
        { pron: PERSONS[1], fa: neg ? 'نباش' : 'باش', tr: neg ? 'nabāsh' : 'bāsh' },
        { pron: PERSONS[4], fa: neg ? 'نباشید' : 'باشید', tr: neg ? 'nabāshid' : 'bāshid' },
      ];
    }
  }

  // Special case: داشتن & دوست داشتن
  if (isDashtan) {
    if (tense === 'present') {
      return PERSONS.map((p, i) => ({
        pron: p,
        fa: pre + (neg ? 'ن' : '') + bPres + VOWEL_ENDINGS_PRES[i],
        tr: preTr + (neg ? 'na' : '') + bPresTr + VOWEL_ENDINGS_PRES_TR[i],
      }));
    }
    if (tense === 'subj') {
      return PERSONS.map((p, i) => ({
        pron: p,
        fa: pre + pp + ' ' + (neg ? 'ن' : '') + 'باش' + VOWEL_ENDINGS_PRES[i],
        tr: preTr + bPastTr + 'eh ' + (neg ? 'na' : '') + 'bāsh' + VOWEL_ENDINGS_PRES_TR[i],
      }));
    }
    if (tense === 'imp') {
      return [
        { pron: PERSONS[1], fa: pre + pp + ' ' + (neg ? 'نباش' : 'باش'), tr: preTr + bPastTr + 'eh ' + (neg ? 'nabāsh' : 'bāsh') },
        { pron: PERSONS[4], fa: pre + pp + ' ' + (neg ? 'نباشید' : 'باشید'), tr: preTr + bPastTr + 'eh ' + (neg ? 'nabāshid' : 'bāshid') },
      ];
    }
  }

  if (tense === 'present') {
    const pref = neg ? 'نمی‌' : 'می‌';
    const prefTr = neg ? 'nemi-' : 'mi-';
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + pref + joinStem(bPres, VOWEL_ENDINGS_PRES[i]),
      tr: preTr + prefTr + joinStemTr(bPresTr, VOWEL_ENDINGS_PRES_TR[i]),
    }));
  }

  if (tense === 'past') {
    const stem = neg ? addNa(bPast) : bPast;
    const stemTr = neg ? 'na' + bPastTr : bPastTr;
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + stem + ENDINGS_PAST[i],
      tr: preTr + stemTr + ENDINGS_PAST_TR[i],
    }));
  }

  if (tense === 'imperfect') {
    const pref = neg ? 'نمی‌' : 'می‌';
    const prefTr = neg ? 'nemi-' : 'mi-';
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + pref + bPast + ENDINGS_PAST[i],
      tr: preTr + prefTr + bPastTr + ENDINGS_PAST_TR[i],
    }));
  }

  if (tense === 'perf') {
    const aux = ['ام', 'ای', ' است', 'ایم', 'اید', 'اند'];
    const auxTr = ['am', 'i', ' ast', 'im', 'id', 'and'];
    const stemP = neg ? addNa(bPast) + 'ه' : pp;
    const stemPTr = (neg ? 'na' : '') + bPastTr + 'eh';
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + stemP + (i === 2 ? aux[i] : '\u200c' + aux[i]),
      tr: preTr + stemPTr + (i === 2 ? auxTr[i] : '-' + auxTr[i]),
    }));
  }

  if (tense === 'pluperf') {
    const bud = ['بودم', 'بودی', 'بود', 'بودیم', 'بودید', 'بودند'];
    const budTr = ['budam', 'budi', 'bud', 'budim', 'budid', 'budand'];
    const stemP = neg ? addNa(bPast) + 'ه' : pp;
    const stemPTr = (neg ? 'na' : '') + bPastTr + 'eh';
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + stemP + ' ' + bud[i],
      tr: preTr + stemPTr + ' ' + budTr[i],
    }));
  }

  if (tense === 'future') {
    const kh = ['خواهم', 'خواهی', 'خواهد', 'خواهیم', 'خواهید', 'خواهند'];
    const khTr = ['khāham', 'khāhi', 'khāhad', 'khāhim', 'khāhid', 'khāhand'];
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + (neg ? 'ن' : '') + kh[i] + ' ' + bPast,
      tr: preTr + (neg ? 'na' : '') + khTr[i] + ' ' + bPastTr,
    }));
  }

  if (tense === 'subj') {
    const stem = neg
      ? addNa(bPres)
      : (isPreverb ? bPres : addBe(bPres, isCompound));
    const stemTr = neg
      ? 'na' + bPresTr
      : (isPreverb || (isCompound && bPres === 'کن') ? bPresTr : 'be-' + bPresTr);
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + joinStem(stem, VOWEL_ENDINGS_PRES[i]),
      tr: preTr + joinStemTr(stemTr, VOWEL_ENDINGS_PRES_TR[i]),
    }));
  }

  // Imperative (2nd sg & 2nd pl)
  const impBase = neg
    ? addNa(bPres)
    : (isPreverb ? bPres : (v.imp && !isCompound ? v.imp : addBe(bPres, isCompound)));
  const impBaseTr = neg
    ? 'na-' + bPresTr
    : (isPreverb || (isCompound && bPres === 'کن') ? bPresTr : v.impTr?.replace(/^.*\s/, '') || ('be-' + bPresTr));
  const impPl = neg
    ? addNa(bPres)
    : (isPreverb ? bPres : addBe(bPres, isCompound));
  return [
    { pron: PERSONS[1], fa: (isCompound ? pre : (isPreverb ? pre : '')) + impBase, tr: (isCompound || isPreverb ? preTr : '') + impBaseTr },
    { pron: PERSONS[4], fa: (isCompound || isPreverb ? pre : '') + joinStem(impPl, 'ید'), tr: (isCompound || isPreverb ? preTr : '') + joinStemTr(impBaseTr.replace(/^bo|^be-/, 'be-'), 'id') },
  ];
}

let verbGroup = 'All';
let verbMode = 'browse';
let showVerbTr = true;
let activeVerb = null;
let activeTense = 'present';
let activeNeg = false;
let verbQuiz = { score: 0, total: 0, ask: 'stem', item: null, options: [], answered: false, picked: null };

function getVerbPool() {
  const q = $('verbSearch').value.trim().toLowerCase();
  if (q) {
    return VERBS.filter(v =>
      v.inf.includes(q) || v.past.includes(q) || v.pres.includes(q) ||
      v.tr.toLowerCase().includes(q) || v.en.toLowerCase().includes(q) ||
      v.presTr.toLowerCase().includes(q)
    );
  }
  if (verbGroup === 'Learned') return VERBS.filter(v => learnedVerbs.has(v.inf));
  if (verbGroup === 'All') return VERBS;
  return VERBS.filter(v => v.group === verbGroup);
}

function renderVerbGroups() {
  const chips = [
    ['All', `All (${VERBS.length})`],
    ...VERB_GROUPS.map(g => [g, g]),
    ['Learned', `Learned (${learnedVerbs.size})`],
  ];
  $('verbGroups').replaceChildren(...chips.map(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'pill' + (id === verbGroup ? ' on' : '');
    b.textContent = label;
    b.onclick = () => {
      verbGroup = id;
      $('verbSearch').value = '';
      verbQuiz.item = null;
      renderVerbs();
    };
    return b;
  }));
}

function renderVerbs() {
  const pct = Math.round((learnedVerbs.size / VERBS.length) * 100);
  $('verbStats').textContent = `${VERBS.length} verified verbs · ${learnedVerbs.size} learned (${pct}%) · Tap any verb for full 8-tense table`;
  renderVerbGroups();
  const pool = getVerbPool();
  const box = $('verbBody');

  if (!pool.length) {
    box.innerHTML = `<p class="muted">No verbs match this filter.</p>`;
    return;
  }

  if (verbMode === 'browse') {
    const grid = document.createElement('div');
    grid.className = 'verb-grid';
    pool.forEach(v => {
      const done = learnedVerbs.has(v.inf);
      const card = document.createElement('div');
      card.className = 'verb-card' + (done ? ' learned' : '');
      card.innerHTML = `
        <div class="vc-head">
          <div>
            <span class="vc-en">${esc(v.en)}</span>
            ${done ? ' <span class="badge Easy">Learned</span>' : ''}
          </div>
          <span class="vc-inf" lang="fa" dir="rtl">${esc(v.inf)}</span>
        </div>
        ${showVerbTr ? `<div class="vtr" style="margin-top:-4px">${esc(v.tr)} · <span style="color:var(--soft)">${esc(v.group)}</span></div>` : `<div class="small">${esc(v.group)}</div>`}
        <div class="vc-stems">
          <div><small>Past</small><b lang="fa">${esc(v.past)}</b>${showVerbTr ? `<span>${esc(v.pastTr)}</span>` : ''}</div>
          <div><small>Present</small><b lang="fa">${esc(v.pres)}</b>${showVerbTr ? `<span>${esc(v.presTr)}</span>` : ''}</div>
          <div><small>Imper.</small><b lang="fa">${esc(v.imp)}</b>${showVerbTr ? `<span>${esc(v.impTr)}</span>` : ''}</div>
        </div>
        ${v.spoken ? `<div class="small">Spoken: <span lang="fa">${esc(v.spoken)}</span></div>` : ''}`;
      card.onclick = () => openVerbModal(v);
      grid.append(card);
    });
    box.replaceChildren(grid);
    return;
  }

  // Stem Quiz
  if (pool.length < 4) {
    box.innerHTML = `<p class="muted">Pick a group with at least 4 verbs for the stem quiz.</p>`;
    return;
  }
  if (!verbQuiz.item || !pool.some(p => p.inf === verbQuiz.item.inf)) nextVerbQuiz(pool);
  const v = verbQuiz.item;
  const askStem = verbQuiz.ask === 'stem';
  box.innerHTML = `
    <div class="quiz-box">
      <div class="practice-head" style="margin:0">
        <span class="small">Score: <b>${verbQuiz.score} / ${verbQuiz.total}</b></span>
        <button class="pill" id="vqMode">${askStem ? 'Ask: Present stem' : 'Ask: Meaning'}</button>
      </div>
      <div class="small" style="text-align:center;margin-top:8px">${askStem ? 'What is the present stem (<span lang="fa">بن مضارع</span>) of:' : 'What is the meaning of:'}</div>
      <div class="quiz-q" lang="fa" dir="rtl">${esc(v.inf)}</div>
      <div class="vtr" style="text-align:center">${showVerbTr ? esc(v.tr) + (askStem ? ' · ' + esc(v.en) : '') : (askStem ? esc(v.en) : '')}</div>
      <div class="quiz-opts" id="vqOpts"></div>
      <div style="text-align:center;margin-top:12px">
        <button class="pill" id="vqTable">Open full table</button>
        ${verbQuiz.answered ? `<button class="primary" id="vqNext" style="margin-left:8px;padding:7px 20px">Next →</button>` : ''}
      </div>
    </div>`;
  $('vqMode').onclick = () => { verbQuiz.ask = askStem ? 'meaning' : 'stem'; nextVerbQuiz(pool); renderVerbs(); };
  $('vqTable').onclick = () => openVerbModal(v);
  verbQuiz.options.forEach(opt => {
    const b = document.createElement('button');
    b.className = 'quiz-opt';
    if (askStem) { b.lang = 'fa'; b.dir = 'rtl'; b.textContent = showVerbTr ? `${opt.pres}  (${opt.presTr})` : opt.pres; }
    else { b.textContent = opt.en; }
    if (verbQuiz.answered) {
      b.disabled = true;
      if (opt.inf === v.inf) b.classList.add('right');
      else if (opt.inf === verbQuiz.picked) b.classList.add('wrong');
    }
    b.onclick = () => {
      verbQuiz.answered = true;
      verbQuiz.picked = opt.inf;
      verbQuiz.total++;
      if (opt.inf === v.inf) {
        verbQuiz.score++;
        learnedVerbs.add(v.inf);
        store.set('learnedVerbs', [...learnedVerbs]);
      }
      renderVerbs();
    };
    $('vqOpts').append(b);
  });
  $('vqNext')?.addEventListener('click', () => { nextVerbQuiz(pool); renderVerbs(); });
}

function nextVerbQuiz(pool) {
  const item = pool[Math.floor(Math.random() * pool.length)];
  const others = shuffle(VERBS.filter(x => x.inf !== item.inf && x.pres !== item.pres)).slice(0, 3);
  verbQuiz = { ...verbQuiz, item, options: shuffle([item, ...others]), answered: false, picked: null };
}

function openVerbModal(v) {
  activeVerb = v;
  $('verbShade').hidden = false;
  $('verbModal').hidden = false;
  renderVerbModal();
}
function closeVerbModal() {
  $('verbShade').hidden = true;
  $('verbModal').hidden = true;
  activeVerb = null;
}

function renderVerbModal() {
  const v = activeVerb;
  if (!v) return;
  $('vTitle').textContent = v.inf;
  $('vSub').textContent = `${v.tr} — ${v.en} · ${v.group}`;
  const bPast = v.basePast || v.past;
  const pp = (v.preverb && v.type === 'compound' ? v.preverb : '') + bPast + 'ه';
  $('vStems').innerHTML = `
    <div class="stem-box"><small>Past stem</small><b lang="fa">${esc(v.past)}</b><span class="small">${esc(v.pastTr)}</span></div>
    <div class="stem-box"><small>Present stem</small><b lang="fa">${esc(v.pres)}</b><span class="small">${esc(v.presTr)}</span></div>
    <div class="stem-box"><small>Past participle</small><b lang="fa">${esc(pp)}</b><span class="small">${esc(v.pastTr + 'eh')}</span></div>
    <div class="stem-box"><small>Imperative (sg.)</small><b lang="fa">${esc(v.imp)}</b><span class="small">${esc(v.impTr)}</span></div>`;
  $('vNote').textContent = [v.note, v.spoken ? `Spoken: ${v.spoken}` : ''].filter(Boolean).join(' · ');

  $('vTenses').replaceChildren(...TENSES.map(([id, label]) => {
    const b = document.createElement('button');
    b.className = 'pill' + (id === activeTense ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { activeTense = id; renderVerbModal(); };
    return b;
  }));
  $('vNegBtn').textContent = activeNeg ? '− Negative' : '+ Affirmative';
  $('vNegBtn').classList.toggle('on', activeNeg);

  const rows = conjugateVerb(v, activeTense, activeNeg);
  $('vTable').innerHTML = `<table class="conj-table">${rows.map(r => `
    <tr>
      <td class="pron"><span lang="fa">${esc(r.pron[0])}</span> · ${esc(r.pron[2])}</td>
      <td class="tr-cell">${showVerbTr ? esc(r.pron[1] + ' ' + r.tr) : ''}</td>
      <td class="fa-cell" lang="fa" dir="rtl">${esc(r.fa)}</td>
      <td style="width:40px;text-align:right"><button class="mini vrow-say" data-say="${esc(r.fa)}" title="Listen">🔊</button></td>
    </tr>`).join('')}</table>`;
  $('vTable').querySelectorAll('.vrow-say').forEach(btn => {
    btn.onclick = () => speakOne(btn.dataset.say).catch(() => {});
  });

  const done = learnedVerbs.has(v.inf);
  $('vLearnBtn').textContent = done ? '✓ Learned' : '✓ Mark learned';
  $('vLearnBtn').classList.toggle('on', done);
}

/* ---------- Menu Pages ---------- */
function openPage(name) {
  closeMenu();
  showView('page');
  const p = $('page');
  p.innerHTML = `<button class="pill" id="homeBack">← Back</button>`;
  $('homeBack').onclick = () => {
    if (activeTab === 'read') { showView('list'); renderList(); }
    else { showView('practice'); renderPractice(); }
  };
  const add = html => p.insertAdjacentHTML('beforeend', html);

  if (name === 'saved') {
    add('<h2>Saved articles</h2>' + (savedArticles.length ? '' : '<p class="muted">Open any article and tap ☆ Save to keep it here.</p>'));
    p.append(...savedArticles.map(makeArticleCard));
  } else if (name === 'words') {
    add('<h2>My saved words</h2>' + (savedWords.length
      ? '<table>' + savedWords.map((w, i) => `<tr>
          <td>${esc(w.gloss)}</td>
          <td lang="fa" dir="rtl" style="font-size:20px;text-align:right">${esc(w.word)}</td>
          <td style="width:40px"><button class="mini del-w" data-i="${i}">✕</button></td>
        </tr>`).join('') + '</table>'
      : '<p class="muted">Tap any word while reading or star a word in Practice to build your list.</p>'));
    p.querySelectorAll('.del-w').forEach(b => b.onclick = () => {
      savedWords.splice(+b.dataset.i, 1);
      store.set('savedWords', savedWords);
      openPage('words');
    });
  } else if (name === 'learned') {
    const vp = Math.round((learnedVocab.size / VOCAB.length) * 100);
    const bp = Math.round((learnedVerbs.size / VERBS.length) * 100);
    add(`<h2>Learning progress</h2>
      <p><b>Vocabulary:</b> ${learnedVocab.size} / ${VOCAB.length} words (${vp}%)</p>
      <div class="prog-bar"><i style="width:${vp}%"></i></div>
      <p><b>Verbs:</b> ${learnedVerbs.size} / ${VERBS.length} verbs (${bp}%)</p>
      <div class="prog-bar"><i style="width:${bp}%"></i></div>
      <p><b>Saved articles:</b> ${savedArticles.length} · <b>My saved words:</b> ${savedWords.length}</p>
      <button class="pill" id="resetProg" style="margin-top:12px">Reset learned marks</button>`);
    $('resetProg')?.addEventListener('click', () => {
      if (!confirm('Clear all learned word and verb checkmarks?')) return;
      learnedVocab.clear(); learnedVerbs.clear();
      store.set('learnedVocab', []); store.set('learnedVerbs', []);
      openPage('learned');
    });
  } else {
    add(`<h2>Sources &amp; help</h2>
      <p><b>Reading sources:</b></p>
      <ul style="font-size:14.5px;line-height:1.65">
        <li><b>Starter stories:</b> 12 short, built-in beginner passages that work offline immediately.</li>
        <li><b>Persian Wikipedia</b> (<code>fa.wikipedia.org</code>): Concise intro paragraphs on everyday topics (CC BY-SA).</li>
        <li><b>Persian Wikibooks</b> (<code>fa.wikibooks.org</code>): Beginner-oriented texts including <i>Wikijunior</i> (<span lang="fa">ویکی‌کودک</span>) and recipes.</li>
        <li><b>Persian Wikisource</b> (<code>fa.wikisource.org</code>): Classic short selections (Sa'di's <i>Golestan</i>, <i>Kalila wa Dimna</i>, etc.).</li>
        <li><b>Persian Wikiquote</b> (<code>fa.wikiquote.org</code>): Short Persian proverbs (<span lang="fa">ضرب‌المثل</span>).</li>
        <li><b>Live News</b> (via <code>api/feed</code>): Headlines and short summaries from BBC Persian, DW Persian, Radio Farda, Radio Zamaneh, and VOA Persian with links back to each original site.</li>
      </ul>
      <p><b>Practice bank:</b> ${VOCAB.length} vocabulary words across 15 categories and ${VERBS.length} verbs with an 8-tense conjugation engine, stem guide, flashcards, and quizzes.</p>
      <p><b>Word meanings:</b> MyMemory machine translation (English or Hindi) + English Wiktionary Persian definitions + quick links to <i>fa.wiktionary.org</i> and <i>abadis.ir</i>.</p>`);
  }
}

/* ---------- Settings, Tabs & Controls ---------- */
function applySettings() {
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.font = settings.font;
  document.documentElement.style.setProperty('--size', settings.size + 'px');
  store.set('settings', settings);
}

const closeMenu = () => { $('menu').classList.remove('open'); $('shade').hidden = true; };
$('menuBtn').onclick = () => { $('menu').classList.add('open'); $('shade').hidden = false; };
$('closeMenu').onclick = $('shade').onclick = closeMenu;
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => openPage(b.dataset.view));

for (const k of ['font', 'size', 'rate', 'voice', 'gloss']) {
  $(k).value = settings[k];
  $(k).oninput = () => { settings[k] = $(k).value; applySettings(); };
}
$('themeBtn').onclick = () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; applySettings(); };
$('refreshBtn').onclick = () => {
  if (activeTab === 'practice' && practiceSub === 'vocab') {
    batchSalt++;
    vocabCat = 'Today';
    renderVocab();
  } else {
    activeTab = 'read';
    document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'read'));
    showView('list');
    refresh();
  }
};

function renderPractice() {
  $('vocabPane').hidden = practiceSub !== 'vocab';
  $('verbsPane').hidden = practiceSub !== 'verbs';
  if (practiceSub === 'vocab') renderVocab();
  else renderVerbs();
}

document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
  activeTab = b.dataset.tab;
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
  closePop();
  if (activeTab === 'read') {
    showView(article ? 'reader' : 'list');
    if (!article) renderList();
  } else {
    showView('practice');
    renderPractice();
  }
});

document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
  practiceSub = b.dataset.sub;
  document.querySelectorAll('[data-sub]').forEach(x => x.classList.toggle('on', x === b));
  renderPractice();
});

// Reading controls
$('back').onclick = () => { article = null; showView('list'); renderList(); };
$('save').onclick = () => {
  if (!article) return;
  const has = savedArticles.some(s => s.id === article.id);
  savedArticles = has ? savedArticles.filter(s => s.id !== article.id) : [article, ...savedArticles];
  store.set('savedArticles', savedArticles);
  $('save').textContent = has ? '☆ Save' : '★ Saved';
};
function exitFull() {
  document.body.classList.remove('focus');
  $('full').textContent = '⛶ Full screen';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('full').onclick = () => {
  if (document.body.classList.contains('focus')) return exitFull();
  document.body.classList.add('focus');
  $('full').textContent = '✕ Exit full screen';
  document.documentElement.requestFullscreen?.().catch(() => {});
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) exitFull(); });

$('reader').addEventListener('click', e => {
  if (e.target.classList.contains('w')) lookupWord(e.target.textContent, e.target);
});
$('closePop').onclick = closePop;
$('say').onclick = () => { if (currentWord) { stopListening(); speakOne(currentWord.word).catch(() => {}); } };
$('keep').onclick = () => {
  if (!currentWord) return;
  savedWords = savedWords.filter(w => w.word !== currentWord.word);
  savedWords.unshift({ word: currentWord.word, gloss: currentWord.gloss });
  store.set('savedWords', savedWords);
  $('keep').textContent = '✓ Saved';
  setTimeout(() => $('keep').textContent = '＋ My words', 1200);
};
$('play').onclick = () => { closePop(); listenArticle(); };
$('stopPlay').onclick = stopListening;

// Vocab controls
document.querySelectorAll('[data-vmode]').forEach(b => b.onclick = () => {
  vocabMode = b.dataset.vmode;
  document.querySelectorAll('[data-vmode]').forEach(x => x.classList.toggle('on', x === b));
  renderVocab();
});
$('vocabSearch').oninput = () => renderVocab();
$('toggleTr').onclick = () => { showTr = !showTr; $('toggleTr').classList.toggle('on', showTr); renderVocab(); };
$('toggleMean').onclick = () => { showMean = !showMean; $('toggleMean').classList.toggle('on', showMean); renderVocab(); };
$('shuffleVocab').onclick = () => { batchSalt++; vocabCat = 'Today'; flashDeck = []; quizState.item = null; renderVocab(); };
$('wikiWordBtn').onclick = fetchRandomWiktionaryWord;

// Verb controls
document.querySelectorAll('[data-verbmode]').forEach(b => b.onclick = () => {
  verbMode = b.dataset.verbmode;
  document.querySelectorAll('[data-verbmode]').forEach(x => x.classList.toggle('on', x === b));
  renderVerbs();
});
$('guideBtn').onclick = () => { $('verbGuide').hidden = !$('verbGuide').hidden; $('guideBtn').classList.toggle('on', !$('verbGuide').hidden); };
$('verbSearch').oninput = () => renderVerbs();
$('toggleVerbTr').onclick = () => { showVerbTr = !showVerbTr; $('toggleVerbTr').classList.toggle('on', showVerbTr); renderVerbs(); };
$('closeVerb').onclick = $('verbShade').onclick = closeVerbModal;
$('vNegBtn').onclick = () => { activeNeg = !activeNeg; renderVerbModal(); };
$('vSpeakInf').onclick = () => { if (activeVerb) speakOne(activeVerb.inf).catch(() => {}); };
$('vLearnBtn').onclick = () => {
  if (!activeVerb) return;
  learnedVerbs.has(activeVerb.inf) ? learnedVerbs.delete(activeVerb.inf) : learnedVerbs.add(activeVerb.inf);
  store.set('learnedVerbs', [...learnedVerbs]);
  renderVerbModal();
  renderVerbs();
};

// PWA install
let installPrompt = null;
const isInstalled = (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
if (!isInstalled) $('installBtn').hidden = false;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('installBtn').hidden = false; });
addEventListener('appinstalled', () => { $('installBtn').hidden = true; });
$('installBtn').onclick = async () => {
  if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; return; }
  alert(isIOS ? 'In Safari, tap Share, then “Add to Home Screen”.' : 'Open your browser menu and choose “Install app” or “Add to Home screen”.');
};

if (synth) synth.onvoiceschanged = fillVoices;
fillVoices();
applySettings();
renderList();
daily();
document.addEventListener('visibilitychange', () => { if (!document.hidden) daily(); });
setInterval(daily, 15 * 60 * 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
