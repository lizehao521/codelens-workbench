/**
 * backlog 的并发安全读写层（从 defect-registrar 拆出）。
 * 写盘统一走「读-改-写」锁 + tmp+rename 原子落盘，回执必须与磁盘真实字节一致。
 */
import {
  existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync,
  openSync, closeSync, statSync,
} from 'node:fs';
import path from 'node:path';
import type { BacklogFile } from './defect-registrar.js';

/** 解析 backlog 文件；不存在或损坏时降级为空账本。 */
export function readBacklogFrom(backlogPath: string): BacklogFile {
  if (!existsSync(backlogPath)) return { entries: [] };
  try {
    const raw = readFileSync(backlogPath, 'utf8');
    const parsed = JSON.parse(raw) as BacklogFile;
    return { entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch {
    return { entries: [] };
  }
}

/**
 * FIX(H)：backlog 写入的跨进程互斥锁。
 *
 * 原来 writeToBacklog 是整文件 read → 内存改 → rename 覆盖：两个 run 并发收尾时，
 * 后写者读到的是旧快照，把先写者刚登记的记录整段覆盖掉（丢记录），也违反账本
 * append-only 原则。这里用 `.lock` 文件（openSync 'wx' 原子创建）串行化"读-改-写"
 * 全过程；崩溃遗留的陈旧锁按 mtime 超时回收，避免永久卡死。
 * 锁内仍做按 dedupKey 去重 + 按时间排序合并，保证并发两方都并入。
 */
export function withBacklogLock<T>(backlogPath: string, fn: () => T): T {
  const lockPath = `${backlogPath}.lock`;
  const deadline = Date.now() + 3000;
  let fd: number | null = null;
  while (Date.now() < deadline) {
    try {
      fd = openSync(lockPath, 'wx');
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
        // 建锁失败（如只读 FS）：降级为无锁写入，仍保留去重合并，不阻断主流程
        return fn();
      }
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > 5000) rmSync(lockPath, { force: true });
      } catch {
        /* 锁可能刚被对方释放 */
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return fn();
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* ignore */ }
      try { rmSync(lockPath, { force: true }); } catch { /* ignore */ }
    }
  }
}

/**
 * 原子写：先写同目录临时文件再 rename。直接 writeFileSync 到目标路径时，
 * 进程崩溃/磁盘满会留下截断的 JSON；readBacklogFrom 的 catch 会把它读成
 * { entries: [] }，整份历史静默清空。rename 在同一文件系统内是原子的，
 * 失败时目标文件保持旧内容不变。
 *
 * 写盘失败不阻断主流程，但**不得**再宣称已登记/已转正：
 * 回执必须与磁盘真实字节一致（否则审计面撒谎，与 S-5 同类）。
 */
export function writeBacklogAtomic(backlogPath: string, backlog: BacklogFile, label: string): boolean {
  const tmpPath = `${backlogPath}.tmp-${process.pid}`;
  try {
    mkdirSync(path.dirname(backlogPath), { recursive: true });
    writeFileSync(tmpPath, JSON.stringify(backlog, null, 2) + '\n', 'utf8');
    renameSync(tmpPath, backlogPath);
  } catch (e) {
    console.warn(`[defect-registrar] ${label} 写入失败:`, e instanceof Error ? e.message : e);
    try { if (existsSync(tmpPath)) rmSync(tmpPath); } catch { /* 清理失败不影响结论 */ }
    return false;
  }
  return true;
}
