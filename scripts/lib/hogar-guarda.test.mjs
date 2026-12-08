// La GUARDA de la puerta del hogar (SPEC-app-local§hogar H11, §hogar-receptor): toda escritura que llega por la
// puerta pide la versión instalada aprobada y, si escribe la pareja, el punto diario de restauración. La decide la
// clase de la ruta, no cómo termina su nombre. Hogar INVENTADO en un temporal, personas y nodo sintéticos; el
// receptor y los actos de «Escríbelo en una línea» son los REALES. Ningún test lee `data/`.
//
// Correr: node --test scripts/lib/hogar-guarda.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Raíz de candados PROPIA de este archivo: los actos de la línea toman candados reales.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "hogar-guarda-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { CLASES_POR_RUTA, EXCEPCIONES_DE_SESION } from "./rutas-hogar.mjs";
import { listarPuntos, verificarPunto } from "./restauracion-disco.mjs";
import { rutaDeAnotaciones } from "./gasto-anotado-disco.mjs";
import { anotar } from "./acciones/anotar.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const PAREJA = "pareja@ejemplo.invalid";
const AHORA = new Date("2026-10-06T18:00:00Z");
const NO_PREPARADA = "hogar-escritura-no-preparada";

/** Un hogar con el capitán y la pareja (escritura) enrolados en su navegador; la versión instalada se aprueba o no. */
async function hogar(t, { despachar } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-hogar-guarda-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  mkdirSync(join(config.datos, "base_datos"), { mode: 0o700 });
  const db = openLedger(config.rutas.db);
  try {
    migrate(db, join(RAIZ, "db/migrations"));
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, sesion_id) VALUES (?,?,?)").run("Amex", "banco-sint", "s");
  } finally { db.close(); }
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
    { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol: "escritura" }]);
  let aprobada = true, nodo = null;
  const version = () => { if (!aprobada) throw Object.assign(new Error("hogar-version-difiere"), { motivo: "hogar-version-difiere" }); };
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => nodo, reloj: () => AHORA, version, ...(despachar ? { despachar } : {}) });
  const cabecerasDe = (login) => ({ host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": login, "x-forwarded-for": "100.64.0.2" });
  const quienes = {};
  for (const [persona, login] of [["titular", CUENTA_SINT], ["pareja", PAREJA]]) {
    nodo = { id: `nodo-${persona}`, login };
    abrirEnrolamiento(config.dir, persona, "CODIGO-SINTETICO", AHORA);
    const r = await manejador({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" }, cabeceras: cabecerasDe(login), remoto: "127.0.0.1" });
    assert.equal(r.codigo, 303, r.motivo);
    quienes[persona] = { login, cookie: r.cabeceras["set-cookie"].split(";")[0] };
  }
  // Lo que manda el navegador: un formulario con la cookie de su sesión y el Origin de la puerta.
  const pedir = (persona, ruta, cuerpo = {}) => {
    nodo = { id: `nodo-${persona}`, login: quienes[persona].login };
    return manejador({ metodo: "POST", ruta, cuerpo, consulta: {}, remoto: "127.0.0.1", cabeceras: { ...cabecerasDe(quienes[persona].login), cookie: quienes[persona].cookie } });
  };
  return { config, pedir, aprobar: (si) => { aprobada = si; },
    diarios: () => listarPuntos({ raizDatos: config.datos }).filter((p) => p.ok && p.motivo === "diario"),
    ver: () => anotar.ver(config.rutas, { hoy: hoyLocal() }) };
}

test("la pareja escribe una línea en el navegador: antes de anotarla se toma el punto diario, y sólo uno por día", async (t) => {
  const h = await hogar(t);
  assert.equal(h.diarios().length, 0);
  const r = await h.pedir("pareja", RUTAS.anotarLinea, { texto: "230 tacos amex" });
  assert.equal(r.codigo, 200, r.motivo);
  assert.deepEqual(h.ver().vigentes.map((a) => [a.centavos, a.concepto, a.etiqueta]), [[23000, "tacos", "Amex"]]);
  const puntos = h.diarios();
  assert.equal(puntos.length, 1, "la línea de la pareja deja el punto diario");
  // El punto es de ANTES del acto: el registro de anotaciones aún no existía cuando se copió.
  const manifiesto = verificarPunto({ raizDatos: h.config.datos, id: puntos[0].id });
  assert.equal(manifiesto.archivos.find((f) => f.ruta === "gastos-anotados.json").sha256, null);
  assert.equal((await h.pedir("pareja", RUTAS.anotarLinea, { texto: "80 café efectivo" })).codigo, 200);
  assert.equal(h.ver().vigentes.length, 2);
  assert.equal(h.diarios().length, 1, "la segunda escritura del día no toma otro punto");
});

test("con una versión no aprobada, escribir una línea en el navegador da 409 y no escribe nada", async (t) => {
  const h = await hogar(t);
  h.aprobar(false);
  const r = await h.pedir("pareja", RUTAS.anotarLinea, { texto: "230 tacos amex" });
  assert.deepEqual([r.codigo, r.motivo], [409, NO_PREPARADA]);
  assert.equal(existsSync(rutaDeAnotaciones(h.config.rutas)), false, "ni el registro de anotaciones");
  assert.deepEqual([h.ver().vigentes.length, h.ver().porRevisar.length], [0, 0]);
  assert.equal(h.diarios().length, 0);
});

test("descartar una línea por revisar y retirar lo que anotó una línea pasan por la misma guarda", async (t) => {
  const h = await hogar(t);
  assert.equal((await h.pedir("pareja", RUTAS.anotarLinea, { texto: "230 tacos amex\nalgo raro" })).codigo, 200);
  const [anotada] = h.ver().vigentes;
  const [porRevisar] = h.ver().porRevisar;
  assert.ok(anotada && porRevisar);
  h.aprobar(false);
  for (const [ruta, id] of [[RUTAS.anotarLineaDescartar, porRevisar.id], [RUTAS.anotarLineaRetirar, anotada.id]]) {
    const r = await h.pedir("pareja", ruta, { id: String(id) });
    assert.deepEqual([r.codigo, r.motivo], [409, NO_PREPARADA], ruta);
  }
  assert.deepEqual([h.ver().vigentes.length, h.ver().porRevisar.length], [1, 1], "nada cambió");
  h.aprobar(true);
  assert.equal((await h.pedir("pareja", RUTAS.anotarLineaDescartar, { id: String(porRevisar.id) })).codigo, 200);
  assert.equal((await h.pedir("pareja", RUTAS.anotarLineaRetirar, { id: String(anotada.id) })).codigo, 200);
  assert.deepEqual([h.ver().vigentes.length, h.ver().porRevisar.length], [0, 0]);
});

test("deshacer un acto del CFO desde el teléfono del capitán también pide la versión aprobada", async (t) => {
  const h = await hogar(t);
  h.aprobar(false);
  const r = await h.pedir("titular", RUTAS.semanaDeshacerGuardar, { n: "1" });
  assert.deepEqual([r.codigo, r.motivo], [409, NO_PREPARADA]);
});

test("en todo el catálogo: cada POST que alguien alcanza pasa por la guarda, salvo simular y apagar la puerta", async (t) => {
  const despachadas = [];
  const h = await hogar(t, { despachar: (p) => { despachadas.push(`${p.metodo} ${p.ruta}`); return { codigo: 200, cuerpo: "despachado" }; } });
  h.aprobar(false);
  const sinGuarda = [], guardadas = [];
  for (const [clave, clase] of Object.entries(CLASES_POR_RUTA)) {
    const [metodo, ruta] = clave.split(" ");
    if (metodo !== "POST" || clase === "solo-mac" || Object.hasOwn(EXCEPCIONES_DE_SESION, clave)) continue;
    const r = await h.pedir("titular", ruta, { accion: "quitar" });
    if (r.motivo === NO_PREPARADA) guardadas.push(clave);
    else { assert.equal(r.codigo, 200, `${clave}: ${r.motivo}`); sinGuarda.push(clave); }
  }
  assert.deepEqual(despachadas, sinGuarda, "lo que la guarda niega no llega al acto");
  for (const clave of sinGuarda) {
    const clase = CLASES_POR_RUTA[clave];
    assert.ok(clase === "lectura" || clave.endsWith("/simular") || clave === `POST ${RUTAS.apagar}`, `${clave} escribe sin guarda`);
  }
  for (const clave of guardadas) assert.ok(CLASES_POR_RUTA[clave] !== "lectura" && !clave.endsWith("/simular"), `${clave} no escribe y se guardó`);
  for (const clave of [RUTAS.anotarLinea, RUTAS.anotarLineaDescartar, RUTAS.anotarLineaRetirar, RUTAS.semanaDeshacerGuardar, RUTAS.estadosRecibirGuardar, RUTAS.pagosGuardar]) {
    assert.ok(guardadas.includes(`POST ${clave}`), clave);
  }
});
