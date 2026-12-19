import type { DataScopeType } from '@doccrm/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { RoleEntity } from './role.entity';

@Entity('sys_role_data_scope')
@Unique('uq_role_data_scope', ['roleId', 'resourceCode', 'action'])
@Index('idx_role_data_scope_resource', ['resourceCode', 'action'])
export class RoleDataScopeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'role_id', type: 'varchar', length: 36 })
  roleId!: string;

  @ManyToOne(() => RoleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role!: RoleEntity;

  @Column({ name: 'resource_code', type: 'varchar', length: 64 })
  resourceCode!: string;

  @Column({ type: 'varchar', length: 32 })
  action!: string;

  @Column({ name: 'scope_type', type: 'varchar', length: 20 })
  scopeType!: DataScopeType;

  @Column({
    name: 'include_descendants',
    type: 'tinyint',
    width: 1,
    default: 0,
    transformer: {
      to: (value: boolean) => (value ? 1 : 0),
      from: (value: number) => Boolean(value),
    },
  })
  includeDescendants!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt!: Date;
}
