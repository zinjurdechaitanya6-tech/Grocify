import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HouseholdAccessService } from '../households/household-access.service';
import { formatLotUnit } from '../inventory/unit.util';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateAlertPreferencesDto } from './alerts.dto';

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly jobs: JobsService,
  ) {}

  async list(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    const alerts = await this.prisma.expiryAlert.findMany({
      where: { householdId, userId, status: 'ACTIVE' },
      include: {
        inventoryItem: { select: { id: true, name: true, category: true, emoji: true } },
        inventoryLot: { select: { id: true, quantity: true, unit: true, unitLabel: true } },
      },
      orderBy: { expiry: 'asc' },
    });

    return alerts.map((a) => ({
      id: a.id,
      householdId: a.householdId,
      inventoryItemId: a.inventoryItemId,
      inventoryLotId: a.inventoryLotId,
      severity: a.severity,
      status: a.status,
      message: a.message,
      expiry: a.expiry.toISOString(),
      item: a.inventoryItem,
      lot: {
        id: a.inventoryLot.id,
        quantity: Number(a.inventoryLot.quantity.toFixed(3)),
        unit: formatLotUnit(a.inventoryLot.unit, a.inventoryLot.unitLabel),
      },
    }));
  }

  async dismiss(alertId: string, userId: string) {
    const alert = await this.prisma.expiryAlert.findUnique({
      where: { id: alertId },
    });
    if (!alert) {
      throw new NotFoundException('Expiry alert not found');
    }
    await this.access.requireMembership(alert.householdId, userId);
    if (alert.userId !== userId) {
      throw new ForbiddenException("Cannot dismiss another member's alert");
    }

    return this.prisma.expiryAlert.update({
      where: { id: alertId },
      data: { status: 'DISMISSED' },
    });
  }

  async addToList(alertId: string, userId: string) {
    const alert = await this.prisma.expiryAlert.findUnique({
      where: { id: alertId },
      include: {
        inventoryItem: { select: { id: true, name: true } },
        inventoryLot: { select: { unit: true, unitLabel: true } },
      },
    });
    if (!alert) {
      throw new NotFoundException('Expiry alert not found');
    }
    await this.access.requireMembership(alert.householdId, userId);
    if (alert.userId !== userId) {
      throw new ForbiddenException("Cannot act on another member's alert");
    }

    const defaultList = await this.prisma.groceryList.findFirst({
      where: { householdId: alert.householdId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { entries: { where: { checked: false } } },
    });
    if (!defaultList) {
      throw new BadRequestException('No grocery list found for household');
    }

    const alreadyListed = defaultList.entries.some(
      (e) => e.name.trim().toLowerCase() === alert.inventoryItem.name.trim().toLowerCase(),
    );

    const entry = alreadyListed
      ? null
      : await this.prisma.groceryListEntry.create({
          data: {
            listId: defaultList.id,
            inventoryItemId: alert.inventoryItem.id,
            addedByUserId: userId,
            name: alert.inventoryItem.name,
            quantity: `1 ${formatLotUnit(alert.inventoryLot.unit, alert.inventoryLot.unitLabel)}`,
            source: 'expiry',
          },
        });

    await this.prisma.expiryAlert.update({
      where: { id: alertId },
      data: { status: 'RESOLVED' },
    });

    return { added: !alreadyListed, entry };
  }

  async getPreferences(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    const pref = await this.prisma.notificationPreference.findUnique({
      where: { householdId_userId: { householdId, userId } },
    });
    if (!pref) {
      return {
        householdId,
        userId,
        expiryAlerts: true,
        expiryLeadDays: 3,
        restockAlerts: true,
        isDefault: true,
      };
    }
    return {
      householdId: pref.householdId,
      userId: pref.userId,
      expiryAlerts: pref.expiryAlerts,
      expiryLeadDays: pref.expiryLeadDays,
      restockAlerts: pref.restockAlerts,
      isDefault: false,
    };
  }

  async updatePreferences(userId: string, dto: UpdateAlertPreferencesDto) {
    await this.access.requireMembership(dto.householdId, userId);
    const saved = await this.prisma.notificationPreference.upsert({
      where: {
        householdId_userId: { householdId: dto.householdId, userId },
      },
      create: {
        householdId: dto.householdId,
        userId,
        expiryAlerts: dto.expiryAlerts ?? true,
        expiryLeadDays: dto.expiryLeadDays ?? 3,
        restockAlerts: dto.restockAlerts ?? true,
      },
      update: {
        ...(dto.expiryAlerts !== undefined ? { expiryAlerts: dto.expiryAlerts } : {}),
        ...(dto.expiryLeadDays !== undefined ? { expiryLeadDays: dto.expiryLeadDays } : {}),
        ...(dto.restockAlerts !== undefined ? { restockAlerts: dto.restockAlerts } : {}),
      },
    });

    await this.jobs.evaluateExpiryAlerts(dto.householdId);

    return {
      householdId: saved.householdId,
      userId: saved.userId,
      expiryAlerts: saved.expiryAlerts,
      expiryLeadDays: saved.expiryLeadDays,
      restockAlerts: saved.restockAlerts,
      isDefault: false,
    };
  }

  async getDailyDigest(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      select: { timezone: true },
    });
    const tz = this.jobs.resolveTimeZone(household?.timezone);
    const digestDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    let digest = await this.prisma.dailyDigest.findUnique({
      where: {
        householdId_userId_digestDate: {
          householdId,
          userId,
          digestDate,
        },
      },
    });

    if (!digest) {
      await this.jobs.generateDailyDigest(householdId);
      digest = await this.prisma.dailyDigest.findUnique({
        where: {
          householdId_userId_digestDate: {
            householdId,
            userId,
            digestDate,
          },
        },
      });
    }

    if (!digest) {
      return {
        id: null,
        householdId,
        userId,
        digestDate,
        timezone: tz,
        expiryCount: 0,
        restockCount: 0,
        expiryItems: [],
        restockItems: [],
        summary: 'All stocked and fresh today',
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      id: digest.id,
      householdId: digest.householdId,
      userId: digest.userId,
      digestDate: digest.digestDate,
      timezone: digest.timezone,
      expiryCount: digest.expiryCount,
      restockCount: digest.restockCount,
      expiryItems: Array.isArray(digest.expiryItemsJson) ? digest.expiryItemsJson : [],
      restockItems: Array.isArray(digest.restockItemsJson) ? digest.restockItemsJson : [],
      summary: digest.summary,
      updatedAt: digest.updatedAt.toISOString(),
    };
  }
}
