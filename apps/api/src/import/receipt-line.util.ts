import { Unit } from '@prisma/client';
import { parseUnitWithLabel } from '../inventory/unit.util';

const KNOWN_RECEIPT_UNITS = new Set([
  'piece',
  'pieces',
  'pc',
  'pcs',
  'carton',
  'cartons',
  'bag',
  'bags',
  'loaf',
  'loaves',
  'pack',
  'packs',
  'bottle',
  'bottles',
  'block',
  'blocks',
  'g',
  'gram',
  'grams',
  'kg',
  'kilogram',
  'kilograms',
  'ml',
  'milliliter',
  'milliliters',
  'l',
  'liter',
  'liters',
  'oz',
  'ounce',
  'ounces',
  'lb',
  'lbs',
  'pound',
  'pounds',
  'bunch',
  'bunches',
  'jar',
  'jars',
  'can',
  'cans',
  'box',
  'boxes',
]);

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  '₹': 'INR',
  'rs.': 'INR',
  rs: 'INR',
  inr: 'INR',
  $: 'USD',
  usd: 'USD',
  '€': 'EUR',
  eur: 'EUR',
  '£': 'GBP',
  gbp: 'GBP',
};

export interface ParsedReceiptLine {
  rawLabel: string;
  parsedName: string;
  quantity: number;
  unit: Unit;
  unitLabel: string | null;
  priceCents: number | null;
  currency: string | null;
}

export function parseReceiptLine(raw: string): ParsedReceiptLine {
  const cleaned = raw.trim();
  let working = cleaned;
  let priceCents: number | null = null;
  let currency: string | null = null;

  const priceMatch = working.match(
    /(?:\s+[-@]\s*|\s+)(?:(₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*(\d+(?:\.\d{1,2})?)|(\d+\.\d{2}))\s*$/i,
  );
  if (priceMatch && priceMatch.index !== undefined) {
    const symbol = priceMatch[1];
    const priceStr = priceMatch[2] ?? priceMatch[3];
    if (priceStr !== undefined) {
      priceCents = Math.round(Number(priceStr) * 100);
      if (symbol) {
        currency = CURRENCY_SYMBOL_MAP[symbol.toLowerCase()] ?? null;
      }
      working = working.slice(0, priceMatch.index).trim();
    }
  }

  const qtyMatch = working.match(/^(\d+(?:\.\d+)?)\s*(?:x\s+)?(.+)$/i);
  const rawQty = qtyMatch ? Number(qtyMatch[1]) : 1;
  const quantity = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
  let rest = (qtyMatch ? qtyMatch[2] : working).trim();

  let parsedUnit: { unit: Unit; unitLabel: string | null } = {
    unit: Unit.PIECE,
    unitLabel: null,
  };

  if (qtyMatch) {
    const firstSpace = rest.search(/\s+/);
    if (firstSpace > 0) {
      const firstWord = rest.slice(0, firstSpace);
      const afterUnit = rest.slice(firstSpace).trim();
      if (KNOWN_RECEIPT_UNITS.has(firstWord.toLowerCase()) && afterUnit) {
        parsedUnit = parseUnitWithLabel(firstWord);
        rest = afterUnit;
      }
    }
  }

  return {
    rawLabel: cleaned,
    parsedName: rest || cleaned,
    quantity,
    unit: parsedUnit.unit,
    unitLabel: parsedUnit.unitLabel,
    priceCents,
    currency,
  };
}
