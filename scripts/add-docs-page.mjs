import fs from 'node:fs';
const file = 'public/app.js';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('function showDocs()')) {
  console.log('docs page already present');
  process.exit(0);
}
const code = `/* ===================== 文档 · 简介 / 提建议 / 充电 ===================== */

function showDocs() { renderDocs(); showView('docs'); }

function fmtFeedbackTime(iso) {
  try {
    return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch { return ''; }
}

async function renderDocs(message = '') {
  const host = $('#docs-content');
  host.innerHTML = \`\${libraryTopline('DOCUMENTS & SUPPORT')}<div class="settings-loading">正在装载文档…</div>\`;
  host.innerHTML = \`
    \${libraryTopline('DOCUMENTS & SUPPORT')}
    <section class="library-hero docs-hero">
      <div class="library-hero-copy"><div class="subject-eyebrow"><i></i> 文档 · 关于侦探所</div><h2>简介 / 提建议 / 充电</h2><p>这一页关于侦探所本身：为什么做、蓝图怎么长出来、优化到哪一步。你的建议只有主人凭口令能看，其他访问者看不到。</p></div>
      <div class="library-counter"><strong>FAQ</strong><span>文档</span><small>持续更新</small></div>
    </section>
    <section class="panel docs-panel">
      <div class="panel-head"><div><div class="panel-kicker">WHY & BLUEPRINT</div><h3>简介 · 为什么做，怎么做成的</h3></div><span class="mini-badge">v0.1</span></div>
      <div class="docs-body">
        <h4>为什么做</h4>
        <p>找工作时公司真假难辨：名字像大厂的可能只是关联公司，看起来正经的可能欠薪。付费数据库贵，免费信息又散。所以做了这个小程序——输入名称，免费查一轮公开资料，说实话、给方向，不吓唬也不粉饰。</p>
        <h4>蓝图思路</h4>
        <ol class="docs-list">
          <li><b>1 · 初查</b>：六项关键资料 + 你确认两件事 + 风险信号，先把明显不合适的挡在门外。</li>
          <li><b>2 · 复查</b>：五类公开背景 + 招聘文案体检 + 官网核验入口，判断值不值得去了解。</li>
          <li><b>3 · 复核</b>：聊完回来把面谈问题和 Offer/合同逐项对上。</li>
          <li><b>4 · 结案</b>：优点、缺点、待核对 + 评分与推荐指数，一页收尾。</li>
        </ol>
        <p class="docs-principle">原则：免费搜索为主、AI 只兜底；官方核验优先；严格区分公司本体与子公司；不编造，查不到就说查不到。</p>
        <h4>优化历程</h4>
        <ul class="docs-list">
          <li>黄色规则：来源不一致只标黄“潜在风险”，不再一刀切。</li>
          <li>AI 兜底：DeepSeek Chat + Search API，免费通道全挂也能查。</li>
          <li>本体/子公司边界修复：厦门万科的法人不再冒充万科本体。</li>
          <li>粉色系 UI + 萌系紫猫加载动画 + 评分与推荐指数。</li>
        </ul>
      </div>
    </section>
    <section class="panel docs-panel">
      <div class="panel-head"><div><div class="panel-kicker">FEEDBACK</div><h3>提建议</h3><p class="panel-sub">功能想法、文案别扭、判断不准，都可以写。建议保存在本机服务端，只有主人凭口令能看。</p></div></div>
      <form id="feedback-form" class="feedback-form" autocomplete="off">
        <textarea id="feedback-text" maxlength="500" placeholder="想说什么都可以，例如：希望支持按城市筛选、某家公司的判断不对、某句话看着别扭……"></textarea>
        <div class="feedback-row"><input type="text" id="feedback-contact" maxlength="60" placeholder="联系方式（选填，方便回复你）"><button class="primary-btn" type="submit"><span>提交建议</span>\${icon('arrow')}</button></div>
        <div id="feedback-status" class="ai-settings-status" role="status">\${esc(message)}</div>
      </form>
      <details class="owner-panel">
        <summary>主人查看建议（需口令）</summary>
        <div class="feedback-row owner-row"><input type="password" id="owner-code" placeholder="主人口令（6 位数字，存于 .data/owner-code.json）"><button class="ghost-btn" type="button" id="owner-view">查看建议</button></div>
        <div id="owner-feedback-area"></div>
      </details>
    </section>
    <section class="panel docs-panel">
      <div class="panel-head"><div><div class="panel-kicker">SPONSOR · 充电</div><h3>给侦探充个电</h3><p class="panel-sub">完全自愿，不影响任何功能。攒下的咖啡钱会变成下一轮迭代。</p></div></div>
      <div class="charge-grid">
        <div class="charge-card"><img src="assets/sponsor/wechat.jpg" alt="微信支付收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">微信支付</span></div>
        <div class="charge-card"><img src="assets/sponsor/alipay.jpg" alt="支付宝收款码" onerror="this.parentElement.classList.add('no-qr')"><span class="charge-name">支付宝</span></div>
      </div>
      <p class="charge-note">扫码请备注“侦探所充电”，谢谢每一杯奶茶。</p>
    </section>
    <p class="stage-footnote">\${icon('shield')}<span>文档与建议保存在本机服务端；建议列表需口令查看，其他访问者不可见。</span></p>\`;
  bindDocsEvents();
}

function feedbackItemHtml(it, code) {
  return \`<li class="feedback-item"><div class="feedback-meta"><time>\${esc(fmtFeedbackTime(it.at))}</time>\${it.contact ? \`<span class="feedback-contact">\${esc(it.contact)}</span>\` : ''}<button class="text-btn" type="button" data-feedback-del="\${esc(it.id)}" data-code="\${esc(code)}">删除</button></div><p>\${esc(it.text)}</p></li>\`;
}

function bindDocsEvents() {
  const root = $('#docs-content');
  root.querySelectorAll('[data-preserve-home]').forEach((btn) => btn.addEventListener('click', () => showHome()));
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
      renderDocs('已提交，谢谢你的建议——主人凭口令就能看到它。');
    } catch (error) {
      say(error.message || '提交失败', true);
    }
  });
  const ownerArea = $('#owner-feedback-area');
  $('#owner-view')?.addEventListener('click', async () => {
    const code = $('#owner-code').value.trim();
    if (!code) { ownerArea.innerHTML = '<div class="form-error">请输入口令。</div>'; return; }
    try {
      const res = await fetch('/api/feedback/list', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '读取失败');
      const items = data.items || [];
      sessionStorage.setItem('ownerCode', code);
      ownerArea.innerHTML = items.length
        ? \`<div class="feedback-head">已收到的建议（\${items.length}）</div><ul class="feedback-list">\${items.map((it) => feedbackItemHtml(it, code)).join('')}</ul>\`
        : '<div class="empty-block subtle"><strong>还没有收到建议。</strong><p>第一条建议就是最好的建议。</p></div>';
      bindOwnerDelete(root);
    } catch (error) {
      ownerArea.innerHTML = \`<div class="form-error">\${esc(error.message)}</div>\`;
    }
  });
}

function bindOwnerDelete(root) {
  root.querySelectorAll('[data-feedback-del]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!window.confirm('删除这条建议？')) return;
    try {
      await fetch('/api/feedback', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: btn.dataset.feedbackDel, code: btn.dataset.code }) });
      btn.closest('.feedback-item')?.remove();
      toast('已删除。');
    } catch { toast('删除失败', true); }
  }));
}

function bindSettingsEvents() {`;
s = s.replace('function bindSettingsEvents() {', code);
fs.writeFileSync(file, s);
console.log('docs page inserted');
