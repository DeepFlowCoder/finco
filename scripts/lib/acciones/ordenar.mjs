// acciones/ordenar — vaciar la bandeja: cada PDF a la carpeta de su banco, como acto de clase B
// (SPEC-app-local§2-§4, PR 6).
//
// Esto MUEVE documentos, y ahí la única autoridad sobre qué va adónde es `scripts/ordenar-estados.mjs`
// (`clasificar`, `rutaDeArchivo`, `nombreLibre`; mueve, no copia ni borra, y nunca pisa). Importar sus
// jueces acá para reorquestarlos sería la segunda definición del viaje. Esta acción sólo corre el CLI
// por `correr` y lee su acuse JSON (`--json`: una línea por stdout; nombres de archivo, carpetas,
// perfiles y motivos, ni una línea del documento):
//
//   · `ver(entrada)`              — `ordenar-estados --dry-run --json` (= `sh ops/ordenar.sh ver`).
//   · `simular(entrada)`          — lo mismo, más la HUELLA de cada PDF de la bandeja: el TOKEN firma lo
//     que se vio (qué va adónde, con qué nombre) y los bytes de cada archivo que se movería.
//   · `aplicar(plan, {token})`    — compara el token (distinto ⇒ `simulacion-caducada`), vuelve a medir
//     la huella de cada PDF (si cambió o ya no está ⇒ `simulacion-caducada`) y corre
//     `ordenar-estados --json` sin `--dry-run` (= `sh ops/ordenar.sh`). Qué se mueve lo decide el hijo.
//
// VENTANA DECLARADA: la del instante entre volver a medir y que el hijo mueva (la de `aplicar`).
// Nada de lo que corre acá se imprime: el acuse vuelve como dato.

import { existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { correr } from "../verificar-receptor.mjs";
import { shaDeArchivo } from "./json-privado.mjs";
import { armarPlan, negativa } from "./comun.mjs";
import { glosaDePendiente } from "../clasificar-estado.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_ORDENAR = join(RAIZ, "scripts", "ordenar-estados.mjs");
// Clasificar lee la capa de texto de cada PDF de la bandeja (y de los Amex ya archivados): segundos.
export const ESPERA_ORDENAR_MS = 120000;

/** La carpeta de los estados de la raíz que se pide (la del repo, si no se nombra otra). */
const estadosDe = (entrada = {}) => rutaHogar("data/estados_cuenta", entrada.raiz ?? RAIZ);

/**
 * Los argumentos del hijo: los MISMOS de `ops/ordenar.sh` más `--json` (y la raíz, si es otra). Con
 * `entrada.solo` (I4: el lote recién elegido), el viaje se restringe a esos nombres de la bandeja.
 */
export function argumentosDeOrdenar(entrada = {}, { dryRun = false } = {}) {
  return [
    CLI_ORDENAR, "--json", ...(dryRun ? ["--dry-run"] : []),
    ...(entrada.raiz ? ["--raiz", estadosDe(entrada)] : []),
    ...(entrada.solo ?? []).flatMap((a) => ["--solo", String(a)]),
    ...(entrada.cuenta ? ["--cuenta", entrada.cuenta] : []),
  ];
}

/** El acuse del hijo: UNA línea JSON por stdout (sale 0 o 1: 1 = quedaron pendientes, no un error). */
export function acuseDeOrdenar(r) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  const lineas = String(r?.stdout ?? "").trim().split("\n").filter(Boolean);
  let dato = null;
  if (lineas.length === 1) { try { dato = JSON.parse(lineas[0]); } catch { dato = null; } }
  if (!dato || typeof dato !== "object" || dato.version !== 1 || typeof dato.ok !== "boolean") {
    return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  }
  if (!dato.ok) return negativa("ordenar-rechazo", { detalle: dato.motivo ?? null });
  if (!Array.isArray(dato.clasificados) || !Array.isArray(dato.pendientes)) return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  // Por qué se queda cada uno, con la MISMA glosa que imprime la terminal (`glosaDePendiente`).
  return { ok: true, dato: { ...dato, pendientes: dato.pendientes.map((p) => ({ ...p, glosa: glosaDePendiente(p) })) } };
}

/** La bandeja nace con el primer PDF recibido: un hogar que no recibió ninguno no la tiene, y eso es una bandeja vacía, no un fallo. */
export const hayBandeja = (entrada = {}) => existsSync(join(estadosDe(entrada), "_bandeja"));

/** VER: qué haría el viaje, sin mover nada. */
export async function ver(entrada = {}, ejecutar = correr) {
  return acuseDeOrdenar(await ejecutar(argumentosDeOrdenar(entrada, { dryRun: true }), { esperaMs: ESPERA_ORDENAR_MS }));
}

/**
 * La huella de cada PDF que el hijo nombró, leída de SU bandeja. El nombre viene del hijo, que lo leyó
 * con `readdirSync`: igual se exige que sea un nombre suelto (sin `/` ni `..`), o no se mide nada.
 */
function huellasDeBandeja(entrada, dato) {
  const bandeja = join(estadosDe(entrada), "_bandeja");
  const out = {};
  for (const x of [...dato.clasificados, ...dato.pendientes]) {
    const a = String(x?.archivo ?? "");
    if (!a || a !== basename(a) || a === "." || a === "..") return null;
    out[a] = shaDeArchivo(join(bandeja, a));
  }
  return out;
}

/** SIMULAR: lo que se movería, con su token. Sin nada que mover no hay plan (ni botón). */
export async function simular(entrada = {}, ejecutar = correr) {
  const r = await ver(entrada, ejecutar);
  if (!r.ok) return r;
  if (!r.dato.clasificados.length) return negativa("nada-que-mover", { dato: r.dato });
  const shas = huellasDeBandeja(entrada, r.dato);
  if (!shas) return negativa("acuse-ilegible");
  return armarPlan({
    accion: "ordenar.mover",
    firma: { clasificados: r.dato.clasificados, pendientes: r.dato.pendientes, shas },
    entrada, shas, dato: r.dato,
  });
}

/** APLICAR: con el token de lo simulado, y sólo si cada PDF sigue siendo el que se vio. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || plan.accion !== "ordenar.mover" || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const bandeja = join(estadosDe(plan.entrada), "_bandeja");
  for (const [archivo, sha] of Object.entries(plan.shas ?? {})) {
    if (shaDeArchivo(join(bandeja, archivo)) !== sha) return negativa("simulacion-caducada", { archivo });
  }
  const r = acuseDeOrdenar(await ejecutar(argumentosDeOrdenar(plan.entrada, { dryRun: false }), { esperaMs: ESPERA_ORDENAR_MS }));
  if (!r.ok) return r;
  return { ok: true, acuse: r.dato };
}

export const ordenar = Object.freeze({ ver, simular, aplicar });
