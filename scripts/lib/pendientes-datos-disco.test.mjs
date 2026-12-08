import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { sembrarSalud, sembrarSoloClasificacion, HOY_SALUD as hoy } from "../../tests/fixtures/salud/sembrar.mjs";
import { leerPendientesDatos } from "./pendientes-datos-disco.mjs";
import { resumenDePendientesDatos } from "./pendientes-datos.mjs";
import { salud } from "./acciones/salud.mjs";
import { registro } from "./acciones/registro.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { openLedger, abrirLedgerLectura, leerCuentas, leerTarjetas, leerPrestamos, retirarEntidad } from "./ledger.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { fileURLToPath } from "node:url";

test("PP1: 124 sin categoría no son pendientes; Ordenar compras conserva la tabla y la ficha no los cuenta", () => {
  const dir = mkdtempSync(join(tmpdir(), "pp1-sintetico-"));
  try {
    const r = sembrarSoloClasificacion(dir);
    const ctx = { rutas: { ...r, sesiones: join(dir, "sesiones.jsonl") }, raiz: dir, hoy };
    const rutasPendientes = { ...r, reclasificaciones: r.store };
    const p = leerPendientesDatos(rutasPendientes, { hoy });
    assert.deepEqual([p.n, p.estado, p.lista.length], [0, "sin-pendientes-observados", 0]);
    assert.ok(!("categorias" in p) && !("clasificacion" in p.fuentes) && !("clasificacion" in p.por_clase));
    const pedir = (ruta, metodo = "GET", cuerpo = {}) => manejar({ ruta, metodo, cuerpo, ctx });
    const reg = pedir(RUTAS.registro);
    assert.equal(reg.codigo, 200);
    assert.match(reg.cuerpo, /Nada por hacer hoy/);
    assert.doesNotMatch(reg.cuerpo, /sin categoría|clasificacion/);
    const ficha = pedir(RUTAS.registroFicha, "POST", { entidad: "cuenta", etiqueta: "Cuenta sintética", modo: "editar" });
    assert.equal(ficha.codigo, 200);
    assert.doesNotMatch(ficha.cuerpo, /sin categoría|Pendientes de esta ficha/);
    const s = salud.leer(r, { hoy }).salud;
    assert.deepEqual(s.categorias, [{ mes: "2026-04", movimientos: 124, sin_categoria: 124, pct: 100 }]);
    const pagina = pedir(RUTAS.ordenarCompras);
    assert.equal(pagina.codigo, 200);
    assert.match(pagina.cuerpo, /Sin categoría por mes de movimiento/);
    assert.match(pagina.cuerpo, /124 \/ 124/);
    const tablero = leerTableroHogar({ dbPath: r.db, raiz: dir, hoy, asesor: false,
      categorizacion: { taxonomyPath: r.taxonomia, localPath: r.local, storePath: r.store } });
    assert.equal(tablero.ok, true);
    assert.equal(tablero.tablero.espera.pendientes.n, 0);
    assert.ok(!("clasificacion" in tablero.tablero.espera.pendientes.por_clase));
    writeFileSync(r.local, "JSON sintético ilegible");
    assert.equal(readFileSync(r.local, "utf8"), "JSON sintético ilegible");
    assert.deepEqual(leerPendientesDatos(rutasPendientes, { hoy }), p);
    const fallo = pedir(RUTAS.registro);
    assert.equal(fallo.codigo, 200);
    assert.match(fallo.cuerpo, /Nada por hacer hoy/);
    assert.equal(pedir(RUTAS.registroFicha, "POST", { entidad: "cuenta", etiqueta: "Cuenta sintética", modo: "editar" }).codigo, 200);
    assert.equal(salud.leer(r, { hoy }).salud.categorias, null);
    const saludIlegible = pedir(RUTAS.ordenarCompras);
    assert.equal(saludIlegible.codigo, 200);
    assert.match(saludIlegible.cuerpo, /No se pudo leer la categorización actual/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const raiz = fileURLToPath(new URL("../../", import.meta.url));
async function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), "i1-sintetico-"));
  try { await fn(sembrarSalud(dir), dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const rutasRegistro = (r) => ({ ...r, reclasificaciones: r.store, store: join(r.raiz, "sesiones.jsonl") });

test("I1: campos verificados, chips y ficha usan las mismas claves y campos; GET no cambia el libro", () => fixture((r) => {
  const antes = readFileSync(r.db);
  const p = leerPendientesDatos({ ...r, reclasificaciones: r.store }, { hoy });
  assert.equal(p.estado, "pendiente");
  assert.deepEqual(p.desconocidas, []);
  const s = salud.leer(r, { hoy }).salud;
  const v = registro.ver(registro.leer(rutasRegistro(r), { hoy }));
  const claves = resumenDePendientesDatos(v.pendientes).claves;
  assert.deepEqual(s.campos, p.campos);
  assert.ok(v.fichas.tarjeta[0].pendientes.every((x) => claves.includes(x.clave)));
  assert.ok(v.pide.pide.every((x) => claves.includes(x.clave)));
  const t = leerTableroHogar({ dbPath: r.db, raiz: r.raiz, hoy, asesor: false,
    categorizacion: { taxonomyPath: r.taxonomia, localPath: r.local, storePath: r.store } });
  assert.equal(t.ok, true);
  assert.deepEqual(t.tablero.espera.campos_sin_verificar, { n: s.campos.total - s.campos.verificados, total: s.campos.total });
  assert.equal(t.tablero.espera.pendientes.n, p.n);
  assert.deepEqual(t.tablero.espera.pendientes.por_clase, p.por_clase);
  assert.deepEqual(readFileSync(r.db), antes);
}));

test("PP1: fallo de reglas no altera pendientes; documento ilegible conserva su desconocido", () => fixture((r) => {
  const antes = leerPendientesDatos({ ...r, reclasificaciones: r.store }, { hoy });
  writeFileSync(r.local, "JSON sintético ilegible");
  assert.equal(readFileSync(r.local, "utf8"), "JSON sintético ilegible");
  const p = leerPendientesDatos({ ...r, reclasificaciones: r.store }, { hoy });
  assert.deepEqual(p, antes);
  assert.ok(!p.desconocidas.includes("clasificacion"));
  assert.ok(p.lista.length > 0);
  const db = openLedger(r.db);
  try { db.exec("DROP TABLE documento;"); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='documento'").all().length, 0); }
  finally { db.close(); }
  assert.ok(leerPendientesDatos({ ...r, reclasificaciones: r.store }, { hoy }).desconocidas.includes("documentos"));
}));

test("I1: una retirada no vuelve por cobertura ni por verificación, aunque siga su carpeta", () => fixture((r) => {
  const db = openLedger(r.db);
  try {
    retirarEntidad(db, { entidad: "tarjeta", etiqueta: "Tarjeta sintética", motivo: "prueba", retirada_en: hoy });
    assert.equal(leerTarjetas(db).length, 0);
  } finally { db.close(); }
  const p = leerPendientesDatos({ ...r, reclasificaciones: r.store }, { hoy });
  assert.ok(!p.lista.some((x) => x.objeto.entidad === "tarjeta"));
  assert.ok(!p.lista.some((x) => x.clase === "estado" && x.objeto.etiqueta === "bbva"));
}));

test("I1: titular y vínculo se escriben por registro/CLI y sobreviven a reproyección y V2", () => fixture(async (_r, dir) => {
  const raizDatos = join(dir, "hogar");
  const dbPath = join(raizDatos, "base_datos", "ledger.sqlite");
  const store = join(raizDatos, "onboarding", "sesiones.jsonl");
  mkdirSync(join(raizDatos, "onboarding"), { recursive: true });
  // La misma puerta exigida por aplicar(registro), con todos los destinos de descarte.
  const cli = (args) => {
    const r = spawnSync(process.execPath, [join(raiz, "scripts/onboarding-mantenimiento.mjs"), ...args, "--db", dbPath, "--store", store, "--json"], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr || r.stdout);
  };
  cli(["slot-set", "--slot", "participante[Persona alfa].laboral", "--valor", "empleado"]);
  cli(["set-cuenta", "--etiqueta", "Débito sintético", "--titular", "Persona alfa", "--institucion", "debito-sintetico"]);
  let est = registro.leer({ db: dbPath, store, raiz: dir }, { hoy });
  const plan = registro.simular(est, { entidad: "cuenta", modo: "editar", etiqueta: "Débito sintético", valores: { titular: "mancomunada" } });
  assert.equal(plan.ok, true);
  assert.ok(plan.actos.set.args.includes("--titular"));
  assert.equal((await registro.aplicar(plan, { token: plan.token })).ok, true);
  cli(["set-prestamo", "--etiqueta", "Préstamo sintético", "--titular", "Persona alfa", "--institucion", "credito-sintetico"]);
  cli(["set-cuenta", "--etiqueta", "Otra sintética", "--institucion", "otra-sintetica"]);
  est = registro.leer({ db: dbPath, store, raiz: dir }, { hoy });
  assert.equal(est.filas.cuenta.find((x) => x.etiqueta === "Débito sintético").titular, "mancomunada");
  assert.equal(est.filas.cuenta.find((x) => x.etiqueta === "Otra sintética").titular, null);
  const punto = await crearPunto({ raizDatos, ahora: new Date(`${hoy}T12:00:00Z`) });
  verificarPunto({ raizDatos, id: punto.id });
  const copia = abrirLedgerLectura(join(raizDatos, "restauracion", punto.id, "contenido/base_datos/ledger.sqlite"));
  try {
    assert.equal(leerCuentas(copia).find((x) => x.etiqueta === "Débito sintético").titular, "mancomunada");
    assert.equal(leerPrestamos(copia)[0].institucion, "credito-sintetico");
    assert.ok(copia.prepare("SELECT nombre FROM _migraciones").all().some((r) => r.nombre === "0048_titularidad_pendientes.sql"));
  } finally { copia.close(); }
}));
