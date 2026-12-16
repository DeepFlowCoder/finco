#!/usr/bin/env node
// escenarios-prestamo — cuánto pedir (préstamo familiar) y en cuánto tiempo se cubre.
//
// SÓLO LEE el modelo. No escribe nada: es una calculadora de decisión, no un registro.
// El préstamo NO entra al modelo por este comando; cuando exista de verdad, se registra
// como los demás (set-prestamo) y el escalonado lo suma.
//
// Uso:
//   node scripts/escenarios-prestamo.mjs --vida <pesos/mes> --efectivo <pesos> \
//     [--colchon <pesos>] [--tasa <anual %; default 0 = familiar sin interés>] \
//     [--primer-sueldo YYYY-MM (default 2026-10)] [--pagos "a,b,c" <pesos/mes>] \
//     [--monto <pesos>: saltarse el sugerido y escenarizar este principal] \
//     [--abono "AAAA-MM:pesos:externa|caja[,...]": abonos puntuales con FUENTE (§P7) — equity NETO al vestear, aguinaldo] \
//     [--montos] [--db <ruta>] [--msi-dir <dir>]
//
// `--vida` y `--efectivo` son OBLIGATORIOS y tuyos: el modelo no tiene lado del activo
// ni sabe tu gasto de vida. Sin defaults silenciosos — un default acá miente caro.
//
// EL INGRESO DEL HOGAR YA NO SE TECLEA (SPEC-PL fase C). Sale del REGISTRO —las entidades
// `ingreso` y `prestacion`, que se llenan con `ops/perfil.sh`— y de ahí salen también el
// calendario de pago (quincena incluida), los aguinaldos, el fondo de ahorro que suma sin
// doble conteo (§C4) y los vales que bajan la vida efectiva (§C5). Lo que el registro no
// declara se DECLARA ausente por nombre, jamás se rellena con cero.
//
//   `--bruto-titular` · `--neto-pareja` · `--aguinaldo-pareja` · `--prorrateo` son OVERRIDES:
//   pisan al ingreso de ESA etiqueta (`titular` / `pareja`), se anuncian con `≠ declarado`, y
//   NO se suman encima de lo registrado. El registro NO se toca: este comando sólo lee.
//
// SALIDA LEAK-SAFE POR DEFAULT: meses, conteos y estructura. Pesos sólo con --montos.
//
// Exit: 0 ok · 1 error de datos · 2 uso

import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, basename, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generarHtml } from "./lib/escenarios-html.mjs";
import { extraerPaginas } from "./lib/extraer-paginas.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { mapaDesdeDisco } from "./lib/cobertura-disco.mjs";
import { declararCobertura, pctTexto } from "./lib/cobertura-declarada.mjs";
import { leerPromos } from "./lib/msi.mjs";
import { abrirLedgerLectura, leerPrestamos, leerGastosFijos, leerEventos, leerVerificaciones, leerBodaPagos, leerIngresos, leerPrestaciones } from "./lib/ledger.mjs";
import { armarIngresoHorneado, planDeRegistro, leyendaDeVida } from "./lib/proyeccion-registro.mjs";
import { normalizarCompromisos, totalDelMes, desgloseDelMes, sumarMeses, etiquetasComprometidasEnVida, avisoAntiDobleConteo } from "./lib/compromisos.mjs";
import { montoSugerido, escenarioPago, carenciaEntre, abonoParaSaldarEn, veredictoPagableEn } from "./lib/escenarios-prestamo.mjs";
import { nombreDePersonaEnDisco } from "./lib/nombre-de-persona-disco.mjs";
import { armarEntradas, proyectar, extrasDeAbonosExternos, abonosDeAguinaldo } from "./lib/proyeccion.mjs";
// SPEC-PL§C1/§C3: de `neto.mjs` este comando ya sólo necesita la TABLA fiscal. El motor de neto,
// el factor de integración y el prorrateo del aguinaldo se aplican dentro de `proyeccion-registro`
// sobre lo que el registro DECLARA — acá no queda ni un insumo horneado que pueda derivar.
import { DATOS_FISCALES_2026 } from "./lib/neto.mjs";
import { hashLibsHorneadas, LIBS_HORNEADAS } from "./lib/frescura-html.mjs";
import { parseAmountToCentavos } from "./lib/ingesta.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { escribirEnHogarOSalir, rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["abono", "abrir", "aguinaldo-pareja", "bruto-titular", "colchon", "db", "efectivo", "html", "monto", "montos", "msi-dir", "neto-pareja", "pagable-en", "pagos", "pct-pareja", "pct-titular", "primer-sueldo", "prorrateo", "saldar-en", "tasa", "vida"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a === "--html") out.html = true;
    else if (a === "--abrir") out.abrir = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`escenarios-prestamo: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`escenarios-prestamo: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const monto = (c) => (args.montos ? pesos(c) : "·····");
const aCentavos = (raw, nombre) => {
  const c = parseAmountToCentavos(String(raw ?? "").replace(/[$\s]/g, ""));
  if (c === null || c < 0) { console.error(`escenarios-prestamo: ${nombre} inválido (esperaba pesos, ej. 1234.56)`); process.exit(2); }
  return c;
};

// --html no exige parámetros: los tecleás EN la página y ahí se quedan (localStorage).
if (!args.html && (args.vida === undefined || args.efectivo === undefined)) {
  console.error("escenarios-prestamo: --vida y --efectivo son OBLIGATORIOS (son tus datos, el modelo no los tiene).");
  console.error("  uso: node scripts/escenarios-prestamo.mjs --vida <pesos/mes> --efectivo <pesos> [--pagos \"a,b,c\"] [--tasa %] [--montos]");
  console.error("  o bien: node scripts/escenarios-prestamo.mjs --html [--abrir]   (la calculadora en el navegador)");
  process.exit(2);
}
const vida = args.html ? 0 : aCentavos(args.vida, "--vida");
const efectivo = args.html ? 0 : aCentavos(args.efectivo, "--efectivo");
const colchon = args.colchon !== undefined ? aCentavos(args.colchon, "--colchon") : 0;
const tasa = args.tasa !== undefined ? Number(args.tasa) : 0;
const primerSueldo = args["primer-sueldo"] ?? "2026-10";
if (!/^\d{4}-\d{2}$/.test(primerSueldo)) { console.error("escenarios-prestamo: --primer-sueldo debe ser YYYY-MM"); process.exit(2); }

// ── el modelo: mismo armado que compromisos.mjs ─────────────────────────────
let msi = [];
let periodoMsi = null;
const dir = args["msi-dir"] ?? rutaHogar("data/estados_cuenta/amex");
if (existsSync(dir)) {
  const pdfs = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  const ultimo = pdfs[pdfs.length - 1];
  if (ultimo) {
    const periodo = periodoDesdeNombre(basename(ultimo));
    if (periodo) {
      try {
        const r = leerPromos(extraerPaginas(join(dir, ultimo)));
        if (r.ok) { msi = r.promos; periodoMsi = periodo; }
      } catch { /* sin MSI: el puente queda corto y se avisa abajo */ }
    }
  }
}
const hoy = hoyLocal();
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`escenarios-prestamo: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
// LA COBERTURA de los compromisos que esta calculadora proyecta. Sale del DISCO por la misma
// función que usan el checklist y el tablero — un solo cruce, un solo número. Falla ⇒ null ⇒
// la página declara CEGUERA. Se calcula acá, en la frontera de I/O; el horno sigue puro.
const mapaCobertura = mapaDesdeDisco({ raiz: ".", dbPath, hoy });
const declCobertura = declararCobertura({
  cobertura: mapaCobertura.cobertura,
  hasta: mapaCobertura.hasta,
  legibilidadMedida: mapaCobertura.legibilidadMedida,
});
const verificadoEn = new Map(
  leerVerificaciones(db).map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]),
);
const periodo = periodoMsi ?? hoy.slice(0, 7);
const r = normalizarCompromisos({
  msi, prestamos: leerPrestamos(db), gastosFijos: leerGastosFijos(db), eventos: leerEventos(db),
  bodaPagos: leerBodaPagos(db), verificadoEn, periodo, hoy,
});
if (!periodoMsi) console.log("  ⚠ no se leyó ningún estado de Amex: el pico de agosto va SIN los MSI");

// ── SPEC-PL fase C: el REGISTRO es la fuente del ingreso del hogar ──────────
// Antes esto se tecleaba en cada corrida (`--bruto-titular`, `--neto-pareja`) y las constantes
// del titular vivían horneadas ~20 líneas más abajo. Ahora las filas de `ingreso`/`prestacion`
// las leemos UNA vez acá y las traduce `planDeRegistro` (puro) a los insumos del motor. Las
// banderas siguen existiendo, pero como OVERRIDE explícito: se aplican, se anotan (`≠
// declarado`) y no tocan el registro. SÓLO LECTURA, como todo este comando.
const ingresosDb = leerIngresos(db);
const prestacionesDb = leerPrestaciones(db);
// El override se ata a la ETIQUETA que la bandera nombra: `--bruto-titular` es el bruto del
// ingreso `titular`. Si esa etiqueta no está registrada, el valor tecleado igual se usa y la
// salida DICE que no hay perfil detrás (sin perfil no hay factor de integración, así que un
// bruto suelto ya no se puede convertir a neto — ver SPEC-PL§C1: el hardcode muere).
function overridesDeBanderas() {
  const ov = {};
  const poner = (etiqueta, campo, valor) => { (ov[etiqueta] ||= {})[campo] = valor; };
  if (args["bruto-titular"] !== undefined) poner("titular", "brutoCentavos", aCentavos(args["bruto-titular"], "--bruto-titular"));
  if (args["neto-pareja"] !== undefined) poner("pareja", "netoCentavos", aCentavos(args["neto-pareja"], "--neto-pareja"));
  if (args["aguinaldo-pareja"] !== undefined) poner("pareja", "aguinaldoNetoCentavos", aCentavos(args["aguinaldo-pareja"], "--aguinaldo-pareja"));
  if (args.prorrateo !== undefined) {
    const p = Number(args.prorrateo);
    if (!Number.isFinite(p) || p < 0 || p > 100) { console.error("escenarios-prestamo: --prorrateo debe ser 0..100"); process.exit(2); }
    poner("titular", "prorrateoPct", p);
  }
  return ov;
}
// Una etiqueta que sólo existe en las banderas entra al plan como fila MÍNIMA, para que el
// valor tecleado no se pierda en silencio — pero se declara sin registro detrás.
function filasDeIngresoConOverrides(overrides) {
  const conocidas = new Set(ingresosDb.map((i) => i.etiqueta));
  const traeMonto = (et) => overrides[et].netoCentavos != null || overrides[et].brutoCentavos != null;
  const extra = Object.keys(overrides).filter((et) => !conocidas.has(et) && traeMonto(et)).map((etiqueta) => ({ etiqueta }));
  for (const f of extra) console.log(`  ⚠ ingreso ${f.etiqueta}: NO registrado — se usa el valor tecleado. Regístralo: ops/perfil.sh ingreso`);
  // Un override que no tiene a QUIÉN pisar es un no-op, y un no-op callado es el defecto de la
  // bandera que se traga el parser (recibo 0099): el capitán teclea `--prorrateo 50`, el comando
  // sale con exit 0, y el número que ve NO es el que pidió. Se NOMBRA la bandera huérfana.
  for (const et of Object.keys(overrides)) {
    if (conocidas.has(et) || traeMonto(et)) continue;
    const campos = Object.keys(overrides[et]).join(", ");
    console.log(`  ⚠ override [${campos}] apunta al ingreso ${et}, que NO está registrado ni tiene monto tecleado: NO se aplicó (declarado, no silencioso).`);
  }
  return [...ingresosDb, ...extra];
}

// ── --html: la calculadora en el navegador, con el modelo horneado ──────────
if (args.html) {
  // 24 meses (antes 6): la proyección de caja necesita ver hasta 2028 — cubre la
  // liberación de los MSI, dos diciembres de aguinaldo y el cliff del equity.
  const mesesModelo = [];
  for (let k = 1; k <= 24; k++) {
    const mes = sumarMeses(periodo, k);
    const t = totalDelMes(r, mes);
    // SPEC-DP§P8 — hornear el DESGLOSE por etiqueta del comprometido (fuente única, derivado):
    // el pivot lo pivotea. Aditivo: la tabla existente sigue usando `centavos`.
    mesesModelo.push({ periodo: mes, centavos: t.centavos, boda_n: t.unico ? t.unico.n : 0, desglose: desgloseDelMes(r, mes) });
  }
  // Implements: SPEC-PL§C1 — el objeto `ingreso` sale del REGISTRO, no de constantes horneadas.
  // Lo que vivía acá (`INICIO_TRABAJO = "2026-09-07"`, `factorIntegracion({30,12,25})`) MURIÓ:
  // dos fuentes del mismo aguinaldo son doble conteo en espera, y un hardcode es un default
  // silencioso. Registro ausente o incompleto ⇒ el HTML se genera IGUAL y lo declara en la
  // página; lo que ya no puede pasar es que muestre los términos de otra persona sin decirlo.
  const ingreso = armarIngresoHorneado({ ingresos: ingresosDb, datos: DATOS_FISCALES_2026 });
  console.log(`  ${ingreso.ausente ? "⚠" : "·"} ${ingreso.nota}`);
  // SPEC-PL§C3/§C4/§C5 — el ingreso registrado, sus aguinaldos, el fondo que suma sin doble
  // conteo y los vales que bajan la vida, ya traducidos a insumos del motor. Se HORNEAN (como
  // `mesesModelo` y los datos fiscales): son constantes del modelo, no cálculo vivo del navegador,
  // así que el espejo del <script> no crece ni una línea por esto.
  const planRegistro = planDeRegistro({ ingresos: ingresosDb, prestaciones: prestacionesDb, periodos: mesesModelo.map((m) => m.periodo), datos: DATOS_FISCALES_2026 });
  const registro = {
    extras: planRegistro.extras,
    reduccionVidaPorMes: planRegistro.reduccionVidaPorMes,
    pctPorEtiqueta: planRegistro.pctPorEtiqueta,
    notas: planRegistro.notas,
    contados: planRegistro.contados,
    // Qué ingreso REGISTRADO sobreescribe cada campo tecleado de la página. Se DERIVA de la
    // modalidad declarada (un bruto es de un `modelo`, un neto de un `observado`), nunca de una
    // etiqueta horneada; `null` = el campo no pisa nada y va suelto.
    overrides: {
      brutoTitular: (ingresosDb.find((i) => i.modalidad === "modelo") || {}).etiqueta ?? null,
      netoPareja: (ingresosDb.find((i) => i.modalidad === "observado") || {}).etiqueta ?? null,
    },
  };
  for (const linea of planRegistro.notas) console.log(`  · ${linea}`);
  // Implements: SPEC-DP§P4 — las etiquetas de los permanentes que el modelo YA cuenta se
  // hornean (derivadas de compromisos.mjs, jamás hardcodeadas) para el aviso anti-doble-conteo.
  const etiquetasPermanentes = etiquetasComprometidasEnVida(r);
  const salida = rutaHogar("output/escenarios-prestamo.html");
  const html = generarHtml({ mesesModelo, hoy, generadoEn: hoy, ingreso, etiquetasPermanentes, registro, cobertura: declCobertura, nombreTitular: nombreDePersonaEnDisco("titular", dbPath), nombrePareja: nombreDePersonaEnDisco("pareja", dbPath) });
  // Implements: SPEC-DP§P5 — junto al HTML, el meta con SOLO metadatos (hash de las libs
  // horneadas + timestamp; CERO cifras). El checklist lo lee para cazar un HTML stale sin
  // mirar mtime. El hash sale del DISCO, no del HTML: se recalcula, no se confía.
  const HERE = dirname(fileURLToPath(import.meta.url));
  const contenidos = {};
  for (const ruta of LIBS_HORNEADAS) contenidos[ruta] = readFileSync(join(HERE, ruta), "utf8");
  const hash = hashLibsHorneadas(contenidos);
  const meta = rutaHogar("output/escenarios-prestamo.meta.json");
  escribirEnHogarOSalir([salida, meta], "escenarios-prestamo.informe", "escenarios-prestamo", () => {
    mkdirSync(dirname(salida), { recursive: true });
    writeFileSync(salida, html);
    writeFileSync(meta, JSON.stringify({ hash, generadoEn: hoy }, null, 2) + "\n");
  });
  console.log(`escenarios-prestamo --html: escrito ${salida} (cifras ADENTRO; output/ es gitignored)`);
  console.log(`  cobertura: ${declCobertura.conocida
    ? `${declCobertura.cargados}/${declCobertura.exigibles} estados cargados (${pctTexto(declCobertura)}) — la página lo dice arriba`
    : `CIEGA [${declCobertura.motivo}] — la página lo DICE, no lo calla`}`);
  console.log(`  + meta de frescura output/escenarios-prestamo.meta.json (hash ${hash}, sin cifras) — el checklist lo vigila.`);
  console.log("  ábrelo, llena tus campos una vez, y quedan guardados en tu navegador.");
  console.log("  cuando cambie el modelo (boda recargada, estado nuevo), regenera con el mismo comando.");
  if (args.abrir) {
    const abridor = process.platform === "darwin" ? "open" : "xdg-open";
    try { execFileSync(abridor, [resolve(salida)], { stdio: "ignore" }); }
    catch { console.log(`  (no pude abrirlo solo; ábrelo a mano: ${salida})`); }
  }
  process.exit(0);
}

// ── puente: del primer mes del escalonado al mes ANTERIOR al primer sueldo ──
const puente = [];
for (let m = sumarMeses(periodo, 1); m < primerSueldo; m = sumarMeses(m, 1)) {
  const t = totalDelMes(r, m);
  puente.push({ periodo: m, centavos: t.centavos, unico: t.unico });
}
if (!puente.length) { console.error(`escenarios-prestamo: no hay meses de puente antes de ${primerSueldo} — revisa --primer-sueldo`); process.exit(1); }

const s = montoSugerido({ puente, vidaMensualCentavos: vida, efectivoCentavos: efectivo, colchonCentavos: colchon });
if (!s.ok) { console.error(`escenarios-prestamo: ${s.motivo}`); process.exit(1); }

console.log(`escenarios-prestamo — puente ${puente[0].periodo} → ${puente[puente.length - 1].periodo}, primer sueldo ${primerSueldo}`);
console.log(`\n  CUÁNTO PEDIR — desglose:`);
for (const m of puente) {
  console.log(`  compromisos ${m.periodo}${m.unico ? ` (incluye ${m.unico.n} pago(s) de boda)` : ""}`.padEnd(46) + monto(m.centavos).padStart(12));
}
console.log(`  vida × ${s.meses.length} mes(es) (declarado por ti)`.padEnd(46) + monto(s.vidaCentavos).padStart(12));
if (colchon) console.log(`  colchón (declarado)`.padEnd(46) + monto(s.colchonCentavos).padStart(12));
console.log(`  − efectivo disponible (declarado)`.padEnd(46) + monto(s.efectivoCentavos).padStart(12));
console.log(`  ${"MONTO SUGERIDO".padEnd(44)} ${monto(s.netoCentavos).padStart(12)}`);
if (s.sobraEfectivo) console.log("  ✓ tu efectivo declarado CUBRE el puente: el préstamo sería sólo colchón.");

// Implements: SPEC-DP§P4 — aviso anti-doble-conteo, justo donde tecleás --vida. Las etiquetas
// salen del modelo (permanentes de compromisos.mjs), no de una lista fija: un permanente nuevo
// aparece solo. Leak-safe: sólo etiquetas.
for (const linea of avisoAntiDobleConteo(etiquetasComprometidasEnVida(r))) {
  console.log(`  ⚠ ${linea}`);
}

const principal = args.monto !== undefined ? aCentavos(args.monto, "--monto") : s.netoCentavos;
if (args.monto !== undefined) console.log(`\n  (escenarios sobre --monto declarado: ${monto(principal)}, no sobre el sugerido)`);

if (!args.pagos) {
  console.log("\n  Para los escenarios de repago: --pagos \"a,b,c\" (pesos por mes, desde " + primerSueldo + ")");
  process.exit(0);
}
if (principal <= 0) { console.log("\n  principal 0: no hay nada que escenarizar."); process.exit(0); }

// Implements: SPEC-DP§P7 — --abono "AAAA-MM:pesos:externa|caja" — FUENTE obligatoria, sin default.
// externa = dinero fuera de --efectivo y de las entradas (deuda por cobrar, reembolso, equity):
// su origen entra a caja como entrada del mismo mes (el rojo artefacto muere). caja = sale de la
// caja proyectada. OJO equity: abonar el NETO, no el bruto del grant.
const FUENTES_ABONO = new Set(["externa", "caja"]);
const abonos = [];
if (args.abono) {
  for (const parte of String(args.abono).split(",")) {
    const m = /^(\d{4}-\d{2}):([^:]+):([a-z]+)$/.exec(parte.trim());
    if (!m) { console.error(`escenarios-prestamo: --abono malformado: "${parte.trim()}" [fuente-de-abono-obligatoria] (esperaba AAAA-MM:pesos:externa|caja)`); process.exit(2); }
    if (!FUENTES_ABONO.has(m[3])) { console.error(`escenarios-prestamo: --abono "${parte.trim()}" [fuente-invalida]: usa externa o caja`); process.exit(2); }
    abonos.push({ mes: m[1], centavos: aCentavos(m[2], "--abono"), fuente: m[3] });
  }
}

const carencia = carenciaEntre(hoy.slice(0, 7), primerSueldo);
console.log(`\n  REPAGO desde ${primerSueldo} — tasa anual ${tasa}%${tasa === 0 ? " (familiar sin interés: DECLARADO, no asumido)" : ""}, carencia ${carencia} mes(es)${tasa > 0 ? " (el interés corre desde agosto)" : ""}:`);
if (abonos.length) console.log(`  con ${abonos.length} abono(s) puntual(es) declarados (${abonos.map((a) => a.mes).join(", ")}) — cada fila compara contra el mismo pago SIN abono:`);
console.log(`  ${"pago/mes".padStart(12)}   ${"meses".padStart(5)}   ${"terminas".padEnd(8)}   ${"interés total".padStart(13)}${abonos.length ? "   vs sin abono" : ""}`);
for (const raw of String(args.pagos).split(",")) {
  const pago = aCentavos(raw, "--pagos");
  const base = { principalCentavos: principal, tasaAnualPct: tasa, pagoCentavos: pago, inicioRepago: primerSueldo, mesesCarencia: carencia };
  const e = escenarioPago({ ...base, abonos });
  if (!e.ok) {
    console.log(`  ${monto(pago).padStart(12)}   IMPOSIBLE [${e.motivo}]` +
      (e.interesMensualCentavos ? ` — el interés mensual solo ya es ${monto(e.interesMensualCentavos)}` : ""));
    continue;
  }
  let extra = "";
  if (abonos.length) {
    const sin = escenarioPago(base);
    extra = sin.ok ? `   −${sin.meses - e.meses} mes(es) (sin abono: ${sin.meses}, ${sin.fechaFin})` : "   (sin abono: IMPOSIBLE)";
    if (e.abonosNoUsados) extra += ` · ${e.abonosNoUsados} abono(s) caían después de cubrirlo: no hicieron falta`;
  }
  console.log(`  ${monto(pago).padStart(12)}   ${String(e.meses).padStart(5)}   ${e.fechaFin.padEnd(8)}   ${monto(e.interesTotalCentavos).padStart(13)}${extra}`);
}

// Implements: SPEC-DP§P6 — la deuda que baja se VE: saldo del préstamo mes a mes para el PRIMER
// pago candidato. Leak-safe: sin --montos el saldo va como % del monto inicial (porcentaje es
// leak-safe); con --montos, la cifra. El primer mes con saldo 0 coincide con el mes-fin del escenario.
{
  const pago0 = aCentavos(String(args.pagos).split(",")[0], "--pagos");
  const e0 = escenarioPago({ principalCentavos: principal, tasaAnualPct: tasa, pagoCentavos: pago0, inicioRepago: primerSueldo, mesesCarencia: carencia, abonos });
  if (e0.ok) {
    const saldoStr = (c) => (args.montos ? monto(c) : `${Math.round((c / principal) * 100)}%`);
    console.log(`\n  SALDO mes a mes (§P6, pago ${monto(pago0)}${args.montos ? "" : " — saldo en % del inicial"}):`);
    for (const f of e0.calendario) {
      console.log(`  ${f.mes}`.padEnd(12) + `saldo ${saldoStr(f.saldo_fin_centavos)}`.padStart(16) + (f.saldo_fin_centavos === 0 ? "  ← saldado" : ""));
    }
  }
}
// Implements: SPEC-DP§P1/§P2/§P3 — el veredicto "¿puedo saldarlo en M?" como SALIDA del sistema.
// --saldar-en calcula el abono X; --pagable-en cruza con la proyección de caja. Componibles.
if (args["saldar-en"] || args["pagable-en"]) {
  const saldarMes = args["saldar-en"] || args["pagable-en"];
  const pagableMes = args["pagable-en"] || null;
  if (!/^\d{4}-\d{2}$/.test(saldarMes)) { console.error("escenarios-prestamo: --saldar-en/--pagable-en debe ser AAAA-MM"); process.exit(2); }
  const cuota = aCentavos(String(args.pagos).split(",")[0], "--pagos"); // una cuota para el veredicto: el 1er --pagos
  const baseV = { principalCentavos: principal, tasaAnualPct: tasa, pagoCentavos: cuota, inicioRepago: primerSueldo, mesesCarencia: carencia };

  console.log(`\n  VEREDICTO — ¿saldar en ${saldarMes}? (cuota base ${monto(cuota)}, principal ${monto(principal)})`);
  const xr = abonoParaSaldarEn({ ...baseV, abonos, saldarMes });
  if (!xr.ok) {
    console.log(`  saldar-en ${saldarMes}: imposible [${xr.motivo}]`);
  } else if (xr.yaCubierto) {
    console.log(`  saldar-en ${saldarMes}: X existe = no (la cuota sola ya salda en ${xr.mesRealSaldado})`);
  } else {
    console.log(`  saldar-en ${saldarMes}: X existe = sí · mes real de saldado ${xr.mesRealSaldado}${args.montos ? ` · abono ${pesos(xr.abonoCentavos)}` : ""}`);
  }

  if (pagableMes && xr.ok) {
    // Implements: SPEC-PL§C3/§C4/§C5 — los insumos de caja del hogar salen del REGISTRO, con
    // override explícito por bandera. Lo que antes se tecleaba de memoria en cada corrida (y lo
    // que estaba HORNEADO acá: inicio de trabajo, factor de integración) ahora viene de
    // `ingreso`/`prestacion`. La regla de siempre no cambia: sin defaults silenciosos — cada
    // ausente se DECLARA por nombre, jamás se rellena con 0.
    const mesesModelo = [];
    for (let k = 1; k <= 24; k++) { const mes = sumarMeses(periodo, k); const t = totalDelMes(r, mes); mesesModelo.push({ periodo: mes, centavos: t.centavos }); }
    const periodos = mesesModelo.map((m) => m.periodo);

    const overrides = overridesDeBanderas();
    const plan = planDeRegistro({ ingresos: filasDeIngresoConOverrides(overrides), prestaciones: prestacionesDb, periodos, overrides, datos: DATOS_FISCALES_2026 });
    for (const linea of plan.notas) console.log(`  · ${linea}`);
    if (plan.contados.ingresos === 0) console.log("  ⚠ NINGÚN ingreso contado: la caja proyectada NO tiene entradas de nómina — el hogar queda subestimado (declarado, no cero silencioso).");

    const extras = [...plan.extras];
    // SPEC-DP§P7 — el fondeo de cada abono externa entra a caja: sin esto la proyección castiga
    // doble y el veredicto de §P2 heredaría rojos artefacto.
    const fondeo = extrasDeAbonosExternos(abonos);
    extras.push(...fondeo);
    if (fondeo.length) console.log(`  (fondeo externo §P7: ${fondeo.length} abono(s) externa entran a caja en su mes)`);
    // SPEC-DP§P3 enmienda 2 — % destinado por aguinaldo ⇒ abono AUTOMÁTICO (fuente caja).
    // SPEC-PL§C3: el % también puede venir DECLARADO en `ingreso.pct_destinado_aguinaldo`; las
    // banderas siguen componiendo, y un extra que el registro reclama no entra dos veces.
    const pctTitular = args["pct-titular"] !== undefined ? Number(args["pct-titular"]) : 0;
    const pctPareja = args["pct-pareja"] !== undefined ? Number(args["pct-pareja"]) : 0;
    const autoAb = abonosDeAguinaldo({ extras, pctTitular, pctPareja, pctPorEtiqueta: plan.pctPorEtiqueta });
    let abonosProy = abonos;
    if (!autoAb.ok) { console.log(`  ⚠ % destinado por aguinaldo: [${autoAb.motivo}]${autoAb.etiqueta ? ` (${autoAb.etiqueta})` : ""}`); }
    else if (autoAb.abonos.length) {
      abonosProy = [...abonos, ...autoAb.abonos];
      for (const a of autoAb.abonos) {
        const porDueno = a.composicion.porDueno ? ` + registro ${Object.keys(a.composicion.porDueno).join(", ")}` : "";
        console.log(`  abono aguinaldos ${a.mes}: ${monto(a.centavos)} (titular ${a.composicion.pctTitular}% + pareja ${a.composicion.pctPareja}%${porDueno}) — fuente caja`);
      }
    }
    // El registro entra ENTERO por `extras` (una fila por ingreso y por mes, con su día): así la
    // etiqueta de cada renglón del pivot es la del ingreso, no una string horneada `titular`/`pareja`.
    const ent = armarEntradas({ periodos, extras, nombreTitular: nombreDePersonaEnDisco("titular", dbPath), nombrePareja: nombreDePersonaEnDisco("pareja", dbPath) });
    // SPEC-PL§C5 — la vida efectiva baja sola con las prestaciones reduce-vida registradas.
    console.log(`  · ${leyendaDeVida({ vidaMensualCentavos: vida, reduccionVidaPorMes: plan.reduccionVidaPorMes, montos: !!args.montos })}`);
    const esc = escenarioPago({ ...baseV, abonos: abonosProy });
    if (!ent.ok) {
      console.log(`  pagable-en ${pagableMes}: no computable — entradas inválidas [${ent.motivo}]`);
    } else if (!esc.ok) {
      console.log(`  pagable-en ${pagableMes}: no computable — la cuota base es IMPOSIBLE [${esc.motivo}]`);
    } else {
      const cuotasSola = {};
      for (const c of esc.calendario) cuotasSola[c.mes] = c.centavos;
      const cuotasAbono = { ...cuotasSola };
      if (xr.existe) cuotasAbono[saldarMes] = (cuotasAbono[saldarMes] || 0) + xr.abonoCentavos;
      const caja0 = efectivo + principal;
      const comun = { meses: mesesModelo, cajaInicialCentavos: caja0, entradasPorMes: ent.porMes, vidaMensualCentavos: vida, reduccionVidaPorMes: plan.reduccionVidaPorMes };
      const proyAbono = proyectar({ ...comun, cuotasPorMes: cuotasAbono });
      const proySola = proyectar({ ...comun, cuotasPorMes: cuotasSola });
      if (!proyAbono.ok) console.log(`  pagable-en ${pagableMes}: no computable — proyección inválida [${proyAbono.motivo}]`);
      else {
        const ver = veredictoPagableEn({ proyConAbono: proyAbono, proyConCuotaSola: proySola, saldarMes: pagableMes });
        if (!ver.ok) console.log(`  pagable-en ${pagableMes}: ${ver.motivo}`);
        else if (ver.pagable) console.log(`  pagable-en ${pagableMes}: SÍ`);
        else console.log(`  pagable-en ${pagableMes}: NO [primer-rojo: ${ver.primerRojo}] [restriccion: ${ver.restriccion}]`);
      }
    }
  }
}

console.log(`\n  OJO segundo orden: esta cuota conviviría con Iconn (hasta 2029-07) y el piso`);
console.log("  permanente. Compara el pago elegido contra lo que te sobra según compromisos.mjs.");
console.log("  Los MSI se liberan tras 2026-08: esa capacidad liberada es la primera candidata a cuota.");
if (!args.montos) console.log("\n  (los pesos salen con --montos — sólo en tu terminal)");
console.log("\n  Esto es aritmética de escenarios, no asesoría: los términos con tu familiar los");
console.log("  decides tú. Cuando el préstamo exista, regístralo: onboarding-mantenimiento set-prestamo.");
process.exit(0);
