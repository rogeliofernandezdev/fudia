import {expect,test} from "@playwright/test";
import {join} from "node:path";
import {stateDir} from "./support/seed";

test("asistencias mantiene cuatro vistas, alta real y red sin ráfagas",async({page},info)=>{
 const requests:string[]=[];page.on("request",r=>{if(r.method()==="GET"&&/\/api\/admin\/attendance\?/.test(r.url()))requests.push(r.url())});
 await page.goto("/staff");await expect(page.getByRole("heading",{name:"Asistencias",exact:true})).toBeVisible();
 await expect(page.getByRole("tablist",{name:"Asistencias"}).getByRole("tab")).toHaveCount(4);
 await expect(page.getByRole("tab",{name:"Colaboradores"})).toBeVisible();
 await page.getByRole("button",{name:"Nuevo colaborador"}).first().click();
 const dialog=page.getByRole("dialog");await expect(dialog.getByRole("heading",{name:"Nuevo colaborador"})).toBeVisible();
 const suffix=crypto.randomUUID().slice(0,6);const name=`Colaborador ${info.project.name} ${suffix}`;await dialog.getByLabel("Identificación",{exact:true}).fill("E2E-"+info.project.name+suffix);await dialog.getByLabel("Nombres y apellidos").fill(name);await dialog.getByLabel("Cargo laboral").fill("Cocina");await dialog.getByLabel("Importe o tarifa").fill("1500");
 await dialog.getByRole("button",{name:"Guardar",exact:true}).click();await expect(page.getByRole("heading",{name:"Asistencias actualizadas"})).toBeVisible();await page.getByRole("button",{name:"Aceptar",exact:true}).click();
 await expect(page.getByText(name,{exact:true}).filter({visible:true})).toBeVisible();
 await page.getByRole("tab",{name:"Horarios",exact:true}).click();await expect(page.getByRole("button",{name:"Horario semanal",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Horario semanal",exact:true}).click();await expect(page.getByRole("dialog").getByRole("heading",{name:"Horario semanal"})).toBeVisible();await page.getByRole("dialog").getByRole("button",{name:"Cancelar",exact:true}).click();
 await page.getByRole("tab",{name:"Marcaciones",exact:true}).click();await expect(page.getByText("La ubicación se solicita únicamente al marcar.",{exact:false})).toBeVisible();
 await page.getByRole("tab",{name:"Reportes",exact:true}).click();await expect(page.getByRole("button",{name:"Excel",exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:join(stateDir,`attendance-${info.project.name}.png`),fullPage:true});
 // Each period has one initial request; returning to the existing monthly cache
 // may revalidate once. No row, calendar-day or image requests are issued.
 expect(requests.length).toBeLessThanOrEqual(5);
 await page.goto("/cash?tab=outflows");await expect(page.getByRole("heading",{name:"Pago de jornal",exact:true})).toBeVisible();await expect(page.getByText("No hay jornales pendientes",{exact:true})).toBeVisible();
 await page.goto("about:blank");
});
