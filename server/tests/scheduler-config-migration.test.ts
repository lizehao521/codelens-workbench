/**
 * 轮 18 · R18-C3：`migrateSchedulerConfig`（D3 env→DB 迁移）契约判据。
 *
 * 语义（文件头声明）：
 *  - 首次启动（无 DB 行）→ env 种子写入 DB；
 *  - 后续启动（有 DB 行）→ DB 为真相源，env 变化不再覆盖；
 *  - intervalMs 经 `process.env.RSI_SCHEDULER_INTERVAL_MS` 透传（夹逼到 ≥1h、缺省 6h）。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { migrateSchedulerConfig } from '../src/config/scheduler-config.js';

const RSI_KEYS = [
  'RSI_CRON',
  'RSI_SCHEDULER_ENABLED',
  'RSI_SCHEDULER_INTERVAL_MS',
  'RSI_MAX_AUTO_ROUNDS',
  'RSI_MAX_AUTO_WALL_MS',
  'RSI_MAX_CONSECUTIVE_FAILURES',
  'RSI_DISPATCH',
  'RSI_MODEL_ROTATION',
  'RSI_BASE_URL',
];

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of RSI_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of RSI_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function freshDb(): Db {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  return db;
}

function persistedJson(db: Db): Record<string, unknown> | null {
  const row = db.get<{ config_json: string }>('SELECT config_json FROM scheduler_config WHERE id = 1');
  return row ? (JSON.parse(row.config_json) as Record<string, unknown>) : null;
}

describe('R18-C3 migrateSchedulerConfig（env→DB 迁移）', () => {
  it('首次启动：env 种子写入 DB，返回值只含 SchedulerConfig 字段（intervalMs 经 env 透传）', () => {
    process.env.RSI_CRON = '0 */2 * * *';
    process.env.RSI_MAX_AUTO_ROUNDS = '5';
    process.env.RSI_DISPATCH = 'bridge';
    process.env.RSI_BASE_URL = 'http://127.0.0.1:9999';
    process.env.RSI_MODEL_ROTATION = 'm1,m2';
    process.env.RSI_BASE_URL = 'http://127.0.0.1:9999';
    const db = freshDb();

    const config = migrateSchedulerConfig(db);

    expect(config.cron).toBe('0 */2 * * *');
    expect(config.maxAutoRounds).toBe(5);
    expect(config.dispatch).toBe('bridge');
    expect(config.baseUrl).toBe('http://127.0.0.1:9999');
    expect(config.modelRotation).toBe('m1,m2');
    expect((config as Record<string, unknown>).intervalMs).toBeUndefined();

    const persisted = persistedJson(db);
    expect(persisted?.cron).toBe('0 */2 * * *');
    expect(persisted?.maxAutoRounds).toBe(5);
    expect(process.env.RSI_SCHEDULER_INTERVAL_MS).toBe(String(6 * 60 * 60 * 1000));
    db.close();
  });

  it('DB 为真相源：已有 DB 行时 env 变化不再覆盖', () => {
    process.env.RSI_MAX_AUTO_ROUNDS = '5';
    const db = freshDb();
    const first = migrateSchedulerConfig(db);
    expect(first.maxAutoRounds).toBe(5);

    process.env.RSI_MAX_AUTO_ROUNDS = '99';
    process.env.RSI_CRON = '0 0 * * *';
    const second = migrateSchedulerConfig(db);

    expect(second.maxAutoRounds).toBe(5);
    expect(second.cron).toBeUndefined();
    expect(persistedJson(db)?.maxAutoRounds).toBe(5);
    db.close();
  });

  it('interval 夹逼：过小值夹到 1h，合法值原样，缺省 6h（均写回 env 透传）', () => {
    const ms = (env: string | undefined): string | undefined => {
      if (env === undefined) delete process.env.RSI_SCHEDULER_INTERVAL_MS;
      else process.env.RSI_SCHEDULER_INTERVAL_MS = env;
      const db = freshDb();
      migrateSchedulerConfig(db);
      db.close();
      return process.env.RSI_SCHEDULER_INTERVAL_MS;
    };

    expect(ms('1000')).toBe(String(60 * 60 * 1000));
    expect(ms('7200000')).toBe('7200000');
    expect(ms(undefined)).toBe(String(6 * 60 * 60 * 1000));
    // 非数字不落库、按缺省处理
    expect(ms('abc')).toBe(String(6 * 60 * 60 * 1000));
  });

  it('非法 env 被忽略：非数字 maxAutoRounds / 非法 dispatch 不进配置', () => {
    process.env.RSI_MAX_AUTO_ROUNDS = 'abc';
    process.env.RSI_DISPATCH = 'weird';
    const db = freshDb();

    const config = migrateSchedulerConfig(db);

    expect(config.maxAutoRounds).toBeUndefined();
    expect(config.dispatch).toBeUndefined();
    expect(persistedJson(db)?.maxAutoRounds).toBeUndefined();
    db.close();
  });

  it('enabled 口径：只有字面 "false" 关闭（与 app.ts 同款 house style）', () => {
    const run = (raw: string | undefined) => {
      if (raw === undefined) delete process.env.RSI_SCHEDULER_ENABLED;
      else process.env.RSI_SCHEDULER_ENABLED = raw;
      const db = freshDb();
      const config = migrateSchedulerConfig(db);
      db.close();
      return config.enabled;
    };

    expect(run('false')).toBe(false);
    expect(run('true')).toBe(true);
    expect(run('1')).toBe(true);
    expect(run(undefined)).toBeUndefined();
  });

  it('坏 JSON 自愈：DB 行损坏时回退 env 种子并写回合法 JSON', () => {
    process.env.RSI_MAX_AUTO_ROUNDS = '4';
    const db = freshDb();
    db.run(`INSERT INTO scheduler_config (id, config_json, updated_at) VALUES (1, '{not-json', 1)`);

    const config = migrateSchedulerConfig(db);

    expect(config.maxAutoRounds).toBe(4);
    expect(persistedJson(db)?.maxAutoRounds).toBe(4);
    db.close();
  });

  it('旧库无 scheduler_config 表：不抛错，按 env 种子返回并透传 interval', () => {
    process.env.RSI_CRON = '0 * * * *';
    const db = createDb(':memory:'); // 空库：没有 scheduler_config 表

    expect(() => migrateSchedulerConfig(db)).not.toThrow();
    expect(migrateSchedulerConfig(db).cron).toBe('0 * * * *');
    expect(process.env.RSI_SCHEDULER_INTERVAL_MS).toBe(String(6 * 60 * 60 * 1000));
    db.close();
  });
});
