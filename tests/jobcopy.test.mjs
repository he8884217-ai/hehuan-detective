import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeJobCopy } from '../jobcopy.mjs';

test('招聘文案中出现先交培训费：高关注，并给一句可以怎么问', () => {
  const out = analyzeJobCopy('急招运营助理，无需经验，综合薪资8000+，转正后交社保；入职需交培训费1980元，三个月后全额退。');
  assert.equal(out.provided, true);
  assert.ok(out.findings.some((f) => f.id === 'fee' && f.severity === 'high'));
  assert.ok(out.findings.some((f) => f.id === 'social-insurance'));
  assert.ok(out.findings.some((f) => f.id === 'vague-pay'));
  assert.ok(out.findings.some((f) => f.id === 'vague-role'));
  const fee = out.findings.find((f) => f.id === 'fee');
  assert.match(fee.quote, /培训费/);
  assert.match(fee.ask, /培训费|押金/);
});

test('“不收取任何押金或培训费”不会被误报为收费', () => {
  const out = analyzeJobCopy('公司承诺入职不收取任何培训费、押金，也无需提供身份证原件。');
  assert.equal(out.findings.some((f) => f.id === 'fee'), false);
  assert.ok(out.summary.includes('没有命中'));
});

test('正常文案也可能因为没写清固定工资、社保等进入面谈卡', () => {
  const out = analyzeJobCopy('招聘新媒体运营，喜欢内容创作，团队氛围好，有成长空间。');
  assert.ok(out.missingTopics.some((t) => t.id === 'fixed-pay'));
  assert.ok(out.missingTopics.some((t) => t.id === 'insurance'));
  assert.equal(out.findings.length, 0);
});

test('空文案是合法选填状态，不报错、不硬分析', () => {
  const out = analyzeJobCopy('   ');
  assert.equal(out.provided, false);
  assert.equal(out.findings.length, 0);
  assert.match(out.summary, /没有提供招聘文案/);
});
