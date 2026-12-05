import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Unit } from '@prisma/client';
import { HouseholdAccessService } from '../households/household-access.service';
import { formatLotUnit, lotUnitKey, parseUnitWithLabel } from '../inventory/unit.util';
import { PrismaService } from '../prisma/prisma.service';
import { AddMissingIngredientsDto, CreateRecipeDto } from './recipes.dto';

type PantryStockIndex = Map<string, Map<string, Prisma.Decimal>>;

@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
  ) {}

  private async getPantryStockIndex(householdId: string): Promise<PantryStockIndex> {
    const items = await this.prisma.inventoryItem.findMany({
      where: { householdId },
      select: {
        name: true,
        lots: { select: { quantity: true, unit: true, unitLabel: true } },
      },
    });

    const byName: PantryStockIndex = new Map();
    for (const item of items) {
      const nameKey = item.name.trim().toLowerCase();
      let unitMap = byName.get(nameKey);
      if (!unitMap) {
        unitMap = new Map();
        byName.set(nameKey, unitMap);
      }
      for (const lot of item.lots) {
        if (lot.quantity.lte(0)) continue;
        const uKey = lotUnitKey(lot.unit, lot.unitLabel);
        const prev = unitMap.get(uKey) ?? new Prisma.Decimal(0);
        unitMap.set(uKey, prev.plus(lot.quantity));
      }
    }
    return byName;
  }

  private isIngredientInPantry(
    ing: { name: string; quantity: Prisma.Decimal | null; unit: Unit | null; unitLabel: string | null },
    stockIndex: PantryStockIndex,
  ): boolean {
    const unitMap = stockIndex.get(ing.name.trim().toLowerCase());
    if (!unitMap || unitMap.size === 0) {
      return false;
    }

    if (ing.unit) {
      const availableInUnit = unitMap.get(lotUnitKey(ing.unit, ing.unitLabel));
      if (!availableInUnit || availableInUnit.lte(0)) {
        return false;
      }
      return ing.quantity ? availableInUnit.gte(ing.quantity) : true;
    }

    if (ing.quantity) {
      // Without an ingredient unit, require a single compatible lot-unit bucket to satisfy the quantity
      for (const available of unitMap.values()) {
        if (available.gte(ing.quantity)) {
          return true;
        }
      }
      return false;
    }

    return true;
  }

  private formatMissingEntryQuantity(ing: {
    quantity: Prisma.Decimal | null;
    unit: Unit | null;
    unitLabel: string | null;
  }): string {
    const qtyText = ing.quantity ? String(Number(ing.quantity)) : '1';
    return ing.unit ? `${qtyText} ${formatLotUnit(ing.unit, ing.unitLabel)}` : qtyText;
  }

  async listForHousehold(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    const [recipes, stockIndex] = await Promise.all([
      this.prisma.recipe.findMany({
        where: { householdId },
        include: { ingredients: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.getPantryStockIndex(householdId),
    ]);

    return recipes.map((r) => {
      const ingredients = r.ingredients.map((ing) => ({
        id: ing.id,
        name: ing.name,
        quantity: ing.quantity ? Number(ing.quantity.toFixed(3)) : null,
        unit: ing.unit ? formatLotUnit(ing.unit, ing.unitLabel) : null,
        optional: ing.optional,
        inPantry: this.isIngredientInPantry(ing, stockIndex),
      }));
      const matchCount = ingredients.filter((i) => i.inPantry).length;
      const missingIngredients = ingredients
        .filter((i) => !i.inPantry && !i.optional)
        .map((i) => i.name);

      return {
        id: r.id,
        householdId: r.householdId,
        title: r.title,
        description: r.description,
        prepTimeMin: r.prepTimeMin,
        emoji: r.emoji,
        steps: r.steps,
        ingredients,
        matchCount,
        totalIngredients: ingredients.length,
        missingIngredients,
      };
    });
  }

  async create(userId: string, dto: CreateRecipeDto) {
    await this.access.requireMembership(dto.householdId, userId);

    return this.prisma.recipe.create({
      data: {
        householdId: dto.householdId,
        title: dto.title.trim(),
        description: dto.description?.trim(),
        prepTimeMin: dto.prepTimeMin,
        emoji: dto.emoji?.trim(),
        steps: dto.steps,
        ingredients: {
          create: dto.ingredients.map((ing) => {
            const parsedUnit = ing.unit ? parseUnitWithLabel(ing.unit) : null;
            return {
              name: ing.name.trim(),
              quantity:
                ing.quantity !== undefined ? new Prisma.Decimal(ing.quantity) : null,
              unit: parsedUnit?.unit ?? null,
              unitLabel: parsedUnit?.unitLabel ?? null,
              optional: ing.optional ?? false,
            };
          }),
        },
      },
      include: { ingredients: true },
    });
  }

  async addMissingToList(
    recipeId: string,
    userId: string,
    dto: AddMissingIngredientsDto,
  ) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { id: recipeId },
      include: { ingredients: true },
    });
    if (!recipe) {
      throw new NotFoundException('Recipe not found');
    }
    await this.access.requireMembership(recipe.householdId, userId);

    const list = dto.listId
      ? await this.prisma.groceryList.findUnique({
          where: { id: dto.listId },
          include: { entries: { where: { checked: false } } },
        })
      : await this.prisma.groceryList.findFirst({
          where: { householdId: recipe.householdId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          include: { entries: { where: { checked: false } } },
        });

    if (!list || list.householdId !== recipe.householdId) {
      throw new BadRequestException('Referenced list does not belong to this household');
    }

    const stockIndex = await this.getPantryStockIndex(recipe.householdId);
    const existingNames = new Set(
      list.entries.map((e) => e.name.trim().toLowerCase()),
    );

    const toAdd = recipe.ingredients.filter(
      (ing) =>
        !ing.optional &&
        !this.isIngredientInPantry(ing, stockIndex) &&
        !existingNames.has(ing.name.trim().toLowerCase()),
    );

    const created = await this.prisma.$transaction(
      toAdd.map((ing) =>
        this.prisma.groceryListEntry.create({
          data: {
            listId: list.id,
            addedByUserId: userId,
            name: ing.name,
            quantity: this.formatMissingEntryQuantity(ing),
            source: 'recipe',
          },
        }),
      ),
    );

    return { listId: list.id, addedCount: created.length, entries: created };
  }
}
