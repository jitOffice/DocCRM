import {
  EventSubscriber,
  type EntitySubscriberInterface,
  type InsertEvent,
  type UpdateEvent,
} from 'typeorm';
/** mysql2 timezone controls Date serialization, not the MySQL session clock.
 * Supply application UTC instants rather than relying on CURRENT_TIMESTAMP defaults. */
@EventSubscriber()
export class UtcTimestampsSubscriber implements EntitySubscriberInterface {
  beforeInsert(event: InsertEvent<Record<string, unknown>>): void {
    if (!event.entity) return;
    const now = new Date();
    for (const column of [event.metadata.createDateColumn, event.metadata.updateDateColumn]) {
      if (column && event.entity[column.propertyName] === undefined)
        event.entity[column.propertyName] = now;
    }
  }
  beforeUpdate(event: UpdateEvent<Record<string, unknown>>): void {
    const column = event.metadata.updateDateColumn;
    if (column && event.entity) event.entity[column.propertyName] = new Date();
  }
}
