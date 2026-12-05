'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeModalProps {
  householdId: string;
  onClose: () => void;
  onSaved: (queued: boolean) => Promise<void>;
}

const CATEGORIES = ['Produce', 'Dairy', 'Bakery', 'Pantry', 'Frozen', 'Other'];

export function BarcodeModal({ householdId, onClose, onSaved }: BarcodeModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<string>(
    'Use your camera to scan a barcode, or enter the code manually below.',
  );

  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Pantry');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('pieces');
  const [threshold, setThreshold] = useState('1');
  const [emoji, setEmoji] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function lookupAndPrefill(code: string) {
    const trimmed = code.trim();
    if (!trimmed) return;
    setLookingUp(true);
    setError(null);
    try {
      const hit = await api.lookupBarcode(householdId, trimmed);
      if (hit.found) {
        if (hit.name) setName(hit.name);
        if (hit.category && CATEGORIES.includes(hit.category)) setCategory(hit.category);
        if (hit.unit) setUnit(hit.unit);
        if (hit.emoji) setEmoji(hit.emoji);
        setCameraStatus(`Prefilled "${hit.name}" from barcode ${hit.code}.`);
      } else {
        if (!name.trim()) setName(`Scanned item ${trimmed.slice(-4)}`);
        setCameraStatus(`No catalog match for ${trimmed}. Enter product details manually.`);
      }
    } catch {
      if (!name.trim()) setName(`Scanned item ${trimmed.slice(-4)}`);
      setCameraStatus('Barcode lookup unavailable; enter product details manually.');
    } finally {
      setLookingUp(false);
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {});

    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    if (!DetectorCtor) {
      setCameraStatus(
        'Camera preview active, but automatic BarcodeDetector is unavailable in this browser. Enter the digits manually.',
      );
      return;
    }

    setCameraStatus('Point your camera at a barcode…');
    const detector = new DetectorCtor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
    });
    let cancelled = false;
    let rafId = 0;

    const poll = async () => {
      if (cancelled || !streamRef.current || !videoRef.current) return;
      try {
        const detected = await detector.detect(videoRef.current);
        const raw = detected.find((d) => d.rawValue)?.rawValue;
        if (raw) {
          setBarcode(raw);
          setCameraStatus(`Scanned barcode: ${raw}`);
          stopCamera();
          void lookupAndPrefill(raw);
          return;
        }
      } catch {
        // Ignore single-frame detection errors
      }
      if (!cancelled && streamRef.current) {
        rafId = requestAnimationFrame(() => {
          void poll();
        });
      }
    };

    rafId = requestAnimationFrame(() => {
      void poll();
    });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [cameraActive]);

  async function startCamera() {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraStatus('Camera access is not supported in this browser. Enter the barcode manually.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      stopCamera();
      setCameraStatus('Camera permission denied or unavailable. Enter the barcode manually.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter an item name.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await api.createInventoryItem({
        householdId,
        name: name.trim(),
        category,
        quantity: Number(quantity) || 1,
        unit: unit.trim() || 'pieces',
        threshold: Number(threshold) || 1,
        emoji: emoji || undefined,
        barcode: barcode.trim() || undefined,
      });
      stopCamera();
      await onSaved(res.queued);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save scanned item');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Scan or enter barcode</h3>
            <p className="mt-0.5 text-xs text-slate-500">{cameraStatus}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-stone-100"
          >
            ×
          </button>
        </div>

        <div className="mt-4">
          {cameraActive ? (
            <div className="relative overflow-hidden rounded-xl border border-stone-200 bg-black">
              <video ref={videoRef} playsInline muted className="h-44 w-full object-cover" />
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-2 right-2 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-medium text-slate-900"
              >
                Stop camera
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startCamera}
              className="w-full rounded-xl border border-dashed border-stone-300 bg-stone-50 px-4 py-3 text-xs font-medium text-slate-700 hover:bg-stone-100"
            >
              Start camera scanner
            </button>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Barcode</label>
            <div className="mt-1 flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                placeholder="e.g. 012345678905"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={lookingUp || !barcode.trim()}
                onClick={() => void lookupAndPrefill(barcode)}
                className="rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100 disabled:opacity-50"
              >
                {lookingUp ? 'Looking up…' : 'Lookup'}
              </button>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Item name</label>
            <input
              type="text"
              required
              placeholder="e.g. Rolled oats"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Unit (pieces, bag…)"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            min="0"
            step="0.5"
            placeholder="Quantity"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            min="0"
            step="0.5"
            placeholder="Threshold"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
          />

          <div className="flex justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save to pantry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
