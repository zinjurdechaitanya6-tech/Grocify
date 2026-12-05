# System Architecture

**Status: Implemented.** The modular Grocify stack (`apps/web`, `apps/api`, `apps/ingest`, `infra`) is implemented and integrated. The legacy root demo (`server.js` + `public/` + `data/pantry.json`) remains preserved on port `3000`.

## Product Capabilities

Grocify serves households, hostels, and small cafés with:

- Accounts, cookie/session authentication, and shared households with member roles (`HouseholdRole`: `ADMIN`, `MEMBER`).
- Pantry inventory with decimal quantities, normalized `Unit` enum / custom `unitLabel` (`unit.util.ts`) without combining incompatible units, storage locations, per-lot expiry dates, consumption logging, and usage-based restock forecasting (with threshold fallback).
- Shared grocery lists with household synchronization and direct restock/expiry/recipe additions.
- Recipe catalog and pantry-availability matching.
- Store aisle organization and dated product price observations.
- Barcode lookup (`GET /barcode/lookup`) and receipt image upload/OCR review (`POST /ocr/receipt`) with editable parsed lines and pending-only inventory application.
- Per-user expiry alert preferences (`expiryAlerts`, `expiryLeadDays`) and scheduled BullMQ expiry monitoring.
- Responsive installable Next.js PWA with IndexedDB caching and an idempotency-keyed offline mutation outbox.

## Technology Stack

- **Web (`apps/web`):** Next.js 15, React 19, TypeScript, Tailwind CSS, service worker manifest/registration, and IndexedDB offline cache + outbox.
- **API (`apps/api`):** NestJS 11 REST API with class-validator DTOs, household membership guards, and Redis-backed idempotency locks with owner-checked lease renewal/heartbeats.
- **Database:** PostgreSQL 16 via Prisma 6 ORM (`prisma/schema.prisma`, migrations, and deterministic seed).
- **Background work:** Redis 7 with BullMQ (`JobsModule`) for recurring expiry monitoring and idempotent per-user alert generation.
- **Optional ingestion (`apps/ingest`):** FastAPI service providing `GET /barcode/lookup` and `POST /ocr/receipt`. Uses compiled Apple Vision (`ocr_vision.swift`) on macOS and `tesseract-ocr` on Linux/Docker. `apps/api` degrades gracefully to manual entry when ingest is unavailable.
- **Local infrastructure (`infra`):** Docker Compose for `postgres`, `redis`, and optional `ingest` (`profiles: ["ingest"]`), plus `infra/.env.example`.

## Repository Layout

- `apps/web` — Next.js PWA (`src/app`, `src/components`, `src/lib`)
- `apps/api` — NestJS API, Prisma schema/migrations/seed, and BullMQ jobs (`src/`, `prisma/`)
- `apps/ingest` — Optional FastAPI OCR & barcode service (`app/`, `scripts/setup.sh`, `Dockerfile`)
- `infra` — Docker Compose (`docker-compose.yml`) and `.env.example`
- `docs` — Architecture, API contracts, data flow, module boundaries, and execution log

## Component Responsibilities

1. **`apps/web` (Next.js PWA)** owns navigation, responsive panels (`PantryPanel`, `ListPanel`, `RecipesPanel`, `PricesPanel`, `ImportPanel`, `AlertPreferencesPanel`, `BarcodeModal`), service worker registration (`SwRegister`), IndexedDB read cache, and offline outbox replay (`X-Idempotency-Key`).
2. **`apps/api` (NestJS)** owns authentication, household membership checks, domain validation, idempotency lease management, BullMQ job scheduling/processing, and REST endpoints.
3. **Prisma + PostgreSQL** is the durable source of truth for users, households, inventory lots, consumption logs, grocery lists, recipes, prices, receipt imports, and per-user expiry alerts.
4. **Redis + BullMQ** backs the hourly scheduled job (`scheduled-expiry-scan`), manual job queues, and short-lived idempotency claim leases; Redis is not a durable store.
5. **`apps/ingest` (FastAPI)** is stateless and handles barcode catalog lookup and receipt image-to-text OCR (`ocr_vision` on macOS, `tesseract` on Linux/Docker).

## API Module Boundaries (`apps/api/src`)

- `health` — `GET /health`
- `auth` — registration, sign-in/sign-out, current session user
- `households` — household creation, listing/retrieval, and direct member management (`POST /households/:householdId/members`, `POST /households/:householdId/invite` for existing users, `PATCH/DELETE /households/:householdId/members/:userId`) with `ADMIN`/`MEMBER` role checks (pending invitations out of scope)
- `inventory` — item CRUD, inventory lots, consumption recording, usage-based restock forecasting, and unit normalization/keying (`unit.util.ts`)
- `lists` — shared grocery lists, entries, check-off state
- `recipes` — recipe catalog, ingredient requirements, pantry matching
- `prices` — store/product price observations and history
- `import` — barcode lookup proxy, receipt upload/OCR trigger, editable line review, pending-only apply
- `alerts` — per-user expiry alert listing, dismiss, add-to-list, and user alert preference endpoints (`expiryAlerts`, `expiryLeadDays`)
- `jobs` — BullMQ queues/workers (`grocify-restock`, `grocify-expiry`, `grocify-receipt`) and the hourly `scheduled-expiry-scan` scheduler (`every: 3_600_000` ms, requires Redis); only manually triggered jobs (`enqueueRestock`, `enqueueExpiry`, `enqueueReceiptImport`) fall back to direct execution when Redis is unavailable

All household-owned routes enforce authenticated membership authorization, and per-user alert actions enforce user scoping.

## Offline, Idempotency & Background Jobs

- **Offline outbox & idempotency:** Mutating requests from the PWA carry `X-Idempotency-Key`. The API stores a pending claim in Redis with an owner token and renews the lease via a validated heartbeat interval (< pending TTL) while long-running mutations execute, preventing duplicate execution across API instances.
- **Scheduled expiry monitoring:** `JobsService` schedules an hourly BullMQ job (`upsertJobScheduler('scheduled-expiry-scan', { every: 3_600_000 }, { name: 'evaluate-all-expiry' })` on `grocify-expiry`, which requires Redis; only manually triggered jobs fall back to direct execution when Redis is unavailable) checking active inventory lots against each household member's `NotificationPreference` (`expiryAlerts` enabled and `expiryLeadDays` window, falling back to documented defaults when unset). Alert generation is deduplicated per user/lot/date.

## Security & Operational Notes

- Passwords are hashed (`scrypt`) and authentication uses HMAC-SHA256 signed `HttpOnly` cookie sessions (`SESSION_SECRET`, also accepted via `Bearer` token) rather than standard JWT.
- Helmet security headers (`crossOriginResourcePolicy: { policy: 'cross-origin' }`) are applied globally in `apps/api/src/main.ts` alongside CORS, `TRUST_PROXY`, and an `8mb` JSON body limit for receipt image uploads.
- Request payloads are validated globally via NestJS `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
- Production deployments should provide unique secrets, TLS termination, database backups, and worker health monitoring.
