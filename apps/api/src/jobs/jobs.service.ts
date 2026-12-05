import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, ReceiptImportStatus, Unit } from '@prisma/client';
import { Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { parseReceiptLine } from '../import/receipt-line.util';
import { computeItemForecast, FORECAST_LOOKBACK_DAYS } from '../inventory/forecast.util';
import { formatLotUnit, lotUnitKey } from '../inventory/unit.util';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private connection: IORedis | null = null;
  private restockQueue: Queue | null = null;
  private expiryQueue: Queue | null = null;
  private receiptQueue: Queue | null = null;
  private digestQueue: Queue | null = null;
  private workers: Worker[] = [];

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6381';
    this.connection = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });

    try {
      await this.connection.connect();
      const opts = { connection: this.connection };
      this.restockQueue = new Queue('grocify-restock', opts);
      this.expiryQueue = new Queue('grocify-expiry', opts);
      this.receiptQueue = new Queue('grocify-receipt', opts);
      this.digestQueue = new Queue('grocify-digest', opts);

      this.workers = [
        new Worker(
          'grocify-restock',
          async (job: Job<{ householdId: string }>) =>
            this.evaluateRestockSuggestions(job.data.householdId),
          opts,
        ),
        new Worker(
          'grocify-expiry',
          async (job: Job<{ householdId?: string }>) => {
            if (job.data?.householdId) {
              return this.evaluateExpiryAlerts(job.data.householdId);
            }
            return this.evaluateAllHouseholdsExpiry();
          },
          opts,
        ),
        new Worker(
          'grocify-receipt',
          async (job: Job<{ receiptImportId: string }>) =>
            this.processReceiptImport(job.data.receiptImportId),
          opts,
        ),
        new Worker(
          'grocify-digest',
          async (job: Job<{ householdId: string }>) =>
            this.generateDailyDigest(job.data.householdId),
          opts,
        ),
      ];

      await this.expiryQueue.upsertJobScheduler(
        'scheduled-expiry-scan',
        { every: 3_600_000 },
        { name: 'evaluate-all-expiry', data: {} },
      );

      await this.syncAllDigestSchedulers();
    } catch {
      // Redis is optional at boot; direct execution fallback remains available
      this.connection = null;
    }
  }

  async onModuleDestroy() {
    await Promise.all(this.workers.map((w) => w.close().catch(() => {})));
    await Promise.all(
      [this.restockQueue, this.expiryQueue, this.receiptQueue, this.digestQueue].map((q) =>
        q?.close().catch(() => {}),
      ),
    );
    await this.connection?.quit().catch(() => {});
  }

  isQueueReady(): boolean {
    return Boolean(
      this.connection &&
        this.restockQueue &&
        this.expiryQueue &&
        this.receiptQueue &&
        this.digestQueue,
    );
  }

  async enqueueRestock(householdId: string) {
    if (!this.restockQueue) {
      return { queued: false, result: await this.evaluateRestockSuggestions(householdId) };
    }
    const job = await this.restockQueue.add(
      'evaluate-restock',
      { householdId },
      { jobId: `restock-${householdId}-${Date.now()}`, removeOnComplete: 20 },
    );
    return { queued: true, jobId: job.id };
  }

  async enqueueExpiry(householdId: string) {
    if (!this.expiryQueue) {
      return { queued: false, result: await this.evaluateExpiryAlerts(householdId) };
    }
    const job = await this.expiryQueue.add(
      'evaluate-expiry',
      { householdId },
      { jobId: `expiry-${householdId}-${Date.now()}`, removeOnComplete: 20 },
    );
    return { queued: true, jobId: job.id };
  }

  async enqueueReceiptImport(receiptImportId: string) {
    if (!this.receiptQueue) {
      return { queued: false, result: await this.processReceiptImport(receiptImportId) };
    }
    const job = await this.receiptQueue.add(
      'parse-receipt',
      { receiptImportId },
      { jobId: `receipt-${receiptImportId}`, removeOnComplete: 50 },
    );
    return { queued: true, jobId: job.id };
  }

  async enqueueDigest(householdId: string) {
    if (!this.digestQueue) {
      return { queued: false, result: await this.generateDailyDigest(householdId) };
    }
    const job = await this.digestQueue.add(
      'generate-daily-digest',
      { householdId },
      { jobId: `digest-${householdId}-${Date.now()}`, removeOnComplete: 20 },
    );
    return { queued: true, jobId: job.id };
  }

  async evaluateRestockSuggestions(householdId: string) {
    const lookbackCutoff = new Date(
      Date.now() - FORECAST_LOOKBACK_DAYS * 86_400_000,
    );
    const [items, defaultList] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: { householdId },
        include: {
          lots: true,
          usageEvents: {
            where: { occurredAt: { gte: lookbackCutoff } },
            select: { quantity: true, unit: true, unitLabel: true, occurredAt: true },
          },
        },
      }),
      this.prisma.groceryList.findFirst({
        where: { householdId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        include: { entries: { where: { checked: false } } },
      }),
    ]);

    if (!defaultList) return { addedCount: 0, items: [] };

    const activeNames = new Set(
      defaultList.entries.map((e) => e.name.trim().toLowerCase()),
    );
    const created: string[] = [];

    for (const item of items) {
      const activeLot = item.lots.find((l) => l.quantity.gt(0)) ?? item.lots[0];
      const primaryKey = activeLot ? lotUnitKey(activeLot.unit, activeLot.unitLabel) : null;
      const total = primaryKey
        ? item.lots
            .filter((l) => lotUnitKey(l.unit, l.unitLabel) === primaryKey)
            .reduce((acc, l) => acc.plus(l.quantity), new Prisma.Decimal(0))
        : new Prisma.Decimal(0);

      const forecast = computeItemForecast({
        primaryQuantity: total,
        threshold: item.threshold,
        primaryUnit: activeLot?.unit ?? Unit.PIECE,
        primaryUnitLabel: activeLot?.unitLabel ?? null,
        usageEvents: item.usageEvents,
      });

      if (forecast.shouldRestock && !activeNames.has(item.name.trim().toLowerCase())) {
        const unitLabel = activeLot
          ? formatLotUnit(activeLot.unit, activeLot.unitLabel)
          : 'item';
        await this.prisma.groceryListEntry.create({
          data: {
            listId: defaultList.id,
            inventoryItemId: item.id,
            name: item.name,
            quantity: `1 ${unitLabel}`,
            source: forecast.basis === 'forecast' ? 'forecast' : 'restock',
          },
        });
        activeNames.add(item.name.trim().toLowerCase());
        created.push(item.name);
      }
    }

    return { addedCount: created.length, items: created };
  }

  async getExpirySchedulers() {
    if (!this.expiryQueue) return [];
    return this.expiryQueue.getJobSchedulers();
  }

  async getDigestSchedulers() {
    if (!this.digestQueue) return [];
    return this.digestQueue.getJobSchedulers();
  }

  resolveTimeZone(timeZone?: string | null): string {
    const candidate = timeZone?.trim() || 'UTC';
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
      return candidate;
    } catch {
      return 'UTC';
    }
  }

  async syncDigestScheduler(householdId: string, timeZone?: string | null) {
    if (!this.digestQueue) return null;
    const tz = this.resolveTimeZone(timeZone);
    return this.digestQueue.upsertJobScheduler(
      `daily-digest-${householdId}`,
      { pattern: '0 7 * * *', tz },
      { name: 'generate-daily-digest', data: { householdId } },
    );
  }

  async removeDigestScheduler(householdId: string) {
    if (!this.digestQueue) return false;
    return this.digestQueue.removeJobScheduler(`daily-digest-${householdId}`);
  }

  async syncAllDigestSchedulers() {
    if (!this.digestQueue) return [];
    const households = await this.prisma.household.findMany({
      select: { id: true, timezone: true },
    });
    const schedulers = [];
    for (const h of households) {
      schedulers.push(await this.syncDigestScheduler(h.id, h.timezone));
    }
    return schedulers;
  }

  async getRestockCandidates(householdId: string) {
    const lookbackCutoff = new Date(
      Date.now() - FORECAST_LOOKBACK_DAYS * 86_400_000,
    );
    const items = await this.prisma.inventoryItem.findMany({
      where: { householdId },
      include: {
        lots: true,
        usageEvents: {
          where: { occurredAt: { gte: lookbackCutoff } },
          select: { quantity: true, unit: true, unitLabel: true, occurredAt: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    const candidates: Array<{
      inventoryItemId: string;
      name: string;
      quantity: number;
      unit: string;
      threshold: number;
      basis: string;
      daysUntilDepletion: number | null;
      dailyUsageRate: number;
      reason: string;
    }> = [];

    for (const item of items) {
      const activeLot = item.lots.find((l) => l.quantity.gt(0)) ?? item.lots[0];
      const primaryKey = activeLot ? lotUnitKey(activeLot.unit, activeLot.unitLabel) : null;
      const total = primaryKey
        ? item.lots
            .filter((l) => lotUnitKey(l.unit, l.unitLabel) === primaryKey)
            .reduce((acc, l) => acc.plus(l.quantity), new Prisma.Decimal(0))
        : new Prisma.Decimal(0);

      const forecast = computeItemForecast({
        primaryQuantity: total,
        threshold: item.threshold,
        primaryUnit: activeLot?.unit ?? Unit.PIECE,
        primaryUnitLabel: activeLot?.unitLabel ?? null,
        usageEvents: item.usageEvents,
      });

      if (forecast.shouldRestock) {
        candidates.push({
          inventoryItemId: item.id,
          name: item.name,
          quantity: Number(total.toFixed(3)),
          unit: activeLot ? formatLotUnit(activeLot.unit, activeLot.unitLabel) : 'item',
          threshold: Number(item.threshold.toFixed(3)),
          basis: forecast.basis,
          daysUntilDepletion: forecast.daysUntilDepletion,
          dailyUsageRate: forecast.dailyUsageRate,
          reason: forecast.reason,
        });
      }
    }

    return candidates;
  }

  async generateDailyDigest(householdId: string) {
    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      select: {
        id: true,
        name: true,
        timezone: true,
        memberships: { select: { userId: true } },
        notificationPreferences: true,
      },
    });
    if (!household) {
      return { skipped: true, reason: 'household_not_found', digests: [] };
    }

    const tz = this.resolveTimeZone(household.timezone);
    const now = new Date();
    const digestDate = this.formatAlertDate(now, tz);

    // Reuse expiry alert evaluation so alerts remain synchronized without duplicates.
    await this.evaluateExpiryAlerts(householdId);

    const [activeAlerts, restockCandidates] = await Promise.all([
      this.prisma.expiryAlert.findMany({
        where: { householdId, status: 'ACTIVE' },
        include: { inventoryItem: { select: { id: true, name: true } } },
        orderBy: { expiry: 'asc' },
      }),
      this.getRestockCandidates(householdId),
    ]);

    const prefByUser = new Map(
      household.notificationPreferences.map((p) => [p.userId, p]),
    );

    const digests = [];
    for (const member of household.memberships) {
      const pref = prefByUser.get(member.userId);
      const expiryEnabled = pref ? pref.expiryAlerts : true;
      const expiryLeadDays = pref ? pref.expiryLeadDays : 3;
      const restockEnabled = pref ? pref.restockAlerts : true;
      const cutoffMs = now.getTime() + expiryLeadDays * 86_400_000;

      const expiryItems = expiryEnabled
        ? activeAlerts
            .filter((a) => a.userId === member.userId && a.expiry.getTime() <= cutoffMs)
            .map((a) => ({
              alertId: a.id,
              inventoryItemId: a.inventoryItemId,
              itemName: a.inventoryItem.name,
              severity: a.severity,
              message: a.message,
              expiry: a.expiry.toISOString(),
            }))
        : [];

      const restockItems = restockEnabled ? restockCandidates : [];
      const summary =
        expiryItems.length === 0 && restockItems.length === 0
          ? 'All stocked and fresh today'
          : `${expiryItems.length} expiring item(s), ${restockItems.length} restock suggestion(s)`;

      const digest = await this.prisma.dailyDigest.upsert({
        where: {
          householdId_userId_digestDate: {
            householdId,
            userId: member.userId,
            digestDate,
          },
        },
        create: {
          householdId,
          userId: member.userId,
          digestDate,
          timezone: tz,
          expiryCount: expiryItems.length,
          restockCount: restockItems.length,
          expiryItemsJson: expiryItems as Prisma.InputJsonValue,
          restockItemsJson: restockItems as Prisma.InputJsonValue,
          summary,
        },
        update: {
          timezone: tz,
          expiryCount: expiryItems.length,
          restockCount: restockItems.length,
          expiryItemsJson: expiryItems as Prisma.InputJsonValue,
          restockItemsJson: restockItems as Prisma.InputJsonValue,
          summary,
        },
      });
      digests.push(digest);
    }

    return {
      householdId,
      digestDate,
      timezone: tz,
      memberCount: digests.length,
      digests,
    };
  }

  private formatAlertDate(date: Date, timeZone: string): string {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  async evaluateAllHouseholdsExpiry() {
    const households = await this.prisma.household.findMany({
      select: { id: true },
    });
    const results = [];
    for (const h of households) {
      results.push(await this.evaluateExpiryAlerts(h.id));
    }
    return { householdsChecked: households.length, results };
  }

  async evaluateExpiryAlerts(householdId: string) {
    const household = await this.prisma.household.findUnique({
      where: { id: householdId },
      select: {
        id: true,
        timezone: true,
        memberships: { select: { userId: true } },
        notificationPreferences: true,
      },
    });
    if (!household) {
      return { skipped: true, reason: 'household_not_found', expiringCount: 0, alerts: [] };
    }

    const prefByUser = new Map(
      household.notificationPreferences.map((p) => [p.userId, p]),
    );
    const now = new Date();
    const alertDate = this.formatAlertDate(now, household.timezone);

    // Preload active lots with any expiry date for this household once
    const candidateLots = await this.prisma.inventoryLot.findMany({
      where: {
        inventoryItem: { householdId },
        quantity: { gt: 0 },
        expiry: { not: null },
      },
      include: { inventoryItem: { select: { id: true, name: true } } },
      orderBy: { expiry: 'asc' },
    });

    const allAlerts = [];
    for (const member of household.memberships) {
      const pref = prefByUser.get(member.userId);
      const enabled = pref ? pref.expiryAlerts : true;
      const leadDays = pref ? pref.expiryLeadDays : 3;

      if (!enabled) {
        await this.prisma.expiryAlert.updateMany({
          where: { householdId, userId: member.userId, status: 'ACTIVE' },
          data: { status: 'RESOLVED' },
        });
        continue;
      }

      const cutoff = new Date(now.getTime() + leadDays * 86_400_000);
      const expiringForUser = candidateLots.filter(
        (l) => l.expiry && l.expiry.getTime() <= cutoff.getTime(),
      );
      const activeLotIds = expiringForUser.map((l) => l.id);

      await this.prisma.expiryAlert.updateMany({
        where: {
          householdId,
          userId: member.userId,
          status: 'ACTIVE',
          ...(activeLotIds.length > 0 ? { inventoryLotId: { notIn: activeLotIds } } : {}),
        },
        data: { status: 'RESOLVED' },
      });

      for (const lot of expiringForUser) {
        if (!lot.expiry) continue;
        const isExpired = lot.expiry.getTime() <= now.getTime();
        const severity = isExpired ? 'EXPIRED' : 'SOON';
        const days = Math.max(
          0,
          Math.ceil((lot.expiry.getTime() - now.getTime()) / 86_400_000),
        );
        const message = isExpired
          ? `${lot.inventoryItem.name} expired on ${lot.expiry.toISOString().slice(0, 10)}`
          : days === 0
            ? `${lot.inventoryItem.name} expires today`
            : `${lot.inventoryItem.name} expires in ${days}d`;

        const alert = await this.prisma.expiryAlert.upsert({
          where: {
            userId_inventoryLotId_alertDate: {
              userId: member.userId,
              inventoryLotId: lot.id,
              alertDate,
            },
          },
          create: {
            householdId,
            userId: member.userId,
            inventoryItemId: lot.inventoryItem.id,
            inventoryLotId: lot.id,
            severity,
            alertDate,
            status: 'ACTIVE',
            message,
            expiry: lot.expiry,
          },
          update: {
            severity,
            message,
            expiry: lot.expiry,
          },
        });
        allAlerts.push(alert);
      }
    }

    return {
      alertDate,
      expiringCount: allAlerts.length,
      alerts: allAlerts,
    };
  }

  async processReceiptImport(receiptImportId: string) {
    const imp = await this.prisma.receiptImport.findUnique({
      where: { id: receiptImportId },
      include: { lines: true },
    });
    if (!imp || imp.status !== ReceiptImportStatus.PENDING) {
      return { skipped: true };
    }

    const rawLines = (imp.rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    await this.prisma.$transaction(async (tx) => {
      if (imp.lines.length === 0 && rawLines.length > 0) {
        await tx.receiptLine.createMany({
          data: rawLines.map((raw) => {
            const parsed = parseReceiptLine(raw);
            return {
              receiptImportId: imp.id,
              rawLabel: parsed.rawLabel,
              parsedName: parsed.parsedName,
              quantity: new Prisma.Decimal(parsed.quantity),
              unit: parsed.unit,
              unitLabel: parsed.unitLabel,
              priceCents: parsed.priceCents,
              currency: parsed.currency,
            };
          }),
        });
      }

      await tx.receiptImport.update({
        where: { id: imp.id },
        data: { status: ReceiptImportStatus.PARSED },
      });
    });

    return { parsedLines: rawLines.length };
  }
}
