import fs from 'node:fs';
let s = fs.readFileSync('public/app.js', 'utf8');
const dup = 'function bindSettingsEvents() {function bindSettingsEvents() {';
if (s.includes(dup)) {
  s = s.replace(dup, 'function bindSettingsEvents() {');
  fs.writeFileSync('public/app.js', s);
  console.log('duplicated line fixed');
} else {
  console.log('no duplicate found');
}
