import { apiFetch } from "@/shared/api/client";
import { idempotencyHeader } from "@/shared/api/idempotency";
import type { POSOrderDetail } from "@/modules/operations/pos";
import type {
  BenefitGroup,
  BenefitInput,
  BenefitMember,
  BenefitPreview,
  BenefitReport,
  BenefitWorkspace,
} from "../domain/types";

export const benefitsSource = "/api/admin/benefits";

export function getBenefits(signal?: AbortSignal) {
  return apiFetch<BenefitWorkspace>("benefits", { signal });
}

export function saveGroup(group: Omit<BenefitGroup, "id"> & { id?: string }, key: string) {
  const { id, ...input } = group;
  return apiFetch<BenefitGroup>(`benefits/groups${id ? `/${id}` : ""}`, {
    method: id ? "PATCH" : "POST",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}

export function saveMember(
  input: Pick<BenefitMember, "kind" | "subjectId" | "groupId" | "active">,
  key: string,
) {
  return apiFetch<{ id: string }>("benefits/members", {
    method: "PUT",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}

export function registerExternal(
  input: { name: string; taxId: string; email: string; phone: string },
  key: string,
) {
  return apiFetch<{ id: string }>("benefits/external", {
    method: "POST",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}

export function updateExternal(
  id: string,
  input: { name: string; taxId: string; email: string; phone: string; active: boolean },
  key: string,
) {
  return apiFetch<{ id: string }>(`benefits/external/${id}`, {
    method: "PATCH",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}

export function previewBenefit(id: string, input: BenefitInput) {
  return apiFetch<BenefitPreview>(`pos/orders/${id}/benefits/preview`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function voidBenefit(
  id: string,
  benefitId: string,
  version: string,
  reason: string,
  key: string,
) {
  return apiFetch<POSOrderDetail>(`pos/orders/${id}/benefits/${benefitId}/void`, {
    method: "POST",
    headers: idempotencyHeader(key),
    body: JSON.stringify({ version, reason }),
  });
}

export function getBenefitReport(from: string, to: string, signal?: AbortSignal) {
  return apiFetch<BenefitReport>(`reports/benefits?${new URLSearchParams({ from, to })}`, {
    signal,
  });
}
