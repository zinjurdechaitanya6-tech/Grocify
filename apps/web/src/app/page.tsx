'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AlertPreferencesPanel } from '@/components/AlertPreferencesPanel';
import { AuthCard } from '@/components/AuthCard';
import { BarcodeModal } from '@/components/BarcodeModal';
import { ImportPanel } from '@/components/ImportPanel';
import { ListPanel } from '@/components/ListPanel';
import { PantryPanel } from '@/components/PantryPanel';
import { PricesPanel } from '@/components/PricesPanel';
import { RecipesPanel } from '@/components/RecipesPanel';
import { api, ApiError, flushOutbox } from '@/lib/api';
import {
  applyOutboxToState,
  listOutbox,
  loadHouseholdCache,
  saveHouseholdCache,
  saveHouseholdListsCache,
} from '@/lib/offline';
import type {
  AlertPreferences,
  DailyDigest,
  ExpiryAlert,
  GroceryList,
  InventoryItem,
  MeResponse,
  PriceObservation,
  ReceiptImport,
  RecipeView,
  StoreSummary,
} from '@/lib/types';

type TabKey = 'pantry' | 'recipes' | 'prices' | 'import' | 'settings';

const LIST_POLL_INTERVAL_MS = 5000;

export default function HomePage() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('pantry');
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string>('');
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [recipes, setRecipes] = useState<RecipeView[]>([]);
  const [prices, setPrices] = useState<PriceObservation[]>([]);
  const [imports, setImports] = useState<ReceiptImport[]>([]);
  const [alerts, setAlerts] = useState<ExpiryAlert[]>([]);
  const [alertPrefs, setAlertPrefs] = useState<AlertPreferences | null>(null);
  const [digest, setDigest] = useState<DailyDigest | null>(null);
  const [refreshingDigest, setRefreshingDigest] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [creatingHousehold, setCreatingHousehold] = useState(false);
  const [showDashboardBarcode, setShowDashboardBarcode] = useState(false);

  const [isOnline, setIsOnline] = useState(true);
  const [outboxCount, setOutboxCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const activeHouseholdRef = useRef(selectedHouseholdId);
  const listPollInFlightRef = useRef(false);

  useEffect(() => {
    activeHouseholdRef.current = selectedHouseholdId;
  }, [selectedHouseholdId]);

  const refreshOutboxCount = useCallback(async () => {
    const queued = await listOutbox();
    setOutboxCount(queued.length);
  }, []);

  const loadSession = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const profile = await api.me();
      setMe(profile);
      setSelectedHouseholdId((prev) => {
        if (prev && profile.memberships.some((m) => m.household.id === prev)) {
          return prev;
        }
        return profile.memberships[0]?.household.id || '';
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMe(null);
      } else {
        setAuthError(err instanceof ApiError ? err.message : 'Unable to reach API');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadHouseholdData = useCallback(async (householdId: string) => {
    if (!householdId) {
      setStores([]);
      setItems([]);
      setLists([]);
      setRecipes([]);
      setPrices([]);
      setImports([]);
      setAlerts([]);
      setAlertPrefs(null);
      return;
    }
    setDataLoading(true);
    setDataError(null);
    try {
      const [
        hhDetail,
        inv,
        listData,
        recipeData,
        priceData,
        importData,
        alertData,
        prefData,
        digestData,
      ] = await Promise.all([
        api.getHousehold(householdId),
        api.listInventory(householdId),
        api.listGroceryLists(householdId),
        api.listRecipes(householdId),
        api.listPrices(householdId),
        api.listImports(householdId),
        api.listAlerts(householdId),
        api.getAlertPreferences(householdId),
        api.getDailyDigest(householdId),
      ]);
      const outbox = await listOutbox();
      const reconciled = applyOutboxToState(householdId, inv, listData, outbox);
      setStores(hhDetail.stores || []);
      setItems(reconciled.items);
      setLists(reconciled.lists);
      setRecipes(recipeData);
      setPrices(priceData);
      setImports(importData);
      setAlerts(alertData);
      setAlertPrefs(prefData);
      setDigest(digestData);
      await saveHouseholdCache(householdId, inv, listData);
    } catch (err) {
      const [cached, outbox] = await Promise.all([
        loadHouseholdCache(householdId),
        listOutbox(),
      ]);
      if (cached) {
        const reconciled = applyOutboxToState(householdId, cached.items, cached.lists, outbox);
        setItems(reconciled.items);
        setLists(reconciled.lists);
        setDataError('Offline · showing cached pantry and shopping list.');
      } else {
        setDataError(err instanceof ApiError ? err.message : 'Failed to load household data');
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  const refreshSharedLists = useCallback(async (householdId: string) => {
    if (!householdId || listPollInFlightRef.current) return;
    listPollInFlightRef.current = true;
    try {
      const serverLists = await api.listGroceryLists(householdId);
      if (activeHouseholdRef.current !== householdId) return;
      const outbox = await listOutbox();
      if (activeHouseholdRef.current !== householdId) return;
      const reconciled = applyOutboxToState(householdId, [], serverLists, outbox);
      setLists(reconciled.lists);
      await saveHouseholdListsCache(householdId, serverLists);
    } catch {
      // Background list poll ignores transient errors to preserve current/cached state
    } finally {
      listPollInFlightRef.current = false;
    }
  }, []);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const result = await flushOutbox();
      setOutboxCount(result.remaining);
      if (result.authExpired) {
        setSyncNotice('Session expired — sign in to sync queued changes.');
      } else if (result.errors.length > 0) {
        setSyncNotice(`Synced ${result.synced}; ${result.errors.join('; ')}`);
      } else if (result.synced > 0) {
        setSyncNotice(`Synced ${result.synced} offline change${result.synced === 1 ? '' : 's'}.`);
      }
      if (selectedHouseholdId && !result.authExpired) {
        await loadHouseholdData(selectedHouseholdId);
      }
    } finally {
      setSyncing(false);
    }
  }, [selectedHouseholdId, loadHouseholdData]);

  const handleHouseholdMutation = useCallback(
    async (queued?: boolean) => {
      const outbox = await listOutbox();
      setOutboxCount(outbox.length);
      if (queued && selectedHouseholdId) {
        const cached = await loadHouseholdCache(selectedHouseholdId);
        const baseItems = cached ? cached.items : items;
        const baseLists = cached ? cached.lists : lists;
        const optimistic = applyOutboxToState(selectedHouseholdId, baseItems, baseLists, outbox);
        setItems(optimistic.items);
        setLists(optimistic.lists);
        setSyncNotice('Saved offline — will sync when online.');
        return;
      }
      if (selectedHouseholdId) {
        await loadHouseholdData(selectedHouseholdId);
      }
    },
    [selectedHouseholdId, items, lists, loadHouseholdData],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    void refreshOutboxCount();

    const onOnline = () => {
      setIsOnline(true);
      void handleSync();
    };
    const onOffline = () => {
      setIsOnline(false);
      setSyncNotice('You are offline. Pantry and list edits will be queued.');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleSync, refreshOutboxCount]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (selectedHouseholdId) {
      loadHouseholdData(selectedHouseholdId);
    }
  }, [selectedHouseholdId, loadHouseholdData]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!me || !selectedHouseholdId || !isOnline) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setInterval> | null = null;

    const stopPolling = () => {
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    const startPolling = () => {
      if (cancelled || timerId !== null || document.visibilityState !== 'visible') return;
      timerId = setInterval(() => {
        if (!cancelled && document.visibilityState === 'visible') {
          void refreshSharedLists(selectedHouseholdId);
        }
      }, LIST_POLL_INTERVAL_MS);
    };

    const handleVisibilityChange = () => {
      if (cancelled) return;
      if (document.visibilityState === 'visible') {
        void refreshSharedLists(selectedHouseholdId);
        startPolling();
      } else {
        stopPolling();
      }
    };

    if (document.visibilityState === 'visible') {
      startPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [me, selectedHouseholdId, isOnline, refreshSharedLists]);

  async function handleCreateHousehold(e: FormEvent) {
    e.preventDefault();
    if (!newHouseholdName.trim()) return;
    setCreatingHousehold(true);
    setDataError(null);
    try {
      const created = await api.createHousehold({ name: newHouseholdName.trim() });
      setNewHouseholdName('');
      await loadSession();
      setSelectedHouseholdId(created.id);
    } catch (err) {
      setDataError(err instanceof ApiError ? err.message : 'Failed to create household');
    } finally {
      setCreatingHousehold(false);
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    setMe(null);
    setSelectedHouseholdId('');
    setStores([]);
    setItems([]);
    setLists([]);
    setRecipes([]);
    setPrices([]);
    setImports([]);
    setAlerts([]);
    setAlertPrefs(null);
  }

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="text-sm text-slate-600">Checking session…</div>
      </main>
    );
  }

  if (authError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
        <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold text-rose-800">Connection error</h1>
          <p className="mt-1 text-sm text-rose-700">{authError}</p>
          <button
            type="button"
            onClick={loadSession}
            className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!me) {
    return <AuthCard onSuccess={loadSession} />;
  }

  const tabs: Array<{ key: TabKey; label: string; shortLabel: string }> = [
    { key: 'pantry', label: 'Pantry & List', shortLabel: 'Home' },
    { key: 'recipes', label: `Recipes (${recipes.length})`, shortLabel: 'Recipes' },
    { key: 'prices', label: `Prices (${prices.length})`, shortLabel: 'Prices' },
    { key: 'import', label: `Receipt Import (${imports.length})`, shortLabel: 'Import' },
    { key: 'settings', label: 'Alert Settings', shortLabel: 'Alerts' },
  ];

  const lowStockCount = items.filter(
    (i) => i.quantity <= i.threshold || i.forecast?.shouldRestock,
  ).length;
  const activeList = lists.find((l) => l.isDefault) || lists[0];
  const listEntries = activeList?.entries || [];
  const listOpenCount = listEntries.filter((e) => !e.checked).length;
  let expiredLotCount = 0;
  let soonLotCount = 0;
  for (const item of items) {
    for (const lot of item.lots || []) {
      if (!lot.expiry) continue;
      const days = Math.ceil((new Date(lot.expiry).getTime() - Date.now()) / 86_400_000);
      if (days < 0) expiredLotCount += 1;
      else if (days <= 3) soonLotCount += 1;
    }
  }

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white">
              G
            </span>
            <div>
              <div className="text-sm font-semibold text-slate-900">Grocify</div>
              <div className="text-xs text-slate-500">{me.name}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                isOnline
                  ? outboxCount > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline && outboxCount === 0 ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span>
                {syncing
                  ? 'Syncing…'
                  : !isOnline
                    ? `Offline · ${outboxCount} queued`
                    : outboxCount > 0
                      ? `${outboxCount} pending`
                      : 'Online · Synced'}
              </span>
              {isOnline && outboxCount > 0 && !syncing && (
                <button
                  type="button"
                  onClick={() => void handleSync()}
                  className="ml-1 underline"
                >
                  Sync
                </button>
              )}
            </div>
            {me.memberships.length > 0 && (
              <select
                aria-label="Select household"
                value={selectedHouseholdId}
                onChange={(e) => setSelectedHouseholdId(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              >
                {me.memberships.map((m) => (
                  <option key={m.household.id} value={m.household.id}>
                    {m.household.name} ({m.role})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100"
            >
              Sign out
            </button>
          </div>
        </div>

        {me.memberships.length > 0 && (
          <nav className="mx-auto flex max-w-6xl flex-wrap gap-2 px-6 pb-3">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  activeTab === tab.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8 pb-24 sm:pb-8">
        {syncNotice && (
          <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-xs underline"
            >
              Dismiss
            </button>
          </div>
        )}
        {dataError && (
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{dataError}</span>
            {selectedHouseholdId && (
              <button
                type="button"
                onClick={() => loadHouseholdData(selectedHouseholdId)}
                className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {alerts.length > 0 && me.memberships.length > 0 && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-amber-900">
                Expiry alerts ({alerts.length})
              </h2>
            </div>
            <ul className="mt-2.5 space-y-2">
              {alerts.map((alert) => (
                <li
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3.5 py-2 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        alert.severity === 'EXPIRED'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {alert.severity === 'EXPIRED' ? 'Expired' : 'Expiring soon'}
                    </span>
                    <span className="font-medium text-slate-900">{alert.message}</span>
                    <span className="text-xs text-slate-500">
                      ({alert.lot.quantity} {alert.lot.unit})
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.addAlertToList(alert.id);
                        await loadHouseholdData(selectedHouseholdId);
                      }}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Add to list
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.dismissAlert(alert.id);
                        await loadHouseholdData(selectedHouseholdId);
                      }}
                      className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-stone-100"
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {me.memberships.length === 0 ? (
          <section className="mx-auto max-w-lg rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
            <h1 className="text-xl font-semibold text-slate-900">Create your first household</h1>
            <p className="mt-1 text-sm text-slate-600">
              Households keep your pantry items and shared grocery list organized together.
            </p>
            <form onSubmit={handleCreateHousehold} className="mt-5 flex gap-2">
              <input
                type="text"
                required
                placeholder="e.g. The Hendersons"
                value={newHouseholdName}
                onChange={(e) => setNewHouseholdName(e.target.value)}
                className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={creatingHousehold}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {creatingHousehold ? 'Creating…' : 'Create'}
              </button>
            </form>
          </section>
        ) : activeTab === 'pantry' ? (
          <div className="space-y-6">
            <section
              aria-label="Household KPIs"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Pantry stock
                </div>
                <div className="mt-1 text-2xl font-semibold text-slate-900">{items.length}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {lowStockCount} need{lowStockCount === 1 ? 's' : ''} restock
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Grocery list
                </div>
                <div className="mt-1 text-2xl font-semibold text-slate-900">{listOpenCount}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  to pick up ({listEntries.length} total)
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Expiry heat
                </div>
                <div className="mt-1 text-2xl font-semibold text-slate-900">
                  {expiredLotCount + soonLotCount}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {expiredLotCount} expired · {soonLotCount} soon · {alerts.length} alert
                  {alerts.length === 1 ? '' : 's'}
                </div>
              </div>
              <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Quick actions
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDashboardBarcode(true)}
                    className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Scan to add
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('recipes')}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50"
                  >
                    Browse recipes
                  </button>
                </div>
              </div>
            </section>

            {digest && (
              <section
                aria-label="Daily Digest"
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">Daily Digest</h2>
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {digest.digestDate} · 7:00 AM ({digest.timezone})
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{digest.summary}</p>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingDigest || !selectedHouseholdId}
                    onClick={async () => {
                      if (!selectedHouseholdId) return;
                      setRefreshingDigest(true);
                      try {
                        await api.triggerDigest(selectedHouseholdId);
                        const latest = await api.getDailyDigest(selectedHouseholdId);
                        setDigest(latest);
                      } finally {
                        setRefreshingDigest(false);
                      }
                    }}
                    className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-50 disabled:opacity-50"
                  >
                    {refreshingDigest ? 'Refreshing...' : 'Refresh digest'}
                  </button>
                </div>

                {(digest.expiryItems.length > 0 || digest.restockItems.length > 0) && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-amber-50/60 p-3">
                      <div className="text-xs font-semibold text-amber-900">
                        Upcoming expiry ({digest.expiryCount})
                      </div>
                      {digest.expiryItems.length === 0 ? (
                        <p className="mt-1 text-xs text-amber-800/80">No expiring items.</p>
                      ) : (
                        <ul className="mt-1.5 space-y-1 text-xs text-amber-950">
                          {digest.expiryItems.slice(0, 5).map((item) => (
                            <li key={item.alertId}>{item.message}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-xl bg-sky-50/60 p-3">
                      <div className="text-xs font-semibold text-sky-900">
                        Restock suggestions ({digest.restockCount})
                      </div>
                      {digest.restockItems.length === 0 ? (
                        <p className="mt-1 text-xs text-sky-800/80">No restock needed.</p>
                      ) : (
                        <ul className="mt-1.5 space-y-1 text-xs text-sky-950">
                          {digest.restockItems.slice(0, 5).map((item) => (
                            <li key={item.inventoryItemId}>
                              {item.name} · {item.quantity} {item.unit}
                              {item.daysUntilDepletion !== null
                                ? ` (~${item.daysUntilDepletion}d left)`
                                : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {showDashboardBarcode && (
              <BarcodeModal
                householdId={selectedHouseholdId}
                onClose={() => setShowDashboardBarcode(false)}
                onSaved={(queued) => handleHouseholdMutation(queued)}
              />
            )}

            <div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-3">
                <PantryPanel
                  householdId={selectedHouseholdId}
                  items={items}
                  stores={stores}
                  loading={dataLoading}
                  onChanged={handleHouseholdMutation}
                />
              </div>
              <div className="lg:col-span-2">
                <ListPanel
                  householdId={selectedHouseholdId}
                  lists={lists}
                  items={items}
                  loading={dataLoading}
                  onChanged={handleHouseholdMutation}
                />
              </div>
            </div>
          </div>
        ) : activeTab === 'recipes' ? (
          <RecipesPanel
            householdId={selectedHouseholdId}
            recipes={recipes}
            loading={dataLoading}
            onChanged={() => loadHouseholdData(selectedHouseholdId)}
          />
        ) : activeTab === 'prices' ? (
          <PricesPanel
            householdId={selectedHouseholdId}
            stores={stores}
            prices={prices}
            loading={dataLoading}
            onChanged={() => loadHouseholdData(selectedHouseholdId)}
          />
        ) : activeTab === 'import' ? (
          <ImportPanel
            householdId={selectedHouseholdId}
            stores={stores}
            imports={imports}
            loading={dataLoading}
            onChanged={() => loadHouseholdData(selectedHouseholdId)}
          />
        ) : (
          <AlertPreferencesPanel
            householdId={selectedHouseholdId}
            preferences={alertPrefs}
            loading={dataLoading}
            onSaved={() => loadHouseholdData(selectedHouseholdId)}
          />
        )}
      </main>

      {me.memberships.length > 0 && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-stone-200 bg-white/95 backdrop-blur sm:hidden"
        >
          {tabs.map((tab) => (
            <button
              key={`mobile-${tab.key}`}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`py-3 text-center text-xs font-medium ${
                activeTab === tab.key ? 'text-slate-900 underline' : 'text-slate-500'
              }`}
            >
              {tab.shortLabel}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
