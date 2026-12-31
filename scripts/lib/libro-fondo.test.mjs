// Intent: the common fund of the shared book (the plan's answer fondo_comun = si: «Sí: un bote con aportaciones y gastos
// pagados desde el bote»). Its acts save through the same simulate-then-save path with one history row each; the database
// itself keeps the fund apart from the people (migration 0056, approved before code); a book started before that migration
// takes it at its first approved save, with the token its simulation showed. Invented households in temp folders.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./ledger.mjs";
import { aplicar, simular, leerLibro, iniciarLibro, contextoDelHogar } from "./libro-disco.mjs";
import { saldos, pagosMinimos, fondoDe, enElFondo } from "./libro-cuentas.mjs";
import { TIPO_LIBRO } from "./libro-juez.mjs";

// The locks of this suite live in its own root and go with it; an inherited root is never touched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "libro-fondo-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

const MIGRACIONES = fileURLToPath(new URL("../../db/migrations", import.meta.url));
const FONDO = "0056_fondo_comun.sql";
const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", rol: "capitan" }, { persona: "hermana", login: "beto@ejemplo.test", rol: "escritura" },
  { persona: "hermano", login: "carla@ejemplo.test", rol: "escritura" }, { persona: "vigia", login: "vigia@ejemplo.test", rol: "lectura" }];
const ident = (persona) => { const m = LISTA.find((p) => p.persona === persona); return `${m.persona}:${m.login}`; };
const ADMIN = { persona: "titular", via: "mac" }, HERMANA = { persona: "hermana", via: "app" }, HERMANO = { persona: "hermano", via: "app" };
const VE = { persona: "vigia", via: "app" }, AJENO = { persona: "extrano", via: "app" };
const ABRIR = { acto: "fondo-abrir" };

/**
 * A shared-book household in the temp area with Ana, Beto and Carla in the book. `hasta` builds the book as the code before
 * the fund left it: the ledger migrated only up to that migration and its people written as the earlier acts wrote them.
 */
function hogar({ hasta = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "libro-fondo-"));
  const ctx = contextoDelHogar(dir);
  const sql = (q, ...a) => { const d = new DatabaseSync(ctx.rutaLibro); try { return d.prepare(q).all(...a).map((r) => ({ ...r })); } finally { d.close(); } };
  const exec = (q) => { const d = new DatabaseSync(ctx.rutaLibro); try { d.exec(q); } finally { d.close(); } };
  let n = 0;
  const hacer = (actor, acto) => {
    const s = simular(ctx, actor, acto);
    return s.ok ? aplicar(ctx, actor, acto, s.token, `2026-12-01T10:00:${String(n++ % 60).padStart(2, "0")}.000Z`) : s;
  };
  if (hasta) {
    const anteriores = join(dir, "migraciones-anteriores");
    mkdirSync(anteriores);
    for (const f of readdirSync(MIGRACIONES).filter((f) => f.endsWith(".sql") && f.slice(0, 4) <= hasta)) copyFileSync(join(MIGRACIONES, f), join(anteriores, f));
    mkdirSync(dirname(ctx.rutaLibro), { recursive: true, mode: 0o700 });
    const db = openLedger(ctx.rutaLibro);
    try { migrate(db, anteriores); db.exec("INSERT INTO lc_libro (unica, id) VALUES (1, lower(hex(randomblob(16))))"); } finally { db.close(); }
    mkdirSync(ctx.dirConfig, { recursive: true, mode: 0o700 });
    writeFileSync(join(ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: TIPO_LIBRO }) + "\n", { mode: 0o600 });
  } else iniciarLibro(ctx, ADMIN);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA.map((p) => ({ ...p, nombre: p.persona }))), { mode: 0o600 });
  if (hasta) {
    exec(`INSERT INTO lc_persona (id, nombre, peso, persona_hogar) VALUES (1, 'Ana', 1, '${ident("titular")}'), (2, 'Beto', 1, '${ident("hermana")}'), (3, 'Carla', 1, '${ident("hermano")}')`);
  } else for (const [nombre, persona] of [["Ana", "titular"], ["Beto", "hermana"], ["Carla", "hermano"]]) assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre, persona_hogar: ident(persona) }).ok);
  return { ctx, sql, exec, hacer, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}
const conHogar = (f, opciones) => () => { const h = hogar(opciones); try { f(h); } finally { h.limpiar(); } };
const historial = (h) => h.sql("SELECT count(*) AS n FROM lc_historial")[0].n;

test("the fund through the acts: opened from the Mac, contributions count once said, a fund expense is split among the people, money back counts; one history row each", conHogar((h) => {
  const paso = (actor, acto) => {
    const antes = historial(h);
    const r = h.hacer(actor, acto);
    assert.equal(r.ok, true, `${acto.acto}: ${r.motivo}`);
    assert.equal(historial(h), antes + 1, `${acto.acto} adds exactly one history row`);
    const fila = h.sql("SELECT acto, autor, detalle FROM lc_historial ORDER BY id DESC LIMIT 1")[0];
    return { ...fila, detalle: JSON.parse(fila.detalle) };
  };
  assert.deepEqual(paso(ADMIN, ABRIR), { acto: "fondo-abrir", autor: "p:1", detalle: { fondo: true, origen: ADMIN } });
  assert.deepEqual(h.sql("SELECT * FROM lc_persona WHERE es_fondo = 1"), [{ id: 4, nombre: "Fondo común", peso: 1, persona_hogar: null, retirada_en: null, es_fondo: 1 }]);
  // Ana's 3,000 noted on the Mac, Beto's 2,000 and Carla's 1,000 each from their own phone.
  for (const [actor, de, centavos] of [[ADMIN, 1, 300000], [HERMANA, 2, 200000], [HERMANO, 3, 100000]]) {
    const fila = paso(actor, { acto: "pago-anotar", de_id: de, a_id: 4, centavos, fecha: "2026-12-02" });
    assert.deepEqual([fila.acto, fila.autor, fila.detalle.origen], ["pago-anotar", `p:${de}`, actor]);
  }
  // Nobody acts as the fund, so the administrator confirms what reached it, and the history says so.
  assert.equal(paso(ADMIN, { acto: "pago-confirmar", id: 2 }).detalle.por, "administra");
  assert.deepEqual(h.sql("SELECT id, estado FROM lc_pago ORDER BY id"), [{ id: 1, estado: "dicho" }, { id: 2, estado: "confirmado" }, { id: 3, estado: "dicho" }]);
  // A sibling notes 4,500 for the carer, paid from the fund; with no split named, the three people share it and the fund does not.
  paso(HERMANA, { acto: "gasto-anotar", fecha: "2026-12-03", concepto: "Cuidadora", categoria: "gasto.salud", centavos: 450000, pagador_id: 4, prueba: "dicho" });
  assert.deepEqual(h.sql("SELECT persona_id FROM lc_gasto_parte ORDER BY persona_id").map((p) => p.persona_id), [1, 2, 3]);
  const leido = leerLibro(h.ctx, VE);
  const s = saldos(leido);
  // Each owes 1,500 of the expense: Ana put in 3,000 (+1,500), Beto 2,000 (+500), Carla 1,000 (-500); 1,500 stays in the fund.
  assert.deepEqual([...s], [[1, 150000n], [2, 50000n], [3, -50000n], [4, -150000n]]);
  assert.equal(enElFondo(s, fondoDe(leido)), 150000n);
  assert.deepEqual(pagosMinimos(s, fondoDe(leido).id), [{ de: 3, a: 1, centavos: 50000n }], "the money in the fund stays there");
  // The administrator gives Ana 1,000 back from the fund; it counts once said, and Ana may still say she does not see it.
  paso(ADMIN, { acto: "pago-anotar", de_id: 4, a_id: 1, centavos: 100000, fecha: "2026-12-05" });
  assert.deepEqual([...saldos(leerLibro(h.ctx, ADMIN))], [[1, 50000n], [2, 50000n], [3, -50000n], [4, -50000n]]);
}));

test("a stale fund act saves nothing, and a reader's or an outsider's contribution is refused with the book unchanged", conHogar((h) => {
  const libroEntero = () => JSON.stringify(["lc_persona", "lc_pago", "lc_historial"].map((t) => h.sql(`SELECT * FROM ${t} ORDER BY id`)));
  const visto = simular(h.ctx, ADMIN, ABRIR);
  assert.equal(visto.ok, true);
  assert.ok(h.hacer(ADMIN, { acto: "persona-anadir", nombre: "Dora" }).ok);
  const antes = libroEntero();
  assert.deepEqual(aplicar(h.ctx, ADMIN, ABRIR, visto.token), { ok: false, motivo: "simulacion-caducada" });
  assert.equal(libroEntero(), antes);
  assert.ok(h.hacer(ADMIN, ABRIR).ok);
  const conFondo = libroEntero();
  const aporte = { acto: "pago-anotar", de_id: 1, a_id: 5, centavos: 100000, fecha: "2026-12-02" };
  for (const [actor, motivo] of [[VE, "rol-sin-permiso"], [AJENO, "sin-acceso"]]) {
    assert.deepEqual(simular(h.ctx, actor, aporte), { ok: false, motivo });
    assert.deepEqual(aplicar(h.ctx, actor, aporte, visto.token), { ok: false, motivo });
  }
  assert.equal(libroEntero(), conFondo);
}));

test("a book started before the fund takes migration 0056 at its first approved save, with the token shown before it, and keeps its balances", conHogar((h) => {
  h.exec(`INSERT INTO lc_gasto (id, fecha, concepto, centavos, categoria, pagador_id, prueba, estado, autor, creado_en) VALUES (1, '2026-12-01', 'Predial', 90000, 'gasto.vivienda', 1, 'dicho', 'anotado', 'p:1', '2026-12-01T10:00:00.000Z');
    INSERT INTO lc_gasto_parte (gasto_id, persona_id, peso) VALUES (1, 1, 1), (1, 2, 1), (1, 3, 1);
    INSERT INTO lc_pago (id, de_id, a_id, centavos, fecha, estado, autor, creado_en) VALUES (1, 2, 1, 30000, '2026-12-02', 'dicho', 'p:2', '2026-12-02T10:00:00.000Z');`);
  const forma = () => [h.sql("SELECT name FROM pragma_table_info('lc_persona')").some((c) => c.name === "es_fondo"), h.sql("SELECT nombre FROM _migraciones").some((m) => m.nombre === FONDO)];
  assert.deepEqual(forma(), [false, false]);
  // Ana paid 900 shared by three and Beto paid her his 300: Ana is owed 300, Beto is even and Carla owes 300.
  assert.deepEqual([...saldos(leerLibro(h.ctx, ADMIN))], [[1, 30000n], [2, 0n], [3, -30000n]]);
  const visto = simular(h.ctx, ADMIN, ABRIR);
  assert.equal(visto.ok, true);
  // A refused act and a stale token leave the ledger as it was, its shape included.
  assert.deepEqual(aplicar(h.ctx, HERMANA, ABRIR, visto.token), { ok: false, motivo: "solo-administra" });
  assert.deepEqual(aplicar(h.ctx, ADMIN, ABRIR, "0".repeat(64)), { ok: false, motivo: "simulacion-caducada" });
  assert.deepEqual(forma(), [false, false]);
  assert.deepEqual(aplicar(h.ctx, ADMIN, ABRIR, visto.token), { ok: true, token: visto.token });
  assert.deepEqual(forma(), [true, true]);
  assert.deepEqual(h.sql("SELECT id, es_fondo FROM lc_persona ORDER BY id"), [{ id: 1, es_fondo: 0 }, { id: 2, es_fondo: 0 }, { id: 3, es_fondo: 0 }, { id: 4, es_fondo: 1 }]);
  assert.deepEqual([...saldos(leerLibro(h.ctx, ADMIN))], [[1, 30000n], [2, 0n], [3, -30000n], [4, 0n]]);
}, { hasta: "0055" }));

test("the database itself refuses a second fund, a linked or weighted fund, the fund in a split and a change of es_fondo, and leaves the rows as they were", conHogar((h) => {
  assert.ok(h.hacer(ADMIN, ABRIR).ok);
  // While nothing names the fund, INSERT OR REPLACE of a new fund would delete it through the one-fund index and take its place.
  const personas = JSON.stringify(h.sql("SELECT * FROM lc_persona ORDER BY id"));
  assert.throws(() => h.exec("INSERT OR REPLACE INTO lc_persona (nombre, peso, persona_hogar, es_fondo) VALUES ('Otro fondo', 1, NULL, 1)"), /un solo fondo/);
  assert.equal(JSON.stringify(h.sql("SELECT * FROM lc_persona ORDER BY id")), personas);
  assert.ok(h.hacer(HERMANA, { acto: "gasto-anotar", fecha: "2026-12-03", concepto: "Cuidadora", categoria: "gasto.salud", centavos: 450000, pagador_id: 4, prueba: "dicho" }).ok);
  assert.ok(h.hacer(ADMIN, { acto: "plantilla-crear", concepto: "Cuidadora", categoria: "gasto.salud", centavos: 450000, cadencia: "mensual" }).ok);
  const filas = () => JSON.stringify(["lc_persona", "lc_gasto_parte", "lc_plantilla_parte"].map((t) => h.sql(`SELECT * FROM ${t} ORDER BY 1, 2`)));
  const antes = filas();
  for (const [q, error] of [
    ["INSERT INTO lc_persona (nombre, peso, persona_hogar, es_fondo) VALUES ('Otro fondo', 1, NULL, 1)", /un solo fondo/],
    ["UPDATE lc_persona SET persona_hogar = 'vigia:vigia@ejemplo.test' WHERE id = 4", /CHECK constraint failed/],
    ["UPDATE lc_persona SET peso = 2 WHERE id = 4", /CHECK constraint failed/],
    ["UPDATE lc_persona SET es_fondo = 1 WHERE id = 1", /es_fondo no cambia/],
    ["UPDATE lc_persona SET es_fondo = 0 WHERE id = 4", /es_fondo no cambia/],
    ["INSERT INTO lc_gasto_parte (gasto_id, persona_id, peso) VALUES (1, 4, 1)", /el fondo no se reparte/],
    ["UPDATE lc_gasto_parte SET persona_id = 4 WHERE gasto_id = 1 AND persona_id = 3", /el fondo no se reparte/],
    ["INSERT INTO lc_plantilla_parte (plantilla_id, persona_id, peso) VALUES (1, 4, 1)", /el fondo no se reparte/],
    ["UPDATE lc_plantilla_parte SET persona_id = 4 WHERE plantilla_id = 1 AND persona_id = 3", /el fondo no se reparte/],
  ]) assert.throws(() => h.exec(q), error, q);
  assert.equal(filas(), antes);
}));

test("the cap of 12 counts people and not the fund", conHogar((h) => {
  assert.ok(h.hacer(ADMIN, ABRIR).ok);
  // Three people and the fund are there; nine more people make twelve, with the fund a thirteenth active row.
  h.exec(`INSERT INTO lc_persona (nombre) VALUES ${Array.from({ length: 9 }, (_, i) => `('Persona ${i + 4}')`).join(", ")}`);
  assert.equal(h.sql("SELECT count(*) AS n FROM lc_persona WHERE retirada_en IS NULL")[0].n, 13);
  assert.throws(() => h.exec("INSERT INTO lc_persona (nombre) VALUES ('Persona 13')"), /mas de 12 personas/);
  assert.deepEqual(h.hacer(ADMIN, { acto: "persona-anadir", nombre: "Persona 13" }), { ok: false, motivo: "demasiadas-personas" });
}));

test("a finance household's ledger takes migration 0056 and its book tables stay empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-fondo-finanzas-"));
  const db = openLedger(join(dir, "ledger.sqlite"));
  try {
    migrate(db, MIGRACIONES);
    assert.ok(db.prepare("SELECT 1 FROM _migraciones WHERE nombre = ?").get(FONDO));
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'lc\\_%' ESCAPE '\\'").all().map((t) => t.name);
    assert.ok(tablas.includes("lc_persona"));
    assert.deepEqual(tablas.filter((t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n > 0), []);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
