// Compuerta ÚNICA de salida del asesor. Fail-closed: primero valida la forma y el
// vocabulario cerrado; después pasa el sobre serializado por los reconocedores del repo.

import { scanLine } from "../finance-recognizers.mjs";
import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import { CLASES_DE_HUECO, VOCABULARIO_DEL_CATALOGO } from "./cuestionario.mjs";
import { ESTADOS_DE_COBERTURA } from "./entrevista.mjs";
import { TIPOS_SEGURO } from "../seguros.mjs";
import { RE_HUELLA_IDENTIDAD } from "./huella-identidad.mjs";
import { APLICA_CON, ERRORES_DE_PROPUESTA, ESTADOS_DE_PROPUESTA, RE_PROPUESTA, VALIDACIONES } from "./propuestas.mjs";
import { ACTOS_PREPARABLES, APLICA_CON_PREPARADO, ERRORES_DE_PREPARADO, RE_PREPARADO } from "./preparados.mjs";

const RE_MES = /^\d{4}-\d{2}$/;
const RE_GENERICA = /^(?:tarjeta [A-Z]+|préstamo [1-9]\d*|seguro [1-9]\d*)$/;
const RE_CATEGORIA = /^(?:gasto|ingreso|mecanica)\.[a-z0-9-]+$|^sin-categoria$/;

const VALORES_CERRADOS = new Set([
  ...NOMBRES_DE_HERRAMIENTA,
  "B+C", "C", "avalancha", "bola-de-nieve", "utilizacion",
  "tarjeta", "prestamo", "conservador", "moderado", "agresivo",
  "alcanza", "no-alcanza", "sube", "baja", "igual", "no-disponible",
  "confiable", "sin-datos", "no-confiable", "ciego", "vacia", "parcial", "completa",
  "ingreso-incompleto", "no-sobra", "verificado", "vencido", "solo-declarado",
  "nunca-verificado", "tasa-ausente", "campo-vacio", "limite-en-cero",
  "calendario-pagos", "deuda-total", "tablero:gestion-deuda",
  "saldo", "limite", "tasa", "corte", "pago", "monto",
  // §documentos-6 (D-H (a), GO del capitán 2026-10-07, ensanche de §frontera-R0): la salida
  // `seguros:cobertura`, el TIPO de seguro y su ESTADO de cobertura. Vocabulario cerrado del repo.
  "seguros:cobertura", ...TIPOS_SEGURO, ...ESTADOS_DE_COBERTURA,
]);

/**
 * §asesor-A8 (D1): ids, bloques, tipos, opciones, clases, entidades y campos del catálogo de la
 * entrevista. Vocabulario cerrado escrito en el repo, admitido como VALOR; como CLAVE sólo entran
 * las clases de hueco (`por_clase`). El TEXTO de las preguntas no entra acá (ver más abajo).
 */
const VALORES_DE_CATALOGO = VOCABULARIO_DEL_CATALOGO;
const CLAVES_DE_CLASE = new Set(CLASES_DE_HUECO);

/**
 * §asesor-A8.2 (PR 2): el acuse de `proponer-cambio` y los conteos de `propuestas-pendientes`. Los
 * errores salen de UN vocabulario cerrado (`ERRORES_DE_PROPUESTA`) y bajo la clave `errores`; los
 * estados, como valor o como clave de `por_estado`; el id de propuesta, sólo con su forma fija.
 */
const VALORES_DE_PROPUESTA = new Set([...VALIDACIONES, APLICA_CON, ...ESTADOS_DE_PROPUESTA, ...ACTOS_PREPARABLES, APLICA_CON_PREPARADO]);
const RE_VENCE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CLAVES_DE_ESTADO = new Set(ESTADOS_DE_PROPUESTA);

const CLAVES = new Set([
  "herramienta", "nivel", "hoy_mes", "n_alerta", "cortes", "deuda", "corte_dia",
  "pago_dia", "corte_mes", "pago_mes", "dias_a_pago", "alerta", "procedencia",
  "cobertura", "confianza", "estado", "n_evaluados", "n_faltan", "por_motivo",
  "exigibles", "cargados", "mes", "ajuste", "abono_disponible_centavos", "veredicto",
  "motivo", "metodo", "deuda_centavos", "a_favor_centavos", "neto_centavos", "completo",
  "por_tipo", "orden", "posicion", "tipo", "saldo_centavos", "tasa_pct", "grupo_tasa",
  "n_sin_dato", "n_movimientos", "por_categoria", "por_necesidad", "necesario",
  "discrecional", "mixto", "sin_categoria", "delta_total_centavos", "direccion",
  "atribucion", "n_snapshots_comparados", "inicio_mes", "saldado_todo_mes",
  "abono_mensual_centavos", "interes_total_centavos", "por_deuda", "saldado_mes",
  "n_sin_tasa", "categoria", "factor_pct", "delta_abono_centavos",
  "abono_resultante_centavos", "n_meses_base", "salidas", "salida", "faltantes", "campo",
  // §asesor-A8.2 — `siguiente-pregunta`, y nada más que lo enumerado ahí.
  "bloque", "n_pendientes", "n_bloques_pendientes", "por_clase", "preguntas", "pregunta_id",
  "texto", "porque", "tipo_respuesta", "opciones", "entidad", "huella_identidad", "cifra_por_stdin",
  // §asesor-A8.2 — `proponer-cambio` y `propuestas-pendientes`. NINGUNA lleva la respuesta.
  "n_propuestas", "n_rechazadas", "propuestas", "propuesta", "validacion", "errores", "aplica_con",
  "por_estado", "n_caducan_en_7_dias",
  // §documentos-6 (D-H (a)): la cobertura de seguros. Tipo y seudónimo van bajo `tipo` y `deuda`;
  // el mes de vencimiento es FECHA-MES. NADA MÁS: ni aseguradora, ni fecha con día, ni prima, ni suma.
  "seguros", "estado_vigencia", "vence_mes", "n_sin_poliza", "n_sin_leer",
  // FC-Entry 116 — `tus-tarjetas`: kind, pseudonym, due date, the statement's minimum and three counts; and `preparar-acto`: the
  // act's name, the draft's id and the validation. The draft's content (account, date, amount) never has a key here.
  "tarjetas", "n_tarjetas", "vence", "pago_minimo_centavos", "n_por_clasificar", "n_a_confirmar", "n_preparados", "acto", "preparado",
  // FC-Entry 117 — the statement cards of `tus-tarjetas`, as three counts beside the coverage they were judged on. Never an
  // account, an institution, a month or a file.
  "n_estados_faltantes", "n_estados_atrasados", "n_estados_por_incorporar",
]);

/**
 * Las ÚNICAS claves bajo las que puede ir texto de una pregunta, y sólo si es miembro EXACTO del
 * catálogo (`CATALOGO_TEXTOS`, que el transmisor pasa como `textosPermitidos`). Un texto del
 * catálogo bajo otra clave sigue siendo texto libre para la compuerta, y se niega.
 */
const CLAVES_DE_CATALOGO = new Set(["texto", "porque"]);

const CLAVES_PROHIBIDAS = /^(?:descripcion|contraparte|comercio|cuenta|clabe|rfc|curp|tarjeta_numero|numero_cuenta|referencia|archivo|origen_sha256|linea_hash|titular|fecha|aseguradora)$/i;

function error(motivo, ruta = "$") {
  return { ok: false, motivo, ruta };
}

function validarValor(valor, ruta, categorias, textos) {
  if (valor === null || typeof valor === "boolean") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? null : error("numero-invalido", ruta);
  if (typeof valor === "string") {
    if (RE_MES.test(valor) || RE_GENERICA.test(valor) || VALORES_CERRADOS.has(valor) || VALORES_DE_CATALOGO.has(valor) || VALORES_DE_PROPUESTA.has(valor) || categorias.has(valor)) return null;
    return error("texto-no-autorizado", ruta);
  }
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i++) {
      const e = validarValor(valor[i], `${ruta}[${i}]`, categorias, textos);
      if (e) return e;
    }
    return null;
  }
  if (!valor || typeof valor !== "object") return error("tipo-no-autorizado", ruta);
  for (const [clave, hijo] of Object.entries(valor)) {
    if (CLAVES_PROHIBIDAS.test(clave)) return error("clave-sensible", `${ruta}.${clave}`);
    if (!CLAVES.has(clave) && !categorias.has(clave) && !VALORES_CERRADOS.has(clave) && !CLAVES_DE_CLASE.has(clave) && !CLAVES_DE_ESTADO.has(clave)) {
      return error("clave-no-autorizada", `${ruta}.${clave}`);
    }
    if (CLAVES_DE_CATALOGO.has(clave)) {
      if (typeof hijo !== "string" || !textos.has(hijo)) return error("texto-no-autorizado", `${ruta}.${clave}`);
      continue;
    }
    if (clave === "propuesta") {
      if (hijo !== null && !(typeof hijo === "string" && RE_PROPUESTA.test(hijo))) return error("propuesta-invalida", `${ruta}.${clave}`);
      continue;
    }
    if (clave === "preparado") {
      if (hijo !== null && !(typeof hijo === "string" && RE_PREPARADO.test(hijo))) return error("preparado-invalido", `${ruta}.${clave}`);
      continue;
    }
    if (clave === "vence") {
      if (hijo !== null && !(typeof hijo === "string" && RE_VENCE.test(hijo))) return error("fecha-no-autorizada", `${ruta}.${clave}`);
      continue;
    }
    if (clave === "errores") {
      if (!Array.isArray(hijo)) return error("tipo-no-autorizado", `${ruta}.${clave}`);
      for (let i = 0; i < hijo.length; i++) {
        if (!ERRORES_DE_PROPUESTA.has(hijo[i]) && !ERRORES_DE_PREPARADO.has(hijo[i])) return error("texto-no-autorizado", `${ruta}.${clave}[${i}]`);
      }
      continue;
    }
    if (clave === "huella_identidad") {
      if (hijo !== null && !(typeof hijo === "string" && RE_HUELLA_IDENTIDAD.test(hijo))) return error("huella-invalida", `${ruta}.${clave}`);
      continue;
    }
    const e = validarValor(hijo, `${ruta}.${clave}`, categorias, textos);
    if (e) return e;
  }
  return null;
}

/**
 * @returns {{ok:true, texto:string}|{ok:false,motivo:string,ruta?:string,categorias?:string[]}}
 */
export function filtrarSalida(nombre, salida, { categoriasPermitidas = [], textosPermitidos = [] } = {}) {
  if (!NOMBRES_DE_HERRAMIENTA.includes(nombre)) return error("herramienta-no-autorizada");
  if (!salida || salida.herramienta !== nombre) return error("sobre-no-corresponde");
  const categorias = new Set(categoriasPermitidas.filter((x) => RE_CATEGORIA.test(x)));
  categorias.add("sin-categoria");
  const textos = new Set(textosPermitidos);
  const forma = validarValor(salida, "$", categorias, textos);
  if (forma) return forma;

  const texto = JSON.stringify(salida);
  // Una huella de 64 hex al azar puede parecerse a una tarjeta; `validarValor` ya fijó su forma exacta,
  // así que el reconocedor mira el sobre sin ese valor opaco (no es dato del hogar).
  const paraEscanear = JSON.stringify(salida, (clave, v) => (clave === "huella_identidad" && typeof v === "string" && RE_HUELLA_IDENTIDAD.test(v) ? null : v));
  const hits = [...new Set(paraEscanear.split("\n").flatMap((linea) => scanLine(linea)))];
  if (hits.length > 0) return { ok: false, motivo: "reconocedor-sensible", categorias: hits };
  return { ok: true, texto };
}
