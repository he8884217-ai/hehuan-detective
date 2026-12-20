import assert from 'node:assert/strict';
import { launchChrome, sleep } from './cdp.mjs';

const b = await launchChrome({ width: 1440, height: 1000, port: 9382 });
const ev = (x) => b.evaluate(x);
const txt = (x) => ev(`(document.querySelector(${JSON.stringify(x)})?.innerText || '').split('\\n').join(' | ')`);

try {
  await b.goto('http://127.0.0.1:4180/');
  await b.waitFor(async () => await ev(`!!document.querySelector('#company-input')`), 8000);
  await ev(`document.querySelector('.nav-item[data-nav="docs"]').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.docs-tabs')`), 8000);
  assert.match(await txt('.docs-body'), /为什么做这份工具/);
  console.log('docs tab OK');
  // 相关资源
  await ev(`document.querySelector('[data-docs-tab="resources"]').click()`);
  await sleep(300);
  assert.match(await txt('.docs-body'), /国家企业信用信息公示系统/);
  console.log('resources tab OK');
  // 爱发电
  await ev(`document.querySelector('[data-docs-tab="sponsor"]').click()`);
  await sleep(300);
  assert.equal(await ev(`[...document.querySelectorAll('.charge-card img')].every(i=>i.complete&&i.naturalWidth>0)`), true, 'QR images should load');
  console.log('sponsor tab OK, QRs loaded');
  // 提建议
  await ev(`document.querySelector('[data-docs-tab="feedback"]').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#feedback-form')`), 5000);

  // 提交两条建议
  await ev(`(()=>{document.querySelector('#feedback-text').value='希望支持按城市筛选公司';document.querySelector('#feedback-text').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#feedback-contact').value='微信 hehuan';document.querySelector('#feedback-form').requestSubmit();return true})()`);
  await sleep(800);
  await ev(`(()=>{document.querySelector('#feedback-text').value='某句话文案看着别扭，希望能更简短';document.querySelector('#feedback-text').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#feedback-form').requestSubmit();return true})()`);
  await sleep(800);
  console.log('after submit status:', await txt('#feedback-status'));

  // 空口令 / 错误口令都看不到列表
  await ev(`document.querySelector('#owner-view').click()`);
  await sleep(400);
  console.log('no code:', (await txt('#owner-feedback-area')).slice(0, 50));
  await ev(`document.querySelector('#owner-code').value='000000'`);
  await ev(`document.querySelector('#owner-view').click()`);
  await sleep(500);
  console.log('wrong code:', (await txt('#owner-feedback-area')).slice(0, 50));

  // 正确口令 -> 列表
  await ev(`document.querySelector('#owner-code').value='763675'`);
  await ev(`document.querySelector('#owner-view').click()`);
  await sleep(700);
  console.log('owner list:', (await txt('#owner-feedback-area')).slice(0, 200));
  console.log('items:', await ev(`document.querySelectorAll('.feedback-item').length`));

  // 删除第一条（window.confirm 在 CDP EvaluateOnLoad 默认被接受？用覆盖 confirm 的方式）
  await ev(`window.confirm = () => true`);
  await ev(`document.querySelector('[data-feedback-del]').click()`);
  await sleep(700);
  console.log('items after delete:', await ev(`document.querySelectorAll('.feedback-item').length`));

  // 充电二维码
  assert.equal(await ev(`[...document.querySelectorAll('.charge-card img')].every(i=>i.complete&&i.naturalWidth>0)`), true, 'QR images should load');
  await b.screenshot('artifacts/docs-feedback.png', { fullPage: false });
  await ev(`document.querySelector('[data-docs-tab="sponsor"]').click()`);
  await sleep(400);
  await b.screenshot('artifacts/docs-sponsor.png', { fullPage: false });
  console.log('DOCS E2E OK');
} finally {
  await b.close();
}
