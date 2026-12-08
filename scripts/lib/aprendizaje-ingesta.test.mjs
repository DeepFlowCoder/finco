// Tests del registro de APRENDIZAJE del carril manual. Fixtures SINTÉTICAS.
//   node --test scripts/lib/aprendizaje-ingesta.test.mjs
//
// Dos mitades: (1) el ESQUEMA cerrado — la tabla no puede guardar datos financieros, y eso se
// mide sobre la migración real; (2) el RESUMEN — ceros, dominante, empate, sin-datos, y una
// salida que jamás filtra un importe, una descripción, una fecha financiera, un token completo
// ni un motivo libre.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./ledger.mjs";
import {
  construirEventosDeAprendizaje, validarEvento, resumirAprendizaje, lineasDeResumen,
  parseDeltaDeGlifos, transicionDeGlifo,
} from "./aprendizaje-ingesta.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");

const hecho = (modo, extra = {}) => ({
  modo_fallo: modo,
  operacion: modo === "fila-ausente" ? "agregar" : "sustituir",
  direccion: modo === "fila-ausente" ? "cargo" : modo === "importe-mal-leido" ? "cargo" : modo === "direccion-mal-leida" ? "abono" : null,
  fila_ref: modo === "sin-asercion" ? null : (extra.ref ?? "p1:1"),
  campo_asercion: modo === "sin-asercion" ? "saldo_cierre" : null,
  delta_glifos: modo === "importe-mal-leido" ? [{ tipo: "sustitucion", de: "8", a: "0" }] : modo === "fecha-mal-leida" ? [{ tipo: "sustitucion", de: "5", a: "6" }] : [],
  n_cambios_glifo: modo === "importe-mal-leido" || modo === "fecha-mal-leida" ? 1 : 0,
  campos_provistos: modo === "fila-ausente" ? { fecha: true, descripcion: true, importe: true } : null,
  ...extra,
});

test("esquema cerrado — la tabla NO tiene columnas de importe, descripción, fecha, token ni motivo", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  const cols = db.prepare("PRAGMA table_info(aprendizaje_ingesta)").all().map((c) => c.name);
  for (const prohibida of ["importe", "importe_centavos", "monto", "monto_centavos", "descripcion", "fecha", "fecha_movimiento", "token", "token_anterior", "token_posterior", "motivo", "nota"]) {
    assert.ok(!cols.includes(prohibida), `columna sensible presente: ${prohibida}`);
  }
  // Y las claves que SÍ tiene que tener (la identidad del evento, sin datos).
  for (const esperada of ["id", "creado_en", "estado_id", "perfil", "fila_ref", "modo_fallo", "operacion", "direccion", "campo_asercion", "delta_glifos", "n_cambios_glifo", "campos_provistos", "ancla_de_clase", "fuente_estado", "decidido_por_capitan", "asercion_posible", "cuadre_exacto", "composicion_cierra"]) {
    assert.ok(cols.includes(esperada), `falta la columna: ${esperada}`);
  }
  db.close();
});

test("validarEvento — rechaza un campo sensible y un motivo fuera de vocabulario, por su nombre", () => {
  const e = construirEventosDeAprendizaje([hecho("importe-mal-leido")], { perfil: "santander-crédito", creado_en: "2026-09-25T00:00:00.000Z" })[0];
  assert.doesNotThrow(() => validarEvento(e));
  assert.throws(() => validarEvento({ ...e, importe_centavos: 1234 }), /campo no permitido: importe_centavos/);
  assert.throws(() => validarEvento({ ...e, descripcion: "un texto" }), /campo no permitido: descripcion/);
  assert.throws(() => validarEvento({ ...e, motivo: "libre" }), /campo no permitido: motivo/);
  assert.throws(() => validarEvento({ ...e, modo_fallo: "otra-causa" }), /modo_fallo desconocido/);
  assert.throws(() => validarEvento({ ...e, operacion: "borrar" }), /operacion desconocida/);
  // Un delta con más de un glifo por lado es un token disfrazado: se rechaza.
  assert.throws(() => validarEvento({ ...e, delta_glifos: JSON.stringify([{ tipo: "sustitucion", de: "23", a: "30" }]) }), /más de un glifo/);
});

test("resumen — con ceros: los cinco modos salen, aunque su conteo sea cero", () => {
  const eventos = construirEventosDeAprendizaje([
    hecho("importe-mal-leido", { ref: "p1:1" }),
    hecho("importe-mal-leido", { ref: "p1:2" }),
  ], { perfil: "santander-crédito", creado_en: "2026-09-25T00:00:00.000Z" });
  const r = resumirAprendizaje(eventos);
  assert.equal(r.sin_datos, false);
  assert.equal(r.total, 2);
  assert.deepEqual(r.por_modo.map((p) => p.modo), ["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"]);
  assert.equal(r.por_modo.find((p) => p.modo === "direccion-mal-leida").n, 0, "la quinta causa también declara su cero");
  assert.equal(r.por_modo.find((p) => p.modo === "fila-ausente").n, 0, "el cero se declara, no se esconde");
  assert.equal(r.por_modo.find((p) => p.modo === "importe-mal-leido").n, 2);
  assert.equal(r.dominante, "importe-mal-leido");
  assert.equal(r.empate, false);
});

test("resumen — dominante único y empate declarado", () => {
  const dom = resumirAprendizaje(construirEventosDeAprendizaje([
    hecho("importe-mal-leido"), hecho("importe-mal-leido"), hecho("fila-ausente"),
  ], { perfil: "x", creado_en: "2026-09-25T00:00:00.000Z" }));
  assert.equal(dom.dominante, "importe-mal-leido");
  assert.equal(dom.empate, false);

  const emp = resumirAprendizaje(construirEventosDeAprendizaje([
    hecho("importe-mal-leido"), hecho("fila-ausente"), hecho("fecha-mal-leida"), hecho("sin-asercion"),
  ], { perfil: "x", creado_en: "2026-09-25T00:00:00.000Z" }));
  assert.equal(emp.dominante, null);
  assert.equal(emp.empate, true);
});

test("resumen — sin-datos: sin registros no se presentan ceros como aprendizaje medido", () => {
  const r = resumirAprendizaje([]);
  assert.equal(r.sin_datos, true);
  const lineas = lineasDeResumen(r);
  assert.equal(lineas.length, 1);
  assert.match(lineas[0], /sin-datos/);
});

test("resumen — cuenta SÓLO eventos decididos por el capitán", () => {
  const humanos = construirEventosDeAprendizaje([hecho("importe-mal-leido")], { perfil: "x", creado_en: "t" });
  const automatico = { ...humanos[0], decidido_por_capitan: 0, modo_fallo: "importe-mal-leido" };
  const r = resumirAprendizaje([...humanos, automatico]);
  assert.equal(r.total, 1, "la reconstrucción automática no contamina la medición");
});

test("serialización y salida — jamás un importe, descripción, fecha financiera, token completo ni motivo libre", () => {
  const eventos = construirEventosDeAprendizaje([
    hecho("fila-ausente", { ref: "m1" }),
    hecho("importe-mal-leido", { ref: "p1:1" }),
    hecho("fecha-mal-leida", { ref: "p1:1" }),
    hecho("sin-asercion"),
  ], { perfil: "santander-crédito", creado_en: "2026-09-25T00:00:00.000Z" });
  const r = resumirAprendizaje(eventos);
  const salida = lineasDeResumen(r, { porPerfil: true, glifos: true, eventos }).join("\n");
  // Ni en el JSON del evento ni en la salida hay un MONTO, una DESCRIPCIÓN, una FECHA FINANCIERA
  // ni un MOTIVO LIBRE. Lo único que aparece son NOMBRES de campos declarados
  // (campo_asercion, campos_provistos) y transiciones unitarias de glifo — jamás un valor.
  const todo = eventos.map((e) => JSON.stringify(e)).join("\n") + "\n" + salida;
  for (const prohibida of ["$", "2300", "2,3", "compra", "2026-01-0", "2026-01-1", "libre"]) {
    assert.ok(!todo.includes(prohibida), `se filtró: ${prohibida}`);
  }
  // El glifo unitario SÍ se puede ver en --glifos (es el punto del aprendizaje).
  assert.match(salida, /8→0/);
  assert.match(salida, /5→6/);
});

test("direccion-mal-leida — sin glifos, con su fila y su dirección; el bit del ancla es SUYO", () => {
  const [e] = construirEventosDeAprendizaje([hecho("direccion-mal-leida", { ref: "p2:4", ancla_de_clase: 0 })], { perfil: "santander-crédito", creado_en: "t" });
  assert.doesNotThrow(() => validarEvento(e));
  assert.equal(e.ancla_de_clase, 0);
  assert.equal(e.n_cambios_glifo, 0);
  assert.throws(() => validarEvento({ ...e, delta_glifos: JSON.stringify([{ tipo: "sustitucion", de: "-", a: "+" }]), n_cambios_glifo: 1 }), /no puede llevar delta/);
  assert.throws(() => validarEvento({ ...e, fila_ref: null }), /exige su fila/);
  assert.throws(() => validarEvento({ ...e, direccion: null }), /exige su fila/);
  assert.throws(() => validarEvento({ ...e, ancla_de_clase: 2 }), /no es 0, 1 ni null/);
  assert.throws(() => validarEvento({ ...e, operacion: "agregar" }), /no corresponde/);
  const [otro] = construirEventosDeAprendizaje([hecho("importe-mal-leido")], { perfil: "x", creado_en: "t" });
  assert.throws(() => validarEvento({ ...otro, ancla_de_clase: 1 }), /sólo pertenece a direccion-mal-leida/);
});

test("direccion-mal-leida — el resumen dice la FORMA (hacia dónde y con/sin ancla), jamás un valor", () => {
  const eventos = construirEventosDeAprendizaje([
    hecho("direccion-mal-leida", { ref: "p2:4", ancla_de_clase: 0 }),
    hecho("direccion-mal-leida", { ref: "p2:5", ancla_de_clase: 1 }),
    hecho("direccion-mal-leida", { ref: "p2:6", direccion: "cargo", ancla_de_clase: null }),
  ], { perfil: "santander-crédito", creado_en: "t" });
  const r = resumirAprendizaje(eventos);
  const d = r.por_modo.find((p) => p.modo === "direccion-mal-leida");
  assert.equal(d.n, 3);
  assert.deepEqual(d.forma, { "cargo→abono": 2, "abono→cargo": 1, "con-ancla": 1, "sin-ancla": 1, "sin-tabla": 1 });
  const salida = lineasDeResumen(r).join("\n");
  assert.match(salida, /direccion-mal-leida   3 \(100%\) · cargo→abono=2 · abono→cargo=1 · con-ancla=1 · sin-ancla=1 · sin-tabla=1/);
  assert.equal(r.dominante, "direccion-mal-leida");
});

test("lector del ledger — una base que todavía no corrió la 0028 NO se lee como sin-datos", async () => {
  const { leerAprendizajeIngesta } = await import("./ledger.mjs");
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE aprendizaje_ingesta (id INTEGER PRIMARY KEY, creado_en TEXT, estado_id INTEGER, perfil TEXT,
    fila_ref TEXT, modo_fallo TEXT, operacion TEXT, direccion TEXT, campo_asercion TEXT, delta_glifos TEXT,
    n_cambios_glifo INTEGER, campos_provistos TEXT, fuente_estado INTEGER, decidido_por_capitan INTEGER,
    asercion_posible INTEGER, cuadre_exacto INTEGER, composicion_cierra INTEGER)`);
  db.prepare(`INSERT INTO aprendizaje_ingesta VALUES (1,'t',1,'x','p1:1','importe-mal-leido','sustituir','cargo',NULL,
    '[{"tipo":"sustitucion","de":"8","a":"0"}]',1,NULL,1,1,1,1,1)`).run();
  const filas = leerAprendizajeIngesta(db);
  assert.equal(filas.length, 1, "con el esquema 0027 la fila sigue leyéndose");
  assert.equal(filas[0].ancla_de_clase, null);
  db.close();
});

test("migración 0028 — conserva lo que ya estaba y el CHECK nombra la quinta causa", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  const cols = db.prepare("PRAGMA table_info(aprendizaje_ingesta)").all().map((c) => c.name);
  assert.ok(cols.includes("ancla_de_clase"));
  db.exec("INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en) VALUES ('x','2026-01','x.pdf','abc','pdf','t')");
  const base = "INSERT INTO aprendizaje_ingesta (creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, delta_glifos, n_cambios_glifo, ancla_de_clase, fuente_estado, decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra) VALUES ";
  db.exec(base + "('t',1,'x','p1:1','direccion-mal-leida','sustituir','abono','[]',0,0,1,1,1,1,1)");
  assert.throws(() => db.exec(base + "('t',1,'x','p1:1','direccion-mal-leida','sustituir',NULL,'[]',0,0,1,1,1,1,1)"), /CHECK/);
  assert.throws(() => db.exec(base + "('t',1,'x','p1:1','direccion-mal-leida','sustituir','abono','[]',1,0,1,1,1,1,1)"), /CHECK/);
  assert.throws(() => db.exec(base + "('t',1,'x','p1:1','importe-mal-leido','sustituir','cargo','[]',1,1,1,1,1,1,1)"), /CHECK/);
  assert.throws(() => db.exec(base + "('t',1,'x','p1:1','otra-causa','sustituir','cargo','[]',0,NULL,1,1,1,1,1)"), /CHECK/);
  db.close();
});

test("migración 0028 — una base con eventos de la 0027 los conserva byte a byte", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  db.exec("DELETE FROM _migraciones WHERE nombre = '0028_aprendizaje_direccion_mal_leida.sql'");
  // Volver la tabla a la forma 0027 y re-correr la 0028 sobre una fila vieja.
  db.exec("DROP TABLE aprendizaje_ingesta");
  db.exec(readFileSync(join(MIGRATIONS, "0027_aprendizaje_ingesta.sql"), "utf8"));
  db.exec("INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en) VALUES ('x','2026-01','x.pdf','abc','pdf','t')");
  db.exec(`INSERT INTO aprendizaje_ingesta (creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, delta_glifos, n_cambios_glifo, fuente_estado, decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra)
    VALUES ('t',1,'x','p1:1','importe-mal-leido','sustituir','cargo','[{"tipo":"sustitucion","de":"8","a":"0"}]',1,1,1,1,1,1)`);
  const antes = db.prepare("SELECT id, modo_fallo, delta_glifos FROM aprendizaje_ingesta").all();
  assert.equal(migrate(db, MIGRATIONS), 1);
  const despues = db.prepare("SELECT id, modo_fallo, delta_glifos, ancla_de_clase FROM aprendizaje_ingesta").all();
  assert.deepEqual(despues.map(({ ancla_de_clase, ...r }) => r), antes.map((r) => ({ ...r })));
  assert.equal(despues[0].ancla_de_clase, null);
  db.close();
});

test("delta — parsea y nombra transiciones unitarias, sin reconstruir tokens", () => {
  assert.deepEqual(parseDeltaDeGlifos("[{\"tipo\":\"sustitucion\",\"de\":\"8\",\"a\":\"0\"}]"),
    [{ tipo: "sustitucion", de: "8", a: "0" }]);
  assert.equal(transicionDeGlifo({ tipo: "sustitucion", de: "8", a: "0" }), "8→0");
  assert.equal(transicionDeGlifo({ tipo: "insercion", de: null, a: "," }), "→,");
  assert.equal(transicionDeGlifo({ tipo: "supresion", de: "0", a: null }), "0→");
  assert.throws(() => parseDeltaDeGlifos("no-json"), /no es JSON válido/);
});
