/**
 * 复查 · 综合建议 & 面谈卡
 *
 * 没有分数。只把公开调查、招聘文案和用户官网核验放在一起，
 * 判断“现在值不值得去了解”，并把还要确认的事整理成面谈卡。
 */

const HIGH_NOTE = /失信被执行人|被列为被执行人|限制高消费|限制消费令|严重违法失信|吊销|责令停产停业|欠薪|拖欠.{0,6}工资|拒不支付劳动报酬|培训贷|押金|保证金|先交钱|先交费|贷款|扣押证件|借账户|无薪|无工资|死亡|重大事故/;
const MEDIUM_NOTE = /经营异常|行政处罚|罚款|劳动争议|劳动仲裁|加班费|工伤|竞业限制|不缴社保|不交社保|放弃社保/;

export function userRecordSeverity(categoryId, note = '') {
  if (!note.trim()) return categoryId === 'reputation' ? 'low' : 'medium';
  if (HIGH_NOTE.test(note)) return 'high';
  if (categoryId === 'reputation') return 'low';
  if (MEDIUM_NOTE.test(note) || !/未见|没有|无相关|无记录/.test(note)) return 'medium';
  return 'medium';
}

function checkEntry(check) {
  if (!check || !['clear', 'record', 'unknown'].includes(check.result)) return null;
  return check;
}

export function evaluateSecondGate({ background, jobAnalysis, checks = {}, firstResult = null } = {}) {
  const publicFindings = [];
  for (const cat of background?.categories || []) {
    for (const f of cat.findings || []) publicFindings.push(f);
  }
  const userFindings = [];
  for (const cat of background?.categories || []) {
    const chk = checkEntry(checks[cat.id]);
    if (chk?.result === 'record' && chk.note?.trim()) {
      userFindings.push({
        id: `user-${cat.id}`,
        category: cat.id,
        categoryLabel: cat.label,
        title: `你补充的官网核验：${cat.label}`,
        note: chk.note.trim(),
        severity: userRecordSeverity(cat.id, chk.note),
        source: '你补充的官网核验（自述）',
      });
    }
  }
  const jobFindings = jobAnalysis?.provided ? (jobAnalysis.findings || []) : [];
  const all = [...publicFindings, ...userFindings, ...jobFindings];
  const high = all.filter((f) => f.severity === 'high');
  // 只有真正红线类的高关注（失信/限高/严重违法/官网查到记录）与招聘文案风险（先交钱等）才“一票否决”；
  // 普通劳动合同纠纷、一般行政处罚等“高关注”按蓝图最高只到“谨慎了解”。
  const isRedLine = (f) => (!f.source ? true : ['justice', 'abnormal'].includes(f.category));
  const redHigh = high.filter(isRedLine);
  const softHigh = high.filter((f) => !isRedLine(f));
  const medium = all.filter((f) => f.severity === 'medium');
  const low = all.filter((f) => f.severity === 'low');

  const highReasons = [];
  for (const f of high) {
    if (f.source) highReasons.push(f.note ? `${f.title}：${f.note}` : f.title);
    else if (f.category && f.quote) highReasons.push(`招聘文案里有一句话“${f.quote}”，属于「${f.title}」。${f.why}`);
    else highReasons.push(`公开检索出现「${f.title}」相关线索。${f.why || '建议先核实时间和当前状态，再决定是否继续。'}`);
  }
  const categories = background?.categories || [];
  const unavailable = categories.filter((c) => c.status === 'unavailable');
  const unavailableLabels = unavailable.map((c) => c.label);
  const checkedBg = categories.length - unavailable.length;
  // 科学放宽：5 类背景里查到 3 类及以上、且没有风险线索，可以继续了解；
  // 不足 60%（最低 2 类）才判“资料不足”。
  const minimumChecked = Math.max(2, Math.ceil(categories.length * 0.6));
  const tooFewBg = categories.length > 0 && checkedBg < minimumChecked;
  const firstFailed = firstResult?.decision === 'not_recommended';
  const firstIncomplete = !firstFailed && !!firstResult?.incomplete;
  const firstConflictLabels = (firstResult?.conflicts || []).map((c) => c.label).filter(Boolean);
  const firstSubstituteLabels = (firstResult?.substitutes || []).map((c) => c.label).filter(Boolean);
  const firstReasons = firstFailed ? (firstResult.reasons || []).map((r) => `初查：${r}`) : [];

  const missingOfficial = categories
    .filter((c) => c.status !== 'found' && !['clear', 'record'].includes(checkEntry(checks[c.id])?.result))
    .map((c) => c.label);
  const noText = !jobAnalysis?.provided;
  const checkedOfficialCount = categories.filter((c) => checkEntry(checks[c.id])?.result === 'clear').length;
  const allReasons = [...firstReasons, ...highReasons];

  let decision;
  let headline;
  let summary;
  if (firstFailed) {
    decision = 'not_recommended';
    if (redHigh.length || firstResult?.blocking === 'red') {
      headline = '先缓一缓，现在不建议急着去';
      summary = '初查没有通过，复查也没有出现足以改写的安全信息。这不是给公司下终审判决，只是想陪你把节奏放慢一点：先别急着答应或交钱，把下面的问题弄明白，再往前走也不迟。';
    } else {
      headline = '初查仍未通过，复查仅作补充了解';
      summary = '初查因为关键资料缺失，按最坏情况从严未通过。复查公开背景没有新增高风险线索，但这不能自动把初查改写为通过；可以继续补充资料或核实后再判断。';
    }
  } else if (redHigh.length) {
    decision = 'not_recommended';
    headline = '先缓一缓，现在不建议急着去';
    summary = '复查出现值得认真对待的线索。先别急着答应或交钱，弄清再决定。';
  } else if (softHigh.length && !tooFewBg) {
    decision = 'caution';
    headline = '可以去聊聊，但先别急着答应';
    summary = `有 ${softHigh.length} 条值得认真对待的公开线索（尚未到失信/严重违法红线），先问清再决定。面谈卡在上方，带着去。`;
  } else if (tooFewBg) {
    decision = 'insufficient';
    headline = '公开资料太少，暂时不能判断能不能去';
    summary = `五类背景只有 ${checkedBg} 类返回结果，暂不够下判断。先重试，或按官方入口核验后再定。`;
  } else if (medium.length) {
    decision = 'caution';
    headline = '可以去聊聊，但先别急着答应';
    summary = '未见必须停止的红线，但有几处值得当面问清。面谈卡在上方，带着去。';
  } else if (low.length) {
    decision = 'caution';
    headline = '可以去了解，别只凭匿名评价下结论';
    summary = '未见明确公开风险。匿名评价只作线索，关键条件以书面为准。';
  } else {
    decision = 'go';
    headline = '可以去了解，带着问题去';
    summary = firstIncomplete
      ? '初查的待核对项已按黄色放行，未见风险。可以去了解，带着问号去确认。'
      : unavailable.length
        ? `多数背景已查过、未见风险；${unavailable.length} 类没查到，不代表排除。可以去了解，带上核验入口和面谈卡。`
        : '公开资料与文案未见劝退信号。可以放心去聊，关键条件确认清楚就好。';
  }
  const cautions = [];
  if (firstFailed) cautions.unshift('你选择了“初查未通过仍想测试复查”。复查仅作补充了解，不会覆盖初查的未通过结论。');
  if (firstIncomplete) {
    const bits = [];
    if (firstConflictLabels.length) bits.push(`公开来源不一致：${firstConflictLabels.join('、')}`);
    if (firstSubstituteLabels.length) bits.push(`参保人数暂以员工人数作参考：${firstSubstituteLabels.join('、')}`);
    cautions.unshift(`初查按“信息不完整”标黄放行：${bits.length ? bits.join('；') : '有少量待核对项'}。没有当成完全确认。`);
  }
  if (medium.length) cautions.push(`有 ${medium.length} 处值得留意的线索，见下方。`);
  if (softHigh.length) cautions.push(`有 ${softHigh.length} 条较重的公开线索（未见失信/严重违法红线），按最高“谨慎了解”处理，见下方。`);
  if (low.length) cautions.push('匿名评价只作参考，别让一条吐槽替你做决定。');
if (unavailable.length) cautions.push(`有 ${unavailable.length} 类公开背景查询没有完成：${unavailableLabels.join('、')}。不等于有问题，也别当作已排除。`);
if (missingOfficial.length) cautions.push(`公开搜索暂未确认：${missingOfficial.join('、')}。官方入口可查，或按面谈卡委婉问。`);
  if (checkedOfficialCount) cautions.push(`你已官网核验“未见记录”${checkedOfficialCount} 类，按“你补充”单列。`);
  if (noText) cautions.push('这次没有提供招聘文案，文案部分的分析和对应问题先留空；选填后可以再看一次。');
  if (redHigh.length) cautions.unshift('先别交钱、别贷款、别押证件、别签空白材料；“去不去”晚点决定没关系。');

  return {
    decision,
    headline,
    summary,
    reasons: [...new Set(allReasons)],
    cautions: [...new Set(cautions)],
    counts: { high: high.length, redHigh: redHigh.length, softHigh: softHigh.length, medium: medium.length, low: low.length },
    missingOfficial,
    unavailableCount: unavailable.length,
    firstGateBlocked: firstFailed,
    firstGateIncomplete: firstIncomplete,
    textProvided: !noText,
  };
}

const TOPIC_QUESTIONS = {
  'fixed-pay': ['想了解一下薪资的构成：固定部分大概多少、绩效怎么算？按正常出勤算，税前大概在什么区间呢？', '招聘文案没有写清固定工资口径，只凭“综合薪资”很难判断实际收入。聊薪资是件再正常不过的事，不用不好意思。', 'direct'],
  insurance: ['方便问一下社保和公积金一般从什么时候开始缴吗？是入职当月还是转正后呀？', '招聘文案没有提到社保公积金，确认一下起缴时间和缴费主体，对自己更有保障。', 'direct'],
  hours: ['团队的作息大概是什么样的？平时几点上下班，忙季会不会辛苦一些？', '招聘文案没有写清工作时间和休息安排。用“忙季”开头，比直接问“加不加班”更容易聊开。', 'direct'],
  employer: ['想核对一下合同细节：劳动合同的签约主体是哪家公司呀？和发薪、缴社保的是同一家吗？', '招聘文案没有写清签约主体，品牌方、招聘方、合同方有时不是一家，核对一下更安心。', 'soft'],
  probation: ['试用期一般是多长时间呀？期间的薪资和转正的标准是怎么定的？', '招聘文案没有写清试用期和转正条件，问清楚对双方都好。', 'direct'],
  duties: ['这个岗位日常主要做哪些事情呀？考核方式大概是怎样的？', '招聘文案没有把日常工作内容讲具体，先聊清楚，入职后不容易有落差。', 'direct'],
  location: ['实际办公地点在哪里呢？会不会有外勤或驻场的安排？', '招聘文案没有写清工作地点，确认一下通勤和工作安排更踏实。', 'direct'],
};

export function buildInterviewCard({ background, jobAnalysis, firstFacts = [], firstAnswers = {}, checks = {} } = {}) {
  const items = [];
  const seen = new Set();
  // tone: direct = 适合直接开口；soft = 可以委婉问；note = 不用问人，自己留意或上官网查。
  const add = (question, reason, source, priority = 'normal', tone = 'direct') => {
    const key = String(question).replace(/[？?。\s]/g, '');
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push({ question, reason, source, priority, tone });
  };

  const jobFindings = jobAnalysis?.provided ? jobAnalysis.findings || [] : [];
  for (const f of jobFindings) add(f.ask, `${f.title}：${f.why}`, '招聘文案', f.severity === 'high' ? 'high' : 'normal', 'soft');
  for (const topic of jobAnalysis?.provided ? jobAnalysis.missingTopics || [] : []) {
    const q = TOPIC_QUESTIONS[topic.id];
    if (q) add(q[0], q[1], '文案没写清');
  }

  const categories = background?.categories || [];
  // 敏感类目不直接问人：给“怎么问不尴尬”的侧面问法，或直接引导去官网自查。
  const CATEGORY_ASK_STYLE = {
    penalty: {
      tone: 'note',
      question: '行政处罚记录不用当面问，自己在国家企业信用信息公示系统或信用中国查一下更准。想侧面了解的话，可以聊聊：“最近公司在合规或流程上有什么新变化吗？”',
    },
    abnormal: {
      tone: 'note',
      question: '经营异常直接在“国家企业信用信息公示系统”输入公司全称就能查到，一分钟的事，不用问人。',
    },
    labor: {
      tone: 'soft',
      question: '想了解一下团队的稳定性：大家平时几号发工资，一直都比较准时吗？',
    },
    justice: {
      tone: 'note',
      question: '被执行 / 失信记录在中国执行信息公开网查最准，当面问会让人不太舒服。真正要留意的是：聊的时候对方是否清楚、坦率地谈到发薪日和合同主体。',
    },
    reputation: {
      tone: 'direct',
    },
  };
  const handled = new Set();
  for (const cat of categories) {
    const chk = checkEntry(checks[cat.id]);
    if (chk?.result === 'clear') continue;
    if (chk?.result === 'record' && chk.note?.trim()) {
      add(cat.ask, `你补充的官网核验：${chk.note.trim()}。这条需要优先当面确认。`, '你补充的核验', userRecordSeverity(cat.id, chk.note) === 'high' ? 'high' : 'normal');
    }
    const style = CATEGORY_ASK_STYLE[cat.id] || { tone: 'soft' };
    const askText = style.question || cat.ask;
    if (cat.findings?.some((f) => f.severity === 'high')) add(askText, `公开检索出现了与「${cat.label}」有关的线索。先看一眼官方记录，再决定要不要当面聊。`, '公开线索', 'high', style.tone);
    else if (cat.findings?.length) add(askText, `公开检索出现了与「${cat.label}」有关的线索，先别只凭一条标题下结论。`, '公开线索', 'normal', style.tone);
    else if (cat.status !== 'found') add(askText, `「${cat.label}」这一项公开渠道暂时没查到。查一下官网，或按上面的方式聊聊，心里会更有底。`, '公开信息未确认', 'normal', style.tone);
    handled.add(cat.id);
  }

  const fact = Object.fromEntries((firstFacts || []).map((f) => [f.key, f]));
  const basicLabels = {
    creditCode: '统一社会信用代码', legalRepresentative: '法定代表人',
    registeredCapital: '注册资本', foundedAt: '成立日期',
  };
  const missingBasic = Object.entries(basicLabels)
    .filter(([key]) => !fact[key]?.found || fact[key]?.conflict)
    .map(([, label]) => label);
  if (missingBasic.length) add(`如果方便的话，能不能发一份登记信息或营业执照照片给我？我想把${missingBasic.join('、')}这几项核对一下，就占你一分钟。`, '初查里这几项还没和公开记录对上。多数时候只是资料没同步，核对一下会更踏实。', '初查问号', 'high', 'soft');
  if (firstAnswers.subject && firstAnswers.subject !== 'consistent') add('合同上的公司、发薪的公司、缴社保的公司，会是同一家吗？方便的话，想在合同里看到这几项。', '初查里主体一致性还没有完全确认，落到书面最稳妥。', '初查问号', 'normal', 'soft');
  if (!fact.insuredCount?.found || fact.insuredCount?.conflict || Number(fact.insuredCount.value) === 0) add('团队现在的规模大概多少人呀？顺便想了解下社保公积金是从哪个月开始缴的。', '参保人数还没核实到，或公开摘要显示 0 人 / 来源不一致。顺着团队规模聊，比直接问社保自然。', '初查问号', 'normal', 'soft');
  if (!fact.status?.found || fact.status?.conflict) add('经营状态不用问人——“国家企业信用信息公示系统”输入公司全称就能看到，一分钟搞定。', '公开渠道没有自动识别到经营状态。这类信息自己查更快，也避免让对方觉得被盘问。', '初查问号', 'normal', 'note');
  if (firstAnswers.feeRisk === 'untalked') add('这类问题不适合开口直接问，容易让场面尴尬。留个心眼就好：任何入职前要交钱的（培训费、押金、办贷款、扣证件），都直接拒绝——正规公司不会让候选人先掏钱。', '“是否先交钱”还没有谈到，先用留心的方式保护自己。', '初查问号', 'normal', 'note');

  if (!items.length) {
    add('方便在签约前把合同文本发我看看吗？想核对一下公司全称、固定工资、社保起缴和实际工作内容这几项。', '把最关键的几项条件落到书面，是对自己最基本的保护，也是完全正当的要求。', '兜底确认', 'normal', 'soft');
  }
  // 合适问的排前面，不适合开口的放最后；同组内重要度高的再往前。
  const toneRank = { direct: 0, soft: 1, note: 2 };
  return items
    .sort((a, b) => (toneRank[a.tone] - toneRank[b.tone]) || (a.priority === 'high' ? -1 : 0) - (b.priority === 'high' ? -1 : 0))
    .slice(0, 10);
}
