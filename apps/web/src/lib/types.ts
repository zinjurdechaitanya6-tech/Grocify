export type HouseholdRole = 'ADMIN' | 'MEMBER';

export interface UserSummary {
  id: string;
  email: string;
  name: string;
}

export interface HouseholdSummary {
  id: string;
  name: string;
  timezone: string;
}

export interface AisleSummary {
  id: string;
  name: string;
  sortOrder: number;
}

export interface StoreSummary {
  id: string;
  name: string;
  aisles?: AisleSummary[];
}

export interface HouseholdDetail extends HouseholdSummary {
  stores: StoreSummary[];
}

export interface MembershipSummary {
  id: string;
  role: HouseholdRole;
  household: HouseholdSummary;
}

export interface MeResponse extends UserSummary {
  createdAt: string;
  memberships: MembershipSummary[];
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

export interface InventoryItem {
  id: string;
  householdId: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  threshold: number;
  forecast?: InventoryForecast;
  location?: string | null;
  emoji?: string | null;
  expiry?: string | null;
  storeId?: string | null;
  aisleId?: string | null;
  store?: StoreSummary | null;
  aisle?: { id: string; name: string } | null;
  mixedUnits?: boolean;
  lots?: Array<{
    id: string;
    quantity: number;
    unit: string;
    expiry: string | null;
  }>;
  updatedAt: string;
}

export interface GroceryListEntry {
  id: string;
  listId: string;
  inventoryItemId?: string | null;
  name: string;
  quantity: string;
  checked: boolean;
  source: string;
  addedBy?: { id: string; name: string } | null;
  completedBy?: { id: string; name: string } | null;
  inventoryItem?: {
    id: string;
    name: string;
    aisle?: { id: string; name: string } | null;
  } | null;
  createdAt: string;
}

export interface GroceryList {
  id: string;
  householdId: string;
  name: string;
  isDefault: boolean;
  entries: GroceryListEntry[];
}

export interface RecipeIngredientView {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  optional: boolean;
  inPantry: boolean;
}

export interface RecipeView {
  id: string;
  householdId: string;
  title: string;
  description?: string | null;
  prepTimeMin?: number | null;
  emoji?: string | null;
  steps: string[];
  ingredients: RecipeIngredientView[];
  matchCount: number;
  totalIngredients: number;
  missingIngredients: string[];
}

export interface PriceObservation {
  id: string;
  householdId: string;
  storeId: string | null;
  inventoryItemId?: string | null;
  itemName: string;
  priceCents: number;
  currency: string;
  unit?: string | null;
  observedAt: string;
  store?: { id: string; name: string } | null;
  inventoryItem?: { id: string; name: string } | null;
}

export interface ItemPriceHistoryResponse {
  itemId: string;
  itemName: string;
  observations: PriceObservation[];
  trend: {
    direction: 'up' | 'down' | 'flat' | 'none';
    deltaCents: number | null;
    currency: string | null;
    unit: string | null;
  };
}

export type ReceiptImportStatus = 'PENDING' | 'PARSED' | 'REVIEWED' | 'APPLIED' | 'FAILED';
export type ReceiptLineStatus = 'PENDING' | 'CONFIRMED' | 'SKIPPED';

export interface ReceiptLine {
  id: string;
  receiptImportId: string;
  inventoryItemId?: string | null;
  rawLabel: string;
  parsedName: string;
  quantity: number | string;
  unit?: string | null;
  unitLabel?: string | null;
  priceCents?: number | null;
  currency?: string | null;
  status: ReceiptLineStatus;
}

export interface AlertPreferences {
  householdId: string;
  userId: string;
  expiryAlerts: boolean;
  expiryLeadDays: number;
  restockAlerts?: boolean;
  isDefault: boolean;
}

export interface DailyDigestExpiryItem {
  alertId: string;
  inventoryItemId: string;
  itemName: string;
  severity: 'EXPIRED' | 'SOON';
  message: string;
  expiry: string;
}

export interface DailyDigestRestockItem {
  inventoryItemId: string;
  name: string;
  quantity: number;
  unit: string;
  threshold: number;
  basis: string;
  daysUntilDepletion: number | null;
  dailyUsageRate: number;
  reason?: string;
}

export interface DailyDigest {
  id: string | null;
  householdId: string;
  userId: string;
  digestDate: string;
  timezone: string;
  expiryCount: number;
  restockCount: number;
  expiryItems: DailyDigestExpiryItem[];
  restockItems: DailyDigestRestockItem[];
  summary: string;
  updatedAt: string;
}

export interface ExpiryAlert {
  id: string;
  householdId: string;
  inventoryItemId: string;
  inventoryLotId: string;
  severity: 'EXPIRED' | 'SOON';
  status: string;
  message: string;
  expiry: string;
  item: {
    id: string;
    name: string;
    category: string;
    emoji?: string | null;
  };
  lot: {
    id: string;
    quantity: number;
    unit: string;
  };
}

export interface BarcodeLookupResult {
  found: boolean;
  code: string;
  name?: string;
  category?: string;
  unit?: string;
  emoji?: string;
  source: 'ingest' | 'fallback';
}

export interface ReceiptImport {
  id: string;
  householdId: string;
  storeId?: string | null;
  status: ReceiptImportStatus;
  rawText?: string | null;
  createdAt: string;
  store?: { id: string; name: string } | null;
  lines: ReceiptLine[];
}
