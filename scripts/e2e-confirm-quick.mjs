import assert from 'node:assert/strict';
import { launchChrome, sleep } from './cdp.mjs';

const b = await launchChrome({ width: 1440, height: 1000, port: 9384 });
const ev = (x) => b.evaluate(x);
try {
  await b.goto('http://127.0.0.1:4180/');
  await b.waitFor(async () => await ev(`!!document.querySelector('#company-input')`), 8000);
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value='米哈游';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => await ev(`document.querySelector('#view-candidates')&&!document.querySelector('#view-candidates').hidden`), 180000);
  await ev(`document.querySelector('.candidate-card').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#stage-content .gate-panel, #stage-content .result-panel')`), 180000);
  assert.equal(await ev(`!!document.querySelector('#stage-content .gate-panel')`), true, 'should show gate panel');

  // 初查：冲突字段的确认键 + 取消/重新填写
  const conflictsBefore = await ev(`document.querySelectorAll('.fact-conflict-tag').length`);
  console.log('conflict tags before:', conflictsBefore);
  const hasConfirm = await ev(`!!document.querySelector('[data-confirm-fact]')`);
  console.log('confirm button present:', hasConfirm);
  if (hasConfirm) {
    const key = await ev(`document.querySelector('[data-confirm-fact]').dataset.confirmFact`);
    await ev(`document.querySelector('[data-confirm-fact]').click()`);
    await sleep(400);
    const conflictsAfter = await ev(`document.querySelectorAll('.fact-conflict-tag').length`);
    console.log('after confirm, conflict tags:', conflictsAfter, '| fact note:', await ev(`(()=>{const f=state?.lookup?.facts?.find(x=>x.key===${JSON.stringify(key)});return f?.note||''})()`).catch(() => 'n/a'));
    assert.ok(conflictsAfter < conflictsBefore, 'confirm should clear a conflict tag');
    // 补充区/编辑测试：如果存在任意“重新填写/补充”按钮，点一下应出现输入框
    if (await ev(`!!document.querySelector('[data-edit-fact]')`)) {
      await ev(`document.querySelector('[data-edit-fact]').click()`);
      await sleep(300);
      assert.equal(await ev(`!!document.querySelector('[data-fact-form] input')`), true, 'edit button should open an input');
      await ev(`document.querySelector('[data-cancel-fact]').click()`);
    }
  }
  await ev(`document.querySelector('[data-answer="subject"][data-value="consistent"]').click()`);
  await ev(`document.querySelector('[data-answer="feeRisk"][data-value="none"]').click()`);
  await ev(`document.querySelector('#submit-gate').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.result-panel')`), 5000);
  await ev(`document.querySelector('#go-second-btn').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#start-second')`), 5000);
  await ev(`document.querySelector('#start-second').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('.second-verdict')`), 300000);
  await sleep(300);
  // 复查：待核对的一键“官网查过未见记录”
  const quick = await ev(`document.querySelectorAll('[data-quick-check]').length`);
  console.log('quick-check buttons:', quick);
  if (quick > 0) {
    await ev(`document.querySelector('[data-quick-check]').click()`);
    await sleep(600);
    console.log('after quick check badges:', await ev(`[...document.querySelectorAll('.check-badge')].map(x=>x.innerText)`));
  }
  // 进入复核并一键填充
  await ev(`document.querySelector('#enter-third-btn').click()`);
  await b.waitFor(async () => await ev(`!!document.querySelector('#third-content .third-hero')`), 5000);
  console.log('quick-third buttons:', await ev(`[...document.querySelectorAll('[data-quick-third]')].map(x=>x.innerText)`));
  await ev(`document.querySelector('[data-quick-third="interview"]').click()`);
  await sleep(400);
  await ev(`document.querySelector('[data-quick-third="contract"]').click()`);
  await sleep(400);
  console.log('third summary:', (await ev(`document.querySelector('.third-summary').innerText`)).split('\n')[0]);
  await b.screenshot('artifacts/third-quickfill.png', { fullPage: false });
  console.log('CONFIRM/QUICK E2E OK');
} finally {
  await b.close();
}
