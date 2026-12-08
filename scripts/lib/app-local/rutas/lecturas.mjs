import { RUTAS } from "../contrato.mjs";
import { nombres } from "../../acciones/nombres.mjs";
import { ordenarCompras } from "../../acciones/ordenar-compras.mjs";
import { JS_GASTO_CLIENTE } from "../gasto-cliente.mjs";
import { historial as actoHistorial } from "../../acciones/historial.mjs";
import { novedades as actoNovedades } from "../../acciones/novedades.mjs";
import { base, dibujar, glosa, hueco, rechazo, saludDe } from "./comun.mjs";

/** `/gasto.js`: el JS ACOTADO de «Tu gasto» (la excepción D-GASTO; la CSP lo admite por `script-src 'self'`). */
function verGastoJs() {
  return { codigo: 200, tipo: "text/javascript; charset=utf-8", cuerpo: JS_GASTO_CLIENTE };
}

// ── P2 «CORREGIR UN MES» (PR 5, recibo 0338) + LA ESPERA DURABLE (I3, recibo 0389) ─────────────
//
// El despacho no resuelve rutas ni juzga correcciones: `acciones/recorte` obtiene el documento del
// plan (y siembra su geometría) y `acciones/corregir` llama al CLI autoritativo. Acá sólo se
// transportan filtros y botones; cada petición vuelve a leer documento y ledger antes de simular o
// aplicar. La `ref` llega SIEMPRE de un botón de la página (jamás tecleada) y se exige que esté en el
// detalle de ESA lectura.
//
// EL CONJUNTO YA NO VIAJA EN LOS FORMULARIOS (I3): vive en la revisión del documento
// (`revision-documento`, una por sha, atada a la firma de lectura y a la base). Un formulario sólo
// lleva identidad y la `rev` que dibujó; una escritura con otra `rev` es `revision-cambio` (dos
// pestañas) y no toca nada. Retomar es abrir el mes: la revisión vigente se vuelve a PROBAR contra
// el libro de hoy (GET no escribe) y sólo esa prueba fresca ofrece guardar.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_LECTURAS = Object.freeze({
  [`GET ${RUTAS.historial}`]: (_ins, { ctx, consulta }) => {
    const historial = actoHistorial.ver({ ruta: ctx.rutas?.historial, pagina: consulta.pagina ?? "1" });
    return historial.ok ? dibujar(base("historial", { historial }), 200, nombres.conLibro(ctx.rutas))
      : rechazo("No se pudo leer el historial", [{ clase: "historial-ilegible", glosa: historial.motivo === "pagina-invalida"
        ? "La página del historial debe ser un número entero positivo."
        : glosa("historial-ilegible") }], historial.motivo === "pagina-invalida" ? 400 : 500);
  },
  [`GET ${RUTAS.ordenarCompras}`]: (ins, { consulta, hoy, ctx }) => {
    const mes = consulta.mes ?? hoy.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return rechazo("Mes inválido", [hueco("peticion-incompleta")], 400);
    return dibujar(base("ordenarCompras", { compras: ordenarCompras(ins, mes), salud: saludDe(ctx, hoy, ["categorias"]) }));
  },
  [`GET ${RUTAS.gastoJs}`]: verGastoJs,
  [`GET ${RUTAS.novedades}`]: (_ins, { ctx, hoy }) => dibujar(base("novedades", { novedades: actoNovedades.ver(ctx.raiz ? { raiz: ctx.raiz, adelanto: ctx.adelanto, conOferta: ctx.via !== "hogar" } : {}), salud: saludDe(ctx, hoy, ["instalacion"]) })),
});
