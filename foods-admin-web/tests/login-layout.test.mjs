import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";
import {resolveDesignScales} from "./helpers/design-tokens.mjs";

const source=readFileSync(new URL("../src/modules/auth/presentation/login.css",import.meta.url),"utf8");
const ast=postcss.parse(resolveDesignScales(source));
const values=selector=>Object.fromEntries(ast.nodes.find(node=>node.selector===selector).nodes.filter(node=>node.type==="decl").map(node=>[node.prop,node.value]));

test("acceso: comunica funciones reales del restaurante sin mensajes redundantes",()=>{
 const form=readFileSync(new URL("../src/modules/auth/presentation/login-form.tsx",import.meta.url),"utf8");
 assert.match(form,/<h1 id="login-title">Iniciar sesión<\/h1>/);
 assert.doesNotMatch(form,/Acceso reservado al personal autorizado|Conexión segura|Usuario validado|Bienvenido|admin-auth-trust|¿No tienes cuenta/);
 assert.doesNotMatch(source,/admin-auth-trust/);
 assert.match(form,/<p className="admin-auth-help"><Icon name="utensils" size=\{16\}\/><span>Mesas, pedidos y cocina en un solo lugar\.<\/span><\/p>/);
 assert.match(source,/\.admin-auth-help\{[^}]*border-top:var\(--stroke-1\) solid var\(--line\)/);
 assert.equal(source.includes("text-overflow"),false);
 assert.equal(source.includes("overflow:hidden"),true,"la tarjeta conserva sus bordes");
});

test("acceso: tarjeta móvil compacta, campos neutros y acción con geometría compartida",()=>{
 assert.equal(values(".admin-auth-shell")["max-width"],"360px");
 assert.equal(values(".admin-auth-brand img").width,"120px");
 assert.equal(values(".admin-auth-card").background,"var(--surface)");
 assert.equal(values(".admin-auth-field .admin-auth-input").background,"var(--surface)");
 assert.equal(values(".admin-auth-submit")["min-height"],"calc(var(--control-height) + 4px)");
 assert.equal(values(".admin-auth-submit").width,"100%");
 assert.equal(values(".admin-auth-submit")["max-width"],undefined);
 assert.equal(values(".admin-auth-actions").gap,"4px");
 assert.equal(values(".admin-auth-actions")["margin-top"],"0");
 assert.equal(values(".admin-auth-submit")["margin-top"],undefined);
 assert.equal(values(".admin-auth-submit")["border-radius"],"10px","Dinely (2026-12-04): radio de control de 10 px");
 assert.equal(values(".admin-auth-field button").height,"var(--control-height)");
 assert.equal(values(".admin-auth-field button").width,"var(--control-height)");
 assert.equal(values(".admin-auth-footer")["font-size"],"12px");
});

test("acceso: vista baja conserva desplazamiento natural y foco visible",()=>{
 const low=ast.nodes.find(node=>node.type==="atrule"&&node.params==="(max-height:540px)");
 const page=Object.fromEntries(low.nodes.find(node=>node.selector===".admin-auth-page").nodes.map(node=>[node.prop,node.value]));
 assert.equal(page["align-items"],"start");
 assert.equal(values(".admin-auth-page")["min-height"],"100dvh");
 assert.equal(values(".admin-auth-page").height,undefined);
 assert.equal(values(".admin-auth-page").overflow,undefined);
 assert.ok(values(".admin-auth-field button:focus-visible").outline.includes("var(--primary-600)"));
 assert.ok(values(".admin-auth-submit:focus-visible").outline.includes("var(--primary-600)"));
});

test("acceso: Ingresar conserva estados y no incorpora selectores ni enlaces sin destino",()=>{
 const form=readFileSync(new URL("../src/modules/auth/presentation/login-form.tsx",import.meta.url),"utf8");
 assert.match(form,/>Ingresar<Icon name="key" size=\{20\}\/>/);
 const iconSource=readFileSync(new URL("../src/design-system/icons.tsx",import.meta.url),"utf8");
 assert.match(iconSource,/lock:IconLock/);
 assert.doesNotMatch(iconSource,/\bsignIn:</);
 assert.doesNotMatch(form,/>Ingresar<Icon name="(?:lock|login|chevron|signIn|arrowRightCircle)"/);
 assert.match(form,/aria-busy=\{loading\}/);
 assert.match(form,/Verificando acceso…/);
 assert.match(form,/aria-pressed=\{showPassword\}/);
 assert.match(form,/autoComplete="username"/);
 assert.match(form,/autoComplete="current-password"/);
 assert.match(form,/<h1 id="login-title">Iniciar sesión<\/h1>/);
 assert.doesNotMatch(form,/Ingresa con la cuenta asignada a tu local/);
 assert.doesNotMatch(form,/Bienvenido|<Select|href="#"/);
 assert.match(form,/firstAccessibleRoute\(context\)/);
});

test("acceso: Recuperar contraseña abre un formulario sin enviar al navegar",()=>{
 const form=readFileSync(new URL("../src/modules/auth/presentation/login-form.tsx",import.meta.url),"utf8");
 const route=readFileSync(new URL("../src/app/recuperar-contrasena/page.tsx",import.meta.url),"utf8");
 assert.match(form,/href=\{pageRoutes.requestPasswordLink\} prefetch=\{false\}>Recuperar contraseña/);
 assert.match(route,/<PasswordLinkForm mode="request"/);
});

test("acceso: recuperar conserva texto plano al pasar el cursor y foco visible con teclado",()=>{
 assert.equal(ast.nodes.some(node=>node.selector===".admin-auth-recovery:hover"),false);
 assert.equal(values(".admin-auth-recovery").background,"transparent");
 assert.equal(values(".admin-auth-recovery")["box-shadow"],undefined);
 assert.equal(values(".admin-auth-recovery")["text-decoration"],"none");
 assert.ok(values(".admin-auth-recovery:focus-visible").outline.includes("var(--primary-600)"));
 assert.equal(ast.nodes.some(node=>node.selector===".admin-auth-field button:hover"),false);
 assert.equal(values(".admin-auth-field button").background,"transparent");
 assert.equal(values(".admin-auth-field button")["box-shadow"],undefined);
 assert.equal(values(".admin-auth-field button:focus-visible").background,undefined);
});

test("acceso: conserva una tarjeta y el orden original; destaca marca y campos sin panel lateral",()=>{
 assert.equal(values(".admin-auth-shell")["max-width"],"360px");
 assert.equal(values(".admin-auth-card")["grid-template-columns"],undefined);
 assert.equal(values(".admin-auth-brand").background,"var(--surface)");
 assert.equal(values(".admin-auth-heading h1")["font-size"],"22px");
 assert.equal(values(".admin-auth-heading h1")["font-weight"],"700");
 assert.equal(values(".admin-auth-heading")["text-align"],"center");
 assert.equal(values(".admin-auth-help").color,"var(--ink-600)");
 assert.equal(values(".admin-auth-help")["font-weight"],"500");
 const help=postcss.parse(source).nodes.find(node=>node.selector===".admin-auth-help");
 assert.equal(help.nodes.find(node=>node.prop==="font-weight").value,"var(--weight-medium)","El peso sigue usando el token compartido; values ya resuelve su valor");
 assert.equal(values(".admin-auth-footer")["min-height"],undefined);
 assert.equal(values(".admin-auth-form").gap,"16px");
 assert.equal(values(".admin-auth-form").padding,"20px 24px 24px");
 assert.equal(values(".admin-auth-field:focus-within .admin-auth-input:not([aria-invalid=\"true\"])")["box-shadow"],"var(--ring-focus)");
 assert.equal(values(".admin-auth-field>svg").background,undefined);
 assert.equal(values(".admin-auth-field>svg").width,"20px");
 assert.equal(source.includes("admin-auth-accent"),false,"Dinely: la tarjeta no lleva banda de color");
 assert.equal(values(".admin-auth-page").background,"var(--cloud-50)","acceso claro como el resto del panel");
 assert.equal(values(".admin-auth-card").border,"1px solid var(--line)");
 assert.equal(values(".admin-auth-submit").background,"var(--primary-gradient)");
 assert.equal(values(".admin-auth-footer").color,"var(--ink-400)","el pie se lee sobre fondo claro");
 assert.equal(source.includes("min-width:900px"),false);
 assert.equal(source.includes("admin-auth-brand-copy"),false);
 const form=readFileSync(new URL("../src/modules/auth/presentation/login-form.tsx",import.meta.url),"utf8");
 assert.match(form,/<div className="admin-auth-body">\s*<div className="admin-auth-brand">/);
 assert.match(form,/<form className="admin-auth-form"[\s\S]*?<header className="admin-auth-heading">/);
 assert.doesNotMatch(form,/Gestión de restaurantes|Áreas del sistema|Bienvenido/);
});

test("acceso: al ingresar pasa al loader FUDIA y no vuelve a habilitar el botón antes de navegar",()=>{
 const form=readFileSync(new URL("../src/modules/auth/presentation/login-form.tsx",import.meta.url),"utf8");
 assert.match(form,/if\(redirecting\)return <FullScreenLoader label="Ingresando a tu espacio"\/>/);
 assert.match(form,/await login\(values\);[\s\S]*await enterWorkspace\(\);/);
 assert.match(form,/router\.prefetch\(route\);\s*router\.replace\(route\);/);
 assert.doesNotMatch(form,/finally\s*\{\s*setLoading\(false\)/,"El botón solo se libera si el ingreso falla");
 assert.match(form,/catch \(reason\) \{\s*setRedirecting\(false\);\s*setLoading\(false\);/);
});
