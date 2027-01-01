import { VOCAB, VOCAB_CATEGORIES } from './data/vocab.js';
import { VERBS, VERB_GROUPS } from './data/verbs.js';
import { STARTERS } from './data/starters.js';
import { SHERS } from './data/shers.js';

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
let savedShers = store.get('savedShers', []);
let savedWords = store.get('savedWords', []);
let learnedVocab = new Set(store.get('learnedVocab', []));
let learnedVerbs = new Set(store.get('learnedVerbs', []));

// Open-source dictionary generated vocabulary vault
let newVocab = store.get('newVocab', []);
let newVocabSeen = new Set(store.get('newVocabSeen', []));
let learnedNewVocab = new Set(store.get('learnedNewVocab', []));

let activeTab = 'read';
let practiceSub = 'vocab';
let filter = 'All';
let article = null;
let words = [];

// Daily showcase state
let dailyCollapsed = store.get('dailyCollapsed', false);
let daily5Salt = 0;
let sherOffset = 0;
let liveSher = null;
let sherShowTr = true;
let sherShowEn = true;
let sherNastaliq = store.get('sherNastaliq', false);
let sherExtraGloss = '';

const today = () => new Date().toLocaleDateString('en-CA');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = w => String(w || '')
  .replace(/[\u064B-\u065F\u0670\u0610-\u061A]/g, '')
  .replace(/[^\u0621-\u06D3\u06D5\u200cA-Za-z0-9\u06F0-\u06F9]/g, '')
  .replace(/^\u200c+|\u200c+$/g, '');

const builtinWordsSet = new Set(VOCAB.map(v => clean(v.fa)));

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

function dayIndex(str, mod) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return mod ? h % mod : 0;
}

const wrapWords = text => text.split(/\s+/).filter(Boolean).map(t => `<span class="w">${esc(t)}</span>`).join(' ');

/* ---------- Daily Showcase: Sher of the Day & Five Words of the Day ---------- */
function getDailyFive(salt = daily5Salt) {
  const cats = seededShuffle(VOCAB_CATEGORIES.map(c => c.id), today() + '#cats#' + salt);
  const picked = [];
  const usedIds = new Set();
  for (const cat of cats) {
    if (picked.length >= 5) break;
    const pool = seededShuffle(VOCAB.filter(v => v.cat === cat && !usedIds.has(v.id)), today() + '#' + cat + '#' + salt);
    if (pool.length) {
      picked.push(pool[0]);
      usedIds.add(pool[0].id);
    }
  }
  if (picked.length < 5) {
    for (const v of seededShuffle(VOCAB, today() + '#fill#' + salt)) {
      if (picked.length >= 5) break;
      if (!usedIds.has(v.id)) { picked.push(v); usedIds.add(v.id); }
    }
  }
  return picked;
}

function getCurrentSher() {
  if (liveSher) return liveSher;
  const idx = (dayIndex(today() + '#sher', SHERS.length) + sherOffset + SHERS.length * 100) % SHERS.length;
  return SHERS[idx];
}

function renderDaily() {
  $('dailyWrap').hidden = dailyCollapsed;
  $('toggleDaily').textContent = dailyCollapsed ? 'Show' : 'Hide';
  $('toggleDaily').setAttribute('aria-expanded', String(!dailyCollapsed));
  if (dailyCollapsed) return;
  renderSherCard();
  renderWotdCard();
}

function renderSherCard() {
  const s = getCurrentSher();
  const isSaved = savedShers.some(x => x.m1 === s.m1 && x.m2 === s.m2);
  const badgeText = s.source === 'Ganjoor Live' ? 'Ganjoor Live' : 'Sher of the Day';
  const lineCls = sherNastaliq ? 'sher-line poet-nastaliq' : 'sher-line';

  $('sherCard').innerHTML = `
    <div class="dc-top">
      <div class="dc-title">${esc(badgeText)} · <span lang="fa">شعر امروز</span></div>
      <span class="badge Medium">${esc(s.poet)}</span>
    </div>
    <div class="sher-lines" lang="fa" dir="rtl">
      <div class="${lineCls}">${wrapWords(s.m1)}</div>
      <div class="${lineCls}">${wrapWords(s.m2)}</div>
    </div>
    ${sherShowTr && (s.tr1 || s.tr2) ? `<div class="sher-tr">${esc(s.tr1)}<br>${esc(s.tr2)}</div>` : ''}
    ${sherShowEn && s.en ? `<div class="sher-en">${esc(s.en)}</div>` : ''}
    ${sherShowEn && sherExtraGloss ? `<div class="sher-en" style="color:var(--accent)">${esc(sherExtraGloss)}</div>` : ''}
    <div class="sher-meta">
      <span lang="fa">${esc(s.poetFa || s.poet)}</span>
      <span>· ${esc(s.work || '')}</span>
      ${s.link && /^https?:/.test(s.link) ? `· <a href="${esc(s.link)}" target="_blank" rel="noopener">Ganjoor ↗</a>` : ''}
    </div>
    ${s.note && sherShowEn ? `<p class="small" style="text-align:center;margin:4px 0 0">${esc(s.note)}</p>` : ''}
    <div class="dc-actions">
      <button class="pill" id="shSay">🔊 Listen</button>
      <button class="pill ${sherNastaliq ? 'on' : ''}" id="shNast">Nastaliq</button>
      <button class="pill ${sherShowTr ? 'on' : ''}" id="shTr">Roman</button>
      <button class="pill ${sherShowEn ? 'on' : ''}" id="shEn">Meaning</button>
      ${(!s.en || settings.gloss === 'hi') ? `<button class="pill" id="shTrans">${settings.gloss === 'hi' ? 'हिन्दी' : 'Translate'}</button>` : ''}
      <button class="pill ${isSaved ? 'on' : ''}" id="shSave">${isSaved ? '★ Saved' : '☆ Save'}</button>
      <button class="pill" id="shNext">↻ Next</button>
      <button class="pill" id="shLive">🌐 Live Ganjoor</button>
    </div>`;

  $('sherCard').querySelectorAll('.w').forEach(el => {
    el.onclick = () => lookupWord(el.textContent, el);
  });
  $('shSay').onclick = () => { stopListening(); speakOne(s.m1 + '، ' + s.m2).catch(() => {}); };
  $('shNast').onclick = () => { sherNastaliq = !sherNastaliq; store.set('sherNastaliq', sherNastaliq); renderSherCard(); };
  $('shTr').onclick = () => { sherShowTr = !sherShowTr; renderSherCard(); };
  $('shEn').onclick = () => { sherShowEn = !sherShowEn; renderSherCard(); };
  $('shSave').onclick = () => {
    const exists = savedShers.some(x => x.m1 === s.m1 && x.m2 === s.m2);
    savedShers = exists ? savedShers.filter(x => !(x.m1 === s.m1 && x.m2 === s.m2)) : [{ ...s }, ...savedShers];
    store.set('savedShers', savedShers);
    renderSherCard();
  };
  $('shNext').onclick = () => { liveSher = null; sherExtraGloss = ''; sherOffset++; renderSherCard(); };
  $('shTrans')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = '…';
    try {
      const target = settings.gloss === 'hi' ? 'hi' : 'en';
      const t = await translateFa(s.m1 + ' / ' + s.m2, target);
      sherExtraGloss = (target === 'hi' ? 'हिन्दी: ' : 'Auto: ') + t;
      sherShowEn = true;
      renderSherCard();
    } catch {
      btn.textContent = 'Failed';
      btn.disabled = false;
    }
  });
  $('shLive').onclick = async e => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = 'Loading…';
    try {
      const j = await getJSON('api/sher', 10000);
      if (!j.m1 || !j.m2) throw new Error('empty');
      liveSher = j;
      sherExtraGloss = '';
      renderSherCard();
    } catch {
      btn.textContent = 'Ganjoor offline';
      setTimeout(() => { if (btn) { btn.textContent = '🌐 Live Ganjoor'; btn.disabled = false; } }, 2000);
    }
  };
}

function renderWotdCard() {
  const five = getDailyFive();
  $('wotdCard').innerHTML = `
    <div class="dc-top">
      <div class="dc-title">Five Words of the Day · <span lang="fa">۵ واژهٔ امروز</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="pill" id="w5Refresh" style="padding:3px 10px;font-size:12px">↻ New 5</button>
        <button class="pill" id="w5Quiz" style="padding:3px 10px;font-size:12px">Quiz 5 →</button>
      </div>
    </div>
    <div class="wotd-grid" id="w5Grid"></div>`;

  const grid = $('w5Grid');
  five.forEach(v => {
    const done = learnedVocab.has(v.id);
    const saved = savedWords.some(x => x.word === v.fa);
    const el = document.createElement('div');
    el.className = 'wotd-item' + (done ? ' learned' : '');
    el.innerHTML = `
      <div class="wotd-word" lang="fa" dir="rtl" title="Tap for dictionary">${esc(v.fa)}</div>
      <div class="wotd-tr">${esc(v.tr)}</div>
      <div class="wotd-en">${esc(v.en)}</div>
      <div class="wotd-foot">
        <span class="wotd-cat">${esc(v.cat)}</span>
        <span style="display:flex;gap:4px">
          <button class="mini w5-say" title="Listen">🔊</button>
          <button class="mini w5-save" title="Save word">${saved ? '★' : '☆'}</button>
          <button class="mini w5-done ${done ? 'done' : ''}" title="Mark learned">${done ? '✓' : '○'}</button>
        </span>
      </div>`;
    el.querySelector('.wotd-word').onclick = () => lookupWord(v.fa, null, `${v.en} (${v.tr})`);
    el.querySelector('.w5-say').onclick = () => speakOne(v.fa).catch(() => {});
    el.querySelector('.w5-save').onclick = e => {
      const has = savedWords.some(x => x.word === v.fa);
      savedWords = has ? savedWords.filter(x => x.word !== v.fa) : [{ word: v.fa, gloss: `${v.en} (${v.tr})` }, ...savedWords];
      store.set('savedWords', savedWords);
      e.currentTarget.textContent = has ? '☆' : '★';
    };
    el.querySelector('.w5-done').onclick = () => {
      done ? learnedVocab.delete(v.id) : learnedVocab.add(v.id);
      store.set('learnedVocab', [...learnedVocab]);
      renderWotdCard();
    };
    grid.append(el);
  });

  $('w5Refresh').onclick = () => { daily5Salt++; renderWotdCard(); };
  $('w5Quiz').onclick = () => {
    activeTab = 'practice';
    practiceSub = 'vocab';
    vocabCat = 'Daily5';
    vocabMode = 'quiz';
    quizState.item = null;
    document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'practice'));
    document.querySelectorAll('[data-sub]').forEach(x => x.classList.toggle('on', x.dataset.sub === 'vocab'));
    document.querySelectorAll('[data-vmode]').forEach(x => x.classList.toggle('on', x.dataset.vmode === 'quiz'));
    showView('practice');
    renderPractice();
  };
}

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
  const params = {
    action: 'query',
    prop: 'extracts|info',
    explaintext: '1',
    inprop: 'url',
    pageids: pageid,
  };
  if (base === FA_WIKI) params.exintro = '1'; // fixed: only send exintro for Wikipedia
  const j = await wikiApi(base, params);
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
  renderDaily();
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

async function translateFa(w, targetLang = settings.gloss) {
  const j = await getJSON('https://api.mymemory.translated.net/get?' + new URLSearchParams({
    q: w, langpair: 'fa|' + targetLang,
  }), 7000);
  const t = j.responseData?.translatedText;
  if (j.responseStatus != 200 || !t || t.trim() === w.trim()) throw new Error('none');
  return t;
}

function stripDefHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function dictFa(w) {
  for (const s of faStems(w)) {
    try {
      const j = await getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(s), 5500);
      const defs = Object.values(j).flat()
        .filter(e => e.language === 'Persian')
        .flatMap(e => (e.definitions || []).map(d => ({
          pos: e.partOfSpeech || 'term',
          text: stripDefHtml(d.definition),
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
      (!busy ? `<p class="small"><a target="_blank" rel="noopener" href="https://en.wiktionary.org/wiki/${encodeURIComponent(w)}">Wiktionary ↗</a> · <a target="_blank" rel="noopener" href="https://fa.wiktionary.org/wiki/${encodeURIComponent(w)}">ویکی‌واژه ↗</a> · <a target="_blank" rel="noopener" href="https://abadis.ir/fatofa/${encodeURIComponent(w)}/">آبادایس ↗</a></p>` : '');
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
audio.preload = 'auto';
let playing = false, paused = false, run = 0;
const ONLINE_VOICES = [
  ['online:fa-IR-DilaraNeural', 'Dilara — Persian Female (Online Neural)'],
  ['online:fa-IR-FaridNeural', 'Farid — Persian Male (Online Neural)'],
];

const persianVoices = () => (synth?.getVoices() || []).filter(v => /^fa/i.test(v.lang));
function fillVoices() {
  const list = [
    ['auto', 'Automatic (Device or Online Neural)'],
    ...ONLINE_VOICES,
    ...persianVoices().map(v => [v.name, v.name + ' (Device)']),
  ];
  $('voice').replaceChildren(...list.map(([v, t]) => new Option(t, v)));
  $('voice').value = list.some(x => x[0] === settings.voice) ? settings.voice : 'auto';
}
function onlineVoiceId() {
  if (String(settings.voice).startsWith('online:')) return settings.voice.slice(7);
  return 'fa-IR-DilaraNeural';
}
function deviceVoice() {
  if (settings.voice === 'online' || String(settings.voice).startsWith('online:')) return null;
  const v = persianVoices();
  return v.find(x => x.name === settings.voice) || v.find(x => /natural|neural|online/i.test(x.name)) || v[0] || null;
}

function speakOne(text) {
  const cleanTxt = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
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
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.src = 'api/tts?q=' + encodeURIComponent(cleanTxt) + '&v=' + encodeURIComponent(onlineVoiceId());
      audio.playbackRate = +settings.rate;
      audio.onended = () => { audio.onended = audio.onerror = null; ok(); };
      audio.onerror = e => { audio.onended = audio.onerror = null; fail(e); };
      audio.play().then(() => {
        audio.playbackRate = +settings.rate;
      }).catch(err => {
        audio.onended = audio.onerror = null;
        fail(err);
      });
    }
  });
}

function sentenceChunks() {
  const out = []; let group = [], len = 0;
  words.forEach((el, i) => {
    group.push(el); len += el.textContent.length + 1;
    const next = words[i + 1];
    if (!next || /[.؟!؛]$/.test(el.textContent) || next.parentNode !== el.parentNode || len + next.textContent.length > 210) {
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
    if (mine === run) alert('Persian audio could not load right now. Check your internet connection, or try opening the app in Microsoft Edge (which has built-in Persian voices).');
  }
  if (mine === run) stopListening();
}

function stopListening() {
  run++; playing = false; paused = false;
  synth?.cancel();
  audio.onended = null;
  audio.onerror = null;
  audio.pause();
  $('play').textContent = '▶ Listen';
  words.forEach(s => s.classList.remove('now'));
}

/* ---------- Practice: Built-in Vocabulary ---------- */
let vocabCat = 'Daily5';
let vocabMode = 'cards';
let showTr = true;
let showMean = true;
let batchSalt = 0;
let flashIdx = 0;
let flashFlipped = false;
let flashDeck = [];
let quizState = { score: 0, total: 0, dir: 'fa-en', item: null, options: [], answered: false, picked: null };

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
  if (vocabCat === 'Daily5') return getDailyFive();
  if (vocabCat === 'Today') return seededShuffle(VOCAB, today() + '#' + batchSalt).slice(0, 20);
  if (vocabCat === 'Learned') return VOCAB.filter(v => learnedVocab.has(v.id));
  if (vocabCat === 'All') return VOCAB;
  return VOCAB.filter(v => v.cat === vocabCat);
}

function renderVocabCats() {
  const chips = [
    ['Daily5', 'Daily 5'],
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
  $('vocabStats').textContent = `${VOCAB.length} curated words · ${learnedVocab.size} learned (${pct}%) · Need endless fresh words? Open New Vocab →`;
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
        <div class="vtop"><span class="vcat">${esc(v.cat)}</span></div>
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
    $('qOpts').append(b);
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

/* ---------- Practice: New Vocab Open-Source Wiktionary Generator ---------- */
const FA_LETTERS = ['آ', 'ا', 'ب', 'پ', 'ت', 'ث', 'ج', 'چ', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ک', 'گ', 'ل', 'م', 'ن', 'و', 'ه', 'ی'];
let nvMode = 'cards';
let nvFilter = 'all';
let nvGenerating = false;
let nvFlashIdx = 0;
let nvFlashFlipped = false;
let nvFlashDeck = [];
let nvQuiz = { score: 0, total: 0, item: null, options: [], answered: false, picked: null };

function isStubDef(defText) {
  return /^(alternative (form|spelling) of|plural of|inflection of|obsolete form of|rare form of|misspelling of|clipping of|abbreviation of)/i.test(defText);
}

async function fetchWiktionaryCandidates(category, prefix) {
  const params = {
    action: 'query',
    list: 'categorymembers',
    cmtitle: category,
    cmnamespace: '0',
    cmtype: 'page',
    cmsort: 'sortkey',
    cmlimit: '60',
  };
  if (prefix) params.cmstartsortkeyprefix = prefix;
  const j = await wikiApi('https://en.wiktionary.org', params);
  return (j.query?.categorymembers || [])
    .map(m => String(m.title || '').trim())
    .filter(t =>
      /^[\u0600-\u06FF\u200c\s]+$/.test(t) &&
      t.length >= 2 && t.length <= 26 &&
      !builtinWordsSet.has(clean(t)) &&
      !newVocabSeen.has(t)
    );
}

async function fetchWiktionaryEntry(word, catLabel) {
  const j = await getJSON('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(word), 6500);
  const entries = Object.values(j).flat().filter(e => e.language === 'Persian');
  if (!entries.length) return null;

  const richDefs = [];
  const stubDefs = [];
  let pos = entries[0].partOfSpeech || catLabel;
  for (const e of entries) {
    for (const d of (e.definitions || [])) {
      const txt = stripDefHtml(d.definition);
      if (!txt || txt.length < 3) continue;
      if (isStubDef(txt)) stubDefs.push({ pos: e.partOfSpeech || pos, text: txt });
      else richDefs.push({ pos: e.partOfSpeech || pos, text: txt });
    }
  }
  const chosen = (richDefs.length ? richDefs : stubDefs).slice(0, 2);
  if (!chosen.length) return null;

  let hi = '';
  if (settings.gloss === 'hi') {
    try { hi = await translateFa(word, 'hi'); } catch { hi = ''; }
  }

  return {
    id: 'nv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    fa: word,
    pos: chosen[0].pos,
    cat: catLabel,
    defs: chosen.map(d => d.text),
    en: chosen[0].text,
    hi,
    day: today(),
    source: 'en.wiktionary.org',
  };
}

async function generateNewVocab() {
  if (nvGenerating) return;
  const category = $('nvCategory').value;
  const catLabel = $('nvCategory').options[$('nvCategory').selectedIndex].text.split(' (')[0];
  const chosenLetter = $('nvLetter').value;
  const targetCount = +$('nvCount').value || 10;

  nvGenerating = true;
  $('nvGenBtn').disabled = true;
  $('nvGenBtn').textContent = 'Generating…';
  $('nvStatus').textContent = `Querying Wiktionary (${catLabel})…`;

  const added = [];
  const triedWords = new Set();
  const maxAttempts = chosenLetter ? 2 : 5;

  try {
    // Build a list of random starting prefixes for variety across the whole alphabet
    const prefixes = chosenLetter
      ? [chosenLetter]
      : shuffle(FA_LETTERS).slice(0, maxAttempts);

    for (const pref of prefixes) {
      if (added.length >= targetCount) break;
      let cands = [];
      try {
        // Optional second-char jump for extra randomness inside huge categories like nouns
        const subPref = chosenLetter || (Math.random() < 0.45 && (category.includes('lemmas') || category.includes('nouns'))
          ? pref + FA_LETTERS[Math.floor(Math.random() * 14)]
          : pref);
        cands = await fetchWiktionaryCandidates(category, subPref);
        if (cands.length < 8) {
          cands = await fetchWiktionaryCandidates(category, pref);
        }
      } catch {
        continue;
      }

      const pool = shuffle(cands).filter(w => !triedWords.has(w)).slice(0, Math.max(targetCount * 2, 18));
      pool.forEach(w => triedWords.add(w));

      // Fetch definitions in gentle parallel chunks of 4
      for (let i = 0; i < pool.length && added.length < targetCount; i += 4) {
        const chunk = pool.slice(i, i + 4);
        const res = await Promise.allSettled(chunk.map(w => fetchWiktionaryEntry(w, catLabel)));
        for (const r of res) {
          if (r.status === 'fulfilled' && r.value && added.length < targetCount) {
            added.push(r.value);
            newVocabSeen.add(r.value.fa);
          }
        }
        $('nvStatus').textContent = `Fetching definitions from Wiktionary… ${added.length} / ${targetCount} ready`;
      }
    }

    if (added.length) {
      newVocab = [...added, ...newVocab];
      store.set('newVocab', newVocab);
      store.set('newVocabSeen', [...newVocabSeen].slice(-4000));
      nvFilter = 'all';
      document.querySelectorAll('[data-nvfilter]').forEach(x => x.classList.toggle('on', x.dataset.nvfilter === 'all'));
      $('nvStatus').textContent = `Added ${added.length} new ${catLabel.toLowerCase()} from Wiktionary — your vault now holds ${newVocab.length} generated words.`;
    } else {
      $('nvStatus').textContent = chosenLetter
        ? `No more unseen words starting with “${chosenLetter}” in ${catLabel}. Try “Any letter” or another category.`
        : 'Could not reach Wiktionary right now. Check your internet connection and try again.';
    }
  } finally {
    nvGenerating = false;
    $('nvGenBtn').disabled = false;
    $('nvGenBtn').textContent = '+ Generate new words';
    nvFlashDeck = [];
    nvQuiz.item = null;
    renderNewVocab();
  }
}

function getNewVocabPool() {
  const q = $('nvSearch').value.trim().toLowerCase();
  return newVocab.filter(v => {
    if (nvFilter === 'learned' && !learnedNewVocab.has(v.fa)) return false;
    if (nvFilter === 'unlearned' && learnedNewVocab.has(v.fa)) return false;
    if (!q) return true;
    return v.fa.includes(q) || v.en.toLowerCase().includes(q) ||
      v.defs.some(d => d.toLowerCase().includes(q)) ||
      (v.pos || '').toLowerCase().includes(q) ||
      (v.hi || '').includes(q);
  });
}

function renderNewVocab() {
  const pool = getNewVocabPool();
  const box = $('nvBody');

  if (!newVocab.length) {
    box.innerHTML = `<div class="guide-box" style="text-align:center;padding:24px 16px">
      <p style="margin:0 0 6px;font-weight:600">Your open-source dictionary vault is empty.</p>
      <p class="small" style="margin:0">Pick a category above (Nouns, Verbs, Adjectives, Phrases, or All Lemmas) and press <b>+ Generate new words</b> to pull fresh Persian words and real definitions straight from Wiktionary.</p>
    </div>`;
    return;
  }

  if (!pool.length) {
    box.innerHTML = `<p class="muted">No generated words match this filter.</p>`;
    return;
  }

  if (nvMode === 'cards') {
    const grid = document.createElement('div');
    grid.className = 'vocab-grid';
    pool.forEach(v => {
      const done = learnedNewVocab.has(v.fa);
      const saved = savedWords.some(x => x.word === v.fa);
      const card = document.createElement('div');
      card.className = 'vcard' + (done ? ' learned' : '');
      card.innerHTML = `
        <div class="vtop">
          <span class="vcat">${esc(v.pos || v.cat)}</span>
          <span class="small" style="font-size:11px">${esc(v.day || '')}</span>
        </div>
        <div class="vfa" lang="fa" dir="rtl">${esc(v.fa)}</div>
        <div class="ven">${esc(v.defs[0] || v.en)}</div>
        ${v.defs[1] ? `<div class="vnote">2. ${esc(v.defs[1])}</div>` : ''}
        ${v.hi ? `<div class="vnote" style="color:var(--accent)">हिन्दी: ${esc(v.hi)}</div>` : ''}
        <div class="vacts">
          <button class="mini nv-say" title="Hear pronunciation">🔊</button>
          <button class="mini nv-look" title="Full dictionary lookup">Details</button>
          <button class="mini nv-save" title="Save to My Words">${saved ? '★' : '☆'}</button>
          <button class="mini nv-done ${done ? 'done' : ''}" title="Mark learned">${done ? '✓' : 'Learn'}</button>
        </div>`;
      card.querySelector('.nv-say').onclick = () => speakOne(v.fa).catch(() => {});
      card.querySelector('.nv-look').onclick = () => lookupWord(v.fa, null, v.defs[0] || v.en);
      card.querySelector('.nv-save').onclick = e => {
        const has = savedWords.some(x => x.word === v.fa);
        savedWords = has ? savedWords.filter(x => x.word !== v.fa) : [{ word: v.fa, gloss: v.defs[0] || v.en }, ...savedWords];
        store.set('savedWords', savedWords);
        e.currentTarget.textContent = has ? '☆' : '★';
      };
      card.querySelector('.nv-done').onclick = () => {
        done ? learnedNewVocab.delete(v.fa) : learnedNewVocab.add(v.fa);
        store.set('learnedNewVocab', [...learnedNewVocab]);
        renderNewVocab();
      };
      grid.append(card);
    });
    const wrap = document.createElement('div');
    wrap.append(grid);
    const more = document.createElement('div');
    more.style.cssText = 'text-align:center;margin-top:16px';
    more.innerHTML = `<button class="pill" id="nvMoreBtn">+ Load more new words from Wiktionary</button>`;
    more.querySelector('#nvMoreBtn').onclick = generateNewVocab;
    wrap.append(more);
    box.replaceChildren(wrap);
    return;
  }

  if (nvMode === 'flash') {
    if (!nvFlashDeck.length || nvFlashDeck.some(x => !pool.some(p => p.fa === x.fa))) {
      nvFlashDeck = shuffle(pool);
      nvFlashIdx = 0;
      nvFlashFlipped = false;
    }
    const item = nvFlashDeck[nvFlashIdx % nvFlashDeck.length];
    const done = learnedNewVocab.has(item.fa);
    box.innerHTML = `
      <div class="flash-wrap">
        <p class="muted">Card ${(nvFlashIdx % nvFlashDeck.length) + 1} of ${nvFlashDeck.length} · Tap card to flip</p>
        <div class="flashcard" id="nvFCard">
          <span class="vcat">${esc(item.pos || item.cat)}</span>
          <div class="vfa" lang="fa" dir="rtl">${esc(item.fa)}</div>
          ${nvFlashFlipped
            ? `<div class="ven" style="font-size:19px">${esc(item.defs[0] || item.en)}</div>${item.defs[1] ? `<div class="vnote">${esc(item.defs[1])}</div>` : ''}${item.hi ? `<div class="vtr">हिन्दी: ${esc(item.hi)}</div>` : ''}`
            : `<div class="small">Tap to reveal Wiktionary meaning</div>`}
        </div>
        <div class="flash-controls">
          <button class="pill" id="nvFSpeak">🔊 Listen</button>
          <button class="pill" id="nvFPrev">← Prev</button>
          <button class="pill ${done ? 'on' : ''}" id="nvFGot">${done ? '✓ Learned' : 'Got it ✓'}</button>
          <button class="pill" id="nvFNext">Next →</button>
        </div>
      </div>`;
    $('nvFCard').onclick = () => { nvFlashFlipped = !nvFlashFlipped; renderNewVocab(); };
    $('nvFSpeak').onclick = () => speakOne(item.fa).catch(() => {});
    $('nvFPrev').onclick = () => { nvFlashIdx = (nvFlashIdx - 1 + nvFlashDeck.length) % nvFlashDeck.length; nvFlashFlipped = false; renderNewVocab(); };
    $('nvFNext').onclick = () => { nvFlashIdx = (nvFlashIdx + 1) % nvFlashDeck.length; nvFlashFlipped = false; renderNewVocab(); };
    $('nvFGot').onclick = () => {
      learnedNewVocab.add(item.fa);
      store.set('learnedNewVocab', [...learnedNewVocab]);
      nvFlashIdx = (nvFlashIdx + 1) % nvFlashDeck.length;
      nvFlashFlipped = false;
      renderNewVocab();
    };
    return;
  }

  // Quiz mode on generated vault
  if (pool.length < 4) {
    box.innerHTML = `<p class="muted">Generate at least 4 words to run a quiz on your New Vocab vault.</p>`;
    return;
  }
  if (!nvQuiz.item || !pool.some(p => p.fa === nvQuiz.item.fa)) nextNewVocabQuiz(pool);
  const qItem = nvQuiz.item;
  box.innerHTML = `
    <div class="quiz-box">
      <div class="practice-head" style="margin:0">
        <span class="small">Score: <b>${nvQuiz.score} / ${nvQuiz.total}</b></span>
        <span class="vcat">${esc(qItem.pos || qItem.cat)}</span>
      </div>
      <div class="quiz-q" lang="fa" dir="rtl">${esc(qItem.fa)}</div>
      <div class="quiz-opts" id="nvQOpts"></div>
      <div style="text-align:center;margin-top:12px">
        <button class="pill" id="nvQSpeak">🔊 Hear word</button>
        ${nvQuiz.answered ? `<button class="primary" id="nvQNext" style="margin-left:8px;padding:7px 20px">Next →</button>` : ''}
      </div>
    </div>`;
  $('nvQSpeak').onclick = () => speakOne(qItem.fa).catch(() => {});
  nvQuiz.options.forEach(opt => {
    const b = document.createElement('button');
    b.className = 'quiz-opt';
    b.textContent = (opt.defs[0] || opt.en).slice(0, 85);
    if (nvQuiz.answered) {
      b.disabled = true;
      if (opt.fa === qItem.fa) b.classList.add('right');
      else if (opt.fa === nvQuiz.picked) b.classList.add('wrong');
    }
    b.onclick = () => {
      nvQuiz.answered = true;
      nvQuiz.picked = opt.fa;
      nvQuiz.total++;
      if (opt.fa === qItem.fa) {
        nvQuiz.score++;
        learnedNewVocab.add(qItem.fa);
        store.set('learnedNewVocab', [...learnedNewVocab]);
      }
      renderNewVocab();
    };
    $('nvQOpts').append(b);
  });
  $('nvQNext')?.addEventListener('click', () => { nextNewVocabQuiz(pool); renderNewVocab(); });
}

function nextNewVocabQuiz(pool) {
  const item = pool[Math.floor(Math.random() * pool.length)];
  const others = shuffle(newVocab.filter(x => x.fa !== item.fa)).slice(0, 3);
  if (others.length < 3) {
    others.push(...shuffle(VOCAB.filter(x => x.fa !== item.fa)).slice(0, 3 - others.length).map(x => ({ fa: x.fa, defs: [x.en], en: x.en })));
  }
  nvQuiz = { ...nvQuiz, item, options: shuffle([item, ...others]), answered: false, picked: null };
}

function exportNewVocabCSV() {
  if (!newVocab.length) return alert('Generate some words first before exporting.');
  const csvEsc = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [
    ['Persian', 'Part of Speech', 'Category', 'Definition 1', 'Definition 2', 'Hindi', 'Date Added', 'Learned'].map(csvEsc).join(','),
    ...newVocab.map(v => [
      v.fa, v.pos || '', v.cat || '', v.defs[0] || v.en || '', v.defs[1] || '', v.hi || '', v.day || '', learnedNewVocab.has(v.fa) ? 'yes' : 'no',
    ].map(csvEsc).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `khandan-persian-new-vocab-${today()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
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
  if (stem === 'آ' || stem.endsWith('ا') || stem === 'گو') return stem + 'ی' + ending;
  return stem + ending;
}
function joinStemTr(stemTr, endingTr) {
  if (!endingTr) return stemTr;
  if (stemTr.endsWith('ā') || stemTr === 'gu') return stemTr + 'y' + endingTr;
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
    const stem = neg ? addNa(bPres) : (isPreverb ? bPres : addBe(bPres, isCompound));
    const stemTr = neg ? 'na' + bPresTr : (isPreverb || (isCompound && bPres === 'کن') ? bPresTr : 'be-' + bPresTr);
    return PERSONS.map((p, i) => ({
      pron: p,
      fa: pre + joinStem(stem, VOWEL_ENDINGS_PRES[i]),
      tr: preTr + joinStemTr(stemTr, VOWEL_ENDINGS_PRES_TR[i]),
    }));
  }
  const impBase = neg ? addNa(bPres) : (isPreverb ? bPres : (v.imp && !isCompound ? v.imp : addBe(bPres, isCompound)));
  const impBaseTr = neg ? 'na-' + bPresTr : (isPreverb || (isCompound && bPres === 'کن') ? bPresTr : v.impTr?.replace(/^.*\s/, '') || ('be-' + bPresTr));
  const impPl = neg ? addNa(bPres) : (isPreverb ? bPres : addBe(bPres, isCompound));
  return [
    { pron: PERSONS[1], fa: (isCompound || isPreverb ? pre : '') + impBase, tr: (isCompound || isPreverb ? preTr : '') + impBaseTr },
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
    if (activeTab === 'read') { showView(article ? 'reader' : 'list'); if (!article) renderList(); }
    else { showView('practice'); renderPractice(); }
  };
  const add = html => p.insertAdjacentHTML('beforeend', html);

  if (name === 'saved') {
    add('<h2>Saved articles</h2>' + (savedArticles.length ? '' : '<p class="muted">Open any article and tap ☆ Save to keep it here.</p>'));
    p.append(...savedArticles.map(makeArticleCard));
  } else if (name === 'shers') {
    add('<h2>Saved shers (<span lang="fa">شعرهای ذخیره‌شده</span>)</h2>' + (savedShers.length ? '' : '<p class="muted">Tap ☆ Save on any Sher of the Day to build your personal anthology.</p>'));
    savedShers.forEach((s, i) => {
      const card = document.createElement('div');
      card.className = 'saved-sher';
      card.innerHTML = `
        <div class="sher-lines" lang="fa" dir="rtl" style="border:0;padding:2px 0">
          <div class="${sherNastaliq ? 'sher-line poet-nastaliq' : 'sher-line'}">${wrapWords(s.m1)}</div>
          <div class="${sherNastaliq ? 'sher-line poet-nastaliq' : 'sher-line'}">${wrapWords(s.m2)}</div>
        </div>
        ${s.en ? `<div class="sher-en">${esc(s.en)}</div>` : ''}
        <div class="sher-meta">
          <span>${esc(s.poet)} (${esc(s.poetFa || '')}) · ${esc(s.work || '')}</span>
          <button class="mini ss-say">🔊</button>
          <button class="mini ss-del" data-i="${i}">✕ Remove</button>
        </div>`;
      card.querySelectorAll('.w').forEach(el => { el.onclick = () => lookupWord(el.textContent, el); });
      card.querySelector('.ss-say').onclick = () => speakOne(s.m1 + '، ' + s.m2).catch(() => {});
      card.querySelector('.ss-del').onclick = () => {
        savedShers.splice(i, 1);
        store.set('savedShers', savedShers);
        openPage('shers');
      };
      p.append(card);
    });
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
    const np = newVocab.length ? Math.round((learnedNewVocab.size / newVocab.length) * 100) : 0;
    add(`<h2>Learning progress</h2>
      <p><b>Curated vocabulary:</b> ${learnedVocab.size} / ${VOCAB.length} words (${vp}%)</p>
      <div class="prog-bar"><i style="width:${vp}%"></i></div>
      <p><b>New Vocab (Wiktionary vault):</b> ${learnedNewVocab.size} / ${newVocab.length} words (${np}%)</p>
      <div class="prog-bar"><i style="width:${np}%"></i></div>
      <p><b>Verbs:</b> ${learnedVerbs.size} / ${VERBS.length} verbs (${bp}%)</p>
      <div class="prog-bar"><i style="width:${bp}%"></i></div>
      <p><b>Saved articles:</b> ${savedArticles.length} · <b>Saved shers:</b> ${savedShers.length} · <b>My saved words:</b> ${savedWords.length}</p>
      <button class="pill" id="resetProg" style="margin-top:12px">Reset learned marks</button>`);
    $('resetProg')?.addEventListener('click', () => {
      if (!confirm('Clear all learned word and verb checkmarks? (Generated New Vocab stays saved.)')) return;
      learnedVocab.clear(); learnedVerbs.clear(); learnedNewVocab.clear();
      store.set('learnedVocab', []); store.set('learnedVerbs', []); store.set('learnedNewVocab', []);
      openPage('learned');
    });
  } else {
    add(`<h2>Sources &amp; help</h2>
      <p><b>Daily Study:</b></p>
      <ul style="font-size:14.5px;line-height:1.65">
        <li><b>Five Words of the Day:</b> Picks 5 words from 5 different categories every day (refreshable anytime with ↻ New 5).</li>
        <li><b>Sher of the Day:</b> 25 built-in verified classical couplets (Hafez, Sa'di, Rumi, Khayyam, Ferdowsi, Rudaki) plus <b>Live Ganjoor</b> via <code>api.ganjoor.net</code> (proxied by <code>api/sher</code>). Every word in a couplet is tappable for instant meaning.</li>
      </ul>
      <p><b>Open-Source New Vocab Generator:</b> Uses English Wiktionary's public MediaWiki Category API (<code>en.wiktionary.org</code> — Persian lemmas, nouns, adjectives, verbs, adverbs, phrases, and interjections) and Wiktionary's REST definition API to continuously pull fresh, unseen Persian words into your local browser vault. Exportable as CSV.</p>
      <p><b>Reading sources:</b> 12 built-in starter stories, Persian Wikipedia, Persian Wikibooks / Wikijunior, Persian Wikisource, Persian Wikiquote proverbs, and live news RSS feeds (BBC Persian, DW Persian, Radio Farda, Radio Zamaneh, VOA Persian via <code>api/feed</code>).</p>
      <p><b>Word meanings:</b> MyMemory machine translation (English or Hindi) + English Wiktionary Persian definitions + links to <i>en.wiktionary.org</i>, <i>fa.wiktionary.org</i>, and <i>abadis.ir</i>.</p>`);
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
  $(k).oninput = () => { settings[k] = $(k).value; applySettings(); if (activeTab === 'read' && $('reader').hidden) renderSherCard(); };
}
$('themeBtn').onclick = () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; applySettings(); };
$('toggleDaily').onclick = () => {
  dailyCollapsed = !dailyCollapsed;
  store.set('dailyCollapsed', dailyCollapsed);
  renderDaily();
};

$('refreshBtn').onclick = () => {
  if (activeTab === 'practice' && practiceSub === 'vocab') {
    batchSalt++;
    daily5Salt++;
    renderVocab();
  } else if (activeTab === 'practice' && practiceSub === 'newvocab') {
    generateNewVocab();
  } else {
    activeTab = 'read';
    document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x.dataset.tab === 'read'));
    showView('list');
    refresh();
  }
};

function renderPractice() {
  $('vocabPane').hidden = practiceSub !== 'vocab';
  $('newvocabPane').hidden = practiceSub !== 'newvocab';
  $('verbsPane').hidden = practiceSub !== 'verbs';
  if (practiceSub === 'vocab') renderVocab();
  else if (practiceSub === 'newvocab') renderNewVocab();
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

// Built-in Vocab controls
document.querySelectorAll('[data-vmode]').forEach(b => b.onclick = () => {
  vocabMode = b.dataset.vmode;
  document.querySelectorAll('[data-vmode]').forEach(x => x.classList.toggle('on', x === b));
  renderVocab();
});
$('vocabSearch').oninput = () => renderVocab();
$('toggleTr').onclick = () => { showTr = !showTr; $('toggleTr').classList.toggle('on', showTr); renderVocab(); };
$('toggleMean').onclick = () => { showMean = !showMean; $('toggleMean').classList.toggle('on', showMean); renderVocab(); };
$('shuffleVocab').onclick = () => { batchSalt++; daily5Salt++; flashDeck = []; quizState.item = null; renderVocab(); };

// New Vocab (Wiktionary) controls
$('nvGenBtn').onclick = generateNewVocab;
document.querySelectorAll('[data-nvmode]').forEach(b => b.onclick = () => {
  nvMode = b.dataset.nvmode;
  document.querySelectorAll('[data-nvmode]').forEach(x => x.classList.toggle('on', x === b));
  renderNewVocab();
});
document.querySelectorAll('[data-nvfilter]').forEach(b => b.onclick = () => {
  nvFilter = b.dataset.nvfilter;
  document.querySelectorAll('[data-nvfilter]').forEach(x => x.classList.toggle('on', x === b));
  nvFlashDeck = [];
  nvQuiz.item = null;
  renderNewVocab();
});
$('nvSearch').oninput = () => renderNewVocab();
$('nvExportBtn').onclick = exportNewVocabCSV;
$('nvClearBtn').onclick = () => {
  if (!newVocab.length) return;
  if (!confirm(`Clear all ${newVocab.length} generated words from your vault?`)) return;
  newVocab = [];
  learnedNewVocab.clear();
  newVocabSeen.clear();
  store.set('newVocab', []);
  store.set('learnedNewVocab', []);
  store.set('newVocabSeen', []);
  $('nvStatus').textContent = 'Vault cleared.';
  renderNewVocab();
};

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
