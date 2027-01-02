#!/usr/bin/env node
// icono-ios — writes the iPhone app's 1024 px opaque icon into its asset catalog, so no binary is committed.
// It is the one drawing of scripts/lib/icono-finanzas.mjs, full bleed (iOS rounds the corners itself) and without an
// alpha channel, which App Store Connect refuses (ITMS-90717). Runs before XcodeGen in the TestFlight build and in ios.yml.
//
//   node scripts/icono-ios.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { pngDelIcono } from "./lib/icono-finanzas.mjs";

const BANDERAS = new Set();
parseArgsCLI("icono-ios", process.argv.slice(2), new Set(), BANDERAS);
const carpeta = fileURLToPath(new URL("../ios/Finco/Assets.xcassets/AppIcon.appiconset", import.meta.url));
const archivo = join(carpeta, "icon-1024.png");

mkdirSync(carpeta, { recursive: true });
writeFileSync(archivo, pngDelIcono(undefined, { sangrado: true, alfa: false }));
console.log(`icon written: ${archivo} (1024x1024, no alpha)`);
