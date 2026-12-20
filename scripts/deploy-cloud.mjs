/**
 * 一键部署：GitHub（建仓库 + 推全部代码）→ Render（建 Docker Web Service → 等上线）。
 * 用法（PowerShell）：
 *   $env:GH_TOKEN='ghp_...'; $env:RENDER_TOKEN='rnd_...'; node scripts/deploy-cloud.mjs
 * 可选：$env:SITE_PASSWORD='...'; $env:OWNER_CODE='763675'; $env:DEPLOY_NAME='hehuan-detective'
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const GH_TOKEN = process.env.GH_TOKEN || '';
const RENDER_TOKEN = process.env.RENDER_TOKEN || '';
const SITE_PASSWORD = process.env.SITE_PASSWORD || '';
const OWNER_CODE = process.env.OWNER_CODE || '763675';
const NAME = process.env.DEPLOY_NAME || 'hehuan-detective';
if (!GH_TOKEN || !RENDER_TOKEN) { console.error('缺少 GH_TOKEN / RENDER_TOKEN'); process.exit(1); }

const GH = 'https://api.github.com';
const RD = 'https://api.render.com/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(method, url, body) {
  const res = await fetch(GH + url, {
    method,
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'hehuan-deploy', ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`GitHub ${method} ${url} -> ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data).slice(0, 400)}`);
  return data;
}

async function rd(method, url, body) {
  const res = await fetch(RD + url, {
    method,
    headers: { Authorization: `Bearer ${RENDER_TOKEN}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`Render ${method} ${url} -> ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data).slice(0, 600)}`);
  return data;
}

// ---------- 1. 收集文件 ----------
const SKIP_DIRS = new Set(['backups', 'artifacts', '.cache', '.data', 'node_modules', '.git']);
const SKIP_FILES = new Set(['.env', '.deploy-init.md']);
async function collect(dir, base = '') {
  const out = [];
  for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      out.push(...(await collect(path.join(dir, ent.name), rel)));
    } else if (ent.isFile()) {
      if (SKIP_FILES.has(ent.name) || ent.name.endsWith('.log')) continue;
      out.push(rel);
    }
  }
  return out;
}

// ---------- 2. GitHub 建仓库 + 推代码 ----------
const me = await gh('GET', '/user');
const owner = me.login;
console.log(`[1/5] GitHub 账号：${owner}`);

let repo = null;
try { repo = await gh('GET', `/repos/${owner}/${NAME}`); } catch (e) { if (!/-> 404/.test(e.message)) throw e; }
if (!repo) {
  repo = await gh('POST', '/user/repos', { name: NAME, description: '合欢歡の侦探所 · 公司初筛工具', private: false, auto_init: false, has_issues: false, has_wiki: false });
  console.log(`[2/5] 已新建仓库：${repo.html_url}`);
} else {
  console.log(`[2/5] 仓库已存在：${repo.html_url}`);
}
const repoUrl = `https://github.com/${owner}/${NAME}`;

// 空仓库不能直接调 Git Data API（blobs 会 409）：先用 Contents API 建一个初始提交
try {
  await gh('GET', `/repos/${owner}/${NAME}/git/ref/heads/main`);
} catch {
  await gh('PUT', `/repos/${owner}/${NAME}/contents/.deploy-init.md`, {
    message: 'init repository', content: Buffer.from('hehuan-detective deploy init\n').toString('base64'),
  });
  console.log('   已初始化空仓库（创建 main 分支）');
}

const files = await collect(ROOT);
console.log(`[3/5] 推送 ${files.length} 个文件…`);
let totalBytes = 0;
const blobs = [];
const CONCURRENCY = 6;
for (let i = 0; i < files.length; i += CONCURRENCY) {
  const batch = files.slice(i, i + CONCURRENCY);
  const rs = await Promise.all(batch.map(async (rel) => {
    const buf = await fsp.readFile(path.join(ROOT, rel));
    totalBytes += buf.length;
    const b = await gh('POST', `/repos/${owner}/${NAME}/git/blobs`, { content: buf.toString('base64'), encoding: 'base64' });
    return { path: rel, mode: '100644', type: 'blob', sha: b.sha };
  }));
  blobs.push(...rs);
  if ((i / CONCURRENCY) % 5 === 0) process.stdout.write(`   ${Math.min(i + CONCURRENCY, files.length)}/${files.length}\r`);
}
console.log(`   已上传 ${files.length} 个文件（${(totalBytes / 1048576).toFixed(2)} MB）`);

let parentSha = null;
try {
  const ref = await gh('GET', `/repos/${owner}/${NAME}/git/ref/heads/main`);
  parentSha = ref.object?.sha || null;
} catch { /* 空仓库 */ }
const tree = await gh('POST', `/repos/${owner}/${NAME}/git/trees`, { tree: blobs });
const commit = await gh('POST', `/repos/${owner}/${NAME}/git/commits`, { message: `Deploy ${NAME} v${JSON.parse(await fsp.readFile(path.join(ROOT, 'package.json'), 'utf8')).version} — ${new Date().toISOString()}`, tree: tree.sha, parents: parentSha ? [parentSha] : [] });
if (parentSha) await gh('PATCH', `/repos/${owner}/${NAME}/git/refs/heads/main`, { sha: commit.sha, force: true });
else await gh('POST', `/repos/${owner}/${NAME}/git/refs`, { ref: 'refs/heads/main', sha: commit.sha });
try { await gh('PATCH', `/repos/${owner}/${NAME}`, { default_branch: 'main' }); } catch { /* 已是 main */ }
console.log(`   commit ${commit.sha.slice(0, 10)} → ${repoUrl}`);

// ---------- 3. Render 建服务 ----------
const owners = await rd('GET', '/owners?limit=20');
const ownerId = owners[0]?.owner?.id;
if (!ownerId) throw new Error('找不到 Render workspace');
console.log(`[4/5] Render workspace：${owners[0].owner.name || ownerId}`);

const svcList = await rd('GET', '/services?limit=100');
let svc = (svcList || []).map((x) => x.service || x).find((s) => s.name === NAME);
let deployId = null;
if (svc) {
  console.log(`   服务已存在：${svc.id}（${svc.serviceDetails?.url || ''}）`);
} else {
  const envVars = [
    { key: 'HOST', value: '0.0.0.0' },
    { key: 'OWNER_CODE', value: OWNER_CODE },
  ];
  if (SITE_PASSWORD) envVars.push({ key: 'SITE_PASSWORD', value: SITE_PASSWORD });
  const created = await rd('POST', '/services', {
    type: 'web_service',
    name: NAME,
    ownerId,
    repo: repoUrl,
    branch: 'main',
    autoDeployTrigger: 'commit',
    envVars,
    serviceDetails: {
      runtime: 'docker',
      plan: 'free',
      region: 'singapore',
      healthCheckPath: '/api/health',
      numInstances: 1,
      envSpecificDetails: { dockerfilePath: './Dockerfile', dockerContext: '.' },
    },
  });
  svc = created.service || created;
  deployId = created.deployId || null;
  console.log(`   已创建服务：${svc.id}（${svc.serviceDetails?.url || '等待网址'}）`);
}
const svcId = svc.id;

// ---------- 4. 等部署上线 ----------
console.log('[5/5] 等待部署上线（首次 Docker 构建通常 1–3 分钟）…');
let status = '';
let deploy = null;
const t0 = Date.now();
while (Date.now() - t0 < 12 * 60 * 1000) {
  try {
    if (deployId) {
      deploy = await rd('GET', `/services/${svcId}/deploys/${deployId}`);
    } else {
      const list = await rd('GET', `/services/${svcId}/deploys?limit=1`);
      deploy = list?.[0]?.deploy || list?.[0] || null;
    }
  } catch (e) { console.log('   (轮询出错，继续)', String(e.message).slice(0, 120)); }
  const st = deploy?.status || 'unknown';
  if (st !== status) { status = st; console.log(`   [${Math.round((Date.now() - t0) / 1000)}s] deploy: ${st}`); }
  if (['live', 'build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated'].includes(st)) break;
  await sleep(8000);
}
if (status !== 'live') {
  console.error(`部署未成功：status=${status}`); 
  if (deployId) console.error(`详情：https://dashboard.render.com/web/${svcId}/deploys/${deployId}`);
  process.exit(2);
}
const urlRaw = svc.serviceDetails?.url || '';
const url = urlRaw.startsWith('http') ? urlRaw : `https://${urlRaw}`;
console.log(`\n✅ 部署成功：${url}`);
console.log(`Dashboard：https://dashboard.render.com/web/${svcId}`);

// ---------- 5. 等 HTTP 就绪 ----------
let ready = false;
for (let i = 0; i < 40; i += 1) {
  try {
    const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(15000) });
    if (r.ok) { ready = true; console.log('/api/health → 200 OK'); break; }
  } catch { /* 可能还在起 */ }
  await sleep(4000);
}
if (!ready) console.log('⚠️ 服务 live 但 HTTP 暂未响应（免费档冷启动可能需 30–60 秒，稍后再试）');
const info = { url, svcId, repoUrl, deployId, sitePasswordSet: !!SITE_PASSWORD, deployedAt: new Date().toISOString() };
await fsp.mkdir(path.join(ROOT, '.data'), { recursive: true });
await fsp.writeFile(path.join(ROOT, '.data', 'deploy-info.json'), JSON.stringify(info, null, 2));
console.log('\nDEPLOY_OK', JSON.stringify(info));
