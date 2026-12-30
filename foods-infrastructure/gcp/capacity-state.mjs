import {activeRelease} from "./release-state.mjs";

export const CAPACITY_LABEL = "fudia-capacity-managed";
export const REVISION_MAX = "autoscaling.knative.dev/maxScale";
export const SERVICE_MIN = "run.googleapis.com/minScale";
export const SERVICE_MAX = "run.googleapis.com/maxScale";

export function revisionSetting(revision, name) {
  return revision.spec?.containers?.[0]?.env?.find(entry => entry.name === name);
}

export function revisionCapacity(revision, needsPool) {
  const maxInstances = revision.metadata?.annotations?.[REVISION_MAX];
  const concurrency = revision.spec?.containerConcurrency;
  const maxConnections = revisionSetting(revision, "DATABASE_MAX_CONNS")?.value;
  for (const value of [maxInstances, concurrency, ...(needsPool ? [maxConnections] : [])]) {
    if (!/^[1-9]\d*$/.test(String(value))) throw new Error("La revisión no contiene límites de capacidad verificables.");
  }
  return {
    maxInstances: String(maxInstances),
    concurrency: String(concurrency),
    ...(needsPool ? {maxConnections: String(maxConnections)} : {}),
  };
}

export function preserveCapacity(config, service, describeRevision) {
  if (service?.metadata?.labels?.[CAPACITY_LABEL] !== "true") return config;
  const name = activeRelease(service);
  const revision = name && describeRevision(name);
  if (!name || revision?.metadata?.name !== name) {
    throw new Error(`No se pudo recuperar la capacidad aplicada de ${config.service}.`);
  }
  // The service label can already exist while the first candidate is being
  // verified. Only a revision serving traffic makes the profile effective.
  if (revision.metadata.labels?.[CAPACITY_LABEL] !== "true") return config;
  return {...config, ...revisionCapacity(revision, config.target === "backend"), capacityManaged: true};
}
