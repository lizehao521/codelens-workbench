/**
 * RSI 常量定义
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** 目标 server；做隔离对照实验时用 RSI_SERVER_URL 指向独立实例。 */
export const BASE = process.env.RSI_SERVER_URL ?? `http://127.0.0.1:${process.env.PORT || 8789}`;

/** 凭证已从源码移到环境变量；tsx 不会自动读 .env，脚本自己加载一次。 */
const ENV_PATH = path.join(ROOT, '.env');
if (existsSync(ENV_PATH)) process.loadEnvFile(ENV_PATH);

const DB_PATH = process.env.AGENT_DB_PATH
  ? path.resolve(process.env.AGENT_DB_PATH)
  : path.join(ROOT, 'data', 'codelens.db');

/** 沙箱内的参考文本与故意缺失文件 */
export const TXT = 'notes/强化Agent.txt';
export const MISSING = 'scratch/does-not-exist.md';

/** 每个测量轮采样次数 */
export const PROBE_SAMPLES = 1;

export { ROOT, DB_PATH };