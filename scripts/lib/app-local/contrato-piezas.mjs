// Part of `contrato.mjs`: the pieces `validarEstado` checks on several pages: a row, a group's suggestion,
// a proposal, a field, the confirm card, a count, a photo and the leave options. `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { esClave, ESTADOS_DE_ORIGEN, erroresDeHuecos, errorDeToken } from "./contrato-comun.mjs";

/** Una fila que se muestra: los VALORES van a la pantalla del capitán (D2), con su procedencia. */
const CLAVES_DE_FILA = ["fecha", "hora", "monto_centavos", "descripcion", "institucion", "categoria", "origen"];

export function errorDeFila(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:fila-no-objeto`;
  for (const k of CLAVES_DE_FILA) if (!Object.hasOwn(f, k)) return `${donde}:fila-sin-${k}`;
  if (!Number.isInteger(f.monto_centavos)) return `${donde}:monto-no-entero`;
  if (f.hora !== null && typeof f.hora !== "string") return `${donde}:hora-ni-texto-ni-null`;
  return null;
}

/**
 * La SUGERENCIA de la memoria en la tarjeta de un grupo (D1). FAIL-CLOSED: si viene, su categoría
 * TIENE que estar en el menú del grupo (si no, la página no se dibuja — una sugerencia que no se
 * puede elegir es una puerta falsa). El despacho ya la apaga cuando no está en el menú; esta guarda
 * caza al que la emita mal.
 */
export function errorDeSugerencia(s, menu, donde) {
  if (s == null) return null;
  if (typeof s !== "object" || Array.isArray(s)) return `${donde}:sugerencia-no-objeto`;
  if (typeof s.categoria !== "string" || !s.categoria) return `${donde}:sugerencia-sin-categoria`;
  if (!Array.isArray(menu) || !menu.some((m) => m && m.id === s.categoria)) return `${donde}:sugerencia-fuera-del-menu`;
  if (typeof s.similitud !== "number" || !Number.isFinite(s.similitud)) return `${donde}:sugerencia-sin-similitud`;
  if (!Number.isInteger(s.vecinos)) return `${donde}:sugerencia-sin-vecinos`;
  if (!Number.isInteger(s.delCapitan)) return `${donde}:sugerencia-sin-del-capitan`;
  return null;
}

/**
 * UNA PROPUESTA de generalización (paso 5, D2). FAIL-CLOSED: lo que la vista dibuja TIENE que
 * venir con su identidad, su tipo y su texto; una simulación que vino trae su token o no se dibuja
 * el botón de guardar.
 */
export function errorDePropuesta(p, donde) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return `${donde}:propuesta-no-objeto`;
  if (typeof p.id !== "string" || !p.id) return `${donde}:propuesta-sin-id`;
  if (p.tipo !== "ampliar" && p.tipo !== "convertir") return `${donde}:propuesta-tipo-desconocido:${p?.tipo}`;
  if (typeof p.categoria !== "string" || !p.categoria) return `${donde}:propuesta-sin-categoria`;
  if (typeof p.texto !== "string" || !p.texto) return `${donde}:propuesta-sin-texto`;
  if (!Number.isInteger(p.filas)) return `${donde}:propuesta-sin-filas`;
  if (p.tipo === "ampliar") {
    if (typeof p.institucion !== "string" || !p.institucion) return `${donde}:propuesta-sin-institucion`;
    const s = p.sugerencia ?? null;
    if (s != null) {
      if (typeof s !== "object" || typeof s.categoria !== "string" || !Number.isFinite(s.similitud) || !Number.isInteger(s.vecinos) || !Number.isInteger(s.delCapitan)) {
        return `${donde}:propuesta-sugerencia-incompleta`;
      }
    }
  } else if (!Array.isArray(p.instituciones)) {
    return `${donde}:propuesta-sin-instituciones`;
  }
  if (p.simulacion) {
    const s = p.simulacion;
    if (typeof s.ok !== "boolean") return `${donde}:simulacion-sin-ok`;
    const huecos = erroresDeHuecos(s.huecos ?? [], `${donde}.simulacion`);
    if (huecos.length) return huecos[0];
    if (s.ok) { const x = errorDeToken(s.token, `${donde}.simulacion`); if (x) return x; }
  }
  return null;
}

/** Una propuesta del ASESOR; la cifra sólo aparece en la simulación que el capitán ve. */
export function erroresDePropuestasAsesor(estado) {
  const e = [];
  if (!Array.isArray(estado.propuestas)) return ["asesor-propuestas:no-lista"];
  estado.propuestas.forEach((p, i) => {
    const d = `asesor-propuestas#${i}`;
    if (typeof p?.id !== "string" || typeof p?.ok !== "boolean") e.push(`${d}:forma`);
    if (p?.ok && (typeof p.pregunta !== "string" || typeof p.estado !== "string" || !Array.isArray(p.cifras))) e.push(`${d}:contenido`);
    if (!p?.ok && typeof p?.motivo !== "string") e.push(`${d}:sin-motivo`);
  });
  const j = estado.junta;
  if (j != null && (typeof j.nombre !== "string" || typeof j.instrucciones !== "string" || !Number.isInteger(j.sobres))) e.push("asesor-propuestas.junta:forma");
  const s = estado.simulacion;
  if (s != null) {
    if (typeof s.ok !== "boolean" || typeof s.id !== "string") e.push("asesor-propuestas.simulacion:forma");
    else if (s.ok) { const x = errorDeToken(s.token, "asesor-propuestas.simulacion"); if (x) e.push(x); }
  }
  return e;
}

/** Un campo de una ficha, como lo dibuja la vista: su bandera, su valor y su origen (o null). */
export function errorDeCampo(c, donde) {
  if (!c || typeof c !== "object") return `${donde}:campo-no-objeto`;
  if (typeof c.bandera !== "string" || !c.bandera) return `${donde}:campo-sin-bandera`;
  if (typeof c.verificable !== "boolean" || typeof c.importe !== "boolean" || typeof c.pide !== "boolean") return `${donde}:campo-sin-forma:${c.bandera}`;
  if (c.verificable && (!Array.isArray(c.fuentes) || !c.fuentes.length)) return `${donde}:verificable-sin-papeles:${c.bandera}`;
  if (c.origen != null && !ESTADOS_DE_ORIGEN.includes(c.origen.estado)) return `${donde}:origen-desconocido:${c.bandera}`;
  if (c.importe && c.valor != null && !Number.isInteger(c.valor)) return `${donde}:importe-no-entero:${c.bandera}`;
  if (c.dato != null) {
    if (!ESTADOS_DE_DATO_APP.includes(c.dato.estado)) return `${donde}:dato-estado-desconocido:${c.bandera}`;
    for (const k of ["seleccion", "contra", "base", "confirma"]) {
      const o = c.dato[k];
      if (o != null && (!Number.isSafeInteger(o.id) || !CANALES_DE_DATO_APP.includes(o.canal))) return `${donde}:dato-observacion-sin-forma:${c.bandera}`;
    }
    if (c.dato.estado === "diferencia" && (!c.dato.seleccion || !c.dato.contra)) return `${donde}:diferencia-sin-par:${c.bandera}`;
  }
  return null;
}
/** I5: los vocabularios cerrados de un dato entre fuentes (`dato-resolucion.mjs`; un test los cruza). */
export const ESTADOS_DE_DATO_APP = Object.freeze(["sin-observaciones", "documento", "declarada", "confirmada", "ajuste", "diferencia", "en-revision"]);
export const CANALES_DE_DATO_APP = Object.freeze(["documento", "usuario", "no-documentado"]);
/** PP7: los vocabularios cerrados del paso «confirmar» (los cruza un test con `paso-confirmar.mjs`). */
export const TIPOS_DE_TARJETA_CONFIRMACION = Object.freeze(["diferencia", "vacia", "valor", "tarea"]);
export const FORMAS_DE_TARJETA_CONFIRMACION = Object.freeze(["importe", "pct", "dia", "num", "texto"]);
/** Una tarjeta del paso «confirmar» (PP7): su tipo cerrado, su clave de pendiente y su forma. */
export function errorDeTarjetaConfirmar(t, donde) {
  if (!t || typeof t !== "object") return `${donde}:no-objeto`;
  if (!TIPOS_DE_TARJETA_CONFIRMACION.includes(t.tipo)) return `${donde}:tipo-desconocido:${t.tipo}`;
  if (!esClave(t.clave)) return `${donde}:sin-clave`;
  // P5 (recibo 0425): contestado y esperando papel: un booleano, y el papel que lo confirmaría sin cifras.
  if (t.espera_papel != null && typeof t.espera_papel !== "boolean") return `${donde}:espera-sin-forma`;
  if (t.papel != null && (!Array.isArray(t.papel.fuentes) || t.papel.fuentes.some((f) => typeof f !== "string") || (t.papel.periodo != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(t.papel.periodo)))) return `${donde}:papel-sin-forma`;
  if (t.tipo === "tarea") {
    const x = t.tarea;
    if (!x || typeof x.entidad !== "string" || typeof x.etiqueta !== "string" || typeof x.clase !== "string" || typeof x.via !== "string") return `${donde}:tarea-sin-forma`;
    return null;
  }
  if (typeof t.bandera !== "string" || !t.bandera || typeof t.campo !== "string" || !t.campo) return `${donde}:sin-campo`;
  if (typeof t.importe !== "boolean" || typeof t.verificable !== "boolean" || typeof t.si !== "boolean") return `${donde}:sin-forma`;
  if (!FORMAS_DE_TARJETA_CONFIRMACION.includes(t.forma)) return `${donde}:forma-desconocida:${t.forma}`;
  if (!Array.isArray(t.fuentes) || t.fuentes.some((f) => typeof f?.id !== "string" || typeof f?.con_fecha !== "boolean")) return `${donde}:fuentes-sin-forma`;
  if (t.importe && t.valor != null && !Number.isInteger(t.valor)) return `${donde}:importe-no-entero`;
  if (t.origen != null && !ESTADOS_DE_ORIGEN.includes(t.origen.estado)) return `${donde}:origen-desconocido`;
  if (t.tipo === "diferencia") {
    const d = t.diferencia;
    if (!d?.documento || !d?.respuesta) return `${donde}:diferencia-sin-par`;
    for (const k of ["documento", "respuesta"]) {
      const o = d[k];
      if (!Number.isSafeInteger(o?.id) || !CANALES_DE_DATO_APP.includes(o?.canal)) return `${donde}:diferencia-obs-sin-forma:${k}`;
    }
  } else if (t.diferencia != null) return `${donde}:diferencia-de-mas`;
  return null;
}

/** El conteo de una ficha o del registro: enteros ≥ 0, y el total es la suma. */
export function errorDeConteo(c, donde) {
  const ks = ["papel", "palabra", "sin_papel", "falta", "total"];
  if (!c || ks.some((k) => !Number.isInteger(c[k]) || c[k] < 0)) return `${donde}:conteo-sin-forma`;
  if (c.total !== c.papel + c.palabra + c.sin_papel + c.falta) return `${donde}:conteo-no-suma`;
  return null;
}

/** La foto de lo que el tablero diría (`fotoDelRegistro`): lo que «Antes de guardar» compara. */
export function errorDeFoto(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:foto-no-objeto`;
  if (!f.deuda_total || (f.deuda_total.centavos !== null && !Number.isInteger(f.deuda_total.centavos))) return `${donde}:foto-sin-deuda`;
  if (!f.libre_en || !f.pide || !Number.isInteger(f.pide.n) || !Array.isArray(f.prestamos_sin_fecha) || !f.orden || !Array.isArray(f.orden.filas)) return `${donde}:foto-sin-forma`;
  return null;
}

/** Lo que una cosa ofrece para darse de baja (`opciones` del acto `baja`): con su juicio, o por qué no tiene. */
export function errorDeOpcionesDeBaja(o, donde) {
  if (!o || typeof o !== "object" || typeof o.baja !== "boolean") return `${donde}:baja-sin-forma`;
  if (!o.baja) return typeof o.glosa === "string" && o.glosa.length >= 8 ? null : `${donde}:baja-sin-glosa`;
  const juicios = o.retirada ? ["reactivar"] : ["retirar", "quitar"];
  for (const k of juicios) {
    const j = o[k];
    if (!j || typeof j.ok !== "boolean") return `${donde}:baja-sin-${k}`;
    if (!j.ok && (typeof j.glosa !== "string" || j.glosa.length < 8)) return `${donde}:baja-${k}-sin-glosa`;
  }
  return null;
}
