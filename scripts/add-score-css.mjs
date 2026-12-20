import fs from 'node:fs';
const file = 'public/styles.css';
let css = fs.readFileSync(file, 'utf8');
if (css.includes('.closing-score {')) {
  console.log('score css already present');
} else {
  const anchor = '.closing-verdict {';
  const idx = css.indexOf(anchor);
  if (idx === -1) throw new Error('anchor not found');
  const block = `/* 结案评分块 */
.closing-score { display: flex; gap: 22px; align-items: center; margin-top: 13px; padding: 18px 24px; border: 1px solid #f0d3dd; border-radius: 12px; background: #fff; box-shadow: 0 10px 26px rgba(214, 106, 143, .08); }
.closing-score-num { flex: none; text-align: center; padding-right: 20px; border-right: 1px dashed #f0d3dd; }
.closing-score-num strong { display: block; font-family: var(--serif); font-size: 46px; line-height: 1.05; color: #c9436f; }
.closing-score-num small { color: #a37f8d; font-size: 11px; }
.closing-band { display: inline-block; margin-top: 7px; padding: 3px 10px; border-radius: 999px; background: #fce4ee; color: #b04a72; font-size: 11px; font-weight: 600; }
.closing-score-body { flex: 1; min-width: 0; }
.closing-pct { margin-bottom: 9px; color: #59303f; font-size: 13px; }
.closing-pct b { font-family: var(--serif); font-size: 17px; color: #c9436f; }
.closing-pct small { color: #a37f8d; font-size: 10px; }
.score-bar { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
.score-bar-label { width: 110px; flex: none; color: #6d5560; font-size: 10.5px; }
.score-bar-track { flex: 1; height: 9px; border-radius: 999px; background: #f7e3ea; overflow: hidden; }
.score-bar-track i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #f27ba3, #e05a92); }
.score-bar-num { width: 44px; flex: none; text-align: right; color: #8a6a75; font-size: 10px; font-family: Georgia, serif; }
.score-note { display: block; margin-top: 8px; color: #a08a92; font-size: 9.5px; line-height: 1.7; }
`;
  css = css.slice(0, idx) + block + '\n' + css.slice(idx);
  fs.writeFileSync(file, css);
  console.log('score css inserted');
}
