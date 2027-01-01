// Part of `contrato.mjs`: what several parts of the contract share: the closed gap classes, the plan
// token, months, amounts, counts and the simulation shape. It imports only the two parts that add gap classes.

import { HUECOS_APARATOS } from "./contrato-aparatos.mjs";
import { HUECOS_AGENTES } from "./contrato-agentes.mjs";

export const DIRECCIONES_DE_MESES = Object.freeze(["antes", "despues", "igual"]);
export const DIRECCIONES_DE_INTERES = Object.freeze(["menos", "mas", "igual"]);
export const esClave = (k) => typeof k === "string" && /^p-[a-f0-9]{64}$/.test(k);

export const ESTADOS_DE_ORIGEN = Object.freeze(["verificado", "vencido", "solo-declarado", "nunca-verificado"]);
/**
 * LAS CLASES DE HUECO, cerradas. Son las negativas de las acciones (`GLOSAS_DE_ACCION`, un test lo
 * cruza) más las que nacen en el despacho o en el portero, más `robo` (el hueco que pide el segundo
 * «sí»). Una clase que no está acá no se puede dibujar.
 */
export const CLASES_DE_HUECO = Object.freeze([
  "historial-ilegible",
  "semana-ilegible", "revision-no-esta", "respuesta-invalida", "semana-rechazo", "cfo-no-deshecho", "export-invalido", "actividad-rechazo",
  // de las acciones (lib/acciones/comun.mjs, GLOSAS_DE_ACCION)
  "sin-cuadrar-sin-motivo", "sin-cuadrar-no-aplica", "simulacion-caducada", "ingreso-rechazado", "ingreso-rechazado-por-la-puerta", "escritura-en-curso", "libro-mas-nuevo-que-el-codigo", "falta-segundo-si", "plan-invalido", "grupo-cambio", "fila-no-esta",
  "no-partible", "sin-regla", "regla-invalida", "no-guardada", "no-resuelve", "sin-vivienda",
  "mes-ya-no-ambiguo", "mes-no-solo-transferencia", "regla-fuera-de-rango", "nada-que-quitar",
  "total-invalido", "tolerancia-invalida", "importe-invalido", "sin-debito", "sin-carpetas",
  "sin-participantes", "participante-requerido", "participante-inexistente",
  "categoria-desconocida", "lado-invalido", "convencion-invalida", "mes-invalido", "ventana-al-reves",
  "acota-sin-marcar", "marcar-y-vivienda", "marcar-destino-invalido", "marcar-rechazado",
  "etiqueta-invalida", "limite-invalido",
  "propuesta-cambio",
  "tiempo-agotado", "acuse-ilegible", "categorizar-rechazo", "ingesta-rechazo",
  "recorte-fallido", "modo-desconocido", "fila-sin-huella", "csv-vacio", "csv-no-resuelve",
  "revision-cambio", "revision-de-otra-lectura", "revision-documento-no-esta", "revisiones-ilegibles", ...HUECOS_APARATOS, ...HUECOS_AGENTES,
  "libro-rechazo", "libro-sin-cfo", "libro-sin-finanzas", "hogar-sin-libro", "tipo-de-hogar-ilegible", "caja-ilegible",
  "no-es-multipart", "multipart-ilegible", "lote-muy-grande", "sin-archivos", "nada-que-incorporar",
  "ordenar-rechazo", "nada-que-mover", "plan-ilegible", "nada-que-cargar", "cargar-no-esta", "carga-en-curso", "corte-invalido",
  "modelo-ilegible", "deuda-cambio", "pago-rechazado", "monto-sin-dato", "marca-duplicada", "marca-cambio",
  "recurrente-cambio", "recurrentes-ilegibles", "etiquetas-ilegibles", "tarjetas-ilegibles",
  "registro-rechazado", "marca-no-escrita",
  "resolucion-caducada", "solicitud-ya-pedida", "dato-no-resoluble", "acto-invalido",
  "baja-rechazada", "baja-rechazo", "quitar-borra",
  "refinanciamiento-rechazado", "refinanciamiento-incompleto", "deshacer-incompleto",
  "sin-modelo", "huecos-ilegible", "hueco-no-esta-abierto", "via-cambio", "via-desconocida", "identidad-incompleta",
  "senalar-sin-documento", "senalar-sin-huella", "documento-cambio", "documento-ilegible",
  "documento-sin-lectura", "mes-sin-nada-que-cargar", "archivo-fuera-de-la-carpeta", "cierre-rechazado", "cierre-fallido",
  "campo-no-buscable", "sin-estado-cargado", "sin-ancla", "lectura-dudosa-no-confirmada",
  "nivel-rechazado", "nivel-rechazo",
  "escenario-rechazado", "escenario-rechazo",
  "limite-rechazado", "limite-rechazo",
  "propuesta-inexistente", "propuesta-ilegible", "propuesta-invalida", "propuesta-alterada", "sin-clave",
  "propuesta-no-pendiente", "propuesta-caducada", "sin-puerta", "cifra-vacia", "puerta-rechazo",
  // del acto «registro» (lib/acciones/registro.mjs, GLOSAS_DE_REGISTRO): la ficha que se pidió ya no está
  "ficha-no-esta", "registro-sin-store",
  // del plan simulado
  "robo",
  // del despacho (glosas en `GLOSAS_DEL_DESPACHO`, app.mjs)
  "respuesta-rechazada", "sin-respuestas", "categoria-fuera-del-menu", "cola-desconocida",
  "peticion-incompleta", "montos-sin-lugar", "montos-no-guardado", "insumos-invalidos", "ruta-inexistente", "metodo-no-admitido",
  "tablero-ilegible", "registro-ilegible", "escenario-ilegible", "gasto-ilegible",
]);

export function erroresDeHuecos(huecos, donde) {
  if (!Array.isArray(huecos)) return [`${donde}:huecos-no-lista`];
  const e = [];
  for (const h of huecos) {
    if (!h || !CLASES_DE_HUECO.includes(h.clase)) e.push(`${donde}:clase-desconocida:${h?.clase}`);
    else if (typeof h.glosa !== "string" || h.glosa.length < 8) e.push(`${donde}:hueco-sin-glosa:${h.clase}`);
  }
  return e;
}

/** Un formulario que ESCRIBE: lleva su token (sha256 hex) o no existe. */
export function errorDeToken(t, donde) {
  return typeof t === "string" && /^[0-9a-f]{64}$/.test(t) ? null : `${donde}:sin-token`;
}

/** Un monto del escenario: centavos enteros o `null` (un hueco), jamás un texto o un flotante. */
export const esMonto = (x) => x === null || Number.isInteger(x);
export const esMes = (x) => x === null || (typeof x === "string" && /^\d{4}-\d{2}$/.test(x));

/** Una simulación que no se hizo: sus huecos, con glosa. Una que sí: su token. */
export function erroresDeSimulacion(s, donde) {
  if (s == null) return [];
  if (typeof s.ok !== "boolean") return [`${donde}:sin-ok`];
  if (!s.ok) {
    const e = erroresDeHuecos(s.huecos ?? [], donde);
    if (!(s.huecos ?? []).length) e.push(`${donde}:rechazo-sin-huecos`);
    return e;
  }
  const x = errorDeToken(s.token, donde);
  return x ? [x] : [];
}

export const esConteo = (n) => Number.isInteger(n) && n >= 0;

export const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
