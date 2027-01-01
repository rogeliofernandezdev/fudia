import {spawnSync} from "node:child_process";
import {migratedChat} from "./chat-vm/configuration.mjs";
import {appendFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {candidateRevision, promotionArgs, releaseLabels} from "./release-state.mjs";
import {CAPACITY_LABEL, preserveCapacity} from "./capacity-state.mjs";

const resourceName = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const secretEntry = /^([A-Z][A-Z0-9_]*)=([a-zA-Z0-9_-]+):([1-9][0-9]*)$/;
export const DATABASE_CA_PATH = "/var/run/secrets/postgres/ca.pem";
export const backendSecretKeys = Object.freeze([
  "DATABASE_URL", "FUDIA_CONCIERGE_API_KEY", "FOODS_PROXY_CLIENT_IP_KEY",
  "MAILING_HTTP_KEY", "MAILING_CLOUDFLARE_API_TOKEN", "MAILING_LINK_MASTER_KEY", "MAILING_LINK_PREVIOUS_KEYS",
]);

export function databaseCertificateReferences(config) {
  return config.databaseCA ? [`${DATABASE_CA_PATH}=${config.databaseCA}`] : [];
}

function required(env, name, pattern) {
  const value = env[name] ?? "";
  if (!value || (pattern && !pattern.test(value))) throw new Error(`Configura ${name} con un valor válido.`);
  return value;
}

function integer(env, name, fallback, minimum, maximum) {
  const value = env[name] || String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < minimum || Number(value) > maximum) {
    throw new Error(`${name} debe estar entre ${minimum} y ${maximum}.`);
  }
  return value;
}

export function httpsURL(value, name) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/" || url.port || !/^[a-z0-9.-]+$/i.test(url.hostname)) {
    throw new Error(`${name} debe ser un origen HTTPS sin credenciales, path ni parámetros.`);
  }
  return url.origin;
}

export function secretReferences(value, allowedKeys) {
  if (!value) return new Map();
  const entries = value.split(",").map(entry => entry.trim());
  const result = new Map();
  for (const entry of entries) {
    const match = secretEntry.exec(entry);
    if (!match || !allowedKeys.includes(match[1]) || result.has(match[1])) {
      throw new Error("Referencias de Secret Manager inválidas: usa VARIABLE=nombre:versión numérica, sin duplicados.");
    }
    result.set(match[1], `${match[2]}:${match[3]}`);
  }
  return result;
}

function mailingEnvironment(env, secrets) {
  if (env.GCP_MAILING_ENABLED !== "true") return [];
  const transport = env.GCP_MAILING_TRANSPORT || "http";
  if (transport !== "cloudflare" && transport !== "http") {
    throw new Error("GCP_MAILING_TRANSPORT debe ser cloudflare o http.");
  }
  const providerSecret = transport === "cloudflare" ? "MAILING_CLOUDFLARE_API_TOKEN" : "MAILING_HTTP_KEY";
  if (!secrets.has(providerSecret) || !secrets.has("MAILING_LINK_MASTER_KEY")) {
    throw new Error(`El correo exige referencias privadas para ${providerSecret} y MAILING_LINK_MASTER_KEY.`);
  }
  const addressPattern = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  const variables = [
    "MAILING_ENABLED=true",
    `MAILING_TRANSPORT=${transport}`,
    `MAILING_APP_URL=${httpsURL(required(env, "GCP_MAILING_APP_URL"), "GCP_MAILING_APP_URL")}`,
    `MAILING_LINK_KEY_VERSION=${integer(env, "GCP_MAILING_LINK_KEY_VERSION", 1, 1, 1000000)}`,
  ];
  if (transport === "cloudflare") {
    return [
      ...variables,
      `MAILING_CLOUDFLARE_ACCOUNT_ID=${required(env, "GCP_MAILING_CLOUDFLARE_ACCOUNT_ID", /^[a-f0-9]{32}$/i)}`,
      `MAILING_CLOUDFLARE_SENDER=${required(env, "GCP_MAILING_CLOUDFLARE_SENDER", addressPattern)}`,
    ];
  }
  const endpoint = new URL(env.GCP_MAILING_HTTP_URL || "https://api.brevo.com/v3/smtp/email");
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash || endpoint.search || endpoint.href.includes(",")) {
    throw new Error("GCP_MAILING_HTTP_URL debe ser una URL HTTPS de envío sin credenciales ni parámetros.");
  }
  return [
    ...variables,
    `MAILING_HTTP_URL=${endpoint.href}`,
    `MAILING_HTTP_SENDER=${required(env, "GCP_MAILING_HTTP_SENDER", addressPattern)}`,
  ];
}

export function liveConfiguration(env, project, identity) {
  const transport=env.GCP_LIVE_TRANSPORT||"disabled";
  if(!["disabled","firestore"].includes(transport))throw new Error("GCP_LIVE_TRANSPORT inválido.");
  if(transport!=="firestore")return null;
  if(env.GCP_CONCIERGE_QUEUE_TRANSPORT!=="cloud_tasks")throw new Error("Firestore requiere Cloud Tasks activo.");
  const name=required(env,"GCP_LIVE_TASKS_QUEUE",resourceName);
  if(name===env.GCP_CONCIERGE_TASKS_QUEUE)throw new Error("El canal en vivo requiere una cola independiente.");
  return {project,identity,queue:`projects/${project}/locations/${env.GCP_REGION}/queues/${name}`,key:required(env,"GCP_FIREBASE_WEB_API_KEY",/^AIza[A-Za-z0-9_-]{35}$/),
    target:httpsURL(required(env,"GCP_BACKEND_LIVE_TASKS_TARGET"),"Destino de publicaciones")};
}

export function configuration(target, env) {
  if (!["backend", "frontend"].includes(target)) throw new Error("Destino inválido: backend o frontend.");
  const project = required(env, "GCP_PROJECT_ID", /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  const region = required(env, "GCP_REGION", /^[a-z]+-[a-z]+\d+$/);
  const repository = required(env, "GCP_ARTIFACT_REPOSITORY", /^[a-z][a-z0-9_-]{0,62}$/);
  required(env, "GCP_WORKLOAD_IDENTITY_PROVIDER", /^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/);
  const accountPattern = new RegExp(`^[a-z][a-z0-9-]+@${project}\\.iam\\.gserviceaccount\\.com$`);
  required(env, "GCP_DEPLOY_SERVICE_ACCOUNT", accountPattern);
  const backendService = required(env, "GCP_BACKEND_SERVICE", resourceName);
  const sha = required(env, "GITHUB_SHA", /^[a-f0-9]{40}$/);
  const runID = required(env, "GITHUB_RUN_ID", /^\d+$/);
  const attempt = required(env, "GITHUB_RUN_ATTEMPT", /^\d+$/);
  const config = {
    target, project, region, backendService, sha,
    registry: `${region}-docker.pkg.dev`,
    image: `${region}-docker.pkg.dev/${project}/${repository}/foods-${target === "backend" ? "backend" : "admin-web"}:${sha}-${runID}-${attempt}`,
    service: target === "backend" ? backendService : required(env, "GCP_FRONTEND_SERVICE", resourceName),
    identity: required(env, target === "backend" ? "GCP_BACKEND_SERVICE_ACCOUNT" : "GCP_FRONTEND_SERVICE_ACCOUNT", accountPattern),
    maxInstances: integer(env, target === "backend" ? "GCP_BACKEND_MAX_INSTANCES" : "GCP_FRONTEND_MAX_INSTANCES", 3, 1, 20),
    concurrency: integer(env, target === "backend" ? "GCP_BACKEND_CONCURRENCY" : "GCP_FRONTEND_CONCURRENCY", 40, 1, 80),
  };
  if (target === "backend") {
    config.live=liveConfiguration(env,project,config.identity);
    if (env.GCP_LIVE_PROJECTION_SERVICE) {
      const service = required(env, "GCP_LIVE_PROJECTION_SERVICE", resourceName);
      if (!config.live || [backendService, env.GCP_FRONTEND_SERVICE, env.GCP_IMAGE_PROCESSOR_SERVICE].includes(service)) {
        throw new Error("El publicador requiere Firestore y un servicio Cloud Run independiente.");
      }
      const hostname = new URL(config.live.target).hostname;
      if (!hostname.startsWith(`${service}-`) || !hostname.endsWith(".run.app")) {
        throw new Error("GCP_BACKEND_LIVE_TASKS_TARGET debe apuntar al publicador de Firestore.");
      }
      config.live.worker = {
        service,
        maxInstances: integer(env, "GCP_LIVE_PROJECTION_MAX_INSTANCES", 1, 1, 20),
        concurrency: integer(env, "GCP_LIVE_PROJECTION_CONCURRENCY", 12, 1, 80),
        maxConnections: integer(env, "GCP_LIVE_PROJECTION_DATABASE_MAX_CONNS", 4, 1, 100),
      };
    }
    config.conciergeURL = env.FUDIA_CONCIERGE_URL ? httpsURL(env.FUDIA_CONCIERGE_URL, "FUDIA_CONCIERGE_URL") : "";
    if (env.GCP_DATABASE_READY !== "true") throw new Error("Confirma primero PostgreSQL restaurado, datos verificados y backup; no se ejecutará ninguna migración.");
    if (env.GCP_DATABASE_NETWORK || env.GCP_DATABASE_SUBNET) {
      if (env.GCP_CLOUD_SQL_INSTANCE || env.GCP_VPC_CONNECTOR) throw new Error("Direct VPC requiere retirar GCP_CLOUD_SQL_INSTANCE y GCP_VPC_CONNECTOR.");
      config.databaseNetwork = required(env, "GCP_DATABASE_NETWORK", resourceName);
      config.databaseSubnet = required(env, "GCP_DATABASE_SUBNET", resourceName);
      config.databaseCA = secretReferences(`DATABASE_CA=${required(env, "GCP_DATABASE_CA_SECRET")}`, ["DATABASE_CA"]).get("DATABASE_CA");
    } else if (env.GCP_CLOUD_SQL_INSTANCE) {
      if (env.GCP_VPC_CONNECTOR) throw new Error("Usa GCP_CLOUD_SQL_INSTANCE sin GCP_VPC_CONNECTOR para conectar sin VPC.");
      config.cloudSQLInstance = required(env, "GCP_CLOUD_SQL_INSTANCE",
        new RegExp(`^${project}:${region}:[a-z][a-z0-9-]{0,96}[a-z0-9]$`));
    } else {
      // Preserve the explicit private-network option for existing GCP environments.
      config.connector = required(env, "GCP_VPC_CONNECTOR", resourceName);
    }
    config.bucket = required(env, "GCP_UPLOADS_BUCKET", /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);
    config.processorService = required(env,"GCP_IMAGE_PROCESSOR_SERVICE",resourceName);
    if(config.processorService===backendService)throw new Error("El procesador debe ser un servicio independiente.");
    config.job = required(env, "GCP_MIGRATION_JOB", resourceName);
    config.migrationIdentity = required(env, "GCP_MIGRATION_SERVICE_ACCOUNT", accountPattern);
    config.maxConnections = integer(env, "DATABASE_MAX_CONNS", 12, 1, 100);
    config.secrets = secretReferences(required(env, "GCP_BACKEND_SECRETS"), backendSecretKeys);
    if (!config.secrets.has("DATABASE_URL")) throw new Error("GCP_BACKEND_SECRETS debe referenciar DATABASE_URL.");
    config.mailing = mailingEnvironment(env, config.secrets);
    config.migrationSecret = secretReferences(`DATABASE_URL=${required(env, "GCP_MIGRATION_DATABASE_SECRET")}`, ["DATABASE_URL"]).get("DATABASE_URL");
    if (env.GCP_CONCIERGE_QUEUE_TRANSPORT === "cloud_tasks") {
      config.conciergeTasks = {
        queue: `projects/${project}/locations/${region}/queues/${required(env, "GCP_CONCIERGE_TASKS_QUEUE", resourceName)}`,
        // Backend Cloud Tasks sign as GCP_CONCIERGE_TASKS_IDENTITY; keep targeting
        // the OIDC task bridge instead of the chat VM IP directly.
        target: httpsURL(required(env, "GCP_CONCIERGE_TASKS_TARGET"), "Destino Cloud Tasks"),
        identity: required(env, "GCP_CONCIERGE_TASKS_IDENTITY", accountPattern),
      };
    }
  } else {
    config.liveTransport="firestore";
    if(env.GCP_LIVE_TRANSPORT && env.GCP_LIVE_TRANSPORT!=="firestore")throw new Error("El frontend utiliza exclusivamente Firestore.");
    if (config.service === backendService) throw new Error("Backend y frontend deben usar servicios distintos.");
    config.apiURL = env.FOODS_API_URL ? httpsURL(env.FOODS_API_URL, "FOODS_API_URL") : "";
    config.conciergeURL = migratedChat(env)?.publicURL??(env.FUDIA_CONCIERGE_URL ? httpsURL(env.FUDIA_CONCIERGE_URL, "FUDIA_CONCIERGE_URL") : "");
    config.chatSSEOrigin=migratedChat(env)?.publicURL;
    config.mapProvider = env.NEXT_PUBLIC_MAP_PROVIDER || "mapbox";
    if (!["google", "mapbox"].includes(config.mapProvider)) throw new Error("NEXT_PUBLIC_MAP_PROVIDER debe ser google o mapbox.");
    config.googleMapsKey = config.mapProvider === "google" ? required(env, "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", /^[A-Za-z0-9_-]+$/) : "";
    config.googleMapsMapId = config.mapProvider === "google" ? required(env, "NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID", /^[a-f0-9]{16,32}$/i) : "";
    config.mapToken = config.mapProvider === "mapbox" ? env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || "" : "";
    if (config.mapToken && !config.mapToken.startsWith("pk.")) throw new Error("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN debe ser un token público pk.; nunca publicar un token secreto sk.");
    config.secrets = secretReferences(env.GCP_FRONTEND_SECRETS, ["MAPBOX_ACCESS_TOKEN", "FUDIA_CONCIERGE_API_KEY", "FOODS_PROXY_CLIENT_IP_KEY"]);
    if (config.mapProvider === "google") config.secrets.delete("MAPBOX_ACCESS_TOKEN");
    if (config.mapToken && !config.secrets.has("MAPBOX_ACCESS_TOKEN")) {
      throw new Error("Mapbox requiere MAPBOX_ACCESS_TOKEN en GCP_FRONTEND_SECRETS para geocodificación.");
    }
  }
  return config;
}

function command(binary, args, capture = false, tolerateMissing = false) {
  // No shell: configuration cannot inject executable fragments. Never print build tokens.
  const result = spawnSync(binary, args, {encoding: "utf8", stdio: capture ? "pipe" : "inherit"});
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (tolerateMissing && /NOT_FOUND|Cannot find service/i.test(result.stderr ?? "")) return null;
    throw new Error(`${binary} falló (${result.status}).${capture ? ` ${result.stderr}` : ""}`);
  }
  return capture ? result.stdout.trim() : "";
}

export function databaseArgs(config, job = false) {
  if (config.databaseNetwork) {
    return ["--network", config.databaseNetwork, "--subnet", config.databaseSubnet,
      "--vpc-egress", "private-ranges-only",
      ...(job ? ["--set-cloudsql-instances="] : ["--clear-cloudsql-instances", "--clear-vpc-connector"])];
  }
  if (config.cloudSQLInstance) {
    const args = ["--set-cloudsql-instances", config.cloudSQLInstance];
    // jobs deploy does not support --clear-vpc-connector; clear it via jobs update.
    if (!job) args.push("--clear-vpc-connector", "--clear-network");
    return args;
  }
  return ["--vpc-connector", config.connector, "--vpc-egress", "private-ranges-only"];
}

export function migrationArgs(config, digest) {
  return ["run", "jobs", "deploy", config.job, "--image", digest, "--command", "/app/foods-migrate",
    "--service-account", config.migrationIdentity, ...databaseArgs(config, true),
    "--set-secrets", [`DATABASE_URL=${config.migrationSecret}`, ...databaseCertificateReferences(config)].join(","),
    "--set-env-vars", "DATABASE_MAX_CONNS=2", "--tasks", "1", "--parallelism", "1",
    "--max-retries", "0", "--task-timeout", "120s", "--cpu", "1", "--memory", "512Mi"];
}

export function runMigrations(config, digest, cloud) {
  cloud(migrationArgs(config, digest));
  if (config.cloudSQLInstance) {
    cloud(["run", "jobs", "update", config.job, "--clear-vpc-connector", "--clear-network"]);
  }
  cloud(["run", "jobs", "execute", config.job, "--wait"]);
}

export function serviceArgs(config, digest, exists, uid = "100", gid = "101") {
  // Requests are finite; the timeout retains room for internal task processing.
  // Application deadlines still bound normal API and BFF operations.
  const args = ["run", "deploy", config.service, "--image", digest, "--service-account", config.identity,
    "--execution-environment", "gen2", "--port", "8080", "--cpu", "1", "--memory", "1Gi",
    "--min-instances", "0", "--max-instances", config.maxInstances, "--concurrency", config.concurrency,
    "--timeout", config.live||config.liveTransport==="firestore"?"300s":"1200s", "--ingress", "all", "--no-invoker-iam-check", "--tag", "candidate",
    "--update-labels", releaseLabels(config.sha, config.target) + (config.capacityManaged ? `,${CAPACITY_LABEL}=true` : ""),
    "--startup-probe", `httpGet.path=${config.target === "backend" ? "/health" : "/login"},httpGet.port=8080,periodSeconds=10,timeoutSeconds=3,failureThreshold=24`];
  if (exists) args.push("--no-traffic");
  const references = [...[...config.secrets].map(([key, ref]) => `${key}=${ref}`), ...databaseCertificateReferences(config)].join(",");
  args.push(references ? "--set-secrets" : "--clear-secrets");
  if (references) args.push(references);
  if (config.target === "backend") {
    if (!/^\d+$/.test(uid) || !/^\d+$/.test(gid) || uid === "0") throw new Error("La imagen backend debe usar un usuario no-root.");
    const projectionMode = config.live?.worker ? ",LIVE_DEFERRED_PROJECTIONS=true" : "";
    const workerOnly = config.projectionWorkerOnly ? ",LIVE_PROJECTION_WORKER_ONLY=true" : "";
    const mailing = config.mailing?.length && !config.projectionWorkerOnly
      ? `,${config.mailing.join(",")}`
      : "";
    args.push(...databaseArgs(config),
      "--set-env-vars", `HTTP_ADDR=:8080,FOODS_COOKIE_SECURE=true,FUDIA_TRUSTED_PROXY_HOPS=1,DATABASE_MAX_CONNS=${config.maxConnections},PRODUCT_IMAGE_STORAGE=gcs,PRODUCT_IMAGES_BUCKET=${config.bucket},PRODUCT_IMAGES_SIGNER=${config.identity},FCM_PROJECT_ID=${config.project}${config.conciergeURL ? `,FUDIA_CONCIERGE_URL=${config.conciergeURL}` : ""}${config.conciergeTasks ? `,CONCIERGE_CLOUD_TASKS_QUEUE=${config.conciergeTasks.queue},CONCIERGE_CLOUD_TASKS_TARGET=${config.conciergeTasks.target},CONCIERGE_CLOUD_TASKS_IDENTITY=${config.conciergeTasks.identity}` : ""}${config.live?`,LIVE_TRANSPORT=firestore,LIVE_TASKS_QUEUE=${config.live.queue},FIREBASE_PROJECT_ID=${config.live.project},FIREBASE_SERVICE_ACCOUNT=${config.live.identity},FIREBASE_WEB_API_KEY=${config.live.key},LIVE_TASKS_TARGET=${config.live.target}`:""}${projectionMode}${workerOnly}${mailing}`,
      "--remove-volume-mount", "/app/uploads/products", "--remove-volume", "product-images");
  } else {
    args.push("--set-env-vars", `FOODS_API_URL=${httpsURL(config.apiURL, "FOODS_API_URL")}${config.conciergeURL ? `,FUDIA_CONCIERGE_URL=${config.conciergeURL}` : ""}`);
  }
  return args;
}

async function smoke(url, target, version) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      if (target === "frontend") {
        const response = await fetch(`${url}/login`, {redirect: "error", signal: AbortSignal.timeout(15000)});
        if (response.status === 200) return;
      } else {
        // Liveness confirms process and version; readiness confirms the revision
        // actually reached PostgreSQL (/health/ready pings the database).
        const live = await fetch(`${url}/health`, {redirect: "error", signal: AbortSignal.timeout(15000)});
        const body = await live.json();
        if (live.status === 200 && body.status === "ok" && body.service === "foods-backend" && body.version === version) {
          const ready = await fetch(`${url}/health/ready`, {redirect: "error", signal: AbortSignal.timeout(15000)});
          const readyBody = await ready.json();
          if (ready.status === 200 && readyBody.status === "ok") return;
        }
      }
    } catch { /* Retry read-only smoke checks; never retry writes or migrations. */ }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error("La revisión candidata no pasó la prueba HTTP (incluida /health/ready); no se promueve tráfico en servicios existentes.");
}
export {smoke};

// verifySecretReferences checks that every referenced numeric version exists and
// is ENABLED before building or deploying anything. It only reads Secret
// Manager metadata (roles/secretmanager.viewer): never a payload or value.
export function verifySecretReferences(config, cloud) {
  const references = [...config.secrets.values()];
  if (config.migrationSecret) references.push(config.migrationSecret);
  if (config.databaseCA) references.push(config.databaseCA);
  for (const reference of references) {
    const [name, version] = reference.split(":");
    const metadata = cloud(["secrets", "versions", "describe", version, "--secret", name, "--format=json"], true, true);
    const state = metadata ? JSON.parse(metadata).state : "";
    if (state !== "ENABLED") {
      throw new Error(`El secreto ${name} (versión ${version}) no está disponible (${state || "no encontrado"}). Actualiza la referencia numérica; el despliegue no leyó ningún valor.`);
    }
  }
}

export function buildImage(config, run = command) {
  const args = ["build", "--platform", "linux/amd64", "-t", config.image];
  if (config.target === "backend") args.push("--build-arg", `VERSION=${config.sha.slice(0, 8)}`);
  else {
    args.push("--build-arg", `NEXT_PUBLIC_LIVE_TRANSPORT=${config.liveTransport||"firestore"}`);
    args.push("--build-arg", `NEXT_PUBLIC_MAP_PROVIDER=${config.mapProvider}`);
    if(config.chatSSEOrigin)args.push("--build-arg",`FUDIA_CHAT_SSE_ORIGIN=${config.chatSSEOrigin}`);
    if (config.mapProvider === "google") args.push("--build-arg", `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=${config.googleMapsKey}`, "--build-arg", `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=${config.googleMapsMapId}`);
    else args.push("--build-arg", `NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN=${config.mapToken}`);
  }
  args.push(config.target === "backend" ? "./foods-backend" : "./foods-admin-web");
  run("docker", args);
}

export async function deploy(config, env, run = command, check = smoke) {
  const scope = ["--project", config.project, "--region", config.region, "--quiet"];
  const gcloud = (args, capture = false, missing = false) => run("gcloud", [...args, ...scope], capture, missing);
  // Secret Manager is global: `gcloud secrets` rejects --region, so it gets project scope only.
  const globalScope = ["--project", config.project, "--quiet"];
  const gcloudGlobal = (args, capture = false, missing = false) => run("gcloud", [...args, ...globalScope], capture, missing);
  // Fail fast on stale secret references before building or touching Cloud Run.
  verifySecretReferences(config, gcloudGlobal);
  const describe = service => gcloud(["run", "services", "describe", service, "--format=json"], true, true);
  // Resolve BFF destination before publishing an image. A missing API blocks frontend deployment.
  if (config.target === "frontend" && !config.apiURL) {
    const backend = describe(config.backendService);
    if (!backend) throw new Error("Despliega el backend primero o configura FOODS_API_URL.");
    config.apiURL = httpsURL(JSON.parse(backend).status.url, "FOODS_API_URL");
  }
  const previous = describe(config.service);
  const describeRevision = name => JSON.parse(gcloud(["run", "revisions", "describe", name, "--format=json"], true));
  const liveWorker = config.live?.worker && {...config, ...config.live.worker, projectionWorkerOnly: true};
  const previousWorker = liveWorker && describe(liveWorker.service);
  const serviceConfig = preserveCapacity(config, previous && JSON.parse(previous), describeRevision);
  const workerConfig = liveWorker && preserveCapacity(liveWorker, previousWorker && JSON.parse(previousWorker), describeRevision);
  if(config.target==="backend"){
    const processor=describe(config.processorService);
    if(!processor||!JSON.parse(processor).status?.latestReadyRevisionName)throw new Error("Despliega primero fudia-image-processor y su trigger Eventarc.");
  }
  run("gcloud", ["auth", "configure-docker", config.registry, "--quiet"]);
  if (env.GCP_IMAGE_BUILT !== "true") buildImage(config, run);
  run("docker", ["push", config.image]);
  const digest = run("docker", ["image", "inspect", config.image, "--format", "{{index .RepoDigests 0}}"], true);
  if (!digest.startsWith(`${config.image.split(":")[0]}@sha256:`) || !/@sha256:[a-f0-9]{64}$/.test(digest)) {
    throw new Error("No se pudo verificar el digest publicado de la imagen.");
  }
  let uid, gid;
  if (config.target === "backend") {
    uid = run("docker", ["run", "--rm", "--entrypoint", "id", config.image, "-u"], true);
    gid = run("docker", ["run", "--rm", "--entrypoint", "id", config.image, "-g"], true);
  }
  const deployService = async (serviceConfig, exists) => {
    gcloud(serviceArgs(serviceConfig, digest, exists, uid, gid));
    const current = JSON.parse(describe(serviceConfig.service));
    const candidate = candidateRevision(current);
    if (!candidate.url) {
      throw new Error("No se pudo verificar la revisión candidata; no se promueve tráfico.");
    }
    await check(httpsURL(candidate.url, "URL candidata"), serviceConfig.target, config.sha.slice(0, 8));
    gcloud(promotionArgs(serviceConfig.service, candidate.revisionName));
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY,
      `\n### Cloud Run · ${serviceConfig.projectionWorkerOnly ? "Firestore" : serviceConfig.target}\n\nServicio: ${current.status.url}\n\nRevisión: \`${candidate.revisionName}\`\n\nImagen: \`${digest}\`\n`);
  };
  if (config.target === "backend") {
    runMigrations(config, digest, gcloud);
    if (workerConfig) await deployService(workerConfig, Boolean(previousWorker));
  }
  await deployService(serviceConfig, Boolean(previous));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = configuration(process.argv[2], process.env);
    if (process.argv[3] === "validate") console.log("Configuración GCP validada; no se crearon recursos.");
    else if (process.argv[3] === "build") buildImage(config);
    else if (process.argv[3]) throw new Error("Argumento desconocido.");
    else await deploy(config, process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Despliegue fallido.");
    process.exitCode = 1;
  }
}
