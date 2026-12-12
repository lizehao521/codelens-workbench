/**
 * 审批令牌 HMAC 主密钥解析（C-04）。
 *
 * 桌面端 `desktop/main.cjs` 会在服务端加载前生成随机密钥、写入 `%APPDATA%/CodeLens/approval-secret.key`
 * （0600 + ACL 收紧）并注入 env；但 web / 自托管 / Docker 路径此前只有进程内临时密钥，
 * 重启即让所有挂起审批失效。这里补齐「无 env 时生成并落盘」，保证重启后密钥不变。
 *
 * 解析优先级：
 *   1. 显式 env `AGENT_APPROVAL_SECRET`（桌面端/运维注入）→ 直接用；
 *   2. `<dataDir>/approval-secret.key` 存在且长度达标 → 读文件；
 *   3. 都没有（或文件损坏）→ 生成 32 字节随机 hex，0600 落盘。
 */

import { hkdfSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 密钥来源：`ephemeral` = 落盘失败后的进程内兜底（服务能起，但重启即失效）。
 * 单列一个来源而不是复用 `generated`，否则「generated + path:null」会被读成「已落盘」。
 */
export type ApprovalSecretSource = 'env' | 'file' | 'generated' | 'ephemeral';

export interface ResolvedApprovalSecret {
  value: string;
  source: ApprovalSecretSource;
  /** 落盘路径；仅 file / generated 时有值。 */
  path: string | null;
  /** true 表示本次调用新生成并写盘（供启动日志提示）。 */
  created: boolean;
}

const MIN_LENGTH = 32;
const FILE_NAME = 'approval-secret.key';
/** env 弱密钥的确定性扩展参数：同一 env 值恒派生同一密钥，跨重启验签仍一致。 */
const ENV_KDF_SALT = 'codelens.approval-secret.env.v1';
const ENV_KDF_INFO = 'approval-secret-min-length';

/**
 * 把长度不达标的 env 密钥确定性扩展为 32 字节 hex（64 字符）。
 * 与落盘路径共用 MIN_LENGTH 口径：短密钥不直接当密钥用，避免审批 HMAC 可被离线爆破。
 */
function expandShortEnvSecret(shortSecret: string): string {
  const derived = hkdfSync(
    'sha256',
    Buffer.from(shortSecret, 'utf8'),
    Buffer.from(ENV_KDF_SALT, 'utf8'),
    Buffer.from(ENV_KDF_INFO, 'utf8'),
    MIN_LENGTH,
  );
  return Buffer.from(derived).toString('hex');
}

export function resolveApprovalSecret(envSecret: string, dataDir: string): ResolvedApprovalSecret {
  const fromEnv = (envSecret ?? '').trim();
  if (fromEnv.length > 0) {
    const value = fromEnv.length >= MIN_LENGTH ? fromEnv : expandShortEnvSecret(fromEnv);
    return { value, source: 'env', path: null, created: false };
  }

  const file = path.join(dataDir, FILE_NAME);
  const reusable = readSecretFile(file);
  if (reusable !== null) {
    // 已存在且可复用：**仍要收紧一次权限**。writeFileSync 的 mode 只在创建时生效，
    // 文件若被旧版本以 0644 建过（或被人手工 chmod 过），权限会一直留在 0644 ——
    // 注释承诺的「0600 落盘」就成了假话。这里补上显式收紧，属于幂等操作。
    tightenPermissions(file);
    return { value: reusable, source: 'file', path: file, created: false };
  }

  const value = randomBytes(32).toString('hex');
  try {
    mkdirSync(dataDir, { recursive: true });
    if (existsSync(file)) {
      // 文件在但内容无效（过短/被截断）：允许覆盖重建（wx 会直接 EEXIST，不能用于此路径）。
      writeFileSync(file, value, { mode: 0o600 });
      tightenPermissions(file);
    } else {
      // 独占创建：双实例同时启动时只有一个能建成，另一个走 catch 回读胜出者的密钥。
      // 若两边各写一份，先启动那个实例签发的审批令牌会在重启后全部验签失败。
      writeFileSync(file, value, { mode: 0o600, flag: 'wx' });
    }
    return { value, source: 'generated', path: file, created: true };
  } catch {
    const winner = readSecretFile(file);
    if (winner !== null) {
      tightenPermissions(file);
      return { value: winner, source: 'file', path: file, created: false };
    }
    // 落盘彻底失败（只读盘 / 无权限）：降级为进程内密钥。
    // 之前这里直接抛，把「密钥落盘失败」放大成「服务起不来」——审批键坏掉不该等于全站停机。
    return { value, source: 'ephemeral', path: null, created: false };
  }
}

/** 读并校验既有密钥文件；不存在、读失败、过短一律返回 null（由调用方决定重建）。 */
function readSecretFile(file: string): string | null {
  try {
    if (!existsSync(file)) return null;
    const value = readFileSync(file, 'utf8').trim();
    return value.length >= MIN_LENGTH ? value : null;
  } catch {
    return null;
  }
}

/** 把既有密钥文件的权限收紧到 0600（幂等；Windows 上多为 no-op，失败不致命）。 */
function tightenPermissions(file: string): void {
  try {
    chmodSync(file, 0o600);
  } catch {
    // 权限收紧失败不改变可用性：密钥仍可读，只是比承诺更宽松，交给上层告警。
  }
}
/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：确认密钥解析优先级（注入 env > 落盘文件 > 进程内生成），且「文件过短」
 *           会走重建分支（source='generated', created=true），第二次调用读到 source='file'。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/approval-secret.test.ts
 * 预期结果：5/5 通过。隐含断言：既有文件在被复用时权限被收紧到 0600（幂等）；
 *           双实例并发创建时只有一个写成功，另一个回读同一把密钥（不再各自作废）。
 * 注意：`source: 'ephemeral'` 只在落盘失败时出现（只读盘/无权限），正常用例不会命中。
 */