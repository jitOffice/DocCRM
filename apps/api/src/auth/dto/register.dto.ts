import { PasswordField } from '../../users/password-rules';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { RegisterRequest, RegistrationPrecheckRequest } from '@doccrm/shared';

export class RegisterDto implements RegisterRequest {
  @ApiProperty({ description: '企业邮箱', example: 'user@example.com', maxLength: 191 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191, { message: '邮箱长度不能超过 191 个字符' })
  email!: string;

  @ApiProperty({ description: '登录密码，至少 12 位', minLength: 12, maxLength: 128 })
  @PasswordField()
  password!: string;

  @ApiProperty({ description: '6 位邮箱验证码', example: '123456', pattern: '^\\d{6}$' })
  @IsString({ message: '邮箱验证码格式不正确' })
  @Matches(/^\d{6}$/, { message: '请输入 6 位邮箱验证码' })
  verificationCode!: string;

  @ApiProperty({ description: '企业邀请码', minLength: 1, maxLength: 64 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '邀请码必须是字符串' })
  @MinLength(1, { message: '请输入邀请码' })
  @MaxLength(64, { message: '邀请码长度不能超过 64 个字符' })
  invitationCode!: string;

  @ApiProperty({
    description: 'FingerprintJS visitorId；服务端仅保存 HMAC 摘要',
    pattern: '^[a-fA-F0-9]{32}$',
  })
  @IsString({ message: '浏览器设备标识无效，请刷新页面重试' })
  @Matches(/^[a-fA-F0-9]{32}$/, {
    message: '浏览器设备标识无效，请刷新页面重试',
  })
  fingerprint!: string;
}

export class RegistrationPrecheckDto implements RegistrationPrecheckRequest {
  @ApiProperty({ description: '企业邮箱', example: 'user@example.com', maxLength: 191 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191, { message: '邮箱长度不能超过 191 个字符' })
  email!: string;

  @ApiProperty({ description: '6 位邮箱验证码', example: '123456', pattern: '^\\d{6}$' })
  @IsString({ message: '邮箱验证码格式不正确' })
  @Matches(/^\d{6}$/, { message: '请输入 6 位邮箱验证码' })
  verificationCode!: string;

  @ApiProperty({ description: '企业邀请码', minLength: 1, maxLength: 64 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '邀请码必须是字符串' })
  @MinLength(1, { message: '请输入邀请码' })
  @MaxLength(64, { message: '邀请码长度不能超过 64 个字符' })
  invitationCode!: string;
}
