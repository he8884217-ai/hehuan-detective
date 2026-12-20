import test from 'node:test';
import assert from 'node:assert/strict';
import { listedAliases, buildListedFacts } from '../listed.mjs';

function profile(overrides = {}) {
  return {
    code: '601727', market: 'SH',
    jb: {
      ORG_NAME: '上海电气集团股份有限公司', REG_NUM: '91310000759565082B', LEGAL_PERSON: '吴磊',
      REG_CAPITAL: 1554012.1636, EMP_NUM: 43074, ...overrides.jb,
    },
    fx: { FOUND_DATE: '2004-03-01 00:00:00', ...overrides.fx },
  };
}

test('公司全称生成 A 股简称候选时不会先试太短的“电气”', () => {
  const aliases = listedAliases('上海电气集团股份有限公司');
  assert.equal(aliases[0], '上海电气');
  assert.equal(aliases.includes('电气'), false);
  assert.ok(listedAliases('安徽强邦新材料股份有限公司').includes('强邦'));
  assert.ok(listedAliases('广东坚朗五金制品股份有限公司').includes('坚朗五金'));
});

test('A股公开概况能补齐信用代码、法人、注册资本、成立日期、员工人数；不伪造参保人数', () => {
  const facts = buildListedFacts(profile());
  const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
  assert.equal(byKey.creditCode.value, '91310000759565082B');
  assert.equal(byKey.legalRepresentative.value, '吴磊');
  assert.equal(byKey.registeredCapital.value, '1554012.1636万元');
  assert.equal(byKey.foundedAt.value, '2004-03-01');
  assert.equal(byKey.status.value, 'normal');
  assert.equal(byKey.employeeCount.value, 43074);
  assert.equal(byKey.insuredCount, undefined);
  assert.match(byKey.employeeCount.note, /不是参保人数/);
  assert.match(byKey.creditCode.evidence[0].source, /东方财富公开公司资料/);
});

test('A股资料字段缺失时不会生成假字段', () => {
  const facts = buildListedFacts(profile({ jb: { REG_NUM: null, LEGAL_PERSON: '', REG_CAPITAL: null, EMP_NUM: null }, fx: { FOUND_DATE: null } }));
  const keys = facts.map((f) => f.key);
  assert.deepEqual(keys, ['status']);
  assert.equal(facts[0].key, 'status');
});
