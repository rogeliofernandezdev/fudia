import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/shared/api/client";

export type DeliveryProvider = { code: string; name: string; priceStepCents: number; basePath?: string };

export type ConnectionVerification = {
  level: "unreachable" | "reachable" | "declared";
  code: string;
  checkedAt: string;
  httpStatus?: number;
  contract?: { version: string; operations: string[] };
};

export type DeliveryConnection = {
  id: string;
  companyId: string;
  provider: string;
  businessName: string;
  basePath?: string;
  active?: boolean;
  stockEnabled?: boolean;
  outboundConfigured?: boolean;
  orderCredentialConfigured?: boolean;
  verification?: ConnectionVerification;
};

export type DeliveryPublication = {
  id: string;
  connectionId: string;
  productId: string;
  appPrice: string;
  pendingAppPrice?: string;
  priceSyncStatus?: "pending"|"retrying"|"applied"|"superseded"|"failed";
  status: "pending" | "registered" | "published" | "failed";
};

export type DeliveryCandidateDestination = {
  connectionId: string;
  eligible: boolean;
  reason?: string;
  status?: "" | "pending" | "registered" | "published" | "failed";
  publicationId?: string;
  appPrice?: string;
  pendingAppPrice?: string;
  priceSyncStatus?: DeliveryPublication["priceSyncStatus"];
};

export type DeliveryPublicationCandidate = {
  productId: string;
  name: string;
  categoryName?: string;
  price: string;
  destinations: DeliveryCandidateDestination[];
};

export type DeliveryCandidatePage = { items: DeliveryPublicationCandidate[]; page: number; hasMore: boolean };
export type DeliveryCandidateFilters = { connectionIds: string[]; q: string; categoryId: string; status: "all" | "unpublished" | "published" };

export type BatchPublishItem = {
  productId: string;
  appPrice?: string;
};

export type BatchPublishResult = {
  publications: DeliveryPublication[];
  skipped: Array<{ productId: string; code: string; message: string }>;
};

export type BatchPriceItem = {
  publicationId: string;
  appPrice: string;
};

export type BatchPriceResult = {
  updated: DeliveryPublication[];
  skipped: Array<{ publicationId: string; code: string; message: string }>;
};

type DeliveryCatalog = {
  enabled: boolean;
  providers: DeliveryProvider[];
  connections: DeliveryConnection[];
  publications: DeliveryPublication[];
};

export const deliveryCatalogKey = ["delivery-integrations"];
export const deliveryCandidatesKey = ["delivery-integration-candidates"];

export function useDeliveryCatalog(
  locationId: string | undefined,
  enabled: boolean,
  productIds: string[] = [],
) {
  const query = new URLSearchParams();
  for (const id of productIds) query.append("productId", id);
  const source = query.size ? `delivery-integrations?${query}` : "delivery-integrations";
  return useQuery({
    queryKey: [...deliveryCatalogKey, locationId, productIds],
    queryFn: ({ signal }) => apiFetch<DeliveryCatalog>(source, { signal }),
    enabled: enabled && Boolean(locationId),
    meta: { live: ["catalog", "access"] },
  });
}

export function connectDeliveryProvider(companyId: string, provider: string, pairingCode: string, credentials?: {basePath: string; token: string}) {
  return apiFetch<DeliveryConnection>(`third-parties/${companyId}/delivery-integration`, {
    method: "POST",
    body: JSON.stringify({ provider, pairingCode, ...credentials }),
  });
}

export function publishDeliveryProduct(connectionId: string, productId: string, appPrice?: string) {
  return apiFetch<DeliveryPublication>(`delivery-integrations/${connectionId}/publications`, {
    method: "POST",
    body: JSON.stringify(appPrice ? { productId, appPrice } : { productId }),
  });
}

export function listDeliveryCandidates(filters: DeliveryCandidateFilters, page: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: String(page), q: filters.q, categoryId: filters.categoryId, status: filters.status });
  for (const id of filters.connectionIds) query.append("connectionId", id);
  return apiFetch<DeliveryCandidatePage>(`delivery-integrations/candidates?${query}`, { signal });
}

export function publishDeliveryProductsBatch(connectionId: string, items: BatchPublishItem[]) {
  return apiFetch<BatchPublishResult>(`delivery-integrations/${connectionId}/publications/batch`, {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export function updateDeliveryPublicationPrice(connectionId: string, publicationId: string, appPrice: string) {
  return apiFetch<{ queued: boolean }>(`delivery-integrations/${connectionId}/publications/${publicationId}/price`, {
    method: "PUT",
    body: JSON.stringify({ appPrice }),
  });
}

export function updateDeliveryPublicationPricesBatch(connectionId: string, items: BatchPriceItem[]) {
  return apiFetch<BatchPriceResult>(`delivery-integrations/${connectionId}/publications/prices`, {
    method: "PUT",
    body: JSON.stringify({ items }),
  });
}

export function testDeliveryConnection(id: string, draft?: { basePath?: string; token?: string }) {
  return apiFetch<ConnectionVerification>("delivery-integrations/" + id + "/test", {
    method: "POST",
    ...(draft ? { body: JSON.stringify(draft) } : {}),
  });
}

export function saveDeliveryConnection(id: string, settings: {active?: boolean; stockEnabled?: boolean}) {
  return apiFetch<DeliveryConnection>("delivery-integrations/" + id + "/settings", {
    method: "PATCH", body: JSON.stringify(settings),
  });
}

export function getDeliveryStockSummary(id: string) {
  return apiFetch<{ pending: number; failed: number; confirmedAt?: string }>("delivery-integrations/" + id + "/stock");
}

export function retryDeliveryStock(id:string) {
  return apiFetch<{queued:boolean}>("delivery-integrations/" + id + "/stock/retry",{method:"POST"});
}

export function storeOutboundCredential(id:string,input:{basePath:string;token:string}) {
  return apiFetch<void>("delivery-integrations/"+id+"/outbound-credential",{
    method:"PUT",body:JSON.stringify(input),
  });
}
