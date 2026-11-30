import {expect,test,type Page} from "@playwright/test";
import {readSeed} from "./support/seed";

// El campo de contraseña comparte <label> con el botón «Mostrar contraseña», así que
// su nombre accesible es «Contraseña Mostrar contraseña»: se localiza por rol, nunca
// con getByLabel("Contraseña"), que también abarca el botón.
const passwordInput=(page:Page)=>page.getByRole("textbox",{name:"Contraseña"});

test.use({storageState:{cookies:[],origins:[]}});

test("inicia sesión con correo y contraseña",async({page})=>{
  const {admin}=readSeed();
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill(admin.email);
  await passwordInput(page).fill(admin.password);
  await page.getByRole("button",{name:"Ingresar"}).click();
  await expect(page).not.toHaveURL(/\/login/);
  const cookies=await page.context().cookies();
  expect(cookies.some(cookie=>cookie.name==="foods_session"&&cookie.httpOnly)).toBe(true);
});

// Cuenta inexistente: no suma intentos fallidos al administrador que usan las demás pruebas.
test("rechaza credenciales inválidas sin crear sesión",async({page})=>{
  await page.goto("/login");
  await page.getByLabel("Correo electrónico").fill("sin.cuenta@foods.test");
  await passwordInput(page).fill("contraseña-incorrecta");
  await page.getByRole("button",{name:"Ingresar"}).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
