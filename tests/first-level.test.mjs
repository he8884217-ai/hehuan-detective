import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFirstLevel, groupFirstGateReasons } from '../first-level.mjs';

const fact = (key, label, value, display) => ({ key, label, value, display, found: true, conflict: false, evidence: [] });
const factsComplete = [
  fact('creditCode', '统一社会信用代码', '91310000590397350D', '91310000590397350D'),
  fact('legalRepresentative', '法定代表人', '刘伟', '刘伟'),
  fact('registeredCapital', '注册资本', '31716.6663万元', '31716.6663万元'),
  fact('foundedAt', '成立日期', '2012-02-13', '2012-02-13'),
  fact('status', '经营状态', 'normal', '存续'),
  fact('insuredCount', '参保人数', 75, '75 人'),
];
const riskClear = { level: 'clear', matches: [] };
const answersGood = { subject: 'consistent', feeRisk: 'none' };

test('六项关键资料齐全、无公开风险、用户确认一致且未收费：通过第一关', () => {
  const out = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: answersGood });
  assert.equal(out.decision, 'continue');
  assert.match(out.headline, /初查通过/);
  assert.ok(out.cautions.some((x) => /不等于官方无记录/.test(x)));
});

test('用户反馈被要求先交钱：不通过并说明原因', () => {
  const out = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: { subject: 'consistent', feeRisk: 'seen' } });
  assert.equal(out.decision, 'not_recommended');
  assert.match(out.headline, /暂不推荐/);
  assert.ok(out.reasons.some((x) => /先交钱|先停|不付款/.test(x)));
});

test('登记状态异常：直接不通过', () => {
  const facts = factsComplete.map((f) => f.key === 'status' ? { ...f, value: 'abnormal', display: '吊销' } : f);
  const out = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood });
  assert.equal(out.decision, 'not_recommended');
  assert.ok(out.reasons.some((x) => /吊销/.test(x)));
});

test('公开检索发现执行/失信风险报道：直接不通过', () => {
  const risk = { level: 'danger', matches: [{ title: '某公司被列为失信被执行人' }] };
  const out = evaluateFirstLevel({ facts: factsComplete, risk, answers: answersGood });
  assert.equal(out.decision, 'not_recommended');
  assert.ok(out.reasons.some((x) => /失信|风险报道/.test(x)));
});

test('已有明确红线时，原因聚焦风险，不把缺失项堆在一起稀释重点', () => {
  const risk = { level: 'danger', matches: [{ title: '某公司被列为失信被执行人' }] };
  const out = evaluateFirstLevel({ facts: [], risk, answers: {}, final: true });
  assert.equal(out.decision, 'not_recommended');
  assert.equal(out.reasons.length, 1);
  assert.match(out.reasons[0], /失信|风险报道/);
  assert.ok(out.missing.some((m) => m.key === 'creditCode'));
});

test('缺失关键资料：预览时提示补充；按最坏情况提交则不通过', () => {
  const facts = [{ key: 'status', label: '经营状态', value: null, display: '暂未查到', found: false, conflict: false }];
  const preview = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood });
  assert.equal(preview.decision, 'pending');
  assert.match(preview.summary, /经营状态/);
  assert.ok(preview.missing.some((m) => m.key === 'status'));
  const final = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood, final: true });
  assert.equal(final.decision, 'not_recommended');
  assert.equal(final.blocking, 'missing');
  assert.match(final.headline, /资料不足/);
  assert.ok(final.missing.some((m) => m.key === 'insuredCount'));
});

test('关键资料齐全，仅一项普通资料（如成立日期）来源冲突：标黄为信息不完整，仍可通过', () => {
  const facts = factsComplete.map((f) => f.key === 'foundedAt' ? { ...f, conflict: true, note: '不同来源不一致' } : f);
  const preview = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood });
  assert.equal(preview.decision, 'continue');
  assert.equal(preview.incomplete, true);
  assert.match(preview.headline, /信息不完整/);
  assert.ok(preview.conflicts.some((x) => x.key === 'foundedAt'));
  assert.ok(preview.cautions.some((x) => /成立日期.*不一致/.test(x)));
  assert.equal(preview.missing.length, 0);
});

test('完全缺失关键资料仍然标红不通过；但来源冲突不算完全缺失', () => {
  const missingCapital = factsComplete.map((f) => f.key === 'registeredCapital' ? { ...f, found: false, value: null, display: '暂未查到', conflict: false } : f);
  const out = evaluateFirstLevel({ facts: missingCapital, risk: riskClear, answers: answersGood, final: true });
  assert.equal(out.decision, 'not_recommended');
  assert.equal(out.blocking, 'missing');
  assert.ok(out.reasons.some((x) => /注册资本.*没有从公开渠道查到/.test(x)));
  const conflictOnly = factsComplete.map((f) => f.key === 'registeredCapital' ? { ...f, conflict: true } : f);
  const yellow = evaluateFirstLevel({ facts: conflictOnly, risk: riskClear, answers: answersGood, final: true });
  assert.equal(yellow.decision, 'continue');
  assert.equal(yellow.incomplete, true);
});

test('参保人数完全缺失，但有A股员工人数作参考：标黄“待核实”放行，不冒充参保人数', () => {
  const facts = [
    ...factsComplete.map((f) => f.key === 'insuredCount' ? { ...f, found: false, value: null, display: '暂未查到', conflict: false } : f),
    { key: 'employeeCount', label: '员工人数', value: 43074, display: '43,074 人', found: true, conflict: false, evidence: [], note: '员工总数，不是参保人数' },
  ];
  const out = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood, final: true });
  assert.equal(out.decision, 'continue');
  assert.equal(out.incomplete, true);
  assert.match(out.headline, /信息不完整/);
  assert.equal(out.missing.some((m) => m.key === 'insuredCount'), false);
  assert.ok(out.substitutes.some((s) => s.key === 'insuredCount'));
  assert.ok(out.cautions.some((x) => /员工人数.*不等于参保人数|员工人数.*参考/.test(x)));
});

test('统一社会信用代码来源冲突仍属于身份锚点未对齐：不通过', () => {
  const facts = factsComplete.map((f) => f.key === 'creditCode' ? { ...f, conflict: true } : f);
  const out = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood, final: true });
  assert.equal(out.decision, 'not_recommended');
  assert.ok(out.reasons.some((x) => /统一社会信用代码.*不一致/.test(x)));
});

test('用户补充经营状态为正常：关键资料齐全时才可通过', () => {
  const factsNoStatus = factsComplete.filter((f) => f.key !== 'status');
  const facts = [...factsNoStatus, { key: 'status', label: '经营状态', value: null, display: '暂未查到', found: false }];
  const out = evaluateFirstLevel({ facts, risk: riskClear, answers: { ...answersGood, supplementStatus: 'normal' } });
  assert.equal(out.decision, 'continue');
  assert.ok(out.cautions.some((x) => /你补充的/.test(x)));
});

test('自动风险查询失败时：未补充按最坏情况不通过；官网查到无记录才可继续', () => {
  const unknownRisk = { level: 'unknown', matches: [] };
  const preview = evaluateFirstLevel({ facts: factsComplete, risk: unknownRisk, answers: answersGood });
  assert.equal(preview.decision, 'pending');
  assert.ok(preview.missing.some((m) => m.key === 'judicial'));
  const final = evaluateFirstLevel({ facts: factsComplete, risk: unknownRisk, answers: answersGood, final: true });
  assert.equal(final.decision, 'not_recommended');
  assert.ok(final.reasons.some((x) => /失信情况还没有确认|最坏情况/.test(x)));
  const cleared = evaluateFirstLevel({ facts: factsComplete, risk: unknownRisk, answers: { ...answersGood, riskManual: 'clear' } });
  assert.equal(cleared.decision, 'continue');
});

test('用户官网查到仅有被执行人记录（非失信）：按蓝图标黄放行、不直接否决', () => {
  const out = evaluateFirstLevel({ facts: factsComplete, risk: { level: 'unknown', matches: [] }, answers: { ...answersGood, riskManual: 'executed' } });
  assert.equal(out.decision, 'continue');
  assert.equal(out.incomplete, true);
  assert.ok(out.cautions.some((x) => /被执行人/.test(x)));
});

test('主体“解释过”或“还没确认”、收费“还没谈到”：都不算通过', () => {
  const explained = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: { subject: 'explained', feeRisk: 'none' } });
  assert.equal(explained.decision, 'not_recommended');
  const unknown = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: { subject: 'unknown', feeRisk: 'none' }, final: true });
  assert.equal(unknown.decision, 'not_recommended');
  const untalked = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: { subject: 'consistent', feeRisk: 'untalked' }, final: true });
  assert.equal(untalked.decision, 'not_recommended');
});

test('参保人数为 0 只提醒，不直接筛下', () => {
  const facts = factsComplete.map((f) => f.key === 'insuredCount' ? { ...f, value: 0, display: '0 人' } : f);
  const out = evaluateFirstLevel({ facts, risk: riskClear, answers: answersGood });
  assert.equal(out.decision, 'continue');
  assert.ok(out.cautions.some((x) => /参保人数为 0/.test(x)));
});

test('空白回答：预览提示；按最坏情况提交则未通过', () => {
  const preview = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: {} });
  assert.equal(preview.decision, 'pending');
  assert.ok(preview.missing.some((m) => m.key === 'subject'));
  assert.ok(preview.missing.some((m) => m.key === 'feeRisk'));
  const final = evaluateFirstLevel({ facts: factsComplete, risk: riskClear, answers: {}, final: true });
  assert.equal(final.decision, 'not_recommended');
  assert.ok(final.reasons.some((x) => /主体一致/.test(x)));
  assert.ok(final.reasons.some((x) => /先交钱|收费/.test(x)));
});

test('0/6 样本的第一关失败原因可以按“身份 / 状态 / 风险”分组，不改变原文', () => {
  const out = evaluateFirstLevel({ facts: [], risk: { level: 'unknown', matches: [] }, answers: {}, final: true });
  assert.equal(out.decision, 'not_recommended');
  const groups = groupFirstGateReasons(out.reasons);
  assert.deepEqual(groups.map((g) => g.label), ['身份 / 主体', '状态 / 经营资料', '风险 / 收费']);
  assert.ok(groups[0].items.some((x) => /统一社会信用代码/.test(x)));
  assert.ok(groups[0].items.some((x) => /法定代表人/.test(x)));
  assert.ok(groups[1].items.some((x) => /注册资本/.test(x)));
  assert.ok(groups[1].items.some((x) => /参保人数/.test(x)));
  assert.ok(groups[2].items.some((x) => /被执行|失信/.test(x)));
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), out.reasons.length);
});
