import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { HouseholdRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class HouseholdAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireMembership(householdId: string, userId: string) {
    const membership = await this.prisma.householdMembership.findUnique({
      where: { householdId_userId: { householdId, userId } },
    });
    if (!membership) {
      throw new ForbiddenException('You do not have access to this household');
    }
    return membership;
  }

  async requireAdmin(householdId: string, userId: string) {
    const membership = await this.requireMembership(householdId, userId);
    if (membership.role !== HouseholdRole.ADMIN) {
      throw new ForbiddenException('Household admin role is required');
    }
    return membership;
  }

  async requireMemberUser(householdId: string, targetUserId: string, fieldName = 'userId') {
    const membership = await this.prisma.householdMembership.findUnique({
      where: { householdId_userId: { householdId, userId: targetUserId } },
    });
    if (!membership) {
      throw new BadRequestException(`${fieldName} does not belong to this household`);
    }
    return membership;
  }
}
