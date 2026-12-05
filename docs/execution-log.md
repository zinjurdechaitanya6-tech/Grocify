# Execution & Validation Log

## Step 1 — Requirements and target architecture

- **Defined:** Product scope, target Next.js/React/Tailwind PWA, NestJS API, Prisma/PostgreSQL data layer, Redis/BullMQ jobs, optional FastAPI ingestion, target domain modules, security boundaries, and migration sequence.
- **Documentation:** architecture.md, data-flow.md, and modules.md describe the target separately from the legacy app.
- **Implementation status:** Documentation only at this step.

## Step 2 — Workspace scaffold

- **Reported by Antigravity:** Added npm workspaces for apps/web and apps/api; a Next.js PWA shell; a NestJS health endpoint; an optional FastAPI health stub; PostgreSQL/Redis Compose configuration; environment examples; and setup instructions. The legacy root demo remains on npm start.
- **Install reported:** npm install completed and added 395 packages.
- **Checks independently run here:** API TypeScript build passed; Next.js production build passed; root server and web service worker syntax checks passed; FastAPI source compiled with the Python cache directed to /tmp; Docker Compose config parsed successfully.
- **Build adjustment:** Next.js initially selected a lockfile outside the project as its workspace root. apps/web/next.config.ts now sets outputFileTracingRoot to the project root. The subsequent production build passed without that warning.
- **Runtime checks reported by Antigravity:** GET /health on port 3001 returned HTTP 200 with status ok. GET / on port 3002 returned HTTP 200. The attempt to start a second Next.js server hit EADDRINUSE because a server was already listening on that port. The legacy demo returned HTTP 200 for both / and /api/state on port 3000.
- **Independent reachability:** Requests from this workspace to ports 3000, 3001, and 3002 were refused, so runtime endpoint results above remain Antigravity-reported rather than independently repeated here.

## Step 3 — Prisma schema, migration, and seed

- **Implemented and reported by Antigravity:** Added Prisma Client/CLI, prisma.config.ts, a PostgreSQL schema and initial migration, plus an idempotent seed for the Henderson household. The deprecated package.json Prisma seed configuration was removed.
- **Schema and build checks reported:** Prisma validate, Prisma generate (v6.19.3), API build, and seed TypeScript check passed. During independent review, API build and seed type-check passed. Prisma validation passed when supplied a local placeholder DATABASE_URL; the first attempt without DATABASE_URL failed as expected because the variable was absent.
- **Database setup reported:** Existing containers occupied ports 5432 and 5433. Antigravity started an isolated Compose PostgreSQL container on port 5435 without changing those existing containers.
- **Migration and seed reported:** The initial migration was applied on port 5435 and prisma db seed completed.
- **Seed verification reported:** The database contains household The Hendersons, Jordan (ADMIN), Maya (MEMBER), four pantry items (Avocados, Pasta, Sourdough bread, Whole milk), and three list entries (Bananas, Oat milk, Dish soap).
- **Earlier database attempt:** The pre-existing PostgreSQL instance on port 5432 rejected the example credentials with P1010. No migration or seed was applied to that instance.
- **Review note:** The API must check household membership and same-household ownership for cross-linked records. The schema does not encode every such constraint.
- **Prisma config note:** prisma.config.ts removes the deprecated package.json#prisma seed configuration warning.

## Browser UI checks

Executed via dev-only Playwright headless Chromium (`npm run qa:browser` -> `scripts/browser-qa.mjs`) against `http://localhost:3003` (`apps/web`), `http://localhost:3001` (`apps/api`), and `http://localhost:8000` (`apps/ingest`):

| # | UI check | Status | Notes |
|---|---|---|---|
| 1 | Dashboard KPIs and expiry display | Passed | Verified list/tab counts (`(0 to pick up)`, `Recipes (0)`, `Prices (0)`, `Receipt Import (0)`), `Expired` badge, `Expiry alerts (1)` banner, and `Dismiss` action |
| 2 | Pantry add/edit/use/delete, category filters, and search | Passed | Added Produce/Dairy items, verified category pill & search filtering, `− Use` decrement (`3 -> 2`), `Edit` (`QA Cheese -> QA Cheddar`), and `×` delete |
| 3 | Automatic restock suggestions and toast notifications | Passed | `Running low` badge, automatic `role="status"` success toast (`Restock check queued for QA Apples...`), BullMQ addition of `QA Apples` to `Household List`, and `role="alert"` error toast + `Dismiss` on simulated 500 failure |
| 4 | Shared-list polling across two browser clients | Passed | Two separate `BrowserContext`s: Client A added and checked off `"QA Polled Oats"`; Client B received both updates automatically via 5s visibility-aware polling without reload |
| 5 | Recipe ingredient actions, missing-item addition, and recipe steps | Passed | Created `"QA Apple Porridge"` with 2 ingredients and 2 steps, verified steps rendering and pantry match, clicked `Add 1 missing to list`, and verified `"QA Cinnamon"` in `Household List` |
| 6 | Barcode and receipt capture dialogs | Passed | Mocked `getUserMedia` + `BarcodeDetector` auto-detected `012345678905` -> prefilled `"Whole milk"`; uploaded PNG receipt (no store), edited name to `"QA Browser Milk"` & `Parsed price (cents)` to `499` (`USD`), skipped line 2, applied pending; submitted store receipt (`"QA Fresh Mart"`) with `₹120.00` -> edited to `12500` (`INR`) -> applied and verified both `PriceObservation`s |
| 7 | Offline queue replay and Service Worker cache | Passed | Service Worker registered (`scope=http://localhost:3003/`, `state=activated`); offline mutation queued in IndexedDB (`Offline · 1 queued`), replayed on `online` event (`Online · Synced`), and persisted after reload |

## Independent Step 3 verification after Prisma config update

- **Prisma schema:** prisma validate passed with a local placeholder DATABASE_URL; Prisma loaded prisma.config.ts and showed no deprecation warning. This did not connect to PostgreSQL.
- **Client and API:** prisma generate and the apps/api TypeScript build passed.
- **Seed typing:** The seed TypeScript check passed. Migration, seed execution, and verification of records on port 5435 remain Antigravity-reported because this workspace cannot reach that container.

## 2026-12-04 — Step 4 initial API report (before review fixes)

- **Implemented:**
  - `PrismaModule` / `PrismaService` (`apps/api/src/prisma/`), loading `DATABASE_URL` from local environment (`apps/api/.env`, gitignored; `dotenv/config` in `main.ts`) and `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
  - `AuthModule` (`POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`) with `scryptSync` + `timingSafeEqual` password hashing and HMAC-SHA256 `HttpOnly` cookie / `Bearer` token sessions.
  - `HouseholdsModule` (`/households`, `HouseholdAccessService`), `InventoryModule` (`/inventory`), and `ListsModule` (`/list`) enforcing household membership and verifying that referenced `storeId`, `aisleId`, `inventoryItemId`, `addedByUserId`, and `completedById` belong to the same household.
- **Checks passed:**
  - `npm run build:api` (`tsc -p tsconfig.json`) passed.
  - `GET http://localhost:3001/health` → `200` (`status: "ok"`); preserved legacy demo `GET http://localhost:3000/` → `200`.
  - Validation (`400` on invalid register payload), `/auth/register` (`201` + `HttpOnly` cookie), `/auth/login` (`201`), `/auth/me` (`200`), `/households` create (`201`), cross-household membership denials (`403` for non-member and seeded `seed-household-hendersons`), cross-household `storeId` / `inventoryItemId` / `addedByUserId` rejections (`400`), and `/inventory` + `/list` CRUD all passed against port `5435` PostgreSQL (QA test records cleaned up afterward).
- **Not run in live script:** `POST /households/:householdId/members`, `PATCH/DELETE /households/:householdId/members/:userId`, and `aisleId` cross-household validation (compiled in `HouseholdsService` / `InventoryService`, not exercised in the smoke script), and browser UI tests (still pending).

## Step 4 review fixes and independent build

- **Reviewed:** NestJS auth/session handling, household membership changes, inventory/list DTOs and services, Prisma wiring, and the Antigravity endpoint smoke report.
- **Fixed:** Registration/login responses now return user data only while keeping the session token in the HttpOnly cookie; login/logout return HTTP 200; password hashing uses asynchronous scrypt and password input is length-limited; malformed cookie values no longer throw; a household cannot demote/remove its final admin; list actors cannot claim another member as the creator/completer; update DTOs reject null for non-nullable fields; aisle assignment resolves/validates its store and clearing a store also clears its aisle.
- **Checks run here after these changes:** Prisma validate passed using apps/api local environment configuration; Prisma generate passed; NestJS TypeScript build passed; root server syntax check passed.
- **At the time of this entry:** The endpoint smoke suite predated the review fixes. A follow-up post-review smoke run is recorded below.
- **Documentation updated:** architecture.md, data-flow.md, modules.md, README.md, and this log now describe Step 4 as implemented while keeping the legacy demo and pending browser UI checklist distinct.

## 2026-12-04 — Step 4 API smoke recheck (post-review changes)

- **Build & runtime:** `npm run build:api` passed; restarted `apps/api` on port `3001` against the isolated seeded PostgreSQL on port `5435`. `GET http://localhost:3001/health` → `200`; preserved root demo `GET http://localhost:3000/` → `200`.
- **Checks passed (`ALL_UPDATED_SMOKE_CHECKS_PASSED`):**
  - **Auth & cookies:** `POST /auth/register` (`201`, no `token` in JSON body), `POST /auth/login` (`200`, no `token` in JSON body, sets `HttpOnly` `grocify_session` cookie), `GET /auth/me` (`200` via cookie), `POST /auth/logout`.
  - **Household & last-admin protection:** `POST /households` (`201`), `POST /households/:id/members` (`201`), non-member `403` on `seed-household-hendersons`, and `400`/`409` rejection when attempting to demote or remove the last household `ADMIN`.
  - **Validation & null/empty updates:** `PATCH /inventory/:id` and `PATCH /list/entries/:entryId` with `name: ""` or `name: null` returned `400`.
  - **Aisle/store consistency:** `POST /inventory` with `storeId` + `aisleId` (`201`), `PATCH /inventory/:id` clearing `storeId: null` stayed consistent with `aisleId`, and clearing both `storeId: null, aisleId: null` returned `200`.
  - **List entry attribution & CRUD:** Attributing `addedByUserId` or `completedById` to another member returned `400`; `POST /list/:listId/entries`, `PATCH /list/entries/:entryId` (checked off by member B), `DELETE /list/entries/:entryId`, and `DELETE /inventory/:id` all passed.
  - **Cleanup:** Temporary `QA Household *`, `qa-*` users, and `QA Store *` records removed; seeded `The Hendersons` data preserved.
- **Browser UI checks:** All 7 browser checks remain **Not Run** (Chrome DevTools unavailable).

- **Independent reachability note:** This workspace could not connect to ports 3000 or 3001. The post-review endpoint results above were run in Antigravity’s runtime and were not independently reproduced here.

## 2026-12-04 — Step 5 Next.js PWA connected to NestJS APIs

- **Implemented (`apps/web`):**
  - Typed API client (`src/lib/api.ts`, `src/lib/types.ts`) sending all requests with `credentials: 'include'` and zero client-side token storage (`localStorage`/`sessionStorage`/`document.cookie` verified unused).
  - UI components (`src/components/AuthCard.tsx`, `src/components/PantryPanel.tsx`, `src/components/ListPanel.tsx`, `src/app/page.tsx`) for sign-up/login/logout, household selection & creation, pantry item CRUD & `- Use`, category/search filters, and shared-list CRUD/check-off with loading, empty, and error states.
- **Checks passed (`WEB_AND_SEEDED_API_INTEGRATION_PASSED`):**
  - `npm run build:web` (`next build`) passed cleanly (typecheck + lint + static generation).
  - `apps/web` served `GET http://localhost:3003/` → `200` (port `3002` was occupied by an unrelated `morrow-step10-web-1` container); preserved root demo `GET http://localhost:3000/` → `200`.
  - Seeded household integration (`seed-household-hendersons` via `HttpOnly` cookie): `GET /auth/me`, `GET /inventory` (`4` seeded items), `GET /list` (`3` seeded entries), plus pantry and list-entry `POST`/`PATCH`/`DELETE` all passed; temporary QA user/membership cleaned up.
- **Not Run:** Live browser UI interaction checks (all 7 browser checks remain **Not Run**, Chrome DevTools unavailable).


## Step 5 review — CORS for alternate local web port

- **Finding:** The reported Next.js server ran on port 3003 because 3002 was occupied, while the API example allowed only 3002. API smoke requests do not exercise browser CORS.
- **Fix:** Development API CORS now allows localhost ports 3002 and 3003, plus comma-separated WEB_ORIGIN/WEB_ORIGINS values. The environment example lists both local origins. Production continues to allow only explicitly configured origins.
- **Validation:** Next.js production build passed before this CORS-only API change; the NestJS API build passed after it. Actual browser CORS remains unverified without a browser runtime.

## 2026-12-04 — CORS preflight & credentialed flow check (`Origin: http://localhost:3003`)

- **API restart:** Rebuilt `apps/api` (`npm run build:api`) and restarted on port `3001` with updated CORS config.
- **HTTP header & credentialed checks passed (`CORS_AND_CREDENTIALED_FLOWS_PASSED`):**
  - `OPTIONS /auth/login` (`Origin: http://localhost:3003`, `Access-Control-Request-Method: POST`) → `204`, `Access-Control-Allow-Origin: http://localhost:3003`, `Access-Control-Allow-Credentials: true`.
  - `POST /auth/login` (`Origin: http://localhost:3003`) → `200`, `Access-Control-Allow-Origin: http://localhost:3003`, `Access-Control-Allow-Credentials: true`, sets `HttpOnly` `grocify_session` cookie.
  - `GET /auth/me` (`Origin: http://localhost:3003`, `Cookie`) → `200`, `Access-Control-Allow-Origin: http://localhost:3003`, `Access-Control-Allow-Credentials: true`.
  - `GET /inventory?householdId=seed-household-hendersons` (`Origin: http://localhost:3003`, `Cookie`) → `200` (`4` items), `Access-Control-Allow-Origin: http://localhost:3003`, `Access-Control-Allow-Credentials: true`.
  - `GET /list?householdId=seed-household-hendersons` (`Origin: http://localhost:3003`, `Cookie`) → `200` (`3` entries), `Access-Control-Allow-Origin: http://localhost:3003`, `Access-Control-Allow-Credentials: true`.
  - `GET http://localhost:3003/` → `200`.
  - Temporary QA user/membership cleaned up afterward.
- **Browser UI checks:** Still **Not Run** (all 7 browser UI checks remain `Not Run`; Chrome DevTools unavailable — `DevToolsActivePort` missing).

## 2026-12-04 — InventoryLot, Unit enum, and Decimal quantities migration

- **Schema & migration:**
  - Added `Unit` enum (`PIECE`, `CARTON`, `BAG`, `LOAF`, `PACK`, `BOTTLE`, `BLOCK`, `GRAM`, `KILOGRAM`, `MILLILITER`, `LITER`, `OUNCE`, `POUND`, `OTHER`) and `InventoryLot` (`Decimal(12,3)` `quantity`, `unit`, `expiry`) in `apps/api/prisma/schema.prisma`, keeping `passwordHash`, `Store`/`StoreAisle`, `PriceObservation`, `HouseholdRole` (`ADMIN`/`MEMBER`), and `InventoryItem.threshold` (`Decimal(12,3)`).
  - Applied non-destructive migration `20261204130000_inventory_lots_and_decimal` on port `5435`: backfilled existing `InventoryItem` rows into `InventoryLot` (`lot-<id>`) before dropping `quantity`, `unit`, and `expiry` from `InventoryItem`, preserving all item IDs, list links, and household data.
- **API, seed & docs:**
  - Added `apps/api/src/inventory/unit.util.ts` and updated `InventoryService` to compute aggregate `quantity`, `unit`, `expiry`, and `lots[]` from `InventoryLot` records and update lots transactionally (FEFO consumption on decrement, delta addition on increase, earliest-active-lot expiry edits, unit mapping).
  - Updated `apps/api/prisma/seed.ts` idempotently and documented lot-mapping rules in `docs/data-flow.md`.
- **Checks passed (`LOTS_DECIMAL_AND_LIST_SMOKE_PASSED`):**
  - `prisma validate`, `prisma migrate deploy` (port `5435`), `prisma generate`, and `prisma db seed` (port `5435`) passed.
  - `npm run build:api` and `npm run build:web` passed.
  - Smoke check verified preserved seeded item IDs (`seed-item-milk`, `seed-item-sourdough`), `Decimal(12,3)` precision (`0.3 + 1.0 - 0.4 = 0.9`), FEFO multi-lot consumption, aggregate `quantity`/`unit`/`expiry` edits, and `/list` CRUD on `seed-household-hendersons` (QA records cleaned up).
- **Not Run:** Live browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Mixed-unit safety, custom unit labels, and migration unit-mapping fixes

- **Fixes applied:**
  - Updated `apps/api/prisma/migrations/20261204130000_inventory_lots_and_decimal/migration.sql` so `RecipeIngredient.unit` and `ReceiptLine.unit` map existing unit strings to `"Unit"` before dropping the old columns.
  - Added `InventoryLot.unitLabel` in `schema.prisma` and applied migration `20261204131500_lot_unit_label` on port `5435`.
  - Updated `apps/api/src/inventory/unit.util.ts` and `InventoryService` to validate/preserve custom unit labels (`<= 32` chars, alphanumeric/space/`.-/`), aggregate `quantity` only across lots matching the primary unit, expose `mixedUnits`, and reject ambiguous aggregate `quantity`/`unit` edits (`400`) when an item has mixed-unit lots.
- **Checks passed (`MIXED_UNITS_CUSTOM_LABELS_AND_FEFO_PASSED`):**
  - `prisma validate`, `prisma migrate deploy` (port `5435`), `prisma generate`, `prisma db seed` (port `5435`), `npm run build:api`, and `npm run build:web` passed.
  - Smoke checks verified preserved canonical units (`carton`, `pieces`, `loaf`, `packs`), custom unit validation (`400` on invalid/long labels) and preservation (`bunch`), unit edits (`bunch` → `packs` → `jar`), FEFO decimal consumption (`0.3 + 1.0 - 0.4 = 0.9`), and mixed-unit lot safety (`mixedUnits: true`, primary-unit-only aggregation `0.9 kg` with `500 g` lot present, and `400` on aggregate `quantity`/`unit` edits). QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Immutable 20261204130000 restoration & corrective unit migration

- **Immutable migration restored:** Restored `apps/api/prisma/migrations/20261204130000_inventory_lots_and_decimal/migration.sql` to its exact originally applied SQL; verified SHA-256 checksum matches `_prisma_migrations` on port `5435` (`421bd06d3c658141aa865eb25b762f6f160d8eab7e7b9c0094aeeed4a48d8155`).
- **Corrective migration added:** Created `apps/api/prisma/migrations/20261204133000_normalize_recipe_receipt_units/migration.sql` to idempotently convert `ReceiptLine.unit` and `RecipeIngredient.unit` from string columns to `"Unit"` enum when `udt_name <> 'Unit'` (no-op when already `"Unit"`).
- **Port `5435` (`grocify` DB) state:** `prisma migrate deploy` applied `20261204133000_normalize_recipe_receipt_units`; `prisma migrate status` reported 4 migrations found and `Database schema is up to date!`. Seeded `The Hendersons` data (`4` items with `InventoryLot` records, `3` list entries) remains intact.
- **Temporary DB (`grocify_mig_test`) conversion check:** On an isolated temporary database with `ReceiptLine.unit` and `RecipeIngredient.unit` as `TEXT` holding representative strings (`cartons`, `loaves`, `bunch`, `pieces`, `bags`, `kg`), `prisma migrate deploy` applied `20261204133000_normalize_recipe_receipt_units` and stored `CARTON`, `LOAF`, `OTHER`, `PIECE`, `BAG`, and `KILOGRAM`; temporary DB dropped afterward.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Step 6 BullMQ jobs, Recipes, Prices, and Import workflows

- **Infrastructure:** Started isolated `grocify-redis` container (`redis:7-alpine`) on port `6381` (`REDIS_PORT=6381`, `REDIS_URL="redis://localhost:6381"` in `apps/api/.env`); installed `bullmq` and `ioredis` in `apps/api`.
- **Implemented (`apps/api`):**
  - `RecipesModule` (`/recipes`: `GET /recipes`, `POST /recipes`, `POST /recipes/:id/add-missing`) computing pantry match counts & missing ingredients from `InventoryLot` quantities and adding missing items idempotently.
  - `PricesModule` (`/prices`: `GET /prices`, `POST /prices`) enforcing household membership and same-household `storeId` / `inventoryItemId` checks.
  - `JobsModule` (`/jobs`: `GET /jobs/status`, `POST /jobs/restock`, `POST /jobs/expiry`) with BullMQ queues & workers (`grocify-restock`, `grocify-expiry`, `grocify-receipt`) and graceful direct-execution fallback when Redis is unavailable.
  - `ImportModule` (`/import`: `GET /import`, `POST /import/receipt`, `POST /import/:id/apply`) queuing receipt parsing via BullMQ and transactionally applying reviewed lines to `InventoryItem` + `InventoryLot`.
- **Checks passed (`STEP6_RECIPES_PRICES_IMPORT_AND_BULLMQ_PASSED`):**
  - `npm run build:api` passed.
  - `GET /jobs/status` → `bullmqReady: true`; `POST /jobs/restock` & `POST /jobs/expiry` queued (`queued: true`); BullMQ restock worker added low-stock `Whole milk` (`source: "restock"`).
  - `/recipes` create, dynamic pantry match (`1`), and idempotent `/add-missing` (`addedCount: 1` then `0`) passed.
  - `/prices` create, filter, and cross-household `storeId` rejection (`400`) passed.
  - `/import/receipt` queued (`queued: true`), parsed by BullMQ worker (`PARSED`, `2` lines), and applied via `/import/:id/apply` (`appliedCount: 2`).
- **Database state (`localhost:5435` `grocify`):** `prisma migrate status` reported 4 migrations (`Database schema is up to date!`); `20261204130000_inventory_lots_and_decimal` remained immutable; QA records cleaned up leaving `households=1, items=4, lots=4, listEntries=3`.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Receipt import idempotency & concurrency hardening

- **Implemented (`apps/api/src/import/import.service.ts`):**
  - `apply()` now validates `lineIds` belong to the import (`400` otherwise) and filters strictly to `ReceiptLineStatus.PENDING`, throwing `409 Conflict` (`No pending receipt lines to apply`) on repeat application of confirmed/non-pending lines.
  - Inside `prisma.$transaction`, each line is claimed atomically via `tx.receiptLine.updateMany({ where: { id, receiptImportId, status: PENDING }, data: { status: CONFIRMED } })` before creating the `InventoryItem`, preventing concurrent requests from applying the same line twice; `ReceiptImport.status` is set to `REVIEWED` when partial lines remain or `APPLIED` when none remain.
- **Checks passed (`RECEIPT_IDEMPOTENCY_AND_CONCURRENCY_PASSED`):**
  - `npm run build:api` passed; restarted `apps/api` on port `3001`.
  - Applied line 1 (`201`, `appliedCount: 1`), retried line 1 (`409 Conflict`), fired concurrent `Promise.all` requests on line 2 (`[201, 409]`), and confirmed `2` total inventory items (zero duplicates) and `APPLIED` import status. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Next.js screens for Recipes, Prices, and Receipt Import

- **Implemented (`apps/web`):**
  - Extended `src/lib/types.ts` and `src/lib/api.ts` (all requests use `credentials: 'include'`, zero JS token storage) for `GET /households/:id`, `/recipes`, `/recipes/:id/add-missing`, `/prices`, `/import`, `/import/receipt`, and `/import/:id/apply`.
  - Added responsive panels `src/components/RecipesPanel.tsx`, `src/components/PricesPanel.tsx`, and `src/components/ImportPanel.tsx` with loading, empty, and error states, and wired tab navigation (`Pantry & List`, `Recipes`, `Prices`, `Receipt Import`) in `src/app/page.tsx`.
  - `ImportPanel.tsx` renders checkboxes and the apply action exclusively for `PENDING` receipt lines.
- **Checks passed (`WEB_RECIPES_PRICES_IMPORT_INTEGRATION_PASSED`):**
  - `npm run build:web` passed (compile, typecheck, lint, static pages); verified `localStorage`, `sessionStorage`, and `document.cookie` are not used in `apps/web/src`.
  - `apps/web` served `GET http://localhost:3003/` → `200`; credentialed API integration from `Origin: http://localhost:3003` passed for `/households/:id` stores, `/recipes` create/match/`add-missing`, `/prices` create/list, and `/import/receipt` + pending-only `/import/:id/apply` (`201` then `409` on repeat). QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Prices unit input & currency formatting update

- **Implemented (`apps/web/src/components/PricesPanel.tsx`):**
  - Added a `Unit (e.g. carton)` text input to the price observation form and wired it to `api.createPrice()`.
  - Added `formatPrice(priceCents, currency)` using `Intl.NumberFormat('en-US', { style: 'currency', currency })` with safe fallback instead of hardcoding `$`.
- **Checks passed (`PRICES_UNIT_AND_CURRENCY_SMOKE_PASSED`):**
  - `npm run build:web` passed; restarted `apps/web` on port `3003` (`GET http://localhost:3003/` → `200`).
  - Prices integration smoke check from `Origin: http://localhost:3003` verified `POST /prices` (`currency: "EUR"`, `unit: "bottle"`, `priceCents: 1299`), `GET /prices` filtering, and `Intl.NumberFormat` EUR formatting (`€12.99`). QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Step 7 barcode capture & offline PWA outbox

- **Implemented (`apps/web`):**
  - `src/lib/offline.ts` — IndexedDB (`grocify-offline-v1`) cache (`cache` store) and outbox (`outbox` store) with stable `idempotencyKey` per queued mutation.
  - `src/lib/api.ts` — Offline-aware `mutateWithOutbox()` for pantry and list mutations (`credentials: 'include'`, `X-Idempotency-Key`), plus `flushOutbox()` that preserves queued edits on `401` session expiry instead of discarding them.
  - `src/components/BarcodeModal.tsx` & `src/components/PantryPanel.tsx` — Camera-based barcode scanner (`getUserMedia` + `BarcodeDetector` when supported) with manual barcode code-entry fallback, submitting `barcode` to `POST /inventory`.
  - `src/app/page.tsx` & `src/components/ListPanel.tsx` — Header offline/sync status pill (`Online · Synced`, `Offline · N queued`, `N pending · Sync`, `Syncing…`), `online`/`offline` listeners, and cached offline fallback.
- **Checks passed (`BARCODE_AND_PWA_SHELL_CHECKS_PASSED`):**
  - `npm run build:api` and `npm run build:web` passed; verified `localStorage`, `sessionStorage`, and `document.cookie` are not used in `apps/web/src`.
  - `apps/web` served `GET /`, `/sw.js`, `/manifest.webmanifest`, and `/icon.svg` on port `3003` (`200`).
  - Credentialed `POST /inventory` with `barcode: "012345678905"` and `X-Idempotency-Key` persisted and returned `barcode` in `GET /inventory`, followed by `DELETE /inventory/:id` (`200`). QA records cleaned up.
- **Not Run:** Live browser UI checks for camera `getUserMedia` / `BarcodeDetector`, IndexedDB outbox replay on browser `online` event, and all 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — End-to-end offline idempotency, optimistic state & camera stream fix

- **Implemented:**
  - `apps/api/src/common/idempotency.interceptor.ts` & `app.module.ts` — Global `APP_INTERCEPTOR` deduplicating `POST`/`PATCH`/`DELETE` requests carrying `X-Idempotency-Key` (scoped by `userId:method:url:key`) in Redis (24h TTL, in-memory fallback) with in-flight `409 Conflict` guard. Allowed `X-Idempotency-Key` in `main.ts` CORS `allowedHeaders`.
  - `apps/web/src/lib/offline.ts`, `api.ts`, `app/page.tsx` — Preserved the exact `idempotencyKey` when queuing a failed online mutation; added `applyOutboxToState()` so queued creates, edits, and deletes appear immediately in Pantry/List and reconcile with server state after sync.
  - `apps/web/src/components/BarcodeModal.tsx` — Fixed camera stream attachment by binding `streamRef.current` to `videoRef.current` inside a `useEffect` triggered after `cameraActive` mounts `<video>`.
- **Checks passed (`END_TO_END_IDEMPOTENCY_REPLAY_PASSED`):**
  - `npm run build:api` and `npm run build:web` passed; restarted `apps/api` (port `3001`) and `apps/web` (port `3003`).
  - `OPTIONS /inventory` preflight allowed `X-Idempotency-Key`; duplicate `POST /inventory` and `POST /list/:listId/entries` requests with identical `X-Idempotency-Key` returned the same resource IDs and created only 1 item/entry each. QA records cleaned up.
- **Not Run:** Live browser UI verification of the camera preview/scanner lifecycle, IndexedDB optimistic UI/reconciliation, and all 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Offline coalescing, atomic Redis idempotency & retryable conflict handling

- **Implemented:**
  - `apps/api/src/common/idempotency.interceptor.ts` — Replaced process-local `inFlight` set with atomic Redis `SET key value EX 60 NX` claiming (`PENDING` → `DONE` with 24h TTL, `DEL` on error), returning cached `DONE` response on replay or `409 Conflict` while `PENDING` across API instances.
  - `apps/web/src/lib/offline.ts` — Added `coalesceOutboxMutation()` so `PATCH` on `pending-*` merges into the pending `POST` and `DELETE` on `pending-*` cancels the pending `POST`; updated `applyOutboxToState()` to reflect `checked` on coalesced list creates.
  - `apps/web/src/lib/api.ts` — Updated `flushOutbox()` to preserve queued mutations on retryable `409`/`429`/`5xx` responses (instead of discarding them), and to follow up coalesced `checked: true` list creates with `PATCH /list/entries/:id`.
- **Checks passed (`COALESCE_CREATE_EDIT_DELETE_PASSED`, `ATOMIC_REDIS_IDEMPOTENCY_CONCURRENCY_PASSED`):**
  - `npm run build:api` and `npm run build:web` passed; `apps/api` (port `3001`) and `apps/web` (port `3003`) running.
  - Coalescing unit checks verified pantry & list `create → edit` coalescing, `create → delete` cancellation, and optimistic `checked` state.
  - Concurrent `Promise.all` `POST /inventory` requests with identical `X-Idempotency-Key` produced `[201, 409]`, post-completion replay returned `201`, and PostgreSQL persisted only 1 item. QA records cleaned up.
- **Not Run:** Live browser UI checks (camera preview/scanner lifecycle, IndexedDB replay in Chrome) and all 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Owner-safe Redis idempotency locks & explicit Redis-unavailable handling

- **Implemented (`apps/api/src/common/idempotency.interceptor.ts`):**
  - Each `SET ... EX 60 NX` claim stores `{ state: 'PENDING', token: ownerToken }` with a unique `randomUUID()` owner token.
  - Completion (`MARK_DONE_LUA`) and release (`RELEASE_LOCK_LUA`) execute atomic Redis Lua scripts that compare `GET(key) == expectedPendingRaw` before setting `DONE` or deleting the key, preventing an expired lock's previous owner from overwriting or deleting a new owner's lock.
  - Removed the silent process-local `memoryStore` fallback: when Redis is unavailable, `X-Idempotency-Key` requests fail explicitly with `503 ServiceUnavailableException` (and log a warning), which `flushOutbox()` preserves for retry.
- **Checks passed (`OWNER_SAFE_2INSTANCE_EXPIRED_LOCK_AND_REDIS_503_PASSED`):**
  - `npm run build:api` passed; verified against two live NestJS API instances (`3001` & `3011`) sharing Redis (`6381`) and PostgreSQL (`5435`).
  - Concurrent same-key `POST /inventory` across `3001` and `3011` returned `201,409`; replay on `3011` returned `201`, and PostgreSQL persisted only 1 item. QA records cleaned up, and temporary instance `3011` stopped.
  - Expired-lock simulation confirmed stale `owner-1` `markDone()` and `releaseClaim()` both returned `false` and left `owner-2`'s lock intact.
  - Disconnected Redis check confirmed `ServiceUnavailableException` (`503`) is thrown rather than silently using process-local memory.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Owner-checked Redis lease renewal heartbeat

- **Implemented (`apps/api/src/common/idempotency.interceptor.ts`):**
  - Added `RENEW_LOCK_LUA` (`if GET(key) == expectedPendingRaw then PEXPIRE(key, ttlMs)`) and an interval heartbeat (`IDEMPOTENCY_HEARTBEAT_MS`, default `Math.floor(ttlMs / 3)` = `20s` for `60s` `IDEMPOTENCY_PENDING_TTL_MS`) that keeps the owner's lock valid for long-running requests and clears in `finalize()` (plus stops automatically if ownership is ever lost).
- **Checks passed (`LEASE_HEARTBEAT_2INSTANCE_DELAYED_PASSED`):**
  - `npm run build:api` passed; restarted primary `apps/api` on port `3001`.
  - Booted two NestJS `AppModule` instances (`3012`, `3013`) sharing Redis (`6381`) and PostgreSQL (`5435`) with `IDEMPOTENCY_PENDING_TTL_MS=1000` and `IDEMPOTENCY_HEARTBEAT_MS=250`, and a `2200ms` delayed `POST /inventory` on `3012`.
  - A duplicate `POST /inventory` sent to `3013` at `1350ms` (after the initial `1000ms` TTL would otherwise have expired) returned `409 Conflict` (`midStatus=409`); post-completion replay on `3013` returned cached `201` with matching ID; PostgreSQL recorded `dbCount=1` and `createCalls=1`. QA records cleaned up and test instances closed.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Heartbeat interval validation & clamping against pending TTL

- **Implemented (`apps/api/src/common/idempotency.interceptor.ts`):**
  - Updated `heartbeatMs` getter to clamp any configured `IDEMPOTENCY_HEARTBEAT_MS` exceeding `Math.max(50, Math.floor(pendingTtlMs / 2))` down to that safe half-TTL bound and log a warning.
- **Checks passed (`HEARTBEAT_CLAMP_AND_2INSTANCE_PASSED`):**
  - `npm run build:api` passed; restarted primary `apps/api` on port `3001`.
  - With `IDEMPOTENCY_PENDING_TTL_MS=1000` and `IDEMPOTENCY_HEARTBEAT_MS=1500`, `IdempotencyInterceptor` logged the clamp warning and clamped `heartbeatMs` to `500ms`.
  - Reran the delayed (`2200ms`) two-instance (`3012` vs `3013`) `POST /inventory` check: duplicate at `1350ms` returned `409 Conflict` (`midStatus=409`), post-completion replay returned cached `201`, and PostgreSQL persisted only 1 item (`dbCount=1`, `createCalls=1`). QA records cleaned up and test instances closed.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Usage-based restock forecasting

- **Implemented:**
  - `apps/api/prisma/schema.prisma` & migration `20261204140000_inventory_usage_events` (applied on port `5435`) — Added `InventoryUsageEvent` (`Decimal(12,3)` `quantity`, `Unit`, `unitLabel`, `occurredAt`).
  - `apps/api/src/inventory/forecast.util.ts` — Added `computeItemForecast()` using `Prisma.Decimal` quantities over a 30-day lookback and 3-day depletion horizon, filtering strictly by matching `lotUnitKey` so incompatible units are never combined, with threshold fallback.
  - `apps/api/src/inventory/inventory.service.ts` & `apps/api/src/jobs/jobs.service.ts` — Recorded `InventoryUsageEvent` transactionally on quantity decrement, exposed `forecast` on inventory items, and updated BullMQ `evaluateRestockSuggestions()` to suggest restocks on projected depletion (`source: "forecast"`) or threshold (`source: "restock"`).
  - `apps/web/src/lib/types.ts` & `apps/web/src/components/PantryPanel.tsx` — Added `Restock soon` badge and forecast reason display on pantry rows.
- **Checks passed (`USAGE_FORECAST_AND_UNIT_SAFETY_PASSED`):**
  - `prisma validate`, `prisma migrate deploy` (port `5435`), `prisma generate`, `npm run build:api`, and `npm run build:web` passed; `apps/api` (`3001`) and `apps/web` (`3003`) running.
  - Smoke check verified `InventoryUsageEvent` creation (`2.000 CARTON`), `dailyUsageRate=2`, `daysUntilDepletion=2 <= 3` (`basis: "forecast"`), incompatible `GRAM` event ignored, zero-usage `threshold` fallback, and BullMQ restock job creating a `source: "forecast"` list entry. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Scheduled expiry monitoring & actionable alerts

- **Implemented:**
  - `apps/api/prisma/schema.prisma` & migration `20261204143000_expiry_alerts` (applied on port `5435`) — Added `ExpiryAlert` with unique `(inventoryLotId, alertDate)` constraint for idempotency.
  - `apps/api/src/jobs/jobs.service.ts` & `jobs.controller.ts` — Registered BullMQ recurring `scheduled-expiry-scan` scheduler (`every: 3600000ms`), evaluated active lots across households respecting `NotificationPreference.expiryAlerts` and `expiryLeadDays`, upserted `EXPIRED`/`SOON` alerts idempotently, and resolved cleared lots.
  - `apps/api/src/alerts/` (`AlertsModule`, `AlertsController`, `AlertsService`) & `app.module.ts` — Added `GET /alerts`, `PATCH /alerts/:id/dismiss`, and `POST /alerts/:id/add-to-list` (household-authorized).
  - `apps/web/src/lib/types.ts`, `api.ts`, `app/page.tsx` — Added actionable Expiry Alerts banner with `Add to list` and `Dismiss` actions.
- **Checks passed (`SCHEDULED_EXPIRY_ALERTS_AND_PREFS_PASSED`):**
  - `prisma validate`, `prisma migrate deploy` (port `5435`), `prisma generate`, `npm run build:api`, and `npm run build:web` passed; `apps/api` (`3001`) and `apps/web` (`3003`) running.
  - `GET /jobs/status` confirmed `scheduled-expiry-scan` scheduler registered.
  - Verified `EXPIRED` (`-2d`), `SOON` (`+2d`), and ignored non-expiring (`+10d`, `null`) lots; repeated `POST /jobs/expiry` runs produced zero duplicate alerts; `POST /alerts/:id/add-to-list` created `source: "expiry"` list entry and resolved alert; `PATCH /alerts/:id/dismiss` dismissed alert; `expiryAlerts: false` suppressed new alerts. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Per-user expiry alert preferences & scoping

- **Implemented:**
  - `apps/api/prisma/schema.prisma` & migration `20261204150000_per_user_expiry_alerts` (applied on port `5435`) — Scoped `ExpiryAlert` to `userId` (`@@unique([userId, inventoryLotId, alertDate])`, `@@index([householdId, userId, status, expiry])`).
  - `apps/api/src/jobs/jobs.service.ts` — `evaluateExpiryAlerts()` evaluates each household member against their own `NotificationPreference` (`expiryAlerts`, `expiryLeadDays`), defaulting to `true` and `3` days when no preference row exists, and resolving alerts when disabled or cleared.
  - `apps/api/src/alerts/alerts.service.ts` — `list()` filters by `{ householdId, userId, status: 'ACTIVE' }`; `dismiss()` and `addToList()` enforce `alert.userId === userId` (`403 Forbidden` otherwise).
- **Checks passed (`PER_USER_EXPIRY_PREFS_AND_SCOPING_PASSED`):**
  - `prisma validate`, `prisma migrate deploy` (port `5435`), `prisma generate`, and `npm run build:api` passed; `apps/api` restarted on port `3001`.
  - Verified 4 members in one household: Member 1 (`leadDays=1`) saw `2` alerts, Member 2 (`leadDays=5`) saw `3` alerts, Member 3 (no preference row → default `leadDays=3`) saw `2` alerts, Member 4 (`expiryAlerts=false`) saw `0` alerts.
  - Verified cross-member `dismiss` and `add-to-list` returned `403`, and dismissing Member 1's alert left Member 2's alerts intact. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Pre-migration `ExpiryAlert` audit (`20261204150000_per_user_expiry_alerts`)

- **Audit evidence (`localhost:5435` `grocify` DB):**
  - `ExpiryAlert` was created empty by `20261204143000_expiry_alerts` at 21:20.
  - Between 21:20 and 21:31, the BullMQ `scheduled-expiry-scan` (`every: 3600000ms`) had not yet fired its first 1-hour interval; the only `ExpiryAlert` rows created were for temporary `QA Exp HH *` records, which were cascade-deleted by the test's `finally` cleanup at 21:25.
  - Database query confirmed `Current ExpiryAlerts: []` and `Households: [{"id":"seed-household-hendersons","name":"The Hendersons"}]` (`4` seeded `InventoryLot` rows intact, `1` `NotificationPreference` row for `seed-user-jordan`).
- **Conclusion:** `ExpiryAlert` contained **no real household data** when `20261204150000_per_user_expiry_alerts` executed `DELETE FROM "ExpiryAlert"`, so zero user alert states (`DISMISSED`/`RESOLVED`) were lost. The already-applied migration was left untouched.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Per-user expiry alert preferences API & settings UI

- **Implemented:**
  - `apps/api/src/alerts/alerts.dto.ts`, `alerts.service.ts`, `alerts.controller.ts` — Added authenticated, membership-checked `GET /alerts/preferences?householdId=...` and `PATCH /alerts/preferences` (`expiryAlerts`, `expiryLeadDays` validated as integer `0..30`), defaulting to `{ expiryAlerts: true, expiryLeadDays: 3, isDefault: true }` when absent and re-evaluating household alerts on update.
  - `apps/web/src/lib/types.ts`, `api.ts`, `components/AlertPreferencesPanel.tsx`, `app/page.tsx` — Added responsive **Alert Settings** tab & panel for managing the current user's `expiryAlerts` and `expiryLeadDays` settings with loading, validation, and save feedback states.
- **Checks passed (`ALERT_PREFERENCES_UI_AND_ISOLATION_PASSED`):**
  - `npm run build:api` and `npm run build:web` passed; `apps/api` (`3001`) and `apps/web` (`3003`) running.
  - Verified non-member `GET`/`PATCH /alerts/preferences` returned `403`; `expiryLeadDays: -1` and `31` returned `400`; default read returned `{ expiryAlerts: true, expiryLeadDays: 3, isDefault: true }`.
  - Verified Member 1 (`expiryAlerts: false, leadDays: 1`) saw `0` alerts while Member 2 (`expiryAlerts: true, leadDays: 5`) saw `3` alerts, and each member's `GET /alerts/preferences` remained isolated. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Capture workflows with FastAPI ingest stub (barcode prefill & receipt OCR review)

- **Implemented:**
  - `apps/ingest/app/main.py` — Added `GET /barcode/lookup?code=...` (catalog prefill with `found: false` miss response) and `POST /ocr/receipt` (parses receipt text or extracted printable lines from uploaded base64 payloads). Created `apps/ingest/.venv` and started `uvicorn` on port `8000` (`INGEST_URL="http://localhost:8000"` in `apps/api/.env`, documented in `infra/.env.example`).
  - `apps/api/src/import/` & `main.ts` — Added household-authorized `GET /import/barcode`, `POST /import/receipt-image` (validated content types & 8 MB JSON body limit, calling `INGEST_URL` with graceful fallback), and `PATCH /import/:id/lines/:lineId` for OCR line review (`parsedName`, `quantity`, `SKIPPED`), preserving pending-only `POST /import/:id/apply`.
  - `apps/web/src/components/BarcodeModal.tsx`, `ImportPanel.tsx`, `lib/types.ts`, `lib/api.ts` — Added barcode lookup & prefill (with manual fallback), receipt image upload (`<= 5 MB`), and `Skip` review control on `PENDING` lines.
- **Checks passed (`CAPTURE_WORKFLOWS_INGEST_AND_REVIEW_PASSED`):**
  - `python3 -m py_compile apps/ingest/app/main.py`, `npm run build:api`, and `npm run build:web` passed; `apps/ingest` (`8000`), `apps/api` (`3001`), and `apps/web` (`3003`) running.
  - Verified `GET http://localhost:8000/health` (`ok`), non-member `403` on `/import/barcode` & `/import/receipt-image`, barcode lookup hit (`012345678905` → `Whole milk`) & miss (`found: false`), receipt upload OCR parsing (`2` `PENDING` lines), line edit + `SKIPPED` review, pending-only apply (`appliedCount: 1`), and `409` on repeat apply. QA records cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).

## 2026-12-04 — Real image-to-text OCR (macOS Vision) & editable receipt review UI

- **Implemented:**
  - `apps/ingest/app/ocr_vision.swift` (compiled to gitignored `apps/ingest/app/ocr_vision`) & `apps/ingest/app/main.py` — Replaced byte-scanning with actual image-to-text OCR via Apple Vision `VNRecognizeTextRequest` (with `tesseract` CLI fallback for Linux/Docker); increased ingest OCR timeout in `apps/api/src/import/import.service.ts` to `20000ms` to accommodate Vision cold-start.
  - `apps/web/src/components/ImportPanel.tsx` — Added inline editable `parsedName` and `quantity` inputs with a `Save` action on `PENDING` lines, while preserving manual text entry, image upload, `Skip`, and pending-only `Apply`.
- **Checks passed (`REAL_PNG_VISION_OCR_REVIEW_AND_APPLY_PASSED`):**
  - `python3 -m py_compile apps/ingest/app/main.py`, `npm run build:api`, and `npm run build:web` passed; `apps/ingest` (`8000`), `apps/api` (`3001`), and `apps/web` (`3003`) running.
  - Generated a real PNG fixture (`"2x Whole milk\n1x Sourdough bread"`), uploaded via `POST /import/receipt-image` (`image/png`), confirmed `ingestUsed: true`, `PARSED` status, and 2 OCR lines (`2x Whole milk`, `1x Sourdough bread`).
  - Edited line 1 to `"QA Organic Milk"` (`quantity: 3.5`), skipped line 2 (`SKIPPED`), applied only `PENDING` lines (`appliedCount: 1`), confirmed `409` on repeat apply, and verified pantry inventory held `"QA Organic Milk"` (`3.5`). QA records and temp PNG cleaned up.
- **Not Run:** All 7 browser UI checks remain **Not Run** (Chrome DevTools unavailable).


## Reproducible OCR Setup (macOS Vision + Linux/Docker Tesseract)

- **Changes Made**:
  - Added [`apps/ingest/Dockerfile`](../apps/ingest/Dockerfile) (`python:3.11-slim` + `tesseract-ocr`) and [`apps/ingest/.dockerignore`](../apps/ingest/.dockerignore) (excluding `.venv/`, `__pycache__/`, `*.pyc`, and macOS binary `app/ocr_vision` so Linux containers execute `tesseract`).
  - Added [`apps/ingest/scripts/setup.sh`](../apps/ingest/scripts/setup.sh) to create `.venv`, install `requirements.txt`, compile `app/ocr_vision.swift` on macOS (`Darwin`), and check for `tesseract` on Linux.
  - Pinned `fastapi==0.128.8` and `uvicorn[standard]==0.39.0` in [`apps/ingest/requirements.txt`](../apps/ingest/requirements.txt) after reproducing a telemetry `TypeError` (`get_logger()` argument mismatch in `fastapi 0.165.1`) inside the Linux container.
  - Added an optional `ingest` service (`profiles: ["ingest"]`, `${INGEST_PORT:-8000}:8000`) to [`infra/docker-compose.yml`](../infra/docker-compose.yml) and updated [`apps/ingest/README.md`](../apps/ingest/README.md) with macOS Vision, Linux Tesseract, and Docker Compose instructions.
- **Verification**:
  - Built `grocify-ingest:test` with `docker build -t grocify-ingest:test apps/ingest` (exit `0`).
  - Started temporary Linux container `grocify-ingest-linux-test` on port `8010`:
    - `GET http://localhost:8010/health` -> `200 {"status":"ok","service":"grocify-ingest"}`
    - `POST http://localhost:8010/ocr/receipt` with raw base64 PNG fixture (`"2x Whole milk\n1x Sourdough bread"`) -> `200 {"status":"ok","rawText":"2x Whole milk\n1x Sourdough bread","lines":[{"rawLabel":"2x Whole milk","parsedName":"Whole milk","quantity":2.0,"unit":"PIECE"},{"rawLabel":"1x Sourdough bread","parsedName":"Sourdough bread","quantity":1.0,"unit":"PIECE"}]}`
  - Cleaned up temporary container, `grocify-ingest:test` image, and `/tmp/grocify_linux_ocr_fixture.png`.
  - `npm run build:api` and `npm run build:web` both exited `0`.
- **Browser UI Checks**:
  - All seven browser UI checks remain **Not Run**.


## Documentation Update (`README.md` and `docs/architecture.md`)

- **Changes Made**:
  - Updated [`README.md`](../README.md) to document the implemented Next.js 15 PWA (`apps/web`), NestJS 11/Prisma API (`apps/api`), PostgreSQL + Redis/BullMQ (`infra/docker-compose.yml`), and optional FastAPI OCR/barcode service (`apps/ingest` with macOS Vision and Linux/Docker Tesseract).
  - Updated setup commands in [`README.md`](../README.md) to use `infra/.env.example` (copied to `infra/.env` and `apps/api/.env`), `docker compose --env-file infra/.env -f infra/docker-compose.yml up -d`, `docker compose --env-file infra/.env -f infra/docker-compose.yml --profile ingest up -d --build ingest`, `sh apps/ingest/scripts/setup.sh`, `npm --workspace=apps/api run prisma:{validate,generate,migrate,seed}`, and `npm run {build:api,build:web,dev:api,dev:web}`.
  - Updated [`docs/architecture.md`](../docs/architecture.md) to reflect the implemented stack, all active API modules (`health`, `auth`, `households`, `inventory`, `lists`, `recipes`, `prices`, `import`, `alerts`, `jobs`), offline IndexedDB outbox + Redis idempotency lease renewal, BullMQ scheduled expiry monitoring, and portable ingest OCR.
- **Command Verification**:
  - `npm --workspace=apps/api run prisma:validate` -> exited `0` (`The schema at prisma/schema.prisma is valid`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml config --services` -> exited `0` (`postgres`, `redis`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml --profile ingest config --services` -> exited `0` (`ingest`, `postgres`, `redis`).
  - Verified presence and permissions of `apps/ingest/scripts/setup.sh`, `infra/.env.example`, and `infra/docker-compose.yml`, plus all referenced npm scripts in `package.json` and `apps/api/package.json`.
- **Browser UI Checks**:
  - All seven browser UI checks remain **Not Run**.


## Documentation Review (`docs/architecture.md` & `README.md`)

- **Corrections in [`docs/architecture.md`](../docs/architecture.md)**:
  - **Prisma enum**: Updated household member roles from `OWNER`/`MEMBER` to match `HouseholdRole` (`ADMIN`, `MEMBER`) in `apps/api/prisma/schema.prisma`.
  - **`unit.util.ts`**: Clarified that `unit.util.ts` normalizes `Unit` enum values and custom `unitLabel` strings (`lotUnitKey`, `parseUnitWithLabel`, `formatLotUnit`) without combining incompatible units (no cross-unit arithmetic conversion).
  - **Household routes**: Replaced mention of invitations with the actual `HouseholdsController` endpoints (`GET /households`, `POST /households`, `GET /households/:householdId`, `POST /households/:householdId/members`, `PATCH/DELETE /households/:householdId/members/:userId`) and `ADMIN`/`MEMBER` role checks.
  - **BullMQ scheduler & alerts**: Documented `JobsService`'s three queues/workers (`grocify-restock`, `grocify-expiry`, `grocify-receipt`), the hourly `scheduled-expiry-scan` scheduler (`upsertJobScheduler('scheduled-expiry-scan', { every: 3_600_000 }, { name: 'evaluate-all-expiry' })`, which requires Redis), direct-execution fallback only for manually triggered jobs (`enqueueRestock`, `enqueueExpiry`, `enqueueReceiptImport`), and alert deduplication per user/lot/date.
- **README Setup Recheck**:
  - `npm --workspace=apps/api run prisma:validate` -> exited `0` (`The schema at prisma/schema.prisma is valid`).
  - `test -x apps/ingest/scripts/setup.sh && test -f infra/.env.example && test -f infra/docker-compose.yml` -> `FILES_OK` (exit `0`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml config --services` -> `postgres`, `redis` (exit `0`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml --profile ingest config --services` -> `ingest`, `postgres`, `redis` (exit `0`).
- **Browser UI Checks**:
  - All seven browser UI checks remain **Not Run**.


## Automatic Shared-List Refresh (`apps/web`)

- **Changes Made**:
  - Added `saveHouseholdListsCache()` in [`apps/web/src/lib/offline.ts`](../apps/web/src/lib/offline.ts) so background list refreshes update cached `lists` in IndexedDB while preserving cached `items`.
  - Added `refreshSharedLists()` and a visibility-aware polling `useEffect` (`LIST_POLL_INTERVAL_MS = 5000`) in [`apps/web/src/app/page.tsx`](../apps/web/src/app/page.tsx):
    - Polls `api.listGroceryLists(selectedHouseholdId)` only when authenticated (`me`), a household is selected, `isOnline` is `true`, and `document.visibilityState === 'visible'`.
    - Reconciles fetched server lists with `listOutbox()` via `applyOutboxToState()` so pending IndexedDB outbox mutations are preserved, and guards against overlapping or stale-household responses via `listPollInFlightRef` and `activeHouseholdRef`.
    - Cleans up `setInterval` and the `visibilitychange` listener on household, online-status, auth, or unmount changes.
- **Verification**:
  - `npm run build:api && npm run build:web` exited `0`.
  - Two-client API sync & reconciliation check against `http://localhost:3001`:
    - Registered two users (`Member A`, `Member B`), created a shared household, and added `Member B` via `POST /households/:householdId/members`.
    - `Member A` added `"QA Sync Apples"` (`POST /list/:listId/entries`) -> `Member B` polled `GET /list?householdId=...` and observed `"QA Sync Apples"` (`checked: false`).
    - Reconciled `Member B`'s server list response with a pending `POST` outbox mutation (`"QA Offline Bananas"`) via `applyOutboxToState()` -> both the server entry and `"pending-outbox-1"` were preserved (`hasServerEntry: true`, `hasPendingEntry: true`).
    - `Member A` checked off the entry (`PATCH /list/entries/:entryId` with `checked: true`) -> `Member B` polled `GET /list?householdId=...` and observed `checkedByB: true`.
    - Deleted the test entry afterward.
- **Browser UI Checks**:
  - All seven browser UI checks remain **Not Run**.


## Browser UI QA Run (Playwright)

- **Setup**:
  - Added dev-only `"qa:browser": "node scripts/browser-qa.mjs"` to [`package.json`](../package.json) using existing `devDependencies.playwright` (`^1.65.2`) and cached Chromium (`~/Library/Caches/ms-playwright/chromium-1255`); production dependencies were unchanged.
  - Added [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs) covering all 7 browser UI flows against `http://localhost:3003`, `http://localhost:3001`, and `http://localhost:8000`, using `getUserMedia`/`BarcodeDetector` mocks for camera barcode capture and Playwright `setOffline(true/false)` + `offline`/`online` events for offline queue replay.
- **Results**:
  - **Flow 1 (Dashboard KPIs and expiry display): Passed** — Verified list/tab counts, `Expired` badge, `Expiry alerts (1)` banner, and `Dismiss` action.
  - **Flow 2 (Pantry add/edit/use/delete, category filters, search): Passed** — Added Produce/Dairy items, verified category pill & search filtering, `− Use` decrement (`3 -> 2`), `Edit`, and `×` delete.
  - **Flow 3 (Automatic restock suggestions and toast notifications): Passed** — The follow-up run verified the `Running low` badge, accessible success toast, BullMQ restock suggestion in `Household List`, and accessible error toast with dismissal; see “Flow 3 Restock Toast & QA Cleanup” below.
  - **Flow 4 (Shared-list polling across two browser clients): Passed** — Client A added and checked off `"QA Polled Oats"`; Client B received both updates automatically via 5s polling without reload.
  - **Flow 5 (Recipe ingredient actions, missing-item addition, steps): Passed** — Created `"QA Apple Porridge"` with 2 ingredients and 2 steps, verified steps and pantry match, clicked `Add 1 missing to list`, and confirmed `"QA Cinnamon"` in `Household List`.
  - **Flow 6 (Barcode and receipt capture dialogs): Passed** — Mocked camera/`BarcodeDetector` prefilled `"Whole milk"` from `012345678905` and saved to pantry; uploaded real PNG receipt, Vision OCR parsed 2 lines, edited line 1 to `"QA Browser Milk"`, skipped line 2, and applied pending line.
  - **Flow 7 (Offline queue replay and Service Worker cache): Passed** — Service Worker registered (`scope=http://localhost:3003/`, `state=activated`); offline mutation queued (`Offline · 1 queued`), replayed on reconnect (`Online · Synced`), and persisted after reload.


## Flow 3 Restock Toast & QA Cleanup

- **Changes Made**:
  - Added `triggerRestock(householdId)` (`POST /jobs/restock?householdId=...`) in [`apps/web/src/lib/api.ts`](../apps/web/src/lib/api.ts).
  - Added accessible restock success/error toast notifications (`role="status"` / `aria-live="polite"` on success, `role="alert"` / `aria-live="assertive"` on error, auto-dismiss + `Dismiss` button), automatic restock check when `− Use` drops an item to `<= threshold`, and a `Check restocks` button in [`apps/web/src/components/PantryPanel.tsx`](../apps/web/src/components/PantryPanel.tsx).
  - Added `finally` cleanup in [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs) targeting only the current run's household ID and the two exact QA user emails via Prisma, plus `QA_FLOW` filtering.
- **Verification**:
  - Removed leftovers from prior failed runs (`BEFORE: {"userCount":15,"householdCount":7}` -> `AFTER: {"remainingUsers":0,"remainingHouseholds":0}`).
  - Rebuilt `apps/web` (`npm run build:web` exited `0`) and restarted `apps/web` on port `3003`.
  - Ran `QA_FLOW=3 npm run qa:browser` -> **Passed** (`Running low` badge, automatic `role="status"` success toast, BullMQ addition of `QA Apples` to `Household List`, and `role="alert"` error toast + `Dismiss` on simulated 500 failure).
  - Verified post-run PostgreSQL cleanup: `{"remainingUsers":0,"remainingHouseholds":0}`. Other 6 browser check results were left unchanged.
  - Independent rerun in the restricted review environment could not launch Chromium (`bootstrap_check_in ... Permission denied`); no browser flow ran in that attempt.


## Complete Browser UI QA Suite Run (`npm run qa:browser`)

- **Command**: `npm run qa:browser` (`scripts/browser-qa.mjs`) against `http://localhost:3003` (`apps/web`), `http://localhost:3001` (`apps/api`), and `http://localhost:8000` (`apps/ingest`), with zero `QA_FLOW` filter.
- **Results (7/7 Passed, 0 Failures)**:
  - **Flow 1 (Dashboard KPIs and expiry display): Passed** — Verified list/tab counts (`(0 to pick up)`, `Recipes (0)`, `Prices (0)`, `Receipt Import (0)`), `Expired` badge, `Expiry alerts (1)` banner, and `Dismiss` action.
  - **Flow 2 (Pantry add/edit/use/delete, category filters, search): Passed** — Added Produce/Dairy items, verified category pill & search filtering, `− Use` decrement (`3 -> 2`), `Edit` (`QA Cheese -> QA Cheddar`), and `×` delete.
  - **Flow 3 (Automatic restock suggestions and toast notifications): Passed** — Verified `Running low` badge, automatic `role="status"` success toast (`"Restock check queued for QA Apples — low-stock suggestions will update your shopping list. Dismiss"`), BullMQ addition of `QA Apples` to `Household List`, and `role="alert"` error toast + `Dismiss` on simulated `500` failure.
  - **Flow 4 (Shared-list polling across two browser clients): Passed** — Client A added and checked off `"QA Polled Oats"`; Client B received both updates automatically via 5s visibility-aware polling without reload.
  - **Flow 5 (Recipe ingredient actions, missing-item addition, steps): Passed** — Created `"QA Apple Porridge"` with 2 ingredients and 2 steps, verified steps rendering and pantry match, clicked `Add 1 missing to list`, and confirmed `"QA Cinnamon"` in `Household List`.
  - **Flow 6 (Barcode and receipt capture dialogs): Passed** — Mocked camera/`BarcodeDetector` auto-detected `012345678905` -> prefilled `"Whole milk"` -> saved to pantry; uploaded real PNG receipt, Vision OCR parsed 2 lines, edited line 1 to `"QA Browser Milk"`, skipped line 2, and applied pending line.
  - **Flow 7 (Offline queue replay and Service Worker cache): Passed** — Service Worker registered (`scope=http://localhost:3003/`, `state=activated`); offline mutation queued in IndexedDB (`Offline · 1 queued`), replayed on `online` event (`Online · Synced`), and persisted after reload.
- **Cleanup**: `finally` block deleted only the run's household ID and exact QA user emails (`deletedHouseholds=1`, `deletedUsers=2`).


## Final Release-Readiness Review

- **Builds & Browser QA**:
  - `npm run build:api` (`tsc -p tsconfig.json`) -> exited `0`.
  - `npm run build:web` (`next build`) -> exited `0`.
  - `npm run qa:browser` (`scripts/browser-qa.mjs`) -> **7/7 Passed, 0 Failures**; cleanup deleted `deletedHouseholds=1, deletedUsers=2`.
- **Documentation Audit**:
  - Reviewed [`README.md`](../README.md) and [`docs/execution-log.md`](../docs/execution-log.md): `README.md` setup commands and stack descriptions match the current implementation; the `## Browser UI checks` table in `docs/execution-log.md` reflects all 7 flows as `Passed` (earlier `Not Run` lines in the log are historical step records).
- **Remaining Gaps**:
  - **Auth rate limiting (historical status at this review)**: `/auth/*` and `/import/*` had not yet been rate limited at the time of this release-readiness entry; the implementation and follow-up verification are recorded below.
  - **Mocked browser hardware/failure paths**: Flow 6 mocked `navigator.mediaDevices.getUserMedia` + `BarcodeDetector`, Flow 3 simulated the `500` restock failure via `page.route()`, and Flow 7 simulated offline/online transitions via Playwright `setOffline` and DOM events.
  - **Legacy root demo**: `server.js` (`npm start` on port `3000`) remains preserved alongside `apps/`.


## Rate Limiting (`auth` and `import` endpoints)

- **Implementation**:
  - Added [`apps/api/src/common/rate-limit.guard.ts`](../apps/api/src/common/rate-limit.guard.ts) and [`apps/api/src/common/rate-limit.module.ts`](../apps/api/src/common/rate-limit.module.ts) (`@Global()`) imported in [`apps/api/src/app.module.ts`](../apps/api/src/app.module.ts).
  - Applied `@RateLimit('auth')` + `@UseGuards(RateLimitGuard)` on [`apps/api/src/auth/auth.controller.ts`](../apps/api/src/auth/auth.controller.ts) (keyed by client IP / `X-Forwarded-For`), and `@RateLimit('import')` + `@UseGuards(AuthGuard, RateLimitGuard)` on [`apps/api/src/import/import.controller.ts`](../apps/api/src/import/import.controller.ts) (keyed by `user:<id>` after `AuthGuard`, with IP fallback).
  - Uses an atomic Redis Lua fixed-window counter (`INCR` + `PEXPIRE` + `PTTL`) via `REDIS_URL` for multi-instance consistency, with an in-memory fallback when Redis is unavailable.
  - Emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers on all responses, and `Retry-After` + HTTP `429` (`{ statusCode: 429, error: "Too Many Requests", message, scope, retryAfterSeconds, retryAfterMs }`) when exceeded.
- **Configuration ([`infra/.env.example`](../infra/.env.example))**:
  - `RATE_LIMIT_AUTH_MAX=20`, `RATE_LIMIT_AUTH_WINDOW_MS=60000`
  - `RATE_LIMIT_IMPORT_MAX=20`, `RATE_LIMIT_IMPORT_WINDOW_MS=60000`
  - Optional `RATE_LIMIT_ENABLED=false` kill switch (enabled by default).
- **Focused Multi-Instance Checks (ports `3011` & `3012` sharing Redis `6381`, `npm run build:api` exited `0`)**:
  - **Auth (`RATE_LIMIT_AUTH_MAX=3`, `RATE_LIMIT_AUTH_WINDOW_MS=1500`)**: Requests across `3011` -> `3012` -> `3011` returned `201` (`remaining=2`), `200` (`remaining=1`), `200` (`remaining=0`); 4th request on `3012` returned `429` with `Retry-After: 2` and `retryAfterMs: 1404`; after `1600ms` reset, 5th request on `3011` returned `200` (`remaining=2`).
  - **Import (`RATE_LIMIT_IMPORT_MAX=2`, `RATE_LIMIT_IMPORT_WINDOW_MS=1500`)**: Requests across `3011` -> `3012` returned `200` (`remaining=1`), `200` (`remaining=0`); 3rd request on `3011` returned `429` with `Retry-After: 2` and `retryAfterMs: 1485`; after `1600ms` reset, 4th request on `3012` returned `200` (`remaining=1`).
  - Cleaned up temporary test user, household, and `ratelimit:*` Redis keys afterward.


## Rate Limiter Hardening (Strict Redis 503 & Trusted Proxy IP)

- **Behavior Verified in [`apps/api/src/common/rate-limit.guard.ts`](../apps/api/src/common/rate-limit.guard.ts) & [`apps/api/src/main.ts`](../apps/api/src/main.ts)**:
  - Removed process-local counter fallback: when Redis is disconnected or `eval()` fails, `RateLimitGuard` throws `ServiceUnavailableException` (`503`, `"Rate limit store (Redis) is unavailable; request limits cannot be enforced safely"`).
  - Client IP resolution uses `req.ip || req.socket?.remoteAddress` instead of reading `X-Forwarded-For` directly; `main.ts` only enables Express `trust proxy` when `TRUST_PROXY` (`true`, `1`, or positive hop count) is explicitly configured (documented in [`infra/.env.example`](../infra/.env.example)).
- **Build & Focused Checks**:
  - `npm run build:api` (`tsc -p tsconfig.json`) exited `0`.
  - **Redis unavailable (port `3013`, `REDIS_URL=redis://localhost:6399`)**: `POST /auth/login` -> `503 Service Unavailable` (`"Rate limit store (Redis) is unavailable; request limits cannot be enforced safely"`).
  - **Spoofed `X-Forwarded-For` + shared auth limit (ports `3011` & `3012`, `RATE_LIMIT_AUTH_MAX=2`, `RATE_LIMIT_AUTH_WINDOW_MS=2000`, `TRUST_PROXY=""`)**: Requests with `X-Forwarded-For` set to `1.1.1.1` (`3011`) -> `201` (`remaining=1`), `2.2.2.2` (`3012`) -> `200` (`remaining=0`), `3.3.3.3` (`3011`) -> `429` (`Retry-After: 2`, `retryAfterMs: 1933`); after `2100ms` reset, `4.4.4.4` (`3012`) -> `200` (`remaining=1`).
  - **Shared import limit (ports `3011` & `3012`, `RATE_LIMIT_IMPORT_MAX=2`, `RATE_LIMIT_IMPORT_WINDOW_MS=2000`)**: `3011` -> `200` (`remaining=1`), `3012` -> `200` (`remaining=0`), `3011` -> `429` (`Retry-After: 2`), and after `2100ms` reset, `3012` -> `200` (`remaining=1`).
  - Cleaned up temporary test user, household, and `ratelimit:*` Redis keys afterward.


## Rate Limiter Redis Recovery

- **Changes Made ([`apps/api/src/common/rate-limit.guard.ts`](../apps/api/src/common/rate-limit.guard.ts))**:
  - Enabled bounded `IORedis` reconnection (`retryStrategy: (times) => Math.min(times * 250, 2000)`, `enableOfflineQueue: false`, `connectTimeout: 1000`) and single-flight `ensureConnected()` (500ms cooldown) so `RateLimitGuard` recovers automatically when Redis becomes reachable after either startup failure or a mid-run outage, while continuing to return `503` (never falling back to local counters) until `redis.status === 'ready'`.
- **Verification**:
  - `npm run build:api` (`tsc -p tsconfig.json`) exited `0`.
  - **Mid-run & startup-down Redis recovery check (`RATE_LIMIT_AUTH_MAX=2`, `RATE_LIMIT_AUTH_WINDOW_MS=2000`)**:
    - Baseline on port `3014`: `POST /auth/login` -> `401` (`X-RateLimit-Remaining: 1`).
    - Stopped `grocify-redis` (`docker stop grocify-redis`): mid-run instance (`3014`) returned `503` (`"Rate limit store (Redis) is unavailable; request limits cannot be enforced safely"`); newly booted instance (`3015`, started while Redis was offline) also returned `503`.
    - Restored `grocify-redis` (`docker start grocify-redis`) without restarting `3014` or `3015`:
      - Port `3014` recovered automatically: `401` (`remaining=1`) -> `401` (`remaining=0`) -> `429` (`Retry-After: 2`).
      - Port `3015` (booted while Redis was offline) recovered automatically after window reset: `401` (`remaining=1`) -> `401` (`remaining=0`) -> `429` (`Retry-After: 2`).
    - Cleaned up `ratelimit:*` Redis keys afterward.


## Post-Rate-Limit Full Stack Verification (`apps/api`, `apps/web`, `apps/ingest`)

- **Fixes Applied During Pass**:
  - Increased OCR timeout from `20000ms` to `35000ms` in [`apps/api/src/import/import.service.ts`](../apps/api/src/import/import.service.ts) and from `20s` to `30s` in [`apps/ingest/app/main.py`](../apps/ingest/app/main.py) to avoid premature aborts during Apple Vision OCR under load.
  - Scoped `@RateLimit('import')` in [`apps/api/src/import/import.controller.ts`](../apps/api/src/import/import.controller.ts) to the five action handlers (`GET /import/barcode`, `POST /import/receipt`, `POST /import/receipt-image`, `PATCH /import/:id/lines/:lineId`, `POST /import/:id/apply`) so passive `GET /import` refreshes in `loadHouseholdData()` do not exhaust the import quota.
  - Updated Flow 6 in [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs) to match `'PARSED'` with `{ exact: true }` (`timeout: 35000`).
- **Checks Run in This Pass**:
  - `npm run build:web` (`next build`) -> exited `0`; restarted `apps/web` on port `3003`.
  - `npm run build:api` (`tsc -p tsconfig.json`) -> exited `0`; restarted `apps/api` on port `3001` and `apps/ingest` on port `8000` (with Apple Vision access).
  - `npm run qa:browser` (`scripts/browser-qa.mjs`) -> **7/7 Flows Passed, 0 Failures** (Dashboard KPIs/expiry, Pantry CRUD/filters/search, Restock suggestions + `role="status"`/`role="alert"` toasts, Two-client 5s shared-list polling, Recipe matching/steps/missing-item add, Barcode camera + real PNG Vision OCR receipt capture/apply, and Service Worker + IndexedDB offline queue replay).
  - **Cleanup**: `[Cleanup] deletedHouseholds=1, deletedUsers=2`.


## Post-Scoping Rate-Limit & Redis Recovery Recheck (Two API Instances)

- **Setup**: Two compiled API instances (`dist/main.js` on ports `3011` and `3012`) sharing Redis (`6381`) with `RATE_LIMIT_AUTH_MAX=3`, `RATE_LIMIT_AUTH_WINDOW_MS=1500`, `RATE_LIMIT_IMPORT_MAX=2`, `RATE_LIMIT_IMPORT_WINDOW_MS=1500`.
- **Results**:
  - **Auth shared limit**: `3011` (`POST /auth/register` -> `201`, `rem=2`) -> `3012` (`POST /auth/login` -> `200`, `rem=1`) -> `3011` (`200`, `rem=0`) -> `3012` (`429`, `Retry-After: 2`); after `1600ms` reset, `3011` returned `200` (`rem=2`).
  - **`GET /import` vs `POST /import/receipt`**: 5 alternating `GET /import?householdId=...` requests across `3011`/`3012` all returned `200` with `X-RateLimit-Remaining: null` (did not consume import quota); `POST /import/receipt` across `3011` (`201`, `rem=1`) -> `3012` (`201`, `rem=0`) -> `3011` (`429`, `Retry-After: 2`), and after `1600ms` reset, `3012` returned `201` (`rem=1`).
  - **Redis outage & automatic recovery**: `docker stop grocify-redis` -> `POST /auth/login` on `3011` returned `503`; `docker start grocify-redis` without restarting `3011`/`3012` -> recovered automatically (`3011` `200` `rem=2` -> `3012` `200` `rem=1` -> `3011` `200` `rem=0` -> `3012` `429` `Retry-After: 2`).
- **Cleanup**: `deletedHouseholds=1`, `deletedUsers=1`, `deletedRedisKeys=1`, `remainingRedisKeys=0`.


## `TRUST_PROXY=1` Reverse Proxy Rate-Limit Check *(Superseded)*

> **Superseded:** Replaced by the reproducible socket-level check in [`scripts/trust-proxy-check.mjs`](../scripts/trust-proxy-check.mjs) (`npm run qa:proxy`) below, which derives client IPs directly from `req.socket.remoteAddress` and isolates Redis keys to dedicated DB `15`.

- **Proxy Setup**:
  - Two compiled API instances (`dist/main.js` on ports `3011` and `3012`) running with `TRUST_PROXY=1`, `RATE_LIMIT_AUTH_MAX=2`, `RATE_LIMIT_AUTH_WINDOW_MS=2000` sharing Redis (`6381`).
  - Local Node `http` reverse proxy on `127.0.0.1:3020` round-robining across `[3011, 3012]` and appending the proxy-observed client IP to `X-Forwarded-For` (`<caller_xff>, <proxy_client_ip>`).
- **Results**:
  - **Client A (`203.0.113.10`) with spoofed caller `X-Forwarded-For` headers**:
    - Req 1 (`3011`, caller `X-Forwarded-For: 1.1.1.1`) -> `401` (`X-RateLimit-Remaining: 1`)
    - Req 2 (`3012`, caller `X-Forwarded-For: 2.2.2.2`) -> `401` (`X-RateLimit-Remaining: 0`)
    - Req 3 (`3011`, caller `X-Forwarded-For: 3.3.3.3`) -> `429` (`Retry-After: 2`)
  - **Client B (`203.0.113.20`) while Client A was limited**:
    - Req 4 (`3012`, caller `X-Forwarded-For: 1.1.1.1`) -> `401` (`X-RateLimit-Remaining: 1`)
  - **Redis key inspection**: `activeKeys` were `["ratelimit:auth:ip:203.0.113.10", "ratelimit:auth:ip:203.0.113.20"]` (no keys created for spoofed `1.1.1.1`, `2.2.2.2`, or `3.3.3.3`).
- **Cleanup**: Deleted all `ratelimit:*` Redis keys (`remainingKeysCount: 0`); no database records were created.


## Reproducible Socket-Level `TRUST_PROXY=1` Check (`scripts/trust-proxy-check.mjs`)

- **Script**: [`scripts/trust-proxy-check.mjs`](../scripts/trust-proxy-check.mjs) (invoked via `npm run qa:proxy` in [`package.json`](../package.json)).
- **Setup**:
  - Starts two compiled API instances (`3011` and `3012`) with `TRUST_PROXY=1`, `RATE_LIMIT_AUTH_MAX=2`, `RATE_LIMIT_AUTH_WINDOW_MS=2000`, and `REDIS_URL` targeting dedicated QA Redis DB `15` (`QA_REDIS_DB=15`, isolated from the shared DB `0` `ratelimit:*` namespace).
  - Dual-stack (`::`) reverse proxy on port `3020` round-robins across `[3011, 3012]`, derives the client IP directly from `req.socket.remoteAddress` (normalizing `::ffff:` IPv4-mapped addresses), and appends it to `X-Forwarded-For` (`<caller_xff>, <socket_ip>`).
- **Results (`npm run qa:proxy` exited `0`)**:
  - **Client A (IPv4 socket `127.0.0.1`, `observedRemoteIps: ["127.0.0.1", "127.0.0.1", "127.0.0.1"]`)** with spoofed `X-Forwarded-For` (`1.1.1.1`, `2.2.2.2`, `3.3.3.3`) across `[3011, 3012, 3011]`: `401` (`remaining=1`) -> `401` (`remaining=0`) -> `429` (`Retry-After: 2`).
  - **Client B (IPv6 socket `::1`, `observedRemoteIps[3]: "::1"`)** with spoofed `X-Forwarded-For: 1.1.1.1` on `3012` while Client A was limited: `401` (`remaining=1`).
  - **Redis keys verified (DB `15`)**: `activeKeys: ["ratelimit:auth:ip:127.0.0.1", "ratelimit:auth:ip:::1"]` (no keys created for spoofed `1.1.1.1`, `2.2.2.2`, or `3.3.3.3`).
- **Cleanup Scope & Concurrency (`finally` block)**: Acquires `qa:trust-proxy-check:lock` on Redis DB `15` **before** starting either API child process (`p1`, `p2`). In `finally`, kills only child processes started by this run and deletes `expectedRunKeys` (`["ratelimit:auth:ip:127.0.0.1", "ratelimit:auth:ip:::1"]`, `deletedKeys: 2`) only if `lockAcquired` is true; releases the lock with one atomic Lua compare-and-delete (`RELEASE_LOCK_LUA`) reporting `lockReleased: true` from its actual result (`Number(released) === 1`). Verified that a second concurrent invocation fails immediately (`exitCode: 1`, `lockAcquired: false`, `deletedKeys: 0`, `lockReleased: false`) without modifying the active run's keys, lock, or processes.


## Reproducible Two-Proxy `TRUST_PROXY=2` Check (`scripts/trust-proxy-2-check.mjs`)

- **Script**: [`scripts/trust-proxy-2-check.mjs`](../scripts/trust-proxy-2-check.mjs) (invoked via `npm run qa:proxy:2` in [`package.json`](../package.json)).
- **Setup**:
  - Acquires `qa:trust-proxy-check:lock` on dedicated Redis DB `15` **before** starting two compiled API instances (`3011` and `3012`) with `TRUST_PROXY=2`, `RATE_LIMIT_AUTH_MAX=2`, `RATE_LIMIT_AUTH_WINDOW_MS=2000`.
  - Two-hop proxy chain: Proxy 1 (dual-stack `::` on port `3021`) appends `req.socket.remoteAddress` (client IP) to `X-Forwarded-For` and forwards to Proxy 2 (port `3022`), which appends Proxy 1's `req.socket.remoteAddress` (`127.0.0.1`) and round-robins across `[3011, 3012]`.
- **Results (`npm run qa:proxy:2` exited `0`)**:
  - **Forwarded headers arriving at API**: `["1.1.1.1, 127.0.0.1, 127.0.0.1", "2.2.2.2, 127.0.0.1, 127.0.0.1", "3.3.3.3, 127.0.0.1, 127.0.0.1", "1.1.1.1, ::1, 127.0.0.1"]`.
  - **Client A (`127.0.0.1` IPv4 socket)** with spoofed `X-Forwarded-For` (`1.1.1.1`, `2.2.2.2`, `3.3.3.3`) across `[3011, 3012, 3011]`: `401` (`remaining=1`) -> `401` (`remaining=0`) -> `429` (`Retry-After: 2`).
  - **Client B (`::1` IPv6 socket)** with spoofed `X-Forwarded-For: 1.1.1.1` on `3012` while Client A was limited: `401` (`remaining=1`).
  - **Redis keys verified (DB `15`)**: `activeKeys: ["ratelimit:auth:ip:127.0.0.1", "ratelimit:auth:ip:::1"]` (spoofed values ignored).
- **Cleanup (`finally` block)**: Killed only `p1`/`p2` started by this run, deleted `expectedRunKeys` (`deletedKeys: 2`), and released `qa:trust-proxy-check:lock` atomically via `RELEASE_LOCK_LUA` (`lockReleased: true`).


## Step 3 Security Headers & Household Invite Route

- **Changes Made**:
  - Installed `helmet` in `apps/api` and enabled `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` in [`apps/api/src/main.ts`](../apps/api/src/main.ts), preserving `TRUST_PROXY`, `json({ limit: '8mb' })`, `enableCors(...)`, and `ValidationPipe`.
  - Added `POST /households/:householdId/invite` in [`apps/api/src/households/households.controller.ts`](../apps/api/src/households/households.controller.ts) reusing `HouseholdsService.addMember` (admin-authorized for existing users, `404` for unknown users, pending invitations out of scope) while preserving `POST /households/:householdId/members`.
  - Documented in [`docs/architecture.md`](../docs/architecture.md) that HMAC-SHA256 signed `HttpOnly` cookie sessions remain the chosen auth design rather than standard JWT.
- **Build & Smoke Check (`npm run build:api` exited `0`, `apps/api` restarted on `3001`)**:
  - **Helmet & CORS (`/health`)**: Verified `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `cross-origin-resource-policy: cross-origin`, `access-control-allow-origin: http://localhost:3003`, and `access-control-allow-credentials: true`.
  - **Household creation & invite authorization**:
    - `POST /households` -> `201`.
    - `POST /households/:id/invite` by `ADMIN` for existing user -> `201` (`role: "MEMBER"`).
    - `POST /households/:id/invite` by `ADMIN` for unknown email -> `404`.
    - `POST /households/:id/invite` by non-admin `MEMBER` -> `403`.
    - `POST /households/:id/invite` by non-member -> `403`.
    - Preserved `POST /households/:id/members` for already-added member -> `409`.
  - Cleaned up temporary test household and 3 test users afterward.


## Inventory Lot Creation & Consumption Endpoints

- **Routes Added ([`apps/api/src/inventory/inventory.controller.ts`](../apps/api/src/inventory/inventory.controller.ts), [`inventory.service.ts`](../apps/api/src/inventory/inventory.service.ts), [`inventory.dto.ts`](../apps/api/src/inventory/inventory.dto.ts))**:
  - `POST /inventory/:itemId/lots` (`CreateInventoryLotDto`): Checks household membership, validates positive decimal `quantity`, parses/validates `unit` via `parseUnitWithLabel()`, creates an `InventoryLot` inside a transaction, and returns the updated item with `lots[]`.
  - `POST /inventory/lots/:lotId/consume` (`ConsumeInventoryLotDto`): Checks household membership via the lot's parent item, validates positive decimal `quantity`, atomically decrements `InventoryLot.quantity` (`where: { id: lotId, quantity: { gte: consumeQty } }`) rejecting over-consumption with `400`, records `InventoryUsageEvent` in the same transaction, and returns the updated item with `lots[]` and refreshed `forecast`.
  - Preserved all existing item-level routes (`GET /inventory`, `POST /inventory`, `PATCH /inventory/:id`, `DELETE /inventory/:id`).
- **Build & Focused Verification (`npm run build:api` exited `0`, `apps/api` restarted on `3001`)**:
  - Unauthenticated `POST /inventory/:itemId/lots` -> `401`.
  - Invalid inputs (`quantity: 0`, `quantity: -1.5`, `unit: "bad@unit!"`) -> `400`.
  - `POST /inventory/:itemId/lots` (`0.75 kg`) on `1.5 kg` item -> `201` (`lotsCount: 2`, `quantity: 2.25`).
  - `POST /inventory/lots/:lotId/consume` (`0.5`) -> `201` (`afterConsumeLotQty: 0.25`, `afterConsumeTotal: 1.75`) and persisted `1` `InventoryUsageEvent` (`quantity: 0.5`, `unit: KILOGRAM`).
  - Over-consumption (`0.5` when `0.25` remained) -> `400` with no extra `InventoryUsageEvent` created.
  - Cross-household member -> `403` on both `POST /inventory/:itemId/lots` and `POST /inventory/lots/:lotId/consume`.
  - Cleaned up temporary test household and users afterward.


## Recipe Quantity & Compatible-Unit Pantry Matching

- **Changes Made ([`apps/api/src/recipes/recipes.service.ts`](../apps/api/src/recipes/recipes.service.ts))**:
  - Replaced name-only pantry matching with `getPantryStockIndex()` + `isIngredientInPantry()`:
    - Aggregates positive lot quantities per `(itemName, lotUnitKey(unit, unitLabel))` without combining incompatible units or performing cross-unit conversions.
    - When `ing.unit` is set, compares against the matching unit bucket (`availableInUnit.gte(ing.quantity)` when quantity is specified, or `> 0` when omitted).
    - When `ing.unit` is omitted and `ing.quantity` is set, requires a single compatible lot-unit bucket to satisfy `ing.quantity` without summing across incompatible units.
    - When both `ing.quantity` and `ing.unit` are omitted, matches any positive stock of the item.
  - Updated `addMissingToList()` via `formatMissingEntryQuantity()` to preserve both quantity and unit in `GroceryListEntry.quantity` (e.g., `"250 g"`, `"200 g"`, `"2"`, `"1"`).
- **Build & Focused Verification (`npm run build:api` exited `0`, `apps/api` restarted on `3001`)**:
  - **Sufficient stock**: `Flour` (`500 g` in pantry vs `200 g` required) -> `inPantry: true`, not added to list.
  - **Insufficient stock**: `Sugar` (`100 g` in pantry vs `250 g` required) -> `inPantry: false`, added with `quantity: "250 g"`.
  - **Incompatible units**: `Milk` (`500 ml` in pantry vs `200 g` required) -> `inPantry: false`, added with `quantity: "200 g"`; `Eggs` (`1 piece` + `1 bag` in pantry vs `2` required without unit) -> `inPantry: false`, added with `quantity: "2"`.
  - **Missing quantity/unit**: `Salt` (`1 piece` in pantry vs `null`/`null`) -> `inPantry: true`; `Cinnamon` (absent vs `null`/`null`) -> `inPantry: false`, added with `quantity: "1"`.
  - Cleaned up temporary test household and user afterward.


## Custom Recipe Units (`RecipeIngredient.unitLabel`)

- **Schema & Non-Destructive Migration**:
  - Added optional `unitLabel String?` to `RecipeIngredient` in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) and created [`apps/api/prisma/migrations/20261205153200_recipe_ingredient_unit_label/migration.sql`](../apps/api/prisma/migrations/20261205153200_recipe_ingredient_unit_label/migration.sql) (`ALTER TABLE "RecipeIngredient" ADD COLUMN "unitLabel" TEXT;`).
  - Applied via `prisma migrate deploy` and regenerated client via `prisma generate` (both exited `0`).
- **Service Updates ([`apps/api/src/recipes/recipes.service.ts`](../apps/api/src/recipes/recipes.service.ts))**:
  - Updated `create()` to store both `unit` and `unitLabel` from `parseUnitWithLabel(ing.unit)`.
  - Updated `listForHousehold()`, `isIngredientInPantry()`, and `formatMissingEntryQuantity()` to pass `ing.unitLabel` to `formatLotUnit()` and `lotUnitKey()`.
- **Build & Focused Verification (`npm run build:api` exited `0`, `apps/api` restarted on `3001`)**:
  - **`bunch` vs `bunch`**: `Cilantro` (`2 bunch` in pantry vs `1 bunch` required) -> `inPantry: true`, `unit: "bunch"`, not added to list.
  - **`bunch` vs `jar`**: `Jam` (`1 jar` in pantry vs `2 bunch` required) -> `inPantry: false`, `unit: "bunch"`, added with `quantity: "2 bunch"`.
  - **Missing custom unit**: `Parsley` (absent vs `3 bunch` required) -> `inPantry: false`, `unit: "bunch"`, added with `quantity: "3 bunch"`.
  - **Standard units**: `Flour` (`500 g >= 200 g`) -> `inPantry: true`; `Sugar` (`100 g < 250 g`) -> `inPantry: false`, added with `quantity: "250 g"`.
  - Cleaned up temporary test household and user afterward.


## Receipt-to-Stock-and-Price Flow & Optional Store Price Observations

- **Schema & Non-Destructive Migration**:
  - Made `PriceObservation.storeId` optional (`String?`, `onDelete: SetNull`) and added `ReceiptLine.unitLabel` (`String?`) in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) via [`apps/api/prisma/migrations/20261205154000_optional_price_store_and_receipt_unit_label/migration.sql`](../apps/api/prisma/migrations/20261205154000_optional_price_store_and_receipt_unit_label/migration.sql).
  - `prisma:validate`, `prisma migrate deploy`, `prisma:generate`, and `prisma migrate status` (`9 migrations found`, `Database schema is up to date!`) all exited `0`.
- **Changes Made**:
  - [`apps/ingest/app/main.py`](../apps/ingest/app/main.py): Updated `parse_receipt_lines()` to extract `parsedName`, `quantity`, `unit` (e.g. `kg`, `bunch`), and `priceCents` from OCR text.
  - [`apps/api/src/import/receipt-line.util.ts`](../apps/api/src/import/receipt-line.util.ts) & [`apps/api/src/jobs/jobs.service.ts`](../apps/api/src/jobs/jobs.service.ts): Added `parseReceiptLine()` and wired `processReceiptImport()` so raw-text imports also extract `parsedName`, `quantity`, `unit`, `unitLabel`, and `priceCents`.
  - [`apps/api/src/import/import.dto.ts`](../apps/api/src/import/import.dto.ts) & [`apps/api/src/import/import.service.ts`](../apps/api/src/import/import.service.ts): Added `priceCents` and `unit` editing in `ReviewReceiptLineDto`/`reviewLine()`, persisted OCR `unit`/`unitLabel`/`priceCents` in `createReceiptImage()`, and updated `apply()` to transactionally claim `PENDING` lines, reuse matching household `InventoryItem`s (case-insensitive) or create new ones, add `InventoryLot`s, and record `PriceObservation`s (supporting `storeId: null`), preserving pending-only retry safety.
- **Builds & Verification (`npm run build:api` and `py_compile apps/ingest/app/main.py` exited `0`)**:
  - **Image OCR (`POST /import/receipt-image`, no `storeId`, existing `"Whole milk"` `1 piece` in pantry)**:
    - Uploaded PNG fixture (`"2x Whole milk $4.50\n1.5 kg Basmati rice $6.25\n2 bunch Cilantro $2.50"`) -> `ingestUsed: true`, `PARSED`, 3 lines (`450`, `625`, `250` cents; `1.5 kg`; `2 bunch`).
    - Edited `"Whole milk"` `priceCents` to `499`, skipped `"Cilantro"`, applied pending (`appliedCount: 2`), confirmed `409` on repeat apply.
    - Verified `"Whole milk"` was reused (`milkItemCount: 1`, `milkQty: 3`, `milkLots: 2`), `"Basmati rice"` was created (`1.5 kg`), and `"Cilantro"` was not added.
  - **Raw-text import (`POST /import/receipt`, `"3x Sourdough bread $5.25"`, no `storeId`)**: Parsed (`priceCents: 525`, `quantity: 3`) and applied cleanly.
  - **Price history (`GET /prices`)**: Confirmed `3` `PriceObservation` rows persisted with `storeId: null` (`499`, `625`, `525` cents).
  - Cleaned up temporary test household, user, and PNG fixture afterward.


## Receipt Line Price Edit UI & Currency Persistence (`₹ → INR`, `$ → USD`)

- **Schema & Non-Destructive Migration**:
  - Added `currency String?` to `ReceiptLine` in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) via [`apps/api/prisma/migrations/20261205154900_receipt_line_currency/migration.sql`](../apps/api/prisma/migrations/20261205154900_receipt_line_currency/migration.sql).
  - `prisma:validate`, `prisma migrate deploy`, `prisma:generate`, and `prisma migrate status` (`10 migrations found`, `Database schema is up to date!`) all exited `0`.
- **Changes Made**:
  - [`apps/ingest/app/main.py`](../apps/ingest/app/main.py) & [`apps/api/src/import/receipt-line.util.ts`](../apps/api/src/import/receipt-line.util.ts): Parsed currency symbols/codes (`₹`/`Rs.`/`INR` → `INR`, `$`/`USD` → `USD`, `€`/`EUR` → `EUR`, `£`/`GBP` → `GBP`) into `currency` for both image OCR and raw-text imports.
  - [`apps/api/src/jobs/jobs.service.ts`](../apps/api/src/jobs/jobs.service.ts) & [`apps/api/src/import/import.service.ts`](../apps/api/src/import/import.service.ts): Persisted `ReceiptLine.currency` during parsing and applied `line.currency || 'USD'` to `PriceObservation` in `apply()`.
  - [`apps/web/src/lib/types.ts`](../apps/web/src/lib/types.ts), [`apps/web/src/lib/api.ts`](../apps/web/src/lib/api.ts), & [`apps/web/src/components/ImportPanel.tsx`](../apps/web/src/components/ImportPanel.tsx): Updated `PriceObservation.storeId` / `store` to allow `null`, added `currency` and `unitLabel` to `ReceiptLine`, and added editable `priceCents` (`aria-label="Parsed price (cents)"`) in receipt-line drafts saved through `PATCH /import/:id/lines/:lineId`.
- **Builds & Compile Check**:
  - `npm run build:api` (`tsc -p tsconfig.json`) -> exited `0`.
  - `npm run build:web` (`next build`) -> exited `0`.
  - `apps/ingest/.venv/bin/python -m py_compile apps/ingest/app/main.py` -> exited `0`.
- **Verification**:
  - Python `parse_receipt_lines()` unit check confirmed `₹120.00`, `Rs.45.00`, and `INR 199.00` parse as `INR`, and `$4.50` parses as `USD`.
  - **Without store (`POST /import/receipt-image` with PNG `"2x Whole milk $4.50\n1 kg Basmati rice INR 120.00"`)**: Parsed `USD`/`450` and `INR`/`12000`; edited `Basmati rice` `priceCents` to `12500`; applied pending -> persisted `PriceObservation` rows with `storeId: null` (`Whole milk`: `450` `USD`, `Basmati rice`: `12500` `INR`). *(Note: Apple Vision OCR on macOS can drop the `₹` glyph in rendered PNGs, so the PNG fixture used `INR` while `₹` was verified via raw-text import and Python parser.)*
  - **With selected store (`POST /import/receipt` with `"2x Sourdough bread ₹150.00\n1x Butter $3.75"`)**: Parsed `INR`/`15000` and `USD`/`375`; edited `Butter` `priceCents` to `399`; applied pending -> persisted `PriceObservation` rows with `storeId` set (`Sourdough bread`: `15000` `INR`, `Butter`: `399` `USD`).
  - Cleaned up temporary test household, user, and PNG fixture afterward.


## Extended Flow 6 Browser QA (Price Edit & Currency)

- **Updated [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs) (Flow 6)**:
  - **6a (Barcode)**: Mocked `getUserMedia` + `BarcodeDetector` (`012345678905`) prefilled `"Whole milk"` and saved to pantry.
  - **6b (No-store PNG receipt OCR)**: Uploaded PNG (`"2x Whole milk $4.50\n1x Sourdough bread"`), edited `Parsed item name` to `"QA Browser Milk"` and `Parsed price (cents)` to `"499"`, saved, skipped line 2, applied pending, and verified `PriceObservation` (`priceCents: 499`, `currency: "USD"`, `storeId: null`).
  - **6c (Selected-store `₹` receipt)**: Created `"QA Fresh Mart"` store, selected it in `ImportPanel`, submitted `"1x QA Basmati Rice ₹120.00"`, edited `Parsed price (cents)` from `12000` to `12500`, saved, applied pending, and verified `PriceObservation` (`priceCents: 12500`, `currency: "INR"`, `storeId: createdStoreId`).
- **Verification (`QA_FLOW=6 npm run qa:browser`, exited `0`)**:
  - `[Flow 6] Passed` against restarted `apps/web` (`3003`), `apps/api` (`3001`), and `apps/ingest` (`8000`).
  - **Cleanup**: `[Cleanup] deletedHouseholds=1, deletedUsers=1`. Unrelated checklist statuses (`1`–`5`, `7`) remain unchanged.


## Complete `npm run qa:browser` Run (With Expanded Flow 6 Price-Edit & Currency Checks)

- **Command**: `npm run qa:browser` (`scripts/browser-qa.mjs`, zero `QA_FLOW` filter) against `apps/web` (`3003`), `apps/api` (`3001`), and `apps/ingest` (`8000`).
- **Results (7/7 Passed, 0 Failures)**:
  - **Flow 1 (Dashboard KPIs and expiry display)**: Passed
  - **Flow 2 (Pantry add/edit/use/delete, category filters, and search)**: Passed
  - **Flow 3 (Automatic restock suggestions and toast notifications)**: Passed
  - **Flow 4 (Shared-list polling across two browser clients)**: Passed
  - **Flow 5 (Recipe ingredient actions, missing-item addition, and recipe steps)**: Passed
  - **Flow 6 (Barcode and receipt capture dialogs)**: Passed — Mocked camera/`BarcodeDetector` prefilled `"Whole milk"`; uploaded PNG receipt (no store), edited name to `"QA Browser Milk"` & `Parsed price (cents)` to `499` (`USD`), skipped line 2, applied pending; submitted store receipt (`"QA Fresh Mart"`) with `₹120.00`, edited to `12500` (`INR`), applied pending, and verified both `PriceObservation`s.
  - **Flow 7 (Offline queue replay and Service Worker cache)**: Passed
- **Cleanup & DB Verification**:
  - `[Cleanup] deletedHouseholds=1, deletedUsers=2`.
  - Post-run PostgreSQL query confirmed `{"remainingHouseholds":0,"remainingUsers":0,"remainingStores":0}`.


## Step 7 Next.js PWA Enhancements & Verification

- **Changed Files**:
  - [`apps/web/src/lib/types.ts`](../apps/web/src/lib/types.ts): Added `store` and `aisle` relations to `InventoryItem`.
  - [`apps/web/src/components/PantryPanel.tsx`](../apps/web/src/components/PantryPanel.tsx): Added `lotHeatBadge()` and rendered grouped `item.lots` chips per item showing `Expired`, `Soon`, `Later`, and `No expiry` heat badges.
  - [`apps/web/src/components/ListPanel.tsx`](../apps/web/src/components/ListPanel.tsx): Accepted shared `items` state and grouped checkable grocery list entries by `StoreAisle` when aisle data is available (falling back to `Other / Unassigned` and flat list when no aisle data exists).
  - [`apps/web/src/app/page.tsx`](../apps/web/src/app/page.tsx): Added Home dashboard KPIs (`Pantry stock`, `Grocery list`, `Expiry heat`, `Quick actions` with `Scan to add` reusing `BarcodeModal` and `Browse recipes`), passed `items` to `ListPanel`, and added sticky mobile bottom navigation (`sm:hidden`, `aria-label="Mobile navigation"`).
  - [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs): Updated Flow 2/3 lot-quantity locators to `.first()` to disambiguate the Qty cell from the grouped lot chips.
- **Build & Browser QA**:
  - `npm run build:web` (`next build`) -> exited `0`; restarted `apps/web` on port `3003`.
  - **Step 7 targeted UI check**: Verified `Household KPIs` (`1 expired · 1 soon`), all 4 lot expiry heat badges (`Expired`, `Soon`, `Later`, `No expiry`) grouped under `QA Spinach`, aisle grouping (`Produce Aisle (1)`, `Other / Unassigned (1)`), dashboard `Scan to add` opening `BarcodeModal`, and `390x844` mobile navigation switching to `Recipes`.
  - **`npm run qa:browser` (complete 7-flow suite)**: **7/7 Flows Passed, 0 Failures**; `[Cleanup] deletedHouseholds=1, deletedUsers=2`.
  - **Post-run PostgreSQL check**: `{"remainingHouseholds":0,"remainingUsers":0,"remainingStores":0}`.


## Step 8 Store/Aisle Preferences, Aisle Grouping, & Item Price History

- **Changed Files**:
  - [`apps/api/src/lists/lists.service.ts`](../apps/api/src/lists/lists.service.ts): Included `inventoryItem.aisle` on `listForHousehold()` grocery list entries.
  - [`apps/api/src/prices/prices.service.ts`](../apps/api/src/prices/prices.service.ts) & [`apps/api/src/prices/prices.controller.ts`](../apps/api/src/prices/prices.controller.ts): Added authenticated, membership-checked `GET /prices/item/:inventoryItemId` (`latestForItem()`) returning up to the 5 most recent `PriceObservation`s and a comparable-currency/unit `trend` (`up`, `down`, `flat`, or `none` when incompatible).
  - [`apps/web/src/lib/types.ts`](../apps/web/src/lib/types.ts) & [`apps/web/src/lib/api.ts`](../apps/web/src/lib/api.ts): Added `aisles` on `StoreSummary`, `inventoryItem.aisle` on `GroceryListEntry`, `storeId`/`aisleId` on inventory mutation payloads, and `getItemPriceHistory()`.
  - [`apps/web/src/app/page.tsx`](../apps/web/src/app/page.tsx), [`apps/web/src/components/ListPanel.tsx`](../apps/web/src/components/ListPanel.tsx), & [`apps/web/src/components/PantryPanel.tsx`](../apps/web/src/components/PantryPanel.tsx): Wired `stores` into `PantryPanel` with `Preferred store` and `Preferred aisle` selectors, prioritized `entry.inventoryItem?.aisle` with `Unassigned` grouping in `ListPanel`, and added inline per-item `Prices` history (`Latest prices (5)`, currency, store, date, and comparable trend badge).
- **Builds & Verification**:
  - `npm run build:api` and `npm run build:web` both exited `0`; restarted `apps/api` (`3001`) and `apps/web` (`3003`).
  - **Store/aisle validation**: Cross-household `storeId`/`aisleId` (`400`) and mismatched `aisleId` from another household store (`400`) rejected; `PantryPanel` Edit assigned `QA Mart A · Cold Case`.
  - **Aisle grouping**: Linked `QA Milk` grouped under `Cold Case (1)` and unlinked `QA Bread` grouped under `Unassigned (1)` in `ListPanel`.
  - **Item price history & trend (`GET /prices/item/:inventoryItemId`)**: `401` unauthenticated, `403` cross-household, `404` missing item; 6 seeded `USD`/`carton` observations returned 5 newest with `↑ Up` (`deltaCents: 20`); adding a newer `INR`/`liter` observation returned `trend.direction: "none"` and displayed `No comparable trend` in the UI without comparing incompatible units or currencies.
  - **Cleanup**: Confirmed `{"remainingHouseholds":0,"remainingUsers":0,"remainingStores":0}` in PostgreSQL.



## Step 9 Idempotent Daily Digest (`JobsService`, API, & Dashboard UI)

- **Changed Files & Migration**:
  - [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) & [`apps/api/prisma/migrations/20261205163200_daily_digest/migration.sql`](../apps/api/prisma/migrations/20261205163200_daily_digest/migration.sql): Added `DailyDigest` model (`@@unique([householdId, userId, digestDate])`) to persist per-member daily summaries idempotently.
  - [`apps/api/src/jobs/jobs.service.ts`](../apps/api/src/jobs/jobs.service.ts) & [`apps/api/src/jobs/jobs.controller.ts`](../apps/api/src/jobs/jobs.controller.ts): Added `grocify-digest` BullMQ queue/worker, per-household `daily-digest-<householdId>` schedulers (`pattern: "0 7 * * *"`, household IANA `tz`) while preserving `scheduled-expiry-scan` (`every: 3_600_000`) and direct-execution fallback (`enqueueDigest`), `getRestockCandidates()` reusing `computeItemForecast` + `InventoryUsageEvent` read-only, `generateDailyDigest()` reusing `evaluateExpiryAlerts()` and upserting `DailyDigest` per member/date, `digestSchedulers` on `GET /jobs/status`, and `POST /jobs/digest?householdId=...`.
  - [`apps/api/src/households/households.service.ts`](../apps/api/src/households/households.service.ts): Registered `syncDigestScheduler()` on household creation.
  - [`apps/api/src/alerts/alerts.dto.ts`](../apps/api/src/alerts/alerts.dto.ts), [`apps/api/src/alerts/alerts.service.ts`](../apps/api/src/alerts/alerts.service.ts), & [`apps/api/src/alerts/alerts.controller.ts`](../apps/api/src/alerts/alerts.controller.ts): Added `restockAlerts` support to alert preferences and authenticated household-scoped `GET /alerts/digest?householdId=...`.
  - [`apps/web/src/lib/types.ts`](../apps/web/src/lib/types.ts), [`apps/web/src/lib/api.ts`](../apps/web/src/lib/api.ts), & [`apps/web/src/app/page.tsx`](../apps/web/src/app/page.tsx): Added `DailyDigest` types, `getDailyDigest()`/`triggerDigest()` API client methods, and the `Daily Digest` dashboard card (`digestDate`, `7:00 AM (timezone)`, `summary`, upcoming expiry items, restock suggestions, and `Refresh digest` button).
- **Migration, Builds, & Focused Verification**:
  - `npm --workspace=apps/api run prisma:validate`, `npx --workspace=apps/api prisma migrate deploy` (`20261205163200_daily_digest`), and `npm --workspace=apps/api run prisma:generate` exited `0`.
  - `npm run build:api` and `npm run build:web` both exited `0`; restarted `apps/api` (`3001`) and `apps/web` (`3003`).
  - **Timezone scheduling**: `GET /jobs/status` confirmed `scheduled-expiry-scan` in `expirySchedulers` and `daily-digest-<householdId>` in `digestSchedulers` with `pattern: "0 7 * * *"`, `tz: "America/New_York"`.
  - **Duplicate-run idempotency**: Running `POST /jobs/digest?householdId=...` twice persisted `digestCount: 3` (1 `DailyDigest` per member), `alertCount: 1` (no duplicate `ExpiryAlert`), and `usageCountAfter: 1` (no duplicate `InventoryUsageEvent`).
  - **Preference filtering & usage-based restock**:
    - Member 1 (`expiryAlerts: false, restockAlerts: false`) -> `expiryCount: 0, restockCount: 0`.
    - Member 2 (`expiryAlerts: true, expiryLeadDays: 5, restockAlerts: true`) -> `expiryCount: 1` (4-day item) and `restockCount: 1` (`QA Oat Milk`, `basis: "forecast"`, `daysUntilDepletion: 0.09`).
    - Member 3 (`expiryAlerts: true, expiryLeadDays: 2, restockAlerts: true`) -> `expiryCount: 0` (filtered out 4-day item) and `restockCount: 1`.
  - **Cleanup**: Deleted QA household, users, and BullMQ scheduler; PostgreSQL check confirmed `{"qaHouseholds":0,"qaUsers":0,"remainingDigests":0}`.


## Step 10 Jest/Supertest API Tests, Workspace Dockerfiles, & Docker Compose

- **Audit Summary**:
  - Preserved existing PWA (`apps/web/public/manifest.webmanifest`, `apps/web/public/sw.js`, IndexedDB cache/outbox in `apps/web/src/lib/offline.ts`), `scrypt` password hashing + HMAC-SHA256 `grocify_session` HTTP-only cookies (`SESSION_SECRET`, no JWT), `HouseholdAccessService` isolation, upload limits (`json({ limit: '8mb' })` + `CreateReceiptImageDto` `contentType` allowlist/`MaxLength`), Redis `RateLimitGuard`, and Playwright suite (`scripts/browser-qa.mjs`).
- **Changed Files**:
  - [`apps/api/jest.config.js`](../apps/api/jest.config.js), [`apps/api/test/app.e2e-spec.ts`](../apps/api/test/app.e2e-spec.ts), [`apps/api/package.json`](../apps/api/package.json), & [`package.json`](../package.json): Added Jest + Supertest integration suite (`npm run test:api`) covering auth/cookie sessions, household isolation (`403`), inventory creation/lot consumption + grocery list operations, and receipt import safety (`400` on unsupported `contentType`, price edit, pending-only apply, `409` on duplicate apply).
  - [`apps/api/Dockerfile`](../apps/api/Dockerfile), [`apps/web/Dockerfile`](../apps/web/Dockerfile), & [`.dockerignore`](../.dockerignore): Added multi-stage npm-workspace Dockerfiles for `@grocify/api` (runs `prisma migrate deploy` + `dist/main.js`) and `@grocify/web` (`next build` + `next start -p 3002`).
  - [`infra/docker-compose.yml`](../infra/docker-compose.yml) & [`infra/.env.example`](../infra/.env.example): Extended Compose to run `postgres`, `redis`, `api`, `web`, and optional `ingest` (`profiles: ["ingest"]`) with healthchecks, internal service URLs (`postgres:5432`, `redis:6379`, `http://ingest:8000`), `SESSION_SECRET` (no JWT), and required `${POSTGRES_PASSWORD:?...}` / `${SESSION_SECRET:?...}` guards so example credentials are never used as defaults.
- **Verification**:
  - `npm run test:api`: **1 suite passed, 8/8 tests passed**.
  - `npm run build:api && npm run build:web`: Both exited `0`.
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml config --services`: Exited `0` (`postgres`, `redis`, `api`, `web`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml --profile ingest config --services`: Exited `0` (`postgres`, `redis`, `api`, `ingest`, `web`).
  - `docker compose -f infra/docker-compose.yml config` (without env/secrets): Exited `1` (`NO_ENV_EXIT=1`), confirming missing secret rejection.
  - `npm run qa:browser` (complete 7-flow Playwright suite): **7/7 Flows Passed, 0 Failures** (`[Cleanup] deletedHouseholds=1, deletedUsers=2`).
  - **Cleanup**: Removed temporary `/tmp/grocify_browser_qa_receipt.png`; PostgreSQL check confirmed `{"remainingHouseholds":0,"remainingUsers":0,"remainingStores":0}`.


## Step 10 Bcrypt Password Hashing, Legacy Scrypt Migration, & Docker Image Builds

- **Changes Made**:
  - [`apps/api/package.json`](../apps/api/package.json): Added `bcryptjs` and `@types/bcryptjs`.
  - [`apps/api/src/auth/password.util.ts`](../apps/api/src/auth/password.util.ts): Switched `hashPassword()` to `bcryptjs.hash()` (`BCRYPT_ROUNDS = 12`), retained `scrypt` + `timingSafeEqual` verification in `verifyPassword()` for legacy `salt:hashHex` hashes, and added `isBcryptHash()`, `needsPasswordRehash()`, and `hashLegacyScryptPassword()`.
  - [`apps/api/src/auth/auth.service.ts`](../apps/api/src/auth/auth.service.ts): Updated `login()` to rehash legacy non-bcrypt passwords to `bcrypt` in PostgreSQL after a successful login (`needsPasswordRehash(user.passwordHash)`).
  - [`apps/api/src/auth/password.util.spec.ts`](../apps/api/src/auth/password.util.spec.ts) & [`apps/api/test/app.e2e-spec.ts`](../apps/api/test/app.e2e-spec.ts): Added unit and Supertest integration tests covering bcrypt hash generation, valid/invalid password checks, and legacy scrypt login migration (`401` on wrong password preserves legacy hash; `200` on valid password migrates `passwordHash` to bcrypt and succeeds on subsequent login).
- **Verification**:
  - `npm run test:api`: **2 suites passed, 11/11 tests passed** (`src/auth/password.util.spec.ts` + `test/app.e2e-spec.ts`) against PostgreSQL on `localhost:5435`; confirmed `{"remainingJestHouseholds":0,"remainingJestUsers":0}`.
  - `npm run build:api && npm run build:web`: Both exited `0`.
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml config --services` -> `postgres`, `redis`, `api`, `web` (exit `0`).
  - `docker compose --env-file infra/.env.example -f infra/docker-compose.yml --profile ingest config --services` -> `redis`, `postgres`, `api`, `web`, `ingest` (exit `0`).
  - `docker compose -f infra/docker-compose.yml config` (without env/secrets) -> exited `1` (`NO_ENV_EXIT=1`).
  - `docker build -f apps/api/Dockerfile -t grocify-api:qa .` and `docker build -f apps/web/Dockerfile -t grocify-web:qa .` -> both built cleanly (exit `0`), then removed (`docker rmi grocify-api:qa grocify-web:qa`).
