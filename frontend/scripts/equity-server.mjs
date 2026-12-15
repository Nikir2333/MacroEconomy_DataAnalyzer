// Local development server: Vite for the React app plus a tiny on-demand API
// for A-share daily bars. All other pages stay static; only /api/equity/* hits
// the Node collector. HMR and SPA fallback are handled by Vite middleware.

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer as createViteServer } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, '..');
const projectRoot = path.resolve(frontendRoot, '..');
const collectorUrl = pathToFileURL(
  path.join(projectRoot, 'dist', 'src', 'equity-daily.js'),
).href;

const collector = await import(collectorUrl);
const queryEquityDaily = collector.queryEquityDaily ?? collector.default?.queryEquityDaily;
const searchEquity = collector.searchEquity ?? collector.default?.searchEquity;
if (typeof queryEquityDaily !== 'function' || typeof searchEquity !== 'function') {
  throw new Error('Run `npm run build` in the project root before starting the equity server.');
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function handleApi(req, res, url) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const q = (url.searchParams.get('q') ?? '').trim();
  if (!q) {
    sendJson(res, 400, { error: '请输入股票代码或名称' });
    return;
  }

  try {
    if (url.pathname === '/api/equity/search') {
      sendJson(res, 200, { matches: await searchEquity(q) });
      return;
    }
    if (url.pathname === '/api/equity/daily') {
      const rawFqt = Number(url.searchParams.get('fqt') ?? 1);
      const fqt = [0, 1, 2].includes(rawFqt) ? rawFqt : 1;
      const refresh = url.searchParams.get('refresh') === '1';
      sendJson(res, 200, await queryEquityDaily(q, { fqt, refresh }));
      return;
    }
    sendJson(res, 404, { error: 'Unknown equity API endpoint' });
  } catch (err) {
    sendJson(res, 502, { error: err instanceof Error ? err.message : String(err) });
  }
}

let handler = async (_req, res) => {
  sendJson(res, 503, { error: 'Equity server is starting…' });
};

const server = http.createServer((req, res) => {
  Promise.resolve(handler(req, res)).catch((err) => {
    if (!res.headersSent) sendJson(res, 500, { error: String(err) });
    else res.end();
  });
});

const vite = await createViteServer({
  root: frontendRoot,
  server: { middlewareMode: true, hmr: { server } },
  appType: 'spa',
});

handler = async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/api/equity/')) {
    await handleApi(req, res, url);
    return;
  }
  vite.middlewares(req, res);
};

const port = Number(process.env.PORT ?? 5173);
server.listen(port, '127.0.0.1', () => {
  console.log(`FICC frontend + equity API: http://127.0.0.1:${port}`);
});
