import test from 'node:test';
import assert from 'node:assert/strict';
import { parse360Results, parse360MobileResults, parseToutiaoResults, parseBaiduMobileResults, findCandidates, normCompany, extractFacts, mergeListedFacts, analyzeRiskSignals, boundaryIncludes } from '../research.mjs';

const html = `<ul>
  <li class="res-list"><h3><a href="https://example.test" data-mdurl="https://aiqicha.baidu.com/company_detail_1">上海米哈游网络科技股份有限公司 - 爱企查</a></h3><p>上海米哈游网络科技股份有限公司成立于2012年02月13日，法定代表人为刘伟。</p></li>
  <li class="res-list"><h3><a data-mdurl="https://www.qcc.com/company/1">米哈游科技（上海）有限公司 - 企查查</a></h3><p>米哈游科技（上海）有限公司是上海米哈游网络科技股份有限公司全资子公司。</p></li>
  <li class="res-list"><h3><a href="#">上海米哈游网络科技股份有限公司 失信被执行人 _360图片</a></h3><p>图片聚合页</p></li>
  <li class="res-list"><h3><a href="#">相关搜索</a></h3><p>无关</p></li>
</ul>`;

test('解析结果时会去掉图片聚合页与相关搜索噪音', () => {
  const rows = parse360Results(html);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source, '爱企查公开摘要');
  assert.equal(rows[1].source, '企查查公开摘要');
});

test('简称米哈游能识别多个相关候选公司', () => {
  const candidates = findCandidates(parse360Results(html), '米哈游');
  const names = candidates.map((x) => x.name);
  assert.ok(names.includes('上海米哈游网络科技股份有限公司'));
  assert.ok(names.includes('米哈游科技（上海）有限公司'));
});

test('完整公司名能匹配带全角括号的同一主体', () => {
  assert.equal(normCompany('米哈游科技(上海)有限公司'), normCompany('米哈游科技（上海）有限公司'));
});

test('“统一社会信用代码为…”不带冒号的摘要也能识别信用代码', () => {
  const target = '河北登邦致远文化传媒有限公司';
  const quote = '河北登邦致远文化传媒有限公司 - 企查查 河北登邦致远文化传媒有限公司成立于2026-03-19,法定代表人为杨越洋,注册资本为300万元,统一社会信用代码为91130403MAK9029H33m.qcc.com';
  const facts = extractFacts(target, [{
    title: `${target} - 企查查`,
    text: quote,
    compact: quote.replace(/\s+/g, ''),
    source: '企查查公开摘要',
    url: 'https://www.qcc.com/example',
  }]);
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.creditCode.value, '91130403MAK9029H33');
  assert.equal(byKey.legalRepresentative.value, '杨越洋');
  assert.equal(byKey.registeredCapital.value, '300万元');
  assert.equal(byKey.foundedAt.value, '2026-03-19');
});

test('手机版 360 结果能解析，并能过滤“想了解/法律诉讼等”这类带前缀噪音', () => {
  const mobile = `<div class="g-card res-list sumext-tpl-image-multi mso" data-pcurl="https://aiqicha.baidu.com/company_detail_1"><h3 class="res-title">上海米哈游网络科技股份有限公司 爱企查</h3><div>上海米哈游网络科技股份有限公司 存续 法定代表人 刘伟</div></div>
  <div class="g-card res-list mso" data-pcurl="https://example.com/x"><h3 class="res-title">想了解米哈游科技（上海）有限公司</h3><div>想了解米哈游科技（上海）有限公司 的信息</div></div>
  <div class="g-card res-list mso" data-pcurl="https://example.com/y"><h3 class="res-title">米哈游科技（上海）有限公司 企查查</h3><div>米哈游科技（上海）有限公司 存续</div></div>
  <div class="g-card res-list mso-recommend-card"><h3 class="res-title">相关推荐</h3><div>上海米哈游网络科技股份有限公司</div></div>`;
  const rows = parse360MobileResults(mobile);
  assert.equal(rows.length, 3);
  const candidates = findCandidates(rows, '米哈游');
  const names = candidates.map((x) => x.name);
  assert.ok(names.includes('上海米哈游网络科技股份有限公司'));
  assert.ok(names.includes('米哈游科技（上海）有限公司'));
  assert.ok(!names.some((n) => /想了解|法律诉讼等/.test(n)));
});

test('多来源法定代表人/注册资本冲突：优先权威平台并明确写出另一来源', () => {
  const target = '上海米哈游网络科技股份有限公司';
  const make = (title, text, source) => ({ title, text, compact: text.replace(/\s+/g, ''), source, url: 'https://example.test' });
  const facts = extractFacts(target, [
    make(`${target} 企查查`, `${target}统一社会信用代码:91310000590397350D法定代表人:蔡浩宇注册资本:33385.9645万元人民币`, '企查查公开摘要'),
    make(`${target} 爱企查`, `${target}统一社会信用代码:91310000590397350D法定代表人为刘伟,注册资本31716.6663万元人民币,成立于2012年02月13日`, '爱企查公开摘要'),
  ]);
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.legalRepresentative.value, '刘伟');
  assert.match(byKey.legalRepresentative.note, /蔡浩宇/);
  assert.match(byKey.registeredCapital.value, /31716\.6663/);
  assert.match(byKey.registeredCapital.note, /33385\.9645/);
});

test('头条搜索备用解析：能拿到标题、摘要和跳转链接', () => {
  const html = `<div class="result-content"><div class="l-card-title"><div><a href="/search/jump?aid=1&amp;jtoken=abc">上海米哈游网络科技股份有限公司 - 企查查</a></div></div><div>成立时间：2012-02-12 公司状态：存续 法定代表人：刘伟</div></div>
  <div class="result-content"><div class="l-card-title"><div>上海米哈游网络科技股份有限公司 - 启信宝</div></div><div>统一社会信用代码：91310000590397350D</div></div>`;
  const rows = parseToutiaoResults(html);
  assert.equal(rows.length, 2);
  assert.match(rows[0].title, /上海米哈游网络科技股份有限公司/);
  assert.match(rows[0].url, /^https:\/\/so\.toutiao\.com\/search\/jump/);
  assert.match(rows[0].source, /企查查/);
});

test('百度手机版备用解析：可从 h3 标题与后续摘要提取结果', () => {
  const html = `<h3><a href="https://m.baidu.com/from=abc">上海米哈游网络科技股份有限公司 - 爱企查</a></h3><div>统一社会信用代码为91310000590397350D，法定代表人刘伟，参保人数为75人。</div>
  <h3><a href="/from=def">另一家公司</a></h3><div>不相关</div>`;
  const rows = parseBaiduMobileResults(html);
  assert.equal(rows.length, 2);
  assert.match(rows[0].title, /上海米哈游/);
  assert.match(rows[0].text, /91310000590397350D/);
  assert.ok(rows[1].url.startsWith('https://m.baidu.com/'));
});

test('备用资讯结果里的杂讯不会污染工商字段：只采信明确来自企业信息页的摘要', () => {
  const target = '上海米哈游网络科技股份有限公司';
  const facts = extractFacts(target, [
    {
      title: `${target} - 企查查`,
      text: `${target} - 企查查 成立时间：2012-02-12 统一社会信用代码：91310000590397350D 公司状态：存续 法定代表人：刘伟 参保人数：75人`,
      compact: `${target}-企查查成立时间：2012-02-12统一社会信用代码：91310000590397350D公司状态：存续法定代表人：刘伟参保人数：75人`,
      source: '企查查摘要（头条搜索）', url: 'https://so.toutiao.com/search/jump?x=1',
    },
    {
      title: `${target} 起诉某公司 劳动争议`,
      text: `${target} 起诉某公司，文中提到某公司法定代表人：注册资本：成立日期：2014-03-12`,
      compact: `${target}起诉某公司，文中提到某公司法定代表人：注册资本：成立日期：2014-03-12`,
      source: '头条搜索摘要', url: 'https://so.toutiao.com/search/jump?x=2',
    },
  ]);
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.creditCode.value, '91310000590397350D');
  assert.equal(byKey.legalRepresentative.value, '刘伟');
  assert.equal(byKey.status.value, 'normal');
  assert.equal(byKey.foundedAt.value, '2012-02-12');
  assert.equal(byKey.insuredCount.value, 75);
});

test('品牌简称在标题、完整全称在正文的企查查摘要：不再整条丢弃，并兼容被品牌词打断的字段标签', () => {
  const target = '安徽强邦新材料股份有限公司';
  const compact = '强邦新材-企查查安徽强邦新材料股份有限公司公司状态:存续法定#强邦STRONG代表人:郭良春注册资本:16000万元成立日期:2010-11-08地址:广...top.qcc.com';
  const facts = extractFacts(target, [{
    title: '强邦 新材 - 企查查 安徽强邦 新材料股份有限公司 法定# 强邦 STRONG 代表人:郭良春 注册资本:16000万元 成立日期:2010-11-08 地址:广...',
    text: `${compact}`,
    compact,
    source: '企查查摘要（头条搜索）',
    url: 'https://top.qcc.com/x',
  }]);
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.legalRepresentative.value, '郭良春');
  assert.equal(byKey.registeredCapital.value, '16000万元');
  assert.equal(byKey.foundedAt.value, '2010-11-08');
  assert.equal(byKey.status.value, 'normal');
});

test('A股结构化资料补齐缺失字段；与搜索摘要不同则标冲突，不悄悄覆盖', () => {
  const facts = extractFacts('安徽强邦新材料股份有限公司', [{
    title: '强邦新材 - 企查查 安徽强邦新材料股份有限公司 成立日期:2010-11-08 经营状态:存续',
    text: '安徽强邦新材料股份有限公司 成立日期:2010-11-08 经营状态:存续',
    compact: '安徽强邦新材料股份有限公司成立日期:2010-11-08经营状态:存续',
    source: '企查查摘要（头条搜索）', url: '',
  }]);
  const listed = [
    { key: 'creditCode', label: '统一社会信用代码', value: '91341822564961229X', display: '91341822564961229X', found: true, conflict: false, evidence: [] },
    { key: 'foundedAt', label: '成立日期', value: '2010-11-09', display: '2010-11-09', found: true, conflict: false, evidence: [] },
    { key: 'status', label: '经营状态', value: 'normal', display: '存续（A股上市公司）', found: true, conflict: false, evidence: [] },
    { key: 'employeeCount', label: '员工人数', value: 563, display: '563 人', found: true, conflict: false, evidence: [], note: '不是参保人数' },
  ];
  const merged = mergeListedFacts(facts, listed);
  const byKey = Object.fromEntries(merged.map((f) => [f.key, f]));
  assert.equal(byKey.creditCode.value, '91341822564961229X');
  assert.equal(byKey.foundedAt.value, '2010-11-09');
  assert.equal(byKey.foundedAt.conflict, true);
  assert.match(byKey.foundedAt.note, /2010-11-08/);
  assert.equal(byKey.status.conflict, false);
  assert.equal(byKey.employeeCount.value, 563);
  assert.equal(byKey.insuredCount.found, false);
});

test('子公司全称紧贴本体名时不得冒充本体：万科案例的法定代表人不被子公司污染', () => {
  const target = '万科企业股份有限公司';
  const facts = extractFacts(target, [{
    title: '厦门市万科企业股份有限公司 - 天眼查',
    text: '厦门市万科企业股份有限公司 法定代表人:卞文军 注册资本:5000万元 成立日期:2006-05-11 经营状态:存续',
    compact: '厦门市万科企业股份有限公司法定代表人:卞文军注册资本:5000万元成立日期:2006-05-11经营状态:存续',
    source: '天眼查摘要（DeepSeek搜索）',
    url: 'https://m.tianyancha.com/xiamen-vanke',
  }]);
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.legalRepresentative.found, false, '子公司法人不能算到本体头上');
  assert.equal(byKey.registeredCapital.found, false);
});

test('风险归属边界：子公司被执行不判给本体，本体自己的执行记录正常命中', () => {
  const target = '万科企业股份有限公司';
  const subsidiaryNews = {
    title: '北京万科企业股份有限公司现存4条被执行人信息 合计约181.87万元',
    text: '公开报道显示，北京万科企业股份有限公司现存4条被执行人信息，合计金额约181.87万元。',
    source: '新闻摘要', url: 'https://news.example/bj-vanke',
  };
  assert.deepEqual(analyzeRiskSignals(target, [subsidiaryNews]), { level: 'clear', matches: [] });
  const ownNews = {
    title: '万科企业股份有限公司被法院列为被执行人 执行标的10.9亿元',
    text: '万科企业股份有限公司新增被执行人记录，执行标的10.9亿元，同时被采取限制消费措施。',
    source: '新闻摘要', url: 'https://news.example/vanke',
  };
  const own = analyzeRiskSignals(target, [ownNews]);
  assert.equal(own.level, 'watch');
  assert.equal(own.matches.length, 1);
  // 失信被执行人 / 限制消费等硬信号仍判 danger（红线）
  const hardNews = {
    title: '万科企业股份有限公司被列为失信被执行人 并被限制高消费',
    text: '万科企业股份有限公司被列为失信被执行人，同时被采取限制高消费措施。',
    source: '新闻摘要', url: 'https://news.example/vanke-hard',
  };
  const hard = analyzeRiskSignals(target, [hardNews]);
  assert.equal(hard.level, 'danger');
  assert.equal(hard.matches.length, 1);
});

test('boundaryIncludes：品牌词/虚词紧贴不算子公司，行政区划前缀才算', () => {
  const t = normCompany('万科企业股份有限公司');
  assert.equal(boundaryIncludes(normCompany('企查查万科企业股份有限公司公司状态存续'), t), true);
  assert.equal(boundaryIncludes(normCompany('这是万科企业股份有限公司的全称'), t), true);
  assert.equal(boundaryIncludes(normCompany('厦门市万科企业股份有限公司的负责人'), t), false);
  assert.equal(boundaryIncludes(normCompany('北京万科企业股份有限公司现存4条被执行'), t), false);
});
