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
// --csv <archivo> (con un mes rechazado por su diferencia): el CSV que el banco publica del MISMO mes
//   como referencia. Propone el importe de las filas que el PDF leyó distinto, una por día cuando
//   hay una sola distinta de cada lado, y el MISMO árbitro lo acepta sólo si el mes cuadra EXACTO
//   contra los totales impresos. Si no, dice por qué y no escribe nada. Misma huella que --corregir.
//
// --inspeccionar: imprime SÓLO la distribución de FORMAS de fila (DD|TXT|IMPORTE …) y
//   conteos. Es la herramienta para perfilar un emisor nuevo SIN que nadie lea el estado:
//   la salida es leak-safe por construcción, no por disciplina.
//
// Exit: 0 = ingerido · 1 = rechazado (o descuadre contra totales) · 2 = uso · 3 = pdftotext
//   ausente / formato no soportado.
//
// The steps live in lib/ingesta-pdf/ by topic (flags, reading, the profile's extra readings, the manual
// and §DL lanes, announcements); this file runs them in this order and writes the ledger.

import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { perfilesDisponibles, clasificarMarcadoresCR, esCreditoSinDia } from "./lib/pdf-estado.mjs";
import { openLedger, abrirLedgerLectura, migrate, insertEstado, insertTransacciones, insertMovimientosFueraDeDetalle, contarTransacciones, estadoPorSha, estadosMismoPeriodo, exigirEscrituraSegura, mesCongelado, descongelarMes, leerTarjetas, aplicarObservaciones, leerAserciones, movimientosPorEstado, rellenarAlcanceDeAsercion, insertDetallesDeTransferencia, marcarSinCuadrar } from "./lib/ledger.mjs";
import { lineHash } from "./lib/ingesta.mjs";
import { detallesParaFilas, PERFIL_CON_DETALLE } from "./lib/transferencia-detalle.mjs";
import { asercionSeriaPosible, persistirAsercionDeIngesta, alcanceDePieYResumen, evaluarAserciones, reproduccionDeAsercion, encadenamientoAlIngerir } from "./lib/aserciones.mjs";
import { observacionDeSaldoDesdeEstado, CADUCA_DIAS } from "./lib/verificacion.mjs";
import { observacionDeCampoDesdeEstado, reglaDelCampo, explicaDelCampo, CAMPOS_DEL_ESTADO, NOMBRE_DEL_CAMPO } from "./lib/minimo-del-estado.mjs";
import { emisorSugerido } from "./lib/verificar-receptor.mjs";
import { NOMBRES_DE_ESTADO } from "./lib/dato-resolucion.mjs";
import { evaluarDedupDifuso, reporteRechazoDedup, UMBRAL_DUP, TOLERANCIA_DIAS_DUP } from "./lib/dedup-estados.mjs";
import { ladosDelSubChequeo, canarioMarcadoresCR } from "./lib/movimientos-composicion.mjs";
import { diagnosticoDelReporte, veredictoIngesta, lineasDeRechazoPorDescuadre, glosaDeMotivo } from "./lib/veredicto-explicable.mjs";
import { acusarPorCadena } from "./lib/filas-sospechosas.mjs";
import { geometriaDelDetalle } from "./lib/renglon-ausente.mjs";
import { glosaDeDobleLectura } from "./lib/doble-lectura.mjs";
import { entradaDeCorreccion, motivoDeHuella } from "./lib/correccion-fila.mjs";
import { entradaDeReconstruccion, PROPONENTE as RECONSTRUCTOR } from "./lib/fila-reconstruida.mjs";
import { resolverPerfil, politicaDeGenericoResuelto, entradaSinAsercion } from "./lib/perfil-de-artefacto.mjs";
import { adoptarComprasNuevasAMeses, lineasDeAdopcion } from "./lib/compras-nuevas-a-meses.mjs";
import { CLASIFICACION_NO_ESTABLECIDA } from "./lib/fuera-del-detalle.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { autorDeEscritura } from "./lib/escritura-real.mjs";
import { detalleDeIngesta } from "./lib/ingesta-contrato.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";
import { pesos } from "./lib/pesos.mjs";
import { anunciarFilasReunidas, anunciarDetalleVacio, anunciarSignos, anunciarCierresSobreRaya, anunciarFechasIlegibles } from "./lib/ingesta-pdf/anuncios.mjs";
import { leerArgumentos } from "./lib/ingesta-pdf/argumentos.mjs";
import { correrCarrilDL } from "./lib/ingesta-pdf/carril-dl.mjs";
import { POR_CSV } from "./lib/csv-de-referencia.mjs";
import { correrCarrilCsv } from "./lib/ingesta-pdf/carril-csv.mjs";
import { decidirSinCuadrar, MOTIVO_DE_HUELLA_SIN_CUADRAR } from "./lib/ingesta-pdf/sin-cuadrar.mjs";
import { carrilManual } from "./lib/ingesta-pdf/carril-manual.mjs";
import { inspeccionar } from "./lib/ingesta-pdf/inspeccion.mjs";
import { leerPaginas } from "./lib/ingesta-pdf/lectura.mjs";
import { extraerConRefuerzos } from "./lib/ingesta-pdf/refuerzos.mjs";
import { anunciarPagosHechos, insertarTerminacionesDelEstado, anunciarTerminaciones } from "./lib/ingesta-pdf/terminaciones-y-pagos.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

const args = leerArgumentos(process.argv.slice(2));

const { paginas: paginasLeidas, refuerzoDelPerfil, baseRefuerzo, conRayas, dpiEfectivo } = leerPaginas(args);

if (args.inspeccionar) inspeccionar(args, paginasLeidas);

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

const extraida = extraerConRefuerzos({ args, paginas: paginasLeidas, perfil, baseRefuerzo, conRayas, refuerzoDelPerfil });
const { paginas, refuerzoMotivo, columnaAdoptada, disparoRefuerzo } = extraida;
let { r, totales, ver, sub } = extraida;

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
  await carrilManual({ args, MIGRATIONS, perfil, perfilId, r, totales, ver, sub });
}

if (!r.ok) {
  const cats = r.errores.map((e) => `${e.fila}:${e.motivo}`).join(", ");
  console.error(`ingesta-pdf: RECHAZADO — ${r.errores.length} error(es): [${cats}]`);
  console.error(`  perfil=${perfilId} páginas=${r.meta.paginas} filas_visuales=${r.meta.filas_visuales} candidatas=${r.meta.candidatas}`);
  anunciarFilasReunidas(r.meta);
  anunciarDetalleVacio(r.meta);
  anunciarCierresSobreRaya(r.meta);
  anunciarSignos(r.meta, r.errores);
  anunciarFechasIlegibles(r.omitidas, args.periodo);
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
anunciarFechasIlegibles(r.omitidas, args.periodo);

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

const dl = correrCarrilDL({ args, paginas, perfil, dpiEfectivo, r, totales, ver, sub, diagnostico, veredicto });
({ ver, sub, diagnostico, veredicto } = dl);
const { reconstruidas } = dl;
// The bank's CSV as a second witness for a month the totals reject: same arbiter, same trail as §DL.
const csvLane = correrCarrilCsv({ args, perfil, r, totales, ver, sub, diagnostico, veredicto });
({ ver, sub, diagnostico, veredicto } = csvLane);
const sustituciones = [...dl.sustituciones, ...csvLane.sustituciones];
// SPEC-F2§B10 — a statement enters only as an exact match or as a typed difference. `tolerancia_centavos`
// admits nothing by itself: a difference inside it that §B10 cannot type is rejected like one outside it.
const descuadreSinTipificar = ver.verificable && ver.delta_centavos !== 0 && veredicto.veredicto !== "descuadre-explicable";
// FINC-322 — the person's own decision to load a month that no lane could make exact. Judged after every
// lane has had its chance, so a month the CSV reconciles never gets the mark.
const sinCuadrar = decidirSinCuadrar({ args, ver, veredicto });
if (sinCuadrar && !sinCuadrar.ok) {
  console.error(`ingesta-pdf: RECHAZADO — [${sinCuadrar.motivo}] ${sinCuadrar.texto} NADA se ingirió.`);
  process.exit(1);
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
// Only an exact match prints CUADRA, never a difference inside `tolerancia_centavos`, typed or not: the CFO loads unasked only what this line calls CUADRA.
function reportarVeredicto() {
  console.log(`  conteo_consistente=${r.meta.conteo_consistente ? "sí" : "NO"} (incluidas+excluidas+omitidas === candidatas=${r.meta.candidatas}) — fontanería, NO semántica`);
// §DL-R — el invariante de arriba describe LA EXTRACCIÓN, y una fila reinstalada entra
// después. Sin esta línea el conteo se lee como si nada hubiera pasado: hay más
// movimientos que `incluidas` y el renglón que los explica no aparece por ningún lado.
if (reconstruidas.length) console.log(`  …y ${reconstruidas.length} de las omitidas volvió/volvieron RECONSTRUIDA(s) después de esa cuenta: el total de movimientos es ${r.filas.length}`);
// SPEC-F2§H1 (C3) — y lo mismo con las filas ADOPTADAS de la tabla A: entran después de la cuenta.
if (adoptadas.length) console.log(`  …y ${adoptadas.length} renglón(es) de la TABLA A entraron ADOPTADO(S) después de esa cuenta [${adoptadas.join(", ")}]: el total de movimientos es ${r.filas.length}`);
  if (!ver.verificable) { console.log(`  verificarContraTotales: NO-VERIFICABLE [${ver.motivo}]`); return; }
  if (ver.delta_centavos === 0) { console.log(`  verificarContraTotales: OK — CUADRA (${ver.n} movimientos)`); return; }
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
  const entraria = !descuadreSinTipificar;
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
  if (sinCuadrar) {
    console.log(`  sin cuadrar, por tu decisión: ENTRARÍA marcado, sin aserción de saldo y sin aportar el saldo de la tarjeta${csvLane.csvIntentado ? " (el CSV del banco no lo resolvió)" : ""}.`);
    if (args.montos) console.log(`  sin-cuadrar: diferencia_centavos=${sinCuadrar.diferencia_centavos}`);
  }
  console.log("  (conteos y direcciones solamente; nada se escribió)");
  process.exit(0);
}

// Real ingest: a difference is fail-closed, inside the tolerance too, UNLESS it is `descuadre-explicable`
// under the §B10 guards (internal identity green + diagnosis present), which enters VISIBLE and typed.
if (descuadreSinTipificar && !sinCuadrar) {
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
if (sinCuadrar) {
  marcarSinCuadrar(db, estadoId, { diferencia_centavos: sinCuadrar.diferencia_centavos, motivo: String(args.motivo).trim(), csv_intentado: csvLane.csvIntentado, decidido_en: new Date().toISOString() });
}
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
if (sinCuadrar) {
  console.log("  verificación contra totales: SIN CUADRAR, POR TU DECISIÓN — se ingiere marcado, jamás como cuadre exacto.");
} else if (ver.verificable && veredicto.veredicto === "descuadre-explicable") {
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
// A statement loaded without matching its totals asserts nothing: the balance chain skips its month.
const pa = sinCuadrar ? { persistida: false, motivo: "sin-cuadrar-por-decision" } : persistirAsercionDeIngesta(db, {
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
// FINC-322 — la huella append-only de la decisión, leak-safe: ni importe ni descripción (la diferencia vive en el libro).
if (sinCuadrar) {
  const huella = join(dirname(dbPath), "sin-cuadrar.log");
  appendFileSync(huella, `${JSON.stringify({ fecha: new Date().toISOString(), institucion: args.institucion, periodo: args.periodo, sha: origenSha, perfil: perfilId, csv_intentado: csvLane.csvIntentado, decidido_por: MOTIVO_DE_HUELLA_SIN_CUADRAR, motivo: String(args.motivo).trim() })}\n`);
  console.log(`  huella sin-cuadrar escrita (append-only, leak-safe): ${huella}`);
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
      fuente: s.por === "capitan" ? args.fuente : s.por === POR_CSV ? POR_CSV : "estado-de-cuenta",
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
  "sin-cuadrar-por-decision": "el mes se cargó por tu decisión sin cuadrar con sus totales: no certifica ningún saldo.",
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
const autoVer = sinCuadrar ? { ok: false, motivo: "sin-cuadrar-por-decision" }
  : sustituciones.length ? { ok: false, motivo: "fila-del-detalle-corregida" }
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

