// Intent: the plan for the household kind «Libro compartido» (FINC-379, part libro-compartido; shapes approved on card
// diseno-libro-compartido): each act simulates, then saves with one judge; each refusal writes nothing; nothing is deleted;
// the history only grows. Invented household: three siblings in the household's list.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./ledger.mjs";
import { aplicar, simular, leerEstado, tipoDeHogar, fijarTipoDeHogar, guardarRecibo } from "./libro-disco.mjs";
import { saldos } from "./libro-cuentas.mjs";

const MIGRACIONES = fileURLToPath(new URL("../../db/migrations", import.meta.url));
const CTX = { tipo: "libro-compartido", listaHogar: ["titular", "hermana", "hermano"] };
const ADMIN = { persona: "titular", rol: "capitan" }, HERMANA = { persona: "hermana", rol: "escritura" };
const HERMANO = { persona: "hermano", rol: "escritura" }, VE = { persona: "hermano", rol: "lectura" };

function libro() {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRACIONES);
  const hacer = (actor, acto) => {
    const s = simular(db, CTX, actor, acto);
    if (!s.ok) return s;
    return aplicar(db, CTX, actor, acto, s.token, "2026-12-01T10:00:00.000Z");
  };
  for (const [nombre, persona_hogar] of [["Ana", "titular"], ["Beto", "hermana"], ["Carla", "hermano"]]) assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre, persona_hogar }).ok);
  return { db, hacer };
}
const tabla = (db, t) => db.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r }));
const gastoDe = (pagador, centavos, extra = {}) => ({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial", categoria: "gasto.vivienda", centavos, pagador_id: pagador, prueba: "dicho", reparto: [1, 2, 3], ...extra });

test("the 4,200 example through the acts gives +1,000, -200 and -800", () => {
  const { db, hacer } = libro();
  for (const [quien, actor, c] of [[1, ADMIN, 240000], [2, HERMANA, 120000], [3, HERMANO, 60000]]) assert.ok(hacer(actor, gastoDe(quien, c)).ok);
  assert.deepEqual([...saldos(leerEstado(db, CTX))], [[1, 100000], [2, -20000], [3, -80000]]);
  assert.equal(tabla(db, "lc_gasto_parte").length, 9);
});

test("a refused act writes no row and no history; a saved act writes exactly one history row", () => {
  const { db, hacer } = libro();
  const antes = tabla(db, "lc_historial").length;
  const r = hacer(VE, gastoDe(3, 1000));
  assert.deepEqual(r, { ok: false, motivo: "rol-sin-permiso" });
  assert.equal(tabla(db, "lc_gasto").length, 0);
  assert.equal(tabla(db, "lc_historial").length, antes);
  assert.ok(hacer(ADMIN, gastoDe(1, 1000)).ok);
  assert.equal(tabla(db, "lc_historial").length, antes + 1);
  assert.deepEqual(tabla(db, "lc_historial").at(-1), { id: antes + 1, en: "2026-12-01T10:00:00.000Z", autor: "titular", acto: "gasto-anotar", objeto: "gasto", objeto_id: 1, detalle: '{"centavos":1000}' });
});

test("simulating writes nothing and a token from before a change is refused", () => {
  const { db, hacer } = libro();
  hacer(ADMIN, gastoDe(1, 1000));
  const filas = JSON.stringify(tabla(db, "lc_gasto"));
  const s = simular(db, CTX, HERMANA, { acto: "gasto-dudar", id: 1 });
  assert.ok(s.ok);
  assert.equal(JSON.stringify(tabla(db, "lc_gasto")), filas);
  assert.ok(hacer(HERMANO, { acto: "gasto-dudar", id: 1 }).ok);
  assert.deepEqual(aplicar(db, CTX, HERMANA, { acto: "gasto-dudar", id: 1 }, s.token), { ok: false, motivo: "estado-no-permite" });
  assert.deepEqual(aplicar(db, CTX, ADMIN, { acto: "gasto-aclarar", id: 1 }, "0".repeat(64)), { ok: false, motivo: "simulacion-caducada" });
  assert.equal(tabla(db, "lc_gasto")[0].estado, "en-duda");
});

test("a doubt takes the expense out of the balances and the author's clarification puts it back", () => {
  const { db, hacer } = libro();
  hacer(HERMANA, gastoDe(2, 3000));
  assert.ok(hacer(HERMANO, { acto: "gasto-dudar", id: 1 }).ok);
  assert.deepEqual([...saldos(leerEstado(db, CTX)).values()], [0, 0, 0]);
  assert.deepEqual(hacer(HERMANO, { acto: "gasto-aclarar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.ok(hacer(HERMANA, { acto: "gasto-aclarar", id: 1 }).ok);
  assert.deepEqual([...saldos(leerEstado(db, CTX)).values()], [-1000, 2000, -1000]);
});

test("a payment: only the receiver confirms or says no lo ve; the administrator answers only for a receiver with no link", () => {
  const { db, hacer } = libro();
  assert.deepEqual(hacer(HERMANO, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" }), { ok: false, motivo: "solo-quien-paga" });
  assert.ok(hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" }).ok);
  assert.deepEqual(hacer(HERMANO, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
  assert.deepEqual(hacer(HERMANA, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
  assert.deepEqual([...saldos(leerEstado(db, CTX)).values()], [-500, 500, 0], "a dicho payment already counts");
  assert.ok(hacer(ADMIN, { acto: "pago-no-lo-ve", id: 1 }).ok);
  assert.deepEqual([...saldos(leerEstado(db, CTX)).values()], [0, 0, 0], "no lo ve stops counting");
  assert.deepEqual(hacer(ADMIN, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "estado-no-permite" });
  // A receiver without a link: the administrator answers, and the history says so.
  assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre: "Dora" }).ok);
  assert.ok(hacer(ADMIN, { acto: "pago-anotar", de_id: 1, a_id: 4, centavos: 100, fecha: "2026-12-02" }).ok);
  assert.ok(hacer(ADMIN, { acto: "pago-confirmar", id: 2 }).ok);
  assert.equal(JSON.parse(tabla(db, "lc_historial").at(-1).detalle).por, "administra");
});

test("the administrator never answers for a receiver who is linked to someone else", () => {
  const { hacer } = libro();
  hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 3, centavos: 500, fecha: "2026-12-02" });
  assert.deepEqual(hacer(ADMIN, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
});

test("withdrawing is for the author or the administrator; nothing is deleted and a withdrawn expense stays", () => {
  const { db, hacer } = libro();
  hacer(HERMANA, gastoDe(2, 3000));
  hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" });
  hacer(HERMANA, { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 9000, cadencia: "mensual", reparto: [1, 2] });
  assert.deepEqual(hacer(HERMANO, { acto: "gasto-retirar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.ok(hacer(ADMIN, { acto: "gasto-retirar", id: 1 }).ok);
  assert.deepEqual(hacer(ADMIN, { acto: "gasto-retirar", id: 1 }), { ok: false, motivo: "estado-no-permite" });
  assert.equal(tabla(db, "lc_gasto")[0].estado, "retirado");
  assert.throws(() => db.exec("DELETE FROM lc_gasto"), /no se borra/);
  assert.throws(() => db.exec("DELETE FROM lc_pago"), /no se borra/);
  assert.throws(() => db.exec("DELETE FROM lc_persona"), /no se borra/);
  assert.throws(() => db.exec("DELETE FROM lc_plantilla"), /no se borra/);
});

test("the history cannot be changed or deleted by SQL", () => {
  const { db } = libro();
  assert.throws(() => db.exec("UPDATE lc_historial SET autor = 'x'"), /solo se anade/);
  assert.throws(() => db.exec("DELETE FROM lc_historial"), /solo se anade/);
});

test("a correction of the author answers the doubt and refreezes the weights", () => {
  const { db, hacer } = libro();
  hacer(HERMANA, gastoDe(2, 3000));
  hacer(HERMANO, { acto: "gasto-dudar", id: 1 });
  assert.ok(hacer(ADMIN, { acto: "persona-cambiar", id: 3, peso: 2 }).ok);
  assert.deepEqual(tabla(db, "lc_gasto_parte").map((p) => p.peso), [1, 1, 1], "a changed weight does not rewrite an expense already noted");
  assert.ok(hacer(HERMANA, gastoDe(2, 4000, { acto: "gasto-corregir", id: 1 })).ok);
  const g = tabla(db, "lc_gasto")[0];
  assert.equal(g.estado, "anotado");
  assert.equal(g.centavos, 4000);
  assert.deepEqual(tabla(db, "lc_gasto_parte").map((p) => p.peso), [1, 1, 2]);
});

test("people: only the administrator, at most 12, a link used once, and no retiring with a balance", () => {
  const { db, hacer } = libro();
  assert.deepEqual(hacer(HERMANA, { acto: "persona-anadir", nombre: "Eva" }), { ok: false, motivo: "solo-administra" });
  assert.deepEqual(hacer(ADMIN, { acto: "persona-anadir", nombre: "Eva", persona_hogar: "hermana" }), { ok: false, motivo: "vinculo-repetido" });
  assert.deepEqual(hacer(ADMIN, { acto: "persona-anadir", nombre: "Eva", persona_hogar: "fantasma" }), { ok: false, motivo: "vinculo-fuera-de-la-lista" });
  for (let i = 4; i <= 12; i++) assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre: `P${i}` }).ok);
  assert.deepEqual(hacer(ADMIN, { acto: "persona-anadir", nombre: "P13" }), { ok: false, motivo: "demasiadas-personas" });
  assert.throws(() => db.prepare("INSERT INTO lc_persona (nombre) VALUES ('P13')").run(), /mas de 12/);
  hacer(HERMANA, gastoDe(2, 3000));
  assert.deepEqual(hacer(ADMIN, { acto: "persona-retirar", id: 2 }), { ok: false, motivo: "saldo-pendiente" });
  assert.ok(hacer(ADMIN, { acto: "persona-retirar", id: 12 }).ok);
  assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre: "P13" }).ok, "a retired person frees a place");
});

test("a household of the other kind refuses every act", () => {
  const { db } = libro();
  assert.deepEqual(simular(db, { ...CTX, tipo: "finanzas" }, ADMIN, gastoDe(1, 1000)), { ok: false, motivo: "hogar-sin-libro" });
});

test("templates: any writer creates; pausing and withdrawing are for the author or the administrator", () => {
  const { db, hacer } = libro();
  assert.ok(hacer(HERMANA, { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 90000, cadencia: "mensual", reparto: [1, 2, 3] }).ok);
  assert.deepEqual(hacer(HERMANO, { acto: "plantilla-pausar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.ok(hacer(HERMANA, { acto: "plantilla-pausar", id: 1 }).ok);
  assert.deepEqual(hacer(HERMANA, { acto: "plantilla-pausar", id: 1 }), { ok: false, motivo: "estado-no-permite" });
  assert.ok(hacer(ADMIN, { acto: "plantilla-reanudar", id: 1 }).ok);
  assert.ok(hacer(ADMIN, { acto: "plantilla-retirar", id: 1 }).ok);
  assert.equal(tabla(db, "lc_plantilla")[0].estado, "retirada");
  assert.equal(tabla(db, "lc_plantilla_parte").length, 3);
});

test("the household kind is read from its config and defaults to finances", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-tipo-"));
  try {
    assert.equal(tipoDeHogar(dir), "finanzas");
    fijarTipoDeHogar(dir, "libro-compartido");
    assert.equal(tipoDeHogar(dir), "libro-compartido");
    assert.equal(statSync(join(dir, "tipo-hogar.json")).mode & 0o777, 0o600);
    assert.throws(() => fijarTipoDeHogar(dir, "otro"), /tipo-invalido/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a receipt is kept by the hash of its bytes, its kind read from the bytes, at 0600 inside the volume", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-recibo-"));
  try {
    const pdf = Buffer.from("%PDF-1.4 invented receipt");
    const r = guardarRecibo(dir, pdf);
    assert.match(r.ruta, /^libro\/recibos\/[0-9a-f]{64}\.pdf$/);
    assert.deepEqual(readFileSync(join(dir, r.ruta)), pdf);
    assert.equal(statSync(join(dir, r.ruta)).mode & 0o777, 0o600);
    assert.throws(() => guardarRecibo(dir, Buffer.from("not a receipt")), /recibo-invalido/);
    assert.throws(() => guardarRecibo(dir, Buffer.alloc(0)), /recibo-invalido/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
