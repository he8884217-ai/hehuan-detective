/**
 * 第二关 · 公开背景调查
 *
 * 只用免费公开搜索结果中的明确标题/摘要作为“公开线索”，
 * 不把查不到写成“没有问题”，也不把匿名口碑写成事实。
 */
import { searchPublicWeb, normCompany, boundaryIncludes } from './research.mjs';
import { aiConfigured, aiBackground, AI_SOURCE } from './ai.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GENERIC_PAGE = /风险信息查询|法律风险|工商信息查询|企业信息查询|企业信用信息|行政处罚信息|经营异常名录查询|信息公示|查老赖|失信人信息|股东信息|主要人员|公司简介|企业年报|企业信息 -|企业信息_/;

const CATEGORY_DEFS = [
  {
    id: 'penalty', label: '行政处罚', risk: 'medium', query: '行政处罚 被罚 罚款 处罚决定',
    accept: /(?:被罚|罚款|罚没|行政处罚决定|行政处罚|处罚决定|处罚通报|责令.{0,8}改正|责令停产停业|警告)/,
    eventTitle: /(?:被罚|罚款|罚没|行政处罚决定|作出行政处罚|处罚决定书|处罚通报|处罚公告|责令|被处罚|行政处罚)/,
    why: '有行政处罚记录不等于公司不能去，关键看是什么事、罚了多少、是否涉及食品安全、劳动用工或消费者权益，以及是否已经整改。',
    official: '国家企业信用信息公示系统、信用中国',
    guide: '可以到国家企业信用信息公示系统、信用中国查',
    ask: '公司近两年有没有受到过行政处罚？主要涉及哪方面，是否已经整改完成？',
  },
  {
    id: 'abnormal', label: '经营异常 / 严重违法失信', risk: 'medium', query: '经营异常 严重违法失信 列入名录',
    accept: /(?:经营异常|严重违法失信|失信企业名单|列入.*名录|载入.*名录|吊销.*营业执照)/,
    eventTitle: /(?:经营异常|严重违法失信|列入.*名录|载入.*名录|吊销.*营业执照)/,
    why: '“经营异常”通常与地址失联、年报未公示等有关；“严重违法失信”更重。要区分是历史记录、是否移出，还是当前仍在名单中。',
    official: '国家企业信用信息公示系统',
    guide: '可以到国家企业信用信息公示系统查',
    ask: '公司目前经营状态和注册地址正常吗？有没有被列入经营异常或严重违法失信名单？',
  },
  {
    id: 'labor', label: '劳动争议 / 欠薪', risk: 'medium', query: '劳动争议 欠薪 劳动仲裁 加班费',
    accept: /(?:劳动争议|劳动仲裁|欠薪|拖欠.{0,8}工资|加班费|违法解除|工伤|拒不支付劳动报酬)/,
    eventTitle: /(?:劳动争议|劳动仲裁|欠薪|拖欠.{0,8}工资|加班费|违法解除|工伤|拒不支付劳动报酬|被员工|员工起诉)/,
    why: '劳动争议可能是单个员工的加班费或离职争议，也可能是欠薪、群体纠纷。看到记录先看数量、时间、案由以及是否与你的岗位相关。',
    official: '中国裁判文书网、当地人社部门',
    guide: '可以到中国裁判文书网、当地人社部门查',
    ask: '目前团队有没有未了结的劳动争议或欠薪情况？平时工资一般几号发，有没有延迟过？',
  },
  {
    id: 'justice', label: '被执行人 / 失信 / 限制消费', risk: 'medium', query: '被执行人 失信被执行人 限制高消费 执行标的',
    accept: /(?:被执行人|失信被执行人|被强制执行|强制执行|限制高消费|限制消费令|终本案件|执行标的)/,
    eventTitle: /(?:被执行人|失信被执行人|被强制执行|强制执行|限制高消费|限制消费令|终本案件|执行标的)/,
    why: '“被执行人”是进入执行程序，不等于一定是失信；但失信被执行人、限制消费或终本案件更值得留意。它可能影响工资发放和公司稳定性，也可能只是历史案件。',
    official: '中国执行信息公开网',
    guide: '可以到中国执行信息公开网查',
    ask: '公司目前有没有被执行、失信或限制消费记录？会影响工资按时发放吗？',
  },
  {
    id: 'reputation', label: '员工评价 / 招聘口碑', risk: 'low', query: '员工评价 工作体验 面试经验 离职 加班 怎么样',
    accept: /(?:员工评价|工作体验|面试经验|面试感受|避雷|员工说|在职体验|离职体验|离职原因|真实评价|工作感受)/,
    eventTitle: /(?:员工评价|工作体验|面试经验|面试感受|避雷|员工说|在职体验|离职体验|离职原因|真实评价|工作感受)/,
    why: '匿名员工评价只能当线索，不能当事实。多条、不同时间、具体的说法更有参考价值；单条情绪化吐槽不足以给公司下结论。',
    official: '没有官方口碑渠道；可在面谈时直接确认',
    guide: '没有官方口碑渠道，可以在面谈时直接确认',
    ask: '这个团队最近一年人员流动怎么样？新人入职后一般由谁带、工作节奏是什么样的？',
  },
];

function cleanExcerpt(text, title) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (title && s.startsWith(title)) s = s.slice(title.length).trim();
  s = s.replace(/反馈/g, '').replace(/aiqicha\.baidu\.com|www\.qcc\.com|m\.qcc\.com|m\.tianyancha\.com|www\.tianyancha\.com|www\.gsxt\.gov\.cn/gi, '').trim();
  return s.length > 260 ? s.slice(0, 260) + '…' : s;
}

function extractDate(text) {
  const m = String(text || '').match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
  return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : null;
}

function severityFor(def, title, text) {
  if (def.id === 'justice') {
    if (/失信被执行人|限制高消费|限制消费令|终本案件|被强制执行/.test(title)) return 'high';
    return 'medium';
  }
  if (def.id === 'labor') {
    // 只有标题/摘要里出现真正的“欠薪、群体性、拒不支付、工伤死亡”等强信号才算高关注；
    // 单条“经济补偿金 / 加班费 / 违法解除赔偿金”的普通劳动争议（哪怕判决书正文出现“违法解除”字样）
    // 只是普通个案，不能把大公司的一两起普通劳资纠纷当成红线。
    if (/拒不支付劳动报酬|恶意欠薪|集体欠薪|群体性|工伤死亡/.test(`${title} ${text}`)) return 'high';
    if (/拒不支付劳动报酬|恶意欠薪|集体欠薪|群体性|多人|拖欠.{0,8}工资|工伤死亡|死亡|强制执行|拒不履行/.test(title)) return 'high';
    if (/劳动仲裁|申请仲裁|开庭|在办|审理中/.test(title)) return 'medium';
    return 'low';
  }
  if (def.id === 'abnormal') {
    if (/严重违法失信|吊销.*营业执照/.test(title)) return 'high';
    return 'medium';
  }
  if (def.id === 'penalty') {
    if (/吊销|责令停产停业|重大事故|死亡|食品安全|药品安全/.test(`${title} ${text}`)) return 'high';
    return 'medium';
  }
  if (def.id === 'reputation') return 'low';
  return def.risk;
}

function inspectCategory(name, def, results) {
  const target = normCompany(name);
  const findings = [];
  const seen = new Set();
  for (const r of results) {
    const titleCompact = r.title.replace(/\s+/g, '');
    const title = titleCompact || r.title;
    const hay = normCompany(`${r.title}${r.compact || r.text}`);
    // 边界感知的本体匹配：“北京万科企业股份有限公司”包含“万科企业股份有限公司”，
    // 但它是子公司，不能把它的被执行/处罚算到本体头上。
    if (!boundaryIncludes(hay, target)) continue;
    // 风险结论必须由标题明确指向这家公司；不能因为新闻正文里顺带提到公司名，就把别人的处罚算到它头上。
    if (!boundaryIncludes(normCompany(title), target)) continue;
    // 职友集等薪资/招聘聚合页不是员工实际评价，不能当“口碑证据”。
    if (def.id === 'reputation' && /职友集|薪资|工资待遇|薪酬|招聘|岗位|看准网/.test(title)) continue;
    if (GENERIC_PAGE.test(title) && !def.eventTitle.test(title)) continue;
    // 只接受明确出现在标题中的事件/评价线索，减少“网页正文恰好提到公司”的误报。
    if (!def.eventTitle.test(title)) continue;
    // 角色过滤（司法类）：只把“本公司作为被执行人/被告”的线索算到自己头上。
    // 例：招商银行作为“申请执行人”去申请执行欠款人、法院对欠款人发限制消费令——不是招行的风险。
    if (def.id === 'justice') {
      const targetRe = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const normTitle = normCompany(title);
      const isCreditorSide = /申请执行人|原告|债权人|申请人/.test(normTitle);
      const targetIsDebtor = new RegExp(`(?:被执行人|被申请执行人)[：:·\\s]{0,6}${targetRe}`).test(normTitle);
      const targetVsDebtor = new RegExp(`${targetRe}[^。；]{0,16}?与(?:被执行人|被告)`).test(normTitle);
      const targetIsApplicant = new RegExp(`(?:申请执行人|原告|债权人)[：:]?${targetRe}`).test(normTitle);
      if ((isCreditorSide || targetVsDebtor || targetIsApplicant) && !targetIsDebtor) continue;
    }
    const key = normCompany(title).slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      id: `${def.id}-${findings.length + 1}`,
      category: def.id,
      categoryLabel: def.label,
      title: r.title.replace(/\s+/g, ' ').trim(),
      source: r.source,
      url: r.url || r.link || '',
      excerpt: cleanExcerpt(r.text, r.title),
      date: extractDate(`${r.title} ${r.text}`),
      severity: severityFor(def, title, r.compact || r.text),
      why: def.why,
      ask: def.ask,
    });
    if (findings.length >= 4) break;
  }
  return findings;
}

export async function investigateBackground(name) {
  const target = String(name || '').trim();
  const categories = [];
  const rawByCategory = {};
  for (const def of CATEGORY_DEFS) {
    let results = null;
    try {
      results = await searchPublicWeb(`${target} ${def.query}`);
    } catch { /* 查询失败按 unavailable 处理 */ }
    if (results?.length) rawByCategory[def.id] = results.slice(0, 6).map((r) => ({
      title: r.title, text: r.text || r.snippet || '', url: r.url || r.link || '', source: r.source || '',
    }));
    const findings = results ? inspectCategory(target, def, results) : [];
    const status = results === null ? 'unavailable' : findings.length ? 'found' : 'not_found';
    categories.push({
      id: def.id,
      label: def.label,
      status,
      findings,
      why: def.why,
      official: def.official,
      guide: def.guide,
      ask: def.ask,
      checkedAt: new Date().toISOString(),
      note: status === 'not_found'
        ? `公开搜索暂未发现可确认的「${def.label}」记录；不等于没有，${def.guide}。`
        : status === 'unavailable'
          ? `这一类公开搜索暂时没有返回结果，可以稍后重试；${def.guide}。`
          : '',
    });
    await sleep(220);
  }
  // 免费搜索是主通道；凡是“没查到 / 无法确认”的类别，都让 AI 联网兜底补齐。
  // AI 也查不到的仍然保留“待核对”（not_found），不能当作没有记录。
  let aiUsed = false;
  if (aiConfigured() && categories.some((c) => c.status !== 'found')) {
    let aiCats = null;
    try { aiCats = await aiBackground(target, rawByCategory); } catch { /* AI 也失败就保持 unavailable */ }
    if (Array.isArray(aiCats) && aiCats.length) {
      for (const cat of categories) {
        if (cat.status === 'found') continue;
        const ac = aiCats.find((x) => x.id === cat.id);
        if (!ac) continue;
        const def = CATEGORY_DEFS.find((d) => d.id === cat.id);
        const findings = (Array.isArray(ac.findings) ? ac.findings : []).map((f) => {
          const text = `${f?.title || ''} ${f?.excerpt || f?.snippet || ''} ${f?.why || ''}`;
          let severity = ['high', 'medium', 'low'].includes(f?.severity) ? f.severity : 'low';
          // 只有摘要里能看到“重大/死亡/失信/限高/停业/诈骗”等强证据，AI 才能把
          // 普通“行政处罚1条 / 被执行1条”的计数直接判成红线；否则最高压到 medium，
          // 避免模型随机把一个小公司的待核对项升级成“不建议去”。
          if (severity === 'high') {
            const strong = /死亡|重伤|重大事故|重大违法|吊销|责令停产停业|失信被执行人|限制高消费|限制消费|拒不执行|拒不履行|诈骗|非法集资|传销|培训贷|套路贷|性骚扰|暴力/.test(text);
            if (!strong && ['penalty', 'justice', 'abnormal', 'labor', 'reputation'].includes(cat.id)) severity = 'medium';
          }
          return {
          severity,
          category: cat.id, categoryLabel: cat.label,
          title: String(f?.title || '').slice(0, 220),
          source: String(f?.source || AI_SOURCE),
          url: String(f?.url || ''),
          excerpt: String(f?.excerpt || f?.snippet || '').slice(0, 400),
          why: String(f?.why || def?.why || ''),
          date: String(f?.date || ''),
        };
        }).filter((f) => f.title);
        if (findings.length) {
          cat.findings = findings; cat.status = 'found'; cat.note = ''; cat.aiUsed = true; aiUsed = true;
        } else if (ac.status === 'not_found') {
          cat.status = 'not_found'; cat.findings = []; cat.note = `AI 联网检索暂未发现可确认的「${cat.label}」记录；不等于没有，${cat.guide}。`; cat.aiUsed = true; aiUsed = true;
        }
      }
    }
  }
  return {
    query: target,
    checkedAt: new Date().toISOString(),
    sourceMode: aiUsed ? '免费公开搜索为主 + AI联网兜底（均非官方登记原文）' : '免费公开搜索索引摘要 + 明确标题线索（非官方登记原文）',
    aiUsed,
    categories,
    foundCount: categories.reduce((n, c) => n + c.findings.length, 0),
    notFoundCount: categories.filter((c) => c.status === 'not_found').length,
    unavailableCount: categories.filter((c) => c.status === 'unavailable').length,
  };
}
