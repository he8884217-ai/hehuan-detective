import test from 'node:test';
import assert from 'node:assert/strict';
import { sortedOfficialChannels, OFFICIAL_SELF_CHECK } from '../official-channels.mjs';

test('官方核验入口按权威与核验优先级排序，工商登记排第一', () => {
  const channels = sortedOfficialChannels();
  assert.deepEqual(channels.map((c) => c.id), ['gsxt', 'zxgk', 'creditchina', 'wenshu']);
  assert.equal(channels[0].rank, 1);
  assert.match(channels[0].name, /国家企业信用信息公示系统/);
  assert.match(channels[0].authority, /市场监督管理总局/);
  assert.match(channels[1].url, /^https:\/\/zxgk\.court\.gov\.cn/);
  for (const c of channels) {
    assert.match(c.url, /^https:\/\//);
    assert.ok(c.authority && c.needCheck && c.tip);
  }
});

test('自查说明解释了官方验证绕不过、需要用户自己查的具体项目', () => {
  assert.ok(OFFICIAL_SELF_CHECK.length >= 5);
  const text = OFFICIAL_SELF_CHECK.map((x) => `${x.label}${x.channel}${x.why}`).join(' ');
  for (const keyword of ['经营状态', '失信被执行人', '行政处罚', '参保人数', '基础工商资料']) {
    assert.ok(text.includes(keyword), `self-check missing ${keyword}`);
  }
  assert.match(text, /验证码|动态访问校验|公开报道/);
});
