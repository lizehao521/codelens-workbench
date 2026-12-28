// 轮 99 事实取证：backlog 候选 + 本轮新发现的两条 CI 阻断门禁红（含环境事实）
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVER = path.join(ROOT, 'server');
const git = (args) => {
  try {
    return { ok: true, out: execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim() };
  } catch (e) {
    return { ok: false, out: String(e.message).split('\n')[0] };
  }
};
const out = { round: 99, picked: 'R99-C1' };

// ── R84-C1（需人决策）──
const ek = readFileSync(path.join(SERVER, 'src/types/error-kind.ts'), 'utf8');
const kinds = [...ek.matchAll(/^\s{2}([A-Z_]+):\s*'([a-z_]+)'/gm)].map((m) => m[2]);
out.R84_C1 = { count: kinds.length, kinds, lockedDocClaim: /LOCKED 10-value enum/.test(ek), blockedBy: '需人决策（ADR-023 契约变更）' };

// ── R83-C5 / R98-C2（需权限侧）──
const status = git(['status', '--porcelain']).out.split('\n').filter(Boolean);
out.R83_C5 = { trackedDirty: status.filter((l) => !l.startsWith('??')).length, untracked: status.filter((l) => l.startsWith('??')).length, blockedBy: '需权限侧（提交/丢弃）' };
out.R98_C2 = { studioTracked: git(['ls-files', '--error-unmatch', 'server/src/services/studio/studio.pipeline.ts']).ok, blockedBy: '需权限侧' };

// ── 环境事实：本地浅克隆 ──
out.env = {
  shallow: git(['rev-parse', '--is-shallow-repository']).out,
  revCount: Number(git(['rev-list', '--count', 'HEAD']).out),
  localTags: git(['tag', '-l', 'v*']).out.split('\n').filter(Boolean),
};

// ── R99-G1：check:defects D6 红（26 条 fixed_in 指向本地不存在的 tag）──
const tags = out.env.localTags;
const rows = readFileSync(path.join(ROOT, 'docs/review/defects.jsonl'), 'utf8').split('\n').filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const missingTag = rows.filter((r) => r.status === 'fixed' && (!r.fixed_in || !tags.includes(String(r.fixed_in))));
const cl = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
const clVersions = [...cl.matchAll(/^##\s*\[(\d+\.\d+\.\d+)\]/gm)].map((m) => m[1]);
out.R99_G1 = {
  fixedTotal: rows.filter((r) => r.status === 'fixed').length,
  missingTagCount: missingTag.length,
  missingTagIds: missingTag.map((r) => `${r.id}:${r.fixed_in}`),
  rootCause: '本地浅克隆（shallow=true，50 提交 / 10 tag 自 v2.86.7）→ 26 条 fixed_in 的 tag 不在本地',
  dataIsCorrect: missingTag.every((r) => clVersions.includes(String(r.fixed_in).replace(/^v/, ''))),
  gateInCi: 'npm run check:defects (.github/workflows/ci.yml:99)',
  verdict: '本地环境事实，不是数据缺陷；改 defects.jsonl 抹掉 = 假绿（否决）',
};

// ── R99-G2：check:review-independence R5 红（D2 记录 CRLF → 标题正则失配）──
const D2_TAGS = ['v2.88.1', 'v2.88.2', 'v2.88.3', 'v2.88.4', 'v2.88.5', 'v2.88.6', 'v2.88.7'];
const d2 = D2_TAGS.map((t) => {
  const text = readFileSync(path.join(ROOT, 'docs/review/d2', `${t}.md`), 'utf8');
  const cr = (text.match(/\r/g) ?? []).length;
  const lf = (text.match(/\n/g) ?? []).length;
  const headingLine = text.split('\n').find((l) => /^#{2,3}\s/.test(l)) ?? '';
  return {
    tag: t,
    crlf: cr > 0 && cr === lf,
    headingRaw: headingLine.slice(0, 40),
    headingMatchesCheckerRegex: /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.test(headingLine),
    headingMatchesAfterNormalize: /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.test(headingLine.replace(/\r$/, '')),
  };
});
const checker = readFileSync(path.join(ROOT, 'scripts/check-review-independence.mjs'), 'utf8');
out.R99_G2 = {
  d2Records: d2,
  crlfCount: d2.filter((d) => d.crlf).length,
  regexFailCount: d2.filter((d) => !d.headingMatchesCheckerRegex).length,
  regexOkAfterNormalize: d2.filter((d) => d.headingMatchesAfterNormalize).length,
  checkerNormalizesNewlines: /replace\(\/\\r\\n\/g/.test(checker),
  checkerReadSites: (checker.match(/read\(/g) ?? []).length,
  gateInCi: 'npm run check:review-independence (.github/workflows/ci.yml:92)',
  verdict: '判据自身读入未归一换行 → CRLF 仓库上恒假红（内容四件齐，被正则吃掉）',
};

// ── R99-G3：check-eval-config 红（server/.env 本地文件，禁写）──
out.R99_G3 = {
  envTracked: git(['ls-files', '--error-unmatch', 'server/.env']).ok,
  blockedBy: '硬约束 1：禁止写 .env*',
  gateInCi: 'node scripts/check-eval-config.mjs (.github/workflows/ci.yml:239)',
  verdict: '本地环境文件差异，CI 无此文件 → 不阻塞；权限侧处置',
};

console.log(JSON.stringify(out, null, 2));
