// Intent: the judge table of the household kind «Libro compartido»: one judge, every act, every role, each refusal a
// closed reason. The falsifier removes a control from a copy of the judge and asks that the act it guards then pass,
// so a refusal that another rule also produces cannot hide a missing control.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { juzgar } from "./libro-juez.mjs";

const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", rol: "capitan" }, { persona: "hermana", login: "beto@ejemplo.test", rol: "escritura" },
  { persona: "hermano", login: "carla@ejemplo.test", rol: "escritura" }, { persona: "vigia", login: "vigia@ejemplo.test", rol: "lectura" }];
const ident = (persona) => `${persona}:${LISTA.find((p) => p.persona === persona).login}`;
const ADMIN = { persona: "titular", via: "mac" }, ADMIN_APP = { persona: "titular", via: "app" };
const HERMANA = { persona: "hermana", via: "app" }, HERMANO = { persona: "hermano", via: "app" };
const VE = { persona: "vigia", via: "app" }, FUERA = { persona: "otra", via: "app" };
const P = (id, persona_hogar) => ({ id, nombre: `P${id}`, peso: 1, persona_hogar, retirada_en: null });
const PARTES = [1, 2, 3].map((persona_id) => ({ persona_id, peso: 1 }));
const ESTADO = {
  tipo: "libro-compartido", libroId: "a".repeat(32), listaHogar: LISTA, revision: 7,
  personas: [P(1, ident("titular")), P(2, ident("hermana")), P(3, ident("hermano")), P(4, null), P(5, null), P(6, ident("vigia"))],
  gastos: [{ id: 1, pagador_id: 2, centavos: 3000, estado: "anotado", autor: "p:2", partes: PARTES },
    { id: 2, pagador_id: 2, centavos: 3000, estado: "en-duda", autor: "p:2", partes: PARTES }],
  pagos: [{ id: 1, de_id: 2, a_id: 3, centavos: 500, estado: "dicho", autor: "p:2" },
    { id: 2, de_id: 2, a_id: 3, centavos: 500, estado: "confirmado", autor: "p:2" },
    { id: 3, de_id: 2, a_id: 3, centavos: 500, estado: "en-duda", autor: "p:2" },
    { id: 4, de_id: 2, a_id: 4, centavos: 500, estado: "dicho", autor: "p:2" }],
  plantillas: [{ id: 1, estado: "activa", autor: "p:2", partes: PARTES }, { id: 2, estado: "en-pausa", autor: "p:2", partes: PARTES }],
};
const GASTO = { fecha: "2026-12-01", concepto: "Predial", categoria: "gasto.vivienda", centavos: 1000, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3] };
const PAGO = { centavos: 100, fecha: "2026-12-01" };
const ESCRIBEN = (extra = {}) => ({ [ADMIN.persona + "/mac"]: "ok", "titular/app": "ok", hermana: "ok", hermano: "ok", ...extra });

/**
 * The judge table: [act, what each actor gets]. «ok» = allowed, else the closed reason. A reader and an outsider
 * are checked for every row below, so rows name only the writers.
 */
const TABLA = [
  [{ acto: "persona-anadir", nombre: "Eva" }, { admin: "ok", adminApp: "solo-desde-la-mac", hermana: "solo-administra", hermano: "solo-administra" }],
  [{ acto: "persona-cambiar", id: 2, peso: 2 }, { admin: "ok", adminApp: "solo-desde-la-mac", hermana: "solo-administra", hermano: "solo-administra" }],
  [{ acto: "persona-retirar", id: 5 }, { admin: "ok", adminApp: "solo-desde-la-mac", hermana: "solo-administra", hermano: "solo-administra" }],
  [{ acto: "gasto-anotar", ...GASTO }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "ok" }],
  [{ acto: "gasto-dudar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "ok" }],
  [{ acto: "gasto-aclarar", id: 2 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "gasto-corregir", id: 1, ...GASTO }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "gasto-retirar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "pago-anotar", de_id: 2, a_id: 1, ...PAGO }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-quien-paga" }],
  [{ acto: "pago-recibido", de_id: 2, a_id: 3, ...PAGO }, { admin: "solo-quien-recibe", adminApp: "solo-quien-recibe", hermana: "solo-quien-recibe", hermano: "ok" }],
  [{ acto: "pago-confirmar", id: 1 }, { admin: "solo-quien-recibe", adminApp: "solo-quien-recibe", hermana: "solo-quien-recibe", hermano: "ok" }],
  [{ acto: "pago-confirmar", id: 4 }, { admin: "ok", adminApp: "ok", hermana: "solo-quien-recibe", hermano: "solo-quien-recibe" }],
  [{ acto: "pago-no-lo-ve", id: 1 }, { admin: "solo-quien-recibe", adminApp: "solo-quien-recibe", hermana: "solo-quien-recibe", hermano: "ok" }],
  [{ acto: "pago-no-lo-ve", id: 4 }, { admin: "solo-quien-recibe", adminApp: "solo-quien-recibe", hermana: "solo-quien-recibe", hermano: "solo-quien-recibe" }],
  [{ acto: "pago-dudar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "ok" }],
  [{ acto: "pago-aclarar", id: 3 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "pago-corregir", id: 1, ...PAGO }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "pago-corregir", id: 2, ...PAGO }, { admin: "estado-no-permite", adminApp: "estado-no-permite", hermana: "estado-no-permite", hermano: "solo-autor-o-administra" }],
  [{ acto: "pago-retirar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 100, cadencia: "mensual" }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "ok" }],
  [{ acto: "plantilla-pausar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "plantilla-reanudar", id: 2 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
  [{ acto: "plantilla-retirar", id: 1 }, { admin: "ok", adminApp: "ok", hermana: "ok", hermano: "solo-autor-o-administra" }],
];
const ACTORES = { admin: ADMIN, adminApp: ADMIN_APP, hermana: HERMANA, hermano: HERMANO };
const veredicto = (r) => (r.ok ? "ok" : r.motivo);

for (const [acto, esperado] of TABLA) {
  test(`judge table: ${acto.acto}${acto.id ? ` #${acto.id}` : ""} for each writer`, () => {
    for (const [quien, actor] of Object.entries(ACTORES)) assert.equal(veredicto(juzgar(ESTADO, actor, acto)), esperado[quien], `${acto.acto} as ${quien}`);
  });
}

test("a reader is refused every act; someone outside the household's list never enters", () => {
  assert.equal(new Set(TABLA.map(([a]) => a.acto)).size, 20, "the table names every act of the judge");
  for (const [acto] of TABLA) {
    assert.deepEqual(juzgar(ESTADO, VE, acto), { ok: false, motivo: "rol-sin-permiso" }, acto.acto);
    assert.deepEqual(juzgar(ESTADO, FUERA, acto), { ok: false, motivo: "sin-acceso" }, acto.acto);
    assert.deepEqual(juzgar({ ...ESTADO, tipo: "finanzas" }, ADMIN, acto), { ok: false, motivo: "hogar-sin-libro" }, acto.acto);
  }
  assert.deepEqual(juzgar(ESTADO, ADMIN, { acto: "borrar-todo" }), { ok: false, motivo: "acto-desconocido" });
});

const RECHAZOS = [
  ["a payment confirmed twice", { acto: "pago-confirmar", id: 2 }, HERMANO, "estado-no-permite"],
  ["doubting an expense already in doubt", { acto: "gasto-dudar", id: 2 }, HERMANO, "estado-no-permite"],
  ["a payment to oneself", { acto: "pago-anotar", de_id: 1, a_id: 1, ...PAGO }, ADMIN, "personas-invalidas"],
  ["a fractional amount", { acto: "gasto-anotar", ...GASTO, centavos: 10.5 }, ADMIN, "monto-invalido"],
  ["an amount no integer holds exactly", { acto: "gasto-anotar", ...GASTO, centavos: Number.MAX_SAFE_INTEGER + 1 }, ADMIN, "monto-invalido"],
  ["an impossible date", { acto: "gasto-anotar", ...GASTO, fecha: "2026-02-31" }, ADMIN, "campos-invalidos"],
  ["the bank's mark written by a person", { acto: "gasto-anotar", ...GASTO, prueba: "visto-en-banco" }, ADMIN, "prueba-reservada"],
  ["a receipt without the proof «con recibo»", { acto: "gasto-anotar", ...GASTO, recibo: { sha256: "a".repeat(64), ext: "pdf" } }, ADMIN, "recibo-invalido"],
  ["a receipt of an unknown kind", { acto: "gasto-anotar", ...GASTO, prueba: "con-recibo", recibo: { sha256: "a".repeat(64), ext: "exe" } }, ADMIN, "recibo-invalido"],
  ["an empty split", { acto: "gasto-anotar", ...GASTO, reparto: [] }, ADMIN, "reparto-invalido"],
  ["a template with an unknown cadence", { acto: "plantilla-crear", concepto: "Luz", categoria: "c", centavos: 100, cadencia: "diaria" }, ADMIN, "cadencia-invalida"],
  ["a link to someone outside the list", { acto: "persona-cambiar", id: 4, persona_hogar: "fantasma:x" }, ADMIN, "vinculo-fuera-de-la-lista"],
  ["a link already used", { acto: "persona-cambiar", id: 4, persona_hogar: ident("hermana") }, ADMIN, "vinculo-repetido"],
  ["a person with a balance taken out", { acto: "persona-retirar", id: 4 }, ADMIN, "saldo-pendiente"],
];
for (const [nombre, acto, actor, motivo, otro = {}] of RECHAZOS) test(`refuses: ${nombre}`, () => assert.deepEqual(juzgar({ ...ESTADO, ...otro }, actor, acto), { ok: false, motivo }));

test("the token is the person's, the book's revision's and the act's", () => {
  const acto = { acto: "gasto-anotar", ...GASTO };
  const t = (e, a, x) => juzgar(e, a, x).token;
  assert.equal(t(ESTADO, ADMIN, acto), t(ESTADO, ADMIN, acto));
  assert.notEqual(t(ESTADO, ADMIN, acto), t(ESTADO, HERMANA, acto), "another person");
  assert.notEqual(t(ESTADO, ADMIN, acto), t({ ...ESTADO, revision: 8 }, ADMIN, acto), "another revision of the book");
  assert.notEqual(t(ESTADO, ADMIN, acto), t({ ...ESTADO, libroId: "b".repeat(32) }, ADMIN, acto), "another book");
  assert.notEqual(t(ESTADO, ADMIN, acto), t(ESTADO, ADMIN, { ...acto, centavos: 1001 }), "another act");
});

// Falsifier: a control is removed from a COPY of the judge, and the act it guards must then pass, not merely stop being refused for that reason.
const CONTROLES = [
  ["role lectura", /if \(!ESCRIBEN\.includes\(actor\.rol\)\) return no\("rol-sin-permiso"\);/, ESTADO, VE, { acto: "gasto-anotar", ...GASTO }],
  ["household kind", /if \(e\.tipo !== TIPO_LIBRO\) return no\("hogar-sin-libro"\);/, { ...ESTADO, tipo: "finanzas" }, ADMIN, { acto: "gasto-anotar", ...GASTO }],
  ["only the receiver answers", /if \(!\(vinculada\(e, recibe\) && recibe\.persona_hogar === actor\.identidad\) && !porAdministra\) return no\("solo-quien-recibe"\);/, ESTADO, HERMANA, { acto: "pago-confirmar", id: 1 }],
  ["the administrator never says «no lo veo» for someone", /a\.acto === "pago-confirmar" && /, ESTADO, ADMIN, { acto: "pago-no-lo-ve", id: 4 }],
  ["only the payer says «ya le pagué»", /if \(actor\.rol !== "capitan" && de\.persona_hogar !== actor\.identidad\) return no\("solo-quien-paga"\);/, ESTADO, HERMANO, { acto: "pago-anotar", de_id: 2, a_id: 1, ...PAGO }],
  ["only the receiver says «ya me pagó»", /if \(para\.persona_hogar !== actor\.identidad\) return no\("solo-quien-recibe"\);/, ESTADO, HERMANA, { acto: "pago-recibido", de_id: 2, a_id: 3, ...PAGO }],
  ["only the author or the administrator withdraws", /if \(!esAutorOAdmin\(actor, g\)\) return no\("solo-autor-o-administra"\);/g, ESTADO, HERMANO, { acto: "gasto-retirar", id: 1 }],
  ["only the administrator manages people", /if \(actor\.rol !== "capitan"\) return no\("solo-administra"\);/, ESTADO, { persona: "hermana", via: "mac" }, { acto: "persona-anadir", nombre: "Eva" }],
  ["people are managed from the Mac", /if \(actor\.via !== "mac"\) return no\("solo-desde-la-mac"\);/, ESTADO, ADMIN_APP, { acto: "persona-anadir", nombre: "Eva" }],
  ["a confirmed payment is never corrected", /if \(!\["dicho", "no-lo-ve"\]\.includes\(p\.estado\)\) return no\("estado-no-permite"\);/, ESTADO, HERMANA, { acto: "pago-corregir", id: 2, ...PAGO }],
  ["authorship belongs to the person of the book, not to an account", /a\.firmas\.includes\(fila\.autor\)/, { ...ESTADO, listaHogar: LISTA.map((p) => (p.persona === "hermana" ? { ...p, login: "intruso@ejemplo.test" } : p)) }, HERMANA, { acto: "gasto-retirar", id: 1 }],
];
for (const [nombre, patron, estado, actor, acto] of CONTROLES) {
  test(`falsifier: without «${nombre}» the guarded act passes`, async () => {
    assert.notEqual(veredicto(juzgar(estado, actor, acto)), "ok", "with the control in place the act is refused");
    const dir = mkdtempSync(join(tmpdir(), "libro-falsador-"));
    try {
      const fuente = readFileSync(new URL("./libro-juez.mjs", import.meta.url), "utf8");
      const roto = fuente.replace(patron, patron.source.startsWith("a\\.firmas") ? "true" : "");
      assert.notEqual(roto, fuente, "the control's text was not found: the falsifier would prove nothing");
      copyFileSync(new URL("./libro-cuentas.mjs", import.meta.url), join(dir, "libro-cuentas.mjs"));
      writeFileSync(join(dir, "libro-juez.mjs"), roto);
      const { juzgar: juzgarRoto } = await import(pathToFileURL(join(dir, "libro-juez.mjs")).href);
      assert.equal(veredicto(juzgarRoto(estado, actor, acto)), "ok", "without the control the act passes");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

test("a writer with no person in the book may note, and signs with their account", () => {
  const sinVinculo = { ...ESTADO, personas: ESTADO.personas.map((p) => (p.id === 3 ? { ...p, persona_hogar: null } : p)) };
  const r = juzgar(sinVinculo, HERMANO, { acto: "gasto-anotar", ...GASTO });
  assert.equal(r.ok, true);
  assert.equal(r.escrituras[0].insertar.autor, `c:${ident("hermano")}`);
});

test("an account never reads as a person of the book: «p:1» is a person, «c:p:1» an account", () => {
  // The household's list can hold an id «p» and a login «1», whose identity text is «p:1», the signature of book person 1.
  const lista = [...LISTA, { persona: "p", login: "1", rol: "escritura" }];
  // The expense is the one of book person 1, so an account read as that person's signature would own it.
  const estado = { ...ESTADO, listaHogar: lista, gastos: ESTADO.gastos.map((g) => (g.id === 1 ? { ...g, autor: "p:1" } : g)) };
  const intruso = { persona: "p", via: "app" };
  assert.equal(veredicto(juzgar(estado, intruso, { acto: "gasto-retirar", id: 1 })), "solo-autor-o-administra");
  const anota = juzgar(estado, intruso, { acto: "gasto-anotar", ...GASTO });
  assert.equal(anota.escrituras[0].insertar.autor, "c:p:1");
});

test("an account that signed before it was linked keeps its notes after the link, and the person's notes too", () => {
  const cuenta = `c:${ident("hermano")}`;
  const estado = { ...ESTADO, gastos: [{ id: 1, pagador_id: 2, centavos: 3000, estado: "anotado", autor: cuenta, partes: PARTES },
    { id: 2, pagador_id: 2, centavos: 3000, estado: "anotado", autor: "p:3", partes: PARTES }] };
  // HERMANO is linked to book person 3 in ESTADO: both the account's earlier note and the person's own note are theirs to withdraw.
  assert.equal(veredicto(juzgar(estado, HERMANO, { acto: "gasto-retirar", id: 1 })), "ok");
  assert.equal(veredicto(juzgar(estado, HERMANO, { acto: "gasto-retirar", id: 2 })), "ok");
  // Another account's note is not theirs.
  assert.equal(veredicto(juzgar({ ...estado, gastos: [{ ...estado.gastos[0], autor: `c:${ident("hermana")}` }] }, HERMANO, { acto: "gasto-retirar", id: 1 })), "solo-autor-o-administra");
});

test("the token follows the rows the person saw: a restored book with the same id and last history number differs", () => {
  const acto = { acto: "gasto-anotar", ...GASTO };
  const otra = { ...ESTADO, gastos: [{ ...ESTADO.gastos[0], centavos: 3001 }, ESTADO.gastos[1]] };
  assert.notEqual(juzgar(ESTADO, ADMIN, acto).token, juzgar(otra, ADMIN, acto).token);
});

test("a person taken out of the book at zero is not charged again by correcting a payment that settled them", () => {
  // Person 5 (retired) paid 600 to person 1 after owing 600; correcting that payment down to 100 would leave 500 owed again.
  const e = { ...ESTADO, personas: ESTADO.personas.map((p) => (p.id === 5 ? { ...p, retirada_en: "2026-12-02T00:00:00.000Z" } : p)),
    gastos: [{ id: 9, pagador_id: 1, centavos: 1200, estado: "anotado", autor: "p:1", partes: [{ persona_id: 1, peso: 1 }, { persona_id: 5, peso: 1 }] }],
    pagos: [{ id: 9, de_id: 5, a_id: 1, centavos: 600, estado: "dicho", autor: "p:1" }] };
  assert.equal(veredicto(juzgar(e, ADMIN, { acto: "pago-corregir", id: 9, centavos: 100, fecha: "2026-12-02" })), "personas-invalidas");
  // The same amount is neutral and stays allowed.
  assert.equal(veredicto(juzgar(e, ADMIN, { acto: "pago-corregir", id: 9, centavos: 600, fecha: "2026-12-03" })), "ok");
});
