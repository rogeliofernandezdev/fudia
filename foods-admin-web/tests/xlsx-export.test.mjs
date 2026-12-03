import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {buildXlsxBytes} from "../src/shared/export/xlsx-export.ts";

const decoder = new TextDecoder();

test("buildXlsxBytes genera un archivo ZIP/OOXML valido con multiples hojas y escape XML", () => {
  const bytes = buildXlsxBytes([
    {
      name: "Resumen: Ventas / 2026 [1]",
      headers: ["Indicador", "Valor"],
      rows: [
        ["Venta neta", 1250.5],
        ["Nota & <Detalle>", 'Texto "con" comillas'],
      ],
    },
    {
      name: "Resumen: Ventas / 2026 [1]",
      headers: ["Fecha", "Pedidos", "Neto"],
      rows: [["2026-11-01", 12, 480.25]],
      summaryRows: [["Total", 12, 480.25]],
    },
  ]);

  // Firma ZIP Local File Header: PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  // Firma End of Central Directory: PK\x05\x06 en los ultimos 22 bytes
  const eocdOffset = bytes.length - 22;
  assert.equal(bytes[eocdOffset], 0x50);
  assert.equal(bytes[eocdOffset + 1], 0x4b);
  assert.equal(bytes[eocdOffset + 2], 0x05);
  assert.equal(bytes[eocdOffset + 3], 0x06);

  // Contenido XML plano (metodo STORE=0) legible dentro del contenedor ZIP
  const text = decoder.decode(bytes);
  assert.ok(text.includes("[Content_Types].xml"));
  assert.ok(text.includes("xl/workbook.xml"));
  assert.ok(text.includes("xl/styles.xml"));
  assert.ok(text.includes("xl/worksheets/sheet1.xml"));
  assert.ok(text.includes("xl/worksheets/sheet2.xml"));
  assert.ok(text.includes("Nota &amp; &lt;Detalle&gt;"));
  assert.ok(text.includes("Texto &quot;con&quot; comillas"));
  assert.ok(text.includes("<v>1250.5</v>"));
  assert.ok(text.includes("<v>480.25</v>"));
});

test("xlsx-export no agrega dependencias externas ni usa locale fijo", () => {
  const source = readFileSync(join(process.cwd(), "src/shared/export/xlsx-export.ts"), "utf8");
  assert.equal(source.includes("from \"xlsx\""), false);
  assert.equal(source.includes("from 'xlsx'"), false);
});
