/**
 * B｜工作提案：环境残留过滤（伪待办判据）单测。
 *
 * 与 work-proposal-sources.test.ts 分家：守 300 行棘轮。
 * 判据全为纯函数（无 IO），scanBacklog 那一例走临时 backlog 文件。
 * 轮 20 · R20-C5：导出面拼写改名（assesResidue→assessResidue、residu→residue）。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { scanBacklog } from '../src/services/work/work-proposal.service.js';
import { STALE_DAYS, assessResidue } from '../src/services/work/work-proposal.residue.js';

const DAY = 86_400_000;

let dir: string;
let db: Db;
let backlogPath: string;


function writeBacklog(entries: unknown[]): void {
  writeFileSync(backlogPath, JSON.stringify({ entries }, null, 2), 'utf8');
}

function entry(
  id: string,
  status: string,
  symptom: string,
  opts: { at?: number; defectsCount?: number; location?: string | null } = {},
): unknown {
  const at = opts.at ?? Date.now();
  const count = opts.defectsCount ?? 1;
  const defets: Array<Record<string, string>> = [];
  for (let i = 0; i < count; i += 1) {
    const d: Record<string, string> = { id: `${id}-d${String(i)}`, source: 'rejected_tool', severity: 'low', symptom };
    if (opts.location !== null) d.location = opts.location ?? 'fs.write';
    defets.push(d);
  }
  return { id, status, createdAt: at, updatedAt: at, defects: defets };
}


beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-proposal-residue-'));
  db = createDb(path.join(dir, 'residue.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  backlogPath = path.join(dir, 'backlog.json');
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('环境残留过滤（伪待办判据）', () => {
  it('硬环境事故（临时端口 / 连不上上游）单独即弃', () => {
    const now = Date.now();
    const port = assessResidue(
      {
        symptom: 'Run 错误: 上游（127.0.0.1:5173）在 1s 内没有响应（超时）',
        defectsCount: 1,
        hasLocation: true,
        updatedAt: now,
        createdAt: now,
      },
      { now },
    );
    expect(port.residue).toBe(true);
    expect(port.score >= 2).toBe(true);
    expect(port.signals.join('|')).toContain('env-residue:loopback-port');

    const unreachable = assessResidue(
      { symptom: 'Run 错误: 无法连接上游（127.0.0.1:1719）：fetch failed。请检查网络/代理', defectsCount: 1, hasLocation: true, updatedAt: now },
      { now },
    );
    expect(unreachable.residue).toBe(true);
  });

  it('事故痕（空内容 / 不合法 JSON / 降级）单独即弃', () => {
    const now = Date.now();
    for (const text of ['Run 错误: 思考模型返回空内容', 'Run 错误: 不是合法 JSON', '槽位 reasoner 降级: empty']) {
      const verdict = assessResidue({ symptom: text, defectsCount: 47, hasLocation: true, updatedAt: now }, { now });
      expect(verdict.residue).toBe(true);
    }
  });

  it('真缺陷：过时但实据充分（多条缺陷 + location）→ 留', () => {
    const now = Date.now();
    const verdict = assessResidue(
      { symptom: '工具 fs.write 被安全网关拒绝', defectsCount: 79, hasLocation: true, updatedAt: now - STALE_DAYS * DAY - 1000 },
      { now },
    );
    expect(verdict.residue).toBe(false);
    expect(verdict.score).toBe(1);
    expect(verdict.signals).toEqual(['stale']);
  });

  it('过时 + 孤证（1 条且无 location）→ 弃；孤证单独（新鲜）→ 留', () => {
    const now = Date.now();
    const oldThin = assessResidue(
      { symptom: '某个没人管的旧待办', defectsCount: 1, hasLocation: false, updatedAt: now - 40 * DAY },
      { now },
    );
    expect(oldThin.residue).toBe(true);
    expect(oldThin.score).toBe(2);

    const freshThin = assessResidue(
      { symptom: '某个新待办', defectsCount: 1, hasLocation: false, updatedAt: now },
      { now },
    );
    expect(freshThin.residue).toBe(false);
  });

  it('阈值可注入（staleDays 拉大 → 旧的也留；dropScore 拉高 → 事故痕也留）', () => {
    const now = Date.now();
    const text = 'Run 错误: 上游（127.0.0.1:12012）在 1s 内没有响应（超时）';
    expect(assessResidue({ symptom: text, defectsCount: 1, hasLocation: true, updatedAt: now - 400 * DAY }, { now, staleDays: 5000 }).residue).toBe(true);
    expect(assessResidue({ symptom: text, defectsCount: 1, hasLocation: true, updatedAt: now }, { now, dropScore: 5 }).residue).toBe(false);
  });

  it('scanBacklog 挂上过滤：环境事故条目不再进候选，真缺陷照旧走', () => {
    writeBacklog([
      entry('b-env', 'candidate', 'Run 错误: 上游（127.0.0.1:7697）在 1s 内没有响应（超时）'),
      entry('b-real', 'candidate', '工具 fs.write 被安全网关拒绝', { defectsCount: 79 }),
    ]);
    const candidates = scanBacklog(backlogPath, { now: Date.now() });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].title).toContain('b-real');
    expect(candidates[0].title).not.toContain('b-env');
  });
});
