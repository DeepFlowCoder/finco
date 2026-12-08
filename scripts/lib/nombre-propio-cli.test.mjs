// Tests de la transferencia A TI MISMO por tu nombre por los CLI (recibo 0329): `categorizar` (probar y
// aplicar) dice «N a ti mismo (por tu nombre)» o que no sabe tu nombre; `categorizacion-local nombre-propio`
// declara el nombre por STDIN, contra los participantes del modelo, y simula en conteos; el atajo
// `sh ops/categorias.sh nombre-propio` pregunta y guarda con «s». Y LA FUGA: el nombre y la etiqueta
// son CENTINELAS que no pueden aparecer en ninguna salida de terminal (ni con `ver --textos`).
//
// Ledger SINTÉTICO en un sqlite de descarte: carpetas `banco-sintetico/*`, importes redondos, nombres
// inventados.
//
// Correr: node --test scripts/lib/nombre-propio-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones, insertDetallesDeTransferencia } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const DEB = "_cuentas/banco-sintetico/cheques";
const DEB2 = "_cuentas/banco-sintetico/ahorro";
const SALIDA = "PAGO TRANSFERENCIA SPEI HORA 10:11:12";
const ENTRADA = "ABONO TRANSFERENCIA SPEI HORA 10:20:30";
// Los CENTINELAS: nada de esto puede salir a una terminal.
const NOMBRE = "Ximena Qzórro Vántek";
const ETIQUETA = "Xiwkapil";
const TERCERO = "Persona Centinela QZXW";
const CENTINELAS = ["ximena", "qzorro", "qzórro", "vantek", "vántek", "xiwkapil", "centinela", "qzxw"];

// [institución, fecha, descripción, monto, beneficiario]
const FILAS = [
  [DEB, "2026-03-10", SALIDA, -50000, "QZORRO VANTEK XIMENA"], // a ti, apellidos primero
  [DEB2, "2026-03-11", ENTRADA, 50000, null], // su entrada en tu otra cuenta
  [DEB, "2026-03-12", SALIDA, -60000, "XIMENA QZORRO VANTEK"], // a ti, fuera del ledger
  [DEB, "2026-03-15", SALIDA, -12300, TERCERO], // un tercero
  [DEB, "2026-03-16", SALIDA, -45600, "QZORRO VANTEK LUCIO"], // se parece: un pariente
  [DEB, "2026-03-25", "SPEI RECIBIDO XIMENA QZORRO VANTEK DESDE AHORRO", 30000, null], // regresa de tu cuenta de rendimiento
  [DEB, "2026-03-26", "SPEI RECIBIDO PERSONA CENTINELA QZXW", 31000, null], // de un tercero: ingreso
];

function ledger(dir, participantes = [ETIQUETA], filasDelLibro = FILAS) {
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  for (const inst of [DEB, DEB2]) {
    const sha = createHash("sha256").update(inst).digest("hex");
    const id = insertEstado(db, { institucion: inst, periodo: "2026-03", archivo: "x.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', 'activo', 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(inst, sha);
    const filas = filasDelLibro.filter((f) => f[0] === inst);
    insertTransacciones(db, id, filas.map(([, fecha, descripcion, monto_centavos]) => ({ fecha, descripcion, monto_centavos, moneda: "MXN" })), sha);
    const hashes = db.prepare("SELECT linea_hash FROM transaccion WHERE estado_id = ? ORDER BY ordinal").all(id).map((r) => r.linea_hash);
    const detalles = filas.map((f, i) => (f[4] ? { linea_hash: hashes[i], beneficiario: f[4] } : null)).filter(Boolean);
    insertDetallesDeTransferencia(db, id, detalles, { fuente: "ingesta", lectura: "texto" });
  }
  for (const p of participantes) db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?, 'sintetica')").run(p);
  db.close();
  return ruta;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;
function sinFuga(texto, donde) {
  for (const c of CENTINELAS) assert.equal(texto.toLowerCase().includes(c), false, `${donde}: salió el centinela «${c}»`);
}
function enDescarte(fn, participantes, filasDelLibro) {
  const dir = mkdtempSync(join(tmpdir(), "nombre-propio-"));
  try {
    return fn({ dir, db: ledger(dir, participantes, filasDelLibro), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json") });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const categorizar = (r, extra = []) => node(["scripts/categorizar.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store, ...extra]);
const declarar = (r, nombre, extra = []) => node(["scripts/categorizacion-local.mjs", "nombre-propio", "--db", r.db, "--local", r.local, "--hoy", "2026-10-09", ...extra], { input: `${nombre}\n` });
function categoriasEscritas(r) {
  const db = openLedger(r.db);
  try {
    return db.prepare("SELECT c.categoria, c.regla FROM transaccion t JOIN categorizacion c ON c.transaccion_id = t.id ORDER BY t.fecha").all().map((x) => `${x.categoria}|${x.regla}`);
  } finally { db.close(); }
}

test("§NPCLI-1 · sin tu nombre completo, probar lo DICE y dice cómo declararlo; nada cambia", () => {
  enDescarte((r) => {
    const p = categorizar(r, ["--dry-run"]);
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, /\n {6}a ti mismo: no sé tu nombre completo — decláralo con sh ops\/categorias\.sh nombre-propio\n/);
    assert.doesNotMatch(p.stdout, /a ti mismo \(por tu nombre\)|desde ti mismo/);
    assert.match(p.stdout, / 4 a un tercero: siguen POR DECLARAR/);
    sinFuga(salida(p), "probar sin nombre");
  });
});

test("§NPCLI-2 · el nombre se DECLARA por stdin contra el participante del modelo: simula en conteos, guarda con --confirmar", () => {
  enDescarte((r) => {
    const s = declarar(r, NOMBRE);
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /nombre propio nuevo #1 → mecanica\.traspaso-propio · de tu participante #1\n {2}casa con 2 transferencia\(s\) de salida y 1 entrada\(s\) · 1 se parece\(n\) sin serlo \(no se adivina\)\n {2}respecto de hoy cambiarían: \n {4}ingreso\.transferencia→mecanica\.traspaso-propio=2\n {4}sin-categoria→mecanica\.traspaso-propio=2\n {2}\(simulación/);
    assert.equal(existsSync(r.local), false, "sin --confirmar no se escribe");
    sinFuga(salida(s), "nombre-propio (simulación)");
    const c = declarar(r, NOMBRE, ["--confirmar"]);
    assert.equal(c.status, 0, salida(c));
    sinFuga(salida(c), "nombre-propio (confirmar)");
    assert.deepEqual(JSON.parse(readFileSync(r.local, "utf8")).nombres_propios, [{ participante: ETIQUETA, nombre: NOMBRE, declarada_en: "2026-10-09" }]);
    for (const extra of [[], ["--textos"]]) {
      const ver = node(["scripts/categorizacion-local.mjs", "ver", "--db", r.db, "--local", r.local, ...extra]);
      assert.equal(ver.status, 0, salida(ver));
      assert.match(ver.stdout, /nombre propio #1 → mecanica\.traspaso-propio · de tu participante #1 · 3 palabras · declarada 2026-10-09/);
      sinFuga(salida(ver), `ver ${extra.join(" ")}`);
    }
    // Repetido (en otro orden), incompleto, o de un participante que el modelo no tiene: se niega sin repetirlo.
    const rep = declarar(r, "VANTEK QZORRO XIMENA");
    assert.equal(rep.status, 1);
    assert.match(rep.stderr, /\[nombre-repetido\]/);
    const corto = declarar(r, "Qzorro");
    assert.equal(corto.status, 1);
    assert.match(corto.stderr, /\[nombre-incompleto\]/);
    const ajeno = declarar(r, "Otro Nombre Qzorro", ["--participante", "Nadie"]);
    assert.equal(ajeno.status, 1);
    assert.match(ajeno.stderr, /\[participante-inexistente\]/);
    for (const x of [rep, corto, ajeno]) sinFuga(salida(x), "negativas");
    // aplicar: las dos piernas de la que tiene entrada, la de fuera del ledger, la que regresa, y los terceros intactos.
    const a = categorizar(r);
    assert.equal(a.status, 0, salida(a));
    assert.match(a.stdout, /\n {6}2 a ti mismo \(por tu nombre\)\n/);
    assert.match(a.stdout, /\n {6}1 de los de un tercero se parece\(n\) a tu nombre sin serlo: no se adivina/);
    assert.match(a.stdout, /\n {2}1 entrada\(s\) desde ti mismo \(por tu nombre\): traspaso, no ingreso\n/);
    sinFuga(salida(a), "aplicar");
    const escritas = categoriasEscritas(r);
    assert.equal(escritas.filter((x) => x === "mecanica.traspaso-propio|destino:nombre-propio").length, 3);
    assert.equal(escritas.filter((x) => x === "mecanica.traspaso-propio|remitente:nombre-propio").length, 1);
    assert.equal(escritas.at(-1).split("|")[0], "ingreso.transferencia", "la del tercero sigue siendo ingreso");
    const j = categorizar(r, ["--dry-run", "--json"]);
    assert.equal(JSON.parse(j.stdout).estructura.destino.aTiMismo, 2);
    assert.equal(JSON.parse(j.stdout).estructura.destino.entradasPropias, 1);
    sinFuga(salida(j), "probar --json");
    // Quitarlo lo saca.
    const q = node(["scripts/categorizacion-local.mjs", "quitar", "--nombre", "1", "--db", r.db, "--local", r.local, "--confirmar"]);
    assert.equal(q.status, 0, salida(q));
    sinFuga(salida(q), "quitar");
    assert.equal("nombres_propios" in JSON.parse(readFileSync(r.local, "utf8")), false);
  });
});

test("§NPCLI-3 · con VARIOS participantes hay que decir cuál; sin participantes no hay a quién atarlo", () => {
  enDescarte((r) => {
    const sinDecir = declarar(r, NOMBRE);
    assert.equal(sinDecir.status, 2, salida(sinDecir));
    assert.match(sinDecir.stderr, /el modelo tiene 2 participantes: di de quién es con --participante <etiqueta>/);
    sinFuga(salida(sinDecir), "varios participantes");
    const dicho = declarar(r, NOMBRE, ["--participante", "otra persona", "--confirmar"]);
    assert.equal(dicho.status, 0, salida(dicho));
    assert.equal(JSON.parse(readFileSync(r.local, "utf8")).nombres_propios[0].participante, "Otra Persona", "la etiqueta como la tiene el modelo");
  }, [ETIQUETA, "Otra Persona"]);
  enDescarte((r) => {
    const nadie = declarar(r, NOMBRE);
    assert.equal(nadie.status, 1, salida(nadie));
    assert.match(nadie.stderr, /\[sin-participantes\]/);
  }, []);
});

test("§NPCLI-4 · el atajo: `sh ops/categorias.sh nombre-propio` pregunta, simula y guarda con «s»; `probar` dice a ti mismo", () => {
  enDescarte((r) => {
    const env = { ...process.env, FC_DB: r.db, FC_LOCAL: r.local, FC_STORE: r.store, FC_SESION: r.sesion };
    const no = spawnSync("bash", ["ops/categorias.sh", "nombre-propio"], { cwd: ROOT, encoding: "utf8", env, input: `\n${NOMBRE}\n\nn\n` });
    assert.equal(no.status, 0, salida(no));
    assert.match(no.stdout, /no se guardó nada/);
    assert.equal(existsSync(r.local), false);
    const sh = spawnSync("bash", ["ops/categorias.sh", "nombre-propio"], { cwd: ROOT, encoding: "utf8", env, input: `\n${NOMBRE}\nyo en el otro banco\ns\n` });
    assert.equal(sh.status, 0, salida(sh));
    assert.match(sh.stdout, /✓ guardado/);
    assert.equal(JSON.parse(readFileSync(r.local, "utf8")).nombres_propios[0].nota, "yo en el otro banco");
    const p = spawnSync("bash", ["ops/categorias.sh", "probar"], { cwd: ROOT, encoding: "utf8", env });
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, /\n {6}2 a ti mismo \(por tu nombre\)\n/);
    for (const x of [no, sh, p]) sinFuga(x.stdout + x.stderr, "atajo");
  });
});

test("§NPCLI-5 · POR QUÉ NO (recibo 0330): con tu nombre, probar desglosa las entradas que no se movieron; sin él, nada nuevo", () => {
  // Un rendimiento con tu nombre: la taxonomía ya lo llamó rendimiento y no se mueve.
  const conRendimiento = [...FILAS, [DEB, "2026-03-24", "INTERESES GANADOS XIMENA QZORRO VANTEK", 1200, null]];
  enDescarte((r) => {
    const antes = categorizar(r, ["--dry-run"]);
    assert.equal(antes.status, 0, salida(antes));
    assert.doesNotMatch(antes.stdout, /por qué no se movieron|en otro campo:/, "sin tu nombre la salida es la de siempre");
    assert.equal(declarar(r, NOMBRE, ["--confirmar"]).status, 0);
    const p = categorizar(r, ["--dry-run"]);
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, new RegExp([
      "\\n {2}1 entrada\\(s\\) desde ti mismo \\(por tu nombre\\): traspaso, no ingreso",
      " {6}tu nombre en la descripción de un abono: 2 lo llevan · 0 se parece\\(n\\) — por qué no se movieron \\(sólo conteos\\):",
      " {8}ya tenían categoría, no se mueven \\(origen · categoría\\):",
      " {13}1 {2}taxonomia · ingreso\\.rendimientos",
      " {8}en otro campo: 0 abono\\(s\\) con detalle de transferencia en el libro · 0 con tu nombre sólo ahí \\(esos se mueven si nadie los reclamó\\)\\n",
    ].join("\\n")));
    assert.doesNotMatch(p.stdout, /ninguna descripción|reclamó otra capa/);
    sinFuga(salida(p), "probar con diagnóstico");
    const j = categorizar(r, ["--dry-run", "--json"]);
    assert.deepEqual(JSON.parse(j.stdout).estructura.destino.diagnosticoEntradas, {
      conTuNombre: { propio: 2, parecido: 0 }, conCategoria: { taxonomia: { "ingreso.rendimientos": { propio: 1, parecido: 0 } } }, reclamadas: {}, conDetalle: 0, nombreSoloEnDetalle: 0,
    });
    sinFuga(salida(j), "probar --json con diagnóstico");
  }, [ETIQUETA], conRendimiento);
  // Si ninguna descripción lo lleva, lo DICE: el nombre no está donde se busca.
  const sinTuNombre = FILAS.filter((f) => !/XIMENA/.test(f[2]));
  enDescarte((r) => {
    assert.equal(declarar(r, NOMBRE, ["--confirmar"]).status, 0);
    const a = categorizar(r);
    assert.equal(a.status, 0, salida(a));
    assert.match(a.stdout, /\n {2}0 entrada\(s\) desde ti mismo \(por tu nombre\): traspaso, no ingreso\n {6}tu nombre en la descripción de un abono: 0 lo llevan · 0 se parece\(n\) — por qué no se movieron \(sólo conteos\):\n {8}ninguna descripción de un abono lleva tu nombre: no está donde se busca\n/);
    sinFuga(salida(a), "aplicar sin tu nombre en las entradas");
  }, [ETIQUETA], sinTuNombre);
});
