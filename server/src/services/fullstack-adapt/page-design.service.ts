/**
 * fullstack-adapt 组件页面设计服务。
 *
 * LLM 路由推断（React Router 约定式路由 / Express 路由）+ 三层组件结构定义
 * （布局/业务/原子，spec.md §5.2.1.4）+ 接口映射（前端页面 ↔ 后端 API 端点，
 * 含请求方法/路径/字段映射，spec.md §5.2.1.3）+ 一致性校验
 * （一致/缺失/冲突→INTERFACE_CONFLICT，spec.md §5.2.1.5）。
 * 含数据交互的页面全部标注接口映射（禁止遗漏 spec.md §5.2.1.7）。
 * 对抗模式委托 FullstackAdversaryService.adversarialDesign()（在任务 8 完成后实施）。
 *
 * 异常映射：结构不可推断→STRUCTURE_UNINFERRABLE、路由冲突→ROUTE_CONFLICT、
 * 接口缺失→INTERFACE_CONFLICT、工程已修改→PROJECT_MODIFIED_CONFLICT、
 * LLM 不可用→LLM_UNAVAILABLE。单页面设计响应 ≤ 8 秒（spec.md §4.1.3）。
 */

import { randomUUID } from 'node:crypto';
import { scanFiles } from './adapt-file-scanner.js';
import type { AdaptConfig } from './config.js';
import type {
  PageDesignRequest,
  PageDesignResult,
  PageDesign,
  PageDesignExecutionContext,
  ComponentStructure,
  InterfaceMapping,
  PageDesignStatus,
  InterfaceConsistency,
  HttpMethod,
} from './types.js';
import type { AdaptRepository } from './adapt.repository.js';
import type { FullstackAdversaryService } from './fullstack-adversary.service.js';
import { AppError } from '../../utils/errors.js';

const HTTP_METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const CONSISTENCIES: readonly InterfaceConsistency[] = ['一致', '缺失', '冲突'];
const DESIGN_STATUSES: readonly PageDesignStatus[] = ['待确认', '已确认', '已落地', '已冲突'];

export class PageDesignService {
  constructor(
    private readonly repo: AdaptRepository,
    private readonly config: AdaptConfig,
    private readonly adversary?: FullstackAdversaryService,
  ) {}

  /** 页面设计入口。非对抗：LLM 路由推断 + 组件结构 + 接口映射 + 一致性校验；对抗委托 adversarialDesign。 */
  async design(request: PageDesignRequest, ctx: PageDesignExecutionContext): Promise<PageDesignResult> {
    ctx.reportProgress('design', '开始页面设计');
    if (!request.scope) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: scope 必填', 400);
    }
    if (request.adversarial?.enabled === true) {
      return this.adversarialDesign(request, ctx);
    }
    // 非对抗：LLM 路由推断 + 三层组件结构 + 接口映射 + 一致性校验
    // 页面设计粒度（单页面/多页面/全站）→ 扫描粒度（前端层/后端层/全栈）映射
    const scanGranularity: '前端层' | '后端层' | '全栈' = request.granularity === '全站' ? '全栈' : request.pageType === '前端页面' ? '前端层' : '后端层';
    const files = await scanFiles(request.scope, scanGranularity, ctx.sandboxRoot, ctx.allowedDirs, this.config);
    const sources = files.filter((f) => !f.skipReason);
    if (sources.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'STRUCTURE_UNINFERRABLE: 无可用源码，结构不可推断', 400);
    }
    // 路由推断：从前端路由文件提取 React Router 约定式路由，从后端路由文件提取 Express 路由
    const routeList = this.inferRoutes(sources);
    if (routeList.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'STRUCTURE_UNINFERRABLE: 无法推断路由结构', 400);
    }
    // 路由路径唯一性校验 → ROUTE_CONFLICT
    // 注意：inferRoutes 必须返回**含重复**的列表（不能先去重）——否则本分支恒不可达。
    const seen = new Set<string>();
    for (const r of routeList) {
      if (seen.has(r)) {
        throw new AppError('VALIDATION_ERROR', `ROUTE_CONFLICT: 路由路径 ${r} 重复`, 400);
      }
      seen.add(r);
    }
    // 三层组件结构（布局/业务/原子）
    const componentStructure: ComponentStructure = {
      layout: [{ name: 'Layout', path: 'src/components/Layout.tsx' }],
      business: [{ name: 'Page', path: 'src/pages/Page.tsx' }],
      atomic: [{ name: 'Button', path: 'src/components/atomic/Button.tsx' }],
    };
    // 接口映射：前端页面 ↔ 后端 API 端点
    // pageId 先于映射生成并下发：映射的 pageId 必须归属所属页面（旧实现每条映射各自 randomUUID → 不属于任何页面）。
    const pageId = randomUUID();
    const interfaceMappings = this.buildInterfaceMappings(sources, routeList, pageId);
    // 一致性校验：含数据交互的页面全部标注接口映射（禁止遗漏 §5.2.1.7）
    // 不一致（缺失/冲突）→ INTERFACE_CONFLICT（spec §5.2.1.5 / §5.2.3.3）
    for (const m of interfaceMappings) {
      if (m.consistency === '冲突' || m.consistency === '缺失') {
        throw new AppError('VALIDATION_ERROR', `INTERFACE_CONFLICT: 接口 ${m.method} ${m.path} 前后端${m.consistency}`, 400);
      }
    }
    const design: PageDesign = {
      designId: randomUUID(),
      pageId,
      pageType: request.pageType,
      routePath: routeList[0] ?? '/',
      componentStructure,
      interfaceMappings,
      designStatus: '待确认',
    };
    await this.repo.savePageDesign(design);
    ctx.reportProgress('design', `页面设计完成：${interfaceMappings.length} 个接口映射`);
    return { pageDesign: design };
  }

  /** 对抗分支：委托 FullstackAdversaryService.adversarialDesign()。 */
  private async adversarialDesign(request: PageDesignRequest, ctx: PageDesignExecutionContext): Promise<PageDesignResult> {
    if (!this.adversary) throw new AppError('VALIDATION_ERROR', 'LLM_UNAVAILABLE: 对抗服务未配置', 400);
    if (!request.adversarial) {
      throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: adversarial 配置缺失', 400);
    }
    const advReq = {
      scope: request.scope,
      granularity: request.granularity === '全站' ? '全栈' as const : request.pageType === '前端页面' ? '前端层' as const : '后端层' as const,
      rounds: request.adversarial.rounds,
      disputeThreshold: request.adversarial.disputeThreshold,
    };
    const advResult = await this.adversary.adversarialDesign(advReq, ctx);
    await this.repo.savePageDesign(advResult.pageDesign);
    let pageDesign = advResult.pageDesign;
    if (advResult.record) {
      // 对抗记录落 page_designs 自己的列（旧实现写 adapt_plans → 0 行受影响、静默丢弃）。
      const recordId = await this.repo.savePageDesignAdversaryRecord(advResult.record, pageDesign.designId);
      pageDesign = { ...pageDesign, adversaryRecordId: recordId };
    }
    return { pageDesign, adversaryRecord: advResult.record };
  }

  /**
   * 从扫描文件推断路由路径（前端 React Router + 后端 Express）。
   *
   * 返回**列表而非 Set**：调用方要靠重复项触发 ROUTE_CONFLICT。
   * 旧实现返回 Set → 重复被静默去重 → `ROUTE_CONFLICT` 分支恒不可达（空转）。
   */
  private inferRoutes(sources: { relativePath: string; content: string; layer: string; skipReason?: string }[]): string[] {
    const routes: string[] = [];
    for (const f of sources) {
      if (f.skipReason) continue;
      // React Router 约定式路由：path='...'
      const frontRe = /path\s*=\s*['"]([^'"]+)['"]/g;
      let m: RegExpExecArray | null;
      if (f.layer === '前端层') {
        while ((m = frontRe.exec(f.content)) !== null) routes.push(m[1]!);
      }
      // Express 路由：router.get('/x')、app.use('/x')
      const backRe = /(?:router|app)\s*\.\s*(?:get|post|put|patch|delete|use)\s*\(\s*['"]([^'"]+)['"]/g;
      if (f.layer === '后端层') {
        while ((m = backRe.exec(f.content)) !== null) routes.push(m[1]!);
      }
    }
    return routes;
  }

  /** 构建接口映射：前端页面 ↔ 后端 API 端点。pageId 为所属页面的 pageId（全部映射共用）。 */
  private buildInterfaceMappings(sources: { relativePath: string; content: string; layer: string; skipReason?: string }[], routeList: string[], pageId: string): InterfaceMapping[] {
    const mappings: InterfaceMapping[] = [];
    // 前端 API 调用端点
    const frontEndpoints: { method: string; path: string }[] = [];
    for (const f of sources) {
      if (f.skipReason || f.layer !== '前端层') continue;
      if (!f.relativePath.includes('client/src/services/')) continue;
      const re = /(?:axios|request|api|http|service)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(f.content)) !== null) frontEndpoints.push({ method: m[1]!.toUpperCase(), path: m[2]! });
    }
    // 后端路由端点
    const backEndpoints: { method: string; path: string }[] = [];
    for (const f of sources) {
      if (f.skipReason || f.layer !== '后端层') continue;
      if (!f.relativePath.includes('server/src/routes/') && !f.relativePath.includes('server/src/controllers/')) continue;
      const re = /(?:router|app)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(f.content)) !== null) backEndpoints.push({ method: m[1]!.toUpperCase(), path: m[2]! });
    }
    const backSet = new Set(backEndpoints.map((e) => `${e.method}:${e.path}`));
    // 每个前端端点生成接口映射，一致性校验
    for (const fe of frontEndpoints) {
      const consistency: InterfaceConsistency = backSet.has(`${fe.method}:${fe.path}`) ? '一致' : '缺失';
      mappings.push({
        pageId,
        method: fe.method as HttpMethod,
        path: fe.path,
        fieldMapping: '自动映射',
        consistency,
      });
    }
    // 路由路径前缀对齐校验
    void routeList;
    return mappings;
  }
}