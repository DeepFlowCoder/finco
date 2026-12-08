// Tests del DESTINO de una transferencia de salida por los CLI y la PANTALLA (recibo 0328): `categorizar`
// (probar y aplicar, y su atajo), declarar una cuenta propia, la sesión de grupos en la terminal, y el
// grupo POR DESTINATARIO contestado en la pantalla de la app. Y LA FUGA: el beneficiario, el concepto y
// la terminación son CENTINELAS que no pueden aparecer en ninguna salida de terminal (sí en la pantalla,
// que es para la que existe el nombre).
//
// Ledger SINTÉTICO en un sqlite de descarte: carpetas `banco-sintetico/*`, importes redondos, nombres y
// números de fantasía.
//
// Correr: node --test scripts/lib/destino-transferencia-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones, insertTerminaciones, insertDetallesDeTransferencia } from "./ledger.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

// Un número de cuenta ENTERO (18 dígitos), armado aquí: el repo no guarda uno escrito.
const LARGA = ["0121", "8000", "1122", "3344", "56"].join("") + "78";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const DEB = "_cuentas/banco-sintetico/cheques";
const DEB2 = "_cuentas/banco-sintetico/ahorro";
const TAR = "banco-sintetico/tarjeta";
const SALIDA = "PAGO TRANSFERENCIA SPEI HORA 10:11:12";
const ENTRADA = "ABONO TRANSFERENCIA SPEI HORA 10:20:30";
// Los CENTINELAS: nada de esto puede salir a una terminal.
const BENEFICIARIO = "Persona Centinela QZXW";
const CONCEPTO = "CONCEPTO CENTINELA WXZQ";
const TERM_TARJETA = "4321";
const TERM_CUENTA = "8765";
const TERM_TERCERO = "9182";
const CENTINELAS = ["centinela", "qzxw", "wxzq", TERM_TARJETA, TERM_CUENTA, TERM_TERCERO];

// [institución, fecha, descripción, monto, detalle]
const FILAS = [
  [DEB, "2026-03-10", SALIDA, -50000, { terminacion: TERM_TARJETA }],
  [TAR, "2026-03-11", ENTRADA, 50000, null],
  [DEB, "2026-03-12", SALIDA, -70000, { terminacion: TERM_CUENTA }],
  [DEB2, "2026-03-12", ENTRADA, 70000, null],
  [DEB, "2026-03-15", SALIDA, -12300, { terminacion: TERM_TERCERO, beneficiario: BENEFICIARIO, concepto: CONCEPTO }],
  [DEB, "2026-03-20", SALIDA, -45600, { terminacion: TERM_TERCERO, beneficiario: BENEFICIARIO.toUpperCase() }],
  [DEB, "2026-03-21", SALIDA, -20000, { concepto: "RENTA MARZO" }],
  [DEB, "2026-03-25", SALIDA, -99900, null],
];

function ledger(dir) {
  const ruta = join(dir, "l.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  for (const [inst, conv] of [[DEB, "activo"], [DEB2, "activo"], [TAR, "deuda"]]) {
    const sha = createHash("sha256").update(inst).digest("hex");
    const id = insertEstado(db, { institucion: inst, periodo: "2026-03", archivo: "x.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', ?, 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(inst, conv, sha);
    const filas = FILAS.filter((f) => f[0] === inst);
    insertTransacciones(db, id, filas.map(([, fecha, descripcion, monto_centavos]) => ({ fecha, descripcion, monto_centavos, moneda: "MXN" })), sha);
    const hashes = db.prepare("SELECT linea_hash FROM transaccion WHERE estado_id = ? ORDER BY ordinal").all(id).map((r) => r.linea_hash);
    const detalles = filas.map((f, i) => (f[4] ? { linea_hash: hashes[i], ...f[4] } : null)).filter(Boolean);
    insertDetallesDeTransferencia(db, id, detalles, { fuente: "ingesta", lectura: "ocr" });
    if (inst === TAR) insertTerminaciones(db, id, [{ terminacion: TERM_TARJETA, rol: "titular" }]);
  }
  db.close();
  return ruta;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;
function sinFuga(texto, donde) {
  for (const c of CENTINELAS) assert.equal(texto.toLowerCase().includes(c.toLowerCase()), false, `${donde}: salió el centinela «${c}»`);
}
function enDescarte(fn) {
  const dir = mkdtempSync(join(tmpdir(), "destino-"));
  try {
    return fn({ dir, db: ledger(dir), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json") });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const categorizar = (r, extra = []) => node(["scripts/categorizar.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store, ...extra]);
const declararCuenta = (r, term, extra = []) => node(["scripts/categorizacion-local.mjs", "cuenta-propia", "--db", r.db, "--local", r.local, "--hoy", "2026-10-09", ...extra], { input: `${term}\n` });
function categoriasEscritas(r) {
  const db = openLedger(r.db);
  try {
    return db.prepare("SELECT t.id, c.categoria, c.regla FROM transaccion t JOIN categorizacion c ON c.transaccion_id = t.id ORDER BY t.fecha, t.monto_centavos").all().map((x) => `${x.categoria}|${x.regla}`);
  } finally { db.close(); }
}

test("§DCLI-1 · probar dice el destino en conteos; aplicar escribe pago-deuda en las DOS piernas; ni un centinela", () => {
  enDescarte((r) => {
    const p = categorizar(r, ["--dry-run"]);
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, /\n {2}destino: 5 transferencia\(s\) de salida traen debajo a dónde fueron:\n {6}1 a tu tarjeta \(pago a deuda\) · 0 a tu cuenta \(traspaso\) · 1 por su concepto\n {6}a ti mismo: no sé tu nombre completo — decláralo con sh ops\/categorias\.sh nombre-propio\n {6}1 entrada\(s\) del mismo pago o traspaso, movida\(s\) con su salida\n {6}de esas a tu tarjeta o tu cuenta, 1 con la terminación leída por OCR\n {6}2 a un tercero: siguen POR DECLARAR; en la pantalla de grupos van por destinatario \(sh ops\/app\.sh abrir\)\n {6}1 sin destino que decida: transferencia de salida, el banco no dice a quién\n/);
    sinFuga(salida(p), "probar");
    const j = categorizar(r, ["--dry-run", "--json"]);
    assert.equal(j.status, 0, salida(j));
    assert.deepEqual(JSON.parse(j.stdout).estructura.destino, {
      conDetalle: 5, yaConCategoria: 0, aTarjeta: 1, aCuentaPropia: 0, porConcepto: 1, piernas: 1, ambiguos: 0, aTercero: 2, sinDestino: 1, porLectura: { texto: 0, ocr: 1 },
      // Sin un nombre del hogar (recibo 0329): ceros.
      aTiMismo: 0, parecidos: 0, nombresConocidos: 0, entradasPropias: 0, entradasParecidas: 0, entradasSinDiscriminar: 0,
    });
    sinFuga(salida(j), "probar --json");
    const a = categorizar(r);
    assert.equal(a.status, 0, salida(a));
    sinFuga(salida(a), "aplicar");
    const c = categoriasEscritas(r);
    assert.ok(c.filter((x) => x === "mecanica.pago-deuda|destino:tarjeta").length === 2, c.join("\n"));
    assert.ok(c.includes("gasto.vivienda|concepto:renta"));
  });
});

test("§DCLI-2 · una cuenta propia se DECLARA por stdin, simula en conteos, y con --confirmar mueve las dos piernas", () => {
  enDescarte((r) => {
    const s = declararCuenta(r, TERM_CUENTA, ["--institucion", DEB2]);
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /cuenta propia nueva #1 → mecanica\.traspaso-propio · _cuentas\/banco-sintetico\/ahorro\n {2}respecto de hoy cambiarían: \n {4}ingreso\.transferencia→mecanica\.traspaso-propio=1\n {4}sin-categoria→mecanica\.traspaso-propio=1\n {2}\(simulación/);
    assert.equal(existsSync(r.local), false, "sin --confirmar no se escribe");
    sinFuga(salida(s), "cuenta-propia (simulación)");
    const c = declararCuenta(r, TERM_CUENTA, ["--institucion", DEB2, "--confirmar"]);
    assert.equal(c.status, 0, salida(c));
    assert.deepEqual(JSON.parse(readFileSync(r.local, "utf8")).cuentas_propias, [{ terminacion: TERM_CUENTA, institucion: DEB2, declarada_en: "2026-10-09" }]);
    const ver = node(["scripts/categorizacion-local.mjs", "ver", "--db", r.db, "--local", r.local]);
    assert.match(ver.stdout, /cuenta propia #1 → mecanica\.traspaso-propio · _cuentas\/banco-sintetico\/ahorro · declarada 2026-10-09/);
    sinFuga(salida(ver), "ver");
    assert.match(node(["scripts/categorizacion-local.mjs", "ver", "--local", r.local, "--textos"]).stdout, new RegExp(`termina en ${TERM_CUENTA}`), "con --textos, a TU terminal");
    // Repetirla, o una que no es terminación, se niega sin repetir el número.
    const rep = declararCuenta(r, TERM_CUENTA);
    assert.equal(rep.status, 1);
    assert.match(rep.stderr, /\[terminacion-repetida\]/);
    const larga = declararCuenta(r, LARGA);
    assert.equal(larga.status, 1);
    assert.equal(salida(larga).includes(LARGA), false);
    const a = categorizar(r);
    assert.equal(a.status, 0, salida(a));
    assert.equal(categoriasEscritas(r).filter((x) => x === "mecanica.traspaso-propio|destino:cuenta-propia").length, 2);
    // Quitarla la saca y la composición vuelve.
    const q = node(["scripts/categorizacion-local.mjs", "quitar", "--cuenta", "1", "--db", r.db, "--local", r.local, "--confirmar"]);
    assert.equal(q.status, 0, salida(q));
    assert.equal("cuentas_propias" in JSON.parse(readFileSync(r.local, "utf8")), false);
  });
});

test("§DCLI-3 · el atajo: `sh ops/categorias.sh cuenta-propia` pregunta, simula y guarda con «s»; `probar` dice el destino", () => {
  enDescarte((r) => {
    const env = { ...process.env, FC_DB: r.db, FC_LOCAL: r.local, FC_STORE: r.store, FC_SESION: r.sesion };
    const sh = spawnSync("bash", ["ops/categorias.sh", "cuenta-propia"], { cwd: ROOT, encoding: "utf8", env, input: `${TERM_CUENTA}\n${DEB2}\nahorro\ns\n` });
    assert.equal(sh.status, 0, salida(sh));
    assert.match(sh.stdout, /✓ guardada/);
    assert.equal(JSON.parse(readFileSync(r.local, "utf8")).cuentas_propias[0].nota, "ahorro");
    const p = spawnSync("bash", ["ops/categorias.sh", "probar"], { cwd: ROOT, encoding: "utf8", env });
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, / 1 a tu tarjeta \(pago a deuda\) · 1 a tu cuenta \(traspaso\) · 1 por su concepto/);
    assert.match(p.stdout, / 2 entrada\(s\) del mismo pago o traspaso/);
    sinFuga(salida(p), "ops probar");
    sinFuga(salida(sh), "ops cuenta-propia");
  });
});

test("§DCLI-4 · la TERMINAL no presenta el grupo por destinatario (sólo lo cuenta); medir, formas y proponer tampoco lo nombran", () => {
  enDescarte((r) => {
    const s = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", r.db, "--local", r.local, "--sesion", r.sesion, "--reclasificaciones", r.store, "--hoy", "2026-10-09"], { input: "q\n" });
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /\n {2}1 grupo\(s\) por DESTINATARIO: sólo en la pantalla\n/);
    assert.doesNotMatch(s.stdout, /━━ GRUPO/, "la terminal no le presenta el grupo del destinatario");
    sinFuga(salida(s), "grupos sesion");
    const m = node(["scripts/categorizacion-grupos.mjs", "medir", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store]);
    assert.equal(m.status, 0, salida(m));
    assert.match(m.stdout, /· 1 por destinatario, se contestan en la pantalla\)/);
    sinFuga(salida(m), "grupos medir");
    const f = node(["scripts/formas-transferencia.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store]);
    assert.equal(f.status, 0, salida(f));
    sinFuga(salida(f), "formas");
    const pr = node(["scripts/proponer-reglas.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store]);
    assert.equal(pr.status, 0, salida(pr));
    sinFuga(salida(pr), "proponer-reglas");
  });
});

test("§DCLI-5 · la PANTALLA nombra al destinatario y lo resuelve: simula, guarda un override por fila, y la composición lo toma", () => {
  enDescarte((r) => {
    const ctx = { rutas: { db: r.db, local: r.local, store: r.store, sesion: r.sesion, taxonomia: join(ROOT, "taxonomy.json") }, hoy: "2026-10-09", apagar: () => {} };
    const pedir = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx });
    // El grupo del destinatario es el que más pesa de lo que falta: la tarjeta de la pantalla.
    const g = pedir("GET", RUTAS.grupos);
    assert.equal(g.codigo, 200, g.errores?.join(","));
    assert.match(g.cuerpo, /A: persona centinela qzxw/, "la pantalla dice a quién");
    assert.match(g.cuerpo, /Cada uno de sus <b>2 movimientos<\/b> queda con la categoría que elijas/);
    const grupo = g.cuerpo.match(/name="grupo" value="(d\|cargo\|[^"]+)"/)[1];
    const sim = pedir("POST", RUTAS.gruposSimular, { grupo, categoria: "gasto.compras" });
    assert.equal(sim.codigo, 200, sim.errores?.join(","));
    assert.equal(existsSync(r.store), false, "simular no escribe");
    const token = sim.cuerpo.match(/name="token" value="([0-9a-f]{64})"/g).map((x) => x.slice(-65, -1)).at(-1);
    const guardado = pedir("POST", RUTAS.gruposGuardar, { grupo, accion: "categoria", categoria: "gasto.compras", token });
    assert.equal(guardado.codigo, 200, guardado.errores?.join(","));
    assert.match(guardado.cuerpo, /Marcaste 2 movimiento\(s\) de este destinatario/);
    const store = JSON.parse(readFileSync(r.store, "utf8"));
    assert.equal(store.overrides.length, 2);
    assert.deepEqual([...new Set(store.overrides.map((o) => o.categoria))], ["gasto.compras"]);
    sinFuga(JSON.stringify(store), "el store guarda filas, no nombres");
    const a = categorizar(r);
    assert.equal(a.status, 0, salida(a));
    assert.equal(categoriasEscritas(r).filter((x) => x === "gasto.compras|manual").length, 2);
  });
});

test("§DCLI-6 · sin la tabla del detalle (libro viejo) se categoriza como siempre y sin la línea del destino", () => {
  enDescarte((r) => {
    const db = openLedger(r.db);
    db.exec("DROP TABLE transferencia_detalle");
    db.close();
    const p = categorizar(r, ["--dry-run"]);
    assert.equal(p.status, 0, salida(p));
    assert.doesNotMatch(p.stdout, /destino:/);
    assert.match(p.stdout, /lado-contradicho:ingreso\.transferencia/);
  });
});
