import fs from 'node:fs';
let s = fs.readFileSync('public/app.js', 'utf8');
const a = '<div class="ai-actions"><button class="primary-btn" type="submit" id="save-ai-settings">';
const b = '<div class="ai-field"><label for="ai-owner-code">主人指令（保存 / 测试 / 清除时需要）</label><input type="password" id="ai-owner-code" maxlength="24" autocomplete="off" placeholder="6 位数字，存于服务端 .data/owner-code.json"><small>公网部署后只有主人能修改 AI 设置；普通访问者只能看状态。</small></div>\n        ' + a;
let n = 0;
if (s.includes(a)) { s = s.replace(a, b); n += 1; }
const c = "      model: $('#ai-model').value.trim(),\n    };";
const d = "      model: $('#ai-model').value.trim(),\n      ownerCode: $('#ai-owner-code')?.value.trim() || '',\n    };";
if (s.includes(c)) { s = s.replace(c, d); n += 1; }
const e = "body: '{}' });";
const f = "body: JSON.stringify({ ownerCode: $('#ai-owner-code')?.value.trim() || '' }) });";
if (s.includes(e)) { s = s.replace(e, f); n += 1; }
const g = "body: JSON.stringify({ enabled: false, clearKey: true })";
const h = "body: JSON.stringify({ enabled: false, clearKey: true, ownerCode: $('#ai-owner-code')?.value.trim() || '' })";
if (s.includes(g)) { s = s.replace(g, h); n += 1; }
fs.writeFileSync('public/app.js', s);
console.log('settings-owner patches', n);
