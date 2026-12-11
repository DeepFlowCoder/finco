#!/usr/bin/env node
// empaquetar-dylibs — vuelve autónomos los programas de Homebrew que lleva finco.app: junta las
// bibliotecas que cada uno necesita (y las de éstas) en una carpeta lib/ del paquete, reescribe sus
// referencias a rutas relativas al paquete y las vuelve a firmar ad hoc (cambiar una referencia invalida
// la firma, y en Apple Silicon un binario con firma inválida no arranca).
//
// Usage: node ops/dev/empaquetar-dylibs.mjs --origen <Homebrew prefix> --bin <folder> --lib <folder> [--chip arm64|x86_64] [--copies <file>]
// The --bin folder already holds the copied programs; --lib is created. Exits 1 saying what is missing if a
// dependency cannot be resolved, and also if the program or the library is not for the requested chip.
// --copies appends "lib/<name>\t<real path>" per library, so collect-licenses knows which keg it came from.
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, chmodSync, existsSync, mkdirSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

const { values: o } = parseArgs({ options: { origen: { type: "string" }, bin: { type: "string" }, lib: { type: "string" }, chip: { type: "string", default: "arm64" }, copies: { type: "string" } }, strict: true });
if (!o.origen || !o.bin || !o.lib) { console.error("uso: empaquetar-dylibs --origen <prefijo> --bin <carpeta> --lib <carpeta> [--chip]"); process.exit(2); }

const sh = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const SISTEMA = /^(\/usr\/lib\/|\/System\/)/;

// basename → ruta real de toda biblioteca que Homebrew deja en opt/*/lib y lib/.
const indice = new Map();
for (const base of [join(o.origen, "lib"), ...(existsSync(join(o.origen, "opt")) ? readdirSync(join(o.origen, "opt")).map((d) => join(o.origen, "opt", d, "lib")) : [])]) {
  if (!existsSync(base)) continue;
  for (const f of readdirSync(base)) {
    if (!f.endsWith(".dylib")) continue;
    const real = realpathSync(join(base, f));
    indice.set(f, real);
    indice.set(basename(real), real);
  }
}

const dependencias = (archivo) =>
  sh("otool", ["-L", archivo]).split("\n").slice(1).map((l) => l.trim().split(" (")[0]).filter(Boolean).filter((d) => !SISTEMA.test(d));

function resolver(dep, de) {
  if (dep.startsWith("/") && existsSync(dep)) return realpathSync(dep);
  const real = indice.get(basename(dep));
  if (!real) throw new Error(`no encuentro ${dep} (lo pide ${de})`);
  return real;
}

function chipDe(archivo) {
  const a = sh("lipo", ["-archs", archivo]).trim().split(/\s+/);
  return a;
}

mkdirSync(o.lib, { recursive: true });
const hechos = new Set();
const pendientes = readdirSync(o.bin).map((f) => ({ ruta: join(o.bin, f), esBin: true })).filter((a) => /Mach-O/.test(sh("file", [a.ruta])));
const copiadas = new Map(); // ruta real → nombre en lib/
const nombres = new Map(); // nombre en lib/ → ruta real

for (let a; (a = pendientes.shift()); ) {
  if (hechos.has(a.ruta)) continue;
  hechos.add(a.ruta);
  const archs = chipDe(a.ruta);
  if (!archs.includes(o.chip)) throw new Error(`${a.ruta} es ${archs.join("+")}, no ${o.chip}`);
  // La primera referencia de una biblioteca es su propio nombre: se reescribe con -id, no con -change.
  const propio = a.esBin ? null : sh("otool", ["-D", a.ruta]).split("\n")[1]?.trim();
  for (const dep of dependencias(a.ruta)) {
    if (dep === propio) continue;
    const real = resolver(dep, a.ruta);
    const nombre = basename(real);
    if (nombres.has(nombre) && nombres.get(nombre) !== real) throw new Error(`dos bibliotecas distintas llamadas ${nombre}`);
    if (!copiadas.has(real)) {
      const destino = join(o.lib, nombre);
      copyFileSync(real, destino);
      chmodSync(destino, 0o755);
      copiadas.set(real, nombre);
      nombres.set(nombre, real);
      pendientes.push({ ruta: destino, esBin: false });
    }
    sh("install_name_tool", ["-change", dep, a.esBin ? `@executable_path/../lib/${nombre}` : `@loader_path/${nombre}`, a.ruta]);
  }
  if (!a.esBin) sh("install_name_tool", ["-id", `@loader_path/${basename(a.ruta)}`, a.ruta]);
  // Los rpath de Homebrew apuntan a su Cellar: en la Mac de otra persona no existen.
  const rpaths = sh("otool", ["-l", a.ruta]).split("\n").reduce((acc, l, i, ls) => {
    if (/cmd LC_RPATH/.test(l)) { const m = /path (.+) \(offset/.exec(ls[i + 2] ?? ""); if (m) acc.push(m[1]); }
    return acc;
  }, []);
  for (const r of rpaths) sh("install_name_tool", ["-delete_rpath", r, a.ruta]);
}

for (const a of hechos) sh("codesign", ["--force", "--sign", "-", a]);
if (o.copies) appendFileSync(o.copies, [...copiadas].map(([real, nombre]) => `lib/${nombre}\t${real}\n`).join(""));

let peso = 0;
for (const f of readdirSync(o.lib)) peso += statSync(join(o.lib, f)).size;
console.log(`empaquetar-dylibs: ${copiadas.size} bibliotecas, ${(peso / 1048576).toFixed(1)} MiB`);
