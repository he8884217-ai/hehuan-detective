/**
 * 初查 · 30 秒极简初筛（从严版）
 *
 * 规则：关键资料查不到、用户也没有补充的，按“缺失/最坏情况”处理，不当作通过。
 * 任何可确认的风险信号都不跳过；初查未通过后，用户仍可自愿进入复查补充了解，
 * 但复查不会自动改写初查的结论。
 */

/** 初查必须确认的六项关键资料。工商注册号作为补充项，不作为硬门槛。 */
export const FIRST_GATE_REQUIRED = [
  { key: 'creditCode', label: '统一社会信用代码' },
  { key: 'legalRepresentative', label: '法定代表人' },
  { key: 'registeredCapital', label: '注册资本' },
  { key: 'foundedAt', label: '成立日期' },
  { key: 'status', label: '经营状态' },
  { key: 'insuredCount', label: '参保人数' },
];

export const QUESTION_OPTIONS = {
  subject: [
    { value: 'consistent', label: '是同一家', hint: '招聘、面试、签约、发薪说的是同一主体' },
    { value: 'explained', label: '有差异，对方解释过', hint: '例如集团招聘、子公司签约，但还未见到书面' },
    { value: 'unclear', label: '有差异，暂时说不清', hint: '招聘方、签约方或发薪方对不上' },
    { value: 'unknown', label: '还没确认', hint: '这次没聊到，或对方没有明确回答' },
  ],
  feeRisk: [
    { value: 'none', label: '没有提到', hint: '这次沟通里没有出现先交钱、贷款、押证件、借账户等要求' },
    { value: 'seen', label: '有，要求先交钱/贷款等', hint: '例如培训费、押金、保证金、设备费、培训贷或借账户走账' },
    { value: 'untalked', label: '还没谈到', hint: '面试还没聊到这一块' },
  ],
  supplementStatus: [
    { value: 'normal', label: '存续 / 在业 / 开业', hint: '仍正常登记经营' },
    { value: 'abnormal', label: '注销 / 吊销 / 停业 / 清算', hint: '已不再正常经营' },
    { value: 'unknown', label: '我不确定', hint: '不确定不能当作通过' },
  ],
  riskManual: [
    { value: 'clear', label: '官网查过：都没有', hint: '被执行、失信被执行人、限制消费均未见记录' },
    { value: 'executed', label: '仅查到被执行人记录', hint: '有被执行记录，但未看到失信/限制消费' },
    { value: 'dishonest', label: '有失信 / 限制消费', hint: '官网显示失信被执行人或限制高消费等记录' },
    { value: 'unknown', label: '还没查到 / 不确定', hint: '不确定不能当作没有风险' },
  ],
};

function factMap(facts) {
  return Object.fromEntries((facts || []).map((f) => [f.key, f]));
}

function autoRiskReason(risk) {
  const titles = (risk?.matches || []).map((m) => m.title).filter(Boolean);
  if (!titles.length) return '';
  return `公开检索出现了 ${titles.length} 条涉及被列为被执行人、失信被执行人等风险报道。这属于较明显的执行/失信风险线索，具体标题与来源见下方“公开检索看到的线索”。`;
}

export function evaluateFirstLevel({ facts = [], risk = { level: 'unknown', matches: [] }, answers = {}, final = false } = {}) {
  const f = factMap(facts);
  const statusAuto = f.status?.found && !f.status?.conflict
    ? (f.status.value === 'normal' || f.status.value === 'abnormal' ? f.status.value : 'unknown')
    : 'unknown';
  const manualStatus = ['normal', 'abnormal'].includes(answers.supplementStatus) ? answers.supplementStatus : 'unknown';
  const status = statusAuto !== 'unknown' ? statusAuto : manualStatus;
  const statusText = statusAuto !== 'unknown'
    ? f.status.display
    : manualStatus === 'normal' ? '存续 / 在业（你补充）'
      : manualStatus === 'abnormal' ? '注销 / 吊销 / 停业 / 清算（你补充）' : '暂未查到';
  const insured = f.insuredCount?.found && !f.insuredCount?.conflict ? Number(f.insuredCount.value) : null;
  const subject = answers.subject || '';
  const feeRisk = answers.feeRisk || '';

  // 风险结果：自动查询失败时是 unknown；用户可到官网查后补为 clear/executed/dishonest。
  const autoRisk = ['clear', 'danger', 'watch', 'unknown'].includes(risk?.level) ? risk.level : 'unknown';
  const manualRisk = answers.riskManual || '';
  let effectiveRisk = autoRisk;
  if (autoRisk === 'danger') effectiveRisk = 'danger';
  else {
    if (manualRisk === 'dishonest') effectiveRisk = 'danger';
    else if (manualRisk === 'executed') effectiveRisk = 'warning';
    else if (manualRisk === 'clear') effectiveRisk = 'clear';
    else if (autoRisk === 'watch') effectiveRisk = 'watch';
    else if (autoRisk === 'clear') effectiveRisk = 'clear';
    else effectiveRisk = 'unknown';
  }

  const hardReasons = [];
  if (status === 'abnormal') {
    hardReasons.push(`经营状态显示为「${statusText}」，已经不是正常登记经营的状态，初查不推荐继续投入时间。`);
  }
  if (effectiveRisk === 'danger') {
    hardReasons.push(autoRisk === 'danger'
      ? autoRiskReason(risk)
      : '你在官网查到有失信被执行人、限制消费等记录。这类记录值得优先核实，初查从严视为未通过。');
  }
  if (feeRisk === 'seen') {
    hardReasons.push('你反馈对方要求先交钱、办理贷款、扣押证件或借用账户。无论公司大小，遇到这类要求都建议先停下来，不付款、不办贷款、不交证件原件。');
  }
  if (subject === 'unclear') {
    hardReasons.push('你反馈招聘、面试、签约或发薪主体对不上，而且暂时没有得到清楚解释。初查不推荐急着往下签。');
  }

  const missing = [];
  const conflicts = [];
  const substitutes = [];
  for (const { key, label } of FIRST_GATE_REQUIRED) {
    if (key === 'status') {
      if (status === 'unknown') {
        const conflictNote = f.status?.found && f.status?.conflict;
        missing.push({
          key: 'status', label,
          reason: conflictNote
            ? '「经营状态」的公开来源不一致，这属于身份/经营资格的关键项，仍需你核对确认后才算通过。'
            : '「经营状态」没有从公开渠道查到，你也没有补充。按最坏情况视为未确认，不能当作通过。',
          hint: '请打开国家企业信用信息公示系统核验；查到后可在右侧第 01 问补充。',
        });
      }
      continue;
    }
    const fact = f[key];
    if (!fact?.found) {
      if (key === 'insuredCount' && f.employeeCount?.found) {
        substitutes.push({
          key, label,
          reason: `「${label}」没有自动查到，但有 A 股公开资料里的员工人数 ${f.employeeCount.display}。员工人数不等于参保人数，本次只作用工规模参考，标黄为“待核实”放行，不冒充参保人数。`,
          hint: '可以到国家企业信用信息公示系统或年报核对实际参保人数后补充；面谈时问清社保缴纳主体和人数。',
        });
        continue;
      }
      missing.push({
        key, label,
        reason: `「${label}」没有从公开渠道查到，你也没有补充。按最坏情况视为未确认，不能当作通过。`,
        hint: '可以在上方对应资料卡点“我来补充这项”，或到官方入口查后填入。',
      });
    } else if (fact.conflict) {
      if (key === 'creditCode') {
        // 信用代码是主体身份锚点；它冲突时仍按未确认处理，不能用“信息不完整”带过。
        missing.push({
          key, label,
          reason: '「统一社会信用代码」的公开来源不一致，主体身份还没有对齐；这属于关键锚点，需核对后才算通过。',
          hint: '请到官方入口核对后，在上方对应资料卡点“我核对后补充这项”确认。',
        });
      } else {
        conflicts.push({
          key, label,
          reason: `「${label}」的公开来源不一致，已暂按主要来源显示。它有内容但未统一，按“信息不完整”标黄，不当作完全缺失。`,
          hint: '建议到官方入口核对后，在对应资料卡点“我核对后补充这项”确认。',
        });
      }
    }
  }
  if (effectiveRisk === 'unknown') {
    missing.push({
      key: 'judicial', label: '被执行 / 失信 / 限制消费',
      reason: '被执行、失信情况还没有确认。按最坏情况不能当作没有记录。',
      hint: '请到中国执行信息公开网查询；查到后可以在右侧第 03 问补充。',
    });
  }
  if (!subject || subject === 'unknown') {
    missing.push({
      key: 'subject', label: '招聘、签约、发薪是否同一家',
      reason: '招聘、面试、签约、发薪是否同一家还没有确认。按最坏情况不能当作主体一致。',
      hint: '这只有实际沟通过的你知道。可以先选“还没确认”，但不会当作通过。',
    });
  }
  if (!feeRisk || feeRisk === 'untalked') {
    missing.push({
      key: 'feeRisk', label: '是否要求先交钱或贷款',
      reason: '是否要求先交钱、贷款或扣押证件还没有确认。按最坏情况不能当作没有风险。',
      hint: '公开资料查不到；面谈前未谈到时，可以按“还没谈到”提交，但初查会从严不通过。',
    });
  }

  const answeredAdverse = [];
  if (subject === 'explained') {
    answeredAdverse.push('招聘或签约主体有差异，对方解释过但还没有书面确认。按从严原则，初查不把这种情况当作“主体一致”。');
  }
  // 说明：subject=unclear、feeRisk=seen 已在 hardReasons 中。

  const missingReasons = missing.map((m) => m.reason);
  const conflictWarnings = conflicts.map((c) => `「${c.label}」公开来源不一致，先标黄为“信息不完整”；建议核对官方登记，但不会仅因此直接判不通过。`);
  const substituteWarnings = substitutes.map((s) => s.reason);
  const warnings = [];
  warnings.push(...conflictWarnings);
  warnings.push(...substituteWarnings);
  if (effectiveRisk === 'clear') warnings.push('公开检索暂未看到明显的失信/被执行记录；公开搜索不等于官方无记录，仍建议自己到官方入口核验。');
  if (effectiveRisk === 'watch') warnings.push('公开检索出现“被执行人 / 执行标的”相关报道（未到失信或限高）。这不等于公司不靠谱，也不等于失信；建议核实执行金额、案由和是否已履行，初查先标黄放行。');
  if (effectiveRisk === 'warning') warnings.push('你在官网查到有被执行人记录（未达到失信）。这不等于失信，也不直接一票否决；建议核实执行金额、案由和是否已履行，初查先标黄放行。');
  if (insured === 0) warnings.push('公开摘要显示参保人数为 0 人。这不等于一定有问题，可能是年报未同步、由关联公司缴纳或使用外包，但值得问清实际用工和社保主体。');
  if (feeRisk === 'none') warnings.push('这次沟通没有提到收费或贷款；不代表以后一定不会出现，任何环节要求先交钱都请先停一下。');
  const userSuppliedCount = FIRST_GATE_REQUIRED.filter(({ key }) => key !== 'status' && f[key]?.evidence?.[0]?.source === '你补充').length + (manualStatus !== 'unknown' ? 1 : 0);
  if (userSuppliedCount > 0) warnings.push(`有 ${userSuppliedCount} 项关键资料是你补充的，尚未独立核验；建议保存官方查询记录。`);
  if (!userSuppliedCount && !f.registrationNumber?.found) warnings.push('工商注册号暂未查到；它不影响初查，但如果以后需要核对主体，可以补上。');

  const makeResult = (decision, blocking) => {
    if (decision === 'continue') {
      const riskWatch = effectiveRisk === 'watch' || effectiveRisk === 'warning';
      const incomplete = conflicts.length > 0 || substitutes.length > 0 || riskWatch;
      const pendingCount = conflicts.length + substitutes.length + (riskWatch ? 1 : 0);
      const pendingParts = [];
      if (conflicts.length) pendingParts.push(`公开来源不一致 ${conflicts.length} 项`);
      if (substitutes.length) pendingParts.push(`用员工人数作参保参考 ${substitutes.length} 项`);
      if (riskWatch) pendingParts.push('被执行人记录待核实（非失信）');
      return {
        decision, blocking: null,
        incomplete,
        potentialRisk: incomplete,
        headline: incomplete ? '初查通过 · 信息不完整（潜在风险）' : '初查通过 · 可以继续了解',
        summary: incomplete
          ? `六项资料都有来源，其中 ${pendingParts.join('、')}标黄待核对。按黄色放行，可以继续了解；标黄不等于已确认。`
          : '六项资料齐全，公开检索未见红线。可以继续了解。',
        reasons: [], cautions: [...new Set(warnings)], missing: [], conflicts, substitutes,
        status: { value: status, text: statusText, automatic: statusAuto !== 'unknown' },
        risk: effectiveRisk,
      };
    }
    // 已经有明确红线时，原因只聚焦在真正的红线上；缺失项仍保留在 missing 里，
    // 不再把“没查到这个字段”和“先交培训费”等红线并列，避免把严重问题稀释成资料问题。
    const redReasons = [...new Set([...hardReasons, ...answeredAdverse])];
    const allReasons = redReasons.length ? redReasons : [...new Set(missingReasons)];
    const hard = blocking === 'red';
    return {
      decision: 'not_recommended', blocking,
      headline: hard ? '暂不推荐 · 初查未通过' : '资料不足 · 从严按未通过处理',
      summary: hard
        ? '出现需要停下来的信号。先别投入时间，更不要交钱、贷款或签材料。'
        : '多项关键信息未确认，按最坏情况处理。补齐资料后再看结论；也可进复查，但它不会替初查翻案。',
      reasons: allReasons,
      cautions: [...new Set(warnings)],
      missing,
      conflicts,
      substitutes,
      incomplete: conflicts.length > 0,
      status: { value: status, text: statusText, automatic: statusAuto !== 'unknown' },
      risk: effectiveRisk,
    };
  };

  // 预览用途（答到一半）：已有明确风险或已知道的不利回答，直接按未通过展示。
  if (hardReasons.length || answeredAdverse.length) return makeResult('not_recommended', hardReasons.length ? 'red' : 'red');
  // 未点“生成结论”之前，缺失信息只提示补齐，不自动判失败。
  if (!final && missing.length) {
    return {
      decision: 'pending', blocking: null,
      headline: '还差一些信息，请先补齐或按最坏情况提交',
      summary: `还有 ${missing.length} 项未确认：${missing.map((m) => m.label).join('、')}。可先补充；直接生成结论会按最坏情况处理。`,
      reasons: [], cautions: [...new Set(warnings)], missing, conflicts, substitutes,
      status: { value: status, text: statusText, automatic: statusAuto !== 'unknown' },
      risk: effectiveRisk,
    };
  }
  if (missing.length) return makeResult('not_recommended', 'missing');
  return makeResult('continue');
}

/**
 * 把初查未通过原因按“身份 / 状态 / 风险”归类，避免 0/6 样本一次列 6–7 条平铺原因。
 * 只改展示分组，不改变任何判定或原因文本。
 */
export function groupFirstGateReasons(reasons = []) {
  const groups = [
    { id: 'identity', label: '身份 / 主体', items: [] },
    { id: 'status', label: '状态 / 经营资料', items: [] },
    { id: 'risk', label: '风险 / 收费', items: [] },
  ];
  for (const reason of reasons || []) {
    const text = String(reason || '');
    if (/统一社会信用代码|法定代表人|主体|同一家|签约|发薪/.test(text)) groups[0].items.push(text);
    else if (/注册资本|成立日期|经营状态|参保人数|员工人数/.test(text)) groups[1].items.push(text);
    else groups[2].items.push(text);
  }
  return groups.filter((g) => g.items.length);
}
