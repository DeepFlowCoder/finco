// La meta como CADENA (SPEC-finanzas§horizontes-H2, migración 0039): la tabla de campos, el guard de
// referencias, el lector del objetivo y el libro de antes de la 0039. PURO salvo un ledger :memory:
// / temporal armado con las migraciones del repo. Etiquetas y montos INVENTADOS; ningún test lee data/.
//
// Correr: node --test scripts/lib/meta.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAMPOS_META, BANDERAS_META, CAMPOS_META_SOLO_POR_PUERTA, ESTADOS_META, referenciasDeMeta, targetDeMeta, LIBRE_DE_DEUDAS, esLibreDeDeudas } from "./meta.mjs";
import { openLedger, migrate, persistirModelo, leerMetas, leerMetasModelo, abrirLedgerLectura } from "./ledger.mjs";
import { proyectarEntidades, campoMapeado, correspondenciaGuiaMapeo } from "./onboarding-proyeccion.mjs";
import { vaciamientosDelModelo } from "./vaciamiento-modelo.mjs";
import { progresoDeMetas } from "./reconciliar.mjs";
import { banderaDeCampo, campoDeBandera } from "./perfil-laboral.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");

const METAS = [
  { etiqueta: "viaje-sintetico", depende_de: null },
  { etiqueta: "casa-sintetica", depende_de: "viaje-sintetico" },
  { etiqueta: "retiro-sintetico", depende_de: "casa-sintetica" },
];
const CUENTAS = ["ahorro-sintetico"];

test("§META-1 la tabla es UNA: MAPEO, banderas y la puerta salen de CAMPOS_META; el objetivo no tiene bandera", () => {
  for (const campo of Object.keys(CAMPOS_META)) assert.equal(campoMapeado("meta", campo), true, campo);
  assert.equal(CAMPOS_META.target.bandera, null);
  assert.equal(CAMPOS_META.target.stdin, true);
  assert.equal(BANDERAS_META.includes("target"), false);
  assert.deepEqual([...ESTADOS_META], ["activa", "pausada", "cerrada"]);
  // el campo NO es la bandera: `depende_de` se teclea `--depende-de`, ida y vuelta
  assert.equal(banderaDeCampo("depende_de"), "depende-de");
  assert.equal(campoDeBandera("depende-de"), "depende_de");
  for (const c of CAMPOS_META_SOLO_POR_PUERTA) assert.ok(Object.hasOwn(CAMPOS_META, c), c);
});

test("§META-2 depende_de y cuenta son FAIL-CLOSED contra lo que EXISTE, y se devuelven CANÓNICAS", () => {
  const ctx = { etiqueta: "auto-sintetico", metas: METAS, cuentas: CUENTAS };
  assert.deepEqual(referenciasDeMeta({ depende_de: "inventada" }, ctx).errores, ["depende-de-inexistente"]);
  assert.deepEqual(referenciasDeMeta({ cuenta: "inventada" }, ctx).errores, ["cuenta-inexistente"]);
  const ok = referenciasDeMeta({ depende_de: "CASA-Sintetica", cuenta: " Ahorro-Sintetico " }, ctx);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.canonicas, { depende_de: "casa-sintetica", cuenta: "ahorro-sintetico" });
  // sin referencias no hay nada que juzgar
  assert.deepEqual(referenciasDeMeta({}, ctx), { ok: true, errores: [], canonicas: { depende_de: null, cuenta: null } });
  // control no vacuo: sin cuentas en el modelo, NINGUNA cuenta vale
  assert.deepEqual(referenciasDeMeta({ cuenta: "ahorro-sintetico" }, { ...ctx, cuentas: [] }).errores, ["cuenta-inexistente"]);
});

test("§META-3 una meta no depende de sí misma, y un CICLO se rechaza aunque cada eslabón exista", () => {
  assert.deepEqual(referenciasDeMeta({ depende_de: "Viaje-Sintetico" }, { etiqueta: "viaje-sintetico", metas: METAS }).errores, ["depende-de-si-misma"]);
  // viaje → retiro cerraría viaje ← casa ← retiro
  assert.deepEqual(referenciasDeMeta({ depende_de: "retiro-sintetico" }, { etiqueta: "viaje-sintetico", metas: METAS }).errores, ["depende-de-ciclo"]);
  // control: depender de la última de la cadena desde una nueva no es ciclo
  assert.equal(referenciasDeMeta({ depende_de: "retiro-sintetico" }, { etiqueta: "auto-sintetico", metas: METAS }).ok, true);
});

test("§META-3b `libre-de-deudas` (D7 = a, M5) es la RAÍZ reservada: existe siempre, se guarda canónica, no cierra ciclos y ninguna meta puede llamarse así", () => {
  assert.equal(LIBRE_DE_DEUDAS, "libre-de-deudas");
  for (const v of ["libre-de-deudas", " Libre-De-Deudas ", "LIBRE-DE-DEUDAS"]) assert.equal(esLibreDeDeudas(v), true, v);
  for (const v of [null, "", "libre-de-deuda", "libre de deudas"]) assert.equal(esLibreDeDeudas(v), false, String(v));
  // existe aunque no haya ninguna meta, y vuelve con su forma canónica
  const r = referenciasDeMeta({ depende_de: " Libre-De-Deudas " }, { etiqueta: "depto-sintetico", metas: [] });
  assert.deepEqual([r.ok, r.canonicas.depende_de], [true, "libre-de-deudas"]);
  // no depende de nada: desde la ÚLTIMA de la cadena tampoco hay ciclo
  assert.equal(referenciasDeMeta({ depende_de: "libre-de-deudas" }, { etiqueta: "viaje-sintetico", metas: METAS }).ok, true);
  // una referencia mal escrita sigue siendo inexistente (no se adivina la reservada)
  assert.deepEqual(referenciasDeMeta({ depende_de: "libre-de-deuda" }, { etiqueta: "depto-sintetico", metas: METAS }).errores, ["depende-de-inexistente"]);
  // el choque de nombres se cierra por los dos lados
  assert.deepEqual(referenciasDeMeta({}, { etiqueta: "Libre-de-Deudas", metas: METAS }).errores, ["etiqueta-reservada"]);
  const sembrada = [...METAS, { etiqueta: "libre-de-deudas", depende_de: null }];
  const amb = referenciasDeMeta({ depende_de: "libre-de-deudas" }, { etiqueta: "depto-sintetico", metas: sembrada });
  assert.deepEqual([amb.errores, amb.canonicas.depende_de], [["libre-de-deudas-ambiguo"], null]);
});

test("§META-4 targetDeMeta NIEGA con motivo: sin objetivo no es cero (§horizontes-H3)", () => {
  assert.deepEqual(targetDeMeta({ target_centavos: null }), { ok: false, motivo: "sin-target" });
  assert.deepEqual(targetDeMeta({}), { ok: false, motivo: "sin-target" });
  assert.deepEqual(targetDeMeta(null), { ok: false, motivo: "sin-target" });
  assert.deepEqual(targetDeMeta({ target_centavos: -1 }), { ok: false, motivo: "target-invalido" });
  assert.deepEqual(targetDeMeta({ target_centavos: 1.5 }), { ok: false, motivo: "target-invalido" });
  assert.deepEqual(targetDeMeta({ target_centavos: 250000 }), { ok: true, centavos: 250000 });
  // un cero DECLARADO es un hecho, no la ausencia
  assert.deepEqual(targetDeMeta({ target_centavos: 0 }), { ok: true, centavos: 0 });
  // sabotaje: el lector `?? 0` que esta función existe para impedir afirma un objetivo que nadie puso
  const sabotaje = (m) => ({ ok: true, centavos: m?.target_centavos ?? 0 });
  assert.notDeepEqual(sabotaje({ target_centavos: null }), targetDeMeta({ target_centavos: null }));
});

test("§META-5 la cadena entra por la PROYECCIÓN y re-proyectar NO vacía un objetivo ni una referencia", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const vigente = {
    "cuenta[ahorro-sintetico].saldo": "10",
    "meta[viaje-sintetico].target": "3,000.00", "meta[viaje-sintetico].orden": "1", "meta[viaje-sintetico].estado": "activa",
    "meta[casa-sintetica].depende_de": "viaje-sintetico", "meta[casa-sintetica].cuenta": "ahorro-sintetico", "meta[casa-sintetica].orden": "2",
  };
  persistirModelo(db, proyectarEntidades(vigente), "s");
  const metas = leerMetasModelo(db);
  assert.deepEqual(metas.map((m) => [m.etiqueta, m.orden, m.estado, m.depende_de, m.cuenta, m.target_centavos, m.descripcion]), [
    ["viaje-sintetico", 1, "activa", null, null, 300000, null],
    ["casa-sintetica", 2, null, "viaje-sintetico", "ahorro-sintetico", null, null],
  ]);
  // una proyección que perdiera el objetivo, el orden o la cuenta se NIEGA, nombrando columnas
  const sinCadena = proyectarEntidades({ "cuenta[ahorro-sintetico].saldo": "10", "meta[viaje-sintetico].estado": "activa", "meta[casa-sintetica].depende_de": "viaje-sintetico" });
  const vac = vaciamientosDelModelo({ meta: db.prepare("SELECT * FROM meta").all() }, sinCadena);
  assert.deepEqual(vac.map((v) => `${v.clave}.${v.columna}`).sort(),
    ["casa-sintetica.cuenta", "casa-sintetica.orden", "viaje-sintetico.orden", "viaje-sintetico.target_centavos"]);
  assert.throws(() => persistirModelo(db, sinCadena, "s2"), /vac/i);
  assert.equal(leerMetasModelo(db)[0].target_centavos, 300000, "el modelo quedó como estaba");
});

test("§META-6 la cadena NO se pregunta en la entrevista de onboarding (exención declarada, el cruce sigue exacto)", () => {
  const guia = JSON.parse(readFileSync(join(ROOT, "onboarding", "guia.json"), "utf8"));
  const c = correspondenciaGuiaMapeo(guia);
  assert.deepEqual([c.soloGuia, c.soloMapeo], [[], []]);
});

test("§META-7 un libro ANTERIOR a la 0039 se lee sin explotar; progresoDeMetas no cambia", () => {
  const dir = mkdtempSync(join(tmpdir(), "meta-libro-viejo-"));
  try {
    const viejas = join(dir, "migraciones");
    mkdirSync(viejas);
    for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && x < "0039")) {
      writeFileSync(join(viejas, f), readFileSync(join(MIGRATIONS, f)));
    }
    const ruta = join(dir, "l.sqlite");
    const db = openLedger(ruta);
    migrate(db, viejas);
    db.prepare("INSERT INTO meta (descripcion, target_centavos, deadline, sesion_id, etiqueta) VALUES (?,?,?,?,?)")
      .run("descripción sintética", 500000, "2031-12", "s", "viaje-sintetico");
    db.close();
    const lectura = abrirLedgerLectura(ruta);
    const cortas = leerMetas(lectura);
    assert.deepEqual(cortas.map((m) => ({ ...m })), [{ etiqueta: "viaje-sintetico", target_centavos: 500000, deadline: "2031-12" }]);
    assert.deepEqual(leerMetasModelo(lectura), [{
      etiqueta: "viaje-sintetico", descripcion: "descripción sintética", target_centavos: 500000, deadline: "2031-12",
      orden: null, depende_de: null, estado: null, cuenta: null,
    }]);
    const antes = progresoDeMetas(cortas, []);
    lectura.close();
    // migrado: la forma corta y el progreso son los MISMOS
    const rw = openLedger(ruta);
    migrate(rw, MIGRATIONS);
    const despues = leerMetas(rw);
    assert.deepEqual(despues.map((m) => ({ ...m })), cortas.map((m) => ({ ...m })));
    assert.deepEqual(progresoDeMetas(despues, []), antes);
    rw.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§META-8 el DDL respalda el vocabulario y la cadena: estado cerrado, orden ≥ 1 y único, sin auto-dependencia", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  const ins = (cols, vals) => db.prepare(`INSERT INTO meta (sesion_id, etiqueta, ${cols}) VALUES ('s', ?, ?)`).run(...vals);
  assert.throws(() => ins("estado", ["a", "lista"]), /CHECK/);
  assert.throws(() => ins("orden", ["b", 0]), /CHECK/);
  assert.throws(() => ins("depende_de", ["c", "c"]), /CHECK/);
  ins("orden", ["d", 1]);
  assert.throws(() => ins("orden", ["e", 1]), /UNIQUE constraint failed: meta\.orden/);
  for (const e of ESTADOS_META) ins("estado", [`meta-${e}`, e]);
  // descripción opcional (D3): una meta sin ella entra
  db.prepare("INSERT INTO meta (sesion_id, etiqueta) VALUES ('s', 'sin-descripcion')").run();
});
