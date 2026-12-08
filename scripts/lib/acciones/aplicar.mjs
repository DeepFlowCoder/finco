// acciones/aplicar — que el LEDGER use las reglas y los overrides: `categorizar` como HIJO
// (SPEC-app-local§2 y §3, clase B; PR 1).
//
// Esto escribe el LEDGER (la capa `categorizacion`), y ahí la única autoridad sobre los bytes es
// `scripts/categorizar.mjs`: corre `exigirEscrituraSegura` + `migrate`, compone las cuatro capas y se
// planta ante un override a una categoría inexistente o un archivo local inválido. Importar sus
// jueces acá para reorquestarlos sería la segunda definición del acto. Por eso esta acción NO
// compone nada: corre el CLI por `correr` (`execFile` asíncrono con techo y `SIGKILL`, el de «Los
// Huecos») y lee su acuse JSON (`--json`, una línea por stdout, leak-safe: conteos y porcentajes).
//
//   · `simular(rutas)`   — `categorizar --json --dry-run` (= `sh ops/categorias.sh probar`): el
//     acuse de lo que quedaría, y el TOKEN = la huella de ese acuse más la de TODO lo que el hijo lee
//     para producirlo (`INSUMOS`: tus reglas, tus correcciones, la taxonomía y el ledger, byte a byte).
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`), vuelve a medir
//     esos insumos (si cambiaron desde la simulación ⇒ `simulacion-caducada`) y corre
//     `categorizar --json` (= `sh ops/categorias.sh aplicar`). Lo que el hijo escribe lo decide él.
//     Con `rutas.aplicado`, el hijo además registra la huella de lo aplicado (`--aplicado`, D9; recibo
//     0335): es el MISMO registro que deja la terminal, y lo escribe el hijo, no esta acción.
//
// VENTANA DECLARADA: lo que queda abierto es el instante entre volver a medir y que el hijo abra el
// ledger para escribir; la ventana HUMANA (lo que el capitán vio contra lo que hay, ledger incluido)
// se cierra con el token.
//
// `--dry-run` NO ESCRIBE FILAS, PERO MIGRA: `categorizar` corre `migrate` antes de componer, también
// en seco (es el `probar` de siempre). Sobre un ledger con migraciones pendientes la simulación
// aplica el ESQUEMA que falte; una segunda simulación ya deja el archivo igual (medido sobre una
// COPIA del ledger del capitán, recibo de este PR). No se cambió: es el contrato del CLI.
//
// Nada de lo que corre acá se imprime: el acuse vuelve como dato.

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { correr } from "../verificar-receptor.mjs";
import { shaDeArchivo } from "./json-privado.mjs";
import { armarPlan, negativa } from "./comun.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_CATEGORIZAR = join(RAIZ, "scripts", "categorizar.mjs");
// La composición entera sobre el ledger real midió decenas de milisegundos; el techo cubre un
// disco lento sin dejar un hijo colgado para siempre.
export const ESPERA_CATEGORIZAR_MS = 120000;
const TAXONOMIA = join(RAIZ, "taxonomy.json");

/** Lo que el hijo LEE para componer, por nombre: sin ruta (`db`, `local`, `store`) no se mide. */
const INSUMOS = (rutas) => ({ local: rutas.local, store: rutas.store, taxonomia: rutas.taxonomy ?? TAXONOMIA, ledger: rutas.db });
const huellasDe = (rutas) => Object.fromEntries(Object.entries(INSUMOS(rutas)).map(([k, ruta]) => [k, ruta ? shaDeArchivo(ruta) : null]));

/**
 * Los argumentos del hijo: las MISMAS rutas que usa `ops/categorias.sh`. El registro de lo aplicado
 * (`aplicado`) va sólo cuando se escribe: `--dry-run` no tiene nada que registrar (y el hijo lo niega).
 */
export function argumentosDeCategorizar({ db, local, store, taxonomy, aplicado } = {}, { dryRun = false } = {}) {
  return [
    CLI_CATEGORIZAR, "--json",
    ...(db ? ["--db", db] : []),
    ...(local ? ["--local", local] : []),
    ...(store ? ["--reclasificaciones", store] : []),
    ...(taxonomy ? ["--taxonomy", taxonomy] : []),
    ...(dryRun ? ["--dry-run"] : aplicado ? ["--aplicado", aplicado] : []),
  ];
}

/** El acuse del hijo: la ÚLTIMA línea de stdout, como JSON. Sin ella, `acuse-ilegible`. */
export function acuseDeCategorizar(r) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  const linea = String(r?.stdout ?? "").trim().split("\n").at(-1);
  let acuse;
  try { acuse = JSON.parse(linea); } catch { return negativa("acuse-ilegible", { codigo: r?.codigo ?? null }); }
  if (!acuse || typeof acuse !== "object" || acuse.version !== 1) return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  return { ok: acuse.ok === true, acuse, motivo: acuse.ok === true ? null : acuse.motivo ?? "categorizar-rechazo" };
}

/** SIMULAR (`probar`): el dry-run del hijo y el token de lo que se vio. */
export async function simular(rutas = {}, ejecutar = correr) {
  const shas = huellasDe(rutas);
  const r = acuseDeCategorizar(await ejecutar(argumentosDeCategorizar(rutas, { dryRun: true }), { esperaMs: ESPERA_CATEGORIZAR_MS }));
  if (!r.ok) return negativa(r.motivo, { acuse: r.acuse ?? null });
  return armarPlan({ accion: "aplicar.categorizar", firma: { acuse: r.acuse, shas }, rutas, shas, acuse: r.acuse });
}

/** APLICAR: con el token de lo simulado, y sólo si lo que el hijo lee sigue siendo eso. */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  for (const [k, ruta] of Object.entries(INSUMOS(plan.rutas ?? {}))) {
    if (ruta && shaDeArchivo(ruta) !== plan.shas?.[k]) return negativa("simulacion-caducada", { ruta });
  }
  const r = acuseDeCategorizar(await ejecutar(argumentosDeCategorizar(plan.rutas, { dryRun: false }), { esperaMs: ESPERA_CATEGORIZAR_MS }));
  if (!r.ok) return negativa(r.motivo, { acuse: r.acuse ?? null });
  return { ok: true, acuse: r.acuse };
}

export const aplicarCategorizacion = Object.freeze({ simular, aplicar });
