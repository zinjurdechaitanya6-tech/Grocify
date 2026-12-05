import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import {
  ConsumeInventoryLotDto,
  CreateInventoryItemDto,
  CreateInventoryLotDto,
  UpdateInventoryItemDto,
} from './inventory.dto';
import { InventoryService } from './inventory.service';

@UseGuards(AuthGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  list(
    @Query('householdId') householdId: string,
    @Query('category') category: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.inventory.list(householdId, req.user.id, category);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateInventoryItemDto) {
    return this.inventory.create(req.user.id, dto);
  }

  @Post('lots/:lotId/consume')
  consumeLot(
    @Param('lotId') lotId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ConsumeInventoryLotDto,
  ) {
    return this.inventory.consumeLot(lotId, req.user.id, dto);
  }

  @Post(':itemId/lots')
  addLot(
    @Param('itemId') itemId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateInventoryLotDto,
  ) {
    return this.inventory.addLot(itemId, req.user.id, dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateInventoryItemDto,
  ) {
    return this.inventory.update(id, req.user.id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.inventory.remove(id, req.user.id);
  }
}
