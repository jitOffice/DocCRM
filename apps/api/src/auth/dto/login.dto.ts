import { ApiProperty } from '@nestjs/swagger';
import type { LoginRequest } from '@doccrm/shared';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto implements LoginRequest {
  @ApiProperty({
    description: '登录邮箱，服务端会统一转为小写',
    example: 'admin@doccrm.local',
    maxLength: 191,
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191, { message: '邮箱长度不能超过 191 个字符' })
  email!: string;

  @ApiProperty({
    description: '登录密码（Argon2id 哈希存储，不返回前端）',
    example: 'ChangeMe123!',
    minLength: 8,
    maxLength: 128,
  })
  @IsString({ message: '密码必须是字符串' })
  @MinLength(8, { message: '密码长度至少为 8 位' })
  @MaxLength(128, { message: '密码长度不能超过 128 位' })
  password!: string;
}
