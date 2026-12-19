import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { HealthReport, LivenessReport } from '@doccrm/shared';
import type { Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { HealthService } from './health.service';

@Public()
@ApiTags('健康检查')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({
    summary: '服务存活检查',
    description: '仅检查 API 进程自身是否存活，不检查外部依赖。',
  })
  @ApiOkResponse({ description: '服务存活，响应被统一 { code, message, data, traceId } 包裹' })
  live(): LivenessReport {
    return this.healthService.liveness();
  }

  @Get('ready')
  @ApiOperation({
    summary: '服务就绪检查',
    description: '检查 MySQL 与 Redis 是否可用；任一依赖不可用时返回 HTTP 503。',
  })
  @ApiOkResponse({ description: 'API、MySQL、Redis 均可用' })
  @ApiServiceUnavailableResponse({ description: '外部依赖不可用，HTTP 503' })
  async ready(@Res({ passthrough: true }) response: Response): Promise<HealthReport> {
    const result = await this.healthService.readiness();

    if (!result.ready) {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return result.report;
  }

  @Get('dependencies')
  @ApiOperation({
    summary: '依赖诊断',
    description:
      '返回 MySQL、Redis、FalkorDB 与 Bull 队列状态。该接口仅用于开发与运维诊断，FalkorDB 不参与 readiness 判定。',
  })
  @ApiOkResponse({ description: '依赖诊断报告' })
  async dependencies(): Promise<HealthReport> {
    return this.healthService.dependencies();
  }
}
