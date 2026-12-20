import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, sleep } from './cdp.mjs';

/**
 * 真人视角样本测试：
 * - 会先点提交再发现没选回答；
 * - 会用简称但通道不稳；
 * - 会不补资料直接看结论；
 * - 会第一关没过仍点“我仍想测试第二关”；
 * - 会在第二关做一条官网核验。
 * 尽量走真实界面（Chrome），不用后端 API 代替操作。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'artifacts');
const BASE = process.env.APP_URL || 'http://127.0.0.1:4180/';
await mkdir(ARTIFACTS, { recursive: true });
const js = JSON.stringify;

const samples = [
  { label: '米哈游', full: '上海米哈游网络科技股份有限公司', special: 'mihoyo' },
  { label: '强邦新材', full: '安徽强邦新材料股份有限公司' },
  { label: '上海电气', full: '上海电气集团股份有限公司' },
  { label: '坚朗五金', full: '广东坚朗五金制品股份有限公司' },
  { label: '成都佳伦机械有限公司', full: '成都佳伦机械有限公司', small: true },
  { label: '四川德睿星辰环境科技有限公司', full: '四川德睿星辰环境科技有限公司', small: true },
  { label: '东峡大通', full: '东峡大通（北京）管理咨询有限公司', risky: true },
];

const out = { startedAt: new Date().toISOString(), samples: [], observations: [] };
const b = await launchChrome({ width: 1440, height: 1000, port: 9359 });
const ev = (x) => b.evaluate(x);
const click = async (sel) => {
  const ok = await ev(`(()=>{const el=document.querySelector(${js(sel)});if(!el)return false;el.click();return true})()`);
  assert.equal(ok, true, `missing click target ${sel}`);
};

async function gotoHome() {
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 8000);
}

async function searchName(q) {
  await ev(`(()=>{const i=document.querySelector('#company-input');i.value=${js(q)};i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#search-form').requestSubmit();return true})()`);
  await b.waitFor(async () => (await ev(`(document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden) || (document.querySelector('#search-error') && !document.querySelector('#search-error').hidden) || (document.querySelector('#view-stage') && !document.querySelector('#view-stage').hidden && !!document.querySelector('#stage-content .result-panel'))`)), 180000);
  return await ev(`(()=>{
    if (document.querySelector('#view-candidates') && !document.querySelector('#view-candidates').hidden) {
      return {kind:'candidates', names:[...document.querySelectorAll('.candidate-card .candidate-name')].map(x=>x.textContent)};
    }
    if (document.querySelector('#search-error') && !document.querySelector('#search-error').hidden) {
      return {kind:'error', message:document.querySelector('#search-error').innerText};
    }
    return {kind:'stage-direct'};
  })()`);
}

async function openFirstCandidate() {
  await ev(`(()=>{const el=document.querySelector('.candidate-card'); if(!el) return false; el.click(); return true})()`);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .gate-panel, #stage-content .result-panel')`)), 180000);
  await sleep(220);
}

function readResultExpr() {
  return `(()=>{
    const panel=document.querySelector('.result-panel'); if(!panel) return null;
    const q=(s)=>document.querySelector(s)?.innerText.trim()||'';
    return {
      status:q('.result-status'), h2:q('.result-panel h2'), summary:q('.result-summary'),
      reasons:[...document.querySelectorAll('.reason-box li')].map(x=>x.innerText.trim()),
      reasonGroupLabels:[...document.querySelectorAll('.reason-group h5')].map(x=>x.innerText.trim()),
      cautions:[...document.querySelectorAll('.caution-box li')].map(x=>x.innerText.trim()),
      buttons:[...document.querySelectorAll('.result-actions button')].map(x=>({id:x.id,label:x.innerText.trim()})),
      goSecond:!!document.querySelector('#go-second-btn'),
      text:panel.innerText
    };
  })()`;
}

async function chooseAndSubmit(subject = 'consistent', feeRisk = 'none') {
  const sub = `[data-answer="subject"][data-value="${subject}"]`;
  const fee = `[data-answer="feeRisk"][data-value="${feeRisk}"]`;
  if (await ev(`!!document.querySelector(${js(sub)})`)) await ev(`document.querySelector(${js(sub)}).click()`);
  if (await ev(`!!document.querySelector(${js(fee)})`)) await ev(`document.querySelector(${js(fee)}).click()`);
  await click('#submit-gate');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
  await sleep(200);
  return await ev(readResultExpr());
}

function readSecondExpr() {
  return `(()=>{
    const root=document.querySelector('#second-content');
    if(!root) return null;
    const q=(s)=>root.querySelector(s)?.innerText.trim()||'';
    return {
      status:q('.second-verdict .result-status'), h2:q('.second-verdict h2'),
      summary:q('.second-verdict .result-summary'),
      reasons:[...root.querySelectorAll('.second-verdict .reason-box li')].map(x=>x.innerText.trim()),
      cautions:[...root.querySelectorAll('.second-verdict .caution-box li')].map(x=>x.innerText.trim()),
      hasFirstFailedNotice:/提醒：第一关没有通过/.test(root.innerText),
      verdictClass:root.querySelector('.second-verdict')?.className||'',
      text:root.innerText.slice(0,2200),
    };
  })()`;
}

async function runSecond() {
  await click('#go-second-btn');
  await b.waitFor(async () => (await ev(`!!document.querySelector('#start-second')`)), 5000);
  const introText = await ev(`document.querySelector('#second-content').innerText`);
  const introFirstFailed = /第一关没有通过|第一关仍未通过/.test(introText);
  await click('#start-second');
  await b.waitFor(async () => (await ev(`!!document.querySelector('.second-verdict')`)), 240000);
  await sleep(180);
  return { introFirstFailed, ...(await ev(readSecondExpr())) };
}

let crashed = false;
try {
  await gotoHome();
  // 真人小错 1：空输入直接点开始调查。
  await ev(`document.querySelector('#search-form').requestSubmit()`);
  await sleep(150);
  out.emptyInputMessage = await ev(`document.querySelector('#search-error').innerText`);

  for (const sample of samples) {
    const rec = { label: sample.label, full: sample.full };
    out.samples.push(rec);
    try {
      await gotoHome();
      const searched = await searchName(sample.label);
      rec.searchShort = searched;
      let queryUsed = sample.label;
      if (searched.kind === 'error') {
        // 真人常见反应：简称查不到，换全称再来。
        await gotoHome();
        const again = await searchName(sample.full);
        rec.searchFull = again;
        queryUsed = sample.full;
        if (again.kind === 'error') {
          rec.error = `简称和全称搜索都失败：${searched.message} / ${again.message}`;
          continue;
        }
      }
      rec.queryUsed = queryUsed;
      await openFirstCandidate();
      rec.candidatePicked = await ev(`document.querySelector('#stage-content .subject-banner h2')?.innerText || document.querySelector('.result-panel h2')?.innerText || ''`);
      rec.stage = await ev(`(()=>{
        const facts=[...document.querySelectorAll('#stage-content .fact')].map(f=>({
          label:f.querySelector('.fact-label')?.innerText.replace(/\\s+/g,' ').trim(),
          value:f.querySelector('.fact-value')?.innerText.trim(),
          conflict:f.classList.contains('has-conflict')
        }));
        return {
          hasGate:!!document.querySelector('#stage-content .gate-panel'),
          hasAutoResult:!!document.querySelector('#stage-content .result-panel'),
          facts,
          risk:document.querySelector('.risk-line')?.innerText.trim()||'',
          text:document.querySelector('#stage-content').innerText.slice(0,1700)
        };
      })()`);

      if (rec.stage.hasAutoResult) {
        rec.autoResult = await ev(readResultExpr());
        if (sample.risky) {
          assert.equal(rec.autoResult.reasons.length, 1, 'auto red-line rejection should focus on the risk reason');
          assert.match(rec.autoResult.reasons[0], /失信|被执行/);
        }
        await sleep(200);
        await b.screenshot(path.join(ARTIFACTS, `human-${out.samples.length}-auto-reject.png`), { fullPage: true }).catch(() => {});
      } else if (sample.special === 'mihoyo') {
        // 真人小错 2：还没回答就点“生成第一关结论”。
        await click('#submit-gate');
        await b.waitFor(async () => (await ev(`!!document.querySelector('.result-panel')`)), 5000);
        await sleep(180);
        rec.earlySubmit = await ev(readResultExpr());
        assert.ok(rec.earlySubmit.buttons.some((x) => x.id === 'revise-answers'), 'manual early submit should still offer 修改我的选择');
        rec.archivesAfterEarlySubmit = await ev(`JSON.parse(localStorage.getItem('huanhe.detective.archives.v1')||'[]').length`);
        assert.equal(rec.archivesAfterEarlySubmit, 0, 'accidental submit before answering should not be archived');
        await sleep(150);
        await b.screenshot(path.join(ARTIFACTS, 'human-01-early-submit.png'), { fullPage: true });
        // 真人发现不对，点“修改我的选择”回去补。
        await click('#revise-answers');
        await b.waitFor(async () => (await ev(`!!document.querySelector('#stage-content .gate-panel')`)), 5000);
        rec.afterRevise = await ev(`({gate:!!document.querySelector('#stage-content .gate-panel'), selected:[...document.querySelectorAll('.choice.selected')].map(x=>x.innerText.trim())})`);
        rec.firstResult = await chooseAndSubmit();
        await sleep(180);
        await b.screenshot(path.join(ARTIFACTS, 'human-02-incomplete-pass.png'), { fullPage: true });
      } else {
        rec.firstResult = await chooseAndSubmit();
        if (sample.small) {
          assert.deepEqual(rec.firstResult.reasonGroupLabels, ['身份 / 主体', '状态 / 经营资料', '风险 / 收费'], '0/6 reasons should be grouped into three categories');
        }
        await sleep(180);
        await b.screenshot(path.join(ARTIFACTS, `human-${out.samples.length}-first-result.png`), { fullPage: true }).catch(() => {});
      }

      // 第一关之后：只要“我仍想测试第二关/进入第二关”按钮在，就继续走完，看第二关是否守住第一条结论。
      if (await ev(`!!document.querySelector('#go-second-btn')`)) {
        rec.second = await runSecond();
        if (sample.special === 'mihoyo') {
          // 真人在第二关做一条官网核验：点第一项“官网查过后补充”，选“未见记录”。
          const hasEdit = await ev(`!!document.querySelector('[data-edit-check]')`);
          if (hasEdit) {
            await click('[data-edit-check]');
            await b.waitFor(async () => (await ev(`!!document.querySelector('[data-check-form]')`)), 3000);
            await ev(`(()=>{const f=document.querySelector('[data-check-form]');const s=f.querySelector('[name="check-result"]');s.value='clear';s.dispatchEvent(new Event('change',{bubbles:true}));const n=f.querySelector('[name="check-note"]');n.value='官网查过，未见相关记录';n.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();return true})()`);
            await sleep(400);
            rec.afterOfficialCheck = await ev(readSecondExpr());
            rec.afterOfficialCheckPills = await ev(`[...document.querySelectorAll('#second-content .subject-pill')].map(x=>x.innerText.trim())`);
            assert.ok(rec.afterOfficialCheckPills.some((x) => x.includes('暂未确认 4 类')), 'one official clear check should reduce unresolved count by one');
          }
          await sleep(150);
          await b.screenshot(path.join(ARTIFACTS, 'human-03-second-with-check.png'), { fullPage: true }).catch(() => {});
        }
      } else {
        rec.second = null;
      }
    } catch (error) {
      rec.error = error.message;
      crashed = true;
    }
    await b.screenshot(path.join(ARTIFACTS, `human-${out.samples.length}-${sample.special || sample.risky ? 'flow' : 'sample'}.png`), { fullPage: true }).catch(() => {});
  }

  await gotoHome();
  await click('[data-nav="archives"]');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-archives') && !document.querySelector('#view-archives').hidden`)), 5000);
  const archivePageText = await ev(`document.querySelector('#archives-content').innerText`);
  out.archives = {
    countText: await ev(`document.querySelector('#nav-archive-count').textContent`),
    items: await ev(`[...document.querySelectorAll('.archive-card h3')].map(x=>x.innerText.trim())`),
    labels: await ev(`[...document.querySelectorAll('.archive-card')].map(card=>({name:card.querySelector('h3')?.innerText.trim(), badges:[...card.querySelectorAll('.archive-badge')].map(x=>x.innerText.trim())}))`),
    text: archivePageText.slice(0, 1800),
  };
  await sleep(200);
  await b.screenshot(path.join(ARTIFACTS, 'human-04-archives.png'), { fullPage: true });

  // 真人小错 3：短名单想一次勾 4 家，看是否能明确阻止。
  const boxes = await ev(`document.querySelectorAll('[data-compare-id]').length`);
  let compareOverflow = null;
  if (boxes >= 4) {
    for (let i = 0; i < 4; i += 1) {
      await ev(`(()=>{const inputs=[...document.querySelectorAll('[data-compare-id]')];inputs[${i}].click();return true})()`);
      await sleep(140);
      if (i === 3) compareOverflow = await ev(`({toast:document.querySelector('#toast')?.innerText||'', count:document.querySelector('#nav-compare-count')?.textContent||''})`);
    }
  }
  out.compareOverflow = compareOverflow;

  // 真人刷新后档案和核验记录还在吗？
  await b.goto(BASE);
  await b.waitFor(async () => (await ev(`!!document.querySelector('#company-input')`)), 8000);
  out.afterReload = await ev(`({archives:document.querySelector('#nav-archive-count')?.textContent, verifications:document.querySelector('#nav-verify-count')?.textContent, compare:document.querySelector('#nav-compare-count')?.textContent})`);
  await click('[data-nav="verifications"]');
  await b.waitFor(async () => (await ev(`document.querySelector('#view-verifications') && !document.querySelector('#view-verifications').hidden`)), 5000);
  out.verifications = {
    countText: await ev(`document.querySelector('#nav-verify-count').textContent`),
    names: await ev(`[...document.querySelectorAll('.verification-card h3')].map(x=>x.innerText.trim())`),
    items: await ev(`[...document.querySelectorAll('.verification-item-head')].map(x=>x.innerText.replace(/\\s+/g,' ').trim())`),
    text: (await ev(`document.querySelector('#verifications-content').innerText`)).slice(0, 1600),
  };
  await sleep(150);
  await b.screenshot(path.join(ARTIFACTS, 'human-05-verifications.png'), { fullPage: true });
} finally {
  out.finishedAt = new Date().toISOString();
  await writeFile(path.join(ARTIFACTS, 'human-sample-test.json'), JSON.stringify(out, null, 2));
  if (b.errors.length) out.browserErrors = b.errors;
  await b.close();
}

console.log(JSON.stringify({
  emptyInputMessage: out.emptyInputMessage,
  samples: out.samples.map((s) => ({
    label: s.label, queryUsed: s.queryUsed,
    searchShort: s.searchShort?.kind, searchFull: s.searchFull?.kind,
    candidate: s.candidatePicked,
    facts: s.stage?.facts?.map((f) => `${f.label}=${f.value}${f.conflict ? ' [黄]' : ''}`),
    auto: s.autoResult?.status || null,
    early: s.earlySubmit?.status || null,
    afterRevise: s.afterRevise || null,
    first: s.firstResult?.status || null,
    firstH2: s.firstResult?.h2 || null,
    second: s.second?.status || null,
    secondH2: s.second?.h2 || null,
    afterOfficialCheck: s.afterOfficialCheck?.status || null,
    error: s.error || null,
  })),
  archives: out.archives?.items,
  archiveLabels: out.archives?.labels,
  compareOverflow: out.compareOverflow,
  afterReload: out.afterReload,
  verifications: out.verifications ? {count: out.verifications.countText, names: out.verifications.names, items: out.verifications.items} : null,
  crashed,
}, null, 2));
if (crashed) process.exitCode = 1;
