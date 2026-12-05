'use client';

import { FormEvent, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { GroceryList, GroceryListEntry, InventoryItem } from '@/lib/types';

interface ListPanelProps {
  householdId: string;
  lists: GroceryList[];
  items?: InventoryItem[];
  loading: boolean;
  onChanged: (queued?: boolean) => Promise<void>;
}

export function ListPanel({ householdId, lists, items = [], loading, onChanged }: ListPanelProps) {
  const activeList = lists.find((l) => l.isDefault) || lists[0] || null;
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!activeList || !name.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.addListEntry(householdId, activeList.id, {
        name: name.trim(),
        quantity: quantity.trim() || '1',
      });
      setName('');
      setQuantity('1');
      await onChanged(res.queued);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add entry');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(entry: GroceryListEntry) {
    setError(null);
    setBusyId(entry.id);
    try {
      const res = await api.updateListEntry(householdId, entry.id, { checked: !entry.checked });
      await onChanged(res.queued);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update entry');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(entry: GroceryListEntry) {
    setError(null);
    setBusyId(entry.id);
    try {
      const res = await api.deleteListEntry(householdId, entry.id);
      await onChanged(res.queued);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to remove entry');
    } finally {
      setBusyId(null);
    }
  }

  const entries = activeList?.entries || [];
  const openCount = entries.filter((e) => !e.checked).length;

  const aisleGroups = useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const byName = new Map(items.map((i) => [i.name.trim().toLowerCase(), i]));
    const groups = new Map<string, GroceryListEntry[]>();
    let hasAnyAisle = false;

    for (const entry of entries) {
      const matched =
        (entry.inventoryItemId ? byId.get(entry.inventoryItemId) : undefined) ??
        byName.get(entry.name.trim().toLowerCase());
      const resolvedAisle =
        entry.inventoryItem?.aisle?.name?.trim() || matched?.aisle?.name?.trim() || null;
      const aisleLabel = resolvedAisle || 'Unassigned';
      if (resolvedAisle) {
        hasAnyAisle = true;
      }
      const bucket = groups.get(aisleLabel) || [];
      bucket.push(entry);
      groups.set(aisleLabel, bucket);
    }

    return {
      hasAnyAisle,
      groups: Array.from(groups.entries()).sort(([a], [b]) => {
        if (a === 'Unassigned') return 1;
        if (b === 'Unassigned') return -1;
        return a.localeCompare(b);
      }),
    };
  }, [entries, items]);

  const renderEntry = (entry: GroceryListEntry) => {
    const disabled = busyId === entry.id;
    return (
      <li key={entry.id} className="flex items-center gap-3 py-2.5">
        <input
          type="checkbox"
          checked={entry.checked}
          disabled={disabled}
          onChange={() => handleToggle(entry)}
          className="h-4 w-4 rounded border-stone-300 text-slate-900"
        />
        <div className="min-w-0 flex-1">
          <div
            className={`text-sm font-medium ${
              entry.checked ? 'text-slate-400 line-through' : 'text-slate-900'
            }`}
          >
            {entry.name}
          </div>
          <div className="text-xs text-slate-500">
            Qty: {entry.quantity}
            {entry.addedBy ? ` · Added by ${entry.addedBy.name}` : ''}
            {entry.checked && entry.completedBy
              ? ` · Picked up by ${entry.completedBy.name}`
              : ''}
          </div>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => handleDelete(entry)}
          className="rounded-lg border border-rose-200 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50 disabled:opacity-50"
        >
          ×
        </button>
      </li>
    );
  };

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {activeList ? activeList.name : 'Shopping list'}{' '}
            <span className="text-sm font-normal text-slate-500">({openCount} to pick up)</span>
          </h2>
          <p className="text-xs text-slate-500">Shared with everyone in your household.</p>
        </div>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}

      {activeList && (
        <form onSubmit={handleAdd} className="mt-4 flex gap-2">
          <input
            type="text"
            required
            placeholder="Add item to list…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
          />
          <input
            type="text"
            placeholder="Qty"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="w-20 rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {submitting ? 'Adding…' : 'Add'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading shopping list…</div>
      ) : !activeList ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          No shopping list found for this household.
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          Your shopping list is empty.
        </div>
      ) : aisleGroups.hasAnyAisle ? (
        <div className="mt-4 space-y-4">
          {aisleGroups.groups.map(([aisleName, groupEntries]) => (
            <div key={aisleName}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {aisleName} ({groupEntries.length})
              </h3>
              <ul className="mt-1 divide-y divide-stone-100">
                {groupEntries.map(renderEntry)}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-stone-100">
          {entries.map(renderEntry)}
        </ul>
      )}
    </section>
  );
}
