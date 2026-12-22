#!/usr/bin/env node
// ingesta-pdf — carga un estado de cuenta PDF al ledger normalizado (SPEC-finanzas§ingesta).
//
// Hermano de `ingesta.mjs` (CSV), mismo contrato: insume un archivo YA depositado por
// custodia (Fase 0.5); NO descarga ni entra a portales bancarios. Reporta CONTEO de filas,
// jamás valores.
//
// EXTRACTOR: `pdftotext -bbox-layout` (poppler, binario de sistema). Cero npm, cero
// node_modules, cero Python, cero red. Si el binario falta, ABORTA (fail-closed): no
// degrada en silencio a un modo peor.
//
// Uso:
//   node scripts/ingesta-pdf.mjs --file <ruta> --institucion <nombre> --periodo <YYYY-MM>
//        [--corte DD] [--perfil <id>] [--mes-inicio YYYY-MM] [--db <ruta>] [--dry-run] [--montos]
//        [--ocr] [--lang spa] [--dpi 300] [--motor tesseract|vision] [--base-refuerzo] [--perfiles <ruta>]
//   node scripts/ingesta-pdf.mjs --file <ruta> --institucion <I> --periodo <YYYY-MM> --rellenar-alcance [--escribir] [--ocr]
//   node scripts/ingesta-pdf.mjs --file <ruta> --institucion <I> --periodo <YYYY-MM> --dry-run --detalle-json
//   printf '%s' '{"correcciones":[...]}' | node scripts/ingesta-pdf.mjs --file <ruta>
//        --institucion <I> --periodo <YYYY-MM> --manual --plan-json [--escribir]
//
// --perfiles: las reglas que el capitán le enseñó al lector (`perfiles.json` por defecto). Con la del
// pago mínimo de su banco, el estado aceptado aporta su mínimo solo (D4, recibo 0427).
//
// --detalle-json y --plan-json son el contrato de la app local (SPEC-app-local§4). El primero
// devuelve el detalle sensible como UNA línea JSON y sólo existe en dry-run. El segundo recibe
// correcciones por stdin, nunca por argv; sin --escribir sólo simula y con él usa la misma
// transacción que el prompt manual. Su acuse JSON es leak-safe.
//
// --rellenar-alcance (migración 0030): NO ingiere. Relee un estado YA ingerido con la lectura de
//   producción de su perfil y, si el documento se REPRODUCE EXACTO (la huella, el saldo anterior,
//   el cierre, el saldo a meses y el cuadre contra el pie), calcula el término de alcance
//   pie↔resumen que declara (`alcanceDePieYResumen`) para llenar SÓLO el NULL de su aserción.
//   DRY-RUN por default: dice qué haría y el antes/después de E1/E2 de ese mes (estados, jamás
//   montos). Con --escribir escribe ese único campo. Lo orquesta, para todos los meses a la vez,
//   `node scripts/verificar.mjs rellenar-alcance`. No toca filas, saldos, cuadre ni §B10.
//
// --base-refuerzo (con --ocr y --manual): el carril manual ARRANCA desde la lectura del REFUERZO
//   del detalle que el PERFIL declara (`refuerzoDetalleOcr`; hoy Vision 600 en santander-crédito)
//   en vez de la lectura de producción. El motor y el dpi salen del PERFIL, jamás de la línea de
//   comandos: por eso choca con --motor/--dpi, y un perfil sin refuerzo se rechaza nombrado. La
//   lectura de base no cambia QUIÉN JUZGA: la salida sigue siendo el mismo árbitro exacto.
//   Atajo del capitán: `sh ops/dev/corregir.sh manual <emisor> <mes> refuerzo`.
//
// --ocr: para los PDFs de IMAGEN (Santander, HSBC). Rasteriza con pdftoppm y lee con tesseract,
// entregando las MISMAS páginas con palabras posicionadas que la capa de texto. Nunca se
// activa solo: un archivo ilegible no debe volverse datos plausibles sin que alguien lo
// pida. Los perfiles y las reglas de anclas no se enteran de cuál camino corrió. La lectura
// reporta su CONFIANZA en conteos (cuántas palabras dudosas, cuál fue la mínima), y por ese
// camino el saldo y los datos que lee entran igual que de un PDF de texto SI el estado cuadra (FIC-17 pieza 4):
// el juez es el cuadre exacto, no la capa.
//
// --corte DD: día de corte de la tarjeta. Con él, la fecha de cada movimiento se deriva POR FILA
//   (dia > corte ⇒ mes anterior), lo que hace la ingesta inmune a estados seccionados. Sin él se
//   usa la derivación cronológica, que sólo sirve si el estado viene como un flujo ordenado.
//   node scripts/ingesta-pdf.mjs --file <ruta> --inspeccionar
//
// --doble-lectura (§DL): cuando el mes NO cuadra, un SEGUNDO lector (otra segmentación de
//   tesseract sobre el MISMO ráster, la que el perfil ya declara) vuelve a leer SÓLO las filas
//   que la cadena de saldo corrido acusa. Donde los dos lectores discrepan se propone el valor
//   del segundo, y el CUADRE contra los totales del propio estado ARBITRA: si con eso el mes
//   cuadra EXACTO, entra; si no, no se sustituye NADA. Exige --ocr (sin ráster el "segundo
//   lector" sería el mismo). NO afloja la tolerancia ni ensancha §B10.
//
// --tercer-lector (§DL): la CADENA DE SALDO CORRIDO propone. Los dos lectores de arriba son dos
//   segmentaciones del MISMO ráster: donde la imagen está mala coinciden, y un acuerdo entre
//   espejos se lee como confirmación. La columna de saldo del propio documento es la única señal
//   que NO depende de leer bien ese renglón, y el repo ya la calcula para ACUSAR la fila. Propone
//   sólo donde los dos saldos del paso roto están corroborados; donde otro ya propuso, informa si
//   lo respalda y se aparta. NO exige --ocr (no mira píxeles) y pasa por el MISMO árbitro.
//   Si la PÁGINA tiene lugar para un renglón que el lector no capturó entre las dos filas del paso,
//   el salto puede ser la SUMA de dos movimientos: el carril automático entero se RECHAZA con
//   [renglon-ausente-sospechado] y la salida es el carril manual (recibo 0216).
//
// --reconstruir (§DL-R): la OTRA clase de defecto. Una fila que el OCR perdió ENTERA —su importe
//   no parseó, así que se descartó y NO está— deja un HUECO, no una mentira: si el mes entrara,
//   al ledger le faltaría un movimiento. Se reinstala uniendo DOS mitades que ya existen y que no
//   dependen la una de la otra: el IMPORTE que el salto del saldo corrido implica (mismo testigo
//   y mismo permiso que --tercer-lector) y el RESTO DE LA FILA —fecha y descripción— que el
//   extractor SÍ leyó antes de descartarla. Si falta cualquiera de las dos, NO se reconstruye y
//   se dice por qué: inventar un movimiento es peor que un mes bloqueado. Pasa por el MISMO
//   árbitro y la fila queda MARCADA como reconstruida en el ledger (migración 0021).
//
// --corregir <ref>=<importe> (repetible) --motivo "…" --fuente estado-de-cuenta: el carril del
//   capitán para lo que los dos lectores no acordaron. La fila tiene que estar ACUSADA, el
//   importe va SIN signo (la columna ya lo decidió) y el conjunto tiene que hacer cuadrar el mes
//   EXACTO. Deja huella append-only por fila, sin el importe.
//
// --inspeccionar: imprime SÓLO la distribución de FORMAS de fila (DD|TXT|IMPORTE …) y
//   conteos. Es la herramienta para perfilar un emisor nuevo SIN que nadie lea el estado:
//   la salida es leak-safe por construcción, no por disciplina.
//
// Exit: 0 = ingerido · 1 = rechazado (o descuadre contra totales) · 2 = uso · 3 = pdftotext
//   ausente / formato no soportado.

import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { stdin as entradaEstandar, stdout as salidaEstandar } from "node:process";
import {
  agruparFilas, firmaFila, formaToken, parseImporteACentavos, extraerMovimientos, extraerTotales,
  verificarContraTotales, PERFILES, perfilesDisponibles, contarMarcadoresCR, clasificarMarcadoresCR, esCreditoSinDia,
  DETALLE_DECLARADO_VACIO, glosaDeDetalleVacio,
} from "./lib/pdf-estado.mjs";
import { contarCadena, interpretar } from "./lib/cadena-saldo.mjs";
import { leerCorteDelDocumento, compararCorte } from "./lib/corte-de-artefacto.mjs";
import { extraerPaginas, leerRecortes, LANG_OCR, MOTORES, MOTOR_DEFAULT } from "./lib/extraer-paginas.mjs";
import { resumenConfianza } from "./lib/ocr-tsv.mjs";
import { openLedger, abrirLedgerLectura, migrate, insertEstado, insertTransacciones, insertMovimientosFueraDeDetalle, contarTransacciones, estadoPorSha, estadosMismoPeriodo, exigirEscrituraSegura, mesCongelado, descongelarMes, leerTarjetas, aplicarObservaciones, insertarIngestaManualCompleta, leerAserciones, movimientosPorEstado, rellenarAlcanceDeAsercion, insertTerminaciones, insertDetallesDeTransferencia } from "./lib/ledger.mjs";
import { lineHash } from "./lib/ingesta.mjs";
import { detallesParaFilas, PERFIL_CON_DETALLE } from "./lib/transferencia-detalle.mjs";
import { terminacionesDelPdf } from "./lib/terminaciones-disco.mjs";
import { asercionSeriaPosible, persistirAsercionDeIngesta, payloadDeAsercionDeIngesta, alcanceDePieYResumen, evaluarAserciones, reproduccionDeAsercion, encadenamientoAlIngerir } from "./lib/aserciones.mjs";
import { observacionDeSaldoDesdeEstado, CADUCA_DIAS } from "./lib/verificacion.mjs";
import { observacionDeCampoDesdeEstado, reglaDelCampo, explicaDelCampo, CAMPOS_DEL_ESTADO, NOMBRE_DEL_CAMPO } from "./lib/minimo-del-estado.mjs";
import { emisorSugerido } from "./lib/verificar-receptor.mjs";
import { NOMBRES_DE_ESTADO } from "./lib/dato-resolucion.mjs";
import { evaluarDedupDifuso, reporteRechazoDedup, UMBRAL_DUP, TOLERANCIA_DIAS_DUP } from "./lib/dedup-estados.mjs";
import { subChequeoComposicion, ladosDelSubChequeo, canarioCR, canarioMarcadoresCR } from "./lib/movimientos-composicion.mjs";
import { diagnosticoDelReporte, veredictoIngesta, lineasDeRechazoPorDescuadre, glosaDeMotivo } from "./lib/veredicto-explicable.mjs";
import { acusarPorCadena, lineasDeAcusacion, glosaDeAcusacion, indiciosDeRenglonAusente } from "./lib/filas-sospechosas.mjs";
import { geometriaDelDetalle, glosaDeGeometria } from "./lib/renglon-ausente.mjs";
import { compararLecturas, arbitrarPorElCuadre, lineasDeDobleLectura, lineasDeArbitraje, glosaDeDobleLectura, COMPOSICION_NO_CIERRA, dobleLecturaSalteable } from "./lib/doble-lectura.mjs";
import { segundaLecturaDeSospechosas, glosaDeSegundaLectura } from "./lib/segunda-lectura.mjs";
import { reforzarLecturaPorPie } from "./lib/ocr-pie.mjs";
import { propuestasDeLaCadena, lineasDeTercerLector } from "./lib/tercer-lector.mjs";
import { planDeCorreccion, entradaDeCorreccion, motivoDeHuella, glosaDeCorreccion } from "./lib/correccion-fila.mjs";
import { planDeCorreccionManual, simularConjuntoManual, lineasDeAcuseManual, lineasDeDetalleManual, glosaDeManual, MODOS_DE_FALLO, CAMPOS_ASERCION, DIRECCIONES } from "./lib/correccion-manual.mjs";
import { construirEventosDeAprendizaje } from "./lib/aprendizaje-ingesta.mjs";
import { planDeReconstruccion, lineasDeReconstruccion, entradaDeReconstruccion, PROPONENTE as RECONSTRUCTOR } from "./lib/fila-reconstruida.mjs";
import { resolverPerfil, politicaDeGenericoResuelto, entradaSinAsercion, dpiOcrDeArtefacto, refuerzoPieOcrDeArtefacto, lecturaOcrDeArtefacto, sinTrazosDeArtefacto, rayasDeArtefacto, psmOcrDeArtefacto, refuerzoDetalleOcrDeArtefacto, relecturaColumnaDeArtefacto, relecturaFranjaDeArtefacto } from "./lib/perfil-de-artefacto.mjs";
import { disparoDeRefuerzoDetalle, reforzarLecturaPorCuadre } from "./lib/reforzar-lectura.mjs";
import { columnaDeImportes, releerColumna, NEGATIVAS_DE_COLUMNA } from "./lib/relectura-columna.mjs";
import { extenderConFranja, NEGATIVAS_DE_FRANJA } from "./lib/relectura-franja.mjs";
import { adoptarComprasNuevasAMeses, lineasDeAdopcion } from "./lib/compras-nuevas-a-meses.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { CLASIFICACION_NO_ESTABLECIDA } from "./lib/fuera-del-detalle.mjs";
import { anuncioDePagosHechos } from "./lib/pago-hecho-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { registrarInvocacionEscritura, autorDeEscritura } from "./lib/escritura-real.mjs";
import { detalleDeIngesta, acuseDePlanManual, correccionesDePlanJson } from "./lib/ingesta-contrato.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";
import { pesos } from "./lib/pesos.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["base-refuerzo", "cadena", "corregir", "corte", "db", "declarado", "descongelar", "detalle-json", "doble-lectura", "dpi", "dry-run", "escribir", "file", "fuente", "inspeccionar", "institucion", "lang", "leer-corte", "manual", "manual-modo", "mes-inicio", "montos", "motivo", "motor", "ocr", "perfil", "perfiles", "periodo", "plan-json", "reconstruir", "rellenar-alcance", "sin-asercion", "tercer-lector", "tol"]);

// `--corregir` es la ÚNICA bandera REPETIBLE del CLI: un mes puede tener más de una fila mal
// leída (medido: uno con tres), y corregirlas de a una nunca cuadraría — el arbitraje es TODO O
// NADA sobre el conjunto. Las demás siguen quedándose con el último valor, como siempre.
const REPETIBLES = new Set(["corregir"]);

function parseArgs(argv) {
  const out = {};
  for (const k of REPETIBLES) out[k] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--inspeccionar") out.inspeccionar = true;
    else if (a === "--ocr") out.ocr = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--manual") out.manual = true;
    else if (a === "--detalle-json") out["detalle-json"] = true;
    else if (a === "--plan-json") out["plan-json"] = true;
    else if (a === "--base-refuerzo") out["base-refuerzo"] = true;
    else if (a === "--descongelar") out.descongelar = true;
    else if (a === "--sin-asercion") out["sin-asercion"] = true;
    else if (a === "--montos") out.montos = true;
    else if (a === "--cadena") out.cadena = true;
    else if (a === "--leer-corte") out["leer-corte"] = true;
    else if (a === "--doble-lectura") out["doble-lectura"] = true;
    else if (a === "--tercer-lector") out["tercer-lector"] = true;
    else if (a === "--reconstruir") out.reconstruir = true;
    else if (a === "--rellenar-alcance") out["rellenar-alcance"] = true;
    else if (a === "--escribir") out.escribir = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      if (!BANDERAS.has(k)) { console.error(`ingesta-pdf: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      if (REPETIBLES.has(k)) out[k].push(argv[++i]);
      else out[k] = argv[++i];
    }
    else { console.error(`ingesta-pdf: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// Los modos de lectura no dejan registro. La ingesta ordinaria y el relleno explícitamente
// escrito sí lo dejan desde el inicio; el carril manual espera al «sí» que lo vuelve escritura.
if (!args.inspeccionar && !args.dryRun && !args.manual
  && (!args.escribir || args["rellenar-alcance"])
  && (!args["rellenar-alcance"] || args.escribir)) {
  registrarInvocacionEscritura(args["rellenar-alcance"]
    ? "ingesta-pdf --rellenar-alcance"
    : "ingesta-pdf");
}

if (!args.file) {
  console.error("ingesta-pdf: uso: --file <ruta> --institucion <nombre> --periodo <YYYY-MM> [--corte DD] [--perfil <id>] [--db <ruta>]");
  console.error("               --file <ruta> --inspeccionar   (perfila un emisor nuevo; salida sólo de FORMAS)");
  process.exit(2);
}
if (!existsSync(args.file)) { console.error(`ingesta-pdf: archivo no existe: ${args.file}`); process.exit(2); }

const ext = (/\.([a-z0-9]+)$/i.exec(args.file)?.[1] || "").toLowerCase();
if (ext !== "pdf") {
  console.error(`ingesta-pdf: formato '${ext || "?"}' no soportado acá. Para CSV usa scripts/ingesta.mjs.`);
  process.exit(3);
}

// --rellenar-alcance (migración 0030) — LISTA BLANCA PROPIA, y antes de leer un byte: el relleno
// relee con la lectura de PRODUCCIÓN para comprobar que el documento se reproduce, así que todo lo
// que cambie las filas (los carriles §DL y manual) o el destino de la escritura (dry-run, sin
// aserción, descongelar) lo volvería otra cosa. Se rechaza NOMBRANDO la bandera, antes de pagar
// un OCR. `--escribir` fuera de este modo no significa nada y tampoco se acepta.
const BANDERAS_DEL_RELLENO = new Set(["file", "institucion", "periodo", "db", "ocr", "dpi", "lang", "motor", "perfil", "corte", "mes-inicio", "rellenar-alcance", "escribir"]);
if (args.escribir && !args["rellenar-alcance"] && !(args.manual && args["plan-json"])) {
  console.error("ingesta-pdf: uso — [escribir-sin-rellenar-alcance] --escribir sólo existe con --rellenar-alcance (la ingesta de siempre escribe sin pedirlo). NADA se escribió.");
  process.exit(2);
}
if (args["detalle-json"] && !args.dryRun) {
  console.error("ingesta-pdf: uso — [detalle-json-sin-dry-run] --detalle-json sólo existe con --dry-run. NADA se escribió.");
  process.exit(2);
}
if (args["detalle-json"] && (args.manual || args["plan-json"] || args.escribir)) {
  console.error("ingesta-pdf: uso — [contratos-json-mezclados] --detalle-json no va con --manual, --plan-json ni --escribir. NADA se escribió.");
  process.exit(2);
}
if (args["plan-json"] && !args.manual) {
  console.error("ingesta-pdf: uso — [plan-json-sin-manual] --plan-json exige --manual. NADA se escribió.");
  process.exit(2);
}
if (args["plan-json"] && args["manual-modo"] != null) {
  console.error("ingesta-pdf: uso — [manual-modo-con-plan-json] --manual-modo es del prompt; --plan-json ya declara cada causa. NADA se escribió.");
  process.exit(2);
}
if (args.manual && args.escribir && !args["plan-json"]) {
  console.error("ingesta-pdf: uso — [escribir-sin-plan-json] --escribir en el carril manual exige --plan-json; el modo interactivo conserva su confirmación. NADA se escribió.");
  process.exit(2);
}
if (args["rellenar-alcance"]) {
  const ajenas = Object.entries(args).filter(([k, v]) => !BANDERAS_DEL_RELLENO.has(k === "dryRun" ? "dry-run" : k)
    && !(Array.isArray(v) && v.length === 0)).map(([k]) => `--${k === "dryRun" ? "dry-run" : k}`);
  if (ajenas.length) {
    console.error(`ingesta-pdf: uso — [bandera-ajena-al-relleno] ${ajenas.join(" ")} no va con --rellenar-alcance: el relleno relee con la lectura de producción y sólo puede escribir el término de alcance (dry-run por default). NADA se escribió.`);
    process.exit(2);
  }
}

// --- Gate del extractor: fail-closed, nunca degradar en silencio ---
// La extracción vive en lib/extraer-paginas.mjs, la MISMA puerta que usa `señalar`. Si
// cada CLI tuviera la suya, la regla aprendida en uno podría no resolver en el otro —
// leerían el mismo archivo distinto, y nada avisaría.
let paginas;
// SPEC-F2§B11 — la RESOLUCIÓN del OCR sale del perfil del artefacto cuando ese perfil la
// declara (`dpiOcr`), porque es un hecho medido de esa familia de documentos, no una
// preferencia. `--dpi` explícito gana; un perfil que no la declara se queda con el default de
// `extraerPaginas`. Se consulta por la ÚNICA resolución de perfil del sistema — no una copia.
const dpiDelPerfil = args.ocr ? dpiOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
// --base-refuerzo (§5.1 del informe de meses pendientes, 2026-10-04) — el carril manual puede
// ARRANCAR desde la lectura del REFUERZO del detalle en vez de la de producción. MEDIDO en
// santander-crédito: la lectura de producción (tesseract 450) es la que más importes infla en esa
// familia, y corregir sobre ella le cuesta al capitán un orden de magnitud más de filas que sobre
// la del refuerzo (Vision 600). La CONFIGURACIÓN sale del PERFIL (`refuerzoDetalleOcr`), por la
// MISMA resolución que usa el refuerzo automático, y por eso CHOCA con --motor/--dpi: dos fuentes
// del mismo hecho pueden discrepar, y la que discrepa abre el carril con una lectura que nadie
// midió. Sólo en el carril MANUAL: fuera de él el refuerzo automático ya intenta esa lectura.
let baseRefuerzo = null;
if (args["base-refuerzo"]) {
  const negar = (codigo, msg, exit = 2) => {
    console.error(`ingesta-pdf: RECHAZADO — [${codigo}] ${msg} NADA se escribió.`);
    process.exit(exit);
  };
  baseRefuerzo = refuerzoDetalleOcrDeArtefacto({ institucion: args.institucion, override: args.perfil });
  if (!baseRefuerzo) negar("perfil-sin-refuerzo", `el perfil de '${args.institucion}' no declara un refuerzo del detalle (\`refuerzoDetalleOcr\`): no hay lectura de refuerzo desde la cual arrancar.`, 1);
  if (!args.ocr) negar("base-refuerzo-sin-ocr", "la lectura del refuerzo es una lectura OCR: agrega --ocr.");
  if (!args.manual) negar("base-refuerzo-sin-manual", "--base-refuerzo es la base del carril MANUAL: agrega --manual (sin él, el refuerzo automático ya intenta esa lectura).");
  if (args.motor != null || args.dpi != null) negar("base-refuerzo-con-motor-o-dpi", "el motor y el dpi de la base salen del PERFIL; --motor/--dpi serían una segunda fuente del mismo hecho.");
}
// ⚠ `?? undefined` y no `dpi` a secas: un refuerzo sin dpi declarado significa "el default del
// rasterizador" (recibo 0215), NO el `dpiOcr` del perfil ni `null` (que hace abortar a pdftoppm).
const dpiEfectivo = baseRefuerzo ? (baseRefuerzo.dpi ?? undefined) : (Number(args.dpi) || dpiDelPerfil || undefined);
// SPEC-F2§H1 — y por el mismo camino, CUÁNTAS LECTURAS pide esta familia de documentos. Un
// perfil que no lo declara sigue haciendo una sola: leer dos veces no compra nada donde una
// alcanza, y cuesta el doble de tesseract.
const lecturaDelPerfil = args.ocr ? lecturaOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
// EL MOTOR QUE LEE EL RÁSTER. Default `tesseract`; `vision` es el framework de macOS detrás de
// la MISMA puerta. Cambiar de motor cambia QUÉ SE LEYÓ, jamás QUIÉN JUZGA: perfil, aserción,
// CUADRE, dedup y congelado corren idénticos (un saldo leído por Vision confirma bajo las
// mismas condiciones que uno leído por tesseract: si cuadra).
const motor = baseRefuerzo ? baseRefuerzo.motor : (args.motor || MOTOR_DEFAULT);
if (!MOTORES.has(motor)) {
  console.error(`ingesta-pdf: ABORTA — [motor-desconocido] motor '${motor}' desconocido (${[...MOTORES].join(" | ")})`);
  process.exit(3);
}
// El SEGUNDO LECTOR se define como "la otra configuración de `psm` que el perfil declara"
// (§DL): es un concepto de tesseract y no tiene traducción con otro motor. Se rechaza por su
// nombre en vez de correr un segundo lector que no es el que la doctrina describe.
if (motor !== MOTOR_DEFAULT && args["doble-lectura"]) {
  console.error(`ingesta-pdf: ABORTA — [doble-lectura-sin-traduccion] el segundo lector es una configuración de psm de tesseract; con --motor ${motor} no existe.`);
  process.exit(3);
}
// Las REGIONES del perfil también son la cura del tradeoff de psm: no se le pasan a otro motor.
// `extraerPaginas` lo rechazaría igual; acá simplemente no se arman.
const usaRegiones = motor === MOTOR_DEFAULT && lecturaDelPerfil;
// SPEC-F2§B11 — la QUINTA cosa que el artefacto declara sobre cómo se lee: la SEGMENTACIÓN del
// fondo, POR PRODUCTO (`psmOcrPorProducto`, lista cerrada). Sólo aplica donde NO hay regiones:
// con regiones el fondo ya trae la suya declarada en `lecturaOcr`, y dos fuentes del mismo
// fondo podrían discrepar. Medida por el sondeo (recibo 0208): el detalle de `likeu` no imprime
// fecha legible con el psm default y sí con el suyo.
// El `psm` es un concepto de TESSERACT: con otro motor no se arma (Vision lo ignoraría, y
// anunciarlo engañaría a quien lea el log).
const psmDelProducto = args.ocr && !usaRegiones && motor === MOTOR_DEFAULT
  ? psmOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
// SPEC-F2§H1 — y por el MISMO camino que el dpi y las lecturas: con qué CAPAS se rasteriza.
// El des-lineado no se activa solo y no tiene bandera: lo declara el perfil del emisor
// (`sinTrazosOcr`, lista cerrada), porque es un hecho medido de esa familia de documentos.
const sinTrazos = !!args.ocr && sinTrazosDeArtefacto({ institucion: args.institucion, override: args.perfil });
// SPEC-F2§B11-GEO — y la CUARTA cosa que el perfil declara sobre cómo se lee: si se le leen las
// RAYAS de su capa vectorial. NO lleva `!!args.ocr`, a diferencia del des-lineado: aquél actúa
// sobre el ráster y sin rasterizador no querría decir nada; las rayas se leen del ARCHIVO y valen
// igual por el camino de la capa de texto.
const conRayas = rayasDeArtefacto({ institucion: args.institucion, override: args.perfil });
// SPEC-F2§B11-refuerzo — la SEXTA cosa que el artefacto declara sobre cómo se lee: la segunda
// lectura OCR con la que se intenta cerrar un descuadre del detalle. Colgada de `--ocr` porque
// el refuerzo ES una lectura OCR (Vision lee el RÁSTER); la lista cerrada vive en el perfil y se
// consulta por la ÚNICA resolución de perfil del sistema, igual que sus cinco hermanas.
const refuerzoDelPerfil = args.ocr ? refuerzoDetalleOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
let infoTrazos = null;
let infoRayas = null;
try {
  paginas = extraerPaginas(args.file, {
    ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo, motor,
    sinTrazos, informarTrazos: (i) => { infoTrazos = i; },
    rayas: conRayas, informarRayas: (i) => { infoRayas = i; },
    ...(usaRegiones ? { lectura: lecturaDelPerfil.fondo, regiones: lecturaDelPerfil.regiones } : {}),
    ...(psmDelProducto ? { lectura: { psm: psmDelProducto } } : {}),
  });
} catch (e) {
  const salida = ["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente", "motor-desconocido",
    "motor-sin-ocr", "vision-ausente", "vision-sin-fuente", "vision-compilacion-fallo",
    "vision-idioma-desconocido", "sin-trazos-sin-ocr", "sin-trazos-sin-contenido",
    "sin-trazos-sin-streams", "sin-trazos-fallo"].includes(e.codigo) ? 3 : 1;
  console.error(`ingesta-pdf: ${salida === 3 ? "ABORTA" : "RECHAZADO"} — [${e.codigo || "extraccion"}] ${e.message}`);
  if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler   (binario local; sin red en runtime)");
  if (e.codigo === "ocr-ausente") console.error("  brew install tesseract poppler");
  if (e.codigo === "vision-ausente") console.error("  xcode-select --install   (Vision necesita swiftc; no descarga nada más)");
  if (e.codigo === "motor-sin-ocr") console.error("  Vision lee el RÁSTER: agrega --ocr.");
  if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa'; o pasa --lang <instalado>)");
  if (e.codigo === "sin-capa-de-texto") console.error("  Es un PDF de imagen (así los manda Santander). Vuelve a correr con --ocr.");
  if (e.codigo === "pdftotext-fallo") console.error("  Si el estado pide contraseña, quítasela tú con qpdf y vuelve a ingresarlo por custodia.");
  process.exit(salida);
}
// Segunda LECTURA, no corrección de caracteres. Sólo se paga cuando el localizador ya
// distinguió el caso exacto: el renglón del pie está, pero su importe es ilegible. Si el
// refuerzo tampoco forma el pie, la primera lectura y su rechazo quedan intactos. Si lo forma,
// reemplaza la lectura COMPLETA: mezclar bandas de dos OCR con distinta segmentación vertical
// dejó campos ausentes en la medición. El cuadre exacto juzga de nuevo todo.
let refuerzoPie = null;
if (args.ocr) {
  const cfg = refuerzoPieOcrDeArtefacto({ institucion: args.institucion, override: args.perfil });
  const perfilParaPie = resolverPerfil({ institucion: args.institucion, override: args.perfil }).perfil;
  // Releer con la MISMA configuración que la base no es una segunda lectura: es la misma, otra
  // vez, con el doble de memoria (pasa con --base-refuerzo, cuya base ya es Vision 600).
  const mismaLectura = cfg && cfg.motor === motor && (cfg.dpi ?? undefined) === dpiEfectivo;
  if (cfg && !mismaLectura && extraerTotales(paginas, perfilParaPie)?.motivo === "importe-del-pie-ilegible") {
    try {
      const paginasRefuerzo = extraerPaginas(args.file, {
        ocr: true, lang: args.lang || LANG_OCR, dpi: cfg.dpi, motor: cfg.motor,
        sinTrazos, rayas: conRayas,
      });
      const elegido = reforzarLecturaPorPie({ paginas, refuerzo: paginasRefuerzo, perfil: perfilParaPie });
      paginas = elegido.paginas;
      refuerzoPie = { ...cfg, aplicado: elegido.aplicado, motivo: elegido.motivo };
    } catch (e) {
      // El refuerzo es una oportunidad de lectura sobre un documento YA rechazado. Que falle
      // no borra el diagnóstico original ni convierte una dependencia opcional en otro bloqueo.
      refuerzoPie = { ...cfg, aplicado: false, motivo: e.codigo || "refuerzo-fallo" };
    }
  }
}
if (args.ocr) {
  console.error("ingesta-pdf: leído por OCR — lo que entra se lee de una imagen.");
  console.error("  El cuadre contra totales sigue siendo el juez: si no cuadra, no entra.");
  // La resolución se DICE. Un default con procedencia que no se anuncia es un default a secas.
  if (baseRefuerzo) {
    console.error(`  lectura de base: la del REFUERZO del detalle que declara el perfil — motor ${baseRefuerzo.motor} · dpi ${baseRefuerzo.dpi ?? "default"} (--base-refuerzo)`);
  } else if (dpiEfectivo) {
    console.error(`  resolución: ${dpiEfectivo} dpi${!Number(args.dpi) && dpiDelPerfil ? " (declarada por el perfil; --dpi la pisa)" : ""}`);
  }
  // Y cuántas lecturas hubo. Que una página se haya leído DOS VECES cambia de qué se está
  // hablando cuando algo no cuadra: callarlo deja creer que hubo una.
  if (usaRegiones) {
    console.error(`  lecturas: ${1 + lecturaDelPerfil.regiones.length} (el perfil declara regiones que piden distinta segmentación)`);
  }
  // Y CON QUÉ SEGMENTACIÓN se leyó el fondo, cuando el producto declara una distinta. Misma
  // regla que el dpi: un default con procedencia que no se anuncia es un default a secas.
  if (psmDelProducto) {
    console.error(`  segmentación del fondo: psm ${psmDelProducto} (declarada por el perfil para este producto)`);
  }
  // CON QUÉ CAPAS SE LEYÓ. Es lo MÁS importante de anunciar de las tres: el dpi y las lecturas
  // cambian cómo se mira el mismo dibujo; esto cambia EL DIBUJO. Una capa quitada en silencio
  // es una lectura distinta que nadie eligió, y quien después mire un conteo no podría saber
  // cuál de las dos lecturas lo produjo. El original no se tocó: se rasterizó una copia.
  if (infoTrazos) {
    console.error(`  capa de trazos: QUITADA — ${infoTrazos.anulados} operador(es) de trazo anulado(s) en ${infoTrazos.parchados} de ${infoTrazos.paginas} stream(s) de contenido (el archivo original no se tocó)`);
    if (infoTrazos.saltados) console.error(`  ⚠ ${infoTrazos.saltados} stream(s) quedaron CON sus trazos (el re-deflado no entró en su hueco): des-lineado a medias`);
    if (infoTrazos.conTrazo) console.error(`  ⚠ ${infoTrazos.conTrazo} operador(es) que pintan Y trazan quedaron enteros: des-lineado a medias`);
    if (infoTrazos.noInflables) console.error(`  ⚠ ${infoTrazos.noInflables} stream(s) de contenido no se dejaron inflar`);
    if (infoTrazos.excedenTope) console.error(`  ⚠ ${infoTrazos.excedenTope} stream(s) de contenido se negaron: se inflarían más allá del tope (inflado-excede-tope); quedaron CON sus trazos`);
    if (!infoTrazos.anulados) console.error("  ⚠ CERO trazos anulados: este documento no dibujaba rayas vectoriales, así que se leyó igual que siempre");
  }
  // QUIÉN LEYÓ. Callarlo deja creer que fue el de siempre — y los dos motores no leen lo mismo.
  console.error(`  motor: ${motor}${motor !== MOTOR_DEFAULT ? " (lectura ÚNICA: la partición por regiones es de tesseract)" : ""}`);
  if (refuerzoPie) {
    console.error(`  refuerzo del pie: ${refuerzoPie.aplicado ? "APLICADO" : "NO APLICADO"} — motor ${refuerzoPie.motor} a ${refuerzoPie.dpi} dpi [${refuerzoPie.motivo}]`);
  }
  if (motor === "vision") {
    console.error("  (la confianza de Vision es por RENGLÓN, no por palabra: el umbral de duda es menos sensible por acá.)");
  }
  // CUÁNTO DUDÓ LA MÁQUINA, dicho en conteos. `parseTsv` viene cargando la confianza de cada
  // palabra desde que existe y ningún llamador la miraba: el dato estaba, la pregunta no.
  // Leak-safe por construcción — `resumenConfianza` devuelve agregados, nunca una palabra.
  const rc = resumenConfianza(paginas);
  if (rc.medible) {
    console.error(`  confianza de la lectura: ${rc.palabras} palabra(s) · ${rc.dudosas} por debajo de ${rc.umbral}% · mínima ${rc.minima != null ? Math.round(rc.minima) : "?"}%`);
    if (rc.dudosas > 0) console.error("  (dudosas ≠ mal leídas: son las que hay que mirar si el cuadre falla. --dpi sube la resolución.)");
  }
}

// SPEC-F2§B11-GEO — SE ANUNCIA FUERA DEL BLOQUE DE OCR, Y NO ES UN DETALLE DE ORDEN: la capa
// vectorial se lee del ARCHIVO, no del ráster, así que esta lectura ocurre por los dos caminos y
// anunciarla sólo con `--ocr` la escondería justo donde no hay OCR que culpar.
// Leak-safe: conteos. Una raya es geometría del papel, jamás su tinta.
if (conRayas) {
  if (!infoRayas) {
    console.error("ingesta-pdf: ⚠ capa vectorial NO leída — el alcance se queda con sus dos fuentes de siempre.");
  } else {
    console.error(`ingesta-pdf: capa vectorial: ${infoRayas.rayas} raya(s) en ${infoRayas.paginas} página(s)` +
      ` (de ${infoRayas.segmentos} segmento(s) y ${infoRayas.rectangulos} rectángulo(s) pintados)`);
    // CERO RAYAS ES UNA MEDICIÓN Y SE DICE, porque es la que decide si este carril sirve en este
    // documento — y porque un cero callado se lee como «no hace falta».
    if (!infoRayas.rayas) console.error("  ⚠ CERO rayas: este documento no dibuja su tabla, o la dibuja donde esto no mira.");
    // LOS `Do` SE ABREN DESDE EL RECIBO 0150, y esta línea tuvo que cambiar con ellos: decía «sin
    // abrir» y eso ya sería un motivo FALSO — la clase de mensaje que 0121 y 0130 existen para no
    // repetir. El censo se imprime CERRADO (vistos = abiertos + negativas) porque un censo que no
    // cierra esconde un camino.
    if (infoRayas.formas) {
      const neg = Object.entries(infoRayas.motivos_de_forma || {}).map(([k, n]) => `${k}=${n}`).join(" · ");
      console.error(`  ${infoRayas.formas} \`Do\` visto(s): ${infoRayas.formas_abiertas} forma(s) ABIERTA(s)` +
        (neg ? ` · ${neg}` : ""));
    }
    if (infoRayas.paginas_ciegas) console.error(`  ⚠ ${infoRayas.paginas_ciegas} página(s) sin geometría legible: ${Object.entries(infoRayas.motivos).map(([k, n]) => `${k}=${n}`).join(" · ")}`);
    if (infoRayas.rellenos_gruesos) console.error(`  (${infoRayas.rellenos_gruesos} relleno(s) demasiado gruesos para ser rayas: son fondos, y no se cuentan)`);
    // SPEC-F2§B11-SIGNO — los SELLOS se leen en el MISMO recorrido. Se dice cuántos hay y cuántos
    // tienen forma de signo: un documento cuyos sellos no tienen ninguno es uno donde el lector del
    // signo no va a poder decidir nada, y eso se ve acá antes de buscarlo renglón por renglón.
    if (infoRayas.glifos != null) {
      const f = infoRayas.glifos_por_forma || {};
      console.error(`  sellos de 1 bit: ${infoRayas.glifos} (con forma de signo: + ${f["+"] ?? 0} · − ${f["-"] ?? 0}; el resto no tiene forma de signo)`);
    }
  }
}

// --- Modo perfilado: SÓLO formas y conteos. Cero contenido, por construcción. ---
if (args.inspeccionar) {
  const firmas = new Map();
  let filasTotales = 0;
  console.log(`ingesta-pdf --inspeccionar: ${paginas.length} página(s)`);
  console.log(`${"pág".padStart(4)} ${"palabras".padStart(9)} ${"filas".padStart(6)}`);
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    filasTotales += filas.length;
    console.log(`${String(pg.numero).padStart(4)} ${String(pg.palabras.length).padStart(9)} ${String(filas.length).padStart(6)}`);
    for (const f of filas) {
      const toks = f.map((w) => w.texto);
      if (!toks.some((t) => /^\$?\s?-?\d{1,3}(?:,\d{3})*\.\d{2}-?$/.test(t) || /^\$?\s?-?\d+\.\d{2}-?$/.test(t))) continue;
      const k = firmaFila(toks);
      firmas.set(k, (firmas.get(k) || 0) + 1);
    }
  }
  console.log(`\nFIRMAS de fila que contienen un importe (forma pura, cero contenido):`);
  [...firmas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
    .forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));
  const r = extraerMovimientos(paginas, { periodo: args.periodo || "2000-01" });
  console.log(`\n  filas visuales totales : ${filasTotales}`);
  console.log(`  candidatas con el perfil 'generico' (DD…IMPORTE): ${r.meta.candidatas}`);
  console.log(`  perfiles disponibles   : ${perfilesDisponibles().join(", ")}`);
  console.log("  (sólo formas y conteos — este modo no puede imprimir un monto ni una descripción)");
  if (args["leer-corte"]) {
    // --leer-corte — el día de corte del DOCUMENTO por la puerta sancionada. Lee la fecha de corte
    // internamente (mismo tokenizador) y emite SÓLO bits: legible sí/no · coincide con --declarado
    // sí/no. Cero fechas, cero días en stdout. NO cablea consecuencia: sólo mide.
    const r = leerCorteDelDocumento(paginas);
    const declarado = Number.isFinite(Number(args.declarado)) ? Number(args.declarado) : null;
    console.log("\nCORTE DEL DOCUMENTO (leak-safe: bits, cero fechas)");
    console.log(`  trae corte legible : ${r.encontrado ? "sí" : `no [${r.motivo}]`}`);
    if (declarado != null) {
      const cmp = compararCorte({ documento: r.encontrado ? r.dia : null, declarado });
      console.log(`  coincide con declarado : ${cmp.coincide ? "sí" : "no"} [${cmp.motivo}]`);
    }
  }
  if (args.cadena) {
    // --cadena — DESAMBIGUA cuál importe es el saldo corrido por la ARITMÉTICA de la cadena, y
    // BARRE el selector en 3 escalones para cazar el corte por OMISIÓN (un movimiento real con
    // otra firma que el selector estrecho salta). MISMO instrumento: mismo agruparFilas, mismo
    // parseImporteACentavos, misma firmaFila. Lee importes internamente y emite SÓLO conteos e
    // índices de transición. Cero montos, cero descripciones, cero fechas.
    const tol = Number.isFinite(Number(args.tol)) ? Math.abs(Number(args.tol)) : 0;
    const fmt = (f, n) => (f.length === 0 ? "—" : f.length === n ? "todas" : f.join(", "));
    // El par a encadenar = el ÚLTIMO par consecutivo IMPORTE|IMPORTE de la fila (movimiento·saldo).
    const parDe = (toks) => {
      let par = null;
      for (let i = 0; i + 1 < toks.length; i++) {
        if (formaToken(toks[i]) === "IMPORTE" && formaToken(toks[i + 1]) === "IMPORTE") {
          const a = parseImporteACentavos(toks[i]), b = parseImporteACentavos(toks[i + 1]);
          if (a !== null && b !== null) par = [a, b];
        }
      }
      return par;
    };
    // Selección en ORDEN DE DOCUMENTO bajo un predicado sobre la FIRMA. Cada escalón ensancha el
    // predicado: los movimientos antes omitidos se insertan en su posición y la cadena se remide.
    const medir = (pred) => {
      const sel = []; let ord = 0;
      for (const pg of paginas) {
        for (const fila of agruparFilas(pg.palabras)) {
          ord += 1;
          const toks = fila.map((w) => w.texto);
          if (!pred(firmaFila(toks))) continue;
          const par = parDe(toks);
          if (par) sel.push({ par, pagina: pg.numero, ord });
        }
      }
      return { sel, c: contarCadena(sel.map((s) => s.par), tol) };
    };
    const anotarCon = (sel) => (i) => {
      const a = sel[i - 1], b = sel[i];
      const hueco = b.ord - a.ord - 1;
      const borde = a.pagina !== b.pagina ? `p${a.pagina}→p${b.pagina}` : `p${a.pagina}`;
      return `${i}[${borde}${hueco ? `,hueco=${hueco}` : ""}]`;
    };
    // Predicados CUMULATIVOS. 3 ⊇ 2 ⊇ 1. Si al ensanchar los fallos caen a ~0 ⇒ el corte era por
    // omisión y la cadena SÍ cierra sobre el conjunto correcto. Si 3 EMPEORA vs 2, el ensanche
    // metió filas no-movimiento: el óptimo está en el medio, y eso es información (por eso índices).
    const dosImportesAlFinal = (f) => /IMPORTE\|IMPORTE$/.test(f) && !/IMPORTE\|IMPORTE\|IMPORTE$/.test(f);
    const escalones = [
      ["1 · exacto   firma == TXT|NUM|TXT|IMPORTE|IMPORTE", (f) => f === "TXT|NUM|TXT|IMPORTE|IMPORTE"],
      ["2 · familia  head TXT|NUM|TXT  &  contiene IMPORTE|IMPORTE", (f) => f.startsWith("TXT|NUM|TXT") && f.includes("IMPORTE|IMPORTE")],
      ["3 · cola-2   escalón 2  +  toda fila que TERMINE en exactamente dos IMPORTE",
        (f) => (f.startsWith("TXT|NUM|TXT") && f.includes("IMPORTE|IMPORTE")) || dosImportesAlFinal(f)],
    ];
    console.log("\nCADENA DE SALDO CORRIDO — barrido de selector (leak-safe: conteos e índices, cero montos)");
    console.log(`  tolerancia: ${tol}¢`);
    for (const [etq, pred] of escalones) {
      const { sel, c } = medir(pred);
      const an = anotarCon(sel);
      const cortes = c.fallos_a.length && c.fallos_a.length < c.n_transiciones
        ? c.fallos_a.map(an).join("  ")
        : fmt(c.fallos_a, c.n_transiciones);
      console.log(`\n  escalón ${etq}`);
      console.log(`    filas ${sel.length} · transiciones ${c.n_transiciones}   H_A ${c.h_a}/${c.n_transiciones}   H_B ${c.h_b}/${c.n_transiciones}   veredicto ${interpretar(c).veredicto}`);
      console.log(`    H_A falla en: ${cortes}`);
    }
  }
  process.exit(0);
}

if (!args.institucion || !args.periodo) {
  console.error("ingesta-pdf: uso: --file <ruta> --institucion <nombre> --periodo <YYYY-MM>");
  process.exit(2);
}

// SPEC-F2§B3 + P1 — el perfil sale del ARTEFACTO, NO de una comparación de string exacta
// contra --institucion: la carpeta "amex/Amex2" resuelve a `amex` por su PRIMER segmento.
// `--perfil` queda como override explícito de ESTE --file. Una sola función, compartida con
// regresion-estados (lib/perfil-de-artefacto.mjs) — antes eran dos códigos con el mismo bug.
let perfilId, perfil, perfilAsertivo;
try {
  ({ perfilId, perfil, asertivo: perfilAsertivo } = resolverPerfil({ institucion: args.institucion, override: args.perfil }));
} catch (e) {
  console.error(`ingesta-pdf: RECHAZADO — [perfil-desconocido] '${e.perfilId}' (disponibles: ${perfilesDisponibles().join(", ")})`);
  process.exit(1);
}
// SPEC-F1§A2 — un perfil SIN silueta de fila calibrada (hoy: `santander-débito`) no puede
// ingerir movimientos. Se rechaza ACÁ, antes del gate P1, porque es más fundamental: P1
// pregunta "¿puede AFIRMAR el saldo?" y esto pregunta "¿puede LEER una fila?". Y a
// diferencia de P1 NO lleva salida de emergencia: `--sin-asercion` renuncia a la red del
// saldo, no fabrica un lector que no existe. Ingerir igual daría cero filas con exit 0.
if (typeof perfil.esMovimiento !== "function") {
  console.error(`ingesta-pdf: RECHAZADO — [perfil-sin-lector-de-movimientos] el perfil '${perfilId}' de '${args.institucion}' declara su convención de saldo ('${perfil.convencionSaldo}') pero todavía NO una silueta de fila calibrada contra el documento. Cero cambios.`);
  console.error("  Una cuenta de débito NO se lee con la plantilla de una tarjeta: no tiene corte, ni pago mínimo, ni tasa.");
  console.error("  Mientras tanto su SALDO sí entra al modelo, verificado y sin que nadie lo teclee:");
  console.error("    sh ops/dev/senalar-ocr.sh saldo santander");
  process.exit(1);
}

// SEAM P1 — política del titular = "rechazo" (lib/perfil-de-artefacto.mjs): un perfil resuelto NO
// asertivo (sin bloque de totales) ingeriría SIN aserción de saldo ⇒ RECHAZADO fail-closed, ANTES
// de tocar nada. Salida de emergencia EXPLÍCITA y con huella append-only: --sin-asercion --motivo
// "…". Sin motivo no hay excepción — el motivo es lo que la vuelve auditable. Mismo tono que el
// gate de --descongelar --motivo de más abajo.
if (!perfilAsertivo && politicaDeGenericoResuelto() === "rechazo") {
  if (!args["sin-asercion"]) {
    console.error(`ingesta-pdf: RECHAZADO — [perfil-sin-asercion] el perfil '${perfilId}' de '${args.institucion}' no declara el bloque de totales: el estado entraría SIN aserción de saldo. Para ingerir igual, explícito y con huella: --sin-asercion --motivo "…". Cero cambios.`);
    process.exit(1);
  }
  if (!args.motivo || String(args.motivo).trim() === "") {
    console.error(`ingesta-pdf: RECHAZADO — [motivo-obligatorio] --sin-asercion exige --motivo "…" (el motivo es lo que hace auditable la excepción). Cero cambios.`);
    process.exit(2);
  }
  console.error(`ingesta-pdf: ⚠ --sin-asercion — '${args.institucion}' ${args.periodo} entra SIN red de saldo (perfil '${perfilId}' sin totales). Motivo: "${args.motivo}". Queda huella append-only.`);
}

const opcionesMovimiento = {
  mesInicio: args["mes-inicio"],
  corte: args.corte != null ? Number(args.corte) : undefined,
};
let r = extraerMovimientos(paginas, { periodo: args.periodo, perfil, ...opcionesMovimiento });
let totales = r.ok ? extraerTotales(paginas, perfil) : null;
let ver = r.ok ? verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0) : null;
let sub = r.ok ? subChequeoComposicion(r.filas, totales) : null;

// ─── SPEC-F2§B11-refuerzo — relectura COMPLETA del detalle con Vision 600 ───────────────────
// Sólo la primera lectura decide si se paga: descuadre, totales no verificables o cero
// movimientos. La segunda no mezcla bandas y sólo sustituye si CUADRA EXACTO Y cierra los dos
// lados de composición. Toda negativa conserva `paginas`, `r`, `totales`, `ver` y `sub` de la
// primera para que el rechazo original siga siendo el que sale. El anuncio es leak-safe.
let refuerzoMotivo = null;
let refuerzoConteos = null;
// La lectura del refuerzo y su estado, cuando se leyó y NO se adoptó: son la BASE del tercer
// intento (la relectura de la columna, §B11-COLUMNA, abajo).
let refuerzoLeido = null;
// La franja (§B11-FRANJA) es el CUARTO intento: sólo si la columna tampoco se adoptó.
let columnaAdoptada = false;
// Los recortes de la franja se leen con el MISMO motor y dpi del refuerzo, en UNA invocación del
// motor (`leerRecortes`). ⚠ `?? undefined`, por la misma razón que el refuerzo: `dpi: null` aborta.
const leerFranja = (cfg) => (tramos) => leerRecortes(args.file, {
  recortes: tramos, motor: cfg.motor, lang: args.lang || LANG_OCR, dpi: cfg.dpi ?? undefined,
});
const disparoRefuerzo = disparoDeRefuerzoDetalle({ extraccion: r, verificacion: ver });
if (refuerzoDelPerfil && disparoRefuerzo && baseRefuerzo) {
  // La base YA ES la lectura del refuerzo: correrla otra vez daría la misma lectura con el doble
  // de memoria. Se dice, para que nadie lea en el log que el refuerzo «no se intentó».
  console.error(`  refuerzo del detalle: no se corre — la lectura de base YA es la del refuerzo (motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"})`);
  // SPEC-F2§B11-FRANJA — y la base del carril manual es la LECTURA EXTENDIDA: la del refuerzo con
  // las celdas vacías de la franja fechas + descripción rellenadas por su relectura. Sin compuerta: acá
  // el juez de salida es el del carril (cuadre exacto, los dos lados, todo o nada) sobre lo que el
  // capitán declare. MEDIDO (likeu 2026-08): de 36 renglones a 51, y de 60 valores tecleados contra
  // el papel a UNA corrección. Es SÓLO relleno —ninguna palabra del refuerzo se quita ni se mueve, y
  // ningún renglón que el refuerzo ya captura se toca—, así que la base no puede perder lo que hoy
  // tiene; la columna de importes (§B11-COLUMNA) NO entra acá, porque como partición puede quitar
  // (medido: le deja el pie ilegible a likeu 2026-07, que entró por este carril).
  const franjaManual = relecturaFranjaDeArtefacto({ institucion: args.institucion, override: args.perfil });
  if (franjaManual) {
    const cab = `  base del carril manual: la del refuerzo + la franja de fechas y descripción releída (motor ${franjaManual.motor} · dpi ${franjaManual.dpi ?? "default"} · tramos de ≤${franjaManual.renglones} renglones · sólo celdas vacías)`;
    const filasBase = r.ok ? r.filas : [];
    try {
      const ext = extenderConFranja(paginas, { renglones: franjaManual.renglones, celdas: franjaManual.celdas, filas: filasBase }, leerFranja(franjaManual));
      if (!ext.ok) {
        console.error(`${cab} · no se usa [${ext.motivo}] — ${NEGATIVAS_DE_FRANJA[ext.motivo] ?? "sin glosa"}; la base es la del refuerzo`);
      } else {
        const rExt = extraerMovimientos(ext.paginas, { periodo: args.periodo, perfil, ...opcionesMovimiento });
        const forma = `${ext.franja.tramos.length} tramo(s) en ${ext.franja.tablas} tabla(s) del detalle · ${ext.celdas} celda(s) rellenada(s) en ${ext.renglones} renglón(es)`;
        if (!rExt.ok) {
          console.error(`${cab} · ${forma} · no se usa [franja-extraccion-inconsistente] — la base es la del refuerzo`);
        } else {
          console.error(`${cab} · ${forma} · filas refuerzo=${filasBase.length} · con la franja=${rExt.filas.length}`);
          paginas = ext.paginas;
          r = rExt;
          totales = extraerTotales(paginas, perfil);
          ver = verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0);
          sub = subChequeoComposicion(r.filas, totales);
        }
      }
    } catch (e) {
      console.error(`${cab} · no corrió [${e.codigo || "extraccion"}] — la base es la del refuerzo`);
    }
  }
}
if (refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo) {
  refuerzoConteos = { primera: r.filas?.length ?? 0, segunda: null };
  try {
    const paginasRefuerzo = extraerPaginas(args.file, {
      // ⚠ `?? undefined` Y NO `dpi` A SECAS: un refuerzo sin dpi declarado significa "el default
      // del rasterizador", y `dpi: null` hace ABORTAR a pdftoppm (`ocr-fallo`). Medido: le pasó a
      // la sonda del recibo 0215 antes de cablear esto. Nunca se vio porque el único miembro de la
      // lista declaraba 600.
      ocr: true, lang: args.lang || LANG_OCR, dpi: refuerzoDelPerfil.dpi ?? undefined, motor: refuerzoDelPerfil.motor,
      rayas: conRayas,
    });
    const sel = reforzarLecturaPorCuadre({
      paginas, refuerzo: paginasRefuerzo, perfil, periodo: args.periodo, opcionesMovimiento,
    });
    refuerzoConteos.segunda = sel.estado.extraccion.filas?.length ?? 0;
    if (sel.aplicado) {
      paginas = sel.paginas;
      r = sel.estado.extraccion;
      totales = sel.estado.totales;
      ver = sel.estado.verificacion;
      sub = sel.estado.composicion;
      refuerzoMotivo = "aplicado";
    } else {
      refuerzoMotivo = sel.motivo;
      refuerzoLeido = { paginas: paginasRefuerzo, estado: sel.estado };
    }
  } catch (e) {
    // Un refuerzo que no pudo correr no reemplaza el rechazo que ya produjo la primera lectura.
    // Sólo se publica el código del fallo, nunca contenido del documento.
    refuerzoMotivo = `no-corrio [${e.codigo || "extraccion"}]`;
  }
  const conteos = `filas primera=${refuerzoConteos.primera} · refuerzo=${refuerzoConteos.segunda ?? "no-leído"}`;
  if (refuerzoMotivo === "aplicado") {
    console.error(`  refuerzo del detalle: motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"} · aplicado SÍ [${disparoRefuerzo}] · ${conteos}`);
  } else {
    console.error(`  refuerzo del detalle: motor ${refuerzoDelPerfil.motor} · dpi ${refuerzoDelPerfil.dpi ?? "default"} · aplicado NO [${refuerzoMotivo}] · ${conteos} — se conserva el rechazo original`);
  }
}

// ─── SPEC-F2§B11-COLUMNA — releer SÓLO la columna de importes, con el MISMO motor y dpi ───────
// El TERCER intento, y sólo cuando los otros dos ya fallaron: la producción descuadró (el disparo
// del refuerzo) Y el refuerzo de página completa se leyó y NO se adoptó. Base = la lectura del
// refuerzo; se releen, con su motor y su dpi, los rectángulos de la columna de importes de las
// tablas del DETALLE (la tabla dibujada los da, en tramos de ≤ N renglones) y se combinan como una
// PARTICIÓN. Se ADOPTA con la MISMA compuerta del refuerzo —cuadre exacto, los dos lados— contra la
// primera lectura; toda negativa conserva la primera y su rechazo. Medido: Vision 600 a página
// completa no devuelve los importes de 19 renglones de unique 2026-06 y el recorte sí
// (`relectura-columna.mjs`). El anuncio es leak-safe (tramos, tablas, conteos de filas, kebabs) y
// SALE SIEMPRE que el perfil lo declara y el refuerzo falló: «no corrió» se dice con su motivo.
const columnaDelPerfil = refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado"
  ? relecturaColumnaDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
if (columnaDelPerfil) {
  const cab = `  relectura de la columna de importes: motor ${columnaDelPerfil.motor} · dpi ${columnaDelPerfil.dpi ?? "default"} · tramos de ≤${columnaDelPerfil.renglones} renglones`;
  let linea;
  if (!refuerzoLeido) {
    linea = `${cab} · no se corre [refuerzo-no-leido] — sin la lectura del refuerzo no hay base que completar`;
  } else {
    const col = columnaDeImportes(refuerzoLeido.paginas, {
      renglones: columnaDelPerfil.renglones, celdas: columnaDelPerfil.celdas,
      filas: refuerzoLeido.estado?.extraccion?.ok ? refuerzoLeido.estado.extraccion.filas : [],
    });
    if (!col.ok) {
      linea = `${cab} · no se corre [${col.motivo}] — ${NEGATIVAS_DE_COLUMNA[col.motivo] ?? "sin glosa"}`;
    } else {
      const filasRefuerzo = refuerzoLeido.estado?.extraccion?.filas?.length ?? 0;
      const forma = `${col.tramos.length} tramo(s) en ${col.tablas} tabla(s) del detalle`;
      try {
        const lecturas = leerRecortes(args.file, {
          recortes: col.tramos, motor: columnaDelPerfil.motor, lang: args.lang || LANG_OCR,
          // ⚠ `?? undefined`, por la misma razón que el refuerzo: `dpi: null` hace abortar a pdftoppm.
          dpi: columnaDelPerfil.dpi ?? undefined,
        });
        const paginasColumna = releerColumna(refuerzoLeido.paginas, col, lecturas);
        const sel = reforzarLecturaPorCuadre({
          paginas, refuerzo: paginasColumna, perfil, periodo: args.periodo, opcionesMovimiento,
        });
        const filasColumna = sel.estado?.extraccion?.filas?.length ?? 0;
        const conteos = `filas refuerzo=${filasRefuerzo} · columna=${filasColumna}`;
        if (sel.aplicado) {
          paginas = sel.paginas;
          r = sel.estado.extraccion;
          totales = sel.estado.totales;
          ver = sel.estado.verificacion;
          sub = sel.estado.composicion;
          columnaAdoptada = true;
          linea = `${cab} · ${forma} · aplicado SÍ [${disparoRefuerzo}] · ${conteos} — CUADRA EXACTO por los dos lados`;
        } else {
          // Los motivos de la compuerta nombran «el refuerzo» porque la compuerta es la misma; acá la
          // segunda lectura es la COLUMNA, y se dice así para que nadie lea que el refuerzo se corrió dos veces.
          const motivo = String(sel.motivo).replace(/^refuerzo-/, "columna-");
          linea = `${cab} · ${forma} · aplicado NO [${motivo}] · ${conteos} — se conserva el rechazo original`;
        }
      } catch (e) {
        linea = `${cab} · ${forma} · no corrió [${e.codigo || "extraccion"}] — se conserva el rechazo original`;
      }
    }
  }
  console.error(linea);
}

// ─── SPEC-F2§B11-FRANJA — rellenar las celdas VACÍAS de la franja fechas + descripción ─────────
// El CUARTO intento, la misma clase de cura en el otro extremo de la tabla: sólo si la producción
// descuadró, el refuerzo de página completa se leyó y NO se adoptó, y la columna tampoco. Base = la
// lectura del refuerzo (no la de la columna: cada relectura es un intento sobre la MISMA base, y la
// extendida es una sola —la del carril manual—); se relee, con su motor y su dpi, la franja de las
// celdas iniciales del detalle y se RELLENAN SÓLO las celdas que la base dejó vacías, ancladas a su
// renglón dibujado y sin tocar ningún renglón que la base ya captura. Se ADOPTA con la MISMA compuerta
// —cuadre exacto, los dos lados— contra la primera lectura; toda negativa conserva la primera y su
// rechazo. Medido: Vision 600 a página completa no devuelve las fechas de 15 renglones de likeu
// 2026-08 y el recorte sí (`relectura-franja.mjs`). El anuncio es leak-safe y SALE SIEMPRE que el
// perfil lo declara y los intentos anteriores fallaron.
const franjaDelPerfil = refuerzoDelPerfil && disparoRefuerzo && !baseRefuerzo && refuerzoMotivo !== "aplicado" && !columnaAdoptada
  ? relecturaFranjaDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
if (franjaDelPerfil) {
  const cab = `  relectura de la franja de fechas y descripción: motor ${franjaDelPerfil.motor} · dpi ${franjaDelPerfil.dpi ?? "default"} · tramos de ≤${franjaDelPerfil.renglones} renglones · sólo celdas vacías`;
  let linea;
  if (!refuerzoLeido) {
    linea = `${cab} · no se corre [refuerzo-no-leido] — sin la lectura del refuerzo no hay base que completar`;
  } else {
    const filasRefuerzo = refuerzoLeido.estado?.extraccion?.ok ? refuerzoLeido.estado.extraccion.filas : [];
    try {
      const ext = extenderConFranja(refuerzoLeido.paginas,
        { renglones: franjaDelPerfil.renglones, celdas: franjaDelPerfil.celdas, filas: filasRefuerzo }, leerFranja(franjaDelPerfil));
      if (!ext.ok) {
        linea = `${cab} · no se corre [${ext.motivo}] — ${NEGATIVAS_DE_FRANJA[ext.motivo] ?? "sin glosa"}`;
      } else {
        const forma = `${ext.franja.tramos.length} tramo(s) en ${ext.franja.tablas} tabla(s) del detalle · ${ext.celdas} celda(s) rellenada(s) en ${ext.renglones} renglón(es)`;
        const sel = reforzarLecturaPorCuadre({
          paginas, refuerzo: ext.paginas, perfil, periodo: args.periodo, opcionesMovimiento,
        });
        const conteos = `filas refuerzo=${filasRefuerzo.length} · franja=${sel.estado?.extraccion?.filas?.length ?? 0}`;
        if (sel.aplicado) {
          paginas = sel.paginas;
          r = sel.estado.extraccion;
          totales = sel.estado.totales;
          ver = sel.estado.verificacion;
          sub = sel.estado.composicion;
          linea = `${cab} · ${forma} · aplicado SÍ [${disparoRefuerzo}] · ${conteos} — CUADRA EXACTO por los dos lados`;
        } else {
          // La compuerta es la del refuerzo y sus motivos lo nombran; acá la segunda lectura es la FRANJA.
          const motivo = String(sel.motivo).replace(/^refuerzo-/, "franja-");
          linea = `${cab} · ${forma} · aplicado NO [${motivo}] · ${conteos} — se conserva el rechazo original`;
        }
      }
    } catch (e) {
      linea = `${cab} · no corrió [${e.codigo || "extraccion"}] — se conserva el rechazo original`;
    }
  }
  console.error(linea);
}

// El detalle como DATO para la app. Sale antes de los reportes ordinarios para que stdout tenga
// exactamente una línea JSON. Acusar es sólo diagnóstico: no propone ni modifica una fila.
if (args["detalle-json"]) {
  const filasDetalle = r.ok ? (r.filas || []) : [];
  const geometria = geometriaDelDetalle(paginas, { perfil, filas: filasDetalle, perdidas: r.perdidas || [] });
  const acusacionDetalle = acusarPorCadena(filasDetalle, {
    convencion: perfil.convencionSaldo,
    omitidas: r.omitidas || [],
    totales,
    perdidas: r.perdidas || [],
    geometria,
  });
  const lados = sub ? ladosDelSubChequeo(sub) : null;
  console.log(JSON.stringify(detalleDeIngesta({
    filas: filasDetalle,
    perdidas: r.perdidas || [],
    omitidas: r.omitidas || [],
    totales,
    cuadre: ver,
    lados,
    acusacion: acusacionDetalle,
    base: baseRefuerzo || refuerzoMotivo === "aplicado" || columnaAdoptada ? "refuerzo" : "produccion",
    refuerzo: refuerzoDelPerfil ? {
      intentado: Boolean(disparoRefuerzo && !baseRefuerzo),
      aplicado: refuerzoMotivo === "aplicado" || columnaAdoptada,
      motivo: refuerzoMotivo,
    } : null,
  })));
  process.exit(0);
}

// ─── EL CARRIL MANUAL (§manual) ─────────────────────────────────────────────────────────────
// El modo interactivo EXPLÍCITO `--manual`: el capitán abre un documento rechazado, ve en SU
// terminal el detalle que el sistema sí leyó y los totales que el documento exige, declara una o
// varias correcciones y el conjunto pasa por el MISMO juez de siempre. La evidencia de ENTRADA es
// la revisión explícita del capitán contra el papel —no la cadena de saldo, que una tarjeta no
// tiene—, y el juez de SALIDA es el de siempre: `asercionSeriaPosible`, `verificarContraTotales`
// con tolerancia CERO, y los dos lados de la composición. TODO O NADA.
//
// La vista de abajo puede contener datos REALES porque vive sólo en la terminal del capitán; no
// entra al reporte, a la huella ni al acuse resumido. Sin `--manual`, la salida leak-safe actual
// se conserva byte por byte. Ningún valor viaja en argv: todo se pregunta por stdin.
if (args.manual) {
  await (async () => {
    const porJson = args["plan-json"] === true;
    // readline en modo CALLBACK, no `readline/promises`: la versión de promises se queda colgada
    // al leer varias preguntas seguidas de un stdin en TUBERÍA (medido — el falsador alimenta el
    // CLI por pipe, y la 2ª `question()` nunca resuelve). Acá las líneas llegan a una COLA y cada
    // pregunta toma la siguiente; EOF sobre una pregunta pendiente resuelve "" (cancelar/listo).
    const rl = porJson ? null : createInterface({ input: entradaEstandar, output: salidaEstandar });
    const colaDeLineas = [];
    let esperasDePregunta = [];
    rl?.on("line", (l) => { if (esperasDePregunta.length) esperasDePregunta.shift()(l); else colaDeLineas.push(l); });
    rl?.on("close", () => { while (esperasDePregunta.length) esperasDePregunta.shift()(""); });
    const preguntar = (p) => new Promise((res) => {
      salidaEstandar.write(p);
      if (colaDeLineas.length) { res(colaDeLineas.shift()); return; }
      esperasDePregunta.push(res);
    }).then((v) => String(v).trim());

    // 1 · la vista local del detalle (datos reales, sólo en esta terminal).
    if (!porJson) {
      for (const l of lineasDeDetalleManual({
        filas: r.filas || [], omitidas: r.omitidas || [], perdidas: r.perdidas || [],
        errores: r.errores || [], totales, ver, sub,
      })) console.log(l);
    }

    // `fila` (compatibilidad) entra acá con `--manual-modo importe-mal-leido` preseleccionado.
    let modoInicial = null;
    if (args["manual-modo"] != null) {
      if (!MODOS_DE_FALLO.has(args["manual-modo"])) {
        console.error(`ingesta-pdf: RECHAZADO — [modo-desconocido] '${args["manual-modo"]}' (${[...MODOS_DE_FALLO].join(", ")}). NADA se escribió.`);
        rl.close(); process.exit(2);
      }
      modoInicial = args["manual-modo"];
    }

    // 2 · la causa se pregunta ANTES de los valores. CERRADA (SPEC-F2§MANUAL): no hay motivo libre.
    let correcciones = [];
    if (porJson) {
      const entrada = correccionesDePlanJson(readFileSync(0, "utf8"));
      if (!entrada.ok) {
        console.log(JSON.stringify({ version: 1, ok: false, motivo: entrada.motivo }));
        console.error(`ingesta-pdf: RECHAZADO — [${entrada.motivo}] stdin exige {correcciones:[...]}. NADA se escribió.`);
        process.exit(2);
      }
      correcciones = entrada.correcciones;
    }
    for (; !porJson;) {
      let modo = modoInicial; modoInicial = null;
      if (!modo) {
        const rta = await preguntar("\ncausa? (1=fila-ausente 2=importe-mal-leido 3=fecha-mal-leida 4=sin-asercion 5=direccion-mal-leida · ENTER=listo): ");
        if (rta === "") break;
        const idx = ["1", "2", "3", "4", "5"].indexOf(rta);
        modo = idx >= 0 ? ["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"][idx] : rta;
        if (!MODOS_DE_FALLO.has(modo)) {
          console.error(`  causa desconocida: ${modo} (${[...MODOS_DE_FALLO].join(", ")})`);
          continue;
        }
      }
      if (modo === "fila-ausente") {
        correcciones.push({
          modo,
          fecha: await preguntar("  fecha (YYYY-MM-DD): "),
          descripcion: await preguntar("  descripción: "),
          importe: await preguntar("  importe (sin signo, ej: 2300.00): "),
          direccion: await preguntar("  dirección (cargo|abono): "),
        });
      } else if (modo === "importe-mal-leido") {
        correcciones.push({
          modo,
          ref: await preguntar("  fila (ej: p2:3): "),
          importe: await preguntar("  importe (sin signo): "),
        });
      } else if (modo === "fecha-mal-leida") {
        correcciones.push({
          modo,
          ref: await preguntar("  fila (ej: p2:3): "),
          fecha: await preguntar("  fecha corregida (YYYY-MM-DD): "),
        });
      } else if (modo === "direccion-mal-leida") {
        // Sólo la fila: se INVIERTE su dirección (cargo↔abono) y lo demás se conserva. No hay
        // importe ni fecha que pedir, porque no hay ninguno que corregir.
        correcciones.push({
          modo,
          ref: await preguntar("  fila cuya dirección se invierte, cargo↔abono (ej: p2:3): "),
        });
      } else {
        correcciones.push({
          modo,
          campo: await preguntar(`  componente (${[...CAMPOS_ASERCION].join("|")}): `),
          valor: await preguntar("  valor impreso (sin signo): "),
        });
      }
      console.log(`  (${correcciones.length} corrección(es) declarada(s))`);
    }

    if (!correcciones.length) {
      if (porJson) console.log(JSON.stringify({ version: 1, ok: false, motivo: "sin-correcciones" }));
      console.error("ingesta-pdf: RECHAZADO — [modo-no-soportado] ninguna causa de las cinco aplicó: no se escribió nada.");
      rl?.close(); process.exit(1);
    }

    // 3 · el conjunto manual en memoria, y los MISMO jueces de salida (todo o nada).
    const plan = planDeCorreccionManual({
      correcciones,
      filas: r.filas || [],
      perdidas: r.perdidas || [],
      totales,
      periodo: args.periodo,
    });
    if (!plan.ok) {
      const g = glosaDeManual(plan.motivo);
      if (porJson) console.log(JSON.stringify({ version: 1, ok: false, motivo: plan.motivo }));
      console.error(`ingesta-pdf: RECHAZADO — [${plan.motivo}]${plan.ref ? ` en '${plan.ref}'` : ""}${plan.campo ? ` ('${plan.campo}')` : ""}${plan.direccion ? ` ('${plan.direccion}')` : ""}${g ? ` — ${g}` : ""}. NADA se escribió.`);
      rl?.close(); process.exit(1);
    }
    const simulacion = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
    if (!porJson) for (const l of lineasDeAcuseManual({ hechos: plan.hechos, simulacion })) console.log(l);
    if (!simulacion.ok) {
      const g = glosaDeManual(simulacion.motivo);
      if (porJson) console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion })));
      console.error(`ingesta-pdf: RECHAZADO — [${simulacion.motivo}]${g ? ` — ${g}` : ""}. NADA se escribió (todo o nada; el diagnóstico queda para corregir el conjunto).`);
      rl?.close(); process.exit(1);
    }

    if (porJson && !args.escribir) {
      console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion })));
      process.exit(0);
    }

    if (!porJson) {
      const conf = await preguntar("¿escribir ingesta + aserción + aprendizaje en UN acto? [s/N]: ");
      if (conf !== "s" && conf !== "S") { console.error("cancelado: nada se escribió."); rl.close(); process.exit(0); }
    }

    // 4 · persistir UNA sola vez. Ingesta + aserción + aprendizaje en la MISMA transacción SQLite.
    registrarInvocacionEscritura("ingesta-pdf --manual");
    const ahora = new Date().toISOString();
    const eventos = construirEventosDeAprendizaje(plan.hechos, { perfil: perfilId, creado_en: ahora });
    const buffer = readFileSync(args.file);
    const origenSha = createHash("sha256").update(buffer).digest("hex");
    const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
    const db = openLedger(dbPath);
    exigirEscrituraSegura(db, "ingesta-pdf");
    migrate(db, MIGRATIONS);

    if (estadoPorSha(db, origenSha)) {
      console.error("ingesta-pdf: RECHAZADO — [estado-ya-ingerido] (dedup por hash del archivo). NADA se escribió.");
      rl?.close(); process.exit(1);
    }
    const dd = evaluarDedupDifuso(plan.filas, estadosMismoPeriodo(db, args.institucion, args.periodo, origenSha), UMBRAL_DUP, TOLERANCIA_DIAS_DUP);
    if (dd.decision === "duplicado-difuso" || dd.decision === "traslape-indeterminado") {
      for (const l of reporteRechazoDedup({ institucion: args.institucion, periodo: args.periodo, decision: dd.decision, peor: dd.peor, shaNuevo: origenSha, umbral: UMBRAL_DUP, tolDias: TOLERANCIA_DIAS_DUP })) console.error(l);
      rl?.close(); process.exit(1);
    }
    if (mesCongelado(db, args.institucion, args.periodo)) {
      console.error(`ingesta-pdf: RECHAZADO — [mes-congelado] ${args.institucion} ${args.periodo} está congelado. Para abrirlo: --descongelar --motivo "…". Cero cambios.`);
      rl?.close(); process.exit(1);
    }

    const asercion = payloadDeAsercionDeIngesta({
      institucion: args.institucion, periodo: args.periodo, totales: plan.totales,
      convencion: perfil.convencionSaldo || "deuda", origenSha, creadaEn: ahora, veredicto: null,
    });
    const res = insertarIngestaManualCompleta(db, {
      estado: { institucion: args.institucion, periodo: args.periodo, archivo: basename(args.file), origen_sha256: origenSha, formato: "pdf", ingerido_en: ahora },
      filas: plan.filas,
      fueraDelDetalle: r.fueraDelDetalle || [],
      asercion: asercion.payload,
      aprendizaje: eventos,
      ahora,
    });
    if (porJson) {
      insertarTerminacionesDelEstado(db, res.estadoId, args.file);
      console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion, escrito: true, resultado: res })));
      process.exit(0);
    }
    anunciarTerminaciones(insertarTerminacionesDelEstado(db, res.estadoId, args.file));
    console.log(`ingesta-pdf: INGERIDO (manual) — institucion=${args.institucion} periodo=${args.periodo} perfil=${perfilId} filas_nuevas=${res.nuevas} correcciones=${plan.hechos.length} aprendizaje=${res.aprendizaje}`);
    console.log(`  aserción de saldo persistida (fuente=documento, convencion=${perfil.convencionSaldo || "deuda"}) — este mes queda vigilado por 'verificar.mjs saldos'`);
    console.log("  verificación automática: NO [correccion-manual] — un mes corregido a mano no auto-certifica su saldo; queda pendiente.");
    anunciarPagosHechos(db, args.institucion);
    console.log("  (acuse leak-safe: conteos + modos + direcciones; los montos viven sólo en el ledger)");
    rl.close();
    process.exit(0);
  })();
}

// SPEC-F1§A2 (recibo 0214) — CUÁNTOS RENGLONES HUBO QUE REUNIR DE SUS BANDAS. Una fila de alto
// no uniforme se parte y ninguna mitad sobrevive al predicado, así que antes se perdía sin caer
// en `omitidas` ni en `perdidas`: el silencio era el defecto. Se dice SIEMPRE que pase —en el
// camino de éxito y en el de rechazo, donde más falta hace— y leak-safe: conteos y motivos en
// kebab, jamás un token ni un importe.
// ⚠ EL CERO SE DICE, Y ES LA CURA DE UN DEFECTO QUE COSTÓ UNA ITERACIÓN (recibo 0214 §red-2).
// La primera versión guardaba el anuncio con `if (meta?.filas_reunidas)`, que es falsy para `0`
// Y para `undefined` — y los contadores sólo se inicializan cuando el perfil declara el hook. O
// sea que «el mecanismo no corrió» y «corrió y no encontró nada» salían IDÉNTICOS: silencio. Es
// exactamente la ambigüedad que este instrumento existía para cerrar, puesta en el instrumento.
// MEDIDO sobre un estado real: el capitán reportó «no apareció la línea» y hubo que sondear el
// `meta` a mano para saber que el hook SÍ había corrido y había visto 0.
//
// La compuerta ahora es `== null` (el hook no existe para este perfil ⇒ no hay nada que decir) y
// el conteo se imprime SIEMPRE que exista, aunque sea cero. Una línea de más en los perfiles que
// declaran el hook es el precio; no poder distinguir cero de ausente es el defecto.
function anunciarFilasReunidas(meta) {
  if (meta?.filas_reunidas == null) return; // el perfil no declara la reunión: nada que anunciar
  // La DIRECCIÓN viaja porque es el diagnóstico: `arriba` significa que la banda de la fecha no
  // está alineada con el primer renglón de su celda, y eso es un hecho del emisor que conviene
  // ver. Leak-safe: conteos.
  const h = meta.reunidas_hacia;
  const dir = h ? ` (hacia abajo ${h.abajo} · hacia arriba ${h.arriba})` : "";
  const noEntraron = meta.filas_partidas_sin_reunir ?? 0;
  if (meta.filas_reunidas > 0) {
    console.error(`  reunión de filas partidas: ${meta.filas_reunidas} renglón(es) impreso(s) venían PARTIDOS en bandas distintas y se reunieron sin pasar de la fila vecina${dir} · ${noEntraron} que abren y no entraron. Quien autoriza es el CUADRE, EXACTO para este perfil.`);
  } else {
    console.error(`  reunión de filas partidas: 0 reunidas · ${noEntraron} que abren y no entraron — el mecanismo CORRIÓ y no encontró ninguna (no es lo mismo que no haber corrido).`);
  }
  if (noEntraron > 0) {
    const motivos = meta.motivos_de_fila_partida || {};
    const mot = Object.entries(motivos).map(([m, n]) => `${m}:${n}`).join(" ");
    console.error(`     motivos: ${mot}`);
    // Una glosa por motivo PRESENTE, de la tabla de abajo: el renglón no explica lo que no pasó.
    for (const m of Object.keys(motivos)) {
      const glosa = GLOSAS_DE_FILA_PARTIDA[m] ?? GLOSAS_DE_FILA_PARTIDA[m.split(":")[0]];
      if (glosa) console.error(`     ${m.split(":")[0]} = ${glosa}`);
    }
  }
}

// Qué dice cada motivo de una fila que ABRE un movimiento y no entró. Los dos primeros son de la
// reunión de `santander-débito` (recibo 0214); el resto, de la de `santander-crédito`
// (SPEC-F2§B11-PARTIDA), cuya evidencia es la tabla que el documento DIBUJA.
const GLOSAS_DE_FILA_PARTIDA = {
  "no-se-completo": "el renglón abre con su fecha y no encontré sus piezas en las direcciones que el perfil mira;",
  "columna-disputada": "las encontré y el perfil las VETÓ (dos importes para una columna: acá no se elige);",
  "a-mas-de-media-celda": "la pieza lo completaría pero está a MEDIA CELDA o más de la tabla dibujada: es otro renglón;",
  "columna-compartida": "la pieza lo completaría pero cae en una columna que el renglón ya ocupa: no son dos mitades;",
  "pieza-disputada": "la pieza también podría ser del renglón de ENCIMA, con la misma evidencia: no se elige;",
  "fuera-de-la-rejilla": "la pieza o el renglón caen fuera de la tabla dibujada: no hay evidencia para reunirlos;",
  "sin-celda": "no hay dos rayas que encierren el renglón: no hay celda contra la cual medir;",
  "sin-rejilla": "la página no trae la capa vectorial: sin la tabla dibujada no se reúne nada (ciego no es verde).",
};

// SPEC-F2§SD2 — EL MES SIN MOVIMIENTOS, DICHO EN VOZ ALTA. «Se miró y el documento dice cero»
// y «no se pudo leer ninguna fila» salían con la misma cara; desde que el perfil puede reconocer la
// primera, cada corrida que lo consultó DICE qué concluyó, en los DOS caminos: el de éxito (para
// que un `0 movimiento(s)` no se lea como una lectura vacía) y el de rechazo (para que el capitán
// sepa por qué el documento NO se pudo tomar por vacío). Leak-safe: motivo en kebab y refs de
// maquetación, jamás un importe. `== null` es «el perfil no declara el hook»: nada que decir.
function anunciarDetalleVacio(meta) {
  const d = meta?.detalle_vacio;
  if (d == null) return;
  const glosa = glosaDeDetalleVacio(d.motivo);
  if (d.motivo === DETALLE_DECLARADO_VACIO) {
    console.error(`  detalle declarado vacío: SÍ [${d.motivo}] (encabezado ${d.encabezado} → pie ${d.pie} · apertura ${d.apertura} · bloque en la página ${d.bloque_pagina}) — ${glosa}.`);
    console.error("     0 movimientos acá es una MEDICIÓN del documento; el mes entra con su aserción de saldo y sin una sola fila.");
  } else {
    console.error(`  detalle declarado vacío: NO [${d.motivo}]${d.bloque_motivo ? ` [${d.bloque_motivo}]` : ""}${glosa ? ` — ${glosa}` : ""}.`);
  }
}

// SPEC-F2§B11-RAYA — CUÁNTAS FILAS TRAÍAN LA RAYA DE LA TABLA PEGADA AL IMPORTE. El motor lee la
// raya vertical derecha de la tabla como un glifo al final del importe, el último token deja de
// ser un IMPORTE y la fila se perdía sin caer en `omitidas` ni en `perdidas` (fiesta 2026-03: dos
// cargos, y el único síntoma era el lado de los cargos corto). La reparación sólo ocurre con la
// raya vectorial DEBAJO del glifo, y se DICE: una reparación callada se lee igual que una lectura
// limpia. Misma regla que la reunión de arriba: el CERO se dice cuando el perfil declara el hook
// («corrió y no halló nada» no es «no corrió»). Leak-safe: un conteo.
// SPEC-F2§B11-SIGNO — EL SIGNO QUE EL BANCO IMPRIME EN LA CELDA DE CADA RENGLÓN, contado. Sale en los
// DOS caminos cuando el perfil lo lee (`meta.signos`): cuántos renglones trajeron `+` o `-` legible,
// cuántos se quedaron sin signo y por qué (esos se componen como siempre), y cuáles tomaron su
// dirección del sello porque ninguna ancla la nombraba —el cambio que esto trae, dicho con sus refs—.
// Leak-safe: conteos, motivos en kebab y refs de maquetación.
function anunciarSignos(meta, errores = []) {
  const s = meta?.signos;
  if (s == null) return; // el perfil no lee el signo: nada que anunciar
  const sin = Object.entries(s.sin_signo || {}).map(([k, n]) => `${k}:${n}`).join(" ");
  const nSin = Object.values(s.sin_signo || {}).reduce((a, n) => a + n, 0);
  console.error(`  celda del signo: + ${s["+"]} · − ${s["-"]} renglón(es) con el sello legible${nSin ? ` · ${nSin} sin signo [${sin}] (se componen como siempre: ancla o default)` : ""}.`);
  if (s.decidieron?.length) {
    console.error(`     ${s.decidieron.length} renglón(es) sin ancla toman la dirección que imprime su sello (${s.decidieron.join(", ")}). Quien autoriza sigue siendo el CUADRE, EXACTO.`);
  }
  const contra = (errores || []).filter((e) => e.motivo === "signo-contradice-ancla").map((e) => e.fila);
  if (contra.length) {
    console.error(`     ⚠ ${contra.length} renglón(es) con el sello impreso CONTRARIO al ancla de su descripción (${contra.join(", ")}): ninguna de las dos lecturas manda sobre la otra, así que el mes NO se compone.`);
    console.error("       Contra el papel: si el sello es el correcto, el ancla del perfil está nombrando mal ese renglón; si el ancla es la correcta, el sello se leyó mal. Ninguno de los dos se arregla desde esta corrida.");
  }
}

function anunciarCierresSobreRaya(meta) {
  if (meta?.cierres_sobre_raya == null) return; // el perfil no declara el hook: nada que anunciar
  if (meta.cierres_sobre_raya > 0) {
    console.error(`  raya de la tabla pegada al importe: ${meta.cierres_sobre_raya} fila(s) traían la raya VERTICAL de la tabla leída como un glifo al final del importe; se quitó SÓLO donde la capa vectorial del PDF dibuja esa raya. Quien autoriza es el CUADRE, EXACTO para este perfil.`);
  } else {
    console.error("  raya de la tabla pegada al importe: 0 filas — el mecanismo CORRIÓ y no encontró ninguna (no es lo mismo que no haber corrido).");
  }
}

// SPEC-F2§B11-FNL (recibo 0225) — LAS FILAS CUYA FECHA NO SE PUDO LEER, NOMBRADAS. En
// `santander-crédito` una fila con la fecha dañada por el OCR se iba sin dejar rastro, y el lado del
// cuadre al que pertenecía quedaba corto sin un renglón que lo explicara (lo que se leyó como un
// «signo perdido» en Fiesta 2026-01 era esto). Ahora es una omitida `fecha-no-legible`, y este
// anuncio la dice en los DOS caminos —el reporte del dry-run no desglosa las omitidas— con sus refs
// de maquetación y la puerta del capitán. Leak-safe: refs y conteos. Sin omitidas de esta clase
// no imprime nada, así que ningún otro mes cambia de salida.
function anunciarFechasIlegibles(omitidas) {
  const refs = (omitidas || []).filter((o) => o.motivo === "fecha-no-legible").map((o) => o.fila);
  if (!refs.length) return;
  console.error(`  fecha ilegible: ${refs.length} fila(s) con forma de movimiento y la FECHA dañada por la lectura quedaron OMITIDAS [fecha-no-legible] (${refs.join(", ")}) — no entran al cuadre ni reciben clase: el lado al que pertenecen queda corto.`);
  console.error(`     Contra el papel: sh ops/dev/corregir.sh manual <emisor> ${args.periodo}  (causa fila-ausente).`);
}

if (!r.ok) {
  const cats = r.errores.map((e) => `${e.fila}:${e.motivo}`).join(", ");
  console.error(`ingesta-pdf: RECHAZADO — ${r.errores.length} error(es): [${cats}]`);
  console.error(`  perfil=${perfilId} páginas=${r.meta.paginas} filas_visuales=${r.meta.filas_visuales} candidatas=${r.meta.candidatas}`);
  anunciarFilasReunidas(r.meta);
  anunciarDetalleVacio(r.meta);
  anunciarCierresSobreRaya(r.meta);
  anunciarSignos(r.meta, r.errores);
  anunciarFechasIlegibles(r.omitidas);
  // POR QUÉ SE CAYERON LAS CANDIDATAS. Sin esto, `sin-movimientos-reconocidos` con 7 candidatas
  // dice que hubo siete filas con forma de movimiento y ninguna entró, y NO dice cuál de los
  // lectores las tiró — que es la única pregunta que queda. Es el mismo renglón que el camino
  // de éxito ya imprime, en el camino donde más falta hace. Leak-safe: motivos en kebab y
  // conteos, jamás una fila.
  if (r.omitidas?.length) {
    const porMot = r.omitidas.reduce((a, o) => { a[o.motivo] = (a[o.motivo] || 0) + 1; return a; }, {});
    console.error(`  omitidas=${r.omitidas.length} (${Object.entries(porMot).map(([m, n]) => `${m}:${n}`).join(" ")})`);
  }
  if (r.errores.some((e) => e.motivo === "orden-no-monotono")) {
    console.error("  → los movimientos no vienen en orden cronológico; el cruce de mes no se puede derivar.");
    console.error("     Casi siempre significa que el estado viene SECCIONADO. La solución no es aflojar la");
    console.error("     regla: pasa --corte DD (el día de corte de esa tarjeta) y la fecha se asigna por FILA,");
    console.error("     inmune al orden. El día de corte es el mismo dato de SPEC-finanzas§calendario-pagos.");
  }
  console.error("  (salida leak-safe: fila + categoría de motivo, nunca el valor)");
  process.exit(1);
}

// ─── SPEC-F2§H1 (C3) — LAS COMPRAS NUEVAS A MESES QUE EL PIE CUENTA Y LA TABLA C NO IMPRIME ──────
// Un SEGUNDO pase con la forma de §SD1 y del refuerzo por cuadre: se consulta SÓLO si la primera
// lectura NO cuadra (un mes que hoy entra ni se entera), y la adopción es TODO O NADA bajo el cuadre
// EXACTO y los DOS lados (`compras-nuevas-a-meses.mjs`). Toda negativa conserva `r`, `ver` y `sub`
// de la primera lectura, así que el rechazo que sale es el de siempre. Va DESPUÉS del carril manual
// a propósito: su vista y su juez siguen viendo la lectura tal cual, y es la salida de este pase
// cuando se niega. El anuncio es leak-safe (conteos, refs, kebabs) y sale en los dos desenlaces.
const adopcion = adoptarComprasNuevasAMeses({ paginas, perfil, periodo: args.periodo, extraccion: r, totales, verificacion: ver });
for (const l of lineasDeAdopcion(adopcion)) console.error(l);
const adoptadas = adopcion?.aplicado ? adopcion.refs : [];
if (adopcion?.aplicado) {
  r.filas = adopcion.filas;
  ver = adopcion.verificacion;
  sub = adopcion.composicion;
}

anunciarFilasReunidas(r.meta);
anunciarDetalleVacio(r.meta);
anunciarCierresSobreRaya(r.meta);
anunciarSignos(r.meta);
anunciarFechasIlegibles(r.omitidas);

// --- LA verificación: lo extraído contra lo que el documento DECLARA ---
// SPEC-F1§A2 — CON QUÉ CAMINO se identificó el bloque, igual que `lecturas:` y las capas del
// ráster: un bloque recompuesto en silencio es una lectura distinta que nadie eligió. Leak-safe:
// el camino y los NOMBRES de los campos unidos, nunca un importe.
if (totales?.bloque_via === "recompuesto") {
  console.error(`  bloque de totales: identificado con ${totales.bloque_recompuestos.length} importe(s) RECOMPUESTO(s) [${totales.bloque_recompuestos.join(", ")}] — el OCR partió el número en tokens y se unieron; la ECUACIÓN del propio bloque cierra EXACTA (es lo que lo autoriza). El saldo NO nacerá verificado.`);
}
// `let` desde la doble lectura (§DL): si el arbitraje resuelve el mes, las filas cambian y
// TODO lo que se derivó de ellas se vuelve a derivar. Reusar un cuadre viejo sobre filas nuevas
// sería reportar el veredicto de una lectura que ya no existe.
// SPEC-F2§B10 — el veredicto de ingesta: identidad interna verde + descuadre DIAGNOSTICADO
// (dirección+clase del reporte explicable) ⇒ `descuadre-explicable` (ingerible tipificado);
// si no, `ok` (cuadra) o `bloquea` (mudo / identidad rota). El residual es interno.
// La CONVENCIÓN viaja al veredicto: la ecuación de identidad de una tarjeta y la de una cuenta
// tienen los signos al revés (SPEC-F1§A2). Sale del perfil, que es donde el repo ya la declara,
// y NO lleva `|| "deuda"`: un default acá es el defecto que el recibo 0121 cerró.
let diagnostico = diagnosticoDelReporte(ver, sub);
let veredicto = veredictoIngesta({ totales, verif: ver, diagnostico, convencion: perfil.convencionSaldo, perfil: perfil.id });

// ─── §DL — LAS FILAS SOSPECHOSAS, LA DOBLE LECTURA Y EL CARRIL DE CORRECCIÓN ─────────────────
// Un mes que no cuadra puede no cuadrar por UNA fila del detalle mal leída, y ésa es la clase
// PELIGROSA de defecto: la fila está, con su fecha y su descripción, y sólo su monto es falso
// — no deja hueco, así que no se ve. Lo que sigue hace tres cosas, en este orden:
//   1. la cadena de saldo corrido ACUSA al renglón (`filas-sospechosas`, PURO);
//   2. un SEGUNDO lector opina sobre esas filas y sólo sobre esas (`doble-lectura`);
//   3. el capitán corrige lo que los dos lectores no acordaron (`correccion-fila`);
//   4. la CADENA propone donde nadie más pudo (`tercer-lector`). Va última a propósito: necesita
//      saber qué filas ya tienen propuesta para apartarse de ellas en vez de desempatar.
//   5. §DL-R — y la OTRA clase de defecto, la fila PERDIDA ENTERA, se RECONSTRUYE uniendo el
//      importe que la cadena implica con el resto de la fila que el extractor sí leyó
//      (`fila-reconstruida`). No compite con los cuatro de arriba: ellos cambian un monto de una
//      fila que está, esto agrega un renglón que faltaba.
// Los cinco desembocan en UN solo árbitro: el CUADRE contra los totales del propio documento,
// con tolerancia CERO. Nada de esto afloja `perfil.tolerancia_centavos` ni ensancha §B10: lo
// que puede entrar por acá es un subconjunto ESTRICTO de lo que ya entraba.
// Corre ANTES del `--dry-run`, así que todo esto se puede ver sin escribir un byte.
const correcciones = args.corregir || [];
let acusacion = null;
let arbitraje = null;
let sustituciones = [];
let reconstruidas = [];
const carrilDL = args["doble-lectura"] || args["tercer-lector"] || args.reconstruir || correcciones.length > 0;
if (carrilDL && !(ver.verificable && !ver.ok)) {
  // Pedir una segunda opinión sobre un mes que YA cuadra (o que no tiene contra qué cuadrar)
  // es cambiar números sin un descuadre que lo justifique. Se niega, y no es una formalidad:
  // es la puerta por la que entraría "corregí esta fila porque sí".
  console.error(`ingesta-pdf: RECHAZADO — [nada-que-arbitrar] el cuadre de '${args.institucion}' ${args.periodo} ${ver.verificable ? "ya cuadra" : `no es verificable [${ver.motivo}]`}: no hay descuadre que una corrección pueda explicar. Cero cambios.`);
  process.exit(1);
}
if (carrilDL) {
  acusacion = acusarPorCadena(r.filas, {
    convencion: perfil.convencionSaldo, omitidas: r.omitidas, totales,
    // §DL-R — las filas perdidas que conservaron su saldo entran a la cadena como NODOS. Se
    // pasan SIEMPRE, no sólo con `--reconstruir`: una perdida con saldo parte en dos un paso
    // que antes era un hueco ciego, y eso mejora la ACUSACIÓN de sus vecinos aunque nadie vaya
    // a reinstalar nada. Lo que la bandera decide es si se REINSTALA, no qué ve la cadena.
    perdidas: r.perdidas || [],
    // §DL, recibo 0216 — la PÁGINA, para que la cadena sepa si entre las dos filas de un paso roto
    // cabe OTRO renglón. Las mismas `paginas` de las que salieron `r.filas`: la banda de una fila y
    // la de la página tienen que ser del mismo mapa.
    geometria: geometriaDelDetalle(paginas, { perfil, filas: r.filas, perdidas: r.perdidas || [] }),
  });
  for (const l of lineasDeAcusacion(acusacion)) console.log(l);
  if (!acusacion.puede) {
    console.error(`ingesta-pdf: RECHAZADO — [sin-cadena-que-acuse] ${glosaDeAcusacion(acusacion.motivo) || acusacion.motivo}. Sin filas acusadas no hay nada que releer ni que corregir, y este carril NO edita filas sin evidencia. Cero cambios.`);
    process.exit(1);
  }
  // §DL, recibo 0216 — UN RENGLÓN AUSENTE NO SE ARREGLA EDITANDO UN MONTO. Si la página tiene
  // lugar para un movimiento que el lector no capturó, el salto del saldo puede ser la suma de dos,
  // y cualquier propuesta automática sobre ese mes sería fundirlos en una fila. El carril de la
  // MÁQUINA no propone ni adopta nada: se rechaza ANTES del segundo lector y del árbitro. La
  // salida es el papel. `--corregir` sin ninguna bandera automática no pasa por acá: es la palabra
  // del capitán, y esta guarda es del carril automático.
  const indicios = indiciosDeRenglonAusente(acusacion);
  const automatico = args["doble-lectura"] || args["tercer-lector"] || args.reconstruir;
  if (indicios.length && automatico) {
    const donde = indicios.map((x) => `entre ${x.entre[0]} y ${x.entre[1]} [${x.evidencia}]`).join(", ");
    console.error(`ingesta-pdf: RECHAZADO — [renglon-ausente-sospechado] la página tiene lugar para un movimiento que el lector NO capturó: ${donde}.`);
    for (const ev of new Set(indicios.map((x) => x.evidencia))) console.error(`  ${ev}: ${glosaDeGeometria(ev)}.`);
    console.error("  La cadena de saldo no distingue eso de un importe mal leído: su propuesta sumaría DOS movimientos en una fila.");
    console.error("  El carril automático NO propone ni adopta nada sobre este mes. Cero cambios.");
    console.error(`  Salida: contra el papel — sh ops/dev/corregir.sh manual <emisor> ${args.periodo}  (causa fila-ausente).`);
    process.exit(1);
  }
  const refsAcusadas = acusacion.acusadas.map((a) => a.ref);
  // Las refs que el EXTRACTOR reportó como perdidas. Es la evidencia de que ahí faltaba un
  // renglón, y el único conjunto sobre el que el árbitro admite una reinstalación — el análogo
  // exacto de `acusadas` para las propuestas. Sale de `omitidas` (lo que el extractor dijo), no
  // de lo que el reconstructor quiera reinstalar: el proponente no se da su propio permiso.
  const refsPerdidas = r.omitidas.filter((o) => o.motivo === "importe-no-parseable").map((o) => o.fila);
  const propuestas = [];
  const reinstalaciones = [];

  // 1 · LA MÁQUINA. Segundo lector sobre las filas acusadas, y sólo sobre ellas.
  if (args["doble-lectura"]) {
    const localizadores = r.filas.filter((f) => refsAcusadas.includes(f.ref) && Number.isFinite(f.y0))
      .map((f) => ({ ref: f.ref, pagina: f.pagina, y0: f.y0, y1: f.y1 }));
    const sl = segundaLecturaDeSospechosas(args.file, {
      perfil, localizadores, ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo,
    });
    if (!sl.ok) {
      // §DL-orden — sin filas acusadas que releer NO es un error del carril: la doble lectura
      // es UNA etapa, y sin trabajo se SALTEA para que el tercer lector y la reconstrucción
      // corran igual. Abortar acá mataba el `--reconstruir` de un mes con fila perdida y sin
      // montos sospechosos (medido: cuadra con `--reconstruir` solo).
      if (dobleLecturaSalteable(sl)) {
        console.log(`ingesta-pdf: doble lectura SALTADA — [${sl.motivo}] ${glosaDeSegundaLectura(sl.motivo) || ""} — el carril sigue (tercer lector, reconstrucción).`);
      } else {
        const g = glosaDeSegundaLectura(sl.motivo) || glosaDeDobleLectura(sl.motivo);
        console.error(`ingesta-pdf: RECHAZADO — [segunda-lectura-imposible] ${sl.motivo}${g ? ` — ${g}` : ""}. Cero cambios.`);
        process.exit(1);
      }
    } else {
      const comparacion = compararLecturas(r.filas, sl.lecturas, refsAcusadas);
      for (const l of lineasDeDobleLectura({ comparacion, lector1: sl.lector1, lector2: sl.lector2 })) console.log(l);
      for (const d of comparacion.discrepancias) propuestas.push({ ref: d.ref, centavos: d.c2, por: "doble-lectura" });
    }
  }

  // 2 · EL CAPITÁN. Sólo para lo que la máquina no resolvió; con motivo, fuente y evidencia.
  if (correcciones.length) {
    const plan = planDeCorreccion({
      correcciones, motivo: args.motivo, fuente: args.fuente,
      filas: r.filas, acusadas: acusacion.acusadas, omitidas: r.omitidas,
    });
    if (!plan.ok) {
      const g = glosaDeCorreccion(plan.motivo);
      console.error(`ingesta-pdf: RECHAZADO — [${plan.motivo}]${plan.ref ? ` en '${plan.ref}'` : ""}${plan.fuente ? ` ('${plan.fuente}')` : ""}${g ? ` — ${g}` : ""}. Cero cambios.`);
      process.exit(plan.motivo === "motivo-obligatorio" || plan.motivo === "fuente-obligatoria" ? 2 : 1);
    }
    propuestas.push(...plan.propuestas);
  }

  // 3 · LA CADENA DE SALDO, COMO TERCER LECTOR. Va DESPUÉS de los otros dos porque su regla de
  // convivencia depende de ellos: donde alguien ya propuso, no desempata — informa si lo respalda
  // y se aparta. Es la única señal del documento independiente del OCR de la fila, y es
  // exactamente la que falta cuando los dos lectores del ráster coinciden en el error.
  if (args["tercer-lector"]) {
    const tl = propuestasDeLaCadena(acusacion, { yaPropuestas: propuestas });
    for (const l of lineasDeTercerLector(tl)) console.log(l);
    propuestas.push(...tl.propuestas);
  }

  // 4 · LA FILA PERDIDA ENTERA (§DL-R). Otro acto: no cambia un monto, agrega el renglón que
  // faltaba. Va después de los proponentes de monto porque ya no hay con quién convivir —una
  // fila que no está no puede tener dos lecturas enfrentadas— y antes del árbitro, que juzga
  // todo junto. La cadena ya trajo el importe; acá se le une la otra mitad.
  if (args.reconstruir) {
    const pr = planDeReconstruccion(acusacion, { perdidas: r.perdidas || [] });
    for (const l of lineasDeReconstruccion(pr)) console.log(l);
    reinstalaciones.push(...(pr.reinstalaciones || []));
  }

  // 5 · EL ÁRBITRO, UNA sola vez sobre el conjunto entero. Todo o nada.
  arbitraje = arbitrarPorElCuadre({
    filas: r.filas, propuestas, reinstalaciones,
    acusadas: refsAcusadas, huecos: refsPerdidas, totales,
  });
  for (const l of lineasDeArbitraje(arbitraje)) console.log(l);
  if (arbitraje.resuelto) {
    sustituciones = arbitraje.aplicadas.map((a) => ({
      ...a, acusacion: acusacion.acusadas.find((x) => x.ref === a.ref)?.motivo || null,
    }));
    reconstruidas = arbitraje.reinstaladas || [];
    r.filas = arbitraje.filas;
    ver = verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0);
    sub = subChequeoComposicion(r.filas, totales);
    diagnostico = diagnosticoDelReporte(ver, sub);
    veredicto = veredictoIngesta({ totales, verif: ver, diagnostico, convencion: perfil.convencionSaldo, perfil: perfil.id });
  } else if (reinstalaciones.length && !correcciones.length) {
    // La reconstrucción se pidió, las dos mitades existían, y AUN ASÍ el mes no cierra. Se dice
    // con SU motivo: la fila reinstalada no es el problema —su importe lo afirma el propio
    // documento— y hay daño ADEMÁS de ella, en algo que la cadena no ve. Mandarlo al mensaje
    // genérico del descuadre lo haría empezar de cero sobre un mes que ya está medio explicado.
    if (COMPOSICION_NO_CIERRA.has(arbitraje.motivo)) {
      console.error(`ingesta-pdf: RECHAZADO — [${arbitraje.motivo}] ${glosaDeDobleLectura(arbitraje.motivo)}.`);
      console.error(`  el NETO cuadraba: Σcargos-detalle=${arbitraje.composicion?.cargos ?? "?"} · Σpagos-detalle=${arbitraje.composicion?.pagos ?? "?"} contra los totales que el estado imprime por separado.`);
    } else {
      console.error(`ingesta-pdf: RECHAZADO — [reconstruccion-no-cuadra] con la(s) fila(s) perdida(s) reinstalada(s) el mes TAMPOCO cuadra contra los totales del propio estado${arbitraje.motivo ? ` [${arbitraje.motivo}]` : ""}.`);
    }
    console.error("  NADA se reinstaló, NADA se ingirió: hay daño ADEMÁS del hueco, y una fila reinstalada sobre un mes que sigue sin cerrar es otra mentira plausible.");
    process.exit(1);
  } else if (correcciones.length) {
    // El capitán pidió algo concreto y no cerró. Se le dice con SU motivo, no con el genérico
    // del descuadre: "tu corrección no cuadra" manda a mirar el papel otra vez; "el mes no
    // cuadra" manda a empezar de cero.
    //
    // Y el fracaso POR COMPOSICIÓN no es el mismo fracaso, así que no lleva el mismo nombre: ahí
    // sus correcciones SÍ hicieron cuadrar el neto, y decirle "tampoco cuadra" lo manda a
    // reteclear tres importes que probablemente estén bien. Lo que falta es OTRO daño, en otra
    // fila — la que la cadena no puede ver.
    if (COMPOSICION_NO_CIERRA.has(arbitraje.motivo)) {
      console.error(`ingesta-pdf: RECHAZADO — [${arbitraje.motivo}] ${glosaDeDobleLectura(arbitraje.motivo)}.`);
      console.error(`  el NETO cuadraba: Σcargos-detalle=${arbitraje.composicion?.cargos ?? "?"} · Σpagos-detalle=${arbitraje.composicion?.pagos ?? "?"} contra los totales que el estado imprime por separado.`);
      console.error("  Tus correcciones NO son el problema: hay daño ADEMÁS de ellas, y no está en las filas que la cadena acusó. NADA se sustituyó, NADA se ingirió.");
      process.exit(1);
    }
    console.error("ingesta-pdf: RECHAZADO — [correccion-no-cuadra] con esa(s) corrección(es) el mes TAMPOCO cuadra contra los totales del propio estado. NADA se sustituyó, NADA se ingirió.");
    process.exit(1);
  }
}

// SPEC-F2§B3d/§B5 — canario CR: marcadores "CR" del documento vs filas clasificadas crédito.
// §B5 lo REFINA: separa el marcador huérfano (benigno) del crédito con importe NO capturado (⚠).
const nCreditos = r.filas.filter((f) => f.monto_centavos > 0).length;
const cana = r.meta && r.meta.composicion
  ? canarioMarcadoresCR(clasificarMarcadoresCR(paginas, (tk) => perfil.esMovimiento(tk),
      perfil.capturaCreditoSinDia ? esCreditoSinDia : null), nCreditos)
  : null;

// ─── GATE PLAN-0087 — el gate mira el RESULTADO, no el PERFIL (SPEC-F1§A2) ──────────────────────
// Predicado COMPARTIDO con persistirAsercionDeIngesta vía asercionSeriaPosible(totales) — UNA sola
// fuente (§2): si el gate lo computara aparte, gate y persister podrían divergir y el estado
// entraría sin aserción en silencio (§B5). "¿este documento produce una aserción?" =
// verificable && saldo_cierre != null. JAMÁS "¿cuadra?": 4 de los 8 amex bendecidos NO cuadran por
// diseño (descuadre-explicable) y DEBEN pasar; un gate sobre el cuadre bloquearía historia legítima.
// Cae ANTES del exit de --dry-run (el dry-run avisa igual) y ~90 líneas antes de la primera
// escritura (insertEstado) ⇒ cero rollback, nada que revertir.
// ABSOLUTO: no tiene salida de emergencia. El gate de arriba (155, [perfil-sin-asercion]) ya cubre
// "no existe perfil para este emisor" CON su salida auditada; éste cubre "pasaste el perfil/archivo
// equivocado", donde forzar consagraría una MALA LECTURA. El mensaje no ofrece una salida que no
// existe: nombra el arreglo real (revisar el --file o el --perfil).
const posibilidadAsercion = asercionSeriaPosible(totales);
if (!posibilidadAsercion.posible) {
  // El consejo NO es decorativo: `totales-incompletos` manda a revisar el --file y el --perfil, y
  // eso es un desvío cuando el documento SÍ imprimió su pie con otra redacción (recibo 0131). Un
  // motivo que acusa al archivo equivocado cuesta días de buscar donde no está roto.
  // SPEC-F1§A2 — y lo mismo del lado del bloque del débito: con `importe-del-bloque-ilegible` el
  // --file y el --perfil son los CORRECTOS y el bloque está impreso; lo que no se pudo LEER es el
  // importe de un renglón. Mandar a revisar el archivo ahí es el desvío del recibo 0121.
  const consejo = posibilidadAsercion.motivo === "pie-con-redaccion-no-reconocida"
    ? `El documento SÍ imprime su pie (${(totales.redacciones || []).join(" · ")}) y el --file y el --perfil son los CORRECTOS: lo que falta es que el ancla de este perfil reconozca esa redacción, y eso NO se arregla de tu lado.`
    : posibilidadAsercion.motivo === "importe-del-pie-ilegible"
    ? `El documento SÍ imprime el renglón del pie y el --file y el --perfil son los CORRECTOS: el importe de ${(totales.ilegibles || []).join(" · ")} está impreso y NO se pudo leer (un dígito leído como letra no se adivina). No hay nada que arreglar de tu lado en esta corrida.`
    : posibilidadAsercion.motivo === "importe-del-bloque-ilegible"
    ? `El documento SÍ imprime su bloque y el --file y el --perfil son los CORRECTOS: el importe de ${(totales.ilegibles || []).join(" · ")} está impreso y NO se pudo leer (un dígito leído como letra no se adivina). No hay nada que arreglar de tu lado en esta corrida.`
    : posibilidadAsercion.motivo === "bloque-recompuesto-sin-ecuacion"
    ? "El bloque se llegó a armar uniendo un importe que el OCR partió, y la ECUACIÓN del propio documento (inicial + depósitos − retiros = final) NO cierra con esos cuatro: la unión NO se acepta con residuo. El --file y el --perfil son los CORRECTOS."
    : "Revisa que el --file sea de ese emisor y que el --perfil corresponda al documento.";
  console.error(`ingesta-pdf: RECHAZADO — [sin-asercion-posible] '${args.institucion}' ${args.periodo} con perfil '${perfilId}': el documento no produjo totales usables para una aserción de saldo [${posibilidadAsercion.motivo}]. ${consejo} Cero cambios.`);
  process.exit(1);
}

// SPEC-F2§B3b — reporte de composición de movimientos (leak-safe: clases, firmas, conteos).
function reportarComposicion() {
  if (!r.meta.composicion) return;
  console.log("  composición de movimientos (SPEC-F2§B3b/§B3d — clase → acción):");
  for (const [clase, info] of Object.entries(r.meta.composicion.porClase)) {
    const acc = info.accion === "excluir" ? "EXCLUIDA (con nombre)" : `incluir firma=${info.firma > 0 ? "+1 (crédito)" : "−1 (cargo)"}`;
    console.log(`    ${clase.padEnd(20)} n=${String(info.n).padStart(3)}  ${acc}`);
  }
  if (r.meta.creditos_sin_dia) console.log(`    ${"credito-sin-dia".padEnd(20)} n=${String(r.meta.creditos_sin_dia).padStart(3)}  §B8: capturado FUERA de esMovimiento (fila CR sin día inicial), firma +1 (crédito)`);
  console.log(`  sub-chequeo: Σcargos-detalle vs nuevos_cargos=${sub.cargosDetalle_vs_nuevosCargos} · Σpagos-detalle vs pagos-resumen=${sub.pagosDetalle_vs_pagosResumen}`);
  if (cana) {
    console.log(`  canario CR (§B5): huérfanos=${cana.huerfano} (marcador visual, benigno) · en-movimiento=${cana.en_movimiento} · filas crédito=${cana.nCreditos}`);
    if (cana.alarma) console.log(`    ⚠ crédito NO capturado=${cana.credito_no_capturado}: hay una fila con IMPORTE marcada CR que esMovimiento NO capturó (crédito real perdido — falta en el cuadre).`);
    else console.log(`    ✓ sin crédito con importe no capturado (los marcadores CR son huérfanos/en-movimiento, no un crédito perdido).`);
  }
}
// The typed §B10 verdict decides this line, not `tolerancia_centavos`, as on the real ingest's: the CFO loads unasked only what it calls CUADRA.
function reportarVeredicto() {
  console.log(`  conteo_consistente=${r.meta.conteo_consistente ? "sí" : "NO"} (incluidas+excluidas+omitidas === candidatas=${r.meta.candidatas}) — fontanería, NO semántica`);
// §DL-R — el invariante de arriba describe LA EXTRACCIÓN, y una fila reinstalada entra
// después. Sin esta línea el conteo se lee como si nada hubiera pasado: hay más
// movimientos que `incluidas` y el renglón que los explica no aparece por ningún lado.
if (reconstruidas.length) console.log(`  …y ${reconstruidas.length} de las omitidas volvió/volvieron RECONSTRUIDA(s) después de esa cuenta: el total de movimientos es ${r.filas.length}`);
// SPEC-F2§H1 (C3) — y lo mismo con las filas ADOPTADAS de la tabla A: entran después de la cuenta.
if (adoptadas.length) console.log(`  …y ${adoptadas.length} renglón(es) de la TABLA A entraron ADOPTADO(S) después de esa cuenta [${adoptadas.join(", ")}]: el total de movimientos es ${r.filas.length}`);
  if (!ver.verificable) { console.log(`  verificarContraTotales: NO-VERIFICABLE [${ver.motivo}]`); return; }
  if (ver.ok && veredicto.veredicto !== "descuadre-explicable") { console.log(`  verificarContraTotales: OK — CUADRA (${ver.n} movimientos)`); return; }
  console.log(`  verificarContraTotales: DESCUADRE (dirección=${ver.direccion})${args.montos ? ` delta=${pesos(ver.delta_centavos)}` : ""} — se reporta EXPLICABLE, no se fuerza:`);
  console.log(`    Σcargos-detalle=${sub.cargosDetalle_vs_nuevosCargos} vs nuevos_cargos · Σpagos-detalle=${sub.pagosDetalle_vs_pagosResumen} vs pagos-resumen`);
  if (sub.cargosDetalle_vs_nuevosCargos === "sobra") console.log("    (Σcargos SOBRA = compras MSI diferidas en el detalle, sin ancla, fuera de nuevos_cargos — hueco conocido §B3b)");
  // SPEC-F2§B10 — el veredicto de ingesta del descuadre.
  if (veredicto.veredicto === "descuadre-explicable") console.log(`    ⇒ §B10: descuadre-EXPLICABLE (clase=${veredicto.clase}) — INGERIBLE tipificado (visible en 'saldos', jamás verde liso).`);
  else console.log(`    ⇒ §B10: BLOQUEA [${veredicto.motivo}]${glosaDeMotivo(veredicto.motivo) ? ` — ${glosaDeMotivo(veredicto.motivo)}` : ""}. No tipificable; el rechazo de la ingesta real es por el DESCUADRE de la línea de arriba.`);
}

// SPEC-F2§D1 — EL CAJÓN APARTE, anunciado. Un renglón que el pie no totaliza queda FUERA del
// cuadre, y un renglón que sale de la suma sin que nadie lo diga es la mentira tranquilizadora de
// siempre: el mes cuadra y nadie sabe a costa de qué. LEAK-SAFE: conteos y refs (`pNN:MM`), que
// es maquetación; ni el texto de la fila ni su magnitud, que viajan al ledger y sólo ahí.
function reportarCajon(guardadas = null) {
  if (!r.fueraDelDetalle?.length) return;
  const refs = r.fueraDelDetalle.map((c) => c.ref).join(", ");
  console.log(`  fuera del detalle cuadrable: ${r.fueraDelDetalle.length} renglón(es) [${refs}] — el documento los imprime DESPUÉS de su pie y el pie NO los totaliza.`);
  console.log(`    NO entran al cuadre (por eso este mes puede cuadrar) y NO se pierden: se conservan${guardadas == null ? "" : ` (${guardadas} guardada(s) en el cajón)`}.`);
  // La clasificación se ANUNCIA por su nombre, y las dos clases se dicen distinto: una es lo que
  // el documento declaró, la otra es que no declaró nada. Imprimir "sin clasificar" para todo
  // (que es lo que se hacía) esconde la mitad que sí se sabe; imprimir sólo la clase esconde la
  // que no. LEAK-SAFE: nombres de clase y conteos, jamás el texto ni la magnitud de una fila.
  const porClase = new Map();
  for (const c of r.fueraDelDetalle) porClase.set(c.clasificacion, (porClase.get(c.clasificacion) || 0) + 1);
  for (const [clase, n] of porClase) {
    if (clase === CLASIFICACION_NO_ESTABLECIDA) {
      console.log(`    ${n} SIN CLASIFICAR [${clase}]: se leen con el mapa de columnas de otra tabla, así que`);
      console.log("      ni 'cargo' ni 'abono' están establecidos. Quedan a la espera de quien sepa leerlos.");
    } else {
      console.log(`    ${n} clasificado(s) [${clase}], con la evidencia del propio documento: su sección lo declara.`);
      console.log("      NO es un movimiento del periodo, así que no suma acá ni debe sumarse después.");
    }
  }
}

// CUENTAS: el neto no basta. Dos tablas ajenas pueden sumar de más en depósitos y retiros por
// la misma cantidad y dejar `ver.ok` verde. Para `activo`, cada lado del bloque tiene que cerrar;
// `deuda` queda fuera porque en tarjetas el pie y el resumen pueden diferir por diseño.
// Vive ANTES del retorno de --dry-run: ésa es una salida real del CLI y no puede reportar CUADRA
// sobre una composición que ya sabemos rota. El motivo y la glosa son los del árbitro existente.
if (perfil.convencionSaldo === "activo") {
  const lados = ladosDelSubChequeo(sub);
  if (ver.verificable && ver.ok && !lados.ok) {
    console.error(`ingesta-pdf: RECHAZADO — [${lados.motivo}] ${glosaDeDobleLectura(lados.motivo)}.`);
    console.error(`  el NETO cuadra: Σcargos-detalle=${lados.cargos ?? "?"} · Σpagos-detalle=${lados.pagos ?? "?"} contra los totales que el estado imprime por separado.`);
    reportarComposicion();
    console.error("  fail-closed: una cuenta exige que cierren los DOS lados. NADA se ingirió.");
    process.exit(1);
  }
}

// ─── --rellenar-alcance (migración 0030) — re-derivar el término de UNA aserción ya persistida ───
// Llegar acá ya dice mucho: la lectura de producción formó el detalle, produjo totales con saldo de
// cierre y pasó los mismos gates que una ingesta. Lo que falta es comprobar que esta lectura ES la
// que produjo la aserción guardada —huella, anterior, cierre, a meses y cuadre EXACTO contra el
// pie— y sólo entonces llenar el NULL. Cada negativa NOMBRA el campo que no se reprodujo; ninguna
// escribe. LEAK-SAFE: un token entre corchetes por veredicto y estados de E1/E2, jamás un monto.
if (args["rellenar-alcance"]) {
  const etq = `${args.institucion} ${args.periodo}`;
  const decir = (codigo, glosa, exit) => {
    console.log(`ingesta-pdf: ALCANCE — [${codigo}] ${etq}${glosa ? ` — ${glosa}` : ""}`);
    process.exit(exit);
  };
  if (!(ver.verificable && ver.delta_centavos === 0)) {
    decir("cuadre-no-se-reproduce", `la lectura de hoy no cuadra EXACTO contra el pie${ver.verificable ? ` (${ver.direccion})` : ` [${ver.motivo}]`}: no es la lectura con la que este mes entró. NADA se escribió.`, 1);
  }
  const alc = alcanceDePieYResumen(totales, perfil.convencionSaldo);
  if (!alc.ok) {
    decir(alc.motivo, alc.motivo === "sin-bloque-de-resumen"
      ? `el perfil '${perfilId}' no declara un bloque de resumen: no hay término que derivar y E1/E2 quedan como siempre.`
      : "el documento no permite derivar el término (ver `alcanceDePieYResumen`). NADA se escribió.", 1);
  }
  const dbAlcance = args.db || rutaHogar("data/base_datos/ledger.sqlite");
  // `openLedger` CREA el archivo si no existe: en un dry-run eso sería escribir.
  if (!existsSync(dbAlcance)) decir("sin-ledger", "no hay ledger en esa ruta: no hay aserción que rellenar.", 1);
  const db = args.escribir ? openLedger(dbAlcance) : abrirLedgerLectura(dbAlcance);
  if (args.escribir) { exigirEscrituraSegura(db, "ingesta-pdf --rellenar-alcance"); migrate(db, MIGRATIONS); }
  const sha = createHash("sha256").update(readFileSync(args.file)).digest("hex");
  const aserciones = leerAserciones(db);
  const a = aserciones.find((x) => x.institucion === args.institucion && x.periodo === args.periodo) || null;
  // La huella y los tres saldos guardados contra lo que el documento declara HOY: UNA función pura
  // (`reproduccionDeAsercion`), no una comparación campo por campo escrita acá.
  const repro = reproduccionDeAsercion(a, { totales, sha });
  if (!repro.ok) decir(repro.motivo, `${repro.glosa}. NADA se escribió.`, 1);
  if (mesCongelado(db, args.institucion, args.periodo)) decir("mes-congelado", "el mes tiene candado; abrirlo es `verificar.mjs descongelar --motivo …`. NADA se escribió.", 1);
  if (Number.isFinite(a.alcance_pie_resumen_centavos)) {
    if (a.alcance_pie_resumen_centavos === alc.alcance_centavos) decir("ya-relleno", "la aserción ya lleva el término que el documento declara. Cero cambios.", 0);
    decir("alcance-distinto", "la aserción ya lleva un término DISTINTO del que el documento declara hoy, y un relleno jamás pisa un valor. NADA se escribió.", 1);
  }
  // El antes y el después de ESTE mes: E2 lleva el término del MISMO mes y E3 no lleva ninguno,
  // así que ningún otro mes cambia.
  const movs = movimientosPorEstado(db);
  const esEste = (f) => f.institucion === args.institucion && f.periodo === args.periodo;
  const antes = evaluarAserciones(aserciones, movs).find(esEste);
  const despues = evaluarAserciones(aserciones.map((x) => (x === a ? { ...x, alcance_pie_resumen_centavos: alc.alcance_centavos } : x)), movs).find(esEste);
  const est = (e) => e.estado + (e.direccion ? ` (${e.direccion})` : "");
  console.log(`  E1: ${est(antes.E1)} → ${est(despues.E1)} · E2: ${est(antes.E2)} → ${est(despues.E2)} · E3: ${est(despues.E3)} (no lleva término)`);
  if (!args.escribir) decir("rellenaria", "el documento se reproduce exacto; con --escribir se llena el término (sólo ese campo). Dry-run: nada se escribió.", 0);
  const n = rellenarAlcanceDeAsercion(db, { institucion: args.institucion, periodo: args.periodo, origen_sha256: sha, alcance_pie_resumen_centavos: alc.alcance_centavos });
  if (n !== 1) decir("relleno-no-escribio", "el UPDATE no encontró la aserción con esa huella y el término en NULL. Cero cambios.", 1);
  decir("rellenado", "término de alcance escrito (sólo ese campo; filas, saldos y veredicto intactos).", 0);
}

// ─── R3-2 — E3 AL INGERIR: el anterior impreso tiene que encadenar con el cierre previo ────────
// Sólo para el perfil cuyo saldo del resumen no lo juzga nadie al ingerir (`santander-crédito`,
// `operandos_de_dos_bloques` sin bloque de flujo): el juez es la aserción del mes previo, por la
// MISMA `ecuacionE3` de `verificar saldos` (`encadenamientoAlIngerir`, PURA). Corre sólo sobre un
// mes que ENTRARÍA —uno que descuadra ya se rechaza abajo por su descuadre, que es lo accionable—
// y ANTES del dry-run, así que el dry-run lo dice igual. Lee el ledger SÓLO si existe (`openLedger`
// crearía el archivo, y un dry-run no escribe). El carril --manual sale antes y NO pasa por acá:
// ahí manda la palabra del capitán contra el papel, y es la puerta que este rechazo nombra.
// LEAK-SAFE: periodos y dirección; el residuo sólo con --montos.
{
  const entraria = !(ver.verificable && !ver.ok && veredicto.veredicto !== "descuadre-explicable");
  const dbE3 = args.db || rutaHogar("data/base_datos/ledger.sqlite");
  if (entraria && existsSync(dbE3)) {
    const db = abrirLedgerLectura(dbE3);
    const enc = encadenamientoAlIngerir({
      aserciones: leerAserciones(db), institucion: args.institucion, periodo: args.periodo, totales,
      convencion: perfil.convencionSaldo, estadoVigente: (sha) => !!estadoPorSha(db, sha),
    });
    db.close();
    if (enc.aplica && enc.E3.estado === "rota") {
      console.error(`ingesta-pdf: RECHAZADO — [anterior-no-encadena] ${args.institucion} ${args.periodo}: el saldo anterior que este documento imprime no encadena con el cierre que guarda la aserción de ${enc.periodo_previo} (E3 ${enc.E3.direccion}${args.montos ? ` · ${pesos(enc.E3.delta_centavos)}` : ""}).`);
      console.error(`  en el perfil '${perfilId}' ningún juez de ingesta mira el saldo del resumen (el cuadre es contra el PIE): sin este guard entraría y la rotura saldría después en 'verificar saldos'.`);
      console.error(`  contra el papel: si el mal leído es el anterior de ${args.periodo} → sh ops/dev/corregir.sh manual <emisor> ${args.periodo}  (causa sin-asercion · saldo_anterior).`);
      console.error(`                   si es el cierre de ${enc.periodo_previo} → retirar ${enc.periodo_previo} y corregir su cierre igual (causa sin-asercion).`);
      console.error("  NADA se escribió.");
      process.exit(1);
    }
    if (enc.aplica) console.log(`  encadenamiento con ${enc.periodo_previo} (E3 al ingerir): ${enc.E3.estado}${enc.E3.motivo ? ` [${enc.E3.motivo}]` : ""}`);
  }
}

if (args.dryRun) {
  console.log(`ingesta-pdf: DRY-RUN — extraería ${r.filas.length} movimiento(s) · perfil=${perfilId} · regla_fecha=${r.meta.regla_de_fecha}` +
    (r.meta.en_mes_anterior != null ? ` · en_mes_anterior=${r.meta.en_mes_anterior}` : "") +
    (r.meta.excluidas ? ` · excluidas=${r.meta.excluidas}` : "") +
    (adoptadas.length ? ` · adoptadas-de-tabla-a=${adoptadas.length}` : ""));
  reportarComposicion();
  reportarVeredicto();
  reportarCajon();
  console.log("  (conteos y direcciones solamente; nada se escribió)");
  process.exit(0);
}

// Ingesta REAL: el descuadre es fail-closed — SALVO que sea `descuadre-explicable` bajo las guardas
// de §B10 (identidad interna verde + diagnóstico presente), que entra VISIBLE y tipificado.
if (ver.verificable && !ver.ok && veredicto.veredicto !== "descuadre-explicable") {
  // El motivo va SOLO en su línea y con el único token entre corchetes; la nota de §B10 baja
  // aparte, diciendo que no es la causa (recibo 0121). La redacción vive en la lib, PURA.
  for (const linea of lineasDeRechazoPorDescuadre({
    programa: "ingesta-pdf", n: ver.n, direccion: ver.direccion,
    delta: args.montos ? pesos(ver.delta_centavos) : null, motivoB10: veredicto.motivo,
  })) console.error(linea);
  reportarComposicion();
  console.error("  fail-closed: un parser que se come o duplica filas no puede reportar verde. NADA se ingirió. (Un descuadre-explicable §B10 SÍ entraría, tipificado.)");
  process.exit(1);
}

const buffer = readFileSync(args.file);
const origenSha = createHash("sha256").update(buffer).digest("hex");
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const db = openLedger(dbPath);
exigirEscrituraSegura(db, "ingesta-pdf"), migrate(db, MIGRATIONS);

if (estadoPorSha(db, origenSha)) {
  console.error("ingesta-pdf: RECHAZADO — [estado-ya-ingerido] (dedup por hash del archivo)");
  process.exit(1);
}

// SPEC-F2§B2 (+ §B2-DESFASE) — dedup en CASCADA, nivel 2 (difuso). El nivel 1 (sha exacto) ya
// rechazó arriba. Acá se caza la re-descarga: MISMO (institucion, periodo), OTRO sha, mismas
// filas. Se compara SÓLO contra el mismo periodo (un mes nuevo no se frena). El traslape es una
// BANDA: ratioMin ≥0.9 ⇒ duplicado · la banda CRUZA 0.9 ⇒ traslape-indeterminado · ratioMax <0.9
// ⇒ advertencia y procede (cortes distintos del mismo mes). LOS DOS PRIMEROS RECHAZAN,
// fail-closed y sin --force: ante la duda, negarse es mejor que adivinar.
const dd = evaluarDedupDifuso(r.filas, estadosMismoPeriodo(db, args.institucion, args.periodo, origenSha), UMBRAL_DUP, TOLERANCIA_DIAS_DUP);
if (dd.decision === "duplicado-difuso" || dd.decision === "traslape-indeterminado") {
  for (const l of reporteRechazoDedup({ institucion: args.institucion, periodo: args.periodo, decision: dd.decision, peor: dd.peor, shaNuevo: origenSha, umbral: UMBRAL_DUP, tolDias: TOLERANCIA_DIAS_DUP })) console.error(l);
  process.exit(1);
}
if (dd.decision === "variante-detectada") {
  console.error(`ingesta-pdf: ⚠ variante-detectada — institucion=${args.institucion} periodo=${args.periodo} exactas=${dd.peor.exactos} cercanas=${dd.peor.casi} de ${dd.peor.m} (traslape <${UMBRAL_DUP} aun contando toda indeterminación) contra un estado ya ingerido: son cortes distintos del mismo mes. Procede.`);
}

// SPEC-F1§C3: el candado vive en insertEstado (puerta única); acá se traduce su throw. Con
// --descongelar --motivo se abre el mes CON HUELLA y procede; NO se re-congela al terminar.
if (mesCongelado(db, args.institucion, args.periodo)) {
  if (args.descongelar) {
    if (!args.motivo) { console.error("ingesta-pdf: RECHAZADO — [motivo-obligatorio] --descongelar exige --motivo \"…\"."); process.exit(2); }
    descongelarMes(db, { institucion: args.institucion, periodo: args.periodo, motivo: args.motivo, descongelado_en: hoyLocal() });
    console.error(`ingesta-pdf: mes ${args.institucion} ${args.periodo} DESCONGELADO (${args.motivo}) — procede; NO se re-congela solo.`);
  } else {
    console.error(`ingesta-pdf: RECHAZADO — [mes-congelado] ${args.institucion} ${args.periodo} está congelado. Para abrirlo: --descongelar --motivo "…". Cero cambios.`);
    process.exit(1);
  }
}

const estadoId = insertEstado(db, {
  institucion: args.institucion,
  periodo: args.periodo,
  archivo: basename(args.file),
  origen_sha256: origenSha,
  formato: "pdf",
  ingerido_en: new Date().toISOString(),
});
const nuevas = insertTransacciones(db, estadoId, r.filas, origenSha);
// §D1 — el cajón aparte, en el MISMO acto que las transacciones y colgando del MISMO estado:
// separarlos dejaría un estado ingerido cuyo renglón fuera-del-detalle se guarda "después", y
// ese después es donde se pierde. Re-ingerir no duplica (UNIQUE estado_id+ref).
const cajon = insertMovimientosFueraDeDetalle(db, estadoId, r.fueraDelDetalle, new Date().toISOString());
anunciarTerminaciones(insertarTerminacionesDelEstado(db, estadoId, args.file));
anunciarDetalleDeTransferencias(guardarDetalleDeTransferencias(db, estadoId, r.filas, origenSha));
const total = contarTransacciones(db, estadoId);
const dupHash = r.filas.length - nuevas;

const porMotivo = r.omitidas.reduce((a, o) => { a[o.motivo] = (a[o.motivo] || 0) + 1; return a; }, {});
const omitStr = Object.entries(porMotivo).map(([m, n]) => `${m}=${n}`).join(", ");

console.log(
  `ingesta-pdf: INGERIDO — institucion=${args.institucion} periodo=${args.periodo} perfil=${perfilId}` +
    ` filas_nuevas=${nuevas} filas_estado=${total} paginas=${r.meta.paginas} regla_fecha=${r.meta.regla_de_fecha}` +
    (r.meta.en_mes_anterior != null ? ` en_mes_anterior=${r.meta.en_mes_anterior}` : "") +
    (dupHash ? ` omitidas_por_hash_dup=${dupHash}` : "") +
    (r.omitidas.length ? ` omitidas=${r.omitidas.length} (${omitStr})` : "") +
    (adoptadas.length ? ` adoptadas_tabla_a=${adoptadas.length}` : ""),
);
console.log(`  conteo_consistente=${r.meta.conteo_consistente ? "sí" : "NO"} (incluidas+excluidas+omitidas === candidatas=${r.meta.candidatas}) — fontanería, NO semántica`);
// §DL-R — el invariante de arriba describe LA EXTRACCIÓN, y una fila reinstalada entra
// después. Sin esta línea el conteo se lee como si nada hubiera pasado: hay más
// movimientos que `incluidas` y el renglón que los explica no aparece por ningún lado.
if (reconstruidas.length) console.log(`  …y ${reconstruidas.length} de las omitidas volvió/volvieron RECONSTRUIDA(s) después de esa cuenta: el total de movimientos es ${r.filas.length}`);
if (adoptadas.length) console.log(`  …y ${adoptadas.length} renglón(es) de la TABLA A entraron ADOPTADO(S) después de esa cuenta [${adoptadas.join(", ")}], marcados adoptada_de=tabla-a-meses: el total de movimientos es ${r.filas.length}`);
reportarCajon(cajon);
reportarComposicion();
if (ver.verificable && veredicto.veredicto === "descuadre-explicable") {
  // SPEC-F2§B10 — the typed verdict decides this line, not the tolerance: a difference inside `tolerancia_centavos` is persisted typed below too, and `acuseDeIngesta` reads this line to tell the app.
  console.log(`  verificación contra totales: DESCUADRE-EXPLICABLE §B10 (dirección=${ver.direccion}, clase=${veredicto.clase}) — se ingiere TIPIFICADO, jamás verde liso.`);
} else if (ver.verificable) {
  console.log(`  verificación contra totales declarados: CUADRA (${ver.n} movimientos)`);
} else {
  console.log(`  verificación contra totales declarados: NO-VERIFICABLE [${ver.motivo}]`);
  console.log(`  ⚠ el perfil '${perfilId}' no declara las etiquetas del bloque de totales, así que NO se`);
  console.log("     afirma que el estado cuadre. Se ingirió, pero sin la red de seguridad.");
}

// --- SPEC-F1§A2 + §B10: el cuadre (o el descuadre TIPIFICADO) PERSISTE como aserción fechada ---
const pa = persistirAsercionDeIngesta(db, {
  institucion: args.institucion, periodo: args.periodo, totales,
  convencion: perfil.convencionSaldo || "deuda", origenSha, creadaEn: new Date().toISOString(),
  veredicto,
});
if (pa.persistida && pa.tipificada) {
  console.log(`  aserción TIPIFICADA §B10 persistida: descuadre-explicable (${veredicto.direccion}, clase=${veredicto.clase}) — visible en 'saldos'; una cura futura la transiciona a OK.`);
} else if (pa.persistida) {
  console.log(`  aserción de saldo persistida (fuente=documento, convencion=${perfil.convencionSaldo || "deuda"}) — este mes queda vigilado por 'verificar.mjs saldos'`);
} else {
  console.log(`  sin aserción de saldo [${pa.motivo}] — el pasado de este mes NO quedará vigilado hasta re-ingerirlo con un perfil con totales`);
}
// SPEC-F2§D1/§H1 (migración 0030) — en un perfil con bloque de resumen, si la aserción lleva el
// término de alcance pie↔resumen. Se dice en los dos casos: sin él, E1/E2 de este mes comparan los
// saldos del resumen contra las filas del pie y pueden salir rotas con el documento sano.
if (pa.persistida && "resumen" in (totales || {})) {
  if (pa.alcance?.declarado) console.log("  término de alcance pie↔resumen: DECLARADO — E1/E2 miden las filas del libro contra el PIE (el resumen ya cerró su identidad)");
  else console.log(`  término de alcance pie↔resumen: NO declarado [${pa.alcance?.motivo}] — E1/E2 de este mes comparan dos bloques y pueden salir rotas`);
}
// SEAM P1 — huella append-only de la EXCEPCIÓN --sin-asercion a la política "rechazo". Mismo rail
// de archivo que bendiciones.log (sin tocar el esquema); leak-safe: fecha/institución/periodo/sha/
// perfil/motivo, ni un monto. Vive junto al ledger, así una db de /tmp deja su huella en /tmp.
if (!perfilAsertivo && args["sin-asercion"]) {
  const huella = join(dirname(dbPath), "sin-asercion.log");
  appendFileSync(huella, entradaSinAsercion({
    fecha: new Date().toISOString(), institucion: args.institucion, periodo: args.periodo,
    sha: origenSha, perfil: perfilId, motivo: args.motivo,
  }));
  console.log(`  huella --sin-asercion escrita (append-only, leak-safe): ${huella}`);
}

// ─── §DL — la HUELLA append-only de cada fila corregida ─────────────────────────────────────
// Mismo rail de archivo que `sin-asercion.log` y `bendiciones.log`, sin tocar el esquema: vive
// junto al ledger, así una db de /tmp deja su huella en /tmp. Una línea POR FILA, y dice todo lo
// que hace falta para auditarla después: cuál fila, qué la acusó, contra qué se corrigió, por
// qué, quién lo decidió, y que el resultado cuadró EXACTO.
// LEAK-SAFE: el IMPORTE corregido NO va acá. El monto vive donde viven todos los montos —el
// ledger— y con `origen_sha256` + `fila` se lo encuentra. Escribirlo además en un log de texto
// lo sacaría de ahí para dejarlo suelto.
if (sustituciones.length) {
  const huella = join(dirname(dbPath), "correcciones-de-fila.log");
  for (const s of sustituciones) {
    appendFileSync(huella, entradaDeCorreccion({
      fecha: new Date().toISOString(), institucion: args.institucion, periodo: args.periodo,
      sha: origenSha, perfil: perfilId, ref: s.ref, acusacion: s.acusacion, por: s.por,
      // Lo que la máquina propone no lleva el motivo tecleado por nadie: su justificación es la
      // EVIDENCIA que lo respaldó, y cada proponente tiene la suya (`MOTIVO_DE_HUELLA`). Se
      // escribe con todas sus letras en vez de dejar el campo en null, que se leería como "sin
      // motivo" — y en vez de compartir un texto, que sería firmarle a uno la evidencia del otro.
      fuente: s.por === "capitan" ? args.fuente : "estado-de-cuenta",
      motivo: s.por === "capitan" ? args.motivo : motivoDeHuella(s.por),
    }));
  }
  console.log(`  huella de corrección escrita (append-only, leak-safe, ${sustituciones.length} fila(s), sin el importe): ${huella}`);
}

// §DL-R — la huella de cada fila RECONSTRUIDA. Mismo archivo y mismo rail; `acto` distinto,
// porque reinstalar un renglón que faltaba y corregir el monto de uno que estaba no son la misma
// cosa, y un log que las llamara igual haría creer que el mes tenía todos sus renglones.
if (reconstruidas.length) {
  const huella = join(dirname(dbPath), "correcciones-de-fila.log");
  for (const x of reconstruidas) {
    appendFileSync(huella, entradaDeReconstruccion({
      fecha: new Date().toISOString(), institucion: args.institucion, periodo: args.periodo,
      sha: origenSha, perfil: perfilId, ref: x.ref,
      // La justificación sale del MAPA, igual que la de los otros proponentes: cada uno firma
      // con SU evidencia, y acá la evidencia son las DOS mitades independientes.
      motivo: motivoDeHuella(RECONSTRUCTOR),
    }));
  }
  console.log(`  huella de reconstrucción escrita (append-only, leak-safe, ${reconstruidas.length} fila(s), sin el importe ni la descripción): ${huella}`);
}

// Cada motivo de NO-verificación dice qué hacer. Un "NO [motivo-en-kebab]" suelto enseña a
// ignorar la línea; el arreglo concreto es lo que la vuelve accionable. Leak-safe: cero montos.
const EXPLICA_AUTOVER = {
  "lectura-no-declarada": "el llamador no declaró por dónde entró el documento — fail-closed.",
  "totales-no-verificables": "el perfil no leyó el bloque de totales: no hay cierre que certificar.",
  "sin-saldo-cierre": "el estado no entregó un saldo de cierre: no hay qué certificar.",
  "cuadre-ausente": "sin veredicto de cuadre no hay evidencia de que el PDF se haya leído bien — fail-closed.",
  "extraccion-no-cuadra": "la suma de los movimientos NO cuadra contra los totales del propio estado. Se ingiere tipificado (§B10), pero un PDF que no cuadra no certifica un saldo.",
  "periodo-invalido": "--periodo no tiene forma YYYY-MM.",
  "hoy-invalido": "el llamador no pasó una fecha de hoy usable — fail-closed.",
  "estado-en-el-futuro": "el periodo del estado es posterior a hoy: revisa --periodo.",
  "estado-fuera-de-vigencia": `el estado es más viejo que la caducidad de tarjeta.saldo (${CADUCA_DIAS["tarjeta.saldo"]} días): su cierre ya no es el saldo de hoy. Backlog histórico entra al ledger, pero no sella nada.`,
  "sin-tarjeta-para-institucion": "ninguna tarjeta declara esta carpeta. Atala: node scripts/onboarding-mantenimiento.mjs set-tarjeta --etiqueta <id> --institucion <carpeta>",
  "institucion-ambigua": "dos o más tarjetas declaran la misma carpeta: no se adivina cuál. Dales carpetas distintas.",
  "perfil-sin-cierre-declarado": "el perfil no declara qué significa su cierre (cierreEs: deuda total o lo revolvente): no se certifica un saldo contra un número cuyo significado no se sabe.",
  "diferido-no-medido": "este estado cierra en «pago para no generar intereses» y el perfil no leyó el saldo a meses: sin él no existe la deuda total (D9) y un NULL no es cero. Márcalo a mano si confirmaste la deuda total contra el estado.",
  "diferido-invalido": "el saldo a meses del estado no es un número de centavos válido: no se deriva la deuda total con él.",
  "fila-del-detalle-corregida": "una o más filas del detalle se corrigieron para que el mes cuadrara. El mes ENTRA —el cuadre exacto es su aval— pero no se auto-certifica un saldo sobre una lectura que hubo que arreglar. Márcalo a mano si lo confirmaste contra el portal.",
  "fila-del-detalle-reconstruida": "una o más filas del detalle se RECONSTRUYERON: su importe no se leyó, se dedujo del saldo corrido. El mes ENTRA —el cuadre exacto es su aval— pero nadie leyó ese monto, así que el saldo no se auto-certifica. Márcalo a mano si lo confirmaste contra el portal.",
  "bloque-de-totales-recompuesto": "un importe del BLOQUE de totales venía partido por el OCR y se unió. El mes ENTRA —la ecuación del bloque cierra exacta y el cuadre es su aval— pero el cierre que se certificaría es una lectura que hubo que armar. Márcalo a mano si lo confirmaste contra el portal.",
};

// ─── el saldo del estado entra como OBSERVACIÓN de su papel (I6, recibo 0401) ───
// La tarjeta que declaró esta carpeta (`tarjeta.institucion`) recibe la deuda total del estado como
// una observación fechada con su periodo, en el MISMO acto de ingesta. Los BORDES de la lectura viven
// en `observacionDeSaldoDesdeEstado` (pura, probada borde por borde); qué se usa y qué ✓ le toca lo
// decide el resolvedor de siempre por `aplicarObservaciones` (la misma puerta de proyección que
// `verificar marcar`): coincide ⇒ confirma; papel más reciente ⇒ la ficha queda al día; más viejo ⇒
// historia; contradice tu respuesta ⇒ diferencia, sin pisarla (D1 = a). Acá no se decide nada.
// Un `descuadre-explicable` §B10 entra al ledger TIPIFICADO pero NO observa: se ingiere
// "jamás verde liso", y un ✓ sobre el saldo sería exactamente pintarlo verde liso.
// §DL — y una NEGATIVA más, encima de las que ya decide la función pura: un mes al que hubo que
// corregirle una fila del detalle NO aporta su saldo. Va acá y no dentro de
// `observacionDeSaldoDesdeEstado` porque sólo puede NEGAR: un corto-circuito que apaga una lectura
// no puede encender ninguna. Vale para las dos capas, texto e imagen.
// §DL-R — y la misma negativa para un mes con una fila RECONSTRUIDA, con su propio motivo: ahí
// el monto ni siquiera se leyó mal, no se leyó. Los dos corto-circuitos sólo pueden NEGAR.
// SPEC-F1§A2 — y la TERCERA, de la misma familia y por el mismo motivo: un bloque cuyo importe
// hubo que UNIR es una lectura armada. Que la ecuación cierre exacta autoriza a LEERLO, no a
// certificar un saldo con él. Vale para las dos capas, texto e imagen y, como las otras dos, sólo puede NEGAR.
const autoVer = sustituciones.length ? { ok: false, motivo: "fila-del-detalle-corregida" }
  : reconstruidas.length ? { ok: false, motivo: "fila-del-detalle-reconstruida" }
  : totales?.bloque_via === "recompuesto" ? { ok: false, motivo: "bloque-de-totales-recompuesto" }
  : observacionDeSaldoDesdeEstado({
  tarjetas: leerTarjetas(db),
  institucion: args.institucion,
  periodo: args.periodo,
  totales,
  cuadre: ver,
  lectura: args.ocr ? "ocr" : "texto",
  hoy: hoyLocal(),
  // D9 — qué ES el cierre de este documento lo declara el PERFIL, no una constante del CLI.
  cierreEs: perfil.cierreEs ?? null,
});
if (autoVer.ok) {
  const quien = autorDeEscritura({ acto: "ingesta-pdf" });
  const r = aplicarObservaciones(db, [{ ...autoVer.observacion, autor: `${quien.quien}:${quien.dispositivo}`, capturado_en: new Date().toISOString() }]);
  console.log(`  lectura del saldo: ${autoVer.etiqueta}.saldo ← estado ${args.periodo} (fuente=estado-de-cuenta, fechada con el estado, no con hoy) → ${NOMBRES_DE_ESTADO[r.estado]}`);
  if (r.estado === "diferencia") console.log("    el estado dice otra cosa que el saldo que usas: tu dato NO cambió; se resuelve en la ficha (usar el documento o mantener tu respuesta).");
} else {
  console.log(`  lectura del saldo: NO [${autoVer.motivo}]${autoVer.etiqueta ? ` (${autoVer.etiqueta})` : ""} — el estado no aporta su saldo; queda pendiente.`);
  console.log(`    ${EXPLICA_AUTOVER[autoVer.motivo] || "el campo se queda pendiente hasta que alguien lo confirme a mano."}`);
}
// ─── lo que el estado imprime de su tarjeta, con la regla que el capitán le enseñó al lector ───
// El pago mínimo (D4, recibo 0427) y, desde la pieza 3 de FIC-17, tasa, día de corte y día límite de pago.
// «Búscalo en tu estado»: señalado una vez (`señalar`, ancla en `perfiles.json` bajo el banco de la carpeta),
// cada estado aceptado de ese banco aporta el dato por la MISMA puerta que el saldo. Los bordes viven en
// `observacionDeCampoDesdeEstado` (pura); el banco es el de la carpeta (`emisorSugerido`). Un campo que no
// resuelve queda pendiente con su motivo y no frena a los demás.
const perfilesAprendidos = leerPerfilesAprendidos(args.perfiles || join(HERE, "..", "perfiles.json"));
for (const campo of CAMPOS_DEL_ESTADO) {
  const lectura = observacionDeCampoDesdeEstado({
    campo, tarjetas: leerTarjetas(db), institucion: args.institucion, periodo: args.periodo, cuadre: ver, paginas,
    lectura: args.ocr ? "ocr" : "texto", hoy: hoyLocal(), regla: reglaDelCampo(perfilesAprendidos, emisorSugerido(args.institucion), campo),
  });
  const nombre = NOMBRE_DEL_CAMPO[campo].replace(/^el /, "del ").replace(/^la /, "de la ");
  if (lectura.ok) {
    const quien = autorDeEscritura({ acto: "ingesta-pdf" });
    const r = aplicarObservaciones(db, [{ ...lectura.observacion, autor: `${quien.quien}:${quien.dispositivo}`, capturado_en: new Date().toISOString() }]);
    console.log(`  lectura ${nombre}: ${lectura.etiqueta}.${campo} ← estado ${args.periodo} (regla aprendida, fuente=estado-de-cuenta, fechada con el estado, no con hoy) → ${NOMBRES_DE_ESTADO[r.estado]}`);
  } else {
    const explica = explicaDelCampo(campo, lectura.motivo);
    console.log(`  lectura ${nombre}: NO [${lectura.motivo}]${lectura.etiqueta ? ` (${lectura.etiqueta})` : ""}${explica ? ` — ${explica}` : ""}`);
  }
}
anunciarPagosHechos(db, args.institucion);
console.log("  (conteos + metadatos solamente; cero montos, cero descripciones)");
process.exit(0);

// Las reglas aprendidas (`perfiles.json`). Ausente o ilegible ⇒ ninguna regla: el mínimo no se lee
// solo, y se dice (`perfil-sin-regla`); jamás se inventa una regla.
function leerPerfilesAprendidos(ruta) {
  try { return existsSync(ruta) ? JSON.parse(readFileSync(ruta, "utf8")) : null; } catch { return null; }
}

// «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho-5): qué pasó con las marcas de pago de esta carpeta ahora
// que su estado entró — confirmadas, monto distinto, no encontradas, ambiguas —, con la MISMA lib que
// el modelo. Sólo LEE `pago_hecho` (el estado de una marca no se guarda: se deriva). Leak-safe.
function anunciarPagosHechos(db, institucion) {
  for (const l of anuncioDePagosHechos(db, institucion) ?? []) console.log(l);
}

// Migración 0036 — las tarjetas que el estado IMPRIME (terminación + rol, jamás el número), para que
// la actividad provisional ate cada cuenta del export a su carpeta sola. Se lee la capa de texto del
// MISMO archivo, en sólo lectura, con la misma función que usa el relleno de estados ya ingeridos.
// No decide nada de la ingesta: un PDF sin capa de texto (o sin tarjetas reconocibles) no escribe
// ninguna fila y la ingesta sigue igual.
function insertarTerminacionesDelEstado(db, estadoId, ruta) {
  const ts = terminacionesDelPdf(ruta);
  insertTerminaciones(db, estadoId, ts, "ingesta");
  return ts;
}

// Migración 0043 (recibo 0327) + 0044 (recibo 0332) — A DÓNDE fue cada transferencia de salida y DE
// QUIÉN vino cada entrada: los renglones que el
// estado imprime DEBAJO del movimiento (banco, terminación, beneficiario/remitente, concepto), leídos de la
// MISMA lectura que dio las filas (`paginas`, la adoptada si hubo refuerzo) y atados a cada fila por
// su ref, sólo si la fila es la que el detalle vio. Va a su tabla: la descripción y el `linea_hash`
// que acaban de guardarse no cambian. Sólo `santander-débito` (el perfil que el sondeo midió).
function guardarDetalleDeTransferencias(db, estadoId, filas, sha) {
  if (perfil.id !== PERFIL_CON_DETALLE) return null;
  const d = detallesParaFilas(paginas, filas, { perfil });
  if (!d.ok) return { motivo: d.motivo };
  const guardados = insertDetallesDeTransferencia(db, estadoId,
    d.pares.map(({ i, detalle, lado }) => ({ linea_hash: lineHash(sha, filas[i], i), ...detalle, lado })),
    { fuente: "ingesta", lectura: args.ocr ? "ocr" : "texto" });
  return { salidas: d.salidas, entradas: d.entradas, guardados, sin_casar: d.sin_casar };
}

// Leak-safe: SÓLO conteos. El beneficiario es el nombre de alguien: vive en el libro y no se imprime.
function anunciarDetalleDeTransferencias(d) {
  if (!d) return;
  if (d.motivo) { console.log(`  detalle de transferencias: no se leyó [${d.motivo}]`); return; }
  console.log(`  transferencias con detalle: ${d.guardados} de ${d.salidas + d.entradas} (salidas ${d.salidas} · entradas ${d.entradas})${d.sin_casar ? ` (${d.sin_casar} sin casar con su fila)` : ""} — guardado aparte en el libro; no se imprime`);
}

// Leak-safe: roles y conteos. Callado cuando no hay ninguna (la inmensa mayoría de los perfiles).
function anunciarTerminaciones(ts) {
  if (!ts.length) return;
  const titular = ts.filter((t) => t.rol === "titular").length;
  const adicionales = ts.filter((t) => t.rol === "adicional").length;
  console.log(`  tarjetas que imprime el estado: titular=${titular} adicionales=${adicionales} (sólo su terminación, guardada en el libro)`);
}
