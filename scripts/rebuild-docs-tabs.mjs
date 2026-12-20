import fs from 'node:fs';
const file = 'public/app.js';
let s = fs.readFileSync(file, 'utf8');
const start = s.indexOf('/* ===================== 文档 · 简介 / 提建议 / 充电 ===================== */');
const end = s.indexOf('function bindSettingsEvents() {');
if (start === -1 || end === -1) throw new Error('markers not found');

const code = `/* ===================== 相关资源 · 文档 / 提建议 / 爱发电 ===================== */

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
  const tabs = \`<div class="docs-tabs">\${DOCS_TABS.map((t) => \`<button type="button" class="docs-tab \${t.id === tab ? 'active' : ''}" data-docs-tab="\${t.id}">\${t.label}</button>\`).join('')}</div>\`;
  let body = '';
  let items = [];
  if (tab === 'feedback') {
    try {
      const res = await fetch('/api/feedback/list', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: sessionStorage.getItem('ownerCode') || '' }) });
      if (res.ok) items = (await res.json()).items || [];
    } catch { /* 口令未验证时不显示 */ }
  }
  if (tab === 'docs') {
    body = \`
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
        <p class="docs-principle">侦探所的原则：免费搜索为主，AI 只在需要时兜底；官方核验永远优先；严格区分公司本体与子公司；不编造，查不到就说查不到。</p>
        <h4>一路走来的优化</h4>
        <ul class="docs-list">
          <li>黄色规则：来源不一致只标黄“潜在风险”，不再一刀切拦下。</li>
          <li>AI 兜底：DeepSeek Chat + Search API，免费通道全挂的时候也能查。</li>
          <li>本体/子公司边界：厦门万科的法人，不会再冒充万科本体。</li>
          <li>粉色系 UI、萌系紫猫加载动画，以及评分与推荐指数。</li>
        </ul>
      </div>\`;
  } else if (tab === 'resources') {
    body = \`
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
        </ul>
      </div>\`;
  } else if (tab === 'feedback') {
    const feedbackList = items.length
      ? \`<div class="feedback-head">已收到的建议（\${items.length}）</div><ul class="feedback-list">\${items.map((it) => feedbackItemHtml(it)).join('')}</ul>\`
      : \`<div class="owner-hint">输入口令后可以在这里看到所有建议；口令存于服务端 .data/owner-code.json。</div>\`;
    body = \`
      <form id="feedback-form" class="feedback-form" autocomplete="off">
        <textarea id="feedback-text" maxlength="500" placeholder="想说什么都可以，例如：希望支持按城市筛选、某家公司的判断不对、某句话看着别扭……"></textarea>
        <div class="feedback-row"><input type="text" id="feedback-contact" maxlength="60" placeholder="联系方式（选填，方便回复你）"><button class="primary-btn" type="submit"><span>提交建议</span>\${icon('arrow')}</button></div>
        <div id="feedback-status" class="ai-settings-status" role="status">\${esc(message)}</div>
      </form>
      <details class="owner-panel">
        <summary>主人查看建议（口令保护，其他访问者看不到）</summary>
        <div class="feedback-row owner-row"><input type="password" id="owner-code" placeholder="主人口令（6 位数字，存于 .data/owner-code.json）"><button class="ghost-btn" type="button" id="owner-view">查看建议</button></div>
        <div id="owner-feedback-area">\${feedbackList}</div>
      </details>\`;
  } else {
    body = \`
      <div class="docs-body">
        <p>侦探所完全免费，也不打算放广告。如果它帮你避开过一家坑公司、或者只是让你看得更安心，可以扫下面的码请侦探喝杯奶茶——攒下的咖啡钱会变成下一轮迭代。</p>
        <p>充电完全自愿，不影响任何功能；金额也不设门槛，一两块钱同样是心意。</p>
      </div>
      <div class="charge-grid">
        <div class="charge-card"><img src="assets/sponsor/wechat.jpg" alt="微信支付收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">微信支付</span></div>
        <div class="charge-card"><img src="assets/sponsor/alipay.jpg" alt="支付宝收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">支付宝</span></div>
      </div>
      <p class="charge-note">扫码请备注“侦探所充电”，谢谢每一杯奶茶。</p>\`;
  }
  host.innerHTML = \`
    \${libraryTopline('RELATED RESOURCES · DOCS · SPONSOR')}
    \${tabs}
    <section class="panel docs-panel"><div class="panel-head"><div><div class="panel-kicker">\${DOCS_TABS.find((t) => t.id === tab)?.label.toUpperCase() || 'DOCS'}</div><h3>\${tab === 'docs' ? '简介 · 为什么做，怎么做成的' : tab === 'resources' ? '相关资源 · 官方入口与使用指南' : tab === 'feedback' ? '提建议 · 每一条都会被认真看' : '爱发电 · 给侦探充个电'}</h3>\${tab === 'docs' ? '<p class="panel-sub">关于侦探所本身：为什么做、蓝图怎么长出来、优化到哪一步。</p>' : ''}\${tab === 'feedback' ? '<p class="panel-sub">功能想法、文案别扭、判断不准，都可以写。建议保存在本机服务端，只有主人凭口令能看。</p>' : ''}</div></div>\${body}</section>
    <p class="stage-footnote">\${icon('shield')}<span>文档与建议保存在本机服务端；建议列表需口令查看，其他访问者不可见。</span></p>\`;
  bindDocsEvents(tab);
}

function feedbackItemHtml(it) {
  const code = sessionStorage.getItem('ownerCode') || '';
  return \`<li class="feedback-item"><div class="feedback-meta"><time>\${esc(fmtFeedbackTime(it.at))}</time>\${it.contact ? \`<span class="feedback-contact">\${esc(it.contact)}</span>\` : ''}<button class="text-btn" type="button" data-feedback-del="\${esc(it.id)}">删除</button></div><p>\${esc(it.text)}</p></li>\`;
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

function bindSettingsEvents() {`;
s = s.slice(0, start) + code + s.slice(end);
fs.writeFileSync(file, s);
console.log('docs tabs rebuilt');
