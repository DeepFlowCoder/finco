// dato-resolucion — UN dato por hecho y fecha, entre dos fuentes (I5, recibo 0400;
// SPEC-onboarding§dato-documento-usuario, matriz C01–C16; D1 = a).
//
// PURO: sin `fs`, sin libro, sin reloj. Recibe observaciones inmutables y resoluciones explícitas
// (tablas `observacion_dato`/`resolucion_dato`, migración 0050) y deriva, para un ALCANCE
// (entidad · clave normalizada · campo), qué observación se usa, en qué estado y qué ✓ le toca.
// La proyección del modelo y la marca de verificación de un campo migrado son SALIDAS de esta
// función (`proyeccionConResoluciones`, `marcaDeDato`), nunca otro editor.
//
// CAMPOS: los cuatro datos del préstamo que un contrato imprime (I5) y, desde I6 (recibo 0401), los de
// la tarjeta que imprime su estado y el saldo de la cuenta (`CAMPOS_MIGRADOS`). El CAT no: viaja
// pegado a su supuesto (`ACOMPANANTE_DE_CAMPO`) y resolver la cifra sola la separaría de él. Lo demás
// sigue con su mecanismo de siempre (la última sesión y sus marcas), sin editor duplicado.
//
// LA REGLA (estados de vocabulario CERRADO, `ESTADOS_DE_DATO`), en orden de llegada:
//   · documento   un papel decide (C01) —también sobre lo de antes sin procedencia, que no es una
//                 respuesta tuya (I6)—; el más reciente POR FECHA DEL HECHO avanza (C10) y uno
//                 más viejo cargado tarde queda como historia (C09): la fecha de carga no decide.
//   · declarada   sólo una respuesta (C02): vale donde se admite lo declarado, jamás da ✓.
//   · confirmada  respuesta y papel dicen lo mismo (C03/C07): una salida, el ✓ es del papel.
//   · ajuste      respondes otra cosa que el papel vigente (C04): «ajustado por ti · por revisar».
//   · diferencia  un papel nuevo (o del mismo día) dice otra cosa que lo elegido (C05/C08): la
//                 selección NO cambia, la confianza se cierra y se pregunta.
//   · en-revision contestaste «mantener mi respuesta» (C06): sigue tuya, sin ✓, a la vista.
// «Usar el documento» (C06) vuelve a `documento`. Un papel repetido (misma fecha, mismo valor) no
// reabre nada: reingerir es idempotente.
//
// LEAK-SAFE: devuelve observaciones (con su valor) para la pantalla del capitán y el materializador;
// lo que sale a stdout de una CLI son estados, campos y fechas, jamás el valor.

import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { CAMPOS, FUENTES, FUENTES_QUE_VERIFICAN, PREFIJO_NOTA_DOCUMENTO, notaDeDocumento, notaDeMarcaAutomatica, motivoSinValor, columnaDeCampo } from "./verificacion.mjs";

/** Los campos que ya resuelve esta regla, y cómo los guarda la columna del modelo. */
export const CAMPOS_MIGRADOS = Object.freeze({
  prestamo: Object.freeze({
    // El saldo restante entra a la regla con D1 (recibo 0423): «lo que debes hoy» dicho por ti cuenta
    // desde ya y un papel del acreedor lo valida o abre la diferencia, como el saldo de la tarjeta.
    monto: Object.freeze({ columna: "monto_centavos", tipo: "entero" }),
    tasa: Object.freeze({ columna: "tasa", tipo: "numero-texto" }),
    plazo: Object.freeze({ columna: "plazo", tipo: "numero-texto" }),
    dia_pago: Object.freeze({ columna: "dia_pago", tipo: "entero" }),
    pago_mensual: Object.freeze({ columna: "pago_mensual_centavos", tipo: "entero" }),
  }),
  // I6 (recibo 0401): lo que el estado de cuenta de la tarjeta imprime. Una ingesta aceptada observa
  // su saldo (`observacionDeSaldoDesdeEstado`); el resto entra por `set-tarjeta`, la ficha y Huecos.
  tarjeta: Object.freeze({
    saldo: Object.freeze({ columna: "saldo_centavos", tipo: "entero" }),
    limite: Object.freeze({ columna: "limite_centavos", tipo: "entero" }),
    tasa: Object.freeze({ columna: "tasa", tipo: "numero-texto" }),
    corte: Object.freeze({ columna: "corte", tipo: "entero" }),
    pago: Object.freeze({ columna: "pago", tipo: "entero" }),
    pago_minimo: Object.freeze({ columna: "pago_minimo_centavos", tipo: "entero" }),
  }),
  cuenta: Object.freeze({
    saldo: Object.freeze({ columna: "saldo_centavos", tipo: "entero" }),
  }),
});
/** La lista de la proyección (`proyectarEntidades`) donde vive cada entidad con campos migrados. */
export const LISTA_DE_ENTIDAD = Object.freeze({ prestamo: "prestamos", tarjeta: "tarjetas", cuenta: "cuentas" });

export const ESTADOS_DE_DATO = Object.freeze(["sin-observaciones", "documento", "declarada", "confirmada", "ajuste", "diferencia", "en-revision"]);
export const CANALES = Object.freeze(["documento", "usuario", "no-documentado"]);
export const ORIGENES_DE_OBSERVACION = Object.freeze(["respuesta", "lectura", "historico"]);
export const ACTOS_DE_RESOLUCION = Object.freeze(["usar-documento", "mantener-respuesta"]);
/** Las fuentes que traen fecha del PAPEL; el portal y lo de memoria se fechan con el día dicho. */
export const FUENTES_CON_FECHA = Object.freeze(["estado-de-cuenta", "contrato"]);

export function esCampoMigrado(entidad, campo) {
  return Object.hasOwn(CAMPOS_MIGRADOS[entidad] ?? {}, campo);
}
export function camposMigrados(entidad) {
  return Object.keys(CAMPOS_MIGRADOS[entidad] ?? {});
}

/** El canal de una captura sale de su EVIDENCIA: un papel que verifica ⇒ documento; si no, usuario. */
export function canalDeFuente(fuente) {
  return fuente != null && FUENTES_QUE_VERIFICAN.has(fuente) ? "documento" : "usuario";
}

export function claveDeAlcance(entidad, etiqueta, campo) {
  return `${entidad}|${normalizarEtiqueta(etiqueta)}|${campo}`;
}

/** La huella del documento que cita una nota (`notaDeDocumento`), o null. */
export function evidenciaDeNota(nota) {
  const m = /([0-9a-f]{64})/i.exec(String(nota ?? ""));
  return m && String(nota).startsWith(PREFIJO_NOTA_DOCUMENTO) ? m[1].toLowerCase() : null;
}

/** El valor de la observación como lo guarda la columna (texto ⇒ texto; entero ⇒ número). */
export function valorDeColumna(entidad, campo, valor) {
  const def = CAMPOS_MIGRADOS[entidad]?.[campo];
  if (!def || valor == null) return null;
  return def.tipo === "entero" ? Number(valor) : String(valor);
}

/** El valor de una columna, como lo guarda la observación (texto canónico del modelo). */
export function textoDeColumna(valor) {
  return valor == null || String(valor).trim() === "" ? null : String(valor).trim();
}

/** ¿Dicen lo mismo? Número contra número (12.5 = 12.50); si no es número, el texto exacto. */
export function mismoValor(a, b) {
  if (a == null || b == null) return false;
  const x = Number(a), y = Number(b);
  if (String(a).trim() !== "" && String(b).trim() !== "" && Number.isFinite(x) && Number.isFinite(y)) return x === y;
  return String(a).trim() === String(b).trim();
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
/**
 * La FORMA de una observación antes de guardarla (lo demás lo juzga la puerta `set-*`). Vocabulario
 * cerrado; canal y fuente no se contradicen: un documento trae su fuente que verifica y su fecha.
 */
export function validarObservacion(o) {
  const e = [];
  if (!esCampoMigrado(o?.entidad, o?.campo)) e.push("campo-no-migrado");
  if (!o?.etiqueta || String(o.etiqueta).trim() === "") e.push("etiqueta-requerida");
  if (o?.valor == null || String(o.valor).trim() === "") e.push("valor-requerido");
  if (!CANALES.includes(o?.canal)) e.push("canal-invalido");
  if (!ORIGENES_DE_OBSERVACION.includes(o?.origen)) e.push("origen-invalido");
  if (o?.fuente != null && !FUENTES.has(o.fuente)) e.push("fuente-invalida");
  if (o?.efectivo_en != null && !RE_FECHA.test(o.efectivo_en)) e.push("fecha-invalida");
  if (o?.canal === "documento" && (o.fuente == null || !FUENTES_QUE_VERIFICAN.has(o.fuente))) e.push("documento-sin-fuente");
  if (o?.canal === "documento" && o.efectivo_en == null) e.push("documento-sin-fecha");
  if (o?.canal === "usuario" && o.fuente != null && FUENTES_QUE_VERIFICAN.has(o.fuente)) e.push("canal-contradice-fuente");
  if (o?.evidencia != null && !/^[0-9a-f]{64}$/.test(o.evidencia)) e.push("evidencia-invalida");
  if (o?.evidencia != null && o.canal !== "documento") e.push("evidencia-sin-documento");
  return { ok: e.length === 0, errores: e };
}

/**
 * LO DE ANTES, con su procedencia REAL (§Convivencia): el valor que el modelo ya tiene para un
 * alcance que todavía no tiene observaciones. La marca vigente dice la evidencia: un papel que
 * verifica ⇒ documento (con su fecha y, si la nota lo cita, su huella); `declarado` ⇒ usuario; sin
 * marca ⇒ `no-documentado`. Autor siempre desconocido: jamás se fabrica. Sin valor ⇒ null.
 */
export function observacionHistorica({ entidad, etiqueta, campo, valor, marca = null, capturado_en }) {
  const texto = textoDeColumna(valor);
  if (texto == null || !esCampoMigrado(entidad, campo)) return null;
  const documental = marca && FUENTES_QUE_VERIFICAN.has(marca.fuente) && RE_FECHA.test(String(marca.verificado_en ?? ""));
  return {
    entidad, etiqueta, clave: normalizarEtiqueta(etiqueta), campo, valor: texto,
    canal: documental ? "documento" : marca?.fuente === "declarado" ? "usuario" : "no-documentado",
    fuente: documental || marca?.fuente === "declarado" ? marca.fuente : null,
    efectivo_en: marca && RE_FECHA.test(String(marca.verificado_en ?? "")) ? marca.verificado_en : null,
    evidencia: documental ? evidenciaDeNota(marca.nota) : null,
    autor: null, capturado_en, origen: "historico",
  };
}

/**
 * LOS SALDOS A UNA FECHA (D1 del capitán, 2026-12-01; recibo 0423): lo que debes —o tienes— HOY. Tu
 * respuesta sobre uno de ellos es un hecho de SU día: un papel de un día ANTERIOR no la desmiente
 * (C10), queda como su base. La valida (C07) o la discute (C05) el primer papel que ya la cubre.
 */
export const SALDOS_A_UNA_FECHA = Object.freeze({ tarjeta: Object.freeze(["saldo"]), prestamo: Object.freeze(["monto"]), cuenta: Object.freeze(["saldo"]) });
export const esSaldoAUnaFecha = (entidad, campo) => SALDOS_A_UNA_FECHA[entidad]?.includes(campo) === true;

/**
 * LA FECHA DEL HECHO de un papel, para compararla con tu respuesta. La lectura de una ingesta se fecha
 * con el día 1 de su periodo (`fechaDeEstado`); con el día de corte de su ficha es el de su corte
 * (acotado al largo del mes). Sin corte se queda en el día 1: un papel del mismo mes que tu respuesta
 * cuenta como anterior y la validación espera al siguiente (lo seguro: tu respuesta no se discute
 * con un papel que pudo ser de antes). Cualquier otro papel trae su fecha exacta.
 */
export function fechaDelHecho(o, corte = null) {
  const f = String(o?.efectivo_en ?? "");
  if (o?.origen !== "lectura" || o.fuente !== "estado-de-cuenta" || !/^\d{4}-\d{2}-01$/.test(f)
    || !Number.isInteger(corte) || corte < 1 || corte > 31) return f;
  const [a, m] = f.split("-").map(Number);
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${f.slice(0, 8)}${String(Math.min(corte, dias)).padStart(2, "0")}`;
}

/** El orden de los hechos: lo capturado antes primero; a la par, la observación y luego el acto. */
function eventosEnOrden(observaciones, resoluciones) {
  const ev = [
    ...observaciones.map((o) => ({ en: String(o.capturado_en ?? ""), tipo: 0, id: Number(o.id ?? 0), o })),
    ...resoluciones.map((r) => ({ en: String(r.resuelto_en ?? ""), tipo: 1, id: Number(r.id ?? 0), r })),
  ];
  return ev.sort((a, b) => a.en.localeCompare(b.en) || a.tipo - b.tipo || a.id - b.id);
}

/**
 * RESOLVER UN ALCANCE. `observaciones`/`resoluciones` son las de UN alcance (las demás se ignoran por
 * la clave). Devuelve la observación elegida y sus vínculos, el estado cerrado y el caso de la
 * matriz que lo produjo. `historia` son las observaciones conservadas que no deciden (C09).
 */
export function resolverDato({ observaciones = [], resoluciones = [], corte = null } = {}) {
  const saldo = observaciones.length > 0 && esSaldoAUnaFecha(observaciones[0].entidad, observaciones[0].campo);
  let estado = "sin-observaciones";
  let sel = null, confirma = null, contra = null, base = null, resuelto_por = null, caso = null;
  let ultimoDoc = null;
  const historia = [];
  let ignoradas = 0;
  for (const ev of eventosEnOrden(observaciones, resoluciones)) {
    if (ev.o) {
      const o = ev.o;
      if (o.canal === "documento") {
        if (ultimoDoc && o.efectivo_en < ultimoDoc.efectivo_en) { historia.push(o); continue; } // C09
        if (ultimoDoc && o.efectivo_en === ultimoDoc.efectivo_en) {
          if (mismoValor(o.valor, ultimoDoc.valor)) { historia.push(o); continue; } // el mismo papel otra vez
          estado = "diferencia"; contra = o; caso = "C11"; continue;               // dos papeles del mismo día
        }
        // D1 (recibo 0423): un papel de ANTES de lo que dijiste que debes hoy no lo discute (C10): es
        // su base, y tu respuesta queda como ajuste sobre él. Lo valida o lo discute el que ya la cubre.
        if (saldo && sel?.canal === "usuario" && ["declarada", "ajuste", "en-revision"].includes(estado)
          && RE_FECHA.test(String(sel.efectivo_en ?? "")) && fechaDelHecho(o, corte) < sel.efectivo_en && !mismoValor(o.valor, sel.valor)) {
          ultimoDoc = o; base = o;
          if (estado === "declarada") { estado = "ajuste"; caso = "C10"; }
          continue;
        }
        ultimoDoc = o;
        if (!sel || sel.canal === "documento") {
          // Sin ajuste activo, el papel más reciente avanza por su fecha (C01 · C10).
          sel = o; confirma = null; contra = null; base = null; resuelto_por = null;
          estado = "documento"; caso = observaciones.length === 1 ? "C01" : "C10";
        } else if (mismoValor(o.valor, sel.valor)) {
          caso = base ? "C07" : "C03";
          confirma = sel; sel = o; contra = null; base = null; estado = "confirmada";
        } else if (sel.canal === "no-documentado") {
          // I6 (recibo 0401): lo de antes SIN procedencia no es una respuesta tuya (no se fabrica
          // canal ni autor): no es un ajuste que proteger (C08/D1 = a hablan de TU respuesta). El
          // papel aceptado decide (C01) y lo de antes queda como historia.
          historia.push(sel);
          sel = o; confirma = null; contra = null; base = null; resuelto_por = null; estado = "documento"; caso = "C01";
        } else {
          contra = o; estado = "diferencia"; caso = base ? "C05" : "C08";
        }
      } else {
        // Una respuesta (o lo de antes sin procedencia) frente al papel vigente.
        resuelto_por = null; contra = null;
        if (ultimoDoc && mismoValor(o.valor, ultimoDoc.valor)) {
          sel = ultimoDoc; confirma = o; base = null; estado = "confirmada"; caso = "C03";
        } else if (ultimoDoc) {
          sel = o; confirma = null; base = ultimoDoc; estado = "ajuste"; caso = "C04";
        } else {
          sel = o; confirma = null; base = null; estado = "declarada"; caso = "C02";
        }
      }
      continue;
    }
    const r = ev.r;
    if (estado !== "diferencia" || !contra) { ignoradas++; continue; }
    if (r.acto === "usar-documento" && Number(r.observacion_id) === Number(contra.id)) {
      sel = contra; confirma = null; contra = null; base = null; estado = "documento"; caso = "C06"; resuelto_por = r;
      ultimoDoc = sel.efectivo_en >= (ultimoDoc?.efectivo_en ?? "") ? sel : ultimoDoc;
    } else if (r.acto === "mantener-respuesta" && sel && Number(r.observacion_id) === Number(sel.id)) {
      if (sel.canal === "documento") { estado = "documento"; contra = null; }
      else { estado = "en-revision"; base = contra; contra = null; }
      caso = "C06"; resuelto_por = r;
    } else ignoradas++;
  }
  return { estado, seleccion: sel, confirma, contra, base, resuelto_por, caso, historia, ignoradas, n: observaciones.length };
}

/**
 * Las observaciones y resoluciones agrupadas por alcance, resueltas. `Map<clave, resultado>`.
 * `cortes`: `Map<"entidad|clave", día>` con el día de corte de cada ficha (`cortesDeFichas`), para
 * fechar la lectura de un estado con su corte (`fechaDelHecho`). Sin él, el día 1 de su periodo.
 */
export function resolverTodo({ observaciones = [], resoluciones = [], cortes = null } = {}) {
  const grupos = new Map();
  const grupo = (k) => grupos.get(k) ?? grupos.set(k, { observaciones: [], resoluciones: [] }).get(k);
  for (const o of observaciones) grupo(`${o.entidad}|${o.clave}|${o.campo}`).observaciones.push(o);
  for (const r of resoluciones) grupo(`${r.entidad}|${r.clave}|${r.campo}`).resoluciones.push(r);
  const out = new Map();
  for (const [k, g] of grupos) {
    if (!g.observaciones.length) continue;
    const [entidad, clave, campo] = k.split("|");
    out.set(k, { entidad, clave, campo, ...resolverDato({ ...g, corte: cortes?.get(`${entidad}|${clave}`) ?? null }) });
  }
  return out;
}

/** El día de corte de cada tarjeta, por su clave de alcance (`entidad|clave`). Filas del modelo. */
export function cortesDeFichas(tarjetas = []) {
  const out = new Map();
  for (const t of tarjetas) {
    const d = Number(t?.corte);
    if (t?.etiqueta && Number.isInteger(d) && d >= 1 && d <= 31) out.set(`tarjeta|${normalizarEtiqueta(t.etiqueta)}`, d);
  }
  return out;
}

/**
 * LA NOTA DEL ✓ que da un papel: la huella del documento registrado que lo dijo, o —para la lectura
 * de una INGESTA de estado (I6), que no es un documento registrado— la plantilla de siempre de la
 * marca automática con su periodo (`notaDeMarcaAutomatica`; su fecha es el día 1 del periodo).
 */
function notaDeObservacion(s) {
  if (s.evidencia) return notaDeDocumento(s.evidencia);
  if (s.origen === "lectura" && s.fuente === "estado-de-cuenta" && RE_FECHA.test(String(s.efectivo_en ?? ""))) return notaDeMarcaAutomatica(s.efectivo_en.slice(0, 7));
  return null;
}

/**
 * EL ✓ QUE LE TOCA al campo resuelto. Sólo un papel elegido (o que confirma) da una marca que
 * verifica, fechada con SU fecha y citando SU huella; una respuesta `declarado` se registra como
 * tal (jamás verifica); una diferencia cierra la confianza: sin marca. Un documento retirado ya no
 * sella, y un valor sin nada que atestiguar (`motivoSinValor`: un límite en cero) tampoco. Un
 * campo que no se verifica (el día de pago) no lleva marca nunca.
 */
export function marcaDeDato(r, { retirados = new Set() } = {}) {
  if (!r?.seleccion || !Object.hasOwn(CAMPOS[r.entidad] ?? {}, r.campo)) return null;
  const s = r.seleccion;
  // Lo que no tiene valor que atestiguar (un límite en cero) no lleva ✓ de nadie (`motivoSinValor`).
  if (motivoSinValor(r.entidad, r.campo, { [columnaDeCampo(r.entidad, r.campo)]: valorDeColumna(r.entidad, r.campo, s.valor) })) return null;
  if (r.estado === "documento" || r.estado === "confirmada") {
    if (s.evidencia && retirados.has(s.evidencia)) return null;
    return { fuente: s.fuente, verificado_en: s.efectivo_en, nota: notaDeObservacion(s) };
  }
  if (["declarada", "ajuste", "en-revision"].includes(r.estado) && s.fuente === "declarado" && s.efectivo_en) {
    return { fuente: "declarado", verificado_en: s.efectivo_en, nota: null };
  }
  return null;
}

/**
 * EL MATERIALIZADOR de los valores: la proyección con cada campo migrado tomado de su resolución.
 * Un alcance sin observaciones conserva lo que la última sesión dijo (convivencia).
 */
export function proyeccionConResoluciones(proy, porAlcance) {
  if (!proy || !porAlcance?.size) return proy;
  const out = { ...proy };
  for (const [entidad, prop] of Object.entries(LISTA_DE_ENTIDAD)) {
    out[prop] = (proy[prop] ?? []).map((fila) => {
      let nueva = fila;
      for (const [campo, def] of Object.entries(CAMPOS_MIGRADOS[entidad])) {
        const r = porAlcance.get(claveDeAlcance(entidad, fila.etiqueta, campo));
        if (!r?.seleccion) continue;
        nueva = nueva === fila ? { ...fila } : nueva;
        nueva[def.columna] = valorDeColumna(entidad, campo, r.seleccion.valor);
      }
      return nueva;
    });
  }
  return out;
}

/**
 * ¿Sigue abierta una solicitud? Se cumple cuando llega un papel del alcance DESPUÉS de pedirla; la
 * más reciente sin cumplir es la que espera. Derivado: nada se actualiza.
 */
export function solicitudAbierta(solicitudes = [], observaciones = []) {
  const ultima = [...solicitudes].sort((a, b) => String(a.pedido_en).localeCompare(String(b.pedido_en)) || a.id - b.id).at(-1);
  if (!ultima) return null;
  const cumplida = observaciones.some((o) => o.canal === "documento" && String(o.capturado_en) >= String(ultima.pedido_en));
  return cumplida ? null : ultima;
}

/**
 * ¿Lo único que le faltó a un acuse de `set-* --json` fue el ✓ porque el papel no dice lo que se usa
 * (`documento-discrepa`, I6)? Entonces SÍ se guardó la observación: no es un rechazo.
 */
export const soloDiferencia = (acuse) => acuse?.escrito === true && Array.isArray(acuse.errores) && acuse.errores.length > 0
  && acuse.errores.every((e) => e === "documento-discrepa");

/** Lo que la pantalla dice del estado, en palabras (sin valores). */
export const NOMBRES_DE_ESTADO = Object.freeze({
  "sin-observaciones": "sin observaciones",
  documento: "del documento",
  declarada: "tu respuesta",
  confirmada: "tu respuesta, confirmada por el documento",
  ajuste: "ajustado por ti · por revisar con documento",
  diferencia: "el documento dice otra cosa",
  "en-revision": "tu respuesta, en revisión",
});
