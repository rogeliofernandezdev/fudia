import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {configuration, scale, validateProfile} from "../gcp/capacity.mjs";
import {CAPACITY_LABEL, preserveCapacity} from "../gcp/capacity-state.mjs";
import {changedComponents} from "../gcp/changed-components.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const profile = JSON.parse(read("../gcp/capacity-profiles/restaurants-400.json"));
const env = {
  GCP_PROJECT_ID: "fudia-test", GCP_REGION: "us-central1",
  GCP_BACKEND_SERVICE: "fudia-api", GCP_FRONTEND_SERVICE: "fudia-web",
  GCP_LIVE_PROJECTION_SERVICE: "fudia-projection", GCP_BACKEND_LIVE_TASKS_TARGET: "https://fudia-projection.run.app",
  GCP_LIVE_TASKS_QUEUE: "live", GCP_CONCIERGE_TASKS_QUEUE: "concierge",
  GCP_CAPACITY_DATA_VM: "fudia-data", GCP_CAPACITY_DATA_ZONE: "us-central1-a",
  GCP_CAPACITY_DATABASE_SECRET: "database-url",
};
const config = configuration(env);
const queueName = "projects/fudia-test/locations/us-central1/queues/live";
const flag = (args, name) => args[args.indexOf(name) + 1];

function fixture({maxConnections = 60} = {}) {
  const calls = [], services = {}, revisions = {};
  let machine = "e2-small", vmState = "RUNNING", memory = 1100 * 1024 ** 2;
  const queue = {name: queueName, state: "RUNNING", rateLimits: {maxDispatchesPerSecond: 20, maxConcurrentDispatches: 8}};
  for (const [role, name] of Object.entries(config.services)) {
    const image = `us-central1-docker.pkg.dev/fudia-test/foods/${role === "frontend" ? "web@" + "sha256:" + "a".repeat(64) : "api@" + "sha256:" + "b".repeat(64)}`;
    const revisionName = `${name}-00001`;
    const settings = role === "frontend" ? [] : [
      {name: "DATABASE_URL", valueFrom: {secretKeyRef: {name: env.GCP_CAPACITY_DATABASE_SECRET}}},
      ...Object.entries({
        DATABASE_MAX_CONNS: "4", LIVE_TRANSPORT: "firestore", LIVE_DEFERRED_PROJECTIONS: "true",
        LIVE_TASKS_QUEUE: queueName, LIVE_TASKS_TARGET: config.target, LIVE_PROJECTION_WORKER_ONLY: String(role === "projection"),
      }).map(([name, value]) => ({name, value})),
    ];
    revisions[revisionName] = {
      metadata: {name: revisionName, annotations: {"autoscaling.knative.dev/maxScale": "1"},
        labels: {"fudia-commit": "c".repeat(40), "fudia-component": role === "projection" ? "backend" : role}},
      spec: {containerConcurrency: 40, containers: [{image, env: settings}]},
      status: {conditions: [{type: "Ready", status: "True"}]},
    };
    services[name] = {
      metadata: {name, labels: {}, annotations: {}},
      status: {url: `https://${name}.run.app`, latestCreatedRevisionName: revisionName,
        latestReadyRevisionName: revisionName, traffic: [{tag: "deployed", revisionName, percent: 100}]},
    };
  }
  const run = args => {
    calls.push(args);
    const [product, resource, verb, name] = args;
    if (verb === "describe") {
      if (resource === "services") return JSON.stringify(services[name]);
      if (resource === "revisions") return JSON.stringify(revisions[name]);
      if (resource === "queues") return JSON.stringify(queue);
      if (resource === "machine-types") return JSON.stringify({memoryMb: 8192});
      return JSON.stringify({name, id: "2187", status: vmState, machineType: `zones/us-central1-a/machineTypes/${machine}`});
    }
    if (product === "compute" && resource === "instances") {
      if (verb === "stop") vmState = "TERMINATED";
      if (verb === "start") vmState = "RUNNING";
      if (verb === "set-machine-type") machine = flag(args, "--machine-type");
      return "";
    }
    if (product === "compute" && resource === "ssh") {
      const command = flag(args, "--command");
      if (command.endsWith(" inspect")) return `sha256:${"d".repeat(64)} ${memory}\n${maxConnections}`;
      if (command.includes(" memory ")) memory = Number(command.split(" ").at(-1)) * 1024 ** 2;
      return "";
    }
    if (resource === "queues" && verb === "update") {
      queue.rateLimits = {maxDispatchesPerSecond: Number(flag(args, "--max-dispatches-per-second")),
        maxConcurrentDispatches: Number(flag(args, "--max-concurrent-dispatches"))};
      return "";
    }
    const service = services[name];
    assert.ok(service, `comando inesperado ${args}`);
    const state = service.status;
    if (verb === "update" && args.includes("--image")) {
      assert.ok(args.includes("--no-traffic"));
      const revision = structuredClone(revisions[state.traffic.find(target => target.percent === 100).revisionName]);
      assert.equal(flag(args, "--image"), revision.spec.containers[0].image);
      revision.metadata.name = `${name}-00002`;
      revision.metadata.annotations["autoscaling.knative.dev/maxScale"] = flag(args, "--max-instances");
      revision.metadata.labels[CAPACITY_LABEL] = "true";
      service.metadata.labels[CAPACITY_LABEL] = "true";
      revision.spec.containerConcurrency = Number(flag(args, "--concurrency"));
      if (args.includes("--update-env-vars")) {
        revision.spec.containers[0].env.find(entry => entry.name === "DATABASE_MAX_CONNS").value =
          flag(args, "--update-env-vars").split("=")[1];
      }
      revisions[revision.metadata.name] = revision;
      state.latestCreatedRevisionName = state.latestReadyRevisionName = revision.metadata.name;
      state.traffic.push({tag: "capacity-candidate", revisionName: revision.metadata.name, percent: 0,
        url: `https://capacity-candidate---${name}.run.app`});
    } else if (verb === "update" && args.includes("--min")) {
      service.metadata.annotations["run.googleapis.com/minScale"] = flag(args, "--min");
      service.metadata.annotations["run.googleapis.com/maxScale"] = flag(args, "--max");
    } else if (verb === "update-traffic" && args.includes("--to-revisions")) {
      const revisionName = flag(args, "--to-revisions").split("=")[0];
      state.traffic = [{tag: "deployed", revisionName, percent: 100}, ...state.traffic.filter(target => target.tag === "capacity-candidate")];
    } else if (verb === "update-traffic" && args.includes("--remove-tags")) {
      state.traffic = state.traffic.filter(target => target.tag !== flag(args, "--remove-tags"));
    } else assert.fail(`comando inesperado ${args}`);
    return "";
  };
  return {run, calls, services, revisions};
}

test("el perfil de 400 incluye pools de reportes y reserva 16 conexiones", () => {
  assert.equal(validateProfile(profile), 60);
  assert.throws(() => validateProfile({...profile, queue: {...profile.queue, concurrentDispatches: 37}}), /concurrentDispatches/);
  assert.throws(() => configuration({...env, GCP_LIVE_TASKS_QUEUE: env.GCP_CONCIERGE_TASKS_QUEUE}), /independiente/);
});

test("la vista previa usa exclusivamente lecturas y muestra los digests que sirven tráfico", async () => {
  const {run, calls} = fixture();
  const result = await scale(config, profile, {run});
  assert.ok(calls.every(args => args[2] === "describe"));
  assert.ok(result.services.every(service => /@sha256:[a-f0-9]{64}$/.test(service.image)));
  assert.equal(result.postgres.machine, "e2-small");
  assert.equal(result.postgres.targetMachine, "e2-standard-2");
});

test("la aplicación exige mantenimiento y suficiente capacidad SQL antes de cambiar recursos", async () => {
  const ordinary = fixture();
  await assert.rejects(scale(config, profile, {apply: true, run: ordinary.run}), /reiniciar la VM/);
  assert.ok(ordinary.calls.every(args => args[2] === "describe"));
  const undersized = fixture({maxConnections: 59});
  await assert.rejects(scale(config, profile, {apply: true, allowRestart: true, run: undersized.run}), /al menos 60 conexiones/);
  assert.ok(undersized.calls.every(args => args[2] === "describe" || args.includes("sudo -n bash -s -- inspect")));
});

test("aplica el perfil con los mismos digests y abre la cola tras verificar las revisiones", async () => {
  const {run, calls, services, revisions} = fixture();
  const checked = [];
  const check = async url => checked.push({url, commandIndex: calls.length});
  const result = await scale(config, profile, {apply: true, allowRestart: true, run, check});
  assert.equal(checked.length, 3);
  for (const [index, entry] of result.services.entries()) {
    const deployed = revisions[entry.activeRevision];
    assert.equal(deployed.spec.containers[0].image, entry.image);
    assert.ok(calls.findIndex(args => args.includes(`${entry.activeRevision}=100`)) >= checked[index].commandIndex);
    assert.equal(services[entry.name].metadata.annotations["run.googleapis.com/minScale"], "1");
  }
  assert.ok(calls.findIndex(args => args.includes("sudo -n bash -s -- backup")) < calls.findIndex(args => args[2] === "stop"));
  const queueUpdate = calls.findIndex(args => args[1] === "queues" && args[2] === "update");
  assert.ok(queueUpdate > calls.findLastIndex(args => args[1] === "services" && args[2] === "update"));
  assert.equal(flag(calls[queueUpdate], "--max-dispatches-per-second"), "50");
  assert.equal(flag(calls[queueUpdate], "--max-concurrent-dispatches"), "22");
  const second = calls.length;
  await scale(config, profile, {apply: true, run, check});
  assert.ok(calls.slice(second).every(args => args[2] !== "stop" && args[2] !== "update" && args[2] !== "update-traffic"));
  assert.equal(checked.length, 3);
});

test("si falla la comprobación HTTP se conserva el tráfico y el límite de la cola", async () => {
  const {run, calls} = fixture();
  await assert.rejects(scale(config, profile, {apply: true, allowRestart: true, run, check: async () => { throw new Error("falló readiness"); }}), /falló readiness/);
  assert.ok(calls.every(args => args[2] !== "update-traffic" && !(args[1] === "queues" && args[2] === "update")));
  const result = await scale(config, profile, {apply: true, run, check: async () => {}});
  assert.equal(result.services[0].activeRevision, "fudia-api-00002");
  assert.equal(calls.filter(args => args[2] === "update" && args[3] === "fudia-api" && args.includes("--image")).length, 1);
});

test("un despliegue normal conserva los límites de la revisión activa solo tras aplicar un perfil", () => {
  const {services, revisions} = fixture();
  const service = services[config.services.backend];
  const regular = {service: config.services.backend, target: "backend", maxInstances: "1", maxConnections: "4"};
  const deployed = revisions[service.status.latestReadyRevisionName];
  assert.equal(preserveCapacity(regular, service, () => assert.fail("la configuración normal no necesita el perfil")), regular);
  service.metadata.labels[CAPACITY_LABEL] = "true";
  assert.equal(preserveCapacity(regular, service, () => deployed), regular);
  deployed.metadata.labels[CAPACITY_LABEL] = "true";
  deployed.metadata.annotations["autoscaling.knative.dev/maxScale"] = "2";
  deployed.spec.containers[0].env.find(entry => entry.name === "DATABASE_MAX_CONNS").value = "8";
  assert.deepEqual(preserveCapacity(regular, service, () => deployed), {
    ...regular, maxInstances: "2", maxConnections: "8", concurrency: "40", capacityManaged: true,
  });
});

test("el workflow se ejecuta manualmente y un cambio de perfil no selecciona builds", () => {
  const source = read("../../.github/workflows/foods-gcp-capacity.yml");
  assert.ok(source.includes("workflow_dispatch:") && source.includes("default: plan"));
  assert.doesNotMatch(source, /\bpush:|docker |deploy\.mjs|migrat/);
  assert.deepEqual(changedComponents([
    ".github/workflows/foods-gcp-capacity.yml",
    "foods-infrastructure/gcp/capacity-profiles/restaurants-400.json",
    "foods-infrastructure/gcp/capacity.mjs",
    "foods-infrastructure/gcp/capacity-vm.sh",
  ]), {processor: false, backend: false, frontend: false, concierge: false});
});
