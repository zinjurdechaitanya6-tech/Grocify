import type { GroceryList, InventoryItem } from './types';

export interface OutboxMutation {
  id: string;
  idempotencyKey: string;
  householdId: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  label: string;
  createdAt: number;
}

interface CachedHouseholdData {
  householdId: string;
  items: InventoryItem[];
  lists: GroceryList[];
  updatedAt: number;
}

const DB_NAME = 'grocify-offline-v1';
const DB_VERSION = 1;
const CACHE_STORE = 'cache';
const OUTBOX_STORE = 'outbox';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: 'householdId' });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveHouseholdCache(
  householdId: string,
  items: InventoryItem[],
  lists: GroceryList[],
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const payload: CachedHouseholdData = {
        householdId,
        items,
        lists,
        updatedAt: Date.now(),
      };
      tx.objectStore(CACHE_STORE).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cache write errors when IndexedDB is unavailable
  }
}

export async function saveHouseholdListsCache(
  householdId: string,
  lists: GroceryList[],
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const store = tx.objectStore(CACHE_STORE);
      const getReq = store.get(householdId);
      getReq.onsuccess = () => {
        const existing = getReq.result as CachedHouseholdData | undefined;
        const payload: CachedHouseholdData = {
          householdId,
          items: existing?.items ?? [],
          lists,
          updatedAt: Date.now(),
        };
        store.put(payload);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cache write errors when IndexedDB is unavailable
  }
}

export async function loadHouseholdCache(
  householdId: string,
): Promise<{ items: InventoryItem[]; lists: GroceryList[] } | null> {
  try {
    const db = await openDb();
    const record = await new Promise<CachedHouseholdData | undefined>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const req = tx.objectStore(CACHE_STORE).get(householdId);
      req.onsuccess = () => resolve(req.result as CachedHouseholdData | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record ? { items: record.items, lists: record.lists } : null;
  } catch {
    return null;
  }
}

export async function listOutbox(): Promise<OutboxMutation[]> {
  try {
    const db = await openDb();
    const items = await new Promise<OutboxMutation[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE).getAll();
      req.onsuccess = () => resolve((req.result as OutboxMutation[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export function coalesceOutboxMutation(
  existing: OutboxMutation[],
  incoming: OutboxMutation,
): {
  next: OutboxMutation[];
  put?: OutboxMutation;
  deleteId?: string;
} {
  const pendingInvMatch = incoming.path.match(/^\/inventory\/pending-(.+)$/);
  const pendingListMatch = incoming.path.match(/^\/list\/entries\/pending-(.+)$/);
  const targetPostId = pendingInvMatch?.[1] || pendingListMatch?.[1];

  if (targetPostId) {
    const postIdx = existing.findIndex(
      (m) => m.id === targetPostId && m.method === 'POST',
    );
    if (postIdx >= 0) {
      const target = existing[postIdx];
      if (incoming.method === 'PATCH') {
        const merged: OutboxMutation = {
          ...target,
          body: {
            ...((target.body as Record<string, unknown>) || {}),
            ...((incoming.body as Record<string, unknown>) || {}),
          },
          label: incoming.label || target.label,
        };
        const next = existing.map((m, idx) => (idx === postIdx ? merged : m));
        return { next, put: merged };
      }
      if (incoming.method === 'DELETE') {
        const next = existing.filter((_, idx) => idx !== postIdx);
        return { next, deleteId: target.id };
      }
    }
  }

  return { next: [...existing, incoming], put: incoming };
}

export async function enqueueOutbox(
  mutation: Omit<OutboxMutation, 'id' | 'createdAt' | 'idempotencyKey'> & {
    idempotencyKey?: string;
  },
): Promise<OutboxMutation> {
  const entry: OutboxMutation = {
    ...mutation,
    id: crypto.randomUUID(),
    idempotencyKey: mutation.idempotencyKey || crypto.randomUUID(),
    createdAt: Date.now(),
  };
  const existing = await listOutbox();
  const plan = coalesceOutboxMutation(existing, entry);

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    const store = tx.objectStore(OUTBOX_STORE);
    if (plan.deleteId) {
      store.delete(plan.deleteId);
    }
    if (plan.put) {
      store.put(plan.put);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return plan.put ?? entry;
}

export async function removeOutbox(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function applyOutboxToState(
  householdId: string,
  baseItems: InventoryItem[],
  baseLists: GroceryList[],
  outbox: OutboxMutation[],
): { items: InventoryItem[]; lists: GroceryList[] } {
  let items = baseItems.map((i) => ({ ...i }));
  let lists = baseLists.map((l) => ({
    ...l,
    entries: l.entries.map((e) => ({ ...e })),
  }));

  for (const m of outbox) {
    if (m.householdId !== householdId) continue;

    if (m.method === 'POST' && m.path === '/inventory') {
      const b = (m.body || {}) as Partial<InventoryItem>;
      items.unshift({
        id: `pending-${m.id}`,
        householdId,
        name: b.name || 'New item',
        category: b.category || 'Other',
        quantity: Number(b.quantity ?? 1),
        unit: b.unit || 'pieces',
        threshold: Number(b.threshold ?? 1),
        location: b.location ?? null,
        emoji: b.emoji ?? null,
        expiry: b.expiry ?? null,
        updatedAt: new Date(m.createdAt).toISOString(),
      });
    } else if (m.method === 'PATCH' && m.path.startsWith('/inventory/')) {
      const id = m.path.slice('/inventory/'.length);
      const b = (m.body || {}) as Partial<InventoryItem>;
      items = items.map((item) => (item.id === id ? { ...item, ...b } : item));
    } else if (m.method === 'DELETE' && m.path.startsWith('/inventory/')) {
      const id = m.path.slice('/inventory/'.length);
      items = items.filter((item) => item.id !== id);
    } else if (m.method === 'POST' && /^\/list\/[^/]+\/entries$/.test(m.path)) {
      const listId = m.path.split('/')[2];
      const b = (m.body || {}) as { name?: string; quantity?: string; checked?: boolean };
      lists = lists.map((list) =>
        list.id === listId
          ? {
              ...list,
              entries: [
                {
                  id: `pending-${m.id}`,
                  listId,
                  name: b.name || 'New item',
                  quantity: b.quantity || '1',
                  checked: Boolean(b.checked),
                  source: 'manual',
                  createdAt: new Date(m.createdAt).toISOString(),
                },
                ...list.entries,
              ],
            }
          : list,
      );
    } else if (m.method === 'PATCH' && m.path.startsWith('/list/entries/')) {
      const entryId = m.path.slice('/list/entries/'.length);
      const b = (m.body || {}) as Partial<{ name: string; quantity: string; checked: boolean }>;
      lists = lists.map((list) => ({
        ...list,
        entries: list.entries.map((e) => (e.id === entryId ? { ...e, ...b } : e)),
      }));
    } else if (m.method === 'DELETE' && m.path.startsWith('/list/entries/')) {
      const entryId = m.path.slice('/list/entries/'.length);
      lists = lists.map((list) => ({
        ...list,
        entries: list.entries.filter((e) => e.id !== entryId),
      }));
    }
  }

  return { items, lists };
}
