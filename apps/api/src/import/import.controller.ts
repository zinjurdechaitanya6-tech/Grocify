import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import {
  ApplyReceiptImportDto,
  CreateReceiptImageDto,
  CreateReceiptImportDto,
  ReviewReceiptLineDto,
} from './import.dto';
import { ImportService } from './import.service';

@UseGuards(AuthGuard, RateLimitGuard)
@Controller('import')
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  @RateLimit('import')
  @Get('barcode')
  lookupBarcode(
    @Query('householdId') householdId: string,
    @Query('code') code: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    if (!code) {
      throw new BadRequestException('code query parameter is required');
    }
    return this.imports.lookupBarcode(householdId, req.user.id, code);
  }

  @Get()
  list(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.imports.list(householdId, req.user.id);
  }

  @RateLimit('import')
  @Post('receipt')
  createReceipt(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReceiptImportDto,
  ) {
    return this.imports.createReceipt(req.user.id, dto);
  }

  @RateLimit('import')
  @Post('receipt-image')
  createReceiptImage(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateReceiptImageDto,
  ) {
    return this.imports.createReceiptImage(req.user.id, dto);
  }

  @RateLimit('import')
  @Patch(':id/lines/:lineId')
  reviewLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ReviewReceiptLineDto,
  ) {
    return this.imports.reviewLine(id, lineId, req.user.id, dto);
  }

  @RateLimit('import')
  @Post(':id/apply')
  apply(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ApplyReceiptImportDto,
  ) {
    return this.imports.apply(id, req.user.id, dto);
  }
}
