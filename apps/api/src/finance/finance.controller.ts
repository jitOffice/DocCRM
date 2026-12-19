import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { ShareCrmDto } from '../crm/crm.dto';
import { FinanceService } from './finance.service';
import { calculateQuote } from './decimal';
import {
  CalculateQuoteDto,
  CreateQuoteDto,
  UpdateQuoteDto,
  CreateContractDto,
  UpdateContractDto,
  CreatePaymentPlanDto,
  UpdatePaymentPlanDto,
  CreateReceiptDto,
  FinanceListDto,
  FinanceStatusDto,
  FinancialReasonDto,
} from './finance.dto';

@ApiTags('quotes')
@ApiBearerAuth()
@Controller('quotes')
export class QuoteController {
  constructor(private readonly service: FinanceService) {}
  @Post('calculate') @RequirePermissions('crm:quote:create') calculate(
    @Body() dto: CalculateQuoteDto,
  ) {
    return calculateQuote(dto.items);
  }
  @Get() @RequirePermissions('crm:quote:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: FinanceListDto,
  ) {
    return this.service.list('quote', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:quote:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.get('quote', id, u.id);
  }
  @Post() @RequirePermissions('crm:quote:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateQuoteDto,
  ) {
    return this.service.saveQuote(dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:quote:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQuoteDto,
  ) {
    return this.service.saveQuote(dto as unknown as Record<string, unknown>, u.id, id);
  }
  @Post(':id/status') @RequirePermissions('crm:quote:update') status(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinanceStatusDto,
  ) {
    return this.service.status('quote', id, dto, u.id);
  }
  @Delete(':id') @RequirePermissions('crm:quote:delete') archive(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.archive('quote', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:quote:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
  ) {
    return this.service.history('quote', id, u.id, q);
  }
  @Get(':id/versions') @RequirePermissions('crm:quote:read') versions(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
  ) {
    return this.service.versions('quote', id, u.id, q);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:quote:share') revoke(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.service.revokeShare('quote', id, shareId, u.id);
  }
  @Get(':id/shares') @RequirePermissions('crm:quote:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.listShares('quote', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:quote:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.service.share('quote', id, dto.userId, dto.action, u.id, dto.expiresAt);
  }
}

@ApiTags('contracts')
@ApiBearerAuth()
@Controller('contracts')
export class ContractController {
  constructor(private readonly service: FinanceService) {}

  @Get() @RequirePermissions('crm:contract:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: FinanceListDto,
  ) {
    return this.service.list('contract', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:contract:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.get('contract', id, u.id);
  }
  @Post() @RequirePermissions('crm:contract:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateContractDto,
  ) {
    return this.service.saveContract(dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:contract:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContractDto,
  ) {
    return this.service.saveContract(dto as unknown as Record<string, unknown>, u.id, id);
  }
  @Post(':id/status') @RequirePermissions('crm:contract:update') status(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinanceStatusDto,
  ) {
    return this.service.status('contract', id, dto, u.id);
  }
  @Delete(':id') @RequirePermissions('crm:contract:delete') archive(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.archive('contract', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:contract:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
  ) {
    return this.service.history('contract', id, u.id, q);
  }
  @Get(':id/versions') @RequirePermissions('crm:contract:read') versions(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
  ) {
    return this.service.versions('contract', id, u.id, q);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:contract:share') revoke(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.service.revokeShare('contract', id, shareId, u.id);
  }
  @Get(':id/shares') @RequirePermissions('crm:contract:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.listShares('contract', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:contract:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.service.share('contract', id, dto.userId, dto.action, u.id, dto.expiresAt);
  }
}

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly service: FinanceService) {}
  @Get('plans') @RequirePermissions('crm:payment:read') plans(
    @CurrentUser() u: AuthUser,
    @Query() q: FinanceListDto,
  ) {
    return this.service.list('payment', u.id, q);
  }
  @Get('plans/:id/history') @RequirePermissions('crm:payment:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
  ) {
    return this.service.history('payment', id, u.id, q);
  }
  @Get('plans/:id') @RequirePermissions('crm:payment:read') plan(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.get('payment', id, u.id);
  }
  @Post('plans') @RequirePermissions('crm:payment:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreatePaymentPlanDto,
  ) {
    return this.service.savePlan(dto, u.id);
  }
  @Patch('plans/:id') @RequirePermissions('crm:payment:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePaymentPlanDto,
  ) {
    return this.service.savePlan(dto as unknown as Record<string, unknown>, u.id, id);
  }
  @Post('plans/:id/cancel') @RequirePermissions('crm:payment:update') cancel(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinancialReasonDto,
  ) {
    return this.service.cancelPlan(id, dto.reason, u.id);
  }
  @Get('receipts') @RequirePermissions('crm:payment:read') receipts(
    @CurrentUser() u: AuthUser,
    @Query() q: FinanceListDto,
  ) {
    return this.service.list('receipt', u.id, q);
  }
  @Post('receipts') @RequirePermissions('crm:payment:record') record(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateReceiptDto,
  ) {
    return this.service.record(dto, u.id);
  }
  @Post('receipts/:id/reverse') @RequirePermissions('crm:payment:reverse') reverse(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinancialReasonDto,
  ) {
    return this.service.reverse(id, dto.reason, u.id);
  }
}
