import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HERRAMIENTAS } from "./herramientas.mjs";
import { filtrarSalida } from "./compuerta.mjs";
import { scanLine } from "../finance-recognizers.mjs";
import { agruparPorTarea, etapaDePendiente, viaDePendiente } from "../puesta-a-punto.mjs";

const modelo = JSON.parse(readFileSync(fileURLToPath(new URL("../../../tests/fixtures/asesor/modelo-sintetico.json", import.meta.url)), "utf8"));
const categorias = modelo.tax.categorias.map((x) => x.id);
const casos = {
  "proximos-cortes": {},
  "alcanza-este-mes": {},
  "deuda-total": {},
  "gasto-por-categoria": { mes: "2031-03" },
  "por-que-subio-la-deuda": { mes: "2031-03" },
  "cuando-libre-de-deudas": { abonoMensualCentavos: 70000 },
  "escenario-de-recorte": { categoria: "gasto.restaurantes", factor: 0.5 },
  "que-falta-verificar": {},
};

test("toda herramienta atraviesa la misma compuerta", () => {
  for (const [nombre, args] of Object.entries(casos)) {
    const salida = HERRAMIENTAS[nombre](modelo, args);
    const r = filtrarSalida(nombre, salida, { categoriasPermitidas: categorias });
    assert.equal(r.ok, true, `${nombre}: ${JSON.stringify(r)}`);
    assert.deepEqual(JSON.parse(r.texto), salida);
  }
});

test("falla cerrada ante un descriptor bancario sintético", () => {
  const salida = HERRAMIENTAS["deuda-total"](modelo, {});
  salida.descriptor = "MOVIMIENTO SINTETICO DE PRUEBA";
  const r = filtrarSalida("deuda-total", salida, { categoriasPermitidas: categorias });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /clave-no-autorizada|texto-no-autorizado/);
});

test("rechaza una forma de movimiento individual aunque sus valores sean sintéticos", () => {
  const salida = HERRAMIENTAS["deuda-total"](modelo, {});
  salida.movimientos = [{ fecha: "2031-03-03", descripcion: "SINTETICO" }];
  const r = filtrarSalida("deuda-total", salida, { categoriasPermitidas: categorias });
  assert.equal(r.ok, false);
});

test("rechaza texto propio y una fecha exacta; acepta sólo fecha-mes", () => {
  const salida = HERRAMIENTAS["deuda-total"](modelo, {});
  salida.orden[0].deuda = "Alias Sintetico";
  assert.equal(filtrarSalida("deuda-total", salida, { categoriasPermitidas: categorias }).ok, false);
  salida.orden[0].deuda = "tarjeta A";
  salida.mes = "2031-03-03";
  assert.equal(filtrarSalida("deuda-total", salida, { categoriasPermitidas: categorias }).ok, false);
});

test("una categoría no declarada no se vuelve vocabulario por su forma", () => {
  const salida = HERRAMIENTAS["escenario-de-recorte"](modelo, { categoria: "gasto.restaurantes" });
  salida.categoria = "gasto.no-declarado";
  const r = filtrarSalida("escenario-de-recorte", salida, { categoriasPermitidas: categorias });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "texto-no-autorizado");
});

// ── §asesor-A8 (D1): el texto de la entrevista sólo sale como miembro EXACTO del catálogo ──
import { siguientePregunta } from "./herramientas.mjs";
import { CATALOGO_TEXTOS } from "./cuestionario.mjs";

const CLAVE = "f".repeat(64);
const conCatalogo = { categoriasPermitidas: categorias, textosPermitidos: CATALOGO_TEXTOS };
const sobreDeEntrevista = () => {
  const s = siguientePregunta(modelo, { bloque: "verificar" }, { clave: CLAVE });
  assert.ok(s.preguntas.length > 0, "el fixture no deja preguntas: la prueba no mediría nada");
  return s;
};

test("§A8-COMP · siguiente-pregunta sale con el catálogo", () => {
  const r = filtrarSalida("siguiente-pregunta", sobreDeEntrevista(), conCatalogo);
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("§A8-COMP · un texto que no es miembro EXACTO del catálogo se niega (aunque lo contenga)", () => {
  for (const cambio of [(t) => `${t} `, (t) => `${t} alias-sintetico-alpha`, () => "¿Cuánto debés en total?"]) {
    const s = sobreDeEntrevista();
    s.preguntas[0].texto = cambio(s.preguntas[0].texto);
    assert.deepEqual(filtrarSalida("siguiente-pregunta", s, conCatalogo).motivo, "texto-no-autorizado");
  }
  const s = sobreDeEntrevista();
  s.preguntas[0].porque = 12345;
  assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).motivo, "texto-no-autorizado");
});

test("§A8-COMP · un texto del catálogo bajo OTRA clave sigue siendo texto libre", () => {
  const s = sobreDeEntrevista();
  s.preguntas[0].campo = s.preguntas[0].texto;
  assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).motivo, "texto-no-autorizado");
});

test("§A8-COMP · una etiqueta real en lugar del seudónimo se niega", () => {
  const s = sobreDeEntrevista();
  s.preguntas[0].deuda = "alias-sintetico-alpha";
  assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).motivo, "texto-no-autorizado");
});

test("§A8-COMP · huella_identidad sólo admite un HMAC con forma (o null)", () => {
  for (const mala of ["alias-sintetico-alpha", "hmac-sha256:xyz", 42]) {
    const s = sobreDeEntrevista();
    s.preguntas[0].huella_identidad = mala;
    assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).motivo, "huella-invalida");
  }
  const s = sobreDeEntrevista();
  s.preguntas[0].huella_identidad = null;
  assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).ok, true);
});

test("§A8-COMP · una huella válida que el reconocedor de tarjeta confundiría no bloquea la salida", () => {
  // Sin literal: una huella que dispare el reconocedor es PII para el gate de privacidad del repo.
  let huella = "";
  for (let i = 0; !huella; i++) {
    const h = `hmac-sha256:${createHash("sha256").update(`semilla-${i}`).digest("hex")}`;
    if (scanLine(h).includes("card")) huella = h;
  }
  const s = sobreDeEntrevista();
  s.preguntas[0].huella_identidad = huella;
  assert.equal(filtrarSalida("siguiente-pregunta", s, conCatalogo).ok, true);
  s.preguntas[0].huella_identidad = null;
  s.preguntas[0].deuda = huella;
  assert.notEqual(filtrarSalida("siguiente-pregunta", s, conCatalogo).ok, true, "la misma cadena bajo otra clave sigue bloqueada");
});

// ── §documentos-6 (D-H (a), GO del capitán 2026-10-07): el sobre se ENSANCHA con la cobertura de
// seguros —tipo, estado, mes de vencimiento, conteos y seudónimo— y NADA MÁS. La aseguradora y la
// fecha con día no cruzan: el falsador del asesor sabotea la herramienta y esto se pone rojo.
import { queFaltaVerificar } from "./herramientas.mjs";

const ASEGURADORA = "aseguradora-sintetica-zeta";
const conSeguros = () => {
  const m = structuredClone(modelo);
  m.seguros = [
    { etiqueta: "seguro-sintetico-uno", tipo: "gmm", estado: "contratado", aseguradora: ASEGURADORA,
      vigencia_desde: "2030-04-25", vigencia_hasta: "2031-04-25", prima_centavos: 777777, periodicidad_pago: "anual" },
    { etiqueta: "seguro-sintetico-dos", tipo: "auto", estado: "contratado", aseguradora: ASEGURADORA, vigencia_hasta: null },
    { etiqueta: "seguro-sintetico-tres", tipo: "vida", estado: "no-contratado" },
  ];
  m.documentos = [{ id: 1, tipo: "poliza-gmm", sujeto_entidad: "seguro", sujeto_etiqueta: "seguro-sintetico-uno", origen_sha256: "1".repeat(64) }];
  return m;
};
const coberturaDe = (s) => s.salidas.find((x) => x.salida === "seguros:cobertura");

test("§DOC-6 · que-falta-verificar gana seguros:cobertura y atraviesa la compuerta sin aseguradora, día, prima ni etiqueta", () => {
  const s = queFaltaVerificar(conSeguros(), {}, { clave: CLAVE });
  const c = coberturaDe(s);
  assert.deepEqual(c.seguros.map((x) => [x.tipo, x.estado_vigencia, x.vence_mes, x.deuda]), [
    ["gmm", "por-vencer", "2031-04", "seguro 1"], ["auto", "sin-poliza", null, "seguro 2"],
    ["vida", "no-contratado", null, "seguro 3"], ["hogar", "sin-dato", null, null],
  ]);
  assert.deepEqual([c.n_sin_poliza, c.n_sin_leer], [1, 1]);
  const r = filtrarSalida("que-falta-verificar", s, { categoriasPermitidas: categorias });
  assert.equal(r.ok, true, JSON.stringify(r));
  for (const crudo of [ASEGURADORA, "seguro-sintetico", "2031-04-25", "2030-04-25", "777777", "anual"]) {
    assert.equal(r.texto.includes(crudo), false, `se filtró ${crudo}`);
  }
  // sin el insumo, la salida lo dice (null), no inventa un «sin-dato» por tipo
  assert.equal(coberturaDe(queFaltaVerificar(modelo, {}, { clave: CLAVE })).seguros, null);
});

test("§DOC-6 · la aseguradora es CLAVE SENSIBLE, y un vencimiento con día no es FECHA-MES", () => {
  const s = queFaltaVerificar(conSeguros(), {}, { clave: CLAVE });
  coberturaDe(s).seguros[0].aseguradora = "seguro 1";
  assert.equal(filtrarSalida("que-falta-verificar", s, { categoriasPermitidas: categorias }).motivo, "clave-sensible");
  const t = queFaltaVerificar(conSeguros(), {}, { clave: CLAVE });
  coberturaDe(t).seguros[0].vence_mes = "2031-04-25";
  assert.equal(filtrarSalida("que-falta-verificar", t, { categoriasPermitidas: categorias }).motivo, "texto-no-autorizado");
  const u = queFaltaVerificar(conSeguros(), {}, { clave: CLAVE });
  coberturaDe(u).seguros[0].estado_vigencia = "vigente-hasta-el-25";
  assert.equal(filtrarSalida("que-falta-verificar", u, { categoriasPermitidas: categorias }).motivo, "texto-no-autorizado");
});

// ── FC-Entry 116: `tus-tarjetas` widens the envelope by one aggregate and nothing that names a merchant, a note or a file ──
const AHORA = new Date("2031-04-10T12:00:00Z");
const tarjetas = () => HERRAMIENTAS["tus-tarjetas"](modelo, {}, { preparados: [], ahora: AHORA });

test("tus-tarjetas passes the gate with a pseudonym, a full due date and the counts", () => {
  const salida = tarjetas();
  assert.equal(salida.tarjetas.length > 0, true, "the fixture leaves no payment: the test would measure nothing");
  const r = filtrarSalida("tus-tarjetas", salida, { categoriasPermitidas: categorias });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(JSON.parse(r.texto).tarjetas[0], { tipo: "pago", deuda: "tarjeta A", vence: "2031-04-28", dias_a_pago: 18, saldo_centavos: 120000, pago_minimo_centavos: null });
});

test("tus-tarjetas denies every key that would name a merchant, a description, a file or a note, and a real label", () => {
  for (const clave of ["comercio", "descripcion", "archivo", "nota", "descriptor"]) {
    const salida = tarjetas();
    salida.tarjetas[0][clave] = 5; // a number: only the key can make the gate refuse it
    assert.equal(filtrarSalida("tus-tarjetas", salida, { categoriasPermitidas: categorias }).ok, false, clave);
  }
  const real = tarjetas();
  real.tarjetas[0].deuda = "alias-sintetico-alpha";
  assert.equal(filtrarSalida("tus-tarjetas", real, { categoriasPermitidas: categorias }).ok, false);
  const dia = tarjetas();
  dia.tarjetas[0].vence = "2031-04-28T10:00:00";
  assert.equal(filtrarSalida("tus-tarjetas", dia, { categoriasPermitidas: categorias }).ok, false);
});

// ── FC-Entry 117: the statement cards of «Tus tarjetas» cross as three counts beside their coverage; no account, month or file ──
// The tasks are shaped as `leerTareasDePuesta` gives them: the composer's pendientes with their way and stage, grouped by task.
const pendienteDeEstado = (entidad, etiqueta, motivo, alcance) => {
  const p = { clase: "estado", causa: "estado-no-utilizable", objeto: { entidad, etiqueta }, alcance, motivo, clave: `p-${entidad}-${etiqueta}-${alcance}` };
  return { ...p, entidad, etiqueta, etapa: etapaDePendiente(p), ...viaDePendiente(p) };
};
const TAREAS_DE_ESTADOS = agruparPorTarea([
  // The card's two missing months: March waits, February is a free moment.
  pendienteDeEstado("tarjeta", "alias-sintetico-alpha", "falta-descargar", "2031-03"),
  pendienteDeEstado("tarjeta", "alias-sintetico-alpha", "falta-descargar", "2031-02"),
  // An account with no statement yet: one card that asks for its first one.
  pendienteDeEstado("cuenta", "cuenta-sintetica-gamma", "nunca-documentada", "historia"),
  // A statement on disk not loaded yet, and a loan's first document: the other ways.
  pendienteDeEstado("tarjeta", "tarjeta-sintetica-delta", "por-incorporar", "2031-03"),
  pendienteDeEstado("prestamo", "alias-sintetico-beta", "nunca-documentada", "historia"),
]);
const conEstados = (estados) => HERRAMIENTAS["tus-tarjetas"](modelo, {}, { preparados: [], ahora: AHORA, estados });

test("tus-tarjetas counts the statement cards by lane, as «Tus tarjetas» draws them, beside the coverage of the same reading", () => {
  const salida = conEstados({ tareas: TAREAS_DE_ESTADOS, cobertura: { nivel: "parcial", exigibles: 6, cargados: 4 } });
  const r = filtrarSalida("tus-tarjetas", salida, { categoriasPermitidas: categorias });
  assert.equal(r.ok, true, JSON.stringify(r));
  const sobre = JSON.parse(r.texto);
  assert.deepEqual([sobre.n_estados_faltantes, sobre.n_estados_atrasados, sobre.n_estados_por_incorporar], [2, 1, 2]);
  assert.deepEqual(sobre.cobertura, { nivel: "parcial", exigibles: 6, cargados: 4 });
  for (const crudo of ["alias-sintetico-alpha", "cuenta-sintetica-gamma", "tarjeta-sintetica-delta", "alias-sintetico-beta", "2031-03", "2031-02", "historia"]) {
    assert.equal(r.texto.includes(crudo), false, crudo);
  }
});

test("without the statements reading, or with a coverage the judge could not read, every statement count is null and the coverage ciego", () => {
  const ciego = { nivel: "ciego", exigibles: null, cargados: null };
  for (const estados of [null, { tareas: TAREAS_DE_ESTADOS, cobertura: ciego }, { tareas: null, cobertura: { nivel: "parcial", exigibles: 6, cargados: 4 } }]) {
    const sobre = conEstados(estados);
    assert.deepEqual([sobre.n_estados_faltantes, sobre.n_estados_atrasados, sobre.n_estados_por_incorporar, sobre.cobertura], [null, null, null, ciego], JSON.stringify(estados));
  }
});

test("preparar-acto's envelope carries the act, the draft id and the validation, and no figure the person dictated", () => {
  const salida = { herramienta: "preparar-acto", nivel: "C", acto: "pago-hecho", preparado: "q-2031-04-10-0001", validacion: "ok", errores: [], aplica_con: "tarjeta-preparo-tu-cfo" };
  assert.equal(filtrarSalida("preparar-acto", salida, { categoriasPermitidas: categorias }).ok, true);
  for (const dictado of [{ linea: "250 tacos" }, { fecha: "2031-04-09" }, { etiqueta: "alias-sintetico-alpha" }]) {
    assert.equal(filtrarSalida("preparar-acto", { ...salida, ...dictado }, { categoriasPermitidas: categorias }).ok, false, Object.keys(dictado)[0]);
  }
  assert.equal(filtrarSalida("preparar-acto", { ...salida, preparado: "q-1" }, { categoriasPermitidas: categorias }).ok, false);
  assert.equal(filtrarSalida("preparar-acto", { ...salida, acto: "pagar" }, { categoriasPermitidas: categorias }).ok, false);
});
