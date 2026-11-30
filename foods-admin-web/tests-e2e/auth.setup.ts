import {expect,test as setup,type Locator} from "@playwright/test";
import {authFile,readSeed} from "./support/seed";

// Sesión reutilizable para los proyectos de escritorio y 390 px: la cookie HttpOnly
// se obtiene por el mismo BFF que usa la pantalla de login.
setup("sesión del administrador y rutas calientes",async({page})=>{
  const {admin}=readSeed();
  const response=await page.request.post("/api/session",{data:{email:admin.email,password:admin.password}});
  expect(response.status(),await response.text()).toBe(200);
  await page.context().storageState({path:authFile});

  // Calentamiento de dev: `next dev` compila cada ruta la primera vez que se abre
  // (≈20 s por pantalla y ≈8 s por ruta BFF en esta máquina). Las pantallas de la
  // suite se recorren aquí, con esperas holgadas que se pagan una sola vez, para
  // que los proyectos cronometrados naveguen rutas ya compiladas.
  setup.setTimeout(420_000);
  const warm=async(route:string,proof:Locator)=>{
    await page.goto(route);
    await expect(proof).toBeVisible({timeout:150_000});
  };
  await warm("/cash",page.getByRole("heading",{name:"Caja principal"}));
  await warm("/orders",page.getByRole("button",{name:"Nuevo pedido"}));
  await warm("/kitchen",page.getByText("Sin pedidos por preparar."));
  await warm("/pos",page.getByText("Turno requerido"));

  // La carta del pedido manual compila sus propias rutas BFF al abrirse.
  await page.goto("/orders");
  await page.getByRole("button",{name:"Nuevo pedido"}).click();
  await page.getByRole("dialog").getByRole("button",{name:"Continuar"}).click();
  await expect(page.getByLabel("Buscar en la carta")).toBeVisible({timeout:150_000});
  await page.getByRole("button",{name:"Cerrar comanda"}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Con la sesión activa, /login redirige al panel: calienta esa ruta y la propia
  // pantalla de inicio de sesión que usan las pruebas de acceso.
  await page.goto("/login");
  await page.waitForURL(/\/dashboard/,{timeout:150_000});
  await expect(page.getByRole("heading",{name:/^Hola,/})).toBeVisible({timeout:150_000});
});
