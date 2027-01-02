/**
 * precheck-green 结案口径（R151-M2）：判据已绿说明能力已落地，题必须结案为 done。
 *
 * 否则 tasks.json 永远 pending，循环每轮命中 precheck-green 跳过派发并汇总判 skipped，
 * 调度器随之 ok=0，永远进不到「提名下一题」。只改目标题的结案字段，
 * releasedIn 从版本 SSOT 读，绝不手写版本字面量。
 */
import { readFileSync, writeFileSync } from 'node:fs';

export function readVersionSSOT(versionPath) {
  try {
    const j = JSON.parse(readFileSync(versionPath, 'utf8'));
    return typeof j.version === 'string' && j.version.trim() ? j.version.trim() : null;
  } catch {
    return null;
  }
}

export function closeoutPrecheckGreenTask(tasks, version, taskId, now = new Date().toISOString()) {
  const list = Array.isArray(tasks?.tasks) ? tasks.tasks : Array.isArray(tasks) ? tasks : null;
  if (!list) return { changed: false, reason: 'no-tasks-array', tasks };
  const task = list.find((t) => t?.id === taskId);
  if (!task) return { changed: false, reason: 'task-not-found', tasks };
  if (task.status === 'done') return { changed: false, reason: 'already-done', tasks };
  if (!version) return { changed: false, reason: 'no-version-ssot', tasks };
  task.status = 'done';
  task.releasedIn = version;
  task.completedAt = now;
  task.doneBy = 'precheck-green';
  return { changed: true, reason: 'closed', tasks };
}

export function closeoutTasksFile(tasksPath, versionPath, taskId, now) {
  const tasks = JSON.parse(readFileSync(tasksPath, 'utf8'));
  const version = readVersionSSOT(versionPath);
  const r = closeoutPrecheckGreenTask(tasks, version, taskId, now ?? new Date().toISOString());
  if (r.changed) writeFileSync(tasksPath, `${JSON.stringify(r.tasks, null, 2)}\n`, 'utf8');
  return r;
}
