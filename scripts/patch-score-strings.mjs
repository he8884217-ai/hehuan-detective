import fs from 'node:fs';
let s = fs.readFileSync('public/app.js', 'utf8');
const reps = [
  ["'不给分数，只给去不去的建议。'", "'侦探评分 + 推荐指数，仅供参考。'"],
  ['不给分数 · 只给去不去的建议', '侦探评分 ${computeScore().total} · 指数 ${computeScore().pct}%'],
  ['无分数 · 只给去不去的方向', '评分 + 推荐指数 · 仅作参考'],
  ['<span>进入复核 · 回来记一笔</span>${icon(\'arrow\')}', '<span>${secondPassed ? \'进入复核 · 回来记一笔\' : \'仍要复核 · 回来记一笔\'}</span>${icon(\'arrow\')}'],
  ["if (view === 'closing') setCrumb('结案总结');", "if (view === 'closing') setCrumb('4 · 结案总结');"],
  ['<div class="subject-eyebrow"><i></i> 结案总结 · 不改写任何一关结论</div>', '<div class="subject-eyebrow"><i></i> 4 · 结案总结 · 不改写任何一关结论</div>'],
  ['<span class="stage-coord">CASE CLOSING · SUMMARY ONLY</span>', '<span class="stage-coord">4 · CASE CLOSING · SUMMARY & SCORE</span>'],
];
let n = 0;
for (const [a, b] of reps) {
  const c = s.split(a).length - 1;
  n += c;
  s = s.split(a).join(b);
}
fs.writeFileSync('public/app.js', s);
console.log('replaced', n);
