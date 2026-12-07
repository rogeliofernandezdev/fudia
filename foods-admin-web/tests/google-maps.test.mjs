import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const defines = {
  "process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY": '"restricted-test-key"',
  "process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID": '"1234567890abcdef"',
};

function moduleAt(path, globals = {}, define = defines) {
  const result = buildSync({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", write: false,
    external: ["react", "react-dom/client"], loader: { ".css": "empty" }, define });
  const compiled = { exports: {} };
  vm.runInNewContext(result.outputFiles[0].text, { module: compiled, exports: compiled.exports, require, URLSearchParams, AbortController, DOMException, console, ...globals });
  return compiled.exports;
}

function environment() {
  const scripts = [];
  const document = new EventTarget();
  document.visibilityState = "visible";
  document.createElement = () => ({ remove() { scripts.splice(scripts.indexOf(this), 1); } });
  document.querySelector = () => null;
  document.head = { append: script => scripts.push(script) };
  const window = { setTimeout, clearTimeout };
  return { scripts, document, window };
}

test("provider selection preserves the neutral contract for Google and Mapbox", () => {
  for (const [value, expected] of [["google", "google"], ["mapbox", "mapbox"], ["", "mapbox"]]) {
    const adapter = moduleAt("src/design-system/maps/map-provider.ts", {}, { "process.env.NEXT_PUBLIC_MAP_PROVIDER": JSON.stringify(value) });
    assert.equal(adapter.getMapProvider(), expected);
    assert.equal(adapter.getMapProviderLabel(), expected === "google" ? "Google Maps" : "Mapbox");
  }
});

test("Google SDK shares concurrent loads, reports authentication failure to every consumer", async () => {
  const env = environment();
  const sdk = moduleAt("src/design-system/maps/google-sdk.ts", env);
  const first = sdk.loadGoogleMaps(), second = sdk.loadGoogleMaps();
  assert.equal(first, second);
  assert.equal(env.scripts.length, 1);
  const source = new URL(env.scripts[0].src);
  assert.equal(source.searchParams.get("language"), "es");
  assert.equal(source.searchParams.get("region"), "PE");
  const maps = { importLibrary: async () => ({}) };
  env.window.google = { maps };
  env.window.__foodsGoogleMapsReady();
  assert.equal(await first, maps);
  let failures = 0;
  const unsubscribe = sdk.onGoogleAuthenticationFailure(() => failures++);
  env.window.gm_authFailure();
  assert.equal(failures, 1);
  unsubscribe();
  await assert.rejects(sdk.loadGoogleMaps(), /autorizar/);
});

test("Google SDK can retry a failed download without accumulating scripts", async () => {
  const env = environment();
  const sdk = moduleAt("src/design-system/maps/google-sdk.ts", env);
  const failed = sdk.loadGoogleMaps();
  env.scripts[0].onerror();
  await assert.rejects(failed, /cargar/);
  assert.equal(env.scripts.length, 0);
  const retry = sdk.loadGoogleMaps();
  assert.equal(env.scripts.length, 1);
  env.window.google = { maps: { importLibrary: async () => ({}) } };
  env.window.__foodsGoogleMapsReady();
  await retry;
});

test("hidden maps wait for visibility and abort removes pending work", async () => {
  const env = environment();
  env.document.visibilityState = "hidden";
  const sdk = moduleAt("src/design-system/maps/google-sdk.ts", env);
  const controller = new AbortController();
  let completed = false;
  const pending = sdk.whenMapVisible(controller.signal).then(() => { completed = true; });
  await Promise.resolve();
  assert.equal(completed, false);
  env.document.visibilityState = "visible";
  env.document.dispatchEvent(new Event("visibilitychange"));
  await pending;
  assert.equal(completed, true);
  env.document.visibilityState = "hidden";
  const aborted = sdk.whenMapVisible(controller.signal);
  controller.abort();
  await assert.rejects(aborted, { name: "AbortError" });
});

test("Google routes deduplicate concurrent/equivalent endpoints and retry failures", async () => {
  let requests = 0, fail = false;
  const maps = { importLibrary: async () => ({ Route: { computeRoutes: async request => {
    requests++;
    assert.deepEqual(Array.from(request.fields), ["path"]);
    if (fail) throw new Error("Unavailable");
    return { routes: [{ path: [{ lat: -12.12, lng: -77.03, altitude: 0 }, { lat: -12.11, lng: -77.04, altitude: 0 }] }] };
  } } }) };
  const { googleDrivingRoute } = moduleAt("src/design-system/maps/google-route-provider.tsx", { window: { google: { maps } } });
  const origin = { lat: -12.12, lng: -77.03 }, destination = { lat: -12.11, lng: -77.04 };
  const first = googleDrivingRoute(origin, destination);
  assert.equal(googleDrivingRoute({ ...origin }, { ...destination }), first);
  const path = await first;
  assert.equal(path.length, 2);
  assert.equal(path[0].lat, -12.12);
  assert.equal(path[0].altitude, undefined);
  assert.equal(requests, 1);
  fail = true;
  const changed = { lat: -12.10, lng: -77.04 };
  await assert.rejects(googleDrivingRoute(origin, changed));
  fail = false;
  await googleDrivingRoute(origin, changed);
  assert.equal(requests, 3);
});

test("selecting a Google address resolves the new saved text and coordinates together", async () => {
  const { resolveGooglePlace } = moduleAt("src/design-system/maps/google-place.ts");
  let fields;
  const selected = await resolveGooglePlace({
    text: { toString: () => "Av. Larco, Miraflores" },
    toPlace: () => ({
      fetchFields: async request => { fields = Array.from(request.fields); },
      formattedAddress: "Av. José Larco 345, Miraflores, Perú",
      location: { toJSON: () => ({ lat: -12.12153, lng: -77.02962 }) },
      addressComponents: [
        { types: ["administrative_area_level_3"], longText: "Miraflores" },
        { types: ["administrative_area_level_1"], longText: "Departamento de Lima" },
      ],
    }),
  });
  assert.deepEqual(fields, ["location", "formattedAddress", "addressComponents"]);
  assert.equal(selected.address, "Av. José Larco 345, Miraflores, Perú");
  assert.equal(selected.coordinates.lat, -12.12153);
  assert.equal(selected.coordinates.lng, -77.02962);
  assert.equal(selected.details.district, "Miraflores");
  assert.equal(selected.details.city, "Lima");
  await assert.rejects(resolveGooglePlace({ toPlace: () => ({ fetchFields: async () => {} }) }), /coordenadas/);
});
