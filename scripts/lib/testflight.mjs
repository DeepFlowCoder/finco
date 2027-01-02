// The App Store Connect side of shipping finco's iPhone app to TestFlight (scripts/testflight.mjs, ops/dev/testflight).
//
// No npm package and one host: the requests go to api.appstoreconnect.apple.com and nowhere else, signed with an
// ES256 token from node:crypto. The key reaches this code as the path of the .p8 file; it is never printed, and every
// message a caller can see is a fixed sentence, a version, a build number or a status code, never a response body.

import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const BUNDLE_ID = "io.github.deepflowcoder.finco";
const API_HOST = "api.appstoreconnect.apple.com";
const INTERNAL_GROUP = "Interno";
// TestFlight keeps a build 90 days; a renewal is due once the newest build of the version is this old.
export const RENEW_AFTER_DAYS = 75;

/** A plain reason that is safe to print. */
export class Refused extends Error {}

const b64url = (buffer) => Buffer.from(buffer).toString("base64url");

/** The JWT App Store Connect wants: ES256, valid 10 minutes (Apple refuses more than 20). */
function makeToken({ keyId, issuerId, keyPem, now = Date.now() }) {
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: issuerId, iat, exp: iat + 600, aud: "appstoreconnect-v1" }));
  let signature;
  try {
    signature = sign("sha256", Buffer.from(`${head}.${body}`), { key: createPrivateKey(keyPem), dsaEncoding: "ieee-p1363" });
  } catch {
    throw new Refused("the key file could not sign (is it the .p8 of an API key?)");
  }
  return `${head}.${body}.${b64url(signature)}`;
}

/** The token of the environment's key, read from the file the caller wrote it to. */
export function tokenFromEnvironment(env = process.env, read = readFileSync) {
  const missing = ["FINCO_ASC_KEY_ID", "FINCO_ASC_ISSUER_ID", "FINCO_ASC_KEY_FILE"].filter((name) => !env[name]);
  if (missing.length) throw new Refused(`${missing[0]} is not set`);
  return () =>
    makeToken({ keyId: env.FINCO_ASC_KEY_ID, issuerId: env.FINCO_ASC_ISSUER_ID, keyPem: read(env.FINCO_ASC_KEY_FILE, "utf8") });
}

export class Client {
  /** `fetchFn` is fetch, replaced in tests; `clock` is milliseconds. */
  constructor(makeBearer, { fetchFn = fetch, clock = Date.now } = {}) {
    Object.assign(this, { makeBearer, fetchFn, clock, jwt: null, minted: 0 });
  }

  bearer() {
    // A token lives 10 minutes and processing a build can take 30: one is minted again after 8.
    if (this.jwt === null || this.clock() - this.minted > 480_000) {
      this.jwt = this.makeBearer();
      this.minted = this.clock();
    }
    return this.jwt;
  }

  async call(method, path, query, body) {
    const url = new URL(`https://${API_HOST}${path}`);
    // The host is fixed above and only /v1/ paths are sent to it; a path such as "//other.example" is refused here.
    if (!path.startsWith("/v1/")) throw new Refused(`${method} ${path} is not an App Store Connect path`);
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value);
    let reply;
    try {
      reply = await this.fetchFn(url, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${this.bearer()}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Refused(`App Store Connect did not answer ${method} ${path}`);
    }
    if (!reply.ok) throw new Refused(`App Store Connect answered ${reply.status} to ${method} ${path}`);
    const text = await reply.text();
    return text ? JSON.parse(text) : {};
  }

  async app() {
    const { data } = await this.call("GET", "/v1/apps", { "filter[bundleId]": BUNDLE_ID });
    if (!data.length) throw new Refused(`there is no app record for ${BUNDLE_ID} in App Store Connect: create it once by hand`);
    return data[0].id;
  }

  /** Each build of one marketing version, newest first: {number, uploaded, id}. */
  async builds(appId, version) {
    const { data } = await this.call("GET", "/v1/builds", {
      "filter[app]": appId,
      "filter[preReleaseVersion.version]": version,
      sort: "-uploadedDate",
      limit: "200",
    });
    return data.map((row) => ({ number: row.attributes.version, uploaded: row.attributes.uploadedDate, id: row.id }));
  }

  async internalGroup(appId) {
    const { data } = await this.call("GET", `/v1/apps/${appId}/betaGroups`, { limit: "200" });
    const internal = data.filter((group) => group.attributes.isInternalGroup);
    const named = internal.filter((group) => group.attributes.name === INTERNAL_GROUP);
    if (named.length) return named[0];
    if (internal.length === 1) return internal[0];
    throw new Refused(`there is no internal TestFlight group called ${INTERNAL_GROUP}, and not exactly one other`);
  }

  addToGroup(groupId, buildId) {
    return this.call("POST", `/v1/betaGroups/${groupId}/relationships/builds`, undefined, { data: [{ type: "builds", id: buildId }] });
  }

  turnFeedbackOff(groupId) {
    return this.call("PATCH", `/v1/betaGroups/${groupId}`, undefined, { data: { type: "betaGroups", id: groupId, attributes: { feedbackEnabled: false } } });
  }

  async processingState(buildId) {
    return (await this.call("GET", `/v1/builds/${buildId}`)).data.attributes.processingState;
  }
}

/** finco's version of a release tag: v1.13 -> 1.13. Only vX.Y releases exist (releases/README.md). */
export function versionOfTag(tag) {
  const found = /^v(\d+\.\d+)$/.exec(tag ?? "");
  if (!found) throw new Refused(`${tag} is not a version tag (vX.Y)`);
  return found[1];
}

const numeric = (number) => number.split(".").map(Number);
function compare(a, b) {
  const [x, y] = [numeric(a), numeric(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/**
 * The CFBundleVersion of a build: the version itself for the first upload, then a third number that rises
 * (1.13, 1.13.1, 1.13.2), because iOS takes one to three integers and a build number must keep rising.
 */
function buildNumber(version, rebuild = 0) {
  if (!/^\d+\.\d+$/.test(version)) throw new Refused(`${version} has no iPhone build: only vX.Y versions go to TestFlight`);
  return rebuild === 0 ? version : `${version}.${rebuild}`;
}

/** The number to upload given those the version already has: always above every one of them. */
function nextBuild(version, existing) {
  let rebuild = 0;
  while (existing.some((number) => compare(buildNumber(version, rebuild), number) <= 0)) rebuild += 1;
  return buildNumber(version, rebuild);
}

const ageDays = (uploaded, now) => (now - Date.parse(uploaded)) / 86_400_000;

/** {build, reason}: build is null when `renewAfter` is given and the newest build is younger than that. */
export async function plan(client, version, renewAfter, now = Date.now()) {
  const builds = await client.builds(await client.app(), version);
  const build = nextBuild(version, builds.map((row) => row.number));
  if (renewAfter === undefined) return { build, reason: "next" };
  if (!builds.length) return { build, reason: "none-yet" };
  const age = Math.floor(ageDays(builds[0].uploaded, now));
  return age >= renewAfter ? { build, reason: `newest-is-${age}-days-old` } : { build: null, reason: `newest-is-${age}-days-old` };
}

/** Waits for Apple to process the uploaded build, then puts it in the internal group. Returns the group's name. */
export async function finish(client, version, number, { say = console.log, waitMs = 1_800_000, pauseMs = 30_000, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), clock = Date.now } = {}) {
  const appId = await client.app();
  const deadline = clock() + waitMs;
  let found;
  for (;;) {
    found = (await client.builds(appId, version)).find((row) => row.number === number);
    if (found) {
      const state = await client.processingState(found.id);
      if (state === "VALID") break;
      if (state === "FAILED" || state === "INVALID") throw new Refused(`Apple processed build ${number} as ${state}`);
    }
    if (clock() >= deadline) throw new Refused(`build ${number} was not processed within ${Math.floor(waitMs / 60_000)} minutes`);
    await sleep(pauseMs);
  }
  const group = await client.internalGroup(appId);
  // A group with automatic distribution gets every build from Apple, which refuses a second add.
  if (!group.attributes.hasAccessToAllBuilds) await client.addToGroup(group.id, found.id);
  // Tester feedback is a screenshot sent to Apple: it is turned off when the group has it on, and if Apple refuses that
  // for an internal group the upload still stands and the run says so.
  if (group.attributes.feedbackEnabled) {
    try {
      await client.turnFeedbackOff(group.id);
    } catch (error) {
      say(`tester feedback stays on for ${group.attributes.name}: ${error.message}`);
    }
  }
  return group.attributes.name;
}

const ONLY_TS_NET = { NSExceptionDomains: { "ts.net": { NSIncludesSubdomains: true, NSExceptionAllowsInsecureHTTPLoads: true } } };

/**
 * What stops a built app before it reaches TestFlight: an App Transport Security rule other than plain http to ts.net
 * names, a test switch in the binary, a missing icon, no export-compliance declaration. `info` is the app's Info.plist as JSON, `binary` its executable.
 */
export function reviewApp({ info, binary, hasAssets }) {
  const problems = [];
  if (!isDeepStrictEqual(info.NSAppTransportSecurity, ONLY_TS_NET)) {
    problems.push("App Transport Security is not the one plain-http exception for ts.net names");
  }
  for (const word of ["-FincoUITest", "_webProcessIdentifier"]) {
    if (binary.includes(word)) problems.push(`the binary carries the test build's ${word}`);
  }
  if (info.ITSAppUsesNonExemptEncryption !== false) problems.push("the app does not declare ITSAppUsesNonExemptEncryption = NO, so every build waits as Missing Compliance");
  if (info.CFBundleIconName !== "AppIcon") problems.push("the app names no AppIcon");
  if (!hasAssets) problems.push("the app carries no compiled asset catalog");
  return problems;
}
