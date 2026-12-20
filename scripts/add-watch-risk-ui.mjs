import fs from 'node:fs';
let s = fs.readFileSync('public/app.js', 'utf8');
// 1) riskLine: support watch level
const oldRiskLine = s.slice(s.indexOf('function riskLine(lookup) {'), s.indexOf('\nfunction renderOfficialPanel()'));
const newRiskLine = `function riskLine(lookup) {
  const level = lookup.risk?.level || 'unknown';
  const danger = level === 'danger';
  const watch = level === 'watch';
  const unknown = level === 'unknown';
  return \`<div class="risk-line"><b class="\${danger ? 'danger' : watch ? 'danger' : unknown ? 'unknown' : 'clear'}">\${danger ? '发现风险线索' : watch ? '发现被执行线索（非失信）' : unknown ? '风险查询未完成' : '未见明显公开风险报道'}</b><span>\${danger ? '公开检索出现执行/失信等报道，详见下方结果依据。' : watch ? '公开检索出现“被执行人 / 执行标的”报道，但未到失信或限高；先标黄，建议核实金额与履行情况。' : unknown ? '这次没有确认执行/失信情况，不能当作没有记录；请到官方入口核验后补充。' : '基于公开搜索摘要，不等于官方无记录。'}</span></div>\`;
}
`;
s = s.replace(oldRiskLine, newRiskLine);
// 2) gate riskWatch const
s = s.replace("  const riskDanger = riskLevel === 'danger';\n  const riskUnknown = riskLevel === 'unknown';",
  "  const riskDanger = riskLevel === 'danger';\n  const riskWatch = riskLevel === 'watch';\n  const riskUnknown = riskLevel === 'unknown';");
// 3) Q3 ternary add watch branch
const q3old = "${riskDanger ? `<div class=\"gate-auto warn\">公开检索出现 ${lookup.risk.matches.length} 条相关风险报道。</div>` : riskUnknown ?";
const q3new = "${riskDanger ? `<div class=\"gate-auto warn\">公开检索出现 ${lookup.risk.matches.length} 条相关风险报道。</div>` : riskWatch ? `<div class=\"gate-auto warn\">公开检索出现 ${lookup.risk?.matches?.length || 0} 条被执行人线索（未到失信/限高）；先标黄，建议核实金额与履行情况。</div>` : riskUnknown ?";
s = s.replace(q3old, q3new);
// 4) computeScore: watch risk level handling
s = s.replace("  if (rl === 'unknown') risk = 12;\n  if (rl === 'danger') { risk = 0; flags.highRisk = true; }",
  "  if (rl === 'unknown') risk = 12;\n  if (rl === 'watch') risk = 14;\n  if (rl === 'danger') { risk = 0; flags.highRisk = true; }");
// 5) closing concerns: add watch/watchManual caution
s = s.replace("  const job = second?.jobAnalysis;",
  "  if (first.risk === 'watch' || first.risk === 'warning') pending.push('公开检索出现被执行线索（非失信）；建议核实执行金额、案由与履行情况。');\n  const job = second?.jobAnalysis;");
fs.writeFileSync('public/app.js', s);
console.log('watch-risk UI patched');
