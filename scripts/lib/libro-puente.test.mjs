// Intent: the shared book judge's two bridge acts (FC-Entry 152, approved before code): only the bridge speaks them and
// speaks nothing else; the administrator's book person pays or receives; the proof is «visto en el banco»; the split is
// everyone (never the fund) or one sibling (never the administrator); a one-use number repeated names the first answer;
// fields beyond the closed ones never reach what is written. The falsifier removes the bridge's own gate from a copy of
// the judge and asks that an act from the app then reach the bridge.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { juzgar } from "./libro-juez.mjs";

const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", rol: "capitan" }, { persona: "beto", login: "beto@ejemplo.test", rol: "escritura" },
  { persona: "carla", login: "carla@ejemplo.test", rol: "escritura" }];
const ident = (persona) => `${persona}:${LISTA.find((p) => p.persona === persona).login}`;
const P = (id, persona_hogar, extra = {}) => ({ id, nombre: `P${id}`, peso: 1, persona_hogar, retirada_en: null, es_fondo: 0, ...extra });
/** Ana (1) administers; Beto (2) and Carla (3) are siblings; 4 is the common fund. */
const ESTADO = {
  tipo: "libro-compartido", libroId: "a".repeat(32), listaHogar: LISTA, revision: 3,
  personas: [P(1, ident("titular")), P(2, ident("beto")), P(3, ident("carla")), P(4, null, { nombre: "Fondo común", es_fondo: 1 })],
  gastos: [], plantillas: [],
  pagos: [{ id: 1, de_id: 2, a_id: 1, centavos: 500, estado: "dicho", autor: "p:2" }, { id: 2, de_id: 2, a_id: 3, centavos: 500, estado: "dicho", autor: "p:2" }],
  envios: [{ envio: "e".repeat(32), acto: "puente-gasto", objeto_id: 9 }],
};
const PUENTE = { persona: "titular", via: "puente" };
const ENVIO = "1".repeat(32);
const GASTO = { acto: "puente-gasto", envio: ENVIO, fecha: "2026-09-20", concepto: "Salud: médico de mamá", centavos: 180000, categoria: "Salud", reparto: "todos" };
const veredicto = (r) => (r.ok ? "ok" : r.motivo);

test("«Para mis padres»: the administrator's person pays, «visto en el banco», among everyone in the book but the fund", () => {
  const r = juzgar(ESTADO, PUENTE, GASTO);
  assert.equal(r.ok, true, r.motivo);
  const [w] = r.escrituras;
  assert.equal(w.tabla, "lc_gasto");
  assert.deepEqual({ pagador_id: w.insertar.pagador_id, prueba: w.insertar.prueba, centavos: w.insertar.centavos }, { pagador_id: 1, prueba: "visto-en-banco", centavos: 180000 });
  assert.deepEqual(w.insertar.partes.map((p) => p.persona_id), [1, 2, 3]);
  assert.deepEqual({ acto: r.historial.acto, envio: r.historial.detalle.envio }, { acto: "puente-gasto", envio: ENVIO });
});

test("«Lo hizo mi hermano»: the split is that sibling alone; the administrator, the fund or anything else is refused", () => {
  assert.deepEqual(juzgar(ESTADO, PUENTE, { ...GASTO, reparto: 2 }).escrituras[0].insertar.partes.map((p) => p.persona_id), [2]);
  for (const reparto of [1, 4, 99, "2", [2]]) assert.equal(veredicto(juzgar(ESTADO, PUENTE, { ...GASTO, reparto })), "reparto-invalido", JSON.stringify(reparto));
});

test("fields beyond the closed ones never reach the expense: the payer and the proof are the bridge's", () => {
  const r = juzgar(ESTADO, PUENTE, { ...GASTO, pagador_id: 2, prueba: "dicho", recibo: { sha256: "a".repeat(64), ext: "pdf" } });
  assert.deepEqual([r.escrituras[0].insertar.pagador_id, r.escrituras[0].insertar.prueba, r.escrituras[0].insertar.recibo_ruta], [1, "visto-en-banco", null]);
});

test("a one-use number already seen writes nothing and names what the first one wrote", () => {
  assert.deepEqual(juzgar(ESTADO, PUENTE, { ...GASTO, envio: "e".repeat(32) }), { ok: false, motivo: "envio-repetido", id: 9 });
  assert.equal(veredicto(juzgar(ESTADO, PUENTE, { acto: "puente-pago", envio: "e".repeat(32), pago_id: 1 })), "envio-invalido", "a number of another act");
  assert.equal(veredicto(juzgar(ESTADO, PUENTE, { ...GASTO, envio: "corto" })), "envio-invalido");
});

test("only the bridge speaks its acts, and the bridge speaks nothing else", () => {
  assert.equal(veredicto(juzgar(ESTADO, { persona: "titular", via: "app" }, GASTO)), "solo-el-puente");
  assert.equal(veredicto(juzgar(ESTADO, { persona: "titular", via: "mac" }, GASTO)), "solo-el-puente");
  assert.equal(veredicto(juzgar(ESTADO, PUENTE, { acto: "gasto-anotar", fecha: "2026-09-20", concepto: "x", centavos: 1, categoria: "x", pagador_id: 1, prueba: "dicho" })), "acto-desconocido");
  assert.equal(veredicto(juzgar(ESTADO, { persona: "beto", via: "puente" }, GASTO)), "solo-administra");
  const sinPersona = { ...ESTADO, personas: ESTADO.personas.map((p) => (p.id === 1 ? { ...p, persona_hogar: null } : p)) };
  assert.equal(veredicto(juzgar(sinPersona, PUENTE, GASTO)), "sin-persona-en-el-libro");
});

test("«¿Es su pago?»: confirms a payment a sibling noted to the administrator, or notes «Ya me pagó» confirmed", () => {
  const confirma = juzgar(ESTADO, PUENTE, { acto: "puente-pago", envio: ENVIO, pago_id: 1 });
  assert.equal(confirma.ok, true, confirma.motivo);
  assert.deepEqual(confirma.escrituras, [{ tabla: "lc_pago", id: 1, de: "dicho", a: "confirmado" }], "Beto's payment 1 to Ana, and nothing else");
  assert.equal(confirma.historial.detalle.envio, ENVIO);
  const nuevo = juzgar(ESTADO, PUENTE, { acto: "puente-pago", envio: ENVIO, de_id: 3, centavos: 60000, fecha: "2026-09-25" });
  assert.deepEqual(nuevo.escrituras[0].insertar && { de: nuevo.escrituras[0].insertar.de_id, a: nuevo.escrituras[0].insertar.a_id, estado: nuevo.escrituras[0].insertar.estado },
    { de: 3, a: 1, estado: "confirmado" });
  assert.equal(veredicto(juzgar(ESTADO, PUENTE, { acto: "puente-pago", envio: ENVIO, pago_id: 2 })), "pago-desconocido", "a payment to someone else");
  assert.equal(veredicto(juzgar(ESTADO, PUENTE, { acto: "puente-pago", envio: ENVIO, de_id: 4, centavos: 100, fecha: "2026-09-25" })), "personas-invalidas", "money the fund gives back is no sibling's payment");
});

test("falsifier: without the bridge's gate, the app reaches the bridge's act", async () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-puente-falsador-"));
  try {
    const fuente = readFileSync(new URL("./libro-juez.mjs", import.meta.url), "utf8");
    const roto = fuente.replace(/if \(puente !== \(actor\.via === "puente"\)\) return no\(puente \? "solo-el-puente" : "acto-desconocido"\);/, "");
    assert.notEqual(roto, fuente, "the gate's text was not found: the falsifier would prove nothing");
    copyFileSync(new URL("./libro-cuentas.mjs", import.meta.url), join(dir, "libro-cuentas.mjs"));
    writeFileSync(join(dir, "libro-juez.mjs"), roto);
    const { juzgar: juzgarRoto } = await import(pathToFileURL(join(dir, "libro-juez.mjs")).href);
    assert.equal(veredicto(juzgarRoto(ESTADO, { persona: "titular", via: "app" }, GASTO)), "ok");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
