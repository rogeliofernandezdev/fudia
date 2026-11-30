import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {instancePatchArgs, loadPolicy, patchCommand, validatePolicy} from "../gcp/cloudsql-backup.mjs";

const policyPath = new URL("../gcp/cloudsql-backup.policy.json", import.meta.url);

test("the shipped policy declares daily backups and PITR for every environment", () => {
  const policy = loadPolicy();
  assert.deepEqual(Object.keys(policy.environments), ["dev", "staging", "production"]);
  for (const entry of Object.values(policy.environments)) {
    assert.equal(entry.automatedBackups.enabled, true);
    assert.equal(entry.pointInTimeRecovery.enabled, true);
    assert.ok(entry.automatedBackups.retentionDays >= entry.pointInTimeRecovery.transactionLogRetentionDays);
    assert.match(entry.automatedBackups.startTime, /^([01]\d|2[0-3]):[0-5]\d$/);
  }
  assert.equal(policy.environments.production.automatedBackups.retentionDays, 30);
  const raw = readFileSync(policyPath, "utf8");
  assert.ok(!raw.includes("postgres://"), "the policy must not contain credentials");
  assert.ok(!/password|secret|token/i.test(raw), "the policy must not name secret values");
});

test("invalid backup and PITR policies are rejected", () => {
  const policy = loadPolicy();
  const edit = (environment, change) => validatePolicy({
    ...policy,
    environments: {...policy.environments, [environment]: {...policy.environments[environment], ...change}},
  });
  assert.throws(() => edit("dev", {pointInTimeRecovery: {enabled: false, transactionLogRetentionDays: 7}}), /PITR/);
  assert.throws(() => edit("dev", {automatedBackups: {enabled: false, startTime: "04:00", retentionDays: 7, location: "same-region"}}), /backups automáticos/);
  assert.throws(() => edit("dev", {automatedBackups: {enabled: true, startTime: "25:00", retentionDays: 7, location: "same-region"}}), /startTime/);
  assert.throws(() => edit("dev", {automatedBackups: {enabled: true, startTime: "04:00", retentionDays: 0, location: "same-region"}}), /retentionDays/);
  assert.throws(() => edit("dev", {automatedBackups: {enabled: true, startTime: "04:00", retentionDays: 400, location: "same-region"}}), /retentionDays/);
  assert.throws(() => edit("dev", {pointInTimeRecovery: {enabled: true, transactionLogRetentionDays: 8}}), /transactionLogRetentionDays/);
  // Logs cannot outlive the backups that anchor PITR.
  assert.throws(() => edit("staging", {
    automatedBackups: {enabled: true, startTime: "04:00", retentionDays: 3, location: "same-region"},
    pointInTimeRecovery: {enabled: true, transactionLogRetentionDays: 7},
  }), /cubrir/);
  assert.throws(() => edit("staging", {automatedBackups: {enabled: true, startTime: "04:00", retentionDays: 7, location: "us"}}), /misma región/);
  assert.throws(() => validatePolicy({...policy, environments: {...policy.environments, production: undefined}}), /production/);
  assert.throws(() => validatePolicy({...policy, provider: "other"}), /proveedor/);
  assert.throws(() => validatePolicy({...policy, timezone: ""}), /zona horaria/);
  const withoutVerification = JSON.parse(JSON.stringify(policy));
  delete withoutVerification.restore.verificationCommand;
  assert.throws(() => validatePolicy(withoutVerification), /verify-restore/);
});

test("the policy translates to a single operator-run patch command per environment", () => {
  const policy = loadPolicy();
  const args = instancePatchArgs(policy, "production", "foods-postgres-prod");
  assert.deepEqual(args, ["sql", "instances", "patch", "foods-postgres-prod",
    "--backup-start-time", "03:00",
    "--retained-backups-count", "30",
    "--enable-point-in-time-recovery",
    "--retained-transaction-log-days", "7"]);
  const command = patchCommand(policy, "dev", "foods-postgres-dev");
  assert.match(command, /^gcloud sql instances patch foods-postgres-dev --backup-start-time 04:00 --retained-backups-count 7 --enable-point-in-time-recovery --retained-transaction-log-days 7$/);
  assert.throws(() => instancePatchArgs(policy, "sandbox", "foods-postgres"), /no está declarado/);
  assert.throws(() => instancePatchArgs(policy, "dev", "foods;echo"), /instancia/);
  // The module never executes gcloud by itself: importing it has no side effects
  // and patchCommand only prints the operator command.
  assert.ok(patchCommand(policy, "dev", "foods-postgres-dev").startsWith("gcloud"));
});
