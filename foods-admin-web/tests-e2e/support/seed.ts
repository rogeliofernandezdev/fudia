import {readFileSync} from "node:fs";
import {join} from "node:path";

export type Seed={
  admin:{email:string;password:string;name:string};
  organizationId:string;
  locationId:string;
  products:{id:string;name:string;price:string}[];
  cashRegister:{id:string;name:string};
  apiUrl:string;
  webUrl:string;
};

/**
 * Estado efímero de la suite: seed, sesión y artefactos de Playwright. Vive fuera del
 * árbol que vigila `next dev` (el orquestador lo crea en el temporal del sistema y lo
 * pasa como E2E_STATE_DIR): si quedara dentro del proyecto, la grabación de traces
 * escribiría archivos durante las pruebas y el compilador de dev entraría en un ciclo
 * de reconstrucción que nunca asienta la pantalla. El respaldo local solo aplica al
 * ejecutar Playwright a mano, sin el orquestador.
 */
export const stateDir=process.env.E2E_STATE_DIR??join(__dirname,"..",".state");
export const authFile=join(stateDir,"admin.json");

/** Datos sembrados por scripts/e2e-local.mjs (credenciales de prueba de la base efímera). */
export function readSeed():Seed{
  const file=process.env.E2E_SEED_FILE??join(stateDir,"seed.json");
  return JSON.parse(readFileSync(file,"utf8")) as Seed;
}
