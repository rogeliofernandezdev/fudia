export type KitchenBatchStatus = "open" | "closed" | "voided";

export interface KitchenBatchRecipeOption {
  productId: string;
  productName: string;
  categoryName: string;
  recipeId: string;
  yieldQuantity: string;
  ingredientsCount: number;
  maxPreparable: number;
  limitingIngredient: string;
  estimatedUnitCost: string;
  openRemaining: number;
  openBatchesCount: number;
}

export interface KitchenBatchView {
  id: string;
  productId: string;
  productName: string;
  recipeId: string;
  businessDate: string;
  preparedPortions: number;
  soldPortions: number;
  wastePortions: number;
  staffPortions: number;
  carriedOverPortions: number;
  remainingPortions: number;
  totalCost: string;
  unitCost: string;
  wasteValue: string;
  staffValue: string;
  status: KitchenBatchStatus;
  sourceBatchId: string | null;
  note: string;
  closeNote: string;
  createdByName: string;
  closedByName: string;
  voidedByName: string;
  createdAt: string;
  closedAt: string | null;
  voidedAt: string | null;
  isPreviousDay: boolean;
}

export interface KitchenBatchSummary {
  openBatches: number;
  openRemainingPortions: number;
  pendingPreviousDaysCount: number;
  wastePortions: number;
  wasteValue: string;
  staffPortions: number;
  staffValue: string;
  businessDate: string;
}

export interface KitchenBatchesResponse {
  items: KitchenBatchView[];
  total: number;
  page: number;
  pageSize: number;
  summary: KitchenBatchSummary;
}

export interface KitchenBatchCreateInput {
  productId: string;
  portions: number;
  note: string;
}

export interface KitchenBatchCloseInput {
  wastePortions: number;
  staffPortions: number;
  carryOverPortions: number;
  note: string;
}
