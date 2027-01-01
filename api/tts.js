// Persian Neural TTS endpoint using Microsoft Edge Read Aloud (fa-IR-DilaraNeural & fa-IR-FaridNeural)
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const ALLOWED_VOICES = new Set(['fa-IR-DilaraNeural', 'fa-IR-FaridNeural']);

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, c => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    "'": '&apos;',
    '"': '&quot;',
  }[c]));
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const q = (url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 260);
  const reqVoice = url.searchParams.get('v') || 'fa-IR-DilaraNeural';
  const voice = ALLOWED_VOICES.has(reqVoice) ? reqVoice : 'fa-IR-DilaraNeural';

  if (!q) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('missing text');
  }

  let tts;
  try {
    tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 25000 });
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeXml(q));

    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('Empty audio stream');

    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
    res.end(buf);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Persian TTS unavailable: ' + (err?.message || 'error'));
  } finally {
    try { tts?.close?.(); } catch { /* ignore */ }
  }
}
