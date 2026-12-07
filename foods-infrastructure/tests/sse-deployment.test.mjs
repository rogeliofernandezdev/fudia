import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {configuration, serviceArgs} from "../gcp/deploy.mjs";
import {conciergeConfiguration, httpArgs} from "../gcp/concierge-deploy.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const base = JSON.parse(read("../gcp/gcp-dev.variables.example.json"));
const concierge = JSON.parse(read("../gcp/concierge-dev.variables.example.json"));
const apiURL = "https://api.example.test";
const env = {...base, ...concierge,
  GCP_DATABASE_READY: "true", FOODS_API_URL: apiURL,
  GCP_BACKEND_SECRETS: `${base.GCP_BACKEND_SECRETS},FUDIA_CONCIERGE_API_KEY=concierge-api-key-fudia-dev:1`,
  WHATSAPP_PHONE_ID: "123456", WHATSAPP_GRAPH_VERSION: "v26.0",
  GITHUB_SHA: "a".repeat(40), GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1"};

function timeoutSeconds(args) {
  assert.equal(args.filter(arg => arg === "--timeout").length, 1);
  const value = args[args.indexOf("--timeout") + 1];
  assert.match(value, /^\d+s$/);
  return Number.parseInt(value, 10);
}

function sourceNumber(path, pattern) {
  const match = read(path).match(pattern);
  assert.ok(match, `SSE duration not found in ${path}`);
  return Number(match[1]);
}

test("API and frontend timeouts leave room for the administrative SSE stream to renew", () => {
  const streamSeconds = 60 * sourceNumber("../../foods-backend/internal/platform/realtime/sse.go", /maxDuration = (\d+) \* time\.Minute/);
  const api = timeoutSeconds(serviceArgs(configuration("backend", env), "image@sha256:digest", true));
  const frontend = timeoutSeconds(serviceArgs(configuration("frontend", env), "image@sha256:digest", true));
  assert.ok(api >= streamSeconds + 60, "Cloud Run must not interrupt the API stream before its own renewal");
  assert.ok(frontend >= api, "the BFF must allow the upstream stream to finish");
  assert.ok(frontend <= 3600, "stay within the Cloud Run request timeout limit");
});

test("Concierge and frontend timeouts leave room for the public chat SSE stream to renew", () => {
  const streamSeconds = sourceNumber("../../fudia-concierge/src/api/web_chat.py", /^EVENTS_MAX_SECONDS = (\d+)(?:\.\d+)?\r?$/m);
  const conciergeHTTP = timeoutSeconds(httpArgs(conciergeConfiguration(env), "image@sha256:digest", apiURL, true));
  const frontend = timeoutSeconds(serviceArgs(configuration("frontend", env), "image@sha256:digest", true));
  assert.ok(conciergeHTTP >= streamSeconds + 60, "Cloud Run must not interrupt the chat stream before its own renewal");
  assert.ok(frontend >= conciergeHTTP, "the public chat BFF must allow the upstream stream to finish");
  assert.ok(conciergeHTTP <= 3600, "stay within the Cloud Run request timeout limit");
});
