import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {configuration,liveConfiguration} from "../gcp/deploy.mjs";
const base=JSON.parse(readFileSync(new URL("../gcp/gcp-dev.variables.example.json",import.meta.url),"utf8"));
const env={...base,GCP_DATABASE_READY:"true",GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1",GITHUB_RUN_ATTEMPT:"1"};
test("frontend siempre usa Firestore, incluso sin la variable histórica",()=>{
 assert.equal(configuration("frontend",env).liveTransport,"firestore");
 assert.throws(()=>configuration("frontend",{...env,GCP_LIVE_TRANSPORT:"sse"}),/Firestore/);
});
test("backend desactivado no selecciona SSE y una configuración SSE se rechaza",()=>{
 assert.equal(liveConfiguration({},"synthetic","service@example.test"),null);
 assert.equal(liveConfiguration({GCP_LIVE_TRANSPORT:"disabled"},"synthetic","service@example.test"),null);
 assert.throws(()=>liveConfiguration({GCP_LIVE_TRANSPORT:"sse"},"synthetic","service@example.test"),/inválido/);
});
