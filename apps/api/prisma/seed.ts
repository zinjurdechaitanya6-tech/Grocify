import { HouseholdRole, Prisma, PrismaClient, Unit } from '@prisma/client';

const prisma = new PrismaClient();

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 86_400_000);
}

async function main() {
  const jordan = await prisma.user.upsert({
    where: { email: 'jordan@hendersons.local' },
    update: { name: 'Jordan Henderson' },
    create: {
      id: 'seed-user-jordan',
      email: 'jordan@hendersons.local',
      name: 'Jordan Henderson',
    },
  });

  const maya = await prisma.user.upsert({
    where: { email: 'maya@hendersons.local' },
    update: { name: 'Maya Henderson' },
    create: {
      id: 'seed-user-maya',
      email: 'maya@hendersons.local',
      name: 'Maya Henderson',
    },
  });

  const household = await prisma.household.upsert({
    where: { id: 'seed-household-hendersons' },
    update: { name: 'The Hendersons' },
    create: {
      id: 'seed-household-hendersons',
      name: 'The Hendersons',
      timezone: 'America/Los_Angeles',
    },
  });

  await prisma.householdMembership.upsert({
    where: {
      householdId_userId: {
        householdId: household.id,
        userId: jordan.id,
      },
    },
    update: { role: HouseholdRole.ADMIN },
    create: {
      householdId: household.id,
      userId: jordan.id,
      role: HouseholdRole.ADMIN,
    },
  });

  await prisma.householdMembership.upsert({
    where: {
      householdId_userId: {
        householdId: household.id,
        userId: maya.id,
      },
    },
    update: { role: HouseholdRole.MEMBER },
    create: {
      householdId: household.id,
      userId: maya.id,
      role: HouseholdRole.MEMBER,
    },
  });

  // Optional presenter attachment: attach an already-registered local user by email
  // without creating or hardcoding public demo credentials.
  const demoMemberEmail = process.env.DEMO_MEMBER_EMAIL?.trim().toLowerCase();
  if (demoMemberEmail) {
    const presenter = await prisma.user.findUnique({ where: { email: demoMemberEmail } });
    if (presenter) {
      await prisma.householdMembership.upsert({
        where: {
          householdId_userId: {
            householdId: household.id,
            userId: presenter.id,
          },
        },
        update: { role: HouseholdRole.ADMIN },
        create: {
          householdId: household.id,
          userId: presenter.id,
          role: HouseholdRole.ADMIN,
        },
      });
      await prisma.notificationPreference.upsert({
        where: {
          householdId_userId: {
            householdId: household.id,
            userId: presenter.id,
          },
        },
        update: {},
        create: {
          householdId: household.id,
          userId: presenter.id,
          expiryAlerts: true,
          expiryLeadDays: 3,
          restockAlerts: true,
        },
      });
    } else {
      console.warn(`DEMO_MEMBER_EMAIL=${demoMemberEmail} not found; register that user first.`);
    }
  }

  await prisma.notificationPreference.upsert({
    where: {
      householdId_userId: {
        householdId: household.id,
        userId: jordan.id,
      },
    },
    update: {},
    create: {
      householdId: household.id,
      userId: jordan.id,
      expiryAlerts: true,
      expiryLeadDays: 3,
      restockAlerts: true,
    },
  });

  const store = await prisma.store.upsert({
    where: {
      householdId_name: {
        householdId: household.id,
        name: 'Neighborhood Market',
      },
    },
    update: {},
    create: {
      id: 'seed-store-market',
      householdId: household.id,
      name: 'Neighborhood Market',
    },
  });

  const aisleSpecs = [
    { id: 'seed-aisle-produce', name: 'Produce', sortOrder: 1 },
    { id: 'seed-aisle-dairy', name: 'Dairy & Refrigerated', sortOrder: 2 },
    { id: 'seed-aisle-bakery', name: 'Bakery', sortOrder: 3 },
    { id: 'seed-aisle-pantry', name: 'Pantry & Dry Goods', sortOrder: 4 },
  ];

  const aisles: Record<string, string> = {};
  for (const spec of aisleSpecs) {
    const aisle = await prisma.storeAisle.upsert({
      where: {
        storeId_name: {
          storeId: store.id,
          name: spec.name,
        },
      },
      update: { sortOrder: spec.sortOrder },
      create: {
        id: spec.id,
        storeId: store.id,
        name: spec.name,
        sortOrder: spec.sortOrder,
      },
    });
    aisles[spec.name] = aisle.id;
  }

  const sampleItems = [
    {
      id: 'seed-item-milk',
      name: 'Whole milk',
      category: 'Dairy',
      threshold: new Prisma.Decimal(2),
      location: 'Fridge',
      emoji: '🥛',
      aisleId: aisles['Dairy & Refrigerated'],
      lots: [
        {
          id: 'lot-seed-item-milk',
          quantity: new Prisma.Decimal(1),
          unit: Unit.CARTON,
          expiry: daysFromNow(2), // Soon
        },
      ],
    },
    {
      id: 'seed-item-yogurt',
      name: 'Greek yogurt',
      category: 'Dairy',
      threshold: new Prisma.Decimal(1),
      location: 'Fridge',
      emoji: '🥣',
      aisleId: aisles['Dairy & Refrigerated'],
      lots: [
        {
          id: 'lot-seed-item-yogurt',
          quantity: new Prisma.Decimal(3),
          unit: Unit.PIECE,
          expiry: daysFromNow(10), // Later, but forecasted low-stock from usage events
        },
      ],
    },
    {
      id: 'seed-item-avocados',
      name: 'Avocados',
      category: 'Produce',
      threshold: new Prisma.Decimal(2),
      location: 'Counter',
      emoji: '🥑',
      aisleId: aisles['Produce'],
      lots: [
        {
          id: 'lot-seed-item-avocados-expired',
          quantity: new Prisma.Decimal(1),
          unit: Unit.PIECE,
          expiry: daysFromNow(-1), // Expired
        },
        {
          id: 'lot-seed-item-avocados',
          quantity: new Prisma.Decimal(3),
          unit: Unit.PIECE,
          expiry: daysFromNow(2), // Soon
        },
      ],
    },
    {
      id: 'seed-item-sourdough',
      name: 'Sourdough bread',
      category: 'Bakery',
      threshold: new Prisma.Decimal(1),
      location: 'Breadbox',
      emoji: '🍞',
      aisleId: aisles['Bakery'],
      lots: [
        {
          id: 'lot-seed-item-sourdough',
          quantity: new Prisma.Decimal(1),
          unit: Unit.LOAF,
          expiry: daysFromNow(3), // Soon
        },
      ],
    },
    {
      id: 'seed-item-pasta',
      name: 'Pasta',
      category: 'Pantry',
      threshold: new Prisma.Decimal(1),
      location: 'Dry pantry',
      emoji: '🍝',
      aisleId: aisles['Pantry & Dry Goods'],
      lots: [
        {
          id: 'lot-seed-item-pasta',
          quantity: new Prisma.Decimal(3),
          unit: Unit.PACK,
          expiry: daysFromNow(180), // Later
        },
      ],
    },
    {
      id: 'seed-item-olive-oil',
      name: 'Olive oil',
      category: 'Pantry',
      threshold: new Prisma.Decimal(1),
      location: 'Dry pantry',
      emoji: '🫒',
      aisleId: aisles['Pantry & Dry Goods'],
      lots: [
        {
          id: 'lot-seed-item-olive-oil',
          quantity: new Prisma.Decimal(1),
          unit: Unit.BOTTLE,
          expiry: null, // No expiry
        },
      ],
    },
  ];

  for (const { lots, ...item } of sampleItems) {
    await prisma.inventoryItem.upsert({
      where: { id: item.id },
      update: { ...item, householdId: household.id, storeId: store.id },
      create: { ...item, householdId: household.id, storeId: store.id },
    });

    for (const lot of lots) {
      await prisma.inventoryLot.upsert({
        where: { id: lot.id },
        update: {
          quantity: lot.quantity,
          unit: lot.unit,
          expiry: lot.expiry,
        },
        create: {
          id: lot.id,
          inventoryItemId: item.id,
          quantity: lot.quantity,
          unit: lot.unit,
          expiry: lot.expiry,
        },
      });
    }
  }

  // Usage events for Greek yogurt (45 pieces consumed in last 30d -> ~1.5/day -> ~2d depletion < 3d horizon)
  await prisma.inventoryUsageEvent.upsert({
    where: { id: 'seed-usage-yogurt-forecast' },
    update: {
      quantity: new Prisma.Decimal(45),
      unit: Unit.PIECE,
      occurredAt: daysFromNow(-2),
    },
    create: {
      id: 'seed-usage-yogurt-forecast',
      householdId: household.id,
      inventoryItemId: 'seed-item-yogurt',
      quantity: new Prisma.Decimal(45),
      unit: Unit.PIECE,
      occurredAt: daysFromNow(-2),
    },
  });

  // Price history (5 comparable USD/carton observations for Whole milk showing upward trend)
  const milkPrices = [
    { id: 'seed-price-milk-1', cents: 399, daysAgo: 28 },
    { id: 'seed-price-milk-2', cents: 419, daysAgo: 21 },
    { id: 'seed-price-milk-3', cents: 429, daysAgo: 14 },
    { id: 'seed-price-milk-4', cents: 449, daysAgo: 7 },
    { id: 'seed-price-milk-5', cents: 469, daysAgo: 1 },
  ];

  for (const obs of milkPrices) {
    await prisma.priceObservation.upsert({
      where: { id: obs.id },
      update: {
        itemName: 'Whole milk',
        priceCents: obs.cents,
        currency: 'USD',
        unit: Unit.CARTON,
        observedAt: daysFromNow(-obs.daysAgo),
      },
      create: {
        id: obs.id,
        householdId: household.id,
        storeId: store.id,
        inventoryItemId: 'seed-item-milk',
        itemName: 'Whole milk',
        priceCents: obs.cents,
        currency: 'USD',
        unit: Unit.CARTON,
        observedAt: daysFromNow(-obs.daysAgo),
      },
    });
  }

  // Recipe with both matched pantry items and missing ingredients
  await prisma.recipe.upsert({
    where: { id: 'seed-recipe-avocado-pasta' },
    update: {
      title: 'Creamy Avocado Pasta',
      description: 'Quick weeknight pasta using pantry staples plus fresh toppings.',
      prepTimeMin: 15,
      emoji: '🍝',
      steps: [
        'Boil pasta in salted water until al dente.',
        'Blend ripe avocados with olive oil, garlic, and lemon juice.',
        'Toss warm pasta with avocado sauce, cherry tomatoes, and grated parmesan.',
      ],
    },
    create: {
      id: 'seed-recipe-avocado-pasta',
      householdId: household.id,
      title: 'Creamy Avocado Pasta',
      description: 'Quick weeknight pasta using pantry staples plus fresh toppings.',
      prepTimeMin: 15,
      emoji: '🍝',
      steps: [
        'Boil pasta in salted water until al dente.',
        'Blend ripe avocados with olive oil, garlic, and lemon juice.',
        'Toss warm pasta with avocado sauce, cherry tomatoes, and grated parmesan.',
      ],
    },
  });

  const recipeIngredients = [
    {
      id: 'seed-ri-pasta',
      name: 'Pasta',
      quantity: new Prisma.Decimal(1),
      unit: Unit.PACK,
    },
    {
      id: 'seed-ri-avocados',
      name: 'Avocados',
      quantity: new Prisma.Decimal(2),
      unit: Unit.PIECE,
    },
    {
      id: 'seed-ri-tomatoes',
      name: 'Cherry tomatoes',
      quantity: new Prisma.Decimal(1),
      unit: Unit.PACK,
    },
    {
      id: 'seed-ri-parmesan',
      name: 'Parmesan cheese',
      quantity: new Prisma.Decimal(150),
      unit: Unit.GRAM,
    },
  ];

  for (const ing of recipeIngredients) {
    await prisma.recipeIngredient.upsert({
      where: { id: ing.id },
      update: { ...ing, recipeId: 'seed-recipe-avocado-pasta' },
      create: { ...ing, recipeId: 'seed-recipe-avocado-pasta' },
    });
  }

  const list = await prisma.groceryList.upsert({
    where: { id: 'seed-list-default' },
    update: { name: 'Household List', isDefault: true },
    create: {
      id: 'seed-list-default',
      householdId: household.id,
      name: 'Household List',
      isDefault: true,
    },
  });

  const sampleEntries = [
    {
      id: 'seed-entry-bananas',
      name: 'Avocados',
      quantity: '2 pieces',
      checked: false,
      source: 'manual',
      inventoryItemId: 'seed-item-avocados',
      addedByUserId: jordan.id,
    },
    {
      id: 'seed-entry-oat-milk',
      name: 'Whole milk',
      quantity: '1 carton',
      checked: false,
      source: 'restock',
      inventoryItemId: 'seed-item-milk',
      addedByUserId: maya.id,
    },
    {
      id: 'seed-entry-paper-towels',
      name: 'Paper towels',
      quantity: '1 pack',
      checked: false,
      source: 'manual',
      inventoryItemId: null,
      addedByUserId: maya.id,
    },
    {
      id: 'seed-entry-dish-soap',
      name: 'Dish soap',
      quantity: '1',
      checked: true,
      source: 'manual',
      inventoryItemId: null,
      addedByUserId: jordan.id,
      completedById: jordan.id,
      checkedAt: new Date(),
    },
  ];

  for (const entry of sampleEntries) {
    await prisma.groceryListEntry.upsert({
      where: { id: entry.id },
      update: { ...entry, listId: list.id },
      create: { ...entry, listId: list.id },
    });
  }

  console.log('Seeded demo household:', household.name);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
