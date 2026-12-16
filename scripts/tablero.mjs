#!/usr/bin/env node
// tablero — la HOJA ÚNICA del hogar (SPEC-tablero§9–§13).
//
// La forma la fija la maqueta v0.1 aprobada por el capitán; el cuaderno de siete pantallas
// que la precedió está archivado en docs/superado/app-mock.html (no borrado).
//
// DOS CAMINOS, UNA SOLA HOJA:
//   - `--fixture <ruta>` (default) → render puro sobre un fixture inventado. Es el camino
//     de las pruebas y del juicio de forma: nunca abre data/, ni _drafts/, ni el ledger.
//   - `--db <ruta>` → el constructor real (lib/tablero-modelo.mjs) lee el ledger en SÓLO
//     LECTURA por las librerías del repo y arma el MISMO modelo que consume renderTablero.
//     La compuerta (§3) decide qué paneles se quedan cerrados hasta estar verificados.
//
// El render sigue siendo puro (scripts/lib/tablero.mjs renderTablero): el modelo entra como
// objeto y sale el HTML. Acá se carga el modelo (fixture o ledger), se llama al render y se
// escribe el archivo. El aviso de "Fixture sintético" que el render hornea se cambia por el
// de "Datos reales" SÓLO en el camino --db, sin tocar el render (post-proceso del HTML).
//
// Uso:
//   node scripts/tablero.mjs [--fixture <ruta>] [--db <ruta>] [--hoy YYYY-MM-DD] [--alerta N] [--salida <ruta>]
//
// Exit: 0 ok · 2 uso/fixture ausente o no parseable/ledger ausente.
//
// El HTML lleva <script> inline para el selector de persona (cero referencias externas) —
// misma garantía "sin RED" que scripts/lib/escenarios-html.mjs, no la prohibición literal
// de <script> que el tablero anterior heredó como proxy.

import { personasDelHogar } from "./lib/nombre-de-persona-disco.mjs";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderTablero, estadosDelModelo, confianzaDePanel } from "./lib/tablero.mjs";
import { construirModelo } from "./lib/tablero-modelo.mjs";
import { abrirLedgerLectura } from "./lib/ledger.mjs";
import { DEPENDENCIAS, estadoDeConfianza } from "./lib/verificacion.mjs";
import { mapaDesdeDisco } from "./lib/cobertura-disco.mjs";
import { declararCobertura, pctTexto } from "./lib/cobertura-declarada.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { escribirEnHogarOSalir, rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// LISTA BLANCA. El 2026-08-31 este CLI salió con datos de EJEMPLO contra la base REAL del
// capitán y nada avisó: la bandera desconocida se guardaba sin usarse y el script caía al
// fixture con exit 0. Un `--bd` mal tecleado no puede volver a parecerse a un éxito.
const BANDERAS = new Set(["alerta", "db", "fixture", "hoy", "montos", "raiz", "saldar-en", "salida"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;   // booleana: no consume el siguiente argumento
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`tablero: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`tablero: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.fixture && args.db) {
  console.error("tablero: --fixture y --db son caminos excluyentes — elige uno.");
  process.exit(2);
}

const modoReal = Boolean(args.db);
let modelo;
let fuente;
let coberturaMotivo = null;

if (modoReal) {
  if (!existsSync(args.db)) { console.error(`tablero: no encuentro el ledger en ${args.db}`); process.exit(2); }
  const hoy = args.hoy || hoyLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy))) { console.error("tablero: --hoy debe ser YYYY-MM-DD"); process.exit(2); }
  // SÓLO LECTURA: abrirLedgerLectura sin migrate ni exigirEscrituraSegura (este CLI no escribe la base).
  const db = abrirLedgerLectura(args.db);
  modelo = construirModelo(db, { hoy });
  // LA COBERTURA. `construirModelo` no la trae y no debe traerla: sale del DISCO
  // (`data/estados_cuenta/`), no del ledger, y derivarla desde la base sería un segundo modelo
  // de cobertura compitiendo con `mapaDeCobertura`. Se arma acá, en la frontera de I/O, con la
  // MISMA función que usa el checklist. Cualquier fallo deja `cobertura: null`, que el render
  // traduce a la declaración de CEGUERA — nunca a silencio, que es el defecto que esto cierra.
  const mapa = mapaDesdeDisco({ raiz: args.raiz || join(HERE, ".."), dbPath: args.db, hoy });
  modelo.cobertura = mapa.cobertura;
  modelo.cobertura_hasta = mapa.hasta;
  modelo.cobertura_legibilidad_medida = mapa.legibilidadMedida;
  coberturaMotivo = mapa.motivo;
  fuente = `ledger real (sólo lectura): ${args.db}`;
} else {
  const fixturePath = args.fixture || join(HERE, "..", "tests", "fixtures", "tablero", "modelo-sintetico.json");
  if (!existsSync(fixturePath)) { console.error(`tablero: no encuentro el fixture en ${fixturePath}`); process.exit(2); }
  try { modelo = JSON.parse(readFileSync(fixturePath, "utf8")); }
  catch { console.error(`tablero: el fixture ${fixturePath} no es JSON válido`); process.exit(2); }
  fuente = `fixture sintético: ${fixturePath} (cero datos reales)`;
}

const hoy = args.hoy || modelo.hoy;
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ""))) { console.error("tablero: --hoy debe ser YYYY-MM-DD"); process.exit(2); }
const alertaDias = Number(args.alerta ?? 7);
const saldarMes = args["saldar-en"] ?? null;
if (saldarMes && !/^\d{4}-\d{2}$/.test(saldarMes)) { console.error("tablero: --saldar-en debe ser AAAA-MM"); process.exit(2); }

// Los nombres sólo se leen con --db: el fixture es inventado y no toca ni el hogar ni el libro de esta copia.
let html = renderTablero(modelo, { hoy, alertaDias, montos: args.montos === true, saldarMes, personasConNombre: args.db ? personasDelHogar(undefined, args.db) : [] });

if (modoReal) {
  // El render hornea el aviso de fixture; en el camino real se reemplaza por el de datos
  // reales. Post-proceso del HTML, no del render: renderTablero queda intacto (§1 del encargo).
  const mockbar = '<div class="mockbar"><b>Fixture sintético</b> — todas las cifras son inventadas para juzgar la forma; ninguna sale de tu ledger.</div>';
  const mockbarReal = '<div class="mockbar"><b>Datos reales</b> — leídos del ledger en modo sólo-lectura; los paneles no verificados se quedan cerrados hasta estarlo (§3).</div>';
  const footer = '<footer>Fixture sintético · cero datos reales · sin red (ninguna referencia externa).<br>\nSe regenera con <code>node scripts/tablero.mjs --fixture tests/fixtures/tablero/modelo-sintetico.json</code>.</footer>';
  const footerReal = '<footer>Datos reales · sin red (ninguna referencia externa) · el ledger se leyó en modo sólo-lectura.<br>\nSe regenera con <code>node scripts/tablero.mjs --db &lt;ruta-del-ledger&gt;</code>.</footer>';
  if (!html.includes(mockbar) || !html.includes(footer)) {
    console.error("tablero: el aviso de fixture cambió de forma en el render — no post-proceso (reporta esto, no lo fuerces).");
    process.exit(2);
  }
  html = html.replace(mockbar, mockbarReal).replace(footer, footerReal);
}

const salida = args.salida || rutaHogar("output/tablero.html", join(HERE, ".."));
escribirEnHogarOSalir([resolve(salida)], "tablero.informe", "tablero", () => {
  mkdirSync(dirname(resolve(salida)), { recursive: true });
  writeFileSync(salida, html);
});

console.log(`tablero: escrito en ${salida}`);
console.log(`  ${fuente}`);
console.log(`  personas: ${(modelo.personas || []).join(", ") || "—"} · hoy ${hoy} · alerta ${alertaDias} día(s)`);

// La cobertura se reporta SIEMPRE en la terminal, igual que en la página: conteos y meses,
// jamás una cifra. Es el denominador de todo lo demás que este comando acaba de escribir.
{
  const d = declararCobertura({
    cobertura: modelo.cobertura || null,
    hasta: modelo.cobertura_hasta || null,
    legibilidadMedida: modelo.cobertura_legibilidad_medida === true,
  });
  if (d.conocida) {
    console.log(`  cobertura: ${d.cargados}/${d.exigibles} estados cargados (${pctTexto(d)}) · ${d.nCuentas} cuenta(s)` +
      `${d.meses ? ` · ${d.meses.desde}–${d.meses.hasta}` : ""} · ${d.enDisco} en disco · ${d.faltan} sin bajar`);
  } else {
    console.log(`  cobertura: CIEGA [${d.motivo}${coberturaMotivo ? ` · ${coberturaMotivo}` : ""}] — la página lo DICE, no lo calla`);
  }
}

if (modoReal) {
  // Conteos y veredictos de panel, jamás montos (§frontera de privacidad). Los campos se
  // agregan por nombre de campo (p.ej. tarjeta.tasa), no por valor.
  console.log(`  modelo: ${modelo.tarjetas.length} tarjeta(s) · ${modelo.prestamos.length} préstamo(s) · ${modelo.cuentas.length} cuenta(s) · ${modelo.gastos_fijos.length} gasto(s) fijo(s) · ${modelo.pendientes.length} evento(s)`);
  const estados = estadosDelModelo(modelo, hoy);
  const nombres = {
    "tablero:patrimonio": "patrimonio",
    "tablero:deuda-tarjetas": "deuda-tarjetas",
    "tablero:vida": "vida",
    "tablero:prestamos": "préstamos",
    "tablero:gestion-deuda": "gestión-deuda",
  };
  // La terminal dice lo MISMO que la hoja porque pregunta al MISMO juez (`estadoDeConfianza`).
  // Un `ABIERTO` sobre un panel cuyas entidades no existen era el verde vacuo del recibo 0168
  // leído desde acá: la hoja rendía `$0` y esta línea lo bendecía.
  for (const [salida, nombre] of Object.entries(nombres)) {
    const c = confianzaDePanel(estados, salida);
    const e = estadoDeConfianza(c);
    const entidad = Object.keys(DEPENDENCIAS[salida] || {}).join("+");
    if (e === "confiable") console.log(`  panel ${nombre}: ABIERTO`);
    else if (e === "sin-datos") console.log(`  panel ${nombre}: SIN DATOS — no hay ni una fila de ${entidad} que medir (un cero acá diría «no sé de nada», no «no hay nada»)`);
    else console.log(`  panel ${nombre}: CERRADO — faltan ${c.n_faltan} campo(s) [${[...new Set(c.faltan.map((f) => `${entidad}.${f.campo}`))].join(", ")}]`);
  }
  console.log("  panel gasto: CERRADO — rango no acordado (sale de una conversación, no del ledger)");
  const filas = modelo.tarjetas.map((t) => confianzaDePanel(estados, "tablero:tabla-tarjetas", { soloEtiquetas: [t.etiqueta] }));
  const abiertas = filas.filter((c) => estadoDeConfianza(c) === "confiable").length;
  console.log(`  panel tarjetas: ${abiertas}/${filas.length} fila(s) abierta(s), ${filas.length - abiertas} cerrada(s)`);
}
process.exit(0);
