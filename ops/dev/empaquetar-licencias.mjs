#!/usr/bin/env node
// empaquetar-licencias — junta en finco.app los textos de licencia de lo que lleva de terceros (Node,
// poppler, tesseract y sus bibliotecas) y escribe licencias/AVISOS.txt con la versión, la licencia y la
// dirección del código fuente de cada uno. Qué texto acompaña a quién lo decide scripts/lib/licencias-paquete.mjs.
//
// Uso: node ops/dev/empaquetar-licencias.mjs --origen <prefijo de Homebrew> --copias <archivo> --node <carpeta>
//        --version vX.Y --chip arm64|x86_64 --salida <carpeta>
// --copias trae una línea «<ruta en Resources>\t<ruta real>» por cada cosa que el paquete copió de Homebrew;
// --node es la carpeta del Node oficial descomprimido (trae LICENSE). Sale 1 y nombra lo que falta si un
// componente no tiene texto de licencia o dirección de su fuente: el dmg no se arma sin ellos.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { armarComponentes, kegDe, textoAvisos } from "../../scripts/lib/licencias-paquete.mjs";
import { REPOSITORIO } from "../../scripts/lib/actualizar-paquete.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { values: o } = parseArgs({
  options: Object.fromEntries(["origen", "copias", "node", "version", "chip", "salida"].map((k) => [k, { type: "string" }])),
  strict: true,
});
if (Object.values(o).filter(Boolean).length !== 6) {
  console.error("uso: empaquetar-licencias --origen <prefijo> --copias <archivo> --node <carpeta> --version vX.Y --chip <chip> --salida <carpeta>");
  process.exit(2);
}

const falla = (lineas) => { for (const f of lineas) console.error(`empaquetar-licencias: ${f}`); process.exit(1); };

const copias = readFileSync(o.copias, "utf8").split("\n").filter(Boolean).map((l) => {
  const [enPaquete, real] = l.split("\t");
  return { enPaquete, real };
});
const origen = o.origen.replace(/\/+$/, "");
const kegsCopiados = [...new Set(copias.map(({ real }) => kegDe(real, origen)).filter(Boolean).map((k) => `${k.formula}/${k.version}`))];

const nombres = [...new Set(kegsCopiados.map((k) => k.split("/")[0]))];
if (!nombres.length) falla([`ninguna copia de ${o.copias} viene del Cellar de ${origen}`]);
const brew = JSON.parse(execFileSync(join(origen, "bin", "brew"), ["info", "--json=v2", ...nombres], {
  encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024,
}));
const formulas = new Map(brew.formulae.map((f) => [f.name, f]));

const kegs = new Map(kegsCopiados.map((k) => {
  const dir = join(origen, "Cellar", k);
  if (!existsSync(dir)) return [k, null];
  const sbom = join(dir, "sbom.spdx.json");
  return [k, {
    archivos: readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
    sbom: existsSync(sbom) ? JSON.parse(readFileSync(sbom, "utf8")) : null,
  }];
}));

const { componentes, faltas } = armarComponentes({ origen, copias, formulas, kegs });
const nodeLicencia = join(o.node, "LICENSE");
const nodeVersion = /^node-v(\d+\.\d+\.\d+)-darwin-/.exec(basename(o.node))?.[1];
if (!existsSync(nodeLicencia)) faltas.push(`Node: no está ${nodeLicencia}`);
if (!nodeVersion) faltas.push(`Node: no sé su versión por el nombre de ${o.node}`);
if (!componentes.some((c) => c.formula === "poppler")) faltas.push("el paquete no lleva poppler: ¿cambió de dónde salen pdftotext y compañía?");
if (faltas.length) falla(faltas);

const copiar = (desde, carpeta, nombre = basename(desde)) => {
  if (!existsSync(desde)) falla([`no está ${desde}`]);
  mkdirSync(join(o.salida, carpeta), { recursive: true });
  copyFileSync(desde, join(o.salida, carpeta, nombre));
};
copiar(join(RAIZ, "LICENSE"), "finco");
copiar(join(RAIZ, "NOTICE"), "finco");
copiar(nodeLicencia, "node");
for (const c of componentes) {
  for (const l of c.licencias) {
    copiar(l.desde === "keg" ? join(origen, "Cellar", c.formula, c.version, l.ruta) : join(RAIZ, l.ruta), c.formula, l.nombre);
  }
}
const avisos = textoAvisos({ version: o.version, chip: o.chip, repositorio: REPOSITORIO, node: { version: nodeVersion }, componentes });
writeFileSync(join(o.salida, "AVISOS.txt"), avisos);
console.log(`empaquetar-licencias: ${componentes.length + 2} componentes, ${componentes.reduce((n, c) => n + c.licencias.length, 3)} textos de licencia`);
