#!/usr/bin/env node
// icono-ios — writes the iPhone app's 1024 px opaque icon into its asset catalog, so no binary is committed.
// Runs before XcodeGen in the TestFlight build and in ios.yml.
//
//   node scripts/icono-ios.mjs [--salida <carpeta del appiconset>]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseArgsCLI } from "./lib/cli-args.mjs";
import { ARCHIVO_ICONO, pngDelIconoIos } from "./lib/icono-ios.mjs";

const BANDERAS = new Set(["salida"]);
const args = parseArgsCLI("icono-ios", process.argv.slice(2), new Set(), BANDERAS);
const carpeta = args.salida ?? fileURLToPath(new URL("../ios/Finco/Assets.xcassets/AppIcon.appiconset", import.meta.url));

mkdirSync(carpeta, { recursive: true });
writeFileSync(join(carpeta, ARCHIVO_ICONO), pngDelIconoIos());
console.log(`icon written: ${join(carpeta, ARCHIVO_ICONO)} (1024x1024, no alpha)`);
