import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PermissionService } from '../rbac/permission.service';
import { LocalDocumentsService } from '../documents/local-documents.service';
import { LocalDocumentQueryDto } from '../documents/local-document.dto';
import type { AiSearchFiltersDto } from './ai-workspace.dto';
import {
  BusinessInsightsService,
  type AnalysisType,
  type BusinessAccessRef,
} from './business-insights.service';

export const AI_TOOLS = [
  {
    name: 'crm.summary',
    label: '读取已授权业务指标与依据',
    permission: 'ai:workspace:use',
    writesBusiness: false,
  },
  {
    name: 'documents.search',
    label: '按当前业务授权检索文档',
    permission: 'ai:workspace:use',
    writesBusiness: false,
  },
  {
    name: 'documents.read',
    label: '校验证据与读取原文',
    permission: 'ai:workspace:use',
    writesBusiness: false,
  },
  {
    name: 'tasks.draft',
    label: '创建正式跟进任务',
    permission: 'crm:task:create',
    writesBusiness: true,
  },
] as const;
@Injectable()
export class AiToolsService {
  constructor(
    private readonly permissions: PermissionService,
    private readonly documents: LocalDocumentsService,
    private readonly insights: BusinessInsightsService,
  ) {}
  async catalog(user: string) {
    const codes = new Set(await this.permissions.getPermissionCodes(user));
    return AI_TOOLS.filter((tool) => codes.has(tool.permission));
  }
  async authorize(name: string, user: string) {
    const tool = AI_TOOLS.find((tool) => tool.name === name);
    if (!tool) throw new BadRequestException('不支持该 AI 工具');
    if (!(await this.permissions.hasPermission(user, tool.permission)))
      throw new ForbiddenException('没有使用该 AI 工具的权限');
    return tool;
  }
  async search(user: string, question: string, filters: AiSearchFiltersDto) {
    await this.authorize('documents.search', user);
    return this.documents.search(
      Object.assign(new LocalDocumentQueryDto(), {
        ...filters,
        q: filters.keywords || question.slice(0, 200),
        pageSize: 8,
        page: 1,
      }),
      user,
    );
  }
  async read(user: string, id: string) {
    await this.authorize('documents.read', user);
    return this.documents.get(id, user);
  }
  async business(user: string, kind: AnalysisType, id: string) {
    await this.authorize('crm.summary', user);
    return this.insights.snapshot(kind, id, user);
  }
  async businessAllowed(user: string, refs: BusinessAccessRef[]) {
    return this.insights.allowed(refs, user);
  }
}
