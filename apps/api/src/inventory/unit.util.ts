import { BadRequestException } from '@nestjs/common';
import { Unit } from '@prisma/client';

const STRING_TO_UNIT: Record<string, Unit> = {
  piece: Unit.PIECE,
  pieces: Unit.PIECE,
  carton: Unit.CARTON,
  cartons: Unit.CARTON,
  bag: Unit.BAG,
  bags: Unit.BAG,
  loaf: Unit.LOAF,
  loaves: Unit.LOAF,
  pack: Unit.PACK,
  packs: Unit.PACK,
  bottle: Unit.BOTTLE,
  bottles: Unit.BOTTLE,
  block: Unit.BLOCK,
  blocks: Unit.BLOCK,
  g: Unit.GRAM,
  gram: Unit.GRAM,
  grams: Unit.GRAM,
  kg: Unit.KILOGRAM,
  kilogram: Unit.KILOGRAM,
  kilograms: Unit.KILOGRAM,
  ml: Unit.MILLILITER,
  milliliter: Unit.MILLILITER,
  milliliters: Unit.MILLILITER,
  l: Unit.LITER,
  liter: Unit.LITER,
  liters: Unit.LITER,
  oz: Unit.OUNCE,
  ounce: Unit.OUNCE,
  ounces: Unit.OUNCE,
  lb: Unit.POUND,
  lbs: Unit.POUND,
  pound: Unit.POUND,
  pounds: Unit.POUND,
  other: Unit.OTHER,
};

const UNIT_TO_LABEL: Record<Unit, string> = {
  [Unit.PIECE]: 'pieces',
  [Unit.CARTON]: 'carton',
  [Unit.BAG]: 'bag',
  [Unit.LOAF]: 'loaf',
  [Unit.PACK]: 'packs',
  [Unit.BOTTLE]: 'bottle',
  [Unit.BLOCK]: 'block',
  [Unit.GRAM]: 'g',
  [Unit.KILOGRAM]: 'kg',
  [Unit.MILLILITER]: 'ml',
  [Unit.LITER]: 'L',
  [Unit.OUNCE]: 'oz',
  [Unit.POUND]: 'lb',
  [Unit.OTHER]: 'other',
};

const VALID_CUSTOM_UNIT_RE = /^[\p{L}\p{N} .\-/]+$/u;

export function parseUnitWithLabel(input?: string | null): {
  unit: Unit;
  unitLabel: string | null;
} {
  if (!input) return { unit: Unit.PIECE, unitLabel: null };
  const trimmed = input.trim();
  if (!trimmed) return { unit: Unit.PIECE, unitLabel: null };
  if (trimmed.length > 32) {
    throw new BadRequestException('Unit label must be 32 characters or fewer');
  }

  const normalized = trimmed.toLowerCase();
  const upper = normalized.toUpperCase() as Unit;
  if (Object.values(Unit).includes(upper)) {
    return { unit: upper, unitLabel: null };
  }

  const mapped = STRING_TO_UNIT[normalized];
  if (mapped) {
    return { unit: mapped, unitLabel: null };
  }

  if (!VALID_CUSTOM_UNIT_RE.test(trimmed)) {
    throw new BadRequestException('Invalid unit label');
  }

  return { unit: Unit.OTHER, unitLabel: trimmed };
}

export function formatLotUnit(unit: Unit, unitLabel?: string | null): string {
  if (unit === Unit.OTHER && unitLabel) {
    return unitLabel;
  }
  return UNIT_TO_LABEL[unit] ?? 'pieces';
}

export function lotUnitKey(unit: Unit, unitLabel?: string | null): string {
  if (unit === Unit.OTHER) {
    return `OTHER:${(unitLabel || '').trim().toLowerCase()}`;
  }
  return unit;
}
