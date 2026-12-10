// Las PROPUESTAS de la entrevista (`SPEC-finanzas§asesor-A8.5`, PR 2), en puro: juzgar un lote con
// los validadores de cada puerta, redactar sin cifras, negar con nombre, caducar, suprimir y armar
// la invocación de la puerta de siempre. Todo sobre el fixture SINTÉTICO del asesor.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  APLICA_CON, CADUCA_DIAS_PROPUESTA, ERRORES_DE_PROPUESTA, GLOSA_DE_PROPUESTA, POR_STDIN, RE_PROPUESTA,
  conEstado, conteosDePropuestas, esCampoDeDinero, estadoEfectivo, huellaDePropuesta, instanciasSuprimidas,
  invocacionDePuerta, lineasDePropuesta, propuestaIntacta, sellarPropuesta, validarPropuesta,
} from "./propuestas.mjs";
import { proponerCambio, propuestasPendientes, siguientePregunta } from "./herramientas.mjs";
import { huellaDeIdentidad } from "./huella-identidad.mjs";
import { filtrarSalida } from "./compuerta.mjs";
import { CATALOGO_TEXTOS, CUESTIONARIO, LA_SUBO, NO_TENEMOS } from "./cuestionario.mjs";
import { fuentesDeCampo } from "../plan-verificacion.mjs";
import { estadoDeEntidad, indexar } from "../verificacion.mjs";

const FIXTURE = JSON.parse(readFileSync(fileURLToPath(new URL("../../../tests/fixtures/asesor/modelo-sintetico.json", import.meta.url)), "utf8"));
const CLAVE = "c".repeat(64);
const CRUDOS = ["alias-sintetico-alpha", "alias-sintetico-beta", "alias-sintetico-gamma"];
const AHORA = new Date("2031-04-10T12:00:00Z");
const EN = "2031-04-10T06:00:00-06:00";

function modelo(cambios = {}) {
  const m = structuredClone(FIXTURE);
  m.hoy = "2031-04-10";
  m.prestamos = [
    { etiqueta: "alias-sintetico-beta", monto_centavos: null, plazo: null, tasa: null, prioritaria: 1 },
    { etiqueta: "alias-sintetico-gamma", monto_centavos: 50000, plazo: "6", tasa: "12", prioritaria: 1 },
  ];
  m.tarjetas[0].limite_centavos = 0;
  m.verificaciones = m.verificaciones.filter((v) => !(v.entidad === "tarjeta" && v.campo === "limite") && v.entidad !== "prestamo");
  m.declaraciones = { nivel_de_ajuste: null, pct_mixto_necesario: null, pct_sincat_necesario: null };
  m.perfil = null;
  m.metas = [];
  m.retiradas = [];
  return Object.assign(m, cambios);
}

/** Corre la herramienta como el transmisor: con la secuencia y el arreglo de borradores. */
function proponer(respuestas, { m = modelo(), propuestas = [] } = {}) {
  const borradores = [];
  let n = 0;
  const salida = proponerCambio(m, { respuestas }, {
    clave: CLAVE, ahora: AHORA, creado_en: EN, hoy: "2031-04-10", propuestas, borradores,
    nuevoId: () => `p-2031-04-10-${String(++n).padStart(4, "0")}`,
  });
  return { salida, borradores };
}

const huella = (e, et) => huellaDeIdentidad(e, et, CLAVE);
const H_BETA = huella("prestamo", "alias-sintetico-beta");
const H_ALPHA = huella("tarjeta", "alias-sintetico-alpha");

test("§PROP-1 · una respuesta de DECISIÓN se vuelve una propuesta sellada, con la etiqueta REAL sólo adentro", () => {
  const { salida, borradores } = proponer([{ pregunta_id: "prestamo-plazo", huella_identidad: H_BETA, deuda: "préstamo 1", respuesta: 14 }]);
  assert.deepEqual(salida.propuestas, [{ propuesta: "p-2031-04-10-0001", pregunta_id: "prestamo-plazo", deuda: "préstamo 1", validacion: "ok", errores: [] }]);
  assert.equal(salida.aplica_con, APLICA_CON);
  assert.equal(borradores.length, 1);
  const p = borradores[0];
  assert.equal(validarPropuesta(p), null);
  assert.equal(p.etiqueta, "alias-sintetico-beta", "la propuesta guarda la etiqueta real (on-device)");
  assert.deepEqual([p.accion, p.campos, p.cifras, p.fuente, p.estado], [{ tipo: "mantenimiento", sub: "set-prestamo" }, { plazo: 14 }, {}, "declarado", "pendiente"]);
  assert.equal(propuestaIntacta(p, CLAVE), true);
  // El SOBRE: ni la etiqueta, ni la respuesta, y pasa la compuerta.
  const texto = JSON.stringify(salida);
  for (const c of CRUDOS) assert.equal(texto.includes(c), false);
  assert.equal(texto.includes("14"), false, "la respuesta NO se echa de vuelta");
  assert.equal(filtrarSalida("proponer-cambio", salida, { textosPermitidos: CATALOGO_TEXTOS }).ok, true);
});

test("§PROP-2 · D2: un número a una pregunta de CIFRA se rechaza `cifra-por-stdin` y no se guarda; «la-tengo» guarda `por-stdin`", () => {
  const malo = proponer([{ pregunta_id: "prestamo-monto", huella_identidad: H_BETA, respuesta: 123456 }]);
  assert.deepEqual(malo.salida.propuestas[0].errores, ["cifra-por-stdin"]);
  assert.equal(malo.borradores.length, 0, "la cifra del chat no llegó a ningún borrador");
  assert.equal(JSON.stringify(malo.salida).includes("123456"), false);
  for (const r of ["7,777.00", "$777"]) assert.deepEqual(proponer([{ pregunta_id: "prestamo-monto", huella_identidad: H_BETA, respuesta: r }]).salida.propuestas[0].errores, ["cifra-por-stdin"]);
  const bueno = proponer([{ pregunta_id: "tarjeta-limite", huella_identidad: H_ALPHA, respuesta: "la-tengo" }]);
  assert.deepEqual(bueno.borradores[0].cifras, { limite: POR_STDIN });
  assert.deepEqual(bueno.borradores[0].campos, {});
});

test("§PROP-3 · el archivo con una cifra bajo un campo de dinero es INVÁLIDO (`cifra-en-el-archivo`)", () => {
  const { borradores } = proponer([{ pregunta_id: "tarjeta-limite", huella_identidad: H_ALPHA, respuesta: "la-busco" }]);
  const p = borradores[0];
  assert.equal(validarPropuesta({ ...p, cifras: { limite: 500000 } }), "cifra-en-el-archivo");
  assert.equal(validarPropuesta({ ...p, cifras: {}, campos: { limite: 500000 } }), "cifra-en-el-archivo");
  assert.equal(validarPropuesta({ ...p, campos: { limite_centavos: 1 } }), "cifra-en-el-archivo");
  for (const [a, e, c] of [[{ tipo: "mantenimiento", sub: "set-gasto-fijo" }, "gasto_fijo", "monto"], [{ tipo: "slot", slot: "caja_chica.monto" }, null, "valor"], [{ tipo: "declaracion", clase: "disponible-mes" }, null, "valor"]]) {
    assert.equal(esCampoDeDinero(a, e, c), true, `${a.tipo}.${c}`);
  }
  assert.equal(esCampoDeDinero({ tipo: "mantenimiento", sub: "set-prestamo" }, "prestamo", "plazo"), false, "control: un plazo no es dinero");
});

test("§PROP-4 · el sujeto: huella desconocida, seudónimo corrido, etiqueta real como sujeto — cada una con su nombre", () => {
  const r = (x) => proponer([{ pregunta_id: "prestamo-plazo", respuesta: 10, ...x }]).salida.propuestas[0];
  assert.deepEqual(r({ huella_identidad: huella("prestamo", "otra-cosa") }).errores, ["identidad-desconocida"]);
  assert.deepEqual(r({ huella_identidad: H_BETA, deuda: "préstamo 2" }).errores, ["seudonimo-cambio"]);
  const real = r({ huella_identidad: H_BETA, deuda: "alias-sintetico-beta" });
  assert.deepEqual([real.errores, real.deuda], [["sujeto-no-generico"], null], "una etiqueta real no se echa de vuelta");
  assert.deepEqual(r({}).errores, ["huella-requerida"]);
  // y el sujeto de una pregunta sin sujeto se niega
  assert.deepEqual(proponer([{ pregunta_id: "nivel-de-ajuste", huella_identidad: H_BETA, respuesta: "moderado" }]).salida.propuestas[0].errores, ["huella-no-aplica"]);
});

test("§PROP-5 · el seudónimo NO se puede correr: una tarjeta nueva antes de la deuda cambia las letras y la respuesta vieja se niega", () => {
  const m = modelo();
  const antes = siguientePregunta(m, { bloque: "deuda" }, { clave: CLAVE }).preguntas.find((x) => x.pregunta_id === "tarjeta-limite");
  assert.equal(antes.deuda, "tarjeta A");
  const m2 = modelo({ tarjetas: [{ ...m.tarjetas[0], etiqueta: "alias-sintetico-nueva", limite_centavos: 100 }, ...m.tarjetas] });
  const r = proponer([{ pregunta_id: "tarjeta-limite", huella_identidad: antes.huella_identidad, deuda: antes.deuda, respuesta: "la-tengo" }], { m: m2 }).salida.propuestas[0];
  assert.deepEqual(r.errores, ["seudonimo-cambio"]);
  // con el seudónimo nuevo, la MISMA huella apunta a la misma deuda y la propuesta nace
  const ok = proponer([{ pregunta_id: "tarjeta-limite", huella_identidad: antes.huella_identidad, deuda: "tarjeta B", respuesta: "la-tengo" }], { m: m2 });
  assert.equal(ok.borradores[0].etiqueta, "alias-sintetico-alpha");
});

test("§PROP-6 · el validador de la PUERTA juzga: un plazo cero lo rechaza `set-prestamo`, y acá también", () => {
  const r = proponer([{ pregunta_id: "prestamo-plazo", huella_identidad: H_BETA, respuesta: 0 }]);
  assert.deepEqual(r.salida.propuestas[0].errores, ["valor-invalido-para-plazo"]);
  assert.equal(r.borradores.length, 0);
  // decisión del capitán 2026-10-08: un préstamo SIN INTERESES entra por `set-prestamo --tasa 0`,
  // así que la puerta —y por eso la propuesta— lo acepta.
  const cero = proponer([{ pregunta_id: "prestamo-tasa", huella_identidad: H_BETA, respuesta: 0 }]);
  assert.deepEqual(cero.salida.propuestas[0].errores, []);
  assert.equal(cero.borradores.length, 1);
  const forma = (pregunta_id, respuesta, extra = {}) => proponer([{ pregunta_id, respuesta, ...extra }]).salida.propuestas[0].errores;
  assert.deepEqual(forma("prestamo-plazo", "catorce", { huella_identidad: H_BETA }), ["entero-invalido"]);
  assert.deepEqual(forma("prestamo-tasa", 150, { huella_identidad: H_BETA }), ["porcentaje-invalido"]);
  assert.deepEqual(forma("nivel-de-ajuste", "extremo"), ["fuera-de-opciones"]);
  assert.deepEqual(forma("pct-mixto-necesario", 55.5), ["pct-invalido"], "la declaración exige un entero (erroresDeDeclaracion)");
  assert.deepEqual(forma("confirmar-en-terminal", "si"), ["pregunta-de-accion"], "una acción no se contesta hablando");
  assert.deepEqual(forma("no-existe", 1), ["pregunta-desconocida"]);
  for (const e of Object.keys(GLOSA_DE_PROPUESTA)) assert.ok(ERRORES_DE_PROPUESTA.has(e));
});

test("§PROP-7 · repetida en el lote, ya pendiente, o un hueco que ya no está abierto: negativas nombradas", () => {
  const dos = proponer([
    { pregunta_id: "nivel-de-ajuste", respuesta: "moderado" },
    { pregunta_id: "nivel-de-ajuste", respuesta: "agresivo" },
  ]);
  assert.deepEqual(dos.salida.propuestas.map((x) => x.errores), [[], ["respuesta-repetida"]]);
  const otra = proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: "agresivo" }], { propuestas: dos.borradores });
  assert.deepEqual(otra.salida.propuestas[0].errores, ["propuesta-ya-pendiente"]);
  const cerrado = proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: "agresivo" }], { m: modelo({ declaraciones: { nivel_de_ajuste: { pct: 60 }, pct_mixto_necesario: null, pct_sincat_necesario: null } }) });
  assert.deepEqual(cerrado.salida.propuestas[0].errores, ["hueco-no-esta-abierto"]);
});

test("§PROP-8 · la DECLARACIÓN guarda el porcentaje del nivel y se aplica por STDIN; el slot y el gasto fijo, por su puerta", () => {
  const { borradores } = proponer([
    { pregunta_id: "nivel-de-ajuste", respuesta: "moderado" },
    { pregunta_id: "dependientes", respuesta: 2 },
    { pregunta_id: "caja-chica", respuesta: "la-tengo" },
  ]);
  const [nivel, dep, caja] = borradores;
  assert.deepEqual(nivel.campos, { pct: 60 });
  const inv = invocacionDePuerta(nivel, { hoy: "2031-04-10", db: "x.sqlite", store: "s.jsonl" });
  assert.deepEqual(inv, { tipo: "puerta", argv: ["set-declaracion", "--clase", "nivel-de-ajuste", "--mes", "2031-04", "--fecha", "2031-04-10", "--db", "x.sqlite"], stdin: "60\n" });
  assert.deepEqual(invocacionDePuerta(dep, { hoy: "2031-04-10", db: "x", store: "s" }).argv, ["slot-set", "--slot", "perfil.dependientes", "--valor", "2", "--db", "x", "--store", "s"]);
  assert.deepEqual(invocacionDePuerta(caja, { cifras: { valor: "1500" }, hoy: "2031-04-10", db: "x", store: "s" }).argv, ["slot-set", "--slot", "caja_chica.monto", "--valor", "1500", "--db", "x", "--store", "s"]);
  for (const p of borradores) assert.equal(validarPropuesta(p), null, p.pregunta_id);
});

test("§PROP-9 · `prioritaria` no es campo verificable: la puerta corre SIN `--fuente`; el plazo, con `--fuente declarado`", () => {
  const { borradores } = proponer([
    { pregunta_id: "prestamo-plazo", huella_identidad: H_BETA, respuesta: 14 },
    { pregunta_id: "prestamo-prioritaria", huella_identidad: H_BETA, respuesta: "no" },
  ]);
  const argv = borradores.map((p) => invocacionDePuerta(p, { hoy: "2031-04-10", db: "x", store: "s" }).argv);
  assert.deepEqual(argv[0], ["set-prestamo", "--etiqueta", "alias-sintetico-beta", "--plazo", "14", "--fuente", "declarado", "--db", "x", "--store", "s"]);
  assert.deepEqual(argv[1], ["set-prestamo", "--etiqueta", "alias-sintetico-beta", "--prioritaria", "no", "--db", "x", "--store", "s"]);
});

test("§PROP-10 · E9 queda PENDIENTE con `espera`, NO caduca y su invocación es `sin-puerta`; E6 ya tiene puerta", () => {
  const m = modelo({ retiradas: [{ entidad: "tarjeta", etiqueta: "alias-sintetico-vieja", motivo: null }] });
  const { borradores: [dia] } = proponer([{ pregunta_id: "prestamo-dia-pago", huella_identidad: H_BETA, respuesta: 15 }], { m });
  assert.equal(dia.espera, null);
  assert.deepEqual(invocacionDePuerta(dia, { hoy: "x", db: "x", store: "s" }).argv,
    ["set-prestamo", "--etiqueta", "alias-sintetico-beta", "--dia-pago", "15", "--db", "x", "--store", "s"]);
  const { borradores } = proponer([
    { pregunta_id: "retiro-motivo", huella_identidad: huella("tarjeta", "alias-sintetico-vieja"), respuesta: "prueba" },
  ], { m });
  assert.deepEqual(borradores.map((p) => [p.espera, p.campos]), [["E9", { motivo: "prueba" }]]);
  const viejo = new Date(AHORA.getTime() + 400 * 86_400_000);
  for (const p of borradores) {
    assert.equal(estadoEfectivo(p, viejo), "pendiente", "una respuesta que espera su extensión no caduca");
    assert.deepEqual(invocacionDePuerta(p, { hoy: "x", db: "x", store: "s" }), { tipo: "sin-puerta", espera: p.espera });
  }
});

test("§PROP-11 · caducidad a los 7 días, y una pendiente NO caduca antes", () => {
  const { borradores: [p] } = proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: "moderado" }]);
  const dias = (n) => new Date(Date.parse(p.creado_en) + n * 86_400_000);
  assert.equal(CADUCA_DIAS_PROPUESTA, 7);
  assert.equal(estadoEfectivo(p, dias(6.9)), "pendiente");
  assert.equal(estadoEfectivo(p, dias(7.1)), "caducada");
  const aplicada = conEstado(p, "aplicada", { en: EN, clave: CLAVE });
  assert.equal(estadoEfectivo(aplicada, dias(400)), "aplicada", "una aplicada no caduca");
  assert.deepEqual(conteosDePropuestas([p, aplicada], dias(1)), { por_estado: { pendiente: 1, aplicada: 1, descartada: 0, caducada: 0 }, n_caducan_en_7_dias: 1 });
  assert.deepEqual(conteosDePropuestas([p], dias(8)).por_estado.caducada, 1);
});

test("§PROP-12 · «no-tenemos» SÓLO en seguros, y ESCRIBE la ausencia: `set-seguro --estado no-contratado`, declarado (D-E (a))", () => {
  assert.deepEqual(proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: NO_TENEMOS }]).salida.propuestas[0].errores, ["fuera-de-opciones"]);
  assert.deepEqual(proponer([{ pregunta_id: "prestamo-monto", huella_identidad: H_BETA, respuesta: NO_TENEMOS }]).salida.propuestas[0].errores, ["fuera-de-opciones"]);
  const m = modelo({ seguros: [], documentos: [] });
  const { salida, borradores: [p] } = proponer([{ pregunta_id: "seguro-hogar-sin-dato", respuesta: NO_TENEMOS }], { m });
  assert.deepEqual(salida.propuestas, [{ propuesta: "p-2031-04-10-0001", pregunta_id: "seguro-hogar-sin-dato", deuda: null, validacion: "ok", errores: [] }]);
  assert.deepEqual([p.accion, p.entidad, p.etiqueta, p.campos, p.cifras, p.respuesta],
    [{ tipo: "mantenimiento", sub: "set-seguro" }, "seguro", "seguro-hogar", { estado: "no-contratado", tipo: "hogar" }, {}, NO_TENEMOS]);
  assert.equal(validarPropuesta(p), null);
  // `estado` no es campo verificable, pero la puerta corre CON `--fuente`: el no-contratado caduca al año.
  assert.deepEqual(invocacionDePuerta(p, { hoy: "x", db: "x", store: "s" }).argv,
    ["set-seguro", "--etiqueta", "seguro-hogar", "--estado", "no-contratado", "--tipo", "hogar", "--fuente", "declarado", "--db", "x", "--store", "s"]);
  // pendiente: calla esa pregunta y nada más; ya en el ledger, la calla la fila.
  const ids = (mm, props) => siguientePregunta(mm, { bloque: "seguros" }, { clave: CLAVE, propuestas: props, ahora: AHORA }).preguntas.map((x) => x.pregunta_id);
  assert.ok(ids(m, []).includes("seguro-hogar-sin-dato"));
  assert.equal(ids(m, [p]).includes("seguro-hogar-sin-dato"), false);
  assert.equal(ids(m, [p]).includes("seguro-vida-sin-dato"), true, "control: los demás tipos se siguen preguntando");
  const conFila = modelo({ seguros: [{ etiqueta: "seguro-hogar", tipo: "hogar", estado: "no-contratado" }], documentos: [] });
  assert.equal(ids(conFila, []).includes("seguro-hogar-sin-dato"), false);
});

test("§PROP-12b · «la-subo» vale SIN propuesta (la póliza se sube en la terminal) y la pregunta sigue abierta", () => {
  const m = modelo({ seguros: [], documentos: [] });
  const { salida, borradores } = proponer([{ pregunta_id: "seguro-vida-sin-dato", respuesta: LA_SUBO }], { m });
  assert.deepEqual(salida.propuestas, [{ propuesta: null, pregunta_id: "seguro-vida-sin-dato", deuda: null, validacion: "ok", errores: [] }]);
  assert.deepEqual([salida.n_propuestas, salida.n_rechazadas, borradores.length], [0, 0, 0]);
  assert.equal(filtrarSalida("proponer-cambio", salida).ok, true);
  // «la-subo» no es respuesta de ninguna otra pregunta
  assert.deepEqual(proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: LA_SUBO }]).salida.propuestas[0].errores, ["fuera-de-opciones"]);
});

test("§PROP-12c · «no-tenemos» no pisa un seguro que ya usa la etiqueta sugerida", () => {
  // una fila «seguro-vida» de OTRO tipo deja abierto el tipo vida; escribirla la pisaría.
  const m = modelo({ seguros: [{ etiqueta: "Seguro-Vida", tipo: "gmm", estado: "contratado" }], documentos: [] });
  const { salida, borradores } = proponer([{ pregunta_id: "seguro-vida-sin-dato", respuesta: NO_TENEMOS }], { m });
  assert.deepEqual([salida.propuestas[0].errores, borradores.length], [["etiqueta-sugerida-ocupada"], 0]);
});

test("§PROP-13 · una aplicada que SÍ corrió su puerta no suprime: si el hueco reaparece, se vuelve a preguntar", () => {
  const { borradores: [p] } = proponer([{ pregunta_id: "prestamo-plazo", huella_identidad: H_BETA, respuesta: 14 }]);
  const pendiente = instanciasSuprimidas([p], AHORA);
  assert.equal(pendiente.claves.size, 1);
  assert.equal(instanciasSuprimidas([conEstado(p, "aplicada", { en: EN, clave: CLAVE })], AHORA).claves.size, 0);
  assert.equal(instanciasSuprimidas([conEstado(p, "descartada", { en: EN, clave: CLAVE })], AHORA).claves.size, 0);
});

test("§PROP-14 · la huella: un archivo editado a mano deja de estar intacto; un cambio de estado la recalcula", () => {
  const { borradores: [p] } = proponer([{ pregunta_id: "prestamo-plazo", huella_identidad: H_BETA, respuesta: 14 }]);
  assert.equal(propuestaIntacta({ ...p, campos: { plazo: 41 } }, CLAVE), false);
  assert.equal(propuestaIntacta({ ...p, etiqueta: "alias-sintetico-gamma" }, CLAVE), false);
  assert.equal(propuestaIntacta(p, "d".repeat(64)), false, "con otra clave no coteja");
  const d = conEstado(p, "descartada", { en: EN, clave: CLAVE });
  assert.equal(propuestaIntacta(d, CLAVE), true);
  assert.equal(d.huella === huellaDePropuesta(d, CLAVE), true);
  assert.match(p.id, RE_PROPUESTA);
  assert.throws(() => sellarPropuesta(p, { id: p.id, creado_en: EN, clave: "corta" }));
});

test("§PROP-15 · la pantalla de aplicar muestra la propuesta ENTERA (pregunta, respuesta, sujeto real, comando, fuente)", () => {
  const { borradores: [p] } = proponer([{ pregunta_id: "prestamo-monto", huella_identidad: H_BETA, respuesta: "la-tengo" }]);
  const t = lineasDePropuesta(p, { hoy: "2031-04-10", db: "x.sqlite", store: "s.jsonl" }).join("\n");
  const pregunta = CUESTIONARIO.find((q) => q.id === "prestamo-monto");
  assert.ok(t.includes(pregunta.texto));
  assert.match(t, /nacida en el chat del CFO \(Claude Desktop o «Tu semana»\) el 2031-04-10: si no lo dijiste, descarta/);
  assert.match(t, /alias-sintetico-beta/);
  assert.match(t, /set-prestamo --etiqueta alias-sintetico-beta --monto "<la tecleas ahora>" --fuente declarado/);
  assert.match(t, /fuente: declarado \(registra, no verifica\)/);
  assert.match(t, /cifras que vas a teclear ahora: monto/);
});

test("§PROP-16 · `propuestas-pendientes` es nivel C: sólo conteos, y pasa la compuerta", () => {
  const { borradores } = proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: "moderado" }]);
  const s = propuestasPendientes(modelo(), {}, { propuestas: borradores, ahora: AHORA });
  assert.deepEqual(s, { herramienta: "propuestas-pendientes", nivel: "C", por_estado: { pendiente: 1, aplicada: 0, descartada: 0, caducada: 0 }, n_caducan_en_7_dias: 1 });
  assert.equal(filtrarSalida("propuestas-pendientes", s).ok, true);
});

test("§PROP-17 · la compuerta niega un error fuera del vocabulario y un id de propuesta sin forma", () => {
  const { salida } = proponer([{ pregunta_id: "nivel-de-ajuste", respuesta: "moderado" }]);
  const conError = structuredClone(salida);
  conError.propuestas[0].errores = ["la tarjeta alias-sintetico-alpha"];
  assert.equal(filtrarSalida("proponer-cambio", conError).ok, false);
  const conId = structuredClone(salida);
  conId.propuestas[0].propuesta = "alias-sintetico-alpha";
  assert.equal(filtrarSalida("proponer-cambio", conId).ok, false);
  assert.equal(filtrarSalida("proponer-cambio", salida).ok, true, "control: el sobre bueno pasa");
});

test("§PROP-18 · `declarado` es fuente ADMITIDA y AL FINAL en los campos que la entrevista escribe, y NO verifica", () => {
  for (const [e, c] of [["prestamo", "monto"], ["prestamo", "tasa"], ["prestamo", "plazo"], ["tarjeta", "limite"], ["gasto_fijo", "monto"], ["evento", "deadline"]]) {
    assert.equal(fuentesDeCampo(e, c).at(-1), "declarado", `${e}.${c}`);
  }
  // una marca declarada sale `solo-declarado`, NO verificada (el juez de siempre)
  const idx = indexar([{ entidad: "prestamo", etiqueta: "p", campo: "plazo", fuente: "declarado", verificado_en: "2031-04-10" }]);
  const [fila] = estadoDeEntidad("prestamo", [{ etiqueta: "p", plazo: "14", monto_centavos: 1, tasa: "10" }], idx, "2031-04-10");
  const plazo = fila.campos.find((x) => x.campo === "plazo");
  assert.deepEqual([plazo.verificado, plazo.solo_declarado], [false, true]);
});
