import { enqueueOutbox, listOutbox, removeOutbox } from './offline';
import type {
  AlertPreferences,
  BarcodeLookupResult,
  DailyDigest,
  ExpiryAlert,
  GroceryList,
  GroceryListEntry,
  HouseholdDetail,
  HouseholdSummary,
  InventoryItem,
  MembershipSummary,
  ItemPriceHistoryResponse,
  MeResponse,
  PriceObservation,
  ReceiptImport,
  RecipeView,
  UserSummary,
} from './types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'message' in data
        ? Array.isArray((data as { message: unknown }).message)
          ? (data as { message: string[] }).message.join(', ')
          : String((data as { message: unknown }).message)
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }

  return data as T;
}

function isNetworkFailure(err: unknown): boolean {
  return (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
}

async function mutateWithOutbox<T>(
  householdId: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  label: string,
  body?: unknown,
  optimistic?: () => T,
): Promise<{ queued: boolean; data: T }> {
  const idempotencyKey = typeof crypto !== 'undefined' ? crypto.randomUUID() : String(Date.now());
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOutbox({ householdId, idempotencyKey, method, path, body, label });
    return { queued: true, data: (optimistic ? optimistic() : ({ ok: true } as T)) };
  }
  try {
    const data = await request<T>(path, {
      method,
      headers: { 'X-Idempotency-Key': idempotencyKey },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { queued: false, data };
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueueOutbox({ householdId, idempotencyKey, method, path, body, label });
      return { queued: true, data: (optimistic ? optimistic() : ({ ok: true } as T)) };
    }
    throw err;
  }
}

export async function flushOutbox(): Promise<{
  synced: number;
  remaining: number;
  authExpired: boolean;
  errors: string[];
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pending = await listOutbox();
    return { synced: 0, remaining: pending.length, authExpired: false, errors: [] };
  }

  const pending = await listOutbox();
  let synced = 0;
  const errors: string[] = [];

  for (const item of pending) {
    try {
      const isListCreate =
        item.method === 'POST' && /^\/list\/[^/]+\/entries$/.test(item.path);
      const bodyObj =
        isListCreate && item.body && typeof item.body === 'object'
          ? (item.body as Record<string, unknown>)
          : null;
      const postBody =
        bodyObj && 'checked' in bodyObj
          ? (({ checked: _c, ...rest }) => rest)(bodyObj)
          : item.body;

      const created = await request<{ id?: string }>(item.path, {
        method: item.method,
        headers: { 'X-Idempotency-Key': item.idempotencyKey },
        body: postBody !== undefined ? JSON.stringify(postBody) : undefined,
      });

      if (isListCreate && bodyObj?.checked === true && created?.id) {
        await request(`/list/entries/${created.id}`, {
          method: 'PATCH',
          headers: { 'X-Idempotency-Key': `${item.idempotencyKey}-check` },
          body: JSON.stringify({ checked: true }),
        });
      }

      await removeOutbox(item.id);
      synced += 1;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Preserve queued edits when session expires
        const left = await listOutbox();
        return { synced, remaining: left.length, authExpired: true, errors };
      }
      // Retryable conflicts/rate-limits/5xx must keep the mutation in the outbox
      if (err instanceof ApiError && (err.status === 409 || err.status === 429 || err.status >= 500)) {
        errors.push(`${item.label}: ${err.message} (will retry)`);
        continue;
      }
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        errors.push(`${item.label}: ${err.message}`);
        await removeOutbox(item.id);
        continue;
      }
      break;
    }
  }

  const left = await listOutbox();
  return { synced, remaining: left.length, authExpired: false, errors };
}

export const api = {
  register(body: { email: string; name: string; password: string }) {
    return request<{ user: UserSummary }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  login(body: { email: string; password: string }) {
    return request<{ user: UserSummary }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  logout() {
    return request<{ ok: boolean }>('/auth/logout', { method: 'POST' });
  },
  me() {
    return request<MeResponse>('/auth/me');
  },
  listHouseholds() {
    return request<MembershipSummary[]>('/households');
  },
  getHousehold(householdId: string) {
    return request<HouseholdDetail>(`/households/${householdId}`);
  },
  createHousehold(body: { name: string; timezone?: string }) {
    return request<HouseholdSummary>('/households', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  listInventory(householdId: string, category?: string) {
    const params = new URLSearchParams({ householdId });
    if (category && category !== 'All') params.set('category', category);
    return request<InventoryItem[]>(`/inventory?${params.toString()}`);
  },
  createInventoryItem(body: {
    householdId: string;
    name: string;
    category?: string;
    quantity?: number;
    unit?: string;
    threshold?: number;
    location?: string;
    barcode?: string;
    emoji?: string;
    expiry?: string;
    storeId?: string;
    aisleId?: string;
  }) {
    return mutateWithOutbox<InventoryItem>(
      body.householdId,
      'POST',
      '/inventory',
      `Add ${body.name}`,
      body,
      () => ({
        id: `offline-${Date.now()}`,
        householdId: body.householdId,
        name: body.name,
        category: body.category || 'Other',
        quantity: body.quantity ?? 1,
        unit: body.unit || 'pieces',
        threshold: body.threshold ?? 1,
        location: body.location ?? null,
        emoji: body.emoji ?? null,
        expiry: body.expiry ?? null,
        updatedAt: new Date().toISOString(),
      }),
    );
  },
  updateInventoryItem(
    householdId: string,
    id: string,
    body: Partial<{
      name: string;
      category: string;
      quantity: number;
      unit: string;
      threshold: number;
      location: string;
      emoji: string;
      expiry: string | null;
      storeId: string | null;
      aisleId: string | null;
    }>,
  ) {
    return mutateWithOutbox<InventoryItem>(
      householdId,
      'PATCH',
      `/inventory/${id}`,
      `Update ${body.name || 'item'}`,
      body,
    );
  },
  deleteInventoryItem(householdId: string, id: string) {
    return mutateWithOutbox<{ ok: boolean }>(
      householdId,
      'DELETE',
      `/inventory/${id}`,
      'Delete pantry item',
    );
  },
  listGroceryLists(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<GroceryList[]>(`/list?${params.toString()}`);
  },
  addListEntry(
    householdId: string,
    listId: string,
    body: { name: string; quantity?: string },
  ) {
    return mutateWithOutbox<GroceryListEntry>(
      householdId,
      'POST',
      `/list/${listId}/entries`,
      `Add ${body.name} to list`,
      body,
      () => ({
        id: `offline-${Date.now()}`,
        listId,
        name: body.name,
        quantity: body.quantity || '1',
        checked: false,
        source: 'manual',
        createdAt: new Date().toISOString(),
      }),
    );
  },
  updateListEntry(
    householdId: string,
    entryId: string,
    body: Partial<{ name: string; quantity: string; checked: boolean }>,
  ) {
    return mutateWithOutbox<GroceryListEntry>(
      householdId,
      'PATCH',
      `/list/entries/${entryId}`,
      'Update list item',
      body,
    );
  },
  deleteListEntry(householdId: string, entryId: string) {
    return mutateWithOutbox<{ ok: boolean }>(
      householdId,
      'DELETE',
      `/list/entries/${entryId}`,
      'Remove list item',
    );
  },
  listRecipes(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<RecipeView[]>(`/recipes?${params.toString()}`);
  },
  createRecipe(body: {
    householdId: string;
    title: string;
    description?: string;
    prepTimeMin?: number;
    steps: string[];
    ingredients: Array<{ name: string; quantity?: number; unit?: string; optional?: boolean }>;
  }) {
    return request<RecipeView>('/recipes', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  addMissingRecipeIngredients(recipeId: string, listId?: string) {
    return request<{ listId: string; addedCount: number }>(`/recipes/${recipeId}/add-missing`, {
      method: 'POST',
      body: JSON.stringify(listId ? { listId } : {}),
    });
  },
  listPrices(householdId: string, itemName?: string) {
    const params = new URLSearchParams({ householdId });
    if (itemName) params.set('itemName', itemName);
    return request<PriceObservation[]>(`/prices?${params.toString()}`);
  },
  getItemPriceHistory(inventoryItemId: string) {
    return request<ItemPriceHistoryResponse>(`/prices/item/${inventoryItemId}`);
  },
  createPrice(body: {
    householdId: string;
    storeId: string;
    inventoryItemId?: string;
    itemName: string;
    priceCents: number;
    currency?: string;
    unit?: string;
  }) {
    return request<PriceObservation>('/prices', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  listImports(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<ReceiptImport[]>(`/import?${params.toString()}`);
  },
  lookupBarcode(householdId: string, code: string) {
    const params = new URLSearchParams({ householdId, code });
    return request<BarcodeLookupResult>(`/import/barcode?${params.toString()}`);
  },
  createReceiptImport(body: { householdId: string; storeId?: string; rawText: string }) {
    return request<{ import: ReceiptImport; job: { queued: boolean } }>('/import/receipt', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  createReceiptImage(body: {
    householdId: string;
    storeId?: string;
    filename: string;
    contentType: string;
    imageBase64: string;
  }) {
    return request<{ import: ReceiptImport; ingestUsed: boolean }>('/import/receipt-image', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  reviewReceiptLine(
    importId: string,
    lineId: string,
    body: Partial<{
      parsedName: string;
      quantity: number;
      unit: string;
      priceCents: number | null;
      status: 'PENDING' | 'SKIPPED';
    }>,
  ) {
    return request<ReceiptImport['lines'][number]>(`/import/${importId}/lines/${lineId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },
  applyReceiptImport(importId: string, lineIds?: string[]) {
    return request<{ appliedCount: number }>(`/import/${importId}/apply`, {
      method: 'POST',
      body: JSON.stringify(lineIds?.length ? { lineIds } : {}),
    });
  },
  listAlerts(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<ExpiryAlert[]>(`/alerts?${params.toString()}`);
  },
  dismissAlert(alertId: string) {
    return request<{ id: string; status: string }>(`/alerts/${alertId}/dismiss`, {
      method: 'PATCH',
    });
  },
  addAlertToList(alertId: string) {
    return request<{ added: boolean }>(`/alerts/${alertId}/add-to-list`, {
      method: 'POST',
    });
  },
  getAlertPreferences(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<AlertPreferences>(`/alerts/preferences?${params.toString()}`);
  },
  updateAlertPreferences(body: {
    householdId: string;
    expiryAlerts?: boolean;
    expiryLeadDays?: number;
    restockAlerts?: boolean;
  }) {
    return request<AlertPreferences>('/alerts/preferences', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },
  getDailyDigest(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<DailyDigest>(`/alerts/digest?${params.toString()}`);
  },
  triggerDigest(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<{ queued: boolean; jobId?: string }>(
      `/jobs/digest?${params.toString()}`,
      { method: 'POST' },
    );
  },
  triggerRestock(householdId: string) {
    const params = new URLSearchParams({ householdId });
    return request<{ queued: boolean; jobId?: string; result?: { added?: number } }>(
      `/jobs/restock?${params.toString()}`,
      { method: 'POST' },
    );
  },
};
