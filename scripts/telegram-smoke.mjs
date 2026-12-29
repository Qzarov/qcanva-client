// Offline, before supplying any TDLib application parameters. Run under the
// project's isolated Chromium scope. Argument: installed vendor/tdweb directory.
import { strict as assert } from 'node:assert';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { transform } from 'esbuild';
import { chromium } from '@playwright/test';

const dist = process.argv[2] || 'public/vendor/tdweb';
const assets = new Set(await readdir(dist));
const source = await readFile(new URL('../src/telegram/web/runtime.ts', import.meta.url), 'utf8');
const { code } = await transform(source, {
  loader: 'ts', format: 'esm', define: { 'import.meta.env.BASE_URL': '"/"' },
});
const requests = [];
const server = createServer(async (req, res) => {
  const file = req.url.replace(/^\/vendor\/tdweb\//, '');
  const wasm = file.endsWith('.worker.js') ? " 'wasm-unsafe-eval'" : '';
  res.setHeader('Content-Security-Policy',
    "default-src 'none'; connect-src 'self'; worker-src 'self'; script-src 'self'" + wasm);
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/nested/route') {
    res.setHeader('Content-Type', 'text/html');
    return res.end('<!doctype html><title>Offline TDLib</title>');
  }
  if (req.url === '/runtime.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(code);
  }
  if (!assets.has(file)) return res.writeHead(404).end();
  requests.push(file);
  res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
  res.end(await readFile(join(dist, file)));
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    args: ['--js-flags=--max-old-space-size=1024', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  let blocked = 0;
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    blocked++;
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => { blocked++; socket.close(); });
  const page = await context.newPage();
  await page.goto(origin + '/nested/route');
  const result = await page.evaluate(async () => {
    const { openRuntime } = await import('/runtime.js');
    const before = (await indexedDB.databases()).length;
    let firstState;
    let wake;
    const signal = new Promise(resolve => { wake = resolve; });
    const runtime = openRuntime(update => {
      if (update['@type'] !== 'updateAuthorizationState') return;
      const state = update.authorization_state['@type'];
      firstState ??= state;
      wake();
    }, () => wake());
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    await Promise.race([signal, wait(8000)]);
    const unsolicited = !!firstState;
    let queried;
    try {
      queried = (await runtime.request({ '@type': 'getAuthorizationState' }, undefined, 5000))['@type'];
    } catch { queried = 'failed'; }
    const during = (await indexedDB.databases()).length;
    const start = performance.now();
    await runtime.stop('close');
    const stopMs = Math.round(performance.now() - start);
    const after = (await indexedDB.databases()).length;
    return { before, during, after, firstState, unsolicited, queried, closed: runtime.closedReceived, stopMs };
  });
  console.log({ result, blocked, requests });
  assert.equal(blocked, 0);
  assert.equal(result.queried, 'authorizationStateWaitTdlibParameters');
  assert.equal(result.after, result.before);
  assert.ok(requests.some(name => name.endsWith('.wasm')));
} finally {
  await browser?.close();
  server.close();
}
