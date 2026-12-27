/**
 * 写范围锁集成测试：验证 gateWriteCall 接入 writeScopeFor
 * 
 * 背景：AUTO审查2026-12-27发现 gateWriteCall 未调用 writeScopeFor，
 * 导致写范围锁悬空。本测试验证接线是否生效。
 * 
 * 验收判据：提供 relPath 和 allowedPrefixes 时，越界路径必须被拒绝。
 */

import { describe, expect, it } from 'vitest';
import { gateWriteCall, type GateWriteCallInput } from '../src/services/agent/write-guard.js';

describe('write-guard · gateWriteCall 接入 writeScopeFor 集成测试', () => {
  describe('向后兼容（未提供 allowedPrefixes/relPath 时行为不变）', () => {
    it('不传 allowedPrefixes 和 relPath 时只检查 occupancy/finishReason', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite'
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(true);
    });

    it('occupancy 超阈值时拒绝（保持现有行为）', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        occupancy: 0.95
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('上下文占用');
    });

    it('finishReason 异常时拒绝（保持现有行为）', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        finishReason: 'context_full'
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('任务已进入收尾原因');
    });
  });

  describe('新增能力：gateWriteCall 接入 writeScopeFor', () => {
    it('越界路径必须被拒绝（红测试：当前应失败）', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        relPath: 'tests/x.ts',
        allowedPrefixes: ['src']
      };
      const result = gateWriteCall(input);
      // 期望：越界路径被拒绝
      // 当前实现未接入 writeScopeFor，会返回 allowed: true（失败）
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('NOT_RUN');
      expect(result.reason).toContain('不在本次任务声明的写范围内');
    });

    it('范围内路径应该被允许', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        relPath: 'src/utils.ts',
        allowedPrefixes: ['src']
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(true);
      expect(result.reason).toBeUndefined();
    });

    it('上跳段路径必须被拒绝', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        relPath: 'src/../outside.ts',
        allowedPrefixes: ['src']
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(false);
      // writeScopeFor 对上跳段路径返回"不在本次任务声明的写范围内"
      expect(result.reason).toContain('NOT_RUN');
      expect(result.reason).toContain('src/../outside.ts');
    });

    it('多个允许前缀，匹配任一个即放行', () => {
      const input: GateWriteCallInput = {
        toolName: 'fs_write',
        operation: 'overwrite',
        relPath: 'tests/x.ts',
        allowedPrefixes: ['src', 'tests']
      };
      const result = gateWriteCall(input);
      expect(result.allowed).toBe(true);
    });
  });
});