// Tests de QUITAR una tarjeta del modelo (recibo 0252): el plan PURO (`quitar-entidad.mjs`), lo
// que el ledger tiene colgado de ella (`insumosDeQuitarTarjeta`, `desfaseDelModelo`,
// `borrarRestosDeEntidad`) y el CLI de punta a punta (`onboarding-mantenimiento quitar-tarjeta`).
// La promesa que se falsea: la SIMULACIÓN no toca un byte; `--confirmar` saca SÓLO esa tarjeta
// (el store sigue append-only y ninguna otra entidad cambia); y se NIEGA, sin escribir, si algo
// del mundo real cuelga de ella o si re-proyectar movería otras cosas.
// Material 100% SINTÉTICO: etiquetas y valores inventados, bases en `mkdtemp`. Ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crearSesion, crearSesionDeBaja, estadoVigente } from "./onboarding-sesion.mjs";
import { proyectarEntidades } from "./onboarding-proyeccion.mjs";
import { planDeQuitarTarjeta, GLOSA_DE_QUITAR } from "./quitar-entidad.mjs";
import {
  openLedger, migrate, persistirModelo, insumosDeQuitarTarjeta, desfaseDelModelo, borrarRestosDeEntidad,
  marcarVerificacion, retirarEntidad, leerTarjetas, leerVerificaciones, leerRetiradas,
} from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const ENV = { ...process.env, NODE_NO_WARNINGS: "1" };
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const AHORA = "2026-10-06T12:00:00.000Z";

// Un hogar sintético: dos tarjetas reales (con institución) y un registro de prueba sin ella,
// creado por una sesión manual aparte — la forma del caso que motivó el recibo.
const SESIONES = [
  crearSesion("h1", {
    "participante[uno].laboral": "x",
    "tarjeta[oro].saldo": "100", "tarjeta[oro].institucion": "banco-a",
    "tarjeta[plata].saldo": "200", "tarjeta[plata].institucion": "banco-b", "tarjeta[plata].titular": "uno",
    "cuenta[ahorro].saldo": "50",
    "evento[viaje].deadline": "2027-01",
  }, "2026-08-01T00:00:00.000Z"),
  { ...crearSesion("h2", { "tarjeta[prueba].saldo": "1", "tarjeta[prueba].corte": "1" }, "2026-08-02T00:00:00.000Z"), manual: true },
];

/** Un ledger en memoria materializado desde `sesiones`, como lo deja `set-*`. */
function ledgerDe(sesiones) {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  persistirModelo(db, proyectarEntidades(estadoVigente(sesiones)), "x");
  return db;
}
const desfaseDe = (db, sesiones) => desfaseDelModelo(db, proyectarEntidades(estadoVigente(sesiones)), MIGRATIONS);
function planSobre(db, sesiones, etiqueta, extra = {}) {
  return planDeQuitarTarjeta({
    etiqueta, sesiones, ledger: insumosDeQuitarTarjeta(db, etiqueta), desfase: desfaseDe(db, sesiones), generadoEn: AHORA, ...extra,
  });
}

// ── el plan PURO ──────────────────────────────────────────────────────────────────────────

test("§Q-1 una tarjeta sin nada colgado: el plan la quita y SÓLO a ella", () => {
  const db = ledgerDe(SESIONES);
  const p = planSobre(db, SESIONES, "prueba");
  assert.equal(p.ok, true, p.motivo);
  assert.deepEqual(p.etiquetas, ["prueba"]);
  assert.deepEqual(p.slots, { campos: ["corte", "saldo"], n: 2, sesiones: [SESIONES[1].sesion_id] });
  assert.deepEqual(p.conteos, { antes: 3, despues: 2 });
  assert.deepEqual(p.baja.quitar, [{ entidad: "tarjeta", etiqueta: "prueba" }]);
  assert.equal(p.baja.generado_en, AHORA);
  // La baja que se va a escribir, aplicada, deja exactamente las otras dos tarjetas.
  const despues = proyectarEntidades(estadoVigente([...SESIONES, p.baja]));
  assert.deepEqual(despues.tarjetas.map((t) => t.etiqueta).sort(), ["oro", "plata"]);
});

test("§Q-2 la etiqueta se resuelve por IDENTIDAD; una inexistente se nombra con la lista", () => {
  const db = ledgerDe(SESIONES);
  assert.equal(planSobre(db, SESIONES, "  PRUEBA ").ok, true);
  const p = planSobre(db, SESIONES, "pruba");
  assert.equal(p.motivo, "etiqueta-inexistente");
  assert.deepEqual(p.detalle.tarjetas, ["oro", "plata", "prueba"]);
  assert.equal(planSobre(db, SESIONES, "  ").motivo, "etiqueta-requerida");
});

test("§Q-3 con estados, aserciones o movimientos de su institución se NIEGA: eso es una tarjeta real", () => {
  const db = ledgerDe(SESIONES);
  db.prepare(`INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en, filas)
              VALUES ('banco-a', '2026-01', 'x.pdf', 'aaaa', 'pdf', '2026-02-01', 0)`).run();
  const p = planSobre(db, SESIONES, "oro");
  assert.equal(p.motivo, "tiene-documentos-ligados");
  assert.deepEqual(p.detalle, { instituciones: ["banco-a"], estados: 1, aserciones: 0, transacciones: 0 });
  // La otra institución no se contamina por el join.
  assert.equal(planSobre(db, SESIONES, "plata").ok, true);
});

test("§Q-4 con una declaración del capitán sobre ella se NIEGA", () => {
  const db = ledgerDe(SESIONES);
  db.prepare("INSERT INTO declaracion (clase, sujeto, mes, centavos, declarado_en) VALUES ('diferido', 'Prueba', NULL, 1, '2026-10-01')").run();
  const p = planSobre(db, SESIONES, "prueba");
  assert.equal(p.motivo, "tiene-declaraciones");
});

test("§Q-5 si el ledger no es lo que el store proyecta, se NIEGA y nombra lo pendiente", () => {
  const db = ledgerDe(SESIONES);
  // Un slot escrito en el store SIN re-proyectar (la forma de `slot-set` sin --db).
  const pendiente = [...SESIONES, crearSesion("h3", { "tarjeta[oro].institucion": "banco-c" }, "2026-09-01T00:00:00.000Z")];
  const p = planSobre(db, pendiente, "prueba");
  assert.equal(p.motivo, "modelo-desincronizado");
  assert.deepEqual(p.detalle.desfase, [{ tabla: "tarjeta", clave: "oro", tipo: "difiere", columnas: ["institucion"] }]);
  // Sin la medición no hay vía libre.
  assert.equal(planDeQuitarTarjeta({ etiqueta: "prueba", sesiones: SESIONES, ledger: insumosDeQuitarTarjeta(db, "prueba"), generadoEn: AHORA }).motivo, "desfase-no-medido");
});

test("§Q-6 la tarjeta en el ledger que este store NO produce se niega (store equivocado)", () => {
  const db = ledgerDe(SESIONES);
  const otroStore = [SESIONES[0]];
  const p = planSobre(db, otroStore, "prueba");
  assert.equal(p.motivo, "no-sale-del-store");
});

test("§Q-7 una baja fechada antes de la última sesión se niega por su nombre", () => {
  const db = ledgerDe(SESIONES);
  assert.equal(planSobre(db, SESIONES, "prueba", { generadoEn: "2026-08-01T12:00:00.000Z" }).motivo, "reloj-anterior-al-store");
  assert.equal(planSobre(db, SESIONES, "prueba", { generadoEn: undefined }).motivo, "reloj-anterior-al-store");
});

test("§Q-8 verificaciones, baja de `retirar` y snapshots: las dos primeras se borran, la historia no", () => {
  const db = ledgerDe(SESIONES);
  marcarVerificacion(db, { entidad: "tarjeta", etiqueta: "prueba", campo: "saldo", fuente: "declarado", verificado_en: "2026-08-02", nota: null });
  marcarVerificacion(db, { entidad: "tarjeta", etiqueta: "oro", campo: "saldo", fuente: "declarado", verificado_en: "2026-08-02", nota: null });
  retirarEntidad(db, { entidad: "tarjeta", etiqueta: "prueba", motivo: "x", retirada_en: "2026-08-03" });
  const p = planSobre(db, SESIONES, "prueba");
  assert.equal(p.ok, true, p.motivo);
  assert.deepEqual(p.verificaciones, [{ etiqueta: "prueba", campo: "saldo", fuente: "declarado" }]);
  assert.deepEqual(p.retiradas, ["prueba"]);
  assert.equal(p.snapshots, 0);
  const r = borrarRestosDeEntidad(db, { entidad: "tarjeta", etiquetas: p.etiquetas });
  assert.deepEqual(r, { verificaciones: 1, retiradas: 1 });
  assert.deepEqual(leerVerificaciones(db).map((v) => v.etiqueta), ["oro"], "la marca de otra tarjeta no se toca");
  assert.deepEqual(leerRetiradas(db, "tarjeta"), []);
});

test("§Q-9 toda negativa tiene glosa", () => {
  for (const m of ["etiqueta-requerida", "etiqueta-inexistente", "no-sale-del-store", "modelo-desincronizado",
    "desfase-no-medido", "tiene-documentos-ligados", "tiene-declaraciones", "reloj-anterior-al-store", "baja-tocaria-otras-entidades"]) {
    assert.ok(GLOSA_DE_QUITAR[m], `falta la glosa de ${m}`);
  }
});

test("§Q-10 `desfaseDelModelo` es vacío sobre un ledger recién materializado, y ve falta/sobra/difiere", () => {
  const db = ledgerDe(SESIONES);
  assert.deepEqual(desfaseDe(db, SESIONES), []);
  const otro = [crearSesion("h1", { ...SESIONES[0].respuestas, "tarjeta[nueva].saldo": "5" }, "2026-08-01T00:00:00.000Z")];
  const d = desfaseDe(db, otro).map((x) => `${x.tabla}/${x.clave}/${x.tipo}`).sort();
  assert.deepEqual(d, ["tarjeta/nueva/falta", "tarjeta/prueba/sobra"]);
  // El titular se compara por el NOMBRE del participante, no por un id que no es estable: la
  // misma base con los ids corridos sigue sin desfase.
  db.exec("PRAGMA foreign_keys = OFF; UPDATE participante SET id = id + 10; UPDATE tarjeta SET participante_id = participante_id + 10 WHERE participante_id IS NOT NULL");
  assert.deepEqual(desfaseDe(db, SESIONES), []);
});

// ── el CLI de punta a punta ───────────────────────────────────────────────────────────────

function conHogar(fn) {
  const dir = mkdtempSync(join(tmpdir(), "quitar-tarjeta-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "store.jsonl");
  try {
    writeFileSync(store, SESIONES.map((s) => JSON.stringify(s)).join("\n") + "\n");
    execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-modelo.mjs"), "--db", db, "--store", store], { cwd: RAIZ, stdio: "pipe", env: ENV });
    return fn({ dir, db, store });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const quitar = (db, store, ...args) => spawnSync(process.execPath, [CLI, "quitar-tarjeta", "--db", db, "--store", store, ...args],
  { cwd: RAIZ, encoding: "utf8", env: ENV });
const huella = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

test("§Q-CLI-1 la SIMULACIÓN dice qué tocaría y no escribe un byte (ni migra)", () => conHogar(({ dir, db, store }) => {
  sinUnaMigracion(dir, db);
  const antes = [huella(db), huella(store)];
  const r = quitar(db, store, "--etiqueta", "prueba");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /SIMULACIÓN/);
  assert.match(r.stdout, /deja de leer 2 slot\(s\) \[corte,saldo\]/);
  assert.match(r.stdout, /tarjetas 3 → 2/);
  assert.deepEqual([huella(db), huella(store)], antes);
}));

test("§Q-CLI-2 --confirmar: sale del modelo, el store sólo CRECE y ninguna otra entidad cambia", () => conHogar(({ db, store }) => {
  const storeAntes = readFileSync(store, "utf8");
  const leer = () => { const d = openLedger(db); const t = leerTarjetas(d, { incluirRetiradas: true }); d.close(); return t; };
  const otrasAntes = leer().filter((t) => t.etiqueta !== "prueba");
  const r = quitar(db, store, "--etiqueta", "prueba", "--confirmar");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /QUITADA/);
  assert.deepEqual(leer(), otrasAntes, "las otras tarjetas quedan idénticas, campo por campo");
  const storeDespues = readFileSync(store, "utf8");
  assert.ok(storeDespues.startsWith(storeAntes), "append-only: lo anterior intacto");
  const baja = JSON.parse(storeDespues.slice(storeAntes.length));
  assert.deepEqual(baja.quitar, [{ entidad: "tarjeta", etiqueta: "prueba" }]);
  // Re-proyectar desde cero no la resucita.
  execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-modelo.mjs"), "--db", db, "--store", store], { cwd: RAIZ, stdio: "pipe", env: ENV });
  assert.equal(leer().some((t) => t.etiqueta === "prueba"), false);
  // Y repetirlo ya no encuentra nada que quitar.
  assert.match(quitar(db, store, "--etiqueta", "prueba", "--confirmar").stderr, /\[etiqueta-inexistente\]/);
}));

/** Deja la base SIN la migración de declaraciones (0031), como un ledger que no se migró todavía. */
function sinUnaMigracion(dir, db) {
  const d = openLedger(db);
  d.exec("DROP TABLE declaracion; DELETE FROM _migraciones WHERE nombre LIKE '0031_%'");
  d.close();
}

test("§Q-CLI-3 un rechazo no escribe NADA, ni siquiera migra la base", () => conHogar(({ dir, db, store }) => {
  sinUnaMigracion(dir, db);
  const d = openLedger(db);
  d.prepare(`INSERT INTO estado_cuenta (institucion, periodo, archivo, origen_sha256, formato, ingerido_en, filas)
             VALUES ('banco-a', '2026-01', 'x.pdf', 'bbbb', 'pdf', '2026-02-01', 0)`).run();
  d.close();
  const antes = [huella(db), huella(store)];
  const r = quitar(db, store, "--etiqueta", "oro", "--confirmar");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\[tiene-documentos-ligados\]/);
  assert.match(r.stderr, /estados=1/);
  assert.deepEqual([huella(db), huella(store)], antes);
}));

test("§Q-CLI-4 un cambio pendiente en el store se nombra y bloquea; materializado, procede", () => conHogar(({ db, store }) => {
  appendFileSync(store, JSON.stringify(crearSesion("h3", { "tarjeta[oro].institucion": "banco-c" }, "2026-09-01T00:00:00.000Z")) + "\n");
  const r = quitar(db, store, "--etiqueta", "prueba", "--confirmar");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\[modelo-desincronizado\]/);
  assert.match(r.stderr, /pendiente en el store: tarjeta\/oro \[institucion\]/);
  execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-modelo.mjs"), "--db", db, "--store", store], { cwd: RAIZ, stdio: "pipe", env: ENV });
  assert.equal(quitar(db, store, "--etiqueta", "prueba", "--confirmar").status, 0);
}));

test("§Q-CLI-5 la marca de verificado no sobrevive: una tarjeta nueva con la misma etiqueta nace sin ella", () => conHogar(({ db, store }) => {
  const d = openLedger(db);
  marcarVerificacion(d, { entidad: "tarjeta", etiqueta: "prueba", campo: "corte", fuente: "estado-de-cuenta", verificado_en: "2026-08-02", nota: null });
  retirarEntidad(d, { entidad: "tarjeta", etiqueta: "prueba", motivo: "x", retirada_en: "2026-08-03" });
  d.close();
  const r = quitar(db, store, "--etiqueta", "prueba", "--confirmar");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /verificaciones que se borran: corte\(estado-de-cuenta\)/);
  assert.match(r.stdout, /verificaciones borradas=1 · bajas borradas=1/);
  const d1 = openLedger(db);
  assert.deepEqual(leerVerificaciones(d1).filter((v) => v.etiqueta === "prueba"), []);
  assert.deepEqual(leerRetiradas(d1, "tarjeta"), []);
  d1.close();
  // Re-darla de alta por OTRO campo: si la marca del corte hubiera sobrevivido, la tarjeta nueva
  // nacería con un corte VERIFICADO que nadie miró (set-* sólo borra la marca del campo que toca).
  const alta = spawnSync(process.execPath, [CLI, "set-tarjeta", "--etiqueta", "prueba", "--saldo", "5", "--institucion", "banco-z", "--db", db, "--store", store],
    { cwd: RAIZ, encoding: "utf8", env: ENV });
  assert.equal(alta.status, 0, alta.stderr);
  const d2 = openLedger(db);
  const nueva = leerTarjetas(d2).find((t) => t.etiqueta === "prueba");
  assert.equal(nueva?.institucion, "banco-z", "re-darla de alta la vuelve a crear");
  assert.equal(nueva?.corte, null, "y sin los slots de antes de la baja");
  assert.deepEqual(leerVerificaciones(d2).filter((v) => v.etiqueta === "prueba"), []);
  d2.close();
}));

test("§Q-CLI-6 sin store o sin ledger se niega nombrado", () => conHogar(({ dir, db, store }) => {
  assert.match(quitar(join(dir, "no.sqlite"), store, "--etiqueta", "prueba").stderr, /\[modelo-ausente\]/);
  assert.match(quitar(db, join(dir, "no.jsonl"), "--etiqueta", "prueba").stderr, /\[store-ausente\]/);
  assert.match(quitar(db, store).stderr, /\[etiqueta-requerida\]/);
}));

test("§Q-OPS el atajo del capitán: sin `ya` sólo muestra; con `ya` quita; las líneas caben en 40", () => conHogar(({ db, store }) => {
  const ops = (...args) => spawnSync("sh", ["ops/quitar.sh", ...args], { cwd: RAIZ, encoding: "utf8", env: { ...ENV, FC_DB: db, FC_STORE: store } });
  const antes = [huella(db), huella(store)];
  const vista = ops("tarjeta", "prueba");
  assert.equal(vista.status, 0, vista.stderr);
  assert.match(vista.stdout, /SIMULACIÓN/);
  assert.match(vista.stdout, /sh ops\/quitar\.sh tarjeta prueba ya/);
  assert.deepEqual([huella(db), huella(store)], antes);
  assert.equal(ops("tarjeta").status, 2);
  assert.equal(ops("tarjeta", "prueba", "quizas").status, 2);
  const ya = ops("tarjeta", "prueba", "ya");
  assert.equal(ya.status, 0, ya.stderr);
  assert.match(ya.stdout, /QUITADA/);
  // Las líneas que el capitán pega, con la etiqueta del caso real (la más larga de las dos).
  for (const linea of ["sh ops/quitar.sh tarjeta nombre-corto", "sh ops/quitar.sh tarjeta nombre-corto ya"]) {
    assert.ok(linea.length <= 40, `${linea} mide ${linea.length}`);
  }
  // FC_DB/FC_STORE son del falsador: no se documentan en el `Uso:` del guion.
  const uso = readFileSync(join(RAIZ, "ops", "quitar.sh"), "utf8").split("\n").filter((l) => l.startsWith("#   sh ops/quitar.sh"));
  assert.equal(uso.some((l) => /FC_/.test(l)), false);
}));
