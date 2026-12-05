import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Unit } from '@prisma/client';
import { HouseholdAccessService } from '../households/household-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { computeItemForecast, FORECAST_LOOKBACK_DAYS } from './forecast.util';
import {
  ConsumeInventoryLotDto,
  CreateInventoryItemDto,
  CreateInventoryLotDto,
  UpdateInventoryItemDto,
} from './inventory.dto';
import { formatLotUnit, lotUnitKey, parseUnitWithLabel } from './unit.util';

type ItemWithRelations = Prisma.InventoryItemGetPayload<{
  include: {
    store: { select: { id: true; name: true } };
    aisle: { select: { id: true; name: true } };
    lots: { orderBy: [{ expiry: 'asc' }, { createdAt: 'asc' }] };
    usageEvents: {
      select: { quantity: true; unit: true; unitLabel: true; occurredAt: true };
    };
  };
}>;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
  ) {}

  private sortLots<T extends { expiry: Date | null; createdAt: Date }>(lots: T[]): T[] {
    return [...lots].sort((a, b) => {
      if (a.expiry && b.expiry) return a.expiry.getTime() - b.expiry.getTime();
      if (a.expiry) return -1;
      if (b.expiry) return 1;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  private toItemResponse(item: ItemWithRelations) {
    const sortedLots = this.sortLots(item.lots);
    const activeLot = sortedLots.find((l) => l.quantity.gt(0)) ?? sortedLots[0];
    const primaryKey = activeLot
      ? lotUnitKey(activeLot.unit, activeLot.unitLabel)
      : Unit.PIECE;

    const distinctKeys = new Set(
      sortedLots.map((l) => lotUnitKey(l.unit, l.unitLabel)),
    );
    const mixedUnits = distinctKeys.size > 1;

    // Only sum lots matching the primary unit so incompatible units are never summed together
    const totalQty = sortedLots
      .filter((lot) => lotUnitKey(lot.unit, lot.unitLabel) === primaryKey)
      .reduce((acc, lot) => acc.plus(lot.quantity), new Prisma.Decimal(0));

    const earliestExpiryLot =
      sortedLots.find((l) => l.quantity.gt(0) && l.expiry) ??
      sortedLots.find((l) => l.expiry);

    const primaryUnit = activeLot?.unit ?? Unit.PIECE;
    const primaryUnitLabel = activeLot?.unitLabel ?? null;
    const forecast = computeItemForecast({
      primaryQuantity: totalQty,
      threshold: item.threshold,
      primaryUnit,
      primaryUnitLabel,
      usageEvents: item.usageEvents,
    });

    return {
      id: item.id,
      householdId: item.householdId,
      storeId: item.storeId,
      aisleId: item.aisleId,
      store: item.store,
      aisle: item.aisle,
      name: item.name,
      category: item.category,
      quantity: Number(totalQty.toFixed(3)),
      unit: activeLot
        ? formatLotUnit(activeLot.unit, activeLot.unitLabel)
        : formatLotUnit(Unit.PIECE),
      mixedUnits,
      threshold: Number(item.threshold.toFixed(3)),
      forecast,
      location: item.location,
      barcode: item.barcode,
      emoji: item.emoji,
      expiry: earliestExpiryLot?.expiry ? earliestExpiryLot.expiry.toISOString() : null,
      lots: sortedLots.map((lot) => ({
        id: lot.id,
        quantity: Number(lot.quantity.toFixed(3)),
        unit: formatLotUnit(lot.unit, lot.unitLabel),
        expiry: lot.expiry ? lot.expiry.toISOString() : null,
      })),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }

  private async findItemWithRelations(
    tx: Prisma.TransactionClient,
    itemId: string,
  ): Promise<ItemWithRelations> {
    const lookbackCutoff = new Date(
      Date.now() - FORECAST_LOOKBACK_DAYS * 86_400_000,
    );
    return tx.inventoryItem.findUniqueOrThrow({
      where: { id: itemId },
      include: {
        store: { select: { id: true, name: true } },
        aisle: { select: { id: true, name: true } },
        lots: { orderBy: [{ expiry: 'asc' }, { createdAt: 'asc' }] },
        usageEvents: {
          where: { occurredAt: { gte: lookbackCutoff } },
          select: { quantity: true, unit: true, unitLabel: true, occurredAt: true },
        },
      },
    });
  }

  private async validateStoreAndAisle(
    householdId: string,
    storeId?: string | null,
    aisleId?: string | null,
  ) {
    if (aisleId && !storeId) {
      throw new BadRequestException('aisleId requires a matching storeId');
    }

    if (storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: storeId } });
      if (!store || store.householdId !== householdId) {
        throw new BadRequestException('Referenced store does not belong to this household');
      }
    }

    if (aisleId) {
      const aisle = await this.prisma.storeAisle.findUnique({
        where: { id: aisleId },
        include: { store: { select: { id: true, householdId: true } } },
      });
      if (!aisle || aisle.store.householdId !== householdId) {
        throw new BadRequestException('Referenced aisle does not belong to this household');
      }
      if (storeId && aisle.storeId !== storeId) {
        throw new BadRequestException('Referenced aisle does not belong to the referenced store');
      }
    }
  }

  async list(householdId: string, userId: string, category?: string) {
    await this.access.requireMembership(householdId, userId);
    const lookbackCutoff = new Date(
      Date.now() - FORECAST_LOOKBACK_DAYS * 86_400_000,
    );
    const items = await this.prisma.inventoryItem.findMany({
      where: {
        householdId,
        ...(category && category !== 'All' ? { category } : {}),
      },
      include: {
        store: { select: { id: true, name: true } },
        aisle: { select: { id: true, name: true } },
        lots: { orderBy: [{ expiry: 'asc' }, { createdAt: 'asc' }] },
        usageEvents: {
          where: { occurredAt: { gte: lookbackCutoff } },
          select: { quantity: true, unit: true, unitLabel: true, occurredAt: true },
        },
      },
      orderBy: [{ updatedAt: 'desc' }],
    });

    return items
      .map((item) => this.toItemResponse(item))
      .sort((a, b) => {
        if (a.expiry && b.expiry) return a.expiry.localeCompare(b.expiry);
        if (a.expiry) return -1;
        if (b.expiry) return 1;
        return 0;
      });
  }

  async create(userId: string, dto: CreateInventoryItemDto) {
    await this.access.requireMembership(dto.householdId, userId);
    await this.validateStoreAndAisle(dto.householdId, dto.storeId, dto.aisleId);
    const parsedUnit = parseUnitWithLabel(dto.unit);

    const created = await this.prisma.$transaction(async (tx) => {
      return tx.inventoryItem.create({
        data: {
          householdId: dto.householdId,
          name: dto.name.trim(),
          category: dto.category?.trim() || 'Other',
          threshold: new Prisma.Decimal(dto.threshold ?? 1),
          location: dto.location?.trim(),
          barcode: dto.barcode?.trim(),
          emoji: dto.emoji?.trim(),
          storeId: dto.storeId,
          aisleId: dto.aisleId,
          lots: {
            create: {
              quantity: new Prisma.Decimal(dto.quantity ?? 1),
              unit: parsedUnit.unit,
              unitLabel: parsedUnit.unitLabel,
              expiry: dto.expiry ? new Date(dto.expiry) : null,
            },
          },
        },
        include: {
          store: { select: { id: true, name: true } },
          aisle: { select: { id: true, name: true } },
          lots: { orderBy: [{ expiry: 'asc' }, { createdAt: 'asc' }] },
          usageEvents: {
            select: { quantity: true, unit: true, unitLabel: true, occurredAt: true },
          },
        },
      });
    });

    return this.toItemResponse(created);
  }

  async update(itemId: string, userId: string, dto: UpdateInventoryItemDto) {
    const existing = await this.prisma.inventoryItem.findUnique({
      where: { id: itemId },
      include: { lots: { orderBy: [{ expiry: 'asc' }, { createdAt: 'asc' }] } },
    });
    if (!existing) {
      throw new NotFoundException('Inventory item not found');
    }
    await this.access.requireMembership(existing.householdId, userId);

    const nextStoreId = dto.storeId !== undefined ? dto.storeId : existing.storeId;
    const nextAisleId = dto.aisleId !== undefined ? dto.aisleId : existing.aisleId;
    await this.validateStoreAndAisle(existing.householdId, nextStoreId, nextAisleId);

    const distinctKeys = new Set(
      existing.lots.map((l) => lotUnitKey(l.unit, l.unitLabel)),
    );
    if (distinctKeys.size > 1 && (dto.quantity !== undefined || dto.unit !== undefined)) {
      throw new BadRequestException(
        'Cannot apply aggregate quantity or unit edit to an item with mixed-unit lots',
      );
    }

    const parsedUnit = dto.unit !== undefined ? parseUnitWithLabel(dto.unit) : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.inventoryItem.update({
        where: { id: itemId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category.trim() } : {}),
          ...(dto.threshold !== undefined ? { threshold: new Prisma.Decimal(dto.threshold) } : {}),
          ...(dto.location !== undefined ? { location: dto.location?.trim() ?? null } : {}),
          ...(dto.barcode !== undefined ? { barcode: dto.barcode?.trim() ?? null } : {}),
          ...(dto.emoji !== undefined ? { emoji: dto.emoji?.trim() ?? null } : {}),
          ...(dto.storeId !== undefined ? { storeId: dto.storeId } : {}),
          ...(dto.aisleId !== undefined ? { aisleId: dto.aisleId } : {}),
        },
      });

      const lots = this.sortLots(existing.lots);

      if (parsedUnit !== undefined) {
        if (lots.length > 0) {
          await tx.inventoryLot.updateMany({
            where: { inventoryItemId: itemId },
            data: { unit: parsedUnit.unit, unitLabel: parsedUnit.unitLabel },
          });
        } else {
          const createdLot = await tx.inventoryLot.create({
            data: {
              inventoryItemId: itemId,
              quantity: new Prisma.Decimal(0),
              unit: parsedUnit.unit,
              unitLabel: parsedUnit.unitLabel,
              expiry: dto.expiry ? new Date(dto.expiry) : null,
            },
          });
          lots.push(createdLot);
        }
      }

      if (dto.expiry !== undefined) {
        const nextExpiry = dto.expiry ? new Date(dto.expiry) : null;
        const targetLot = lots.find((l) => l.quantity.gt(0)) ?? lots[0];
        if (targetLot) {
          await tx.inventoryLot.update({
            where: { id: targetLot.id },
            data: { expiry: nextExpiry },
          });
        } else if (nextExpiry) {
          const fallbackUnit = parsedUnit ?? { unit: Unit.PIECE, unitLabel: null };
          const createdLot = await tx.inventoryLot.create({
            data: {
              inventoryItemId: itemId,
              quantity: new Prisma.Decimal(0),
              unit: fallbackUnit.unit,
              unitLabel: fallbackUnit.unitLabel,
              expiry: nextExpiry,
            },
          });
          lots.push(createdLot);
        }
      }

      if (dto.quantity !== undefined) {
        const targetQty = new Prisma.Decimal(dto.quantity);
        const currentTotal = lots.reduce(
          (acc, l) => acc.plus(l.quantity),
          new Prisma.Decimal(0),
        );

        if (lots.length === 0) {
          const fallbackUnit = parsedUnit ?? { unit: Unit.PIECE, unitLabel: null };
          await tx.inventoryLot.create({
            data: {
              inventoryItemId: itemId,
              quantity: targetQty,
              unit: fallbackUnit.unit,
              unitLabel: fallbackUnit.unitLabel,
              expiry: dto.expiry ? new Date(dto.expiry) : null,
            },
          });
        } else if (targetQty.lt(currentTotal)) {
          const consumed = currentTotal.minus(targetQty);
          let toConsume = consumed;
          for (const lot of lots) {
            if (toConsume.lte(0)) break;
            if (lot.quantity.lte(0)) continue;
            const take = Prisma.Decimal.min(lot.quantity, toConsume);
            await tx.inventoryLot.update({
              where: { id: lot.id },
              data: { quantity: lot.quantity.minus(take) },
            });
            toConsume = toConsume.minus(take);
          }

          const primaryLot = lots.find((l) => l.quantity.gt(0)) ?? lots[0];
          await tx.inventoryUsageEvent.create({
            data: {
              householdId: existing.householdId,
              inventoryItemId: itemId,
              userId,
              quantity: consumed,
              unit: primaryLot?.unit ?? Unit.PIECE,
              unitLabel: primaryLot?.unitLabel ?? null,
            },
          });
        } else if (targetQty.gt(currentTotal)) {
          const delta = targetQty.minus(currentTotal);
          const latestLot = lots[lots.length - 1];
          await tx.inventoryLot.update({
            where: { id: latestLot.id },
            data: { quantity: latestLot.quantity.plus(delta) },
          });
        }
      }

      return this.findItemWithRelations(tx, itemId);
    });

    return this.toItemResponse(updated);
  }

  async addLot(itemId: string, userId: string, dto: CreateInventoryLotDto) {
    const existing = await this.prisma.inventoryItem.findUnique({
      where: { id: itemId },
      select: { id: true, householdId: true },
    });
    if (!existing) {
      throw new NotFoundException('Inventory item not found');
    }
    await this.access.requireMembership(existing.householdId, userId);

    const parsedUnit = parseUnitWithLabel(dto.unit);
    const qty = new Prisma.Decimal(dto.quantity);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.inventoryLot.create({
        data: {
          inventoryItemId: itemId,
          quantity: qty,
          unit: parsedUnit.unit,
          unitLabel: parsedUnit.unitLabel,
          expiry: dto.expiry ? new Date(dto.expiry) : null,
        },
      });
      return this.findItemWithRelations(tx, itemId);
    });

    return this.toItemResponse(updated);
  }

  async consumeLot(lotId: string, userId: string, dto: ConsumeInventoryLotDto) {
    const lot = await this.prisma.inventoryLot.findUnique({
      where: { id: lotId },
      include: {
        inventoryItem: { select: { id: true, householdId: true } },
      },
    });
    if (!lot) {
      throw new NotFoundException('Inventory lot not found');
    }
    await this.access.requireMembership(lot.inventoryItem.householdId, userId);

    const consumeQty = new Prisma.Decimal(dto.quantity);

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.inventoryLot.updateMany({
        where: {
          id: lotId,
          quantity: { gte: consumeQty },
        },
        data: {
          quantity: { decrement: consumeQty },
        },
      });
      if (result.count === 0) {
        throw new BadRequestException('Consumption quantity exceeds available lot stock');
      }

      await tx.inventoryUsageEvent.create({
        data: {
          householdId: lot.inventoryItem.householdId,
          inventoryItemId: lot.inventoryItemId,
          userId,
          quantity: consumeQty,
          unit: lot.unit,
          unitLabel: lot.unitLabel,
        },
      });

      return this.findItemWithRelations(tx, lot.inventoryItemId);
    });

    return this.toItemResponse(updated);
  }

  async remove(itemId: string, userId: string) {
    const existing = await this.prisma.inventoryItem.findUnique({ where: { id: itemId } });
    if (!existing) {
      throw new NotFoundException('Inventory item not found');
    }
    await this.access.requireMembership(existing.householdId, userId);

    await this.prisma.inventoryItem.delete({ where: { id: itemId } });
    return { ok: true };
  }
}
