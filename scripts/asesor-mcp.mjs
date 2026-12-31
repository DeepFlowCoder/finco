#!/usr/bin/env node
// MCP mínimo por stdio. Sin red ni dependencias. Es el TRANSMISOR ÚNICO del sobre del asesor
// (`SPEC-finanzas§asesor`, `TRANSMISOR_EXENTO` en `onboarding-privacy.mjs`): lo que escribe en
// stdout lo lee Claude Desktop y lo manda a Anthropic.
//
// Two durable writes: the monthly audit and proposals awaiting local review. The ledger stays read-only.
// Local launches may also write a private temporary receipt of tool names and outcomes (FC-Entry 109).
// The audit must succeed before delivery; failed audit writes roll back staged proposals. Losing the
// optional progress receipt must not roll them back or deny a delivery already counted in the audit.

import { createInterface } from "node:readline";
import { HERRAMIENTAS } from "./lib/asesor/herramientas.mjs";
import { huellaDelMapa, mapaDeNombres } from "./lib/asesor/nombres-en-pantalla.mjs";
import { filtrarSalida } from "./lib/asesor/compuerta.mjs";
import { leerEstadosDelHogar, leerModeloAsesor } from "./lib/asesor/disco.mjs";
import { decidirSalida, huellaDeSobre, lineaDeBitacora, marcaDeTiempo, TOPE_MAX_POR_CORRIDA } from "./lib/asesor/bitacora.mjs";
import { abrirBitacora, DIR_BITACORA_DEFAULT, runLog } from "./lib/asesor/bitacora-disco.mjs";
import { BLOQUES, CATALOGO_TEXTOS, MAX_POR_BLOQUE, PREGUNTAS_DEL_CATALOGO } from "./lib/asesor/cuestionario.mjs";
import { abrirPropuestas } from "./lib/asesor/propuestas-disco.mjs";
import { abrirPreparados } from "./lib/asesor/preparados-disco.mjs";
import { ACTOS_PREPARABLES } from "./lib/asesor/preparados.mjs";
import { MAX_RESPUESTAS_POR_LOTE, ORIGENES_DE_PROPUESTA, ORIGEN_POR_OMISION, propuestaIntacta } from "./lib/asesor/propuestas.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";

const ESQUEMAS = Object.freeze({
  "proximos-cortes": { type: "object", properties: { alertaDias: { type: "integer", minimum: 0, maximum: 31 } }, additionalProperties: false },
  "alcanza-este-mes": { type: "object", properties: { nivel: { enum: ["conservador", "moderado", "agresivo"] } }, additionalProperties: false },
  "deuda-total": { type: "object", properties: { metodo: { enum: ["avalancha", "bola-de-nieve", "utilizacion"] } }, additionalProperties: false },
  "gasto-por-categoria": { type: "object", required: ["mes"], properties: { mes: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" } }, additionalProperties: false },
  "por-que-subio-la-deuda": { type: "object", required: ["mes"], properties: { mes: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" } }, additionalProperties: false },
  "cuando-libre-de-deudas": { type: "object", properties: { metodo: { enum: ["avalancha", "bola-de-nieve", "utilizacion"] }, abonoMensualCentavos: { type: "integer", minimum: 0 }, saldarEn: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}$" } }, additionalProperties: false },
  "escenario-de-recorte": { type: "object", required: ["categoria"], properties: { categoria: { type: "string" }, factor: { type: "number", minimum: 0, maximum: 1 }, nivel: { enum: ["conservador", "moderado", "agresivo"] } }, additionalProperties: false },
  "que-falta-verificar": { type: "object", properties: {}, additionalProperties: false },
  "siguiente-pregunta": { type: "object", properties: { bloque: { enum: [...BLOQUES] }, max: { type: "integer", minimum: 1, maximum: MAX_POR_BLOQUE } }, additionalProperties: false },
  "proponer-cambio": {
    type: "object", required: ["respuestas"], additionalProperties: false,
    properties: {
      respuestas: {
        type: "array", minItems: 1, maxItems: MAX_RESPUESTAS_POR_LOTE,
        items: {
          type: "object", required: ["pregunta_id", "respuesta"], additionalProperties: false,
          properties: {
            pregunta_id: { enum: [...PREGUNTAS_DEL_CATALOGO] },
            huella_identidad: { type: ["string", "null"], pattern: "^hmac-sha256:[0-9a-f]{64}$" },
            deuda: { type: "string", pattern: "^(?:tarjeta [A-Z]+|préstamo [1-9][0-9]*)$" },
            respuesta: { type: ["string", "number", "boolean"] },
          },
        },
      },
    },
  },
  "propuestas-pendientes": { type: "object", properties: {}, additionalProperties: false },
  "tus-tarjetas": { type: "object", properties: {}, additionalProperties: false },
  "preparar-acto": {
    type: "object", required: ["acto"], additionalProperties: false,
    properties: {
      acto: { enum: [...ACTOS_PREPARABLES] },
      deuda: { type: "string", pattern: "^(?:tarjeta [A-Z]+|préstamo [1-9][0-9]*)$" },
      tipo: { enum: ["minimo", "pngi", "previsto", "otro"] },
      fecha: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
      monto_pesos: { type: "number", exclusiveMinimum: 0, maximum: 10000000 },
      linea: { type: "string", maxLength: 120 },
      categoria: { type: "string", pattern: "^gasto\\.[a-z0-9-]+$" },
    },
  },
});

const DESCRIPCIONES = Object.freeze({
  "proximos-cortes": "Resume los próximos cortes y pagos sin fechas de movimientos.",
  "alcanza-este-mes": "Da el veredicto agregado de capacidad mensual.",
  "deuda-total": "Resume deuda y orden con seudónimos genéricos.",
  "gasto-por-categoria": "Agrega el gasto de un mes por categoría cerrada.",
  "por-que-subio-la-deuda": "Compara snapshots del total de deuda sin atribuir movimientos.",
  "cuando-libre-de-deudas": "Simula el mes de liberación con el motor existente.",
  "escenario-de-recorte": "Calcula el efecto agregado de recortar una categoría.",
  "que-falta-verificar": "Resume confianza y faltantes con etiquetas genéricas.",
  "siguiente-pregunta": "Da el siguiente bloque de preguntas de la entrevista (catálogo cerrado, seudónimos). Las cifras no se contestan en el chat: se teclean en la terminal al aplicar.",
  "proponer-cambio": "Guarda un lote de hasta 12 respuestas de la entrevista como PROPUESTAS sin cifras. No escribe el modelo: el capitán aplica cada una en su terminal (sh ops/asesor.sh aplicar <id>). A una pregunta de cifra se contesta la-tengo o la-busco, nunca el número.",
  "propuestas-pendientes": "Cuenta las propuestas por estado (pendiente, aplicada, descartada, caducada). Sólo conteos.",
  "tus-tarjetas": "Lista las tarjetas que esperan a la persona: tipo, seudónimo, fecha de vencimiento, mínimo y saldo; tres conteos (por clasificar, por confirmar, preparados); y las tarjetas de estados de cuenta como tres conteos más (el estado que falta de cada cuenta, sus meses anteriores y los recibidos por incorporar) con la cobertura sobre la que se juzgaron. Un conteo null es que no se pudo leer la carpeta de estados, nunca cero. Nunca un comercio, una descripción, un archivo, una nota, el nombre de una cuenta ni el mes de un estado.",
  "preparar-acto": "Deja UN borrador sellado de un acto de la lista cerrada (pago-hecho: una deuda por su seudónimo, tipo y fecha, y monto si es «otro»; gasto-dictado: la línea que dictó la persona; tope-de-categoria: categoría y monto). No guarda nada: la persona lo guarda con un toque en su tarjeta «Preparó tu CFO». Nunca paga, mueve dinero, borra ni corrige importes.",
});

function argumentos(argv) {
  const out = { dbPath: null, raiz: null, hoy: hoyLocal(), bitacora: DIR_BITACORA_DEFAULT, topeCorrida: null, origen: ORIGEN_POR_OMISION };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i], v = argv[i + 1];
    if (k === "--db" && v) out.dbPath = v;
    else if (k === "--raiz" && v) out.raiz = v;
    else if (k === "--hoy" && /^\d{4}-\d{2}-\d{2}$/.test(v ?? "")) out.hoy = v;
    else if (k === "--alias-map" && (v === "unavailable" || /^hmac-sha256:[0-9a-f]{64}$/.test(v ?? ""))) out.aliasMap = v;
    else if (k === "--run" && /^finco-cfo-[a-zA-Z0-9]{6}$/.test(v ?? "")) out.run = v;
    else if (k === "--bitacora" && v) out.bitacora = v;
    else if (k === "--tope-corrida" && /^[1-9]$/.test(v ?? "") && Number(v) <= TOPE_MAX_POR_CORRIDA) out.topeCorrida = Number(v);
    else if (k === "--origen" && ORIGENES_DE_PROPUESTA.includes(v)) out.origen = v;
    else throw new Error("argumentos-invalidos");
  }
  if (!out.dbPath) throw new Error("falta-db");
  return out;
}

const config = argumentos(process.argv.slice(2));
const receipt = config.run ? runLog(config.run) : null;
// Una corrida sin pregunta tecleada (`--origen junta`) no puede dejar una propuesta: nadie contestó nada. Se quita de la
// lista y se niega aunque el modelo la nombre; la lista de `--allowedTools` de claude no basta, porque es del que llama.
const SIN_PROPONER = config.origen === "junta";
const SOLO_CON_PREGUNTA = new Set(["proponer-cambio", "preparar-acto"]);
const herramientas = Object.keys(ESQUEMAS).filter((name) => !(SIN_PROPONER && SOLO_CON_PREGUNTA.has(name))).map((name) => ({ name, description: DESCRIPCIONES[name], inputSchema: ESQUEMAS[name] }));
const enviar = (valor) => process.stdout.write(`${JSON.stringify(valor)}\n`);

function exito(id, result) { enviar({ jsonrpc: "2.0", id, result }); }
function fallo(id, code, message) { enviar({ jsonrpc: "2.0", id, error: { code, message } }); }

const negativa = (error, extra = {}) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error, ...extra }) }] });

// Se abre al arrancar: sin bitácora no hay transmisor. Si falla, cada llamada se NIEGA.
let bitacora = null;
try { bitacora = abrirBitacora({ dir: config.bitacora }); } catch { bitacora = null; }
// Las propuestas viven bajo la bitácora (§asesor-A8.5): misma guarda, misma clave.
let propuestas = null;
try { propuestas = bitacora ? abrirPropuestas({ dir: bitacora.dir }) : null; } catch { propuestas = null; }
// Prepared acts live beside them, under the same guard and key (FC-Entry 116).
let preparados = null;
try { preparados = bitacora ? abrirPreparados({ dir: bitacora.dir }) : null; } catch { preparados = null; }

/** Las propuestas que hay, INTACTAS (huella con la clave): una editada a mano no cuenta. */
function propuestasVigentes() {
  return propuestas.listar().filter((x) => x.propuesta && propuestaIntacta(x.propuesta, bitacora.clave)).map((x) => x.propuesta);
}

// Sobres que ESTE servidor ya emitió: un servidor vive lo que dura una corrida de `claude` (§asesor-A9).
let emitidosEnLaCorrida = 0;

/** Anota y devuelve si quedó escrita. Una línea que no se escribe no deja salir el sobre. */
function anotar(campos) {
  let line;
  try {
    line = lineaDeBitacora({ ahora: new Date(), ...campos });
    bitacora.anotar(line);
  } catch {
    return false;
  }
  receipt?.append(line);
  return true;
}

function llamar(name, args) {
  if (!bitacora) return negativa("bitacora-no-disponible");
  if (!propuestas || !preparados) return negativa("propuestas-no-disponibles");
  let leida;
  try { leida = bitacora.leer(); } catch { leida = { ok: false }; }
  if (!leida.ok) return negativa("bitacora-ilegible");
  const cuenta = decidirSalida(leida.lineas, new Date());
  if (SIN_PROPONER && SOLO_CON_PREGUNTA.has(name)) {
    anotar({ herramienta: name, resultado: "rechazado", motivo: "herramienta-rechazada", n_mes: cuenta.n_mes });
    return negativa("propuesta-no-permitida");
  }
  const fn = Object.hasOwn(HERRAMIENTAS, name) ? HERRAMIENTAS[name] : null;
  if (!fn) {
    anotar({ herramienta: null, resultado: "rechazado", motivo: "herramienta-desconocida", n_mes: cuenta.n_mes });
    return negativa("herramienta-desconocida");
  }
  if (!cuenta.permitido) {
    if (!anotar({ herramienta: name, resultado: "tope", motivo: "tope-de-sobres-del-mes", n_mes: cuenta.n_mes })) {
      return negativa("bitacora-no-escrita");
    }
    return negativa("tope-de-sobres-del-mes", { tope: cuenta.tope });
  }
  // La bandera sólo achica: el tope del mes de arriba rige igual. La llamada que lo pasa no corre la herramienta.
  if (config.topeCorrida !== null && emitidosEnLaCorrida >= config.topeCorrida) {
    if (!anotar({ herramienta: name, resultado: "tope", motivo: "tope-de-la-corrida", n_mes: cuenta.n_mes })) {
      return negativa("bitacora-no-escrita");
    }
    return negativa("tope-de-la-corrida", { tope: config.topeCorrida });
  }
  let filtrada;
  const borradores = [];
  try {
    const modelo = leerModeloAsesor(config);
    // Verify the exact model object the tool will read, not a separate snapshot of the ledger.
    if (config.aliasMap && huellaDelMapa(mapaDeNombres(modelo), bitacora.clave) !== config.aliasMap) {
      anotar({ herramienta: name, resultado: "rechazado", motivo: "herramienta-rechazada", n_mes: cuenta.n_mes });
      return negativa("thread-debts-changed");
    }
    const ahora = new Date();
    const creado_en = marcaDeTiempo(ahora);
    // La clave de la bitácora firma también la identidad de cada pregunta y cada propuesta (§asesor-A8.5).
    const salida = fn(modelo, args ?? {}, {
      clave: bitacora.clave, ahora, creado_en, hoy: config.hoy,
      propuestas: propuestasVigentes(),
      // `preparar-acto` has its own sequence and store: a proposal and a prepared act never share an id.
      nuevoId: (name === "preparar-acto" ? preparados : propuestas).secuencia(creado_en.slice(0, 10)),
      preparados: preparados.intactos(bitacora.clave),
      // Only `tus-tarjetas` reads the statements folder: every other tool keeps the model's `ciego`.
      estados: name === "tus-tarjetas" ? leerEstadosDelHogar({ raiz: config.raiz, dbPath: config.dbPath, hoy: config.hoy }) : null,
      borradores, origen: config.origen,
    });
    const categorias = modelo.tax.categorias.map((x) => x.id);
    filtrada = filtrarSalida(name, salida, { categoriasPermitidas: categorias, textosPermitidos: CATALOGO_TEXTOS });
  } catch {
    anotar({ herramienta: name, resultado: "rechazado", motivo: "herramienta-rechazada", n_mes: cuenta.n_mes });
    return negativa("herramienta-rechazada");
  }
  if (!filtrada.ok) {
    anotar({ herramienta: name, resultado: "bloqueado", motivo: "salida-bloqueada", n_mes: cuenta.n_mes });
    return negativa("salida-bloqueada", { motivo: filtrada.motivo });
  }
  // Las propuestas (sólo `proponer-cambio`): se escriben si el sobre PASÓ la compuerta. Una que no
  // se pudo escribir tira la llamada entera: el sobre no puede nombrar un id que no está en disco.
  const escritas = [];
  const tienda = name === "preparar-acto" ? preparados : propuestas;
  try {
    for (const p of borradores) { tienda.escribirNueva(p); escritas.push(p.id); }
  } catch {
    for (const id of escritas) { try { tienda.borrar(id); } catch { /* best effort */ } }
    anotar({ herramienta: name, resultado: "rechazado", motivo: "herramienta-rechazada", n_mes: cuenta.n_mes });
    return negativa("propuesta-no-escrita");
  }
  // ANTES de transmitir (§frontera-R5). Sin la línea, el sobre no sale.
  const huella = huellaDeSobre(filtrada.texto, bitacora.clave);
  if (!anotar({ herramienta: name, resultado: "emitido", huella, n_mes: cuenta.n_mes + 1 })) {
    for (const id of escritas) { try { tienda.borrar(id); } catch { /* best effort */ } }
    return negativa("bitacora-no-escrita");
  }
  emitidosEnLaCorrida += 1;
  return { content: [{ type: "text", text: filtrada.texto }] };
}

function manejar(msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    fallo(msg?.id ?? null, -32600, "Invalid Request");
    return;
  }
  if (!("id" in msg)) return; // notificación (p. ej. notifications/initialized)
  if (msg.method === "initialize") {
    exito(msg.id, {
      protocolVersion: msg.params?.protocolVersion ?? "2024-11-05",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "finanzas-asesor-local", version: "0.1.0" },
    });
  } else if (msg.method === "tools/list") {
    exito(msg.id, { tools: herramientas });
  } else if (msg.method === "tools/call") {
    exito(msg.id, llamar(msg.params?.name, msg.params?.arguments));
  } else {
    fallo(msg.id, -32601, "Method not found");
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
rl.on("line", (linea) => {
  try { manejar(JSON.parse(linea)); }
  catch { fallo(null, -32700, "Parse error"); }
});

rl.once("close", () => receipt?.finish());
