const http = require('http');
const fs = require('fs');
const path = require('path');

const port = Number(process.env.PORT) || 3000;
const publicDir = path.join(__dirname, 'public');

function extractVideoId(input) {
  if (!input || typeof input !== 'string') {
    return null;
  }

  const trimmed = input.trim();

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);

    if (url.hostname.includes('youtu.be')) {
      const possibleId = url.pathname.replace('/', '').trim();
      return /^[a-zA-Z0-9_-]{11}$/.test(possibleId) ? possibleId : null;
    }

    if (url.hostname.includes('youtube.com')) {
      const fromQuery = url.searchParams.get('v');
      if (fromQuery && /^[a-zA-Z0-9_-]{11}$/.test(fromQuery)) {
        return fromQuery;
      }

      const pathParts = url.pathname.split('/').filter(Boolean);
      const embedIndex = pathParts.findIndex((part) => part === 'embed' || part === 'shorts');
      if (embedIndex !== -1 && pathParts[embedIndex + 1]) {
        const candidate = pathParts[embedIndex + 1];
        return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
      }
    }
  } catch (_error) {
    return null;
  }

  return null;
}

function secondsToTimestamp(seconds) {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(safeSeconds / 3600);
  const m = Math.floor((safeSeconds % 3600) / 60);
  const s = safeSeconds % 60;

  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function loadTranscript(videoId) {
  const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`);
  if (!watchRes.ok) {
    throw new Error('YouTube page unavailable');
  }

  const html = await watchRes.text();
  const captionMatch = html.match(/"captionTracks":(\[.*?\]),"audioTracks"/s);

  if (!captionMatch) {
    throw new Error('No captions found');
  }

  const tracks = JSON.parse(captionMatch[1]);
  if (!tracks.length) {
    throw new Error('No caption tracks');
  }

  const preferredTrack =
    tracks.find((track) => track.languageCode === 'ru') ||
    tracks.find((track) => track.languageCode === 'en') ||
    tracks[0];

  const trackUrl = preferredTrack.baseUrl;
  const json3Url = trackUrl.includes('fmt=') ? trackUrl : `${trackUrl}&fmt=json3`;

  const trackRes = await fetch(json3Url);
  if (!trackRes.ok) {
    throw new Error('Caption track unavailable');
  }

  const data = await trackRes.json();
  const events = Array.isArray(data.events) ? data.events : [];

  const segments = events
    .filter((event) => Array.isArray(event.segs) && event.segs.length > 0)
    .map((event) => {
      const text = event.segs.map((seg) => seg.utf8 || '').join('').replace(/\n/g, ' ').trim();
      const offset = Number(event.tStartMs || 0);
      const duration = Number(event.dDurationMs || 0);
      return {
        text,
        offset,
        duration,
        timestamp: secondsToTimestamp(offset / 1000)
      };
    })
    .filter((segment) => segment.text);

  if (!segments.length) {
    throw new Error('Transcript is empty');
  }

  const fullText = segments.map((segment) => segment.text).join(' ').replace(/\s+/g, ' ').trim();
  return { fullText, segments };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function serveStatic(req, res) {
  const urlPath = req.url === '/' ? '/index.html' : req.url;
  const filePath = path.normalize(path.join(publicDir, urlPath));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath);
    const contentType =
      ext === '.html'
        ? 'text/html; charset=utf-8'
        : ext === '.css'
          ? 'text/css; charset=utf-8'
          : ext === '.js'
            ? 'application/javascript; charset=utf-8'
            : 'text/plain; charset=utf-8';

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { status: 'ok' });
    return;
  }

  if (req.method === 'POST' && req.url === '/api/transcript') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });

    req.on('end', async () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const videoId = extractVideoId(parsed.url);

        if (!videoId) {
          sendJson(res, 400, { error: 'Пожалуйста, введите корректную ссылку YouTube или ID видео.' });
          return;
        }

        const transcript = await loadTranscript(videoId);
        sendJson(res, 200, { videoId, ...transcript });
      } catch (error) {
        sendJson(res, 500, {
          error: 'Не удалось получить транскрипцию. Убедитесь, что у видео есть субтитры.',
          details: error.message
        });
      }
    });
    return;
  }

  if (req.method === 'GET') {
    serveStatic(req, res);
    return;
  }

  res.writeHead(405);
  res.end('Method Not Allowed');
});

server.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});
