/**
 * attribution=human
 * R151-M2 判据：precheck-green 判据已绿时必须把题结案为 done，
 * 否则调度器每轮 skipped/ok=0，无法进入提名下一题。
 */
import { describe, expect, it } from 'vitest';
import { closeoutPrecheckGreenTask, readVersionSSOT } from '../../scripts/lib/precheck-green-closeout.mjs';

const VERSION_PATH = new URL('../../../version.json', import.meta.url);
const VER = readVersionSSOT(VERSION_PATH);
const base = () => ({
  tasks: [
    { id: 'a', status: 'done', releasedIn: '1.0.0' },
    { id: 'b', status: 'pending', strengthens: 'Act', mode: 'red-baseline' },
  ],
});

describe('precheck-green closeout', () => {
  it('pending 题判据已绿 → 结案 done，并补 releasedIn（满足任务元数据闸）', () => {
    const t = base();
    const r = closeoutPrecheckGreenTask(t, VER, 'b', '2027-01-02T10:00:00.000Z');
    expect(r.changed).toBe(true);
    expect(r.reason).toBe('closed');
    const b = r.tasks.tasks.find((x) => x.id === 'b');
    expect(b.status).toBe('done');
    expect(b.releasedIn).toBe(VER);
    expect(b.completedAt).toBe('2027-01-02T10:00:00.000Z');
    expect(b.doneBy).toBe('precheck-green');
    expect(r.tasks.tasks.find((x) => x.id === 'a').releasedIn).toBe('1.0.0');
  });

  it('已 done 幂等不改', () => {
    const t = base();
    t.tasks[1].status = 'done';
    t.tasks[1].releasedIn = VER;
    expect(closeoutPrecheckGreenTask(t, VER, 'b').changed).toBe(false);
  });

  it('版本 SSOT 缺失时不写 done（不伪造 releasedIn）', () => {
    const t = base();
    const r = closeoutPrecheckGreenTask(t, null, 'b');
    expect(r.changed).toBe(false);
    expect(r.reason).toBe('no-version-ssot');
    expect(r.tasks.tasks.find((x) => x.id === 'b').status).toBe('pending');
  });

  it('找不到题或题集结构非法时安全返回', () => {
    expect(closeoutPrecheckGreenTask(base(), VER, 'missing').reason).toBe('task-not-found');
    expect(closeoutPrecheckGreenTask({}, VER, 'b').reason).toBe('no-tasks-array');
  });

  it('readVersionSSOT 从版本真源读版本号，不手写', () => {
    expect(VER).toMatch(/^\d+\.\d+\.\d+$/);
    expect(readVersionSSOT(new URL('../../../version.json.nonexistent', import.meta.url))).toBeNull();
  });
});
