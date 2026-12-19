import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('quote_revision')
@Index('idx_quote_revision_owner', ['ownerId'])
export class QuoteRevisionEntity extends OwnedEntity {
  @Column({ name: 'quote_id', type: 'varchar', length: 36 }) quoteId!: string;
  @Column({ name: 'version', type: 'int' }) version!: number;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ name: 'snapshot', type: 'json' }) snapshot!:
    Record<string, unknown> | Array<Record<string, unknown>>;
}
