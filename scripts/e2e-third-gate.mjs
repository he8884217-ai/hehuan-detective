import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
const b = await launchChrome({ width: 1440, height: 1000, port: 9364 });
const ev = (x) => b.evaluate(x);
try {
  await b.goto(BASE);
  await b.waitFor(async () => await ev(`!!document.querySelector('#import-record-file')`), 8000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value='米哈游';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => await ev(`document.querySelector('#view-candidates')&&!document.querySelector('#view-candidates').hidden`), 60000);
  await ev(`document.querySelector('.candidate-card').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#stage-content .gate-panel, #stage-content .result-panel')`), 180000);
  assert.equal(await ev(`!!document.querySelector('#stage-content .gate-panel')`), true, 'first gate auto-rejected unexpectedly');
  // 成立日期有冲突时，第一关走黄色“信息不完整/潜在风险”。
  await ev(`document.querySelector('[data-answer="subject"][data-value="consistent"]').click()`);
  await ev(`document.querySelector('[data-answer="feeRisk"][data-value="none"]').click()`);
  await ev(`document.querySelector('#submit-gate').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.result-panel')`), 5000);
  const first = await ev(`document.querySelector('.result-status').innerText`);
  assert.match(first, /潜在风险|信息不完整/);
  await ev(`document.querySelector('#go-second-btn').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#start-second')`), 5000);
  await ev(`document.querySelector('#start-second').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.second-verdict')`), 240000);
  const second = await ev(`document.querySelector('.second-verdict .result-status').innerText`);
  assert.match(second, /可以去了解|可以去聊/);
  assert.equal(await ev(`!!document.querySelector('#enter-third-btn')`), true, 'second passed should show third gate CTA');
  await ev(`document.querySelector('#enter-third-btn').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#third-content .third-hero')`), 5000);
  assert.ok(await ev(`document.querySelectorAll('.third-question-list li').length`) > 0);
  assert.equal(await ev(`document.querySelectorAll('.third-contract-list li').length`), 7);
  await ev(`document.querySelector('[data-third-interview="0"][data-third-value="ok"]').click()`);
  await sleep(120);
  await ev(`document.querySelector('[data-third-contract="party"][data-third-value="doubt"]').click()`);
  await sleep(120);
  assert.match(await ev(`document.querySelector('.third-summary').innerText`), /疑问|先别急/);
  await ev(`document.querySelector('[data-save-third]').click()`);
  await sleep(250);
  let archives = await ev(`JSON.parse(localStorage.getItem('huanhe.detective.archives.v1')||'[]')`);
  assert.equal(archives[0].third.interview['0'].status, 'ok');
  assert.equal(archives[0].third.contract.party.status, 'doubt');
  // 返回第二关再回来，第三关选择不丢。
  await ev(`document.querySelector('#third-content [data-back-second]').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.second-verdict')`), 5000);
  await sleep(180);
  await ev(`document.querySelector('#enter-third-btn').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#third-content .third-hero')`), 5000);
  assert.equal(await ev(`document.querySelectorAll('.third-choice.selected').length`), 2);
  await sleep(150);
  await b.screenshot(path.join(ROOT, 'artifacts', 'third-01-third-gate.png'), { fullPage: true });
  // 回首页，再用下载格式（archive）模拟导入：应直接恢复到第三关。
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#import-record-file')`), 5000);
  await ev(`(()=>{const a=JSON.parse(localStorage.getItem('huanhe.detective.archives.v1')||'[]')[0];const f=new File([JSON.stringify({archive:a})],'record.json',{type:'application/json'});const dt=new DataTransfer();dt.items.add(f);const input=document.querySelector('#import-record-file');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await b.waitFor(async () => await ev(`document.querySelector('#view-third')&&!document.querySelector('#view-third').hidden`), 10000);
  assert.match(await ev(`document.querySelector('.third-hero h2').innerText`), /上海米哈游/);
  console.log('third gate / back / import / persistence OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
