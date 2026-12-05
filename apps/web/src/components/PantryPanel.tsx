'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { BarcodeModal } from '@/components/BarcodeModal';
import { api, ApiError } from '@/lib/api';
import type { InventoryItem, ItemPriceHistoryResponse, StoreSummary } from '@/lib/types';

const CATEGORIES = ['All', 'Produce', 'Dairy', 'Bakery', 'Pantry', 'Frozen', 'Other'];

interface PantryPanelProps {
  householdId: string;
  items: InventoryItem[];
  stores?: StoreSummary[];
  loading: boolean;
  onChanged: (queued?: boolean) => Promise<void>;
}

function formatPriceWithCurrency(cents: number, currency: string): string {
  const amount = (cents / 100).toFixed(2);
  if (currency === 'INR') return `₹${amount} INR`;
  if (currency === 'EUR') return `€${amount} EUR`;
  if (currency === 'GBP') return `£${amount} GBP`;
  return `$${amount} ${currency}`;
}

function lotHeatBadge(expiry: string | null): { label: string; cls: string } {
  if (!expiry) {
    return { label: 'No expiry', cls: 'border-stone-200 bg-stone-100 text-slate-600' };
  }
  const dateStr = expiry.slice(0, 10);
  const days = Math.ceil((new Date(expiry).getTime() - Date.now()) / 86_400_000);
  if (days < 0) {
    return { label: `Expired · ${dateStr}`, cls: 'border-rose-200 bg-rose-100 text-rose-700' };
  }
  if (days <= 3) {
    return { label: `Soon · ${dateStr}`, cls: 'border-amber-200 bg-amber-100 text-amber-800' };
  }
  return { label: `Later · ${dateStr}`, cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
}

function itemBadge(item: InventoryItem): { label: string; cls: string } {
  if (item.quantity <= item.threshold) {
    return { label: 'Running low', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (item.forecast?.shouldRestock && item.forecast.basis === 'forecast') {
    return { label: 'Restock soon', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  if (item.expiry) {
    const days = Math.round((new Date(item.expiry).getTime() - Date.now()) / 86400000);
    if (days <= 3) {
      return { label: 'Use soon', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    }
  }
  return { label: 'In stock', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
}

export function PantryPanel({
  householdId,
  items,
  stores = [],
  loading,
  onChanged,
}: PantryPanelProps) {
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showBarcode, setShowBarcode] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [checkingRestocks, setCheckingRestocks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restockToast, setRestockToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!restockToast) return;
    const timer = setTimeout(() => setRestockToast(null), 6000);
    return () => clearTimeout(timer);
  }, [restockToast]);

  async function runRestockCheck(triggerItemName?: string) {
    setCheckingRestocks(true);
    try {
      const res = await api.triggerRestock(householdId);
      const added = res.result?.added;
      const msg =
        typeof added === 'number' && added > 0
          ? `Restock suggestions updated: added ${added} item${added === 1 ? '' : 's'} to your shopping list.`
          : triggerItemName
            ? `Restock check queued for ${triggerItemName} — low-stock suggestions will update your shopping list.`
            : 'Restock suggestions updated for low-stock items.';
      setRestockToast({ type: 'success', message: msg });
      await onChanged();
    } catch (err) {
      setRestockToast({
        type: 'error',
        message:
          err instanceof ApiError
            ? `Restock check failed: ${err.message}`
            : 'Failed to evaluate restock suggestions.',
      });
    } finally {
      setCheckingRestocks(false);
    }
  }

  const [name, setName] = useState('');
  const [itemCategory, setItemCategory] = useState('Produce');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('pieces');
  const [threshold, setThreshold] = useState('1');
  const [expiry, setExpiry] = useState('');
  const [storeId, setStoreId] = useState('');
  const [aisleId, setAisleId] = useState('');
  const [openPriceItemId, setOpenPriceItemId] = useState<string | null>(null);
  const [priceHistoryByItem, setPriceHistoryByItem] = useState<
    Record<string, ItemPriceHistoryResponse>
  >({});
  const [loadingPriceItemId, setLoadingPriceItemId] = useState<string | null>(null);

  const selectedStoreAisles = useMemo(
    () => stores.find((s) => s.id === storeId)?.aisles ?? [],
    [stores, storeId],
  );

  async function togglePriceHistory(itemId: string) {
    if (openPriceItemId === itemId) {
      setOpenPriceItemId(null);
      return;
    }
    setOpenPriceItemId(itemId);
    setLoadingPriceItemId(itemId);
    try {
      const history = await api.getItemPriceHistory(itemId);
      setPriceHistoryByItem((prev) => ({ ...prev, [itemId]: history }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load price history');
    } finally {
      setLoadingPriceItemId(null);
    }
  }

  const filtered = useMemo(
    () =>
      items.filter(
        (i) =>
          (category === 'All' || i.category === category) &&
          i.name.toLowerCase().includes(query.toLowerCase()),
      ),
    [items, category, query],
  );

  function openAdd() {
    setEditing(null);
    setName('');
    setItemCategory('Produce');
    setQuantity('1');
    setUnit('pieces');
    setThreshold('1');
    setExpiry('');
    setStoreId('');
    setAisleId('');
    setError(null);
    setShowForm(true);
  }

  function openEdit(item: InventoryItem) {
    setEditing(item);
    setName(item.name);
    setItemCategory(item.category);
    setQuantity(String(item.quantity));
    setUnit(item.unit);
    setThreshold(String(item.threshold));
    setExpiry(item.expiry ? item.expiry.slice(0, 10) : '');
    setStoreId(item.storeId || '');
    setAisleId(item.aisleId || '');
    setError(null);
    setShowForm(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        category: itemCategory,
        quantity: Number(quantity) || 0,
        unit: unit.trim() || 'pieces',
        threshold: Number(threshold) || 0,
        expiry: expiry ? new Date(`${expiry}T12:00:00Z`).toISOString() : undefined,
      };
      let queued = false;
      if (editing) {
        const res = await api.updateInventoryItem(householdId, editing.id, {
          ...payload,
          expiry: expiry ? payload.expiry! : null,
          storeId: storeId || null,
          aisleId: storeId ? aisleId || null : null,
        });
        queued = res.queued;
      } else {
        const res = await api.createInventoryItem({
          householdId,
          ...payload,
          ...(storeId ? { storeId } : {}),
          ...(storeId && aisleId ? { aisleId } : {}),
        });
        queued = res.queued;
      }
      setShowForm(false);
      await onChanged(queued);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save item');
    } finally {
      setSaving(false);
    }
  }

  async function handleUse(item: InventoryItem) {
    setError(null);
    setBusyId(item.id);
    const nextQty = Math.max(0, Number(item.quantity) - 1);
    try {
      const res = await api.updateInventoryItem(householdId, item.id, {
        quantity: nextQty,
      });
      await onChanged(res.queued);
      if (!res.queued && nextQty <= item.threshold) {
        await runRestockCheck(item.name);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update quantity');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: InventoryItem) {
    setError(null);
    setBusyId(item.id);
    try {
      const res = await api.deleteInventoryItem(householdId, item.id);
      await onChanged(res.queued);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete item');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Pantry <span className="text-sm font-normal text-slate-500">({items.length})</span>
          </h2>
          <p className="text-xs text-slate-500">Track quantities, thresholds, and expiry dates.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={checkingRestocks}
            onClick={() => void runRestockCheck()}
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {checkingRestocks ? 'Checking…' : 'Check restocks'}
          </button>
          <button
            type="button"
            onClick={() => setShowBarcode(true)}
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-stone-50"
          >
            Scan barcode
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            + Add item
          </button>
        </div>
      </div>

      {restockToast && (
        <div
          role={restockToast.type === 'error' ? 'alert' : 'status'}
          aria-live={restockToast.type === 'error' ? 'assertive' : 'polite'}
          className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm ${
            restockToast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{restockToast.message}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setRestockToast(null)}
            className="text-xs font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {showBarcode && (
        <BarcodeModal
          householdId={householdId}
          onClose={() => setShowBarcode(false)}
          onSaved={(queued) => onChanged(queued)}
        />
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition ${
              category === c
                ? 'bg-slate-900 text-white'
                : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
            }`}
          >
            {c}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter items…"
          className="ml-auto rounded-xl border border-stone-300 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
        />
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="mt-4 grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:grid-cols-3"
        >
          <input
            type="text"
            required
            placeholder="Item name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm sm:col-span-2"
          />
          <select
            value={itemCategory}
            onChange={(e) => setItemCategory(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          >
            {CATEGORIES.filter((c) => c !== 'All').map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0"
            step="0.5"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <input
            type="text"
            placeholder="Unit (pieces, bag…)"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            min="0"
            step="0.5"
            placeholder="Restock threshold"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <input
            type="date"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          {stores.length > 0 && (
            <>
              <select
                aria-label="Preferred store"
                value={storeId}
                onChange={(e) => {
                  setStoreId(e.target.value);
                  setAisleId('');
                }}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="">No preferred store</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Preferred aisle"
                value={aisleId}
                disabled={!storeId || selectedStoreAisles.length === 0}
                onChange={(e) => setAisleId(e.target.value)}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50"
              >
                <option value="">No preferred aisle</option>
                {selectedStoreAisles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="flex items-center justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add item'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading pantry…</div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          {items.length === 0
            ? 'Your pantry is empty. Add your first item above.'
            : 'No pantry items match this filter.'}
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3 font-medium">Item</th>
                <th className="py-2 pr-3 font-medium">Qty</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Best by</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.map((item) => {
                const badge = itemBadge(item);
                const disabled = busyId === item.id;
                return (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      <div>
                        <span className="mr-1.5">{item.emoji || '📦'}</span>
                        {item.name}
                      </div>
                      {item.forecast && (
                        <div className="mt-0.5 text-xs font-normal text-slate-500">
                          {item.forecast.reason}
                        </div>
                      )}
                      {item.lots && item.lots.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {item.lots.map((lot) => {
                            const heat = lotHeatBadge(lot.expiry);
                            return (
                              <span
                                key={lot.id}
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${heat.cls}`}
                              >
                                <span>
                                  {lot.quantity} {lot.unit}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{heat.label}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {item.aisle && (
                        <div className="mt-0.5 text-xs font-normal text-slate-500">
                          {item.store ? `${item.store.name} · ` : ''}
                          {item.aisle.name}
                        </div>
                      )}
                      {openPriceItemId === item.id && (
                        <div className="mt-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-xs font-normal text-slate-700">
                          {loadingPriceItemId === item.id ? (
                            <span>Loading price history…</span>
                          ) : priceHistoryByItem[item.id] ? (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-800">
                                  Latest prices ({priceHistoryByItem[item.id].observations.length})
                                </span>
                                {(() => {
                                  const t = priceHistoryByItem[item.id].trend;
                                  if (t.direction === 'none' || t.deltaCents === null || !t.currency) {
                                    return (
                                      <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] text-slate-600">
                                        No comparable trend
                                      </span>
                                    );
                                  }
                                  const sign = t.deltaCents > 0 ? '+' : t.deltaCents < 0 ? '-' : '';
                                  const absText = formatPriceWithCurrency(Math.abs(t.deltaCents), t.currency);
                                  const cls =
                                    t.direction === 'up'
                                      ? 'bg-rose-100 text-rose-700'
                                      : t.direction === 'down'
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-stone-200 text-slate-700';
                                  const arrow = t.direction === 'up' ? '↑ Up' : t.direction === 'down' ? '↓ Down' : '→ Flat';
                                  return (
                                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>
                                      {arrow} {t.direction === 'flat' ? '' : `${sign}${absText}`}
                                    </span>
                                  );
                                })()}
                              </div>
                              {priceHistoryByItem[item.id].observations.length === 0 ? (
                                <div className="text-slate-500">No price observations recorded.</div>
                              ) : (
                                <ul className="space-y-1">
                                  {priceHistoryByItem[item.id].observations.map((obs) => (
                                    <li key={obs.id} className="flex items-center justify-between gap-2">
                                      <span>
                                        {formatPriceWithCurrency(obs.priceCents, obs.currency)}
                                        {obs.unit ? ` / ${obs.unit}` : ''}
                                      </span>
                                      <span className="text-slate-500">
                                        {obs.store?.name || 'No store'} · {obs.observedAt.slice(0, 10)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">
                      {item.expiry ? item.expiry.slice(0, 10) : '—'}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => void togglePriceHistory(item.id)}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          Prices
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => handleUse(item)}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          − Use
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => openEdit(item)}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => handleDelete(item)}
                          className="rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          ×
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
