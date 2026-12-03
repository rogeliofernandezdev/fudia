import {apiFetch} from "@/shared/api/client";
import type {
  KitchenBatchCloseInput,
  KitchenBatchCreateInput,
  KitchenBatchesResponse,
  KitchenBatchRecipeOption,
  KitchenBatchView,
} from "../domain/types";

export function listPreparationRecipes() {
  return apiFetch<{items: KitchenBatchRecipeOption[]}>("preparations/recipes");
}

export function listPreparations({
  status = "open",
  from = "",
  to = "",
  productId = "",
  page = 1,
  pageSize = 20,
}: {
  status?: "open" | "closed" | "voided" | "all";
  from?: string;
  to?: string;
  productId?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  const params = new URLSearchParams({
    status,
    page: String(page),
    pageSize: String(pageSize),
  });
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (productId) params.set("productId", productId);
  return apiFetch<KitchenBatchesResponse>(`preparations?${params.toString()}`);
}

export function createPreparation(input: KitchenBatchCreateInput) {
  return apiFetch<KitchenBatchView>("preparations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function closePreparation(id: string, input: KitchenBatchCloseInput) {
  return apiFetch<KitchenBatchView>(`preparations/${encodeURIComponent(id)}/close`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function voidPreparation(id: string) {
  return apiFetch<KitchenBatchView>(`preparations/${encodeURIComponent(id)}/void`, {
    method: "POST",
  });
}
