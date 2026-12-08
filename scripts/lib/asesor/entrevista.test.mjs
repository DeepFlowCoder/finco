// La entrevista (`SPEC-finanzas§asesor-A8`): de los estados que el repo ya calcula a preguntas del
// catálogo, por impacto y por bloques de a lo más 12. Todo sobre fixtures SINTÉTICAS.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bloqueDePreguntas, bloquesPendientes, coberturaDeSeguros, conteosDeLaEntrevista, huecosDeLaEntrevista } from "./entrevista.mjs";
import { siguientePregunta } from "./herramientas.mjs";
import { huellaDeIdentidad, RE_HUELLA_IDENTIDAD } from "./huella-identidad.mjs";
import { CATALOGO_TEXTOS, MAX_POR_BLOQUE } from "./cuestionario.mjs";
import { filtrarSalida } from "./compuerta.mjs";

const FIXTURE = JSON.parse(readFileSync(fileURLToPath(new URL("../../../tests/fixtures/asesor/modelo-sintetico.json", import.meta.url)), "utf8"));
const CLAVE = "a".repeat(64);
const CRUDOS = ["alias-sintetico-alpha", "alias-sintetico-beta", "alias-sintetico-gamma", "fijo-sintetico-delta",
  "seguro-sintetico-uno", "seguro-sintetico-dos", "aseguradora-sintetica", "2031-04-25"];

/** Un seguro contratado de cada cara, y el registro de sus pólizas (sintético). */
const SHA_UNO = "1".repeat(64);
const SEGUROS = [
  // contratado CON póliza registrada y vence en 15 días ⇒ por-vencer, con su mes
  { etiqueta: "seguro-sintetico-uno", tipo: "gmm", estado: "contratado", aseguradora: "aseguradora-sintetica", vigencia_hasta: "2031-04-25" },
  // contratado SIN póliza ⇒ sin-poliza
  { etiqueta: "seguro-sintetico-dos", tipo: "auto", estado: "contratado", aseguradora: "aseguradora-sintetica", vigencia_hasta: null },
];
const DOCUMENTOS = [{ id: 1, tipo: "poliza-gmm", sujeto_entidad: "seguro", sujeto_etiqueta: "Seguro-Sintetico-Uno", origen_sha256: SHA_UNO }];

/** Un modelo sintético con un hueco de cada clase que la entrevista sabe preguntar. */
function modeloCompleto(cambios = {}) {
  const m = structuredClone(FIXTURE);
  m.presupuesto.ingreso.completo = false;
  // préstamo con plazo vacío (teclear) y otro marcado: dos marcadas ⇒ excepción ambigua.
  m.prestamos = [
    { etiqueta: "alias-sintetico-beta", monto_centavos: 80000, plazo: null, tasa: "0", prioritaria: 1 },
    { etiqueta: "alias-sintetico-gamma", monto_centavos: 50000, plazo: "6", tasa: "12", prioritaria: 1 },
  ];
  m.tarjetas[0].limite_centavos = 0; // limite-en-cero ⇒ teclear (y sin su marca vieja)
  m.verificaciones = m.verificaciones.filter((v) => !(v.entidad === "tarjeta" && v.campo === "limite"));
  m.gastosFijos = [{ etiqueta: "fijo-sintetico-delta", monto_centavos: 30000, clase_flujo: null, cuenta_destino: null }];
  m.declaraciones = { nivel_de_ajuste: null, pct_mixto_necesario: null, pct_sincat_necesario: null };
  m.perfil = null;
  m.metas = [];
  m.retiradas = [{ entidad: "tarjeta", etiqueta: "alias-sintetico-alpha-vieja", motivo: null }];
  m.filas.push({ fecha: "2031-03-09", monto_centavos: -4000, categoria: "sin-categoria" });
  m.seguros = structuredClone(SEGUROS);
  m.documentos = structuredClone(DOCUMENTOS);
  return Object.assign(m, cambios);
}

const con = (modelo) => huecosDeLaEntrevista(modelo, {
  seudonimo: (e, et) => ({
    "tarjeta\0alias-sintetico-alpha": "tarjeta A", "prestamo\0alias-sintetico-beta": "préstamo 1", "prestamo\0alias-sintetico-gamma": "préstamo 2",
    "seguro\0seguro-sintetico-uno": "seguro 1", "seguro\0seguro-sintetico-dos": "seguro 2",
  })[`${e}\0${et}`] ?? null,
  huella: (e, et) => huellaDeIdentidad(e, et, CLAVE),
});
const ids = (xs) => xs.map((x) => x.pregunta.id);

test("§A8-ENT · el ingreso incompleto abre la entrevista: es lo que más compuertas destraba", () => {
  const xs = con(modeloCompleto());
  assert.equal(xs[0].pregunta.id, "ingreso-por-registrar");
  assert.equal(bloquesPendientes(xs)[0], "ingreso");
  const sin = con(modeloCompleto({ presupuesto: { ...FIXTURE.presupuesto, ingreso: { ...FIXTURE.presupuesto.ingreso, completo: true } } }));
  assert.equal(ids(sin).includes("ingreso-por-registrar"), false);
  // Sin el insumo no se afirma que falta.
  assert.equal(ids(con(modeloCompleto({ presupuesto: undefined }))).includes("ingreso-por-registrar"), false);
});

test("§A8-ENT · un hueco que se TECLEA en una deuda se pregunta; lo que se señala o atestigua va a la terminal", () => {
  const xs = con(modeloCompleto());
  const plazo = xs.find((x) => x.pregunta.id === "prestamo-plazo");
  assert.deepEqual([plazo.deuda, plazo.campo, plazo.entidad], ["préstamo 1", "plazo", "prestamo"]);
  const limite = xs.find((x) => x.pregunta.id === "tarjeta-limite");
  assert.deepEqual([limite.deuda, limite.pregunta.cifra_por_stdin], ["tarjeta A", true]);
  // la tasa del préstamo 2 SÍ tiene valor (sin marca): se atestigua en la terminal, no se pregunta.
  assert.ok(xs.some((x) => x.pregunta.id === "confirmar-en-terminal" && x.deuda === "préstamo 2" && x.campo === "tasa"));
  assert.equal(xs.some((x) => x.pregunta.id === "prestamo-tasa"), false);
  // un hueco de un gasto fijo (sin seudónimo) no se pregunta con sujeto.
  const gf = xs.filter((x) => x.entidad === "gasto_fijo" && x.pregunta.bloque !== "seguros");
  assert.ok(gf.length >= 2 && gf.every((x) => x.deuda === null && ["confirmar-en-terminal", "gasto-fijo-clase"].includes(x.pregunta.id)));
});

test("§A8-ENT · un plazo VERIFICADO pero AGOTADO se vuelve a preguntar", () => {
  const m = modeloCompleto();
  m.prestamos = [{ etiqueta: "alias-sintetico-beta", monto_centavos: 80000, plazo: "3", tasa: "0", prioritaria: 0 }];
  m.verificaciones = m.verificaciones.filter((v) => v.entidad !== "prestamo");
  m.verificaciones.push({ entidad: "prestamo", etiqueta: "alias-sintetico-beta", campo: "plazo", fuente: "contrato", verificado_en: "2030-01-01" });
  const xs = con(m).filter((x) => x.deuda === "préstamo 1");
  assert.ok(xs.some((x) => x.pregunta.id === "prestamo-plazo"), "el plazo agotado no se preguntó");
  // control: con la marca de hoy no se pregunta.
  m.verificaciones.at(-1).verificado_en = "2031-04-01";
  assert.equal(con(m).some((x) => x.pregunta.id === "prestamo-plazo"), false);
});

test("§A8-ENT · dos deudas marcadas prioritarias ⇒ se pregunta por cada una (el juez es ordenPayoff)", () => {
  const xs = con(modeloCompleto()).filter((x) => x.pregunta.id === "prestamo-prioritaria");
  assert.deepEqual(xs.map((x) => x.deuda), ["préstamo 1", "préstamo 2"]);
  const una = modeloCompleto();
  una.prestamos[1].prioritaria = 0;
  assert.equal(con(una).some((x) => x.pregunta.id === "prestamo-prioritaria"), false);
});

test("§A8-ENT · declaraciones por defecto, perfil, gasto sin clase, residuo, retiro y seguros", () => {
  const xs = ids(con(modeloCompleto()));
  for (const id of ["nivel-de-ajuste", "pct-mixto-necesario", "pct-sincat-necesario", "gasto-fijo-clase",
    "categorias-residuo", "gasto-grande-12-meses", "retiro-motivo", "dependientes", "caja-chica",
    "seguro-vida-sin-dato", "seguro-hogar-sin-dato", "seguro-sin-poliza", "seguro-renovacion"]) assert.ok(xs.includes(id), `falta ${id}`);
  const lleno = modeloCompleto({
    declaraciones: { nivel_de_ajuste: { pct: 60 }, pct_mixto_necesario: { pct: 50 }, pct_sincat_necesario: { pct: 50 } },
    perfil: { dependientes: "0", caja_chica: "1" },
    metas: [{ etiqueta: "m", target_centavos: 1, deadline: "2031-12" }],
    retiradas: [{ entidad: "tarjeta", etiqueta: "x", motivo: "cancelada" }],
    gastosFijos: [{ etiqueta: "fijo-sintetico-delta", monto_centavos: 1, clase_flujo: "gasto-real" }],
    seguros: [...structuredClone(SEGUROS), { etiqueta: "seguro-vida", tipo: "vida", estado: "no-contratado" }]
      .map((x) => (x.tipo === "gmm" ? { ...x, vigencia_hasta: "2032-04-01" } : x)),
    documentos: [...structuredClone(DOCUMENTOS), { id: 2, tipo: "poliza-auto", sujeto_entidad: "seguro", sujeto_etiqueta: "seguro-sintetico-dos", origen_sha256: "2".repeat(64) }],
  });
  lleno.filas = lleno.filas.filter((f) => f.categoria !== "sin-categoria");
  const ys = ids(con(lleno));
  for (const id of ["nivel-de-ajuste", "pct-mixto-necesario", "gasto-fijo-clase", "categorias-residuo",
    "gasto-grande-12-meses", "retiro-motivo", "dependientes", "caja-chica",
    "seguro-vida-sin-dato", "seguro-gmm-sin-dato", "seguro-auto-sin-dato", "seguro-renovacion"]) {
    assert.equal(ys.includes(id), false, `${id} se preguntó con el dato ya puesto`);
  }
  assert.ok(ys.includes("seguro-hogar-sin-dato"), "control: el tipo sin fila sigue pendiente");
  // la póliza del auto ya está registrada pero sin vigencia leída: no es «sin póliza» ni se inventa un mes
  assert.equal(ys.includes("seguro-sin-poliza"), false);
  // Sin el insumo (modelo viejo) no se afirma nada.
  const viejo = ids(con(modeloCompleto({ declaraciones: undefined, perfil: undefined, metas: undefined, seguros: undefined, documentos: undefined })));
  for (const id of ["nivel-de-ajuste", "dependientes", "gasto-grande-12-meses", "seguro-vida-sin-dato"]) assert.equal(viejo.includes(id), false);
});

test("§A8-ENT · E1 → set-meta: el monto y el mes de «gasto-grande» son dos preguntas, cada una abierta mientras falte SU campo", () => {
  const abiertas = (metas) => ids(con(modeloCompleto({ metas }))).filter((id) => id.startsWith("gasto-grande"));
  assert.deepEqual(abiertas([]), ["gasto-grande-12-meses", "gasto-grande-mes"]);
  assert.deepEqual(abiertas([{ etiqueta: "Gasto-Grande", target_centavos: 1, deadline: null }]), ["gasto-grande-mes"]);
  assert.deepEqual(abiertas([{ etiqueta: "gasto-grande", target_centavos: null, deadline: "2031-12" }]), ["gasto-grande-12-meses"]);
  // una meta cualquiera con monto y fecha calla las dos (la regla de antes, intacta)
  assert.deepEqual(abiertas([{ etiqueta: "otra", target_centavos: 1, deadline: "2031-12" }]), []);
  // control: una meta de otro nombre SIN monto no cuenta como «gasto-grande»
  assert.deepEqual(abiertas([{ etiqueta: "otra", target_centavos: null, deadline: "2031-12" }]), ["gasto-grande-12-meses", "gasto-grande-mes"]);
});

test("§A8-ENT · ninguna instancia lleva la etiqueta real: seudónimo y huella HMAC", () => {
  const xs = con(modeloCompleto());
  const texto = JSON.stringify(xs);
  for (const c of CRUDOS) assert.equal(texto.includes(c), false, `se filtró ${c}`);
  for (const x of xs) {
    if (x.huella_identidad !== null) assert.match(x.huella_identidad, RE_HUELLA_IDENTIDAD);
    if (x.deuda !== null) assert.match(x.deuda, /^(?:tarjeta [A-Z]+|préstamo [1-9]\d*|seguro [1-9]\d*)$/);
  }
  // misma identidad ⇒ misma huella; otra identidad u otra clave ⇒ otra.
  const h = huellaDeIdentidad("prestamo", "alias-sintetico-beta", CLAVE);
  assert.equal(huellaDeIdentidad("prestamo", "  Alias-Sintetico-Beta ", CLAVE), h, "la huella usa la identidad normalizada");
  assert.notEqual(huellaDeIdentidad("tarjeta", "alias-sintetico-beta", CLAVE), h);
  assert.notEqual(huellaDeIdentidad("prestamo", "alias-sintetico-beta", "b".repeat(64)), h);
  assert.throws(() => huellaDeIdentidad("prestamo", "x", "corta"), /clave-de-identidad-invalida/);
});

test("§A8-ENT · por bloques de a lo más 12, en orden de impacto, con conteos que cuadran", () => {
  const xs = con(modeloCompleto());
  const c = conteosDeLaEntrevista(xs);
  assert.equal(Object.values(c.por_clase).reduce((a, n) => a + n, 0), xs.length);
  assert.equal(Object.values(c.por_bloque).reduce((a, n) => a + n, 0), xs.length);
  const primero = bloqueDePreguntas(xs);
  assert.equal(primero.bloque, "ingreso");
  assert.equal(primero.n_pendientes, xs.length);
  assert.equal(primero.n_bloques_pendientes, bloquesPendientes(xs).length);
  const verificar = bloqueDePreguntas(xs, { bloque: "verificar", max: 2 });
  assert.equal(verificar.preguntas.length, 2);
  assert.ok(bloqueDePreguntas(xs, { bloque: "verificar" }).preguntas.length <= MAX_POR_BLOQUE);
  // impacto: dentro de cada bloque nunca baja.
  for (const b of bloquesPendientes(xs)) {
    const imp = xs.filter((x) => x.pregunta.bloque === b).map((x) => x.pregunta.impacto);
    assert.deepEqual(imp, [...imp].sort((a, z) => a - z));
  }
  assert.throws(() => bloqueDePreguntas(xs, { bloque: "seguro-de-algo" }), /bloque-desconocido/);
  assert.throws(() => bloqueDePreguntas(xs, { max: MAX_POR_BLOQUE + 1 }), /max-invalido/);
  assert.throws(() => bloqueDePreguntas(xs, { max: 0 }), /max-invalido/);
  // Sin nada pendiente: bloque null y lista vacía, no un error.
  assert.deepEqual(bloqueDePreguntas([]).preguntas, []);
  assert.equal(bloqueDePreguntas([]).bloque, null);
});

test("§A8-ENT · siguiente-pregunta atraviesa la compuerta con el catálogo, y sin él se NIEGA", () => {
  const m = modeloCompleto();
  const categorias = m.tax.categorias.map((x) => x.id);
  for (const bloque of [null, "verificar", "deuda", "plan", "gastos", "hogar", "seguros"]) {
    const s = siguientePregunta(m, bloque ? { bloque } : {}, { clave: CLAVE });
    const r = filtrarSalida("siguiente-pregunta", s, { categoriasPermitidas: categorias, textosPermitidos: CATALOGO_TEXTOS });
    assert.equal(r.ok, true, `${bloque}: ${JSON.stringify(r)}`);
    for (const c of CRUDOS) assert.equal(r.texto.includes(c), false);
    const sinCatalogo = filtrarSalida("siguiente-pregunta", s, { categoriasPermitidas: categorias });
    if (s.preguntas.length) assert.deepEqual([sinCatalogo.ok, sinCatalogo.motivo], [false, "texto-no-autorizado"]);
  }
  assert.throws(() => siguientePregunta(m, {}, {}), /clave-ausente/, "sin clave no hay huellas: se niega");
});

test("§A8-ENT · la entrevista es pura sobre el modelo", () => {
  const m = modeloCompleto();
  const antes = JSON.stringify(m);
  con(m);
  siguientePregunta(m, {}, { clave: CLAVE });
  assert.equal(JSON.stringify(m), antes);
});

// ── §documentos-6 (PR 6, D-H (a)): la cobertura de seguros y el bloque que pregunta por la PÓLIZA ──

test("§DOC-6 · coberturaDeSeguros: un juez, ocho estados cerrados, y ciego sin el insumo", () => {
  const filas = [
    { etiqueta: "s-vigente", tipo: "vida", estado: "contratado", vigencia_hasta: "2031-12-31" },
    { etiqueta: "s-por-vencer", tipo: "gmm", estado: "contratado", vigencia_hasta: "2031-05-01" },
    { etiqueta: "s-vencido", tipo: "auto", estado: "contratado", vigencia_hasta: "2031-03-31" },
    { etiqueta: "s-sin-vigencia", tipo: "otro", estado: "contratado", vigencia_hasta: null },
    { etiqueta: "s-sin-poliza", tipo: "gmm", estado: "contratado", vigencia_hasta: "2031-12-31" },
    { etiqueta: "s-no", tipo: "otro", estado: "no-contratado" },
    { etiqueta: "s-cancelado", tipo: "otro", estado: "cancelado" },
  ];
  const conPoliza = ["s-vigente", "s-por-vencer", "s-vencido", "s-sin-vigencia"];
  const documentos = conPoliza.map((e, i) => ({ id: i + 1, tipo: "poliza-otro", sujeto_entidad: "seguro", sujeto_etiqueta: e, origen_sha256: String(i + 1).repeat(64) }));
  // un contrato de crédito a nombre de un préstamo homónimo NO es la póliza de nadie
  documentos.push({ id: 9, tipo: "contrato-credito", sujeto_entidad: "prestamo", sujeto_etiqueta: "s-sin-poliza", origen_sha256: "9".repeat(64) });
  // la póliza del vigente ya se leyó: una marca cita su huella entera
  const verificaciones = [{ entidad: "seguro", etiqueta: "s-vigente", campo: "prima", fuente: "poliza", verificado_en: "2031-01-01", nota: `doc: documento ${"1".repeat(64)}` }];
  const c = coberturaDeSeguros({ hoy: "2031-04-10", seguros: filas, documentos, verificaciones });
  assert.deepEqual(c.filas.map((f) => [f.etiqueta, f.estado, f.vence_mes]), [
    ["s-vigente", "vigente", "2031-12"], ["s-por-vencer", "por-vencer", "2031-05"], ["s-vencido", "vencido", "2031-03"],
    ["s-sin-vigencia", "sin-vigencia", null], ["s-sin-poliza", "sin-poliza", null], ["s-no", "no-contratado", null],
    ["s-cancelado", "cancelado", null], [null, "sin-dato", null],
  ]);
  assert.deepEqual(c.filas.at(-1).tipo, "hogar", "el único tipo preguntado sin fila es hogar");
  assert.deepEqual([c.n_sin_poliza, c.n_sin_leer], [1, 3]);
  // ciego ≠ vacío: sin seguros o sin registro no se afirma que falta nada
  assert.equal(coberturaDeSeguros({ hoy: "2031-04-10", documentos: [] }), null);
  assert.equal(coberturaDeSeguros({ hoy: "2031-04-10", seguros: [] }), null);
});

test("§DOC-6 · el bloque seguros: sin-poliza y renovación van con seudónimo y huella; el mes viaja como FECHA-MES", () => {
  const xs = con(modeloCompleto()).filter((x) => x.pregunta.bloque === "seguros");
  const poliza = xs.find((x) => x.pregunta.id === "seguro-sin-poliza");
  assert.deepEqual([poliza.deuda, poliza.entidad, poliza.vence_mes], ["seguro 2", "seguro", null]);
  assert.match(poliza.huella_identidad, RE_HUELLA_IDENTIDAD);
  const renov = xs.find((x) => x.pregunta.id === "seguro-renovacion");
  assert.deepEqual([renov.deuda, renov.vence_mes], ["seguro 1", "2031-04"]);
  // los tipos sin fila: sin sujeto, sin huella
  for (const t of ["vida", "hogar"]) {
    const x = xs.find((y) => y.pregunta.id === `seguro-${t}-sin-dato`);
    assert.deepEqual([x.deuda, x.huella_identidad, x.entidad, x.campo], [null, null, "seguro", "estado"]);
  }
  // los campos de un seguro NO se piden uno por uno: los trae la póliza
  assert.equal(con(modeloCompleto()).some((x) => x.pregunta.id === "confirmar-en-terminal" && x.entidad === "seguro"), false);
  // el sobre: el mes sólo en la pregunta que es sobre él; nada de la aseguradora ni del día
  const s = siguientePregunta(modeloCompleto(), { bloque: "seguros" }, { clave: CLAVE });
  const r = filtrarSalida("siguiente-pregunta", s, { categoriasPermitidas: modeloCompleto().tax.categorias.map((x) => x.id), textosPermitidos: CATALOGO_TEXTOS });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(s.preguntas.filter((p) => "vence_mes" in p).map((p) => [p.pregunta_id, p.vence_mes]), [["seguro-renovacion", "2031-04"]]);
  for (const c of CRUDOS) assert.equal(r.texto.includes(c), false, `se filtró ${c}`);
});
