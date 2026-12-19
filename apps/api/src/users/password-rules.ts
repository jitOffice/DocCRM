import { applyDecorators, BadRequestException } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';

// The existing registration rule, shared by both password-reset entry points.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export function PasswordField(label = '密码'): PropertyDecorator {
  return applyDecorators(
    IsString({ message: label + '必须是字符串' }),
    MinLength(PASSWORD_MIN_LENGTH, { message: label + '长度至少为 12 位' }),
    MaxLength(PASSWORD_MAX_LENGTH, { message: label + '长度不能超过 128 位' }),
  );
}
export function assertResetPassword(value: unknown): asserts value is string {
  const length = typeof value === 'string' ? [...value].length : 0;
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH)
    throw new BadRequestException('新密码长度必须为 12 至 128 位');
}
