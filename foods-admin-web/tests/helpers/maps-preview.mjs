// Componentes reales, sin backend ni escrituras. Usa las credenciales web locales.
import { build } from "esbuild";
import nextEnv from "@next/env";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, extname } from "node:path";

const root = process.cwd(), out = resolve(root, "../.cache/maps-preview");
nextEnv.loadEnvConfig(root, true, { info() {}, error() {} });
await mkdir(out, { recursive: true });
const define = { "process.env.NODE_ENV": '"development"' };
for (const name of ["NEXT_PUBLIC_MAP_PROVIDER", "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID", "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN"]) define[`process.env.${name}`] = JSON.stringify(process.env[name] ?? "");
await build({
  stdin: { loader: "tsx", resolveDir: root, contents: `
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{LocationMap}from'./src/design-system/location-map';import{RouteMap}from'./src/design-system/route-map';
    function Preview(){
      const[address,setAddress]=useState('');const[point,setPoint]=useState(null);const[show,setShow]=useState(true);
      const[saved,setSaved]=useState(null);const[resolving,setResolving]=useState(false);
      const[courier,setCourier]=useState({lat:-12.1188,lng:-77.0351});const[destination,setDestination]=useState({lat:-12.1159,lng:-77.0402});
      return <main style={{maxWidth:780,margin:'auto',padding:16,display:'grid',gap:16}}>
        <h1>Prueba de mapas</h1><p>Vista aislada. No guarda datos ni modifica pedidos.</p>
        <button type="button" onClick={()=>{if(!show&&saved){setAddress(saved.address);setPoint(saved.point)}setShow(value=>!value)}}>Mostrar u ocultar mapas</button>
        {show&&<><LocationMap onResolvingChange={setResolving} latitude={point?.lat??null} longitude={point?.lng??null} address={address} onAddressChange={setAddress} onChange={setPoint}/>
        <output aria-label="Punto confirmado">{point?JSON.stringify(point):'Sin confirmar'}</output>
        <button type="button" disabled={resolving} onClick={()=>{setSaved({address,point});setShow(false)}}>Guardar ubicación de prueba</button>
        <button type="button" onClick={()=>setPoint({lat:-12.12153,lng:-77.02962})}>Cargar ubicación guardada</button>
        <RouteMap origin={{lat:-12.12153,lng:-77.02962}} destination={destination} courier={courier} label="Seguimiento de prueba"/>
        <button type="button" onClick={()=>setCourier(value=>({...value,lat:value.lat+.0001}))}>Mover repartidor</button>
        <button type="button" onClick={()=>setDestination(value=>({...value,lat:value.lat+.001}))}>Cambiar destino</button></>}
      </main>;
    }createRoot(document.getElementById('root')).render(<React.StrictMode><Preview/></React.StrictMode>);
  ` },
  bundle: true, splitting: true, format: "esm", outdir: out, entryNames: "preview", jsx: "automatic", define,
  plugins: [{ name: "isolated-next-dynamic", setup(b) {
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "preview" }));
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: "dynamic", namespace: "preview" }));
    b.onLoad({ filter: /.*/, namespace: "preview" }, args => ({ loader: "tsx", resolveDir: root, contents: args.path === "link" ? `
      import React from 'react';export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}
    ` : `
      import React,{lazy,Suspense}from'react';export default function dynamic(load,options){const Component=lazy(()=>load().then(value=>({default:value.default??value})));const Loading=options.loading;return props=><Suspense fallback={<Loading/>}><Component {...props}/></Suspense>;}
    ` }));
  } }], logLevel: "warning",
});
const css = (await Promise.all(["src/styles/variables.css", "src/styles/globals.css", "src/design-system/styles/location-map.css", "src/design-system/styles/route-map.css"].map(path => readFile(resolve(root, path), "utf8")))).join("\n").replace(/^@import[^;]+;/gm, "");
createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba de mapas</title><style>${css}</style></head><body><div id="root"></div><script type="module" src="/preview.js"></script></body></html>`);
    return;
  }
  if (!/^\/[a-zA-Z0-9_-]+\.(js|css)$/.test(pathname)) { res.writeHead(404).end(); return; }
  try {
    res.setHeader("content-type", extname(pathname) === ".js" ? "text/javascript" : "text/css");
    res.end(await readFile(resolve(out, pathname.slice(1))));
  } catch { res.writeHead(404).end(); }
}).listen(Number(process.env.MAPS_PREVIEW_PORT || 5175), "localhost", () => console.log("Prueba aislada de mapas en http://localhost:" + (process.env.MAPS_PREVIEW_PORT || 5175)));
