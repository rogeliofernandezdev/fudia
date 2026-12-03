"use client";

import {useEffect, useState} from "react";
import {readCssToken} from "@/design-system/theme";
import {loadRestaurantReportLogo} from "@/shared/api/restaurant-branding";
import {PdfViewer} from "@/shared/pdf-viewer";
import {buildReportExportSpec} from "../domain/report-export";
import type {ReportEnvelope} from "../domain/types";

export function ReportPdfDialog({
  envelope,
  onClose,
}: {
  envelope: ReportEnvelope;
  onClose: () => void;
}) {
  const [pdf, setPdf] = useState<{document: Blob; filename: string; source: ReportEnvelope} | null>(null);
  const [error, setError] = useState<{message: string; source: ReportEnvelope} | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const spec = buildReportExportSpec(envelope);
    import("../infrastructure/report-pdf")
      .then(async (builder) => {
        const logo = (await loadRestaurantReportLogo()) ?? (await builder.loadFudiaReportLogo());
        if (cancelled) return;
        const document = builder.buildBusinessReportPdf(envelope, logo, {
          primary: readCssToken("--primary-600"),
          navy: readCssToken("--navigation-900"),
          brand: readCssToken("--brand-600"),
          ink: readCssToken("--ink-950"),
          muted: readCssToken("--ink-500"),
          surface: readCssToken("--surface"),
          soft: readCssToken("--cloud-50"),
          line: readCssToken("--line"),
        });
        setPdf({document, filename: `${spec.filenameBase}.pdf`, source: envelope});
        setError(null);
      })
      .catch((cause) => {
        if (!cancelled) {
          setError({
            message: cause instanceof Error ? cause.message : "No pudimos generar la vista previa en PDF.",
            source: envelope,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [envelope, attempt]);

  const spec = buildReportExportSpec(envelope);
  const current = pdf?.source === envelope ? pdf : null;
  const failure = error?.source === envelope ? error.message : null;

  return (
    <PdfViewer
      title={spec.title}
      subtitle={`${envelope.meta.locationName} · ${spec.periodLabel}`}
      size="lg"
      document={current?.document ?? null}
      filename={current?.filename ?? `${spec.filenameBase}.pdf`}
      onClose={onClose}
      loading={!current && !failure}
      error={failure}
      onRetry={() => {
        setError(null);
        setPdf(null);
        setAttempt((v) => v + 1);
      }}
    />
  );
}
