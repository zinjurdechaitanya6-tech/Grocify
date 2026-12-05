'use client';

import { ChangeEvent, FormEvent, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { ReceiptImport, ReceiptLine, StoreSummary } from '@/lib/types';

interface ImportPanelProps {
  householdId: string;
  stores: StoreSummary[];
  imports: ReceiptImport[];
  loading: boolean;
  onChanged: () => Promise<void>;
}

export function ImportPanel({
  householdId,
  stores,
  imports,
  loading,
  onChanged,
}: ImportPanelProps) {
  const [rawText, setRawText] = useState('');
  const [storeId, setStoreId] = useState(stores[0]?.id || '');
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [reviewingLineId, setReviewingLineId] = useState<string | null>(null);
  const [lineEdits, setLineEdits] = useState<
    Record<string, { parsedName: string; quantity: string; priceCents: string }>
  >({});
  const [selectedByImport, setSelectedByImport] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Receipt file must be 5 MB or smaller.');
      return;
    }

    setError(null);
    setMessage(null);
    setUploadingImage(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      const imageBase64 = btoa(binary);
      const res = await api.createReceiptImage({
        householdId,
        storeId: storeId || undefined,
        filename: file.name,
        contentType: file.type || 'image/png',
        imageBase64,
      });
      setMessage(
        res.import.lines.length > 0
          ? `Extracted ${res.import.lines.length} line(s) from ${file.name} for review.`
          : `Uploaded ${file.name}; no lines detected automatically.`,
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload receipt image');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSkipLine(impId: string, line: ReceiptLine) {
    setError(null);
    setReviewingLineId(line.id);
    try {
      await api.reviewReceiptLine(impId, line.id, { status: 'SKIPPED' });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to skip line');
    } finally {
      setReviewingLineId(null);
    }
  }

  async function handleSaveLine(impId: string, line: ReceiptLine) {
    const draft = lineEdits[line.id];
    if (!draft) return;
    const qty = Number(draft.quantity);
    if (!draft.parsedName.trim() || !Number.isFinite(qty) || qty <= 0) {
      setError('Enter a valid item name and positive quantity.');
      return;
    }

    const trimmedPrice = draft.priceCents.trim();
    let nextPriceCents: number | null | undefined;
    if (trimmedPrice === '') {
      nextPriceCents = line.priceCents !== null && line.priceCents !== undefined ? null : undefined;
    } else {
      const parsedPrice = Number(trimmedPrice);
      if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
        setError('Price (cents) must be a non-negative integer.');
        return;
      }
      nextPriceCents = parsedPrice;
    }

    setError(null);
    setMessage(null);
    setReviewingLineId(line.id);
    try {
      await api.reviewReceiptLine(impId, line.id, {
        parsedName: draft.parsedName.trim(),
        quantity: qty,
        ...(nextPriceCents !== undefined ? { priceCents: nextPriceCents } : {}),
      });
      setMessage(`Updated "${draft.parsedName.trim()}".`);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save line edit');
    } finally {
      setReviewingLineId(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!rawText.trim()) return;
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      await api.createReceiptImport({
        householdId,
        storeId: storeId || undefined,
        rawText: rawText.trim(),
      });
      setRawText('');
      setMessage('Receipt queued for parsing.');
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit receipt');
    } finally {
      setSubmitting(false);
    }
  }

  function toggleLine(importId: string, lineId: string) {
    setSelectedByImport((prev) => {
      const current = new Set(prev[importId] || []);
      if (current.has(lineId)) current.delete(lineId);
      else current.add(lineId);
      return { ...prev, [importId]: [...current] };
    });
  }

  async function handleApply(imp: ReceiptImport) {
    const pendingIds = imp.lines
      .filter((l) => l.status === 'PENDING')
      .map((l) => l.id);
    if (pendingIds.length === 0) return;

    const chosen = (selectedByImport[imp.id] || []).filter((id) =>
      pendingIds.includes(id),
    );
    const lineIdsToApply = chosen.length > 0 ? chosen : pendingIds;

    setError(null);
    setMessage(null);
    setApplyingId(imp.id);
    try {
      const res = await api.applyReceiptImport(imp.id, lineIdsToApply);
      setMessage(`Applied ${res.appliedCount} receipt line(s) to pantry.`);
      setSelectedByImport((prev) => ({ ...prev, [imp.id]: [] }));
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to apply receipt lines');
    } finally {
      setApplyingId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Receipt import</h2>
        <p className="text-xs text-slate-500">
          Paste receipt lines, review parsed items, and apply only pending lines to your pantry.
        </p>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}
      {message && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm text-emerald-700">
          {message}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-slate-700">Receipt text</label>
          {stores.length > 0 && (
            <select
              value={storeId}
              onChange={(e) => setStoreId(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="">No store</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <textarea
          rows={3}
          required
          placeholder={'2x Whole milk\nSourdough bread\nBananas'}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100">
            <span>{uploadingImage ? 'Uploading receipt…' : 'Upload receipt image'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,text/plain"
              disabled={uploadingImage}
              onChange={handleImageUpload}
              className="hidden"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onChanged()}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Refresh
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {submitting ? 'Submitting…' : 'Parse receipt'}
            </button>
          </div>
        </div>
      </form>

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading imports…</div>
      ) : imports.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          No receipt imports yet.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {imports.map((imp) => {
            const pendingLines = imp.lines.filter((l) => l.status === 'PENDING');
            const selected = new Set(selectedByImport[imp.id] || []);
            const busy = applyingId === imp.id;

            return (
              <div key={imp.id} className="rounded-xl border border-stone-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-semibold text-slate-900">
                      {imp.store?.name || 'Receipt'} · {imp.createdAt.slice(0, 10)}
                    </span>
                    <span className="ml-2 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {imp.status}
                    </span>
                  </div>
                  {pendingLines.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleApply(imp)}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {busy
                        ? 'Applying…'
                        : selected.size > 0
                          ? `Apply ${selected.size} selected`
                          : `Apply ${pendingLines.length} pending`}
                    </button>
                  )}
                </div>

                {imp.lines.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">Waiting for parser…</p>
                ) : (
                  <ul className="mt-3 divide-y divide-stone-100 text-sm">
                    {imp.lines.map((line) => {
                      const isPending = line.status === 'PENDING';
                      const initialPrice =
                        line.priceCents !== null && line.priceCents !== undefined
                          ? String(line.priceCents)
                          : '';
                      const draft = lineEdits[line.id] ?? {
                        parsedName: line.parsedName,
                        quantity: String(line.quantity),
                        priceCents: initialPrice,
                      };
                      const dirty =
                        draft.parsedName !== line.parsedName ||
                        draft.quantity !== String(line.quantity) ||
                        draft.priceCents !== initialPrice;
                      return (
                        <li
                          key={line.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-2"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            {isPending ? (
                              <input
                                type="checkbox"
                                checked={selected.has(line.id)}
                                onChange={() => toggleLine(imp.id, line.id)}
                                className="h-4 w-4 rounded border-stone-300"
                              />
                            ) : (
                              <span className="inline-block w-4 text-center text-xs text-emerald-600">
                                ✓
                              </span>
                            )}
                            {isPending ? (
                              <div className="flex flex-1 flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  aria-label="Parsed item name"
                                  value={draft.parsedName}
                                  onChange={(e) =>
                                    setLineEdits((prev) => ({
                                      ...prev,
                                      [line.id]: {
                                        ...draft,
                                        parsedName: e.target.value,
                                      },
                                    }))
                                  }
                                  className="min-w-[140px] flex-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs"
                                />
                                <input
                                  type="number"
                                  aria-label="Parsed quantity"
                                  min="0.001"
                                  step="0.5"
                                  value={draft.quantity}
                                  onChange={(e) =>
                                    setLineEdits((prev) => ({
                                      ...prev,
                                      [line.id]: {
                                        ...draft,
                                        quantity: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-20 rounded-lg border border-stone-300 px-2 py-1 text-xs"
                                />
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    aria-label="Parsed price (cents)"
                                    min="0"
                                    step="1"
                                    placeholder="¢"
                                    value={draft.priceCents}
                                    onChange={(e) =>
                                      setLineEdits((prev) => ({
                                        ...prev,
                                        [line.id]: {
                                          ...draft,
                                          priceCents: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-24 rounded-lg border border-stone-300 px-2 py-1 text-xs"
                                  />
                                  <span className="text-[11px] text-slate-500">
                                    {line.currency || 'USD'} ¢
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-500">
                                {line.parsedName} ({String(line.quantity)}
                                {line.priceCents !== null && line.priceCents !== undefined
                                  ? ` · ${line.priceCents}¢ ${line.currency || 'USD'}`
                                  : ''})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {isPending && (
                              <>
                                {dirty && (
                                  <button
                                    type="button"
                                    disabled={reviewingLineId === line.id}
                                    onClick={() => void handleSaveLine(imp.id, line)}
                                    className="rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-medium text-white disabled:opacity-50"
                                  >
                                    Save
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={reviewingLineId === line.id}
                                  onClick={() => void handleSkipLine(imp.id, line)}
                                  className="rounded-lg border border-stone-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-stone-100 disabled:opacity-50"
                                >
                                  Skip
                                </button>
                              </>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                isPending
                                  ? 'bg-amber-50 text-amber-700'
                                  : line.status === 'SKIPPED'
                                    ? 'bg-stone-100 text-slate-600'
                                    : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {line.status}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
