# Grocify

Grocify is a full-stack household pantry, shared grocery list, price tracking, and meal planning Progressive Web Application (PWA). It helps households reduce food waste, coordinate shopping in real time across devices, track item prices across stores, and automate restock and expiry reminders.

## Table of Contents

- [Overview](#overview)
- [Key Capabilities](#key-capabilities)
- [Screenshots](#screenshots)
- [Architecture and Tech Stack](#architecture-and-tech-stack)
- [Workspace Structure](#workspace-structure)
- [Getting Started](#getting-started)
- [Running with Docker Compose](#running-with-docker-compose)
- [Running Locally for Development](#running-locally-for-development)
- [Security and Reliability](#security-and-reliability)
- [Testing and Verification](#testing-and-verification)
- [Additional Documentation](#additional-documentation)

## Overview

Managing household groceries across multiple people often leads to duplicate purchases, forgotten items, and expired food. Grocify centralizes household inventory at the lot level, synchronizes shared shopping lists across mobile and desktop clients (including offline support), and turns receipts and barcodes into structured stock and price history.

## Key Capabilities

- **Household Pantry and Lot-Level Expiry Tracking**: Groups inventory lots under each pantry item with visual expiry heat badges (`Expired`, `Soon`, `Later`, and `No expiry`), unit-safe quantity tracking, and preferred store/aisle assignments.
- **Shared Grocery Lists with Aisle Grouping**: Organizes shopping list entries by preferred store aisle (`Unassigned` when no aisle is set), syncs updates across household members via 5-second visibility-aware polling, and queues offline edits in IndexedDB for automatic replay when connectivity returns.
- **Recipe Matching and Missing-Item Export**: Matches recipe ingredients against current pantry stock and adds missing ingredients to the household grocery list in one click.
- **Receipt OCR, Barcode Scanning, and Price History**: Imports items via camera barcode lookup or receipt OCR/text parsing, supports line-by-line review and price/currency editing (including `USD` and `INR`), applies confirmed lines transactionally, and displays the latest 5 price observations with comparable-unit/currency trend indicators.
- **Automated Expiry Alerts, Forecasting, and Daily Digest**: Runs BullMQ background jobs for hourly expiry scans, usage-based restock forecasting (`InventoryUsageEvent`), and an idempotent 7:00 AM daily digest scheduled in each household's timezone while respecting per-member notification preferences.

## Screenshots

Add screenshots to the `images/` directory using the filenames below to display them directly in this README:

### Home Dashboard and Daily Digest
![Home Dashboard and Daily Digest](images/dashboard.png)

### Pantry Inventory and Expiry Heat Badges
![Pantry Inventory and Expiry Heat](images/pantry-expiry.png)

### Shared Grocery List with Aisle Grouping
![Grocery List Aisle Grouping](images/grocery-list.png)

### Receipt Import and Price History Trends
![Receipt Import and Price History](images/receipt-import.png)

### Mobile PWA Navigation
![Mobile PWA View](images/mobile-view.png)

## Architecture and Tech Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Web Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS | Responsive PWA with Service Worker and IndexedDB offline cache/outbox (`apps/web`) |
| Backend API | NestJS 11, TypeScript, Prisma ORM | REST API, cookie-session auth, household authorization, BullMQ workers (`apps/api`) |
| Database | PostgreSQL 16 | Primary relational store for households, inventory lots, lists, recipes, prices, and digests |
| Queue and Cache | Redis 7, BullMQ | Background job scheduling, idempotency lease renewal, and rate limiting |
| Ingest Service (Optional) | Python 3.11, FastAPI | Receipt OCR (Apple Vision on macOS, Tesseract on Linux/Docker) and barcode lookup (`apps/ingest`) |

## Workspace Structure

```text
.
├── apps/
│   ├── api/        # NestJS 11 + Prisma REST API, BullMQ workers, Jest/Supertest tests
│   ├── web/        # Next.js 15 PWA frontend, offline IndexedDB outbox, Service Worker
│   └── ingest/     # Optional FastAPI OCR and barcode lookup service
├── docs/           # Architecture documentation and execution verification log
├── images/         # Project screenshots linked in README.md
├── infra/          # Docker Compose definition and .env.example template
└── scripts/        # End-to-end Playwright browser QA suite
```

## Getting Started

### Prerequisites

- Node.js 22+ and npm
- Docker Desktop (or Docker Engine with Docker Compose)
- Python 3.11+ (only required if running `apps/ingest` natively outside Docker)

### Environment Configuration

1. Copy `infra/.env.example` to both `infra/.env` (used by Docker Compose) and `apps/api/.env` (used by the NestJS API and Prisma CLI):

```bash
cp infra/.env.example infra/.env
cp infra/.env.example apps/api/.env
```

2. Update the copied `.env` files before running:
   - Replace `POSTGRES_PASSWORD` and `SESSION_SECRET` (minimum 16 characters) with strong local values.
   - Ensure `DATABASE_URL` matches `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_PORT`, and `POSTGRES_DB`.
   - Never commit `.env` files to version control.

## Running with Docker Compose

The Compose configuration in `infra/docker-compose.yml` requires `POSTGRES_PASSWORD` and `SESSION_SECRET` to be provided via `infra/.env` or environment variables so example credentials are never used as production defaults.

Start PostgreSQL, Redis, API, and Web:

```bash
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d --build
```

Include the optional FastAPI OCR/barcode ingest service (`ingest` profile):

```bash
docker compose --env-file infra/.env -f infra/docker-compose.yml --profile ingest up -d --build
```

Services started by Compose:
- Web PWA: `http://localhost:3002`
- API Server: `http://localhost:3001` (`GET /health`)
- Ingest Service (when `--profile ingest` is enabled): `http://localhost:8000` (`GET /health`)

## Running Locally for Development

1. Start PostgreSQL and Redis via Docker:

```bash
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d postgres redis
```

2. Install dependencies, validate/migrate the database, and build workspaces:

```bash
npm install
npm --workspace=apps/api run prisma:validate
npm --workspace=apps/api run prisma:generate
npx --workspace=apps/api prisma migrate deploy
npm run build:api
npm run build:web
```

3. Optionally seed the sample household (`The Hendersons`):

```bash
npm --workspace=apps/api run prisma:seed
```

To attach your own locally registered account as `ADMIN` of the seeded household without creating public demo credentials:

```bash
DEMO_MEMBER_EMAIL=<your-registered-email> npm --workspace=apps/api run prisma:seed
```

4. Start the API and Web apps in separate terminals:

```bash
npm run dev:api   # http://localhost:3001
npm run dev:web   # http://localhost:3002
```

5. Optional local ingest service (`apps/ingest`):

```bash
sh apps/ingest/scripts/setup.sh
apps/ingest/.venv/bin/uvicorn app.main:app --app-dir apps/ingest --port 8000
```

## Security and Reliability

- **Password Hashing and Migration**: New passwords are hashed with `bcrypt` (`bcryptjs`, 12 rounds). Verification supports legacy `scrypt` hashes and transparently upgrades them to `bcrypt` upon successful login.
- **Session Management**: Uses HTTP-only HMAC-SHA256 signed `grocify_session` cookies configured via `SESSION_SECRET` (no JWTs).
- **Household Authorization**: All household resources enforce membership and role checks through `HouseholdAccessService`.
- **Upload and Rate Limits**: Express JSON body size is capped at `8mb`, receipt image uploads enforce an explicit MIME type allowlist and base64 length limit, and authentication/import endpoints use a Redis-backed rate limiter (`RateLimitGuard`).
- **Offline Replay Safety**: Offline mutations queue in IndexedDB and replay with `X-Idempotency-Key` lease protection.

## Testing and Verification

- **API Unit and Integration Tests (Jest + Supertest)**:

```bash
npm run test:api
```

- **Production Builds**:

```bash
npm run build:api
npm run build:web
```

- **End-to-End Browser QA Suite (Playwright)**:

```bash
npm run qa:browser
```

- **Docker Compose Configuration Validation**:

```bash
docker compose --env-file infra/.env.example -f infra/docker-compose.yml config --services
docker compose --env-file infra/.env.example -f infra/docker-compose.yml --profile ingest config --services
```

## Additional Documentation

- [Architecture Overview](docs/architecture.md)
- [Execution and Verification Log](docs/execution-log.md)
- [Ingest Service Notes](apps/ingest/README.md)
