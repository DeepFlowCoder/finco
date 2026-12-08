import { carpetasDeDebito } from "../../acciones/reglas.mjs";
import { glosa, hueco } from "./comun.mjs";

/** Las carpetas del libro que se pueden elegir, y cuáles son cuentas de débito. */
export function carpetasDelLibro(insumos) {
  return [...(insumos.ledger?.convenciones ?? [])].map(([institucion, c]) => ({ institucion, debito: c === "activo" }))
    .sort((a, b) => a.institucion.localeCompare(b.institucion));
}

/** Lo tecleado de las carpetas: el modo y las marcadas (`i.<carpeta>`). */
export const carpetasTecleadas = (c) => ({
  carpetas: c.carpetas === "elegir" ? "elegir" : "debito",
  elegidas: Object.keys(c ?? {}).filter((k) => k.startsWith("i.") && c[k] === "1").map((k) => k.slice(2)).sort(),
});

/** Las carpetas de la entrada: las de débito (como `--debito`) o las elegidas. */
export function carpetasDeEntrada(insumos, t) {
  if (t.carpetas === "elegir") return t.elegidas.length ? { ok: true, instituciones: t.elegidas } : { ok: false, motivo: "sin-carpetas" };
  const d = carpetasDeDebito(insumos.ledger?.convenciones ?? null);
  return d.ok ? { ok: true, instituciones: d.carpetas } : { ok: false, motivo: "sin-debito" };
}

export const textoODefault = (x) => (typeof x === "string" && x.trim() !== "" ? x : undefined);
export const enteroODefault = (x) => (typeof x === "string" && x.trim() !== "" ? Number(x) : undefined);

/** Una negativa de lo tecleado, con la forma de la de una acción. */
export const negativaDeDespacho = (motivo) => ({ ok: false, motivo, errores: [] });

/** Una simulación negada: su hueco y los errores del juez, cada uno con su glosa (o su motivo). */
export function negadaConErrores(plan, glosas) {
  const errores = (plan.errores ?? []).map((cat) => ({ cat, glosa: glosas[cat] ?? cat }));
  return { ok: false, huecos: [hueco(plan.motivo, plan.detalle ?? null)], errores };
}

/** «Llega al tablero cuando la apliques»: lo que se guarda en tus archivos no está todavía en el libro. */
export const PARA_QUE_SURTA = "Llega al tablero cuando la apliques al libro (Aplicar al libro).";

// ── P1/P3 · VIVIENDA: declarar el total, quitarlo y resolver un mes AMBIGUO ─────────────────────────
