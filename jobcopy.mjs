/**
 * 招聘文案 / HR 沟通文字体检（第二步·选填分析）
 * 只做温和提示：标出值得问清的地方，不直接给公司或招聘者定性。
 */

const RULES = [
  {
    id: 'fee', severity: 'high', category: '收费',
    title: '入职前收费或押金类说法',
    pattern: /培训费|押金|保证金|服装费|工服费|设备费|体检费|材料费|报名费|建档费|住宿押金|介绍费|履约保证金|押证件|扣押证件|身份证原件/,
    ignoreIf: /不收取|不收(?:任何)?费|不交(?:任何)?费|无需(?:缴纳|支付|交|购买|提供)|无任何费用|没有押金|绝不|不用交/,
    why: '正规用人单位通常不会在入职前向求职者收费。即使对方说“以后会退”，钱先出去、退费条件却常常只有口头说法，风险会落在你这边。',
    ask: '入职前后有没有需要我先支付的培训费、押金、保证金、服装费、设备费或体检费？能不能不交？',
  },
  {
    id: 'loan', severity: 'high', category: '收费',
    title: '培训贷、分期或借款相关说法',
    pattern: /培训贷|分期付款|先学后付|贷款|借款|分期偿还|助学贷|金融方案/,
    ignoreIf: /不涉及贷款|不贷款|无需贷款|不办理贷款|不办贷款/,
    why: '把求职和贷款绑在一起，会让原本的招聘关系变成债务关系。无论对方怎么解释“先学后付、入职后报销”，都建议先停下来。',
    ask: '这个岗位是否需要我办理培训贷、分期、借款或任何金融方案？如果需要，我暂时不考虑。',
  },
  {
    id: 'account', severity: 'high', category: '证件与账户',
    title: '涉及证件原件、银行卡或借账户',
    pattern: /扣押?身份证|身份证原件|银行卡原件|手机卡|借.{0,6}账户|走账|刷流水|提供.{0,8}银行卡/,
    ignoreIf: /无需(?:提供|交|提交|上交|押)|不需要(?:提供|交|提交)|不用(?:交|提供)|不扣押/,
    why: '证件原件、银行卡、手机卡和账户都属于高度敏感信息。正常入职通常只需核验，不应要求你交出原件或出借账户。',
    ask: '入职流程里是否需要交身份证、银行卡或手机卡原件，或者用我的账户走账？具体是哪个环节？',
  },
  {
    id: 'unpaid-trial', severity: 'high', category: '试用/试岗',
    title: '无薪试岗或培训期无工资',
    pattern: /无薪试岗|试岗无薪|试岗期.{0,8}无工资|培训期.{0,8}无工资|试用期.{0,6}(?:不发工资|无薪|没有工资)|无底薪/,
    ignoreIf: /^$/,
    why: '“先干几天看看、不合适没工资”容易把试用成本全部转嫁给求职者。干了活却没有约定报酬，也会增加之后确认工资和劳动关系的难度。',
    ask: '试岗或培训期有工资吗？按什么标准算，做几天、由谁考核、是否写进书面约定？',
  },
  {
    id: 'training-first', severity: 'medium', category: '录用流程',
    title: '先培训考核，再谈录用',
    pattern: /先培训.{0,14}(?:再|后).{0,6}(?:考核|上岗|录用|入职)|培训考核通过后?(?:再)?(?:录用|上岗|入职)|先学习后上岗/,
    ignoreIf: /不收费|免费培训/,
    why: '如果培训后才决定是否录用，培训期间是否算工资、是否要付费、考核标准是什么，都值得提前确认；尤其要警惕借培训名义收费或拖延。',
    ask: '培训期间算正式入职吗？有没有工资或补贴，考核标准是什么？如果没通过会怎样？',
  },
  {
    id: 'social-insurance', severity: 'medium', category: '社保',
    title: '社保延后缴、不缴或“折现”的说法',
    pattern: /(?:转正后|入职满.{0,4}(?:年|月)|满一年后|试用期).{0,12}(?:才|再|后)?(?:缴|交|买).{0,6}(?:社保|五险)|不缴社保|不交社保|无需社保|放弃社保|自愿放弃.{0,6}社保|社保.{0,6}折现/,
    ignoreIf: /^$/,
    why: '“转正后才缴”“把社保折成现金”很常见，但试用期也是劳动关系的一部分。是否缴、从哪个月起缴、按什么基数缴，最好有书面答案，入职后也要核对记录。',
    ask: '社保和公积金是从入职当月还是转正后才开始缴？由哪家公司缴、按什么基数？能不能写进劳动合同或录用通知？',
  },
  {
    id: 'vague-pay', severity: 'medium', category: '薪资',
    title: '薪资写得比较模糊',
    pattern: /综合薪资|综合工资|薪资面议|工资面议|多劳多得|上不封顶|收入不封顶|月入过万|轻松月入|高额提成|提成上不封顶|纯提成|无底薪/,
    ignoreIf: /固定工资.{0,8}\d|固定底薪.{0,8}\d|基本工资.{0,8}\d|无责底薪.{0,8}\d/,
    why: '“综合薪资”“上不封顶”“月入过万”不是固定工资承诺。如果文案只说最高可能收入，却不说固定部分和提成规则，实际到手可能差很多。',
    ask: '固定工资是多少，绩效或提成怎么算？正常出勤一个月、业绩一般时，税前和到手大概是多少？',
  },
  {
    id: 'long-hours', severity: 'medium', category: '工时',
    title: '工时或休假安排写得偏紧',
    pattern: /单休|大小周|月休[1-4]天|一周六天|每周六天|做六休一|996|早十晚十|经常加班|能接受加班|加班文化|倒班|夜班/,
    ignoreIf: /^$/,
    why: '单休、大小周或长期晚班不只是“辛苦一点”，会直接影响休息、健康和时薪。文案里的“弹性”“能接受加班”也需要问清实际怎么排。',
    ask: '团队通常几点下班，每周休几天？忙季一般持续多久，加班费或调休怎么安排？',
  },
  {
    id: 'vague-role', severity: 'medium', category: '岗位内容',
    title: '岗位名称或工作内容可能比较模糊',
    pattern: /无需经验|经验不限|零基础|小白可做|包教包会|储备干部|管理培训生|管培生|运营助理|课程顾问|健康顾问|市场专员|推广专员|销售代表/,
    ignoreIf: /^$/,
    why: '有些岗位名字听起来偏运营或管培，实际工作可能是销售、地推、拉新或客户开发。岗位名称本身不是问题，关键是要把每天具体做什么问清。',
    ask: '这个岗位每天具体负责什么？业绩怎么考核，需不需要自己找客户、拉新或垫付费用？',
  },
  {
    id: 'high-pay-low-bar', severity: 'medium', category: '薪资',
    title: '低门槛与高收入同时出现',
    pattern: /(?:无需经验|经验不限|学历不限|零基础|小白).{0,36}(?:月入过万|过万|高薪|年薪|日结)|(?:月入过万|高薪|日结).{0,36}(?:无需经验|经验不限|学历不限|零基础|小白)/,
    ignoreIf: /^$/,
    why: '“零基础也能月入过万”常见的另一面是强销售、强加班、先交钱，或者收入高度依赖提成。不是一定不真实，但值得把工资构成和考核方式问到底。',
    ask: '新人前三个月平均实际到手是多少？底薪和提成比例怎样？如果业绩不达标会怎样？',
  },
  {
    id: 'noncompete', severity: 'low', category: '离职约束',
    title: '竞业、服务期或违约金约定',
    pattern: /竞业限制|竞业协议|服务期|违约金|赔偿培训费|自费培训|考证费|证书押金/,
    ignoreIf: /^$/,
    why: '竞业限制、服务期和违约金不是每个人都适用，但一旦签了，可能影响之后换工作。重点看适用范围、期限、补偿和启动条件。',
    ask: '这个岗位要签竞业限制或服务期协议吗？期限、范围、补偿和什么情况下要赔钱？',
  },
  {
    id: 'pressure', severity: 'low', category: '招聘节奏',
    title: '催促当场决定的表达',
    pattern: /名额有限|机会难得|今天.{0,8}(?:决定|报名|面试)|必须.{0,8}(?:今天|当场)|先到先得|过期不候|招满即止/,
    ignoreIf: /^$/,
    why: '越是被催着“今天定、名额有限”，越适合慢一点。真正可靠的岗位通常经得起你回去想一晚，也经得起你把条件问清。',
    ask: '我回去考虑一下，最晚什么时候回复？能不能先把岗位条件用文字发我一份？',
  },
  {
    id: 'personal-pay', severity: 'medium', category: '薪资',
    title: '由个人账户收款或发薪',
    pattern: /微信转账|支付宝转账|个人账户.{0,6}(?:发薪|转账|收款)|私人账户.{0,6}(?:发薪|转账|收款)|现金发放/,
    ignoreIf: /^$/,
    why: '合同公司、工资发放方和收款账户最好能对上。“用个人微信转工资”会增加之后确认劳动关系与工资数额的难度。',
    ask: '工资、报销和补贴由哪家公司、什么账户发放？会不会写进合同或工资条？',
  },
];

const MISSING_TOPICS = [
  { id: 'fixed-pay', label: '固定工资', test: /(?:固定工资|固定底薪|基本工资|无责底薪|月薪|底薪).{0,10}\d{3,}|\d{3,}.{0,6}元/ },
  { id: 'insurance', label: '社保公积金', test: /社保|五险|公积金/ },
  { id: 'hours', label: '工作时间与休假', test: /双休|单休|大小周|工作时间|上班时间|小时|排班|轮休|休息日/ },
  { id: 'employer', label: '签约主体', test: /有限公司|集团|签约主体|劳动合同主体/ },
  { id: 'probation', label: '试用期与转正', test: /试用期|转正|实习期/ },
  { id: 'duties', label: '具体工作内容', test: /工作内容|岗位职责|负责.{0,12}(?:工作|业务)|日常负责/ },
  { id: 'location', label: '工作地点', test: /工作地点|办公地点|上班地址|公司地址|地址[:：]?/ },
];

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

function splitSentences(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .split(/(?<=[。！？!?；;\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

export function analyzeJobCopy(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { provided: false, length: 0, findings: [], missingTopics: [], summary: '这次没有提供招聘文案；复查只按公开资料判断，面谈卡会聚焦公开核验里没查清的地方。' };
  }
  const sentences = splitSentences(text);
  const findings = [];
  for (const rule of RULES) {
    let hit = null;
    for (const sentence of sentences) {
      const match = sentence.match(rule.pattern);
      if (!match) continue;
      if (rule.ignoreIf && rule.ignoreIf.test(sentence)) continue;
      hit = { quote: sentence.slice(0, 180), matched: match[0] };
      break;
    }
    if (hit) findings.push({ id: rule.id, severity: rule.severity, category: rule.category, title: rule.title, why: rule.why, ask: rule.ask, ...hit });
  }
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const missingTopics = MISSING_TOPICS.filter((t) => !t.test.test(text)).map(({ id, label }) => ({ id, label }));
  const high = findings.filter((f) => f.severity === 'high').length;
  const medium = findings.filter((f) => f.severity === 'medium').length;
  const summary = findings.length
    ? `从这段文案里发现了 ${findings.length} 处值得先问清的地方${high ? `，其中 ${high} 处需要先停下来确认` : ''}${!high && medium ? `，其中 ${medium} 处需要多问几句` : ''}。这只是文字线索，不代表对方一定有问题。`
    : '这段文案里没有命中明显的高风险话术。不过“文案没写”不等于“实际不会发生”，仍需用面谈卡把关键条件问清。';
  return { provided: true, length: text.length, findings, missingTopics, summary };
}

export function topFindings(analysis, limit = 4) {
  return [...(analysis?.findings || [])].slice(0, limit);
}
