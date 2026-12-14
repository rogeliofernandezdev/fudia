import { apiFetch } from "@/shared/api/client";
import { idempotencyHeader } from "@/shared/api/idempotency";
import type {
  Classification, ClassificationDraft, CompanyDraft, ExternalCompany, ExternalCompanyPage, FiscalDocument,
} from "../domain/types";

type Filter = {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  typeIds?: string[];
  options?: boolean;
  documentPrefix?: string;
} & Partial<FiscalDocument>;

function pageSource(path: string, filter: Filter) {
  const { typeIds, ...fields } = filter;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  for (const id of typeIds ?? []) params.append("typeId", id);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function getExternalCompanies(filter: Filter, signal?: AbortSignal) {
  return apiFetch<ExternalCompanyPage>(pageSource("third-parties", filter), { signal });
}

export function getBenefitCompanies(filter: Filter, signal?: AbortSignal) {
  return apiFetch<ExternalCompanyPage>(pageSource("benefits/external-companies", filter), { signal });
}

export function lookupSupplierCompany(document: FiscalDocument | { q: string }, signal?: AbortSignal) {
  return apiFetch<ExternalCompanyPage>(pageSource("suppliers/external-company", document), { signal });
}

export function externalCompanySource(id: string) {
  return `/api/admin/third-parties/${encodeURIComponent(id)}`;
}

export function getExternalCompany(id: string, signal?: AbortSignal) {
  return apiFetch<ExternalCompany>(`third-parties/${encodeURIComponent(id)}`, { signal });
}

export function saveExternalCompany(id: string | undefined, input: CompanyDraft, key: string) {
  return apiFetch<ExternalCompany>(id ? `third-parties/${encodeURIComponent(id)}` : "third-parties", {
    method: id ? "PATCH" : "POST",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}

export function setExternalCompanyStatus(company: ExternalCompany, key: string) {
  return apiFetch<ExternalCompany>(`third-parties/${encodeURIComponent(company.id)}/status`, {
    method: "PATCH",
    headers: idempotencyHeader(key),
    body: JSON.stringify({ version: company.version, active: !company.active }),
  });
}

export function getClassifications(signal?: AbortSignal) {
  return apiFetch<Classification[]>("third-party-types", { signal });
}

export function saveClassification(id: string | undefined, input: ClassificationDraft, key: string) {
  return apiFetch<Classification>(id ? `third-party-types/${encodeURIComponent(id)}` : "third-party-types", {
    method: id ? "PATCH" : "POST",
    headers: idempotencyHeader(key),
    body: JSON.stringify(input),
  });
}
