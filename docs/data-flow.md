# Data Flow

> Status: Documented from current implementation (`server.js`, `public/app.js`, `public/sw.js`)

## 1. End-to-End Pipeline
1. **Boot & Hydration:** On load (`boot()` in `public/app.js`), the client calls `GET /api/state`. On success, it saves `state` (`{ items, list, activity }`) to `localStorage` (`pantrypal-v1`). On network failure, it falls back to `cached()`.
2. **Automatic Restock Check:** `ensureRestockSuggestions()` scans `state.items` for any item where `quantity <= threshold` that is not already an unchecked entry on `state.list`. Missing entries are prepended to `state.list` with `addedBy: "Grocify"` and `POST /api/list` is sent.
3. **User Mutations (Optimistic + API + Queue):**
   - Pantry CRUD (`POST /api/items`, `PUT /api/items/:id`, `DELETE /api/items/:id`), shopping-list CRUD (`POST /api/list`, `PUT /api/list/:id`, `DELETE /api/list/:id`), and activity logging (`POST /api/activity`) update in-memory `state` and `localStorage` immediately, then call `api(path, method, body)`.
   - If `fetch('/api' + path)` fails for any non-`GET` method, `api()` pushes `{ path, method, body }` into `localStorage` (`pantrypal-queue-v1`).
4. **Online Sync & Multi-Client Polling:**
   - `window` `online` listener triggers `syncQueue()` and `refresh()`.
   - Every 15 seconds (`setInterval`), if `navigator.onLine` is true and the offline queue is empty, `refresh()` fetches `GET /api/state` and re-renders the active view.
5. **Server Persistence:** `server.js` mutates the in-memory `db` object and writes the entire JSON document to `data/pantry.json` via `save()`.

## 2. API Contracts (`server.js`)
| Endpoint | Method | Purpose | Response |
| :--- | :--- | :--- | :--- |
| `/api/state` | `GET` | Return full `{ items, list, activity }` state | `200` JSON |
| `/api/items` | `POST` | Create pantry item (`quantity`, `threshold`, `updatedAt`) | `201` item JSON |
| `/api/items/:id` | `PUT` | Update pantry item fields and `updatedAt` | `200` item JSON |
| `/api/items/:id` | `DELETE` | Remove pantry item | `200` `{ ok: true }` |
| `/api/list` | `POST` | Add shopping list entry (`checked: false`, `addedBy: "You"` default) | `201` entry JSON |
| `/api/list/:id` | `PUT` | Update shopping list entry (e.g. `checked`) | `200` entry JSON |
| `/api/list/:id` | `DELETE` | Remove shopping list entry | `200` `{ ok: true }` |
| `/api/activity` | `POST` | Prepend activity entry (capped at 20 entries) | `201` activity JSON |

## 3. Expiry & Status Calculation (`public/app.js`)
- `localDate(date)` parses `YYYY-MM-DD` at local noon (`12:00`) to avoid UTC-midnight off-by-one shifts.
- `daysLeft(date)` computes rounded day difference from today's local noon.
- `itemStatus(item)`:
  - `quantity <= threshold` → `Running low` (`low`)
  - `expiry && daysLeft(expiry) <= 3` → `Use soon` (`expiring`)
  - Otherwise → `In stock` (`ok`)
- Dashboard `USE THESE SOON` (`#statSoon`) counts items with `0 <= daysLeft(expiry) <= 3`.

## Target flow (planned, not implemented)

1. An authenticated Next.js client loads household data from the NestJS API and caches permitted records in IndexedDB.
2. User actions create household-authorized API requests. When offline, supported inventory/list mutations enter an IndexedDB outbox with stable idempotency keys.
3. The API validates the user, household membership, payload, and domain rules, then commits changes through Prisma to PostgreSQL.
4. API transactions enqueue BullMQ jobs for expiry reminders, restock evaluation, or asynchronous receipt processing when needed.
5. Workers load authoritative records, perform retry-safe calculations, and persist suggestions/import results. Notification delivery follows household preferences.
6. The optional FastAPI ingestion service processes OCR/barcode requests and returns candidate structured data; the user reviews uncertain lines before inventory is changed.
7. On reconnect, the web client replays outbox entries, reconciles server versions, and refreshes household state.

The target offline outbox and background jobs are not implemented. The Prisma schema and initial migration have been applied to the isolated development PostgreSQL container on port 5435, and the demo seed has been verified there. The NestJS API now uses Prisma for Auth, Households, Inventory, and Lists. The legacy root app still uses localStorage, a JSON file, a separate simple REST API, and a Service Worker.

## 4. Prisma PostgreSQL Schema (`apps/api/prisma/schema.prisma`)
- **Connection:** Configured via `DATABASE_URL` environment variable (`env("DATABASE_URL")`).
- **Household-scoped models:** `User`, `Household`, `HouseholdMembership` (`ADMIN` / `MEMBER`), `Store`, `StoreAisle`, `InventoryItem`, `InventoryLot`, `GroceryList`, `GroceryListEntry`, `Recipe`, `RecipeIngredient`, `PriceObservation`, `ReceiptImport`, `ReceiptLine`, and `NotificationPreference`.
- **Quantities & Units:** `Unit` enum covers `PIECE`, `CARTON`, `BAG`, `LOAF`, `PACK`, `BOTTLE`, `BLOCK`, `GRAM`, `KILOGRAM`, `MILLILITER`, `LITER`, `OUNCE`, `POUND`, `OTHER`; custom unit labels (<= 32 chars) are validated and preserved in `InventoryLot.unitLabel` when `unit = OTHER`. Quantities (`InventoryLot.quantity`, `InventoryItem.threshold`, `RecipeIngredient.quantity`, `ReceiptLine.quantity`) use PostgreSQL `DECIMAL(12, 3)` to prevent floating-point rounding.
- **Lot Mapping Rules (`InventoryService`):**
  - **Read / Response:** `InventoryItem` responses compute aggregate `quantity` (sum of lot quantities matching the primary lot's unit so mixed units are never summed together), `unit`, `mixedUnits`, `expiry` (earliest active lot expiry, or `null`), and include `lots[]`.
  - **Mixed-unit guard:** Aggregate `quantity` and `unit` edits via `PATCH /inventory/:id` are rejected with `400` when an item has mixed-unit lots.
  - **Create (`POST /inventory`):** Transactionally creates the `InventoryItem` and an initial `InventoryLot`.
  - **Decrement / `- Use` (`PATCH /inventory/:id` with lower `quantity`):** Consumes FEFO across lots ordered by `expiry ASC NULLS LAST, createdAt ASC`, flooring each lot at `0`.
  - **Increase (`PATCH /inventory/:id` with higher `quantity`):** Adds the positive delta to the latest lot (or creates a lot if none exist).
  - **Expiry edit (`PATCH /inventory/:id` with `expiry`):** Updates the earliest-expiring active lot's `expiry` (or first lot's `expiry`).
  - **Unit edit (`PATCH /inventory/:id` with `unit`):** Maps the UI string to `Unit` and updates the item's lots.
- **Seed (`apps/api/prisma/seed.ts`):** Idempotently seeds demo household `The Hendersons` with members (`Jordan Henderson`, `Maya Henderson`), `Neighborhood Market`, 4 pantry items with `InventoryLot` records, and 3 grocery list entries.


## Implemented NestJS API flow (Step 4)

- Auth: POST /auth/register and POST /auth/login set an HttpOnly session cookie and return user data; POST /auth/logout clears the cookie; GET /auth/me requires a valid session.
- Households: authenticated users can list/create households and view details; admins can add members, change roles, or remove members.
- Inventory: household members can list, create, update, and delete items. Store and aisle references are checked against the item's household and store.
- Lists: household members can create lists and manage entries. List ownership, linked inventory items, and acting household members are checked.
- The API uses a global validation pipe with field whitelisting and rejection of unknown fields. These routes are not yet connected to the Next.js UI.
