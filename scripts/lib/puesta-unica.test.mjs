// FIC-17 pieza 2 («una sola puesta a punto»): lo que el capitán pidió, probado por lo que ve y por
// el contrato entre pantallas. Hogar SINTÉTICO (`tests/fixtures/tablero-hogar`) en un temporal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { tiraDeCuenta } from "./cobertura.mjs";
import { componerPendientesDatos, contarPuesta, resumenDePendientesDatos } from "./pendientes-datos.mjs";
import { puestaDeRegistro } from "./acciones/registro.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "puesta-unica-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "falta-dato" });
  const llamadas = [];
  const respuesta = { codigo: 0 };
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), sesiones: join(dir, "sesiones.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
    ejecutar: async (argv) => { llamadas.push(argv); return { ...respuesta }; },
  };
  const pedir = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx });
  return { pedir, llamadas, respuesta, fin: () => rmSync(dir, { recursive: true, force: true }) };
}
const texto = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const oculto = (html, nombre) => html.match(new RegExp(`name="${nombre}" value="([^"]*)"`))?.[1];

test("Salud y Tu registro cuentan la puesta con las mismas dos cifras (una sola cuenta: contarPuesta)", () => {
  const participantes = [{ id: 1, nombre: "Persona alfa" }];
  const porEntidad = {
    tarjeta: [{ etiqueta: "Azul sintética", institucion: "bbva", participante_id: 1 }],
    cuenta: [{ etiqueta: "Dicha sintética", institucion: "dicha-sint", titular: "mancomunada", saldo_centavos: 5 }],
  };
  const pendientes = componerPendientesDatos({ hoy: HOY, participantes, porEntidad, documentos: [],
    verificaciones: [{ entidad: "cuenta", etiqueta: "Dicha sintética", campo: "saldo", fuente: "declarado", verificado_en: HOY }],
    cobertura: { cuentas: [{ cuenta: "bbva", filas: [{ periodo: "2026-10", estado: "falta" }] }, { cuenta: "dicha-sint", filas: [{ periodo: "2026-10", estado: "cargado" }] }] } });
  const fichas = Object.fromEntries(["tarjeta", "prestamo", "cuenta"].map((e) => [e, (porEntidad[e] ?? []).map((f) => ({ etiqueta: f.etiqueta,
    campos: [{ bandera: "institucion", valor: f.institucion }, { bandera: "titular", valor: f.titular ?? participantes[0].nombre }], conteo: {} }))]));
  const av = puestaDeRegistro({ pendientes, participantes: [participantes[0].nombre], fichas, plantillas: {}, pide: { pide: [] } }).avance;
  const r = resumenDePendientesDatos(pendientes);
  assert.deepEqual([av.por_hacer, av.esperan_papel], [r.por_hacer, r.esperan_papel]);
  assert.ok(av.esperan_papel >= 1 && av.por_hacer >= 1, "el hogar de prueba tiene de las dos");
});

test("Tu registro es UNA puesta a punto: sin los paneles que la repetían", async () => {
  const h = await hogar();
  try {
    const t = texto(h.pedir("GET", RUTAS.registro).cuerpo);
    assert.match(t, /\d+ de \d+ cuentas? al día/);
    for (const viejo of ["Actualizar hoy", "Lo que el tablero te pide", "Cómo se confirmaron", "Se hace en la Mac de"]) assert.ok(!t.includes(viejo), viejo);
  } finally { h.fin(); }
});

test("«al día» cuenta el ÚLTIMO estado de cada cuenta; los anteriores son historia opcional", () => {
  const base = { hoy: HOY, participantes: [], verificaciones: [], documentos: [], porEntidad: {} };
  const con = (filas) => componerPendientesDatos({ ...base, cobertura: { cuentas: [{ cuenta: "banco-x", filas }] } });
  assert.equal(con([{ periodo: "2026-09", estado: "falta" }, { periodo: "2026-10", estado: "cargado" }]).lista.filter((p) => p.clase === "estado").length, 0);
  const sin = con([{ periodo: "2026-09", estado: "cargado" }, { periodo: "2026-10", estado: "falta" }]).lista.filter((p) => p.clase === "estado");
  assert.deepEqual(sin.map((p) => p.alcance), ["2026-10"]);
});

test("contarPuesta separa lo que se hace de lo que espera papel y no inventa cifras sin lectura", () => {
  assert.deepEqual(contarPuesta({ n: null }), { por_hacer: null, esperan_papel: null });
  const p = componerPendientesDatos({ hoy: HOY, participantes: [], verificaciones: [], documentos: [], porEntidad: {},
    cobertura: { cuentas: [{ cuenta: "banco-x", filas: [{ periodo: "2026-10", estado: "falta" }] }] } });
  const c = contarPuesta(p);
  assert.equal(c.por_hacer + c.esperan_papel, p.n);
  assert.ok(c.por_hacer >= 1);
});

test("la tira de seis meses marca el último como obligatorio y deja en blanco lo que el mapa no conoce", () => {
  const filas = [{ periodo: "2026-08", estado: "cargado" }, { periodo: "2026-09", estado: "en-disco" }, { periodo: "2026-10", estado: "falta" }];
  const t = tiraDeCuenta({ filas }, { meses: 6 });
  assert.deepEqual([t.desde, t.hasta], ["2026-05", "2026-10"]);
  assert.deepEqual(t.meses.map((m) => m.estado), [null, null, null, "cargado", "en-disco", "falta"]);
  assert.deepEqual(t.meses.filter((m) => m.obligatorio).map((m) => m.periodo), ["2026-10"]);
  assert.equal(tiraDeCuenta({ filas: [] }, { meses: 6 }), null);
  assert.throws(() => tiraDeCuenta({ filas }, { meses: 0 }), /meses/);
});

test("agregar un ingreso en la app: se revisa, se guarda con el token por la misma puerta de la terminal y se niega lo vacío", async () => {
  const h = await hogar();
  try {
    const forma = h.pedir("GET", RUTAS.registroIngreso);
    assert.equal(forma.codigo, 200);
    assert.match(forma.cuerpo, /name="etiqueta"/);
    const vacio = h.pedir("POST", RUTAS.registroIngresoSimular, { etiqueta: "Sueldo sint" });
    assert.equal(vacio.codigo, 400);
    assert.match(texto(vacio.cuerpo), /No se guardó/);
    const pedido = { etiqueta: "Sueldo sint", modalidad: "observado", neto: "20000", "periodicidad-pago": "mensual", "dia-pago": "15" };
    const rev = h.pedir("POST", RUTAS.registroIngresoSimular, pedido);
    assert.equal(rev.codigo, 200);
    const token = oculto(rev.cuerpo, "token");
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(h.llamadas.length, 0, "revisar no escribe");
    const caduco = await h.pedir("POST", RUTAS.registroIngresoGuardar, { ...pedido, token: "0".repeat(64) });
    assert.equal(caduco.codigo, 409);
    assert.equal(h.llamadas.length, 0);
    const ok = await h.pedir("POST", RUTAS.registroIngresoGuardar, { ...pedido, token });
    assert.equal(ok.codigo, 200);
    assert.match(texto(ok.cuerpo), /Guardaste el ingreso de Sueldo sint/);
    assert.equal(h.llamadas.length, 1);
    assert.deepEqual(h.llamadas[0].slice(1, 4), ["set-ingreso", "--etiqueta", "Sueldo sint"]);
    h.respuesta.codigo = 1;
    const negado = await h.pedir("POST", RUTAS.registroIngresoGuardar, { ...pedido, token });
    assert.equal(negado.codigo, 400);
    assert.doesNotMatch(texto(negado.cuerpo), /Guardaste el ingreso/);
  } finally { h.fin(); }
});
