import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from '../../crm/entities/owned.entity';
@Entity('contract_revision')
@Index('idx_contract_revision_owner', ['ownerId'])
export class ContractRevisionEntity extends OwnedEntity {
  @Column({ name: 'contract_id', type: 'varchar', length: 36 }) contractId!: string;
  @Column({ name: 'version', type: 'int' }) version!: number;
  @Column({ name: 'actor_id', type: 'varchar', length: 36 }) actorId!: string;
  @Column({ name: 'snapshot', type: 'json' }) snapshot!:
    Record<string, unknown> | Array<Record<string, unknown>>;
}
