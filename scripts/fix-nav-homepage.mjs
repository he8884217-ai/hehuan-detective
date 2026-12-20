import fs from 'node:fs';
let s = fs.readFileSync('public/index.html', 'utf8');
// 1) 删除首页充电横条
const stripStart = s.indexOf('<div class="sponsor-strip"');
if (stripStart !== -1) {
  const stripEnd = s.indexOf('</div>', s.indexOf('assets/sponsor/alipay.jpg')) + '</div>'.length;
  s = s.slice(0, stripStart) + s.slice(stripEnd).replace(/^\s*\r?\n/, '');
}
// 2) 侧栏改名
s = s.replace('<span>文档 · 支持</span>', '<span>相关资源</span>');
s = s.replace('<em>新</em>', '<em>Docs</em>');
fs.writeFileSync('public/index.html', s);
console.log('sponsor-strip removed:', !s.includes('sponsor-strip'), '| nav renamed:', s.includes('<span>相关资源</span>'));
