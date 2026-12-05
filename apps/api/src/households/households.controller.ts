import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AddMemberDto, CreateHouseholdDto, UpdateMemberRoleDto } from './households.dto';
import { HouseholdsService } from './households.service';

@UseGuards(AuthGuard)
@Controller('households')
export class HouseholdsController {
  constructor(private readonly households: HouseholdsService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.households.listForUser(req.user.id);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateHouseholdDto) {
    return this.households.create(req.user.id, dto);
  }

  @Get(':householdId')
  get(@Param('householdId') householdId: string, @Req() req: AuthenticatedRequest) {
    return this.households.getById(householdId, req.user.id);
  }

  @Post(':householdId/members')
  addMember(
    @Param('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: AddMemberDto,
  ) {
    return this.households.addMember(householdId, req.user.id, dto);
  }

  @Post(':householdId/invite')
  inviteMember(
    @Param('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: AddMemberDto,
  ) {
    return this.households.addMember(householdId, req.user.id, dto);
  }

  @Patch(':householdId/members/:userId')
  updateMemberRole(
    @Param('householdId') householdId: string,
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.households.updateMemberRole(householdId, userId, req.user.id, dto);
  }

  @Delete(':householdId/members/:userId')
  removeMember(
    @Param('householdId') householdId: string,
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.households.removeMember(householdId, userId, req.user.id);
  }
}
