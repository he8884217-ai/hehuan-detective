/**
 * 本地档案库：调查档案、核验记录与短名单选择。
 * 只保存在当前浏览器 localStorage，不上传到任何服务器。
 */

export const ARCHIVE_KEY = 'huanhe.detective.archives.v1';
export const VERIFICATION_KEY = 'huanhe.detective.verifications.v1';
export const COMPARE_KEY = 'huanhe.detective.compare.v1';
export const ARCHIVE_LIMIT = 10;
export const VERIFICATION_LIMIT = 10;
export const COMPARE_LIMIT = 3;

export function companyKey(name) {
  return String(name || '').normalize('NFKC').toLowerCase().replace(/[\s·•()（）【】\[\]（）]/g, '');
}

function sortNewestFirst(list) {
  return [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function loadList(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function saveList(storage, key, list) {
  try {
    storage.setItem(key, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** 新建或更新一份调查档案；同公司只留一份，保留原 createdAt。超过上限时返回被删除的最早档案。 */
export function upsertArchive(list, record, { limit = ARCHIVE_LIMIT, now = new Date().toISOString() } = {}) {
  const id = companyKey(record?.companyName);
  if (!id) return { list: sortNewestFirst(list), removed: [] };
  const existing = list.find((x) => x.id === id);
  const entry = {
    ...record,
    id,
    companyName: record.companyName,
    createdAt: existing?.createdAt || record.createdAt || now,
    updatedAt: now,
  };
  const sorted = sortNewestFirst([entry, ...list.filter((x) => x.id !== id)]);
  const kept = sorted.slice(0, limit);
  const removed = sorted.slice(limit);
  return { list: kept, removed };
}

export function deleteArchive(list, id) {
  return list.filter((x) => x.id !== id);
}

export function clearArchives() {
  return [];
}

/**
 * 核验记录按“公司”汇总：每家公司一条，内部记录具体核验项。
 * 这样 10 条配额不会因为同一家公司查了多个字段就很快用光。
 */
export function upsertVerification(list, { companyName, item }, { limit = VERIFICATION_LIMIT, now = new Date().toISOString() } = {}) {
  const id = companyKey(companyName);
  if (!id || !item?.key) return { list: sortNewestFirst(list), removed: [] };
  const existing = list.find((x) => x.id === id);
  const items = { ...(existing?.items || {}) };
  items[item.key] = { ...item, at: item.at || now };
  const entry = {
    id,
    companyName,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    items,
  };
  const sorted = sortNewestFirst([entry, ...list.filter((x) => x.id !== id)]);
  const kept = sorted.slice(0, limit);
  const removed = sorted.slice(limit);
  return { list: kept, removed };
}

export function deleteVerification(list, id) {
  return list.filter((x) => x.id !== id);
}

export function loadCompareIds(storage) {
  try {
    const value = JSON.parse(storage.getItem(COMPARE_KEY) || '[]');
    return Array.isArray(value) ? value.filter((x) => typeof x === 'string').slice(0, COMPARE_LIMIT) : [];
  } catch {
    return [];
  }
}

export function saveCompareIds(storage, ids) {
  try {
    storage.setItem(COMPARE_KEY, JSON.stringify(ids.slice(0, COMPARE_LIMIT)));
    return true;
  } catch {
    return false;
  }
}

export function toggleCompareId(ids, id, limit = COMPARE_LIMIT) {
  if (ids.includes(id)) return { ids: ids.filter((x) => x !== id), full: false };
  if (ids.length >= limit) return { ids, full: true };
  return { ids: [...ids, id], full: false };
}
