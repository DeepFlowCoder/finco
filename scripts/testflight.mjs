#!/usr/bin/env node
// testflight — the App Store Connect steps of shipping the iPhone app (docs/iphone.md, «TestFlight»).
//
//   node scripts/testflight.mjs version v1.13
//   node scripts/testflight.mjs check
//   node scripts/testflight.mjs plan --version 1.13 [--renew]
//   node scripts/testflight.mjs finish --version 1.13 --build 1.13
//   node scripts/testflight.mjs bundle <Finco.app>
//
// The key arrives as FINCO_ASC_KEY_ID, FINCO_ASC_ISSUER_ID and FINCO_ASC_KEY_FILE (the .p8's path) and is never
// printed. Only `bundle` runs without it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { Client, RENEW_AFTER_DAYS, Refused, finish, plan, reviewApp, tokenFromEnvironment, versionOfTag } from "./lib/testflight.mjs";

const BANDERAS = new Set(["version", "build", "renew"]);
const args = parseArgsCLI("testflight", process.argv.slice(2), new Set(["renew"]), BANDERAS);
const [command, target] = args._;

function bundle(app) {
  const info = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", join(app, "Info.plist")], { encoding: "utf8" }));
  const binary = readFileSync(join(app, info.CFBundleExecutable ?? "Finco"));
  const problems = reviewApp({ info, binary, hasAssets: existsSync(join(app, "Assets.car")) });
  for (const problem of problems) console.error(problem);
  if (!problems.length) console.log("Release app: one ts.net http exception, no test switch, icon present");
  return problems.length ? 1 : 0;
}

async function main() {
  if (command === "bundle") {
    if (!target) throw new Refused("usage: testflight bundle <Finco.app>");
    return bundle(target);
  }
  if (command === "version") {
    console.log(versionOfTag(target));
    return 0;
  }
  const client = new Client(tokenFromEnvironment());
  if (command === "check") {
    await client.app();
    console.log("works: the key opens App Store Connect and the app record exists");
  } else if (command === "plan") {
    if (!args.version) throw new Refused("plan needs --version");
    const { build, reason } = await plan(client, args.version, args.renew ? RENEW_AFTER_DAYS : undefined);
    console.log(`build=${build ?? ""}`);
    console.log(`reason=${reason}`);
  } else if (command === "finish") {
    if (!args.version || !args.build) throw new Refused("finish needs --version and --build");
    console.log(`added to ${await finish(client, args.version, args.build)}`);
  } else {
    throw new Refused("usage: testflight version | check | plan | finish | bundle");
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  // `check` answers in the form a person reads in the run's log; the others fail the step with the reason.
  if (command === "check") console.log(`does not work: ${error.message}`);
  else console.error(error.message);
  process.exitCode = 1;
}
