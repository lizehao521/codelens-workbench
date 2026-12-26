/**
 * V9 复算执行器（R13-复评 · v2.88.2）：把「可复算」从纸面变成真跑。
 *
 * 为什么加：R13 维修把 telemetry 的 `evidence_cmd` 收紧到只读前缀白名单，但**闸从不执行命令**，
 * 于是「命令造假 / 值虚标」在闸眼里完全看不出来 —— 白名单只证明"写的是只读命令"，不证明"数是真的"。
 *
 * 安全边界（为什么要解析 argv 而不是交给 shell）：
 *   - 只支持三种命令形态，逐段解析成 argv 后用 `spawnSync(..., {shell:false})` 执行：
 *       `node -e "<js>"` ／ `sqlite3 -readonly <db> "<sql>"` ／ `git <log|rev-list|show> …`
 *   - 解析不出来 → 不执行、判 FAIL（"写了个闸不认的命令形态"本身就是不可复算）；
 *   - 超时 5s、输出上限 64KB、只认 stdout 里的**最后一个整数**，与台账 `value` 比对；
 *   - 不允许 `|` `;` `&&` `` ` `` `$(` 等拼接（有则 FAIL），避免把闸变成任意代码执行面。
 */

import { spawnSync } from 'node:child_process';

const TIMEOUT_MS = 5000;
const MAX_OUTPUT = 64 * 1024;
const SHELL_META = /[|;&`<>]|\$\(/;

/** 把 evidence_cmd 解析成 argv；不支持 / 含拼接符 → null。 */
export function parseEvidenceCmd(cmd) {
  const s = String(cmd ?? '').trim();
  if (!s) return null;
  // 只对**引号外**的文本查拼接符：`node -e "...;..."` 里的分号是 JS 语句分隔，不是 shell 拼接。
  const outside = s.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");
  if (SHELL_META.test(outside)) return null;
  const quoted = (re) => re.exec(s);

  // node -e "<js>"
  const nodeM = quoted(/^node\s+-e\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/);
  if (nodeM) {
    const raw = nodeM[1].slice(1, -1);
    return { argv: ['node', '-e', raw], kind: 'node-e' };
  }
  // sqlite3 -readonly <db> "<sql>"
  const sqliteM = quoted(/^sqlite3\s+-readonly\s+(\S+)\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/);
  if (sqliteM) return { argv: ['sqlite3', '-readonly', sqliteM[1], sqliteM[2].slice(1, -1)], kind: 'sqlite' };
  // git log / rev-list / show（只允许多行只读子命令，参数按空白切分）
  const gitM = /^git\s+(log|rev-list|show)\s+[^|;&`$<>]*$/.exec(s);
  if (gitM) return { argv: s.split(/\s+/), kind: `git-${gitM[1]}` };

  return null;
}

/** 执行一次复算，返回 { ok, value?, stdout, reason? }。 */
export function runEvidenceCmd(cmd) {
  const parsed = parseEvidenceCmd(cmd);
  if (!parsed) return { ok: false, reason: '命令形态不被复算器支持（只认 node -e / sqlite3 -readonly / git log|rev-list|show，且禁 | ; & ` < > $( 拼接）' };
  const res = spawnSync(parsed.argv[0], parsed.argv.slice(1), {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: MAX_OUTPUT,
    shell: false,
  });
  const stdout = String(res.stdout ?? '');
  const stderr = String(res.stderr ?? '');
  if (res.error) return { ok: false, reason: `执行失败：${res.error.message}`, stdout, stderr };
  if (res.status !== 0) return { ok: false, reason: `退出码 ${res.status}：${stderr.trim().slice(0, 200)}`, stdout, stderr };
  const nums = stdout.match(/-?\d+/g);
  if (!nums || !nums.length) return { ok: false, reason: `输出里没有数字（stdout=${stdout.trim().slice(0, 120)}）`, stdout, stderr };
  return { ok: true, value: Number(nums[nums.length - 1]), stdout, stderr, kind: parsed.kind };
}

/**
 * 对白名单遥测指标逐条复算并与 value 对账。
 * @param {Array<{id:string,metric:string,value:number|string,evidence_cmd:string,sample_rows:number}>} telemetry
 * @returns {{ checked: Array<{id:string,metric:string,expect:number,actual:number|null,ok:boolean,detail:string}>, errors: string[] }}
 */
export function recomputeTelemetry(telemetry) {
  const checked = [];
  const errors = [];
  for (const t of telemetry ?? []) {
    const expect = Number(t.value);
    const r = runEvidenceCmd(t.evidence_cmd);
    const actual = r.ok ? r.value : null;
    const ok = r.ok && Number.isFinite(expect) && actual === expect;
    checked.push({
      id: t.id,
      metric: t.metric,
      expect,
      actual,
      ok,
      detail: r.ok ? `复算值 ${actual}（${r.kind}）` : String(r.reason),
    });
    if (!ok) {
      errors.push(
        `${t.id}: 复算对账不符 —— 台账 value=${t.value}，实跑 ${actual === null ? '（未得数）' : actual}；${r.ok ? '' : String(r.reason)}`,
      );
    }
  }
  return { checked, errors };
}
