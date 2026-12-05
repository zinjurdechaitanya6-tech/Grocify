import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { HouseholdRole } from '@prisma/client';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { HouseholdAccessService } from './household-access.service';
import { AddMemberDto, CreateHouseholdDto, UpdateMemberRoleDto } from './households.dto';

@Injectable()
export class HouseholdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  async listForUser(userId: string) {
    return this.prisma.householdMembership.findMany({
      where: { userId },
      select: {
        id: true,
        role: true,
        household: {
          select: {
            id: true,
            name: true,
            timezone: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(userId: string, dto: CreateHouseholdDto) {
    const household = await this.prisma.$transaction(async (tx) => {
      return tx.household.create({
        data: {
          name: dto.name.trim(),
          timezone: dto.timezone?.trim() || 'UTC',
          memberships: {
            create: {
              userId,
              role: HouseholdRole.ADMIN,
            },
          },
          groceryLists: {
            create: {
              name: 'Household List',
              isDefault: true,
            },
          },
        },
        include: {
          memberships: {
            include: { user: { select: { id: true, email: true, name: true } } },
          },
          groceryLists: true,
        },
      });
    });

    await this.jobs?.syncDigestScheduler(household.id, household.timezone).catch(() => {});
    return household;
  }

  async getById(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      include: {
        memberships: {
          include: { user: { select: { id: true, email: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
        stores: {
          include: { aisles: { orderBy: { sortOrder: 'asc' } } },
        },
      },
    });
    if (!household) {
      throw new NotFoundException('Household not found');
    }
    return household;
  }

  async addMember(householdId: string, actorUserId: string, dto: AddMemberDto) {
    await this.access.requireAdmin(householdId, actorUserId);

    const email = dto.email.trim().toLowerCase();
    const targetUser = await this.prisma.user.findUnique({ where: { email } });
    if (!targetUser) {
      throw new NotFoundException('User with that email does not exist');
    }

    const existing = await this.prisma.householdMembership.findUnique({
      where: { householdId_userId: { householdId, userId: targetUser.id } },
    });
    if (existing) {
      throw new ConflictException('User is already a member of this household');
    }

    return this.prisma.householdMembership.create({
      data: {
        householdId,
        userId: targetUser.id,
        role: dto.role ?? HouseholdRole.MEMBER,
      },
      include: { user: { select: { id: true, email: true, name: true } } },
    });
  }

  async updateMemberRole(
    householdId: string,
    targetUserId: string,
    actorUserId: string,
    dto: UpdateMemberRoleDto,
  ) {
    await this.access.requireAdmin(householdId, actorUserId);
    const targetMembership = await this.access.requireMemberUser(
      householdId,
      targetUserId,
      'member',
    );
    if (targetMembership.role === HouseholdRole.ADMIN && dto.role !== HouseholdRole.ADMIN) {
      await this.ensureAnotherAdminRemains(householdId, targetUserId);
    }

    return this.prisma.householdMembership.update({
      where: { householdId_userId: { householdId, userId: targetUserId } },
      data: { role: dto.role },
      include: { user: { select: { id: true, email: true, name: true } } },
    });
  }

  async removeMember(householdId: string, targetUserId: string, actorUserId: string) {
    await this.access.requireAdmin(householdId, actorUserId);
    const targetMembership = await this.access.requireMemberUser(
      householdId,
      targetUserId,
      'member',
    );
    if (targetMembership.role === HouseholdRole.ADMIN) {
      await this.ensureAnotherAdminRemains(householdId, targetUserId);
    }

    await this.prisma.householdMembership.delete({
      where: { householdId_userId: { householdId, userId: targetUserId } },
    });
    return { ok: true };
  }

  private async ensureAnotherAdminRemains(householdId: string, targetUserId: string) {
    const otherAdminCount = await this.prisma.householdMembership.count({
      where: {
        householdId,
        role: HouseholdRole.ADMIN,
        userId: { not: targetUserId },
      },
    });
    if (otherAdminCount === 0) {
      throw new ConflictException('A household must keep at least one admin');
    }
  }
}
