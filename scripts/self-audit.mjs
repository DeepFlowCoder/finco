#!/usr/bin/env node
// self-audit — CLI of the self-audit harness (SPEC-finanzas§self-audit).
//
// Validates the receipts in `receipts/` and runs the gate's canary. Re-runs ONLY the
// deterministic `green` commands (test suites + the gate on tracked files), each identical
// command once per run even when several receipts cite it; demos with
// $vars/mktemp/SCRATCH/placeholders are judged by shape (skipped, never a false pass). A
// command citing a test deleted on purpose comes out «retirada», neither green nor red
// (`lib/pruebas-retiradas.mjs`). LEAK-SAFE report: categories and counts, plus each red
// command as its tracked receipt cites it, never a command's output. Exit 0 = all green;
// 1 = INVALID receipt / a red green command / broken canary; 2 = usage.
//
// Uso:
//   node scripts/self-audit.mjs [--no-reexec] [--receipt <archivo>]

import { readFileSync, readdirSync, existsSync, statSync, rmSync, globSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { parseReceipt, classifyReceipt, aplicarHerencia, splitCmd, classifyCommand, argumentosDeTest, repartirPruebas, summarize, runCanary, runCanaryNoRed } from "./lib/self-audit.mjs";
import { TODOS_LOS_HEREDADOS } from "./lib/recibos-heredados.mjs";
import { PRUEBAS_RETIRADAS } from "./lib/pruebas-retiradas.mjs";
import { intake } from "./lib/onboarding-intake.mjs";
import { auditarArchivos } from "./lib/onboarding-privacy.mjs";
import { veredictoSaldos } from "./lib/aserciones.mjs";
import { abrirLedgerLectura, movimientosFueraDeDetalle } from "./lib/ledger.mjs";
import { CLASIFICACION_NO_ESTABLECIDA } from "./lib/fuera-del-detalle.mjs";
import { evaluacionesDelLedger } from "./lib/pago-hecho-disco.mjs";
import { resumenDeMarcas } from "./lib/pago-hecho.mjs";
import { veredictoCanaryCargado, RUTA_FLUJO_CANARY, RUTA_FLUJO_SUITE, hechosDelFlujoCanary, veredictoFlujoCanary } from "./lib/canary-cargado.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { veredictoHooksPath } from "./lib/hooks-ruta.mjs";
import { auditarRegistro, motivosDeAlarma, NOMBRE_INICIO } from "./lib/registro-recibos.mjs";
import { insumosDeAuditoria } from "./lib/registro-disco.mjs";
import { borradoresCaducados, DIR_BORRADORES, BORRADOR_CADUCA_DIAS } from "./lib/formulario-nomina.mjs";
import { auditarCajas, pdfsBajo } from "./lib/cajas-pdf.mjs";
import { purgarCaducadas } from "./lib/asesor/propuestas-disco.mjs";
import { CADUCA_DIAS_PROPUESTA } from "./lib/asesor/propuestas.mjs";
import { leerDocumentosDeDisco } from "./lib/documentos-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { auditarVersiones } from "./lib/version-disco.mjs";
import { hogarCerrado, rutaHogar } from "./lib/hogar-unidad.mjs";
import { modosMasAnchos } from "./lib/permisos-hogar.mjs";
import { instalacionDe } from "./lib/instalaciones-hogar.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
// The job of THIS installation: a second household's canary has its own label (instalaciones-hogar.mjs).
const etiquetaDelCanary = () => { try { return instalacionDe(ROOT).etiquetas["self-audit"]; } catch { return null; } };
const require = createRequire(import.meta.url);

// Lanzado desde `node --test` (la prueba punta a punta de este CLI), el hijo heredaría
// NODE_TEST_CONTEXT y correría como subproceso de ese runner, que sale con exit 0 aunque una
// prueba falle: un verde falso.
const ENTORNO_DE_PRUEBAS = { ...process.env, NODE_NO_WARNINGS: "1" };
delete ENTORNO_DE_PRUEBAS.NODE_TEST_CONTEXT;

// LISTA BLANCA de banderas. Este parser ya rechazaba lo desconocido; la lista lo dice en
// voz alta y deja que el rechazo NOMBRE las válidas, igual que el resto de los CLI.
const BANDERAS = new Set(["no-reexec", "quiet", "receipt"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-reexec") out.noReexec = true;
    else if (a === "--quiet") out.quiet = true;
    else if (a === "--receipt") out.receipt = argv[++i];
    else if (a.startsWith("--")) { console.error(`self-audit: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    else { console.error(`self-audit: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

// La copia pública de finco no trae los recibos ni las specs del repo de donde salió (son la historia
// del hogar de quien las escribió): nace con `receipts/registro/INICIO`, que sólo guarda el número del
// que parte. En una copia, las secciones que juzgan esa historia (recibos heredados) salen OMITIDAS —omitido ≠ verde—
// y se siguen auditando los recibos propios, el registro y las versiones. Sin `receipts/` se omite todo lo de recibos.
const hayRegistro = existsSync(join(ROOT, "receipts"));
const esCopia = existsSync(join(ROOT, "receipts", "registro", NOMBRE_INICIO));
const hayRecibos = hayRegistro && !esCopia;
const OMITIDO = hayRegistro ? "omitido (copia sin la historia privada; omitido ≠ verde)" : "omitido (sin receipts/; omitido ≠ verde)";

function listarRecibos() {
  if (!hayRegistro) return [];
  const dir = join(ROOT, "receipts");
  return readdirSync(dir).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort().map((f) => join(dir, f));
}

// El exit de cada `node <args>` ya corrido en esta corrida. Varios recibos citan el mismo comando
// (la suite entera de `scripts/lib`, 16 veces) y correrlo de nuevo no dice nada que la primera
// corrida no dijera: es lo que llevaba el canary a pasar de 9 horas (recibo 0485). La llave es lo
// que se ejecuta, ya expandido y sin las retiradas, no el texto del recibo; se guarda el exit y no
// el veredicto, porque cada recibo lo juzga contra su propio esperado.
const exitPorComando = new Map();
function exitDe(args, env) {
  const llave = JSON.stringify(args);
  if (!exitPorComando.has(llave)) {
    let status = 0;
    try { execFileSync("node", args, { cwd: ROOT, stdio: "ignore", env }); }
    catch (e) { status = e.status; } // null si no arrancó o lo mató una señal: nunca es un esperado
    exitPorComando.set(llave, status);
  }
  return exitPorComando.get(llave);
}

const motivoDeExit = (status) => (status === null ? "no exit code: a signal stopped it or it did not start" : `exit ${status}`);

// Re-runs a deterministic command. Returns { resultado: 'pass' | 'fail' | 'retirada' | 'omitido', motivo }.
// A 'fail' carries `motivo`, built only from the exit code or the receipt's own paths: the command's
// output stays out of the report, because a test can print anything.
function reejecutar(comando, esperado) {
  const clase = classifyCommand(comando);
  if (clase === "reejecutable-test") {
    // El comodín se expande aquí y no en `node --test`: a un patrón que no casa nada le da exit 0
    // sin correr una prueba. Una ruta que ya no existe tampoco casa nada y sale rojo, el mismo
    // veredicto que da `node --test` a un archivo que no encuentra, salvo que se haya retirado a
    // propósito: entonces se corren las demás y el comando no puede salir verde, porque la
    // prueba retirada era parte de lo que el recibo afirmó.
    const { banderas, rutas } = argumentosDeTest(comando);
    const reparto = repartirPruebas(rutas.map((ruta) => [ruta, globSync(ruta, { cwd: ROOT })]), PRUEBAS_RETIRADAS);
    if (reparto.faltan.length > 0) return { resultado: "fail", motivo: `no test file matches ${reparto.faltan.join(" ")}` };
    if (reparto.correr.length === 0) return { resultado: "retirada" };
    const status = exitDe(["--test", ...banderas, ...reparto.correr], ENTORNO_DE_PRUEBAS);
    if (status !== 0) return { resultado: "fail", motivo: motivoDeExit(status) };
    return { resultado: reparto.retiradas.length > 0 ? "retirada" : "pass" };
  }
  if (clase === "reejecutable-gate-file") {
    const m = /privacy-gate\.mjs\s+(\S+)/.exec(comando);
    if (!m || !existsSync(join(ROOT, m[1]))) return { resultado: "omitido" };
    const expExit = /exit\s+(\d+)/.exec(esperado);
    const want = expExit ? Number(expExit[1]) : 0;
    const status = exitDe(["scripts/privacy-gate.mjs", m[1]], process.env);
    return status === want ? { resultado: "pass" } : { resultado: "fail", motivo: `${motivoDeExit(status)}, the receipt expects exit ${want}` };
  }
  return { resultado: "omitido" }; // forma-solo
}

const args = parseArgs(process.argv.slice(2));
const archivos = args.receipt ? [args.receipt] : listarRecibos();

const crudos = [];
for (const path of archivos) {
  const parsed = parseReceipt(readFileSync(path, "utf8"));
  const cls = classifyReceipt(parsed, basename(path).slice(0, 4));
  const comandos = [];
  if (cls.valido && !args.noReexec) {
    for (const raw of cls.comandos) {
      const { comando, esperado } = splitCmd(raw);
      const clase = classifyCommand(comando);
      comandos.push({ clase, comando, ...(clase === "forma-solo" ? { resultado: "omitido" } : reejecutar(comando, esperado)) });
    }
  } else if (cls.valido) {
    for (const raw of cls.comandos) comandos.push({ clase: classifyCommand(splitCmd(raw).comando), resultado: "omitido" });
  }
  crudos.push({ recibo: basename(path).slice(0, 4), valido: cls.valido, motivos: cls.motivos, comandos });
}

// Los recibos sin `green` parseable de las listas CERRADAS se cuentan aparte (recibos 0386 y 0482).
// En una copia no hay lista de heredados, pero sus recibos propios se siguen juzgando: `aplicarHerencia`
// con la lista vacía devuelve los resultados tal cual.
const herencia = aplicarHerencia(crudos, hayRecibos ? TODOS_LOS_HEREDADOS : [], { completo: hayRecibos && !args.receipt });
const resultados = herencia.resultados;
const resumen = summarize(resultados);
const canary = runCanary();

// Canary de NO-RED (§1d): ejerce el intake determinista REAL (guía trackeada + transcript
// sintético leak-safe) bajo `conRedEnvenenada`. VERDE = no tocó la red. Con
// FC_NORED_INJECT_RED se inyecta un workload que SÍ toca la red → el canary debe
// detectarlo y el harness debe salir exit 1 (rojo propagado al exit code, no solo al test).
const NORED_TRANSCRIPT = [
  "# canary sintético de no-red (§1d) — sin PII; ejerce el intake determinista bajo red envenenada",
  "participante[] = A (titular); B",
  "perfil.bancos[] = BANCO-A; BANCO-B",
].join("\n");
let guiaNoRed = null;
try {
  guiaNoRed = JSON.parse(readFileSync(join(ROOT, "onboarding", "guia.json"), "utf8"));
} catch {
  guiaNoRed = null; // guía ilegible → intake lanzará → canary NO-CONCLUYENTE (ALARMA)
}
// FC_NORED_INJECT_RED inyecta un workload que SÍ toca la red, por CANAL, para probar que
// cada superficie que (a) dice cubrir se detecta y propaga exit 1. Valores: fetch (default,
// incl. "1") | http | https | net | dns | tls. La superficie se llama DENTRO del veneno →
// lanza RED-PROHIBIDA antes de cualquier syscall real (sin red de verdad en la prueba).
const N = "node:"; // especificador por concatenación (no porta import literal de red)
function workloadInyectado(canal) {
  switch (canal) {
    case "http":  return () => { require(N + "http").request("http://127.0.0.1:1/x"); };
    case "https": return () => { require(N + "https").request("https://127.0.0.1:1/x"); };
    case "net":   return () => { require(N + "net").connect(1, "127.0.0.1"); };
    case "dns":   return () => { require(N + "dns").lookup("host.invalid", () => {}); };
    case "tls":   return () => { require(N + "tls").connect(1, "127.0.0.1"); };
    default:      return () => { globalThis.fetch("http://127.0.0.1/inject"); }; // "" | "1" | "fetch"
  }
}
const noRedWorkload = process.env.FC_NORED_INJECT_RED
  ? workloadInyectado(process.env.FC_NORED_INJECT_RED) // ROJO inyectado por canal: DEBE detectarse
  : () => { intake(NORED_TRANSCRIPT, guiaNoRed); };     // VERDE: intake determinista, sin red
// FC_NORED_FREEZE simula una superficie no-writable en ESTE runtime (congela http.get) → la
// cobertura de (a) queda incompleta → el harness debe salir exit 1 (no un OK con menos superficies).
if (process.env.FC_NORED_FREEZE) {
  try {
    const http = require(N + "http");
    Object.defineProperty(http, "get", { value: http.get, writable: false, configurable: true });
  } catch { /* ya congelada */ }
}
const noRed = runCanaryNoRed(noRedWorkload);

// (b) Auditoría estática §1b sobre `scripts/lib/onboarding-*.mjs` (autoritativa a nivel módulo),
// enganchada al harness periódico: una violación (import de red / especificador no-literal) es
// ALARMA. Reporta cuántos archivos audita vs. exime (allowlist del arnés) — leak-safe.
// §1(b) dice "scripts/lib/onboarding-*.mjs (o el CLI)". El glob viejo solo leía scripts/lib →
// los CLI de scripts/ quedaban INVISIBLES (reserva de FC-026). Ahora se auditan AMBOS dirs, con
// etiqueta repo-relativa (hay colisión de basename entre lib y CLI). Cero import de red pasa en silencio.
const entradasAudit = [];
for (const sub of ["scripts/lib", "scripts"]) {
  const dir = join(ROOT, sub);
  for (const f of readdirSync(dir)) {
    if (!/^onboarding-.*\.mjs$/.test(f) || f.includes(".test.")) continue;
    entradasAudit.push({ archivo: `${sub}/${f}`, codigo: readFileSync(join(dir, f), "utf8") });
  }
}
const audit = auditarArchivos(entradasAudit);

// --- Registro de recibos: el número de un recibo no puede duplicarse en silencio ---
// El guard primario es `receipts/registro/`: acuñar un número es crear el marcador `NNNN`, así
// que dos ramas que acuñan el MISMO número chocan con un `add/add` en el merge de git. Esto es
// la SEGUNDA capa — un conflicto se puede resolver mal (quedándose con uno y perdiendo el otro
// recibo) y el árbol fusionado quedaría incoherente. Acá se mira el árbol YA fusionado. Con
// `receipts/` pero sin `receipts/registro/` ⇒ ALARMA (fail-closed): un repo sin registro no está
// sano, está sin vigilar. Sin `receipts/` (la copia pública) la sección se omite. `insumosDeAuditoria` es el MISMO armado que usa `recibo.mjs`, no una copia.
const registroRecibos = hayRegistro
  ? auditarRegistro(insumosDeAuditoria(join(ROOT, "receipts")))
  : { ok: true, total: 0 };
let versiones;
// Las notas de versión se juzgan contra los recibos de cada tramo y contra las etiquetas de la
// historia privada: sin `receipts/` no hay contra qué auditarlas, y se dice en vez de acusarlas.
if (!hayRegistro) versiones = { ok: true, total: 0, motivos: [], avisos: [] };
else try { versiones = auditarVersiones(ROOT); }
catch { versiones = { ok: false, total: 0, motivos: ["versiones-no-consultables"], avisos: [] }; }

// --- SPEC-F1§A5: aserciones de saldo (chequeo OMITIBLE; omitido ≠ verde) ---
// Si existe el ledger en su ruta default, corre `verificar.mjs saldos` (solo lectura) y
// traduce su exit: 4 ⇒ ALARMA aserciones-rotas; 0 ⇒ pass; 3 ⇒ aviso sin-aserciones (no
// rompe: un repo recién clonado no está en rojo perpetuo). Sin ledger ⇒ omitido explícito.
// Closed household (its volume is not mounted): every check that reads or purges household data is skipped and says
// so. `rutaHogar` would throw there, and a throw is not a finding; nothing is created under the mount point.
const cerrado = hogarCerrado(ROOT);
const OMITIDO_CERRADO = "omitido: hogar cerrado";
const ledgerPath = cerrado ? null : rutaHogar(join("data", "base_datos", "ledger.sqlite"), ROOT);
let saldosExit;
const ledgerExiste = !cerrado && existsSync(ledgerPath);
if (ledgerExiste) {
  try {
    execFileSync("node", ["scripts/verificar.mjs", "saldos", "--db", ledgerPath], { cwd: ROOT, stdio: "ignore", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    saldosExit = 0;
  } catch (e) {
    saldosExit = e.status ?? -1;
  }
}
const saldos = veredictoSaldos({ existe: ledgerExiste, exit: saldosExit });

// --- SPEC-F2§D1: el CAJÓN APARTE, A LA VISTA (informativo; nunca rompe) ---
// Los renglones que el pie del banco no totaliza salen del CUADRE y se conservan. Un cajón que
// nadie mira nunca es un renglón perdido con más pasos: por eso el conteo sale acá, donde ya se
// mira todos los días. NO es una alarma — que existan es correcto; lo que sigue pendiente es
// saber QUÉ son los que el documento no declara. Los que SÍ declara ya se clasifican con la
// evidencia de su propia sección (recibo 0136) y por eso salen de este conteo: dejarlos adentro
// volvería el número una constante que nunca baja, o sea un indicador que no indica.
// El valor se importa del vocabulario, no se teclea: una copia acá se separa de la lista y este
// filtro empezaría a contar otra cosa sin que nada se queje.
// SÓLO LECTURA: abre el ledger sin migrar y la lib devuelve [] si la tabla no existe.
let cajonSinClasificar = null; // null = omitido (sin ledger); número = medido
if (ledgerExiste) {
  try {
    const db = abrirLedgerLectura(ledgerPath);
    cajonSinClasificar = movimientosFueraDeDetalle(db)
      .filter((f) => f.clasificacion === CLASIFICACION_NO_ESTABLECIDA).length;
    db.close();
  } catch { cajonSinClasificar = null; }
}

// --- SPEC-finanzas§pago-hecho: las marcas «ya lo pagué» que NO casan con el documento (informativo) ---
// Monto distinto, no encontrado, ambiguo: son una PREGUNTA para el capitán, no un instrumento roto,
// así que se CUENTAN y no ponen ALARMA. Leak-safe: conteos por estado, ni un monto ni una etiqueta.
let alertasDePago = null; // null = omitido (sin ledger); objeto = medido
if (ledgerExiste) {
  try {
    const db = abrirLedgerLectura(ledgerPath);
    alertasDePago = resumenDeMarcas(evaluacionesDelLedger(db));
    db.close();
  } catch { alertasDePago = null; }
}

// --- SPEC-finanzas§documentos-2: documentos SIN LEER y pólizas VENCIDAS (informativo; nunca rompe) ---
// El registro de pólizas y contratos se mira acá todos los días, con el MISMO armado que
// `sh ops/documentos.sh` y el checklist. No es una alarma: una póliza vencida es una pregunta para
// el capitán, no un instrumento roto. Leak-safe: conteos; ni un nombre de archivo ni una etiqueta.
let documentosRegistro = null; // null = omitido (sin ledger); objeto = medido
if (ledgerExiste) {
  try {
    const d = leerDocumentosDeDisco({ raiz: rutaHogar(join("data", "documentos"), ROOT), dbPath: ledgerPath, hoy: hoyLocal() });
    documentosRegistro = d.ledger ? d.resumen : null;
  } catch { documentosRegistro = null; }
}

// --- SPEC-finanzas§self-audit: is the periodic canary alive? ---
// With a development folder (receipts and history), the periodic run is the launchd job of that folder.
// The tracked plist is not installed by itself, and a plist that was never loaded produces silence that
// reads as health. This check makes ANY run (manual or scheduled) report whether the job is loaded:
// launchd exists and the job is NOT loaded means ALARM. Without launchd (non-macOS) it is skipped
// (skipped is not green). The verdict is pure (`veredictoCanaryCargado`); the `launchctl print` (I/O) lives here.
// WITHOUT a development folder (the public copy) there is no job of its own to load: the periodic run is the
// GitHub Actions flow (`.github/workflows/canary.yml`), and that is what is required (`veredictoFlujoCanary`).
// A launchd job loaded from ANOTHER checkout proves nothing about this copy, so it does not count here.
let canaryCargado;
let hechosFlujo = null;
if (hayRecibos) {
  let launchctlDisponible = false;
  let cargado = false;
  let sinIdentificar = false;
  try {
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    if (uid == null) throw Object.assign(new Error("sin uid"), { code: "ENOENT" });
    // Which installation this is could not be told: no label is invented for launchd to miss, the alarm names the cause.
    const etiqueta = etiquetaDelCanary();
    if (etiqueta === null) throw Object.assign(new Error("instalacion-sin-identificar"), { code: "INSTALACION" });
    execFileSync("launchctl", ["print", `gui/${uid}/${etiqueta}`], { stdio: "ignore" });
    launchctlDisponible = true;
    cargado = true;
  } catch (e) {
    if (e.code === "ENOENT") {
      launchctlDisponible = false; // no hay launchctl → no-macOS → omitido
    } else {
      launchctlDisponible = true; // launchctl respondió con exit ≠ 0 ⇒ job no cargado
      cargado = false;
      sinIdentificar = e.code === "INSTALACION";
    }
  }
  canaryCargado = { ...veredictoCanaryCargado({ launchctlDisponible, cargado }), sinIdentificar };
} else {
  const leerFlujo = (ruta) => (existsSync(join(ROOT, ruta)) ? readFileSync(join(ROOT, ruta), "utf8") : null);
  hechosFlujo = hechosDelFlujoCanary(leerFlujo(RUTA_FLUJO_CANARY), leerFlujo(RUTA_FLUJO_SUITE));
  canaryCargado = veredictoFlujoCanary(hechosFlujo);
}

// --- Does this clone run the repository's git hooks? (`core.hooksPath` absolute: AGENTS.md, «This is the public home») ---
// Read with git itself so every config layer counts; a folder that is not a clone (an installed copy) is skipped.
const hayGit = existsSync(join(ROOT, ".git"));
let hooksPath = null;
if (hayGit) {
  try {
    hooksPath = execFileSync("git", ["-C", ROOT, "config", "--type=path", "--get", "core.hooksPath"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    hooksPath = null; // exit 1 = unset
  }
}
const hayGancho = !!hooksPath && existsSync(join(hooksPath, "pre-push"));
const hooks = veredictoHooksPath({ hooksPath, enCI: process.env.GITHUB_ACTIONS === "true" || process.env.CI === "true", hayGit, hayGancho });

// --- SPEC-PL§N1: los borradores del formulario CADUCAN, y ésta es la mano que corre sola ---
// El formulario de nómina guarda lo tecleado on-device para que una interrupción no cueste el
// formulario entero, y ese archivo lleva el sueldo de una persona en claro. "Se borra la
// próxima vez que abras el formulario" es una regla que se puede no cumplir nunca — y un
// borrador que se queda ahí para siempre es peor que perder el formulario. El canary diario es
// el único mecanismo del repo que corre sin el capitán, así que el borrado vive acá.
// El veredicto es PURO (`borradoresCaducados`); acá sólo se ejecuta y se reporta.
// LEAK-SAFE: conteos. Ni un nombre de archivo (son nombres de persona), ni un valor.
const dirBorradores = cerrado ? null : rutaHogar(DIR_BORRADORES, ROOT);
const borradores = { vivos: 0, purgados: 0, fallidos: 0 };
if (!cerrado && existsSync(dirBorradores)) {
  const entradas = [];
  for (const f of readdirSync(dirBorradores)) {
    if (!f.endsWith(".json")) continue;
    try { entradas.push({ archivo: join(dirBorradores, f), modificado_en: statSync(join(dirBorradores, f)).mtimeMs }); } catch { /* desapareció */ }
  }
  const v = borradoresCaducados(entradas, Date.now());
  borradores.vivos = v.vivos.length;
  for (const e of v.caducados) {
    try { rmSync(e.archivo, { force: true }); borradores.purgados++; } catch { borradores.fallidos++; }
  }
}

// --- SPEC-finanzas§asesor-A8.5: las propuestas de la entrevista CADUCAN a los 7 días ---
// Misma mano que los borradores: el canary es lo único que corre sin el capitán. Sólo se purgan
// las CADUCADAS (una pendiente que espera su extensión no caduca; una aplicada o descartada se
// queda). Una que no se pudo borrar rompe, igual que un borrador. LEAK-SAFE: conteos.
let propuestasAsesor;
if (cerrado) propuestasAsesor = { vivas: 0, purgadas: 0, fallidas: 0, ilegibles: 0 };
else try { propuestasAsesor = purgarCaducadas({ ahora: new Date() }); }
catch { propuestasAsesor = { vivas: 0, purgadas: 0, fallidas: 1, ilegibles: 0 }; }

// Un caducado que NO se pudo borrar rompe: la regla de caducidad es lo único que impide que el
// sueldo de alguien se quede en claro para siempre, y una regla que falla en silencio no es regla.
// Guarda del marco de coordenadas: sólo metadatos (`pdfinfo -box`) y conteos. No entra al lector.
const dirEstados = cerrado ? null : rutaHogar(join("data", "estados_cuenta"), ROOT);
const cajasPdf = !cerrado && existsSync(dirEstados) ? auditarCajas(pdfsBajo(dirEstados)) : null;

// --- FINC-50: the household's folders are 0700 and its files 0600. LEAK-SAFE: counts per top folder, never a file name. ---
let permisos;
try {
  const anchos = modosMasAnchos(ROOT);
  const porCarpeta = {};
  for (const a of anchos) { const c = a.ruta.split("/")[0]; porCarpeta[c] = (porCarpeta[c] || 0) + 1; }
  permisos = { ok: anchos.length === 0, anchos: anchos.length, porCarpeta };
} catch { permisos = { ok: false, anchos: 0, porCarpeta: {}, ilegible: true }; }

const ok = permisos.ok && versiones.ok && herencia.ok && resumen.invalidos === 0 && resumen.reejec_fail === 0 && canary.pass && noRed.pass && audit.ok && registroRecibos.ok && !saldos.rompe && !canaryCargado.rompe && !hooks.rompe && borradores.fallidos === 0 && propuestasAsesor.fallidas === 0 && (cajasPdf == null || cajasPdf.ok);

// --- Reporte leak-safe. En --quiet: en éxito solo el resumen; en fallo, detalles.
const quiet = !!args.quiet;
console.log(!hayRegistro ? `self-audit: recibos → ${OMITIDO}` : `self-audit: ${resumen.total} recibos — ${resumen.validos} válidos, ${resumen.invalidos} inválidos, ${resumen.heredados} heredados`);
for (const r of resultados) {
  if (r.heredado) {
    if (!quiet) console.log(`  ${r.recibo}: heredado — green sin comando parseable (no re-ejecutable, no cuenta como verificado)`);
    continue;
  }
  const rc = r.comandos.reduce((a, c) => { a[c.resultado] = (a[c.resultado] || 0) + 1; return a; }, {});
  const problema = !r.valido || rc.fail;
  if (quiet && !problema) continue; // en quiet solo se listan los problemáticos
  const det = r.valido
    ? `verde=${rc.pass || 0} omitido=${rc.omitido || 0}${rc.retirada ? ` retirada=${rc.retirada}` : ""}${rc.fail ? ` FALLA=${rc.fail}` : ""}`
    : `INVALID [${r.motivos.join(",")}]`;
  console.log(`  ${r.recibo}: ${r.valido ? "válido" : "INVALID"} — ${det}`);
  // The canary issue carries this log's tail, so it names what to run again without reproducing the whole audit.
  for (const c of r.comandos) if (c.resultado === "fail") console.log(`    red: ${c.comando.replace(/\s+/g, " ")} (${c.motivo})`);
}
console.log(
  `self-audit: recibos heredados (recibos 0386 y 0482) → ${!hayRecibos ? OMITIDO : herencia.ok ? "OK" : "ALARMA"} ` +
    `${!hayRecibos ? "" : `(${herencia.heredados} de ${TODOS_LOS_HEREDADOS.length} en las listas cerradas; green sin comando parseable, no cuentan como verificados` +
    `${herencia.sobrantes.length ? `; ya parsean, quítalos de la lista: ${herencia.sobrantes.join(", ")}` : ""}` +
    `${herencia.ausentes.length ? `; sin recibo: ${herencia.ausentes.join(", ")}` : ""})`}`,
);
console.log(
  `self-audit: re-ejecución green → ${resumen.reejec_pass} verde, ${resumen.reejec_fail} rojo, ${resumen.reejec_omitido} omitido (forma-solo)` +
    `${resumen.reejec_retirada ? `, ${resumen.reejec_retirada} con una prueba retirada (no cuentan como verificados)` : ""}`,
);
console.log(
  `self-audit: canary del gate → ${canary.pass ? "OK" : "ALARMA"} ` +
    `(${canary.positivos} positivos, ${canary.negativos} negativos${canary.pass ? "" : `; fallas: ${canary.fallas.map((f) => `${f.canary}:${f.tipo}`).join(", ")}`})`,
);
console.log(
  `self-audit: canary de no-red (onboarding §1d) → ${noRed.pass ? "OK" : "ALARMA"} ` +
    `(${noRed.envenenadas}/${noRed.intentadas} superficies envenenadas; tocoRed=${noRed.tocoRed}` +
    `${noRed.coberturaCompleta ? "" : "; COBERTURA INCOMPLETA"}${noRed.error ? `; ${noRed.error}` : ""})`,
);
console.log(
  `self-audit: audit de imports (§1b) → ${audit.ok ? "OK" : "ALARMA"} ` +
    `(${audit.auditados} auditados, ${audit.exentos.length} exentos [${audit.exentos.join(", ")}]` +
    `${audit.ok ? "" : `; violaciones: ${audit.violaciones.map((v) => `${v.archivo}:${v.categorias.join("/")}`).join(", ")}`})`,
);
console.log(
  `self-audit: registro de recibos → ${!hayRegistro ? "omitido (sin receipts/; omitido ≠ verde)" : registroRecibos.ok ? "OK" : "ALARMA"} ` +
    `${!hayRegistro ? "" : `(${registroRecibos.total} números acuñados` +
    `${registroRecibos.ok ? "" : `; ${motivosDeAlarma(registroRecibos).join("; ")}`})`}`,
);
console.log(`self-audit: permisos del hogar → ${permisos.ok ? "OK" : "ALARMA"} (${permisos.ilegible ? "no se pudo leer" : `${permisos.anchos} entradas más abiertas que 0700/0600${permisos.anchos ? `: ${Object.entries(permisos.porCarpeta).map(([c, n]) => `${c} ${n}`).join(", ")}; la app las cierra al arrancar` : ""}`})`);
console.log(!hayRegistro ? `self-audit: versiones → omitido (sin receipts/; omitido ≠ verde)` : `self-audit: versiones → ${versiones.ok ? "OK" : "ALARMA"} (${versiones.total} notas${versiones.motivos.length ? `; ${versiones.motivos.join(", ")}` : ""}${versiones.avisos.length ? `; aviso: ${versiones.avisos.join(", ")}` : ""})`);
console.log(
  cerrado ? `self-audit: borradores de formulario (§N1) → ${OMITIDO_CERRADO}` :
  `self-audit: borradores de formulario (§N1) → ${borradores.fallidos ? "ALARMA" : "OK"} ` +
    `(${borradores.vivos} vivos, ${borradores.purgados} purgados por caducidad >${BORRADOR_CADUCA_DIAS}d` +
    `${borradores.fallidos ? `, ${borradores.fallidos} NO se pudieron borrar` : ""})`,
);
console.log(
  cerrado ? `self-audit: propuestas del asesor (§asesor-A8.5) → ${OMITIDO_CERRADO}` :
  `self-audit: propuestas del asesor (§asesor-A8.5) → ${propuestasAsesor.fallidas ? "ALARMA" : "OK"} ` +
    `(${propuestasAsesor.vivas} vivas, ${propuestasAsesor.purgadas} purgadas por caducidad >${CADUCA_DIAS_PROPUESTA}d` +
    `${propuestasAsesor.ilegibles ? `, ${propuestasAsesor.ilegibles} ilegibles (no se borran)` : ""}` +
    `${propuestasAsesor.fallidas ? `, ${propuestasAsesor.fallidas} NO se pudieron borrar` : ""})`,
);
console.log(
  `self-audit: aserciones de saldo (§F1) → ${
    cerrado ? OMITIDO_CERRADO
    : saldos.estado === "pass" ? "OK"
    : saldos.estado === "rotas" ? "ALARMA [aserciones-rotas]"
    : saldos.estado === "aviso" ? "aviso: sin-aserciones (el pasado no está vigilado aún)"
    : saldos.estado === "error" ? `ALARMA [error exit=${saldosExit}]`
    : "omitido (sin ledger en ruta default; omitido ≠ verde)"
  }`,
);
console.log(
  `self-audit: renglones fuera del detalle, sin clasificar (§D1) → ${
    cajonSinClasificar == null
      ? (cerrado ? OMITIDO_CERRADO : "omitido (sin ledger en ruta default; omitido ≠ verde)")
      : `${cajonSinClasificar} en el cajón (no es una alarma: están conservados; lo pendiente es saber qué son)`
  }`,
);
console.log(
  `self-audit: pagos marcados que no casan con el documento (§pago-hecho) → ${
    alertasDePago == null
      ? (cerrado ? OMITIDO_CERRADO : "omitido (sin ledger en ruta default; omitido ≠ verde)")
      : `${alertasDePago.alertas.length} de ${alertasDePago.vivas} marca(s) viva(s)` +
        ` (monto distinto ${alertasDePago.por_estado["monto-distinto"]} · no encontrado ${alertasDePago.por_estado["no-encontrado"]}` +
        ` · ambiguo ${alertasDePago.por_estado.ambiguo}) — no es una alarma: es una pregunta; míralas con sh ops/pagos.sh pagos`
  }`,
);
console.log(
  `self-audit: documentos sin leer y pólizas vencidas (§documentos) → ${
    documentosRegistro == null
      ? (cerrado ? OMITIDO_CERRADO : "omitido (sin ledger en ruta default; omitido ≠ verde)")
      : `${documentosRegistro.sinLeer} sin leer de ${documentosRegistro.registrados} registrado(s)` +
        ` · pólizas vencidas ${documentosRegistro.polizasVencidas} · por vencer ${documentosRegistro.polizasPorVencer}` +
        ` · sin vigencia leída ${documentosRegistro.polizasSinVigencia} · en la bandeja ${documentosRegistro.bandeja}` +
        ` — no es una alarma: míralos con sh ops/documentos.sh`
  }`,
);
console.log(
  hayRecibos
    ? `self-audit: canary cargado en launchd (§self-audit) → ${
      canaryCargado.estado === "ok" ? "OK (job cargado)"
      : canaryCargado.estado === "alarma" ? (canaryCargado.sinIdentificar ? "ALARMA [instalacion-sin-identificar: la lista de instalaciones de esta Mac no dice qué hogar es esta carpeta]" : "ALARMA [canary-no-cargado]")
      : "omitido (sin launchd; omitido ≠ verde)"
    }`
    : `self-audit: canary on GitHub Actions (${RUTA_FLUJO_CANARY}) → ${
      canaryCargado.estado === "ok" ? "OK (schedule, manual dispatch, Node 26, no secrets, the suite's system packages)"
      : `ALARMA [incomplete canary flow: missing ${canaryCargado.faltan.join(", ")}${
        hechosFlujo.paquetesQueFaltan.length ? `; ${RUTA_FLUJO_SUITE} installs ${hechosFlujo.paquetesQueFaltan.join(" ")} and the canary does not` : ""}]`
    }`,
);
console.log(
  `self-audit: git hooks (core.hooksPath absolute, with a pre-push hook) → ${hooks.estado === "ok" ? "OK" : hooks.estado === "alarma" ? `ALARMA [hooks-path: ${hooks.motivo}; run git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks" from the main checkout]` : `omitido (${hooks.motivo}; omitido ≠ verde)`}`,
);
console.log(
  `self-audit: cajas PDF → ${cajasPdf == null ? (cerrado ? OMITIDO_CERRADO : "omitido (sin directorio de estados; omitido ≠ verde)") :
    `${cajasPdf.ok ? "OK" : "ALARMA [cropbox-distinta]"} (${cajasPdf.total} PDF; ${cajasPdf.iguales} iguales, ` +
    `${cajasPdf.distintas} distintas, ${cajasPdf.sinCaja} sin caja, ${cajasPdf.ilegibles} ilegibles)`}`,
);
console.log("  (leak-safe: categories, counts and each red command as its tracked receipt cites it; never a value or a command's output)");

process.exit(ok ? 0 : 1);
