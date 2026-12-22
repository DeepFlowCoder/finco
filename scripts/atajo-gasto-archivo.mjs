#!/usr/bin/env node
// Escribe los tres atajos «Gasto» (`docs/atajo-gasto.md`) en <carpeta>. Sin `--firmar` deja el
// plist SIN firmar como `<Nombre>.plist`, que sólo sirve para revisarlo: el iPhone no lo importa.
// Con `--firmar` lo firma `shortcuts sign` de macOS con la identidad de iCloud de esta Mac y deja
// `<Nombre>.shortcut`, el que se manda por AirDrop. El archivo firmado lleva la identidad del
// firmante: `*.shortcut` está en `.gitignore` y no se sube.
// Modo `anyone`: Apple valida una copia en iCloud. `people-who-know-me` no deja archivo en macOS
// 15.7 (el registro dice que firmó y la herramienta borra su temporal antes de copiarlo).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { atajosGasto, plistXML } from "./lib/atajo-gasto-archivo.mjs";

const BANDERAS = new Set(["firmar"]);
const args = parseArgsCLI("atajo-gasto-archivo", process.argv.slice(2), BANDERAS, BANDERAS);
if (args._.length !== 1) {
  console.error("uso: node scripts/atajo-gasto-archivo.mjs <carpeta> [--firmar]");
  process.exit(2);
}
const carpeta = resolve(args._[0]);
mkdirSync(carpeta, { recursive: true });

if (!args.firmar) {
  for (const { nombre, atajo } of atajosGasto()) {
    const destino = join(carpeta, `${nombre}.plist`);
    writeFileSync(destino, plistXML(atajo));
    console.log(`Sin firmar (no se importa en el iPhone): ${destino}`);
  }
  process.exit(0);
}

// El plist sin firmar vive sólo mientras `shortcuts sign` lo lee.
const temporal = mkdtempSync(join(tmpdir(), "atajo-gasto-"));
try {
  for (const { nombre, atajo } of atajosGasto()) {
    const entrada = join(temporal, `${nombre}.shortcut`);
    const destino = join(carpeta, `${nombre}.shortcut`);
    writeFileSync(entrada, plistXML(atajo));
    execFileSync("shortcuts", ["sign", "--mode", "anyone", "--input", entrada, "--output", destino], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    console.log(`Firmado: ${destino}`);
  }
} catch (e) {
  const causa = e.code === "ENOENT" ? "no hay `shortcuts` (firmar sólo se puede en macOS)" : "`shortcuts sign` no firmó";
  console.error(`atajo-gasto-archivo: ${causa}.`);
  process.exitCode = 1;
} finally {
  rmSync(temporal, { recursive: true, force: true });
}
