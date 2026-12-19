import type { AuthUser } from '@doccrm/shared';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  username?: string;
  phone?: string | null;
  primaryDepartmentId?: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly repository: Repository<UserEntity>,
  ) {}

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  async findByEmailWithPassword(email: string): Promise<UserEntity | null> {
    return this.repository.findOne({
      where: { email: this.normalizeEmail(email) },
    });
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findActiveById(id: string): Promise<UserEntity | null> {
    return this.repository.findOne({ where: { id, status: 'ACTIVE' } });
  }

  async create(input: CreateUserInput): Promise<UserEntity> {
    const email = this.normalizeEmail(input.email);
    const user = this.repository.create({
      username: input.username ?? email.split('@')[0].slice(0, 64),
      email,
      passwordHash: input.passwordHash,
      displayName: input.displayName,
      phone: input.phone ?? null,
      primaryDepartmentId: input.primaryDepartmentId ?? null,
      status: 'ACTIVE',
      authVersion: 0,
      lastLoginAt: null,
    });

    return this.repository.save(user);
  }

  async updateLastLogin(id: string, date: Date): Promise<void> {
    await this.repository.update({ id }, { lastLoginAt: date });
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await this.repository.update({ id }, { passwordHash });
  }

  toAuthUser(user: UserEntity): AuthUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      phone: user.phone,
      status: user.status,
      primaryDepartmentId: user.primaryDepartmentId,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
