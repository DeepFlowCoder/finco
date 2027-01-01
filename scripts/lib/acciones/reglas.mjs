// acciones/reglas — las REGLAS LOCALES del capitán como actos (SPEC-app-local§2, PR 1).
//
// Tres actos sobre `data/categorizacion-local.json` (clase A, en-proceso):
//   · `ver`     — las reglas, cuánto captura cada una HOY y la regla de vivienda con sus meses.
//   · `agregar` — `simular` arma la regla tal como la escribe el CLI de siempre, la juzga con
//                 `erroresDeRegla` y la SIMULA detrás de las que ya existen (`simularReglaLocal`:
//                 cuántas captura, a quién se las quita, cuántas por mes); `aplicar` la escribe.
//   · `quitar`  — por número (desde 1). La de vivienda se quita en `acciones/vivienda.mjs`. `simularPorHuella` finds the
//                 rule by its fingerprint (`huellaDeRegla`), which whoever wrote it kept, and measures what its rows
//                 would become («Deshacer» of a merchant's group answered on a card).
//
// Lo que ya existía no se reescribe: los jueces son los de `lib/categorizacion-local.mjs` y la
// composición es la de `categorizar` (`comun.componer`). El CLI (`scripts/categorizacion-local.mjs`)
// conserva su parseo de banderas, sus mensajes y su `--confirmar`; esta capa no imprime.
//
// `carpetasDeDebito` vive acá porque es una DECISIÓN (cuáles son las cuentas de débito del ledger:
// las de convención `activo`) que el CLI y la pantalla tienen que tomar igual.

import { createHash } from "node:crypto";
import { erroresDeRegla, simularReglaLocal, ponerReglaLocal, quitarReglaLocal } from "../categorizacion-local.mjs";
import { parseAmountToCentavos } from "../ingesta.mjs";
import { componer, cambiosDeComposicion, estable, armarPlan, negativa, aplicarPlan } from "./comun.mjs";

/**
 * Lo que dice cada motivo de `erroresDeRegla` cuando una regla no entra, para quien la tecleó (la
 * pantalla lo dibuja junto al motivo; la terminal imprime los suyos). Un motivo que no está acá se
 * dibuja tal cual.
 */
export const GLOSAS_DE_REGLA = Object.freeze({
  "texto-corto": "el texto es muy corto: escríbelo como lo imprime el banco",
  "categoria-inexistente": "elige una categoría",
  "categoria-solo-override": "esa categoría se marca fila por fila, no con una regla",
  "lado-invalido": "di si la regla es para cargos, abonos o ambos",
  "lado-contradice-categoria": "un cargo no puede ir a una categoría de ingreso ni un abono a una de gasto",
  "instituciones-invalidas": "elige al menos una carpeta",
  "importes-invalidos": "un importe no es un monto en pesos positivo",
  "nota-invalida": "la nota no se entiende",
});

/**
 * Las cuentas de débito del ledger (convención `activo`), para `--debito`.
 * @returns {{ok:true, carpetas:string[]} | {ok:false, motivo:"sin-ledger"|"sin-debito"}}
 */
export function carpetasDeDebito(convenciones) {
  if (!convenciones) return { ok: false, motivo: "sin-ledger" };
  const carpetas = [...convenciones].filter(([, c]) => c === "activo").map(([i]) => i);
  if (!carpetas.length) return { ok: false, motivo: "sin-debito" };
  return { ok: true, carpetas };
}

/**
 * LOS IMPORTES de una regla, como los teclea el capitán (en pesos: «1234.50», «$1,234.50»): la
 * terminal los trae de `--importe` y la pantalla de un renglón por importe; los dos los convierten
 * ACÁ. Cada uno positivo; los repetidos cuentan una vez. Sin ninguno, `importes` es `undefined` (la
 * regla no lleva la clave).
 * @returns {{ok:true, importes:number[]|undefined} | {ok:false, motivo:"importe-invalido"}}
 */
export function importesDeTexto(lista) {
  const textos = (lista ?? []).map((x) => String(x));
  if (!textos.length) return { ok: true, importes: undefined };
  const importes = [];
  for (const p of textos) {
    const c = parseAmountToCentavos(p.replace(/^\$/, ""));
    if (!Number.isInteger(c) || c <= 0) return negativa("importe-invalido");
    importes.push(c);
  }
  return { ok: true, importes: [...new Set(importes)] };
}

/** Lo que el ledger dice HOY con las reglas que ya existen (o null sin ledger). */
function hoyDelLedger(insumos) {
  if (!insumos.ledger) return null;
  const { comp, filas } = componer(insumos);
  return { comp, filas, actuales: new Map(comp.asignaciones.map((a) => [a.id, a.categoria])) };
}

/**
 * VER: las reglas del archivo, lo que captura cada una y la regla mensual con sus meses.
 * Sin ledger, `capturas` y `meses` son `null` (no se pudo medir), jamás ceros.
 */
export function ver(insumos) {
  const hoy = hoyDelLedger(insumos);
  return {
    insumos,
    reglas: insumos.reglasLocales,
    vivienda: insumos.viviendaMensual,
    capturas: hoy ? hoy.comp.local.capturas : null,
    meses: hoy?.comp.vivienda ? hoy.comp.vivienda.meses : null,
    filas: hoy?.filas ?? null,
    actuales: hoy?.actuales ?? null,
  };
}

/**
 * La regla que se escribiría, con las claves en el orden de siempre (son los bytes del archivo).
 * `entrada` = {texto, categoria, lado, instituciones, importes_centavos?, nota?}.
 */
export function reglaDeEntrada(entrada, hoy) {
  return {
    texto: entrada.texto,
    categoria: entrada.categoria,
    lado: entrada.lado,
    instituciones: entrada.instituciones,
    ...(entrada.importes_centavos ? { importes_centavos: entrada.importes_centavos } : {}),
    ...(entrada.nota ? { nota: entrada.nota } : {}),
    declarada_en: hoy,
  };
}

/** SIMULAR una regla nueva: el juez, la simulación contra el ledger, y el plan de escribirla. */
function simularAgregar(estado, entrada) {
  const { insumos } = estado;
  const regla = reglaDeEntrada(entrada, insumos.hoy);
  const errores = erroresDeRegla(regla, insumos.tax);
  if (errores.length) return negativa("regla-invalida", { errores, regla });
  let simulacion = null;
  let sinMovimiento = [];
  if (estado.filas) {
    const conMov = new Set(estado.filas.map((f) => f.institucion));
    sinMovimiento = regla.instituciones.filter((i) => !conMov.has(i));
    simulacion = simularReglaLocal(regla, insumos.reglasLocales, estado.filas, estado.actuales);
  }
  const local = ponerReglaLocal(insumos.local, regla);
  return armarPlan({
    accion: "reglas.agregar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: { simulacion, sinMovimiento },
    despues: { local },
    regla,
    numero: insumos.reglasLocales.length + 1,
    simulacion,
    sinMovimiento,
  });
}

/**
 * SIMULAR quitar la regla `n` (desde 1). With `medir`, the ledger is recomposed without it and what its rows would become
 * (`efecto`, `antes→después` → n) enters the token, so a save refuses when the ledger changed since.
 */
function simularQuitar(estado, { n }, { medir = false } = {}) {
  const { insumos } = estado;
  const total = insumos.reglasLocales.length;
  if (!Number.isInteger(n) || n < 1 || n > total) return negativa("regla-fuera-de-rango", { total });
  const local = quitarReglaLocal(insumos.local, n);
  const cambios = medir
    ? cambiosDeComposicion(componer(insumos).filas, componer(insumos, { reglasLocales: insumos.reglasLocales.filter((_, i) => i !== n - 1) }).filas)
    : null;
  return armarPlan({
    accion: "reglas.quitar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: cambios ? { n, cambios: cambios.firma } : { n },
    despues: { local },
    n,
    regla: insumos.reglasLocales[n - 1],
    ...(cambios ? { efecto: cambios.conteo } : {}),
  });
}

/** The fingerprint of a local rule, its keys sorted: whoever writes a rule keeps it to find that rule again wherever it sits. */
export const huellaDeRegla = (regla) => createHash("sha256").update(estable(regla)).digest("hex").slice(0, 16);

/** SIMULAR quitar la regla cuya huella es `huella` (the last one if two are equal), measured. */
function simularQuitarPorHuella(estado, { huella }) {
  const n = estado.insumos.reglasLocales.findLastIndex((r) => huellaDeRegla(r) === huella) + 1;
  return n ? simularQuitar(estado, { n }, { medir: true }) : negativa("nada-que-quitar");
}

export const agregar = Object.freeze({ ver, simular: simularAgregar, aplicar: aplicarPlan });
export const quitar = Object.freeze({ ver, simular: simularQuitar, simularPorHuella: simularQuitarPorHuella, aplicar: aplicarPlan });
