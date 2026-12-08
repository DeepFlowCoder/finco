// acciones/gasto — «TU GASTO» desde la app (§5 de la hoja de ruta del asesor): SÓLO LECTURA.
//
// Un acto de mirar y nada más: `leer` abre el libro en SÓLO LECTURA por el armado único
// (`gasto-disco`, una apertura) y `ver` arma el estado de la página con las glosas de cada motivo.
// No hay `simular` ni `aplicar`: nada de esta pantalla escribe. El botón de cada recorte lleva a
// `/escenario`, que tampoco escribe hasta que el capitán usa un escenario por su propio acto.
//
// CERO ESTADO EN RAM: cada petición relee. Nada de acá imprime (las filas llevan descripciones reales).

import { entradaDeGasto } from "../gasto-observacion.mjs";
import { leerGasto } from "../gasto-disco.mjs";
import { GLOSAS_DE_GASTO } from "../gasto-modelo.mjs";
import { cuerpoDeVariables, glosaDe as glosaDeEscenario } from "./escenario.mjs";
import { negativa } from "./comun.mjs";

/** El modelo de «Tu gasto», leído. `rutas` = {db, raiz?, taxonomia?, local?, store?}. `entrada` es lo
 * pedido por la URL (`p`, `mes`, `sem`, `de`, `a`, `banco`, `cat`: filtros, no identidades, D-GASTO);
 * `conComercio` es siempre cierto acá (la Mac). */
export function leer(rutas, { hoy, entrada = {} } = {}) {
  let r;
  try {
    r = leerGasto({
      dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy, quien: "app-local /gasto", cuerpoDeVariables,
      categorizacion: rutas.taxonomia ? { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store } : null,
      // La traducción URL → modelo se comparte con el teléfono en entradaDeGasto.
      explorarEntrada: entradaDeGasto(entrada),
      conComercio: true,
    });
  } catch (e) {
    return negativa("modelo-ilegible", { detalle: e?.codigo ?? e?.code ?? "gasto-ilegible" });
  }
  if (!r.ok) return negativa("modelo-ilegible", { detalle: r.motivo });
  return { ok: true, hoy, gasto: r.gasto };
}

/** La glosa de un motivo de «Tu gasto» o, de un renglón del escenario, la suya. Nunca vacía. */
export function glosaDe(motivo) {
  return GLOSAS_DE_GASTO[motivo] ?? glosaDeEscenario(motivo);
}

/** El estado de la página: el modelo y la glosa de cada motivo que trae. PURO. */
export function ver(est) {
  const g = est.gasto;
  const motivos = new Set([g.mes, g.recortable, g.comercios, g.banco, g.fugas, g.ritmo].filter((b) => b && !b.ok).map((b) => b.motivo));
  for (const f of g.recortable?.filas ?? []) if (f.motivo) motivos.add(f.motivo);
  return { hoy: est.hoy, gasto: g, glosas: Object.fromEntries([...motivos].map((m) => [m, glosaDe(m)])) };
}

export const gasto = Object.freeze({ leer, ver });
