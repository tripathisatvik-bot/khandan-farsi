// Run locally: node server.js  then open http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import feed from './api/feed.js';
import tts from './api/tts.js';
import sher from './api/sher.js';

const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  webmanifest: 'application/manifest+json; charset=utf-8',
};

const files = [
  'index.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest',
  'data/vocab.js', 'data/verbs.js', 'data/starters.js', 'data/shers.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (path === 'api/feed') return feed(req, res);
  if (path === 'api/tts') return tts(req, res);
  if (path === 'api/sher') return sher(req, res);
  if (!files.includes(path)) {
    res.statusCode = 404;
    return res.end('not found');
  }
  res.setHeader('content-type', types[path.split('.').pop()] || 'application/octet-stream');
  res.end(await readFile(new URL(path, import.meta.url)));
}).listen(process.env.PORT || 3000, () => {
  console.log('Open http://localhost:' + (process.env.PORT || 3000));
});
