/**
 * 极简 Chrome DevTools Protocol 客户端，仅用于本地端到端验收（不进入发布的 app/）。
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launchChrome({ width = 1440, height = 1000, port = 9333, mobile = false } = {}) {
  const executable = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'xianchacha-cdp-'));
  const proc = spawn(executable, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
    '--hide-scrollbars', '--mute-audio', `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`, `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let targets = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      targets = await res.json();
      if (targets.some((t) => t.type === 'page')) break;
    } catch { /* starting */ }
    await sleep(100);
  }
  if (!targets) {
    proc.kill();
    throw new Error('Chrome remote debugging did not start');
  }
  let target = targets.find((t) => t.type === 'page');
  if (!target) {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    target = await res.json();
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  const errors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id) {
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(`${item.method}: ${msg.error.message}`));
      else item.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'Runtime exception');
    }
    for (const fn of listeners.get(msg.method) || []) fn(msg.params);
  });
  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, method });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  function on(method, fn) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('DOM.enable');
  if (mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
    return result.result?.value;
  }
  async function goto(url) {
    const loaded = new Promise((resolve) => on('Page.loadEventFired', resolve));
    await send('Page.navigate', { url });
    await Promise.race([loaded, sleep(8000)]);
    await waitFor(async () => (await evaluate('document.readyState')) === 'complete', 8000);
  }
  async function waitFor(fn, timeout = 6000, interval = 80) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await fn();
        if (last) return last;
      } catch (error) { last = error; }
      await sleep(interval);
    }
    throw new Error(`waitFor timeout. last=${last instanceof Error ? last.message : JSON.stringify(last)}`);
  }
  async function screenshot(file, { fullPage = false } = {}) {
    let clip;
    if (fullPage) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: fullPage, ...(clip ? { clip } : {}) });
    const { writeFile } = await import('node:fs/promises');
    await writeFile(file, Buffer.from(shot.data, 'base64'));
  }
  async function close() {
    try { ws.close(); } catch { /* ignore */ }
    await sleep(100);
    try { proc.kill(); } catch { /* ignore */ }
    await sleep(200);
    try { await rm(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return { send, on, evaluate, goto, waitFor, screenshot, close, errors, sleep };
}

export { sleep };
