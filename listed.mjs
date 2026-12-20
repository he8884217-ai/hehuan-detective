/**
 * A 股上市公司公开资料补充。
 *
 * 只用公开可访问的“公司概况”页面数据和名称检索，不登录、不绕过验证。
 * 这些是上市公司公开披露口径，不等同于国家企业信用信息公示系统的实时登记原文。
 * 关键提醒：接口里的 EMP_NUM 是员工总数，不是“参保人数”，两者不能混用。
 */

const SUGGEST_ENDPOINT = 'https://searchapi.eastmoney.com/api/suggest/get';
const PROFILE_ENDPOINT = 'https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax';
const SUGGEST_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const REGION_PREFIX = /^(?:北京|上海|天津|重庆|河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾|内蒙古|广西|西藏|宁夏|新疆|香港|澳门|深圳|广州|杭州|南京|成都|武汉|西安|大连|青岛|宁波|厦门|苏州)/;
const COMPANY_SUFFIX = /(?:集团)?(?:股份有限公司|有限责任公司|有限公司)$/;
const cache = new Map();

function normalize(value) {
  return String(value || '').normalize('NFKC').replace(/[\s·•()（）【】\[\]]/g, '').toLowerCase();
}

function cleanName(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, '').replace(/[·•()（）【】\[\]]/g, '');
}

/** 从全称猜短的 A 股简称：去掉地区/公司后缀，再从长到短试前缀。 */
export function listedAliases(name) {
  const cleaned = cleanName(name);
  if (!cleaned) return [];
  const core = cleaned.replace(COMPANY_SUFFIX, '');
  const noRegion = core.replace(REGION_PREFIX, '');
  const bases = [];
  // 去掉地区后的核心太短（如“电气”）会匹配到很多不相干公司，此时先试带地区的全称核心。
  if (noRegion !== core && noRegion.length >= 3) bases.push(noRegion);
  bases.push(core);
  const aliases = [];
  for (const base of bases) {
    for (let len = Math.min(base.length, 8); len >= 2; len -= 1) {
      const alias = base.slice(0, len);
      if (!aliases.includes(alias)) aliases.push(alias);
    }
  }
  return aliases;
}

async function fetchJson(url, timeoutMs = 9000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': UA, Referer: 'https://emweb.securities.eastmoney.com/' },
  });
  if (!res.ok) throw new Error(`eastmoney status ${res.status}`);
  return res.json();
}

async function suggest(alias) {
  const url = `${SUGGEST_ENDPOINT}?input=${encodeURIComponent(alias)}&type=14&token=${SUGGEST_TOKEN}&count=8`;
  const data = await fetchJson(url, 7000);
  const rows = data?.QuotationCodeTable?.Data || [];
  return rows.filter((x) => x.Classify === 'AStock' && ['0', '1'].includes(String(x.MktNum)));
}

async function resolveProfile(name) {
  const target = normalize(name);
  const aliases = listedAliases(name);
  let profileTries = 0;
  const triedCodes = new Set();
  for (const alias of aliases) {
    let rows;
    try {
      rows = await suggest(alias);
    } catch {
      continue;
    }
    for (const row of rows.slice(0, 6)) {
      if (triedCodes.has(row.Code)) continue;
      triedCodes.add(row.Code);
      if (profileTries >= 6) return null;
      profileTries += 1;
      const market = row.MktNum === '1' ? 'SH' : 'SZ';
      try {
        const profile = await fetchJson(`${PROFILE_ENDPOINT}?code=${market}${row.Code}`, 9000);
        const jb = profile?.jbzl?.[0];
        if (!jb?.ORG_NAME || normalize(jb.ORG_NAME) !== target) continue;
        return { jb, fx: profile?.fxxg?.[0] || {}, code: row.Code, market };
      } catch {
        continue;
      }
    }
  }
  return null;
}

/** 纯函数：把东方财富公司概况转成内部字段结构（便于测试）。 */
export function buildListedFacts(profile) {
  const jb = profile?.jb || {};
  const fx = profile?.fx || {};
  const code = profile?.code || '';
  const market = profile?.market || '';
  if (!jb.ORG_NAME) return [];
  const url = `https://emweb.securities.eastmoney.com/pc_hsf10/pages/index.html?type=web&code=${market}${code}#/gsgk`;
  const evidence = (quote) => ({
    title: `东方财富 · 公司概况（${jb.ORG_NAME}）`,
    source: '东方财富公开公司资料（A股）',
    url,
    quote: String(quote || '').slice(0, 180),
  });
  const make = (key, label, value, display, note = '') => ({
    key, label, value, display, found: value !== null && value !== undefined && value !== '',
    evidence: [evidence(`${jb.ORG_NAME}；${label}：${display || value}`)], note,
    conflict: /不一致/.test(note),
  });
  const facts = [];
  if (jb.REG_NUM) facts.push(make('creditCode', '统一社会信用代码', String(jb.REG_NUM).toUpperCase(), String(jb.REG_NUM).toUpperCase()));
  if (jb.LEGAL_PERSON) facts.push(make('legalRepresentative', '法定代表人', String(jb.LEGAL_PERSON), String(jb.LEGAL_PERSON)));
  if (jb.REG_CAPITAL !== null && jb.REG_CAPITAL !== undefined && jb.REG_CAPITAL !== '') {
    const cap = `${jb.REG_CAPITAL}万元`;
    facts.push(make('registeredCapital', '注册资本', cap, cap, '来自A股公开公司概况，与工商登记口径可能存在时间差'));
  }
  const foundDate = String(fx.FOUND_DATE || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(foundDate)) facts.push(make('foundedAt', '成立日期', foundDate, foundDate));
  if (jb.ORG_NAME) facts.push(make('status', '经营状态', 'normal', '存续（A股上市公司）', '依据公司仍作为A股主体披露；不等同于工商登记实时状态'));
  if (jb.EMP_NUM !== null && jb.EMP_NUM !== undefined && jb.EMP_NUM !== '') {
    facts.push(make('employeeCount', '员工人数', Number(jb.EMP_NUM), `${Number(jb.EMP_NUM).toLocaleString('zh-CN')} 人`, '这是公开资料里的员工总数，不是参保人数；参保人数仍需另行核验'));
  }
  return facts;
}

/** 根据公司全称尝试获取 A 股公开资料；不是 A 股公司或匹配不到时返回 null。 */
export async function fetchListedFacts(name) {
  const key = normalize(name);
  if (!key) return null;
  if (!cache.has(key)) cache.set(key, resolveProfile(name).catch(() => null));
  const profile = await cache.get(key);
  if (!profile) return null;
  const facts = buildListedFacts(profile);
  return facts.length ? { facts, code: profile.code, market: profile.market, orgName: profile.jb.ORG_NAME } : null;
}

export function clearListedCache() {
  cache.clear();
}
