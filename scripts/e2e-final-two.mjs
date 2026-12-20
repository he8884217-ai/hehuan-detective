import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
const b = await launchChrome({ width: 1440, height: 1000, port: 9365 });
const ev = (x) => b.evaluate(x);
const click = async (sel) => {
  const ok = await ev(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `missing click target ${sel}`);
};
const results = [];

async function runSample(query) {
  await b.goto(BASE);
  await b.waitFor(async () => await ev(`!!document.querySelector('#company-input')`), 8000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value=${JSON.stringify(query)};i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => await ev(`(document.querySelector('#view-candidates')&&!document.querySelector('#view-candidates').hidden)||(document.querySelector('#search-error')&&!document.querySelector('#search-error').hidden)`), 180000);
  assert.equal(await ev(`!!document.querySelector('.candidate-card')`), true, `no candidate for ${query}`);
  await click('.candidate-card');
  await b.waitFor(async () => await ev(`!!document.querySelector('#stage-content .gate-panel, #stage-content .result-panel')`), 180000);
  if (await ev(`!!document.querySelector('#stage-content .gate-panel')`)) {
    await click('[data-answer="subject"][data-value="consistent"]');
    await click('[data-answer="feeRisk"][data-value="none"]');
    await click('#submit-gate');
    await b.waitFor(async () => await ev(`!!document.querySelector('.result-panel')`), 5000);
  } else {
    console.log('  (自动拒绝：跳过作答，直接用系统结论)');
  }
  await sleep(200);
  const first = await ev(`document.querySelector('.result-status').innerText`);
  await click('#go-second-btn');
  await b.waitFor(async () => await ev(`!!document.querySelector('#start-second')`), 5000);
  await click('#start-second');
  await b.waitFor(async () => await ev(`!!document.querySelector('.second-verdict')`), 300000);
  await sleep(250);
  let second = await ev(`document.querySelector('.second-verdict .result-status').innerText`);
  // 模拟用户对未找到线索的类别做过官网核验（一键“官网查过未见记录”）
  if (process.env.QUICK_CLEAR === '1') {
    for (let k = 0; k < 8; k += 1) {
      const has = await ev(`!!document.querySelector('[data-quick-check]')`);
      if (!has) break;
      await ev(`document.querySelector('[data-quick-check]').click()`);
      await sleep(350);
    }
    second = await ev(`document.querySelector('.second-verdict .result-status').innerText`);
  }
  if (!(await ev(`!!document.querySelector('#enter-third-btn')`))) {
    console.log('DEBUG no third CTA', { query, first, second, text: (await ev(`document.querySelector('#second-content').innerText`)).slice(0, 700) });
  }
  assert.equal(await ev(`!!document.querySelector('#enter-third-btn')`), true, 'second gate should pass to show third CTA');
  await click('#enter-third-btn');
  await b.waitFor(async () => await ev(`!!document.querySelector('#third-content .third-hero')`), 5000);
  const qCount = await ev(`document.querySelectorAll('.third-question-list li').length`);
  for (let i = 0; i < qCount; i += 1) {
    await ev(`document.querySelector('[data-third-interview="${i}"][data-third-value="ok"]').click()`);
    await sleep(60);
  }
  const contractIds = await ev(`[...document.querySelectorAll('.third-contract-list li')].map(li=>li.querySelector('[data-third-contract]')?.dataset.thirdContract).filter(Boolean)`);
  for (const id of contractIds) {
    await ev(`document.querySelector('[data-third-contract="${id}"][data-third-value="ok"]').click()`);
    await sleep(60);
  }
  const thirdSummary = await ev(`document.querySelector('.third-summary').innerText`);
  await b.screenshot(path.join(ROOT, 'artifacts', `final-${results.length + 1}-third.png`), { fullPage: true }).catch(() => {});
  await click('#open-closing-btn');
  await b.waitFor(async () => await ev(`!!document.querySelector('#closing-content .closing-hero')`), 5000);
  const closing = await ev(`document.querySelector('#closing-content').innerText`);
  assert.match(closing, /结案总结/);
  assert.match(closing, /推荐指数/);
  const score = await ev(`(document.querySelector('.closing-score')?.innerText || '').split('\\n').join(' | ')`);
  assert.match(closing, /可以肯定的地方/);
  assert.match(closing, /需要留意的缺点/);
  assert.match(closing, /还需要注意/);
  assert.match(closing, /签字前记住/);
  const verdict = await ev(`document.querySelector('.closing-verdict h3').innerText`);
  await b.screenshot(path.join(ROOT, 'artifacts', `final-${results.length + 1}-closing.png`), { fullPage: true });
  // 回第三关，再回第二关，确认不会丢数据。
  await click('#closing-content [data-back-third]');
  await b.waitFor(async () => await ev(`!!document.querySelector('#third-content .third-hero')`), 5000);
  assert.equal(await ev(`document.querySelectorAll('.third-choice.selected').length`), qCount + contractIds.length);
  await click('#third-content [data-back-second]');
  await b.waitFor(async () => await ev(`!!document.querySelector('.second-verdict')`), 5000);
  results.push({ query, first, second, score, thirdSummary: thirdSummary.replace(/\s+/g, ' ').slice(0, 220), verdict });
  console.log('\n---', query, '---\nfirst:', first, '\nsecond:', second, '\nscore:', String(score).replace(/\s+/g, ' '), '\nclosing:', verdict);
}

try {
  const samples = process.env.SAMPLE_QUERIES ? JSON.parse(process.env.SAMPLE_QUERIES) : ['上海电气', '米哈游'];
  for (const sample of samples) await runSample(sample);
  console.log('\nFINAL TWO SAMPLES OK', JSON.stringify(results, null, 2));
} finally {
  await b.close();
}
