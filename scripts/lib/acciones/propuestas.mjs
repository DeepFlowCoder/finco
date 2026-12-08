// acciones/propuestas — las PROPUESTAS de generalización como acto (paso 5, D2).
//
// La MEMORIA nunca escribe; lo automático es una REGLA que el capitán aprueba (el CFO sólo la aplica
// solo con cinco confirmaciones sin corregir, FC-Entry 064). Este acto es la
// forma `{ver, simular, aplicar}` de las dos generalizaciones de `lib/propuestas.mjs`:
//
//   · `ver(insumos)` — deriva las propuestas con la MISMA composición que escribe `categorizar` y
//     la MISMA memoria que preselecciona (D1): ampliar una regla a otra tarjeta, y convertir ≥ 2
//     correcciones del mismo comercio en regla. No escribe ni simula; sólo lista lo que se PROPONE.
//   · `simular(estado, {propuesta})` — arma la regla (para ampliar, la MODIFICA agregando la
//     institución; para convertir, la AGREGA), la juzga con `erroresDeRegla`, recompone el ledger
//     ENTERO y mide el efecto (`efectoDeRegla`). Si le quita movimientos a otra categoría o deja
//     alguno sin categoría, el plan lleva el HUECO `{clase:"robo", exige:"segundo-si"}`.
//   · `aplicar` — `comun.aplicarPlan`: sin el segundo «sí» sobre un robo, o con un token que no es
//     el del plan, se niega nombrado y no escribe nada.
//
// Es la MISMA máquina que `acciones/grupos` y `acciones/reglas`: el robo es un hueco que pregunta,
// el token firma lo que se ESCRIBE (no lo que se propuso) y la escritura es la de `json-privado`.
// La terminal y la pantalla llaman a estas funciones; ninguna reimplementa un juez ni escribe.

import { erroresDeRegla, ponerReglaLocal } from "../categorizacion-local.mjs";
import { efectoDeRegla } from "../grupos-residuo.mjs";
import { entrenarMemoria } from "../memoria-categoria.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";
import { propuestasDe, TIPO_AMPLIAR, TIPO_CONVERTIR } from "../propuestas.mjs";

/** VER: la composición, la memoria y las propuestas derivadas (nada se escribe ni se simula). */
export function ver(insumos) {
  const { filas } = componer(insumos);
  const filasPorId = new Map(filas.map((f) => [f.id, f]));
  const memoria = entrenarMemoria(filas, insumos.tax);
  const propuestas = propuestasDe({
    filas, filasPorId, reglasLocales: insumos.reglasLocales, tax: insumos.tax, memoria,
    convenciones: insumos.ledger?.convenciones ?? new Map(), hoy: insumos.hoy,
  });
  return { insumos, filas, filasPorId, memoria, propuestas };
}

/**
 * SIMULAR una propuesta: la regla que se escribiría, el ledger recompuesto y el efecto medido.
 * La propuesta se nombra por su `id` (la que `ver` acaba de derivar); si ya no está (el ledger o
 * los archivos cambiaron), `propuesta-cambio`.
 */
export function simular(estado, { propuesta } = {}) {
  const { insumos } = estado;
  const p = estado.propuestas.find((x) => x.id === propuesta);
  if (!p) return negativa("propuesta-cambio");
  let regla;
  let reglas;
  let accion;
  if (p.tipo === TIPO_AMPLIAR) {
    const original = insumos.reglasLocales[p.regla];
    if (!original) return negativa("propuesta-cambio");
    regla = { ...original, instituciones: [...new Set([...original.instituciones, p.institucion])].sort() };
    reglas = insumos.reglasLocales.map((r, i) => (i === p.regla ? regla : r));
    accion = "propuestas.ampliar";
  } else if (p.tipo === TIPO_CONVERTIR) {
    regla = p.regla;
    reglas = [...insumos.reglasLocales, regla];
    accion = "propuestas.convertir";
  } else {
    return negativa("plan-invalido");
  }
  const errores = erroresDeRegla(regla, insumos.tax);
  if (errores.length) return negativa("regla-invalida", { errores });
  // LA SIMULACIÓN DE VERDAD: el ledger entero recompuesto con la regla (ampliada o nueva).
  const despues = componer(insumos, { reglasLocales: reglas }).filas;
  const efecto = efectoDeRegla(estado.filas, despues, insumos.tax);
  // AMPLIAR sólo tiene sentido si captura algo YA sin categoría (la fila que la disparó); una
  // propuesta así con ganadas 0 está caduca. CONVERTIR vale para los meses que vengan: hoy puede
  // ganar 0 (las filas corregidas ya están bien por su override) y sigue siendo una regla útil.
  if (p.tipo === TIPO_AMPLIAR && efecto.ganadas === 0) return negativa("no-guardada", { efecto });
  const robadas = Object.values(efecto.robadas).reduce((s, n) => s + n, 0);
  const huecos = robadas || efecto.perdidas
    ? [{ clase: "robo", exige: "segundo-si", robadas: efecto.robadas, perdidas: efecto.perdidas }]
    : [];
  const local = p.tipo === TIPO_AMPLIAR ? { ...insumos.local, reglas } : ponerReglaLocal(insumos.local, regla);
  return armarPlan({
    accion,
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    huecos,
    firma: { propuesta: p.id, efecto, cambios: cambiosDeComposicion(estado.filas, despues).firma },
    despues: { local },
    propuesta: p.id,
    regla,
    numero: p.tipo === TIPO_AMPLIAR ? p.regla + 1 : reglas.length,
    efecto,
  });
}

export const aplicar = aplicarPlan;
export const propuestas = Object.freeze({ ver, simular, aplicar });
