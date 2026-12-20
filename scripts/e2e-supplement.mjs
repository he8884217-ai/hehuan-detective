import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const b = await launchChrome({ width: 1440, height: 1000, port: 9354 });
const ev = (x) => b.evaluate(x);
try {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 6000);
  // 仅测试“自动查不到经营状态”的前端分支：拦截返回并把 status 改为未找到。
  await ev(`(()=>{const orig=window.fetch.bind(window);window.fetch=async(...args)=>{const r=await orig(...args);if(String(args[0]).includes('/api/lookup')){const d=await r.clone().json();const s=d.facts.find(f=>f.key==='status');if(s){s.found=false;s.value=null;s.display='暂未查到';s.evidence=[];}return new Response(JSON.stringify(d),{status:200,headers:{'Content-Type':'application/json'}});}return r;};return true})()`);
  await ev(`(()=>{const i=document.querySelector('#company-input'); i.value='米哈游'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#search-form').requestSubmit(); return true})()`);
  await b.waitFor(async () => (await ev(`document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden`)), 60000);
  await ev(`document.querySelector('.candidate-card').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .supplement')`)), 60000);
  const before = await ev(`document.querySelector('#stage-content').innerText`);
  assert.match(before, /经营状态还没有确认，需要你补充/);
  assert.match(before, /按最坏情况不会被当作通过/);
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'step1-08-supplement-needed.png'), { fullPage: true });

  // 清掉公开来源冲突（成立日期）后，其余关键资料齐全，才能走“通过”分支。
  if (await ev(`!!document.querySelector('[data-edit-fact="foundedAt"]')`)) {
    await ev(`document.querySelector('[data-edit-fact="foundedAt"]').click()`);
    await b.waitFor(async () => (await ev(`!!document.querySelector('[data-fact-form="foundedAt"] input')`)), 3000);
    await ev(`(()=>{const f=document.querySelector('[data-fact-form="foundedAt"]');const i=f.querySelector('input');i.value='2012-02-13';i.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
    await b.waitFor(async () => (await ev(`[...document.querySelectorAll('.fact-value')].some(x=>x.innerText.trim()==='2012-02-13')`)), 3000);
  }

  await ev(`document.querySelector('[data-answer="supplementStatus"][data-value="normal"]').click()`);
  await sleep(120);
  await ev(`document.querySelector('[data-answer="subject"][data-value="consistent"]').click()`);
  await sleep(120);
  await ev(`document.querySelector('[data-answer="feeRisk"][data-value="none"]').click()`);
  await sleep(120);
  await ev(`document.querySelector('#submit-gate').click()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
  const after = await ev(`document.querySelector('.result-panel').innerText`);
  assert.match(after, /第一关通过/);
  assert.match(after, /有 2 项关键资料是你补充的|你补充/);
  console.log('supplement flow OK');
  if (b.errors.length) console.log('browser errors:', b.errors);
} finally {
  await b.close();
}
