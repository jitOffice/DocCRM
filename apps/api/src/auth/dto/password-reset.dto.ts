import { PasswordField } from '../../users/password-rules';
import { IsString, Matches } from 'class-validator';
import { SendEmailVerificationDto } from './send-email-verification.dto';

export class RequestPasswordResetDto extends SendEmailVerificationDto {}
export class VerifyPasswordResetDto extends RequestPasswordResetDto {
  @IsString() @Matches(/^\d{6}$/, { message: '请输入 6 位邮箱验证码' }) code!: string;
}
export class ConfirmPasswordResetDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: '重置凭证无效，请重新获取验证码' })
  resetToken!: string;
  @PasswordField()
  newPassword!: string;
}
