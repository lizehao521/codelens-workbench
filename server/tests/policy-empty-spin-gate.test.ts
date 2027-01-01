/**
 * 空转闸判据（R140-C1，attribution=human）：applyUpdate 写入前内容判等。
 *
 * 来源 gap（.self-upgrade/gaps.jsonl 第 13/14 行）：π v18–v21 policy_json 同 sha256
 * （f5aff3bf6a7a）、70 分钟四条版本零内容变化——mergeLessons 去重后 next.lessons
 * 与 current.lessons 全等，:253 仍无条件 commitVersion，版本号涨而 π 不动。
 *
 * 判据：增量并入后与当前 π 逐项一致（lessons + thresholds，复用 policyContentEqual）
 * ⇒ 不产新版本、版本号不动、不写同内容行；setLessonStatus 不参与判等，保守放行。
 * 反向锚：真正变化的增量（新经验 / 阈值）必须照常产版本，闸不得过宽。
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { PolicyRepository } from '../src/repositories/policy.repository.js';
import { UpdateService } from '../src/services/agent/update.service.js';
import type { JudgeRunResult } from '../src/services/judge/types.js';

function make(): { db: ReturnType<typeof createDb>; svc: UpdateService } {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  return { db, svc: new UpdateService(db) };
}

const failToolRun: JudgeRunResult = {
  runId: 7,
  session_id: 's-empty-spin',
  verdict: 'fail',
  score: 0,
  coverage: 1,
  executed: 1,
  total: 1,
  verdicts: [{ criterion: 'tool.success_rate', status: 'fail', score: 0 }],
};

describe('空转闸：内容不变的 applyUpdate 不产新版本', () => {
  it('重复同一条经验，第二次调用版本号不涨、版本行不加', () => {
    const { db, svc } = make();
    svc.applyUpdate({ addLessons: ['经验甲'] }, 'judge:run:1:c');
    expect(svc.currentVersion()).toBe(1);
    svc.applyUpdate({ addLessons: ['经验甲'] }, 'judge:run:2:c');
    expect(svc.currentVersion()).toBe(1);
    expect(new PolicyRepository(db).listVersions()).toHaveLength(1);
  });

  it('空增量 applyUpdate({}) 不产版本（内容与当前完全一致）', () => {
    const { db, svc } = make();
    svc.applyUpdate({ addLessons: ['经验甲'] }, 'judge:run:1:c');
    svc.applyUpdate({}, 'judge:run:2:c');
    expect(svc.currentVersion()).toBe(1);
    expect(new PolicyRepository(db).listVersions()).toHaveLength(1);
  });

  it('applyFromJudge 同一 fail 判据重复驱动：第二次返回 null 且不涨版本（OFF 分支）', () => {
    const { svc } = make();
    expect(svc.applyFromJudge(failToolRun, 7)).not.toBeNull();
    expect(svc.currentVersion()).toBe(1);
    expect(svc.applyFromJudge(failToolRun, 8)).toBeNull();
    expect(svc.currentVersion()).toBe(1);
  });
});

describe('空转闸不得过宽：真实变化仍照常产版本', () => {
  it('新经验照常产新版本', () => {
    const { svc } = make();
    svc.applyUpdate({ addLessons: ['经验甲'] }, 'r1');
    svc.applyUpdate({ addLessons: ['经验乙'] }, 'r2');
    expect(svc.currentVersion()).toBe(2);
    expect(svc.getPolicy().lessons).toEqual(['经验甲', '经验乙']);
  });

  it('阈值变化照常产新版本', () => {
    const { svc } = make();
    svc.applyUpdate({ setThresholds: { retryCap: 3 } }, 'r1');
    svc.applyUpdate({ setThresholds: { retryCap: 5 } }, 'r2');
    expect(svc.currentVersion()).toBe(2);
    expect(svc.getPolicy().thresholds.retryCap).toBe(5);
  });

  it('setLessonStatus 不参与内容判等，带该字段的写入保守放行', () => {
    const { svc } = make();
    svc.applyUpdate({ addLessons: ['经验甲'] }, 'r1');
    svc.applyUpdate({ setLessonStatus: { 经验甲: 'superseded' } }, 'r2');
    expect(svc.currentVersion()).toBe(2);
    expect(svc.getPolicy().lessonStatus?.['经验甲']).toBe('superseded');
  });
});
