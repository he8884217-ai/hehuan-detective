/**
 * 合欢歡の侦探所 · 自动公开检索（第一步）
 *
 * 说明：这里只请求公开搜索结果页，不登录、不绕过验证码。
 * 返回的是公开搜索结果里的摘要线索，不等同于官方登记原文，UI 会明确标注。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchListedFacts } from './listed.mjs';
import { aiConfigured, aiSearchCandidates, aiLookupCompany, deepseekSearchConfigured, deepseekWebSearch } from './ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'search-cache.json');
const HEALTH_FILE = path.join(CACHE_DIR, 'provider-health.json');
const ENDPOINT = 'https://www.so.com/s?q=';
const MOBILE_ENDPOINT = 'https://m.so.com/s?q=';
const BAIDU_MOBILE_ENDPOINT = 'https://m.baidu.com/s?word=';
const BAIDU_DESKTOP_ENDPOINT = 'https://www.baidu.com/s?wd=';
const TOUTIAO_ENDPOINT = 'https://so.toutiao.com/search?keyword=';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const cache = new Map();
const TTL = 6 * 60 * 60 * 1000;
const STALE_TTL = 7 * 24 * 60 * 60 * 1000;
const health = new Map();
const lastHit = new Map();
try {
  const saved = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  for (const [key, entry] of Object.entries(saved || {})) {
    if (entry && Date.now() - entry.at < STALE_TTL && Array.isArray(entry.results)) cache.set(key, entry);
  }
} catch { /* 首次运行或缓存损坏时忽略 */ }
try {
  const savedHealth = JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8'));
  for (const [host, entry] of Object.entries(savedHealth || {})) {
    if (entry?.until > Date.now()) health.set(host, entry);
  }
} catch { /* ignore */ }

function persistCache() {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(Object.fromEntries(cache), null, 0));
  } catch { /* 缓存失败不阻断查询 */ }
}

function persistHealth() {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(HEALTH_FILE, JSON.stringify(Object.fromEntries(health), null, 0));
  } catch { /* ignore */ }
}

function markCooling(host, ms, reason) {
  health.set(host, { until: Date.now() + ms, reason, at: Date.now() });
  persistHealth();
}

function clearCooling(host) {
  if (health.delete(host)) persistHealth();
}

function staleCache(query, relevanceKey) {
  const entry = cache.get(query);
  if (!entry || Date.now() - entry.at > STALE_TTL) return null;
  if (relevanceKey && !entry.results.some((r) => normCompany(`${r.title}${r.compact || r.text}`).includes(relevanceKey))) return null;
  const copy = entry.results.map((r) => ({ ...r }));
  Object.defineProperty(copy, 'stale', { value: true, enumerable: false });
  copy.cachedAt = entry.at;
  return copy;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(text) {
  const named = { nbsp: ' ', ensp: ' ', emsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ldquo: '“', rdquo: '”', mdash: '—', hellip: '…', middot: '·' };
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m);
}

export function stripHtml(html) {
  return decodeEntities(String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 把公司名规范化用于比较：全角转半角、去空格和括号等标点。 */
export function normCompany(value, { keepParens = false } = {}) {
  let s = String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  if (keepParens) return s;
  return s.replace(/[（）()·•.,，。:：;；\-—_/\\]/g, '');
}

/** 边界感知的“本体名称”匹配辅助：目标名前紧贴其他汉字时视为更长名称（子公司）。 */
const PREV_HAN = /[\u4e00-\u9fa5]/;
const PREV_OK = new Set('是的了在由为称和与及或把将对从向到条名家个网讯据点被其该名为显示'.split(''));
// 公司名的行政区划前缀：前缀 + 本体全称 = 子公司（如“厦门市万科企业股份有限公司”）。
const REGION_NAMES = new Set([
  '中国', '内地', '大陆', '北京', '上海', '天津', '重庆', '河北', '山西', '辽宁', '吉林', '黑龙江',
  '江苏', '浙江', '安徽', '福建', '江西', '山东', '河南', '湖北', '湖南', '广东', '海南', '四川',
  '贵州', '云南', '陕西', '甘肃', '青海', '内蒙古', '广西', '西藏', '宁夏', '新疆', '香港', '澳门',
  '厦门', '深圳', '广州', '成都', '杭州', '南京', '武汉', '西安', '苏州', '东莞', '佛山', '宁波',
  '青岛', '无锡', '合肥', '郑州', '长沙', '福州', '昆山', '温州', '绍兴', '嘉兴', '金华', '台州',
  '南通', '常州', '徐州', '烟台', '泉州', '石家庄', '哈尔滨', '长春', '沈阳', '大连', '昆明',
  '南昌', '贵阳', '南宁', '海口', '兰州', '太原', '珠海', '中山', '惠州', '义乌', '临沂', '潍坊',
  '淄博', '洛阳', '襄阳', '宜昌', '岳阳', '常德', '佛山', '株洲', '泉州', '漳州', '莆田', '宁德',
]);
const REGION_SUFFIX = /[市省县区州盟旗镇乡]$/;

function ownNameIndex(hay, targetKey) {
  if (!targetKey) return -1;
  let idx = hay.indexOf(targetKey);
  while (idx !== -1) {
    // 目标名前面紧贴的连续汉字（最多 6 个）：若以行政区划开头/结尾，视为子公司前缀；
    // 以“这是/称为/由”等虚词结尾，或品牌词（企查查/天眼查/强邦新材）结尾，仍算本体。
    const run = (idx > 0 ? hay.slice(0, idx).match(/[\u4e00-\u9fa5]{1,6}$/) : null)?.[0] || '';
    let subsidiary = false;
    for (let len = 2; len <= 4 && len <= run.length && !subsidiary; len += 1) {
      if (REGION_NAMES.has(run.slice(-len))) subsidiary = true;
    }
    if (!subsidiary && run.length >= 2 && run.length <= 4 && REGION_SUFFIX.test(run)) subsidiary = true;
    if (!subsidiary && (!run || !PREV_HAN.test(run.slice(-1)) || PREV_OK.has(run.slice(-1)))) return idx;
    if (subsidiary && PREV_OK.has(run.slice(-1))) subsidiary = false;
    if (!subsidiary) return idx;
    idx = hay.indexOf(targetKey, idx + 1);
  }
  return -1;
}

/** 文本里是否出现“本体全称”：如“厦门万科企业股份有限公司”不会算作“万科企业股份有限公司”。 */
export function boundaryIncludes(hay, targetKey) {
  return ownNameIndex(String(hay || ''), targetKey) !== -1;
}

/** 只挖掉边界成立的本体名，保留“厦门万科企业股份有限公司”这类更长名称，供后续识别关联公司。 */
function stripOwnName(hay, targetKey) {
  let out = hay;
  for (let guard = 0; guard < 60; guard += 1) {
    const idx = ownNameIndex(out, targetKey);
    if (idx === -1) break;
    out = out.slice(0, idx) + '|' + out.slice(idx + targetKey.length);
  }
  return out;
}

function canonicalName(raw) {
  return String(raw).trim().replace(/\(/g, '（').replace(/\)/g, '）');
}

function sourceLabel(url, title = '') {
  let host = '';
  try { host = new URL(url).hostname; } catch { /* ignore */ }
  const known = String(title).match(/企查查|天眼查|爱企查|启信宝|水滴信用|信查查|亿欧数据|企商机|百度百科/);
  if (host.endsWith('toutiao.com')) return known ? `${known[0]}摘要（头条搜索）` : '头条搜索摘要';
  if (!host && known) return `${known[0]}摘要（备用搜索）`;
  if (host.endsWith('aiqicha.baidu.com')) return '爱企查公开摘要';
  if (host.endsWith('qcc.com')) return '企查查公开摘要';
  if (host.endsWith('tianyancha.com')) return '天眼查公开摘要';
  if (host.endsWith('qixin.com')) return '启信宝公开摘要';
  if (host.endsWith('xcc.cn')) return '信查查公开摘要';
  if (host.endsWith('likuso.com')) return '第三方企业信息页';
  if (host.endsWith('shuididp.cn') || host.endsWith('shuidi.cn')) return '水滴信用公开摘要';
  if (host.endsWith('baidu.com') && title.includes('百度百科')) return '百度百科摘要';
  if (host.endsWith('baidu.com')) return '百度摘要';
  if (host.endsWith('toutiao.com')) return '头条搜索摘要';
  if (/sina|163\.com|qq\.com|sohu|eastmoney|hexun/.test(host)) return '公开新闻报道';
  if (host) return host.replace(/^www\./, '');
  return '公开搜索摘要';
}

/** 解析 360 搜索结果页里的自然结果（li.res-list）。 */
export function parse360Results(html) {
  const results = [];
  const chunks = String(html).match(/<li[^>]*class="[^"]*\bres-list\b[^"]*"[^>]*>[\s\S]*?<\/li>/gi) || [];
  for (const chunk of chunks) {
    const titleHtml = (chunk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) || [])[1] || '';
    const text = stripHtml(chunk).replace(/反馈/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const title = stripHtml(titleHtml);
    if (!title || /^(相关搜索|相关软件|相关游戏|猜您关注|相关企业|其他人还搜了)/.test(title)) continue;
    const url = decodeEntities((chunk.match(/data-mdurl="([^"]+)"/i) || [])[1] || '');
    const link = decodeEntities((chunk.match(/<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"/i) || [])[1] || '');
    if (/360图片|短视频大全|相关搜索|相关软件|相关游戏|相关企业/.test(title)) continue;
    const compact = text.replace(/\s+/g, '');
    results.push({ title, text, compact, url, link, source: sourceLabel(url, title) });
  }
  return results;
}

/** 手机版 360 结果页的备用解析（www 被限频时自动切换）。 */
export function parse360MobileResults(html) {
  const results = [];
  const source = String(html);
  const marks = [...source.matchAll(/<div\b[^>]*class="[^"]*\bg-card\b[^"]*\bres-list\b[^"]*"[^>]*>/gi)];
  for (let i = 0; i < marks.length; i += 1) {
    const start = marks[i].index;
    const end = marks[i + 1]?.index ?? source.length;
    const chunk = source.slice(start, end);
    if (/mso-recommend-card|mso-rec/.test(marks[i][0])) continue;
    const titleHtml = (chunk.match(/<h3[^>]*class="[^"]*res-title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i) || [])[1] || '';
    const title = stripHtml(titleHtml);
    if (!title) continue;
    const text = stripHtml(chunk).replace(/反馈/g, ' ').replace(/\s+/g, ' ').trim();
    const url = decodeEntities((chunk.match(/data-pcurl="([^"]+)"/i) || [])[1] || '');
    const compact = text.replace(/\s+/g, '');
    results.push({ title, text, compact, url, link: url, source: sourceLabel(url, title) });
  }
  return results;
}

/** 百度手机版结果页（备用通道）。 */
export function parseBaiduMobileResults(html, base = 'https://m.baidu.com') {
  const results = [];
  const source = String(html);
  const marks = [...source.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];
  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i];
    const title = stripHtml(mark[1]).replace(/\s+/g, ' ').trim();
    if (!title || /^(相关搜索|大家还在搜|百度热搜|热点推荐)/.test(title)) continue;
    const segStart = mark.index + mark[0].length;
    const segEnd = Math.min(marks[i + 1]?.index ?? source.length, segStart + 7000);
    const segment = source.slice(segStart, segEnd);
    const text = stripHtml(segment).replace(/反馈/g, ' ').replace(/\s+/g, ' ').trim();
    const h3Href = (mark[1].match(/href="([^"]+)"/i) || [])[1] || '';
    const afterHref = (segment.match(/<a[^>]*href="([^"]+)"/i) || [])[1] || '';
    let url = decodeEntities(h3Href || afterHref);
    if (url.startsWith('/')) url = `${base}${url}`;
    const snippet = text.slice(0, 500);
    if (!snippet) continue;
    results.push({ title, text: snippet, compact: snippet.replace(/\s+/g, ''), url, link: url, source: sourceLabel(url, title) });
  }
  return results;
}

/** 头条搜索（备用通道；以资讯/风险报道类结果为主）。 */
export function parseToutiaoResults(html) {
  const results = [];
  const source = String(html);
  const marks = [...source.matchAll(/<div\b[^>]*class="[^"]*\bresult-content\b[^"]*"[^>]*>/gi)];
  for (let i = 0; i < marks.length; i += 1) {
    const start = marks[i].index;
    const end = marks[i + 1]?.index ?? source.length;
    const chunk = source.slice(start, end);
    const titleHtml = (chunk.match(/<[^>]+class="[^"]*l-card-title[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1]
      || (chunk.match(/<[^>]+class="[^"]*l-card-title[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || [])[1]
      || '';
    const title = stripHtml(titleHtml).replace(/\s+/g, ' ').trim();
    if (!title || /^(大家都在搜|相关搜索)/.test(title)) continue;
    const text = stripHtml(chunk).replace(/\s+/g, ' ').trim();
    const href = decodeEntities((chunk.match(/<a[^>]*href="([^"]+)"/i) || [])[1] || '');
    let url = href;
    if (href.startsWith('/')) url = `https://so.toutiao.com${href}`;
    const snippet = text.slice(0, 600);
    results.push({ title, text: snippet, compact: snippet.replace(/\s+/g, ''), url, link: url, source: sourceLabel(url, title) });
  }
  return results;
}

async function fetch360(query) {
  const firstToken = String(query).trim().split(/\s+/)[0].replace(/^["“]|["”]$/g, '');
  const relevanceKey = normCompany(firstToken);
  const isRelevant = (results) => !relevanceKey || results.some((r) => normCompany(`${r.title}${r.compact || r.text}`).includes(relevanceKey));
  const cached = cache.get(query);
  if (cached && Date.now() - cached.at < TTL && isRelevant(cached.results)) return cached.results;
  let lastErr;
  const routes = [
    { url: ENDPOINT + encodeURIComponent(query), ua: UA, parse: parse360Results },
    { url: MOBILE_ENDPOINT + encodeURIComponent(query), ua: MOBILE_UA, parse: parse360MobileResults },
    { url: TOUTIAO_ENDPOINT + encodeURIComponent(query), ua: ANDROID_UA, altUa: MOBILE_UA, parse: parseToutiaoResults },
    { url: BAIDU_MOBILE_ENDPOINT + encodeURIComponent(query), ua: ANDROID_UA, altUa: UA, parse: parseBaiduMobileResults },
    { url: BAIDU_DESKTOP_ENDPOINT + encodeURIComponent(query), ua: UA, parse: (html) => parseBaiduMobileResults(html, 'https://www.baidu.com') },
  ];
  for (const route of routes) {
    const host = new URL(route.url).host;
    if ((health.get(host)?.until || 0) > Date.now()) {
      if (process.env.DEBUG_SEARCH) console.error('[search cooldown]', host, 'skip until', new Date(health.get(host).until).toISOString());
      continue;
    }
    let routeErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        // 同一站点两次请求至少间隔 600ms，避免连续请求触发限频。
        const gap = 600 - (Date.now() - (lastHit.get(host) || 0));
        if (gap > 0) await sleep(gap);
        lastHit.set(host, Date.now());
        const res = await fetch(route.url, {
          signal: AbortSignal.timeout(18000),
          headers: { 'User-Agent': attempt > 0 && route.altUa ? route.altUa : route.ua, 'Accept-Language': 'zh-CN,zh;q=0.9' },
        });
        if (!res.ok) throw new Error(`search status ${res.status}`);
        const html = await res.text();
        const results = route.parse(html);
        if (!results.length) {
          if (/验证|安全|访问频繁|captcha|访问异常/i.test(html.slice(0, 5000))) throw new Error('搜索服务暂时需要验证');
          throw new Error('没有解析到搜索结果');
        }
        if (!isRelevant(results)) throw new Error('备用搜索结果与查询不相关');
        cache.set(query, { at: Date.now(), results });
        persistCache();
        clearCooling(host);
        return results;
      } catch (err) {
        routeErr = err;
        lastErr = err;
        if (process.env.DEBUG_SEARCH) console.error('[search route]', host, err.message);
        if (/需要验证|captcha|访问异常/i.test(err.message) && !route.altUa) break;
        if (attempt === 0) await sleep(500);
      }
    }
    // 单站失败后进入冷却：360 这类验证码站点冷却更久，备用站点短一些。
    const cooldownMs = host.endsWith('so.com') ? 15 * 60 * 1000 : host.endsWith('baidu.com') ? 4 * 60 * 1000 : 90 * 1000;
    markCooling(host, cooldownMs, routeErr?.message || '暂时不可用');
  }
  // 免费通道全挂时，先用当前配置的 DeepSeek API Key 调 DeepSeek Search API（若配置的是 DeepSeek）。
  if (deepseekSearchConfigured()) {
    const dsResults = await deepseekWebSearch(query).catch(() => null);
    if (dsResults?.length && isRelevant(dsResults)) {
      cache.set(query, { at: Date.now(), results: dsResults });
      persistCache();
      return dsResults;
    }
  }
  // 仍失败时，回退到本机上一次成功的缓存（最多 7 天），不让页面直接出错。
  const stale = staleCache(query, relevanceKey);
  if (stale) return stale;
  if (!lastErr) lastErr = new Error('所有免费搜索通道暂时都在验证或限频，请稍后重试。');
  throw lastErr;
}

/** 供第二关等模块复用同一个免费公开搜索入口。 */
export async function searchPublicWeb(query) {
  return fetch360(query);
}

const SUFFIX = /(?:股份有限公司|有限责任公司|有限公司)/;
const COMPANY_RE = /[\u4e00-\u9fa5A-Za-z0-9（）()·]{2,40}?(?:股份有限公司|有限责任公司|有限公司)/g;
  const LEAD_NOISE = /^(?:(?:注册名称|企业名称|公司名称|工商名称|企业别名|简称|曾用名|他（她）在|他\(她\)在|他在|她在|我在|就职于|任职于|工作于|母公司|全资子公司|控股股东|大股东|股东\d*|法定代表人|最终受益人|疑似实际控制人|受益所有人|旗下|其中|包括|以及|以及其|其|由|为|是|系|该公司|公司|简介|关于|联系|访问|查询|被告|原告|申请人|被申请人|想了解|法律诉讼等|法律诉讼|诉讼等|行政处罚等|经营异常等|被执行人|失信等|开庭公告等|立案信息|法院公告|风险信息|招聘信息|工资待遇|天眼查|企查查|爱企查|启信宝|水滴信用|百度百科|百科|ofo小黄车|小黄车|ofo)[：:\s]*)+/;

function cleanRawName(raw) {
  let s = raw.replace(LEAD_NOISE, '').trim();
  if (s.length > 36) s = s.slice(-36).replace(/^[^（）()·A-Za-z0-9\u4e00-\u9fa5]+/, '');
  return canonicalName(s);
}

/** 从搜索结果标题/摘要中找可能的公司主体。 */
export function findCandidates(results, query) {
  const keyword = normCompany(String(query).replace(/(?:股份有限公司|有限责任公司|有限公司|集团|公司)$/g, ''));
  if (keyword.length < 2) return [];
  const map = new Map();
  const add = (raw, weight, result) => {
    const name = cleanRawName(raw);
    if (!SUFFIX.test(name) || name.length < 5) return;
    if (/关联公司|关联企业|母公司|子公司|旗下/.test(name)) return;
    const key = normCompany(name);
    if (!key.includes(keyword)) return;
    // 精确全称也要保留：否则「招商银行」这类查询会只剩“注册名称招商银行股份有限公司”之类脏候选。
    if (key.indexOf(keyword) > 6) return;
    if (key.split(keyword).length > 2) return;
    if (!map.has(key)) map.set(key, { name, key, score: 0, evidence: [] });
    const item = map.get(key);
    item.score += weight;
    if (item.evidence.length < 3 && !item.evidence.some((e) => e.title === result.title)) {
      item.evidence.push({ title: result.title, snippet: result.text.slice(0, 300), source: result.source, url: result.url });
    }
  };
  for (const result of results) {
    if (normCompany(result.title) === normCompany(query)) continue;
    const titleMatches = result.title.replace(/\s+/g, '').match(COMPANY_RE) || [];
    for (const raw of titleMatches) add(raw, 8, result);
    // 摘要按标点切句，只接受出现在句首的公司名，避免把“母公司为……”整段当前缀。
    const pieces = result.text.split(/[。；;，,、.\n|｜]+/);
    for (const piece of pieces) {
      const trimmed = piece.replace(/\s+/g, '').trim();
      const lead = (trimmed.match(/^.{0,28}?(?=股份有限公司|有限责任公司|有限公司)/) || [null])[0];
      if (!lead) continue;
      const m = trimmed.match(/^([\u4e00-\u9fa5A-Za-z0-9（）()·]{2,40}?(?:股份有限公司|有限责任公司|有限公司))/);
      if (m) add(m[1], 1, result);
    }
  }
  return [...map.values()]
    .filter((x) => x.score >= 4)
    // 同一品牌下，集团/主体层面通常以“股份有限公司”出现，优先展示，避免用户误选子公司。
    .sort((a, b) => (b.score + (/股份有限公司$/.test(b.name) ? 20 : 0)) - (a.score + (/股份有限公司$/.test(a.name) ? 20 : 0)) || a.name.length - b.name.length)
    .slice(0, 8)
    .map(({ key, ...rest }) => rest);
}

function titleSubjectMatches(title, target) {
  const t = normCompany(target);
  const first = title.split(/\s+-\s+|－|—|\s+–\s+/)[0];
  const n = normCompany(first);
  // 边界感知：n 以目标名开头（等价于前面无字）或 n 中本体名前没有紧贴汉字。
  // “厦门市万科企业股份有限公司”包含“万科企业股份有限公司”，但前缀紧贴汉字 → 子公司，不算本体。
  return n === t || boundaryIncludes(n, t);
}

function pickEvidence(results, target) {
  const targetKey = normCompany(target);
  // 注意：亿欧数据等历史库常保留旧法人/旧注册资本，不参与“标题简称 + 正文全称”的宽松兜底。
  const businessSource = /企查查|天眼查|爱企查|启信宝|水滴信用|信查查|工商信息|企业名称|公司全称|注册名称|企业年报信息/;
  return results.filter((r) => {
    if (titleSubjectMatches(r.title, target)) return true;
    // 部分企业信息页会先用品牌简称做标题（如“强邦新材 - 企查查”），
    // 正文摘要里才出现完整公司名。只要来源是明确的企业信息页且正文含完整全称，也采信。
    if (!businessSource.test(`${r.source || ''} ${r.title || ''}`)) return false;
    if (/合作伙伴|主要人员|股东|商标|招聘|诉讼|开庭/.test(r.title || '')) return false;
    const bodyText = r.compact || `${r.title || ''}${r.text || ''}`;
    if (!boundaryIncludes(normCompany(bodyText), targetKey)) return false;
    // 只采信“一个主体”的摘要：若同一段里还列出另一家“有限公司”，
    // 字段可能属于关联公司（例如“米哈游 - 企查查”会列出米哈游天命），不参与宽松兜底。
    const bodyWithoutTarget = stripOwnName(normCompany(bodyText), targetKey);
    const otherCompanies = new Set([...bodyWithoutTarget.matchAll(COMPANY_RE)]
      .map((m) => normCompany(m[0]))
      .filter(Boolean));
    return otherCompanies.size === 0;
  });
}

function firstValue(texts, regex) {
  for (const item of texts) {
    const m = item.text.match(regex);
    if (m) return { value: m[1], evidence: item };
  }
  return null;
}

function firstFull(texts, regex) {
  for (const item of texts) {
    const m = item.text.match(regex);
    if (m) return { value: m[0], evidence: item };
  }
  return null;
}

function allValues(texts, regex) {
  const out = [];
  for (const item of texts) {
    let m;
    const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
    while ((m = re.exec(item.text))) if (m[1]) out.push({ value: m[1], unit: m[2] || '', evidence: item });
  }
  return out;
}

function normalizeDate(v) {
  const m = String(v).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : v;
}

function normalizeStatus(v) {
  const x = String(v);
  if (/存续|在业|开业|在册|在营|正常/.test(x)) return 'normal';
  if (/注销|吊销|撤销|停业|清算|歇业/.test(x)) return 'abnormal';
  return 'unknown';
}

function sourceRank(source = '') {
  if (/爱企查/.test(source)) return 0;
  if (/企查查/.test(source)) return 1;
  if (/天眼查/.test(source)) return 2;
  if (/水滴信用|信查查|启信宝/.test(source)) return 3;
  return 4;
}

function chooseBySupport(matches) {
  const groups = new Map();
  for (const m of matches) {
    const key = String(m.value).toLowerCase();
    if (!groups.has(key)) groups.set(key, { value: m.value, count: 0, evidence: m.evidence, sourceRank: sourceRank(m.evidence?.source) });
    const g = groups.get(key);
    g.count += 1;
    g.sourceRank = Math.min(g.sourceRank, sourceRank(m.evidence?.source));
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.sourceRank - b.sourceRank);
}

function field(key, label, rawValue, display, evidence, note = '') {
  return {
    key, label, value: rawValue ?? null, display: display ?? (rawValue ? String(rawValue) : '暂未查到'),
    found: rawValue !== null && rawValue !== undefined && rawValue !== '',
    evidence: evidence ? [{ title: evidence.title, source: evidence.source, url: evidence.url, quote: evidence.text.slice(0, 180) }] : [],
    note,
    conflict: /不同来源不一致|另有公开来源/.test(note),
  };
}

export function extractFacts(name, results) {
  const ownAll = pickEvidence(results, name);
  // 备用搜索（头条/百度等）的普通资讯结果很容易混入其他公司的名字或旧数据；
  // 字段提取只接受明确来自企业信息页（企查查/天眼查/爱企查等）的结果。
  const BUSINESS_EVIDENCE = /企查查|天眼查|爱企查|启信宝|水滴信用|信查查|亿欧数据|工商信息|企业名称|公司全称|注册名称|企业年报信息/;
  const own = ownAll
    .filter((r) => BUSINESS_EVIDENCE.test(r.source || '') || BUSINESS_EVIDENCE.test(r.title || ''))
    .sort((a, b) => sourceRank(a.source) - sourceRank(b.source));
  const texts = own.map((r) => ({
    title: r.title,
    // 去掉排版用的空格与括号，兼容“[注册资本]31,716.6663(万人民币)”等网页排版。
    text: `${r.title}${r.compact || r.text.replace(/\s+/g, '')}`.replace(/[\[\]【】（）()\s]/g, ''),
    source: r.source,
    url: r.url,
  }));
  const code = firstValue(texts, /统一社会信用代码(?:为|是|[:：\s])*([0-9A-HJ-NPQRTUWXY]{18})/i);
  const regNo = firstValue(texts, /(?:工商注册号|注册号)[：:\s]*([0-9A-Z]{10,20})/i);
  let legalValues = allValues(texts, /法定代表人(?:为|是|[:：\s])*\s*([\u4e00-\u9fa5·]{2,8}?)(?=[，,。；;、\s]|关联|持股|担任|执行董事|总经理|监事|工商|注册号|地址|电话|邮箱|官网|简介|经营范围|人员规模|实缴|参保人数|注册资本|注册资金|成立日期|成立时间|注册时间|公司状态|企业类型|统一社会信用代码|经营状态|$)/)
    .filter((m) => !/^(?:注册资本|注册资金|成立日期|企业名称|公司名称|经营状态|统一社会信用代码|注册地址|联系电话|邮箱|法定代表人|股东|主要人员|信息|显示)/.test(m.value));
  // 搜索摘要为了塞品牌标识，偶尔会把“法定代表人”拆成“法定# 强邦 STRONG 代表人:郭良春”。
  // 只在已采信的企业信息页摘要里做这个宽松匹配，避免普通文章误提取。
  const legalLoose = allValues(texts, /法[^，。；\n]{0,32}?代表人(?:为|是|[:：\s])*\s*([\u4e00-\u9fa5·]{2,8}?)(?=[，,。；;、\s]|关联|持股|担任|执行董事|总经理|监事|工商|注册号|地址|电话|邮箱|官网|简介|经营范围|人员规模|实缴|参保人数|注册资本|注册资金|成立日期|成立时间|注册时间|公司状态|企业类型|统一社会信用代码|经营状态|$)/)
    .filter((m) => !/^(?:注册资本|注册资金|成立日期|企业名称|公司名称|经营状态|统一社会信用代码|注册地址|联系电话|邮箱|股东|主要人员|信息|显示)/.test(m.value));
  legalValues = [...legalValues, ...legalLoose];
  const legalGroups = chooseBySupport(legalValues);
  const legal = legalGroups[0] ? { value: legalGroups[0].value, evidence: legalGroups[0].evidence, alt: legalGroups.slice(1).map((g) => g.value) } : null;
  const dateMap = new Map();
  for (const item of texts) {
    const re = /(?:成立于|成立日期[：:\s]*|成立时间[：:\s]*|注册时间[：:\s]*)(\d{4})\D{1,3}(\d{1,2})\D{1,3}(\d{1,2})/g;
    let m;
    while ((m = re.exec(item.text))) {
      const iso = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
      if (!dateMap.has(iso)) dateMap.set(iso, { value: iso, evidence: item, hits: 0 });
      dateMap.get(iso).hits += 1;
    }
  }
  const dateGroups = [...dateMap.values()].sort((a, b) => b.hits - a.hits || sourceRank(a.evidence.source) - sourceRank(b.evidence.source));
  const date = dateGroups[0] || null;
  const dateAlt = dateGroups.slice(1).map((d) => d.value);
  const dateNote = dateAlt.length ? `另有公开来源显示：${dateAlt.join('、')}；不同来源不一致，请以官方登记为准` : '';
  const status = firstValue(texts, /(?:目前处于|目前为|目前是|登记状态[：:\s]*|经营状态[：:\s]*|公司状态[：:\s]*|企业状态[：:\s]*|处于|状态为)\s*(开业|存续|在业|在册|在营|正常|注销|吊销|撤销|停业|清算|歇业)/);
  // 小公司常只在年报/工商页出现“职工参保人数: 2”“城镇职工基本养老保险: 29人”，
  // 或企查查字段顺序是“29 参保人数 少于50人”；这些都按同一个字段收集。
  const insuredValues = [
    ...allValues(texts, /参保人数(?:为|是|[:：\s])*\s*(\d[\d,，]*)\s*人/),
    ...allValues(texts, /(?:职工)?参保人数[：:\s]*(\d{1,7})(?!\d)/),
    ...allValues(texts, /(\d{1,7})\s*人?\s*参保人数/),
    ...allValues(texts, /城镇职工基本养老保险(?:人数)?[：:\s]*(\d{1,7})\s*人/),
  ].map((m) => ({ value: Number(String(m.value).replace(/[,，]/g, '')), evidence: m.evidence }))
    .filter((m) => Number.isFinite(m.value) && m.value >= 0 && m.value < 1000000);
  const insuredGroups = chooseBySupport(insuredValues);
  const insured = insuredGroups[0] || null;
  const insuredAlt = insuredGroups.slice(1).map((g) => g.value);
  const insuredNote = [insuredAlt.length ? `另有公开来源显示：${insuredAlt.join('、')} 人` : '', insuredAlt.length ? '不同来源不一致，请以官方最新年报为准' : '来自第三方平台/公开摘要，可能不是最新年度数据'].filter(Boolean).join('；');
  const capitalMatches = allValues(texts, /(?:注册资本|注册资金)(?:为|是|[:：\s])*\s*([\d,，]+(?:\.\d+)?)\s*(万元人民币|万元|万人民币|万元港币|万美元|亿元人民币|万元整)/);
  const caps = chooseBySupport(capitalMatches.map((c) => ({
    ...c,
    value: `${String(Number(String(c.value).replace(/[,，]/g, '')) || c.value)}${String(c.unit || '万元').replace(/^万人民币$/, '万元').replace(/^万元整$/, '万元')}`,
  })));
  let cap = caps[0] ? { ...caps[0], unit: '' } : null;
  if (!cap) {
    const textAll = texts.map((t) => `${t.title} ${t.text}`).join(' ');
    const m = textAll.match(/(?:注册资本|注册资金)[：:\s]*([\d,，]+(?:\.\d+)?)\s*(万元人民币|万元|万人民币|万元港币|万美元|亿元人民币|万元整)/);
    if (m) cap = { value: m[1], evidence: texts.find((t) => `${t.title} ${t.text}`.includes(m[0])) || texts[0], unit: m[2] };
  }
  const capDisplay = cap ? cap.value : '暂未查到';
  const capAlts = caps.slice(1).map((c) => c.value);
  const capNote = [capAlts.length ? `另有公开来源显示：${capAlts.join('、')}` : '', caps.length > 1 ? '不同来源不一致，请以最新登记为准' : ''].filter(Boolean).join('；');
  const legalNote = legal?.alt?.length ? `另有公开来源显示：${legal.alt.join('、')}；不同来源不一致，请以官方登记为准` : '';
  return [
    field('companyName', '公司全称', name, name, ownAll[0] || results[0], '来自搜索结果标题'),
    field('creditCode', '统一社会信用代码', code?.value || null, code?.value || '暂未查到', code?.evidence),
    field('registrationNumber', '工商注册号', regNo?.value || null, regNo?.value || '暂未查到', regNo?.evidence),
    field('legalRepresentative', '法定代表人', legal?.value || null, legal?.value || '暂未查到', legal?.evidence, legalNote),
    field('registeredCapital', '注册资本', capDisplay === '暂未查到' ? null : capDisplay, capDisplay, cap?.evidence, capNote),
    field('foundedAt', '成立日期', date ? date.value : null, date ? date.value : '暂未查到', date?.evidence, dateNote),
    field('status', '经营状态', status ? normalizeStatus(status.value) : null, status ? `${status.value}` : '暂未查到', status?.evidence),
    field('insuredCount', '参保人数', insured ? insured.value : null, insured ? `${insured.value} 人` : '暂未查到', insured?.evidence, insuredNote),
  ];
}

/** 合并 A 股公开资料：缺失字段补齐；与搜索摘要不同则标为来源冲突，不悄悄覆盖。 */
export function mergeListedFacts(facts, listedFacts) {
  const out = facts.map((f) => ({ ...f }));
  for (const incomingRaw of listedFacts) {
    const incoming = { ...incomingRaw };
    const idx = out.findIndex((f) => f.key === incoming.key);
    if (idx === -1) {
      out.push(incoming);
      continue;
    }
    const current = out[idx];
    // 经营状态如果搜索已发现异常，不能用“仍为 A 股主体”覆盖掉风险状态。
    if (incoming.key === 'status' && current.found && current.value !== 'normal' && current.value !== 'unknown') continue;
    if (!current.found) {
      out[idx] = incoming;
    } else if (current.conflict) {
      if (current.display && current.display !== incoming.display) {
        incoming.note = `A股公开资料显示：${incoming.display}；另有公开摘要显示：${current.display}，请以官方登记为准`;
        incoming.conflict = true;
      }
      out[idx] = incoming;
    } else if (String(current.value) !== String(incoming.value)) {
      incoming.note = `A股公开资料显示：${incoming.display}；另有公开摘要显示：${current.display}，请以官方登记为准`;
      incoming.conflict = true;
      out[idx] = incoming;
    } else {
      // 值一致时采用更结构化的公开资料作为来源展示。
      out[idx] = incoming;
    }
  }
  return out;
}

/** 合并 AI 联网识别出的字段：只补完全缺失的字段，不覆盖已有搜索/结构化资料，避免 AI 幻觉污染已有可靠字段。 */
export function mergeAiFacts(facts, aiFacts) {
  const out = facts.map((f) => ({ ...f }));
  for (const incomingRaw of aiFacts || []) {
    if (incomingRaw.key === 'companyName') continue;
    if (!incomingRaw.found) continue;
    const incoming = { ...incomingRaw };
    const idx = out.findIndex((f) => f.key === incoming.key);
    if (idx === -1) { out.push(incoming); continue; }
    const current = out[idx];
    if (!current.found) out[idx] = incoming;
  }
  return out;
}

export function analyzeRiskSignals(name, results) {
  const t = normCompany(name);
  // 硬风险（蓝线/红线）：失信、限高、欠薪、吊销、停产停业、重大事故。
  const severePatterns = [
    /失信被执行人(?:记录|信息)?/, /被列为失信被执行人/, /失信记录.*(?:查老赖|失信人)/,
    /限制高消费|限制消费令|限制消费/, /拒不支付劳动报酬|恶意欠薪/, /被.*吊销.*营业执照/, /责令停产停业/,
    /重大事故|重大违法|死亡|重伤/,
  ];
  // 软风险（黄灯）：单纯“被执行人 / 执行标的 / 被强制执行”，不等于失信，不该一票否决。
  const watchPatterns = [
    /被列为被执行人/, /被强制执行/, /列入被执行人/, /被执行人.*(?:执行标的|新增)/, /执行标的/, /终本案件/,
  ];
  const hardMatches = [];
  const watchMatches = [];
  for (const r of results) {
    const hay = normCompany(`${r.title} ${r.text}`);
    // 本体归属：正文/标题里要“边界成立”地出现本体全称；“北京万科企业股份有限公司”
    // 这类子公司名包含本体名，但边界检查会拒绝，避免把子公司的风险算到本体头上。
    if (!boundaryIncludes(hay, t)) continue;
    const titleLooksGenericRiskPage = /风险信息查询|法律风险|是否有法律诉讼|企业信息查询|爱企查为您提供/.test(r.title) && !/失信记录|被列为|被强制执行|限制高消费|吊销/.test(r.title);
    if (titleLooksGenericRiskPage) continue;
    // 标题里点名的若是另一家全称（且本体名没在标题里成立），大概率是子公司/关联方的新闻。
    const titleKey = normCompany(r.title);
    if (!boundaryIncludes(titleKey, t)) {
      const titleCompanies = [...titleKey.matchAll(COMPANY_RE)].map((m) => normCompany(m[0])).filter(Boolean);
      if (titleCompanies.some((c) => c !== t)) continue;
    }
    const title = r.title.replace(/反馈/g, '');
    if (severePatterns.some((p) => p.test(title))) hardMatches.push({ title: r.title, source: r.source, url: r.url, snippet: r.text.slice(0, 220) });
    else if (watchPatterns.some((p) => p.test(title))) watchMatches.push({ title: r.title, source: r.source, url: r.url, snippet: r.text.slice(0, 220) });
  }
  if (hardMatches.length) return { level: 'danger', matches: hardMatches.slice(0, 4) };
  if (watchMatches.length) return { level: 'watch', matches: watchMatches.slice(0, 4) };
  return { level: 'clear', matches: [] };
}

function riskAnswer(results) {
  return analyzeRiskSignals(results.name, results.results);
}

export async function searchCandidates(query) {
  const clean = String(query ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) throw new Error('请输入公司名称或简称');
  if (clean.length > 60) throw new Error('公司名称太长了，请精简后再试');
  let results = [];
  let candidates = [];
  let lastErr = null;
  try {
    results = await fetch360(`${clean} 有限公司 天眼查`);
    candidates = findCandidates(results, clean);
  } catch (err) {
    lastErr = err;
  }
  // 第一条查询只要有候选就不再追打备用词：少发请求，降低触发验证/限频的概率。
  if (!candidates.length) {
    for (const altQuery of [`${clean} 爱企查 企查查 关联企业`, `${clean} 公司 官网`]) {
      if (candidates.length) break;
      try {
        const alt = await fetch360(altQuery);
        results = [...results, ...alt];
        candidates = findCandidates(results, clean);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  // 免费搜索没有拿到候选时，再用已配置的 AI 联网兜底；AI 也失败才走全称合成。
  if (!candidates.length && aiConfigured()) {
    try {
      const aiCandidates = await aiSearchCandidates(clean);
      if (aiCandidates.length) return aiCandidates;
    } catch { /* ignore */ }
  }
  // 全称查询即使所有搜索通道都暂时不可用，也允许按用户输入的名称继续；
  // 查不到的字段会明确提示并让用户补充，不会凭空编造。
  if (!candidates.length && /(?:股份有限公司|有限责任公司|有限公司)$/.test(clean)) {
    return [{
      name: canonicalName(clean),
      score: 4,
      synthetic: true,
      evidence: [{
        title: '按你输入的完整名称',
        snippet: '公开搜索暂时没有返回匹配结果。你可以先按这个名称继续，缺少的公开资料会请你补充。',
        source: '你输入的名称',
        url: '',
      }],
    }];
  }
  if (!candidates.length && lastErr) throw lastErr;
  return candidates;
}

export async function lookupCompany(name) {
  const target = canonicalName(name.trim());
  // 先拿 A 股公开公司概况：如果已经补到信用代码/成立日期等核心资料，
  // 后面的免费搜索只补“参保人数 + 风险”，避免再打 6 条查询触发限频。
  const listedPromise = fetchListedFacts(target).catch(() => null);
  const listed = await listedPromise;
  const listedCore = !!listed?.facts?.some((f) => f.key === 'creditCode') && !!listed?.facts?.some((f) => f.key === 'foundedAt');
  const queries = listedCore ? [
    `${target} 参保人数`,
    `${target} 失信被执行人 被执行人 经营异常`,
  ] : [
    `${target} 统一社会信用代码 工商注册号 法定代表人 注册资本 成立日期 参保人数 经营状态`,
    `${target} 法定代表人 参保人数`,
    `${target} 注册资本 实缴资本 成立日期 经营状态`,
    `${target} 工商注册号 企查查`,
    `"${target}" 注册资本 万元人民币`,
    `${target} 失信被执行人 被执行人 经营异常`,
  ];
  const results = [];
  let riskQueryFailed = false;
  let usedStaleCache = false;
  let cacheAt = null;
  let riskFromStaleCache = false;
  for (let i = 0; i < queries.length; i += 1) {
    const query = queries[i];
    try {
      const got = await fetch360(query);
      if (got.stale) {
        usedStaleCache = true;
        cacheAt = Math.max(cacheAt || 0, got.cachedAt || 0);
        if (i === queries.length - 1) riskFromStaleCache = true;
      }
      results.push(...got);
    } catch (error) {
      results.push({ title: '', text: '', source: '查询失败', url: '', error: error.message });
      if (i === queries.length - 1) riskQueryFailed = true;
    }
    await sleep(220);
  }
  const valid = results.filter((r) => !r.error);
  let facts = extractFacts(target, valid);
  if (listed?.facts?.length) facts = mergeListedFacts(facts, listed.facts);
  const allErrors = results.length > 0 && valid.length === 0;
  let risk = allErrors || riskQueryFailed || riskFromStaleCache
    ? { level: 'unknown', matches: [], note: '这一次被执行/失信查询没有完成，不能当作没有记录。请到中国执行信息公开网自行核验。' }
    : analyzeRiskSignals(target, valid);
  // 免费搜索 + A 股结构化资料是主通道；只有关键资料不全/风险未确认时，才用 AI 联网兜底。
  let aiUsed = false;
  const requiredKeys = ['creditCode', 'legalRepresentative', 'registeredCapital', 'foundedAt', 'status', 'insuredCount'];
  const factByKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  const missingRequired = requiredKeys.some((k) => !factByKey[k]?.found || factByKey[k]?.conflict);
  if (aiConfigured() && risk.level !== 'danger' && (missingRequired || risk.level === 'unknown')) {
    const ai = await aiLookupCompany(target).catch(() => null);
    if (ai) {
      aiUsed = true;
      facts = mergeAiFacts(facts, ai.facts);
      if (ai.risk && (risk.level === 'unknown' || ai.risk.level === 'danger')) risk = ai.risk;
    }
  }
  return {
    query: target,
    lookedUpAt: new Date().toISOString(),
    sourceMode: aiUsed ? '免费搜索/公开资料为主 + AI联网兜底（未官方核验）' : '公开搜索索引摘要（非官方登记原文）',
    facts,
    risk,
    staleCacheUsed: usedStaleCache,
    cacheAt: cacheAt ? new Date(cacheAt).toISOString() : null,
    advice: aiUsed
      ? '本次部分缺失资料由 AI 联网检索兜底识别并填写，尚未官方核验；已有的免费搜索/公开资料仍优先保留，请以官方登记为准。'
      : listed?.facts?.length
      ? '部分字段来自A股公开公司概况（上市公司披露口径），其余来自公开搜索摘要；参保人数、工商登记实时状态等仍需以官方登记为准。'
      : allErrors
        ? '自动查询暂时没有结果，可以稍后再试或自己补充信息。'
        : usedStaleCache
          ? '搜索通道暂时不可用，本次部分内容来自本机历史缓存，可能不是最新；请以官方登记和书面合同为准。'
          : '参保人数等数据来自第三方公开摘要，可能不是最新年度；重要决定请以官方登记和书面合同为准。',
    queried: queries,
    aiUsed,
  };
}

export function clearCache() { cache.clear(); }
