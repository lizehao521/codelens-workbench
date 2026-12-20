(async () => {
  const sessionId = new URLSearchParams(location.search).get('session') || 'demo-session-001';
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);

  // ── 规则契约加载与 overview 解耦（Spec §3 / AC-08 补强）──
  // /api/rsi/rules 无需 session。缺 session / 坏 session 时 overview 返回
  // 400/404；若沿用「overview 失败就整页 return」，独立端点将永远不可达、
  // 规则清单也渲染不出来。故两者并行发起，overview 失败只降级数据区。
  const CONTRACT_PATTERN = '^(R[1-6]):';
  function deriveRuleIds(pattern) {
    const m = /R\[(\d)-(\d)\]/.exec(pattern || '');
    if (!m) return [];
    const ids = [];
    for (let i = Number(m[1]); i <= Number(m[2]); i++) ids.push('R' + i);
    // 契约执行顺序 R1→R2→R3→R4→R6→R5（R6.order=5、R5.order=6）。
    // 编号顺序末两条按契约对调，内置切片的 order 才不与契约冲突。
    if (ids.length >= 2) {
      const tail = ids.splice(ids.length - 2, 2);
      ids.push(tail[1], tail[0]);
    }
    return ids;
  }
  const MIN_CONTRACT_SLICE = {
    version: 'rsi-rules-contract-v1',
    reasonRuleIdPattern: CONTRACT_PATTERN,
    rules: deriveRuleIds(CONTRACT_PATTERN).map((id, i) => ({ id, order: i + 1, name: id })),
    states: [
      { state: 'improved', label: '已改进', tone: 'success' },
      { state: 'not_improved', label: '未改进', tone: 'warning' },
      { state: 'refused', label: '拒收', tone: 'danger' },
      { state: 'undecidable', label: '无法判定', tone: 'warning' },
      { state: 'skipped', label: '跳过', tone: 'muted' },
      { state: 'error', label: '桥接故障', tone: 'danger' },
    ],
    judgeRunStates: [
      { state: 'pass', label: '通过', tone: 'success' },
      { state: 'fail', label: '未通过', tone: 'danger' },
      { state: 'inconclusive', label: '未定论', tone: 'warning' },
    ],
  };

  // 独立端点带 3s 超时：旧后端挂起时不能让看板一直等；任何失败都返回 null。
  async function fetchStandaloneContract() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const res = await fetch('/api/rsi/rules', { cache: 'no-store', signal: ctrl.signal });
      if (!res.ok) return null;
      const raw = await res.json();
      return (raw && Array.isArray(raw.rules) && raw.rules.length) ? raw : null;
    } catch (e) { return null; }
    finally { clearTimeout(timer); }
  }

  const [overviewResult, standaloneContract] = await Promise.all([
    fetch(`/api/rsi/overview?session=${sessionId}`, { cache: 'no-store' })
      .then(async (res) => (res.ok
        ? { ok: true, body: await res.json() }
        : { ok: false, body: await res.text(), status: res.status }))
      .catch((e) => ({ ok: false, body: String((e && e.message) || e || '网络不可达') })),
    fetchStandaloneContract(),
  ]);

  let data;
  let overviewError = '';
  if (overviewResult.ok) {
    data = overviewResult.body;
  } else {
    // 错误体是 JSON（{error:{code,message}}）：取出 message，给一句人话而不是原始串
    let errMsg = String(overviewResult.body || '').slice(0, 200);
    try {
      const j = JSON.parse(overviewResult.body);
      errMsg = j?.error?.message || j?.error || errMsg;
    } catch (e) { /* 非 JSON 原样展示 */ }
    overviewError = '会话数据不可用：' + errMsg;
    // 空数据骨架：既有渲染循环按空集合跑，不白屏；规则清单仍完整渲染。
    data = {
      session: { id: sessionId, title: '—', provider: '—', model: '—', created_at: null },
      judgeRuns: [], verdictsByRun: {}, rsiRuns: [], attributions: [], eval: null, rules: null,
    };
  }

  // 契约优先级：overview.rules（同源） → 独立端点 → 内置切片。
  let contract = (data.rules && Array.isArray(data.rules.rules) && data.rules.rules.length)
    ? data.rules
    : (standaloneContract || null);
  let rulesNote = '';
  if (!contract) {
    contract = MIN_CONTRACT_SLICE;
    rulesNote = '接口未下发规则契约（旧后端或独立端点不可达），已按内置契约切片完成规则染色；完整规则清单请查看 /api/rsi/rules。';
  }
  const CSSV = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (overviewError) {
    // 保留原有 "API failed: ..." 文本，但不再整页替换 DOM；规则清单照常可见。
    const hdr = document.getElementById('hdr');
    if (hdr) {
      hdr.insertAdjacentHTML('afterend',
        `<div class="card" style="margin-bottom:20px;border-color:var(--red)">
           <div style="color:var(--red);font-size:12px">${esc(overviewError)}</div>
           <div style="color:var(--gray-2);font-size:11px;margin-top:6px">会话数据不可用（缺 session 或会话不存在）；规则契约取自 GET /api/rsi/rules，下方规则清单仍可查看。</div>
         </div>`);
    }
  }

  // 违规染色一律按契约派生：rules[].id 集合 + reasonRuleIdPattern，
  // 不再硬编码「排除 R1/R3/R4/R5/R6」的列表（C8 漏 R2 的根因）。
  const ruleIds = (contract.rules || []).map((r) => r.id);
  let reasonRe = null;
  try { reasonRe = new RegExp(contract.reasonRuleIdPattern || CONTRACT_PATTERN); } catch (e) { reasonRe = null; }
  function ruleIdFromReason(reason) {
    if (!reasonRe) return null;
    reasonRe.lastIndex = 0;
    const m = reasonRe.exec(reason);
    const id = m && m[1] ? m[1] : null;
    return id && ruleIds.includes(id) ? id : null;
  }
  const isViolation = (reason) => ruleIdFromReason(reason) !== null;
  const stateOf = (state) => (contract.states || []).find((s) => s.state === state) || null;
  const stateLabel = (state) => stateOf(state)?.label || state;
  const stateTone = (state) => stateOf(state)?.tone || 'muted';
  const v = data.verdictsByRun;

  // ── Header ──
  document.getElementById('session-title').textContent = data.session.title;
  document.getElementById('session-meta').textContent =
    `${data.session.provider} / ${data.session.model}  ·  session_id=${data.session.id}`;
  document.getElementById('gen-count').textContent = data.judgeRuns.length;

  const latest = data.rsiRuns.at(-1);
  if (latest) {
    const vt = document.getElementById('latest-verdict');
    // 中文标签按契约 states[].label，tone 按 states[].tone；英文原串保留在 title。
    vt.textContent = stateLabel(latest.verdict);
    vt.title = latest.verdict;
    vt.className = 'verdict-tag ' + latest.verdict + ' tone-' + stateTone(latest.verdict);
  }

  // 代码修复族的目标读数：没有代码修复任务时不出这条线，避免空图例。
  const hasTestPassRate = data.judgeRuns.some((run) =>
    (v[String(run.id)] || []).some((x) => x.criterion === 'task.test_pass_rate'));
  const criteriaOf = {
    '成功率': 'tool.success_rate',
    '审批摩擦（反转）': 'approval.friction',
    '预算效率（反转）': 'budget.efficiency',
    '代码修复通过率': 'task.test_pass_rate',
  };

  // ── Metric strip (last gen vs previous) ──
  // 先渲染指标条：ECharts 走 CDN，离线时请求可能长时间挂起，不能让它挡住数据。
  const strip = document.getElementById('metric-strip');
  const last2 = data.judgeRuns.slice(-2);
  const last2V = last2.map(r => v[String(r.id)] || []);
  const tiles = [
    { label: 'tool.success_rate', key: 'tool.success_rate', color: CSSV('--accent') },
    { label: 'approval.friction',  key: 'approval.friction', color: CSSV('--violet'), invert: true },
    { label: 'budget.efficiency',  key: 'budget.efficiency', color: CSSV('--amber'), invert: true },
    ...(hasTestPassRate
      ? [{ label: 'task.test_pass_rate', key: 'task.test_pass_rate', color: CSSV('--green') }]
      : []),
    { label: 'judge score',        key: null, color: CSSV('--green') },
    { label: 'coverage',           key: null, color: CSSV('--muted') },
  ];
  const lastGen = data.judgeRuns[data.judgeRuns.length - 1];
  const prevGen = data.judgeRuns[data.judgeRuns.length - 2];
  for (const t of tiles) {
    let val, prev;
    if (t.key) {
      // overview 失败时 last2V 为空数组，不能用 [1].find 直接取（会 TypeError 中断整页渲染）。
      val = (last2V[1] || []).find(x => x.criterion === t.key)?.score ?? null;
      prev = (last2V[0] || []).find(x => x.criterion === t.key)?.score ?? null;
    } else if (t.label === 'judge score') {
      val = lastGen?.score ?? null; prev = prevGen?.score ?? null;
    } else {
      val = lastGen?.coverage ?? null; prev = prevGen?.coverage ?? null;
    }
    if (t.invert) { val = val != null ? 1 - val : null; prev = prev != null ? 1 - prev : null; }
    const d = val != null && prev != null ? (val - prev) : null;
    const dStr = d != null ? (d > 0 ? `▲ ${d.toFixed(3)}` : `▼ ${Math.abs(d).toFixed(3)}`) : '';
    const dClass = d != null ? (d > 0 ? 'up' : d < 0 ? 'down' : '') : '';
    strip.insertAdjacentHTML('beforeend',
      `<div class="metric-tile">
         <div class="label">${t.label}</div>
         <div class="val" style="color:${t.color}">${val != null ? val.toFixed(3) : '—'}</div>
         <div class="delta ${dClass}">${dStr}</div>
       </div>`);
  }

  // ── Chart ──
  // 指标条已就绪；这里最多等 6s 让 CDN 的 echarts 落地，拿不到就降级。
  const chartEl = document.getElementById('chart');
  let chart = null;
  // overview 失败时不再空等 CDN 6s，让规则清单尽快可见。
  for (let i = 0; i < 40 && typeof echarts === 'undefined' && !overviewError; i++) {
    await new Promise((r) => setTimeout(r, 150));
  }
  if (typeof echarts !== 'undefined') chart = echarts.init(chartEl, null, { renderer: 'canvas' });
  const gens = data.judgeRuns.map((_, i) => 'g' + (i + 1));

  function series(name, direction, extractor, color) {
    const raw = data.judgeRuns.map((run) => {
      const verdicts = v[String(run.id)] || [];
      const ve = verdicts.find(x => x.criterion === extractor);
      const val = ve?.score ?? null;
      return direction === 'down' && val != null ? 1 - val : val; // 反转 down 向指标，让所有曲线"向上=变好"
    });
    return {
      name, type: 'line', smooth: true, data: raw,
      lineStyle: { width: 2.5, color, shadowBlur: 10, shadowColor: color + '80' },
      itemStyle: { color, borderWidth: 2, borderColor: CSSV('--bg-1') },
      symbolSize: 10,
      areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: color + '30' }, { offset: 1, color: color + '00' }
      ])},
    };
  }

  if (!chart) {
    chartEl.innerHTML = '<div style="padding:24px;color:var(--muted);font-family:var(--mono);font-size:12px">ECharts CDN 未加载（离线环境），趋势图不可用；指标条仍可使用。</div>';
  } else chart.setOption({
    grid: { top: 30, left: 50, right: 30, bottom: 30 },
    tooltip: {
      backgroundColor: CSSV('--bg-1'), borderColor: CSSV('--border'), textStyle: { color: CSSV('--text'), fontFamily: 'JetBrains Mono' },
      formatter: (ps) => {
        const g = gens[ps[0].dataIndex];
        let s = `<b>${g}</b><br>`;
        for (const p of ps) if (p.value != null) {
          const raw = data.judgeRuns[p.dataIndex];
          const origV = (v[String(raw.id)] || []).find(x => x.criterion === criteriaOf[p.seriesName]);
          const real = origV?.score ?? p.value;
          s += `<span style="color:${p.color}">●</span> ${p.seriesName}: ${real?.toFixed(3) ?? '—'}<br>`;
        }
        return s;
      }
    },
    legend: { textStyle: { color: CSSV('--text-dim'), fontFamily: 'JetBrains Mono' }, top: 0, right: 0 },
    xAxis: { type: 'category', data: gens, axisLine: { lineStyle: { color: CSSV('--border') } }, axisLabel: { color: CSSV('--text-dim'), fontFamily: 'JetBrains Mono' } },
    yAxis: { type: 'value', min: 0.4, max: 1, axisLine: { show: false }, splitLine: { lineStyle: { color: CSSV('--border') } }, axisLabel: { color: CSSV('--muted'), fontFamily: 'JetBrains Mono', formatter: v => v.toFixed(1) } },
    series: [
      series('成功率',               'up',   'tool.success_rate',  CSSV('--accent')),
      series('审批摩擦（反转）',       'down', 'approval.friction',  CSSV('--violet')),
      series('预算效率（反转）',       'down', 'budget.efficiency',  CSSV('--amber')),
      ...(hasTestPassRate ? [series('代码修复通过率', 'up', 'task.test_pass_rate', CSSV('--green'))] : []),
    ],
  });
  if (chart) window.addEventListener('resize', () => chart.resize());

  // ── RSI list ──
  const list = document.getElementById('rsi-list');
  list.innerHTML = '';
  for (const r of data.rsiRuns) {
    const reasons = JSON.parse(r.reasons_json || '[]');
    const items = reasons.map(reason => {
      const rid = ruleIdFromReason(reason);
      // 命中任一契约规则（含 R2）即为违规染色，不套用「通过」色（AC-06）。
      const isOk = !isViolation(reason);
      const tag = rid ? ` title="${esc(rid)}"` : '';
      return `<li class="${isOk ? 'ok' : ''}"${tag}>${esc(reason)}</li>`;
    }).join('');
    const emptyMsg = r.verdict === 'improved' ? '<li class="ok">全部指标严格变好</li>' : '';
    list.insertAdjacentHTML('beforeend',
      `<div class="rsi-item">
         <div class="g"><b>${r.prev_generation}</b> → <b>${r.generation}</b></div>
         <div class="v-tag ${r.verdict} tone-${stateTone(r.verdict)}" title="${esc(r.verdict)}">${esc(stateLabel(r.verdict))}</div>
         <div class="reasons">${items || emptyMsg}</div>
         <div class="exit">exit ${r.exit_code ?? '?'}</div>
       </div>`);
  }

  // ── Sidebar stats ── 按契约 states[] 的 6 态派生，不再只统计 4 态
  const counts = {};
  for (const r of data.rsiRuns) counts[r.verdict] = (counts[r.verdict] || 0) + 1;
  for (const st of (contract.states || [])) {
    const el = document.querySelector(`[data-state="${st.state}"]`);
    if (el) {
      el.textContent = counts[st.state] || 0;
      el.title = st.label;
    }
  }

  // Exit bars
  const exitCounts = {};
  for (const r of data.rsiRuns) exitCounts[r.exit_code] = (exitCounts[r.exit_code] || 0) + 1;
  const total = data.rsiRuns.length || 1;
  for (const code of [0, 1, 2, 3]) {
    const cnt = exitCounts[code] || 0;
    const h = Math.max(10, (cnt / total) * 100);
    const bar = document.querySelector(`.exit-bar.e${code}`);
    bar.style.height = h + '%';
    bar.textContent = cnt;
  }

  // Run list —— 判据塔 run 级 3 态按契约显示中文标签，英文原串保留在 title。
  const runStateLabel = (state) =>
    (contract.judgeRunStates || []).find((s) => s.state === state)?.label || state;
  const rl = document.getElementById('run-list');
  rl.innerHTML = '';
  data.judgeRuns.forEach((run, i) => {
    rl.insertAdjacentHTML('beforeend',
      `<div class="run-item ${run.verdict}">
         <span class="g">g${i+1}</span>
         <span style="color:var(--gray-2)">·</span>
         <span title="${esc(run.verdict)}">${esc(runStateLabel(run.verdict))}</span>
         <span class="sv" style="margin-left:auto">score ${(run.score*100).toFixed(1)}%</span>
       </div>`);
  });

  // Attributions list (π' 增量)
  const al = document.getElementById('attr-list');
  al.innerHTML = '';
  const attrs = data.attributions || [];
  if (attrs.length === 0) {
    al.innerHTML = '<div style="font-size:11px;color:var(--gray-2);font-style:italic">暂无归因经验</div>';
  } else {
    attrs.forEach(a => {
      const lessonHtml = a.lesson
        .replace(/(tool|approval|budget|success_rate|friction|efficiency)/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br>');
      const ts = new Date(a.created_at).toLocaleTimeString();
      al.insertAdjacentHTML('beforeend',
        `<div class="attr-item">
           <div class="g">policy_version ${a.policy_version}</div>
           <div class="lesson">${lessonHtml}</div>
           <div class="ts">${ts}</div>
         </div>`);
    });
  }

  // ── 规则契约清单 ── 消费 data.rules（或独立端点）；缺失时给中性提示，不白屏
  const orderedRules = [...(contract.rules || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const orderEl = document.getElementById('rules-order');
  const rulesListEl = document.getElementById('rules-list');
  const rulesNoteEl = document.getElementById('rules-note');
  if (rulesNote) rulesNoteEl.textContent = rulesNote;
  if (orderedRules.length) {
    orderEl.textContent = '执行顺序 ' + orderedRules.map((r) => r.id).join('→')
      + '，编号顺序不等于执行顺序';
  } else {
    orderEl.textContent = '规则契约不可用';
  }
  const hasDetails = orderedRules.some((r) => r.appliesWhen || r.criterion || r.onHit);
  if (!hasDetails) {
    rulesListEl.innerHTML = '<div class="rules-note">规则详情未随接口下发，当前仅按契约完成原因染色与状态标注。</div>';
  } else {
    for (const rule of orderedRules) {
      rulesListEl.insertAdjacentHTML('beforeend',
        `<div class="rule-row">
           <div class="rh">
             <span class="rid">${esc(rule.id)}</span>
             <span class="rname">${esc(rule.name || rule.id)}</span>
             <span class="rstep">第 ${rule.order ?? '?'} 步</span>
           </div>
           <dl>
             <dt>适用条件</dt><dd>${esc(rule.appliesWhen || '—')}</dd>
             <dt>判断标准</dt><dd>${esc(rule.criterion || '—')}</dd>
             <dt>响应要求</dt><dd>${esc(rule.onHit || '—')}</dd>
           </dl>
         </div>`);
    }
  }
})();
