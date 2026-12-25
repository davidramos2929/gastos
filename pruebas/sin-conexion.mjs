// Instala la app en un Chrome invisible, apaga el servidor y comprueba que sigue funcionando.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import assert from 'node:assert/strict';

const raiz = new URL('../docs/', import.meta.url).pathname;
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const servidor = createServer(async (req, res) => {
  const ruta = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
  try {
    const cuerpo = await readFile(join(raiz, ruta));
    res.writeHead(200, { 'content-type': tipos[extname(ruta)] ?? 'application/octet-stream' }).end(cuerpo);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${servidor.address().port}/`;

const perfil = await mkdtemp(join(tmpdir(), 'gastos-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', 'about:blank']);
try {
  const puerto = await new Promise((ok) => chrome.stderr.on('data', (d) => {
    const m = String(d).match(/ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) ok(m[1]);
  }));
  const pagina = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((ok) => { ws.onopen = ok; });
  let n = 0; const espera = new Map(); const errores = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) espera.get(m.id)(m);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errores.push(m.params.entry.text);
    if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.text);
  };
  const cdp = (method, params = {}) => new Promise((ok) => { espera.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result.value;
  const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');

  await cdp('Page.navigate', { url }); await pausa(1500);
  await js('navigator.serviceWorker.ready.then(() => true)');
  await js(`(async () => {
    document.querySelector('#anadir').click();
    const hoja = document.querySelector('#hoja');
    hoja.querySelector('.importe').value = '12,34';
    hoja.querySelector('.fichas button').click();
    hoja.querySelector('header button[type=submit]').click();
  })()`);
  await pausa(500);

  servidor.close(); servidor.closeAllConnections();
  await assert.rejects(fetch(url), 'el servidor debería estar apagado');
  await cdp('Page.reload'); await pausa(2000);
  const texto = await js('document.querySelector("#vista").innerText');
  assert.match(texto, /12,34/);
  assert.deepEqual(errores, []);
  console.log('OK: la app abre sin servidor, conserva el movimiento y no hay errores.');
  ws.close();
} finally {
  chrome.kill();
  servidor.close();
  await pausaFinal();
  await rm(perfil, { recursive: true, force: true, maxRetries: 5 });
}
function pausaFinal() { return new Promise((ok) => setTimeout(ok, 800)); }
