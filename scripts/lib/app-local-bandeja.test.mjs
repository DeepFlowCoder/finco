// P4 «Bandeja y carga» (SPEC-app-local§2, §3, §4, §11; PR 6, recibo 0339; la pantalla clara, recibo
// 0429), con los hijos REALES: `ordenar-estados --json` mueve, `cargar plan --json` resuelve y
// `ingesta-pdf` decide quién entra. Lo que sólo se mide por HTTP (cookie, CSP) está en `ops-app.test.mjs`.
//
// Material SINTÉTICO: un árbol de descarte con estados FABRICADOS desde `tests/fixtures/pdf-estado/`
// (el `bbva` que cuadra, uno que no cuadra, y un `santander-débito` de IMAGEN) y un ledger VACÍO de /tmp.
// Ningún test lee `data/`. El OCR no se corre: la ingesta de un documento de imagen la contesta un
// DOBLE (`conOcrFingido`) que sólo dice lo que diría `ingesta-pdf`; la línea que recibe sí es la real.
//
// FIC-99 (elección «juntar» del plan de FIC-48, que precisa I4 del recibo 0392): la bandeja ya no es la
// pantalla `/bandeja`; su lista y sus actos viven en «Tus estados de cuenta» (`/estados`), con las MISMAS
// palabras y los mismos actos de simular y guardar. `GET /bandeja` sólo redirige.
//
// Correr: node --test scripts/lib/app-local-bandeja.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { manejar } from "./app-local/app.mjs";
import { RUTAS, VIAS_DE_CARGA_APP, validarEstado, LISTA_DE_LA_BANDEJA } from "./app-local/contrato.mjs";
import { correr } from "./verificar-receptor.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { acuseDeIngesta } from "./acuse-ingesta.mjs";
import { ordenar } from "./acciones/ordenar.mjs";
import { cargar, argumentosDeIngesta, VIAS_DE_CARGA } from "./acciones/cargar.mjs";
import { VIAS } from "./plan-de-carga.mjs";
import { filasDeCarga, ESTADOS_DE_FILA } from "./filas-de-carga.mjs";
import { VERIFICACIONES_DE_INGESTA } from "./acuse-ingesta.mjs";
import { ESTADOS_DE_FILA_APP, VERIFICACIONES_APP } from "./app-local/contrato.mjs";
import { glosaDePendiente } from "./clasificar-estado.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { pdfConTextoOculto } from "../../tests/herramientas/pdf-texto-oculto.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIX = join(ROOT, "tests", "fixtures", "pdf-estado");
const BBVA = readFileSync(join(FIX, "estado-bbva-sintetico.xhtml"), "utf8");
// La razón social que el clasificador busca, puesta arriba de la página: así el PDF se clasifica por
// su CONTENIDO (el nombre del archivo no dice el banco).
const conRazonSocial = (x) => x.replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}
    <word xMin="24.000000" yMin="40.000000" xMax="50.000000" yMax="49.000000">BBVA</word>
    <word xMin="56.000000" yMin="40.000000" xMax="90.000000" yMax="49.000000">Mexico</word>`);
/** Un estado bbva de ese mes (el token de fecha cambia los bytes); `noCuadra` declara otro total. */
const bbva = (tok, { noCuadra = false, marcado = false } = {}) => {
  let x = BBVA.replace(/ENE-2026/g, tok);
  if (noCuadra) x = x.replace(">150.00<", ">175.00<");
  if (marcado) x = conRazonSocial(x);
  return pdfDeTexto(parseFixture(x));
};
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

/** Los archivos de un árbol con su huella: lo que un viaje movió, comparable entre dos árboles. */
function foto(dir) {
  const out = [];
  const caminar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) caminar(p);
      else out.push(`${relative(dir, p)} ${sha(p)}`);
    }
  };
  caminar(dir);
  return out.sort();
}

/** Una bandeja sintética: un bbva por contenido (que choca de nombre), uno por nombre, uno que se queda. */
function sembrarBandeja(estados) {
  mkdirSync(join(estados, "_bandeja"), { recursive: true });
  mkdirSync(join(estados, "bbva"), { recursive: true });
  writeFileSync(join(estados, "_bandeja", "bbva-2026-01.pdf"), bbva("ENE-2026", { marcado: true }));
  writeFileSync(join(estados, "bbva", "bbva-2026-01.pdf"), bbva("ENE-2026", { marcado: true }));
  writeFileSync(join(estados, "_bandeja", "captacion-2026-03.pdf"), bbva("MAR-2026"));
  writeFileSync(join(estados, "_bandeja", "raro-2026-02.pdf"), bbva("FEB-2026"));
}

/** Un mundo de descarte: raíz con estados, ledger de /tmp (nace en la primera ingesta), y la app. */
function mundo({ bandeja = false, carga = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "app-bandeja-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  mkdirSync(join(estados, "_bandeja"), { recursive: true });
  if (bandeja) sembrarBandeja(estados);
  if (carga) {
    mkdirSync(join(estados, "bbva"), { recursive: true });
    writeFileSync(join(estados, "bbva", "2025-11.pdf"), bbva("NOV-2025"));
    writeFileSync(join(estados, "bbva", "2025-12.pdf"), bbva("DIC-2025"));
    writeFileSync(join(estados, "bbva", "2026-02.pdf"), bbva("FEB-2026", { noCuadra: true }));
    // Uno de IMAGEN: el plan lo ofrece SÓLO por OCR.
    const carpeta = join(estados, "_cuentas", "santander");
    mkdirSync(carpeta, { recursive: true });
    const r = spawnSync(process.execPath, [join(ROOT, "tests", "herramientas", "fixture-a-pdf.mjs"), join(FIX, "estado-santander-debito-sintetico.xhtml"), join(carpeta, "2026-03.pdf"), "--imagen"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  // Un libro VACÍO y migrado: la app no abre sin libro, y el plan arranca con nada cargado.
  const db = join(dir, "ledger.sqlite");
  const h = openLedger(db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  const llamadas = [];
  const ejecutar = (args, opciones) => { llamadas.push(args.map(String)); return correr(args, args[0]?.endsWith("ordenar-estados.mjs") ? { ...opciones, cwd: CWD_DE_PRUEBA } : opciones); };
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") },
    raiz, hoy: "2026-10-27", apagar: () => {}, ejecutar,
  };
  const pedir = (metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx });
  return { dir, raiz, estados, db, ctx, pedir, llamadas, ejecutar, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

function enLedger(db) {
  if (!existsSync(db)) return { estados: [], filas: 0 };
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return {
      estados: h.prepare("SELECT institucion, periodo FROM estado_cuenta ORDER BY institucion, periodo").all().map((x) => `${x.institucion} ${x.periodo}`),
      filas: h.prepare("SELECT COUNT(*) n FROM transaccion").get().n,
    };
  } finally { h.close(); }
}

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action: action.replace(/#bandeja$/, ""), ancla: action.endsWith("#bandeja"), dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
    botones: [...dentro.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, t]) => t.trim()),
  }));
}
const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));
const enviar = (m, form, extra = {}) => m.pedir("POST", form.action, { cuerpo: { ...form.ocultos, ...extra } });

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 1 · `ordenar-estados --json` y su acto
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const CLI_ORDENAR = join(ROOT, "scripts", "ordenar-estados.mjs");
const ordenarCli = (args) => spawnSync(process.execPath, [CLI_ORDENAR, ...args], { cwd: CWD_DE_PRUEBA, encoding: "utf8" });

test("§P4-1 · `ordenar-estados --json`: UNA línea con clasificados, pendientes y movidos, y el MISMO árbol que la terminal", () => {
  const a = mundo({ bandeja: true });
  const b = mundo({ bandeja: true });
  try {
    const seco = ordenarCli(["--json", "--dry-run", "--raiz", a.estados]);
    assert.equal(seco.status, 1, "quedan pendientes: sale 1, como sin --json");
    const lineas = seco.stdout.trim().split("\n");
    assert.equal(lineas.length, 1, "stdout es UNA línea JSON y nada más");
    const d = JSON.parse(lineas[0]);
    assert.equal(d.version, 1);
    assert.equal(d.ok, true);
    assert.equal(d.dry_run, true);
    assert.equal(d.movidos, 0);
    assert.deepEqual(d.clasificados.map((c) => [c.archivo, c.destino, c.nombre, c.perfil, c.via, c.periodo]), [
      ["bbva-2026-01.pdf", "bbva", "bbva-2026-01 (2).pdf", "bbva", "texto", "2026-01"],
      ["captacion-2026-03.pdf", "_cuentas/santander/captacion", "captacion-2026-03.pdf", "santander-débito", "nombre", "2026-03"],
    ]);
    assert.deepEqual(d.pendientes, [{ archivo: "raro-2026-02.pdf", motivo: "sin-marcador", candidatos: [] }]);
    // Ni una línea del documento: sólo nombres, carpetas, perfiles y motivos.
    for (const pieza of ["Adeudo", "1,000.00", "150.00", "TOTAL"]) assert.ok(!seco.stdout.includes(pieza), `el acuse trae «${pieza}»`);

    // El viaje de verdad: el árbol que deja `--json` es el MISMO que deja la terminal.
    const antes = foto(a.estados);
    const conJson = ordenarCli(["--json", "--raiz", a.estados]);
    const sinJson = ordenarCli(["--raiz", b.estados]);
    assert.equal(JSON.parse(conJson.stdout).movidos, 2);
    assert.notDeepEqual(foto(a.estados), antes, "no movió nada");
    assert.deepEqual(foto(a.estados), foto(b.estados));
    assert.ok(!sinJson.stdout.trim().startsWith("{"), "sin --json la salida sigue siendo la de la terminal");
    assert.match(sinJson.stdout, /^ordenar-estados: 3 PDF\(s\) en la bandeja · 2 clasificado\(s\)/);
    assert.match(sinJson.stdout, new RegExp(`raro-2026-02\\.pdf: ${glosaDePendiente({ motivo: "sin-marcador" })}`), "la glosa de la terminal es la tabla compartida");
  } finally { a.cerrar(); b.cerrar(); }
});

test("§P4-2 · `--json` niega lo que no es suyo como DATO: con --separar, sin bandeja y una bandera desconocida", () => {
  const m = mundo();
  try {
    for (const [args, motivo] of [
      [["--json", "--separar", "--raiz", m.estados], "json-con-separar"],
      [["--json", "--raiz", join(m.dir, "no-existe")], "sin-bandeja"],
      [["--json", "--bd", "x"], "bandera-desconocida"],
    ]) {
      const r = ordenarCli(args);
      assert.equal(r.status, 2, args.join(" "));
      assert.deepEqual(JSON.parse(r.stdout), { version: 1, ok: false, motivo });
      assert.ok(r.stderr.length > 0, "también lo dice por stderr");
    }
    const vacia = JSON.parse(ordenarCli(["--json", "--raiz", m.estados]).stdout);
    assert.deepEqual(vacia, { version: 1, ok: true, dry_run: false, pdftotext: null, total: 0, clasificados: [], pendientes: [], movidos: 0 });
  } finally { m.cerrar(); }
});

test("§P4-3 · el acto `ordenar`: simular no mueve; un token ajeno o un PDF cambiado no mueven; el bueno deja el árbol de la terminal", async () => {
  const a = mundo({ bandeja: true });
  const b = mundo({ bandeja: true });
  try {
    const entrada = { raiz: a.raiz };
    const antes = foto(a.estados);
    const plan = await ordenar.simular(entrada, a.ejecutar);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.match(plan.token, /^[0-9a-f]{64}$/);
    assert.deepEqual(foto(a.estados), antes, "simular movió algo");
    assert.equal(plan.dato.pendientes[0].glosa, glosaDePendiente({ motivo: "sin-marcador" }));

    assert.equal((await ordenar.aplicar(plan, { token: "0".repeat(64) }, a.ejecutar)).motivo, "simulacion-caducada");
    // Un PDF de la bandeja cambia DESPUÉS de simular: lo visto ya no es lo que hay.
    const cambiado = join(a.estados, "_bandeja", "captacion-2026-03.pdf");
    const bytes = readFileSync(cambiado);
    writeFileSync(cambiado, Buffer.concat([bytes, Buffer.from("\n")]));
    assert.equal((await ordenar.aplicar(plan, { token: plan.token }, a.ejecutar)).motivo, "simulacion-caducada");
    writeFileSync(cambiado, bytes);
    assert.deepEqual(foto(a.estados), antes, "una negativa movió algo");

    const acuse = await ordenar.aplicar(plan, { token: plan.token }, a.ejecutar);
    assert.equal(acuse.ok, true, JSON.stringify(acuse));
    assert.equal(acuse.acuse.movidos, 2);
    // IDENTIDAD terminal↔acto: los mismos archivos, en las mismas carpetas, con los mismos bytes.
    ordenarCli(["--raiz", b.estados]);
    assert.deepEqual(foto(a.estados), foto(b.estados));
    // Lo que el acto le pidió al hijo es la línea de `ops/ordenar.sh`, más `--json`.
    assert.ok(a.llamadas.every((x) => x[0] === CLI_ORDENAR && x.includes("--json")));
    // Con la bandeja ya sin nada que mover, no hay plan (ni botón).
    assert.equal((await ordenar.simular(entrada, a.ejecutar)).motivo, "nada-que-mover");
  } finally { a.cerrar(); b.cerrar(); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 2 · el acuse de una ingesta: UNA función, la misma del `sed` que reemplaza
// ─────────────────────────────────────────────────────────────────────────────────────────────────

// El `sed` que vivía en `ops/cargar.sh` (main antes del PR 6), copiado tal cual para comparar.
const SED_FILAS = String.raw`sed -n 's/.*filas_nuevas=\([0-9]*\).*/\1/p' | head -n 1`;
const SED_MOTIVO = String.raw`sed -n -e 's/.*RECHAZADO — \[\([a-z0-9-]*\)\].*/\1/p' -e 's/.*ABORTA — \[\([a-z0-9-]*\)\].*/\1/p' | head -n 1`;
const porSed = (texto, programa) => spawnSync("sh", ["-c", `printf '%s\\n' "$T" | ${programa}`], { encoding: "utf8", env: { ...process.env, T: texto } }).stdout.replace(/\n$/, "");

test("§P4-4 · `acuseDeIngesta` dice lo MISMO que el `sed` de la terminal, y `ops/cargar.sh` ya no lo tiene", () => {
  const casos = [
    ["ingesta-pdf: INGERIDO — institucion=bbva periodo=2026-01 perfil=bbva filas_nuevas=3 filas_estado=3", 0],
    ["ruido\nlinea filas_nuevas=7 x filas_nuevas=12\notra filas_nuevas=9", 0],
    ["ingesta-pdf: INGERIDO sin conteo", 0],
    ["ingesta-pdf: INGERIDO filas_nuevas= vacio", 0],
    ["aviso\ningesta-pdf: RECHAZADO — [descuadre-contra-totales] el detalle no cuadra. NADA se escribió.", 1],
    ["ingesta-pdf: ABORTA — [motor-desconocido] motor 'x'", 2],
    ["ingesta-pdf: ABORTA — [a-1] x\ningesta-pdf: RECHAZADO — [b-2] y", 1],
    // Los dos en el MISMO renglón: el `sed` prueba RECHAZADO primero (y su `.*` toma el último de ESOS).
    ["ingesta-pdf: RECHAZADO — [a-1] y luego ABORTA — [b-2] y RECHAZADO — [c-3] fin", 1],
    ["ingesta-pdf: ABORTA — [x-1] y RECHAZADO — [y-2] y ABORTA — [z-3]", 1],
    ["ingesta-pdf: RECHAZADO — [Mayus] no es kebab\nnada", 1],
    ["ingesta-pdf: RECHAZADO — [] vacío", 1],
    ["sin acuse alguno", 1],
    ["", 3],
  ];
  for (const [texto, codigo] of casos) {
    const a = acuseDeIngesta(texto, codigo);
    if (codigo === 0) assert.equal(String(a.filas_nuevas ?? ""), porSed(texto, SED_FILAS), texto);
    else assert.equal(a.motivo ?? "", porSed(texto, SED_MOTIVO), texto);
    assert.equal(a.ok, codigo === 0);
  }
  // Y la terminal pasa por la MISMA función (`cargar.mjs acuse`): el `sed` ya no está.
  const sh = readFileSync(join(ROOT, "ops", "cargar.sh"), "utf8");
  assert.doesNotMatch(sh, /filas_nuevas=\\\(/);
  assert.match(sh, /node scripts\/cargar\.mjs acuse --codigo "\$RC"/);
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "cargar.mjs"), "acuse", "--codigo", "1"], { cwd: CWD_DE_PRUEBA, encoding: "utf8", input: casos[4][0] });
  assert.equal(r.stdout, "\tdescuadre-contra-totales\n");
});


test("§P4-4b · el acuse dice si lo que entró CUADRA, entró con un descuadre explicable o no se pudo verificar", () => {
  const entro = (linea) => acuseDeIngesta(`ingesta-pdf: INGERIDO — filas_nuevas=3\n${linea}`, 0);
  assert.equal(entro("  verificación contra totales declarados: CUADRA (3 movimientos)").verificacion, "cuadra");
  assert.equal(entro("  verificación contra totales: DESCUADRE-EXPLICABLE §B10 (dirección=x, clase=y)").verificacion, "explicable");
  assert.equal(entro("  verificación contra totales declarados: NO-VERIFICABLE [m]").verificacion, "sin-verificar");
  assert.equal(entro("sin renglón de verificación").verificacion, null, "lo que la ingesta no dijo no se afirma");
  assert.equal(acuseDeIngesta("ingesta-pdf: RECHAZADO — [descuadre-contra-totales] x", 1).verificacion, null);
  assert.deepEqual([...VERIFICACIONES_DE_INGESTA], [...VERIFICACIONES_APP]);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 3 · el plan en UNA lectura, los renglones y el acto `cargar` (recibo 0429)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

const CLI_CARGAR = join(ROOT, "scripts", "cargar.mjs");
const planJson = (m) => {
  const r = spawnSync(process.execPath, [CLI_CARGAR, "plan", "--json", "--raiz", m.raiz, "--db", m.db], { cwd: CWD_DE_PRUEBA, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const lineas = r.stdout.trim().split("\n");
  assert.equal(lineas.length, 1, "stdout es UNA línea JSON");
  return JSON.parse(lineas[0]);
};

/**
 * El DOBLE de la ingesta de un documento de imagen: contesta lo que diría `ingesta-pdf` sin correr el
 * OCR, después de `demora` ms; los demás hijos son los reales. Cuenta cuántas ingestas hubo A LA VEZ.
 */
function conOcrFingido(m, { demora = 20, ok = true } = {}) {
  const v = { enVuelo: 0, maxEnVuelo: 0, ingestas: [] };
  m.ctx.ejecutar = async (args, opciones) => {
    const a = args.map(String);
    const ingesta = a[0].endsWith("ingesta-pdf.mjs");
    if (!ingesta) return m.ejecutar(args, opciones);
    v.ingestas.push(a);
    v.enVuelo++;
    v.maxEnVuelo = Math.max(v.maxEnVuelo, v.enVuelo);
    try {
      if (!a.includes("--ocr")) return await m.ejecutar(args, opciones);
      await new Promise((r) => setTimeout(r, demora));
      const salida = ok
        ? "ingesta-pdf: INGERIDO — institucion=x periodo=2026-03 filas_nuevas=4\n  verificación contra totales declarados: CUADRA (4 movimientos)\n"
        : "ingesta-pdf: RECHAZADO — [descuadre-contra-totales] no cuadra\n";
      return { codigo: ok ? 0 : 1, stdout: salida, stderr: "", salida };
    } finally { v.enVuelo--; }
  };
  return v;
}

test("§P4-5 · las vías del plan son DOS y las mismas en el plan, el acto y el contrato; «todo» no lleva vía ni opciones", () => {
  assert.deepEqual([...VIAS].sort(), [...VIAS_DE_CARGA].sort());
  assert.deepEqual([...VIAS_DE_CARGA], [...VIAS_DE_CARGA_APP]);
  assert.deepEqual([...ESTADOS_DE_FILA], [...ESTADOS_DE_FILA_APP]);
  // Un documento de imagen pide `--ocr` (y su dpi); uno de capa de texto, jamás.
  const item = { ruta: "x.pdf", institucion: "bbva", periodo: "2026-01" };
  assert.ok(!argumentosDeIngesta({ ...item, via: "pegar" }).includes("--ocr"));
  assert.ok(argumentosDeIngesta({ ...item, via: "ocr", dpi: 450 }).join(" ").endsWith("--dpi 450 --ocr"));
  assert.equal(cargar.pedidoDeCarga({ alias: "bbva", periodo: "2026-01", via: "pegar", dpi: "450" }).motivo, "peticion-incompleta");
  assert.equal(cargar.pedidoDeCarga({ alias: "bbva", periodo: "2026-01", corte: "32" }).motivo, "corte-invalido");
  assert.equal(cargar.pedidoDeCarga({ alias: "--raiz", periodo: "2026-01" }).motivo, "peticion-incompleta");
  assert.deepEqual(cargar.pedidoDeCarga({ todo: "1", via: "ocr", dpi: "600" }), { ok: true, pedido: { todo: true } });
});

test("§P4-6 · `cargar plan --json`: UNA lectura con lo cargado, lo listo por cada vía y lo detenido; sin una cifra", async () => {
  const m = mundo({ carga: true });
  try {
    writeFileSync(join(m.estados, "bbva", "sin-mes.pdf"), bbva("MAR-2026"));
    const d = planJson(m);
    assert.equal(d.version, 1);
    assert.equal(d.ok, true);
    assert.deepEqual(d.listos.map((i) => `${i.cuenta} ${i.periodo} ${i.via} ${i.archivo}`), [
      "bbva 2025-11 pegar 2025-11.pdf", "bbva 2025-12 pegar 2025-12.pdf", "bbva 2026-02 pegar 2026-02.pdf",
      "_cuentas/santander 2026-03 ocr 2026-03.pdf",
    ]);
    assert.deepEqual(d.detenidos.map((x) => `${x.periodo} ${x.motivo} ${x.motivo_tras_el_ocr}`), ["2026-03 de-imagen null", "null sin-periodo-en-el-nombre null"]);
    assert.ok(d.archivos.every((a) => a.cargado === false));
    for (const pieza of ["Adeudo", "1,000.00", "150.00", "TOTAL"]) assert.ok(!JSON.stringify(d).includes(pieza), `el plan trae «${pieza}»`);

    // Lo que entra al libro aparece CARGADO en la siguiente lectura, y sale de lo listo.
    const plan = await cargar.simular({ raiz: m.raiz, db: m.db }, { alias: "bbva", periodo: "2025-11", via: "pegar" }, m.ejecutar);
    assert.equal((await cargar.aplicar(plan, { token: plan.token }, m.ejecutar)).ingeridos, 1);
    const otra = planJson(m);
    assert.equal(otra.ledger_leido, true);
    assert.deepEqual(otra.archivos.filter((a) => a.cargado).map((a) => a.archivo), ["2025-11.pdf"]);
    assert.ok(!otra.listos.some((i) => i.periodo === "2025-11"));
  } finally { m.cerrar(); }
});

test("§P4-7 · `filasDeCarga`: UN renglón por cuenta y mes, UN estado, lo pendiente arriba y la corrida encima", () => {
  const plan = {
    archivos: [
      { cuenta: "bbva", periodo: "2025-10", archivo: "a.pdf", cargado: true },
      { cuenta: "bbva", periodo: "2025-11", archivo: "b.pdf", cargado: false },
      { cuenta: "bbva", periodo: "2025-12", archivo: "c.pdf", cargado: false },
      { cuenta: "bbva", periodo: "2025-12", archivo: "c2.pdf", cargado: false },
      { cuenta: "s/likeu", periodo: "2026-01", archivo: "d.pdf", cargado: false },
      { cuenta: "s/likeu", periodo: "2026-02", archivo: "e.pdf", cargado: false },
    ],
    listos: [
      { via: "pegar", alias: "bbva", cuenta: "bbva", periodo: "2025-11" },
      { via: "ocr", alias: "likeu", cuenta: "s/likeu", periodo: "2026-01" },
      { via: "ocr", alias: "likeu", cuenta: "s/likeu", periodo: "2026-02" },
    ],
    detenidos: [
      { cuenta: "bbva", periodo: "2025-12", motivo: "dos-archivos-mismo-mes", motivo_tras_el_ocr: null },
      { cuenta: "bbva", periodo: "2025-12", motivo: "dos-archivos-mismo-mes", motivo_tras_el_ocr: null },
      // Un «de imagen» que el OCR SÍ abre no es un detenido: está listo por OCR.
      { cuenta: "s/likeu", periodo: "2026-01", motivo: "de-imagen", motivo_tras_el_ocr: null },
    ],
    cargados_sin_archivo: [{ institucion: "hsbc", periodo: "2025-09" }],
  };
  const sin = filasDeCarga(plan);
  assert.deepEqual(sin.map((f) => `${f.cuenta} ${f.periodo} ${f.estado}`), [
    "bbva 2025-12 no-se-pudo", "bbva 2025-11 listo", "s/likeu 2026-01 listo", "s/likeu 2026-02 listo", "bbva 2025-10 cargado", "hsbc 2025-09 cargado",
  ]);
  const dos = sin.find((f) => f.periodo === "2025-12");
  assert.deepEqual([dos.origen, dos.motivo, dos.archivos], ["plan", "dos-archivos-mismo-mes", ["c.pdf", "c2.pdf"]], "dos archivos del mismo mes son UN renglón");
  assert.equal(new Set(sin.map((f) => f.clave)).size, sin.length);

  // EN CURSO: el de ahora y el que espera su turno; lo que ya entró, «cargado» con su resultado.
  const items = [
    { cuenta: "bbva", periodo: "2025-11", alias: "bbva", via: "pegar", fase: "hecho", ok: true, filas_nuevas: 3, verificacion: "cuadra" },
    { cuenta: "s/likeu", periodo: "2026-01", alias: "likeu", via: "ocr", fase: "cargando" },
    { cuenta: "s/likeu", periodo: "2026-02", alias: "likeu", via: "ocr", fase: "espera" },
  ];
  const en = filasDeCarga(plan, { estado: "en-curso", items });
  assert.deepEqual(en.slice(0, 2).map((f) => [f.periodo, f.estado, f.turno]), [
    ["2026-01", "cargando", { n: 2, de: 3, ahora: true }], ["2026-02", "cargando", { n: 3, de: 3, ahora: false }],
  ]);
  assert.deepEqual(en.find((f) => f.periodo === "2025-11").resultado, { filas_nuevas: 3, verificacion: "cuadra" }, "la ingesta dijo que entró: es cargado aunque el plan en caché lo ofrezca");

  // TERMINADA: lo que la ingesta negó dice «no se pudo» con SU motivo, aunque el plan lo siga ofreciendo.
  const fin = filasDeCarga(plan, { estado: "terminada", items: items.map((x, n) => ({ ...x, fase: "hecho", ok: n !== 2, motivo: n === 2 ? "descuadre-contra-totales" : null })) });
  const neg = fin.find((f) => f.periodo === "2026-02");
  assert.deepEqual([neg.estado, neg.origen, neg.motivo, neg.alias, neg.via], ["no-se-pudo", "carga", "descuadre-contra-totales", "likeu", "ocr"]);
  assert.equal(fin.find((f) => f.periodo === "2026-01").estado, "cargado");
});

test("§P4-8 · «todo» es lo de capa de texto y DESPUÉS lo de imagen, de a UNO (nunca dos ingestas a la vez); lo que no cuadra no entra", async () => {
  const m = mundo({ carga: true });
  try {
    const v = conOcrFingido(m);
    const entrada = { raiz: m.raiz, db: m.db };
    const visto = await cargar.ver(entrada, m.ctx.ejecutar);
    assert.equal(visto.ok, true, JSON.stringify(visto));
    assert.deepEqual(visto.todo.items.map((d) => `${d.periodo} ${d.via}`), ["2025-11 pegar", "2025-12 pegar", "2026-02 pegar", "2026-03 ocr"]);
    assert.match(visto.todo.token, /^[0-9a-f]{64}$/);
    const plan = await cargar.simular(entrada, { todo: true }, m.ctx.ejecutar);
    assert.equal(plan.token, visto.todo.token, "el token de la página es el de la simulación: lo visto es lo que se carga");
    assert.deepEqual(enLedger(m.db).estados, [], "ver o simular cargó algo");

    const l = cargar.lanzar(plan, { token: plan.token }, m.ctx.ejecutar);
    assert.equal(l.ok, true, JSON.stringify(l));
    assert.equal(cargar.corridaActual().estado, "en-curso");
    assert.equal((await cargar.aplicar(plan, { token: plan.token }, m.ctx.ejecutar)).motivo, "carga-en-curso", "una segunda carga no corre al lado");
    const acuse = await l.fin;
    assert.deepEqual(acuse.resultados.map((r) => [r.periodo, r.via, r.ok, r.filas_nuevas, r.verificacion, r.motivo]), [
      ["2025-11", "pegar", true, 3, "cuadra", null], ["2025-12", "pegar", true, 3, "cuadra", null],
      ["2026-02", "pegar", false, null, null, "descuadre-contra-totales"], ["2026-03", "ocr", true, 4, "cuadra", null],
    ]);
    assert.equal(v.maxEnVuelo, 1, "dos ingestas corrieron a la vez");
    assert.deepEqual(v.ingestas.map((a) => a.includes("--ocr")), [false, false, false, true], "sólo el de imagen pide `--ocr`, y va al final");
    assert.deepEqual(enLedger(m.db).estados, ["bbva 2025-11", "bbva 2025-12"]);
    assert.equal(cargar.corridaActual().estado, "terminada");
    assert.equal((await cargar.aplicar(plan, { token: plan.token }, m.ctx.ejecutar)).motivo, "simulacion-caducada", "un plan viejo no se reaplica");
  } finally { m.cerrar(); }
});

test("§P4-9 · uno solo por su vía: el de imagen no está por la de texto ni el de texto por la de imagen", async () => {
  const m = mundo({ carga: true });
  try {
    const entrada = { raiz: m.raiz, db: m.db };
    const v = await cargar.ver(entrada, m.ejecutar);
    const img = v.por_ocr[0];
    assert.equal((await cargar.simular(entrada, { alias: img.alias, periodo: img.periodo, via: "pegar" }, m.ejecutar)).motivo, "cargar-no-esta");
    const plan = await cargar.simular(entrada, { alias: img.alias, periodo: img.periodo, via: "ocr", dpi: 450 }, m.ejecutar);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    const args = argumentosDeIngesta({ ...plan.items[0], ruta: plan.items[0].archivo }, { db: m.db });
    assert.deepEqual(args.slice(-5), ["--dpi", "450", "--ocr", "--db", m.db]);
    assert.equal((await cargar.simular(entrada, { alias: "bbva", periodo: "2025-11", via: "ocr" }, m.ejecutar)).motivo, "cargar-no-esta");
  } finally { m.cerrar(); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────
// 4 · la pantalla: qué está cargado, qué falta y qué hacer, sin jerga (recibo 0429)
// ─────────────────────────────────────────────────────────────────────────────────────────────────

/** El texto VISIBLE del contenido (sin la barra de destinos, sin etiquetas ni atributos). */
const textoVisible = (html) => desescapar(html.slice(html.indexOf("<main>"), html.indexOf("</main>"))
  .replace(/<nav[\s\S]*?<\/nav>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const JERGA = [/ingesta/i, /inger/i, /\bbytes?\b/i, /\bjuez\b/i, /\bcuadre\b/i, /terminal/i, /\bperfil/i, /\bocr\b/i, /ledger/i, /\btoken\b/i, /simul/i, /sh ops/i, /\.sh\b/, /data\//, /_bandeja/, /pdftotext/i, /\bdpi\b/i, /plan --/];
/** Lo que dice la lista de la bandeja de la pantalla junta: «las mismas palabras» se mide sólo ahí, no en lo de elegir PDF. */
const visibleDeBandeja = (html) => {
  const i = html.indexOf('<section class="es-bandeja"');
  assert.ok(i > 0, "la pantalla junta no trae la lista de la bandeja");
  return textoVisible(`<main>${html.slice(i, html.indexOf("</main>"))}</main>`);
};
const renglones = (html) => [...html.matchAll(/<li data-estado="([^"]+)"(?: data-motivo="([^"]+)")?>([\s\S]*?)<\/li>/g)].map(([, estado, motivo, dentro]) => ({ estado, motivo, dentro, texto: textoVisible(`<main>${dentro}</main>`) }));

test("§P4-10 · /estados: la lista de la bandeja, un renglón por estado de cuenta con UNO de cuatro estados, UN «Cargar todo» con su token, y nada de jerga", async () => {
  const m = mundo({ bandeja: true, carga: true });
  try {
    const r = await m.pedir("GET", RUTAS.estados);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    const html = r.cuerpo;
    for (const re of [/<script/i, /<link/i, /\ssrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i, /http-equiv/]) assert.doesNotMatch(html.replace(ETIQUETAS_DE_APP, ""), re);
    const visible = visibleDeBandeja(html);
    for (const re of JERGA) assert.doesNotMatch(visible, re, `jerga en pantalla: ${re}`);
    assert.match(visible, /5 estados de cuenta listos para cargar/);
    // FIC-99: arriba, elegir PDF; debajo, la lista. Una sola pantalla.
    assert.ok(html.indexOf('name="pdf"') > 0 && html.indexOf('name="pdf"') < html.indexOf('<section class="es-bandeja"'), "elegir PDF va arriba de la lista");
    assert.doesNotMatch(html, /href="\/bandeja[^"]*"|action="\/bandeja/, "ningún enlace ni formulario a /bandeja");
    // Cuatro de texto (tres de la carga y el que la bandeja ya tenía archivado) y uno de imagen.
    const rs = renglones(html).filter((x) => x.estado !== "por-acomodar");
    assert.deepEqual(rs.map((x) => x.estado), ["listo", "listo", "listo", "listo", "listo"]);
    assert.match(rs.find((x) => /Santander · mar 2026/.test(x.texto)).texto, /Viene de una imagen: se lee aparte y tarda unos minutos/);
    assert.ok(rs.every((x) => /\.pdf/.test(x.texto)), "el nombre del PDF va como detalle");
    // UN botón que escribe, con su token, y sin vía: el «cargar todo».
    const todo = formDe(html, RUTAS.bandejaCargarGuardar);
    assert.deepEqual(Object.keys(todo.ocultos), ["todo", "token"]);
    assert.match(todo.ocultos.token, /^[0-9a-f]{64}$/);
    assert.deepEqual(todo.botones, ["Cargar todo (5)"]);
    // FIC-99: el resultado y el progreso salen debajo de los paneles de elegir; los formularios de la bandeja vuelven a su ancla.
    assert.deepEqual(formularios(html).filter((f) => /^\/estados\/(ordenar|cargar)\//.test(f.action) && !f.ancla), [], "cada formulario de la bandeja termina en #bandeja");
    assert.equal(formularios(html).filter((f) => f.action === RUTAS.bandejaCargarGuardar).length, 1);
    // Cargar uno solo es secundario: va plegado en cada renglón listo, y no elige resolución.
    assert.equal(formularios(html).filter((f) => f.action === RUTAS.bandejaCargarSimular && f.botones[0] === "Cargar sólo este").length, 5);
    assert.doesNotMatch(html, /name="dpi"/);
    // La bandeja: lo que se acomoda y lo que se queda, con su porqué en palabras.
    assert.ok(html.includes(glosaDePendiente({ motivo: "sin-marcador" }).slice(1)));
    assert.match(formDe(html, RUTAS.bandejaOrdenarSimular).botones[0], /^Acomodar 2 PDF en su carpeta$/);
  } finally { m.cerrar(); }
});

test("§P4-11 · «Cargar todo»: 303 a la página, que dice «Cargando…» y se vuelve a pedir sola; al terminar, el resultado de cada uno en palabras", async () => {
  const m = mundo({ carga: true });
  try {
    conOcrFingido(m, { demora: 400 });
    const ver = await m.pedir("GET", RUTAS.estados);
    const r = await enviar(m, formDe(ver.cuerpo, RUTAS.bandejaCargarGuardar));
    assert.equal(r.codigo, 303, r.cuerpo?.slice(0, 600));
    assert.equal(r.cabeceras.location, LISTA_DE_LA_BANDEJA, "el progreso se ve en la lista, no debajo de los paneles de elegir");

    // Mientras carga: «Cargando N de 4…», el refresco sin JavaScript, y ningún otro botón de carga.
    const durante = await m.pedir("GET", RUTAS.estados);
    assert.equal(durante.codigo, 200, durante.cuerpo.slice(0, 600));
    assert.match(durante.cuerpo, /<meta http-equiv="refresh" content="5">/);
    assert.match(textoVisible(durante.cuerpo), /Cargando \d de 4…/);
    assert.ok(renglones(durante.cuerpo).some((x) => x.estado === "cargando"));
    assert.equal(formDe(durante.cuerpo, RUTAS.bandejaCargarGuardar), undefined);
    assert.equal(formularios(durante.cuerpo).filter((f) => f.action === RUTAS.bandejaCargarSimular).length, 0);
    // Otro «guardar» mientras corre: el candado sigue tomado.
    const otro = await m.pedir("POST", RUTAS.bandejaCargarGuardar, { cuerpo: { todo: "1", token: "a".repeat(64) } });
    assert.equal(otro.codigo, 409);
    assert.match(otro.cuerpo, /escritura-en-curso|carga-en-curso/);

    while (cargar.corridaActual()?.estado === "en-curso") await new Promise((x) => setTimeout(x, 50));
    const despues = await m.pedir("GET", RUTAS.estados);
    assert.doesNotMatch(despues.cuerpo, /http-equiv/);
    const visible = visibleDeBandeja(despues.cuerpo);
    for (const re of JERGA) assert.doesNotMatch(visible, re, `jerga en pantalla: ${re}`);
    assert.match(visible, /Última carga: 3 de 4 entraron\. 1 no se pudo: abajo dice por qué\./);
    // «Cargar todo» no vuelve a intentar lo que esta carga ya intentó: eso es la opción de su renglón.
    assert.match(visible, /Nada más listo para cargar/);
    assert.equal(formDe(despues.cuerpo, RUTAS.bandejaCargarGuardar), undefined, "«Cargar todo» reintentaría lo que acaba de fallar");
    const rs = renglones(despues.cuerpo);
    const no = rs.find((x) => x.estado === "no-se-pudo");
    assert.equal(no.motivo, "descuadre-contra-totales");
    assert.match(no.texto, /BBVA · feb 2026 No se pudo/);
    assert.match(no.texto, /no suman el total que dice el estado, así que no guardamos nada/);
    const p2 = no.dentro.match(/<a class="bj-enlace" href="(\/corregir\?[^"]+)">Revisar este mes/);
    assert.ok(p2, "el rechazo no enlaza a «Corregir un mes»");
    assert.equal(desescapar(p2[1]), "/corregir?institucion=bbva&periodo=2026-02");
    const cargados = rs.filter((x) => x.estado === "cargado");
    assert.equal(cargados.length, 3);
    assert.ok(cargados.filter((x) => /BBVA/.test(x.texto)).every((x) => /Leímos 3 movimientos y cuadran con el total del estado\./.test(x.texto)));
    assert.match(cargados.find((x) => /Santander/.test(x.texto)).texto, /Leímos 4 movimientos y cuadran con el total del estado\. 2026-03\.pdf/);
    assert.match(despues.cuerpo, /<h2>Recién cargados<\/h2>/);
    // Lo que no cuadró se puede volver a intentar (con día de corte), como opción del renglón.
    const otraVez = formDe(despues.cuerpo, RUTAS.bandejaCargarSimular, (f) => f.ocultos.periodo === "2026-02");
    assert.deepEqual(otraVez.botones, ["Intentarlo otra vez"]);
    assert.match(otraVez.dentro, /name="corte"/);
    assert.deepEqual(enLedger(m.db).estados, ["bbva 2025-11", "bbva 2025-12"], "lo que no cuadra entró");
  } finally { m.cerrar(); }
});

// Intent: the plan "avisar cuando un PDF dice algo que no se ve" (option 2). A statement whose text holds words the page
// does not draw is rejected by the real ingest with `texto-que-no-se-ve`; the list then offers «Leer por OCR» (not Corregir,
// which would judge against the hidden totals), and only for that statement. An OCR read that does not balance goes to Corregir.
test("§P4-13 · un texto que la página no dibuja no entra: la lista ofrece «Leer por OCR» sólo para ése, y si el OCR no cuadra, Corregir", async () => {
  const m = mundo({ carga: true });
  try {
    writeFileSync(join(m.estados, "bbva", "2025-11.pdf"), pdfConTextoOculto(BBVA.replace(/ENE-2026/g, "NOV-2025"), "3Tr"));
    const entrada = { raiz: m.raiz, db: m.db };
    const ocr = conOcrFingido(m, { ok: false });
    const pegar = (alias, periodo) => cargar.simular(entrada, { alias, periodo, via: "pegar" }, m.ctx.ejecutar);
    // Antes de que la ingesta lo rechace, nada ofrece el OCR de un documento de texto.
    assert.equal((await cargar.simular(entrada, { alias: "bbva", periodo: "2025-11", via: "ocr" }, m.ctx.ejecutar)).motivo, "cargar-no-esta");

    const plan = await pegar("bbva", "2025-11");
    const l = cargar.lanzar(plan, { token: plan.token }, m.ctx.ejecutar);
    await l.fin;
    const html = (await m.pedir("GET", RUTAS.estados)).cuerpo;
    const no = renglones(html).find((x) => x.motivo === "texto-que-no-se-ve");
    assert.ok(no, "la lista no dice por qué no entró");
    assert.match(no.texto, /BBVA · nov 2025 No se pudo/);
    assert.match(no.texto, /trae palabras que la página no muestra, así que no guardamos nada/);
    assert.doesNotMatch(no.dentro, /\/corregir\?/, "Corregir juzgaría contra los totales del texto oculto");
    assert.deepEqual(enLedger(m.db).estados, [], "lo que la página no muestra entró");
    const botones = formularios(no.dentro).filter((f) => f.action === RUTAS.bandejaCargarSimular);
    assert.deepEqual(botones.map((f) => f.botones), [["Leer por OCR"]]);
    assert.deepEqual(botones[0].ocultos, { alias: "bbva", periodo: "2025-11", via: "ocr" });

    // Otro estado de texto, que nadie rechazó por esto, sigue sin ofrecerse por OCR.
    assert.equal((await cargar.simular(entrada, { alias: "bbva", periodo: "2025-12", via: "ocr" }, m.ctx.ejecutar)).motivo, "cargar-no-esta");
    // Lo mismo si el archivo cambió después: la oferta es de esos bytes.
    const original = readFileSync(join(m.estados, "bbva", "2025-11.pdf"));
    writeFileSync(join(m.estados, "bbva", "2025-11.pdf"), bbva("NOV-2025"));
    assert.equal((await cargar.simular(entrada, { alias: "bbva", periodo: "2025-11", via: "ocr" }, m.ctx.ejecutar)).motivo, "cargar-no-esta");
    writeFileSync(join(m.estados, "bbva", "2025-11.pdf"), original);

    // El botón: el OCR del mismo documento, por su vía de imagen. Si lo leído no cuadra, el renglón manda a Corregir.
    const pedido = await enviar(m, botones[0]);
    assert.equal(pedido.codigo, 200, pedido.cuerpo.slice(0, 600));
    const confirmar = formDe(pedido.cuerpo, RUTAS.bandejaCargarGuardar);
    assert.ok(confirmar, "el botón no llevó a confirmar la lectura por OCR");
    const r = await enviar(m, confirmar);
    assert.equal(r.codigo, 303, r.cuerpo?.slice(0, 600));
    while (cargar.corridaActual()?.estado === "en-curso") await new Promise((x) => setTimeout(x, 50));
    assert.ok(ocr.ingestas.some((a) => a.includes("--ocr") && a.includes("2025-11")), "la ingesta por OCR no corrió");
    const despues = renglones((await m.pedir("GET", RUTAS.estados)).cuerpo).find((x) => /nov 2025/.test(x.texto));
    assert.equal(despues.estado, "no-se-pudo");
    assert.equal(despues.motivo, "descuadre-contra-totales");
    assert.match(despues.dentro, /href="\/corregir\?institucion=bbva&amp;periodo=2025-11"/);
  } finally { m.cerrar(); }
});

test("§P4-12 · un token viejo es 409 y no carga nada; «Cargar sólo este» confirma y carga ESE; lo ya cargado queda plegado, visible", async () => {
  const m = mundo({ carga: true });
  try {
    const ver = await m.pedir("GET", RUTAS.estados);
    const ajeno = await enviar(m, formDe(ver.cuerpo, RUTAS.bandejaCargarGuardar), { token: "f".repeat(64) });
    assert.equal(ajeno.codigo, 409);
    assert.match(ajeno.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.match(textoVisible(ajeno.cuerpo), /Algo cambió desde que abriste esta página/);
    assert.deepEqual(enLedger(m.db).estados, []);

    const uno = formDe(ver.cuerpo, RUTAS.bandejaCargarSimular, (f) => f.ocultos.periodo === "2025-11");
    const sim = await enviar(m, uno);
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 600));
    assert.match(textoVisible(sim.cuerpo), /¿Cargar este estado de cuenta\? BBVA · nov 2025/);
    const ya = formDe(sim.cuerpo, RUTAS.bandejaCargarGuardar, (f) => f.ocultos.periodo === "2025-11");
    assert.deepEqual(Object.keys(ya.ocultos).sort(), ["alias", "periodo", "token", "via"]);
    assert.equal((await enviar(m, ya)).codigo, 303);
    while (cargar.corridaActual()?.estado === "en-curso") await new Promise((x) => setTimeout(x, 50));
    assert.deepEqual(enLedger(m.db).estados, ["bbva 2025-11"]);
    // Repetirlo: ya no está listo (409 dicho en palabras).
    const repetido = await enviar(m, uno);
    assert.equal(repetido.codigo, 409);
    assert.match(repetido.cuerpo, /data-hueco="cargar-no-esta"/);

    // Otra pantalla después de otra carga: lo de antes queda en «Ya cargados», plegado pero presente.
    const nueva = mundo({ carga: true });
    try {
      const p = await cargar.simular({ raiz: nueva.raiz, db: nueva.db }, { alias: "bbva", periodo: "2025-12", via: "pegar" }, nueva.ejecutar);
      await cargar.aplicar(p, { token: p.token }, nueva.ejecutar);
      const h = (await nueva.pedir("GET", RUTAS.estados)).cuerpo;
      assert.match(h, /<details class="bj-plegado"><summary>Ya cargados \(1\)<\/summary>/);
      assert.ok(renglones(h).some((x) => x.estado === "cargado" && /BBVA · dic 2025 Cargado/.test(x.texto)));
      assert.doesNotMatch(h, /Recién cargados/, "una corrida de OTRO árbol no tiñe estos renglones");
    } finally { nueva.cerrar(); }
  } finally { m.cerrar(); }
});

test("§P4-13 · el estado de la página es fail-closed, y la portada ya no manda la bandeja a la terminal ni la promueve (I2)", async () => {
  // La bandeja es la parte `bandeja` del estado de «Tus estados de cuenta» (FIC-99).
  const base = { huecos: [], ordenar: null, filas: null, todo: null, progreso: null, mover: null, carga: null };
  const validarB = (bandeja) => validarEstado({ version: 1, pagina: "estados", huecos: [], acuse: null, limites: { archivos: 24, mb_por_archivo: 25, mb_lote: 100 }, puerta: "mac", bandeja });
  assert.deepEqual(validarB(base), []);
  assert.deepEqual(validarEstado({ version: 1, pagina: "bandeja" }), ["pagina-desconocida:bandeja"], "ya no hay pantalla «bandeja»");
  const fila = { clave: "bbva|2026-01", cuenta: "bbva", periodo: "2026-01", archivos: ["a.pdf"], estado: "listo", via: "pegar", alias: "bbva", turno: null, resultado: null, motivo: null, origen: null, otro_cargado: false };
  assert.deepEqual(validarB({ ...base, filas: [fila] }), []);
  assert.ok(validarB({ ...base, filas: [{ ...fila, estado: "a-medias" }] }).includes("bandeja.fila#0:estado"));
  assert.ok(validarB({ ...base, filas: [fila, fila] }).includes("bandeja.filas:clave-repetida"));
  assert.ok(validarB({ ...base, filas: [{ ...fila, alias: null }] }).includes("bandeja.fila#0:sin-pedido"), "un listo sin su identidad del plan se dibujó");
  assert.ok(validarB({ ...base, filas: [{ ...fila, estado: "no-se-pudo", origen: "plan", motivo: null }] }).includes("bandeja.fila#0:sin-motivo"));
  assert.ok(validarB({ ...base, filas: [{ ...fila, estado: "cargando", turno: { n: 3, de: 2, ahora: true } }] }).includes("bandeja.fila#0:turno"));
  assert.ok(validarB({ ...base, filas: [{ ...fila, estado: "cargado", resultado: { filas_nuevas: 3, verificacion: "casi" } }] }).includes("bandeja.fila#0:resultado"));
  const doc = { alias: "bbva", periodo: "2026-01", institucion: "bbva", perfil: "bbva", via: "pegar", archivo: "a.pdf" };
  assert.ok(validarB({ ...base, todo: { token: "corto", items: [doc] } }).some((x) => x.startsWith("bandeja.todo")));
  const progreso = { estado: "en-curso", de: 2, hechos: 1, entraron: 1, no_entraron: 0 };
  assert.ok(validarB({ ...base, progreso, todo: { token: "a".repeat(64), items: [doc] } }).includes("bandeja.todo:con-carga-en-curso"), "un «cargar todo» mientras carga se dibujó");
  assert.ok(validarB({ ...base, progreso: { ...progreso, entraron: 2 } }).includes("bandeja.progreso:forma"));
  assert.ok(validarB({ ...base, carga: { ok: true, pedido: { todo: true }, items: [doc] } }).includes("bandeja.carga:sin-token"));

  const m = mundo();
  try {
    const p = await m.pedir("GET", RUTAS.portada);
    assert.equal(p.codigo, 200);
    // I2 (recibo 0385): bandeja y corregir quedan detrás de la puesta a punto, que dice cuál toca.
    assert.doesNotMatch(p.cuerpo, new RegExp(`<a href="${LISTA_DE_LA_BANDEJA}">`));
    assert.doesNotMatch(p.cuerpo, new RegExp(`<a href="${RUTAS.corregir}">`));
    assert.match(p.cuerpo, new RegExp(`<a href="${RUTAS.registro}"><span class="por-que">Puesta a punto`));
    assert.doesNotMatch(p.cuerpo, /<code>sh ops\/cargar\.sh<\/code>/);
  } finally { m.cerrar(); }
});
