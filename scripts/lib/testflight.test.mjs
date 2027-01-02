import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import test from "node:test";

import { pngDelIcono } from "./icono-finanzas.mjs";
import {
  Client, Refused, finish, plan, reviewApp, tokenFromEnvironment, versionOfTag,
} from "./testflight.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keyPem = privateKey.export({ type: "pkcs8", format: "pem" });

const token = (key = keyPem, now = 1_700_000_000_000) => {
  const env = { FINCO_ASC_KEY_ID: "KID", FINCO_ASC_ISSUER_ID: "ISS", FINCO_ASC_KEY_FILE: "key.p8" };
  const real = Date.now;
  Date.now = () => now;
  try { return tokenFromEnvironment(env, () => key)(); } finally { Date.now = real; }
};

test("the token is an ES256 JWT that Apple's public half verifies, valid for ten minutes", () => {
  const jwt = token();
  const [head, body, signature] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(head, "base64url")), { alg: "ES256", kid: "KID", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(body, "base64url")), { iss: "ISS", iat: 1_700_000_000, exp: 1_700_000_600, aud: "appstoreconnect-v1" });
  assert.equal(Buffer.from(signature, "base64url").length, 64);
  assert.ok(verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
});

test("a file that is no key is refused without printing it", () => {
  assert.throws(() => token("not a key SECRET-TEXT"), (e) => e instanceof Refused && !e.message.includes("SECRET-TEXT"));
  assert.throws(() => tokenFromEnvironment({ FINCO_ASC_KEY_ID: "k" }), /FINCO_ASC_ISSUER_ID is not set/);
});

function fake(answers) {
  const seen = [];
  const fetchFn = async (url, options) => {
    seen.push({ url: String(url), options });
    const answer = answers.shift();
    return { ok: answer.status === undefined, status: answer.status ?? 200, text: async () => JSON.stringify(answer.body ?? {}) };
  };
  return { seen, client: new Client(() => "JWT", { fetchFn }) };
}

test("requests go to Apple's API only, never follow a redirect, and a path cannot change the host", async () => {
  const { seen, client } = fake([{ body: { data: [{ id: "A1" }] } }]);
  assert.equal(await client.app(), "A1");
  assert.equal(new URL(seen[0].url).host, "api.appstoreconnect.apple.com");
  assert.equal(seen[0].options.redirect, "error");
  assert.equal(seen[0].options.headers.Authorization, "Bearer JWT");
  await assert.rejects(client.call("GET", "//other.example/v1/apps"), Refused);
  await assert.rejects(client.call("GET", "/other/apps"), Refused);
  assert.equal(seen.length, 1);
});

test("an error names the status and the request, never the token or the answer", async () => {
  const { client } = fake([{ status: 401, body: { errors: ["SECRET-ANSWER"] } }]);
  await assert.rejects(client.call("GET", "/v1/apps"), (e) => /401 to GET \/v1\/apps/.test(e.message) && !/SECRET|JWT/.test(e.message));
  const offline = new Client(() => "JWT", { fetchFn: async () => { throw new Error("SECRET-HOST down"); } });
  await assert.rejects(offline.call("GET", "/v1/apps"), (e) => e instanceof Refused && !e.message.includes("SECRET"));
});

test("a missing app record says to create it once by hand", async () => {
  const { client } = fake([{ body: { data: [] } }]);
  await assert.rejects(client.app(), /create it once by hand/);
});

test("the token is minted again after eight minutes", () => {
  let now = 0, minted = 0;
  const client = new Client(() => `JWT${++minted}`, { clock: () => now });
  assert.equal(client.bearer(), "JWT1");
  now = 479_000;
  assert.equal(client.bearer(), "JWT1");
  now = 481_000;
  assert.equal(client.bearer(), "JWT2");
});

test("a tag gives the version and only vX.Y does", () => {
  assert.equal(versionOfTag("v1.13"), "1.13");
  for (const bad of ["1.13", "v1", "v1.13.1", "v1.13-prueba.1", "", undefined]) assert.throws(() => versionOfTag(bad), Refused);
});

test("the build number always rises: the version, then a third number", async () => {
  const next = async (version, numbers) =>
    (await plan(fake([{ body: { data: [{ id: "A" }] } }, { body: { data: numbers.map((n) => row(n, "2027-01-01T00:00:00Z")) } }]).client, version)).build;
  assert.equal(await next("1.13", []), "1.13");
  assert.equal(await next("1.13", ["1.13"]), "1.13.1");
  assert.equal(await next("1.13", ["1.13.1", "1.13"]), "1.13.2");
  assert.equal(await next("1.13", ["1.13.4"]), "1.13.5");
  await assert.rejects(next("1.13.1", []), Refused);
});

const row = (number, uploaded, id = number) => ({ attributes: { version: number, uploadedDate: uploaded }, id });
const DAY = 86_400_000;

test("a daily renewal builds only when the newest build is 75 days old", async () => {
  const now = Date.parse("2027-04-01T00:00:00Z");
  const at = (days) => new Date(now - days * DAY).toISOString();
  const run = (renew, rows) => plan(fake([{ body: { data: [{ id: "A" }] } }, { body: { data: rows } }]).client, "1.13", renew, now);
  assert.deepEqual(await run(undefined, [row("1.13", at(1))]), { build: "1.13.1", reason: "next" });
  assert.deepEqual(await run(75, [row("1.13", at(74))]), { build: null, reason: "newest-is-74-days-old" });
  assert.deepEqual(await run(75, [row("1.13.1", at(75)), row("1.13", at(80))]), { build: "1.13.2", reason: "newest-is-75-days-old" });
  assert.deepEqual(await run(75, []), { build: "1.13", reason: "none-yet" });
});

const group = (name, all) => ({ id: "G", attributes: { name, isInternalGroup: true, hasAccessToAllBuilds: all } });
const fast = { sleep: async () => {}, pauseMs: 0 };

test("finish waits for processing, then adds the build unless the group takes every build", async () => {
  const wait = fake([
    { body: { data: [{ id: "A" }] } }, { body: { data: [] } },
    { body: { data: [row("1.13", "x", "B1")] } }, { body: { data: { attributes: { processingState: "PROCESSING" } } } },
    { body: { data: [row("1.13", "x", "B1")] } }, { body: { data: { attributes: { processingState: "VALID" } } } },
    { body: { data: [group("Interno", false)] } }, { body: {} },
  ]);
  assert.equal(await finish(wait.client, "1.13", "1.13", fast), "Interno");
  assert.equal(wait.seen.at(-1).options.method, "POST");
  assert.deepEqual(JSON.parse(wait.seen.at(-1).options.body), { data: [{ type: "builds", id: "B1" }] });
  const automatic = fake([
    { body: { data: [{ id: "A" }] } }, { body: { data: [row("1.13", "x", "B1")] } },
    { body: { data: { attributes: { processingState: "VALID" } } } }, { body: { data: [group("Interno", true)] } },
  ]);
  await finish(automatic.client, "1.13", "1.13", fast);
  assert.equal(automatic.seen.filter((r) => r.options.method === "POST").length, 0);
});

test("finish turns tester feedback off, and says so when Apple refuses that", async () => {
  const on = { id: "G", attributes: { name: "Interno", isInternalGroup: true, hasAccessToAllBuilds: true, feedbackEnabled: true } };
  const ready = [{ body: { data: [{ id: "A" }] } }, { body: { data: [row("1.13", "x", "B1")] } }, { body: { data: { attributes: { processingState: "VALID" } } } }, { body: { data: [on] } }];
  const done = fake([...ready, { body: {} }]);
  await finish(done.client, "1.13", "1.13", fast);
  assert.equal(done.seen.at(-1).options.method, "PATCH");
  assert.deepEqual(JSON.parse(done.seen.at(-1).options.body).data.attributes, { feedbackEnabled: false });
  const said = [];
  const refused = fake([...ready, { status: 409 }]);
  assert.equal(await finish(refused.client, "1.13", "1.13", { ...fast, say: (line) => said.push(line) }), "Interno");
  assert.match(said[0], /feedback stays on for Interno/);
  const off = fake([...ready.slice(0, 3), { body: { data: [{ ...on, attributes: { ...on.attributes, feedbackEnabled: false } }] } }]);
  await finish(off.client, "1.13", "1.13", fast);
  assert.equal(off.seen.filter((r) => r.options.method === "PATCH").length, 0);
});

test("finish fails on an invalid build and on a build that never shows", async () => {
  const invalid = fake([{ body: { data: [{ id: "A" }] } }, { body: { data: [row("1.13", "x")] } }, { body: { data: { attributes: { processingState: "INVALID" } } } }]);
  await assert.rejects(finish(invalid.client, "1.13", "1.13", fast), /processed build 1.13 as INVALID/);
  let now = 0;
  const never = fake([{ body: { data: [{ id: "A" }] } }, ...Array(5).fill({ body: { data: [] } })]);
  await assert.rejects(finish(never.client, "1.13", "1.13", { ...fast, waitMs: 120_000, clock: () => (now += 60_000) }), /not processed within 2 minutes/);
});

test("the group is the one called Interno, or the only internal one", async () => {
  const other = { id: "H", attributes: { name: "Otro", isInternalGroup: true } };
  const external = { id: "X", attributes: { name: "Interno", isInternalGroup: false } };
  assert.equal((await fake([{ body: { data: [other, group("Interno"), external] } }]).client.internalGroup("A")).id, "G");
  assert.equal((await fake([{ body: { data: [other, external] } }]).client.internalGroup("A")).id, "H");
  await assert.rejects(fake([{ body: { data: [other, other, external] } }]).client.internalGroup("A"), /no internal TestFlight group/);
});

test("a built app is refused for another http rule, a test switch, a missing icon or no encryption declaration", () => {
  const info = { NSAppTransportSecurity: { NSExceptionDomains: { "ts.net": { NSIncludesSubdomains: true, NSExceptionAllowsInsecureHTTPLoads: true } } }, CFBundleIconName: "AppIcon", ITSAppUsesNonExemptEncryption: false };
  const good = { info, binary: Buffer.from("plain"), hasAssets: true };
  assert.deepEqual(reviewApp(good), []);
  assert.equal(reviewApp({ ...good, info: { ...info, NSAppTransportSecurity: { NSAllowsArbitraryLoads: true } } }).length, 1);
  assert.equal(reviewApp({ ...good, info: { ...info, NSAppTransportSecurity: { NSExceptionDomains: { "ts.net": {}, "localhost": {} } } } }).length, 1);
  assert.equal(reviewApp({ ...good, binary: Buffer.from("x -FincoUITestFoo y") }).length, 1);
  assert.equal(reviewApp({ ...good, binary: Buffer.from("_webProcessIdentifier") }).length, 1);
  assert.equal(reviewApp({ ...good, info: { ...info, CFBundleIconName: undefined } }).length, 1);
  assert.equal(reviewApp({ ...good, info: { ...info, ITSAppUsesNonExemptEncryption: undefined } }).length, 1);
  assert.equal(reviewApp({ ...good, hasAssets: false }).length, 1);
});

test("the icon is one opaque 1024 px PNG with no alpha channel, drawn the same every time", () => {
  const png = pngDelIcono(undefined, { sangrado: true, alfa: false });
  assert.equal(png.readUInt32BE(16), 1024);
  assert.equal(png.readUInt32BE(20), 1024);
  assert.equal(png[24], 8);
  assert.equal(png[25], 2, "colour type 2 is RGB: no alpha channel");
  assert.ok(png.equals(pngDelIcono(undefined, { sangrado: true, alfa: false })));
});
