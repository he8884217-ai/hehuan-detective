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

async function desktop() {
  const b = await launchChrome({ width: 1440, height: 1000, port: 9351 });
  const ev = (x) => b.evaluate(x);
  const click = async (selector) => {
    const ok = await ev(`(()=>{const el=document.querySelector(${js(selector)}); if(!el)return false; el.click(); return true})()`);
    assert.equal(ok, true, `click missing: ${selector}`);
    await sleep(100);
  };
  try {
    await b.goto(BASE);
    await b.waitFor(async () => (await ev(`!!document.querySelector('.hero')`)), 6000);
    assert.match(await ev(`document.title`), /合欢歡の侦探所/);
    assert.match(await ev(`document.querySelector('.hero h1').innerText`), /先看清这家公司/);
    await b.screenshot(path.join(ARTIFACTS, 'step1-01-home-desktop.png'), { fullPage: true });

    await ev(`(()=>{const i=document.querySelector('#company-input'); i.value='米哈游'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#search-form').requestSubmit(); return true})()`);
    await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
    const candidates = await ev(`[...document.querySelectorAll('.candidate-card .candidate-name')].map(x=>x.textContent)`);
    assert.ok(candidates.length >= 3, `expected multiple candidates, got ${JSON.stringify(candidates)}`);
    assert.ok(candidates.some((x) => x.includes('上海米哈游网络科技股份有限公司')), 'main entity missing');
    assert.ok(candidates.some((x) => x !== '上海米哈游网络科技股份有限公司'), 'no related candidates listed');
    await b.screenshot(path.join(ARTIFACTS, 'step1-02-candidates.png'), { fullPage: true });
    console.log('candidates:', candidates);

    await ev(`(()=>{const el=[...document.querySelectorAll('.candidate-card')].find(x=>x.dataset.candidate.includes('上海米哈游网络科技股份有限公司')); el.click(); return true})()`);
    await b.waitFor(async () => (await ev(`document.querySelector('#view-stage') && !document.querySelector('#view-stage').hidden && !!document.querySelector('#stage-content .gate-panel')`)), 60000);
    const stageText = await ev(`document.querySelector('#stage-content').innerText`);
    assert.match(stageText, /第一关 · 基础筛查/);
    assert.match(stageText, /统一社会信用代码/);
    assert.match(stageText, /30″ 极简初筛/);
    assert.match(stageText, /官方核验，侦探不能替你绕过验证/);
    assert.match(stageText, /官方核验入口/);
    assert.match(stageText, /小程序绕不过官方验证/);
    const officialNames = await ev(`[...document.querySelectorAll('.official-card .official-main strong')].map(x=>x.textContent)`);
    assert.deepEqual(officialNames, ['国家企业信用信息公示系统', '中国执行信息公开网', '信用中国', '中国裁判文书网']);
    const officialRank = await ev(`[...document.querySelectorAll('.official-card')].map(x=>x.querySelector('.official-rank').textContent)`);
    assert.deepEqual(officialRank, ['01', '02', '03', '04']);
    const thirdPartyHeading = await ev(`[...document.querySelectorAll('.official-panel h3, .evidence-panel h3')].map(x=>x.textContent).join(' ')`);
    assert.ok(thirdPartyHeading.includes('官方核验入口'));
    assert.ok(thirdPartyHeading.includes('第三方公开检索线索'));
    await b.screenshot(path.join(ARTIFACTS, 'step1-03-first-gate.png'), { fullPage: true });
    const facts = await ev(`Object.fromEntries([...document.querySelectorAll('.fact')].map(f=>[f.querySelector('.fact-label').innerText.trim(), f.querySelector('.fact-value').innerText.trim()]))`);
    console.log('facts:', facts);

    // 成立日期只有一个公开来源冲突，没有完全缺失：只标黄为“信息不完整”，不再卡第一关。
    assert.ok(await ev(`[...document.querySelectorAll('.fact')].some(f => f.classList.contains('has-conflict'))`), 'foundedAt conflict should be marked yellow');
    assert.match(stageText, /信息不完整/);

    await click('[data-answer="subject"][data-value="consistent"]');
    await click('[data-answer="feeRisk"][data-value="none"]');
    await click('#submit-gate');
    await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
    const resultText = await ev(`document.querySelector('.result-panel').innerText`);
    assert.match(resultText, /第一关通过/);
    assert.match(resultText, /信息不完整/);
    assert.match(resultText, /成立日期.*不一致|待核对/);
    assert.doesNotMatch(resultText, /暂不推荐/);
    await b.screenshot(path.join(ARTIFACTS, 'step1-04-pass-result.png'), { fullPage: true });
    const overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
    assert.ok(overflow.sw <= overflow.cw + 1, `desktop horizontal overflow ${JSON.stringify(overflow)}`);
    console.log('desktop flow OK');
  } finally {
    if (b.errors.length) console.log('browser errors:', b.errors);
    await b.close();
  }
}

async function mobile() {
  const b = await launchChrome({ width: 390, height: 844, port: 9352, mobile: true });
  const ev = (x) => b.evaluate(x);
  try {
    await b.goto(BASE);
    await b.waitFor(async () => (await ev(`!!document.querySelector('.hero')`)), 6000);
    await b.screenshot(path.join(ARTIFACTS, 'step1-05-home-mobile.png'), { fullPage: true });
    let overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
    assert.ok(overflow.sw <= overflow.cw + 1, `mobile home overflow ${JSON.stringify(overflow)}`);
    await ev(`(()=>{const i=document.querySelector('#company-input'); i.value='米哈游'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#search-form').requestSubmit(); return true})()`);
    await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
    await b.screenshot(path.join(ARTIFACTS, 'step1-06-candidates-mobile.png'), { fullPage: true });
    overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
    assert.ok(overflow.sw <= overflow.cw + 1, `mobile candidates overflow ${JSON.stringify(overflow)}`);
    await ev(`document.querySelector('.candidate-card').click()`);
    await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .official-panel')`)), 60000);
    assert.match(await ev(`document.querySelector('#stage-content').innerText`), /官方核验入口/);
    await sleep(200);
    await b.screenshot(path.join(ARTIFACTS, 'step1-11-mobile-first-gate.png'), { fullPage: true });
    overflow = await ev(`({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})`);
    assert.ok(overflow.sw <= overflow.cw + 1, `mobile stage overflow ${JSON.stringify(overflow)}`);
    console.log('mobile flow OK');
  } finally {
    if (b.errors.length) console.log('browser errors:', b.errors);
    await b.close();
  }
}

await desktop();
await mobile();
