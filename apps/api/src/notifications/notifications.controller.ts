import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { NotificationsService } from './notifications.service';
class ReadNoticesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  ids!: string[];
}
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: PaginationQueryDto) {
    return this.service.list(u.id, q.page, q.pageSize);
  }
  @Post('read') read(@CurrentUser() u: AuthUser, @Body() dto: ReadNoticesDto) {
    return this.service.markRead(u.id, dto.ids);
  }
  @Post('read-all') readAll(@CurrentUser() u: AuthUser) {
    return this.service.markAllRead(u.id);
  }
}
