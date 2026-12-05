import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CreatePriceObservationDto } from './prices.dto';
import { PricesService } from './prices.service';

@UseGuards(AuthGuard)
@Controller('prices')
export class PricesController {
  constructor(private readonly prices: PricesService) {}

  @Get()
  list(
    @Query('householdId') householdId: string,
    @Query('itemName') itemName: string | undefined,
    @Query('storeId') storeId: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.prices.list(householdId, req.user.id, itemName, storeId);
  }

  @Get('item/:inventoryItemId')
  latestForItem(
    @Param('inventoryItemId') inventoryItemId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.prices.latestForItem(inventoryItemId, req.user.id);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreatePriceObservationDto) {
    return this.prices.create(req.user.id, dto);
  }
}
