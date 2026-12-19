import {
  EventSubscriber,
  type EntitySubscriberInterface,
  type InsertEvent,
  type UpdateEvent,
  type RemoveEvent,
  type EntityManager,
} from 'typeorm';
import { randomUUID } from 'node:crypto';
import { GRAPH_SOURCES, type GraphKind } from './graph-ontology';
import { GraphOutboxEntity } from './graph-outbox.entity';

export async function writeGraphEvent(manager: EntityManager, kind: GraphKind, id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return;
  const runner = manager.queryRunner || manager.connection.createQueryRunner();
  try {
    if (!(await runner.hasTable('graph_outbox'))) return;
    await manager.getRepository(GraphOutboxEntity).insert({
      id: randomUUID(),
      sourceKind: kind,
      sourceId: id,
      status: 'PENDING',
      attempts: 0,
      generation: 1,
      errorCode: null,
    });
  } finally {
    if (!manager.queryRunner) await runner.release();
  }
}
// save/remove operations run this hook inside their TypeORM transaction. Bulk updates
// without an entity ID require the explicit domain event hook used by CRM/finance deletes.
@EventSubscriber()
export class GraphOutboxSubscriber implements EntitySubscriberInterface {
  private async capture(event: InsertEvent<any> | UpdateEvent<any> | RemoveEvent<any>) {
    const kind = (Object.entries(GRAPH_SOURCES) as [GraphKind, unknown][]).find(
      ([, target]) => event.metadata.target === target,
    )?.[0];
    if (!kind) return;
    const id =
      event.entity?.id ||
      ('databaseEntity' in event ? event.databaseEntity?.id : undefined) ||
      ('entityId' in event ? event.entityId : undefined);
    if (typeof id === 'string') await writeGraphEvent(event.manager, kind, id);
  }
  afterInsert(event: InsertEvent<any>) {
    return this.capture(event);
  }
  afterUpdate(event: UpdateEvent<any>) {
    return this.capture(event);
  }
  afterRemove(event: RemoveEvent<any>) {
    return this.capture(event);
  }
}
