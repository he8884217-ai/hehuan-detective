import { evaluateFirstLevel, QUESTION_OPTIONS, FIRST_GATE_REQUIRED, groupFirstGateReasons } from '/first-level.mjs';
import { sortedOfficialChannels, OFFICIAL_SELF_CHECK } from '/official-channels.mjs';
import { evaluateSecondGate, buildInterviewCard, userRecordSeverity } from '/second-level.mjs';
import {
  ARCHIVE_KEY, VERIFICATION_KEY, ARCHIVE_LIMIT, VERIFICATION_LIMIT, COMPARE_LIMIT,
  loadList, saveList, upsertArchive, deleteArchive, upsertVerification, deleteVerification,
  loadCompareIds, saveCompareIds, toggleCompareId,
} from '/library.js';

const $ = (sel) => document.querySelector(sel);

/* ===== 访问口令遮罩（部署时设置了 SITE_PASSWORD 才触发） ===== */
function showGateOverlay(message = '') {
  if ($('#gate-overlay')) return;
  const el = document.createElement('div');
  el.id = 'gate-overlay';
  el.innerHTML = `<div class="gate-box"><div class="gate-kicker">PRIVATE ACCESS · 访问口令</div><h3>这间侦探所需要口令</h3><p>输入访问口令后才能使用调查功能。口令由主人保管。</p><form id="gate-form"><input type="password" id="gate-code" placeholder="访问口令" autocomplete="off"><button class="primary-btn" type="submit"><span>进入</span></button></form><div class="gate-msg">${message || ''}</div></div>`;
  document.body.appendChild(el);
  $('#gate-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = $('#gate-code').value.trim();
    if (!code) return;
    try {
      const res = await fetch('/api/gate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      if (!res.ok) { $('.gate-msg').textContent = '口令不对，再试一次。'; return; }
      window.location.reload();
    } catch { $('.gate-msg').textContent = '网络开小差了，稍后再试。'; }
  });
  $('#gate-code').focus();
}

const __origFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await __origFetch(...args);
  if (res.status === 401) {
    try {
      const data = await res.clone().json();
      if (data && data.gate) showGateOverlay(data.error || '');
    } catch { /* ignore */ }
  }
  return res;
};

// 首次进入先检查是否需要访问口令
__origFetch('/api/gate').then((r) => r.json()).then((g) => {
  if (g && g.required && !g.ok) showGateOverlay();
}).catch(() => {});

// PWA：注册 service worker（仅静态资源缓存；API 始终联网）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

/* ===== 版本检测：云端重新部署后，已打开的页面提示刷新（数据在本地，不受影响） ===== */
let __knownVersionKey = '';
let __updateTimer = null;
async function checkAppVersion() {
  try {
    const res = await __origFetch('/api/version', { cache: 'no-store' });
    if (!res.ok) return;
    const v = await res.json();
    const key = `${v.version || ''}|${v.build || ''}|${v.startedAt || ''}`;
    if (!__knownVersionKey) { __knownVersionKey = key; return; }
    if (key !== __knownVersionKey && !$('#update-banner')) showUpdateBanner();
  } catch { /* 离线 / 未部署版本接口时忽略 */ }
}
function showUpdateBanner() {
  const el = document.createElement('div');
  el.id = 'update-banner';
  el.innerHTML = '<span>侦探所有新版本啦～刷新即可用上最新逻辑（已保存的档案不会丢）。</span><button type="button">刷新更新</button>';
  el.querySelector('button').addEventListener('click', () => window.location.reload());
  document.body.appendChild(el);
}
window.addEventListener('load', () => {
  checkAppVersion();
  __updateTimer = setInterval(checkAppVersion, 60000);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkAppVersion();
});

const browserStore = (() => {
  try {
    const s = window.localStorage;
    const probe = '__huanhe_probe__';
    s.setItem(probe, '1'); s.removeItem(probe);
    return s;
  } catch {
    return { getItem() { return null; }, setItem() {}, removeItem() {} };
  }
})();
const state = {
  view: 'home',
  query: '',
  candidates: [],
  lookup: null,
  selected: null,
  answers: {},
  result: null,
  requestSeq: 0,
  loadingTimer: null,
  editingFact: null,
  factDraft: '',
  second: null,
  third: null,
  loadingOrigin: 'first',
  archives: [],
  verifications: [],
  compareIds: [],
  autoRejected: false,
};
state.archives = loadList(browserStore, ARCHIVE_KEY);
state.verifications = loadList(browserStore, VERIFICATION_KEY);
state.compareIds = loadCompareIds(browserStore);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function icon(name, className = '') {
  const paths = {
    arrow: '<path d="M5 12h13m-5-6 6 6-6 6"/>',
    back: '<path d="m14 5-7 7 7 7"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 5 5"/>',
    shield: '<path d="M12 3.5 19 6v5.5c0 4.4-2.8 7.7-7 9.5-4.2-1.8-7-5.1-7-9.5V6l7-2.5Z"/><path d="m9 12 2.1 2.1 4-4.2"/>',
    alert: '<path d="M12 4 21 19H3L12 4Z"/><path d="M12 9v5m0 3v.2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8.5v.2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5m2.5 4.2a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
    check: '<path d="m5 12.5 4.4 4.4L19 6.8"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.7-4L3 10m0-6v6h6m-5 3a8 8 0 0 0 14.7 4L21 14m0 6v-6h-6"/>',
    home: '<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1v-8.5Z"/>',
  warning: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2m0 3.2v.2"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 20h14"/>',
  };
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
}

function setCrumb(text) { $('#crumb-current').textContent = text; }
function setSidebarStage(stage) {
  const second = stage === 'second';
  $('#side-progress-title').textContent = second ? '2 · 复查 · 公开背景与招聘文案' : '1 · 初查 · 基础筛查';
  $('#side-progress-desc').textContent = second
    ? '把查得到的和查不到的分开，最后给一张面谈卡。'
    : '只看公开基础信息，先把明显不合适的挡在门外。';
  $('#side-progress-note').textContent = second ? '侦探评分 + 推荐指数，仅供参考。' : '初查通过后，进入复查继续了解。';
  $('#side-steps').innerHTML = `<span class="${second ? 'done' : 'on'}">1</span><i></i><span class="${second ? 'on' : ''}">2</span>`;
}

function showView(view) {
  state.view = view;
  for (const name of ['home', 'candidates', 'loading', 'stage', 'second', 'third', 'closing', 'archives', 'verifications', 'compare', 'settings', 'docs']) {
    $(`#view-${name}`).hidden = name !== view;
  }
  if (view === 'home') setCrumb('初查 · 极简初筛');
  if (view === 'candidates') setCrumb('主体辨认');
  if (view === 'loading') setCrumb('公开检索中');
  if (view === 'stage') setCrumb('1 · 初查 · 基础筛查');
  if (view === 'second') setCrumb('2 · 复查 · 公开背景与招聘文案');
  if (view === 'third') setCrumb('3 · 复核 · 面谈后记录与 Offer 对照');
  if (view === 'closing') setCrumb('4 · 结案总结');
  if (view === 'docs') setCrumb('文档 · 简介 / 建议 / 充电');
  if (view === 'archives') setCrumb('调查档案');
  if (view === 'verifications') setCrumb('我的核验记录');
  if (view === 'compare') setCrumb('短名单对比');
  if (view === 'settings') setCrumb('设置 · AI 联网调查');
  if (view === 'home' || view === 'candidates' || view === 'stage' || view === 'second' || view === 'third') setSidebarStage(view === 'second' || view === 'third' ? 'second' : 'first');
  if (view === 'home') renderResumeBanner();
  const navName = ['archives', 'verifications', 'compare', 'settings', 'docs'].includes(view) ? view : 'home';
  document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.nav === navName));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2300);
}

function goHome({ focus = true } = {}) {
  state.requestSeq += 1;
  stopLoadingAnimation();
  state.query = ''; state.candidates = []; state.lookup = null; state.selected = null; state.answers = {}; state.result = null;
  state.editingFact = null; state.factDraft = '';
  state.second = null; state.third = null; state.loadingOrigin = 'first'; state.autoRejected = false;
  const input = $('#company-input');
  input.value = '';
  $('#search-error').hidden = true;
  $('#search-btn').classList.remove('loading');
  $('#search-btn').disabled = false;
  showView('home');
  if (focus) setTimeout(() => input.focus(), 60);
}

/** 回工作台但不丢进度：档案/设置/对比页返回时使用。 */
function showHome({ focus = false } = {}) {
  stopLoadingAnimation();
  showView('home');
  if (focus) setTimeout(() => $('#company-input').focus(), 60);
}

/** 侦测当前调查进行到哪一步，供首页“继续这次调查”横幅使用。 */
function progressStage() {
  if (state.lookup?.query) {
    if (state.third) return { label: '3 · 复核记录', go: () => { renderThird(); showView('third'); } };
    if (state.second?.background) return { label: '2 · 复查结果', go: () => { renderSecond(); showView('second'); } };
    if (state.result) return { label: '1 · 初查结论', go: () => { renderResult(state.result); showView('stage'); } };
    return { label: '公开资料核对', go: () => { renderStage(); showView('stage'); } };
  }
  if (state.candidates?.length) return { label: '主体辨认', go: () => { renderCandidates(); showView('candidates'); } };
  return null;
}

function renderResumeBanner() {
  const host = $('#resume-banner');
  if (!host) return;
  const stage = progressStage();
  if (!stage) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  host.innerHTML = `
    <span class="resume-dot"></span>
    <div class="resume-copy"><strong>调查进行中：「${esc(state.lookup?.query || state.query || '')}」</strong><small>上次看到 ${esc(stage.label)}，随时接着看。</small></div>
    <button class="primary-btn" type="button" id="resume-btn"><span>继续 · ${esc(stage.label)}</span>${icon('arrow')}</button>
    <button class="ghost-btn" type="button" id="resume-discard">结束这次调查</button>`;
  $('#resume-btn').addEventListener('click', () => stage.go());
  $('#resume-discard').addEventListener('click', () => { goHome(); });
}

function stopLoadingAnimation() {
  if (state.loadingTimer) { clearInterval(state.loadingTimer); state.loadingTimer = null; }
}

function startLoading({ mode, query }) {
  const isLookup = mode === 'lookup';
  const isSecond = mode === 'second';
  $('#loading-title').textContent = isSecond ? '正在做复查调查…' : isLookup ? '正在核对这家公司的公开资料…' : '正在寻找相关公司…';
  $('#loading-text').textContent = isSecond
    ? `已经锁定「${query}」。正在查公开背景和招聘文案，最后会为你整理一张面谈卡。`
    : isLookup
      ? `已经锁定「${query}」。正在查找公开登记摘要，请稍等片刻。`
      : `正在读取公开页面，寻找与「${query}」相关的公司主体。`;
  // 把程序运行时的“思考过程”按步骤演示出来（不是真实日志，是正在做的事与判断口径）
  const steps = isSecond ? [
    { t: '查行政处罚', d: '看有没有被罚、罚了多少、涉不涉及安全或消费者权益' },
    { t: '查经营异常 / 严重违法失信', d: '有没有被列入名录、是否已移出' },
    { t: '查劳动争议', d: '区分普通个案纠纷与欠薪、群体性争议' },
    { t: '查被执行 / 失信 / 限高', d: '只看公司本体，子公司不算；先看是否失信' },
    { t: '查员工口碑', d: '匿名评价只看倾向，不当事实' },
    { t: '汇总 + AI 兜底', d: '免费搜不到的类别，再带着搜索摘要请 AI 补' },
  ] : isLookup ? [
    { t: '锁定主体身份', d: '用全称 / 信用代码对齐唯一主体，排除同名与子公司' },
    { t: '翻工商登记摘要', d: '信用代码、法人、注册资本、成立日期、经营状态、参保人数' },
    { t: '查执行与失信', d: '区分“被执行人”和“失信被执行人”，再看有没有限高' },
    { t: '汇总待核对项', d: '来源冲突或缺失的字段标黄，留给官网核验；缺得太多才请 AI 兜底' },
  ] : [
    { t: '拆解公司名称', d: '把「' + query + '」拆成关键词，补全成可能的企业全称' },
    { t: '检索公开网页', d: '同时问免费搜索引擎要企业信息页，先到先得' },
    { t: '筛选候选主体', d: '只留“有限公司”结尾、与关键词对得上的，去掉广告与新闻' },
  ];
  const box = $('#loading-steps');
  box.className = 'thought-log';
  box.innerHTML = steps.map((s, idx) => `<div class="thought-item"><span class="thought-no">${String(idx + 1).padStart(2, '0')}</span><div class="thought-body"><b>${esc(s.t)}</b><em>${esc(s.d)}</em></div><span class="thought-mark" aria-hidden="true"></span></div>`).join('');
  let i = 0;
  const paint = () => {
    [...box.children].forEach((el, idx) => { el.className = `thought-item ${idx === i ? 'active' : idx < i ? 'done' : ''}`; });
    const active = box.children[i];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const bubble = $('#mascot-bubble');
    if (bubble) bubble.textContent = `${steps[i].t}…`;
  };
  paint();
  stopLoadingAnimation();
  state.loadingTimer = setInterval(() => {
    if (i >= steps.length - 1) { clearInterval(state.loadingTimer); state.loadingTimer = null; return; }
    i += 1; paint();
  }, 1200);
  showView('loading');
  if (isSecond) { setCrumb('复查 · 公开调查中'); setSidebarStage('second'); }
}

async function doSearch(query) {
  const q = query.trim();
  if (!q) {
    const err = $('#search-error');
    err.textContent = '先告诉我公司名称，或像「米哈游」这样的简称。';
    err.hidden = false;
    $('#company-input').focus();
    return;
  }
  $('#search-error').hidden = true;
  const seq = ++state.requestSeq;
  state.query = q;
  $('#search-btn').classList.add('loading');
  $('#search-btn').disabled = true;
  $('#search-btn .btn-label').textContent = '正在检索';
  startLoading({ mode: 'search', query: q });
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (seq !== state.requestSeq) return;
    if (!res.ok) throw new Error(data.error || '公开搜索暂时没有响应');
    data.candidates = (data.candidates || []).filter((c) => c.score >= 4 && !/^(?:想了解|法律诉讼等|诉讼等|行政处罚等)/.test(c.name));
    if (!data.candidates.length) {
      goHome({ focus: false });
      const err = $('#search-error');
      err.textContent = `没有找到「${q}」对应的明确公司主体。可以试试更完整的全称（带上城市或“有限公司”），或换个写法再查一次。`;
      err.hidden = false;
      $('#company-input').value = q;
      $('#company-input').focus();
      return;
    }
    state.candidates = data.candidates;
    renderCandidates();
    showView('candidates');
  } catch (error) {
    if (seq !== state.requestSeq) return;
    goHome({ focus: false });
    const err = $('#search-error');
    err.textContent = error.message || '公开搜索暂时没有响应，请稍后再试。';
    err.hidden = false;
    $('#company-input').value = q;
  } finally {
    if (seq === state.requestSeq) {
      $('#search-btn').classList.remove('loading');
      $('#search-btn').disabled = false;
      $('#search-btn .btn-label').textContent = '开始调查';
    }
  }
}

function renderCandidates() {
  $('#candidate-count').textContent = String(state.candidates.length);
  $('#candidate-query').textContent = state.query;
  const list = $('#candidate-list');
  list.innerHTML = state.candidates.map((c, idx) => {
    const snippet = (c.evidence?.[0]?.snippet || '').replace(/\s+/g, ' ').slice(0, 200);
    const source = c.evidence?.[0]?.source || '公开搜索摘要';
    return `<button class="candidate-card" type="button" data-candidate="${esc(c.name)}">
      <span class="candidate-no">${String(idx + 1).padStart(2, '0')}</span>
      <span class="candidate-main">
        <span class="candidate-name-row"><span class="candidate-name">${esc(c.name)}</span>${idx === 0 ? '<span class="best-tag">最相关</span>' : ''}</span>
        ${snippet ? `<span class="candidate-snippet">${esc(snippet)}${snippet.length >= 200 ? '…' : ''}</span>` : ''}
        <span class="candidate-meta"><span>${icon('search')}${esc(source)}</span><span>可能相关的主体，需由你确认</span></span>
      </span>
      <span class="candidate-go"><span>调查这家</span>${icon('arrow')}</span>
    </button>`;
  }).join('');
}

async function lookupCandidate(name) {
  const seq = ++state.requestSeq;
  state.selected = name;
  state.lookup = null; state.answers = {}; state.result = null; state.second = null; state.third = null; state.autoRejected = false;
  startLoading({ mode: 'lookup', query: name });
  try {
    const res = await fetch('/api/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    const data = await res.json();
    if (seq !== state.requestSeq) return;
    if (!res.ok) throw new Error(data.error || '自动查询暂时没有完成');
    state.lookup = data;
    stopLoadingAnimation();
    const initial = evaluateFirstLevel({ facts: data.facts, risk: data.risk, answers: {} });
    if (initial.decision === 'not_recommended') {
      state.result = initial;
      state.autoRejected = true;
      saveArchiveSnapshot();
    }
    renderStage();
    showView('stage');
  } catch (error) {
    if (seq !== state.requestSeq) return;
    stopLoadingAnimation();
    state.lookup = null;
    renderLookupError(error.message);
    showView('stage');
  }
}

function renderLookupError(message) {
  $('#stage-content').innerHTML = `
    <div class="stage-topline"><button class="back-link" type="button" data-go-home>${icon('back')} 返回工作台</button><span class="stage-coord">LOOKUP INTERRUPTED</span></div>
    <div class="result-panel" style="margin-top:22px"><div class="result-stripe"></div><div class="result-inner">
      <span class="result-status">${icon('alert')} 自动查询未完成</span>
      <h2>这次公开检索没有顺利回来。</h2>
      <p class="result-summary">${esc(message)}。你可以重试，也可以返回换一个更完整的公司全称；如果某些必要信息始终查不到，我们会请你补充，而不是硬给结论。</p>
      <div class="result-actions"><button class="primary-btn" type="button" id="retry-lookup">${icon('refresh')}<span>再试一次</span></button><button class="ghost-btn" type="button" data-go-home>${icon('home')} 返回工作台</button></div>
    </div></div>`;
  bindStageEvents();
}

function statusSummary(lookup) {
  const f = Object.fromEntries(lookup.facts.map((x) => [x.key, x]));
  const statusValue = f.status?.found && !f.status?.conflict ? f.status.value : 'unknown';
  const riskLevel = lookup.risk?.level || 'unknown';
  if (statusValue === 'abnormal') return { label: '状态异常', cls: 'abnormal', micro: 'FIRST GATE' };
  if (riskLevel === 'danger') return { label: '风险线索', cls: 'abnormal', micro: 'FIRST GATE' };
  if (statusValue === 'normal') return { label: '正常登记', cls: '', micro: 'OPEN · 存续在业' };
  return { label: riskLevel === 'unknown' ? '资料未齐' : '待你补充', cls: '', micro: 'INFO NEEDED' };
}

function factIcon(key) {
  const map = {
    creditCode: '<path d="M4 6.5h16v11H4z"/><path d="M7 10h4m-4 3h7m1-4h2"/>',
    legalRepresentative: '<circle cx="12" cy="8" r="3.2"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>',
    registeredCapital: '<circle cx="12" cy="12" r="8.5"/><path d="M9 8.5h6M9 12h6m-3-3.5V16m-3-1h6"/>',
    foundedAt: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M8 3.5v4m8-4v4M4 10h16"/>',
    status: '<path d="M12 3.5 19 6v5.5c0 4.4-2.8 7.7-7 9.5-4.2-1.8-7-5.1-7-9.5V6l7-2.5Z"/><path d="m9 12 2 2 4-4"/>',
    insuredCount: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 8.5a3 3 0 0 1 0 6m1.5 4.5a5.5 5.5 0 0 0-2-4.2"/>',
    registrationNumber: '<path d="M6 3.5h9l3 3V21H6z"/><path d="M9 10h6m-6 3h6m-6 3h4"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${map[key] || map.status}</svg>`;
}

function renderFacts(lookup, { editable = false } = {}) {
  const facts = lookup.facts.filter((f) => f.key !== 'companyName');
  return `<div class="facts-grid">${facts.map((f) => {
    const source = f.evidence?.[0]?.source;
    const supplementary = f.found && source === '你补充';
    const missingText = f.key === 'status' ? '待你在右侧第 01 问补充' : '检索线索里暂未识别到';
    const needsSupplement = !f.found || f.conflict;
    let editor = '';
    if (editable && f.key !== 'status') {
      if (state.editingFact === f.key) {
        editor = `<form class="fact-edit" data-fact-form="${f.key}">
            <input type="text" data-fact-input maxlength="80" value="${esc(state.factDraft)}" placeholder="${f.key === 'insuredCount' ? '例如：75（填人数即可）' : '输入你在官方渠道看到的内容'}" aria-label="补充${esc(f.label)}" />
            <button type="submit">保存</button>
            <button type="button" data-cancel-fact>取消</button>
          </form>`;
      } else if (supplementary) {
        editor = `<div class="fact-edit-actions"><button type="button" class="fact-supplement" data-edit-fact="${f.key}">✎ 重新填写</button></div>`;
      } else if (f.conflict) {
        editor = `<div class="fact-edit-actions"><button type="button" class="fact-supplement confirm" data-confirm-fact="${f.key}">✓ 确认以当前显示为准</button><button type="button" class="fact-supplement conflict" data-edit-fact="${f.key}">＋ 我核对后补正确值</button></div>`;
      } else if (!f.found) {
        editor = `<div class="fact-edit-actions"><button type="button" class="fact-supplement" data-edit-fact="${f.key}">＋ 我来补充这项</button></div>`;
      }
    }
    return `<div class="fact ${f.note ? 'note' : ''} ${f.conflict ? 'has-conflict' : ''}" ${f.note ? `data-note="${esc(f.note)}"` : ''}>
      <div class="fact-label">${factIcon(f.key)}${esc(f.label)}${f.conflict ? '<span class="fact-conflict-tag">待核对</span>' : ''}</div>
      <div class="fact-value ${f.found ? (f.conflict ? 'conflicted' : '') : 'unknown'}">${esc(f.found ? f.display : missingText)}</div>
      ${source ? `<div class="fact-source ${supplementary ? 'user-source' : ''}"><i></i>${esc(source)}${supplementary ? ' · 尚未独立核验' : ''}</div>` : ''}
      ${editor}
    </div>`;
  }).join('')}</div>`;
}

function riskLine(lookup) {
  const level = lookup.risk?.level || 'unknown';
  const danger = level === 'danger';
  const watch = level === 'watch';
  const unknown = level === 'unknown';
  return `<div class="risk-line"><b class="${danger ? 'danger' : watch ? 'danger' : unknown ? 'unknown' : 'clear'}">${danger ? '发现风险线索' : watch ? '发现被执行线索（非失信）' : unknown ? '风险查询未完成' : '未见明显公开风险报道'}</b><span>${danger ? '公开检索出现执行/失信等报道，详见下方结果依据。' : watch ? '公开检索出现“被执行人 / 执行标的”报道，但未到失信或限高；先标黄，建议核实金额与履行情况。' : unknown ? '这次没有确认执行/失信情况，不能当作没有记录；请到官方入口核验后补充。' : '基于公开搜索摘要，不等于官方无记录。'}</span></div>`;
}

function renderOfficialPanel() {
  const channels = sortedOfficialChannels();
  return `<section class="panel official-panel" id="official-channels">
    <div class="panel-head">
      <div><div class="panel-kicker">OFFICIAL VERIFICATION FIRST</div><h3>官方核验入口 <span class="official-order">越权威越靠前</span></h3><p class="panel-sub">自动检索只能拿到公开搜索摘要。下面这些官方系统有验证码、实名或访问校验，小程序不会绕过，需要你亲自打开核验；查到后可以回到上方对应资料点「我来补充这项」。</p></div>
      <span class="mini-badge official">官方优先</span>
    </div>
    <div class="official-grid">
      ${channels.map((c) => `<a class="official-card" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">
        <span class="official-rank">${String(c.rank).padStart(2, '0')}</span>
        <span class="official-main">
          <span class="official-authority">${esc(c.authority)} · ${esc(c.badge)}</span>
          <strong>${esc(c.name)}</strong>
          <span class="official-check">${esc(c.needCheck)}</span>
          <span class="official-tip">${esc(c.tip)}</span>
        </span>
        <span class="official-go">去官方核验 ${icon('arrow')}</span>
      </a>`).join('')}
    </div>
    <div class="self-check">
      <div class="self-check-head"><span class="self-check-icon">${icon('alert')}</span><div><strong>小程序绕不过官方验证，这几处需要你自己查</strong><small>查到后可以补充进资料；不补也能先看初查，但未确认的项会继续标成问号。</small></div></div>
      <div class="self-check-list">
        ${OFFICIAL_SELF_CHECK.map((x) => `<div class="self-check-row"><span class="self-check-label">${esc(x.label)}</span><span class="self-check-channel">${esc(x.channel)}</span><span class="self-check-why">${esc(x.why)}</span></div>`).join('')}
      </div>
    </div>
  </section>`;
}

function renderEvidence(lookup) {
  const officialPanel = renderOfficialPanel();
  const seen = new Set();
  const items = [];
  if (lookup.risk?.level === 'danger') {
    for (const m of lookup.risk.matches || []) {
      const key = (m.title || m.url || '') + '|' + (m.snippet || '').slice(0, 50);
      if (!seen.has(key)) { seen.add(key); if (items.length < 4) items.push({ ...m, fact: '风险线索', quote: m.snippet }); }
    }
  }
  for (const f of lookup.facts) {
    for (const e of f.evidence || []) {
      if (e.source === '你补充') continue;
      const key = (e.title || e.url || '') + '|' + (e.quote || '').slice(0, 50);
      if (!key.trim() || seen.has(key)) continue;
      seen.add(key);
      if (items.length < 4) items.push({ ...e, fact: f.label });
    }
  }
  const evidence = items.length ? `<section class="panel evidence-panel" style="margin-top:17px">
    <div class="panel-head"><div><div class="panel-kicker">PUBLIC SEARCH LEADS</div><h3>第三方公开检索线索 <span class="official-order">仅供参考，非官方原文</span></h3><p class="panel-sub">这些是搜索引擎收录的企业信息页和新闻摘要，用来帮你找方向，不能替代上方官方核验。</p></div><span class="mini-badge">${items.length} 条</span></div>
    <div class="evidence-list">${items.map((e) => `<div class="evidence-item">
      ${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.title || e.fact)} ${icon('link')}</a>` : `<span>${esc(e.title || e.fact)}</span>`}
      <small>${esc(e.source || '公开搜索摘要')}${e.fact ? ` · 用于核对「${esc(e.fact)}」` : ''}</small>
      ${e.quote ? `<small>“${esc(String(e.quote).replace(/\s+/g, ' ').slice(0, 150))}${String(e.quote).length > 150 ? '…' : ''}”</small>` : ''}
    </div>`).join('')}</div>
  </section>` : '';
  return officialPanel + evidence;
}

function renderStage() {
  const lookup = state.lookup;
  if (!lookup) { renderLookupError('自动查询暂时没有完成'); return; }
  if (state.result) { renderResult(state.result); return; }

  const f = Object.fromEntries(lookup.facts.map((x) => [x.key, x]));
  const status = statusSummary(lookup);
  const statusAuto = f.status?.found && !f.status?.conflict ? f.status.value : 'unknown';
  const riskLevel = lookup.risk?.level || 'unknown';
  const riskDanger = riskLevel === 'danger';
  const riskWatch = riskLevel === 'watch';
  const riskUnknown = riskLevel === 'unknown';
  const insured = f.insuredCount?.found && !f.insuredCount?.conflict ? Number(f.insuredCount.value) : null;
  const answers = state.answers;

  const optionButtons = (field, dangerValue = '__none__') => (QUESTION_OPTIONS[field] || []).map((o) => {
    const selected = answers[field] === o.value;
    const danger = o.value === dangerValue || (field === 'feeRisk' && o.value === 'seen') || (field === 'subject' && o.value === 'unclear');
    return `<button type="button" class="choice ${selected ? 'selected' : ''} ${danger ? 'danger' : ''}" data-answer="${field}" data-value="${esc(o.value)}" title="${esc(o.hint)}">${esc(o.label)}</button>`;
  }).join('');

  const statusSupplement = statusAuto === 'unknown' ? `<div class="supplement">
      <div class="supplement-title">${icon('info')} 经营状态还没有确认，需要你补充</div>
      <p>请打开国家企业信用信息公示系统或营业执照确认后选一个。也可以选“不确定”，但按最坏情况不会被当作通过。</p>
      <div class="choice-row">${QUESTION_OPTIONS.supplementStatus.map((o) => `<button type="button" class="choice ${answers.supplementStatus === o.value ? 'selected' : ''} ${o.value === 'abnormal' ? 'danger' : ''}" data-answer="supplementStatus" data-value="${esc(o.value)}">${esc(o.label)}</button>`).join('')}</div>
    </div>` : '';

  const riskSupplement = riskUnknown ? `<div class="supplement">
      <div class="supplement-title">${icon('info')} 执行 / 失信情况没有确认，需要你补充</div>
      <p>请到中国执行信息公开网核验后选一个；也可以先选“还没查到”，但按最坏情况不会被当作通过。${lookup.lookupFailed ? ' 这次自动查询整体没有完成，因此风险项尤其需要你自己确认。' : ''}</p>
      <div class="choice-row">${(QUESTION_OPTIONS.riskManual || []).map((o) => `<button type="button" class="choice ${answers.riskManual === o.value ? 'selected' : ''} ${o.value === 'dishonest' || o.value === 'executed' ? 'danger' : ''}" data-answer="riskManual" data-value="${esc(o.value)}">${esc(o.label)}</button>`).join('')}</div>
      <a class="official-mini-link" href="${officialLinkFor('justice')}" target="_blank" rel="noopener noreferrer">去中国执行信息公开网核验 ${icon('arrow')}</a>
    </div>` : '';

  const preview = evaluateFirstLevel({ facts: lookup.facts, risk: lookup.risk, answers });
  const pending = preview.decision === 'pending';
  const conflictCount = lookup.facts.filter((x) => x.found && x.conflict).length;
  const substituteCount = preview.substitutes?.length || 0;
  const willBeIncomplete = preview.decision === 'continue' && !!preview.incomplete;
  const incompleteNotes = [];
  if (conflictCount) incompleteNotes.push(`${conflictCount} 项来源不一致`);
  if (substituteCount) incompleteNotes.push(`参保人数暂以员工人数作参考`);

  const evidenceHtml = renderEvidence(lookup);
  const gateRows = `
    <div class="gate-list">
      <div class="gate-item">
        <span class="gate-no">01</span><div class="gate-body"><div class="gate-q">经营状态<small>自动查询</small></div>
          ${statusAuto === 'normal' ? `<div class="gate-auto">公开摘要显示：${esc(f.status.display)}，按正常登记经营处理。</div>` : statusAuto === 'abnormal' ? `<div class="gate-auto warn">公开摘要显示：${esc(f.status.display)}。</div>` : '<div class="gate-auto unknown">公开渠道暂未查到，需要你在下方补充。</div>'}
        </div>
      </div>
      <div class="gate-item">
        <span class="gate-no">02</span><div class="gate-body"><div class="gate-q">招聘、面试、签约、发薪是同一家吗？<small>只有你知道</small></div>
          <div class="choice-row">${optionButtons('subject')}</div>
        </div>
      </div>
      <div class="gate-item">
        <span class="gate-no">03</span><div class="gate-body"><div class="gate-q">失信被执行人 / 被执行人<small>自动查询</small></div>
          ${riskDanger ? `<div class="gate-auto warn">公开检索出现 ${lookup.risk.matches.length} 条相关风险报道。</div>` : riskWatch ? `<div class="gate-auto warn">公开检索出现 ${lookup.risk?.matches?.length || 0} 条被执行人线索（未到失信/限高）；先标黄，建议核实金额与履行情况。</div>` : riskUnknown ? (answers.riskManual === 'clear' ? '<div class="gate-auto">你已在官网核验：均未见相关记录（你补充）。</div>' : answers.riskManual === 'executed' ? '<div class="gate-auto warn">你在官网查到：有被执行人记录。</div>' : answers.riskManual === 'dishonest' ? '<div class="gate-auto warn">你在官网查到：有失信 / 限制消费记录。</div>' : '<div class="gate-auto unknown">自动查询没有完成，需要你在下方补充官网查询结果。</div>') : '<div class="gate-auto">公开检索暂未发现明显被执行 / 失信报道；不等于官方绝无记录。</div>'}
        </div>
      </div>
      <div class="gate-item">
        <span class="gate-no">04</span><div class="gate-body"><div class="gate-q">有没有要求你先交钱、贷款或扣押证件？<small>只有你知道</small></div>
          <div class="choice-row">${optionButtons('feeRisk')}</div>
        </div>
      </div>
      <div class="gate-item">
        <span class="gate-no">05</span><div class="gate-body"><div class="gate-q">参保人数<small>自动查询</small></div>
          ${insured === null ? `<div class="gate-auto unknown">${f.insuredCount?.found ? '公开来源不一致，需要你核对后补充。' : '暂未查到，属于初查关键资料，未补充会按最坏情况处理。'}</div>` : `<div class="gate-auto ${insured === 0 ? 'warn' : ''}">公开摘要显示：${esc(f.insuredCount.display)}${insured === 0 ? '，这不等于一定有问题，但值得核实。' : '（年度未注明，仅供参考）。'}</div>`}
        </div>
      </div>
    </div>`;

  $('#stage-content').innerHTML = `
    <div class="stage-topline"><button class="back-link" type="button" id="change-company">${icon('back')} 换一家公司</button><span class="stage-coord">CASE ${new Date().toISOString().slice(0, 10).replaceAll('-', '.')} / FIRST GATE</span></div>
    <section class="subject-banner">
      <div class="subject-copy">
        <div class="subject-eyebrow"><i></i> 1 · 初查 · 基础筛查</div>
        <h2>${esc(lookup.query)}</h2>
        <p>公开资料已经替你找过一轮。初查按从严规则：<strong>完全缺失、风险未确认或关键回答未确认</strong>仍按最坏情况处理；公开来源不一致只标黄为“信息不完整”，不直接判不通过。</p>
        <div class="subject-meta">
          ${f.creditCode?.found ? `<span class="subject-pill">${icon('shield')} 统一社会信用代码 ${esc(f.creditCode.value)}</span>` : '<span class="subject-pill">统一社会信用代码 暂未查到</span>'}
          <span class="subject-pill">${icon('info')} 查询日期 ${new Date().toLocaleDateString('zh-CN')}</span>
        </div>
      </div>
      <div class="status-stamp ${status.cls}"><small>${esc(status.micro)}</small><b>${esc(status.label)}</b><em>初查</em></div>
    </section>
    <section class="official-callout">
      <span class="official-callout-icon">${icon('shield')}</span>
      <div class="official-callout-copy"><strong>官方核验，侦探不能替你绕过验证</strong><p>官方登记与司法平台有验证码、实名或访问校验，小程序不会破解，也不会把第三方摘要当成官方结果。经营状态、失信/被执行、行政处罚、参保人数等，请按需打开下方官方入口自己查；查到后可点资料里的「我来补充这项」。</p></div>
      <a class="official-jump" href="#official-channels">查看官方入口 ${icon('arrow')}</a>
    </section>
    <div class="stage-grid">
      <section class="panel">
        <div class="panel-head"><div><div class="panel-kicker">AUTOMATIC PUBLIC LOOKUP</div><h3>侦探自动查到的资料</h3><p class="panel-sub">关键项：统一社会信用代码、法定代表人、注册资本、成立日期、经营状态、参保人数。完全没查到的项标红并按最坏情况处理；来源不一致的项标黄；只有员工人数、没有参保人数时，按“待核实”黄色参考。</p></div><span class="mini-badge gold">${lookup.facts.filter((x) => x.found && !x.conflict).length} 项已确认${conflictCount ? ` · ${conflictCount} 项待核对` : ''}</span></div>
        ${renderFacts(lookup, { editable: true })}
        ${riskLine(lookup)}
        <div class="panel-foot">${icon('info')}<span>${esc(lookup.advice || '以上为公开信息摘要，可能有时效性。')}</span></div>
      </section>
      <section class="panel gate-panel">
        <div class="panel-head"><div><div class="panel-kicker">30-SECOND CHECK</div><h3>30″ 极简初筛</h3><p class="panel-sub">三件事已由自动检索代答；剩下的，按你实际知道的选就好。</p></div></div>
        ${statusSupplement}
        ${gateRows}
        ${riskSupplement}
        <div class="gate-actions">
          <button class="primary-btn" type="button" id="submit-gate"><span>${pending ? '按目前信息生成结论' : '生成初查结论'}</span>${icon('arrow')}</button>
          <button class="text-btn" type="button" id="change-company-2">换一家</button>
          <span class="gate-note">${pending ? '还有未确认项：未补充就提交，会按最坏情况判为未通过。' : willBeIncomplete ? `${incompleteNotes.join('、')}：不补也会按“信息不完整”放行，建议核对后补充。` : '按从严规则生成结论；有风险不跳过。'}</span>
        </div>
      </section>
    </div>
    ${evidenceHtml}
    <p class="stage-footnote">${icon('shield')}<span>第一阶段只做初查：判断的是“现在值不值得继续了解”。未查到不等于没问题，查到线索也不等于最终结论。当前自动查询基于公开搜索索引摘要，非官方登记原文，也未使用付费数据服务。</span></p>`;
  bindStageEvents();
}

function renderResult(result) {
  const lookup = state.lookup;
  const rejected = result.decision === 'not_recommended';
  const incomplete = !rejected && !!result.incomplete;
  const conflictCount = result.conflicts?.length || 0;
  const substituteCount = result.substitutes?.length || 0;
  const pendingParts = [];
  if (conflictCount) pendingParts.push(`${conflictCount} 项待核对`);
  if (substituteCount) pendingParts.push(`${substituteCount} 项参保待核实`);
  const pendingText = pendingParts.join('，');
  const reasonGroups = result.reasons?.length ? groupFirstGateReasons(result.reasons) : [];
  const canRevise = !state.autoRejected;
  $('#stage-content').innerHTML = `
    <div class="stage-topline"><button class="back-link" type="button" id="change-company">${icon('back')} 换一家公司</button><span class="stage-coord">FIRST GATE · RESULT</span></div>
    <section class="result-panel ${rejected ? 'rejected' : incomplete ? 'incomplete' : ''}">
      <div class="result-stripe"></div>
      <div class="result-inner">
        <span class="result-status">${rejected || incomplete ? icon('alert') : icon('check')} ${rejected ? (result.blocking === 'missing' ? '初查未通过 · 关键资料还没对齐' : '初查未通过 · 有需要认真对待的风险') : incomplete ? `初查通过 · 潜在风险（${pendingText}）` : '初查通过 · 可以继续了解'}</span>
        <h2>${rejected ? (result.blocking === 'missing' ? '先在门外停一停，把关键资料补齐再进' : '先缓一缓，别急着投入时间精力') : incomplete ? '基本可以继续，标黄的几处留意一下' : '可以继续了解'}</h2>
        <p class="result-summary">${esc(result.summary)}</p>
        ${scoreChipHtml()}
        ${result.reasons?.length ? `<div class="reason-box"><h4>${icon('alert')} 为什么初查停在这里</h4>${reasonGroups.length > 1 ? `<div class="reason-groups">${reasonGroups.map((g) => `<div class="reason-group"><h5>${esc(g.label)}</h5><ul>${g.items.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`).join('')}</div>` : `<ol>${result.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>`}</div>` : ''}
        ${result.cautions?.length ? `<div class="caution-box"><h4>${icon('info')} 带着这些小问号继续</h4><ul>${result.cautions.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
        <div class="result-actions">
          ${!rejected ? `<button class="primary-btn" type="button" id="go-second-btn"><span>进入复查 · 查背景与面谈卡</span>${icon('arrow')}</button>` : ''}
          ${rejected ? `<button class="ghost-btn" type="button" id="go-second-btn"><span>我仍想测试复查</span>${icon('arrow')}</button>` : ''}
          <button class="${rejected ? 'primary-btn' : 'ghost-btn'}" type="button" id="new-search-btn"><span>再查一家公司</span></button>
          ${canRevise ? `<button class="ghost-btn" type="button" id="revise-answers">${icon('refresh')} 修改我的选择</button>` : ''}
          <button class="ghost-btn" type="button" id="change-company">${icon('back')} 换一个候选主体</button>
          <button class="ghost-btn" type="button" data-open-closing>${icon('check')} 4 · 结案总结</button>
        </div>
        <div class="result-timeline"><span>${icon('search')} 初查</span><i></i><span>${icon('shield')} 自动公开检索</span><i></i><span>${icon('info')} 仅作初筛参考 · 非完整报告</span></div>
        <details class="collapse-details">
          <summary>查看本次自动查到的资料与来源</summary>
          ${renderFacts(lookup)}
          ${riskLine(lookup)}
          <div class="panel-foot">${icon('info')}<span>${esc(lookup.advice || '公开摘要可能不是最新，重要决定请以官方登记为准。')}</span></div>
        </details>
      </div>
    </section>
    ${renderEvidence(lookup)}`;
  bindStageEvents();
}

function initialAutoReject() {
  return !!state.autoRejected;
}

function bindStageEvents() {
  document.querySelectorAll('#stage-content [data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  document.querySelectorAll('#stage-content [data-open-closing]').forEach((btn) => btn.addEventListener('click', () => openClosing()));
  document.querySelectorAll('#stage-content #change-company, #stage-content #change-company-2').forEach((btn) => btn.addEventListener('click', () => {
    if (state.candidates.length) { showView('candidates'); setCrumb('主体辨认'); } else goHome();
  }));
  const retry = $('#retry-lookup');
  if (retry) retry.addEventListener('click', () => lookupCandidate(state.selected));
  const newBtn = $('#new-search-btn');
  if (newBtn) newBtn.addEventListener('click', () => goHome());
  const revise = $('#revise-answers');
  if (revise) revise.addEventListener('click', () => { state.result = null; state.autoRejected = false; state.second = null; state.third = null; renderStage(); });
  const goSecond = $('#go-second-btn');
  if (goSecond) goSecond.addEventListener('click', () => enterSecondGate());

  document.querySelectorAll('#stage-content [data-edit-fact]').forEach((btn) => btn.addEventListener('click', () => {
    state.editingFact = btn.dataset.editFact;
    const f0 = state.lookup.facts.find((x) => x.key === state.editingFact);
    state.factDraft = f0?.found ? String(f0.value ?? '') : '';
    renderStage();
    requestAnimationFrame(() => {
      const input = document.querySelector(`[data-fact-form="${state.editingFact}"] input`);
      input?.focus();
      input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }));
  document.querySelectorAll('#stage-content [data-confirm-fact]').forEach((btn) => btn.addEventListener('click', () => {
    const key = btn.dataset.confirmFact;
    const fact = state.lookup.facts.find((f) => f.key === key);
    if (!fact || !fact.found) return;
    fact.conflict = false;
    fact.confirmed = true;
    fact.note = '你已核对确认，采信当前显示值（来自公开来源，尚未独立核验）';
    state.editingFact = null; state.factDraft = ''; state.result = null;
    recordVerification({ key: `fact:${key}`, area: 'first', label: fact.label, result: 'user-supplied', note: `核对确认：${fact.display}` });
    renderStage();
    toast(`已确认「${fact.label}」以当前显示为准；若发现不对，可随时重新核对。`);
  }));
  document.querySelectorAll('#stage-content [data-fact-input]').forEach((input) => input.addEventListener('input', () => { state.factDraft = input.value; }));
  document.querySelectorAll('#stage-content [data-cancel-fact]').forEach((btn) => btn.addEventListener('click', () => {
    state.editingFact = null; state.factDraft = ''; renderStage();
  }));
  document.querySelectorAll('#stage-content [data-fact-form]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = form.dataset.factForm;
    let raw = (form.querySelector('input')?.value || '').trim();
    if (!raw) { toast('先写一点你查到的内容，再保存。'); return; }
    const fact = state.lookup.facts.find((f) => f.key === key);
    if (!fact) return;
    let value = raw;
    let display = raw;
    if (key === 'creditCode') {
      value = raw.replace(/\s+/g, '').toUpperCase();
      if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(value)) { toast('统一社会信用代码通常是 18 位字母和数字，请再核对一下。'); return; }
      display = value;
    }
    if (key === 'insuredCount') {
      const digits = raw.replace(/[^\d]/g, '');
      if (!digits) { toast('参保人数请填写数字，例如 75。'); return; }
      value = Number(digits); display = `${Number(digits).toLocaleString('zh-CN')} 人`;
    }
    fact.value = value;
    fact.display = display;
    fact.found = true;
    fact.conflict = false;
    fact.note = '你补充，尚未独立核验';
    fact.evidence = [{ title: '你提供的信息', source: '你补充', url: '', quote: '来自你的手动补充，尚未经过公开来源核验。' }];
    state.editingFact = null; state.factDraft = ''; state.result = null;
    recordVerification({ key: `fact:${key}`, area: 'first', label: fact.label, result: 'user-supplied', note: `补充为：${display}` });
    renderStage();
    toast(`已记下「${fact.label}」的补充，并标为“你补充”。`);
  }));

  document.querySelectorAll('#stage-content [data-answer]').forEach((btn) => btn.addEventListener('click', () => {
    const field = btn.dataset.answer;
    const value = btn.dataset.value;
    state.answers[field] = value;
    const option = (QUESTION_OPTIONS[field] || []).find((o) => o.value === value);
    if (field === 'supplementStatus' && ['normal', 'abnormal'].includes(value)) {
      recordVerification({ key: 'status', area: 'first', label: '经营状态', result: 'user-supplied', note: `你标记为：${option?.label || value}` });
    }
    if (field === 'riskManual') {
      recordVerification({ key: 'judicial', area: 'first', label: '被执行 / 失信 / 限制消费', result: value, note: `你标记为：${option?.label || value}` });
    }
    renderStage();
  }));
  const submit = $('#submit-gate');
  if (submit) submit.addEventListener('click', () => {
    const result = evaluateFirstLevel({ facts: state.lookup.facts, risk: state.lookup.risk, answers: { ...state.answers }, final: true });
    if (result.decision === 'pending') {
      const missing = result.missing?.map((m) => m.label).join('、');
      toast(`还差：${missing || '必选项'}。补齐后再看结果。`);
      return;
    }
    state.result = result;
    state.autoRejected = false;
    // 两个只有用户知道的问题一个都没答就提交，很可能是误点：先不写进调查档案。
    // 若用户点“修改我的选择”重新提交，或继续进入复查，才会正式归档。
    const answersComplete = ['subject', 'feeRisk'].every((key) => !!state.answers[key]);
    if (answersComplete) saveArchiveSnapshot();
    renderResult(result);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

/* ===================== 复查 ===================== */

function enterSecondGate() {
  if (!state.lookup || !state.result) return;
  if (!state.second) state.second = { phase: 'intro', jobText: '', jobDraft: '', background: null, jobAnalysis: null, checks: {}, editingCheck: null, editingJob: false, error: '', card: [] };
  if (state.second.background && state.second.phase === 'result') {
    renderSecond();
    showView('second');
    return;
  }
  renderSecondIntro();
  showView('second');
}

function secondTopline(label) {
  return `<div class="stage-topline"><button class="back-link" type="button" data-back-first>${icon('back')} 返回初查结果</button><span class="stage-coord">${esc(label)}</span></div>`;
}

function renderSecondIntro() {
  const sec = state.second;
  const company = state.lookup?.query || '';
  const firstFailed = state.result?.decision === 'not_recommended';
  $('#second-content').innerHTML = `
    ${secondTopline('SECOND GATE · BEFORE YOU GO')}
    <section class="subject-banner second-banner">
      <div class="subject-copy">
        <div class="subject-eyebrow"><i></i> 复查 · 去之前，把背景看清楚</div>
        <h2>${esc(company)}</h2>
        <p>${firstFailed ? '初查没有通过。你选择了“仍想测试复查”，所以接下来只做补充了解；<strong>复查不会自动把初查改写为通过</strong>。' : '初查已经通过。接下来我会多查一层公开背景，也听听招聘文案怎么说；最后给你一个“能不能去”的建议，和一张可以带去面谈的卡。'}</p>
        <div class="subject-meta"><span class="subject-pill">${icon('shield')} 侦探评分 ${computeScore().total} · 指数 ${computeScore().pct}%</span><span class="subject-pill">${icon('info')} 查得到 / 查不到分开放</span></div>
      </div>
      <div class="status-stamp"><small>SECOND GATE</small><b>复查</b><em>去之前</em></div>
    </section>
    ${firstFailed ? `<section class="official-callout" style="border-color:#e6bba9;background:#fcf0e9"><span class="official-callout-icon" style="color:#a34f3e;border-color:#e2b5a4;background:#fff7f2">${icon('alert')}</span><div class="official-callout-copy"><strong style="color:#8a4033">提醒：初查没有通过</strong><p>继续复查只是让你补充了解情况，不等于风险被排除，也不会把初查结论改成“通过”。</p></div></section>` : ''}
    ${sec.error ? `<div class="form-error" style="margin-top:14px">${esc(sec.error)}</div>` : ''}
    <section class="panel second-intro-panel">
      <div class="panel-head"><div><div class="panel-kicker">OPTIONAL JOB COPY</div><h3>招聘文案 / HR 发来的文字 <span class="optional-tag">选填</span></h3><p class="panel-sub">可以把招聘描述、HR 聊天文字，或你收到的 offer 文字粘贴进来。它会作为复查的一个分析点，也会影响最后的面谈卡；不粘贴也能只按公开背景判断。</p></div><span class="mini-badge">选填</span></div>
      <div class="job-input-wrap">
        <textarea id="job-text" class="job-textarea" maxlength="12000" placeholder="例：急招运营助理，无需经验，综合薪资8000+，转正后交社保；先培训三天，考核通过后入职……&#10;&#10;没有文案也可以直接开始。">${esc(sec.jobText)}</textarea>
        <div class="job-input-foot"><span>不用粘贴个人隐私信息；文案只用于这次分析。</span><span id="job-count">${sec.jobText.length} / 12000</span></div>
      </div>
      <div class="second-intro-actions">
        <button class="primary-btn" type="button" id="start-second"><span>开始复查调查</span>${icon('arrow')}</button>
        <button class="ghost-btn" type="button" data-back-first>${icon('back')} 先回初查</button>
        <span class="gate-note">公开背景会有 5 类查询，可能需要十几秒。</span>
      </div>
    </section>
    <p class="stage-footnote">${icon('shield')}<span>复查仍然只使用免费公开检索与公开链接，不会绕过官方验证；官方入口会在结果里按权威顺序列出。查不到的项，可以自己到官网查后填回来。</span></p>`;
  bindSecondEvents();
}

async function startSecond({ preserveChecks = false } = {}) {
  if (!state.lookup || !state.second) return;
  const name = state.lookup.query;
  const keep = preserveChecks ? { ...(state.second.checks || {}) } : {};
  state.second.editingJob = false;
  state.second.error = '';
  state.loadingOrigin = 'second';
  const seq = ++state.requestSeq;
  startLoading({ mode: 'second', query: name });
  try {
    const res = await fetch('/api/second', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, jobText: state.second.jobText || '' }) });
    const data = await res.json();
    if (seq !== state.requestSeq) return;
    if (!res.ok) throw new Error(data.error || '复查调查暂时没有完成');
    state.second = { ...state.second, phase: 'result', background: data.background, jobAnalysis: data.jobAnalysis, checks: keep, editingCheck: null, editingJob: false, error: '' };
    stopLoadingAnimation();
    renderSecond();
    showView('second');
  } catch (error) {
    if (seq !== state.requestSeq) return;
    stopLoadingAnimation();
    state.second.phase = 'intro';
    state.second.error = error.message || '复查调查暂时没有完成，请稍后再试。';
    renderSecondIntro();
    showView('second');
  }
}

function sevLabel(sev, source) {
  if (source === 'reputation') return '口碑线索';
  if (sev === 'high') return '高关注';
  if (sev === 'medium') return '值得留意';
  return '顺带看看';
}

function renderSecond() {
  const sec = state.second;
  const bg = sec.background;
  const analysis = sec.jobAnalysis;
  const checks = sec.checks;
  const evaluation = evaluateSecondGate({ background: bg, jobAnalysis: analysis, checks, firstResult: state.result });
  const card = buildInterviewCard({ background: bg, jobAnalysis: analysis, firstFacts: state.lookup.facts, firstAnswers: state.answers, checks });
  sec.card = card;
  const company = state.lookup.query;
  const found = bg.categories.flatMap((c) => c.findings || []);
  const missingCats = bg.categories.filter((c) => c.status !== 'found');
  const unresolvedCats = missingCats.filter((c) => !['clear', 'record'].includes(checks[c.id]?.result));
  const rejected = evaluation.decision === 'not_recommended';
  const insufficient = evaluation.decision === 'insufficient';
  const stamp = rejected
    ? { label: evaluation.firstGateBlocked && !evaluation.counts.high && state.result?.blocking !== 'red' ? '仍未通过' : '先缓一缓', micro: 'PAUSE · ASK FIRST', cls: 'abnormal' }
    : insufficient
      ? { label: '资料不足', micro: 'NOT ENOUGH DATA', cls: 'abnormal' }
      : evaluation.decision === 'caution' ? { label: '带着问题去', micro: 'CAN GO · ASK', cls: '' } : { label: '可以去了解', micro: 'CAN GO · ASK', cls: '' };
  const verdictStatus = rejected
    ? (evaluation.firstGateBlocked && !evaluation.counts.high && state.result?.blocking !== 'red' ? '初查未通过 · 复查仅作补充了解' : '复查建议 · 先缓一缓')
    : insufficient ? '复查建议 · 资料不足，暂不能判断' : evaluation.decision === 'caution' ? '复查建议 · 可以去聊，但别急着答应' : '复查建议 · 可以去了解';
  const secondPassed = evaluation.decision === 'go' || evaluation.decision === 'caution';
  const thirdCtaText = evaluation.decision === 'go'
    ? '公开资料没有发现明显风险，推荐你带着面谈卡去了解。聊完或拿到 Offer 后，记得回来复核把情况记一笔，再和合同逐项对照。'
    : '没有必须停下来的红线，但有一些问题值得当面问清。可以带着面谈卡去了解，回来后到复核把聊到的情况和 Offer/合同对照填上。';

  const foundHtml = found.length ? `<div class="finding-list">${found.map((f) => `<article class="finding-card sev-${f.severity}">
      <div class="finding-head"><span class="finding-sev ${f.severity}">${esc(sevLabel(f.severity, f.category))}</span><span class="finding-cat">${esc(f.categoryLabel)}</span>${f.date ? `<span class="finding-date">${esc(f.date)}</span>` : ''}</div>
      <h4>${esc(f.title)}</h4>
      ${f.excerpt ? `<blockquote>“${esc(f.excerpt)}”</blockquote>` : ''}
      <p class="finding-why">${esc(f.why)}</p>
      <div class="finding-source">${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.source || '公开来源')} ${icon('link')}</a>` : esc(f.source || '公开来源')} · 只是公开线索，去官方核实原文与当前状态</div>
    </article>`).join('')}</div>` : `<div class="empty-block">${icon('search')}<div><strong>这次公开检索里没有拿到可确认的具体风险线索。</strong><p>“没查到”不等于“没有问题”。下面这些没确认的项目，可以到官方入口自己核验后填回来。</p></div></div>`;

  const missingHtml = missingCats.length ? missingCats.map((cat) => {
    const chk = checks[cat.id];
    const editing = sec.editingCheck === cat.id;
    const statusText = cat.status === 'unavailable' ? '这一类公开搜索暂时没有返回结果' : `公开搜索暂未发现可确认的「${cat.label}」记录`;
    const chkLabel = chk ? ({ clear: '你已官网核验：未见记录', record: '你已官网核验：查到记录', unknown: '你标记：暂未查清 / 官网打不开' }[chk.result]) : '';
    return `<div class="missing-item ${chk ? 'has-check' : ''}">
      <div class="missing-main">
      <div class="missing-title"><strong>${esc(cat.label)}</strong>${chk ? `<span class="check-badge ${chk.result}">${esc(chkLabel)}</span>` : '<span class="check-badge pending">待核对</span>'}</div>
        <p>${esc(statusText)}，不等于没有。${esc(cat.guide || `可以到${cat.official}查`)}；查到后可以填在这里。</p>
        ${chk?.note ? `<p class="check-note">你的补充：${esc(chk.note)}</p>` : ''}
        ${chk?.result === 'clear' ? '<p class="check-note">已按“你补充的官网核验”记录，不等同于平台自动核验。</p>' : ''}
        ${editing ? `<form class="check-form" data-check-form="${cat.id}">
          <label>你在官网查到的结果是？</label>
          <select name="check-result">
            <option value="clear" ${chk?.result === 'clear' ? 'selected' : ''}>官网查过，未见相关记录</option>
            <option value="record" ${chk?.result === 'record' ? 'selected' : ''}>官网查到了记录（请写下来）</option>
            <option value="unknown" ${chk?.result === 'unknown' ? 'selected' : ''}>官网打不开 / 还没查清</option>
          </select>
          <textarea name="check-note" maxlength="500" placeholder="如有记录，写下时间、文号或简短内容；未见记录可留空。">${esc(chk?.note || '')}</textarea>
          <div class="check-form-actions"><button type="submit" class="small-primary">保存补充</button><button type="button" class="text-btn" data-cancel-check>取消</button><span>只填你实际在官网看到的；会标明“你补充”。</span></div>
        </form>` : ''}
      </div>
      <div class="missing-action">
        ${!editing && chk?.result !== 'clear' ? `<button type="button" class="ghost-btn small" data-quick-check="${cat.id}">✓ 官网查过，未见记录</button>` : ''}
        ${editing ? '' : `<button type="button" class="ghost-btn small" data-edit-check="${cat.id}">${chk ? '修改官网核验' : '官网查过后补充'}</button>`}
        ${cat.official && !editing ? `<a class="official-mini-link" href="${officialLinkFor(cat.id)}" target="_blank" rel="noopener noreferrer">去官方查 ${icon('arrow')}</a>` : ''}
      </div>
    </div>`;
  }).join('') : '<div class="empty-block">' + icon('check') + '<div><strong>公开检索对这几类都有线索或已确认结果。</strong><p>仍建议以官方网站原文和当前状态为准。</p></div></div>';

  const jobFindingsHtml = analysis.provided
    ? (analysis.findings.length ? `<div class="job-findings">${analysis.findings.map((f) => `<article class="job-finding sev-${f.severity}">
        <div class="finding-head"><span class="finding-sev ${f.severity}">${f.severity === 'high' ? '先停下来问' : f.severity === 'medium' ? '值得多问一句' : '顺带留意'}</span><span class="finding-cat">${esc(f.category)}</span></div>
        <h4>${esc(f.title)}</h4>
        <blockquote>“${esc(f.quote)}”</blockquote>
        <p class="finding-why">${esc(f.why)}</p>
      </article>`).join('')}</div>` : `<div class="empty-block">${icon('check')}<div><strong>这段文案里没有命中明显的高风险话术。</strong><p>但“没写”不等于“不会发生”。文案没讲清的条件，我会放进最后的面谈卡。</p></div></div>`)
    : `<div class="empty-block subtle">${icon('info')}<div><strong>这次没有提供招聘文案。</strong><p>所以这部分先空着；复查的判断只来自公开背景。你之后可以补充或修改文案，再重新分析。</p></div></div>`;
  const missingTopics = analysis.provided && analysis.missingTopics?.length
    ? `<div class="missing-topics"><span>文案里没写清：</span>${analysis.missingTopics.map((t) => `<em>${esc(t.label)}</em>`).join('')}<small>这些会进入面谈卡。</small></div>` : '';
  const jobEditor = sec.editingJob ? `<div class="job-editor">
      <textarea id="job-edit-text" class="job-textarea" maxlength="12000" placeholder="粘贴招聘文案或 HR 发来的文字（选填）">${esc(sec.jobDraft)}</textarea>
      <div class="second-intro-actions"><button class="primary-btn small-btn" type="button" id="apply-job-btn"><span>重新分析复查</span>${icon('arrow')}</button><button class="ghost-btn small" type="button" id="cancel-job-btn">取消</button><span class="gate-note">公开背景会沿用刚才的结果，只重新计算文案和面谈卡。</span></div>
    </div>` : '';
  const TONE_META = {
    direct: { label: '适合直接问', cls: 'tone-direct' },
    soft: { label: '可以委婉问', cls: 'tone-soft' },
    note: { label: '不用开口 · 留心就好', cls: 'tone-note' },
  };
  const cardHtml = card.length ? `<ol class="card-list">${card.map((item, i) => {
    const tone = TONE_META[item.tone] || TONE_META.soft;
    return `<li class="card-item ${tone.cls} ${item.priority === 'high' ? 'must' : ''}">
      <span class="card-num">${String(i + 1).padStart(2, '0')}</span>
      <div class="card-body"><div class="card-q">${esc(item.question)}</div><div class="card-why"><span class="card-source">${esc(item.source)}</span><span class="card-tone">${esc(tone.label)}</span>${esc(item.reason)}</div></div>
    </li>`;
  }).join('')}</ol>` : '';

  $('#second-content').innerHTML = `
    ${secondTopline('SECOND GATE · RESULT')}
    <section class="subject-banner second-banner">
      <div class="subject-copy">
        <div class="subject-eyebrow"><i></i> 2 · 复查 · 公开背景 + 招聘文案</div>
        <h2>${esc(company)}</h2>
        <p>${analysis.provided ? '已经把公开背景和招聘文案放在一起看。先看结论，面谈卡就在结论下方，再往下滑是细节。' : '这次没提供招聘文案，判断只来自公开背景；面谈卡会重点补上文案没讲清的部分。'}</p>
        <div class="subject-meta"><span class="subject-pill">${icon('search')} 查得到 ${found.length} 条线索</span><span class="subject-pill">${icon('info')} 待核对 ${unresolvedCats.length} 类</span><span class="subject-pill">${icon('shield')} 侦探评分 ${computeScore().total} · 指数 ${computeScore().pct}%</span></div>
      </div>
      <div class="status-stamp ${stamp.cls}"><small>${esc(stamp.micro)}</small><b>${esc(stamp.label)}</b><em>复查</em></div>
    </section>
    ${evaluation.firstGateBlocked ? `<section class="official-callout" style="border-color:#e6bba9;background:#fcf0e9"><span class="official-callout-icon" style="color:#a34f3e;border-color:#e2b5a4;background:#fff7f2">${icon('alert')}</span><div class="official-callout-copy"><strong style="color:#8a4033">提醒：初查没有通过</strong><p>复查仅作补充了解，不会覆盖初查的未通过结论；不要把下面的信息当作“通行证”。</p></div></section>` : ''}
    <section class="result-panel second-verdict ${rejected ? 'rejected' : (evaluation.decision === 'caution' || insufficient) ? 'cautioned' : ''}">
      <div class="result-stripe"></div><div class="result-inner">
        <span class="result-status">${rejected || insufficient ? icon('alert') : icon('check')} ${verdictStatus}</span>
        <h2>${esc(evaluation.headline)}</h2>
        <p class="result-summary">${esc(evaluation.summary)}</p>
        ${scoreChipHtml()}
        ${evaluation.reasons?.length ? `<div class="reason-box"><h4>${icon('alert')} 复查里值得留意的地方</h4><ol>${evaluation.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ol></div>` : ''}
        ${evaluation.cautions?.length ? `<div class="caution-box"><h4>${icon('info')} 去之前，带着这些小问号</h4><ul>${evaluation.cautions.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
        <div class="result-timeline"><span>${icon('search')} 复查</span><i></i><span>${icon('shield')} 公开检索 + 官网核验入口</span><i></i><span>${icon('info')} 评分 + 推荐指数 · 仅作参考</span></div>
      </div>
    </section>
    <section class="panel interview-card" id="interview-card">
      <div class="panel-head"><div><div class="panel-kicker">TAKE THIS WITH YOU</div><h3>面谈卡 · 去聊时放进口袋</h3><p class="panel-sub">先扫一眼也行，看完资料再回来挑着问也可以。问题按“怎么问不尴尬”排了序：越靠前越适合直接开口，越靠后越适合自己留意。对方愿意写进书面，才算真的安心。</p></div><button class="ghost-btn small" type="button" id="copy-card">${icon('link')} 复制全部问题</button></div>
      ${cardHtml}
      <div class="interview-foot">${icon('shield')}<span>这张卡由公开调查里没确认的项目、招聘文案里的提示和初查留下的问号共同生成。它是陪你问清楚的便签，不是审讯清单——不用全问完，挑几件最要紧的就够了。</span></div>
    </section>
    <div class="stage-grid second-grid">
      <section class="panel bg-panel">
        <div class="panel-head"><div><div class="panel-kicker">WHAT PUBLIC SEARCH FOUND</div><h3>查得到的公开线索</h3><p class="panel-sub">只列公开搜索里能确认到标题的线索。点开可看原始页面；它们不是官方文书，也不能单凭一条标题下结论。</p></div><span class="mini-badge ${found.length ? 'gold' : ''}">${found.length} 条</span></div>
        ${foundHtml}
      </section>
      <section class="panel missing-panel">
        <div class="panel-head"><div><div class="panel-kicker">NOT FOUND · NOT A CLEAN BILL</div><h3>待核对的项目</h3><p class="panel-sub">查不到不等于没有问题。可以打开官方入口自己查，查到什么就填什么，会明确标成“你补充的官网核验”。</p></div><span class="mini-badge">${missingCats.length} 类</span></div>
        <div class="missing-list">${missingHtml}</div>
      </section>
    </div>
    <section class="panel jobcopy-panel">
      <div class="panel-head"><div><div class="panel-kicker">JOB COPY CHECK · OPTIONAL</div><h3>招聘文案里值得问清的话 <span class="optional-tag">选填分析</span></h3><p class="panel-sub">${esc(analysis.provided ? analysis.summary : '没有提供招聘文案，所以这次不做文案体检；可以随时补上再看。')}</p></div><span class="mini-badge ${analysis.findings?.length ? 'gold' : ''}">${analysis.provided ? `${analysis.findings?.length || 0} 处提示` : '未提供'}</span></div>
      <div class="jobcopy-body">${jobFindingsHtml}${missingTopics}${jobEditor}</div>
      <div class="jobcopy-actions">${sec.editingJob ? '' : `<button class="ghost-btn small" type="button" id="edit-job-btn">${analysis.provided ? '修改 / 补充招聘文案' : '补充招聘文案，重新看一次'}</button>`}<span class="jobcopy-note">${analysis.provided ? '文案里的每一处提示，都会对应到最后面谈卡里的一个问题。' : '招聘文案是选填；不填也能先看公开背景。'}</span></div>
    </section>
    <section class="third-cta ${secondPassed ? '' : 'third-cta-soft'}">
      <div class="third-cta-copy"><div class="panel-kicker">NEXT · AFTER THE INTERVIEW / OFFER</div><h3>${secondPassed ? (evaluation.decision === 'go' ? '风险较低，推荐去了解；回来记得记一笔' : '可以去了解，回来记得记一笔') : '复查没通过，也可以把面谈和 Offer 记下来'}</h3><p>${esc(secondPassed ? thirdCtaText : '复核是面谈之后的记录和 Offer/合同对照，不会改写复查的结论。如果你还是想去聊聊，或者已经拿到 Offer，也可以进去记一笔，帮自己把合同看清楚。')}</p></div>
      <div class="third-cta-actions"><button class="${secondPassed ? 'primary-btn' : 'ghost-btn'}" type="button" id="enter-third-btn"><span>${secondPassed ? '进入复核 · 回来记一笔' : '仍要复核 · 回来记一笔'}</span>${icon('arrow')}</button><button class="ghost-btn" type="button" data-save-second>${icon('check')} 保存记录</button></div>
    </section>
    <div class="secondary-actions">
      <button class="primary-btn" type="button" id="new-search-second"><span>再查一家公司</span>${icon('arrow')}</button>
      ${!secondPassed ? `<button class="ghost-btn" type="button" data-save-second>${icon('check')} 保存记录</button>` : ''}
      <button class="ghost-btn" type="button" data-download-record>${icon('download')} 下载记录</button>
      <button class="ghost-btn" type="button" data-back-first>${icon('back')} 返回初查结果</button>
      <button class="ghost-btn" type="button" data-open-closing>${icon('check')} 4 · 结案总结</button>
    </div>
    <p class="stage-footnote">${icon('shield')}<span>复查只看“值不值得继续了解”，不是终审。记录可下载、下次导入继续；复核用于面谈后 Offer/合同对照。</span></p>`;
  saveArchiveSnapshot();
  bindSecondEvents();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function officialLinkFor(catId) {
  const map = { penalty: 'gsxt', abnormal: 'gsxt', labor: 'wenshu', justice: 'zxgk', reputation: 'gsxt' };
  const id = map[catId] || 'gsxt';
  const c = sortedOfficialChannels().find((x) => x.id === id);
  return c?.url || 'https://www.gsxt.gov.cn/index.html';
}

function bindSecondEvents() {
  const root = $('#second-content');
  root.querySelectorAll('[data-back-first]').forEach((btn) => btn.addEventListener('click', () => { state.loadingOrigin = 'first'; renderResult(state.result); showView('stage'); }));
  root.querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  root.querySelectorAll('[data-open-closing]').forEach((btn) => btn.addEventListener('click', () => openClosing()));
  const goFirst = root.querySelector('[data-reopen-first]');
  if (goFirst) goFirst.addEventListener('click', () => { renderResult(state.result); showView('stage'); });

  const jobText = $('#job-text');
  if (jobText) {
    jobText.addEventListener('input', () => {
      state.second.jobText = jobText.value;
      const counter = $('#job-count');
      if (counter) counter.textContent = `${jobText.value.length} / 12000`;
    });
  }
  const start = $('#start-second');
  if (start) start.addEventListener('click', () => startSecond());

  const editJob = $('#edit-job-btn');
  if (editJob) editJob.addEventListener('click', () => { state.second.editingJob = true; state.second.jobDraft = state.second.jobText || ''; renderSecond(); });
  const cancelJob = $('#cancel-job-btn');
  if (cancelJob) cancelJob.addEventListener('click', () => { state.second.editingJob = false; renderSecond(); });
  const jobEdit = $('#job-edit-text');
  if (jobEdit) jobEdit.addEventListener('input', () => { state.second.jobDraft = jobEdit.value; });
  const applyJob = $('#apply-job-btn');
  if (applyJob) applyJob.addEventListener('click', () => {
    const text = (state.second.jobDraft || '').trim();
    state.second.jobText = text;
    startSecond({ preserveChecks: true });
  });

  root.querySelectorAll('[data-edit-check]').forEach((btn) => btn.addEventListener('click', () => { state.second.editingCheck = btn.dataset.editCheck; renderSecond(); }));
  root.querySelectorAll('[data-quick-check]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.dataset.quickCheck;
    state.second.checks[id] = { result: 'clear', note: '官网查过，未见相关记录', at: new Date().toISOString() };
    const cat = state.second.background?.categories.find((c) => c.id === id);
    recordVerification({ key: `bg:${id}`, area: 'background', label: cat?.label || id, result: 'clear', note: '官网查过，未见相关记录' });
    renderSecond();
    toast('已记下：官网查过，未见记录（可点“修改官网核验”改动）。');
  }));
  root.querySelectorAll('[data-cancel-check]').forEach((btn) => btn.addEventListener('click', () => { state.second.editingCheck = null; renderSecond(); }));
  root.querySelectorAll('[data-check-form]').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const id = form.dataset.checkForm;
    const result = form.querySelector('[name="check-result"]').value;
    const note = form.querySelector('[name="check-note"]').value.trim();
    if (result === 'record' && !note) { toast('如果官网查到了记录，请简单写一下查到了什么。'); return; }
    if (note.length > 500) { toast('补充内容请控制在 500 字以内。'); return; }
    state.second.checks[id] = { result, note, at: new Date().toISOString() };
    const cat = state.second.background?.categories.find((c) => c.id === id);
    recordVerification({
      key: `bg:${id}`, area: 'background', label: cat?.label || id, result,
      note: note || (result === 'clear' ? '官网查过，未见相关记录' : result === 'unknown' ? '暂时没有查到结果' : ''),
    });
    state.second.editingCheck = null;
    renderSecond();
    toast('已记下你补充的官网核验结果，会标为“你补充”。');
  }));

  const copy = $('#copy-card');
  if (copy) copy.addEventListener('click', async () => {
    const text = state.second.card.map((x, i) => `${i + 1}. ${x.question}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('面谈卡上的问题已复制。');
    } catch {
      toast('复制没有成功，可以手动选中问题复制。');
    }
  });
  const newSearch = $('#new-search-second');
  if (newSearch) newSearch.addEventListener('click', () => goHome());
  root.querySelectorAll('[data-save-second]').forEach((btn) => btn.addEventListener('click', () => {
    saveArchiveSnapshot();
    toast('已保存调查记录；之后可在「调查档案」打开，或下载后下次导入继续。');
  }));
  root.querySelectorAll('[data-download-record]').forEach((btn) => btn.addEventListener('click', () => downloadCurrentRecord()));
  const enterThird = root.querySelector('#enter-third-btn');
  if (enterThird) enterThird.addEventListener('click', () => enterThirdGate());
}

/* ===== 侦探评分与推荐指数（按比例权重，仅供参考） ===== */
/* 公司画像：成立年限与规模（用于“历史噪音容忍”，避免老牌公司因历史纠纷多被误伤） */
function companyProfileMetrics() {
  const fact = Object.fromEntries((state.lookup?.facts || []).map((f) => [f.key, f]));
  let ageYears = null;
  const fd = fact.foundedAt;
  if (fd?.found && !fd.conflict && fd.value) {
    const d = new Date(fd.value);
    if (!Number.isNaN(d.getTime())) ageYears = Math.max(0, (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
  }
  let scale = null;
  // 参保人数：即使两来源冲突，也先用主要来源的值估算规模（总比当 0 公平）；缺失时退到员工人数。
  if (fact.insuredCount?.found) {
    const n = Number(fact.insuredCount.value);
    if (Number.isFinite(n)) scale = n;
  }
  if (scale === null && fact.employeeCount?.found) {
    const n = Number(String(fact.employeeCount.value).replace(/[^\d]/g, ''));
    if (Number.isFinite(n) && n > 0) scale = n;
  }
  return { ageYears, scale };
}

/**
 * 按比例缩放风险扣分：同样的 1 条纠纷，大公司扣得少、小公司扣得多。
 * 规模系数 = 1.6 − 1.25 ×（0.4×年限分 + 0.6×参保分）
 * - 年限分 = min(1, 成立年数 / 10)；参保分 = min(1, 参保人数 / 300)
 * - 成立 10 年+ 且参保 300+ → ×0.35；刚成立、几个人 → ×1.55 左右；两者未知 → ×1.6（从严）
 */
function riskScale(metrics) {
  const agePart = Math.max(0, Math.min(1, (metrics?.ageYears ?? 0) / 10));
  // 规模确实未知时给中性 0.4（不按 0 处理，避免把“没查到参保”误当成小公司重罚）
  const sizeKnown = metrics?.scale !== null && metrics?.scale !== undefined;
  const sizePart = sizeKnown ? Math.max(0, Math.min(1, metrics.scale / 300)) : 0.4;
  const capacity = 0.4 * agePart + 0.6 * sizePart;
  const factor = Math.round((1.6 - 1.25 * capacity) * 100) / 100;
  return { agePart, sizePart, capacity, factor };
}

/* 信息完整度 C（13 项核心字段，来自 v1 蓝图）：只统计“明确已知”，与分数分开看。 */
function computeCompleteness() {
  const fact = Object.fromEntries((state.lookup?.facts || []).map((f) => [f.key, f]));
  const checks = state.second?.checks || {};
  const chk = (id) => ['clear', 'record'].includes(checks[id]?.result);
  // 自动检索有结论（查到 / 未查到可确认记录）就算“已知”；只有查询失败(unavailable)才留空。
  // 官网核验结果另算硬证据（给风险分加分），但不影响“这一项有没有查过”的完整度。
  const catKnown = (id) => {
    const c = state.second?.background?.categories?.find((x) => x.id === id);
    return ['found', 'not_found'].includes(c?.status);
  };
  const items = [
    { id: 'F01', label: '主体识别', known: !!fact.creditCode?.found },
    { id: 'F02', label: '经营状态', known: !!fact.status?.found },
    { id: 'F03', label: '成立日期', known: !!fact.foundedAt?.found },
    { id: 'F04', label: '主体一致性', known: !!state.answers.subject },
    { id: 'F05', label: '实缴资本', known: false },
    { id: 'F06', label: '参保人数', known: !!(fact.insuredCount?.found || fact.employeeCount?.found) },
    { id: 'F07', label: '近期信息公示', known: ['creditCode', 'legalRepresentative', 'registeredCapital', 'foundedAt'].filter((k) => fact[k]?.found).length >= 3 },
    { id: 'F08', label: '经营异常', known: chk('abnormal') || catKnown('abnormal') },
    { id: 'F09', label: '行政处罚', known: chk('penalty') || catKnown('penalty') },
    { id: 'F10', label: '严重违法失信', known: chk('abnormal') || catKnown('abnormal') },
    { id: 'F11', label: '被执行 / 失信', known: chk('justice') || catKnown('justice') },
    { id: 'F12', label: '劳动争议', known: chk('labor') || catKnown('labor') },
    { id: 'F13', label: '关联企业异常', known: false },
  ];
  const n = items.filter((x) => x.known).length;
  const pct = Math.round((n / items.length) * 100);
  const tier = pct >= 80 ? '高' : pct >= 50 ? '中' : '低';
  return { items, n, total: items.length, pct, tier };
}

function computeScore() {
  const facts = state.lookup?.facts || [];
  const fact = Object.fromEntries(facts.map((f) => [f.key, f]));
  const sec = { data: 0, confirm: 0, risk: 0, bg: 0, review: 0 };
  const flags = { secondDone: !!state.second?.background, thirdDone: !!state.third, highRisk: false, firstFailed: false, subjectDoubt: false, feeRisk: false };
  for (const k of ['creditCode', 'legalRepresentative', 'registeredCapital', 'foundedAt', 'status', 'insuredCount']) {
    const f = fact[k];
    if (f?.found && !f.conflict) sec.data += 5;
    else if (f?.found && f.conflict) sec.data += 4; // 有来源但两处不一致：少扣 1 分、标黄待核对，不当作“没有资料”
  }
  if (state.answers.subject === 'consistent') sec.confirm += 5; else if (state.answers.subject) sec.confirm += 1;
  if (state.answers.feeRisk === 'none') sec.confirm += 5; else if (state.answers.feeRisk) sec.confirm += 1;
  if (state.answers.subject && state.answers.subject !== 'consistent') flags.subjectDoubt = true;
  if (state.answers.feeRisk && state.answers.feeRisk !== 'none') flags.feeRisk = true;
  flags.firstFailed = state.result?.decision === 'not_recommended';
  const rl = state.lookup?.risk?.level;
  let risk = 20;
  if (rl === 'unknown') risk = 12;
  if (rl === 'watch') risk = 14;
  if (rl === 'danger') { risk = 0; flags.highRisk = true; }
  // 免费搜索“未见异常”不等于官方核验：先给 16，官网每核验 clear 一类回 1 分（最多回满 20）。
  if (rl === 'clear') {
    const officialClear = ['abnormal', 'penalty', 'justice', 'labor'].filter((id) => state.second?.checks?.[id]?.result === 'clear').length;
    risk = Math.min(20, 16 + officialClear);
  }
  const cats = state.second?.background?.categories || [];
  let high = 0; let med = 0; let low = 0;
  for (const c of cats) for (const f of c.findings || []) {
    if (f.severity === 'high') high += 1; else if (f.severity === 'medium') med += 1; else low += 1;
  }
  // 按比例扣分：同样一条线索，大公司扣得少、小公司扣得多（不再用固定阶梯）。
  const profile = companyProfileMetrics();
  const scale = riskScale(profile);
  const riskFactor = scale.factor;
  const rawPenalty = high * 8 + med * 3 + low;
  const penalty = Math.round(rawPenalty * riskFactor);
  risk = Math.max(0, risk - penalty);
  if (high > 0) flags.highRisk = true;
  // 成立不足 1 年：查不到记录不代表零风险（蓝图：新设 −2）。
  if (profile.ageYears !== null && profile.ageYears < 1 && rl !== 'danger') risk = Math.max(0, risk - 2);
  sec.risk = risk;
  if (flags.secondDone) {
    let bg = 0;
    for (const c of cats) {
      const chk = state.second?.checks?.[c.id];
      if (chk?.result === 'clear') bg += 4;
      else if (c.status === 'found') bg += 4;
      else if (c.status === 'not_found') bg += 2;
    }
    sec.bg = Math.min(bg, 20);
  }
  if (flags.thirdDone) {
    const t = evaluateThirdGate();
    sec.review = Math.round((t.totalQuestions ? (t.askedOk / t.totalQuestions) : 0) * 10 + (t.contractOk / t.totalChecks) * 10);
  }
  const total = sec.data + sec.confirm + sec.risk + sec.bg + sec.review;
  let pct = total;
  if (flags.firstFailed) pct = Math.min(pct, 25);
  if (flags.highRisk) pct = Math.min(pct, 30);
  if (flags.subjectDoubt || flags.feeRisk) pct = Math.min(pct, 45);
  pct = Math.max(3, Math.min(95, pct));
  const completeness = computeCompleteness();
  // 蓝图 v1 降级规则：完整度低时不能给高置信结论。
  let band = pct >= 75 ? '值得一去' : pct >= 55 ? '可以了解' : pct >= 35 ? '谨慎观察' : '暂不推荐';
  if (completeness.pct < 40) { pct = Math.min(pct, 34); band = '信息不足'; }
  else if (completeness.pct < 50) { pct = Math.min(pct, 54); band = pct >= 35 ? '谨慎观察' : '暂不推荐'; }
  // 新设公司：可查历史太短，“没查到记录”不能当安全 → 推荐指数最高 69%（可以了解），不给“值得一去”。
  const newCompany = profile.ageYears !== null && profile.ageYears < 1;
  if (newCompany && band !== '信息不足') { pct = Math.min(pct, 69); if (band === '值得一去') band = '可以了解'; }
  const parts = [
    { key: 'data', label: '资料完整', got: sec.data, max: 30, done: true, hint: '六项关键资料各 5 分（来源冲突按 4 分，待核对）' },
    { key: 'confirm', label: '你的确认', got: sec.confirm, max: 10, done: !!state.answers.subject, hint: '主体一致 5 · 未要求先交钱 5' },
    { key: 'risk', label: '风险信号', got: sec.risk, max: 20, done: true, hint: `未见异常先 16（未官方核验），官网核验 clear 每类 +1；单条基础扣分 高 -8 / 中 -3 / 低 -1 × 规模系数 ${riskFactor}；成立不足 1 年 −2 且指数≤69%` },
    { key: 'bg', label: '复查背景', got: sec.bg, max: 20, done: flags.secondDone, hint: '五类各 4 分' },
    { key: 'review', label: '复核核对', got: sec.review, max: 20, done: flags.thirdDone, hint: '面谈 + 合同各 10 分' },
  ];
  return { sec, total, pct, band, flags, parts, profile, riskFactor, riskScale: scale, completeness, newCompany };
}

function scoreChipHtml() {
  if (!state.lookup?.query) return '';
  const s = computeScore();
  const note = !s.flags.secondDone ? '复查未完成 · 临时' : !s.flags.thirdDone ? '复核未完成' : '';
  return `<div class="score-chip" role="status"><b>${s.total}<small>/100</small></b><span class="score-pct">推荐指数 ${s.pct}%</span><em>${esc(s.band)} · 完整度 ${s.completeness.pct}%${note ? ` · ${note}` : ''}</em></div>`;
}

function openClosing() { saveArchiveSnapshot(); renderClosing(); showView('closing'); }

/* ===================== 复核：面谈后记录 + Offer/合同对照 ===================== */

const THIRD_CONTRACT_CHECKS = [
  { id: 'party', label: '劳动合同甲方与 Offer / 招聘主体一致' },
  { id: 'pay', label: '固定工资、绩效和发薪日与 Offer 一致' },
  { id: 'probation', label: '试用期长度、工资和转正条件写清楚' },
  { id: 'insurance', label: '社保、公积金起缴时间和缴费主体写清楚' },
  { id: 'location', label: '工作地点、工时和休假写清楚' },
  { id: 'duties', label: '岗位职责与考核方式写清楚' },
  { id: 'fees', label: '没有培训费、押金、贷款、扣证件或不明扣款条款' },
];
const THIRD_INTERVIEW_OPTIONS = [
  { value: 'ok', label: '已问清' },
  { value: 'doubt', label: '有疑问' },
  { value: 'not', label: '没问到' },
];
const THIRD_CONTRACT_OPTIONS = [
  { value: 'ok', label: '一致 / 已写清' },
  { value: 'doubt', label: '不一致 / 有疑问' },
  { value: 'unclear', label: '没写清 / 还没看' },
];

function ensureThird() {
  if (!state.third) state.third = { interview: {}, contract: {}, notes: '' };
  if (!state.third.interview) state.third.interview = {};
  if (!state.third.contract) state.third.contract = {};
  if (typeof state.third.notes !== 'string') state.third.notes = '';
  return state.third;
}

function thirdQuestions() {
  if (state.second?.card?.length) return state.second.card;
  if (!state.second?.background) return [];
  return buildInterviewCard({
    background: state.second.background,
    jobAnalysis: state.second.jobAnalysis || {},
    firstFacts: state.lookup?.facts || [],
    firstAnswers: state.answers || {},
    checks: state.second.checks || {},
  });
}

function evaluateThirdGate() {
  const third = ensureThird();
  const questions = thirdQuestions();
  let askedOk = 0; let askedDoubt = 0; let notAsked = 0;
  questions.forEach((_, i) => {
    const s = third.interview[i]?.status;
    if (s === 'ok') askedOk += 1;
    else if (s === 'doubt') askedDoubt += 1;
    else notAsked += 1;
  });
  const contractOk = THIRD_CONTRACT_CHECKS.filter((c) => third.contract[c.id]?.status === 'ok').length;
  const contractDoubt = THIRD_CONTRACT_CHECKS.filter((c) => third.contract[c.id]?.status === 'doubt').length;
  let decision; let label; let headline; let summary;
  if (askedDoubt > 0 || contractDoubt > 0) {
    decision = 'caution'; label = '先别急着答应'; headline = '有疑问还没解决，先别急着签';
    summary = `还有 ${askedDoubt + contractDoubt} 处疑问或对不上。先问清、写进书面，不急着答应。`;
  } else if (notAsked > 0 || contractOk < THIRD_CONTRACT_CHECKS.length) {
    decision = 'incomplete'; label = '还有待核对';
    const n = notAsked + (THIRD_CONTRACT_CHECKS.length - contractOk);
    headline = `还有 ${n} 项没问清 / 没核对`;
    summary = '还有 ${n} 项没核对。没问到的先留着，别把“还没问”当成“没问题”。';
  } else {
    decision = 'go'; label = '目前较稳'; headline = '目前看起来比较稳，可以按计划推进';
    summary = '面谈与合同项都已确认。留好书面记录，签字前再过一遍。';
  }
  return { decision, label, headline, summary, askedOk, askedDoubt, notAsked, contractOk, contractDoubt, totalQuestions: questions.length, totalChecks: THIRD_CONTRACT_CHECKS.length };
}

function enterThirdGate() {
  if (!state.second?.background) { toast('还没有复查调查结果。'); return; }
  ensureThird();
  renderThird();
  showView('third');
}

function renderThird({ keepScroll = false } = {}) {
  const third = ensureThird();
  const questions = thirdQuestions();
  const result = evaluateThirdGate();
  const y = window.scrollY;
  const toneClass = result.decision === 'go' ? 'third-go' : result.decision === 'caution' ? 'third-caution' : 'third-incomplete';
  const choiceBtn = (kind, key, value, label, selected) => `<button type="button" class="third-choice ${selected ? 'selected' : ''}" data-third-${kind}="${esc(key)}" data-third-value="${value}">${esc(label)}</button>`;
  const questionHtml = questions.length ? `<ol class="third-question-list">${questions.map((q, i) => {
    const current = third.interview[i] || {};
    return `<li>
      <div class="third-question"><span class="third-no">${String(i + 1).padStart(2, '0')}</span><div><div class="third-q-text">${esc(q.question)}</div><div class="third-q-source">${esc(q.source || '面谈卡')} · ${esc(q.reason || '')}</div></div></div>
      <div class="third-choice-row">${THIRD_INTERVIEW_OPTIONS.map((o) => choiceBtn('interview', i, o.value, o.label, current.status === o.value)).join('')}</div>
      <input class="third-note-input" type="text" data-third-interview-note="${i}" maxlength="300" value="${esc(current.note || '')}" placeholder="面试里对方怎么回答？有什么需要记下的（选填）">
    </li>`;
  }).join('')}</ol>` : '<div class="empty-block">这次没有生成面谈卡问题，可以直接填写下面的 Offer/合同对照。</div>';
  const contractHtml = `<ul class="third-contract-list">${THIRD_CONTRACT_CHECKS.map((c, i) => {
    const current = third.contract[c.id] || {};
    return `<li>
      <div class="third-contract-title"><span class="third-no">${String(i + 1).padStart(2, '0')}</span>${esc(c.label)}</div>
      <div class="third-choice-row">${THIRD_CONTRACT_OPTIONS.map((o) => choiceBtn('contract', c.id, o.value, o.label, current.status === o.value)).join('')}</div>
      <input class="third-note-input" type="text" data-third-contract-note="${esc(c.id)}" maxlength="300" value="${esc(current.note || '')}" placeholder="Offer 怎么写、合同怎么写？不一致的地方记在这里（选填）">
    </li>`;
  }).join('')}</ul>`;
  $('#third-content').innerHTML = `
    <div class="stage-topline">
      <div class="third-top-actions"><button class="back-link" type="button" data-back-second>${icon('back')} 返回复查结果</button><button class="back-link" type="button" data-back-first>${icon('back')} 返回初查结果</button></div>
      <span class="stage-coord">THIRD GATE · AFTER THE INTERVIEW / OFFER</span>
    </div>
    <section class="third-hero ${toneClass}">
      <div class="third-hero-copy"><div class="subject-eyebrow"><i></i> 复核 · 聊完回来 / 拿到 Offer 后</div><h2>${esc(state.lookup?.query || '')} · 把面谈和合同对上</h2><p>面谈聊到的、Offer 与合同写的，逐项对照。不催你答应，只帮你在签字前分清“已对上”和“待问清”。</p></div>
      <div class="third-score"><strong>${esc(result.label)}</strong><small>复核 · 回来核对</small></div>
    </section>
    <section class="third-summary ${toneClass}"><div class="third-summary-icon">${icon('shield')}</div><div><h3>${esc(result.headline)}</h3><p>${esc(result.summary)}</p></div></section>
    ${scoreChipHtml()}
    <div class="third-grid">
      <section class="panel third-panel"><div class="panel-head"><div><div class="panel-kicker">AFTER THE INTERVIEW</div><h3>聊完回来，把这些问题填一填</h3><p class="panel-sub">面试时 / 拿到 Offer 后，逐项选一个状态；没问到的就留作“待核对”，不要硬填“已问清”。</p></div><span class="mini-badge ${result.notAsked ? '' : 'gold'}">已问清 ${result.askedOk}/${result.totalQuestions}</span><button class="ghost-btn small third-quick" type="button" data-quick-third="interview">全部已问清</button></div>${questionHtml}</section>
      <section class="panel third-panel"><div class="panel-head"><div><div class="panel-kicker">OFFER / CONTRACT CHECK</div><h3>Offer 和劳动合同逐项对照</h3><p class="panel-sub">重点看固定工资、主体、试用期、社保、地点和扣款。口头承诺不算写进合同；有差别就选“有疑问”。</p></div><span class="mini-badge ${result.contractOk === result.totalChecks ? 'gold' : ''}">已对上 ${result.contractOk}/${result.totalChecks}</span><button class="ghost-btn small third-quick" type="button" data-quick-third="contract">全部一致 / 已写清</button></div>${contractHtml}</section>
    </div>
    <section class="panel third-notes"><div class="panel-head"><div><div class="panel-kicker">YOUR NOTES</div><h3>额外记一笔</h3></div></div><textarea id="third-notes" maxlength="2000" placeholder="HR / 面试官的口头说法、Offer 发放时间、需要再确认的事……">${esc(third.notes || '')}</textarea></section>
    <div class="third-footer-actions"><button class="primary-btn" type="button" id="open-closing-btn"><span>查看结案总结</span>${icon('arrow')}</button><button class="ghost-btn" type="button" data-save-third>${icon('check')} 保存复核记录</button><button class="ghost-btn" type="button" data-download-record>${icon('download')} 下载完整记录</button><button class="ghost-btn" type="button" data-back-second>${icon('back')} 返回复查结果</button><button class="ghost-btn" type="button" data-back-first>${icon('back')} 返回初查结果</button></div>
    <p class="stage-footnote">${icon('shield')}<span>复核记录存本机/下载文件，不上传；不构成法律意见，也不替你签字。</span></p>`;
  $('#third-content').querySelectorAll('[data-back-second]').forEach((btn) => btn.addEventListener('click', () => { saveArchiveSnapshot(); renderSecond(); showView('second'); }));
  $('#third-content').querySelectorAll('[data-back-first]').forEach((btn) => btn.addEventListener('click', () => { saveArchiveSnapshot(); renderResult(state.result); showView('stage'); }));
  $('#third-content').querySelectorAll('[data-quick-third]').forEach((btn) => btn.addEventListener('click', () => {
    const kind = btn.dataset.quickThird;
    if (kind === 'interview') thirdQuestions().forEach((_, i) => { third.interview[i] = { ...(third.interview[i] || {}), status: 'ok' }; });
    else THIRD_CONTRACT_CHECKS.forEach((c) => { third.contract[c.id] = { ...(third.contract[c.id] || {}), status: 'ok' }; });
    saveArchiveSnapshot(); renderThird({ keepScroll: true });
    toast(kind === 'interview' ? '已全部标为「已问清」，可逐项改回。' : '已全部标为「一致 / 已写清」，可逐项改回。');
  }));
  $('#third-content').querySelectorAll('[data-third-interview]').forEach((btn) => btn.addEventListener('click', () => {
    const key = btn.dataset.thirdInterview; const value = btn.dataset.thirdValue;
    third.interview[key] = { ...(third.interview[key] || {}), status: value };
    saveArchiveSnapshot(); renderThird({ keepScroll: true });
  }));
  $('#third-content').querySelectorAll('[data-third-contract]').forEach((btn) => btn.addEventListener('click', () => {
    const key = btn.dataset.thirdContract; const value = btn.dataset.thirdValue;
    third.contract[key] = { ...(third.contract[key] || {}), status: value };
    saveArchiveSnapshot(); renderThird({ keepScroll: true });
  }));
  $('#third-content').querySelectorAll('[data-third-interview-note]').forEach((input) => input.addEventListener('input', () => {
    const key = input.dataset.thirdInterviewNote; third.interview[key] = { ...(third.interview[key] || {}), note: input.value };
  }));
  $('#third-content').querySelectorAll('[data-third-contract-note]').forEach((input) => input.addEventListener('input', () => {
    const key = input.dataset.thirdContractNote; third.contract[key] = { ...(third.contract[key] || {}), note: input.value };
  }));
  $('#third-content').querySelectorAll('[data-third-interview-note], [data-third-contract-note]').forEach((input) => input.addEventListener('change', () => saveArchiveSnapshot()));
  const notes = $('#third-notes');
  if (notes) {
    notes.addEventListener('input', () => { third.notes = notes.value; });
    notes.addEventListener('change', () => saveArchiveSnapshot());
  }
  $('#third-content').querySelectorAll('[data-save-third]').forEach((btn) => btn.addEventListener('click', () => { saveArchiveSnapshot(); toast('已保存复核记录；可以随时返回复查，或下载后下次导入继续。'); }));
  $('#third-content').querySelectorAll('[data-download-record]').forEach((btn) => btn.addEventListener('click', () => downloadCurrentRecord()));
  const openClosing = $('#open-closing-btn');
  if (openClosing) openClosing.addEventListener('click', () => { saveArchiveSnapshot(); renderClosing(); showView('closing'); });
  if (keepScroll) window.scrollTo(0, y);
}

function buildClosingView() {
  const third = ensureThird();
  const result = evaluateThirdGate();
  const second = state.second;
  const secondEval = second?.background
    ? evaluateSecondGate({ background: second.background, jobAnalysis: second.jobAnalysis, checks: second.checks || {}, firstResult: state.result })
    : null;
  const first = state.result || {};
  const strengths = [];
  const concerns = [];
  const pending = [];
  const facts = state.lookup?.facts || [];
  const factMap = Object.fromEntries(facts.map((f) => [f.key, f]));
  const confirmedKeys = ['creditCode', 'legalRepresentative', 'registeredCapital', 'foundedAt', 'status', 'insuredCount'].filter((k) => factMap[k]?.found && !factMap[k]?.conflict).length;
  if (first.decision === 'continue') {
    if (first.incomplete || first.potentialRisk) {
      strengths.push(`关键资料 ${confirmedKeys}/6 可核对，无红线。`);
      for (const c of first.conflicts || []) concerns.push(`初查「${c.label}」来源不一致，待官方核对。`);
      for (const s of first.substitutes || []) pending.push(`「${s.label}」以员工人数作参考，参保待核实。`);
    } else {
      strengths.push('六项资料齐全无冲突，未见红线。');
    }
  } else {
    concerns.push('初查此前没有通过；本总结仅作补充了解，不把初查改写为通过。');
  }
  const categories = second?.background?.categories || [];
  // 用户已官网核验（clear/record）的类别不再算“待核对”。
  const missingCats = categories.filter((c) => c.status !== 'found' && !['clear', 'record'].includes(state.second?.checks?.[c.id]?.result));
  const publicFindings = categories.flatMap((c) => (c.findings || []).map((f) => ({ ...f, categoryLabel: f.categoryLabel || c.label })));
  for (const f of publicFindings) {
    if (f.severity === 'high') concerns.push(`公开线索（高关注）：${f.title}`);
    else if (f.severity === 'medium') concerns.push(`公开线索（值得留意）：${f.title}`);
    else concerns.push(`公开线索（低关注）：${f.title}`);
  }
  for (const cat of categories) {
    const chk = state.second?.checks?.[cat.id];
    if (chk?.result === 'record' && chk.note?.trim()) concerns.push(`官网核验记录（${cat.label}）：${chk.note.trim()}`);
    else if (chk?.result === 'clear') strengths.push(`官网核验「${cat.label}」未见记录（自述）。`);
  }
  if (missingCats.length) {
    for (const cat of missingCats) pending.push(`复查「${cat.label}」待核对。`);
  } else if (categories.length && categories.every((c) => c.status === 'found')) {
    strengths.push('复查五类背景均有可确认线索。');
  } else if (categories.length) {
    strengths.push('复查未查到线索的类别，已按你的官网核验结果记录。');
  }
  if (first.risk === 'watch' || first.risk === 'warning') pending.push('公开检索出现被执行线索（非失信）；建议核实执行金额、案由与履行情况。');
  const job = second?.jobAnalysis;
  if (job?.provided) {
    const jf = job.findings || [];
    if (!jf.length) strengths.push('招聘文案里没有命中明显的高风险话术。');
    for (const f of jf) {
      if (f.severity === 'high') concerns.push(`招聘文案（高关注）：${f.title}${f.quote ? `——“${String(f.quote).slice(0, 70)}”` : ''}`);
      else if (f.severity === 'medium') concerns.push(`招聘文案（值得留意）：${f.title}`);
    }
    for (const topic of job.missingTopics || []) pending.push(`招聘文案没写清：${topic.label || topic.id}`);
  }
  if (result.askedDoubt) concerns.push(`面谈后有 ${result.askedDoubt} 个问题仍“有疑问”，没有完全问清。`);
  if (result.contractDoubt) concerns.push(`Offer / 劳动合同有 ${result.contractDoubt} 项不一致或有疑问。`);
  if (result.askedOk) strengths.push(`面谈卡问题已问清 ${result.askedOk}/${result.totalQuestions} 项。`);
  if (result.contractOk) strengths.push(`Offer / 劳动合同已对上 ${result.contractOk}/${result.totalChecks} 项。`);
  if (result.notAsked) pending.push(`还有 ${result.notAsked} 个面谈问题没问到。`);
  if (result.contractOk < result.totalChecks) pending.push(`还有 ${result.totalChecks - result.contractOk} 项 Offer / 合同内容没写清或没核对。`);
  if (third.notes?.trim()) pending.push(`你的补充记录：${third.notes.trim().slice(0, 220)}`);
  // 黄色“潜在风险/待核对”只让结案停在“还有事项待确认”；真正的公开风险、
  // 文案高/中关注线索或面谈/合同对不上，才把结案结论压到“先别急着决定”。
// 硬顾虑：高关注线索、招聘文案高风险、面谈/合同疑问、官网核验到记录、初查未通过。
const score = computeScore();
const hasHardConcern = publicFindings.some((f) => f.severity === 'high')
|| (job?.provided && (job.findings || []).some((f) => f.severity === 'high'))
|| result.askedDoubt > 0
|| result.contractDoubt > 0
|| categories.some((cat) => state.second?.checks?.[cat.id]?.result === 'record')
|| first.decision === 'not_recommended';
const hasPending = pending.length > 0;
let verdict; let verdictNote;
if (hasHardConcern) {
verdict = '先别急着决定'; verdictNote = '有疑问或对不上的地方。先问清、写进书面，不急着签。';
} else if (score.completeness.pct < 40) {
verdict = '信息还不够，先补核验'; verdictNote = '关键字段大多未知或未经官网核验。别急着下结论，先把官方入口查一遍。';
} else if (concerns.length || hasPending) {
verdict = '还有事项待确认'; verdictNote = '未见硬风险，但还有没核对的项。补齐再决定。';
} else if (score.newCompany) {
verdict = '新公司：可了解，但别急信“没记录”'; verdictNote = '成立不足 1 年，可查历史太短。查不到不等于安全，多当面核实、把条件写进书面。';
} else if (score.pct >= 55) {
verdict = `目前较稳（评分 ${score.total} · 指数 ${score.pct}%）`; verdictNote = '各项基本确认。留好书面记录，签字前再过一遍。';
} else {
verdict = '暂不建议优先考虑'; verdictNote = '已确认的信息里有较多减分项。除非能核实翻案，否则把时间留给更稳的机会。';
}
  if (!strengths.length) strengths.push('暂无特别强的确定结论，结合实际沟通判断。');
  if (!concerns.length) concerns.push('未见明确硬风险，但不等于没问题。');
  if (!pending.length) pending.push('暂无待核对项；以官方登记与最终合同为准。');
  return { third, result, secondEval, first, strengths, concerns, pending, verdict, verdictNote, categories, publicFindings };
}

function renderClosing() {
  const v = buildClosingView();
  const company = state.lookup?.query || '';
  const score = computeScore();
  const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  $('#closing-content').innerHTML = `
    <div class="stage-topline">
      <div class="third-top-actions"><button class="back-link" type="button" data-back-third>${icon('back')} 返回复核记录</button><button class="back-link" type="button" data-back-second>${icon('back')} 返回复查结果</button></div>
      <span class="stage-coord">4 · CASE CLOSING · SUMMARY & SCORE</span>
    </div>
    <section class="closing-hero"><div class="subject-eyebrow"><i></i> 4 · 结案总结 · 不改写任何一关结论</div><h2>${esc(company)} · 全案信息汇总</h2><p>优点、缺点、待核对，加评分与推荐指数，一页看完。</p></section>
    <section class="closing-score">
      <div class="closing-score-num"><strong>${score.total}</strong><small>/ 100</small><span class="closing-band">${esc(score.band)}</span></div>
      <div class="closing-score-body">
        <div class="closing-pct">推荐指数 <b>${score.pct}%</b><small>${score.flags.secondDone && score.flags.thirdDone ? '' : score.flags.secondDone ? '（复核未完成，临时值）' : '（复查未完成，临时值）'}</small></div>
        ${score.parts.map((p) => `<div class="score-bar"><span class="score-bar-label">${esc(p.label)}${p.done ? '' : ' · 未完成'}</span><div class="score-bar-track"><i style="width:${Math.round((p.got / p.max) * 100)}%"></i></div><span class="score-bar-num">${p.got}/${p.max}</span></div>`).join('')}
        <small class="score-note">${esc(score.parts.map((p) => p.hint).join('；'))}。评分为启发式参考，不是官方结论。</small>
      </div>
    </section>
    <section class="closing-confidence">
      <div>
        <span class="closing-kicker">信息完整度 · 置信度</span>
        <h4>${score.completeness.pct}% <small>${score.completeness.n}/${score.completeness.total} 项已知 · 置信度 ${score.completeness.tier}</small></h4>
        <p><b>完整度高 ≠ 公司安全</b>：平台资料可能滞后、被美化甚至填错；只有“官网核验”才算硬证据。13 项里实缴资本、关联企业异常目前未采集；五类经营/司法背景来自公开检索（查到或没查到可确认线索都算“已知”），你亲自官网核验过的会另算硬证据、再加分。</p>
        <p><b>同样一条纠纷，大公司和小公司扣得不一样</b>：${score.profile.ageYears !== null ? `成立约 ${score.profile.ageYears.toFixed(1)} 年` : '成立年限未知'}${score.profile.scale !== null ? `、参保 ${score.profile.scale} 人` : '、规模未知'} → 规模系数 <b>×${score.riskFactor}</b>。单条线索基础扣分 高 −8 / 中 −3 / 低 −1，统一乘以该系数：成立越久、参保越多，历史纠纷越可能是经营的正常副产品，按比例少扣；新公司、小公司同样的记录按更高比例扣。${score.profile.ageYears !== null && score.profile.ageYears < 1 ? '成立不足 1 年，额外 −2 且推荐指数最高 69%（可以了解）。' : ''}</p>
      </div>
    </section>
    <section class="closing-verdict"><div><span class="closing-kicker">侦探的结案建议</span><h3>${esc(v.verdict)}</h3><p>${esc(v.verdictNote)}</p></div><div class="closing-seal">结案<br>备忘</div></section>
    <div class="closing-grid">
      <section class="closing-card good"><h3>${icon('check')} 可以肯定的地方</h3>${list(v.strengths)}</section>
      <section class="closing-card bad"><h3>${icon('alert')} 需要留意的缺点 / 潜在风险</h3>${list(v.concerns)}</section>
      <section class="closing-card pending"><h3>${icon('info')} 还需要注意 / 待核对</h3>${list(v.pending)}</section>
    </div>
    <section class="closing-next"><div class="panel-head"><div><div class="panel-kicker">BEFORE YOU SIGN</div><h3>签字前记住这几件事</h3></div></div><ol>
      <li>先交钱 / 押金 / 贷款 / 押证件 / 借账户的要求，一律停下；正规入职不需要先付款。</li>
      <li>固定工资、发薪日、社保起缴、试用期、地点，必须写进劳动合同；口头承诺不算。</li>
      <li>公司主体、合同甲方、发薪方、社保方要能对上；对不上就书面确认。</li>
      <li>总结来自公开资料与你的记录，非官方原文、非法律意见；以官网核验和最终合同为准。</li>
    </ol></section>
    <div class="closing-actions">
      <button class="primary-btn" type="button" data-back-third>${icon('back')} 返回复核修改</button>
      <button class="ghost-btn" type="button" data-save-closing>${icon('check')} 保存记录</button>
      <button class="ghost-btn" type="button" data-download-record>${icon('download')} 下载完整记录</button>
      <button class="ghost-btn" type="button" data-go-home>${icon('home')} 返回工作台</button>
    </div>
    <section class="thanks-card"><div class="panel-kicker">THANKS · 致谢</div><p>谢谢主人 <b>合欢歡</b> 的信任与陪伴，谢谢 <b>Gemini</b> 的方案、<b>GLM</b> 的优化、<b>DeepSeek Harness</b> 的搭建平台——也谢谢每一位认真核验、留下建议的你。侦探所会继续说真话。</p></div>
    <div class="credits closing-credits" aria-label="参与创作">
      <span class="credits-title">参与创作</span>
      <span class="credit"><img src="assets/avatars/master.jpg" alt="合欢歡头像"><b>合欢歡</b><small>主人</small></span>
      <span class="credit"><img src="assets/avatars/gemini.jpg" alt="Gemini头像"><b>Gemini</b><small>方案</small></span>
      <span class="credit"><img src="assets/avatars/glm.jpg" alt="GLM头像"><b>GLM</b><small>优化</small></span>
      <span class="credit"><img src="assets/avatars/dsh.jpg" alt="DeepSeek Harness头像"><b>DeepSeek Harness</b><small>搭建平台（MVP）</small></span>
    </div>
    <p class="stage-footnote">${icon('shield')}<span>结案不是终点；拿到新信息可回来修正。记录存本机，可下载备份。</span></p>`;
  $('#closing-content').querySelectorAll('[data-back-third]').forEach((btn) => btn.addEventListener('click', () => { renderThird(); showView('third'); }));
  $('#closing-content').querySelectorAll('[data-back-second]').forEach((btn) => btn.addEventListener('click', () => { renderSecond(); showView('second'); }));
  $('#closing-content').querySelectorAll('[data-save-closing]').forEach((btn) => btn.addEventListener('click', () => { saveArchiveSnapshot(); toast('已保存结案前的完整记录。'); }));
  $('#closing-content').querySelectorAll('[data-download-record]').forEach((btn) => btn.addEventListener('click', () => downloadCurrentRecord()));
  $('#closing-content').querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => { saveArchiveSnapshot(); goHome(); }));
  saveArchiveSnapshot();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function buildExportPayload() {
  if (!state.lookup?.query) return null;
  saveArchiveSnapshot();
  const archive = state.archives.find((a) => a.companyName === state.lookup.query);
  if (!archive) return null;
  return { app: '合欢歡の侦探所', schema: 'hehuan-archive-v1', exportedAt: new Date().toISOString(), archive };
}

function downloadCurrentRecord() {
  const payload = buildExportPayload();
  if (!payload) { toast('当前没有可导出的调查记录。'); return; }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = String(state.lookup.query).replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
  a.href = url;
  a.download = `合欢歡侦探所-${safeName}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('完整记录已下载；下次在首页点「导入记录」即可恢复进度。');
}

async function importRecordFile(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const record = data.archive || data;
    if (!record || !record.companyName || !record.lookup || !record.firstResult) throw new Error('这不是本应用导出的调查记录。');
    const { list } = upsertArchive(state.archives, record, { limit: ARCHIVE_LIMIT });
    state.archives = list;
    saveArchivesStore();
    renderNavCounts();
    const saved = state.archives.find((a) => a.companyName === record.companyName);
    if (!saved) throw new Error('导入失败');
    openArchive(saved.id);
    toast(`已导入「${saved.companyName}」的记录，恢复到上次进度。`);
  } catch (error) {
    const err = $('#search-error');
    if (err) { err.textContent = `导入记录失败：${error.message || '文件格式不对'}`; err.hidden = false; }
    toast(`导入记录失败：${error.message || '文件格式不对'}`);
  }
}

/* ===================== 调查档案 / 核验记录 / 短名单对比 ===================== */

const VERIFY_RESULT_META = {
  clear: { label: '官网未见记录', tone: 'good' },
  record: { label: '官网查到记录', tone: 'bad' },
  unknown: { label: '暂未查清', tone: 'warn' },
  'user-supplied': { label: '你补充', tone: 'neutral' },
  executed: { label: '仅被执行人记录', tone: 'bad' },
  dishonest: { label: '有失信 / 限高', tone: 'bad' },
};

function fmtLibraryTime(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
}

function saveArchivesStore() {
  saveList(browserStore, ARCHIVE_KEY, state.archives);
}

function saveVerificationsStore() {
  saveList(browserStore, VERIFICATION_KEY, state.verifications);
}

function renderNavCounts() {
  const validIds = state.compareIds.filter((id) => state.archives.some((a) => a.id === id));
  if (validIds.length !== state.compareIds.length) {
    state.compareIds = validIds;
    saveCompareIds(browserStore, state.compareIds);
  }
  const archiveCount = $('#nav-archive-count');
  const verifyCount = $('#nav-verify-count');
  const compareCount = $('#nav-compare-count');
  if (archiveCount) archiveCount.textContent = `${state.archives.length}/${ARCHIVE_LIMIT}`;
  if (verifyCount) verifyCount.textContent = `${state.verifications.length}/${VERIFICATION_LIMIT}`;
  if (compareCount) compareCount.textContent = `${state.compareIds.length}/${COMPARE_LIMIT}`;
}

function saveArchiveSnapshot() {
  if (!state.lookup?.query || !state.result || state.result.decision === 'pending') return null;
  const record = {
    companyName: state.lookup.query,
    query: state.query || state.lookup.query,
    selected: state.selected || state.lookup.query,
    lookup: JSON.parse(JSON.stringify(state.lookup)),
    answers: JSON.parse(JSON.stringify(state.answers || {})),
    firstResult: JSON.parse(JSON.stringify(state.result)),
    autoRejected: !!state.autoRejected,
    second: state.second?.background ? {
      jobText: state.second.jobText || '',
      background: JSON.parse(JSON.stringify(state.second.background)),
      jobAnalysis: JSON.parse(JSON.stringify(state.second.jobAnalysis || {})),
      checks: JSON.parse(JSON.stringify(state.second.checks || {})),
    } : null,
    third: state.third ? JSON.parse(JSON.stringify(state.third)) : null,
  };
  const { list, removed } = upsertArchive(state.archives, record, { limit: ARCHIVE_LIMIT });
  state.archives = list;
  saveArchivesStore();
  renderNavCounts();
  if (removed.length) toast(`调查档案最多保留 ${ARCHIVE_LIMIT} 份，最早的一份已自动移除。`);
  return removed;
}

function recordVerification({ key, area, label, result, note = '' }) {
  if (!state.lookup?.query || !key) return;
  const { list, removed } = upsertVerification(state.verifications, {
    companyName: state.lookup.query,
    item: { key, area, label, result, note, at: new Date().toISOString() },
  }, { limit: VERIFICATION_LIMIT });
  state.verifications = list;
  saveVerificationsStore();
  renderNavCounts();
  if (removed.length) toast(`核验记录最多保留 ${VERIFICATION_LIMIT} 家，最早的一家已自动移除。`);
}

function archiveView(a) {
  const facts = a.lookup?.facts || [];
  const fmap = Object.fromEntries(facts.map((f) => [f.key, f]));
  let confirmed = 0;
  for (const { key } of FIRST_GATE_REQUIRED) {
    if (key === 'status') {
      if ((fmap.status?.found && !fmap.status?.conflict) || ['normal', 'abnormal'].includes(a.answers?.supplementStatus)) confirmed += 1;
    } else if (key === 'insuredCount') {
      // 缺参保人数但有员工人数时，按“待核实”的替代参考也算覆盖到这一项。
      if ((fmap.insuredCount?.found && !fmap.insuredCount?.conflict) || fmap.employeeCount?.found) confirmed += 1;
    } else if (fmap[key]?.found && !fmap[key]?.conflict) confirmed += 1;
  }
  const first = a.firstResult || {};
  const firstLabel = first.decision === 'continue'
    ? (first.incomplete || first.potentialRisk ? '初查通过 · 潜在风险' : '初查通过')
    : first.blocking === 'missing' ? '初查未通过 · 资料不足' : '初查未通过';
  const firstTone = first.decision === 'continue' ? (first.incomplete ? 'warn' : 'good') : first.blocking === 'missing' ? 'warn' : 'bad';

  let secondLabel = '仅完成初查';
  let secondTone = 'neutral';
  let publicCount = 0;
  let jobLabel = '未进入复查';
  let cardLabel = '—';
  let verifiedCount = 0;
  if (a.second?.background) {
    const ev = evaluateSecondGate({
      background: a.second.background,
      jobAnalysis: a.second.jobAnalysis || {},
      checks: a.second.checks || {},
      firstResult: a.firstResult,
    });
    if (ev.decision === 'not_recommended') {
      const onlyMissing = ev.firstGateBlocked && !ev.counts?.high && a.firstResult?.blocking !== 'red';
      secondLabel = onlyMissing ? '复查仅作补充了解' : '先缓一缓';
      secondTone = 'bad';
    } else if (ev.decision === 'insufficient') {
      secondLabel = '资料不足，暂不能判断';
      secondTone = 'warn';
    } else if (ev.decision === 'caution') {
      secondLabel = '谨慎了解';
      secondTone = 'warn';
    } else {
      secondLabel = '可以去了解';
      secondTone = 'good';
    }
    publicCount = (a.second.background.categories || []).reduce((n, c) => n + (c.findings?.length || 0), 0);
    const job = a.second.jobAnalysis || {};
    jobLabel = job.provided ? `${(job.findings || []).length} 处提示` : '未提供文案';
    const checks = a.second.checks || {};
    verifiedCount = Object.values(checks).filter((c) => ['clear', 'record'].includes(c?.result)).length;
    cardLabel = `${buildInterviewCard({
      background: a.second.background,
      jobAnalysis: job,
      firstFacts: facts,
      firstAnswers: a.answers || {},
      checks,
    }).length} 个问题`;
  }
  return {
    firstLabel, firstTone, secondLabel, secondTone,
    keyFacts: `${confirmed}/6`, publicLabel: a.second?.background ? `公开线索 ${publicCount} 条` : '—',
    jobLabel, cardLabel,
    officialLabel: verifiedCount ? `已核验 ${verifiedCount} 项` : '未做官网核验',
    updatedLabel: fmtLibraryTime(a.updatedAt),
  };
}

function libraryTopline(coord) {
  return `<div class="stage-topline"><button class="back-link" type="button" data-preserve-home>${icon('back')} 返回工作台</button><span class="stage-coord">${esc(coord)}</span></div>`;
}

function libraryHero(kicker, title, desc, count, unit, note) {
  return `<section class="library-hero">
    <div class="library-hero-copy"><div class="subject-eyebrow"><i></i> ${esc(kicker)}</div><h2>${esc(title)}</h2><p>${esc(desc)}</p></div>
    <div class="library-counter"><strong>${count}</strong><span>/ ${unit}</span><small>${esc(note)}</small></div>
  </section>`;
}

function emptyLibrary(title, desc, action = '去查第一家公司') {
return `<div class="empty-library"><img class="empty-sticker" src="assets/stickers/cat.svg" alt="" aria-hidden="true"><div class="empty-stamp">EMPTY</div><h3>${esc(title)}</h3><p>${esc(desc)}</p><button class="primary-btn" type="button" data-preserve-home>${icon('search')}<span>${esc(action)}</span>${icon('arrow')}</button></div>`;
}

function toggleCompare(id) {
  const result = toggleCompareId(state.compareIds, id, COMPARE_LIMIT);
  if (result.full) {
    toast(`短名单最多同时对比 ${COMPARE_LIMIT} 家，先取消一家再加入。`);
    return false;
  }
  state.compareIds = result.ids;
  saveCompareIds(browserStore, state.compareIds);
  renderNavCounts();
  return true;
}

function renderArchives() {
  const host = $('#archives-content');
  const list = state.archives;
  renderNavCounts();
  const selected = state.compareIds.filter((id) => list.some((a) => a.id === id));
  let body;
  if (!list.length) {
    body = emptyLibrary('档案里还没有公司', '完成初查后，这里会自动保存一份调查档案；之后随时可以回来继续复查或重新查看。');
  } else {
    body = `
      <div class="library-toolbar">
        <div><strong>短名单对比</strong><span>勾选 2–3 家，按同一把尺子并排看，不做总排名。已选 ${selected.length} / ${COMPARE_LIMIT} 家。</span></div>
        <div class="library-toolbar-actions">
          <button class="primary-btn compact" type="button" data-open-compare>去对比 ${icon('arrow')}</button>
          <button class="ghost-btn compact" type="button" data-clear-archives>清空档案</button>
        </div>
      </div>
      <div class="archive-grid">
        ${list.map((a) => {
          const v = archiveView(a);
          const checked = selected.includes(a.id);
          return `<article class="archive-card ${checked ? 'is-selected' : ''}">
            <div class="archive-card-head">
              <label class="compare-check"><input type="checkbox" data-compare-id="${esc(a.id)}" ${checked ? 'checked' : ''}><span>加入对比</span></label>
              <span class="archive-updated">最近更新 ${esc(v.updatedLabel)}</span>
            </div>
            <h3>${esc(a.companyName)}</h3>
            <div class="archive-badges"><span class="archive-badge ${v.firstTone}">${esc(v.firstLabel)}</span><span class="archive-badge ${v.secondTone}">${esc(v.secondLabel)}</span></div>
            <div class="archive-stats">
              <span><small>关键资料</small><b>${esc(v.keyFacts)}</b></span>
              <span><small>公开背景</small><b>${esc(v.publicLabel)}</b></span>
              <span><small>官网核验</small><b>${esc(v.officialLabel)}</b></span>
              <span><small>面谈卡</small><b>${esc(v.cardLabel)}</b></span>
            </div>
            <div class="archive-card-foot">
              <button class="primary-btn compact" type="button" data-open-archive="${esc(a.id)}"><span>打开档案</span>${icon('arrow')}</button>
              <button class="ghost-btn compact" type="button" data-delete-archive="${esc(a.id)}">删除</button>
            </div>
          </article>`;
        }).join('')}
      </div>
      <p class="library-footnote">${icon('shield')} 调查档案保存在这台设备的浏览器里，不上传；最多保留 ${ARCHIVE_LIMIT} 份。新增或更新时，超过上限会移除最久未更新的一份。</p>`;
  }
  host.innerHTML = `${libraryTopline('DETECTIVE ARCHIVE · LOCAL ONLY')}
    ${libraryHero('侦探档案', '调查档案', '每家公司的初查结论、自动资料、复查背景和面谈卡都留在这里。以后想回看，不必重新查一遍。', list.length, `${ARCHIVE_LIMIT} 份`, '本机保存 · 最多 10 份')}
    ${body}`;
  bindArchiveEvents();
}

function bindArchiveEvents() {
  const root = $('#archives-content');
  root.querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  root.querySelectorAll('[data-compare-id]').forEach((input) => input.addEventListener('change', () => {
    toggleCompare(input.dataset.compareId);
    renderArchives();
  }));
  root.querySelectorAll('[data-open-archive]').forEach((btn) => btn.addEventListener('click', () => openArchive(btn.dataset.openArchive)));
  root.querySelectorAll('[data-delete-archive]').forEach((btn) => btn.addEventListener('click', () => {
    const a = state.archives.find((x) => x.id === btn.dataset.deleteArchive);
    if (!a || !window.confirm(`删除「${a.companyName}」的调查档案？删除后无法恢复。`)) return;
    state.archives = deleteArchive(state.archives, a.id);
    state.compareIds = state.compareIds.filter((id) => id !== a.id);
    saveArchivesStore(); saveCompareIds(browserStore, state.compareIds);
    renderNavCounts(); renderArchives(); toast('已删除这份调查档案。');
  }));
  const openCompare = root.querySelector('[data-open-compare]');
  if (openCompare) openCompare.addEventListener('click', () => {
    if (state.compareIds.length < 2) { toast('先勾选至少 2 家公司，再开始对比。'); return; }
    showCompare();
  });
  const clear = root.querySelector('[data-clear-archives]');
  if (clear) clear.addEventListener('click', () => {
    if (!state.archives.length || !window.confirm(`清空全部 ${state.archives.length} 份调查档案？清空后无法恢复。`)) return;
    state.archives = [];
    state.compareIds = [];
    saveArchivesStore(); saveCompareIds(browserStore, state.compareIds);
    renderNavCounts(); renderArchives(); toast('调查档案已清空。');
  });
}

function openArchive(id) {
  const a = state.archives.find((x) => x.id === id);
  if (!a) return;
  state.requestSeq += 1;
  stopLoadingAnimation();
  state.loadingOrigin = 'first';
  state.query = a.query || a.companyName;
  state.selected = a.selected || a.companyName;
  state.candidates = [{ name: a.companyName, score: 100, synthetic: false, evidence: [{ title: '来自调查档案', snippet: '这份公司资料来自你之前保存的调查档案。', source: '调查档案', url: '' }] }];
  state.lookup = JSON.parse(JSON.stringify(a.lookup));
  state.answers = JSON.parse(JSON.stringify(a.answers || {}));
  state.result = JSON.parse(JSON.stringify(a.firstResult));
  state.autoRejected = !!a.autoRejected;
  state.third = a.third ? JSON.parse(JSON.stringify(a.third)) : null;
  if (a.second?.background) {
    state.second = {
      phase: 'result', jobText: a.second.jobText || '', jobDraft: '',
      background: JSON.parse(JSON.stringify(a.second.background)),
      jobAnalysis: JSON.parse(JSON.stringify(a.second.jobAnalysis || {})),
      checks: JSON.parse(JSON.stringify(a.second.checks || {})),
      editingCheck: null, editingJob: false, error: '', card: [],
    };
    if (state.third) { renderThird(); showView('third'); }
    else { renderSecond(); showView('second'); }
  } else {
    state.second = null;
    renderResult(state.result);
    showView('stage');
  }
}

function renderVerifications() {
  const host = $('#verifications-content');
  const list = state.verifications;
  renderNavCounts();
  let body;
  if (!list.length) {
    body = emptyLibrary('还没有核验记录', '你在资料卡里手动补充、或在复查标记的官网查询结果，会按公司汇总保存在这里。');
  } else {
    body = `<div class="verification-toolbar"><p>这里只记录你亲手补充或官网查到的结果，不是平台自动核验。按公司汇总为一条，每家公司内保留最近一次各项目的标记。</p><button class="ghost-btn compact" type="button" data-clear-verifications>清空核验记录</button></div>
      <div class="verification-list">
        ${list.map((rec) => {
          const items = Object.values(rec.items || {}).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
          const archive = state.archives.find((a) => a.id === rec.id);
          return `<article class="verification-card">
            <div class="verification-head"><div><h3>${esc(rec.companyName)}</h3><small>最近更新 ${esc(fmtLibraryTime(rec.updatedAt))}</small></div><button class="ghost-btn compact" type="button" data-delete-verification="${esc(rec.id)}">删除</button></div>
            <ul class="verification-items">
              ${items.map((item) => {
                const meta = VERIFY_RESULT_META[item.result] || { label: item.result || '已记录', tone: 'neutral' };
                return `<li><div class="verification-item-head"><span class="verification-area">${item.area === 'background' ? '官网核验' : '初查资料'}</span><strong>${esc(item.label || '核验项')}</strong><span class="archive-badge ${meta.tone}">${esc(meta.label)}</span><time>${esc(fmtLibraryTime(item.at))}</time></div>${item.note ? `<p>${esc(item.note)}</p>` : ''}</li>`;
              }).join('')}
            </ul>
            ${archive ? `<button class="ghost-btn compact" type="button" data-open-archive="${esc(archive.id)}">打开这家公司的档案 ${icon('arrow')}</button>` : ''}
          </article>`;
        }).join('')}
      </div>
      <p class="library-footnote">${icon('shield')} 核验记录只存在这台设备；最多保留 ${VERIFICATION_LIMIT} 家，新的排前，超过会移除最早的一家。</p>`;
  }
  host.innerHTML = `${libraryTopline('MY VERIFICATION LOG · LOCAL ONLY')}
    ${libraryHero('亲手核验', '我的核验记录', '官网查过什么、补充过什么，留一条自己的记录。它们会明确标成“你补充”，不和自动检索混在一起。', list.length, `${VERIFICATION_LIMIT} 家`, '按公司汇总 · 最多 10 家')}
    ${body}`;
  bindVerificationEvents();
}

function bindVerificationEvents() {
  const root = $('#verifications-content');
  root.querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  root.querySelectorAll('[data-open-archive]').forEach((btn) => btn.addEventListener('click', () => openArchive(btn.dataset.openArchive)));
  root.querySelectorAll('[data-delete-verification]').forEach((btn) => btn.addEventListener('click', () => {
    const rec = state.verifications.find((x) => x.id === btn.dataset.deleteVerification);
    if (!rec || !window.confirm(`删除「${rec.companyName}」的核验记录？删除后无法恢复。`)) return;
    state.verifications = deleteVerification(state.verifications, rec.id);
    saveVerificationsStore(); renderNavCounts(); renderVerifications(); toast('已删除这家公司的核验记录。');
  }));
  const clear = root.querySelector('[data-clear-verifications]');
  if (clear) clear.addEventListener('click', () => {
    if (!state.verifications.length || !window.confirm(`清空全部 ${state.verifications.length} 家公司的核验记录？清空后无法恢复。`)) return;
    state.verifications = [];
    saveVerificationsStore(); renderNavCounts(); renderVerifications(); toast('核验记录已清空。');
  });
}

function renderCompare() {
  const host = $('#compare-content');
  const list = state.archives;
  renderNavCounts();
  const selected = state.compareIds.filter((id) => list.some((a) => a.id === id));
  const selectedArchives = selected.map((id) => list.find((a) => a.id === id)).filter(Boolean);
  let body;
  if (!list.length) {
    body = emptyLibrary('还没有可对比的档案', '先调查一家公司并保存初查结果，再把它加入短名单；至少两家才能并排比较。');
  } else {
    const picker = `<div class="compare-picker">
      ${list.map((a) => `<label class="compare-option ${selected.includes(a.id) ? 'selected' : ''}"><input type="checkbox" data-compare-id="${esc(a.id)}" ${selected.includes(a.id) ? 'checked' : ''}><span>${esc(a.companyName)}</span><small>${esc(fmtLibraryTime(a.updatedAt))}</small></label>`).join('')}
    </div>`;
    if (selectedArchives.length < 2) {
      body = `<div class="library-toolbar"><div><strong>选择短名单</strong><span>勾选 2–3 家档案，下面会出现同维度对照表。已选 ${selectedArchives.length} / ${COMPARE_LIMIT} 家。</span></div></div>${picker}<div class="compare-waiting">${icon('info')} 再勾选至少 ${2 - selectedArchives.length} 家，就可以并排看差异。</div>`;
    } else {
      const views = selectedArchives.map((a) => archiveView(a));
      const rows = [
        ['初查结论', (v) => `<span class="archive-badge ${v.firstTone}">${esc(v.firstLabel)}</span>`],
        ['复查建议', (v) => `<span class="archive-badge ${v.secondTone}">${esc(v.secondLabel)}</span>`],
        ['关键资料', (v) => `${esc(v.keyFacts)} 项已确认`],
        ['公开背景', (v) => esc(v.publicLabel)],
        ['官网核验', (v) => esc(v.officialLabel)],
        ['招聘文案', (v) => esc(v.jobLabel)],
        ['面谈卡', (v) => esc(v.cardLabel)],
        ['最近更新', (v) => esc(v.updatedLabel)],
      ];
      body = `<div class="library-toolbar"><div><strong>短名单对照</strong><span>已选 ${selectedArchives.length} / ${COMPARE_LIMIT} 家。只并排看同维度信息，不排名、不计算总分；查不到的项目仍然保留为问号。</span></div></div>
        ${picker}
        <div class="compare-table-wrap"><table class="compare-table">
          <thead><tr><th>对比维度</th>${selectedArchives.map((a) => `<th><span class="compare-company">${esc(a.companyName)}</span><button class="ghost-btn compact" type="button" data-open-archive="${esc(a.id)}">打开档案 ${icon('arrow')}</button></th>`).join('')}</tr></thead>
          <tbody>${rows.map(([label, render]) => `<tr><th>${esc(label)}</th>${views.map((v) => `<td>${render(v)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <p class="library-footnote">${icon('shield')} 对比表只是把已有档案放在一起看，帮你看清差异；它不替你做取舍，也不构成排名。</p>`;
    }
  }
  host.innerHTML = `${libraryTopline('SHORTLIST COMPARE · NO SCORE')}
    ${libraryHero('短名单', '把几家放在一起看', '勾选 2–3 家已保存的档案，按初查、复查、官网核验和面谈卡并排比较。', selectedArchives.length, `${COMPARE_LIMIT} 家`, '同维度对照 · 不排名')}
    ${body}`;
  bindCompareEvents();
}

function bindCompareEvents() {
  const root = $('#compare-content');
  root.querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  root.querySelectorAll('[data-compare-id]').forEach((input) => input.addEventListener('change', () => {
    toggleCompare(input.dataset.compareId);
    renderCompare();
  }));
  root.querySelectorAll('[data-open-archive]').forEach((btn) => btn.addEventListener('click', () => openArchive(btn.dataset.openArchive)));
}

function showArchives() { renderArchives(); showView('archives'); }
function showVerifications() { renderVerifications(); showView('verifications'); }
function showCompare() { renderCompare(); showView('compare'); }

/* ===================== 全局设置 · AI 联网调查 ===================== */

async function showSettings() {
  await renderSettings();
  showView('settings');
}

async function renderSettings(message = '') {
  const host = $('#settings-content');
  host.innerHTML = `${libraryTopline('GLOBAL SETTINGS · AI RESEARCH')}<div class="settings-loading">正在读取本机设置…</div>`;
  let cfg = null;
  let loadError = '';
  try {
    const res = await fetch('/api/settings/ai');
    if (!res.ok) throw new Error('设置读取失败');
    cfg = await res.json();
  } catch (error) {
    loadError = error.message || '设置读取失败';
    cfg = { enabled: false, baseUrl: '', model: '', hasKey: false, keyHint: '', configured: false };
  }
  host.innerHTML = `${libraryTopline('GLOBAL SETTINGS · AI RESEARCH')}
    <section class="library-hero settings-hero">
      <div class="library-hero-copy"><div class="subject-eyebrow"><i></i> 全局设置</div><h2>AI 联网调查</h2><p>可以让 AI 模型在你自己的 API 上联网识别公司主体、自动填写初查资料，并在免费搜索失败时兜底复查背景。设置全局生效，密钥只保存在本机服务端。</p></div>
      <div class="library-counter"><strong>AI</strong><span>自动识别 + 填写</span><small>免费搜索仍是主通道</small></div>
    </section>
    ${loadError ? `<div class="form-error" style="margin-top:12px">${esc(loadError)}</div>` : ''}
    <section class="panel settings-panel">
      <div class="panel-head"><div><div class="panel-kicker">OPENAI-COMPATIBLE CHAT COMPLETIONS</div><h3>模型 API 配置</h3><p class="panel-sub">支持 OpenAI 兼容的 <code>/chat/completions</code> 接口。要让 AI “查”到最新资料，所选模型/接口必须自带联网或网页搜索能力；普通离线模型可能编造旧资料。AI 识别的内容会明确标成“AI 联网检索（未官方核验）”。</p></div><span class="mini-badge ${cfg.configured ? 'gold' : ''}">${cfg.configured ? '已启用' : '未启用'}</span></div>
      <form id="ai-settings-form" class="ai-form" autocomplete="off">
        <label class="ai-toggle"><input type="checkbox" id="ai-enabled" ${cfg.enabled ? 'checked' : ''}><span><strong>启用 AI 联网调查</strong><small>关闭后，所有调查只走免费搜索和公开资料；AI 设置会保留。</small></span></label>
        <div class="ai-field"><label for="ai-base">API Base URL</label><input type="url" id="ai-base" value="${esc(cfg.baseUrl || '')}" placeholder="例如 https://api.perplexity.ai 或 https://api.openai.com/v1"><small>填到 <code>/v1</code> 或域名即可；程序会自动补 <code>/chat/completions</code>。若你填的是完整 completions 地址也可以。</small></div>
        <div class="ai-field"><label for="ai-model">模型名</label><input type="text" id="ai-model" value="${esc(cfg.model || '')}" placeholder="例如 sonar / gpt-4o-mini / 你账号可用的联网模型"><small>必须选支持联网搜索的模型；并非所有模型 API 都带联网。</small></div>
        <div class="ai-field"><label for="ai-key">API Key</label><input type="password" id="ai-key" value="" placeholder="${cfg.hasKey ? `已保存：${esc(cfg.keyHint)}（留空表示保持不变）` : '输入模型 API Key'}"><small>只保存在本机服务端 <code>.data/ai-settings.json</code>，不会写进前端或档案。也可以用环境变量 AI_API_KEY / AI_BASE_URL / AI_MODEL。</small></div>
        <div class="ai-field"><label for="ai-owner-code">主人指令（保存 / 测试 / 清除时需要）</label><input type="password" id="ai-owner-code" maxlength="24" autocomplete="off" placeholder="6 位数字，存于服务端 .data/owner-code.json"><small>公网部署后只有主人能修改 AI 设置；普通访问者只能看状态。</small></div>
        <div class="ai-actions"><button class="primary-btn" type="submit" id="save-ai-settings">${icon('check')}<span>保存设置</span></button><button class="ghost-btn" type="button" id="test-ai-settings">${icon('refresh')} 测试连接</button>${cfg.hasKey ? '<button class="ghost-btn" type="button" id="clear-ai-key">清除已保存 Key</button>' : ''}</div>
        <div id="ai-settings-status" class="ai-settings-status" role="status">${esc(message)}</div>
      </form>
    </section>
    <p class="library-footnote">${icon('shield')} 免费搜索（360 / 百度 / 头条）仍是主通道；AI 只在免费搜索失败、关键资料缺失或风险未确认时兜底。最终仍请到国家官网核验。</p>`;
  bindSettingsEvents();
}

/* ===================== 相关资源 · 文档 / 提建议 / 爱发电 ===================== */

function showDocs(tab = 'docs') { renderDocs(tab); showView('docs'); setCrumb(tab === 'docs' ? '文档 · 简介' : tab === 'resources' ? '相关资源 · 核验入口与指南' : tab === 'feedback' ? '提建议' : '爱发电 · 充电'); }

function fmtFeedbackTime(iso) {
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return ''; }
}

const DOCS_TABS = [
  { id: 'docs', label: '文档' },
  { id: 'resources', label: '相关资源' },
  { id: 'feedback', label: '提建议' },
  { id: 'sponsor', label: '爱发电 · 充电' },
];

async function renderDocs(tab = 'docs', message = '') {
  const host = $('#docs-content');
  const tabs = `<div class="docs-tabs">${DOCS_TABS.map((t) => `<button type="button" class="docs-tab ${t.id === tab ? 'active' : ''}" data-docs-tab="${t.id}">${t.label}</button>`).join('')}</div>`;
  let body = '';
  let items = [];
  if (tab === 'feedback') {
    try {
      const res = await fetch('/api/feedback/list', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: sessionStorage.getItem('ownerCode') || '' }) });
      if (res.ok) items = (await res.json()).items || [];
    } catch { /* 口令未验证时不显示 */ }
  }
  if (tab === 'docs') {
    body = `
      <div class="docs-body">
        <h4>为什么做这份工具</h4>
        <p>合欢歡在找工作时发现，公司真假真的很难分：名字听着像大厂的，可能只是一家关联公司；聊得再好，也可能存在欠薪、执行的记录。付费数据库很贵，免费的信息又散落在各个角落。于是有了这间侦探所——只要输入一个名字，就免费帮你翻一遍公开资料：查到什么、没查到什么都如实说，再陪你去官方入口核对。</p>
        <p>它不替你做决定，也不替你完成核验；它只是把散落的信息整理好，陪你把心里那点不确定，一件一件放稳。</p>
        <h4>蓝图思路：四个阶段</h4>
        <ol class="docs-list">
          <li><b>1 · 初查</b>：六项关键资料（信用代码、法人、注册资本、成立日期、经营状态、参保人数）+ 你确认两件事（主体是否一致、有没有先交钱）+ 风险信号，先把明显不合适的挡在门外。</li>
          <li><b>2 · 复查</b>：行政处罚、经营异常、劳动争议、被执行、员工口碑五类公开背景，加上招聘文案体检和官网核验入口，判断值不值得去了解。</li>
          <li><b>3 · 复核</b>：聊完回来，把面谈里问到的情况和 Offer、劳动合同逐项对照，别让口头承诺溜走。</li>
          <li><b>4 · 结案</b>：优点、缺点、待核对，加上评分与推荐指数，一页收尾。</li>
        </ol>
        <p class="docs-principle">侦探所的原则：免费搜索为主，AI 只在需要时兜底；官方核验永远优先；严格区分公司本体与子公司；不编造，查不到就说查不到。<br>评分不是“靠谱概率”：同样的纠纷，大公司按比例少扣、小公司多扣；新公司查不到记录也会提示风险；信息完整度单独计算，资料齐全 ≠ 公司安全。</p>
        <h4>一路走来的优化</h4>
        <ul class="docs-list">
          <li>黄色规则：来源不一致只标黄“潜在风险”，不再一刀切拦下。</li>
          <li>AI 兜底：DeepSeek Chat + Search API，免费通道全挂的时候也能查。</li>
          <li>本体/子公司边界：厦门万科的法人，不会再冒充万科本体。</li>
          <li>粉色系 UI、萌系紫猫加载动画，以及评分与推荐指数。</li>
        </ul>
      </div>`;
  } else if (tab === 'resources') {
    body = `
      <div class="docs-body">
        <h4>官方核验入口（侦探不能替你过的那一步）</h4>
        <ul class="docs-links">
          <li><a href="https://www.gsxt.gov.cn/index.html" target="_blank" rel="noopener">国家企业信用信息公示系统</a> — 信用代码、经营异常、行政处罚</li>
          <li><a href="https://zxgk.court.gov.cn/" target="_blank" rel="noopener">中国执行信息公开网</a> — 被执行人、失信、限制消费</li>
          <li><a href="https://wenshu.court.gov.cn/" target="_blank" rel="noopener">中国裁判文书网</a> — 劳动争议、判决文书</li>
          <li><a href="https://www.creditchina.gov.cn/" target="_blank" rel="noopener">信用中国</a> — 行政处罚与失信汇总</li>
        </ul>
        <h4>使用指南：四个阶段怎么走</h4>
        <ol class="docs-list">
          <li>首页输入公司名（全称最准，简称也行）→ 在候选里选你真正要接触的那一家。</li>
          <li>初查出结论后进入复查，有招聘文案就顺手粘贴，能得到更多提醒。</li>
          <li>复查通过（或你坚持想了解）就带上面谈卡去聊；聊完回到复核逐项打勾。</li>
          <li>最后打开 4 · 结案总结，看评分、优点缺点和待核对项，再决定签不签。</li>
        </ol>
        <h4>常见问题</h4>
        <ul class="docs-list">
          <li><b>查不到怎么办？</b>标红的项去官方入口查，查到后点“我来补充这项”填回来。</li>
          <li><b>为什么标黄？</b>只是不同来源说法不一致，不代表是假的；核对后会更准。</li>
          <li><b>记录存在哪里？</b>只在本机浏览器与服务端，不会上传；也可以下载 JSON 备份、下次导入。</li>
          <li><b>要收费吗？</b>不收费。爱发电的充电完全自愿，不影响任何功能。</li>
          <li><b>老牌公司纠纷多，会不会被扣得很惨？</b>不会一刀切，而是按比例：单条线索基础扣分（高 −8 / 中 −3 / 低 −1）统一乘“规模系数”——成立 10 年以上且参保 300 人以上约 ×0.35，刚成立几个人的小公司约 ×1.55。成立越久、参保越多，历史纠纷越可能是正常副产品，按比例少扣；小公司同样的记录扣得更重。成立不足 1 年还会 −2，且推荐指数最高 69%（可以了解）——历史太短，查不到记录不代表零风险。</li>
          <li><b>资料很完整，就代表公司靠谱吗？</b>不代表。资料完整只是“字段齐全”；平台摘要可能滞后、被美化甚至填错。所以报告把「信息完整度 / 置信度」和「评分」分开看，只有你亲自官网核验过才算硬证据。</li>
        </ul>
      </div>`;
  } else if (tab === 'feedback') {
    const feedbackList = items.length
      ? `<div class="feedback-head">已收到的建议（${items.length}）</div><ul class="feedback-list">${items.map((it) => feedbackItemHtml(it)).join('')}</ul>`
      : `<div class="owner-hint">输入口令后可以在这里看到所有建议；口令存于服务端 .data/owner-code.json。</div>`;
    body = `
      <form id="feedback-form" class="feedback-form" autocomplete="off">
        <textarea id="feedback-text" maxlength="500" placeholder="想说什么都可以，例如：希望支持按城市筛选、某家公司的判断不对、某句话看着别扭……"></textarea>
        <div class="feedback-row"><input type="text" id="feedback-contact" maxlength="60" placeholder="联系方式（选填，方便回复你）"><button class="primary-btn" type="submit"><span>提交建议</span>${icon('arrow')}</button></div>
        <div id="feedback-status" class="ai-settings-status" role="status">${esc(message)}</div>
      </form>
      <details class="owner-panel">
        <summary>主人查看建议（口令保护，其他访问者看不到）</summary>
        <div class="feedback-row owner-row"><input type="password" id="owner-code" placeholder="主人口令（6 位数字，存于 .data/owner-code.json）"><button class="ghost-btn" type="button" id="owner-view">查看建议</button></div>
        <div id="owner-feedback-area">${feedbackList}</div>
      </details>`;
  } else {
    body = `
      <div class="docs-body">
        <p>侦探所完全免费，也不打算放广告。如果它帮你避开过一家坑公司、或者只是让你看得更安心，可以扫下面的码请侦探喝杯奶茶——攒下的咖啡钱会变成下一轮迭代。</p>
        <p>充电完全自愿，不影响任何功能；金额也不设门槛，一两块钱同样是心意。</p>
      </div>
      <div class="charge-grid">
        <div class="charge-card"><img src="assets/sponsor/wechat.jpg" alt="微信支付收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">微信支付</span></div>
        <div class="charge-card"><img src="assets/sponsor/alipay.jpg" alt="支付宝收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">支付宝</span></div>
      </div>
      <p class="charge-note">扫码请备注“侦探所充电”，谢谢每一杯奶茶。</p>`;
  }
  host.innerHTML = `
    ${libraryTopline('RELATED RESOURCES · DOCS · SPONSOR')}
    ${tabs}
    <section class="panel docs-panel"><div class="panel-head"><div><div class="panel-kicker">${DOCS_TABS.find((t) => t.id === tab)?.label.toUpperCase() || 'DOCS'}</div><h3>${tab === 'docs' ? '简介 · 为什么做，怎么做成的' : tab === 'resources' ? '相关资源 · 官方入口与使用指南' : tab === 'feedback' ? '提建议 · 每一条都会被认真看' : '爱发电 · 给侦探充个电'}</h3>${tab === 'docs' ? '<p class="panel-sub">关于侦探所本身：为什么做、蓝图怎么长出来、优化到哪一步。</p>' : ''}${tab === 'feedback' ? '<p class="panel-sub">功能想法、文案别扭、判断不准，都可以写。建议保存在本机服务端，只有主人凭口令能看。</p>' : ''}</div></div>${body}</section>
    <p class="stage-footnote">${icon('shield')}<span>文档与建议保存在本机服务端；建议列表需口令查看，其他访问者不可见。</span></p>`;
  bindDocsEvents(tab);
}

function feedbackItemHtml(it) {
  const code = sessionStorage.getItem('ownerCode') || '';
  return `<li class="feedback-item"><div class="feedback-meta"><time>${esc(fmtFeedbackTime(it.at))}</time>${it.contact ? `<span class="feedback-contact">${esc(it.contact)}</span>` : ''}<button class="text-btn" type="button" data-feedback-del="${esc(it.id)}">删除</button></div><p>${esc(it.text)}</p></li>`;
}

function bindDocsEvents(tab) {
  const root = $('#docs-content');
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  root.querySelectorAll('[data-docs-tab]').forEach((btn) => btn.addEventListener('click', () => showDocs(btn.dataset.docsTab)));
  if (tab !== 'feedback') return;
  const status = $('#feedback-status');
  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle('bad', bad);
  };
  $('#feedback-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = $('#feedback-text').value.trim();
    const contact = $('#feedback-contact').value.trim();
    if (text.length < 2) { say('建议内容太短啦，写两句吧。', true); return; }
    try {
      say('正在提交…');
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, contact }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '提交失败');
      toast('建议已收到，谢谢！');
      renderDocs('feedback', '已提交，谢谢你的建议——主人凭口令就能看到它。');
    } catch (error) {
      say(error.message || '提交失败', true);
    }
  });
  $('#owner-view')?.addEventListener('click', async () => {
    const code = $('#owner-code').value.trim();
    if (!code) { renderDocs('feedback', '请输入口令。'); return; }
    try {
      const res = await fetch('/api/feedback/list', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '口令不对。');
      sessionStorage.setItem('ownerCode', code);
      renderDocs('feedback');
    } catch (error) {
      renderDocs('feedback', error.message);
    }
  });
  root.querySelectorAll('[data-feedback-del]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!window.confirm('删除这条建议？')) return;
    try {
      await fetch('/api/feedback', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: btn.dataset.feedbackDel, code: sessionStorage.getItem('ownerCode') || '' }) });
      toast('已删除。');
      renderDocs('feedback');
    } catch { toast('删除失败', true); }
  }));
}

function bindSettingsEvents() {
  const root = $('#settings-content');
  root.querySelectorAll('[data-go-home]').forEach((btn) => btn.addEventListener('click', () => goHome()));
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
  const form = $('#ai-settings-form');
  const status = $('#ai-settings-status');
  const say = (text, bad = false) => {
    status.textContent = text;
    status.classList.toggle('bad', bad);
  };
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = {
      enabled: $('#ai-enabled').checked,
      baseUrl: $('#ai-base').value.trim(),
      model: $('#ai-model').value.trim(),
      ownerCode: $('#ai-owner-code')?.value.trim() || '',
    };
    const key = $('#ai-key').value.trim();
    if (key) payload.apiKey = key;
    say('正在保存…');
    try {
      const res = await fetch('/api/settings/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存失败');
      await renderSettings(data.configured ? '已保存并启用。之后的调查会优先免费搜索，AI 负责自动识别和兜底。' : '已保存。需要填好 Base URL、模型名和 Key 并勾选启用，AI 才会生效。');
    } catch (error) {
      say(error.message || '保存失败', true);
    }
  });
  root.querySelector('#test-ai-settings')?.addEventListener('click', async () => {
    say('正在测试连接…（需要先保存当前设置）');
    try {
      const res = await fetch('/api/settings/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ownerCode: $('#ai-owner-code')?.value.trim() || '' }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '连接测试失败');
      say(`连接成功：${data.model || '模型已响应'}`);
    } catch (error) {
      say(error.message || '连接测试失败', true);
    }
  });
  root.querySelector('#clear-ai-key')?.addEventListener('click', async () => {
    if (!window.confirm('清除本机保存的 API Key？清除后 AI 调查会停用。')) return;
    say('正在清除…');
    try {
      const res = await fetch('/api/settings/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false, clearKey: true, ownerCode: $('#ai-owner-code')?.value.trim() || '' }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '清除失败');
      await renderSettings('已清除保存的 API Key，并关闭 AI。');
    } catch (error) {
      say(error.message || '清除失败', true);
    }
  });
}

// 首页事件
$('#search-form').addEventListener('submit', (event) => { event.preventDefault(); doSearch($('#company-input').value); });
$('#import-record-btn').addEventListener('click', () => $('#import-record-file').click());
$('#import-record-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  await importRecordFile(file);
});
$('#company-input').addEventListener('input', () => { $('#search-error').hidden = true; });
document.querySelectorAll('[data-example]').forEach((btn) => btn.addEventListener('click', () => {
  $('#company-input').value = btn.dataset.example;
  doSearch(btn.dataset.example);
}));
document.querySelectorAll('[data-go-home]:not([data-nav="home"])').forEach((btn) => btn.addEventListener('click', () => goHome()));
document.querySelectorAll('[data-coming-soon]').forEach((btn) => btn.addEventListener('click', () => toast('这一步先专注把初查做好，后续模块会按你的节奏开放。')));
$('#cancel-loading').addEventListener('click', () => {
  if (state.loadingOrigin === 'second' && state.second) {
    stopLoadingAnimation();
    state.requestSeq += 1;
    state.second.phase = 'intro';
    renderSecondIntro();
    showView('second');
  } else {
    goHome();
  }
});
$('#candidate-list').addEventListener('click', (event) => {
  const card = event.target.closest('[data-candidate]');
  if (card) lookupCandidate(card.dataset.candidate);
});

document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
  const nav = btn.dataset.nav;
  if (nav === 'home') { btn.addEventListener('click', () => showHome()); return; }
  btn.addEventListener('click', () => {
    if (nav === 'archives') showArchives();
    else if (nav === 'verifications') showVerifications();
    else if (nav === 'compare') showCompare();
    else if (nav === 'settings') showSettings();
    else if (nav === 'docs') showDocs();
  });
});
renderNavCounts();

// 引导
$('#today-label').textContent = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(new Date());
setTimeout(() => { if (state.view === 'home') $('#company-input').focus(); }, 250);
