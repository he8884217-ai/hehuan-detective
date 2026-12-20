import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const b = await launchChrome({ width: 1440, height: 1000, port: 9356 });
const ev = (x) => b.evaluate(x);
const js = JSON.stringify;
const click = async (sel) => {
  const ok = await ev(`(()=>{const el=document.querySelector(${js(sel)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `missing click target ${sel}`);
  await sleep(100);
};
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 6000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value='米哈游';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  await click('.candidate-card');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .gate-panel')`)), 60000);
  const conflicts = await ev(`[...document.querySelectorAll('.fact.has-conflict [data-edit-fact]')].map(x=>x.dataset.editFact)`);
  if (conflicts.includes('foundedAt')) {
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
  await b.waitFor(async () => (await ev(`document.querySelector('#view-second') && !document.querySelector('#view-second').hidden && !!document.querySelector('#start-second')`)), 5000);
  const intro = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(intro, /第二关/);
  assert.match(intro, /招聘文案 \/ HR 发来的文字/);
  assert.match(intro, /选填/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step2-01-intro.png'), { fullPage: true });

  const jobText = '急招运营助理，无需经验，综合薪资8000+，转正后交社保；先培训三天，考核通过后入职，入职需交培训费1980元，三个月后退。';
  await ev(`(()=>{const t=document.querySelector('#job-text');t.value=${js(jobText)};t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await click('#start-second');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-second') && !document.querySelector('#view-second').hidden && !!document.querySelector('.second-verdict')`)), 120000);
  const page = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(page, /第二关建议 · 先缓一缓/);
  assert.match(page, /查得到的公开线索/);
  assert.match(page, /查不到 \/ 暂未确认的项目/);
  assert.match(page, /招聘文案里值得问清的话/);
  assert.match(page, /面谈卡 · 去聊时放进口袋/);
  assert.match(page, /培训费1980元/);
  assert.match(page, /入职前收费或押金类说法/);
  assert.match(page, /不建议急着去/);
  const cardQs = await ev(`[...document.querySelectorAll('.card-q')].map(x=>x.textContent)`);
  assert.ok(cardQs.some((q) => /培训费|押金/.test(q)), 'interview card must reflect job-copy fee finding');
  const verdictOrder = await ev(`(()=>{const a=document.querySelector('.second-verdict');const b=document.querySelector('#interview-card');return !!(a&&b) && (a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)!==0})()`);
  assert.equal(verdictOrder, true, 'interview card must come after the second-gate verdict');
  await sleep(250);
  await b.screenshot(path.join(ARTIFACTS, 'step2-02-result.png'), { fullPage: true });

  // 查不到的项目：用户可以到官网查后补回来。
  const missingBefore = await ev(`document.querySelector('.missing-list').innerText`);
  assert.match(missingBefore, /公开搜索暂未发现可确认/);
  const penaltyEdit = await ev(`!!document.querySelector('[data-edit-check="penalty"]')`);
  assert.equal(penaltyEdit, true);
  await click('[data-edit-check="penalty"]');
  await b.waitFor(async () => (await ev(`!!document.querySelector('[data-check-form="penalty"]')`)), 3000);
  await ev(`(()=>{const f=document.querySelector('[data-check-form="penalty"]');const s=f.querySelector('[name="check-result"]');s.value='clear';f.querySelector('[name="check-note"]').value='';f.requestSubmit();return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('.missing-list').innerText.includes('你已官网核验：未见记录')`)), 5000);
  const afterCheck = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(afterCheck, /你已官网核验：未见记录/);
  assert.match(afterCheck, /不等同于平台自动核验/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step2-03-official-check-filled.png'), { fullPage: true });
  const overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
  assert.ok(overflow.sw <= overflow.cw + 1, `second gate overflow ${JSON.stringify(overflow)}`);

  // 招聘文案是选填，也可以修改后再看：清掉高风险文案后，结论应变化，卡片不再含该问题。
  await click('#edit-job-btn');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#job-edit-text')`)), 3000);
  await ev(`(()=>{const t=document.querySelector('#job-edit-text');t.value='招聘运营专员，负责社群维护，团队氛围好。';t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await click('#apply-job-btn');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict') && !document.querySelector('.second-verdict').innerText.includes('先缓一缓')`)), 90000);
  const rePage = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(rePage, /第二关建议 · (可以去聊|可以去了解)/);
  assert.doesNotMatch(rePage, /第二关建议 · 先缓一缓/);
  const reCard = await ev(`[...document.querySelectorAll('.card-q')].map(x=>x.textContent).join(' ')`);
  assert.doesNotMatch(reCard, /培训费|押金/);
  assert.match(reCard, /社保|公积金/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step2-04-after-editing-jobcopy.png'), { fullPage: true });
  console.log('job copy edit + second-gate verdict update OK');
  console.log('second gate flow OK; card questions:', cardQs.length);
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
