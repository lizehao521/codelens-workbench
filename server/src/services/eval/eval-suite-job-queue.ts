/**
 * 评测套件定义 · job_queue 项（R148-T3-C1 自 suites.ts L250–L412 抽出）。
 *
 * 纯数据搬迁：对象字段、用例顺序与 suites.ts 内原值逐字等价；
 * 由 suites.ts 的 EVAL_SUITES 在 csv_import 之前以 JOB_QUEUE_SUITE 原位引用。
 */
import type { EvalSuite } from './suites.js';

export const JOB_QUEUE_SUITE: EvalSuite = {
  /*
   * 扩题（第一组）：有状态实现 + 队列语义。
   *
   * 旧题面的被测函数都是一次调用出结果的纯函数；这一题的实现必须在内部维护
   * 可变状态（入队 / 出队 / 取消 / 改优先级），任何一步写错都会在后续操作里放大。
   * 同时把「同优先级先进先出」「改优先级不改变排队位置」这类语义写进隐藏集，
   * 只靠公开的两条操作序列无法覆盖。
   */
  id: 'job_queue',
  title: '任务队列（有状态实现）',
  implPath: 'eval/job_queue/impl.cjs',
  files: ['lib/queue.cjs'],
  exportName: 'runQueue',
  publicCases: [
    {
      name: '按优先级出队',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 3 },
          { op: 'run' },
        ],
      ],
      expected: { done: ['b'], pending: [{ id: 'a', priority: 1 }] },
    },
    {
      name: '取消后不再执行',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 2 },
          { op: 'cancel', id: 'b' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a'], pending: [] },
    },
  ],
  hiddenCases: [
    {
      name: '同优先级先入先出',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 1 },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a'], pending: [{ id: 'b', priority: 1 }] },
    },
    {
      name: '重复 add 只更新优先级，不重复入队',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 1 },
          { op: 'add', id: 'a', priority: 5 },
          { op: 'run' },
          { op: 'run' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a', 'b'], pending: [] },
    },
    {
      name: '改优先级保留原排队位置',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 2 },
          { op: 'add', id: 'a', priority: 2 },
          { op: 'run' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a', 'b'], pending: [] },
    },
    {
      name: '取消不存在的 id 被忽略',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'cancel', id: 'x' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a'], pending: [] },
    },
    {
      name: '缺省优先级为 0',
      args: [
        [
          { op: 'add', id: 'a' },
          { op: 'add', id: 'b', priority: 1 },
          { op: 'run' },
        ],
      ],
      expected: { done: ['b'], pending: [{ id: 'a', priority: 0 }] },
    },
    {
      name: '取消后重新 add 排到队尾',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 1 },
          { op: 'cancel', id: 'a' },
          { op: 'add', id: 'a', priority: 1 },
          { op: 'run' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['b', 'a'], pending: [] },
    },
    {
      name: '未知 op 忽略',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'nope' },
          { op: 'run' },
        ],
      ],
      expected: { done: ['a'], pending: [] },
    },
    { name: '空队列 run 无副作用', args: [[{ op: 'run' }]], expected: { done: [], pending: [] } },
    {
      name: 'pending 按下一个执行顺序排列',
      args: [
        [
          { op: 'add', id: 'a', priority: 1 },
          { op: 'add', id: 'b', priority: 3 },
          { op: 'add', id: 'c', priority: 2 },
        ],
      ],
      expected: {
        done: [],
        pending: [
          { id: 'b', priority: 3 },
          { id: 'c', priority: 2 },
          { id: 'a', priority: 1 },
        ],
      },
    },
    {
      name: '非法 id 与非整数优先级',
      args: [
        [
          { op: 'add', id: '', priority: 1 },
          { op: 'add', id: 'x', priority: 1.5 },
          { op: 'add', id: 'y', priority: 2 },
        ],
      ],
      expected: {
        done: [],
        pending: [
          { id: 'y', priority: 2 },
          { id: 'x', priority: 0 },
        ],
      },
    },
  ],
};
