import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import type { Queue } from 'bull';
import { DataSource, type EntityManager } from 'typeorm';
import { GraphService } from './graph.module';
import {
  GRAPH_SOURCES,
  GRAPH_LABELS,
  graphKey,
  graphLinks,
  type GraphKind,
  type GraphLink,
} from './graph-ontology';
import {
  GraphOutboxEntity,
  GraphProjectionLockEntity,
  GraphRebuildEntity,
} from './graph-outbox.entity';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { PermissionService } from '../rbac/permission.service';
import { LocalDocumentsService } from '../documents/local-documents.service';
import { LocalDocumentQueryDto } from '../documents/local-document.dto';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { DeliveryService } from '../operations/delivery.service';
import { TicketService } from '../operations/ticket.service';
import { SuccessPlanService } from '../operations/success-plan.service';
import { withTimeout } from '../common/utils/with-timeout';
import type { GraphQueryDto, GraphSearchDto } from './knowledge-graph.dto';

export const GRAPH_QUEUE = 'knowledge-graph';
export interface GraphNode {
  key: string;
  id: string;
  kind: GraphKind;
  label: string;
  typeLabel: string;
  status: string | null;
  detailKind?: string;
  detailId?: string;
}
type Fact = { node: GraphNode; raw: Record<string, unknown> };
@Injectable()
export class KnowledgeGraphService {
  constructor(
    private readonly db: DataSource,
    private readonly graph: GraphService,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly delivery: DeliveryService,
    private readonly tickets: TicketService,
    private readonly success: SuccessPlanService,
    private readonly permissions: PermissionService,
    private readonly documents: LocalDocumentsService,
    @InjectQueue(GRAPH_QUEUE) private readonly queue: Queue,
  ) {}
  private async cypher<T = any>(
    query: string,
    params: Record<string, string | number> = {},
  ): Promise<T> {
    const prefix = Object.entries(params)
      .map(([key, value]) => key + '=' + JSON.stringify(value))
      .join(' ');
    return withTimeout(
      this.graph.execute<T>((prefix ? 'CYPHER ' + prefix + ' ' : '') + query),
      5000,
      'Graph projection timeout',
    );
  }
  async ready() {
    const runner = this.db.createQueryRunner();
    try {
      return await runner.hasTable('graph_outbox');
    } finally {
      await runner.release();
    }
  }
  private async requireSchema() {
    if (!(await this.ready()))
      throw new ServiceUnavailableException('业务图谱需要先执行数据库迁移');
  }
  private repo(kind: GraphKind, manager: EntityManager = this.db.manager) {
    return manager.getRepository<any>(GRAPH_SOURCES[kind]);
  }
  private async raw(kind: GraphKind, id: string, manager: EntityManager = this.db.manager) {
    const row = await this.repo(kind, manager)
      .createQueryBuilder('s')
      .withDeleted()
      .where('s.id=:id', { id })
      .getOne();
    if (
      !row ||
      row.deletedAt ||
      (kind === 'document' && row.status === 'DELETED') ||
      (kind === 'binding' && row.status !== 'ACTIVE')
    )
      return null;
    return row as Record<string, unknown>;
  }
  private async fact(kind: GraphKind, id: string, user: string): Promise<Fact | null> {
    try {
      let row: any;
      if (['customer', 'contact', 'lead', 'opportunity', 'task', 'activity'].includes(kind))
        row = await this.crm.get(
          kind as keyof typeof import('../crm/entities').CRM_ENTITIES,
          id,
          user,
        );
      else if (['quote', 'contract', 'payment', 'receipt'].includes(kind))
        row = await this.finance.get(
          kind as 'quote' | 'contract' | 'payment' | 'receipt',
          id,
          user,
        );
      else if (kind === 'delivery') row = await this.delivery.get(id, user);
      else if (kind === 'ticket') row = await this.tickets.get(id, user);
      else if (kind === 'success') row = await this.success.get(id, user);
      else if (kind === 'milestone') row = await this.delivery.getMilestone(id, user);
      else if (kind === 'document') row = await this.documents.get(id, user);
      else if (kind === 'binding') {
        row = await this.raw(kind, id);
        if (!row) return null;
        if (row.businessType === 'contract')
          await this.finance.get('contract', row.businessId, user);
        else await this.crm.get(row.businessType, row.businessId, user);
      } else {
        if (
          !(kind === 'user' && id === user) &&
          !(await this.permissions.hasPermission(
            user,
            kind === 'user' ? 'system:user:read' : 'system:department:read',
          ))
        )
          return null;
        row = await this.raw(kind, id);
        if (!row) return null;
      }
      return {
        raw: row,
        node: {
          key: graphKey(kind, id),
          id,
          kind,
          label: String(row.name || row.displayName || GRAPH_LABELS[kind]),
          typeLabel: GRAPH_LABELS[kind],
          status: row.status || row.stage || null,
          detailKind:
            kind === 'milestone'
              ? 'delivery'
              : kind === 'receipt'
                ? 'payment'
                : kind === 'binding'
                  ? String(row.businessType)
                  : kind,
          detailId:
            kind === 'receipt'
              ? String(row.planId)
              : kind === 'milestone'
                ? String(row.projectId)
                : kind === 'binding'
                  ? String(row.businessId)
                  : id,
        },
      };
    } catch {
      return null;
    }
  }
  private parseKey(key: string): { kind: GraphKind; id: string } {
    const [kind, id, ...rest] = key.split(':');
    if (!(kind in GRAPH_SOURCES) || rest.length || !/^[a-f0-9-]{36}$/i.test(id || ''))
      throw new BadRequestException('图谱节点标识无效');
    return { kind: kind as GraphKind, id };
  }
  async search(dto: GraphSearchDto, user: string) {
    await this.requireSchema();
    if (dto.kind === 'document') {
      const page = await this.documents.list(
        Object.assign(new LocalDocumentQueryDto(), { q: dto.q, page: dto.page, pageSize: 20 }),
        user,
      );
      return {
        items: page.items.map((row) => ({
          key: graphKey('document', row.id),
          id: row.id,
          kind: 'document',
          label: row.name,
          typeLabel: GRAPH_LABELS.document,
          status: row.status,
        })),
        total: page.total,
      };
    }
    const query =
      dto.kind === 'success'
        ? await this.success.query(user)
        : dto.kind === 'ticket'
          ? await this.tickets.query(user)
          : dto.kind === 'delivery'
            ? await this.delivery.query(user)
            : ['quote', 'contract', 'payment'].includes(dto.kind)
              ? await this.finance.query(dto.kind as 'quote' | 'contract' | 'payment', user)
              : await this.crm.query(
                  dto.kind as keyof typeof import('../crm/entities').CRM_ENTITIES,
                  user,
                );
    if (dto.q)
      query.andWhere(query.alias + '.name LIKE :graph_search', {
        graph_search: '%' + dto.q.trim() + '%',
      });
    const [rows, total] = await query
      .orderBy(query.alias + '.updatedAt', 'DESC')
      .addOrderBy(query.alias + '.id', 'ASC')
      .skip((dto.page - 1) * 20)
      .take(20)
      .getManyAndCount();
    return {
      items: rows.map((row) => ({
        key: graphKey(dto.kind, row.id),
        id: row.id,
        kind: dto.kind,
        label: row.name,
        typeLabel: GRAPH_LABELS[dto.kind],
        status: row.status || ('stage' in row ? String(row.stage || '') : null),
      })),
      total,
    };
  }
  async query(dto: GraphQueryDto, user: string) {
    await this.requireSchema();
    const root = await this.fact(dto.kind, dto.id, user);
    if (!root) throw new NotFoundException('业务节点不存在或无权查看');
    const started = Date.now();
    const facts = new Map<string, Fact>([[root.node.key, root]]);
    const edges = new Map<string, GraphLink>();
    let frontier = [root.node.key];
    let truncated = false;
    for (let depth = 0; depth < dto.depth && frontier.length; depth++) {
      const next: string[] = [];
      for (const key of frontier) {
        const response = await this.cypher(
          'MATCH (a:DocCRMEntity {key:$key})-[r:RELATED]-(b:DocCRMEntity) RETURN b.key,r.kind,r.source LIMIT 301',
          { key },
        );
        const rows = response?.[1] || [];
        if (rows.length > 300) truncated = true;
        for (const row of rows.slice(0, 300)) {
          const otherKey = String(row[0]);
          const type = String(row[1]);
          const sourceKey = String(row[2]);
          let other = facts.get(otherKey);
          if (!other) {
            if (facts.size >= dto.limit) {
              truncated = true;
              continue;
            }
            let parsed;
            try {
              parsed = this.parseKey(otherKey);
            } catch {
              continue;
            }
            other = (await this.fact(parsed.kind, parsed.id, user)) || undefined;
            if (!other) continue;
          }
          const targetKey = sourceKey === key ? otherKey : key;
          const source = sourceKey === key ? facts.get(key) : other;
          if (
            !source ||
            !graphLinks(source.node.kind, source.raw).some(
              (link) =>
                link.source === sourceKey && link.target === targetKey && link.type === type,
            )
          )
            continue;
          if (!facts.has(otherKey)) {
            facts.set(otherKey, other);
            next.push(otherKey);
          }
          const edge = { source: sourceKey, target: targetKey, type };
          edges.set(sourceKey + '|' + targetKey + '|' + type, edge);
        }
      }
      frontier = next;
    }
    const nodes = [...facts.values()].map((fact) => fact.node);
    const links = [...edges.values()];
    let path: string[] = [];
    if (dto.target) {
      this.parseKey(dto.target);
      const todo = [[root.node.key]];
      const visited = new Set<string>();
      while (todo.length) {
        const route = todo.shift()!;
        const last = route[route.length - 1];
        if (last === dto.target) {
          path = route;
          break;
        }
        if (visited.has(last)) continue;
        visited.add(last);
        for (const edge of links) {
          const neighbor =
            edge.source === last ? edge.target : edge.target === last ? edge.source : null;
          if (neighbor && !visited.has(neighbor)) todo.push([...route, neighbor]);
        }
      }
    }
    return {
      root: root.node.key,
      nodes,
      edges: links,
      path,
      truncated,
      elapsedMs: Date.now() - started,
      projectionMayLag: true,
    };
  }
  private async project(kind: GraphKind, id: string, manager: EntityManager) {
    const key = graphKey(kind, id);
    await manager
      .getRepository(GraphProjectionLockEntity)
      .createQueryBuilder()
      .insert()
      .values({ sourceKey: key })
      .orIgnore()
      .execute();
    await manager
      .getRepository(GraphProjectionLockEntity)
      .findOne({ where: { sourceKey: key }, lock: { mode: 'pessimistic_write' } });
    const fact = await this.raw(kind, id, manager);
    if (!fact) {
      await this.cypher('MATCH (n:DocCRMEntity {key:$key}) DETACH DELETE n', { key });
      return;
    }
    const links = graphLinks(kind, fact);
    const params: Record<string, string | number> = { key, kind };
    let query =
      'MERGE (n:DocCRMEntity {key:$key}) SET n.kind=$kind WITH n OPTIONAL MATCH (n)-[old:RELATED]->() DELETE old WITH DISTINCT n ';
    for (const [step, link] of links.entries()) {
      params['target' + step] = link.target;
      params['targetKind' + step] = link.target.split(':')[0];
      params['relation' + step] = link.type;
      query += `MERGE (t${step}:DocCRMEntity {key:$target${step}}) SET t${step}.kind=$targetKind${step} MERGE (n)-[:RELATED {kind:$relation${step},source:$key}]->(t${step}) `;
    }
    await this.cypher(query + 'RETURN n.key', params);
  }
  async process(id: string) {
    try {
      await this.db.transaction(async (manager) => {
        const repo = manager.getRepository(GraphOutboxEntity);
        const event = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!event || event.status === 'DONE') return;
        await this.project(event.sourceKind, event.sourceId, manager);
        event.status = 'DONE';
        event.attempts++;
        event.errorCode = null;
        await repo.save(event);
      });
    } catch {
      await this.db
        .getRepository(GraphOutboxEntity)
        .createQueryBuilder()
        .update()
        .set({ status: 'FAILED', attempts: () => 'attempts+1', errorCode: 'GRAPH_SYNC_FAILED' })
        .where('id=:id', { id })
        .execute();
      throw new Error('GRAPH_SYNC_FAILED');
    }
  }
  private async schedule(event: GraphOutboxEntity) {
    try {
      await this.queue.add(
        'sync',
        { id: event.id },
        {
          jobId: event.id + '-' + event.generation,
          attempts: 8,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    } catch {
      /* MySQL outbox will be retried by the pump. */
    }
  }
  async pump() {
    if (!(await this.ready())) return;
    const rows = await this.db
      .getRepository(GraphOutboxEntity)
      .createQueryBuilder('e')
      .where("e.status IN ('PENDING','FAILED') AND e.attempts<8")
      .orderBy('e.createdAt', 'ASC')
      .addOrderBy('e.id', 'ASC')
      .take(100)
      .getMany();
    for (const row of rows) await this.schedule(row);
    const rebuilds = await this.db
      .getRepository(GraphRebuildEntity)
      .createQueryBuilder('r')
      .where(
        "r.status='PENDING' OR (r.status='RUNNING' AND r.updated_at < DATE_SUB(UTC_TIMESTAMP(6),INTERVAL 2 MINUTE))",
      )
      .take(5)
      .getMany();
    for (const rebuild of rebuilds)
      await this.queue.add(
        'rebuild',
        { id: rebuild.id },
        {
          jobId: 'rebuild-' + rebuild.id,
          attempts: 3,
          backoff: 1000,
          removeOnComplete: true,
          removeOnFail: 20,
        },
      );
  }
  async retry(id: string, user: string) {
    await this.requireSchema();
    const repo = this.db.getRepository(GraphOutboxEntity);
    await this.db.transaction(async (manager) => {
      const row = await manager
        .getRepository(GraphOutboxEntity)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('同步事件不存在');
      if (row.status !== 'FAILED') throw new ConflictException('仅失败事件可手动重试');
      row.status = 'PENDING';
      row.attempts = 0;
      row.generation++;
      row.errorCode = null;
      await manager.save(row);
      await this.audit(manager, user, 'retry', id);
    });
    await this.schedule(await repo.findOneByOrFail({ id }));
    return { id };
  }
  async status() {
    await this.requireSchema();
    const counts = await this.db
      .getRepository(GraphOutboxEntity)
      .createQueryBuilder('e')
      .select('e.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('e.status')
      .getRawMany();
    const failures = await this.db
      .getRepository(GraphOutboxEntity)
      .find({ where: { status: 'FAILED' }, order: { updatedAt: 'DESC' }, take: 30 });
    const rebuilds = await this.db
      .getRepository(GraphRebuildEntity)
      .find({ order: { createdAt: 'DESC' }, take: 10 });
    let graphStats: null | { nodes: number; edges: number } = null;
    try {
      const nodeResult = await this.cypher('MATCH (n:DocCRMEntity) RETURN count(n)');
      const edgeResult = await this.cypher('MATCH ()-[r:RELATED]->() RETURN count(r)');
      graphStats = {
        nodes: Number(nodeResult?.[1]?.[0]?.[0] || 0),
        edges: Number(edgeResult?.[1]?.[0]?.[0] || 0),
      };
    } catch {
      /* Explicit unavailable state below */
    }
    return { counts, failures, rebuilds, graphStats, graphAvailable: graphStats !== null };
  }
  async rebuild(user: string) {
    await this.requireSchema();
    const job = await this.db.transaction(async (manager) => {
      const row = await manager.getRepository(GraphRebuildEntity).save(
        Object.assign(new GraphRebuildEntity(), {
          createdBy: user,
          status: 'PENDING',
          kindIndex: 0,
          cursor: '',
          processed: 0,
          errorCode: null,
        }),
      );
      await this.audit(manager, user, 'rebuild', row.id);
      return row;
    });
    await this.pump();
    return job;
  }
  async processRebuild(id: string) {
    const repo = this.db.getRepository(GraphRebuildEntity);
    const job = await repo.findOneBy({ id });
    if (!job || job.status === 'DONE') return;
    const kinds = Object.keys(GRAPH_SOURCES) as GraphKind[];
    job.status = 'RUNNING';
    await repo.save(job);
    try {
      // Index creation is idempotent at the server; a pre-existing index may report an error.
      try {
        await this.cypher('CREATE INDEX FOR (n:DocCRMEntity) ON (n.key)');
      } catch {
        /* Every projection/query still works without the optional range index. */
      }
      for (; job.kindIndex < kinds.length; job.kindIndex++) {
        const kind = kinds[job.kindIndex];
        for (;;) {
          const rows = await this.repo(kind)
            .createQueryBuilder('s')
            .withDeleted()
            .where('s.id>:cursor', { cursor: job.cursor })
            .orderBy('s.id', 'ASC')
            .take(100)
            .getMany();
          for (const row of rows) {
            await this.db.transaction((manager) => this.project(kind, row.id, manager));
            job.cursor = row.id;
            job.processed++;
            await repo.save(job);
          }
          if (rows.length < 100) break;
        }
        job.cursor = '';
        await repo.save(job);
      }
      // Sweep missing facts in bounded key batches; never delete a database or unrelated graph labels.
      let cursor = '';
      for (;;) {
        const result = await this.cypher(
          'MATCH (n:DocCRMEntity) WHERE n.key>$cursor RETURN n.key ORDER BY n.key LIMIT 100',
          { cursor },
        );
        const rows = result?.[1] || [];
        for (const row of rows) {
          const key = String(row[0]);
          const parsed = this.parseKey(key);
          if (!(await this.raw(parsed.kind, parsed.id)))
            await this.cypher('MATCH (n:DocCRMEntity {key:$key}) DETACH DELETE n', { key });
          cursor = key;
        }
        if (rows.length < 100) break;
      }
      job.status = 'DONE';
      job.errorCode = null;
      await repo.save(job);
    } catch {
      job.status = 'FAILED';
      job.errorCode = 'REBUILD_FAILED';
      await repo.save(job);
      throw new Error('REBUILD_FAILED');
    }
  }
  async consistency() {
    // Global counts are operational checks; query() independently validates every returned relationship.
    await this.requireSchema();
    const items = [];
    for (const kind of Object.keys(GRAPH_SOURCES) as GraphKind[]) {
      const query = this.repo(kind).createQueryBuilder('s');
      if (kind === 'document') query.andWhere("s.status!='DELETED'");
      if (kind === 'binding') query.andWhere("s.status='ACTIVE'");
      const facts = await query.getCount();
      const result = await this.cypher('MATCH (n:DocCRMEntity {kind:$kind}) RETURN count(n)', {
        kind,
      });
      const projected = Number(result?.[1]?.[0]?.[0] || 0);
      items.push({
        kind,
        label: GRAPH_LABELS[kind],
        facts,
        projected,
        countsMatch: facts === projected,
      });
    }
    return { items, note: '节点数量核对；不代表逐条关系与权限已验收' };
  }
  async retryRebuild(id: string, user: string) {
    await this.requireSchema();
    const previous = await this.db
      .getRepository(GraphRebuildEntity)
      .findOneBy({ id, status: 'FAILED' });
    if (!previous) throw new ConflictException('仅失败的重建任务可从断点重试');
    const next = await this.db.transaction(async (manager) => {
      const row = await manager.getRepository(GraphRebuildEntity).save(
        Object.assign(new GraphRebuildEntity(), {
          createdBy: user,
          status: 'PENDING',
          kindIndex: previous.kindIndex,
          cursor: previous.cursor,
          processed: previous.processed,
          errorCode: null,
        }),
      );
      await this.audit(manager, user, 'rebuild_retried', row.id);
      return row;
    });
    await this.pump();
    return next;
  }
  private async audit(manager: EntityManager, userId: string, action: string, id: string) {
    await manager.getRepository(OperationLogEntity).insert({
      userId,
      action: 'graph.' + action,
      resourceType: 'graph',
      resourceId: id,
      result: 'SUCCESS',
      summary: '图谱投影管理操作',
    });
  }
}
