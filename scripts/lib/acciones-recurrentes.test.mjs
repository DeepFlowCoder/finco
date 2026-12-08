// Tests del ACTO de suscripciones y comisiones (`SPEC-app-local§suscripciones`, PR 5) sobre el hogar
// SINTÉTICO del tablero (variante `categorias`: Netflix y otros cargos mensuales inventados):
//   · leer + ver no escriben (huella del libro igual, ningún store creado);
//   · simular → aplicar escribe SÓLO hashes, decisiones de catálogo y fechas, y el estado se deriva;
//   · `simulacion-caducada` si cambia el store o el libro entre simular y guardar (el token);
//   · `recurrente-cambio` con un ancla que no es el último cobro de un recurrente detectado;
//   · una decisión inválida queda en veredictos; una huérfana sólo se quita;
//   · una comisión «a tu ritmo» cancelada NUNCA se confirma sola.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal; ningún test lee `data/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, insertTransacciones } from "./ledger.mjs";
import { recurrentes as acto, decidiblesDe, ver, estadoDe } from "./acciones/recurrentes.mjs";
import { validarStore } from "./decisiones-recurrentes.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "acto-recurrentes-"));
  try {
    await sembrarHogar(join(dir, "l.sqlite"), { raiz: RAIZ, variante: "categorias" });
    await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const rutas = (dir) => ({
  db: join(dir, "l.sqlite"), raiz: dir, taxonomia: join(RAIZ, "taxonomy.json"),
  local: join(dir, "local.json"), store: join(dir, "recl.json"),
  etiquetas: join(dir, "etiquetas.json"), recurrentes: join(dir, "recurrentes.json"),
});
const leer = (dir) => {
  const est = acto.leer(rutas(dir), { hoy: HOY });
  assert.ok(est.ok, JSON.stringify(est));
  return est;
};
const netflix = (est) => ver(est).items.find((i) => i.categoria === "gasto.suscripciones");
const io = () => {
  const escritos = new Map();
  return {
    escritos,
    shaDeArchivo: (r) => (existsSync(r) ? sha(r) : null),
    escribirJsonPrivado: (r, v) => { writeFileSync(r, `${JSON.stringify(v, null, 2)}\n`); escritos.set(r, v); return sha(r); },
  };
};

test("leer y ver: lo decidible con su estado, y mirar no escribe", async () => {
  await conHogar(async (dir) => {
    const antes = sha(join(dir, "l.sqlite"));
    const est = leer(dir);
    const v = ver(est);
    assert.ok(v.items.length > 0);
    const n = netflix(est);
    assert.equal(n.tipo, "suscripcion");
    assert.equal(n.confianza, "segura");
    assert.equal(n.ciclo, "mensual");
    assert.equal(n.estado, "sin-decidir");
    assert.equal(n.ancla, n.cobros.at(-1).linea_hash, "el ancla es el último cobro");
    assert.deepEqual(v.huerfanas, []);
    assert.equal(sha(join(dir, "l.sqlite")), antes, "leer no toca el libro");
    assert.ok(!existsSync(rutas(dir).recurrentes), "leer no crea el store");
  });
});

test("simular → aplicar: el store guarda hashes, catálogo y fecha; el estado se deriva", async () => {
  await conHogar(async (dir) => {
    const est = leer(dir);
    const n = netflix(est);
    const plan = acto.simular(est, [{ ancla: n.ancla, decision: "cancelar" }]);
    assert.ok(plan.ok);
    assert.deepEqual(plan.aceptadas, [{ ancla: n.ancla, decision: "cancelar" }]);
    assert.equal(plan.huecos.length, 0, "sin segundo «sí»: nada se borra");
    // El efecto en el plan: la MISMA simulación de «Plan» con la baja de su categoría.
    assert.deepEqual(plan.efecto.bajas, [{ categoria: "gasto.suscripciones", centavos: n.costo.al_mes_centavos }]);
    assert.equal(plan.efecto.escenario.deja_de_salir_centavos, n.costo.al_mes_centavos);
    assert.ok(!existsSync(rutas(dir).recurrentes), "simular no escribe");

    const acuse = acto.aplicar(plan, { token: plan.token }, io());
    assert.ok(acuse.ok, JSON.stringify(acuse));
    const guardado = JSON.parse(readFileSync(rutas(dir).recurrentes, "utf8"));
    assert.ok(validarStore(guardado).ok);
    assert.deepEqual(guardado, { version: 1, decisiones: [{ ancla: n.ancla, decision: "cancelar", fecha: HOY }] });

    const despues = netflix(leer(dir));
    assert.equal(despues.decision, "cancelar");
    assert.ok(["cancelar-esperando", "cancelar-confirmada"].includes(despues.estado));
  });
});

test("el token: re-simular lo mismo da el mismo token; cambiar el store o el libro lo caduca", async () => {
  await conHogar(async (dir) => {
    const resp = (est) => [{ ancla: netflix(est).ancla, decision: "cancelar" }];
    const est1 = leer(dir);
    const plan1 = acto.simular(est1, resp(est1));
    const est2 = leer(dir);
    assert.equal(acto.simular(est2, resp(est2)).token, plan1.token, "determinista: la pantalla re-deriva el MISMO plan");

    // (a) El STORE cambió entre simular y guardar: la huella lo atrapa y no se escribe nada.
    writeFileSync(rutas(dir).recurrentes, `${JSON.stringify({ version: 1, decisiones: [] }, null, 2)}\n`);
    const huellaStore = sha(rutas(dir).recurrentes);
    const io1 = io();
    const r1 = acto.aplicar(plan1, { token: plan1.token }, io1);
    assert.equal(r1.ok, false);
    assert.equal(r1.motivo, "simulacion-caducada");
    assert.equal(io1.escritos.size, 0);
    assert.equal(sha(rutas(dir).recurrentes), huellaStore);

    // (b) El LIBRO cambió: la pantalla re-simula desde el estado deseado y el token del capitán ya no cierra.
    const est3 = leer(dir);
    const plan3 = acto.simular(est3, resp(est3));
    const db = openLedger(rutas(dir).db);
    const { id } = db.prepare("SELECT id FROM estado_cuenta WHERE institucion = 'bbva' AND periodo = '2026-09'").get();
    insertTransacciones(db, id, [{ fecha: "2026-09-25", descripcion: "GIMNASIO NUEVO sint", monto_centavos: -77700, moneda: "MXN" }], "c".repeat(64));
    db.close();
    const est4 = leer(dir);
    const plan4 = acto.simular(est4, resp(est4));
    assert.notEqual(plan4.token, plan3.token, "el libro cambió: el plan re-derivado firma otro token");
    const io2 = io();
    const r2 = acto.aplicar(plan4, { token: plan3.token }, io2);
    assert.equal(r2.motivo, "simulacion-caducada");
    assert.equal(io2.escritos.size, 0);
  });
});

test("recurrente-cambio: un ancla que no es el último cobro de un recurrente detectado niega el lote", async () => {
  await conHogar(async (dir) => {
    const est = leer(dir);
    const n = netflix(est);
    assert.equal(acto.simular(est, [{ ancla: "f".repeat(64), decision: "cancelar" }]).motivo, "recurrente-cambio");
    assert.equal(acto.simular(est, [{ ancla: n.cobros[0].linea_hash, decision: "cancelar" }]).motivo, "recurrente-cambio", "un cobro viejo: el grupo ya cambió");
    assert.equal(acto.simular(est, [{ ancla: n.ancla, decision: "conservar" }, { ancla: n.ancla, decision: "cancelar" }]).motivo, "recurrente-cambio", "dos respuestas para un ancla");
    assert.equal(acto.simular(est, [{ decision: "cancelar" }]).motivo, "recurrente-cambio");
  });
});

test("una decisión inválida queda en veredictos y no entra; repetir la vigente no reescribe", async () => {
  await conHogar(async (dir) => {
    const est = leer(dir);
    const n = netflix(est);
    const malo = acto.simular(est, [{ ancla: n.ancla, decision: "borrar" }]);
    assert.ok(malo.ok);
    assert.deepEqual(malo.escrituras, []);
    assert.equal(malo.veredictos[0].ok, false);
    assert.ok(malo.veredictos[0].errores.includes("decision-invalida:borrar"));

    const conservar = acto.simular(est, [{ ancla: n.ancla, decision: "conservar" }]);
    assert.ok(acto.aplicar(conservar, { token: conservar.token }, io()).ok);
    const est2 = leer(dir);
    const igual = acto.simular(est2, [{ ancla: n.ancla, decision: "conservar" }]);
    assert.deepEqual(igual.aceptadas, []);
    assert.deepEqual(igual.escrituras, []);
    // Quitar (null) la deja «sin decidir»: la ausencia del registro, jamás un valor.
    const q = acto.simular(est2, [{ ancla: n.ancla, decision: null }]);
    assert.deepEqual(q.despues.decisiones, { version: 1, decisiones: [] });
    assert.equal(q.vista.items.find((i) => i.ancla === n.ancla).estado, "sin-decidir");
  });
});

test("huérfana: se dice, sólo se quita, y jamás se le aplica una decisión a ciegas", async () => {
  await conHogar(async (dir) => {
    const huerfana = "e".repeat(64);
    writeFileSync(rutas(dir).recurrentes, JSON.stringify({ version: 1, decisiones: [{ ancla: huerfana, decision: "cancelar", fecha: "2026-09-01" }] }));
    const est = leer(dir);
    assert.deepEqual(ver(est).huerfanas, [{ ancla: huerfana, decision: "cancelar", fecha: "2026-09-01" }]);
    assert.equal(estadoDe(est).decisiones.huerfanas, 1);
    assert.equal(acto.simular(est, [{ ancla: huerfana, decision: "conservar" }]).motivo, "recurrente-cambio");
    const q = acto.simular(est, [{ ancla: huerfana, decision: null }]);
    assert.ok(q.ok);
    assert.deepEqual(q.despues.decisiones.decisiones, []);
  });
});

test("un store ilegible NIEGA: no se compone ni se pisa lo que guarda", async () => {
  await conHogar(async (dir) => {
    writeFileSync(rutas(dir).recurrentes, JSON.stringify({ version: 1, decisiones: [], extra: 1 }));
    assert.equal(acto.leer(rutas(dir), { hoy: HOY }).motivo, "recurrentes-ilegibles");
    writeFileSync(rutas(dir).recurrentes, "{no es json");
    assert.equal(acto.leer(rutas(dir), { hoy: HOY }).motivo, "recurrentes-ilegibles");
  });
});

test("una comisión «a tu ritmo» cancelada nunca se confirma sola (no hay ciclo que observar)", () => {
  const h = (c) => c.repeat(64);
  const cobros = [
    { fecha: "2026-07-14", importe_centavos: 5000, linea_hash: h("1") },
    { fecha: "2026-09-02", importe_centavos: 5000, linea_hash: h("2") },
  ];
  const est = {
    hoy: "2026-11-30",
    intervalos: [{ institucion: "banco-sint", desde: "2026-06-01", hasta: "2026-11-30" }],
    deteccion: { recurrentes: [], ya_no_cobran: [], debiles: 0 },
    comisiones: { posibles: [], grupos: [{ id: "banco-sint|cajero", institucion: "banco-sint", confianza: "segura", cobros, ritmo: { tipo: "a-tu-ritmo", costo: { al_mes_centavos: 1000, al_anio_centavos: 12000, aproximado: true, a_tu_ritmo: true } } }] },
    decisiones: { version: 1, decisiones: [{ ancla: h("2"), decision: "cancelar", fecha: "2026-09-03" }] },
  };
  const [d] = decidiblesDe(est);
  assert.equal(d.ciclo, null);
  assert.equal(ver(est).items[0].estado, "cancelar-esperando", "meses observados sin cobro no confirman lo que no tiene ciclo");
  const sigue = { ...est, comisiones: { ...est.comisiones, grupos: [{ ...est.comisiones.grupos[0], cobros: [...cobros, { fecha: "2026-10-01", importe_centavos: 5000, linea_hash: h("3") }, { fecha: "2026-11-01", importe_centavos: 5000, linea_hash: h("4") }] }] } };
  assert.equal(ver(sigue).items[0].estado, "cancelar-sigue-cobrando");
});
