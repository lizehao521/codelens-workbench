/**
 * target_preflight 机械闸的纯函数层（R141-C1 · 重新进化第二轮阶段① · attribution=human）。
 *
 * 为什么要有它：引擎 v1.7.1 SKILL.md 已把 target_preflight 写成必要否决项，但它只是文字
 * 纪律，靠执行者自觉（上一轮 N-C1/C2/C3 白跑 32 分钟）。本层把三件事钉成可复算判定：
 *   ① 靶区归属：每个 target 必须落在声明的工作根内，或显式列入 authorized_dirs 白名单；
 *   ② 路径可达：工作根与靶区必须存在且可读写（不存在 = 阻塞读数，不静默跳过）；
 *   ③ 到期日已到：evidence_date > today → FAIL（未到期不得作为当日交付）。
 * 可选远端可达：remote.required=true 时探测失败即否决；非 required 只记 WARN。
 *
 * 本模块无副作用：不读盘、不联网、不 process.exit——存在性 / 可读写由调用方注入 probe，
 * 远端探测结果由 CLI 注入 remoteResult。同一份输入必须逐字节可复算（无时间戳、无绝对路径）。
 */
import path from 'node:path';

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD 且是真实日历日（2026-02-30 不算）。 */
export function isValidIsoDate(s) {
  const str = String(s ?? '');
  if (!ISO_DATE_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** child 是否落在 parent 之内（含 parent 自身）；`..foo` 这种合法文件名不算越界。 */
export function isWithin(parentAbs, childAbs) {
  const rel = path.relative(parentAbs, childAbs);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * 清单校验（空清单 / 坏日期一律拒绝，不冒充通过）。
 * @returns {{ ok: boolean, errors: string[], manifest: object | null }}
 */
export function validateManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['清单必须是 JSON 对象'], manifest: null };
  }
  if (typeof raw.work_root !== 'string' || !raw.work_root.trim()) errors.push('work_root 必须是非空字符串');
  if (!Array.isArray(raw.targets) || raw.targets.length === 0) {
    errors.push('targets 必须是非空数组（空清单不算预检，UNEXEC）');
  } else if (raw.targets.some((t) => typeof t !== 'string' || !t.trim())) {
    errors.push('targets 每项必须是非空字符串');
  }
  if (raw.authorized_dirs !== undefined &&
    (!Array.isArray(raw.authorized_dirs) || raw.authorized_dirs.some((d) => typeof d !== 'string' || !d.trim()))) {
    errors.push('authorized_dirs 必须是字符串数组');
  }
  if (raw.evidence_date !== undefined && !isValidIsoDate(raw.evidence_date)) {
    errors.push('evidence_date 必须是 YYYY-MM-DD 合法日期');
  }
  if (raw.today !== undefined && !isValidIsoDate(raw.today)) errors.push('today 必须是 YYYY-MM-DD 合法日期');
  if (raw.remote !== undefined) {
    const r = raw.remote;
    if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.url !== 'string' || !/^https?:\/\//.test(r.url)) {
      errors.push('remote.url 必须是 http(s) URL');
    }
  }
  if (errors.length) return { ok: false, errors, manifest: null };
  return {
    ok: true,
    errors: [],
    manifest: {
      work_root: raw.work_root,
      targets: raw.targets,
      authorized_dirs: raw.authorized_dirs ?? [],
      evidence_date: raw.evidence_date,
      today: raw.today,
      remote: raw.remote,
    },
  };
}

/**
 * 预检主判定（纯函数）。
 * @param {object} input
 * @param {object} input.manifest      validateManifest 归一后的清单
 * @param {string} input.manifestDir   清单所在目录（work_root / authorized_dirs 相对它解析）
 * @param {string} input.today         YYYY-MM-DD
 * @param {(abs: string) => {exists:boolean,isDir:boolean,readable:boolean,writable:boolean}} input.probe
 * @param {{status:string,reason?:string,summary?:string}} [input.remoteResult]
 */
export function evaluatePreflight({ manifest, manifestDir, today, probe, remoteResult }) {
  const rootAbs = path.resolve(manifestDir, manifest.work_root);
  const authAbs = manifest.authorized_dirs.map((d) => path.resolve(manifestDir, d));
  const failures = [];
  const records = [];

  // ① 靶区归属：工作根内，或显式列入 authorized_dirs（白名单不是一刀切，但须显式）
  for (const t of manifest.targets) {
    const abs = path.resolve(rootAbs, t);
    if (isWithin(rootAbs, abs)) records.push({ path: t, scope: 'work_root', abs });
    else if (authAbs.some((a) => isWithin(a, abs))) records.push({ path: t, scope: 'authorized', abs });
    else {
      records.push({ path: t, scope: 'outside', abs: null });
      failures.push({
        check: 'ownership',
        reason: 'outside_work_root',
        subject: t,
        detail: '不在工作根内，也不在 authorized_dirs 白名单（禁止以邻近目录顶替）',
      });
    }
  }

  // ② 路径可达：只探测归属通过的靶区（越界路径不碰盘）；不存在 / 不可读写都是阻塞读数
  const rootProbe = probe(rootAbs);
  if (!rootProbe.exists) {
    failures.push({ check: 'reachability', reason: 'root_missing', subject: manifest.work_root, detail: `工作根不存在：${manifest.work_root}` });
  } else if (!rootProbe.isDir) {
    failures.push({ check: 'reachability', reason: 'root_not_directory', subject: manifest.work_root, detail: '工作根不是目录' });
  } else if (!rootProbe.readable || !rootProbe.writable) {
    failures.push({ check: 'reachability', reason: 'root_not_writable', subject: manifest.work_root, detail: '工作根不可读写（阻塞）' });
  }
  for (const rec of records) {
    if (rec.scope === 'outside') {
      rec.exists = null;
      rec.readable = null;
      rec.writable = null;
      continue;
    }
    const p = probe(rec.abs);
    rec.exists = p.exists;
    rec.readable = p.readable;
    rec.writable = p.writable;
    if (!p.exists) {
      failures.push({ check: 'reachability', reason: 'target_missing', subject: rec.path, detail: '路径不存在（阻塞读数，不静默跳过）' });
    } else if (!p.readable) {
      failures.push({ check: 'reachability', reason: 'target_unreadable', subject: rec.path, detail: '路径存在但不可读（阻塞）' });
    } else if (!p.writable) {
      failures.push({ check: 'reachability', reason: 'target_unwritable', subject: rec.path, detail: '路径存在但不可写（阻塞）' });
    }
  }

  // ③ 到期日已到：evidence_date > today → 未到期，不得作为当日交付
  let dueStatus = 'SKIP';
  let dueSummary = '未声明 evidence_date（到期日闸不适用）';
  if (manifest.evidence_date) {
    if (manifest.evidence_date > today) {
      dueStatus = 'FAIL';
      dueSummary = `未到期：evidence_date=${manifest.evidence_date} > today=${today}`;
      failures.push({
        check: 'due_date',
        reason: 'not_yet_due',
        subject: manifest.evidence_date,
        detail: `evidence_date=${manifest.evidence_date} 晚于 today=${today}，未到期不得作为当日交付`,
      });
    } else {
      dueStatus = 'PASS';
      dueSummary = `evidence_date=${manifest.evidence_date} ≤ today=${today}`;
    }
  }

  // 可选远端可达：required=true 才否决；非 required 失败只记 WARN
  let remoteStatus = 'SKIP';
  let remoteSummary = '未声明 remote（不要求远端可达）';
  const rm = manifest.remote;
  if (rm && rm.url) {
    const required = rm.required === true;
    if (remoteResult && remoteResult.status === 'PASS') {
      remoteStatus = 'PASS';
      remoteSummary = `远端可达：${rm.url}`;
    } else {
      const detail = (remoteResult && remoteResult.summary) || 'required=true 但未提供远端探测结果（阻塞）';
      const reason = (remoteResult && remoteResult.reason) || 'remote_unreachable';
      if (required) {
        remoteStatus = 'FAIL';
        remoteSummary = `远端不可达（required=true）：${detail}`;
        failures.push({ check: 'remote', reason, subject: rm.url, detail });
      } else {
        remoteStatus = 'WARN';
        remoteSummary = `可选远端不可达（不否决）：${detail}`;
      }
    }
  }

  const failOf = (id) => failures.some((f) => f.check === id);
  const authCount = records.filter((r) => r.scope === 'authorized').length;
  const ownershipSummary = failOf('ownership')
    ? `${failures.filter((f) => f.check === 'ownership').length} 个靶区越出工作根且不在授权白名单`
    : `${records.length} 个靶区全部落在工作根内${authCount ? `（其中 ${authCount} 个经 authorized_dirs 白名单放行）` : ''}`;
  const reachSummary = failOf('reachability')
    ? `${failures.filter((f) => f.check === 'reachability').length} 处阻塞（工作根或靶区不存在 / 不可读写）`
    : `工作根 + ${records.length} 个靶区存在且可读写`;
  const checks = [
    { id: 'ownership', status: failOf('ownership') ? 'FAIL' : 'PASS', summary: ownershipSummary },
    { id: 'reachability', status: failOf('reachability') ? 'FAIL' : 'PASS', summary: reachSummary },
    { id: 'due_date', status: dueStatus, summary: dueSummary },
    { id: 'remote', status: remoteStatus, summary: remoteSummary },
  ];
  const targets = records.map((r) => ({ path: r.path, scope: r.scope, exists: r.exists ?? null, readable: r.readable ?? null, writable: r.writable ?? null }));

  return {
    gate: 'target-preflight',
    version: 1,
    verdict: failures.length ? 'FAIL' : 'PASS',
    today,
    work_root: String(manifest.work_root).split(path.sep).join('/'),
    targets,
    checks,
    failures,
  };
}

/** 稳定文本读数（无时间戳 / 无绝对路径，同输入逐字节一致）。 */
export function renderReportText(report) {
  const failedChecks = report.checks.filter((c) => c.status === 'FAIL').length;
  const head = failedChecks
    ? `[FAIL] target-preflight：${failedChecks} 项检查 FAIL`
    : `[PASS] target-preflight：${report.checks.length} 项检查无 FAIL`;
  const lines = [`${head}（work_root=${report.work_root}；targets=${report.targets.length}；today=${report.today}）`];
  for (const c of report.checks) lines.push(`  [${c.status}] ${c.id}：${c.summary}`);
  for (const f of report.failures) lines.push(`  - [${f.check}] ${f.reason} · ${f.subject} — ${f.detail}`);
  return lines.join('\n');
}
