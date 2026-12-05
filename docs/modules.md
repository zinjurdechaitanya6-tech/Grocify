# Modules & Components

| Module | Path | Responsibility | Main interfaces |
|---|---|---|---|
| HTTP server and API | `server.js` | Serves static PWA assets, initializes JSON data, handles state, pantry, list, and activity routes | `GET /api/state`; REST writes under `/api/items`, `/api/list`, `/api/activity` |
| App shell | `public/index.html` | Semantic page structure, dashboard shell, navigation, install metadata links | Loads `/styles.css` and `/app.js` |
| Responsive UI | `public/styles.css` | Desktop and mobile layout, tables/cards, dialogs, status badges | CSS breakpoints at 1100, 800, and 520px |
| Client state and interactions | `public/app.js` | Fetch/cache state, view rendering, forms, recipe matching, usage decrement, restock suggestions, activity, queued mutations | REST API, local storage, browser events |
| Offline shell | `public/sw.js` | Precaches shell files and serves cache fallback for same-origin GET requests | Service worker install/activate/fetch events |
| PWA metadata and icon | `public/manifest.webmanifest`, `public/icon.svg` | App name, standalone display, theme, install icon | Linked by the HTML shell |
| Persistent data | `data/pantry.json` | Shared server-side items, shopping list, and activity | Read/written by `server.js` |

## Core client functions

- `api(path, method, body)`: calls the API and queues failed writes.
- `renderOverview()`, `renderPantry()`, `renderList()`, `renderRecipes()`: draw the app views.
- `ensureRestockSuggestions()`: adds a list entry for pantry items whose quantity is at or below their threshold when no active matching entry exists.
- `addItemModal()`, `quickAddModal()`, `scanModal()`, `recipeModal()`: provide item, list, capture, and recipe interactions.
- `syncQueue()`: retries queued writes after connectivity returns.

The household names and member identities are demo UI values, not authenticated user accounts.

## Recent review fixes

- Recipe ingredient buttons now read the recipe ingredient attribute correctly.
- Mutations call the active-view renderer so pantry/list screens do not query dashboard-only elements.
- Offline sync completion uses the visible toast helper.
- Recipe match counts and missing-item lists are computed from current pantry quantities; each recipe has its own steps.
- Pantry filter chips include every category offered by the item form.

## Proposed target module map (partially scaffolded)

| Target path | Module boundary | Responsibility |
|---|---|---|
| apps/web | Next.js PWA | Responsive UI, auth screens, IndexedDB cache/outbox, offline reconciliation |
| apps/api/auth | NestJS Auth | Sessions and account lifecycle |
| apps/api/households | NestJS Households | Membership, invitations, household authorization |
| apps/api/inventory | NestJS Inventory | Pantry items, quantities, expiry, thresholds |
| apps/api/lists | NestJS Lists | Shared lists and entries |
| apps/api/recipes | NestJS Recipes | Recipe catalog and pantry matching |
| apps/api/prices | NestJS Prices | Stores, aisles, and price history |
| apps/api/imports | NestJS Imports | Receipt upload/review lifecycle and job enqueueing |
| apps/api/prisma | Prisma | PostgreSQL schema, migrations, and data access |
| apps/api/workers | BullMQ | Expiry alerts, restock evaluation, and import jobs |
| apps/ingest | Optional FastAPI | OCR/NER and barcode lookup adapters |
| infra | Local/runtime support | PostgreSQL, Redis, Compose, seed data, environment examples |

The web, API, ingest, infrastructure, and Prisma paths are scaffolded. Auth, Households, Inventory, and Lists are implemented as NestJS modules. Recipes, prices, imports, background workers, and runtime Redis integration remain planned; the source files in the top table describe the legacy root demo.


## Implemented NestJS modules (Step 4)

- Auth: account registration/login, asynchronous scrypt password verification, HMAC session cookies, and a request guard.
- Prisma: shared PrismaClient lifecycle provider.
- Households: membership listing/creation, household details, and admin-gated membership changes.
- Inventory: household-scoped item CRUD and store/aisle reference checks.
- Lists: household-scoped list and entry CRUD with inventory/member reference checks.

Endpoint smoke results are reported by Antigravity in the execution log. The smoke suite has not been rerun after the latest review fixes.
