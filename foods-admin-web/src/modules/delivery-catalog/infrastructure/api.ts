import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/shared/api/client";

export type DeliveryConnection = {
  id: string;
  companyId: string;
  provider: "warigoo";
  businessName: string;
};

export type DeliveryPublication = {
  id: string;
  connectionId: string;
  productId: string;
  appPrice: string;
  status: "pending" | "registered" | "published" | "failed";
};

type DeliveryCatalog = {
  enabled: boolean;
  connections: DeliveryConnection[];
  publications: DeliveryPublication[];
};

export const deliveryCatalogKey = ["delivery-integrations"];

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

export function connectWariGoo(companyId: string, pairingCode: string) {
  return apiFetch<DeliveryConnection>(`third-parties/${companyId}/delivery-integration`, {
    method: "POST",
    body: JSON.stringify({ pairingCode }),
  });
}

export function publishToWariGoo(connectionId: string, productId: string, appPrice: string) {
  return apiFetch<DeliveryPublication>(`delivery-integrations/${connectionId}/publications`, {
    method: "POST",
    body: JSON.stringify({ productId, appPrice }),
  });
}
