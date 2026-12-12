/**
 * 当前这一轮的 AbortController 注册表（跨组件可中止）。
 *
 * 为什么单独成文件：`useAgentStream.ts` 被行数棘轮判红（326 > 300，见 RSI 审查 NEW15 P-05），
 * 而这里是它内部一条**真实接缝**——「谁在跑」是模块级单值，与 React 的 hook 生命周期无关：
 * `SessionSidebar` 等组件在 hook 之外也要调用 `abortActiveRun()`。留在 hook 文件里，
 * 会让「模块状态」紧贴「组件状态」，读者容易把两者当成同一件事。
 *
 * 纪律（与旧实现逐字对齐，改动必须同时保持）：
 *   1. 只有**仍是当前句柄**的那一轮才允许注销（调用方用 `isCurrent()` 门控），
 *      否则旧流的 finally 会摘掉新流的中止句柄，中止按钮就此失效；
 *   2. 本模块不持有任何 React 状态、不做任何 IO。
 */

let activeController: AbortController | null = null;

/** 登记/注销当前轮的中止句柄（注销传 null）。 */
export function registerActiveController(controller: AbortController | null): void {
  activeController = controller;
}

/** 中止当前轮；没有在跑的流时返回 false（调用方据此决定是否提示）。 */
export function abortActiveRun(): boolean {
  if (activeController) {
    activeController.abort();
    return true;
  }
  return false;
}

export function isRunActive(): boolean {
  return activeController !== null;
}

/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）──────────────────────────────
 * 目的：切会话或连点两次发送时，`abortActiveRun()` 必须命中**新**流，而不是被旧流的
 *       finally 摘成 null（NEW11 回归项，本轮把状态搬出 hook 后仍需成立）。
 * 运行：`cd client && npm test`（Hook/组件层用例）；只跑解析与 store 分流时
 *       `cd client && npx vitest run src/services/__tests__/stream.test.ts`。
 * 预期：全绿；把 `if (isCurrent())` 门控删掉后，「旧流收尾不得清掉新句柄」的用例必须转红。
 */