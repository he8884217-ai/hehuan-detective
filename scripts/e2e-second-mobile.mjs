import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const b = await launchChrome({ width: 390, height: 844, port: 9357, mobile: true });
const ev = (x) => b.evaluate(x);
const click = async (sel) => { assert.equal(await ev(`(()=>{const x=document.querySelector(${JSON.stringify(sel)});if(!x)return false;x.click();return true})()`), true); await sleep(100); };
const noOverflow = async (label) => { const m = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`); assert.ok(m.sw <= m.cw + 1, `${label} overflow ${JSON.stringify(m)}`); };
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 6000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value='米哈游';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  await click('.candidate-card');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .gate-panel')`)), 60000);
  if (await ev(`!!document.querySelector('[data-edit-fact="foundedAt"]')`)) {
    await click('[data-edit-fact="foundedAt"]');
    await b.waitFor(async () => (await ev(`!!document.querySelector('[data-fact-form="foundedAt"] input')`)), 3000);
    await ev(`(()=>{const f=document.querySelector('[data-fact-form="foundedAt"]');const i=f.querySelector('input');i.value='2012-02-13';i.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
    await b.waitFor(async () => (await ev(`[...document.querySelectorAll('.fact-value')].some(x=>x.innerText.trim()==='2012-02-13')`)), 3000);
  }
  await click('[data-answer="subject"][data-value="consistent"]');
  await click('[data-answer="feeRisk"][data-value="none"]');
  await click('#submit-gate');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#go-second-btn')`)), 5000);
  await click('#go-second-btn');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#start-second')`)), 5000);
  await noOverflow('second intro mobile');
  await b.screenshot(path.join(ARTIFACTS, 'step2-05-intro-mobile.png'), { fullPage: true });
  await click('#start-second');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict')`)), 120000);
  await noOverflow('second result mobile');
  const page = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(page, /面谈卡 · 去聊时放进口袋/);
  assert.match(page, /查得到/);
  assert.match(page, /查不到/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step2-06-result-mobile.png'), { fullPage: true });
  console.log('second gate mobile OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
