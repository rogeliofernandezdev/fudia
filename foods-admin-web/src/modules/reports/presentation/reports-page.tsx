"use client";

import "./reports.css";
import dynamic from "next/dynamic";
import {useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  IconTile,
  Input,
  PageHeader,
  Select,
  Skeleton,
  TableSkeleton,
} from "@/design-system";
import {useFeedback, useSession} from "@/providers";
import {downloadXlsx} from "@/shared/export/xlsx-export";
import {
  rangeDaysCount,
  reportChannelOptions,
  reportLocalToday,
  reportPeriodPresets,
  reportPeriodRange,
  visibleReportCatalog,
  type ReportPeriodPreset,
} from "../domain/report-catalog";
import {buildReportExportSpec, buildReportXlsxSheets} from "../domain/report-export";
import type {ReportChannelFilter, ReportKey} from "../domain/types";
import {getBusinessReport} from "../infrastructure/reports-api";
import {ReportBody} from "./reports-tables";

const ReportPdfDialog = dynamic(
  () => import("./report-pdf-dialog").then((module) => module.ReportPdfDialog),
  {ssr: false},
);

const MAX_RANGE_DAYS = 366;

export function ReportsPage() {
  const {can, location, modules, organization, user} = useSession();
  const {notify} = useFeedback();

  const catalog = useMemo(
    () =>
      visibleReportCatalog({
        platformAdmin: Boolean(user?.platformAdmin),
        modules: modules ?? {},
        can,
      }),
    [user?.platformAdmin, modules, can],
  );

  const [selectedKey, setSelectedKey] = useState<ReportKey>("sales");
  const activeReport = catalog.find((item) => item.key === selectedKey) ?? catalog[0];

  const today = reportLocalToday(location?.timezone);
  const [preset, setPreset] = useState<ReportPeriodPreset>("month");
  const [customFrom, setCustomFrom] = useState(() => reportPeriodRange("month", today).from);
  const [customTo, setCustomTo] = useState(() => today);
  const [channel, setChannel] = useState<ReportChannelFilter>("");
  const [pdfOpen, setPdfOpen] = useState(false);

  const range = preset === "custom" ? {from: customFrom, to: customTo} : reportPeriodRange(preset, today);
  const invalidOrder = Boolean(range.from && range.to && range.from > range.to);
  const daysCount = rangeDaysCount(range.from, range.to);
  const exceedsRange = daysCount > MAX_RANGE_DAYS;
  const invalidRange = invalidOrder || exceedsRange;

  const effectiveChannel: ReportChannelFilter = activeReport?.supportsChannel ? channel : "";

  const reportQuery = useQuery({
    queryKey: [
      "business-report",
      organization?.id,
      location?.id,
      activeReport?.key,
      range.from,
      range.to,
      effectiveChannel,
    ],
    queryFn: (context) =>
      getBusinessReport(
        activeReport!.key,
        {from: range.from, to: range.to, channel: effectiveChannel},
        context.signal,
      ),
    enabled: Boolean(activeReport && !invalidRange),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const chooseCustomDates = (next: Partial<{from: string; to: string}>) => {
    setCustomFrom(next.from ?? range.from);
    setCustomTo(next.to ?? range.to);
    setPreset("custom");
  };

  const canExport = Boolean(reportQuery.data && !reportQuery.isLoading && !reportQuery.isError && !invalidRange);

  const handleExportExcel = () => {
    if (!reportQuery.data) return;
    try {
      const spec = buildReportExportSpec(reportQuery.data);
      const sheets = buildReportXlsxSheets(reportQuery.data);
      downloadXlsx(`${spec.filenameBase}.xlsx`, sheets);
      notify({
        tone: "success",
        title: "Excel descargado",
        message: `Se exportó «${spec.title}» (${spec.periodLabel}) con ${sheets.length} hojas.`,
      });
    } catch {
      notify({
        tone: "danger",
        title: "No se pudo exportar a Excel",
        message: "Vuelve a intentarlo en unos segundos.",
      });
    }
  };

  if (catalog.length === 0) {
    return (
      <>
        <PageHeader
          title="Informes"
          description="Centro de reportes operativos, financieros y fiscales del local activo."
        />
        <section className="panel report-empty-panel">
          <EmptyState
            icon="invoice"
            title="Sin informes habilitados para tu rol"
            text="Tu cuenta no tiene módulos o permisos de consulta habilitados para generar informes en este local."
          />
        </section>
      </>
    );
  }

  return (
    <div className="reports-page">
      <PageHeader
        title="Informes"
        description={`Reportes operativos y financieros de ${location?.name ?? "tu local"} listos para Excel y PDF.`}
        action={
          <>
            <Button
              kind="secondary"
              icon="download"
              disabled={!canExport}
              onClick={handleExportExcel}
            >
              Exportar Excel
            </Button>
            <Button
              kind="primary"
              icon="invoice"
              disabled={!canExport}
              onClick={() => setPdfOpen(true)}
            >
              Ver PDF
            </Button>
          </>
        }
      />

      <nav className="report-catalog-grid" aria-label="Tipos de informe">
        {catalog.map((item) => {
          const active = item.key === activeReport.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`report-catalog-card${active ? " active" : ""}`}
              aria-pressed={active}
              onClick={() => setSelectedKey(item.key)}
            >
              <IconTile name={item.icon} tone={item.tone} appearance="vivid" size="md"/>
              <span className="report-catalog-copy">
                <strong>{item.title}</strong>
                <span>{item.description}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <section className="panel report-filters-panel" aria-label="Filtros del informe">
        <div className="report-filters-head">
          <div className="report-active-title">
            <IconTile name={activeReport.icon} tone={activeReport.tone} appearance="vivid" size="sm"/>
            <div>
              <h2>{activeReport.title}</h2>
              <p>{activeReport.description}</p>
            </div>
          </div>
          <Button
            kind="ghost"
            icon="refresh"
            loading={reportQuery.isFetching && !reportQuery.isLoading}
            disabled={invalidRange || reportQuery.isLoading}
            onClick={() => void reportQuery.refetch()}
          >
            {reportQuery.isFetching && !reportQuery.isLoading ? "Actualizando…" : "Actualizar"}
          </Button>
        </div>

        <div className="report-periods-row" role="radiogroup" aria-label="Periodo del informe">
          {reportPeriodPresets.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={preset === option.value}
              tabIndex={preset === option.value ? 0 : -1}
              className="filter-pill"
              onClick={() => {
                if (option.value === "custom") {
                  chooseCustomDates({});
                } else {
                  setPreset(option.value);
                }
              }}
              onKeyDown={(event) => {
                const dir =
                  event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowLeft" || event.key === "ArrowUp"
                      ? -1
                      : 0;
                if (!dir && event.key !== "Home" && event.key !== "End") return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? reportPeriodPresets.length - 1
                      : (index + dir + reportPeriodPresets.length) % reportPeriodPresets.length;
                const chosen = reportPeriodPresets[next].value;
                if (chosen === "custom") chooseCustomDates({});
                else setPreset(chosen);
                event.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>("button")
                  [next]?.focus();
              }}
            >
              {preset === option.value && (
                <span className="filter-pill-check" aria-hidden="true">
                  <Icon name="check" size={14}/>
                </span>
              )}
              {option.label}
            </button>
          ))}
        </div>

        <div className="report-controls-row">
          <FormField
            label="Desde"
            error={invalidOrder ? "No puede ser posterior a Hasta." : undefined}
          >
            <Input
              type="date"
              value={range.from}
              min="2020-01-01"
              max={range.to || "9999-12-31"}
              onChange={(event) => chooseCustomDates({from: event.target.value})}
            />
          </FormField>

          <FormField
            label="Hasta"
            error={exceedsRange ? "El rango máximo permitido es de 366 días." : undefined}
          >
            <Input
              type="date"
              value={range.to}
              min={range.from || "2020-01-01"}
              max="9999-12-31"
              onChange={(event) => chooseCustomDates({to: event.target.value})}
            />
          </FormField>

          {activeReport.supportsChannel && (
            <FormField label="Canal">
              <Select
                value={channel}
                onChange={(event) => setChannel(event.target.value as ReportChannelFilter)}
              >
                {reportChannelOptions.map((opt) => (
                  <option key={opt.value || "all"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
        </div>
      </section>

      {invalidRange ? null : reportQuery.isLoading ? (
        <ReportSkeleton/>
      ) : reportQuery.isError ? (
        <section className="panel report-empty-panel">
          <ErrorState
            title="No pudimos generar el informe"
            text={reportQuery.error.message}
            onRetry={() => void reportQuery.refetch()}
            retrying={reportQuery.isFetching}
          />
        </section>
      ) : reportQuery.data ? (
        <ReportBody envelope={reportQuery.data}/>
      ) : null}

      {pdfOpen && reportQuery.data && (
        <ReportPdfDialog envelope={reportQuery.data} onClose={() => setPdfOpen(false)}/>
      )}
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="report-content-stack" role="status" aria-busy="true" aria-label="Cargando informe">
      <div className="report-kpi-grid">
        {Array.from({length: 4}).map((_, idx) => (
          <div key={idx} className="panel report-kpi-skeleton">
            <Skeleton width="55%" height="var(--size-14)"/>
            <Skeleton width="72%" height="var(--size-28)"/>
            <Skeleton width="84%" height="var(--size-12)"/>
          </div>
        ))}
      </div>
      <section className="panel report-table-panel">
        <TableSkeleton rows={6} columns={["Referencia", "Detalle", "Cantidad", "Importe", "Participación"]}/>
      </section>
    </div>
  );
}
