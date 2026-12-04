"use client";

import "./reports.css";
import dynamic from "next/dynamic";
import {useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {
  EmptyState,
  ErrorState,
  FormField,
  Input,
  PageHeader,
  Select,
  Skeleton,
  TableSkeleton,
  Tabs,
} from "@/design-system";
import {DocumentButton} from "@/design-system/document-button";
import {useFeedback, useSession} from "@/providers";
import {downloadXlsx} from "@/shared/export/xlsx-export";
import {formatRegionalCalendarDate} from "@/shared/i18n/regional-format";
import {
  rangeDaysCount,
  reportLocalToday,
  reportPeriodPresets,
  reportPeriodRange,
  visibleReportCatalog,
  type ReportPeriodPreset,
} from "../domain/report-catalog";
import {buildReportExportSpec, buildReportXlsxSheets} from "../domain/report-export";
import type {ReportChannelFilter, ReportChannelOption, ReportKey} from "../domain/types";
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
  const scope = `${organization?.id}:${location?.id}`;
  const [channelCatalog, setChannelCatalog] = useState<{scope: string; options: ReportChannelOption[]}>();

  const range = preset === "custom" ? {from: customFrom, to: customTo} : reportPeriodRange(preset, today);
  const invalidOrder = Boolean(range.from && range.to && range.from > range.to);
  const daysCount = rangeDaysCount(range.from, range.to);
  const exceedsRange = daysCount > MAX_RANGE_DAYS;
  const missingDates = !range.from || !range.to;
  const invalidRange = missingDates || invalidOrder || exceedsRange;
  const periodLabel = range.from === range.to
    ? formatRegionalCalendarDate(range.from, location?.country, {dateStyle: "medium"})
    : `${formatRegionalCalendarDate(range.from, location?.country, {dateStyle: "medium"})} – ${formatRegionalCalendarDate(range.to, location?.country, {dateStyle: "medium"})}`;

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
    queryFn: async (context) => {
      const result = await getBusinessReport(activeReport!.key, {from: range.from, to: range.to, channel: effectiveChannel}, context.signal);
      setChannelCatalog({scope, options: result.meta.channelOptions});
      return result;
    },
    enabled: Boolean(activeReport && !invalidRange),
    staleTime: 30_000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const reportChannelOptions = reportQuery.data?.meta.channelOptions ?? (channelCatalog?.scope === scope ? channelCatalog.options : []) ?? [];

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
        description={`Resultados operativos y financieros de ${location?.name ?? "tu local"}.`}
      />

      <div className="report-navigation">
        <div className="report-desktop-tabs">
          <Tabs
            items={catalog.map((item) => ({value: item.key, label: item.shortTitle, icon: item.icon}))}
            value={activeReport.key}
            onChange={setSelectedKey}
            label="Tipos de informe"
          />
        </div>
        <div className="report-compact-selector">
          <FormField label="Informe" icon={activeReport.icon}>
            <Select aria-label="Informe" value={activeReport.key} onChange={(event) => setSelectedKey(event.target.value as ReportKey)}>
              {catalog.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
            </Select>
          </FormField>
        </div>
      </div>

      <section className="panel report-filters-panel" aria-label="Filtros del informe">
        <div className="report-filters-head">
          <div className="report-active-title" aria-live="polite">
            <h2>{activeReport.title}</h2>
            <p>{activeReport.description}</p>
          </div>
          <div className="report-export-actions">
            <DocumentButton format="excel" disabled={!canExport} onClick={handleExportExcel}>
              Exportar Excel
            </DocumentButton>
            <DocumentButton format="pdf" disabled={!canExport} onClick={() => setPdfOpen(true)}>
              Ver PDF
            </DocumentButton>
          </div>
        </div>

        <div className="report-controls-row">
          <FormField label="Periodo" icon="calendar">
            <Select
              aria-label="Periodo"
              value={preset}
              onChange={(event) => {
                const next = event.target.value as ReportPeriodPreset;
                if (next === "custom") chooseCustomDates({});
                else setPreset(next);
              }}
            >
              {reportPeriodPresets.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </FormField>

          {activeReport.supportsChannel && (
            <FormField label="Tipo de atención">
              <Select
                aria-label="Tipo de atención"
                disabled={reportChannelOptions.length === 0}
                value={channel}
                onChange={(event) => setChannel(event.target.value as ReportChannelFilter)}
              >
                <option value="">Todos los tipos</option>
                {reportChannelOptions.map((opt) => (
                  <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
                ))}
              </Select>
            </FormField>
          )}

        </div>

        {preset === "custom" ? <div className="report-custom-dates">
          <FormField
            label="Desde"
            error={!range.from ? "Elige la fecha inicial." : invalidOrder ? "No puede ser posterior a Hasta." : undefined}
          >
            <Input
              aria-label="Desde"
              type="date"
              value={range.from}
              min="2020-01-01"
              max={range.to || "9999-12-31"}
              onChange={(event) => chooseCustomDates({from: event.target.value})}
            />
          </FormField>

          <FormField
            label="Hasta"
            error={!range.to ? "Elige la fecha final." : exceedsRange ? "El rango máximo permitido es de 366 días." : undefined}
          >
            <Input
              aria-label="Hasta"
              type="date"
              value={range.to}
              min={range.from || "2020-01-01"}
              max="9999-12-31"
              onChange={(event) => chooseCustomDates({to: event.target.value})}
            />
          </FormField>

        </div> : <p className="report-period-summary">{periodLabel}</p>}
      </section>

      {invalidRange ? null : reportQuery.isLoading ? (
        <ReportSkeleton reportKey={activeReport.key}/>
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

function ReportSkeleton({reportKey}: {reportKey: ReportKey}) {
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
        <TableSkeleton rows={6} columns={reportKey === "profitability" ? ["Producto", "Unidades", "Venta neta", "Costo registrado", "Margen conocido", "Margen %", "Sin costo"] : ["Referencia", "Detalle", "Cantidad", "Importe", "Participación"]}/>
      </section>
    </div>
  );
}
