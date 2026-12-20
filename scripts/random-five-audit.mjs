import fs from 'node:fs';
import { evaluateFirstLevel } from '../first-level.mjs';
import { evaluateSecondGate } from '../second-level.mjs';
import { buildInterviewCard } from '../second-level.mjs';

const BASE = process.env.APP_URL || 'http://127.0.0.1:4180';
const samples = [
  { key: 'chengdu-jialun', group: 'small-private', originalInput: '成都佳伦机械有限公司', name: '成都佳伦机械有限公司', note: '随机抽自公开搜索里出现的小微公司名；search 返回 synthetic 候选' },
  { key: 'sichuan-derui', group: 'small-private', originalInput: '四川德睿星辰环境科技有限公司', name: '四川德睿星辰环境科技有限公司', note: '随机抽自公开搜索里出现的小微公司名；search 返回 synthetic 候选' },
  { key: 'qiangbang', group: 'listed', originalInput: '强邦新材', name: '安徽强邦新材料股份有限公司', note: 'A股随机抽取；短名搜索返回主候选 + 湖南强邦（同名近似）' },
  { key: 'shanghai-electric', group: 'listed', originalInput: '上海电气', name: '上海电气集团股份有限公司', note: 'A股随机抽取；短名搜索失败/返回502；改用全称后仍为 synthetic 候选' },
  { key: 'kinlong', group: 'listed', originalInput: '坚朗五金', name: '广东坚朗五金制品股份有限公司', note: 'A股随机抽取；短名搜索失败/返回502；改用全称后仍为 synthetic 候选' },
];

const out = { startedAt: new Date().toISOString(), samples: [] };
const save = () => fs.writeFileSync('artifacts/random-five-audit.json', JSON.stringify(out, null, 2));
save();

for (const sample of samples) {
  const record = { ...sample };
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}/api/lookup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: sample.name }), signal: AbortSignal.timeout(240000),
    });
    record.lookupStatus = res.status;
    record.lookup = await res.json();
    record.lookupMs = Date.now() - t0;
    if (res.ok) {
      const first = evaluateFirstLevel({ facts: record.lookup.facts, risk: record.lookup.risk, answers: { subject: 'consistent', feeRisk: 'none' }, final: true });
      record.firstGateSimulated = { decision: first.decision, blocking: first.blocking || null, headline: first.headline, reasons: first.reasons, missing: first.missing, cautions: first.cautions };
      const missingFacts = record.lookup.facts.filter((f) => f.key !== 'companyName' && !f.found).map((f) => f.label);
      record.missingFacts = missingFacts;
    }
  } catch (error) {
    record.lookupError = error.message;
    record.lookupMs = Date.now() - t0;
  }
  save();

  const t1 = Date.now();
  try {
    const res = await fetch(`${BASE}/api/second`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: sample.name, jobText: '' }), signal: AbortSignal.timeout(300000),
    });
    record.secondStatus = res.status;
    record.second = await res.json();
    record.secondMs = Date.now() - t1;
    if (res.ok) {
      const cats = record.second.background.categories.map((c) => ({ id: c.id, label: c.label, status: c.status, findings: c.findings.map((f) => ({ severity: f.severity, title: f.title, source: f.source })) }));
      record.backgroundSummary = cats;
      const firstForSecond = record.firstGateSimulated ? { decision: record.firstGateSimulated.decision, blocking: record.firstGateSimulated.blocking, reasons: record.firstGateSimulated.reasons } : null;
      const eval2 = evaluateSecondGate({ background: record.second.background, jobAnalysis: record.second.jobAnalysis, checks: {}, firstResult: firstForSecond });
      record.secondVerdict = { decision: eval2.decision, headline: eval2.headline, cautions: eval2.cautions };
      record.cardCount = buildInterviewCard({ background: record.second.background, jobAnalysis: record.second.jobAnalysis, firstFacts: record.lookup?.facts || [], firstAnswers: { subject: 'consistent', feeRisk: 'none' }, checks: {} }).length;
    }
  } catch (error) {
    record.secondError = error.message;
    record.secondMs = Date.now() - t1;
  }
  save();
  console.log(`\n=== ${sample.originalInput} -> ${sample.name} ===`);
  console.log('lookup', record.lookupStatus || record.lookupError, `${record.lookupMs}ms`, record.missingFacts ? `missing ${record.missingFacts.length}: ${record.missingFacts.join(',')}` : '');
  if (record.lookup?.facts) console.log(record.lookup.facts.map((f) => `${f.label}=${f.display}${f.note ? '（' + f.note + '）' : ''}`).join('\n'));
  console.log('firstGate', record.firstGateSimulated?.decision, record.firstGateSimulated?.reasons || '');
  console.log('second', record.secondStatus || record.secondError, `${record.secondMs}ms`);
  if (record.backgroundSummary) console.log('categories', record.backgroundSummary.map((c) => `${c.label}:${c.status}/${c.findings.length}`).join(' | '));
  if (record.secondVerdict) console.log('verdict', record.secondVerdict.decision, record.secondVerdict.headline, 'card', record.cardCount);
  out.samples.push(record);
  save();
}
out.finishedAt = new Date().toISOString();
save();
console.log('\nSaved artifacts/random-five-audit.json');
