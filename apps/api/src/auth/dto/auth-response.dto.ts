import { ApiProperty } from '@nestjs/swagger';
import type {
  AuthTokenData,
  AuthUser,
  CurrentUserProfile,
  LogoutResponseData,
  UserStatus,
} from '@doccrm/shared';

export class AuthUserDto implements AuthUser {
  @ApiProperty({ description: '用户 ID', example: '2f6b5a3c-1f58-4a86-9f86-6f8a7d8b5c11' })
  id!: string;

  @ApiProperty({ description: '用户名', example: 'admin' })
  username!: string;

  @ApiProperty({ description: '登录邮箱', example: 'admin@doccrm.local' })
  email!: string;

  @ApiProperty({ description: '显示名称', example: '系统管理员' })
  displayName!: string;

  @ApiProperty({ description: '手机号', nullable: true, example: '13800138000' })
  phone!: string | null;

  @ApiProperty({
    description: '账号状态',
    enum: ['ACTIVE', 'DISABLED', 'LOCKED'],
    example: 'ACTIVE',
  })
  status!: UserStatus;

  @ApiProperty({ description: '主部门 ID', nullable: true })
  primaryDepartmentId!: string | null;

  @ApiProperty({
    description: '最后登录时间（ISO 8601 UTC）',
    nullable: true,
    example: '2026-11-13T01:30:00.000Z',
  })
  lastLoginAt!: string | null;

  @ApiProperty({ description: '创建时间（ISO 8601 UTC）', example: '2026-11-13T01:00:00.000Z' })
  createdAt!: string;
}

export class CurrentUserProfileDto extends AuthUserDto implements CurrentUserProfile {
  @ApiProperty({ description: '主部门', nullable: true, type: Object })
  primaryDepartment!: CurrentUserProfile['primaryDepartment'];

  @ApiProperty({ description: '所属团队', type: [Object] })
  teams!: CurrentUserProfile['teams'];

  @ApiProperty({ description: '有效角色', type: [Object] })
  roles!: CurrentUserProfile['roles'];

  @ApiProperty({ description: '有效功能权限编码', type: [String] })
  permissions!: string[];

  @ApiProperty({ description: '有效数据范围', type: [Object] })
  dataScopes!: CurrentUserProfile['dataScopes'];
}

export class AuthTokenResponseDto implements AuthTokenData {
  @ApiProperty({
    description: 'JWT Access Token，请放入 Authorization: Bearer <token>',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  })
  accessToken!: string;

  @ApiProperty({ description: 'Token 类型', enum: ['Bearer'], example: 'Bearer' })
  tokenType!: 'Bearer';

  @ApiProperty({ description: 'Access Token 有效期（秒）', example: 900 })
  expiresIn!: number;

  @ApiProperty({ description: '当前用户信息', type: AuthUserDto })
  user!: AuthUserDto;
}

export class LogoutResponseDto implements LogoutResponseData {
  @ApiProperty({ description: '本次登出撤销的刷新会话数量', example: 1 })
  revokedSessions!: number;
}
