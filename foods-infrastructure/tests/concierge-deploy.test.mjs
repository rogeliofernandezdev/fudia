import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {CA_ENV, CA_PATH, conciergeConfiguration, deployConcierge, httpArgs, runtimeArgs} from "../gcp/concierge-deploy.mjs";
import {deployVM, vmConfiguration} from "../gcp/chat-vm/deploy.mjs";

const base = JSON.parse(readFileSync(new URL("../gcp/gcp-dev.variables.example.json", import.meta.url)));
const concierge = JSON.parse(readFileSync(new URL("../gcp/concierge-dev.variables.example.json", import.meta.url)));
const env = {...base, ...concierge,
  GCP_BACKEND_SECRETS: `${base.GCP_BACKEND_SECRETS},FUDIA_CONCIERGE_API_KEY=concierge-api-key-fudia-dev:1,MAILING_CLOUDFLARE_API_TOKEN=mail-token:1,MAILING_LINK_MASTER_KEY=mail-link-key:1`,
  WHATSAPP_PHONE_ID: "123456", WHATSAPP_GRAPH_VERSION: "v26.0",
  GITHUB_SHA: "a".repeat(40), GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1",
  GCP_CONCIERGE_DEPLOY_APPROVED: "true", GCP_IMAGE_BUILT: "true"};
const digest = `${conciergeConfiguration(env).image.split(":")[0]}@sha256:${"b".repeat(64)}`;
const apiURL = "https://api-example.run.app";
const webURL = "https://web-example.run.app";

function harness(options = {}) {
  const calls = [];
  const backend = {status: {url: apiURL, traffic: [{percent: 100, revisionName: "api-release"}]}};
  const active = {spec: {serviceAccountName: base.GCP_BACKEND_SERVICE_ACCOUNT, containers: [{env: [
    {name: "FUDIA_CONCIERGE_API_KEY", valueFrom: {secretKeyRef: {name: "concierge-api-key-fudia-dev", key: "1"}}},
  ]}]}};
  if (options.wrongKey) active.spec.containers[0].env[0].valueFrom.secretKeyRef.key = "2";
  const candidate = {status: {url: "https://concierge-example.run.app", latestReadyRevisionName: "concierge-candidate",
    traffic: [{tag: "candidate", revisionName: "concierge-candidate", url: "https://candidate-example.run.app"}]}};
  let httpReads = 0;
  const run = (binary, args) => {
    calls.push([binary, ...args]);
    const command = args.slice(0, 3).join(" ");
    if (command === "run services describe") {
      if (args[3] === base.GCP_BACKEND_SERVICE) return JSON.stringify(backend);
      if (args[3] === base.GCP_FRONTEND_SERVICE) return options.noFrontend ? null : JSON.stringify({status: {url: webURL}});
      return ++httpReads === 1 && options.newService ? null : JSON.stringify(candidate);
    }
    if (command === "run revisions describe") return JSON.stringify(active);
    if (command === "run worker-pools describe") return options.newService ? null : "{}";
    if (args[0] === "image" && args[1] === "inspect") return options.badDigest ? "wrong@sha256:no" : digest;
    if (command === "run jobs execute" && options.preflightFails) throw new Error("preflight failed");
    if (command === "run worker-pools deploy" && options.workerFails) throw new Error("worker failed");
    return "";
  };
  return {calls, run};
}

test("Concierge uses existing environment identity, numeric secret refs and safe defaults", () => {
  const config = conciergeConfiguration(env);
  assert.equal(config.sessionTTL, "3600");
  assert.equal(config.instances, "1");
  assert.equal(config.location, "global");
  assert.equal(config.secrets.get("REDIS_URL"), "redis-url-fudia-dev:1");
  assert.equal(config.secrets.has("MAILING_CLOUDFLARE_API_TOKEN"), false);
  for (const key of ["GCP_CONCIERGE_NETWORK", "GCP_CONCIERGE_SUBNET", "WHATSAPP_PHONE_ID", "WHATSAPP_GRAPH_VERSION", "GCP_CONCIERGE_REDIS_CA_SECRET"]) {
    assert.throws(() => conciergeConfiguration({...env, [key]: ""}));
  }
  for (const overrides of [
    {WHATSAPP_GRAPH_VERSION: "https://graph.facebook.com/v26.0"},
    {GCP_CONCIERGE_SECRETS: concierge.GCP_CONCIERGE_SECRETS.replace("redis-url-fudia-dev:1", "redis-url-fudia-dev:latest")},
    {GCP_CONCIERGE_REDIS_CA_SECRET: "CA:latest"},
    {GCP_CONCIERGE_HTTP_SERVICE_ACCOUNT: env.GCP_CONCIERGE_WORKER_SERVICE_ACCOUNT},
    {GCP_CONCIERGE_HTTP_SERVICE: base.GCP_BACKEND_SERVICE},
    {GCP_CONCIERGE_HTTP_SERVICE: base.GCP_FRONTEND_SERVICE},
    {GCP_CONCIERGE_NETWORK: "network;echo hello"},
    {GCP_BACKEND_SECRETS: base.GCP_BACKEND_SECRETS},
    {GCP_CONCIERGE_WORKER_INSTANCES: "0"},
  ]) assert.throws(() => conciergeConfiguration({...env, ...overrides}));
});

test("HTTP and worker share verified TLS, private-only egress and provider config, never plaintext secrets", () => {
  const c = conciergeConfiguration(env);
  const args = runtimeArgs(c, apiURL);
  const vars = args[args.indexOf("--set-env-vars") + 1];
  assert.match(vars, /WORKER_ENABLED=false/);
  assert.match(vars, /LLM_PROVIDER=vertex/);
  assert.match(vars, /SESSION_TTL_SECONDS=3600/);
  assert.match(vars, /GOOGLE_CLOUD_PROJECT=project-/);
  assert.ok(vars.includes(`REDIS_CA_CERTFILE=${CA_PATH}`));
  assert.ok(!vars.includes("REDIS_URL="));
  assert.ok(args[args.indexOf("--set-secrets") + 1].includes(`${CA_PATH}=redis-ca-fudia-dev:1`));
  assert.ok(args.includes("private-ranges-only"));
  assert.ok(runtimeArgs(c, apiURL, true).join(" ").includes("WORKER_ENABLED=true"));
  // Sin plantillas de Delivery Fudia no se fijan nombres, solo el idioma.
  assert.ok(!vars.includes("WHATSAPP_DELIVERY_OFFER_TEMPLATE") && vars.includes("WHATSAPP_TEMPLATE_LANGUAGE=es"));
  const withTemplates = conciergeConfiguration({...env, WHATSAPP_DELIVERY_OFFER_TEMPLATE: "fudia_delivery_oferta", WHATSAPP_TEMPLATE_LANGUAGE: "es_PE"});
  const templateVars = runtimeArgs(withTemplates, apiURL, true);
  assert.match(templateVars[templateVars.indexOf("--set-env-vars") + 1], /WHATSAPP_DELIVERY_OFFER_TEMPLATE=fudia_delivery_oferta,WHATSAPP_TEMPLATE_LANGUAGE=es_PE/);
  assert.throws(() => conciergeConfiguration({...env, WHATSAPP_DELIVERY_READY_TEMPLATE: "Plantilla, con coma"}));
  assert.throws(() => runtimeArgs(c, "http://localhost:8080"));
  assert.ok(httpArgs(c, digest, apiURL, true).includes("--no-traffic"));
  assert.ok(!httpArgs(c, digest, apiURL, false).includes("--no-traffic"));
});

test("actual backend secret is checked, preflight precedes consumers, smoke precedes promotions", async () => {
  const h = harness();
  await deployConcierge(conciergeConfiguration(env), env, h.run, async url => h.calls.push(["smoke", url]));
  const index = prefix => h.calls.findIndex(call => call.slice(0, prefix.length).join(" ") === prefix.join(" "));
  assert.ok(index(["gcloud", "run", "revisions", "describe"]) < index(["docker", "push"]));
  assert.ok(index(["gcloud", "run", "jobs", "execute"]) < index(["gcloud", "run", "deploy"]));
  assert.ok(index(["smoke"]) < index(["gcloud", "run", "worker-pools", "deploy"]));
  assert.ok(index(["gcloud", "run", "worker-pools", "update-instance-split"]) < index(["gcloud", "run", "services", "update-traffic"]));
  const job = h.calls.find(call => call.slice(0, 4).join(" ") === "gcloud run jobs deploy");
  assert.ok(job.includes("--args=-m,src.preflight"));
  assert.ok(!job.includes("--clear-vpc-connector"));
  const pool = h.calls.find(call => call.slice(0, 4).join(" ") === "gcloud run worker-pools deploy");
  assert.ok(pool.includes("--no-promote"));
  assert.ok(pool.includes("--args=-m,src.worker"));
  assert.equal(pool[pool.indexOf("--update-labels") + 1], `fudia-commit=${env.GITHUB_SHA},fudia-component=concierge`);
  assert.ok(!pool.includes("--port"));
  for (const target of [job, pool]) {
    const secrets = target[target.indexOf("--set-secrets") + 1];
    const vars = target[target.indexOf("--set-env-vars") + 1];
    assert.ok(secrets.includes(`${CA_ENV}=redis-ca-fudia-dev:1`));
    assert.ok(secrets.split(",").every(ref => !ref.startsWith("/")), "No secret volumes in worker/preflight");
    assert.ok(vars.split(",").includes("REDIS_CA_CERTFILE="));
    assert.ok(!vars.includes(`${CA_ENV}=`), "PEM comes from Secret Manager, never plaintext CLI flags");
    assert.ok(!target.includes("--add-volume"));
  }
  assert.ok(!h.calls.some(call => call.includes("add-iam-policy-binding")));
});

test("no confirmation, wrong backend key, invalid digest, failed preflight or smoke never start a worker", async () => {
  for (const options of [{unapproved: true}, {wrongKey: true}, {badDigest: true}, {preflightFails: true}, {smokeFails: true}]) {
    const h = harness(options);
    await assert.rejects(deployConcierge(conciergeConfiguration(env), {...env, GCP_CONCIERGE_DEPLOY_APPROVED: options.unapproved ? "false" : "true"}, h.run,
      async () => { if (options.smokeFails) throw new Error("smoke failed"); }));
    assert.ok(!h.calls.some(call => call.slice(0, 4).join(" ") === "gcloud run worker-pools deploy"));
    assert.ok(!h.calls.some(call => call.includes("update-traffic")));
    if (options.unapproved) assert.equal(h.calls.length, 0);
  }
});

test("worker failure leaves existing HTTP traffic untouched; initial installation has no no-promote", async () => {
  const failed = harness({workerFails: true});
  await assert.rejects(deployConcierge(conciergeConfiguration(env), env, failed.run, async () => {}));
  assert.ok(!failed.calls.some(call => call.includes("update-traffic")));
  const first = harness({newService: true});
  await deployConcierge(conciergeConfiguration(env), env, first.run, async () => {});
  assert.ok(!first.calls.find(call => call.slice(0, 4).join(" ") === "gcloud run worker-pools deploy").includes("--no-promote"));
});

test("web chat origin comes from the deployed frontend unless WEB_CHAT_URL is set", async () => {
  const targets = calls => ["gcloud run jobs deploy", "gcloud run deploy", "gcloud run worker-pools deploy"]
    .map(prefix => calls.find(call => call.join(" ").startsWith(prefix)))
    .map(call => call[call.indexOf("--set-env-vars") + 1].split(","));
  const derived = harness();
  await deployConcierge(conciergeConfiguration(env), env, derived.run, async () => {});
  for (const vars of targets(derived.calls)) assert.ok(vars.includes(`WEB_CHAT_URL=${webURL}`));

  const explicit = harness();
  const custom = {...env, WEB_CHAT_URL: "https://pedidos.example.test"};
  await deployConcierge(conciergeConfiguration(custom), custom, explicit.run, async () => {});
  for (const vars of targets(explicit.calls)) assert.ok(vars.includes("WEB_CHAT_URL=https://pedidos.example.test"));
  assert.ok(!explicit.calls.some(call => call.includes(base.GCP_FRONTEND_SERVICE)));

  // Frontend not deployed yet: Concierge still deploys, without a web chat origin.
  const missing = harness({noFrontend: true});
  await deployConcierge(conciergeConfiguration(env), env, missing.run, async () => {});
  for (const vars of targets(missing.calls)) assert.ok(!vars.some(entry => entry.startsWith("WEB_CHAT_URL=")));
  assert.throws(() => conciergeConfiguration({...env, GCP_FRONTEND_SERVICE: "web;echo"}));
});

test("release is reusable and manual, backend is optional, uses WIF without credential files", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/fudia-concierge-gcp.yml", import.meta.url), "utf8");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /workflow_call:/);
  assert.doesNotMatch(workflow, /^  push:|^  schedule:/m);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/foods-backend-gcp.yml/);
  assert.match(workflow, /needs: \[verify, backend\]/);
  assert.match(workflow, /inputs.activate_concierge && inputs.database_ready/);
  assert.match(workflow, /inputs.deploy_backend && inputs.activate_concierge/);
  assert.match(workflow, /create_credentials_file: false/);
  assert.match(workflow, /CLOUDSDK_CORE_ACCOUNT: \$\{\{ vars\.GCP_DEPLOY_SERVICE_ACCOUNT \}\}/);
  assert.ok(workflow.indexOf("concierge-deploy.mjs build") < workflow.indexOf("uses: google-github-actions/auth"));
  assert.doesNotMatch(workflow, /secrets\.WHATSAPP|secrets\.REDIS|NEXT_PUBLIC_.*CONCIERGE/);
});

test("Concierge release does not force backend/migrations and blocks deployment on failed gates", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/fudia-concierge-gcp.yml", import.meta.url), "utf8");
  const expression = /\n  deploy:\n[\s\S]*?\n    if: >-\n\s*\$\{\{([\s\S]*?)\}\}/.exec(workflow)?.[1];
  assert.ok(expression);
  const condition = new Function("needs", "inputs", "cancelled", `return (${expression});`);
  const needs = {verify: {result: "success"}, backend: {result: "skipped"}};
  const input = {activate_concierge: true, deploy_backend: false, database_ready: false};
  assert.equal(condition(needs, input, () => false), true);
  for (const result of ["failure", "cancelled"]) {
    assert.equal(condition({...needs, verify: {result}}, input, () => false), false);
    assert.equal(condition({...needs, backend: {result}}, input, () => false), false);
  }
  assert.equal(condition(needs, {...input, activate_concierge: false}, () => false), false);
  assert.equal(condition(needs, {...input, deploy_backend: true}, () => false), false);
  assert.equal(condition(needs, input, () => true), false);
  assert.equal(condition({...needs, backend: {result: "success"}}, {...input, deploy_backend: true, database_ready: true}, () => false), true);
});


test("WhatsApp gateway requires both private references and HTTPS without changing Meta defaults",()=>{
 const refs=env.GCP_CONCIERGE_SECRETS+",WHATSAPP_GATEWAY_KEY=gateway-api:1,WHATSAPP_GATEWAY_INGRESS_KEY=gateway-ingress:2,WHATSAPP_META_ACCOUNTS=meta-assets:3";
 const config=conciergeConfiguration({...env,GCP_CONCIERGE_SECRETS:refs,WHATSAPP_GATEWAY_URL:"https://gateway.example.test",WHATSAPP_COUNTRY_CODE:"PE"});
 const runtime=runtimeArgs(config,apiURL).join(" ");
 assert.ok(runtime.includes("WHATSAPP_GATEWAY_URL=https://gateway.example.test"));
 assert.ok(runtime.includes("WHATSAPP_GATEWAY_KEY=gateway-api:1"));
 assert.ok(runtime.includes("WHATSAPP_META_ACCOUNTS=meta-assets:3"));
 assert.ok(runtime.includes("WHATSAPP_PHONE_ID=123456"));
 assert.throws(()=>conciergeConfiguration({...env,WHATSAPP_GATEWAY_URL:"https://gateway.example.test"}));
 assert.throws(()=>conciergeConfiguration({...env,GCP_CONCIERGE_SECRETS:refs}));
 assert.throws(()=>conciergeConfiguration({...env,GCP_CONCIERGE_SECRETS:refs,WHATSAPP_GATEWAY_URL:"http://gateway.example.test"}));
});

test("chatbot VM deploy passes OS Login deploy account and ephemeral key expiration", async () => {
 const vmConfig = JSON.parse(readFileSync(new URL("../gcp/chat-vm/config.json", import.meta.url)));
 const account = `fudia-github-deploy@${vmConfig.project}.iam.gserviceaccount.com`;
 const vmEnv = {
  ...env,
  GCP_PROJECT_ID: vmConfig.project,
  GCP_DEPLOY_SERVICE_ACCOUNT: account,
 };
 const calls = [];
 const vmDigest = `${vmConfig.region}-docker.pkg.dev/${vmConfig.project}/${vmEnv.GCP_ARTIFACT_REPOSITORY}/fudia-concierge@sha256:${"c".repeat(64)}`;
 await deployVM("deploy", vmEnv, (binary, args) => {
  calls.push([binary, ...args]);
  if (binary === "docker" && args[0] === "image" && args[1] === "inspect") return vmDigest;
  return "";
 });
 const ssh = calls.find(call => call[0] === "gcloud" && call[1] === "compute" && call[2] === "ssh");
 assert.ok(ssh, "expected gcloud compute ssh call");
 assert.equal(ssh[ssh.indexOf("--account") + 1], account);
 assert.ok(ssh.includes("--tunnel-through-iap"));
 assert.ok(ssh.includes("--ssh-key-expire-after=10m"));
 assert.throws(() => vmConfiguration({...vmEnv, GCP_DEPLOY_SERVICE_ACCOUNT: "bad-account@other.iam.gserviceaccount.com"}));
});
