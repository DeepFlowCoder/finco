// instalador-lista — qué archivos del repo viajan dentro de finco.app (el código que el primer
// arranque copia a la carpeta de uso) y cuáles no.
//
// Es una LISTA BLANCA por raíces, no un «todo menos»: un archivo nuevo en una carpeta de
// desarrollo (receipts/, specs/, tests/, docs/…) no entra por descuido. Dentro de las raíces de
// código se quitan las pruebas, los guiones que sólo existen para desarrollar o publicar y los
// que necesitan un checkout de git. Puro: recibe rutas y textos, no toca disco.
//
// Uso: node scripts/lib/instalador-lista.mjs   → una ruta por línea, de `git ls-files`.
import { posix } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Carpetas y archivos de la raíz del repo que son código de uso. */
export const RAICES = ["scripts/", "db/", "ops/", "onboarding/", "releases/"];
export const ARCHIVOS_RAIZ = ["perfiles.json", "taxonomy.json"];

// Sólo existen para desarrollar, auditar o publicar: leen recibos y specs, miden la suite, arman
// versiones o dibujan el icono del paquete. `crear-libro` y `onboarding-formulario` NO están acá.
const SOLO_DESARROLLO = new Set([
  "scripts/recibo.mjs", "scripts/version.mjs", "scripts/etiquetar.mjs", "scripts/tandas.mjs",
  "scripts/migracion.mjs", "scripts/self-audit.mjs", "scripts/self-audit-cron.sh",
  "scripts/re-veredicto.mjs", "scripts/regresion-estados.mjs", "scripts/privacy-gate.mjs",
  "scripts/sondeo-credito.mjs", "scripts/sondeo-transferencias.mjs", "scripts/oraculo-csv.mjs",
  "scripts/icono-finanzas.mjs", "scripts/carpeta-de-uso.mjs",
  "scripts/verificar-tarjeta.sh.MOVIDO.md",
  "scripts/lib/registro-recibos.mjs", "scripts/lib/registro-disco.mjs", "scripts/lib/sdd-veredicto.mjs",
  "scripts/lib/tandas.mjs", "scripts/lib/tope-lineas.mjs", "scripts/lib/fronteras.mjs", "scripts/lib/canary-cargado.mjs",
  "scripts/lib/recibos-heredados.mjs", "scripts/lib/instalador-lista.mjs", "scripts/lib/licencias-paquete.mjs",
  // Necesitan un checkout de git de la carpeta de trabajo: el paquete no lo tiene.
  "ops/instalar-icono.sh", "ops/carpeta-de-uso.sh", "ops/canary.sh",
  "ops/com.finanzas-control.self-audit.plist.plantilla",
]);

/** ¿Esta ruta del repo (con `/`) entra al paquete? */
export function entraAlPaquete(ruta) {
  if (ARCHIVOS_RAIZ.includes(ruta)) return true;
  if (!RAICES.some((r) => ruta.startsWith(r))) return false;
  if (ruta.startsWith("ops/dev/") || ruta.startsWith("scripts/ventana-mac/")) return false;
  if (/\.test\.mjs$/.test(ruta)) return false;
  return !SOLO_DESARROLLO.has(ruta);
}

const RE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

/**
 * Los imports relativos de un módulo del paquete que apuntan a un archivo que NO entró: el
 * paquete arrancaría hasta ese import y moriría ahí.
 * @param {{ruta:string, texto:string}[]} archivos  los del paquete, con su texto
 * @param {string[]} repo  todas las rutas del repo
 */
export function importsRotos(archivos, repo) {
  const dentro = new Set(archivos.map((a) => a.ruta));
  const existe = new Set(repo);
  const rotos = [];
  for (const { ruta, texto } of archivos) {
    if (!ruta.endsWith(".mjs")) continue;
    for (const m of texto.matchAll(RE_IMPORT)) {
      const destino = posix.join(posix.dirname(ruta), m[1]);
      // Un módulo que nombra uno inexistente en una cadena o un comentario no lo importa de verdad.
      if (!existe.has(destino)) continue;
      if (!dentro.has(destino)) rotos.push({ ruta, destino });
    }
  }
  return rotos;
}

export function listaDelPaquete(repo) {
  return repo.filter(entraAlPaquete).sort();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const repo = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter(Boolean);
  process.stdout.write(listaDelPaquete(repo).join("\n") + "\n");
}
