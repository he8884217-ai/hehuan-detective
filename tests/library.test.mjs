import test from 'node:test';
import assert from 'node:assert/strict';
import {
  upsertArchive, upsertVerification, deleteArchive, companyKey, toggleCompareId,
  loadList, saveList, ARCHIVE_LIMIT, VERIFICATION_LIMIT, COMPARE_LIMIT,
} from '../public/library.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

test('调查档案：最多 10 份，新增第 11 份时删除最早的一份', () => {
  let list = [];
  let removed = [];
  for (let i = 0; i < ARCHIVE_LIMIT + 1; i += 1) {
    const r = upsertArchive(list, { companyName: `测试公司${i}有限公司`, marker: i }, { now: `2026-12-20T10:${String(i).padStart(2, '0')}:00.000Z` });
    list = r.list; removed = r.removed;
  }
  assert.equal(list.length, ARCHIVE_LIMIT);
  assert.equal(list[0].companyName, '测试公司10有限公司');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].companyName, '测试公司0有限公司');
});

test('调查档案：同一家公司重复调查只更新原记录，保留最早创建时间', () => {
  const a = upsertArchive([], { companyName: '甲乙科技有限公司', first: true }, { now: '2026-12-20T10:00:00.000Z' });
  const b = upsertArchive(a.list, { companyName: '甲乙科技有限公司', first: false }, { now: '2026-12-20T11:00:00.000Z' });
  assert.equal(b.list.length, 1);
  assert.equal(b.list[0].first, false);
  assert.equal(b.list[0].createdAt, '2026-12-20T10:00:00.000Z');
  assert.equal(b.list[0].updatedAt, '2026-12-20T11:00:00.000Z');
});

test('核验记录：同公司多项核验合为一条；最多 10 家公司', () => {
  let list = [];
  for (let i = 0; i < VERIFICATION_LIMIT; i += 1) {
    list = upsertVerification(list, { companyName: `核验公司${i}有限公司`, item: { key: 'status', label: '经营状态', result: 'clear' } }, { now: `2026-12-20T10:${String(i).padStart(2, '0')}:00.000Z` }).list;
  }
  const firstCompany = `核验公司${VERIFICATION_LIMIT - 1}有限公司`;
  const same = upsertVerification(list, { companyName: firstCompany, item: { key: 'risk', label: '被执行', result: 'clear' } }, { now: '2026-12-20T11:00:00.000Z' });
  assert.equal(same.list.length, VERIFICATION_LIMIT);
  assert.equal(Object.keys(same.list[0].items).length, 2);
  const extra = upsertVerification(same.list, { companyName: '新核验公司有限公司', item: { key: 'status', label: '经营状态', result: 'clear' } }, { now: '2026-12-20T12:00:00.000Z' });
  assert.equal(extra.list.length, VERIFICATION_LIMIT);
  assert.equal(extra.removed.length, 1);
  assert.equal(extra.removed[0].companyName, '核验公司0有限公司');
});

test('短名单对比最多 3 家；重复点击可取消；删除档案不影响其他档案', () => {
  let ids = [];
  for (const id of ['a', 'b', 'c', 'd']) {
    const r = toggleCompareId(ids, id);
    if (r.full) assert.equal(ids.length, COMPARE_LIMIT);
    else ids = r.ids;
    if (!r.full) ids = r.ids;
  }
  assert.deepEqual(ids, ['a', 'b', 'c']);
  assert.deepEqual(toggleCompareId(ids, 'b').ids, ['a', 'c']);
  assert.equal(deleteArchive([{ id: 'a' }, { id: 'b' }], 'a').length, 1);
  assert.equal(companyKey('  甲乙科技（北京）有限公司 '), companyKey('甲乙科技(北京)有限公司'));
});

test('本地存储读写失败时安全降级，不破坏页面', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); } };
  assert.deepEqual(loadList(broken, 'x'), []);
  assert.equal(saveList(broken, 'x', [1]), false);
  assert.equal(loadList(memStorage(), 'empty').length, 0);
});
