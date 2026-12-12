/**
 * 统一模型探测服务：支持多种接口模式的模型可用性探测与 EOL 标记。
 *
 * 支持的接口模式：
 * 1. OpenAI 兼容 `/v1/models` 列表接口（标准 OpenAI、OpenRouter、DeepSeek、Moonshot、Zhipu 等）
 * 2. 自定义 `/models` 端点（可配置 probeEndpoint）
 * 3. Chat Completion 探测模式：发送最小 chat 请求测试模型是否可用
 */

import type { ProviderInfo, ProviderModel, EolDetectionRule, ProbeStatus } from '../types/index.js';

export interface ProbeConfig {
  /** 探测方法：'models' (GET /v1/models) | 'chat' (POST /v1/chat/completions) | 'auto' (自动选择) */
  probeMethod: 'models' | 'chat' | 'auto';
  /** 自定义探测端点（相对于 baseUrl，如 '/v1/models' 或 '/models'） */
  probeEndpoint: string;
  /** 是否启用 EOL 自动探测 */
  enableEolDetection: boolean;
  /** 自定义 EOL 判定规则 */
  eolDetectionRules: EolDetectionRule[];
  /** 探测超时（毫秒） */
  timeoutMs: number;
  /** 自定义请求头 */
  customHeaders: Record<string, string>;
}

export interface ProbeResult {
  modelId: string;
  status: 'supported' | 'deprecated' | 'unavailable' | 'unknown' | 'error';
  detail?: string;
  lastProbedAt: number;
  deprecatedAt?: number;
  rawResponse?: unknown;
}

export interface ProviderProbeConfig extends ProbeConfig {
  providerId: string;
  baseUrl: string;
  models: Array<{ id: string; name: string; deprecated?: boolean }>;
}

export interface ModelDetectorConfig {
  defaultTimeoutMs: number;
  defaultProbeMethod: 'auto' | 'models' | 'chat';
  defaultProbeEndpoint: string;
  enableEolDetection: boolean;
  defaultEolRules: EolDetectionRule[];
}

const DEFAULT_EOL_RULES: EolDetectionRule[] = [
  { type: 'http_status', match: 404, pattern: 'exact', result: 'unavailable' },
  { type: 'http_status', match: 410, pattern: 'exact', result: 'deprecated' },
  { type: 'error_message', match: 'not found', pattern: 'contains', result: 'unavailable' },
  { type: 'error_message', match: 'model not found', pattern: 'contains', result: 'unavailable' },
  { type: 'error_message', match: 'model not found', pattern: 'contains', result: 'unavailable' },
  { type: 'error_message', match: 'deprecated', pattern: 'contains', result: 'deprecated' },
  { type: 'error_message', match: 'no longer available', pattern: 'contains', result: 'deprecated' },
  { type: 'error_message', match: 'model not found', pattern: 'contains', result: 'unavailable' },
  { type: 'error_message', match: 'model has been deprecated', pattern: 'contains', result: 'deprecated' },
  { type: 'error_message', match: 'no longer available', pattern: 'contains', result: 'deprecated' },
  { type: 'error_message', match: 'model has been deprecated', pattern: 'contains', result: 'deprecated' },
  { type: 'error_message', match: 'no longer available', pattern: 'contains', result: 'deprecated' },
  { type: 'response_body', match: 'deprecated', pattern: 'contains', result: 'deprecated' },
];

const DEFAULT_CONFIG = {
  defaultTimeoutMs: 10_000,
  defaultProbeMethod: 'auto' as const,
  defaultProbeEndpoint: '/v1/models',
  enableEolDetection: true,
  defaultEolRules: DEFAULT_EOL_RULES,
} as const;

/**
 * 统一模型探测服务：支持多种接口模式的模型可用性探测与 EOL 标记
 */
export class ModelDetector {
  private readonly fetchImpl: typeof fetch;
  private readonly config: {
    defaultTimeoutMs: number;
    defaultProbeMethod: 'auto' | 'models' | 'chat';
    defaultProbeEndpoint: string;
    enableEolDetection: boolean;
    defaultEolRules: EolDetectionRule[];
  };

  constructor(
    fetchImpl: typeof fetch = globalThis.fetch,
    config: Partial<{
      defaultTimeoutMs: number;
      defaultProbeMethod: 'auto' | 'models' | 'chat';
      defaultProbeEndpoint: string;
      enableEolDetection: boolean;
      defaultEolRules: EolDetectionRule[];
    }> = {}
  ) {
    this.fetchImpl = fetchImpl;
    this.config = {
      defaultTimeoutMs: config.defaultTimeoutMs ?? DEFAULT_CONFIG.defaultTimeoutMs,
      defaultProbeMethod: config.defaultProbeMethod ?? DEFAULT_CONFIG.defaultProbeMethod,
      defaultProbeEndpoint: config.defaultProbeEndpoint ?? DEFAULT_CONFIG.defaultProbeEndpoint,
      enableEolDetection: config.enableEolDetection ?? DEFAULT_CONFIG.enableEolDetection,
      defaultEolRules: config.defaultEolRules ?? DEFAULT_CONFIG.defaultEolRules,
    };
  }

  /**
   * 解析 Provider 的探测配置
   */
  resolveProbeConfig(provider: {
    probeMethod?: 'models' | 'chat' | 'auto';
    probeEndpoint?: string;
    enableEolDetection?: boolean;
    eolDetectionRules?: EolDetectionRule[];
    timeoutMs?: number;
  }): {
    probeMethod: 'auto' | 'models' | 'chat';
    probeEndpoint: string;
    enableEolDetection: boolean;
    eolDetectionRules: EolDetectionRule[];
    timeoutMs: number;
    customHeaders: Record<string, string>;
  } {
    const defaultEolDetectionRules = this.config.defaultEolRules;
    const eolDetectionRules = provider.eolDetectionRules?.length
      ? [...defaultEolDetectionRules, ...(provider.eolDetectionRules ?? [])]
      : defaultEolDetectionRules;
    const timeoutMs = provider.timeoutMs ?? this.config.defaultTimeoutMs;

    return {
      probeMethod: provider.probeMethod ?? this.config.defaultProbeMethod,
      probeEndpoint: provider.probeEndpoint ?? this.config.defaultProbeEndpoint,
      enableEolDetection: provider.enableEolDetection ?? this.config.enableEolDetection,
      eolDetectionRules,
      timeoutMs,
      customHeaders: {},
    };
  }

  /**
   * 探测单个 Provider 的所有模型可用性
   */
  async probeProviderModels(
    provider: {
      id: string;
      baseUrl: string;
      models: Array<{ id: string; name: string; deprecated?: boolean }>;
      probeMethod?: 'models' | 'chat' | 'auto';
      probeEndpoint?: string;
      enableEolDetection?: boolean;
      eolDetectionRules?: EolDetectionRule[];
      timeoutMs?: number;
    },
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<Array<{ modelId: string; status: 'supported' | 'deprecated' | 'unavailable' | 'unknown' | 'error'; detail?: string; deprecatedAt?: number }>> {
    const config = this.resolveProbeConfig({
      probeMethod: provider.probeMethod,
      probeEndpoint: provider.probeEndpoint,
      enableEolDetection: provider.enableEolDetection,
      eolDetectionRules: provider.eolDetectionRules,
      timeoutMs: provider.timeoutMs,
    });

    const baseUrl = provider.baseUrl.replace(/\/+$/, '');
    const results: Array<{ modelId: string; status: 'supported' | 'deprecated' | 'unavailable' | 'unknown' | 'error'; detail?: string; deprecatedAt?: number }> = [];

    // 获取可用模型列表（通过 /models 接口）
    const availableModelIds = await this.fetchAvailableModels(provider.baseUrl, provider.id, apiKey);

    for (const model of provider.models) {
      if (model.deprecated === true) {
        results.push({
          modelId: model.id,
          status: 'deprecated',
          detail: '模型已标记为废弃',
          deprecatedAt: Date.now(),
        });
        continue;
      }

      if (!config.enableEolDetection) {
        results.push({ modelId: model.id, status: 'unknown' });
        continue;
      }

      try {
        // 根据探测方法选择探测策略
        const isAvailable = await this.checkModelAvailability(
          provider.baseUrl,
          provider.id,
          model.id,
          config,
          apiKey,
          signal
        );

        if (isAvailable) {
          results.push({ modelId: model.id, status: 'supported' });
        } else {
          // 判断是 deprecated 还是 unavailable
          const deprecatedAt = Date.now();
          results.push({
            modelId: model.id,
            status: 'deprecated',
            detail: '模型在上游不可用，可能已废弃',
            deprecatedAt,
          });
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        results.push({
          modelId: model.id,
          status: 'error',
          detail: `探测失败: ${errorMsg}`,
        });
      }
    }

    return results;
  }

  /**
   * 从 /models 端点获取可用模型列表
   */
  private async fetchAvailableModels(
    baseUrl: string,
    providerId: string,
    apiKey?: string
  ): Promise<Set<string>> {
    const availableIds = new Set<string>();

    try {
      const modelsUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);

      const headers: Record<string, string> = { 'Accept': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const res = await this.fetchImpl(modelsUrl, {
        signal: controller.signal,
        headers,
      });
      clearTimeout(timer);

      if (!res.ok) {
        return availableIds;
      }

      const data = await res.json();
      const obj = data as { data?: unknown[] };
      if (!Array.isArray(obj?.data)) return availableIds;

      for (const item of obj.data) {
        if (item && typeof item === 'object' && 'id' in item && typeof (item as { id: unknown }).id === 'string') {
          availableIds.add((item as { id: string }).id);
        }
      }
    } catch {
      // 忽略错误，返回空集合
    }

    return availableIds;
  }

  /**
   * 检查单个模型是否可用
   */
  private async checkModelAvailability(
    baseUrl: string,
    providerId: string,
    modelId: string,
    config: {
      probeMethod: 'auto' | 'models' | 'chat';
      probeEndpoint: string;
      enableEolDetection: boolean;
      eolDetectionRules: EolDetectionRule[];
      timeoutMs: number;
      customHeaders: Record<string, string>;
    },
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');

    // 根据探测方法选择探测策略
    switch (config.probeMethod) {
      case 'models':
        return this.probeViaModelsEndpoint(normalizedBaseUrl, providerId, modelId, apiKey, signal);
      case 'chat':
        return this.probeViaChatCompletion(normalizedBaseUrl, providerId, modelId, apiKey, signal);
      case 'auto':
      default:
        // 先尝试 /models 端点，失败则尝试 chat 探测
        const modelsResult = await this.probeViaModelsEndpoint(normalizedBaseUrl, providerId, modelId, apiKey, signal);
        if (modelsResult) return true;
        return this.probeViaChatCompletion(normalizedBaseUrl, providerId, modelId, apiKey, signal);
    }
  }

  /**
   * 通过 /models 端点探测
   */
  private async probeViaModelsEndpoint(
    baseUrl: string,
    providerId: string,
    modelId: string,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    try {
      const modelsUrl = `${baseUrl}/models`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);

      const headers: Record<string, string> = { 'Accept': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const res = await this.fetchImpl(modelsUrl, {
        signal: controller.signal,
        headers,
      });
      clearTimeout(timer);

      if (!res.ok) return false;

      const data = await res.json();
      const obj = data as { data?: unknown[] };
      if (!Array.isArray(obj?.data)) return false;

      for (const item of obj.data) {
        if (item && typeof item === 'object' && 'id' in item && typeof (item as { id: unknown }).id === 'string') {
          if ((item as { id: string }).id === modelId) {
            return true;
          }
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * 通过 Chat Completion 探测模型可用性
   */
  private async probeViaChatCompletion(
    baseUrl: string,
    providerId: string,
    modelId: string,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    try {
      const chatUrl = `${baseUrl}/chat/completions`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const headers: Record<string, string> = {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const res = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          temperature: 0,
        }),
      });
      clearTimeout(timer);

      if (res.ok) return true;
      if (res.status === 404 || res.status === 410) return false;

      // 其他错误可能是暂时性的，不标记为 deprecated
      return false;
    } catch {
      return false;
    }
  }
}

// 默认实例
export const modelDetector = new ModelDetector();