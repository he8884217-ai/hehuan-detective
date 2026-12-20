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
const ARCHIVE_KEY = 'huanhe.detective.archives.v1';
const VERIFY_KEY = 'huanhe.detective.verifications.v1';

async function click(b, sel) {
  const ok = await b.evaluate(`(()=>{const el=document.querySelector(${js(sel)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `missing click target ${sel}`);
}

let mobileSeed = null;
const b = await launchChrome({ width: 1440, height: 1000, port: 9357 });
const ev = (x) => b.evaluate(x);
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 8000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value='米哈游';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  await click(b, '.candidate-card');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .gate-panel')`)), 60000);

  // 和严格第一关一致：先确认成立日期冲突，补一项官网资料。
  if (await ev(`!!document.querySelector('[data-edit-fact="foundedAt"]')`)) {
    await click(b, '[data-edit-fact="foundedAt"]');
    await b.waitFor(async () => (await ev(`!!document.querySelector('[data-fact-form="foundedAt"] input')`)), 3000);
    await ev(`(()=>{const f=document.querySelector('[data-fact-form="foundedAt"]');const i=f.querySelector('input');i.value='2012-02-13';i.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
    await b.waitFor(async () => (await ev(`[...document.querySelectorAll('.fact-value')].some(x=>x.innerText.trim()==='2012-02-13')`)), 3000);
  }
  await click(b, '[data-answer="subject"][data-value="consistent"]');
  await click(b, '[data-answer="feeRisk"][data-value="none"]');
  await click(b, '#submit-gate');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
  assert.match(await ev(`document.querySelector('#stage-content').innerText`), /第一关通过/);

  let archives = await ev(`JSON.parse(localStorage.getItem(${js(ARCHIVE_KEY)})||'[]')`);
  assert.equal(archives.length, 1, 'first result should be archived');
  assert.equal(archives[0].companyName, '上海米哈游网络科技股份有限公司');
  assert.equal(archives[0].second, null);
  let verifications = await ev(`JSON.parse(localStorage.getItem(${js(VERIFY_KEY)})||'[]')`);
  assert.equal(verifications.length, 1);
  assert.ok(verifications[0].items['fact:foundedAt'], 'foundedAt supplement should be recorded');
  assert.equal(verifications[0].items['fact:foundedAt'].result, 'user-supplied');

  // 第二关 + 保存一条官网核验记录。
  await click(b, '#go-second-btn');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#start-second')`)), 5000);
  await click(b, '#start-second');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict')`)), 180000);
  const editCheck = await ev(`!!document.querySelector('[data-edit-check]')`);
  if (editCheck) {
    await click(b, '[data-edit-check]');
    await b.waitFor(async () => (await ev(`!!document.querySelector('[data-check-form]')`)), 3000);
    await ev(`(()=>{const f=document.querySelector('[data-check-form]');const s=f.querySelector('[name="check-result"]');s.value='clear';s.dispatchEvent(new Event('change',{bubbles:true}));const n=f.querySelector('[name="check-note"]');n.value='官网查过，未见相关记录';n.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
    await b.waitFor(async () => {
      const a = await ev(`JSON.parse(localStorage.getItem(${js(ARCHIVE_KEY)})||'[]')`);
      return !!(a[0]?.second?.checks && Object.keys(a[0].second.checks).length > 0);
    }, 5000);
  }
  archives = await ev(`JSON.parse(localStorage.getItem(${js(ARCHIVE_KEY)})||'[]')`);
  assert.equal(archives.length, 1);
  assert.ok(archives[0].second?.background, 'second gate data should update archive');
  verifications = await ev(`JSON.parse(localStorage.getItem(${js(VERIFY_KEY)})||'[]')`);
  assert.equal(verifications.length, 1);
  assert.ok(Object.keys(verifications[0].items).some((k) => k.startsWith('bg:')));

  // 调查档案页。
  await click(b, '[data-nav="archives"]');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-archives') && !document.querySelector('#view-archives').hidden`)), 5000);
  const archiveText = await ev(`document.querySelector('#archives-content').innerText`);
  assert.match(archiveText, /调查档案/);
  assert.match(archiveText, /上海米哈游网络科技股份有限公司/);
  assert.match(archiveText, /1/);
  assert.match(archiveText, /\/ 10/);
  assert.match(archiveText, /最多 10 份|最多保留 10 份/);
  assert.equal(await ev(`document.querySelector('#nav-archive-count').textContent`), '1/10');
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'library-01-archives.png'), { fullPage: true });

  // 从档案打开：应恢复完整第二关结果。
  await click(b, '[data-open-archive]');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict')`)), 8000);
  const restored = await ev(`document.querySelector('#second-content').innerText`);
  assert.match(restored, /面谈卡 · 去聊时放进口袋/);
  assert.match(restored, /第二关建议/);
  await sleep(150);
  await b.screenshot(path.join(ARTIFACTS, 'library-02-opened-archive.png'), { fullPage: true });

  // 核验记录页。
  await click(b, '[data-nav="verifications"]');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-verifications') && !document.querySelector('#view-verifications').hidden`)), 5000);
  const verifyText = await ev(`document.querySelector('#verifications-content').innerText`);
  assert.match(verifyText, /我的核验记录/);
  assert.match(verifyText, /上海米哈游网络科技股份有限公司/);
  assert.match(verifyText, /成立日期/);
  assert.match(verifyText, /你补充/);
  assert.match(verifyText, /官网未见记录/);
  assert.match(verifyText, /最多保留 10 家|最多 10 家/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'library-03-verifications.png'), { fullPage: true });

  // 注入一份第二档案作为对比测试夹具，刷新后验证持久化与短名单对比。
  await ev(`(()=>{const key=${js(ARCHIVE_KEY)};const list=JSON.parse(localStorage.getItem(key)||'[]');const base=list[0];const fixture=JSON.parse(JSON.stringify(base));fixture.id='e2e-compare-fixture';fixture.companyName='对比测试有限公司';fixture.lookup.query='对比测试有限公司';fixture.selected='对比测试有限公司';fixture.query='对比测试有限公司';fixture.second=null;fixture.firstResult={decision:'not_recommended',blocking:'missing',headline:'资料不足 · 从严按未通过处理',reasons:['「法定代表人」没有从公开渠道查到。'],cautions:[],missing:[],status:{value:'unknown',text:'暂未查到'},risk:'unknown'};fixture.updatedAt='2026-12-20T10:00:00.000Z';list.push(fixture);localStorage.setItem(key,JSON.stringify(list));localStorage.setItem('huanhe.detective.compare.v1','[]');return true})()`);
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 8000);
  await click(b, '[data-nav="compare"]');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-compare') && !document.querySelector('#view-compare').hidden`)), 5000);
  const beforePick = await ev(`document.querySelector('#compare-content').innerText`);
  assert.match(beforePick, /把几家放在一起看/);
  assert.match(beforePick, /再勾选至少 2 家/);
  await ev(`(()=>{document.querySelector('[data-compare-id]').click();return true})()`);
  await sleep(120);
  await ev(`(()=>{const inputs=[...document.querySelectorAll('[data-compare-id]')];inputs[1].click();return true})()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('.compare-table')`)), 5000);
  const compareText = await ev(`document.querySelector('#compare-content').innerText`);
  assert.match(compareText, /短名单对照/);
  assert.match(compareText, /上海米哈游网络科技股份有限公司/);
  assert.match(compareText, /对比测试有限公司/);
  assert.match(compareText, /第一关结论/);
  assert.match(compareText, /第二关建议/);
  assert.match(compareText, /面谈卡/);
  assert.doesNotMatch(compareText, /综合评分|综合总分|排名第一/);
  assert.equal(await ev(`document.querySelector('#nav-compare-count').textContent`), '2/3');
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'library-04-compare.png'), { fullPage: true });

  const overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
  assert.ok(overflow.sw <= overflow.cw + 1, `desktop library overflow ${JSON.stringify(overflow)}`);
  mobileSeed = {
    archives: await ev(`localStorage.getItem(${js(ARCHIVE_KEY)})`),
    verifications: await ev(`localStorage.getItem(${js(VERIFY_KEY)})`),
    compare: await ev(`localStorage.getItem('huanhe.detective.compare.v1')`),
  };
  console.log('library / archive / verification / compare flow OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}

const m = await launchChrome({ width: 390, height: 844, port: 9358, mobile: true });
const mev = (x) => m.evaluate(x);
const mclick = async (sel) => {
  const ok = await mev(`(()=>{const el=document.querySelector(${js(sel)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `missing mobile click target ${sel}`);
};
try {
  await m.goto(BASE);
  await m.waitFor(async () => (await mev(`!!document.querySelector('#company-input')`)), 8000);
  await mev(`(()=>{localStorage.setItem(${js(ARCHIVE_KEY)},${js(mobileSeed.archives)});localStorage.setItem(${js(VERIFY_KEY)},${js(mobileSeed.verifications)});localStorage.setItem('huanhe.detective.compare.v1',${js(mobileSeed.compare)});return true})()`);
  await m.goto(BASE);
  await m.waitFor(async () => (await mev(`!!document.querySelector('#company-input')`)), 8000);
  for (const nav of ['archives', 'verifications', 'compare']) {
    await mclick(`[data-nav="${nav}"]`);
    await m.waitFor(async () => (await mev(`document.querySelector('#view-${nav}') && !document.querySelector('#view-${nav}').hidden`)), 5000);
    const overflow = await mev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
    assert.ok(overflow.sw <= overflow.cw + 1, `mobile ${nav} overflow ${JSON.stringify(overflow)}`);
  }
  await mclick('[data-nav="archives"]');
  await sleep(150);
  await m.screenshot(path.join(ARTIFACTS, 'library-05-archives-mobile.png'), { fullPage: true });
  console.log('library mobile layout OK');
  if (m.errors.length) console.log('mobile browser errors:', m.errors);
} finally {
  await m.close();
}
