import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import vm from "node:vm";

const code=buildSync({stdin:{contents:`export * from './src/shared/live/connection-status';export * from './src/shared/live/live-state';`,resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const compiled={exports:{}};vm.runInNewContext(code,{module:compiled,exports:compiled.exports});
const api=compiled.exports;

test("conectividad distingue navegador, consulta API y canal sin afirmar disponibilidad por navigator.onLine",()=>{
 assert.equal(api.connectionStatus({online:false,connected:true}).label,"Sin conexión");
 assert.equal(api.connectionStatus({online:true,connected:false}).label,"Reconectando");
 assert.equal(api.connectionStatus({online:true,connected:true,apiError:true}).label,"Error de consulta");
 assert.equal(api.connectionStatus({online:true,connected:true}).label,"En vivo");
 assert.equal(api.connectionStatus({online:true,connected:false,accessError:"expired"}).label,"Sesión vencida");
 assert.equal(api.connectionStatus({online:true,connected:false,accessError:"forbidden"}).label,"Sin acceso");
});

test("el estado del canal notifica cambios y limpia consumidores sin peticiones",()=>{
 const values=[],stop=api.subscribeLiveConnection(()=>values.push(api.isLiveConnected()));
 api.setLiveConnected(true);api.setLiveConnected(true);api.setLiveConnected(false);stop();api.setLiveConnected(true);
 assert.deepEqual(values,[true,false]);assert.equal(api.liveRefetchInterval(),false);
 api.setLiveConnected(false);
});
