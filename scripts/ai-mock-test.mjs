import http from 'node:http';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 用本地假的 OpenAI 兼容服务验证：
 * 免费搜索全部失败时，AI 联网兜底能识别候选、填写资料、兜底第二关背景；
 * 同时验证设置保存、连接测试、关闭后回退。
 * 测完会关闭 AI 设置，不保留假 Key。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = process.env.APP_URL || 'http://127.0.0.1:4180';
const PORT = 9361;
const MOCK_MODEL = 'mock-search-model';
let mode = 'ai';

const mock = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const prompt = String(body?.messages?.at(-1)?.content || '');
  let payload;
  if (prompt.includes('"candidates"')) {
    payload = { candidates: [{ name: '测试AI科技有限公司', reason: 'mock 识别：简称与地区匹配', source: 'https://example.test/company' }] };
  } else if (prompt.includes('"fields"')) {
    payload = {
      fields: {
        creditCode: { value: '91310000ABCDEFGHJK', source: 'https://example.test/company' },
        registrationNumber: { value: '310000000000001', source: 'https://example.test/company' },
        legalRepresentative: { value: '张三', source: 'https://example.test/company' },
        registeredCapital: { value: '1000万元', source: 'https://example.test/company' },
        foundedAt: { value: '2020-01-02', source: 'https://example.test/company' },
        status: { value: '存续', source: 'https://example.test/company' },
        insuredCount: { value: 25, source: 'https://example.test/report' },
        employeeCount: { value: 30, source: 'https://example.test/report' },
      },
      risk: { level: 'clear', matches: [] },
    };
  } else if (prompt.includes('"categories"')) {
    payload = {
      categories: [
        { id: 'penalty', status: 'not_found', findings: [] },
        { id: 'abnormal', status: 'not_found', findings: [] },
        { id: 'labor', status: 'not_found', findings: [] },
        { id: 'justice', status: 'not_found', findings: [] },
        { id: 'reputation', status: 'found', findings: [{ severity: 'low', title: 'mock 口碑线索：员工提到加班', source: 'https://example.test/review', excerpt: 'mock', why: '只作线索' }] },
      ],
    };
  } else {
    payload = { ok: true, message: 'connection ok' };
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ id: 'mock', model: MOCK_MODEL, choices: [{ message: { role: 'assistant', content: JSON.stringify(payload) } }], usage: { total_tokens: 1 } }));
});
await new Promise((resolve) => mock.listen(PORT, '127.0.0.1', resolve));

async function api(pathname, options = {}) {
  const res = await fetch(`${APP}${pathname}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(120000),
  });
  const data = await res.json();
  return { res, data };
}

let ok = false;
try {
  let r = await api('/api/settings/ai', { method: 'POST', body: JSON.stringify({ enabled: true, baseUrl: `http://127.0.0.1:${PORT}/v1`, model: MOCK_MODEL, apiKey: 'sk-mock-key-1234' }) });
  assert.equal(r.res.status, 200);
  assert.equal(r.data.configured, true);
  console.log('settings saved:', r.data);

  r = await api('/api/settings/ai/test', { method: 'POST', body: '{}' });
  assert.equal(r.res.status, 200);
  assert.equal(r.data.ok, true);
  console.log('connection test:', r.data);

  // 免费通道此刻被冷却；候选应靠 AI 兜底。
  r = await api('/api/search?q=' + encodeURIComponent('测试AI科技'));
  assert.equal(r.res.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.candidates[0].name, '测试AI科技有限公司');
  assert.match(r.data.candidates[0].evidence[0].source, /AI/);
  console.log('search fallback candidate:', r.data.candidates[0].name, '/', r.data.candidates[0].evidence[0].source);

  // 免费查询全挂 -> AI 自动识别并填写第一关资料 + 风险。
  r = await api('/api/lookup', { method: 'POST', body: JSON.stringify({ name: '测试AI科技有限公司' }) });
  assert.equal(r.res.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.aiUsed, true);
  const facts = Object.fromEntries(r.data.facts.map((f) => [f.key, f]));
  for (const [key, value] of [['creditCode', '91310000ABCDEFGHJK'], ['legalRepresentative', '张三'], ['registeredCapital', '1000万元'], ['foundedAt', '2020-01-02'], ['insuredCount', 25]]) {
    assert.equal(facts[key].value, value, `${key} ${JSON.stringify(facts[key])}`);
  }
  assert.equal(r.data.risk.level, 'clear');
  console.log('lookup AI filled:', Object.fromEntries(Object.entries(facts).filter(([, f]) => f.found).map(([k, f]) => [k, f.display])));

  // 免费背景全挂 -> AI 兜底五类背景。
  r = await api('/api/second', { method: 'POST', body: JSON.stringify({ name: '测试AI科技有限公司', jobText: '' }) });
  assert.equal(r.res.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.background.aiUsed, true);
  assert.equal(r.data.background.categories.length, 5);
  assert.equal(r.data.background.categories.find((c) => c.id === 'reputation').findings[0].title, 'mock 口碑线索：员工提到加班');
  console.log('background AI fallback:', r.data.background.sourceMode, '/ found', r.data.background.foundCount);

  // 关闭 AI 后不再走 AI；假 Key 清除。
  r = await api('/api/settings/ai', { method: 'POST', body: JSON.stringify({ enabled: false, clearKey: true }) });
  assert.equal(r.data.enabled, false);
  assert.equal(r.data.hasKey, false);
  ok = true;
  console.log('AI mock integration OK');
} finally {
  mock.close();
  try {
    const settingsPath = path.join(ROOT, '.data', 'ai-settings.json');
    if (fs.existsSync(settingsPath)) fs.rmSync(settingsPath);
  } catch {}
  if (!ok) process.exitCode = 1;
}
