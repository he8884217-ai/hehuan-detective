/**
 * 可选的“AI 联网调查”全局配置与调用。
 *
 * 只调用用户自己配置的 OpenAI 兼容 Chat Completions 接口；密钥只保存在本机服务端。
 * AI 识别的资料一律标为“AI联网检索（未官方核验）”，不能当成官方登记原文。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '.data');
const SETTINGS_FILE = path.join(DATA_DIR, 'ai-settings.json');
export const AI_SOURCE = 'AI联网检索（未官方核验）';
const DEFAULT_SYSTEM = '你是严谨的中国企业公开信息调查助手。只依据公开可核实信息，不猜测、不编造。只输出合法 JSON，不要 Markdown 代码块或额外解释。';

function readRaw() {
  try {
    const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function merged() {
  const raw = readRaw();
  return {
    enabled: raw.enabled === true || (!Object.keys(raw).length && !!process.env.AI_API_KEY),
    baseUrl: String(raw.baseUrl || process.env.AI_BASE_URL || '').trim().replace(/\/+$/, ''),
    apiKey: String(raw.apiKey || process.env.AI_API_KEY || '').trim(),
    model: String(raw.model || process.env.AI_MODEL || '').trim(),
  };
}

export function getAiSettings({ withSecret = false } = {}) {
  const cfg = merged();
  if (withSecret) return cfg;
  const key = cfg.apiKey;
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasKey: !!key,
    keyHint: key ? `${key.slice(0, 4)}…${key.slice(-4)}` : '',
    configured: !!(cfg.enabled && cfg.baseUrl && cfg.model && key),
  };
}

export function saveAiSettings(patch = {}) {
  if (patch.baseUrl !== undefined && patch.baseUrl !== '' && !/^https?:\/\//i.test(String(patch.baseUrl))) {
    throw new Error('API Base URL 需要以 http:// 或 https:// 开头');
  }
  const current = merged();
  const next = {
    enabled: patch.enabled === undefined ? current.enabled : !!patch.enabled,
    baseUrl: patch.baseUrl === undefined ? current.baseUrl : String(patch.baseUrl || '').trim().replace(/\/+$/, ''),
    model: patch.model === undefined ? current.model : String(patch.model || '').trim(),
    apiKey: patch.clearKey ? '' : (patch.apiKey === undefined || patch.apiKey === '' ? current.apiKey : String(patch.apiKey).trim()),
  };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return getAiSettings();
}

export function aiConfigured() {
  const cfg = merged();
  return !!(cfg.enabled && cfg.baseUrl && cfg.model && cfg.apiKey);
}

/** 配置的是 DeepSeek 官方 API 时，可以用同一个 Key 走它的 Search API（无需另配搜索 Key）。 */
export function deepseekSearchConfigured() {
  const cfg = merged();
  return !!(cfg.apiKey && /api\.deepseek\.com/i.test(cfg.baseUrl));
}

function searchSource(siteName) {
  const name = String(siteName || '');
  if (/^(qcc|企查查)$/i.test(name)) return '企查查摘要（DeepSeek搜索）';
  if (/shuidi|水滴/i.test(name)) return '水滴信用摘要（DeepSeek搜索）';
  if (/tianyancha|天眼查/i.test(name)) return '天眼查摘要（DeepSeek搜索）';
  if (/aiqicha|爱企查/i.test(name)) return '爱企查摘要（DeepSeek搜索）';
  if (/qixin|启信宝/i.test(name)) return '启信宝摘要（DeepSeek搜索）';
  if (/ccxe|财新|年报/i.test(name)) return '企业年报信息（DeepSeek搜索）';
  return `DeepSeek搜索·${name || '网页'}`;
}

/**
 * 免费网页搜索全部失败时，用当前配置的 DeepSeek API Key 调 DeepSeek Search API。
 * 返回和 research 搜索结果相同的结构；没有配置或失败时返回 null。
 */
export async function deepseekWebSearch(query, { count = 8 } = {}) {
  if (!deepseekSearchConfigured()) return null;
  const cfg = merged();
  try {
    const res = await fetch('https://api.deepseek.com/v1/tools/search', {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ query: String(query).slice(0, 300), count, need_content: false }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return (Array.isArray(data?.results) ? data.results : []).map((r) => {
      const text = `${r.title || ''} ${r.summary || r.snippet || ''}`.replace(/\s+/g, ' ').trim();
      return {
        title: String(r.title || '').replace(/\s+/g, ' ').trim(),
        text,
        compact: text.replace(/\s+/g, ''),
        url: String(r.url || ''),
        link: String(r.url || ''),
        source: searchSource(r.site_name),
      };
    }).filter((r) => r.title && r.text);
  } catch {
    return null;
  }
}

function extractJson(text) {
  let s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try { return JSON.parse(s); } catch { /* 继续截取 */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch { /* ignore */ }
  }
  throw new Error('AI 返回的内容不是合法 JSON');
}

async function callAi(messages, { maxTokens = 2400 } = {}) {
  const cfg = merged();
  if (!cfg.baseUrl || !cfg.model || !cfg.apiKey) throw new Error('AI 接口还没有配置完整');
  const endpoint = /\/chat\/completions$/i.test(cfg.baseUrl)
    ? cfg.baseUrl
    : `${cfg.baseUrl}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(95000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({ model: cfg.model, messages, temperature: 0.1, max_tokens: maxTokens }),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`AI 接口返回异常（HTTP ${res.status}）`); }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || `HTTP ${res.status}`;
    throw new Error(`AI 接口调用失败：${String(msg).slice(0, 240)}`);
  }
  let content = data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) content = content.map((x) => x?.text || '').join('');
  if (!content) {
    content = data?.output_text || data?.output?.[0]?.content?.[0]?.text || '';
  }
  if (!content) throw new Error('AI 接口没有返回内容');
  return { json: extractJson(content), raw: data };
}

function sourceEvidence(fieldLabel, source) {
  const text = String(source || '').trim();
  const isUrl = /^https?:\/\//i.test(text);
  return [{
    title: `AI 识别：${fieldLabel}`,
    source: AI_SOURCE,
    url: isUrl ? text : '',
    quote: text ? `AI 给出的来源标记：${text.slice(0, 170)}` : 'AI 未给出可点击来源，请务必人工核对官方登记。',
  }];
}

function makeFact(key, label, rawValue, { displayMode = 'text', source = '', forceFound = false } = {}) {
  let value = rawValue;
  let display = rawValue === null || rawValue === undefined || rawValue === '' ? '暂未查到' : String(rawValue).trim();
  if (value === null || value === undefined || value === '') {
    return { key, label, value: null, display: '暂未查到', found: false, evidence: [], note: 'AI 未给出该字段', conflict: false };
  }
  if (key === 'insuredCount') {
    const digits = String(value).replace(/[^\d]/g, '');
    if (!digits) return { key, label, value: null, display: '暂未查到', found: false, evidence: [], note: 'AI 给出的参保人数无法识别', conflict: false };
    value = Number(digits); display = `${Number(digits).toLocaleString('zh-CN')} 人`;
  }
  if (key === 'foundedAt') {
    const m = String(value).match(/(\d{4})\D{1,3}(\d{1,2})\D{1,3}(\d{1,2})/);
    if (!m) return { key, label, value: null, display: '暂未查到', found: false, evidence: [], note: 'AI 给出的成立日期无法识别', conflict: false };
    value = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    display = value;
  }
  return {
    key, label, value, display, found: true,
    evidence: sourceEvidence(label, source),
    note: forceFound ? source : '由 AI 联网检索识别；尚未官方核验，重要决定请以官方登记为准',
    conflict: false,
  };
}

/** AI 识别候选主体。没有结果或调用失败时返回 []，由调用方回退免费搜索。 */
export async function aiSearchCandidates(query) {
  if (!aiConfigured()) return [];
  const today = new Date().toISOString().slice(0, 10);
  const user = `今天是 ${today}。
用户输入的公司名称/简称："""${String(query).slice(0, 80)}"""
请识别最可能的中国公司主体（最多 5 个）。必须是通过公开渠道能查到的企业全称，不要把产品名、品牌名、人名当成公司全称；不确定时返回空数组，不要猜。
返回 JSON：
{"candidates":[{"name":"企业全称","reason":"识别依据（简称/地区/业务等）","source":"可点击来源URL或来源名称"}]}`;
  const { json } = await callAi([{ role: 'system', content: DEFAULT_SYSTEM }, { role: 'user', content: user }], { maxTokens: 1000 });
  const rows = Array.isArray(json?.candidates) ? json.candidates : [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const name = String(row?.name || '').trim();
    if (!name || name.length < 2 || name.length > 80 || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name, score: 100 - out.length * 5, synthetic: false, aiGenerated: true,
      evidence: [{ title: 'AI 联网识别主体', snippet: String(row.reason || '由 AI 根据公开网页识别').slice(0, 200), source: AI_SOURCE, url: /^https?:\/\//.test(String(row.source || '')) ? row.source : '' }],
    });
    if (out.length >= 5) break;
  }
  return out;
}

/** AI 查询并结构化企业基本资料和第一关风险。失败/无结果时返回 null，调用方回退现有通道。 */
export async function aiLookupCompany(target) {
  if (!aiConfigured()) return null;
  const today = new Date().toISOString().slice(0, 10);
  const user = `今天是 ${today}。请联网查询中国公司「${target}」的公开登记信息与当前公开风险。
只根据公开可核实的网页/官方记录填写；查不到就填 null，绝不猜测或编造。每项请尽量给出可点击来源 URL。
主体归属铁律（非常重要）：
1. 只查「${target}」这个全称完全一致的公司本体。名称前带城市/区域/行业前缀的是子公司（如“北京${去掉组织形式的公司名}有限公司”“厦门市万科企业股份有限公司”之于“万科企业股份有限公司”），它们的法定代表人、参保人数、被执行、处罚等一律不要填进 fields，也不要算进 risk。
2. 法定代表人以最新工商登记为准，注意近期变更；不要用子公司负责人、历史法人或集团高管冒充本体法定代表人。拿不准就填 null。
3. risk.matches 只收明确指向本体的记录。若发现子公司有明显风险，不要列进 matches，可以在 risk.note 里用一句话提示“存在子公司风险记录，未计入本体”。
返回 JSON（不要代码块）：
{
  "fields": {
    "creditCode": {"value": "18位统一社会信用代码或null", "source": "来源URL或来源名"},
    "registrationNumber": {"value": "工商注册号或null", "source": ""},
    "legalRepresentative": {"value": "法定代表人姓名或null", "source": ""},
    "registeredCapital": {"value": "如 16000万元", "source": ""},
    "foundedAt": {"value": "YYYY-MM-DD", "source": ""},
    "status": {"value": "当前登记状态，如 存续/在业/注销/吊销；不确定null", "source": ""},
    "insuredCount": {"value": 参保人数数字或null, "source": ""},
    "employeeCount": {"value": 员工总数数字或null, "source": ""}
  },
  "risk": {"level": "clear|danger|unknown", "matches": [{"title": "风险报道/公告标题", "url": "来源URL", "source": "来源名称", "snippet": "摘要", "why": "为什么值得注意"}]}
}
risk.level 只有在你确实查到指向本体的公开被执行/失信/限制高消费/严重违法风险记录时填 danger；确认没有时填 clear；无法确认填 unknown。`;
  try {
    const { json } = await callAi([{ role: 'system', content: DEFAULT_SYSTEM }, { role: 'user', content: user }], { maxTokens: 6000 });
    const f = json?.fields || {};
    const read = (key) => (f[key] && typeof f[key] === 'object' ? f[key].value : f[key]);
    const src = (key) => (f[key] && typeof f[key] === 'object' ? f[key].source : '');
    const facts = [
      makeFact('creditCode', '统一社会信用代码', read('creditCode'), { source: src('creditCode'), forceFound: true }),
      makeFact('registrationNumber', '工商注册号', read('registrationNumber'), { source: src('registrationNumber') }),
      makeFact('legalRepresentative', '法定代表人', read('legalRepresentative'), { source: src('legalRepresentative') }),
      makeFact('registeredCapital', '注册资本', read('registeredCapital'), { source: src('registeredCapital') }),
      makeFact('foundedAt', '成立日期', read('foundedAt'), { source: src('foundedAt') }),
    ];
    const rawStatus = read('status');
    let statusValue = null; let statusDisplay = '暂未查到';
    if (rawStatus !== null && rawStatus !== undefined && String(rawStatus).trim()) {
      const s = String(rawStatus).trim();
      if (/注销|吊销|撤销|停业|清算|歇业/.test(s)) statusValue = 'abnormal';
      else if (/存续|在业|开业|在册|在营|正常/.test(s)) statusValue = 'normal';
      else statusValue = 'unknown';
      statusDisplay = s;
    }
    facts.push({
      key: 'status', label: '经营状态', value: statusValue,
      display: statusDisplay, found: statusValue === 'normal' || statusValue === 'abnormal',
      evidence: statusDisplay !== '暂未查到' ? sourceEvidence('经营状态', src('status')) : [],
      note: '由 AI 联网检索识别；尚未官方核验', conflict: false,
    });
    facts.push(makeFact('insuredCount', '参保人数', read('insuredCount'), { source: src('insuredCount') }));
    const empRaw = read('employeeCount');
    if (empRaw !== null && empRaw !== undefined && String(empRaw).replace(/[^\d]/g, '')) {
      facts.push({
        key: 'employeeCount', label: '员工人数', value: Number(String(empRaw).replace(/[^\d]/g, '')),
        display: `${Number(String(empRaw).replace(/[^\d]/g, '')).toLocaleString('zh-CN')} 人`,
        found: true, evidence: sourceEvidence('员工人数', src('employeeCount')),
        note: 'AI 识别；员工人数不等于参保人数', conflict: false,
      });
    }
    // 做轻量格式校验，避免 AI 把不合格代码/日期硬填进来。
    const byKey = Object.fromEntries(facts.map((x) => [x.key, x]));
    if (byKey.creditCode.found && !/^[0-9A-HJ-NPQRTUWXY]{18}$/i.test(String(byKey.creditCode.value))) {
      byKey.creditCode.found = false; byKey.creditCode.value = null; byKey.creditCode.display = '暂未查到'; byKey.creditCode.note = 'AI 返回的信用代码格式不合法，已忽略';
    }
    const anyFound = facts.some((x) => x.found && x.key !== 'companyName');
    if (!anyFound) return null;
    const rawMatches = Array.isArray(json?.risk?.matches) ? json.risk.matches : [];
    const matches = rawMatches.map((m) => ({
      title: String(m?.title || m?.snippet || 'AI 检索到的风险线索').slice(0, 220),
      source: String(m?.source || AI_SOURCE), url: String(m?.url || ''),
      snippet: String(m?.snippet || m?.why || '').slice(0, 260),
    })).filter((m) => m.title).slice(0, 4);
    const rawLevel = String(json?.risk?.level || '').toLowerCase();
    const level = matches.length || rawLevel === 'danger' ? 'danger' : rawLevel === 'clear' ? 'clear' : 'unknown';
    const risk = {
      level, matches: level === 'danger' && !matches.length
        ? [{ title: 'AI 提示存在风险线索，但未返回具体条目', source: AI_SOURCE, url: '', snippet: '请到官方入口核验' }]
        : matches,
      note: [String(json?.risk?.note || '').trim(), '风险线索由 AI 联网检索识别，尚未官方核验。'].filter(Boolean).join(' '),
    };
    return { facts, risk };
  } catch (error) {
    if (process.env.DEBUG_AI) console.error('[aiLookup]', error.message);
    return null;
  }
}

/** AI 检索第二关五类公开背景；可带入搜索 API 的摘要作为证据（AI 模型本身不一定联网）。 */
export async function aiBackground(name, contextByCategory = null) {
  if (!aiConfigured()) return null;
  const today = new Date().toISOString().slice(0, 10);
  let contextText = '没有附带搜索摘要，请按你自己的联网/知识能力判断；不确定就标 unclear。';
  if (contextByCategory) {
    const chunks = [];
    for (const [id, rows] of Object.entries(contextByCategory)) {
      if (!Array.isArray(rows) || !rows.length) continue;
      const lines = rows.slice(0, 5).map((r, i) => `${i + 1}. ${String(r.title || '').slice(0, 120)}\n   ${String(r.text || r.snippet || '').replace(/\s+/g, ' ').slice(0, 300)}\n   URL: ${String(r.url || '')}`);
      chunks.push(`【${id}】\n${lines.join('\n')}`);
    }
    if (chunks.length) contextText = chunks.join('\n\n');
  }
  const user = `今天是 ${today}。请联网查询中国公司「${name}」以下五类公开背景，只列能指向该公司的公开网页/官方记录，不要编造：
1. penalty：行政处罚
2. abnormal：经营异常 / 严重违法失信
3. labor：劳动争议 / 欠薪 / 劳动仲裁
4. justice：被执行人 / 失信被执行人 / 限制消费
5. reputation：员工评价 / 招聘口碑（只收直接指向该公司的具体内容，不要收薪资聚合页）
下面是从搜索引擎 API 拿到的网页摘要（站点/标题/摘要/URL）。请注意：摘要里可能混有同名品牌、母公司或其他公司的信息；**只有明确提到「${name}」或明确是该公司的内容才能作为该公司的 findings**，看不出属于该公司的不要收录。
${contextText}
返回 JSON（不要代码块）：
{"categories":[
  {"id":"penalty","status":"found|not_found|unclear","findings":[{"severity":"high|medium|low","title":"标题","source":"来源","url":"URL","excerpt":"摘要","why":"为什么值得注意","date":"YYYY-MM-DD 或空"}]}
]}
所有 category id 都要返回。没查到就 status=not_found 且 findings 空数组；无法访问/无法确认就 unclear。不要为了凑数编造。`;
  try {
    const { json } = await callAi([{ role: 'system', content: DEFAULT_SYSTEM }, { role: 'user', content: user }], { maxTokens: 6000 });
    const cats = Array.isArray(json?.categories) ? json.categories : [];
    if (!cats.length) return null;
    return cats;
  } catch (error) {
    if (process.env.DEBUG_AI) console.error('[aiBackground]', error.message);
    return null;
  }
}

/** 设置页的“测试连接”：让模型只回一个 JSON。 */
export async function testAiConnection() {
  const { raw } = await callAi([
    { role: 'system', content: '只输出合法 JSON，不要解释。' },
    { role: 'user', content: '回复 {"ok":true,"message":"connection ok"}' },
  ], { maxTokens: 80 });
  return { ok: true, model: raw?.model || merged().model };
}
