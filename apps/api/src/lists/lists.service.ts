import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HouseholdAccessService } from '../households/household-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateListDto, CreateListEntryDto, UpdateListEntryDto } from './lists.dto';

@Injectable()
export class ListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
  ) {}

  private async validateInventoryItem(householdId: string, inventoryItemId?: string | null) {
    if (!inventoryItemId) return;
    const item = await this.prisma.inventoryItem.findUnique({
      where: { id: inventoryItemId },
      select: { id: true, householdId: true },
    });
    if (!item || item.householdId !== householdId) {
      throw new BadRequestException('Referenced inventoryItemId does not belong to this household');
    }
  }

  async listForHousehold(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    return this.prisma.groceryList.findMany({
      where: { householdId },
      include: {
        entries: {
          include: {
            addedBy: { select: { id: true, name: true } },
            completedBy: { select: { id: true, name: true } },
            inventoryItem: {
              select: {
                id: true,
                name: true,
                aisle: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: [{ checked: 'asc' }, { createdAt: 'desc' }],
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async createList(userId: string, dto: CreateListDto) {
    await this.access.requireMembership(dto.householdId, userId);
    return this.prisma.groceryList.create({
      data: {
        householdId: dto.householdId,
        name: dto.name.trim(),
        isDefault: dto.isDefault ?? false,
      },
      include: { entries: true },
    });
  }

  async addEntry(listId: string, userId: string, dto: CreateListEntryDto) {
    const list = await this.prisma.groceryList.findUnique({ where: { id: listId } });
    if (!list) {
      throw new NotFoundException('Grocery list not found');
    }
    await this.access.requireMembership(list.householdId, userId);
    await this.validateInventoryItem(list.householdId, dto.inventoryItemId);

    const addedByUserId = dto.addedByUserId ?? userId;
    if (addedByUserId !== userId) {
      throw new BadRequestException('addedByUserId must match the authenticated user');
    }

    return this.prisma.groceryListEntry.create({
      data: {
        listId: list.id,
        name: dto.name.trim(),
        quantity: dto.quantity?.trim() || '1',
        source: dto.source?.trim() || 'manual',
        inventoryItemId: dto.inventoryItemId,
        addedByUserId,
      },
      include: {
        addedBy: { select: { id: true, name: true } },
        completedBy: { select: { id: true, name: true } },
      },
    });
  }

  async updateEntry(entryId: string, userId: string, dto: UpdateListEntryDto) {
    const entry = await this.prisma.groceryListEntry.findUnique({
      where: { id: entryId },
      include: { list: { select: { id: true, householdId: true } } },
    });
    if (!entry) {
      throw new NotFoundException('Grocery list entry not found');
    }
    const householdId = entry.list.householdId;
    await this.access.requireMembership(householdId, userId);

    if (dto.inventoryItemId !== undefined) {
      await this.validateInventoryItem(householdId, dto.inventoryItemId);
    }

    let nextCompletedById = entry.completedById;
    let nextCheckedAt = entry.checkedAt;

    if (dto.completedById && dto.completedById !== userId) {
      throw new BadRequestException('completedById must match the authenticated user');
    }

    if (dto.checked === true) {
      nextCompletedById = dto.completedById ?? userId;
      nextCheckedAt = new Date();
    } else if (dto.checked === false) {
      nextCompletedById = null;
      nextCheckedAt = null;
    }

    return this.prisma.groceryListEntry.update({
      where: { id: entryId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.quantity !== undefined ? { quantity: dto.quantity.trim() } : {}),
        ...(dto.checked !== undefined ? { checked: dto.checked } : {}),
        ...(dto.inventoryItemId !== undefined ? { inventoryItemId: dto.inventoryItemId } : {}),
        completedById: nextCompletedById,
        checkedAt: nextCheckedAt,
      },
      include: {
        addedBy: { select: { id: true, name: true } },
        completedBy: { select: { id: true, name: true } },
      },
    });
  }

  async removeEntry(entryId: string, userId: string) {
    const entry = await this.prisma.groceryListEntry.findUnique({
      where: { id: entryId },
      include: { list: { select: { householdId: true } } },
    });
    if (!entry) {
      throw new NotFoundException('Grocery list entry not found');
    }
    await this.access.requireMembership(entry.list.householdId, userId);

    await this.prisma.groceryListEntry.delete({ where: { id: entryId } });
    return { ok: true };
  }
}
