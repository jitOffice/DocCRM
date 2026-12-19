import { Column, Entity, Index } from 'typeorm';
import { OwnedEntity } from './owned.entity';
@Entity('contact')
@Index('idx_contact_owner', ['ownerId'])
@Index('idx_contact_department', ['departmentId'])
export class ContactEntity extends OwnedEntity {
  @Column({ name: 'customer_id', type: 'varchar', length: 36 }) customerId!: string;
  @Column({ name: 'name', type: 'varchar', length: 100 }) name!: string;
  @Column({ name: 'gender', type: 'varchar', length: 20, nullable: true }) gender!: string | null;
  @Column({ name: 'position', type: 'varchar', length: 100, nullable: true }) position!:
    string | null;
  @Column({ name: 'department_name', type: 'varchar', length: 100, nullable: true })
  departmentName!: string | null;
  @Column({ name: 'phone', type: 'varchar', length: 32, nullable: true }) phone!: string | null;
  @Column({ name: 'email', type: 'varchar', length: 191, nullable: true }) email!: string | null;
  @Column({ name: 'wechat', type: 'varchar', length: 100, nullable: true }) wechat!: string | null;
  @Column({ name: 'decision_role', type: 'varchar', length: 100, nullable: true }) decisionRole!:
    string | null;
  @Column({ name: 'is_primary', type: 'boolean', default: false }) isPrimary!: boolean;
}
