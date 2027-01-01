// Backup Persian text-to-speech proxy (Google Translate unofficial endpoint)
export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
  if (!q) {
    res.statusCode = 400;
    return res.end('missing text');
  }
  try {
    const upstream = 'https://translate.google.com/translate_tts?' + new URLSearchParams({
      ie: 'UTF-8',
      client: 'tw-ob',
      tl: 'fa',
      q,
    });
    const r = await fetch(upstream, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Referer: 'https://translate.google.com/',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error('TTS HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('TTS unavailable');
  }
}
