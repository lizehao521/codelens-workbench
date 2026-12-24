/**
 * 「免审批」对 fs.write 的覆盖面：同一风险等级必须同一待遇。
 *
 * 背景（实测）：sandbox_permission_config 里 fsDestructive / purge / httpWrite 三个开关
 * 全为 true，Agent 的 fs.write replace 依旧弹两次审批条并被 5 分钟有效期打断。根因是
 * 网关对 replace(目标已存在) 给的是 high/hard —— 与 overwrite 同一条判决（见
 * security-gateway.ts「破坏性与 overwrite 同级」），而豁免表只列了 delete / overwrite，
 * 于是「免审批」开关对 replace 形同虚设：同一风险等级两套待遇，用户只会认为开关坏了。
 *
 * 这里锁的是分类表本身，不是某个调用路径：分类判错，任何路径都会跟着错。
 */
import { describe, expect, it } from 'vitest';
import { exemptCategory } from '../src/services/tools/gateway-risk-policies.js';

describe('exemptCategory：fs.write 的破坏性操作归类', () => {
  it('replace 与 overwrite 同级，归入 fsDestructive', () => {
    // 回归：只列 overwrite 时，开关全开也免不了 replace 的审批。
    expect(exemptCategory('fs.write', { operation: 'replace' })).toBe('fsDestructive');
    expect(exemptCategory('fs.write', { operation: 'overwrite' })).toBe('fsDestructive');
    expect(exemptCategory('fs.write', { operation: 'delete' })).toBe('fsDestructive');
  });

  it('purge 仍是独立的批量销毁类别', () => {
    expect(exemptCategory('fs.write', { operation: 'purge' })).toBe('purge');
  });

  it('不误伤：新增/追加/重命名不给豁免类别', () => {
    // 这三档在网关里是 medium/soft（rename 目标存在时才会升档），不该被「免审批」顺带放行。
    expect(exemptCategory('fs.write', { operation: 'create' })).toBeNull();
    expect(exemptCategory('fs.write', { operation: 'append' })).toBeNull();
    expect(exemptCategory('fs.write', { operation: 'rename' })).toBeNull();
  });

  it('exec 类工具在结构上不可豁免', () => {
    // 硬约束：AutoApproveConfig 没有 exec 键，这里恒为 null —— 开关再怎么开也放行不了命令执行。
    expect(exemptCategory('sys.exec', { command: 'node', args: ['-e', '1'] })).toBeNull();
    expect(exemptCategory('rsi.exec', { command: 'npm', args: ['run', 'build'] })).toBeNull();
  });
});
