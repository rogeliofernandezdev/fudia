import {apiFetch} from "@/shared/api/client";
import type {ReportChannelFilter, ReportEnvelope, ReportKey} from "../domain/types";

export interface ReportQueryParams {
  from?: string;
  to?: string;
  channel?: ReportChannelFilter;
}

export function getBusinessReport(
  reportKey: ReportKey,
  params: ReportQueryParams,
  signal?: AbortSignal,
): Promise<ReportEnvelope> {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from);
  if (params.to) query.set("to", params.to);
  if (params.channel) query.set("channel", params.channel);
  const qs = query.toString();
  return apiFetch<ReportEnvelope>(
    `/v1/admin/reports/${encodeURIComponent(reportKey)}${qs ? `?${qs}` : ""}`,
    {signal},
  );
}
