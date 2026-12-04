import {jsPDF} from "jspdf";
import {autoTable, type RowInput} from "jspdf-autotable";
import {buildReportExportSpec, createReportFormatters} from "../domain/report-export";
import type {ReportEnvelope} from "../domain/types";

export interface ReportPdfPalette {
  primary: string;
  navy: string;
  brand: string;
  ink: string;
  muted: string;
  surface: string;
  soft: string;
  line: string;
}

/**
 * Genera el informe en PDF A4 apaisado con texto seleccionable, cabecera corporativa FudIA
 * y tablas multipágina con encabezado repetido en cada hoja.
 */
export function buildBusinessReportPdf(
  envelope: ReportEnvelope,
  logo: Uint8Array,
  palette: ReportPdfPalette,
): Blob {
  const {meta} = envelope;
  const spec = buildReportExportSpec(envelope);
  const f = createReportFormatters(meta);
  const doc = new jsPDF({orientation: "landscape", unit: "mm", format: "a4", compress: true});
  const w = 297;
  const margin = 15;
  const width = w - margin * 2;

  doc.setProperties({
    title: `${spec.title} - ${meta.locationName} (${meta.from} a ${meta.to})`,
    subject: `${meta.organizationName} / ${meta.locationName}`,
    author: "FudIA",
    creator: "FudIA",
  });
  doc.setCreationDate(new Date(meta.generatedAt));

  let y = 40;

  function renderSection(
    title: string,
    headers: string[],
    rows: RowInput[],
    emptyText: string,
    rightAligned: number[] = [],
  ) {
    if (y > 165) {
      doc.addPage();
      y = 36;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(palette.ink);
    doc.text(title, margin, y);
    y += 4.5;

    const rightSet = new Set(rightAligned);
    const columnStyles = Object.fromEntries(
      headers.map((_, idx) => [idx, rightSet.has(idx) ? {halign: "right" as const} : {}]),
    );

    autoTable(doc, {
      startY: y,
      margin: {top: 36, bottom: 18, left: margin, right: margin},
      tableWidth: width,
      head: [headers],
      body: rows.length > 0 ? rows : [[{content: emptyText, colSpan: headers.length}]],
      theme: "striped",
      showHead: "everyPage",
      rowPageBreak: "avoid",
      styles: {
        font: "helvetica",
        fontSize: 8.5,
        cellPadding: 2,
        overflow: "linebreak",
        textColor: palette.ink,
        lineColor: palette.line,
        lineWidth: 0.1,
      },
      headStyles: {
        fillColor: palette.navy,
        textColor: palette.surface,
        fontStyle: "bold",
        fontSize: 8.5,
      },
      alternateRowStyles: {
        fillColor: palette.soft,
      },
      columnStyles,
    });
    y = (doc as jsPDF & {lastAutoTable: {finalY: number}}).lastAutoTable.finalY + 6;
  }

  // Bloque de resumen ejecutivo en formato compacto de 2 pares por fila
  if (spec.kpis.length > 0) {
    const kpiRows: RowInput[] = [];
    for (let i = 0; i < spec.kpis.length; i += 2) {
      const a = spec.kpis[i];
      const b = spec.kpis[i + 1];
      kpiRows.push([a.label, a.value, b ? b.label : "", b ? b.value : ""]);
    }
    renderSection(
      "Resumen del periodo",
      ["Indicador", "Valor", "Indicador", "Valor"],
      kpiRows,
      "Sin indicadores disponibles.",
      [1, 3],
    );
  }

  if (spec.notes.length > 0) {
    renderSection(
      "Consideraciones",
      ["Nota"],
      spec.notes.map((note) => [note]),
      "",
    );
  }

  for (const section of spec.sections) {
    renderSection(
      section.title,
      section.headers,
      section.pdfRows,
      section.emptyText,
      section.rightAlignedColumns,
    );
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    doc.setFillColor(palette.primary);
    doc.rect(0, 0, w, 3, "F");
    doc.setFillColor(palette.brand);
    doc.rect(0, 0, w / 3, 3, "F");

    const image = doc.getImageProperties(logo);
    const ratio = Math.min(11 / image.width, 11 / image.height);
    doc.addImage(
      logo,
      "PNG",
      margin + (11 - image.width * ratio) / 2,
      8.5 + (11 - image.height * ratio) / 2,
      image.width * ratio,
      image.height * ratio,
      "report-logo",
      "FAST",
    );

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(palette.ink);
    doc.text("fudIA", margin + 15, 15.5);

    doc.setFontSize(11);
    doc.text(spec.title.toUpperCase(), w - margin, 13.5, {align: "right"});

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(palette.muted);
    const identity = doc.splitTextToSize(`${meta.organizationName} / ${meta.locationName}`, 155) as string[];
    doc.text(identity.slice(0, 2), margin + 15, 21.5);
    const periodLine = meta.channel
      ? `${spec.periodLabel} · Tipo de atención: ${spec.channelLabel}`
      : spec.periodLabel;
    doc.text(periodLine, w - margin, 20.5, {align: "right"});

    doc.setDrawColor(palette.line);
    doc.line(margin, 29.5, w - margin, 29.5);
    doc.line(margin, 194, w - margin, 194);

    doc.setFontSize(8);
    doc.text(
      `Generado: ${f.dateTime(meta.generatedAt)} · Moneda: ${meta.currency} · Zona horaria: ${meta.timezone}`,
      margin,
      199.5,
    );
    doc.text(`Página ${page} de ${totalPages}`, w - margin, 199.5, {align: "right"});
  }

  return doc.output("blob");
}

export async function loadFudiaReportLogo(): Promise<Uint8Array> {
  const response = await fetch("/assets/images/logo-mark.png", {cache: "force-cache"});
  if (!response.ok) {
    throw new Error("No pudimos cargar el logo para el PDF. Reintenta la vista previa.");
  }
  return new Uint8Array(await response.arrayBuffer());
}
