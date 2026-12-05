import { Prisma, Unit } from '@prisma/client';
import { formatLotUnit, lotUnitKey } from './unit.util';

export const FORECAST_LOOKBACK_DAYS = 30;
export const FORECAST_HORIZON_DAYS = 3;

export interface UsageEventInput {
  quantity: Prisma.Decimal;
  unit: Unit;
  unitLabel: string | null;
  occurredAt: Date;
}

export interface InventoryForecast {
  dailyUsageRate: number;
  unit: string;
  daysUntilDepletion: number | null;
  projectedDepletionAt: string | null;
  shouldRestock: boolean;
  basis: 'forecast' | 'threshold' | 'ok';
  reason: string;
}

export function computeItemForecast(params: {
  primaryQuantity: Prisma.Decimal;
  threshold: Prisma.Decimal;
  primaryUnit: Unit;
  primaryUnitLabel: string | null;
  usageEvents: UsageEventInput[];
  nowMs?: number;
}): InventoryForecast {
  const nowMs = params.nowMs ?? Date.now();
  const cutoffMs = nowMs - FORECAST_LOOKBACK_DAYS * 86_400_000;
  const primaryKey = lotUnitKey(params.primaryUnit, params.primaryUnitLabel);
  const unitLabel = formatLotUnit(params.primaryUnit, params.primaryUnitLabel);

  const compatibleEvents = params.usageEvents.filter(
    (e) =>
      e.occurredAt.getTime() >= cutoffMs &&
      lotUnitKey(e.unit, e.unitLabel) === primaryKey,
  );

  const totalConsumed = compatibleEvents.reduce(
    (acc, e) => acc.plus(e.quantity),
    new Prisma.Decimal(0),
  );

  let dailyRateDec = new Prisma.Decimal(0);
  if (compatibleEvents.length > 0 && totalConsumed.gt(0)) {
    const earliestMs = Math.min(
      ...compatibleEvents.map((e) => e.occurredAt.getTime()),
    );
    const spanDays = Math.min(
      FORECAST_LOOKBACK_DAYS,
      Math.max(1, (nowMs - earliestMs) / 86_400_000),
    );
    dailyRateDec = totalConsumed.div(spanDays);
  }

  const dailyUsageRate = Number(dailyRateDec.toFixed(3));
  const daysUntilDepletion = dailyRateDec.gt(0)
    ? Number(params.primaryQuantity.div(dailyRateDec).toFixed(2))
    : null;
  const projectedDepletionAt =
    daysUntilDepletion !== null
      ? new Date(nowMs + daysUntilDepletion * 86_400_000).toISOString()
      : null;

  if (params.primaryQuantity.lte(params.threshold)) {
    return {
      dailyUsageRate,
      unit: unitLabel,
      daysUntilDepletion,
      projectedDepletionAt,
      shouldRestock: true,
      basis: 'threshold',
      reason: 'At or below restock threshold',
    };
  }

  if (daysUntilDepletion !== null && daysUntilDepletion <= FORECAST_HORIZON_DAYS) {
    return {
      dailyUsageRate,
      unit: unitLabel,
      daysUntilDepletion,
      projectedDepletionAt,
      shouldRestock: true,
      basis: 'forecast',
      reason: `Projected to run out in ${daysUntilDepletion}d at ${dailyRateDec.toFixed(2)} ${unitLabel}/day`,
    };
  }

  return {
    dailyUsageRate,
    unit: unitLabel,
    daysUntilDepletion,
    projectedDepletionAt,
    shouldRestock: false,
    basis: 'ok',
    reason: dailyRateDec.gt(0)
      ? `Using ~${dailyRateDec.toFixed(2)} ${unitLabel}/day (${daysUntilDepletion}d left)`
      : 'No recent usage; using threshold',
  };
}
