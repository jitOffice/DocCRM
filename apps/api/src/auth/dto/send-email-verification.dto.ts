import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength } from 'class-validator';

export class SendEmailVerificationDto {
  @ApiProperty({ description: '接收验证码的企业邮箱', example: 'user@example.com', maxLength: 191 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString({ message: '请输入企业邮箱' })
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191, { message: '邮箱长度不能超过 191 个字符' })
  email!: string;
}
