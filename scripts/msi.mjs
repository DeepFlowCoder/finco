#!/usr/bin/env node
// msi — cuánto de cada mes ya está comprometido en promociones a meses, y hasta cuándo.
//
// Lee la tabla de promociones del estado de cuenta (la única parte del documento donde el
// dato existe: las parcialidades que llegan al ledger son anónimas) y la convierte en un
// CALENDARIO DE LIBERACIÓN.
//
// Uso:
//   node scripts/msi.mjs --dir data/estados_cuenta/amex [--montos]
//       calendario del estado MÁS RECIENTE de la carpeta.
//
//   node scripts/msi.mjs --file <estado.pdf> [--periodo YYYY-MM] [--montos]
//       calendario de un estado suelto.
//
//   node scripts/msi.mjs --validar --dir data/estados_cuenta/amex
//       LA falsación: sigue cada promoción a través de los estados y exige que la
//       parcialidad en curso avance un lugar por mes. Es lo único que puede refutar la
//       dirección del horizonte. Corré esto ANTES de creerle a un calendario.
//
//   node scripts/msi.mjs --inspeccionar --file <estado.pdf>
//       sólo formas y conteos, para perfilar un emisor nuevo sin leer el estado.
//
// SALIDA LEAK-SAFE POR DEFAULT: meses, conteos y motivos. Los pesos salen sólo con
// `--montos` explícito, y las descripciones de las promociones no salen NUNCA — están en
// tu estado de cuenta, que es donde tienen que estar.
//
// Exit: 0 = ok · 1 = rechazado · 2 = uso · 3 = extractor ausente.

import { existsSync, readdirSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { extraerPaginas, LANG_OCR } from "./lib/extraer-paginas.mjs";
import { agruparFilas, firmaFila } from "./lib/pdf-estado.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import {
  PERFIL_MSI_AMEX, perfilMsi, perfilesMsiDisponibles,
  leerPromos, avanceEntreEstados, calendario,
  distribucionDeFirmas, esCandidataATabla, coincidenciaConPerfiles, censoDeFormas,
} from "./lib/msi.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["dir", "file", "inspeccionar", "lang", "montos", "ocr", "perfil", "periodo", "top", "validar"]);

function parseArgs(argv) {
  const out = { file: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a === "--validar") out.validar = true;
    else if (a === "--inspeccionar") out.inspeccionar = true;
    else if (a === "--ocr") out.ocr = true;
    else if (a === "--file") out.file.push(argv[++i]);
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`msi: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`msi: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monto = (c) => (args.montos ? pesos(c) : "·····");

const perfil = perfilMsi(args.perfil || PERFIL_MSI_AMEX.id);
if (!perfil) {
  console.error(`msi: perfil desconocido '${args.perfil}' (disponibles: ${perfilesMsiDisponibles().join(", ")})`);
  process.exit(2);
}

// ── qué archivos ────────────────────────────────────────────────────────────
let archivos = [];
if (args.dir) {
  if (!existsSync(args.dir) || !statSync(args.dir).isDirectory()) {
    console.error(`msi: no es una carpeta: ${args.dir}`);
    process.exit(2);
  }
  archivos = readdirSync(args.dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort()
    .map((f) => join(args.dir, f));
} else {
  archivos = args.file;
}
if (archivos.length === 0) {
  console.error("msi: uso: --dir <carpeta de estados>  |  --file <estado.pdf> [--periodo YYYY-MM]");
  console.error("          --validar --dir <carpeta>   (la falsación; corre esto primero)");
  process.exit(2);
}
for (const f of archivos) {
  if (!existsSync(f)) { console.error(`msi: archivo no existe: ${f}`); process.exit(2); }
}

// El periodo NUNCA se adivina: sale del nombre del archivo o de --periodo. Es lo único que
// ancla el calendario en el tiempo, y ninguna ecuación de este módulo puede validarlo.
function periodoDe(f) {
  if (args.periodo && archivos.length === 1) return args.periodo;
  return periodoDesdeNombre(basename(f));
}

function leer(f) {
  let paginas;
  try {
    paginas = extraerPaginas(f, { ocr: !!args.ocr, lang: args.lang || LANG_OCR });
  } catch (e) {
    const salida = ["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente"].includes(e.codigo) ? 3 : 1;
    console.error(`msi: ${salida === 3 ? "ABORTA" : "RECHAZADO"} — [${e.codigo || "extraccion"}] ${basename(f)}`);
    if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler");
    if (e.codigo === "sin-capa-de-texto") console.error("  Es un PDF de imagen. Vuelve a correr con --ocr.");
    if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa'; o pasa --lang <instalado>)");
    process.exit(salida);
  }
  return paginas;
}

// ── --inspeccionar: formas y conteos, cero contenido ────────────────────────
if (args.inspeccionar) {
  const porArchivo = [];
  const censos = [];
  for (const f of archivos) {
    const paginas = leer(f);
    const firmas = new Map();
    for (const pg of paginas) {
      for (const fila of agruparFilas(pg.palabras)) {
        const k = firmaFila(fila.map((w) => w.texto));
        firmas.set(k, (firmas.get(k) || 0) + 1);
      }
    }
    porArchivo.push(firmas);
    // Acá NO se nombra ningún perfil: preguntarle a un estado de Santander por la firma de
    // Amex da cero siempre, y ese cero se lee como "no hay tabla" cuando en realidad dice
    // "le pregunté por el banco equivocado". Esa pregunta se hace una vez, abajo.
    const candidatas = [...firmas.entries()].filter(([k]) => esCandidataATabla(k));
    const c = censoDeFormas(paginas);
    censos.push(c);
    console.log(`${basename(f)}  periodo=${periodoDe(f) ?? "?"}  paginas=${paginas.length}` +
      `  filas=${[...firmas.values()].reduce((a, b) => a + b, 0)}` +
      `  firmas con 2+ importes=${candidatas.length}`);
    console.log(`   tokens=${c.total}  IMPORTE=${c.formas.IMPORTE}  PORCENTAJE=${c.formas.PORCENTAJE}` +
      `  DD=${c.formas.DD}  NUM=${c.formas.NUM}` +
      `  ·  casi-importes=${c.casi_total} (${Object.entries(c.casi_importes).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(" ") || "ninguno"})`);
  }

  // Contar SÓLO la firma conocida contesta "¿es Amex?" y nada más: un emisor con su propia
  // tabla daría cero igual que un emisor sin tabla. Para perfilar hace falta la distribución.
  const dist = distribucionDeFirmas(porArchivo);
  console.log(`\nFIRMAS con 2+ importes, ordenadas por EN CUÁNTOS ESTADOS aparecen.`);
  console.log(`La señal no es cuántas filas tiene una firma: es que se REPITA todos los meses.`);
  console.log(`Una tabla la imprime el banco siempre; el ruido de OCR no.\n`);
  console.log(`  meses  filas  %  firma`);
  for (const g of dist.slice(0, Number(args.top || 15))) {
    console.log(`  ${String(g.archivos).padStart(2)}/${String(archivos.length).padEnd(2)}  ${String(g.filas).padStart(5)}  ` +
      `${g.firma.includes("PORCENTAJE") ? "sí" : "· "}  ${g.firma}`);
  }
  if (!dist.length) console.log("  (ninguna firma con 2+ importes: no hay nada con forma de tabla de dinero)");
  console.log(`\n  ¿esto ya lo sé leer? (coincidencia con los perfiles YA declarados)`);
  for (const c of coincidenciaConPerfiles(porArchivo)) {
    console.log(`    ${c.perfil.padEnd(12)} ${c.reconocido
      ? `SÍ — ${c.filas} fila(s) en ${c.archivos}/${archivos.length} estado(s)`
      : `no aparece en ninguno de los ${archivos.length} estado(s) — hace falta un perfil nuevo`}`);
  }

  const estables = dist.filter((g) => g.archivos === archivos.length);
  console.log(`\n  firmas presentes en LOS ${archivos.length} estados: ${estables.length}` +
    ` · de ésas, con columna de porcentaje: ${estables.filter((g) => g.firma.includes("PORCENTAJE")).length}`);
  console.log("  que una firma se repita NO prueba que sea una tabla de promociones: prueba que es");
  console.log("  UNA tabla. Cuál, lo dice el encabezado — y eso lo verifica el perfil, no este modo.");

  // El veredicto que impide leer "no encontré tabla" como "no hay tabla".
  const impTot = censos.reduce((a, c) => a + c.formas.IMPORTE, 0);
  const casiTot = censos.reduce((a, c) => a + c.casi_total, 0);
  if (censos.some((c) => c.sospecha_de_lectura)) {
    console.log(`\n  ⚠ NO CONCLUYENTE — ${casiTot} token(s) con pinta de monto NO parsean, contra ${impTot} que sí.`);
    console.log("    Con los montos cayéndose, una tabla real se vuelve invisible y la salida de arriba");
    console.log("    dice lo mismo que si no existiera. NO concluyas 'este banco no tiene tabla' desde acá:");
    console.log("    primero hay que hacer que los montos se lean (formato del emisor, o mejor OCR).");
  } else if (args.ocr) {
    console.log(`\n  lectura en condiciones: ${impTot} importe(s) reconocido(s), ${casiTot} caído(s).`);
    console.log("  Con esto, la ausencia de una firma de tabla SÍ es evidencia de que no está.");
  }
  if (args.ocr && !args.lang) {
    console.log("\n  ⚠ corriste con --ocr y SIN --lang: se usó 'eng'. Sobre un estado en español el OCR");
    console.log("    parte números y acentos, y una fila que era IMPORTE deja de serlo. Repite con");
    console.log("    --lang spa antes de concluir que no hay tabla.");
  }
  console.log("\n(sólo formas y conteos — este modo no puede imprimir un monto ni una descripción)");
  process.exit(0);
}

// ── lectura de cada estado ──────────────────────────────────────────────────
const estados = [];
let huboRechazo = false;
for (const f of archivos) {
  const periodo = periodoDe(f);
  if (!periodo) {
    console.error(`msi: RECHAZADO — [periodo-desconocido] ${basename(f)}`);
    console.error("  el periodo no se adivina. Renombra el archivo a YYYY-MM-DD.pdf o pasa --periodo.");
    process.exit(1);
  }
  const r = leerPromos(leer(f), { perfil });
  if (!r.ok) {
    huboRechazo = true;
    const cats = r.errores.map((e) => `${e.fila}:${e.motivo}${e.faltantes ? `(${e.faltantes.join("/")})` : ""}`).join(", ");
    console.error(`msi: RECHAZADO — ${basename(f)} [${cats}]`);
    console.error(`  candidatas=${r.meta.candidatas} encabezado_verificado=${r.meta.encabezado_verificado} omitidas=${r.omitidas.length}`);
    continue;
  }
  estados.push({ periodo, archivo: basename(f), promos: r.promos, meta: r.meta });
}
if (huboRechazo && !estados.length) process.exit(1);
estados.sort((a, b) => a.periodo.localeCompare(b.periodo));

// ── --validar: LA falsación de la dirección del horizonte ───────────────────
if (args.validar) {
  const v = avanceEntreEstados(estados);
  console.log(`msi --validar: ${estados.length} estado(s) · ${estados.reduce((a, e) => a + e.promos.length, 0)} fila(s) de promoción`);
  console.log(`  promociones seguidas a través del tiempo : ${v.promos_seguidas}`);
  console.log(`  transiciones mes-a-mes comprobadas       : ${v.transiciones}`);
  if (!v.concluyente) {
    console.error("  NO CONCLUYENTE — ninguna promoción aparece en dos estados, así que no hay nada");
    console.error("  que refutar. 'cero violaciones' sobre cero pruebas NO es una confirmación.");
    process.exit(1);
  }
  if (!v.ok) {
    console.error(`  ✗ ${v.violaciones.length} violación(es):`);
    for (const x of v.violaciones.slice(0, 10)) {
      console.error(`     ${x.de} → ${x.a}: ${x.motivo || `esperaba avance ${x.esperado}, observé ${x.observado}`}`);
    }
    console.error("  La parcialidad EN CURSO tiene que avanzar un lugar por mes. Si retrocede, la");
    console.error("  columna que estamos leyendo son las que FALTAN, y todo el horizonte está al revés.");
    process.exit(1);
  }
  console.log("  ✓ la parcialidad en curso avanza exactamente un lugar por mes, en todas.");
  console.log("    ⇒ 'restantes = plazo − parcialidad en curso' queda confirmado por el paso del tiempo,");
  console.log("      no sólo por la aritmética de una fila suelta.");
  process.exit(0);
}

// ── el calendario ───────────────────────────────────────────────────────────
const ultimo = estados[estados.length - 1];
if (!ultimo) process.exit(1);
const cal = calendario(ultimo.promos, ultimo.periodo);

console.log(`msi — compromisos a meses, según el estado de ${ultimo.periodo} (${ultimo.archivo})`);
console.log(`  perfil=${ultimo.meta.perfil} · promociones leídas=${ultimo.promos.length}` +
  ` (vivas=${cal.promos_vivas}, cerradas=${cal.promos_cerradas})`);
console.log(`  conteo_reconcilia=${ultimo.meta.reconciliado ? "sí" : "NO"} · encabezado_verificado=${ultimo.meta.encabezado_verificado ? "sí" : "NO"}` +
  ` · filas que necesitaron holgura de redondeo=${ultimo.meta.filas_con_holgura}/${ultimo.promos.length}`);

if (!cal.meses.length) {
  console.log("\n  NINGUNA promoción sigue viva: no hay un solo peso comprometido a futuro por esta vía.");
} else {
  console.log(`\n  mes        comprometido   promos   se libera en este mes`);
  for (const m of cal.meses) {
    console.log(`  ${m.periodo}   ${monto(m.centavos).padStart(12)}   ${String(m.promos).padStart(6)}   ` +
      (m.liberan ? `${m.liberan} promo(s) · ${monto(m.centavos_que_liberan)}` : "—"));
  }
  console.log(`\n  último mes comprometido : ${cal.ultimo_mes_comprometido}`);
  console.log(`  saldo total DECLARADO por el banco : ${monto(cal.total_comprometido_centavos)}`);
  const rec = cal.reconciliacion;
  if (rec.delta_centavos === 0) {
    console.log(`  suma de los meses de arriba        : cuadra al centavo con el declarado`);
  } else if (rec.es_redondeo) {
    console.log(`  suma de los meses de arriba        : ${monto(rec.suma_meses_centavos)}` +
      `  (difiere en ${monto(Math.abs(rec.delta_centavos))})`);
    console.log(`  → la diferencia es el redondeo de la última parcialidad. La suma de arriba es`);
    console.log(`    DERIVADA (mensualidad × restantes); el saldo declarado es el que manda.`);
  } else {
    console.log(`  suma de los meses de arriba        : ${monto(rec.suma_meses_centavos)}`);
    console.log(`  ⚠ DESCUADRE de ${monto(Math.abs(rec.delta_centavos))}, más de lo que explica el redondeo`);
    console.log(`    (techo esperable ${monto(rec.techo_centavos)}). Algo no está bien leído: míralo antes de usarlo.`);
  }
}
if (!args.montos) console.log("\n  (los montos salen con --montos; por default esta salida no imprime pesos)");

// La honestidad que el cuadre no da: las ecuaciones validan importes y conteos, nunca el mes.
console.log("\n  el periodo viene del nombre del archivo, NO del contenido: ninguna ecuación de acá");
console.log("  puede validarlo. Si el archivo está mal fechado, el calendario está corrido entero.");
if (estados.length < 2) {
  console.log("  corre `--validar --dir <carpeta>` con varios estados: es lo único que confirma que la");
  console.log("  columna de parcialidades avanza y no retrocede.");
}
process.exit(0);
