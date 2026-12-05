import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { HouseholdAccessService } from '../households/household-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePriceObservationDto } from './prices.dto';

@Injectable()
export class PricesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
  ) {}

  async list(
    householdId: string,
    userId: string,
    itemName?: string,
    storeId?: string,
  ) {
    await this.access.requireMembership(householdId, userId);

    if (storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: storeId } });
      if (!store || store.householdId !== householdId) {
        throw new BadRequestException('Referenced store does not belong to this household');
      }
    }

    return this.prisma.priceObservation.findMany({
      where: {
        householdId,
        ...(storeId ? { storeId } : {}),
        ...(itemName ? { itemName: { contains: itemName, mode: 'insensitive' } } : {}),
      },
      include: {
        store: { select: { id: true, name: true } },
        inventoryItem: { select: { id: true, name: true } },
      },
      orderBy: { observedAt: 'desc' },
    });
  }

  async create(userId: string, dto: CreatePriceObservationDto) {
    await this.access.requireMembership(dto.householdId, userId);

    const store = await this.prisma.store.findUnique({ where: { id: dto.storeId } });
    if (!store || store.householdId !== dto.householdId) {
      throw new BadRequestException('Referenced store does not belong to this household');
    }

    if (dto.inventoryItemId) {
      const item = await this.prisma.inventoryItem.findUnique({
        where: { id: dto.inventoryItemId },
        select: { id: true, householdId: true },
      });
      if (!item || item.householdId !== dto.householdId) {
        throw new BadRequestException(
          'Referenced inventoryItemId does not belong to this household',
        );
      }
    }

    return this.prisma.priceObservation.create({
      data: {
        householdId: dto.householdId,
        storeId: dto.storeId,
        inventoryItemId: dto.inventoryItemId,
        itemName: dto.itemName.trim(),
        priceCents: dto.priceCents,
        currency: dto.currency?.trim().toUpperCase() || 'USD',
        unit: dto.unit?.trim(),
        observedAt: dto.observedAt ? new Date(dto.observedAt) : new Date(),
      },
      include: {
        store: { select: { id: true, name: true } },
        inventoryItem: { select: { id: true, name: true } },
      },
    });
  }

  async latestForItem(inventoryItemId: string, userId: string) {
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: inventoryItemId },
      select: { id: true, householdId: true, name: true },
    });
    if (!item) {
      throw new NotFoundException('Inventory item not found');
    }
    await this.access.requireMembership(item.householdId, userId);

    const observations = await this.prisma.priceObservation.findMany({
      where: {
        householdId: item.householdId,
        OR: [
          { inventoryItemId: item.id },
          { itemName: { equals: item.name, mode: 'insensitive' } },
        ],
      },
      include: {
        store: { select: { id: true, name: true } },
      },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
      take: 5,
    });

    const latest = observations[0];
    const normUnit = (u?: string | null) => (u || '').trim().toLowerCase();
    const comparablePrev = latest
      ? observations
          .slice(1)
          .find(
            (obs) =>
              obs.currency === latest.currency &&
              normUnit(obs.unit) === normUnit(latest.unit),
          )
      : undefined;

    const trend =
      latest && comparablePrev
        ? {
            direction:
              latest.priceCents > comparablePrev.priceCents
                ? ('up' as const)
                : latest.priceCents < comparablePrev.priceCents
                  ? ('down' as const)
                  : ('flat' as const),
            deltaCents: latest.priceCents - comparablePrev.priceCents,
            currency: latest.currency,
            unit: latest.unit ?? null,
          }
        : {
            direction: 'none' as const,
            deltaCents: null,
            currency: latest?.currency ?? null,
            unit: latest?.unit ?? null,
          };

    return {
      itemId: item.id,
      itemName: item.name,
      observations,
      trend,
    };
  }
}
