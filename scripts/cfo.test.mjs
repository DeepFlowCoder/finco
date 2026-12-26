// De punta a punta, con un hogar INVENTADO: el CFO carga solo lo que cuadra exacto, espera lo que
// casi cuadra, vuelve regla lo confirmado cinco veces (no cuatro, no una categoría corregida) y
// «Deshacer» deja el libro como estaba. Intención: FIC-91, pregunta 2 = lista, y su «Hecho cuando».
// Los PDFs salen de `tests/herramientas/fixture-a-pdf.mjs` sobre el fixture sintético de BBVA.
// Correr: node --test scripts/cfo.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, exigirEscrituraSegura, insertEstado, insertTransacciones, congelarMes } from "./lib/ledger.mjs";
import { localVacio } from "./lib/categorizacion-local.mjs";
import { textoDeJson } from "./lib/acciones/json-privado.mjs";
import { lineaHashDe } from "../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";
import { verificarCadena } from "./lib/cfo-actos.mjs";
import { manejar } from "./lib/app-local/app.mjs";
import { RUTAS } from "./lib/app-local/contrato.mjs";
import { PERFILES } from "./lib/pdf-estado.mjs";
import { estadoAmex } from "../tests/herramientas/recorrido-estados.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = mkdtempSync(join(tmpdir(), "cfo-test-"));
process.env.FC_CANDADOS_RAIZ = join(BASE, "candados");
process.env.FC_REGISTRO_ESCRITURA = join(BASE, "invocaciones.log");
mkdirSync(process.env.FC_CANDADOS_RAIZ, { recursive: true });
after(() => rmSync(BASE, { recursive: true, force: true }));

let n = 0;
/** Un hogar inventado: raíz con bandeja, libro, reglas, correcciones y bitácora del CFO, todo de descarte. */
function hogar({ historial = null } = {}) {
  const dir = join(BASE, `hogar-${++n}`);
  mkdirSync(join(dir, "data", "estados_cuenta", "bbva"), { recursive: true });
  mkdirSync(join(dir, "data", "base_datos"), { recursive: true });
  const rutas = { db: join(dir, "data", "base_datos", "ledger.sqlite"), raiz: dir, historial: historial ?? join(dir, "hist.jsonl"), local: join(dir, "local.json"),
    store: join(dir, "store.json"), sesion: join(dir, "sesion.json"), etiquetas: join(dir, "etiquetas.json") };
  const banderas = Object.entries(rutas).flatMap(([k, v]) => [`--${k}`, v]);
  const cfo = (...a) => spawnSync(process.execPath, [join(RAIZ, "scripts", "cfo.mjs"), ...a, ...banderas], { cwd: RAIZ, encoding: "utf8", env: process.env });
  return { dir, rutas, cfo };
}
function estado(rutas, institucion, periodo, xhtmlTransformado) {
  const fx = join(rutas.raiz, `${periodo}.xhtml`);
  writeFileSync(fx, xhtmlTransformado);
  const r = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), fx, join(rutas.raiz, "data", "estados_cuenta", institucion, `${periodo}.pdf`)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
}
const BBVA = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
const filasDelLibro = (db) => {
  if (!existsSync(db)) return { estados: 0, transacciones: 0 };
  const l = openLedger(db);
  try { return { estados: l.prepare("SELECT COUNT(*) n FROM estado_cuenta").get().n, transacciones: l.prepare("SELECT COUNT(*) n FROM transaccion").get().n }; } finally { l.close(); }
};
const entradas = (h) => (existsSync(h) ? readFileSync(h, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

const TAR = "banco-sintetico/tarjeta";
const COMERCIOS = ["VELMONTE", "NORTE", "SUR", "CENTRO", "ORIENTE", "PONIENTE"];
/** Un libro con seis cargos del mismo comercio inventado (ZORVEX) y uno ajeno; devuelve los linea_hash. */
async function libroConComercio(rutas) {
  const db = openLedger(rutas.db);
  exigirEscrituraSegura(db, "cfo.test");
  migrate(db, join(RAIZ, "db", "migrations"));
  const sha = "a".repeat(64);
  const e = insertEstado(db, { institucion: TAR, periodo: "2026-03", archivo: "aaaa.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
  insertTransacciones(db, e, [...COMERCIOS.map((c, i) => [`de marzo ZORVEX ${c}`, -10000 - i, `0${i + 1}`]), ["de marzo LUNARIA", -800, "09"]]
    .map(([descripcion, monto_centavos, dia]) => ({ fecha: `2026-03-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
  db.prepare("INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, ?, 'deuda', 0, ?, 'documento', '2026-05-01T00:00:00Z')").run(TAR, "2026-03", sha);
  db.close();
  const hashes = [];
  for (const c of COMERCIOS) hashes.push(await lineaHashDe(rutas.db, `ZORVEX ${c}`, { raiz: RAIZ }));
  return hashes;
}
const confirmar = (rutas, hashes, categorias) => writeFileSync(rutas.store, textoDeJson({ version: 1, overrides: hashes.map((linea_hash, i) => ({ linea_hash, categoria: categorias[i], fecha: "2026-03-20" })) }));

test("carga: el estado que cuadra exacto entra solo y el que casi cuadra espera; repetir no duplica", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  // El pie declara 151.00 y el detalle suma 150.00: casi cuadra, y «casi» no es «exacto».
  estado(rutas, "bbva", "2026-02", BBVA.replaceAll("ENE-2026", "FEB-2026").replace(">150.00<", ">151.00<"));
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /cargué 1 estado\(s\); esperan al capitán: casi-cuadra=1/);
  const libro = filasDelLibro(rutas.db);
  assert.equal(libro.estados, 1);
  const l = openLedger(rutas.db);
  assert.deepEqual(l.prepare("SELECT institucion, periodo FROM estado_cuenta").all().map((x) => ({ ...x })), [{ institucion: "bbva", periodo: "2026-01" }]);
  l.close();
  const h = entradas(rutas.historial);
  assert.equal(h.length, 1);
  assert.deepEqual([h[0].acto, h[0].por, h[0].ref.institucion, h[0].ref.periodo], ["cargar", "cfo", "bbva", "2026-01"]);
  assert.equal(verificarCadena(h).ok, true);
  const registro = readFileSync(process.env.FC_REGISTRO_ESCRITURA, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x));
  assert.ok(registro.some((x) => x.comando === "ingesta-pdf" && x.quien === "cfo" && x.escrito === true), "la ingesta quedó atribuida al CFO");
  const otra = cfo("correr");
  assert.equal(otra.status, 0, otra.stderr);
  assert.match(otra.stdout, /cargué 0 estado\(s\)/);
  assert.deepEqual(filasDelLibro(rutas.db), libro);
  assert.equal(entradas(rutas.historial).length, 1);
});

test("carga: an Amex statement off by cents inside its rounding tolerance waits as casi cuadra, typed or not; the exact one enters", () => {
  const { rutas, cfo } = hogar();
  // 2 cents sit inside the tolerance, where the ingest types the difference instead of rejecting it.
  assert.ok(PERFILES.amex.tolerancia_centavos >= 2, `tolerancia_centavos = ${PERFILES.amex.tolerancia_centavos}`);
  const bandeja = join(rutas.raiz, "data", "estados_cuenta", "amex");
  mkdirSync(bandeja, { recursive: true });
  writeFileSync(join(bandeja, "2026-01.pdf"), estadoAmex());
  writeFileSync(join(bandeja, "2026-02.pdf"), estadoAmex({ centavosDeMas: 2 }));
  // Without the previous balance §B10 cannot type the same 2 cents, and they still are not an exact match.
  writeFileSync(join(bandeja, "2026-03.pdf"), estadoAmex({ centavosDeMas: 2, anteriorIlegible: true }));
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /cargué 1 estado\(s\); esperan al capitán: casi-cuadra=2/);
  const l = openLedger(rutas.db);
  assert.deepEqual(l.prepare("SELECT institucion, periodo FROM estado_cuenta").all().map((x) => ({ ...x })), [{ institucion: "amex", periodo: "2026-01" }]);
  l.close();
  assert.deepEqual(entradas(rutas.historial).map((e) => [e.acto, e.ref.institucion, e.ref.periodo]), [["cargar", "amex", "2026-01"]]);
});

test("carga: «Deshacer» retira el estado, el PDF se queda y el CFO no lo vuelve a cargar", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  assert.equal(cfo("correr").status, 0);
  assert.equal(filasDelLibro(rutas.db).estados, 1);
  const d = cfo("deshacer", "1");
  assert.equal(d.status, 0, d.stderr);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  assert.ok(existsSync(join(rutas.raiz, "data", "estados_cuenta", "bbva", "2026-01.pdf")));
  const h = entradas(rutas.historial);
  assert.deepEqual(h.map((e) => [e.acto, e.por]), [["cargar", "cfo"], ["deshacer", "capitan"]]);
  assert.equal(verificarCadena(h).ok, true);
  const otra = cfo("correr");
  assert.match(otra.stdout, /cargué 0 estado\(s\); esperan al capitán: ya-deshecha=1/);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  assert.equal(cfo("deshacer", "1").status, 1, "deshacer dos veces se niega");
});

test("regla: cuatro confirmaciones no la vuelven regla; cinco sí; «Deshacer» deja el archivo como estaba", async () => {
  const cuatro = hogar();
  const hashes4 = await libroConComercio(cuatro.rutas);
  writeFileSync(cuatro.rutas.local, textoDeJson(localVacio()));
  const antes4 = readFileSync(cuatro.rutas.local, "utf8");
  confirmar(cuatro.rutas, hashes4.slice(0, 4), Array(4).fill("gasto.despensa"));
  const r4 = cuatro.cfo("correr");
  assert.equal(r4.status, 0, r4.stderr);
  assert.match(r4.stdout, /volví regla 0 categoría\(s\); esperan al capitán: pocas-confirmaciones=1/);
  assert.equal(readFileSync(cuatro.rutas.local, "utf8"), antes4);
  assert.equal(entradas(cuatro.rutas.historial).length, 0);

  const cinco = hogar();
  const hashes5 = await libroConComercio(cinco.rutas);
  writeFileSync(cinco.rutas.local, textoDeJson(localVacio()));
  const antes5 = readFileSync(cinco.rutas.local, "utf8");
  confirmar(cinco.rutas, hashes5.slice(0, 5), Array(5).fill("gasto.despensa"));
  const r5 = cinco.cfo("correr");
  assert.equal(r5.status, 0, r5.stderr);
  assert.match(r5.stdout, /volví regla 1 categoría\(s\)/);
  const local = JSON.parse(readFileSync(cinco.rutas.local, "utf8"));
  assert.equal(local.reglas.length, 1);
  assert.deepEqual([local.reglas[0].texto, local.reglas[0].categoria, local.reglas[0].lado, local.reglas[0].instituciones], ["zorvex", "gasto.despensa", "cargo", [TAR]]);
  const h = entradas(cinco.rutas.historial);
  assert.deepEqual(h.map((e) => [e.acto, e.por, e.ref.categoria]), [["regla", "cfo", "gasto.despensa"]]);
  assert.doesNotMatch(JSON.stringify(h), /zorvex/i, "la bitácora no guarda el texto de la regla");
  assert.match(cinco.cfo("correr").stdout, /volví regla 0 categoría\(s\)/, "una pasada más no repite la regla");
  assert.equal(JSON.parse(readFileSync(cinco.rutas.local, "utf8")).reglas.length, 1);

  const d = cinco.cfo("deshacer", "1");
  assert.equal(d.status, 0, d.stderr);
  assert.equal(readFileSync(cinco.rutas.local, "utf8"), antes5);
  assert.equal(verificarCadena(entradas(cinco.rutas.historial)).ok, true);
  assert.match(cinco.cfo("correr").stdout, /volví regla 0 categoría\(s\); esperan al capitán: ya-deshecha=1/);
  assert.equal(readFileSync(cinco.rutas.local, "utf8"), antes5, "lo que el capitán deshizo no vuelve");
});

test("regla: una confirmación corregida a otra categoría para el mismo comercio la detiene", async () => {
  const { rutas, cfo } = hogar();
  const hashes = await libroConComercio(rutas);
  writeFileSync(rutas.local, textoDeJson(localVacio()));
  const antes = readFileSync(rutas.local, "utf8");
  confirmar(rutas, hashes, [...Array(5).fill("gasto.despensa"), "gasto.restaurantes"]);
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /volví regla 0 categoría\(s\); esperan al capitán: corregida=1/);
  assert.equal(readFileSync(rutas.local, "utf8"), antes);
});

test("«Deshacer» una regla se niega si el capitán ya la cambió", async () => {
  const { rutas, cfo } = hogar();
  const hashes = await libroConComercio(rutas);
  writeFileSync(rutas.local, textoDeJson(localVacio()));
  confirmar(rutas, hashes.slice(0, 5), Array(5).fill("gasto.despensa"));
  assert.equal(cfo("correr").status, 0);
  const local = JSON.parse(readFileSync(rutas.local, "utf8"));
  local.reglas[0].texto = "zorvexx";
  writeFileSync(rutas.local, textoDeJson(local));
  const antes = readFileSync(rutas.local, "utf8");
  const d = cfo("deshacer", "1");
  assert.equal(d.status, 1);
  assert.match(d.stderr, /\[regla-ya-no-esta\]/);
  assert.equal(readFileSync(rutas.local, "utf8"), antes);
});

test("la bitácora manipulada para al CFO sin hacer nada, y un acto fuera de la lista no existe", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(cfo("correr").status, 0);
  const [e] = entradas(rutas.historial);
  writeFileSync(rutas.historial, `${JSON.stringify({ ...e, ref: { ...e.ref, periodo: "2026-02" } })}\n`);
  assert.deepEqual(filasDelLibro(rutas.db).estados, 1);
  const r = cfo("correr");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\[historial-roto\]/);
  for (const acto of ["pagar", "mover-dinero", "borrar-filas", "instalar-version"]) {
    const x = cfo(acto);
    assert.equal(x.status, 2, acto);
  }
});

test("carga: un estado que el capitán retiró por su cuenta (no con «Deshacer») no se vuelve a cargar", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(cfo("correr").status, 0);
  assert.equal(filasDelLibro(rutas.db).estados, 1);
  const retiro = spawnSync(process.execPath, [join(RAIZ, "scripts", "retirar-estado.mjs"), "--institucion", "bbva", "--periodo", "2026-01", "--motivo", "estaba en otro mes", "--confirmar", "--db", rutas.db],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_QUIEN: "titular:mac" } });
  assert.equal(retiro.status, 0, retiro.stderr);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  const otra = cfo("correr");
  assert.equal(otra.status, 0, otra.stderr);
  assert.match(otra.stdout, /cargué 0 estado\(s\); esperan al capitán: ya-deshecha=1/);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
});

test("carga: «Deshacer» desde «Tu semana» (POST) retira el estado, el PDF se queda y queda anotado por el capitán", async () => {
  const dir0 = join(BASE, `app-${++n}`);
  mkdirSync(dir0, { recursive: true });
  const { dir, rutas, cfo } = hogar({ historial: join(dir0, "cfo-historial.jsonl") });
  // La app lee la bitácora junto al archivo de reglas locales: se acomoda el hogar a ese contrato.
  const aLaApp = { ...rutas, local: join(dir0, "local.json") };
  const banderas = Object.entries(aLaApp).flatMap(([k, v]) => [`--${k}`, v]);
  const correr = (...a) => spawnSync(process.execPath, [join(RAIZ, "scripts", "cfo.mjs"), ...a, ...banderas], { cwd: RAIZ, encoding: "utf8", env: process.env });
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(correr("correr").status, 0);
  assert.equal(filasDelLibro(rutas.db).estados, 1);
  const ctx = { rutas: { ...aLaApp, taxonomia: join(RAIZ, "taxonomy.json") }, raiz: rutas.raiz, bitacora: join(dir0, "asesor"), apagar() {} };
  const peticion = (cuerpo) => manejar({ metodo: "POST", ruta: RUTAS.semanaDeshacerGuardar, cuerpo, consulta: {}, ctx });
  const torcida = await peticion({ n: "9" });
  assert.match(torcida.cuerpo, /no se pudo deshacer/);
  assert.equal(filasDelLibro(rutas.db).estados, 1, "un número que no es de un acto no cambia nada");
  const r = await peticion({ n: "1" });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  assert.ok(existsSync(join(dir, "data", "estados_cuenta", "bbva", "2026-01.pdf")));
  const h = entradas(aLaApp.historial);
  assert.deepEqual(h.map((e) => [e.acto, e.por]), [["cargar", "cfo"], ["deshacer", "capitan"]]);
  assert.equal(verificarCadena(h).ok, true);
});

test("aviso: sólo con --notificar y sólo si la pasada hizo algo, con el texto exacto y sin cifras", () => {
  // osascript de descarte: anota sus argumentos; el aviso real jamás sale en una prueba.
  const bin = join(BASE, "bin-osascript"), llamadas = join(BASE, "osascript.log");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "osascript"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${llamadas}"\n`);
  chmodSync(join(bin, "osascript"), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const correr = (h, ...a) => spawnSync(process.execPath, [join(RAIZ, "scripts", "cfo.mjs"), "correr", ...a, ...Object.entries(h.rutas).flatMap(([k, v]) => [`--${k}`, v])], { cwd: RAIZ, encoding: "utf8", env });
  const sin = hogar();
  estado(sin.rutas, "bbva", "2026-01", BBVA);
  assert.equal(correr(sin).status, 0);
  assert.equal(existsSync(llamadas), false, "sin --notificar no sale ningún aviso");
  const vacia = hogar();
  assert.equal(correr(vacia, "--notificar").status, 0);
  assert.equal(existsSync(llamadas), false, "una pasada que no hizo nada no avisa");
  const con = hogar();
  estado(con.rutas, "bbva", "2026-01", BBVA);
  assert.equal(correr(con, "--notificar").status, 0);
  const dicho = readFileSync(llamadas, "utf8");
  assert.equal(dicho.split("Tu CFO hizo algo por su cuenta: ábrelo en Tu semana").length - 1, 1, "un solo aviso, con el texto exacto");
});

const retirarPorSha = (rutas, huella) => spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta.mjs"), "--retirar", huella, "--confirmar", "--db", rutas.db],
  { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_QUIEN: "titular:mac" } });

test("carga: un estado que el capitán retiró con `ingesta --retirar <sha>` tampoco se vuelve a cargar", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(cfo("correr").status, 0);
  const huella = entradas(rutas.historial)[0].ref.estado;
  const retiro = retirarPorSha(rutas, huella);
  assert.equal(retiro.status, 0, retiro.stderr);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  const otra = cfo("correr");
  assert.equal(otra.status, 0, otra.stderr);
  assert.match(otra.stdout, /cargué 0 estado\(s\); esperan al capitán: ya-deshecha=1/);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
});

test("carga: con dos estados en el mismo mes, «Deshacer» retira sólo el del CFO y su PDF se queda", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(cfo("correr").status, 0);
  // Otro documento del mismo mes (una variante que la ingesta admite): `retirar-estado` por mes ya no los distingue.
  const db = openLedger(rutas.db);
  const otro = insertEstado(db, { institucion: "bbva", periodo: "2026-01", archivo: "otro.pdf", origen_sha256: "b".repeat(64), formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
  insertTransacciones(db, otro, [{ fecha: "2026-01-09", descripcion: "OTRO", monto_centavos: -100, moneda: "MXN" }], "b".repeat(64));
  db.close();
  assert.equal(filasDelLibro(rutas.db).estados, 2);
  const d = cfo("deshacer", "1");
  assert.equal(d.status, 0, d.stderr);
  const l = openLedger(rutas.db);
  assert.deepEqual(l.prepare("SELECT origen_sha256 sha FROM estado_cuenta").all().map((x) => x.sha), ["b".repeat(64)]);
  assert.equal(l.prepare("SELECT COUNT(*) n FROM estado_retirado").get().n, 1, "el retiro deja huella");
  l.close();
  assert.ok(existsSync(join(rutas.raiz, "data", "estados_cuenta", "bbva", "2026-01.pdf")));
  assert.deepEqual(entradas(rutas.historial).map((e) => e.acto), ["cargar", "deshacer"]);
});

test("carga: un PDF de imagen (OCR) en la bandeja no entra, no deja acto y espera al capitán", () => {
  const { rutas, cfo } = hogar();
  const pdf = join(rutas.raiz, "data", "estados_cuenta", "bbva", "2026-01.pdf");
  const r0 = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), pdf, "--imagen"], { encoding: "utf8" });
  assert.equal(r0.status, 0, r0.stderr);
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /cargué 0 estado\(s\); esperan al capitán: por-ocr=1/);
  assert.deepEqual(filasDelLibro(rutas.db), { estados: 0, transacciones: 0 });
  assert.deepEqual(entradas(rutas.historial), []);
});

test("regla: cinco confirmaciones hacia una categoría sólo-override no escriben regla", async () => {
  const { rutas, cfo } = hogar();
  const hashes = await libroConComercio(rutas);
  writeFileSync(rutas.local, textoDeJson(localVacio()));
  const antes = readFileSync(rutas.local, "utf8");
  confirmar(rutas, hashes.slice(0, 5), Array(5).fill("gasto.boda"));
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  // Ni siquiera hay propuesta que intentar: una categoría sólo-override no admite regla.
  assert.match(r.stdout, /volví regla 0 categoría\(s\); esperan al capitán: ninguno\n/);
  assert.equal(readFileSync(rutas.local, "utf8"), antes);
  assert.deepEqual(entradas(rutas.historial), []);
});

test("regla: cinco confirmaciones cuya regla le quitaría filas a otra categoría no escriben regla", async () => {
  const { rutas, cfo } = hogar();
  const hashes = await libroConComercio(rutas);
  // La sexta fila del comercio la gobierna hoy la taxonomía (suscripciones): la regla nueva se la robaría.
  const db = openLedger(rutas.db);
  db.prepare("UPDATE transaccion SET descripcion = descripcion || ' NETFLIX' WHERE descripcion LIKE '%ZORVEX PONIENTE'").run();
  db.close();
  writeFileSync(rutas.local, textoDeJson(localVacio()));
  const antes = readFileSync(rutas.local, "utf8");
  confirmar(rutas, hashes.slice(0, 5), Array(5).fill("gasto.despensa"));
  const r = cfo("correr");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /volví regla 0 categoría\(s\); esperan al capitán: quitaria-a-otra-categoria=1/);
  assert.equal(readFileSync(rutas.local, "utf8"), antes);
  assert.deepEqual(entradas(rutas.historial), []);
});

test("carga: «Deshacer» en un mes congelado se niega y no cambia el libro ni la bitácora", () => {
  const { rutas, cfo } = hogar();
  estado(rutas, "bbva", "2026-01", BBVA);
  assert.equal(cfo("correr").status, 0);
  const l = openLedger(rutas.db);
  congelarMes(l, { institucion: "bbva", periodo: "2026-01", motivo: "prueba", congelado_en: "2026-05-01" });
  l.close();
  const libro = filasDelLibro(rutas.db);
  const hist = readFileSync(rutas.historial, "utf8");
  const d = cfo("deshacer", "1");
  assert.equal(d.status, 1);
  assert.match(d.stderr, /mes-congelado/);
  assert.deepEqual(filasDelLibro(rutas.db), libro);
  assert.equal(readFileSync(rutas.historial, "utf8"), hist);
});
