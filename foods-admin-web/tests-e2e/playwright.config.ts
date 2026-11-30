import {defineConfig} from "@playwright/test";
import {join} from "node:path";
import {authFile,stateDir} from "./support/seed";

// Suite E2E de humo. Se ejecuta con `npm run test:e2e`, que levanta un stack local
// efímero (scripts/e2e-local.mjs). No forma parte de `npm test`.
const baseURL=process.env.E2E_BASE_URL??"http://localhost:15175";

export default defineConfig({
  testDir:".",
  // Artefactos (traces, capturas) dentro del estado efímero, nunca dentro del árbol
  // vigilado por next dev: escribirlos en pruebas dispararía reconstrucciones sin fin.
  outputDir:join(stateDir,"results"),
  // Comparten base, turno de caja y local: un solo worker, en orden.
  workers:1,
  fullyParallel:false,
  forbidOnly:Boolean(process.env.CI),
  retries:0,
  // next dev compila cada pantalla la primera vez que se abre; el calentamiento de
  // auth.setup deja las rutas listas y este margen cubre lo que quede por compilar.
  timeout:120_000,
  expect:{timeout:60_000},
  reporter:process.env.CI?[["list"],["html",{outputFolder:join(stateDir,"report"),open:"never"}]]:[["list"]],
  use:{
    baseURL,
    locale:"es-PE",
    timezoneId:"America/Lima",
    trace:"retain-on-failure",
    screenshot:"only-on-failure",
    actionTimeout:20_000,
    navigationTimeout:90_000,
  },
  projects:[
    {name:"setup",testMatch:/auth\.setup\.ts/},
    {
      name:"desktop",
      testMatch:/.*\.spec\.ts/,
      dependencies:["setup"],
      use:{browserName:"chromium",viewport:{width:1440,height:900},storageState:authFile},
    },
    {
      name:"mobile-390",
      testMatch:/.*\.spec\.ts/,
      dependencies:["setup"],
      use:{browserName:"chromium",viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,storageState:authFile},
    },
  ],
});
