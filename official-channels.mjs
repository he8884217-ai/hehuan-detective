/**
 * 官方核验入口（按权威性与核验优先级排序）。
 * 只提供公开入口，不代填验证码、不绕过访问校验。
 */
export const OFFICIAL_CHANNELS = [
  {
    id: 'gsxt',
    rank: 1,
    authority: '国家市场监督管理总局',
    name: '国家企业信用信息公示系统',
    url: 'https://www.gsxt.gov.cn/index.html',
    badge: '工商登记 · 最优先',
    needCheck: '经营状态、统一社会信用代码、法定代表人、注册资本、成立日期、经营异常、严重违法失信名单，以及企业年报里的参保人数。',
    tip: '打开后输入公司全称或统一社会信用代码；经营状态和基础登记以这里最权威。',
  },
  {
    id: 'zxgk',
    rank: 2,
    authority: '最高人民法院',
    name: '中国执行信息公开网',
    url: 'https://zxgk.court.gov.cn/',
    badge: '执行与失信',
    needCheck: '被执行人、失信被执行人、限制高消费记录。',
    tip: '打开后进入“综合查询被执行人”或“失信被执行人”，按提示输入公司全称、统一社会信用代码及验证码。',
  },
  {
    id: 'creditchina',
    rank: 3,
    authority: '国家发展改革委等',
    name: '信用中国',
    url: 'https://www.creditchina.gov.cn/',
    badge: '信用与处罚',
    needCheck: '行政处罚、严重失信主体名单、信用修复等公开信用信息。',
    tip: '打开后搜索公司全称或统一社会信用代码；行政处罚与信用记录可作为补充核验。',
  },
  {
    id: 'wenshu',
    rank: 4,
    authority: '最高人民法院',
    name: '中国裁判文书网',
    url: 'https://wenshu.court.gov.cn/',
    badge: '公开裁判文书',
    needCheck: '劳动争议、合同纠纷等公开裁判文书；覆盖有限，查不到不等于没有。',
    tip: '打开后搜索公司全称；部分文书可能未公开或查询需要登录，请以实际查询结果为准。',
  },
];

/**
 * 哪些地方小程序不能替用户完成、需要自己到官方渠道查。
 */
export const OFFICIAL_SELF_CHECK = [
  {
    key: 'status',
    label: '经营状态',
    channel: '国家企业信用信息公示系统',
    why: '官方系统有动态访问校验。若自动摘要没有带出经营状态，需要你打开官方页面核对“存续/在业”还是“注销/吊销”等。',
  },
  {
    key: 'judicial',
    label: '被执行人 / 失信被执行人 / 限制消费',
    channel: '中国执行信息公开网',
    why: '当前程序只能从公开报道里找风险线索，不能代替法院查询；有没有正式执行或失信记录，以官网按公司名称/信用代码查到的结果为准。',
  },
  {
    key: 'penalty',
    label: '行政处罚 / 经营异常 / 严重违法失信',
    channel: '国家企业信用信息公示系统、信用中国',
    why: '这些可能需要验证码或按地区查询，当前自动摘要不一定覆盖；如你看到过相关记录，请点对应资料的“我来补充”。',
  },
  {
    key: 'insured',
    label: '参保人数',
    channel: '国家企业信用信息公示系统 → 企业年报 → 社保信息',
    why: '第三方摘要可能不是最新年度。官方年报也不一定公示参保人数；查不到时可以留问号，或把官方年报数字补进来。',
  },
  {
    key: 'basic',
    label: '基础工商资料',
    channel: '国家企业信用信息公示系统',
    why: '统一社会信用代码、法定代表人、注册资本、成立日期等，当前来自公开搜索摘要；正式签约前请以官方登记或营业执照原文核对。',
  },
];

export function sortedOfficialChannels() {
  return [...OFFICIAL_CHANNELS].sort((a, b) => a.rank - b.rank);
}
