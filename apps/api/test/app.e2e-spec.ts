import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json } from 'express';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { hashLegacyScryptPassword, isBcryptHash } from '../src/auth/password.util';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Grocify API Integration (Auth, Isolation, Inventory/List, Receipt Safety)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createdUserIds: string[] = [];
  const createdHouseholdIds: string[] = [];

  const tag = Date.now();
  const userAEmail = `jest-a-${tag}@example.com`;
  const userBEmail = `jest-b-${tag}@example.com`;
  const password = 'Password123!';

  let cookieA = '';
  let cookieB = '';
  let householdAId = '';
  let listAId = '';
  let itemId = '';
  let receiptImportId = '';

  beforeAll(async () => {
    process.env.SESSION_SECRET =
      process.env.SESSION_SECRET || 'jest_test_session_secret_min_16_chars';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(json({ limit: '8mb' }));
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (createdHouseholdIds.length > 0) {
      await prisma.household
        .deleteMany({ where: { id: { in: createdHouseholdIds } } })
        .catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { id: { in: createdUserIds } } })
        .catch(() => {});
    }
    await app.close();
  });

  describe('Authentication & Cookie Sessions', () => {
    it('rejects unauthenticated /auth/me', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });

    it('registers users with bcrypt password hashing and sets HTTP-only session cookie', async () => {
      const resA = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: userAEmail, password, name: 'Jest User A' })
        .expect(201);

      expect(resA.body.user.email).toBe(userAEmail);
      createdUserIds.push(resA.body.user.id);
      const storedUserA = await prisma.user.findUniqueOrThrow({
        where: { id: resA.body.user.id },
        select: { passwordHash: true },
      });
      expect(isBcryptHash(storedUserA.passwordHash!)).toBe(true);
      const setCookieA = resA.headers['set-cookie'] as unknown as string[] | undefined;
      expect(Array.isArray(setCookieA) && setCookieA.length > 0).toBe(true);
      expect(setCookieA![0]).toContain('grocify_session=');
      expect(setCookieA![0]).toContain('HttpOnly');
      cookieA = setCookieA![0].split(';')[0];

      const resB = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: userBEmail, password, name: 'Jest User B' })
        .expect(201);
      createdUserIds.push(resB.body.user.id);
      const setCookieB = resB.headers['set-cookie'] as unknown as string[] | undefined;
      cookieB = setCookieB![0].split(';')[0];
    });

    it('rejects duplicate registration (409) and bad login password (401)', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: userAEmail, password, name: 'Duplicate' })
        .expect(409);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userAEmail, password: 'WrongPassword!' })
        .expect(401);
    });

    it('authenticates /auth/me with cookie and supports login/logout', async () => {
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Cookie', cookieA)
        .expect(200);
      expect(me.body.email).toBe(userAEmail);

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userAEmail, password })
        .expect(200);
      expect(login.body.user.email).toBe(userAEmail);

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', cookieA)
        .expect(200);
    });

    it('verifies legacy scrypt user on login and migrates passwordHash to bcrypt', async () => {
      const legacyEmail = `jest-legacy-${tag}@example.com`;
      const legacyPass = 'LegacySecret123!';
      const legacyHash = await hashLegacyScryptPassword(legacyPass);
      const legacyUser = await prisma.user.create({
        data: {
          email: legacyEmail,
          name: 'Legacy Scrypt User',
          passwordHash: legacyHash,
        },
      });
      createdUserIds.push(legacyUser.id);
      expect(isBcryptHash(legacyUser.passwordHash!)).toBe(false);

      // Invalid password still fails (401) without migrating hash
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: legacyEmail, password: 'WrongPassword!' })
        .expect(401);

      const afterBadLogin = await prisma.user.findUniqueOrThrow({
        where: { id: legacyUser.id },
        select: { passwordHash: true },
      });
      expect(afterBadLogin.passwordHash).toBe(legacyHash);

      // Valid password succeeds (200) and rehashes to bcrypt
      const loginOk = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: legacyEmail, password: legacyPass })
        .expect(200);
      expect(loginOk.body.user.email).toBe(legacyEmail);

      const migrated = await prisma.user.findUniqueOrThrow({
        where: { id: legacyUser.id },
        select: { passwordHash: true },
      });
      expect(isBcryptHash(migrated.passwordHash!)).toBe(true);
      expect(migrated.passwordHash).not.toBe(legacyHash);

      // Subsequent login with the migrated bcrypt hash also succeeds
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: legacyEmail, password: legacyPass })
        .expect(200);
    });
  });

  describe('Household Isolation', () => {
    it('creates household for User A and blocks non-member User B (403)', async () => {
      const hh = await request(app.getHttpServer())
        .post('/households')
        .set('Cookie', cookieA)
        .send({ name: `Jest Household ${tag}`, timezone: 'UTC' })
        .expect(201);

      householdAId = hh.body.id;
      listAId = hh.body.groceryLists[0].id;
      createdHouseholdIds.push(householdAId);

      await request(app.getHttpServer())
        .get(`/households/${householdAId}`)
        .set('Cookie', cookieB)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/inventory?householdId=${householdAId}`)
        .set('Cookie', cookieB)
        .expect(403);

      await request(app.getHttpServer())
        .post('/inventory')
        .set('Cookie', cookieB)
        .send({
          householdId: householdAId,
          name: 'Unauthorized Item',
          category: 'Other',
          quantity: 1,
          unit: 'PIECE',
        })
        .expect(403);

      await request(app.getHttpServer())
        .get(`/list?householdId=${householdAId}`)
        .set('Cookie', cookieB)
        .expect(403);

      await request(app.getHttpServer())
        .post('/import/receipt')
        .set('Cookie', cookieB)
        .send({ householdId: householdAId, rawText: '1x Hacked Milk' })
        .expect(403);
    });
  });

  describe('Inventory & Grocery List Operations', () => {
    it('creates inventory item, decrements stock, and manages grocery list entries', async () => {
      const created = await request(app.getHttpServer())
        .post('/inventory')
        .set('Cookie', cookieA)
        .send({
          householdId: householdAId,
          name: 'Jest Apples',
          category: 'Produce',
          threshold: 1,
          quantity: 4,
          unit: 'PIECE',
        })
        .expect(201);

      itemId = created.body.id;
      const lotId = created.body.lots[0].id;
      expect(Number(created.body.lots[0].quantity)).toBe(4);

      const used = await request(app.getHttpServer())
        .post(`/inventory/lots/${lotId}/consume`)
        .set('Cookie', cookieA)
        .send({ quantity: 1.5 })
        .expect(201);
      expect(Number(used.body.lots[0].quantity)).toBe(2.5);

      const entry = await request(app.getHttpServer())
        .post(`/list/${listAId}/entries`)
        .set('Cookie', cookieA)
        .send({ name: 'Jest Bananas', quantity: '2 pcs', inventoryItemId: itemId })
        .expect(201);

      const checked = await request(app.getHttpServer())
        .patch(`/list/entries/${entry.body.id}`)
        .set('Cookie', cookieA)
        .send({ checked: true })
        .expect(200);
      expect(checked.body.checked).toBe(true);
    });
  });

  describe('Receipt Import Safety', () => {
    it('rejects unsupported receipt image contentType (400)', async () => {
      await request(app.getHttpServer())
        .post('/import/receipt-image')
        .set('Cookie', cookieA)
        .send({
          householdId: householdAId,
          filename: 'receipt.pdf',
          contentType: 'application/pdf',
          imageBase64: 'dGVzdA==',
        })
        .expect(400);
    });

    it('parses receipt text, saves price edits, and applies pending lines idempotently without duplicates', async () => {
      const imp = await request(app.getHttpServer())
        .post('/import/receipt')
        .set('Cookie', cookieA)
        .send({
          householdId: householdAId,
          rawText: '2x Jest Oat Milk $4.50\n1x Jest Bread $3.00',
        })
        .expect(201);

      receiptImportId = imp.body.import.id;
      let parsedImport = imp.body.import;
      for (let i = 0; i < 15 && (!parsedImport?.lines || parsedImport.lines.length < 2); i += 1) {
        await new Promise((r) => setTimeout(r, 150));
        const polled = await request(app.getHttpServer())
          .get(`/import?householdId=${householdAId}`)
          .set('Cookie', cookieA)
          .expect(200);
        parsedImport = (polled.body as Array<{ id: string; lines?: unknown[] }>).find(
          (row) => row.id === receiptImportId,
        );
      }
      expect(parsedImport.lines.length).toBe(2);
      const milkLine = parsedImport.lines[0];
      const breadLine = parsedImport.lines[1];
      expect(milkLine.priceCents).toBe(450);
      expect(milkLine.currency).toBe('USD');

      // Edit line 1 price and skip line 2
      const updated = await request(app.getHttpServer())
        .patch(`/import/${receiptImportId}/lines/${milkLine.id}`)
        .set('Cookie', cookieA)
        .send({ priceCents: 499 })
        .expect(200);
      expect(updated.body.priceCents).toBe(499);

      await request(app.getHttpServer())
        .patch(`/import/${receiptImportId}/lines/${breadLine.id}`)
        .set('Cookie', cookieA)
        .send({ status: 'SKIPPED' })
        .expect(200);

      // Apply pending lines (first time)
      const apply1 = await request(app.getHttpServer())
        .post(`/import/${receiptImportId}/apply`)
        .set('Cookie', cookieA)
        .expect(201);
      expect(apply1.body.appliedCount).toBe(1);

      // Retry apply (second time) -> rejects already-applied import (409), zero duplicates
      await request(app.getHttpServer())
        .post(`/import/${receiptImportId}/apply`)
        .set('Cookie', cookieA)
        .expect(409);

      const obsCount = await prisma.priceObservation.count({
        where: { householdId: householdAId },
      });
      expect(obsCount).toBe(1);
    });
  });
});
