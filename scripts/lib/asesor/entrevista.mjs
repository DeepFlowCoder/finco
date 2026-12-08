// La ENTREVISTA del asesor (`SPEC-finanzas§asesor-A8`): de los estados que el repo YA calcula a
// preguntas del catálogo, ordenadas por impacto y servidas por bloques. PURO: recibe el modelo ya
// leído y dos funciones (seudónimo y huella); no abre sqlite, no lee disco, no conoce MCP.
//
// ACÁ NO SE JUZGA NADA NUEVO. Cada hueco sale de un juez que ya existe y que otra superficie ya
// imprime: `estadoDeEntidad` + `viaDeSlot` (verificar listar), `contadorHoy` (el plazo agotado),
// `ordenPayoff` (la excepción ambigua de estrategia-deuda), `declaracionesVigentes` (pagos),
// `claseDeGastoFijo` (compromisos), el ingreso de `construirPresupuesto` (presupuesto). Si una
// pregunta necesitara un `if` sobre un valor que ningún juez emite, la pregunta está mal puesta.
//
// LO QUE SALE NO LLEVA NI UNA ETIQUETA REAL: el sujeto viaja como seudónimo (`tarjeta A`,
// `préstamo 1`, `seguro 1`) y como `huella_identidad` (un HMAC con la clave local). La etiqueta se usa ADENTRO
// para resolver esas dos cosas y no se copia a la instancia.
//
// LO QUE SE CONTESTA HABLANDO ES SÓLO LO QUE SE TECLEA (§asesor-A8.2): un hueco cuya vía es
// señalar o atestiguar, o uno de una entidad sin seudónimo, no se pregunta: va como la acción
// `confirmar-en-terminal`, que lo nombra y da el comando.

import { documentosSinLeer, ENTIDAD_DE_TIPO } from "../documentos.mjs";
import { claseDeGastoFijo } from "../gasto-fijo.mjs";
import { etiquetasEquivalentes, normalizarEtiqueta } from "../identidad-entidad.mjs";
import { viaDeSlot } from "../plan-verificacion.mjs";
import { TIPOS_SEGURO, vigenciaDeSeguro } from "../seguros.mjs";
import { ordenPayoff } from "../tarjetas.mjs";
import { estadoDeEntidad, indexar } from "../verificacion.mjs";
import { BLOQUES, CLASES_DE_HUECO, CUESTIONARIO, MAX_POR_BLOQUE, TIPOS_DE_SEGURO_PREGUNTADOS, preguntaPorId } from "./cuestionario.mjs";

function porEntidad(modelo) {
  return {
    tarjeta: modelo.tarjetas ?? [], prestamo: modelo.prestamos ?? [],
    cuenta: modelo.cuentas ?? [], gasto_fijo: modelo.gastosFijos ?? [],
    evento: modelo.eventos ?? [], ingreso: modelo.ingresos ?? [],
    prestacion: modelo.prestaciones ?? [], seguro: modelo.seguros ?? [],
  };
}

/** Los estados de verificación por entidad: UNA definición, la comparten las herramientas. */
export function estadosDelModelo(modelo) {
  const idx = indexar(modelo.verificaciones ?? []);
  return Object.fromEntries(Object.entries(porEntidad(modelo)).map(([entidad, filas]) => [
    entidad, estadoDeEntidad(entidad, filas, idx, modelo.hoy ?? null),
  ]));
}

const CON_SEUDONIMO = new Set(["tarjeta", "prestamo", "seguro"]);

/**
 * Los estados de cobertura de un seguro, en vocabulario CERRADO (`SPEC-finanzas§documentos-6`).
 * `vigente`·`por-vencer`·`vencido`·`sin-vigencia` son de `vigenciaDeSeguro` (el MISMO juez de la
 * entidad); `no-contratado`·`cancelado` son la declaración de la fila; `sin-poliza` es un contratado
 * sin documento registrado; `sin-dato` es un tipo preguntado sin ninguna fila.
 */
export const ESTADOS_DE_COBERTURA = Object.freeze([
  "vigente", "por-vencer", "vencido", "sin-vigencia", "no-contratado", "cancelado", "sin-poliza", "sin-dato",
]);

/**
 * LA COBERTURA DE SEGUROS, por fila y por tipo (`SPEC-finanzas§documentos-6`, D-H (a)). UN juez para
 * las dos superficies que la dicen: la salida `seguros:cobertura` de `que-falta-verificar` y el bloque
 * `seguros` de la entrevista (y el censo la cuenta). No juzga nada nuevo: compone la fila declarada,
 * el registro de documentos (`documento`, por sujeto) y `vigenciaDeSeguro`.
 *
 * Sin el insumo (`modelo.seguros` o `modelo.documentos` ausentes) devuelve null: no se afirma que
 * falta una póliza que nadie leyó (ciego ≠ vacío).
 *
 * @returns {null|{filas:Array<{tipo:string, etiqueta:string|null, estado:string, vence_mes:string|null}>, n_sin_poliza:number, n_sin_leer:number}}
 */
export function coberturaDeSeguros(modelo) {
  if (!Array.isArray(modelo.seguros) || !Array.isArray(modelo.documentos)) return null;
  const polizas = modelo.documentos.filter((d) => ENTIDAD_DE_TIPO[d.tipo] === "seguro" && d.sujeto_entidad === "seguro");
  const conPoliza = (etiqueta) => polizas.some((d) => etiquetasEquivalentes(d.sujeto_etiqueta, etiqueta));
  const filas = [];
  for (const s of modelo.seguros) {
    const tipo = TIPOS_SEGURO.has(s.tipo) ? s.tipo : "otro";
    let estado;
    let vence_mes = null;
    if (s.estado === "no-contratado" || s.estado === "cancelado") estado = s.estado;
    else if (!conPoliza(s.etiqueta)) estado = "sin-poliza";
    else {
      estado = vigenciaDeSeguro(s, modelo.hoy).estado;
      if (estado !== "sin-vigencia") vence_mes = String(s.vigencia_hasta).slice(0, 7);
    }
    filas.push({ tipo, etiqueta: s.etiqueta, estado, vence_mes });
  }
  for (const tipo of TIPOS_DE_SEGURO_PREGUNTADOS) {
    if (!modelo.seguros.some((s) => s.tipo === tipo)) filas.push({ tipo, etiqueta: null, estado: "sin-dato", vence_mes: null });
  }
  return {
    filas,
    n_sin_poliza: filas.filter((f) => f.estado === "sin-poliza").length,
    n_sin_leer: documentosSinLeer(polizas, modelo.verificaciones ?? []).length,
  };
}
const ORDEN_DE_CATALOGO = new Map(CUESTIONARIO.map((p, i) => [p.id, i]));

/** Las preguntas de TECLEAR del catálogo, por `entidad.campo` (sólo las de clase `campos`). */
const TECLEABLES = new Map(CUESTIONARIO
  .filter((p) => p.clase === "campos" && p.tipo !== "accion" && p.entidad && p.campo)
  .map((p) => [`${p.entidad}.${p.campo}`, p]));

/**
 * Todas las instancias pendientes de la entrevista, en orden de impacto.
 * @param {object} modelo el de `leerModeloAsesor` (o un fixture con la misma forma)
 * @param {{seudonimo?:(entidad:string, etiqueta:string)=>string|null, huella?:(entidad:string, etiqueta:string)=>string|null, suprimidas?:{claves:Set<string>, familias:Set<string>}|null}} o
 * @returns {Array<{pregunta:object, entidad:string|null, deuda:string|null, campo:string|null, huella_identidad:string|null}>}
 */
export function huecosDeLaEntrevista(modelo, { seudonimo = () => null, huella = () => null, suprimidas = null } = {}) {
  const out = [];
  const agregar = (id, { entidad = null, etiqueta = null, campo = undefined, vence_mes = null } = {}) => {
    const pregunta = preguntaPorId(id);
    if (!pregunta) throw new Error(`pregunta-fuera-del-catalogo:${id}`);
    const conSujeto = entidad && etiqueta != null;
    out.push({
      pregunta,
      entidad: entidad ?? pregunta.entidad,
      deuda: conSujeto && CON_SEUDONIMO.has(entidad) ? seudonimo(entidad, etiqueta) : null,
      campo: campo === undefined ? pregunta.campo : campo,
      huella_identidad: conSujeto ? huella(entidad, etiqueta) : null,
      vence_mes,
    });
  };

  // 1 · el ingreso del hogar (gobierna la capacidad de abono). Sólo si el juez dijo que NO está.
  if (modelo.presupuesto?.ingreso?.completo === false) agregar("ingreso-por-registrar");

  // 3-4 · campos sin verificar. La vía la decide `viaDeSlot`, igual que en el plan de huecos.
  const estados = estadosDelModelo(modelo);
  for (const [entidad, filas] of Object.entries(estados)) {
    // Los campos de un seguro los trae la PÓLIZA: su bloque pide el documento (abajo), no campo por campo.
    if (entidad === "seguro") continue;
    for (const fila of filas) {
      for (const c of fila.campos) {
        const agotado = c.es_contador && c.contador?.motivo === "agotado";
        if (c.verificado && !agotado) continue;
        const via = agotado ? "teclear" : viaDeSlot({ entidad, campo: c.campo, presente: c.presente });
        const tecleable = TECLEABLES.get(`${entidad}.${c.campo}`);
        if (via === "teclear" && tecleable && CON_SEUDONIMO.has(entidad)) {
          agregar(tecleable.id, { entidad, etiqueta: fila.etiqueta });
        } else {
          agregar("confirmar-en-terminal", { entidad, etiqueta: fila.etiqueta, campo: c.campo });
        }
      }
    }
  }

  // 4 · más de una deuda marcada prioritaria: el orden se niega; se pregunta por cada marcada.
  const tarjetas = modelo.tarjetas ?? [];
  const prestamos = modelo.prestamos ?? [];
  let orden = null;
  try { orden = ordenPayoff(tarjetas, prestamos, "avalancha"); } catch { orden = null; }
  if (orden && !orden.ok && orden.motivo === "excepcion-ambigua") {
    for (const etiqueta of orden.etiquetas ?? []) {
      if (prestamos.some((p) => p.etiqueta === etiqueta)) agregar("prestamo-prioritaria", { entidad: "prestamo", etiqueta });
    }
  }

  // 6 · E6 → `set-prestamo --dia-pago` (D4, migración 0040): abierta mientras el préstamo no tenga SU día.
  for (const p of prestamos) if (p.dia_pago == null) agregar("prestamo-dia-pago", { entidad: "prestamo", etiqueta: p.etiqueta });

  // 5 · las declaraciones del modo ahorro que hoy rigen POR DEFECTO. Sin el insumo, no se afirma.
  const d = modelo.declaraciones;
  if (d && typeof d === "object") {
    if (d.nivel_de_ajuste == null) agregar("nivel-de-ajuste");
    if (d.pct_mixto_necesario == null) agregar("pct-mixto-necesario");
    if (d.pct_sincat_necesario == null) agregar("pct-sincat-necesario");
  }

  // 6 · gastos fijos sin clase de flujo (el juez es `claseDeGastoFijo`, que NIEGA con motivo).
  for (const g of modelo.gastosFijos ?? []) {
    if (!claseDeGastoFijo(g).ok) agregar("gasto-fijo-clase", { entidad: "gasto_fijo", etiqueta: g.etiqueta });
  }

  // 7 · movimientos sin categoría: UNA acción, no una por fila (las filas no viajan).
  if ((modelo.filas ?? []).some((f) => f.categoria == null || f.categoria === "sin-categoria")) agregar("categorias-residuo");

  // 8 · E1 → `set-meta`: un gasto grande planeado. Pendiente mientras ninguna meta tenga monto y
  // fecha; dentro de eso, cada pregunta sigue abierta mientras la meta «gasto-grande» no tenga SU
  // campo (el monto, o el mes). Contestar una no calla a la otra: son dos campos.
  if (Array.isArray(modelo.metas) && !modelo.metas.some((m) => m.target_centavos != null && m.deadline != null)) {
    for (const p of CUESTIONARIO.filter((q) => q.entidad === "meta")) {
      const meta = modelo.metas.find((m) => normalizarEtiqueta(m.etiqueta ?? "") === normalizarEtiqueta(p.etiqueta_sugerida));
      const columna = p.campo === "target" ? "target_centavos" : p.campo;
      if (meta?.[columna] == null) agregar(p.id);
    }
  }

  // 9 · E9: deudas retiradas sin motivo.
  for (const r of modelo.retiradas ?? []) {
    if (r.motivo == null || String(r.motivo).trim() === "") agregar("retiro-motivo", { entidad: r.entidad, etiqueta: r.etiqueta });
  }

  // 10 · escalares del perfil. `perfil === null` es «no hay fila» (se pregunta); ausente, no se afirma.
  if (modelo.perfil !== undefined) {
    if (modelo.perfil?.dependientes == null) agregar("dependientes");
    if (modelo.perfil?.caja_chica == null) agregar("caja-chica");
  }

  // 11 · seguros (`§documentos-6`): lo que dice `coberturaDeSeguros`, el MISMO juez de la salida
  // `seguros:cobertura`. Un tipo sin fila pregunta «¿no la tienen, o falta subirla?»; un contratado
  // sin póliza, y uno por vencer o vencido, mandan a subir el papel.
  const cobertura = coberturaDeSeguros(modelo);
  for (const f of cobertura?.filas ?? []) {
    if (f.estado === "sin-dato") agregar(`seguro-${f.tipo}-sin-dato`);
    else if (f.estado === "sin-poliza") agregar("seguro-sin-poliza", { entidad: "seguro", etiqueta: f.etiqueta });
    else if (f.estado === "por-vencer" || f.estado === "vencido") {
      agregar("seguro-renovacion", { entidad: "seguro", etiqueta: f.etiqueta, vence_mes: f.vence_mes });
    }
  }

  // Lo que ya tiene propuesta pendiente no se vuelve a preguntar (`instanciasSuprimidas`).
  const vivas = suprimidas
    ? out.filter((x) => !suprimidas.claves.has(`${x.pregunta.id}|${x.huella_identidad ?? ""}`))
    : out;
  return vivas
    .map((x, i) => ({ x, i }))
    .sort((a, b) => a.x.pregunta.impacto - b.x.pregunta.impacto
      || ORDEN_DE_CATALOGO.get(a.x.pregunta.id) - ORDEN_DE_CATALOGO.get(b.x.pregunta.id)
      || a.i - b.i)
    .map(({ x }) => x);
}

/** Cuántas instancias por clase y por bloque (todas las clases y bloques, con cero). */
export function conteosDeLaEntrevista(instancias) {
  const por_clase = Object.fromEntries(CLASES_DE_HUECO.map((c) => [c, 0]));
  const por_bloque = Object.fromEntries(BLOQUES.map((b) => [b, 0]));
  for (const x of instancias) {
    por_clase[x.pregunta.clase]++;
    por_bloque[x.pregunta.bloque]++;
  }
  return { n_pendientes: instancias.length, por_clase, por_bloque };
}

/** Los bloques con algo pendiente, del de mayor impacto al de menor (desempata `BLOQUES`). */
export function bloquesPendientes(instancias) {
  const impacto = new Map();
  for (const x of instancias) {
    const b = x.pregunta.bloque;
    impacto.set(b, Math.min(impacto.get(b) ?? Infinity, x.pregunta.impacto));
  }
  return [...impacto.keys()].sort((a, b) => impacto.get(a) - impacto.get(b) || BLOQUES.indexOf(a) - BLOQUES.indexOf(b));
}

/**
 * UN bloque de preguntas (D3: una llamada = un bloque de a lo más `MAX_POR_BLOQUE`). Sin `bloque`
 * se sirve el de mayor impacto con algo pendiente; con `bloque`, ése (aunque esté vacío).
 */
export function bloqueDePreguntas(instancias, { bloque = null, max = MAX_POR_BLOQUE } = {}) {
  if (bloque !== null && !BLOQUES.includes(bloque)) throw new Error("bloque-desconocido");
  if (!Number.isInteger(max) || max < 1 || max > MAX_POR_BLOQUE) throw new Error("max-invalido");
  const pendientes = bloquesPendientes(instancias);
  const elegido = bloque ?? pendientes[0] ?? null;
  const { n_pendientes, por_clase } = conteosDeLaEntrevista(instancias);
  return {
    bloque: elegido,
    n_pendientes,
    n_bloques_pendientes: pendientes.length,
    por_clase,
    preguntas: instancias.filter((x) => x.pregunta.bloque === elegido).slice(0, max).map((x) => ({
      pregunta_id: x.pregunta.id,
      texto: x.pregunta.texto,
      porque: x.pregunta.porque,
      tipo_respuesta: x.pregunta.tipo,
      opciones: x.pregunta.opciones,
      entidad: x.entidad,
      deuda: x.deuda,
      campo: x.campo,
      huella_identidad: x.huella_identidad,
      cifra_por_stdin: x.pregunta.cifra_por_stdin,
      // El mes de vencimiento (FECHA-MES, D-H (a)) sólo cuando la pregunta es sobre él.
      ...(x.vence_mes ? { vence_mes: x.vence_mes } : {}),
    })),
  };
}
