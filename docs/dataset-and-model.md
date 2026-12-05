# Dataset and Restock Logic

## Dataset

There is no external or training dataset. `server.js` seeds `data/pantry.json` with example household pantry items, a list, and activity when the file does not yet exist. Subsequent API writes update that JSON file. The client also caches the latest state in local storage.

## Model status

Grocify currently has no ML model, training process, train/validation/test split, or model evaluation metrics. Do not describe the current restock logic as machine learning or statistical forecasting.

## Current heuristic

For each pantry item, the client compares numeric `quantity` with numeric `threshold`:

- `quantity <= threshold` marks the item as running low.
- If no unchecked shopping-list entry with the same case-insensitive name exists, `ensureRestockSuggestions()` adds one, attributed to Grocify.
- Items whose best-by date is within three days are marked to use soon. The client compares calendar dates using the browser’s local date.
- The pantry “Use” action subtracts one from quantity, bounded at zero, and causes the restock heuristic to run again.

This is a reorder-point rule, not a consumption-rate prediction. There is no persisted usage history per item. Future forecasting would require timestamped quantity changes or purchase/use events, a defined prediction horizon, and evaluation against held-out household data.

## Capture constraints

Barcode entry stores a placeholder item name derived from the barcode digits; it does not query a catalog. Receipt capture parses user-provided text into generic items, without OCR, retailer-specific parsing, or quantity extraction.
