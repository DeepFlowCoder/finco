// minimo-del-estado — lo que un estado de cuenta ya cargado aporta de su tarjeta, con la regla que el
// capitán le enseñó al lector: el PAGO MÍNIMO (D4 del capitán 2026-12-01, `SPEC-onboarding§buscar-en-estado`,
// recibo 0427) y, desde la pieza 3 de FIC-17 (`SPEC-onboarding§estado-llena-datos`), también tasa, día de
// corte y día límite de pago (`CAMPOS_DEL_ESTADO`).
//
// «Búscalo en tu estado»: la persona señala el dato UNA vez en un estado ya cargado (`señalar`, que
// aprende el ancla en `perfiles.json`) y los meses siguientes se llenan solos al cargar su estado. Este
// módulo es la mitad de «se llenan solos»: la ingesta resuelve la regla aprendida sobre las páginas del
// documento y entrega una OBSERVACIÓN del papel, que decide el resolvedor de siempre (`aplicarObservaciones`).
//
// El CAT NO está: viaja pegado a su supuesto (`dato-resolucion`, `CAMPOS_MIGRADOS`) y resolver la cifra
// sola lo separaría de él. Se sigue señalando una vez, pero no llega solo. Tampoco el LÍMITE: hacerlo
// señalable cierra su carril de teclear (la entrevista del asesor y Huecos lo piden tecleado) y la mayoría
// de los estados ni lo imprimen; queda como decisión aparte.
//
// PURO: no lee disco ni reloj. El papel sigue siendo el juez: sin regla, sin cuadre o leído por OCR, NO
// se observa nada y se dice por qué.

import { CADUCA_DIAS, fechaDeEstado } from "./verificacion.mjs";
import { fechaDelHecho } from "./dato-resolucion.mjs";
import { resolverRegla, parseFecha } from "./pdf-anclas.mjs";
import { parseImporteACentavos, parsePorcentaje } from "./pdf-estado.mjs";
import { LECTURA_POR_CAMPO } from "./campos-senalables.mjs";

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * LA FECHA DEL PAPEL de un mínimo leído de un estado: el día de corte de su tarjeta en el mes del estado
 * (la regla de `fechaDelHecho`), porque el mínimo es un hecho de ESE corte. Sin corte, o si el corte del
 * mes todavía no llega (un banco cuya etiqueta nombra el mes siguiente), la cota inferior: el día 1.
 *
 * No es el día 1 a secas: la marca caduca a `CADUCA_DIAS["tarjeta.pago_minimo"]` desde esta fecha, y
 * contada desde el día 1 el mínimo de un estado recién cargado nacería vencido antes de que llegue el
 * siguiente. Tampoco es hoy: el estado del mes que viene (fechado igual) quedaría como historia (C09)
 * frente a un señalamiento fechado hoy, y el mes no se llenaría solo.
 */
export function fechaDelMinimo({ periodo, corte = null, hoy = null } = {}) {
  const base = fechaDeEstado(periodo);
  if (!base) return null;
  const f = fechaDelHecho({ origen: "lectura", fuente: "estado-de-cuenta", efectivo_en: base }, Number.isInteger(corte) ? corte : null);
  return RE_FECHA.test(String(hoy ?? "")) && f > hoy ? base : f;
}

/**
 * Los campos de la TARJETA que un estado aporta solo: los señalables que se fechan con su estado
 * (`delCorte`). Sale de `LECTURA_POR_CAMPO`, no de una segunda lista: un campo nuevo se declara allá.
 */
export const CAMPOS_DEL_ESTADO = Object.freeze(
  Object.entries(LECTURA_POR_CAMPO).filter(([, c]) => c.entidad === "tarjeta" && c.delCorte === true).map(([campo]) => campo),
);

/** La regla aprendida de ese campo para ese banco, o null. */
export function reglaDelCampo(perfiles, emisor, campo) {
  return (perfiles?.emisores?.[emisor]?.reglas ?? []).find((r) => r?.campo === campo) ?? null;
}

/** La regla aprendida del pago mínimo para ese banco, o null. */
export const reglaDelMinimo = (perfiles, emisor) => reglaDelCampo(perfiles, emisor, "pago_minimo");

/**
 * El valor leído, como lo guarda la observación (la forma de `CAMPOS_MIGRADOS`): centavos para un
 * importe, el número para un porcentaje, el DÍA para una fecha de corte o de pago. Null si no sirve:
 * un importe negativo o una tasa en cero (el hueco sin llenar, no un dato).
 */
function valorDeObservacion(campo, texto) {
  const tipo = LECTURA_POR_CAMPO[campo].tipo;
  if (tipo === "IMPORTE") {
    const c = parseImporteACentavos(texto);
    return Number.isInteger(c) && c >= 0 ? String(c) : null;
  }
  if (tipo === "PORCENTAJE") {
    const p = parsePorcentaje(texto);
    return p != null && p > 0 ? String(p) : null;
  }
  const dia = parseFecha(texto)?.dia;
  return Number.isInteger(dia) ? String(dia) : null;
}

/**
 * La OBSERVACIÓN de un campo (el pago mínimo por omisión) que una ingesta aceptada aporta SOLA, o por qué no.
 *
 * Bordes, en orden (cada uno fail-closed, como `observacionDeSaldoDesdeEstado`):
 *   1. sin carpeta (`institucion`) no se adivina la tarjeta;
 *   2. la lectura tiene que declararse ("texto" u "ocr": un estado de imagen que cuadra confirma igual);
 *   3. el CUADRE tiene que venir verde: un PDF mal leído no es un estado de cuenta;
 *   4. una sola tarjeta declara esa carpeta;
 *   5. el estado sigue vigente para el campo (`CADUCA_DIAS`; sin caducidad los estables) desde la fecha de su corte;
 *   6. el banco tiene la regla aprendida (`perfil-sin-regla`: todavía nadie la señaló);
 *   7. la regla resuelve UNA fila de este documento (`ancla-no-encontrada` · `ancla-ambigua`);
 *   8. el valor es un importe no negativo.
 *
 * Los arreglos de una fila del DETALLE no la niegan (a diferencia del saldo): el mínimo no sale del
 * detalle, sale de su propia fila impresa, y el cuadre exacto sigue siendo la puerta.
 *
 * LEAK-SAFE: el valor viaja DENTRO de la observación hacia el libro; quien llama imprime la etiqueta,
 * el motivo y el estado resuelto.
 */
export function observacionDeCampoDesdeEstado({
  campo = "pago_minimo", tarjetas = [], institucion, periodo, cuadre, lectura, hoy, regla = null, paginas = [],
} = {}) {
  if (!CAMPOS_DEL_ESTADO.includes(campo)) return { ok: false, motivo: "campo-no-leible-del-estado" };
  const inst = String(institucion ?? "").trim().toLowerCase();
  if (!inst) return { ok: false, motivo: "institucion-ausente" };
  if (lectura !== "texto" && lectura !== "ocr") return { ok: false, motivo: "lectura-no-declarada" };
  if (!cuadre || cuadre.verificable !== true) return { ok: false, motivo: "cuadre-ausente" };
  if (cuadre.ok !== true) return { ok: false, motivo: "extraccion-no-cuadra" };
  const matches = tarjetas.filter((t) => String(t.institucion ?? "").trim().toLowerCase() === inst);
  if (matches.length === 0) return { ok: false, motivo: "sin-tarjeta-para-institucion" };
  if (matches.length > 1) return { ok: false, motivo: "institucion-ambigua" };
  const tarjeta = matches[0];
  if (!RE_FECHA.test(String(hoy ?? ""))) return { ok: false, motivo: "hoy-invalido", etiqueta: tarjeta.etiqueta };
  const fecha = fechaDelMinimo({ periodo, corte: Number(tarjeta.corte), hoy });
  if (!fecha) return { ok: false, motivo: "periodo-invalido", etiqueta: tarjeta.etiqueta };
  const dias = diasEntre(fecha, hoy);
  if (dias < 0) return { ok: false, motivo: "estado-en-el-futuro", etiqueta: tarjeta.etiqueta };
  const caduca = CADUCA_DIAS[`tarjeta.${campo}`];
  if (caduca != null && dias > caduca) return { ok: false, motivo: "estado-fuera-de-vigencia", etiqueta: tarjeta.etiqueta };
  if (!regla) return { ok: false, motivo: "perfil-sin-regla", etiqueta: tarjeta.etiqueta };
  const r = resolverRegla(paginas, regla);
  if (!r.ok) return { ok: false, motivo: r.motivo, etiqueta: tarjeta.etiqueta };
  const valor = valorDeObservacion(campo, r.valor);
  if (valor == null) return { ok: false, motivo: "valor-no-convertible", etiqueta: tarjeta.etiqueta };
  return {
    ok: true,
    etiqueta: tarjeta.etiqueta,
    observacion: {
      entidad: "tarjeta", etiqueta: tarjeta.etiqueta, campo, valor,
      canal: "documento", fuente: "estado-de-cuenta", efectivo_en: fecha, evidencia: null, origen: "lectura",
    },
  };
}

/** El pago mínimo, como siempre: la lectura de los demás campos va por `observacionDeCampoDesdeEstado`. */
export const observacionDeMinimoDesdeEstado = (args = {}) => observacionDeCampoDesdeEstado({ ...args, campo: "pago_minimo" });

/** Cómo se nombra cada campo en lo que la terminal dice. */
export const NOMBRE_DEL_CAMPO = Object.freeze({
  pago_minimo: "el pago mínimo", tasa: "la tasa", corte: "el día de corte", pago: "el día límite de pago"
});

/** Lo que la terminal dice de cada motivo (sin cifras), con el nombre del campo que se buscaba. */
const explicaciones = (n) => Object.freeze({
  "perfil-sin-regla": `el lector todavía no sabe dónde imprime este banco ${n}: búscalo una vez en tu estado (Poner al día) y los meses siguientes se llenan solos.`,
  "ancla-no-encontrada": "la regla aprendida no encontró su renglón en este estado: el banco pudo cambiar su formato. Vuelve a buscarlo en tu estado.",
  "ancla-ambigua": "la regla aprendida cae en más de un renglón de este estado: no se elige uno en silencio. Vuelve a buscarlo en tu estado.",
  "extraccion-no-cuadra": `el estado no cuadró: un PDF mal leído no aporta ${n}.`,
  "estado-fuera-de-vigencia": `el estado ya no está vigente para ${n}.`,
});

export const EXPLICA_MINIMO = explicaciones(NOMBRE_DEL_CAMPO.pago_minimo);

/** La explicación de un motivo para un campo, o null si el motivo no tiene una. */
export const explicaDelCampo = (campo, motivo) => explicaciones(NOMBRE_DEL_CAMPO[campo] ?? "el dato")[motivo] ?? null;
