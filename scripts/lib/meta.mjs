// meta — la entidad `meta` como CADENA de horizontes (SPEC-finanzas§horizontes-H2, enmienda
// 2026-10-08; migración 0039). Hermana de `gasto-fijo.mjs`: acá viven la tabla única de sus campos,
// su vocabulario cerrado de `estado`, el guard de sus REFERENCIAS y el lector de su objetivo.
// Funciones PURAS: sin sqlite, sin fs, sin red. Hoja: no importa nada del carril de mantenimiento
// (que la importa a ella), así la tabla de campos no puede quedar en un ciclo de módulos.
//
// LEAK-SAFE: de acá salen NOMBRES de campo, categorías de error y ETIQUETAS. Ni un peso.
//
// LA FORMA de cada campo (objetivo como monto, plazo con `RE_DEADLINE`, orden entero, estado del
// vocabulario) la juzga `validarMetaUpdate` (onboarding-mantenimiento.mjs), el guard que H2 manda
// REUSAR. Lo que vive acá es lo que una fila sola no puede juzgar: que `depende_de` y `cuenta`
// apunten a algo que EXISTE y que la cadena no se cierre sobre sí misma.
//
// `libre-de-deudas` (D7 = a, M5, enmienda 2026-10-08 de §horizontes-H2) es un valor RESERVADO de
// `depende_de`: no nombra una meta, nombra el mes en que el camino deja la deuda en cero. Por eso
// es también una etiqueta que NINGUNA meta puede llevar (`etiqueta-reservada`): si una pudiera
// llamarse así, `depende_de: libre-de-deudas` diría dos cosas y el lector tendría que adivinar.

import { normalizarEtiqueta } from "./identidad-entidad.mjs";

/**
 * ESTADO de una meta — vocabulario CERRADO (D3 del diseño de metas, GO 2026-10-08).
 *  - `activa`   cuenta: se mide, pide aporte, compite con el abono.
 *  - `pausada`  existe y conserva su avance, pero hoy no pide nada.
 *  - `cerrada`  terminó (se alcanzó o se abandonó); queda como historia.
 * NULL es «no declarado» (las metas que sembró la entrevista vieja) y NO se lee como `activa`.
 */
export const ESTADOS_META = new Set(["activa", "pausada", "cerrada"]);

/**
 * Campos de `meta`: `campo` (el del slot `meta[<etiqueta>].<campo>`) → columna DDL, tipo de la
 * proyección y bandera de `set-meta`. UNA tabla, igual que `CAMPOS_GASTO_FIJO`: el MAPEO de la
 * proyección y las banderas del CLI salen de acá.
 *
 * `target` NO tiene bandera, y es la decisión: el OBJETIVO llega por STDIN y nunca por argv (D3),
 * así no queda en el historial del shell ni en `ps`, y la propuesta del asesor lo aplica sin dejar
 * la cifra en ningún lado (§asesor-A8.6). `set-meta --target` se NIEGA por su nombre.
 */
export const CAMPOS_META = {
  descripcion: { columna: "descripcion",     tipo: "texto",  bandera: "descripcion" },
  target:      { columna: "target_centavos", tipo: "monto",  bandera: null, stdin: true },
  deadline:    { columna: "deadline",        tipo: "fecha",  bandera: "deadline" },
  orden:       { columna: "orden",           tipo: "numero", bandera: "orden" },
  depende_de:  { columna: "depende_de",      tipo: "texto",  bandera: "depende-de" },
  estado:      { columna: "estado",          tipo: "texto",  bandera: "estado" },
  cuenta:      { columna: "cuenta",          tipo: "texto",  bandera: "cuenta" },
};

/** Las banderas de `set-meta` (sin el objetivo, que no tiene). */
export const BANDERAS_META = Object.values(CAMPOS_META).map((d) => d.bandera).filter(Boolean);

/**
 * Los campos que SÓLO entran por `set-meta`. `slot-set` los niega: las referencias necesitan el
 * modelo para juzgarse (`referenciasDeMeta`), la cadena se juzga entera, y el objetivo llegaría por
 * argv (`--valor`), que es justo lo que D3 cierra. Una puerta lateral que no juzga no es un guard.
 * `descripcion` y `deadline` siguen admitidos: su forma se juzga sola (§fallback-manual).
 */
export const CAMPOS_META_SOLO_POR_PUERTA = new Set(["target", "orden", "depende_de", "estado", "cuenta"]);

const vacio = (v) => v == null || String(v).trim() === "";

/**
 * EL VALOR RESERVADO de `depende_de` (D7 = a): «esta meta empieza cuando quedemos libres de
 * deudas». No es una fila de `meta` (su objetivo es la deuda total, derivada y viva, C-7 del
 * diseño): se resuelve contra el CAMINO del nivel que se mira (`resolverLibreDeDeudas`,
 * progreso-horizonte.mjs). Se compara por identidad (`normalizarEtiqueta`), como una etiqueta.
 */
export const LIBRE_DE_DEUDAS = "libre-de-deudas";

/** ¿`v` nombra el valor reservado? (sin distinguir mayúsculas ni espacios de más). */
export const esLibreDeDeudas = (v) => !vacio(v) && normalizarEtiqueta(v) === LIBRE_DE_DEUDAS;

/**
 * GUARD de las REFERENCIAS de una meta, sobre la fila RESULTANTE (lo que el modelo ya tiene + lo
 * que este comando escribe), antes de escribir una línea.
 *
 *  - `depende_de` es la etiqueta de OTRA meta que EXISTE (fail-closed, como `cuenta_destino` de la
 *    0020): un horizonte que depende de uno inventado es un plan que nadie puede recorrer. No puede
 *    ser ella misma, y no puede cerrar un CICLO (A→B→A): una cadena circular no tiene primer paso.
 *  - `cuenta` es la etiqueta de una `cuenta` que EXISTE (D4 = a): el avance de una meta de ahorro
 *    es su saldo, y una cuenta inventada es un avance que nadie mide.
 *  - `depende_de: libre-de-deudas` (D7 = a) EXISTE siempre: es la raíz de la cadena, no depende de
 *    nada y por eso no cierra ciclos. Se guarda con su forma canónica. Una meta NO puede llamarse
 *    así (`etiqueta-reservada`), y si el modelo ya trae una con ese nombre (sembrada antes de la
 *    reserva), depender de `libre-de-deudas` se NIEGA (`libre-de-deudas-ambiguo`): no se adivina
 *    cuál de las dos quiso decir.
 *
 * El cotejo es por identidad (`normalizarEtiqueta`, sin distinguir mayúsculas) y devuelve la
 * etiqueta CANÓNICA del modelo, que es la que se guarda: un lector cruza por etiqueta exacta.
 *
 * @param fila `{depende_de, cuenta}` en espacio de CAMPO.
 * @param ctx  `{etiqueta, metas:[{etiqueta, depende_de}], cuentas:string[]}` — lo que EXISTE.
 * @returns {{ok:boolean, errores:string[], canonicas:{depende_de:(string|null), cuenta:(string|null)}}}
 */
export function referenciasDeMeta(fila, ctx = {}) {
  const f = fila || {};
  const errores = [];
  const canonicas = { depende_de: null, cuenta: null };
  const propia = normalizarEtiqueta(ctx.etiqueta ?? "");
  const metas = ctx.metas || [];
  const cuentas = ctx.cuentas || [];

  if (esLibreDeDeudas(ctx.etiqueta)) errores.push("etiqueta-reservada");
  if (esLibreDeDeudas(f.depende_de)) {
    if (metas.some((m) => esLibreDeDeudas(m.etiqueta))) errores.push("libre-de-deudas-ambiguo");
    else canonicas.depende_de = LIBRE_DE_DEUDAS;
  } else if (!vacio(f.depende_de)) {
    const buscada = normalizarEtiqueta(f.depende_de);
    if (buscada === propia) errores.push("depende-de-si-misma");
    else {
      const otra = metas.find((m) => normalizarEtiqueta(m.etiqueta) === buscada);
      if (!otra) errores.push("depende-de-inexistente");
      else {
        canonicas.depende_de = otra.etiqueta;
        if (cierraCiclo(propia, buscada, metas)) errores.push("depende-de-ciclo");
      }
    }
  }
  if (!vacio(f.cuenta)) {
    const buscada = normalizarEtiqueta(f.cuenta);
    const c = cuentas.find((x) => normalizarEtiqueta(x) === buscada);
    if (!c) errores.push("cuenta-inexistente");
    else canonicas.cuenta = c;
  }
  return { ok: errores.length === 0, errores, canonicas };
}

/** ¿Seguir `depende_de` desde `hacia` vuelve a `propia`? (todo normalizado). Acotado por el largo. */
function cierraCiclo(propia, hacia, metas) {
  const siguiente = new Map(metas.map((m) => [normalizarEtiqueta(m.etiqueta), vacio(m.depende_de) ? null : normalizarEtiqueta(m.depende_de)]));
  let actual = hacia;
  for (let i = 0; i <= metas.length && actual != null; i++) {
    if (actual === propia) return true;
    actual = siguiente.get(actual) ?? null;
  }
  return false;
}

/**
 * EL OBJETIVO de una meta, o el motivo por el que no hay. **Jamás devuelve 0 por default.**
 *
 * Hermano exacto de `catDeTarjeta`, `montoDeIngreso` y `claseDeGastoFijo` (§horizontes-H2). Un
 * `m.target_centavos ?? 0` convierte «sin cuantificar» en «la meta vale cero», y con eso cualquier
 * avance la «alcanza»: la mentira plausible puesta sobre el plan de vida de dos personas. Sin
 * objetivo NADA acerca a nada (§horizontes-H3): el consumidor lo DECLARA, no lo rellena.
 *
 * @param fila fila del ledger (espacio de COLUMNA).
 * @returns {{ok:true, centavos:number}|{ok:false, motivo:"sin-target"|"target-invalido"}}
 */
export function targetDeMeta(fila) {
  const t = fila?.target_centavos;
  if (t == null || (typeof t === "string" && t.trim() === "")) return { ok: false, motivo: "sin-target" };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 0) return { ok: false, motivo: "target-invalido" };
  return { ok: true, centavos: n };
}
