'use client';

import { FormEvent, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { RecipeView } from '@/lib/types';

interface RecipesPanelProps {
  householdId: string;
  recipes: RecipeView[];
  loading: boolean;
  onChanged: () => Promise<void>;
}

export function RecipesPanel({
  householdId,
  recipes,
  loading,
  onChanged,
}: RecipesPanelProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [prepTimeMin, setPrepTimeMin] = useState('15');
  const [ingredientsText, setIngredientsText] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const ingredients = ingredientsText
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name }));
    const steps = stepsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (ingredients.length === 0 || steps.length === 0) {
      setError('Enter at least one ingredient and one step.');
      return;
    }

    setSaving(true);
    try {
      await api.createRecipe({
        householdId,
        title: title.trim(),
        prepTimeMin: Number(prepTimeMin) || undefined,
        ingredients,
        steps,
      });
      setTitle('');
      setIngredientsText('');
      setStepsText('');
      setShowCreate(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create recipe');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddMissing(recipe: RecipeView) {
    setError(null);
    setMessage(null);
    setBusyId(recipe.id);
    try {
      const res = await api.addMissingRecipeIngredients(recipe.id);
      setMessage(
        res.addedCount > 0
          ? `Added ${res.addedCount} missing ingredient${res.addedCount === 1 ? '' : 's'} to your shopping list.`
          : 'All missing ingredients are already on your shopping list.',
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add missing ingredients');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Recipes <span className="text-sm font-normal text-slate-500">({recipes.length})</span>
          </h2>
          <p className="text-xs text-slate-500">
            Matched against your current household pantry quantities.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
        >
          {showCreate ? 'Close' : '+ New recipe'}
        </button>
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

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="mt-4 grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:grid-cols-2"
        >
          <input
            type="text"
            required
            placeholder="Recipe title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <input
            type="number"
            min="0"
            placeholder="Prep time (min)"
            value={prepTimeMin}
            onChange={(e) => setPrepTimeMin(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <textarea
            rows={3}
            placeholder="Ingredients (one per line or comma-separated)"
            value={ingredientsText}
            onChange={(e) => setIngredientsText(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <textarea
            rows={3}
            placeholder="Steps (one per line)"
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
          />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save recipe'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="mt-6 py-8 text-center text-sm text-slate-500">Loading recipes…</div>
      ) : recipes.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-slate-500">
          No recipes yet. Add a recipe to match ingredients against your pantry.
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {recipes.map((recipe) => {
            const busy = busyId === recipe.id;
            return (
              <article
                key={recipe.id}
                className="flex flex-col justify-between rounded-xl border border-stone-200 p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      {recipe.emoji ? `${recipe.emoji} ` : ''}
                      {recipe.title}
                    </h3>
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                      {recipe.matchCount}/{recipe.totalIngredients} in pantry
                    </span>
                  </div>
                  {recipe.prepTimeMin != null && (
                    <div className="mt-1 text-xs text-slate-500">{recipe.prepTimeMin} min</div>
                  )}

                  <ul className="mt-3 space-y-1 text-xs">
                    {recipe.ingredients.map((ing) => (
                      <li key={ing.id} className="flex items-center gap-2">
                        <span
                          className={
                            ing.inPantry ? 'font-semibold text-emerald-700' : 'text-slate-400'
                          }
                        >
                          {ing.inPantry ? '✓' : '○'}
                        </span>
                        <span className={ing.inPantry ? 'text-slate-800' : 'text-slate-600'}>
                          {ing.name}
                          {ing.quantity != null ? ` (${ing.quantity}${ing.unit ? ` ${ing.unit}` : ''})` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {recipe.steps.length > 0 && (
                    <ol className="mt-3 list-decimal space-y-1 pl-4 text-xs text-slate-600">
                      {recipe.steps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-stone-100">
                  <button
                    type="button"
                    disabled={busy || recipe.missingIngredients.length === 0}
                    onClick={() => handleAddMissing(recipe)}
                    className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busy
                      ? 'Adding…'
                      : recipe.missingIngredients.length === 0
                        ? 'All ingredients in pantry'
                        : `Add ${recipe.missingIngredients.length} missing to list`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
