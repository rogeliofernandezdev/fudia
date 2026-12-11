import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {eventRuntime,eventRuntimePlan} from "../gcp/event-runtime.mjs";
import {configuration,buildImage,serviceArgs} from "../gcp/deploy.mjs";
import {conciergeConfiguration,runtimeArgs,deployConcierge} from "../gcp/concierge-deploy.mjs";
const load=name=>JSON.parse(readFileSync(new URL(`../gcp/${name}.variables.example.json`,import.meta.url)));
const env={...load("gcp-dev"),...load("concierge-dev"),...load("event-runtime-dev"),GCP_FIREBASE_WEB_API_KEY:"AIza"+"a".repeat(35),GCP_DATABASE_READY:"true",GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1",GITHUB_RUN_ATTEMPT:"1",WHATSAPP_PHONE_ID:"123456",WHATSAPP_GRAPH_VERSION:"v26.0"};
env.GCP_BACKEND_SECRETS+=",FUDIA_CONCIERGE_API_KEY=concierge-api-key-fudia-dev:1";

test("el plan pausa la cola y los tres jobs, usa reintentos durables e identidades separadas",()=>{
 const c=eventRuntime(env),plan=eventRuntimePlan(c);
 assert.ok(plan.some(args=>args.includes("--max-attempts=-1")&&args.includes("--max-retry-duration")));
 assert.equal(plan.filter(args=>args.slice(0,3).join(" ")==="scheduler jobs pause").length,3);
 assert.equal(plan.filter(args=>args.slice(0,3).join(" ")==="tasks queues pause").length,2);
 assert.ok(plan.some(args=>args.includes("--delete-protection")&&args.includes("--edition=standard")));
 assert.ok(!JSON.stringify(plan).includes("roles/owner"));assert.ok(!JSON.stringify(plan).includes("roles/editor"));
 assert.throws(()=>eventRuntime({...env,GCP_CONCIERGE_TASKS_IDENTITY:env.GCP_BACKEND_SERVICE_ACCOUNT}));
});
test("Firestore exige Cloud Tasks y clave pública restringida, se compila en frontend y elimina plazos SSE en GCP",()=>{
 const backend=configuration("backend",env),frontend=configuration("frontend",env),concierge=conciergeConfiguration(env);
 for(const args of [serviceArgs(backend,"digest",true),runtimeArgs(concierge,"https://api.example.test")])assert.match(args[args.indexOf("--set-env-vars")+1],/LIVE_TRANSPORT=firestore/);
 assert.equal(serviceArgs(backend,"digest",true)[serviceArgs(backend,"digest",true).indexOf("--timeout")+1],"300s");
 const calls=[];buildImage(frontend,(_binary,args)=>calls.push(args));assert.ok(calls[0].includes("NEXT_PUBLIC_LIVE_TRANSPORT=firestore"));
 assert.throws(()=>configuration("backend",{...env,GCP_CONCIERGE_QUEUE_TRANSPORT:"redis"}));
 assert.throws(()=>configuration("backend",{...env,GCP_FIREBASE_WEB_API_KEY:""}));
 assert.throws(()=>conciergeConfiguration({...env,GCP_CONCIERGE_TASKS_SERVICE:env.GCP_BACKEND_SERVICE}));
});
test("el corte detiene el worker antes de reanudar Tasks y no promueve un procesador que falló smoke",async()=>{
 const config=conciergeConfiguration(env),calls=[];let failure=false;
 const candidate=name=>({status:{url:`https://${name}.example.test`,latestReadyRevisionName:name+"-revision",traffic:[{tag:"candidate",revisionName:name+"-revision",url:`https://candidate-${name}.example.test`}]}});
 const run=(binary,args)=>{
   calls.push([binary,...args]);const prefix=args.slice(0,3).join(" ");
   if(prefix==="run services describe"){
     if(args[3]===config.backend)return JSON.stringify({status:{url:"https://api.example.test",traffic:[{percent:100,revisionName:"api-revision"}]}});
     if(args[3]===config.frontend)return JSON.stringify(candidate("frontend"));
     return JSON.stringify(candidate(args[3]));
   }
   if(prefix==="run revisions describe")return JSON.stringify({spec:{serviceAccountName:config.backendIdentity,containers:[{env:[{name:"FUDIA_CONCIERGE_API_KEY",valueFrom:{secretKeyRef:{name:"concierge-api-key-fudia-dev",key:"1"}}}]}]}});
   if(prefix==="run worker-pools describe")return "{}";
   if(binary==="docker"&&args[0]==="image")return config.image.split(":")[0]+"@sha256:"+"b".repeat(64);
   return "";
 };
 const deployEnv={...env,GCP_CONCIERGE_DEPLOY_APPROVED:"true",GCP_IMAGE_BUILT:"true"};
 await deployConcierge(config,deployEnv,run,async()=>{if(failure)throw new Error("smoke failed")});
 const stop=calls.findIndex(args=>args.slice(0,4).join(" ")==="gcloud run worker-pools update");
 const resume=calls.findIndex(args=>args.slice(0,4).join(" ")==="gcloud tasks queues resume");
 assert.ok(stop>0&&resume>stop);
 const processor=calls.find(args=>args.slice(0,3).join(" ")==="gcloud run deploy"&&args[3]===config.tasks.service);assert.ok(processor.includes("--no-traffic"));assert.ok(processor.includes("--cpu-throttling"));
 calls.length=0;failure=true;await assert.rejects(deployConcierge(config,deployEnv,run,async()=>{throw new Error("smoke failed")}));
 assert.ok(!calls.some(args=>args.slice(0,4).join(" ")==="gcloud tasks queues resume"));
});
