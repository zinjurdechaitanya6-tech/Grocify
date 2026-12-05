import { BadRequestException, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { HouseholdAccessService } from '../households/household-access.service';
import { JobsService } from './jobs.service';

@UseGuards(AuthGuard)
@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly access: HouseholdAccessService,
  ) {}

  @Get('status')
  async status() {
    const [schedulers, digestSchedulers] = await Promise.all([
      this.jobs.getExpirySchedulers(),
      this.jobs.getDigestSchedulers(),
    ]);
    return {
      bullmqReady: this.jobs.isQueueReady(),
      expirySchedulers: schedulers.map((s) => s.key || s.id || s.name),
      digestSchedulers: digestSchedulers.map((s) => ({
        id: s.key || s.id || s.name,
        pattern: s.pattern ?? null,
        tz: s.tz ?? null,
      })),
    };
  }

  @Post('restock')
  async triggerRestock(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) throw new BadRequestException('householdId is required');
    await this.access.requireMembership(householdId, req.user.id);
    return this.jobs.enqueueRestock(householdId);
  }

  @Post('expiry')
  async triggerExpiry(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) throw new BadRequestException('householdId is required');
    await this.access.requireMembership(householdId, req.user.id);
    return this.jobs.enqueueExpiry(householdId);
  }

  @Post('digest')
  async triggerDigest(
    @Query('householdId') householdId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (!householdId) throw new BadRequestException('householdId is required');
    await this.access.requireMembership(householdId, req.user.id);
    return this.jobs.enqueueDigest(householdId);
  }
}
