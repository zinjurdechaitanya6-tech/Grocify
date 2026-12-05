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
import { UpdateAlertPreferencesDto } from './alerts.dto';
import { AlertsService } from './alerts.service';

@UseGuards(AuthGuard)
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.alerts.list(householdId, req.user.id);
  }

  @Get('digest')
  getDigest(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.alerts.getDailyDigest(householdId, req.user.id);
  }

  @Get('preferences')
  getPreferences(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) {
      throw new BadRequestException('householdId query parameter is required');
    }
    return this.alerts.getPreferences(householdId, req.user.id);
  }

  @Patch('preferences')
  updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateAlertPreferencesDto,
  ) {
    return this.alerts.updatePreferences(req.user.id, dto);
  }

  @Patch(':id/dismiss')
  dismiss(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.alerts.dismiss(id, req.user.id);
  }

  @Post(':id/add-to-list')
  addToList(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.alerts.addToList(id, req.user.id);
  }
}
