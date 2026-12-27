/**
 * H5 关键路径六环节的判据清单（§14.1 H5 的机器可读载体）。
 *
 * 为什么需要它：轮 91 的 H5 自检写的是「沿用 + 新判据 4 例」，但仓库里**没有任何
 * 可执行载体**——六环节的「各有 ≥1 条可执行判据 + 1 个 smoke」靠读命名口径判断，
 * 那是自评，不是判据。本文件把清单落成数据，由 `tests/phase-criteria-h5.test.ts`
 * 直接读它的文本核验。
 *
 * 为什么**不导出任何符号**：判据只读本文件文本，不 import 它；一旦导出，它就是
 * 「导出级已写未接线」的死导出（生产零引用），会打红 `R24-C15` 死导出巡检。
 * 这个约束是实测换来的（轮 92 首跑全量回归时正因 `export const PHASE_CRITERIA`
 * 打红 1 条）。
 *
 * 口径（写死，改它必须改判据）：
 *  - `criteria`：该环节的**可执行判据**（测试文件，必须真实存在）；
 *  - `smoke`：该环节的**smoke**（可执行测试文件，必须真实存在）。
 *
 * 与 `server/src/types/phase.ts`（运行期阶段枚举）**不是同一个概念**：
 * 那六个是「一次工具调用落在哪个环节」，这里六个是 §14.1 H5 的治理环节名。
 * 两处都有「派单 / 判据 / 闸门 / 账本 / 调度 / 工具调用」，但语义与消费者不同。
 */

interface PhaseCriterionEntry {
  /** H5 环节名（§14.1 口径）。 */
  phase: string;
  /** 该环节的可执行判据（测试文件路径，相对仓库根，正斜杠）。 */
  criteria: readonly string[];
  /** 该环节的 smoke（可执行测试文件路径，相对仓库根，正斜杠）。 */
  smoke: readonly string[];
}

/** 六环节清单。顺序 = §14.1 H5 的列举顺序。 */
const PHASE_CRITERIA: readonly PhaseCriterionEntry[] = [
  {
    phase: '派单',
    criteria: ['server/tests/author-precheck.test.ts'],
    smoke: ['server/tests/tools/rsi-exec.smoke.test.ts'],
  },
  {
    phase: '判据',
    criteria: ['server/tests/judge-criteria.test.ts'],
    smoke: ['server/tests/tools/eval-run.smoke.test.ts'],
  },
  {
    phase: '闸门',
    criteria: ['server/tests/executor-scope-kind.test.ts'],
    smoke: ['server/tests/tools/fs-write.smoke.test.ts'],
  },
  {
    phase: '账本',
    criteria: ['server/tests/rsi-ledger-verify.test.ts'],
    smoke: ['server/tests/tools/agent-verify.smoke.test.ts'],
  },
  {
    phase: '调度',
    criteria: ['server/tests/self-upgrade/rsi-scheduler-async-trigger.test.ts'],
    smoke: ['server/tests/tools/eval-propose.smoke.test.ts'],
  },
  {
    phase: '工具调用',
    criteria: ['server/tests/tools/sys-exec.smoke.test.ts'],
    smoke: ['server/tests/tools/code-review.smoke.test.ts'],
  },
];

// 哨兵：声明 PHASE_CRITERIA 已被引用，避免「声明了却没人读」的 TS 提示。
void PHASE_CRITERIA;
