import fs from 'node:fs';
const file = 'public/app.js';
let s = fs.readFileSync(file, 'utf8');
const reps = [
  ['已问清 ${result.askedOk}/${result.totalQuestions}</span></div>${questionHtml}</section>',
   '已问清 ${result.askedOk}/${result.totalQuestions}</span><button class="ghost-btn small third-quick" type="button" data-quick-third="interview">全部已问清</button></div>${questionHtml}</section>'],
  ['已对上 ${result.contractOk}/${result.totalChecks}</span></div>${contractHtml}</section>',
   '已对上 ${result.contractOk}/${result.totalChecks}</span><button class="ghost-btn small third-quick" type="button" data-quick-third="contract">全部一致 / 已写清</button></div>${contractHtml}</section>'],
  ["  $('#third-content').querySelectorAll('[data-third-interview]').forEach((btn) => btn.addEventListener('click', () => {",
   `  $('#third-content').querySelectorAll('[data-quick-third]').forEach((btn) => btn.addEventListener('click', () => {
    const kind = btn.dataset.quickThird;
    if (kind === 'interview') thirdQuestions().forEach((_, i) => { third.interview[i] = { ...(third.interview[i] || {}), status: 'ok' }; });
    else THIRD_CONTRACT_CHECKS.forEach((c) => { third.contract[c.id] = { ...(third.contract[c.id] || {}), status: 'ok' }; });
    saveArchiveSnapshot(); renderThird({ keepScroll: true });
    toast(kind === 'interview' ? '已全部标为「已问清」，可逐项改回。' : '已全部标为「一致 / 已写清」，可逐项改回。');
  }));
  $('#third-content').querySelectorAll('[data-third-interview]').forEach((btn) => btn.addEventListener('click', () => {`],
];
let n = 0;
for (const [a, b] of reps) { const c = s.split(a).length - 1; n += c; s = s.split(a).join(b); }
fs.writeFileSync(file, s);
console.log('quick-third patched', n);
