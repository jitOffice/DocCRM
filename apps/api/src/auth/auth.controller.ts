import { RegistrationInvitationsService } from '../rbac/registration-invitations.service';
import { IsString, Matches } from 'class-validator';
class ValidateInvitationDto { @IsString() @Matches(/^inv_[A-Za-z0-9_-]{32}$/) invitationCode!: string; }
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type {
  AuthTokenData,
  AuthUser,
  CurrentUserProfile,
  LogoutResponseData,
  RegisterResponseData,
  RegistrationPrecheckResponse,
  SendEmailVerificationResponse,
} from '@doccrm/shared';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { PermissionService } from '../rbac/permission.service';
import { AuditService } from '../logging/audit.service';
import { AuthCookieService } from './auth-cookie.service';
import { AuthService, type RequestMeta } from './auth.service';
import {
  AuthTokenResponseDto,
  CurrentUserProfileDto,
  LogoutResponseDto,
} from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto, RegistrationPrecheckDto } from './dto/register.dto';
import { SendEmailVerificationDto } from './dto/send-email-verification.dto';
import { TrustedOriginGuard } from './trusted-origin.guard';

@ApiTags('认证')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookieService: AuthCookieService,
    private readonly permissionService: PermissionService,
    private readonly auditService: AuditService,
    private readonly invitations: RegistrationInvitationsService,
  ) {}

  @Public()
  @Post('email-verification/send')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '发送注册邮箱验证码' })
  @ApiBadRequestResponse({ description: '邮箱格式不正确' })
  @ApiTooManyRequestsResponse({ description: '验证码发送过于频繁' })
  async sendEmailVerificationCode(
    @Body() dto: SendEmailVerificationDto,
    @Req() request: Request,
  ): Promise<SendEmailVerificationResponse> {
    return this.authService.sendEmailVerificationCode(dto.email, this.requestMeta(request).ip);
  }

  @Public()
  @Post('invitations/validate')
  @HttpCode(HttpStatus.OK)
  validateInvitation(@Body() dto: ValidateInvitationDto) { return this.invitations.validate(dto.invitationCode); }

  @Public()
  @Post('registration/precheck')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '验证邮箱后检查注册申请状态',
    description:
      '先验证邮箱验证码与邀请码，再返回该邮箱当前注册状态。验证码在此接口中不消费，提交注册时仍一次性使用；未验证邮箱所有权不会返回账号状态。',
  })
  @ApiBadRequestResponse({ description: '邀请码或邮箱验证码不正确（code=40000）' })
  @ApiTooManyRequestsResponse({ description: '状态检查过于频繁（code=42900）' })
  async precheckRegistration(
    @Body() dto: RegistrationPrecheckDto,
    @Req() request: Request,
  ): Promise<RegistrationPrecheckResponse> {
    return this.authService.precheckRegistration(dto, this.requestMeta(request).ip);
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '企业用户邀请码注册',
    description:
      '验证企业邮箱验证码、邀请码与浏览器指纹；新邮箱创建待审核账号，已拒绝邮箱复用原账号重新提交审核，待审核或已通过邮箱拒绝重复申请。',
  })
  @ApiBadRequestResponse({ description: '邀请码或注册信息不正确（code=40000）' })
  @ApiTooManyRequestsResponse({ description: '注册尝试过于频繁（code=42900）' })
  async register(@Body() dto: RegisterDto, @Req() request: Request): Promise<RegisterResponseData> {
    try {
      return await this.authService.register(dto, this.requestMeta(request));
    } catch (error) {
      void this.auditService.record({
        action: 'auth.register.failed',
        result: 'FAILURE',
        resourceType: 'user',
        resourceId: dto.email,
        ip: request.ip || request.socket.remoteAddress || 'unknown',
        userAgent: request.get('user-agent') ?? null,
        summary: '企业账号注册申请未成功',
        metadata: {
          email: dto.email,
          reason: error instanceof Error ? error.message : '注册失败',
        },
      });
      throw error;
    }
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '用户登录',
    description:
      '校验邮箱与 Argon2id 密码，返回 JWT Access Token，并通过 HttpOnly Cookie 下发 Refresh Token。',
  })
  @ApiOkResponse({ type: AuthTokenResponseDto, description: '登录成功，业务数据位于 data 字段' })
  @ApiBadRequestResponse({ description: '请求参数校验失败（code=40000）' })
  @ApiUnauthorizedResponse({ description: '邮箱或密码错误（code=40100）' })
  @ApiTooManyRequestsResponse({ description: '登录失败次数过多（code=42900）' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthTokenData> {
    this.setNoStore(response);
    const session = await this.authService.login(dto, this.requestMeta(request));
    this.authCookieService.set(response, session.refreshToken);

    return session.data;
  }

  @Public()
  @UseGuards(TrustedOriginGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '刷新访问令牌',
    description:
      '从 HttpOnly Cookie 读取 Refresh Token，执行一次性轮换；旧 Token 会被撤销，重复使用会撤销整个令牌族。',
  })
  @ApiOkResponse({ type: AuthTokenResponseDto, description: '刷新成功' })
  @ApiForbiddenResponse({ description: '请求来源不在 CORS 白名单（code=40300）' })
  @ApiUnauthorizedResponse({ description: '刷新凭证缺失、过期或已撤销（code=40100）' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthTokenData> {
    this.setNoStore(response);
    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const rawRefreshToken = cookies[this.authCookieService.name];
    const session = await this.authService.refresh(rawRefreshToken, this.requestMeta(request));

    this.authCookieService.set(response, session.refreshToken);

    return session.data;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({
    summary: '退出登录',
    description:
      '撤销当前用户全部 Refresh Token，并将当前 Access Token 加入 Redis 拒绝列表直至自然过期，同时清除 Refresh Cookie。',
  })
  @ApiOkResponse({ type: LogoutResponseDto, description: '退出成功' })
  @ApiUnauthorizedResponse({ description: '未登录或登录状态已失效（code=40100）' })
  async logout(
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogoutResponseData> {
    this.setNoStore(response);
    const result = await this.authService.logout(
      user,
      request.accessTokenId,
      request.accessTokenExpiresAt,
      this.requestMeta(request),
    );

    this.authCookieService.clear(response);

    return result;
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: '查询当前登录用户' })
  @ApiOkResponse({ type: CurrentUserProfileDto, description: '当前用户完整授权信息' })
  @ApiUnauthorizedResponse({ description: '未登录或登录状态已失效（code=40100）' })
  async currentUser(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CurrentUserProfile> {
    this.setNoStore(response);
    const profile = await this.permissionService.getProfile(user.id);

    if (!profile) {
      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }

    return profile;
  }

  private setNoStore(response: Response): void {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
  }

  private requestMeta(request: Request): RequestMeta {
    const userAgent = request.get('user-agent');

    return {
      ip: request.ip || request.socket.remoteAddress || 'unknown',
      userAgent: userAgent ? userAgent.slice(0, 512) : null,
    };
  }
}
