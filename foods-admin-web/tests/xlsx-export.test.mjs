import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {crc32} from "node:zlib";
import {buildXlsxBlob, buildXlsxBytes} from "../src/shared/export/xlsx-export.ts";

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

function readStoredZipEntry(bytes, entryName) {
  const zip = Buffer.from(bytes);
  const endOffset = zip.length - 22;
  assert.equal(zip.readUInt32LE(endOffset), 0x06054b50);
  let offset = zip.readUInt32LE(endOffset + 16);
  const count = zip.readUInt16LE(endOffset + 10);
  for (let index = 0; index < count; index++) {
    assert.equal(zip.readUInt32LE(offset), 0x02014b50);
    const nameLength = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name === entryName) {
      assert.equal(zip.readUInt16LE(offset + 10), 0);
      const localOffset = zip.readUInt32LE(offset + 42);
      assert.equal(zip.readUInt32LE(localOffset), 0x04034b50);
      const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(offset + 24));
      assert.equal(crc32(data), zip.readUInt32LE(offset + 16));
      return data.toString("utf8");
    }
    offset += 46 + nameLength + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
  }
  assert.fail("Missing ZIP entry: " + entryName);
}

test("la descarga declara un libro XLSX reconocible por Excel, incluso sin datos", async () => {
  for (const sheets of [
    [],
    [{name: "Ventas y pagos", headers: ["Concepto", "Importe"], rows: [["Venta", 1250.5]]}],
  ]) {
    const blob = buildXlsxBlob(sheets);
    assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const manifest = readStoredZipEntry(bytes, "[Content_Types].xml");
    assert.match(manifest, /<Override PartName="\/xl\/workbook\.xml" ContentType="application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\.main\+xml"\/>/);
    assert.ok(readStoredZipEntry(bytes, "_rels/.rels").includes('Target="xl/workbook.xml"'));
    assert.ok(readStoredZipEntry(bytes, "xl/workbook.xml").includes("<sheets>"));
    assert.ok(readStoredZipEntry(bytes, "xl/worksheets/sheet1.xml").includes("<sheetData>"));
  }
});
