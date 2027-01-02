import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(rootDir, "..");

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

test("fudia-web tokens stay aligned with foods-admin-web Dinely palette", () => {
  const webTokens = readFileSync(path.join(rootDir, "src/styles/tokens.css"), "utf-8").toLowerCase();
  const adminTokens = readFileSync(
    path.join(repoRoot, "foods-admin-web/src/styles/variables.css"),
    "utf-8",
  ).toLowerCase();

  const sharedHexColors = [
    "#ff5b1f",
    "#f97316",
    "#f5f6fa",
    "#e5e7eb",
    "#1a202c",
    "#10b981",
    "#8b5cf6",
    "#0ea5e9",
    "#742284",
    "#00b8c8",
  ];

  for (const hex of sharedHexColors) {
    assert.ok(adminTokens.includes(hex), `Expected ${hex} in foods-admin-web variables.css`);
    assert.ok(webTokens.includes(hex), `Expected ${hex} in fudia-web tokens.css`);
  }
});

test("single-page landing has no reference template brand strings, Peru-only lock-in, or internal DB codes", () => {
  const uiDirs = [
    path.join(rootDir, "src/pages"),
    path.join(rootDir, "src/components"),
    path.join(rootDir, "src/data"),
  ];

  const forbiddenPatterns = [
    /\bdinely\b/i,
    /\b(CJ|CAJ|CLI|OC|REC)-[A-Z0-9]{4,}\b/,
    /restaurantes en perú/i,
    /restaurantes peruanos/i,
  ];

  for (const dir of uiDirs) {
    for (const file of walkFiles(dir)) {
      const content = readFileSync(file, "utf-8");
      const withoutComments = content
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/\/\*[\s\S]*?\*\//g, "");

      for (const pattern of forbiddenPatterns) {
        assert.doesNotMatch(
          withoutComments,
          pattern,
          `Forbidden pattern ${pattern} found in ${path.relative(rootDir, file)}`,
        );
      }
    }
  }
});

test("official FudIA brand logos, favicon suite, hero culinary visual, and current system screenshots exist in public/", () => {
  const requiredAssets = [
    "public/favicon.ico",
    "public/favicon-48x48.png",
    "public/favicon-96x96.png",
    "public/apple-touch-icon.png",
    "public/icon-192x192.png",
    "public/icon-512x512.png",
    "public/site.webmanifest",
    "public/brand/logo-mark.png",
    "public/brand/logo-full.png",
    "public/images/hero-culinary-spread.jpg",
    "public/images/salon-service.jpg",
    "public/images/kitchen-pass.jpg",
    "public/images/dishes/ceviche.jpg",
    "public/images/dishes/lomo-saltado.jpg",
    "public/images/dishes/causa.jpg",
    "public/images/dishes/chicha.jpg",
    "public/images/businesses/restaurantes.webp",
    "public/images/businesses/parrillas.webp",
    "public/images/businesses/marisquerias.webp",
    "public/images/businesses/cafeterias.webp",
    "public/images/businesses/pizzerias.webp",
    "public/images/businesses/restobares.webp",
    "public/images/businesses/hamburgueserias.webp",
    "public/images/businesses/dark-kitchens.webp",
    "public/screenshots/dashboard.png",
    "public/screenshots/salon-mesas.png",
    "public/screenshots/cocina-kds.png",
    "public/screenshots/cobro-pos.png",
    "public/screenshots/concierge-pedido.png",
    "public/screenshots/concierge-confirmado.png",
  ];

  for (const rel of requiredAssets) {
    assert.ok(existsSync(path.join(rootDir, rel)), `Missing required asset: ${rel}`);
  }
});

test("site exposes homepage and dedicated SEO sitelink pages with valid web manifest", () => {
  const pages = readdirSync(path.join(rootDir, "src/pages"))
    .filter((f) => f.endsWith(".astro"))
    .sort();
  assert.deepEqual(pages, [
    "concierge-ia.astro",
    "demo.astro",
    "funcionalidades.astro",
    "gestion.astro",
    "index.astro",
    "planes.astro",
  ]);

  const manifest = JSON.parse(readFileSync(path.join(rootDir, "public/site.webmanifest"), "utf-8"));
  assert.equal(manifest.name, "FudIA OS");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
});
