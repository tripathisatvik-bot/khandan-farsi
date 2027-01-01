// Random classical Persian couplet (sher) proxy via api.ganjoor.net
const POET_IDS = [
  { id: 2, name: 'Hafez', fa: 'حافظ' },
  { id: 3, name: 'Omar Khayyam', fa: 'عمر خیام' },
  { id: 4, name: 'Ferdowsi', fa: 'فردوسی' },
  { id: 5, name: 'Rumi', fa: 'مولانا' },
  { id: 7, name: "Sa'di", fa: 'سعدی' },
];

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const requested = url.searchParams.get('poetId');
  const poet = requested !== null && /^\d+$/.test(requested)
    ? (POET_IDS.find(p => String(p.id) === requested) || { id: +requested, name: 'Classical Poet', fa: 'شعر کلاسیک' })
    : POET_IDS[Math.floor(Math.random() * POET_IDS.length)];

  try {
    const upstream = `https://api.ganjoor.net/api/ganjoor/poem/random?poetId=${poet.id}`;
    const r = await fetch(upstream, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; KhandanReader/2.0)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!r.ok) throw new Error('Ganjoor HTTP ' + r.status);
    const j = await r.json();

    // Extract first clean pair of hemistichs (couplet) defensively across Ganjoor shapes
    let m1 = '', m2 = '';
    const verses = Array.isArray(j.verses) ? j.verses : [];
    if (verses.length >= 2) {
      // Skip single-line prose/headers when possible by picking pairs matching right/left hemistichs
      const startCandidates = [];
      for (let i = 0; i < verses.length - 1; i++) {
        const a = String(verses[i]?.text || '').trim();
        const b = String(verses[i + 1]?.text || '').trim();
        if (a && b && /[\u0600-\u06FF]/.test(a) && /[\u0600-\u06FF]/.test(b) && a.length <= 120 && b.length <= 120) {
          startCandidates.push([a, b, verses[i]?.coupletSummary || '']);
        }
      }
      if (startCandidates.length) {
        const chosen = startCandidates[Math.floor(Math.random() * Math.min(startCandidates.length, 6))];
        m1 = chosen[0];
        m2 = chosen[1];
      }
    } else if (typeof j.plainText === 'string') {
      const lines = j.plainText.split(/\r?\n/).map(l => l.trim()).filter(l => l && /[\u0600-\u06FF]/.test(l));
      if (lines.length >= 2) {
        m1 = lines[0];
        m2 = lines[1];
      }
    }

    if (!m1 || !m2) throw new Error('No couplet found in poem payload');

    const title = String(j.fullTitle || j.title || '').trim();
    const fullUrl = j.fullUrl ? (String(j.fullUrl).startsWith('http') ? j.fullUrl : 'https://ganjoor.net' + j.fullUrl) : 'https://ganjoor.net';
    const poetFa = title.includes('»') ? title.split('»')[0].trim() : poet.fa;

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({
      id: 'gj-' + (j.id || Date.now()),
      m1,
      m2,
      tr1: '',
      tr2: '',
      en: '',
      poet: poet.name,
      poetFa,
      work: title || 'Ganjoor.net',
      link: fullUrl,
      source: 'Ganjoor Live',
      note: 'Tap any word above for meaning, or tap Translate for an automatic gloss.',
    }));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Ganjoor API unreachable right now.' }));
  }
}
