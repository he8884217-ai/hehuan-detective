import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchCandidates, lookupCompany } from './research.mjs';
import { investigateBackground } from './background.mjs';
import { analyzeJobCopy } from './jobcopy.mjs';
import { getAiSettings, saveAiSettings, testAiConnection } from './ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const FEEDBACK_FILE = path.join(__dirname, '.data', 'feedback.json');
const PORT = Number(process.env.PORT || 4180);
const HOST = process.env.HOST || '0.0.0.0';
const SITE_PASSWORD = process.env.SITE_PASSWORD || '';
const PKG = JSON.parse(fsSync.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const STARTED_AT = new Date().toISOString();
const BUILD = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || '';

// 允许把 AI_API_KEY/AI_BASE_URL/AI_MODEL 写在项目根目录 .env（简单 KEY=VALUE，无需依赖）。
try {
  const envText = await fs.readFile(path.join(__dirname, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch { /* 没有 .env 是正常情况 */ }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error('请求内容过长');
  }
  try { return JSON.parse(raw || '{}'); } catch { throw new Error('请求格式有误'); }
}

function loadFeedback() {
  try {
    const list = JSON.parse(fsSync.readFileSync(FEEDBACK_FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function saveFeedback(list) {
  fsSync.mkdirSync(path.dirname(FEEDBACK_FILE), { recursive: true });
  fsSync.writeFileSync(FEEDBACK_FILE, JSON.stringify(list, null, 2));
}

const OWNER_CODE_FILE = path.join(__dirname, '.data', 'owner-code.json');
let loggedOwnerCode = false;

function ownerCode() {
  if (process.env.OWNER_CODE) return process.env.OWNER_CODE;
  try {
    return JSON.parse(fsSync.readFileSync(OWNER_CODE_FILE, 'utf8')).code || '';
  } catch {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    fsSync.mkdirSync(path.dirname(OWNER_CODE_FILE), { recursive: true });
    fsSync.writeFileSync(OWNER_CODE_FILE, JSON.stringify({ code }));
    if (!loggedOwnerCode) {
      loggedOwnerCode = true;
      console.log(`[侦探所] 主人查看口令已生成：${code}（存于 .data/owner-code.json，可自行修改）`);
    }
    return code;
  }
}

/* ===== 访问口令（可选）：部署时设置环境变量 SITE_PASSWORD 即可全站 API 加锁 ===== */
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function siteGateOk(req) {
  if (!SITE_PASSWORD) return true;
  try {
    return decodeURIComponent(parseCookies(req).site_code || '') === SITE_PASSWORD;
  } catch { return false; }
}

/* ===== 简单限流：按 IP 控制昂贵接口，防止公开后被刷 AI 额度 ===== */
const rateBuckets = new Map();
function rateLimit(req, key, max, windowMs) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'local';
  const k = `${key}:${ip}`;
  const now = Date.now();
  let b = rateBuckets.get(k);
  if (!b || now - b.resetAt > windowMs) { b = { count: 0, resetAt: now + windowMs }; rateBuckets.set(k, b); }
  b.count += 1;
  if (b.count > max) return { limited: true, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
  return { limited: false };
}

function tooMany(res, retryAfter) {
  return json(res, 429, { error: `操作有点频繁，请 ${retryAfter} 秒后再试。`, retryAfter });
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return json(res, 200, { ok: true, app: '合欢歡の侦探所', stage: '初查', time: new Date().toISOString() });
  }
  if (req.method === 'GET' && url.pathname === '/api/version') {
    return json(res, 200, { version: PKG.version || '0.0.0', build: BUILD, startedAt: STARTED_AT });
  }
  if (req.method === 'GET' && url.pathname === '/api/gate') {
    return json(res, 200, { required: !!SITE_PASSWORD, ok: siteGateOk(req) });
  }
  if (req.method === 'POST' && url.pathname === '/api/gate') {
    try {
      const { code } = await readBody(req);
      if (!SITE_PASSWORD) return json(res, 200, { ok: true });
      if (String(code || '') !== SITE_PASSWORD) return json(res, 403, { error: '访问口令不对。' });
      res.setHeader('Set-Cookie', `site_code=${encodeURIComponent(SITE_PASSWORD)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error.message || '口令校验失败' });
    }
  }
  // 除健康检查外，所有 API 都先过访问口令（部署时设置 SITE_PASSWORD 才启用；本机默认不设=开放）
  if (SITE_PASSWORD && !siteGateOk(req)) {
    return json(res, 401, { error: '需要访问口令才能使用。', gate: true });
  }
  if (req.method === 'GET' && url.pathname === '/api/settings/ai') {
    return json(res, 200, getAiSettings());
  }
  if (req.method === 'POST' && url.pathname === '/api/settings/ai') {
    try {
      const body = await readBody(req);
      if (String(body.ownerCode || '') !== ownerCode()) return json(res, 403, { error: '主人指令不对，只有主人能修改设置。' });
      delete body.ownerCode;
      const settings = saveAiSettings(body);
      return json(res, 200, settings);
    } catch (error) {
      return json(res, 400, { error: error.message || 'AI 设置保存失败' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/settings/ai/test') {
    try {
      const rlT = rateLimit(req, 'ai-test', 8, 10 * 60 * 1000);
      if (rlT.limited) return tooMany(res, rlT.retryAfter);
      const { ownerCode: oc } = await readBody(req);
      if (String(oc || '') !== ownerCode()) return json(res, 403, { error: '主人指令不对，只有主人能测试连接。' });
      const result = await testAiConnection();
      return json(res, 200, result);
    } catch (error) {
      return json(res, 400, { error: error.message || 'AI 连接测试失败' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/feedback') {
    try {
      const { text, contact = '' } = await readBody(req);
      const content = String(text || '').trim();
      if (content.length < 2) return json(res, 400, { error: '建议内容太短啦，写两句吧。' });
      if (content.length > 500) return json(res, 400, { error: '建议请控制在 500 字以内。' });
      const item = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        at: new Date().toISOString(),
        text: content,
        contact: String(contact || '').trim().slice(0, 60),
      };
      const list = loadFeedback();
      list.push(item);
      saveFeedback(list.slice(-200));
      return json(res, 200, { ok: true, item });
    } catch (error) {
      return json(res, 400, { error: error.message || '提交失败' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/feedback/list') {
    try {
      const { code } = await readBody(req);
      if (!ownerCode() || String(code) !== ownerCode()) return json(res, 403, { error: '主人口令不对。' });
      const items = loadFeedback().sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      return json(res, 200, { items });
    } catch (error) {
      return json(res, 400, { error: error.message || '读取失败' });
    }
  }
  if (req.method === 'DELETE' && url.pathname === '/api/feedback') {
    try {
      const { id, code } = await readBody(req);
      if (!ownerCode() || String(code) !== ownerCode()) return json(res, 403, { error: '主人口令不对。' });
      const list = loadFeedback().filter((x) => x.id !== id);
      saveFeedback(list);
      return json(res, 200, { ok: true });
    } catch (error) {
      return json(res, 400, { error: error.message || '删除失败' });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/search') {
    const rlS = rateLimit(req, 'search', 40, 10 * 60 * 1000);
    if (rlS.limited) return tooMany(res, rlS.retryAfter);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return json(res, 400, { error: '请输入公司名称或简称' });
    try {
      const candidates = await searchCandidates(q);
      return json(res, 200, { query: q, candidates });
    } catch (error) {
      console.error('[search]', error.message);
      return json(res, 502, { error: '这次免费搜索和 AI 兜底都没拿到结果（不是你的问题，多半是搜索渠道临时限频）。可以稍后再试；如果知道公司全称，可直接输入全称继续，再用“我来补充”填写官方资料。', detail: error.message });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/lookup') {
    try {
      const rlL = rateLimit(req, 'lookup', 25, 10 * 60 * 1000);
      if (rlL.limited) return tooMany(res, rlL.retryAfter);
      const { name } = await readBody(req);
      if (!name || typeof name !== 'string' || name.trim().length < 2) return json(res, 400, { error: '公司名称太短' });
      if (name.length > 80) return json(res, 400, { error: '公司名称太长' });
      const lookup = await lookupCompany(name.trim());
      const allFailed = lookup.queried.length > 0 && lookup.facts.every((f) => f.key === 'companyName' || !f.found);
      return json(res, 200, { ...lookup, lookupFailed: allFailed });
    } catch (error) {
      console.error('[lookup]', error.message);
      return json(res, 502, { error: '自动查询暂时没有完成。可以稍后重试，或在返回后按全称继续并手动补充必要信息。', detail: error.message });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/second') {
    try {
      const rl2 = rateLimit(req, 'second', 25, 10 * 60 * 1000);
      if (rl2.limited) return tooMany(res, rl2.retryAfter);
      const { name, jobText = '' } = await readBody(req);
      if (!name || typeof name !== 'string' || name.trim().length < 2) return json(res, 400, { error: '公司名称太短' });
      if (typeof jobText !== 'string') return json(res, 400, { error: '招聘文案格式有误' });
      if (jobText.length > 12000) return json(res, 400, { error: '招聘文案太长了，请精简到 12000 字以内。' });
      const [background, jobAnalysis] = await Promise.all([
        investigateBackground(name.trim()),
        Promise.resolve(analyzeJobCopy(jobText)),
      ]);
      return json(res, 200, { name: name.trim(), background, jobAnalysis });
    } catch (error) {
      console.error('[second]', error.message);
      return json(res, 502, { error: '复查的公开调查暂时没有完成。可以稍后重试。', detail: error.message });
    }
  }
  return json(res, 404, { error: '接口不存在' });
}

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const normalized = path.normalize(rel).replace(/^([.][.][\\/])+/, '');
  const filePath = path.join(PUBLIC_DIR, normalized);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  try {
    const data = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': path.extname(filePath) === '.html' ? 'no-store' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    if (url.pathname === '/first-level.mjs') {
      const code = await fs.readFile(path.join(__dirname, 'first-level.mjs'));
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(code);
    }
    if (url.pathname === '/official-channels.mjs') {
      const code = await fs.readFile(path.join(__dirname, 'official-channels.mjs'));
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(code);
    }
    if (url.pathname === '/second-level.mjs') {
      const code = await fs.readFile(path.join(__dirname, 'second-level.mjs'));
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(code);
    }
    return await serveStatic(res, url.pathname);
  } catch (error) {
    console.error('[server]', error);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('服务暂时开小差了');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`合欢歡の侦探所 已启动：http://${HOST}:${PORT}`);
  console.log('初查 · 公开网络检索版（本机运行）');
  ownerCode();
});
