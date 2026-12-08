// minimo-del-estado.test — el pago mínimo que aporta un estado ya cargado, con la regla aprendida (D4,
// recibo 0427). Páginas y montos INVENTADOS: ningún estado real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fechaDelMinimo, reglaDelMinimo, reglaDelCampo, observacionDeMinimoDesdeEstado, observacionDeCampoDesdeEstado, explicaDelCampo, CAMPOS_DEL_ESTADO, EXPLICA_MINIMO } from "./minimo-del-estado.mjs";
import { CADUCA_DIAS } from "./verificacion.mjs";

// Un renglón por lista de tokens; la coordenada y separa renglones.
const pagina = (...filas) => ({ numero: 1, palabras: filas.flatMap((toks, i) => toks.map((texto, j) => ({ texto, x: 20 + j * 60, y: 100 + i * 20 }))) });
const DOC = [pagina(["Pago", "para", "no", "generar", "intereses", "$2,345.67"], ["Pago", "mínimo", "$123.45"], ["Saldo", "deudor", "total", "$9,876.54"])];
const REGLA = { campo: "pago_minimo", ancla: "pago minimo", relacion: "misma-fila-derecha", tipo: "IMPORTE" };
const PERFILES = { version: 1, emisores: { bancosint: { reglas: [{ campo: "tasa", ancla: "tasa anual", relacion: "misma-fila-derecha", tipo: "PORCENTAJE" }, REGLA] } } };
const TARJETAS = [{ etiqueta: "Oro sint", institucion: "bancosint", corte: 12 }, { etiqueta: "Plata sint", institucion: "otrobanco", corte: null }];
const VERDE = { verificable: true, ok: true };
const base = { tarjetas: TARJETAS, institucion: "bancosint", periodo: "2026-11", cuadre: VERDE, lectura: "texto", hoy: "2026-11-20", regla: REGLA, paginas: DOC };

test("fechaDelMinimo: el corte de su tarjeta en el mes del estado; sin corte o si aún no llega, el día 1", () => {
  assert.equal(fechaDelMinimo({ periodo: "2026-11", corte: 12, hoy: "2026-11-20" }), "2026-11-12");
  assert.equal(fechaDelMinimo({ periodo: "2026-11", corte: null, hoy: "2026-11-20" }), "2026-11-01");
  assert.equal(fechaDelMinimo({ periodo: "2026-02", corte: 31, hoy: "2026-03-20" }), "2026-02-28", "acotado al largo del mes");
  assert.equal(fechaDelMinimo({ periodo: "2026-11", corte: 28, hoy: "2026-11-20" }), "2026-11-01", "un corte que aún no llega no fecha en el futuro");
  assert.equal(fechaDelMinimo({ periodo: "nov", corte: 12 }), null);
});

test("fechaDelMinimo: un estado recién cargado NO nace vencido (contado desde el corte, no desde el día 1)", () => {
  // Corte el 25: el estado de nov se exige desde el 27 nov y el siguiente desde el 27 dic. Contado desde el
  // día 1 el mínimo vencería el 6 dic; desde el corte, el 30 dic.
  const f = fechaDelMinimo({ periodo: "2026-11", corte: 25, hoy: "2026-12-20" });
  assert.equal(f, "2026-11-25");
  assert.ok((Date.parse("2026-12-27") - Date.parse(f)) / 86400000 <= CADUCA_DIAS["tarjeta.pago_minimo"]);
});

test("reglaDelMinimo: la del banco y sólo la del pago mínimo", () => {
  assert.deepEqual(reglaDelMinimo(PERFILES, "bancosint"), REGLA);
  assert.equal(reglaDelMinimo(PERFILES, "otrobanco"), null);
  assert.equal(reglaDelMinimo(null, "bancosint"), null);
});

test("observación: con regla, texto y cuadre, el mínimo entra como papel fechado con su corte", () => {
  const r = observacionDeMinimoDesdeEstado(base);
  assert.equal(r.ok, true, r.motivo);
  assert.deepEqual(r.observacion, {
    entidad: "tarjeta", etiqueta: "Oro sint", campo: "pago_minimo", valor: "12345",
    canal: "documento", fuente: "estado-de-cuenta", efectivo_en: "2026-11-12", evidencia: null, origen: "lectura",
  });
});

test("observación: cada borde niega con su motivo, en orden", () => {
  const no = (extra) => observacionDeMinimoDesdeEstado({ ...base, ...extra }).motivo;
  assert.equal(no({ institucion: "" }), "institucion-ausente");
  assert.equal(no({ lectura: "ocr", cuadre: { verificable: true, ok: false } }), "extraccion-no-cuadra");
  assert.equal(no({ lectura: undefined }), "lectura-no-declarada");
  assert.equal(no({ cuadre: null }), "cuadre-ausente");
  assert.equal(no({ cuadre: { verificable: true, ok: false } }), "extraccion-no-cuadra");
  assert.equal(no({ institucion: "nadie" }), "sin-tarjeta-para-institucion");
  assert.equal(no({ tarjetas: [...TARJETAS, { etiqueta: "Gemela", institucion: "bancosint" }] }), "institucion-ambigua");
  assert.equal(no({ hoy: "2026-12-30" }), "estado-fuera-de-vigencia");
  assert.equal(no({ hoy: "2026-11-05", periodo: "2026-12" }), "estado-en-el-futuro");
  assert.equal(no({ regla: null }), "perfil-sin-regla");
  assert.equal(no({ regla: { ...REGLA, ancla: "minimo a pagar" } }), "ancla-no-encontrada");
  assert.equal(no({ paginas: [...DOC, { ...DOC[0], numero: 2 }] }), "ancla-ambigua");
});

test("observación: sin cifras en lo que se dice; cada motivo que la ingesta imprime tiene su explicación", () => {
  for (const [motivo, texto] of Object.entries(EXPLICA_MINIMO)) {
    assert.doesNotMatch(texto, /\d/, `${motivo}: una explicación no lleva cifras`);
  }
  assert.ok(EXPLICA_MINIMO["perfil-sin-regla"].includes("búscalo una vez en tu estado"));
});

// Pieza 3 de FIC-17: el mismo juez para tasa, día de corte, día de pago y límite.
const DOC4 = [pagina(["Tasa", "anual", "45.50%"], ["Fecha", "de", "corte", "12/NOV/2026"], ["Fecha", "limite", "de", "pago", "02/DIC/2026"])];
const REGLAS4 = {
  tasa: { campo: "tasa", ancla: "tasa anual", relacion: "misma-fila-derecha", tipo: "PORCENTAJE" },
  corte: { campo: "corte", ancla: "fecha de corte", relacion: "misma-fila-derecha", tipo: "FECHA" },
  pago: { campo: "pago", ancla: "fecha limite de pago", relacion: "misma-fila-derecha", tipo: "FECHA" },
};

test("campos: el estado aporta tasa, corte, pago y mínimo — y ni el CAT ni el límite llegan solos", () => {
  assert.deepEqual([...CAMPOS_DEL_ESTADO].sort(), ["corte", "pago", "pago_minimo", "tasa"]);
  for (const campo of ["cat", "limite"]) {
    assert.equal(observacionDeCampoDesdeEstado({ ...base, campo, regla: REGLAS4.tasa, paginas: DOC4 }).motivo, "campo-no-leible-del-estado", campo);
  }
});

test("campos: cada uno entra con el valor que el modelo guarda (centavos · número · día) y fechado con su corte", () => {
  const valores = { tasa: "45.5", corte: "12", pago: "2" };
  for (const [campo, valor] of Object.entries(valores)) {
    const r = observacionDeCampoDesdeEstado({ ...base, campo, regla: REGLAS4[campo], paginas: DOC4 });
    assert.equal(r.ok, true, `${campo}: ${r.motivo}`);
    assert.deepEqual([r.observacion.campo, r.observacion.valor, r.observacion.efectivo_en, r.observacion.fuente], [campo, valor, "2026-11-12", "estado-de-cuenta"]);
  }
});

test("campos: una tasa en cero es el hueco sin llenar, no un dato; y un estado de imagen que cuadra aporta los mismos que uno de texto", () => {
  const cero = [pagina(["Tasa", "anual", "0.00%"])];
  assert.equal(observacionDeCampoDesdeEstado({ ...base, campo: "tasa", regla: REGLAS4.tasa, paginas: cero }).motivo, "valor-no-convertible");
  for (const campo of Object.keys(REGLAS4)) {
    const args = { ...base, campo, regla: REGLAS4[campo], paginas: DOC4 };
    const imagen = observacionDeCampoDesdeEstado({ ...args, lectura: "ocr" });
    assert.equal(imagen.ok, true, `${campo}: ${imagen.motivo}`);
    assert.deepEqual(imagen, observacionDeCampoDesdeEstado({ ...args, lectura: "texto" }), campo);
  }
});

test("campos: la regla es la del campo y el banco; los estables (corte, pago) no caducan, la tasa sí (95 días)", () => {
  const perfiles = { emisores: { bancosint: { reglas: Object.values(REGLAS4) } } };
  assert.deepEqual(reglaDelCampo(perfiles, "bancosint", "pago"), REGLAS4.pago);
  assert.equal(reglaDelCampo(perfiles, "bancosint", "pago_minimo"), null);
  assert.equal(reglaDelCampo(perfiles, "otrobanco", "pago"), null);
  const tarde = { ...base, hoy: "2027-03-20", periodo: "2026-11", paginas: DOC4 };
  assert.equal(observacionDeCampoDesdeEstado({ ...tarde, campo: "tasa", regla: REGLAS4.tasa }).motivo, "estado-fuera-de-vigencia");
  assert.equal(observacionDeCampoDesdeEstado({ ...tarde, campo: "pago", regla: REGLAS4.pago }).ok, true, "el día de pago es estable");
});

test("campos: la explicación nombra el campo que faltó y no lleva cifras", () => {
  assert.match(explicaDelCampo("tasa", "perfil-sin-regla"), /dónde imprime este banco la tasa: búscalo una vez en tu estado/);
  assert.match(explicaDelCampo("pago", "extraccion-no-cuadra"), /el estado no cuadró: un PDF mal leído no aporta el día límite de pago/);
  assert.equal(explicaDelCampo("tasa", "motivo-inventado"), null);
});
