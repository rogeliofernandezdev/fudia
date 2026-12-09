import {expect,test} from "@playwright/test";
import {join} from "node:path";
import {stateDir} from "./support/seed";

test("personal unificado y asistencias operativas con tres pestañas y red sin ráfagas",async({page},info)=>{
  const requests:string[]=[];page.on("request",r=>{if(r.method()==="GET"&&/\/api\/admin\/attendance\?/.test(r.url()))requests.push(r.url())});
  // Alta unificada del colaborador sin acceso a FudIA desde Personal y roles.
  await page.goto("/settings/users");
  await expect(page.getByRole("heading",{name:"Personal y roles",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Nuevo integrante"}).first().click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("heading",{name:"Nuevo integrante"})).toBeVisible();
  const suffix=String(Math.floor(10000000+Math.random()*89999999));
  const name=`Colaborador ${info.project.name} ${suffix.slice(0,6)}`;
  await dialog.getByLabel("Nombre completo").fill(name);
  await dialog.getByLabel("Permitir acceso a FudIA").uncheck();
  await dialog.getByLabel("Número de documento",{exact:true}).fill(suffix);
  await dialog.getByLabel("Cargo laboral").fill("Cocina");
  await dialog.getByLabel("Importe o tarifa").fill("1500");
  await dialog.getByRole("button",{name:"Guardar",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Integrante guardado"})).toBeVisible();
  await page.getByRole("button",{name:"Aceptar",exact:true}).click();
  await expect(page.getByText(name,{exact:true}).filter({visible:true})).toBeVisible();

  // Asistencias presenta solo las tres pestañas operativas: Marcaciones, Horarios y Reportes.
  await page.goto("/staff");
  await expect(page.getByRole("heading",{name:"Asistencias",exact:true})).toBeVisible();
  await expect(page.getByRole("tablist",{name:"Asistencias"}).getByRole("tab")).toHaveCount(3);
  await expect(page.getByRole("tab",{name:"Marcaciones",exact:true})).toBeVisible();
  await expect(page.getByText("La ubicación se solicita únicamente al marcar.",{exact:false})).toBeVisible();
  await page.getByRole("tab",{name:"Horarios",exact:true}).click();
  await expect(page.getByRole("button",{name:"Horario semanal",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Horario semanal",exact:true}).click();
  await expect(page.getByRole("dialog").getByRole("heading",{name:"Horario semanal"})).toBeVisible();
  await page.getByRole("dialog").getByRole("button",{name:"Cancelar",exact:true}).click();
  await page.getByRole("tab",{name:"Reportes",exact:true}).click();
  await expect(page.getByRole("button",{name:"Excel",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:join(stateDir,`attendance-${info.project.name}.png`),fullPage:true});
  // Each period has one initial request; returning to the existing monthly cache
  // may revalidate once. No row, calendar-day or image requests are issued.
  expect(requests.length).toBeLessThanOrEqual(5);
  await page.goto("/cash?tab=outflows");
  await expect(page.getByRole("heading",{name:"Pago de jornal",exact:true})).toBeVisible();
  await expect(page.getByText("No hay jornales pendientes",{exact:true})).toBeVisible();
  await page.goto("about:blank");
});
