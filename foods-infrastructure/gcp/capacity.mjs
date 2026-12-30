import {spawnSync} from "node:child_process";
import {appendFileSync, readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {httpsURL, smoke} from "./deploy.mjs";
import {activeRelease, COMMIT_LABEL, COMPONENT_LABEL, promotionArgs} from "./release-state.mjs";
import {CAPACITY_LABEL, SERVICE_MIN, SERVICE_MAX, revisionCapacity, revisionSetting} from "./capacity-state.mjs";

const namePattern = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const regionPattern = /^[a-z]+-[a-z]+\d+$/;
const imagePattern = /^[a-z0-9.-]+\/[a-z0-9_./-]+@sha256:[a-f0-9]{64}$/;
const candidateTag = "capacity-candidate";
const vmScript = new URL("./capacity-vm.sh", import.meta.url);

function requireMatch(value, pattern, label) {
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(`Valor inválido en ${label}.`);
  return value;
}

function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Límite inválido en ${label}.`);
}

export function validateProfile(profile) {
  let connections = 0;
  for (const role of ["backend", "frontend", "projection"]) {
    const service = profile.services?.[role] ?? {};
    integer(service.maxInstances, 1, 1000, `${role}.maxInstances`);
    integer(service.minInstances, 0, service.maxInstances, `${role}.minInstances`);
    integer(service.concurrency, 1, 1000, `${role}.concurrency`);
    if (role !== "frontend") {
      integer(service.maxConnections, 1, 100, `${role}.maxConnections`);
      const reportPool = Math.min(2, Math.max(1, Math.floor(service.maxConnections / 2)));
      connections += service.maxInstances * (service.maxConnections + reportPool);
    }
  }
  const queue = profile.queue ?? {};
  integer(queue.dispatchesPerSecond, 1, 500, "queue.dispatchesPerSecond");
  integer(queue.concurrentDispatches, 1, Math.min(1000,
    profile.services.projection.maxInstances * profile.services.projection.concurrency), "queue.concurrentDispatches");
  const postgres = profile.postgres ?? {};
  requireMatch(postgres.machineType, namePattern, "postgres.machineType");
  integer(postgres.memoryMiB, 1100, 1048576, "postgres.memoryMiB");
  integer(postgres.reservedConnections, 1, 10000, "postgres.reservedConnections");
  return connections + postgres.reservedConnections;
}

export function configuration(env) {
  const read = (key, pattern = namePattern) => requireMatch(env[key], pattern, key);
  const region = read("GCP_REGION", regionPattern);
  const zone = read("GCP_CAPACITY_DATA_ZONE", /^[a-z]+-[a-z]+\d+-[a-z]$/);
  if (!zone.startsWith(`${region}-`)) throw new Error("La VM debe pertenecer a la región del entorno.");
  const services = {
    backend: read("GCP_BACKEND_SERVICE"),
    frontend: read("GCP_FRONTEND_SERVICE"),
    projection: read("GCP_LIVE_PROJECTION_SERVICE"),
  };
  if (new Set(Object.values(services)).size !== 3) throw new Error("Los tres servicios Cloud Run deben ser distintos.");
  const queue = read("GCP_LIVE_TASKS_QUEUE");
  if (queue === read("GCP_CONCIERGE_TASKS_QUEUE")) throw new Error("La cola de proyecciones debe ser independiente.");
  return {
    project: read("GCP_PROJECT_ID", /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/),
    region, zone, services, queue, vm: read("GCP_CAPACITY_DATA_VM"),
    databaseSecret: read("GCP_CAPACITY_DATABASE_SECRET", /^[a-zA-Z0-9_-]{1,255}$/),
    target: httpsURL(env.GCP_BACKEND_LIVE_TASKS_TARGET, "Destino de proyecciones"),
  };
}

function command(args, options = {}) {
  const result = spawnSync("gcloud", args, {encoding: "utf8", input: options.input, maxBuffer: 4 * 1024 * 1024, timeout: options.timeout ?? 300000});
  if (result.error || result.status !== 0) {
    // Commands only take resource identifiers and capacity settings. JSON
    // results may contain existing environment variables and stay private.
    throw new Error(`Falló gcloud ${args.slice(0, 3).join(" ")}. ${(result.stderr ?? "").trim()}`);
  }
  return result.stdout.trim();
}

function imageOf(revision) {
  const image = revision.spec?.containers?.[0]?.image;
  if (revision.spec?.containers?.length !== 1 || !imagePattern.test(image ?? "")) {
    throw new Error("La revisión debe tener un solo contenedor con imagen fijada por digest.");
  }
  return image;
}

function matchesCapacity(revision, desired) {
  if (revision.metadata.labels?.[CAPACITY_LABEL] !== "true") return false;
  const settings = revisionCapacity(revision, desired.maxConnections !== undefined);
  return settings.maxInstances === String(desired.maxInstances) &&
    settings.concurrency === String(desired.concurrency) &&
    (desired.maxConnections === undefined || settings.maxConnections === String(desired.maxConnections));
}

async function checkImage(candidate, target, active) {
  if (target === "frontend") return smoke(candidate, target);
  const response = await fetch(`${httpsURL(active, "URL activa")}/health`, {redirect: "error", signal: AbortSignal.timeout(15000)});
  const current = await response.json();
  if (!response.ok || current.status !== "ok" || current.service !== "foods-backend" ||
      typeof current.version !== "string" || !current.version) {
    throw new Error("No se pudo comprobar la versión que sirve tráfico.");
  }
  return smoke(candidate, target, current.version);
}

export async function scale(config, profile, {apply = false, allowRestart = false, run = command, check = checkImage, wait = sleep} = {}) {
  const requiredConnections = validateProfile(profile);
  const project = ["--project", config.project, "--quiet"];
  const regional = args => run([...args, "--region", config.region, ...project]);
  const describeService = name => JSON.parse(regional(["run", "services", "describe", name, "--format=json"]));
  const describeRevision = name => JSON.parse(regional(["run", "revisions", "describe", name, "--format=json"]));
  const queueCommand = args => run(["tasks", "queues", ...args, "--location", config.region, ...project]);
  const vmCommand = verb => ["compute", "instances", verb, config.vm, "--zone", config.zone, ...project];
  const describeVM = () => JSON.parse(run([...vmCommand("describe"), "--format=json"]));
  const ssh = (action, memory) => run([
    "compute", "ssh", config.vm, "--zone", config.zone, "--tunnel-through-iap", "--ssh-key-expire-after=20m",
    "--command", `sudo -n bash -s -- ${action}${memory ? ` ${memory}` : ""}`, ...project,
  ], {input: readFileSync(vmScript, "utf8"), timeout: action === "backup" ? 900000 : 60000});

  const services = Object.entries(config.services).map(([role, name]) => {
    const state = describeService(name);
    const revisionName = activeRelease(state);
    if (!revisionName) throw new Error(`${name} debe tener una revisión verificada con el 100 % del tráfico.`);
    const revision = describeRevision(revisionName);
    const component = role === "projection" ? "backend" : role;
    const sha = requireMatch(revision.metadata?.labels?.[COMMIT_LABEL], /^[a-f0-9]{40}$/, `commit de ${name}`);
    if (revision.metadata?.name !== revisionName || revision.metadata.labels[COMPONENT_LABEL] !== component ||
        !revision.status?.conditions?.some(condition => condition.type === "Ready" && condition.status === "True")) {
      throw new Error(`No se pudo verificar la revisión activa de ${name}.`);
    }
    const image = imageOf(revision);
    if (role !== "frontend") {
      const queuePath = `projects/${config.project}/locations/${config.region}/queues/${config.queue}`;
      if (revisionSetting(revision, "LIVE_TRANSPORT")?.value !== "firestore" ||
          revisionSetting(revision, "LIVE_DEFERRED_PROJECTIONS")?.value !== "true" ||
          revisionSetting(revision, "LIVE_TASKS_TARGET")?.value !== config.target ||
          revisionSetting(revision, "LIVE_TASKS_QUEUE")?.value !== queuePath ||
          (revisionSetting(revision, "LIVE_PROJECTION_WORKER_ONLY")?.value === "true") !== (role === "projection") ||
          revisionSetting(revision, "DATABASE_URL")?.valueFrom?.secretKeyRef?.name !== config.databaseSecret) {
        throw new Error(`${name} todavía no tiene el rol, cola y PostgreSQL del despliegue de proyecciones.`);
      }
    }
    const desired = profile.services[role];
    const staged = state.status.traffic.find(target => target.tag === candidateTag &&
      target.revisionName === state.status.latestCreatedRevisionName && target.revisionName !== revisionName);
    if (state.status.latestCreatedRevisionName !== revisionName) {
      if (!staged || staged.revisionName !== state.status.latestReadyRevisionName) {
        throw new Error(`Hay una revisión distinta sin promover en ${name}.`);
      }
      const candidate = describeRevision(staged.revisionName);
      if (imageOf(candidate) !== image || candidate.metadata.labels?.[COMMIT_LABEL] !== sha ||
          candidate.metadata.labels?.[COMPONENT_LABEL] !== component || !matchesCapacity(candidate, desired)) {
        throw new Error(`La candidata pendiente en ${name} no corresponde a este perfil.`);
      }
    }
    return {role, name, state, revision, revisionName, image, sha, desired, staged};
  });
  const backend = services.find(service => service.role === "backend");
  const projection = services.find(service => service.role === "projection");
  const workerUrls = JSON.parse(projection.state.metadata?.annotations?.["run.googleapis.com/urls"] ?? "[]");
  if (backend.image !== projection.image ||
      ![projection.state.status.url, ...workerUrls].includes(config.target)) {
    throw new Error("La API y el publicador deben compartir imagen y la cola debe apuntar a ese publicador.");
  }

  const queue = JSON.parse(queueCommand(["describe", config.queue, "--format=json(name,state,rateLimits)"]));
  if (queue.name !== `projects/${config.project}/locations/${config.region}/queues/${config.queue}` || queue.state !== "RUNNING") {
    throw new Error("La cola de proyecciones del entorno debe estar en ejecución.");
  }
  const vm = describeVM();
  if (vm.name !== config.vm || vm.status !== "RUNNING" || !vm.id) throw new Error("La VM de datos debe estar en ejecución.");
  const machine = vm.machineType.split("/").at(-1);
  const targetMachine = profile.postgres.machineType;
  const machineInfo = JSON.parse(run(["compute", "machine-types", "describe", targetMachine, "--zone", config.zone, "--format=json(memoryMb)", ...project]));
  if (!(machineInfo.memoryMb >= profile.postgres.memoryMiB + 1024)) throw new Error("El tipo de VM no deja memoria suficiente al host y a Redis.");
  const result = {services: services.map(({role, name, revisionName, image, desired}) => ({role, name, revisionName, image, desired})),
    queue: {before: queue.rateLimits, after: profile.queue}, postgres: {vm: config.vm, machine, targetMachine, requiredConnections, memoryMiB: profile.postgres.memoryMiB}};
  if (!apply) return result;
  if (machine !== targetMachine && !allowRestart) throw new Error("El perfil requiere reiniciar la VM de datos. Usa la opción de mantenimiento en la ventana acordada.");

  const inspectDatabase = () => {
    const [image, memory, maxConnections] = ssh("inspect").split(/\s+/);
    if (!/^sha256:[a-f0-9]{64}$/.test(image ?? "") || !/^[1-9]\d*$/.test(maxConnections ?? "") ||
        Number(maxConnections) < requiredConnections) {
      throw new Error(`PostgreSQL debe admitir al menos ${requiredConnections} conexiones contando los pools y la reserva.`);
    }
    return {image, memory: Number(memory)};
  };
  const database = inspectDatabase();
  if (machine !== targetMachine) {
    ssh("backup");
    run(vmCommand("stop"));
    try {
      run([...vmCommand("set-machine-type"), "--machine-type", targetMachine]);
      run(vmCommand("start"));
    } catch (error) {
      if (describeVM().status === "TERMINATED") {
        run([...vmCommand("set-machine-type"), "--machine-type", machine]);
        run(vmCommand("start"));
      }
      throw error;
    }
    for (let attempt = 0; ; attempt++) {
      try { inspectDatabase(); break; }
      catch (error) {
        if (attempt === 7) throw error;
        await wait(10000);
      }
    }
  }
  ssh("memory", profile.postgres.memoryMiB);
  const finalDB = inspectDatabase();
  const finalVM = describeVM();
  if (finalDB.image !== database.image || finalDB.memory !== profile.postgres.memoryMiB * 1024 ** 2 ||
      finalVM.id !== vm.id || !finalVM.machineType.endsWith(`/${targetMachine}`)) {
    throw new Error("Cambió la identidad de la VM o imagen PostgreSQL, o su memoria no coincide.");
  }

  const updateQueue = (rate, concurrent) => queueCommand(["update", config.queue,
    "--max-dispatches-per-second", String(rate), "--max-concurrent-dispatches", String(concurrent)]);
  const currentRate = queue.rateLimits.maxDispatchesPerSecond;
  const currentConcurrent = queue.rateLimits.maxConcurrentDispatches;
  const {dispatchesPerSecond, concurrentDispatches} = profile.queue;
  const safeRate = Math.min(currentRate, dispatchesPerSecond);
  const safeConcurrent = Math.min(currentConcurrent, concurrentDispatches);
  if (safeRate !== currentRate || safeConcurrent !== currentConcurrent) updateQueue(safeRate, safeConcurrent);

  for (const service of services) {
    const {name, role, image, revisionName, revision, desired, staged} = service;
    const stillActive = () => {
      if (activeRelease(describeService(name)) !== revisionName) throw new Error(`El tráfico de ${name} cambió durante la ejecución.`);
    };
    stillActive();
    if (staged || !matchesCapacity(revision, desired)) {
      if (!staged) regional(["run", "services", "update", name, "--image", image, "--no-traffic", "--tag", candidateTag,
        "--max-instances", String(desired.maxInstances), "--concurrency", String(desired.concurrency),
        "--update-labels", `${CAPACITY_LABEL}=true`,
        ...(desired.maxConnections === undefined ? [] : ["--update-env-vars", `DATABASE_MAX_CONNS=${desired.maxConnections}`])]);
      const state = describeService(name);
      const candidate = state.status.traffic.find(target => target.tag === candidateTag);
      if (!candidate?.url || candidate.revisionName !== state.status.latestReadyRevisionName ||
          candidate.revisionName !== state.status.latestCreatedRevisionName) throw new Error(`Candidata de capacidad inválida en ${name}.`);
      const proposed = describeRevision(candidate.revisionName);
      if (imageOf(proposed) !== image || proposed.metadata.labels?.[COMMIT_LABEL] !== service.sha ||
          proposed.metadata.labels?.[COMPONENT_LABEL] !== revision.metadata.labels[COMPONENT_LABEL] ||
          !matchesCapacity(proposed, desired)) throw new Error(`La candidata de ${name} debe conservar su imagen, commit y perfil.`);
      await check(httpsURL(candidate.url, "URL de capacidad"), role === "frontend" ? "frontend" : "backend", state.status.url);
      stillActive();
      regional(promotionArgs(name, candidate.revisionName));
    }
    const limits = describeService(name).metadata?.annotations ?? {};
    if (Number(limits[SERVICE_MIN]) !== desired.minInstances || Number(limits[SERVICE_MAX]) !== desired.maxInstances) {
      regional(["run", "services", "update", name, "--min", String(desired.minInstances), "--max", String(desired.maxInstances)]);
    }
    const after = describeService(name);
    const active = activeRelease(after);
    const updated = active && describeRevision(active);
    if (!updated || imageOf(updated) !== image || !matchesCapacity(updated, desired) ||
        Number(after.metadata.annotations[SERVICE_MIN] ?? 0) !== desired.minInstances ||
        Number(after.metadata.annotations[SERVICE_MAX]) !== desired.maxInstances) {
      throw new Error(`No se pudo verificar que ${name} conserve su imagen y el nuevo perfil.`);
    }
    if (after.status.traffic.some(target => target.tag === candidateTag && target.revisionName === active)) {
      regional(["run", "services", "update-traffic", name, "--remove-tags", candidateTag]);
    }
    result.services.find(item => item.role === role).activeRevision = active;
  }
  if (safeRate !== dispatchesPerSecond || safeConcurrent !== concurrentDispatches) updateQueue(dispatchesPerSecond, concurrentDispatches);
  const afterQueue = JSON.parse(queueCommand(["describe", config.queue, "--format=json(name,state,rateLimits)"]));
  if (afterQueue.name !== queue.name || afterQueue.state !== "RUNNING" ||
      afterQueue.rateLimits.maxDispatchesPerSecond !== dispatchesPerSecond ||
      afterQueue.rateLimits.maxConcurrentDispatches !== concurrentDispatches) throw new Error("La cola no quedó con el perfil solicitado.");
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [mode, profileName] = process.argv.slice(2);
    if (!["plan", "apply"].includes(mode)) throw new Error("Indica plan o apply.");
    requireMatch(profileName, namePattern, "perfil");
    const profile = JSON.parse(readFileSync(new URL(`./capacity-profiles/${profileName}.json`, import.meta.url), "utf8"));
    const result = await scale(configuration(process.env), profile, {apply: mode === "apply", allowRestart: process.env.ALLOW_DATA_VM_RESTART === "true"});
    const json = JSON.stringify(result, null, 2);
    console.log(json);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `## Capacidad GCP (${mode}) · ${profileName}\n\n\`\`\`json\n${json}\n\`\`\`\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
