'use client';

import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { AlertPreferences } from '@/lib/types';

interface AlertPreferencesPanelProps {
  householdId: string;
  preferences: AlertPreferences | null;
  loading: boolean;
  onSaved: () => Promise<void>;
}

export function AlertPreferencesPanel({
  householdId,
  preferences,
  loading,
  onSaved,
}: AlertPreferencesPanelProps) {
  const [expiryAlerts, setExpiryAlerts] = useState(preferences?.expiryAlerts ?? true);
  const [expiryLeadDays, setExpiryLeadDays] = useState(
    String(preferences?.expiryLeadDays ?? 3),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preferences) {
      setExpiryAlerts(preferences.expiryAlerts);
      setExpiryLeadDays(String(preferences.expiryLeadDays));
    }
  }, [preferences]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const lead = Number(expiryLeadDays);
    if (!Number.isInteger(lead) || lead < 0 || lead > 30) {
      setError('Lead days must be a whole number between 0 and 30.');
      return;
    }

    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      await api.updateAlertPreferences({
        householdId,
        expiryAlerts,
        expiryLeadDays: lead,
      });
      setMessage('Your expiry alert preferences have been saved.');
      await onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save preferences');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Your expiry alert settings</h2>
        <p className="text-xs text-slate-500">
          These preferences apply only to your account in this household and do not change other members’ alerts.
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

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading preferences…</div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <label className="flex items-start gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
            <input
              type="checkbox"
              checked={expiryAlerts}
              onChange={(e) => setExpiryAlerts(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-stone-300 text-slate-900"
            />
            <div>
              <div className="text-sm font-medium text-slate-900">Enable expiry alerts</div>
              <div className="text-xs text-slate-500">
                Show expired and soon-to-expire pantry lots in your dashboard banner.
              </div>
            </div>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Alert lead time (days before expiry, 0–30)
            </label>
            <input
              type="number"
              min={0}
              max={30}
              step={1}
              required
              disabled={!expiryAlerts}
              value={expiryLeadDays}
              onChange={(e) => setExpiryLeadDays(e.target.value)}
              className="mt-1.5 w-36 rounded-xl border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-100 disabled:text-slate-400"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">
              {preferences?.isDefault ? 'Using default settings (3 days)' : 'Custom settings active'}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
