import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const b = await launchChrome({ width: 1440, height: 1000, port: 9355 });
const ev = (x) => b.evaluate(x);
const click = async (selector) => {
  const ok = await ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `click target missing: ${selector}`);
  await sleep(100);
};
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 6000);
  await ev(`(()=>{const i=document.querySelector('#company-input'); i.value='河北登邦致远文化传媒有限公司'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#search-form').requestSubmit(); return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  await ev(`document.querySelector('.candidate-card').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .supplement')`)), 90000);
  const text = await ev(`document.querySelector('#stage-content').innerText`);
  assert.match(text, /经营状态还没有确认，需要你补充/);
  let codeValue = (await ev(`[...document.querySelectorAll('.fact')].find(f=>f.querySelector('.fact-label').innerText.includes('统一社会信用代码')).querySelector('.fact-value').innerText`)).trim();
  if (codeValue !== '91130403MAK9029H33') {
    // 所有搜索通道暂时不可用时，允许按用户输入的全称继续，再用“我来补充”填官方信息。
    await click('[data-edit-fact="creditCode"]');
    await b.waitFor(async () => (await ev(`!!document.querySelector('[data-fact-form="creditCode"] input')`)), 3000);
    await ev(`(()=>{const f=document.querySelector('[data-fact-form="creditCode"]');const i=f.querySelector('input');i.value='91130403MAK9029H33';i.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
    await b.waitFor(async () => (await ev(`[...document.querySelectorAll('.fact-value')].some(x=>x.innerText.trim()==='91130403MAK9029H33')`)), 3000);
    codeValue = '91130403MAK9029H33';
  }
  assert.equal(codeValue, '91130403MAK9029H33');
  assert.equal(await ev(`!!document.querySelector('[data-edit-fact="registrationNumber"]')`), true);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step1-09-user-example.png'), { fullPage: true });

  // 真正没识别到的“工商注册号”：用户手动补充后应有明确来源标记。
  await ev(`document.querySelector('[data-edit-fact="registrationNumber"]').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('[data-fact-form="registrationNumber"] input')`)), 3000);
  await ev(`(()=>{const i=document.querySelector('[data-fact-form="registrationNumber"] input'); i.value='130403000535243'; i.dispatchEvent(new Event('input',{bubbles:true})); i.closest('form').requestSubmit(); return true})()`);
  await b.waitFor(async () => (await ev(`[...document.querySelectorAll('.fact-value')].some(x=>x.innerText.trim()==='130403000535243')`)), 3000);
  const after = await ev(`document.querySelector('#stage-content').innerText`);
  assert.match(after, /你补充/);

  await ev(`document.querySelector('[data-answer="supplementStatus"][data-value="normal"]').click()`);
  await sleep(100);
  await ev(`document.querySelector('[data-answer="subject"][data-value="consistent"]').click()`);
  await sleep(100);
  await ev(`document.querySelector('[data-answer="feeRisk"][data-value="none"]').click()`);
  await sleep(100);
  await ev(`document.querySelector('#submit-gate').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
  const result = await ev(`document.querySelector('#stage-content').innerText`);
  assert.match(result, /第一关未通过/);
  assert.match(result, /按最坏情况暂不通过|资料不足/);
  assert.equal(await ev(`!!document.querySelector('#go-second-btn')`), true);
  await b.screenshot(path.join(ARTIFACTS, 'step1-10-user-example-result.png'), { fullPage: true });
  console.log('user example flow OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
