'use client';

import { FormEvent, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { PriceObservation, StoreSummary } from '@/lib/types';

interface PricesPanelProps {
  householdId: string;
  stores: StoreSummary[];
  prices: PriceObservation[];
  loading: boolean;
  onChanged: () => Promise<void>;
}

export function PricesPanel({
  householdId,
  stores,
  prices,
  loading,
  onChanged,
}: PricesPanelProps) {
  function formatPrice(priceCents: number, currency: string): string {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
      }).format(priceCents / 100);
    } catch {
      return `${(priceCents / 100).toFixed(2)} ${currency || 'USD'}`;
    }
  }
  const [filterItem, setFilterItem] = useState('');
  const [storeId, setStoreId] = useState(stores[0]?.id || '');
  const [itemName, setItemName] = useState('');
  const [priceDollars, setPriceDollars] = useState('');
  const [unit, setUnit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedStoreId = storeId || stores[0]?.id || '';

  const filtered = useMemo(
    () =>
      prices.filter((p) =>
        p.itemName.toLowerCase().includes(filterItem.trim().toLowerCase()),
      ),
    [prices, filterItem],
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedStoreId) {
      setError('A household store is required to record a price.');
      return;
    }
    const cents = Math.round(Number(priceDollars) * 100);
    if (!Number.isFinite(cents) || cents < 0) {
      setError('Enter a valid non-negative price.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await api.createPrice({
        householdId,
        storeId: selectedStoreId,
        itemName: itemName.trim(),
        priceCents: cents,
        unit: unit.trim() || undefined,
      });
      setItemName('');
      setPriceDollars('');
      setUnit('');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to record price');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Price history{' '}
            <span className="text-sm font-normal text-slate-500">({prices.length})</span>
          </h2>
          <p className="text-xs text-slate-500">Track store prices across your household.</p>
        </div>
        <input
          type="search"
          placeholder="Filter by item…"
          value={filterItem}
          onChange={(e) => setFilterItem(e.target.value)}
          className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
        />
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}

      {stores.length > 0 && (
        <form
          onSubmit={handleSubmit}
          className="mt-4 grid gap-2 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:grid-cols-6"
        >
          <select
            value={selectedStoreId}
            onChange={(e) => setStoreId(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Item name"
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm sm:col-span-2"
          />
          <input
            type="number"
            required
            min="0"
            step="0.01"
            placeholder="Price (e.g. 3.99)"
            value={priceDollars}
            onChange={(e) => setPriceDollars(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <input
            type="text"
            placeholder="Unit (e.g. carton)"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Record price'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading prices…</div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          {prices.length === 0
            ? 'No price observations recorded yet.'
            : 'No price observations match this filter.'}
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3 font-medium">Item</th>
                <th className="py-2 pr-3 font-medium">Store</th>
                <th className="py-2 pr-3 font-medium">Price</th>
                <th className="py-2 font-medium">Observed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filtered.map((obs) => (
                <tr key={obs.id}>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">{obs.itemName}</td>
                  <td className="py-2.5 pr-3 text-slate-600">{obs.store?.name || '—'}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-800">
                    {formatPrice(obs.priceCents, obs.currency)}
                    {obs.unit ? ` / ${obs.unit}` : ''}
                  </td>
                  <td className="py-2.5 text-xs text-slate-500">
                    {obs.observedAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
