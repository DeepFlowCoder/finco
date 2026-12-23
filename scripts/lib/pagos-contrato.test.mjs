// Tests del CONTRATO `ModeloPagos` (SPEC-tablero§14-C): el validador es FAIL-CLOSED y nombra cada
// rechazo; `proyectarSinMontos` no deja pasar un solo monto; los vocabularios que repiten los de
// otro módulo se CRUZAN contra su dueño (la igualdad se mide, no se supone).
// Material SINTÉTICO (`tests/fixtures/pagos/`); ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VERSION_MODELO_PAGOS, ESTADOS_DE_COMPUERTA, NIVELES_DE_COBERTURA, MOTIVOS_DE_CABE, MOTIVOS_DE_RECHAZO,
  validarModeloPagos, proyectarSinMontos, censoDeCeldas, celda,
} from "./pagos-contrato.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { ESTADOS_DE_CONFIANZA } from "./verificacion.mjs";
import { NIVELES } from "./cobertura-declarada.mjs";
import { MOTIVOS_DE_CUPO } from "./cortes-de-pago.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pagos");
const insumos = (nombre) => JSON.parse(readFileSync(join(FIX, `insumos-${nombre}.json`), "utf8"));
const modelo = (nombre) => { const i = insumos(nombre); return construirModeloPagos(i, { hoy: i._hoy }); };
const rechazos = (m) => validarModeloPagos(m).errores;
const tiene = (errs, ruta, motivo) => errs.some((e) => e.ruta === ruta && e.motivo === motivo);

// ── el contrato es una HOJA y sus vocabularios coinciden con los de sus dueños ─────────────

test("§14-D el contrato NO importa nada: la vista lo importa, y lo que él importe lo importaría ella", () => {
  const src = readFileSync(join(HERE, "pagos-contrato.mjs"), "utf8");
  assert.equal(/^\s*import\s/m.test(src), false, "pagos-contrato.mjs tiene que ser una hoja");
});

test("los vocabularios repetidos son LOS MISMOS que los de su dueño (medido, no supuesto)", () => {
  assert.deepEqual(ESTADOS_DE_COMPUERTA, ESTADOS_DE_CONFIANZA);
  assert.deepEqual(NIVELES_DE_COBERTURA, NIVELES);
  assert.deepEqual([...MOTIVOS_DE_CABE].sort(), Object.keys(MOTIVOS_DE_CUPO).sort());
});

// ── validarModeloPagos: fail-closed y NOMBRADO ──────────────────────────────────────────────

test("los tres fixtures sintéticos cumplen el contrato", () => {
  for (const n of ["denso", "diferido-ciego", "gemelos"]) {
    const v = validarModeloPagos(modelo(n));
    assert.equal(v.ok, true, `${n}: ${JSON.stringify(v.errores)}`);
  }
});

test("§14-C una CELDA SIN `estado` se rechaza nombrando la ruta — jamás se dibuja «con lo que haya»", () => {
  const m = modelo("denso");
  delete m.fichas[0].tres_numeros.total.estado;
  const v = validarModeloPagos(m);
  assert.equal(v.ok, false);
  assert.ok(tiene(v.errores, "fichas[0].tres_numeros.total", "celda-sin-estado"), JSON.stringify(v.errores));
});

test("§14-C una COMPUERTA SIN `n_evaluados` se rechaza (sin él, un conjunto vacío pasaría por verde)", () => {
  const m = modelo("denso");
  delete m.veredicto.compuerta.n_evaluados;
  assert.ok(tiene(rechazos(m), "veredicto.compuerta", "compuerta-sin-n-evaluados"));
  const m2 = modelo("denso");
  m2.fichas[1].compuerta.n_evaluados = "6";
  assert.ok(tiene(rechazos(m2), "fichas[1].compuerta", "compuerta-sin-n-evaluados"), "un número como texto tampoco es una medición");
});

test("§14-C un valor FUERA de su vocabulario se rechaza nombrado", () => {
  const casos = [
    [(m) => { m.veredicto.motivo = "quizas"; }, "veredicto.motivo"],
    [(m) => { m.veredicto.cascada[0].paso = "rezar"; }, "veredicto.cascada[0].paso"],
    [(m) => { m.agenda.eventos[0].clase = "aniversario"; }, "agenda.eventos[0].clase"],
    [(m) => { m.fichas[0].msi.estado = "creo-que-si"; }, "fichas[0].msi.estado"],
    [(m) => { m.reembolsos.estado = "pendiente"; }, "reembolsos.estado"],
    [(m) => { m.cobertura.nivel = "casi"; }, "cobertura.nivel"],
  ];
  for (const [sabotear, ruta] of casos) {
    const m = modelo("denso");
    sabotear(m);
    assert.ok(tiene(rechazos(m), ruta, "valor-fuera-de-vocabulario"), ruta);
  }
});

test("una celda ESTADO y una celda NÚMERO tienen que decir lo mismo: un cero medido y un hueco jamás comparten cara", () => {
  const m = modelo("denso");
  m.fichas[0].tres_numeros.total.centavos = null; // `medido` sin número
  assert.ok(tiene(rechazos(m), "fichas[0].tres_numeros.total", "celda-incoherente"));
  const m2 = modelo("denso");
  m2.fichas[0].tres_numeros.minimo = celda({ centavos: 0, estado: "sin-dato", motivo: "minimo-no-declarado", glosa: "x" });
  assert.ok(tiene(rechazos(m2), "fichas[0].tres_numeros.minimo", "celda-incoherente"), "un `sin-dato` con número es un cero disfrazado");
});

test("un motivo sin glosa, un motivo que no es kebab y un `derivado` sin su supuesto se rechazan", () => {
  const m = modelo("diferido-ciego");
  m.fichas[0].tres_numeros.total.glosa = null;
  assert.ok(tiene(rechazos(m), "fichas[0].tres_numeros.total", "celda-sin-glosa"));
  const m2 = modelo("diferido-ciego");
  m2.fichas[0].tres_numeros.total.motivo = "Diferido No Medido";
  assert.ok(tiene(rechazos(m2), "fichas[0].tres_numeros.total", "celda-motivo-invalido"));
  const m3 = modelo("denso");
  m3.veredicto.exigido.supuesto = "";
  assert.ok(tiene(rechazos(m3), "veredicto.exigido", "celda-derivada-sin-supuesto"),
    "una estimación sin su derivación a la vista es una opinión con cara de cálculo");
});

test("una compuerta INCOHERENTE se rechaza: `confiable` con cero evaluados es el verde vacuo de 0168", () => {
  const m = modelo("gemelos");
  m.plan.compuerta.estado = "confiable";
  m.plan.compuerta.n_evaluados = 0;
  m.plan.compuerta.n_faltan = 0;
  m.plan.compuerta.faltan = [];
  assert.ok(tiene(rechazos(m), "plan.compuerta", "compuerta-incoherente"));
  const m2 = modelo("gemelos");
  m2.fichas[0].compuerta.estado = "confiable"; // con faltantes
  assert.ok(tiene(rechazos(m2), "fichas[0].compuerta", "compuerta-incoherente"));
});

test("versión desconocida y algo que no es un objeto: rechazo nombrado", () => {
  const m = modelo("denso");
  m.version = VERSION_MODELO_PAGOS + 1;
  assert.ok(tiene(rechazos(m), "version", "version-desconocida"));
  assert.deepEqual(validarModeloPagos(null), { ok: false, errores: [{ ruta: "$", motivo: "no-es-objeto" }] });
});

test("todo rechazo del validador sale de su vocabulario CERRADO", () => {
  const m = modelo("denso");
  delete m.veredicto; delete m.plan.horizonte.compuerta; m.fichas = "no"; m.hoy = "ayer";
  const errs = rechazos(m);
  assert.ok(errs.length >= 4);
  for (const e of errs) assert.ok(MOTIVOS_DE_RECHAZO.includes(e.motivo), e.motivo);
});

// ── proyectarSinMontos: ni un monto, con CENTINELAS ─────────────────────────────────────────

const CENTINELAS = [7737011, 7737023, 7737037, 7737041, 7737053, 7737071];

function insumosConCentinelas() {
  const i = insumos("denso");
  [i.tarjetas[0].saldo_centavos, i.tarjetas[1].saldo_centavos, i.tarjetas[2].saldo_centavos] = CENTINELAS.slice(0, 3);
  i.aserciones.find((a) => a.periodo === "2026-09" && a.institucion === "bbva").saldo_cierre_centavos = CENTINELAS[0];
  i.prestamos[0].monto_centavos = CENTINELAS[3];
  i.gastos_fijos[0].monto_centavos = CENTINELAS[4];
  i.declaraciones.disponible_por_mes["2026-10"] = CENTINELAS[5];
  return i;
}

function montosDe(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => montosDe(y, out));
  else if (x && typeof x === "object") {
    for (const [k, v] of Object.entries(x)) {
      if ((k === "centavos" || /_centavos$/.test(k)) && Number.isInteger(v)) out.push(v);
      else montosDe(v, out);
    }
  }
  return out;
}

test("§14-C proyectarSinMontos: ni un CENTINELA, ni un monto DERIVADO, ni una clave `centavos`", () => {
  const i = insumosConCentinelas();
  const m = construirModeloPagos(i, { hoy: i._hoy });
  const txtCrudo = JSON.stringify(m);
  // Control positivo: el modelo CRUDO sí lleva los centinelas — si no, el test no mide nada.
  for (const c of CENTINELAS) assert.ok(txtCrudo.includes(String(c)), `el modelo crudo no trae el centinela ${c}: el test sería vacuo`);
  const p = proyectarSinMontos(m);
  const txt = JSON.stringify(p);
  for (const c of CENTINELAS) assert.ok(!txt.includes(String(c)), `se fugó el centinela ${c}`);
  // Y tampoco lo DERIVADO de ellos (sumas, restas, simulación): todo monto ≥ $100 del modelo crudo.
  for (const v of new Set(montosDe(m).map(Math.abs).filter((v) => v >= 10000))) {
    assert.ok(!txt.includes(String(v)), `se fugó un monto derivado (${String(v).length} dígitos)`);
  }
  assert.equal(/"centavos"\s*:|_centavos"\s*:/.test(txt), false, "quedó una clave de monto");
  assert.ok(txt.includes('"valor_visible":false'), "la ausencia se DICE: valor_visible:false");
});

test("proyectarSinMontos conserva lo que dice si creerle al número: estados, motivos, glosas, etiquetas", () => {
  const m = modelo("diferido-ciego");
  const p = proyectarSinMontos(m);
  assert.equal(p.fichas[0].tres_numeros.total.estado, "sin-dato");
  assert.equal(p.fichas[0].tres_numeros.total.motivo, "diferido-no-medido");
  assert.ok(p.fichas[0].tres_numeros.total.glosa);
  assert.equal(p.fichas[0].etiqueta, m.fichas[0].etiqueta);
  assert.equal(p.veredicto.motivo, m.veredicto.motivo);
  assert.deepEqual(censoDeCeldas(p), censoDeCeldas(m), "el censo es el mismo con o sin montos: cuenta por estado");
  assert.ok("centavos" in m.fichas[0].tres_numeros.pngi, "no muta la entrada");
});

test("censoDeCeldas cuenta con dato, sin dato y por motivo", () => {
  const c = censoDeCeldas(modelo("diferido-ciego"));
  assert.equal(c.total, c.con_dato + c.sin_dato);
  assert.ok(c.por_motivo["diferido-no-medido"] > 0);
  assert.equal(Object.values(c.por_motivo).reduce((a, n) => a + n, 0), c.sin_dato);
});

// ── Interest per button (FINC-106 idea 1): the interest is one more Cell, so the masked face omits it ──

test("interest per button: the projection without amounts keeps no centavo of the interest, and the validator requires its shape", () => {
  const m = modelo("denso");
  const f = m.fichas[0];
  assert.equal(Number.isInteger(f.costo.por_pago.minimo.centavos), true, "the original DOES carry the amount: the test is not vacuous");
  const p = proyectarSinMontos(m).fichas[0].costo.por_pago;
  for (const c of [p.minimo, p.pngi, p.base.pngi]) {
    assert.equal("centavos" in c, false);
    assert.equal(c.valor_visible, false);
  }
  assert.equal(p.minimo.estado, "derivado", "the state and the assumption survive: they say whether to believe the number");
  assert.equal(p.base.tasa_pct, f.costo.por_pago.base.tasa_pct);

  const sin = structuredClone(m);
  delete sin.fichas[0].costo.por_pago;
  assert.equal(tiene(rechazos(sin), "fichas[0].costo.por_pago", "bloque-ausente"), true);
  const mala = structuredClone(m);
  mala.fichas[0].costo.por_pago.minimo.centavos = 1.5;
  assert.equal(tiene(rechazos(mala), "fichas[0].costo.por_pago.minimo", "celda-centavos-invalido"), true);
});
