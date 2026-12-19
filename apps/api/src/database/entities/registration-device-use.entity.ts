import {
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Column,
} from 'typeorm';
import { UserEntity } from './user.entity';

/**
 * Successful self-registration device ledger.
 * Only an HMAC-SHA256 digest is stored; the raw browser fingerprint is never persisted.
 * A unique fingerprint index makes the one-registration-per-browser rule race-safe.
 */
@Entity('sys_registration_device_use')
export class RegistrationDeviceUseEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'fingerprint_hash', type: 'char', length: 64, unique: true })
  fingerprintHash!: string;

  @Column({ name: 'user_id', type: 'varchar', length: 36, unique: true })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: UserEntity;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt!: Date;
}
