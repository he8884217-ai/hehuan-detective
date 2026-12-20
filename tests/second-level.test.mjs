import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSecondGate, buildInterviewCard } from '../second-level.mjs';
import { analyzeJobCopy } from '../jobcopy.mjs';

function background(categories) {
  return { categories };
}

test('公开背景没有高关注线索、没有文案：可以把“可以去了解”和未确认项分开说', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'found', findings: [{ severity: 'low', categoryLabel: '员工评价', title: '匿名评价' }], official: '官网', ask: '团队流动？' },
  ]);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(bodyOr(out.decision), 'caution');
  assert.ok(out.cautions.some((x) => /公开搜索暂未确认/.test(x)));
  assert.ok(out.cautions.some((x) => /没有提供招聘文案/.test(x)));
});

test('公开检索出现失信被执行人：第二关直接转为先缓一缓', () => {
  const bg = background([
    { id: 'justice', label: '被执行人 / 失信 / 限制消费', status: 'found', findings: [{ severity: 'high', title: '某公司被列为失信被执行人', categoryLabel: '被执行人 / 失信 / 限制消费', why: '要看是否已履行。' }], official: '执行网', ask: '有没有被执行？' },
  ]);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(out.decision, 'not_recommended');
  assert.match(out.headline, /先缓一缓/);
  assert.ok(out.reasons.some((x) => /失信被执行人/.test(x)));
});

test('文案中先交培训费：高关注，影响建议，也进入面谈卡', () => {
  const bg = background([]);
  const text = '无需经验，月入过万；入职前先交培训费1980元，培训后考核再录用。';
  const analysis = analyzeJobCopy(text);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analysis, checks: {} });
  assert.equal(out.decision, 'not_recommended');
  const card = buildInterviewCard({ background: bg, jobAnalysis: analysis, firstFacts: [], firstAnswers: {}, checks: {} });
  assert.ok(card.some((x) => x.source === '招聘文案' && /培训费|押金/.test(x.question)));
});

test('文案没写清的内容也会生成面谈问题', () => {
  const bg = background([]);
  const analysis = analyzeJobCopy('招聘运营专员，负责社群维护，团队氛围好。');
  const card = buildInterviewCard({ background: bg, jobAnalysis: analysis, firstFacts: [], firstAnswers: {}, checks: {} });
  assert.ok(card.some((x) => x.source === '文案没写清'));
  assert.ok(card.some((x) => /社保|公积金/.test(x.question)));
});

test('官网补充记录会影响结论；标记官网未见记录则不再算未确认', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'not_found', findings: [], official: '官网', ask: '有没有劳动纠纷？' },
  ]);
  const clear = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: { penalty: { result: 'clear' }, labor: { result: 'clear' } } });
  assert.equal(clear.missingOfficial.includes('行政处罚'), false);
  const record = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: { penalty: { result: 'record', note: '公开行政处罚决定书显示被罚款 20 万元' } } });
  assert.ok(['caution', 'not_recommended'].includes(record.decision));
  assert.equal(record.missingOfficial.includes('行政处罚'), false);
});

test('五类公开背景全部 unavailable：不能给“可以去了解”，必须判为资料不足', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'unavailable', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'unavailable', findings: [], official: '官网', ask: '有没有劳动纠纷？' },
  ]);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(out.decision, 'insufficient');
  assert.match(out.headline, /暂时不能判断/);
  assert.equal(out.unavailableCount, 2);
});

test('背景只查到不足 60%（2 类里只查到 1 类）：判资料不足', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'unavailable', findings: [], official: '官网', ask: '有没有劳动纠纷？' },
  ]);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(out.decision, 'insufficient');
  assert.match(out.headline, /公开资料太少/);
});

test('第一关未通过：第二关不能改写成“可以去”；高风险仍先缓一缓', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
  ]);
  const firstMissing = { decision: 'not_recommended', blocking: 'missing', reasons: ['「法定代表人」没有从公开渠道查到。'] };
  const out1 = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {}, firstResult: firstMissing });
  assert.equal(out1.decision, 'not_recommended');
  assert.match(out1.headline, /初查仍未通过/);
  assert.ok(out1.reasons.some((x) => /初查：/.test(x)));
  const firstRed = { decision: 'not_recommended', blocking: 'red', reasons: ['你反馈对方要求先交钱。'] };
  const out2 = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {}, firstResult: firstRed });
  assert.equal(out2.decision, 'not_recommended');
  assert.match(out2.headline, /先缓一缓/);
});

test('所有背景都查过且没有风险：才允许“可以去了解”', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'not_found', findings: [], official: '官网', ask: '有没有劳动纠纷？' },
  ]);
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {}, firstResult: { decision: 'continue', blocking: null, reasons: [] } });
  assert.equal(out.decision, 'go');
});

test('第一关信息不完整（黄色）但无硬风险、背景无风险：第二关可以“可以去了解”，同时提醒冲突项', () => {
  const bg = background([
    { id: 'penalty', label: '行政处罚', status: 'not_found', findings: [], official: '官网', ask: '有没有处罚？' },
    { id: 'labor', label: '劳动争议', status: 'not_found', findings: [], official: '官网', ask: '有没有劳动纠纷？' },
  ]);
  const firstIncomplete = { decision: 'continue', incomplete: true, blocking: null, conflicts: [{ key: 'foundedAt', label: '成立日期' }] };
  const out = evaluateSecondGate({ background: bg, jobAnalysis: analyzeJobCopy(''), checks: {}, firstResult: firstIncomplete });
  assert.equal(out.decision, 'go');
  assert.match(out.headline, /可以去了解/);
  assert.equal(out.firstGateIncomplete, true);
  assert.ok(out.cautions.some((x) => /成立日期/.test(x)));
});

test('五类背景只缺 1–2 类、没有风险线索：科学放宽为“可以去了解”，不写谨慎去', () => {
  const labels = ['行政处罚', '经营异常 / 严重违法失信', '劳动争议 / 欠薪', '被执行人 / 失信 / 限制消费', '员工评价 / 招聘口碑'];
  const makeBg = (unavailableCount) => background(labels.map((label, i) => ({
    id: `c${i}`, label, status: i < unavailableCount ? 'unavailable' : 'not_found', findings: [], official: '官网', ask: '问一下？',
  })));
  const oneMissing = evaluateSecondGate({ background: makeBg(1), jobAnalysis: analyzeJobCopy(''), checks: {}, firstResult: { decision: 'continue', incomplete: true, conflicts: [{ label: '成立日期' }] } });
  assert.equal(oneMissing.decision, 'go');
  assert.match(oneMissing.headline, /可以去了解/);
  assert.ok(oneMissing.cautions.some((x) => /1 类公开背景查询没有完成/.test(x)));
  const twoMissing = evaluateSecondGate({ background: makeBg(2), jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(twoMissing.decision, 'go');
  const threeMissing = evaluateSecondGate({ background: makeBg(3), jobAnalysis: analyzeJobCopy(''), checks: {} });
  assert.equal(threeMissing.decision, 'insufficient');
  assert.match(threeMissing.headline, /公开资料太少/);
});

function bodyOr(x) { return x; }
