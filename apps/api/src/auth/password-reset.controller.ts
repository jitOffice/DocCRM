import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PasswordResetService } from './password-reset.service';
import {
  ConfirmPasswordResetDto,
  RequestPasswordResetDto,
  VerifyPasswordResetDto,
} from './dto/password-reset.dto';

@ApiTags('认证')
@Public()
@Controller('auth/password-reset')
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}
  @Post('request')
  @HttpCode(200)
  @ApiOperation({ summary: '申请密码找回邮箱验证码' })
  request(
    @Body() dto: RequestPasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.noStore(response);
    return this.resets.request(dto.email, request.ip || request.socket.remoteAddress || 'unknown');
  }
  @Post('verify')
  @HttpCode(200)
  @ApiOperation({ summary: '验证找回验证码并签发一次性重置凭证' })
  verify(@Body() dto: VerifyPasswordResetDto, @Res({ passthrough: true }) response: Response) {
    this.noStore(response);
    return this.resets.verify(dto.email, dto.code);
  }
  @Post('confirm')
  @HttpCode(200)
  @ApiOperation({ summary: '凭一次性凭证重置密码并撤销旧会话' })
  confirm(
    @Body() dto: ConfirmPasswordResetDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.noStore(response);
    return this.resets.confirm(dto.resetToken, dto.newPassword, {
      ip: request.ip || request.socket.remoteAddress || 'unknown',
      userAgent: request.get('user-agent')?.slice(0, 512) ?? null,
    });
  }
  private noStore(response: Response): void {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
  }
}
