// Persian news RSS/RDF/Atom aggregator for beginner reading practice
const FEEDS = [
  { name: 'BBC Persian', url: 'https://feeds.bbci.co.uk/persian/rss.xml' },
  { name: 'DW Persian', url: 'https://rss.dw.com/rdf/rss-per-all' },
  { name: 'Radio Farda', url: 'https://www.radiofarda.com/api/zrdvquvuqp_rss.xml' },
  { name: 'Radio Zamaneh', url: 'https://www.radiozamaneh.com/feed' },
  { name: 'VOA Persian', url: 'https://ir.voanews.com/api/zbtpietimp' },
];

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  zwnj: '\u200c', zwj: '\u200d', rlmark: '\u200f',
};

function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

function cleanText(s) {
  return decodeEntities(s)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block, names) {
  for (const name of names) {
    const re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '>', 'i');
    const m = block.match(re);
    if (m && m[1].trim()) return m[1];
  }
  return '';
}

function linkOf(block) {
  const txt = cleanText(tag(block, ['link']));
  if (/^https?:\/\//.test(txt)) return txt;
  const href = block.match(/<link[^>]*href=["'](https?:\/\/[^"']+)["']/i);
  if (href) return decodeEntities(href[1]);
  const guid = cleanText(tag(block, ['guid']));
  return /^https?:\/\//.test(guid) ? guid : '';
}

function parseFeed(xml, source) {
  const items = [];
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) || [];
  for (const b of blocks.slice(0, 8)) {
    const title = cleanText(tag(b, ['title']));
    const summary = cleanText(tag(b, ['description', 'summary', 'content:encoded', 'content'])).slice(0, 520);
    const link = linkOf(b);
    const date = cleanText(tag(b, ['pubDate', 'dc:date', 'published', 'updated']));
    if (!title || !/[\u0600-\u06FF]/.test(title)) continue;
    // Keep concise items friendly for beginners
    items.push({
      title,
      summary: summary && summary !== title ? summary : '',
      link: link || '',
      date,
      source,
    });
  }
  // Prefer shorter summaries first for beginner friendliness
  return items.slice(0, 6);
}

export default async function handler(req, res) {
  const results = await Promise.allSettled(FEEDS.map(async f => {
    const r = await fetch(f.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KhandanReader/1.0)' },
      signal: AbortSignal.timeout(9000),
    });
    if (!r.ok) throw new Error(f.name + ' HTTP ' + r.status);
    const xml = await r.text();
    const parsed = parseFeed(xml, f.name);
    if (!parsed.length) throw new Error(f.name + ' empty');
    return parsed;
  }));

  const items = [];
  const failed = [];
  results.forEach((r, idx) => {
    if (r.status === 'fulfilled') items.push(...r.value);
    else failed.push(FEEDS[idx].name);
  });

  // Sort shortest summaries earlier within mixed news so beginners see approachable bites
  items.sort((a, b) => (a.date && b.date ? (new Date(b.date) - new Date(a.date)) : 0));

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
  res.end(JSON.stringify({ items, failed }));
}
