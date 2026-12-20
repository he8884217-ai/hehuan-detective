import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const js = JSON.stringify;
const b = await launchChrome({ width: 1440, height: 1000, port: 9353 });
const ev = (x) => b.evaluate(x);
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 6000);
  await ev(`(()=>{const i=document.querySelector('#company-input'); i.value='东峡大通'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#search-form').requestSubmit(); return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  const candidates = await ev(`[...document.querySelectorAll('.candidate-card .candidate-name')].map(x=>x.textContent)`);
  console.log('candidates:', candidates);
  assert.ok(candidates[0].includes('东峡大通'));
  await sleep(150);
  await ev(`document.querySelector('.candidate-card').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .result-panel')`)), 90000);
  const text = await ev(`document.querySelector('#stage-content').innerText`);
  assert.match(text, /第一关未通过/);
  assert.match(text, /暂不推荐/);
  assert.match(text, /失信|被执行/);
  await sleep(250);
  await b.screenshot(path.join(ARTIFACTS, 'step1-07-rejected-result.png'), { fullPage: true });
  const overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
  assert.ok(overflow.sw <= overflow.cw + 1, `horizontal overflow ${JSON.stringify(overflow)}`);
  // 用户要求：第一关未通过，但仍允许点击按钮测试第二关；第二关不得改写未通过结论。
  assert.equal(await ev(`!!document.querySelector('#go-second-btn')`), true);
  await ev(`document.querySelector('#go-second-btn').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#start-second')`)), 5000);
  const intro = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(intro, /第一关没有通过/);
  assert.match(intro, /不会自动把第一关改写为通过/);
  await ev(`document.querySelector('#start-second').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict')`)), 180000);
  const secondText = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(secondText, /提醒：第一关没有通过/);
  assert.match(secondText, /第一关未通过|先缓一缓/);
  assert.doesNotMatch(secondText, /第二关建议 · 可以去了解|第二关建议 · 可以去聊/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step2-07-forced-second-after-fail.png'), { fullPage: true });
  console.log('forced second gate after failed first gate OK');
  console.log('risky flow OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
