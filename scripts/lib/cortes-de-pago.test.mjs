// Tests de cortes-de-pago — qué vence en cada corte, y si cabe.
//
// TODOS LOS VALORES SON FICTICIOS E INVENTADOS PARA ESTE ARCHIVO: etiquetas de fantasía
// («roja», «azul», «verde») y montos redondos que no corresponden a ninguna tarjeta, ningún
// saldo y ningún ingreso real. Nada de acá sale del ledger (que vive en `data/`,
// gitignored) ni del plan del capitán.
//
// CONVENCIÓN DE SIGNO (SPEC-finanzas§signo-del-saldo): saldo > 0 = DEBÉS; saldo < 0 = TE
// DEBEN; saldo no numérico = SIN DATO, nunca cero.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FUENTES_DE_DIFERIDO, MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_SIN_FECHA,
  glosaDeMonto, glosaDeCupo, glosaSinFecha,
  ocurrenciasDeDiaDelMes, pagoDelCorte, cortesDeTarjeta, deudasSinFecha,
  ventanasDeCortes, planDeCortes,
} from "./cortes-de-pago.mjs";

// Tarjeta ficticia. Saldo por default: $1,000.00 (inventado).
const T = (etiqueta, o = {}) => ({ etiqueta, saldo_centavos: 100000, limite_centavos: 500000, tasa: "36", corte: 5, pago: 15, ...o });
const medido = (centavos) => ({ centavos, fuente: "estado-de-cuenta" });
const dicho = (centavos) => ({ centavos, fuente: "declarado" });

// ─────────────────────────────────────────────────────────────────────────────
// LAS FECHAS

test("un día del mes cae una vez por mes dentro del horizonte", () => {
  assert.deepEqual(
    ocurrenciasDeDiaDelMes(15, "2026-09-22", "2026-12-31"),
    ["2026-10-15", "2026-11-15", "2026-12-15"],
  );
});

test("el vencimiento de HOY todavía cuenta — un pago que vence hoy no está vencido", () => {
  assert.deepEqual(ocurrenciasDeDiaDelMes(22, "2026-09-22", "2026-09-30"), ["2026-09-22"]);
});

test("un día 31 se ancla al último día real de cada mes, y NO se salta el mes", () => {
  // El banco cobra igual: saltar febrero sería perder el vencimiento.
  assert.deepEqual(
    ocurrenciasDeDiaDelMes(31, "2027-01-01", "2027-04-30"),
    ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"],
  );
});

test("un día 31 avanza por MES, no sumando 30 días (si no, el ciclo se corre solo)", () => {
  const f = ocurrenciasDeDiaDelMes(31, "2028-01-01", "2028-05-31");
  assert.deepEqual(f, ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31"]);
});

test("rango al revés, o fechas con otra forma, devuelven vacío en vez de adivinar", () => {
  assert.deepEqual(ocurrenciasDeDiaDelMes(15, "2026-12-01", "2026-10-01"), []);
  assert.deepEqual(ocurrenciasDeDiaDelMes(15, "octubre", "2026-12-01"), []);
  assert.deepEqual(ocurrenciasDeDiaDelMes(99, "2026-09-01", "2026-12-01"), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// DEUDA TOTAL ≠ PAGO DEL CORTE

test("SIN diferido medido, el pago del corte se NIEGA — jamás cae al saldo entero", () => {
  const r = pagoDelCorte(T("roja", { saldo_centavos: 250000 }));
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "diferido-no-medido");
  assert.equal(r.pago_corte_centavos, null, "sin medir, 'lo que vence' no se puede decir");
  assert.equal(r.deuda_total_centavos, 250000, "la deuda TOTAL sí se sabe: es el saldo");
});

test("con diferido medido, total y corte son números DISTINTOS y los dos viajan", () => {
  const r = pagoDelCorte(T("roja", { saldo_centavos: 250000 }), medido(80000));
  assert.equal(r.ok, true);
  assert.equal(r.motivo, "diferido-medido");
  assert.equal(r.deuda_total_centavos, 250000);
  assert.equal(r.diferido_centavos, 80000);
  assert.equal(r.pago_corte_centavos, 170000, "vence el saldo MENOS lo diferido a meses");
  assert.notEqual(r.pago_corte_centavos, r.deuda_total_centavos, "el corte no es el total");
});

test("diferido medido en CERO es una medición, no una ausencia: vence el saldo entero", () => {
  const r = pagoDelCorte(T("azul", { saldo_centavos: 90000 }), medido(0));
  assert.equal(r.ok, true);
  assert.equal(r.motivo, "sin-msi-medido");
  assert.equal(r.pago_corte_centavos, 90000);
  assert.equal(r.diferido_centavos, 0, "cero MEDIDO ≠ cero supuesto: la clave viaja");
});

test("el diferido lleva su FUENTE, y un número sin procedencia se rechaza", () => {
  assert.equal(pagoDelCorte(T("roja"), { centavos: 1000 }).motivo, "diferido-sin-fuente");
  assert.equal(pagoDelCorte(T("roja"), { centavos: 1000, fuente: "intuicion" }).motivo, "diferido-sin-fuente");
  for (const fuente of FUENTES_DE_DIFERIDO) {
    assert.equal(pagoDelCorte(T("roja"), { centavos: 1000, fuente }).ok, true, `${fuente} es fuente válida`);
  }
});

test("la palabra del capitán vale como fuente, y se DICE cuál fue", () => {
  const r = pagoDelCorte(T("roja", { saldo_centavos: 60000 }), dicho(10000));
  assert.equal(r.ok, true);
  assert.equal(r.diferido_fuente, "declarado", "quién lo dijo viaja con el número");
  assert.equal(r.pago_corte_centavos, 50000);
});

test("diferido MAYOR que el saldo se NIEGA — nunca se acota en cero", () => {
  // Acotar diría que el corte sale gratis: el error en la dirección tranquilizadora.
  const r = pagoDelCorte(T("roja", { saldo_centavos: 41500 }), medido(90000));
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "diferido-excede-saldo");
  assert.equal(r.pago_corte_centavos, null);
});

test("diferido no numérico o negativo se NIEGA con su propio motivo", () => {
  assert.equal(pagoDelCorte(T("roja"), medido(null)).motivo, "diferido-invalido");
  assert.equal(pagoDelCorte(T("roja"), medido(-500)).motivo, "diferido-invalido");
});

test("un saldo NO numérico no tiene total ni corte — no se lee como cero", () => {
  const r = pagoDelCorte(T("roja", { saldo_centavos: null }), medido(0));
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "sin-saldo-numerico");
  assert.equal(r.deuda_total_centavos, null);
  assert.equal(r.pago_corte_centavos, null);
});

test("saldo en cero o A FAVOR: no hay nada que pagar, y el signo se conserva", () => {
  const cero = pagoDelCorte(T("azul", { saldo_centavos: 0 }));
  assert.equal(cero.ok, true);
  assert.equal(cero.motivo, "sin-deuda");
  assert.equal(cero.pago_corte_centavos, 0);
  const aFavor = pagoDelCorte(T("verde", { saldo_centavos: -30000 }));
  assert.equal(aFavor.pago_corte_centavos, 0, "que te deban no es un pago que hacer");
  assert.equal(aFavor.deuda_total_centavos, -30000, "el signo NO se normaliza a deuda");
});

test("sin diferido medido no hace falta el saldo para negar: la negativa manda sobre el atajo", () => {
  // Orden de la cascada: primero «¿hay saldo?», después «¿hay diferido?».
  assert.equal(pagoDelCorte(T("roja", { saldo_centavos: undefined })).motivo, "sin-saldo-numerico");
});

// ─────────────────────────────────────────────────────────────────────────────
// LOS CICLOS: el vigente lleva monto, los siguientes no se inventan

test("el PRIMER ciclo lleva el monto derivado; los siguientes salen ciegos y nombrados", () => {
  const c = cortesDeTarjeta(T("roja", { pago: 1, saldo_centavos: 200000 }), {
    hoy: "2026-09-22", hasta: "2026-11-30", diferido: medido(50000),
  });
  assert.deepEqual(c.map((x) => x.fecha), ["2026-10-01", "2026-11-01"]);
  assert.equal(c[0].vigente, true);
  assert.equal(c[0].pago_centavos, 150000);
  assert.equal(c[1].vigente, false);
  assert.equal(c[1].pago_centavos, null, "el saldo del modelo es el de HOY: noviembre no existe todavía");
  assert.equal(c[1].motivo, "corte-futuro-sin-medir");
});

test("una PARCIALIDAD declarada le da monto al ciclo siguiente — «el resto es para el mes que viene»", () => {
  const c = cortesDeTarjeta(T("roja", { pago: 1, saldo_centavos: 200000 }), {
    hoy: "2026-09-22", hasta: "2026-11-30", diferido: medido(50000), parcialidad: 20000,
  });
  assert.equal(c[0].pago_centavos, 150000, "este corte: el revolvente");
  assert.equal(c[1].pago_centavos, 20000, "el siguiente: la parcialidad declarada");
  assert.equal(c[1].motivo, "parcialidad-declarada");
});

test("la deuda TOTAL viaja en todos los ciclos de la misma tarjeta, sin duplicarse en el resumen", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 200000 })],
    hoy: "2026-09-22", hasta: "2026-11-30",
    diferidoPorEtiqueta: { roja: medido(50000) },
  });
  assert.equal(p.cortes.length, 2, "dos vencimientos");
  assert.equal(p.resumen.deuda_total_centavos, 200000, "una sola tarjeta, un solo saldo");
  assert.equal(p.resumen.exigido_vigente_centavos, 150000);
});

test("una tarjeta sin día de pago no produce cortes y sale NOMBRADA", () => {
  assert.deepEqual(cortesDeTarjeta(T("roja", { pago: null }), { hoy: "2026-09-22", hasta: "2026-12-31" }), []);
  const sf = deudasSinFecha({ tarjetas: [T("roja", { pago: null })] });
  assert.equal(sf[0].motivo, "tarjeta-sin-dia-de-pago");
});

// ─────────────────────────────────────────────────────────────────────────────
// ¿CABE? — el caso que justifica todo el módulo

test("UN CORTE QUE CABE y UNO QUE NO, en el mismo plan, cada uno con su veredicto", () => {
  // Montos INVENTADOS: octubre exige $2,600.00 contra $2,850.00 disponibles (cabe);
  // noviembre exige $2,000.00 contra $1,200.00 (no cabe).
  const p = planDeCortes({
    tarjetas: [
      T("roja", { pago: 1, saldo_centavos: 200000 }),
      T("azul", { pago: 20, saldo_centavos: 60000 }),
    ],
    hoy: "2026-09-22", hasta: "2026-11-30",
    diferidoPorEtiqueta: { roja: medido(0), azul: medido(0) },
    parcialidadPorEtiqueta: { roja: 200000, azul: 0 },
    disponiblePorMes: { "2026-09": 0, "2026-10": 285000, "2026-11": 120000 },
  });
  const oct = p.ventanas.find((v) => v.mes === "2026-10");
  const nov = p.ventanas.find((v) => v.mes === "2026-11");

  assert.equal(oct.exigido_centavos, 260000);
  assert.equal(oct.cabe, true);
  assert.equal(oct.motivo, "cabe");
  assert.equal(oct.holgura_centavos, 25000);
  assert.equal(oct.faltante_centavos, 0);

  assert.equal(nov.exigido_centavos, 200000);
  assert.equal(nov.cabe, false);
  assert.equal(nov.motivo, "no-cabe");
  assert.equal(nov.faltante_centavos, 80000, "el hueco se dice, no se promedia");
  assert.equal(p.resumen.n_no_caben, 1, "el corte que no cabe se cuenta y se ve");
});

test("el corte que no cabe NO se disuelve en el promedio de los dos meses", () => {
  // Con los dos meses juntos ($4,600.00 exigidos contra $4,050.00) el promedio diría
  // «falta poco»; por ventana, noviembre está claramente corto y octubre sobra.
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 200000 }), T("azul", { pago: 20, saldo_centavos: 60000 })],
    hoy: "2026-09-22", hasta: "2026-11-30",
    diferidoPorEtiqueta: { roja: medido(0), azul: medido(0) },
    parcialidadPorEtiqueta: { roja: 200000, azul: 0 },
    disponiblePorMes: { "2026-09": 0, "2026-10": 285000, "2026-11": 120000 },
  });
  const v = Object.fromEntries(p.ventanas.map((x) => [x.mes, x.cabe]));
  assert.deepEqual(v, { "2026-09": true, "2026-10": true, "2026-11": false });
});

test("un corte SIN monto medido deja la ventana SIN veredicto — nunca en verde", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 200000 }), T("azul", { pago: 3, saldo_centavos: 10000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) }, // `azul` queda sin medir a propósito
    disponiblePorMes: { "2026-09": 0, "2026-10": 99999900 },
  });
  const oct = p.ventanas.find((v) => v.mes === "2026-10");
  assert.equal(oct.cabe, null, "con plata de sobra pero una suma incompleta, no se afirma que cabe");
  assert.equal(oct.motivo, "exigido-incompleto");
  assert.equal(oct.exigido_centavos, null, "la suma parcial NO se publica como el exigido");
  assert.equal(oct.exigido_parcial_centavos, 200000, "lo que sí se pudo sumar viaja aparte, rotulado");
  assert.deepEqual(oct.ciegos.map((c) => c.etiqueta), ["azul"], "se nombra CUÁL falta");
});

test("sin disponible declarado no hay denominador: tercer estado, no un cero mudo", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 100000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
  });
  const oct = p.ventanas.find((v) => v.mes === "2026-10");
  assert.equal(oct.cabe, null);
  assert.equal(oct.motivo, "sin-disponible-declarado");
  assert.equal(oct.disponible_centavos, null, "un disponible ausente NO es cero (que diría 'no cabe')");
  assert.notEqual(oct.cabe, false, "callar el dato no puede producir una alarma inventada");
});

test("disponible en CERO sí es una declaración, y produce veredicto", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 100000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
    disponiblePorMes: { "2026-09": 0, "2026-10": 0 },
  });
  const oct = p.ventanas.find((v) => v.mes === "2026-10");
  assert.equal(oct.cabe, false);
  assert.equal(oct.faltante_centavos, 100000);
});

test("una ventana sin cortes con disponible declarado CABE, y lo dice con cero exigido", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 20, saldo_centavos: 100000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
    disponiblePorMes: { "2026-09": 50000, "2026-10": 50000 },
  });
  const sep = p.ventanas.find((v) => v.mes === "2026-09");
  assert.equal(sep.n_cortes, 0);
  assert.equal(sep.exigido_centavos, 0);
  assert.equal(sep.cabe, true);
});

// ─────────────────────────────────────────────────────────────────────────────
// LO QUE NO TIENE FECHA NO SE DISUELVE

test("un préstamo no tiene día de pago en el modelo: sale NOMBRADO y deja el alcance PARCIAL", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 100000 })],
    prestamos: [{ etiqueta: "prestamo-ficticio", monto_centavos: 500000, tasa: "10" }],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
    disponiblePorMes: { "2026-09": 0, "2026-10": 500000 },
  });
  assert.equal(p.alcance.completo, false);
  assert.deepEqual(p.alcance.sin_fecha.map((d) => [d.entidad, d.motivo]), [["prestamo", "prestamo-sin-dia-de-pago"]]);
  const oct = p.ventanas.find((v) => v.mes === "2026-10");
  assert.equal(oct.cabe, true, "el veredicto es sobre lo que SE SABE que vence ahí");
  assert.equal(oct.alcance_completo, false, "…y viaja pegado al veredicto, para que el verde no salga liso");
});

test("sin deudas sin fecha, el alcance es COMPLETO y las ventanas lo estampan", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 100000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
    disponiblePorMes: { "2026-09": 0, "2026-10": 500000 },
  });
  assert.equal(p.alcance.completo, true);
  assert.ok(p.ventanas.every((v) => v.alcance_completo === true));
});

test("un corte fuera de toda ventana no desaparece: sale como huérfano", () => {
  const cortes = [{ fecha: "2027-01-10", mes: "2027-01", etiqueta: "roja", pago_centavos: 1000 }];
  const r = ventanasDeCortes(cortes, { desde: "2026-09-22", hasta: "2026-10-31", disponiblePorMes: {} });
  assert.equal(r.huerfanos.length, 1);
  assert.equal(r.ventanas.reduce((s, v) => s + v.n_cortes, 0), 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// EL RESUMEN DECLARA SU DENOMINADOR

test("una cifra del resumen que no pudo sumar todo se publica como NULL, con su conteo", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: 100000 }), T("azul", { pago: 3, saldo_centavos: 50000 })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { roja: medido(0) },
  });
  assert.equal(p.resumen.deuda_total_centavos, 150000, "los DOS saldos se conocen: el total sí sale");
  assert.equal(p.resumen.exigido_vigente_centavos, null, "el exigido NO, porque a `azul` no se le midió el diferido");
  assert.equal(p.resumen.n_sin_pago_de_corte, 1);
  assert.equal(p.resumen.n_sin_diferido_medido, 1);
});

test("un saldo no numérico deja sin total al resumen, y lo cuenta", () => {
  const p = planDeCortes({
    tarjetas: [T("roja", { pago: 1, saldo_centavos: null })],
    hoy: "2026-09-22", hasta: "2026-10-31",
  });
  assert.equal(p.resumen.deuda_total_centavos, null);
  assert.equal(p.resumen.n_sin_deuda_total, 1);
});

test("un rango inválido se niega con motivo, no devuelve un plan vacío que parezca sano", () => {
  const p = planDeCortes({ tarjetas: [T("roja")], hoy: "2026-12-01", hasta: "2026-10-01" });
  assert.equal(p.ok, false);
  assert.equal(p.motivo, "rango-invalido");
  assert.equal(p.resumen, null, "sin plan no hay resumen: un cero acá se leería como 'nada que pagar'");
});

// ─────────────────────────────────────────────────────────────────────────────
// VOCABULARIOS

test("todo motivo que el módulo puede emitir tiene glosa — un kebab suelto enseña a ignorar la línea", () => {
  for (const tabla of [MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_SIN_FECHA]) {
    for (const [k, v] of Object.entries(tabla)) assert.ok(v && v !== k, `${k} sin glosa`);
  }
  assert.equal(glosaDeMonto("diferido-no-medido"), MOTIVOS_DE_MONTO["diferido-no-medido"]);
  assert.equal(glosaDeCupo("no-cabe"), MOTIVOS_DE_CUPO["no-cabe"]);
  assert.equal(glosaSinFecha("prestamo-sin-dia-de-pago"), MOTIVOS_SIN_FECHA["prestamo-sin-dia-de-pago"]);
});

test("un motivo desconocido sale con su kebab, no en blanco", () => {
  assert.equal(glosaDeMonto("inventado"), "inventado");
});

test("este módulo NO decide ningún orden de pago: no toca la política de §estrategia-deuda", () => {
  // El orden vive en `ordenPayoff` (tarjetas.mjs) y su excepción en `excepcionPrioritaria`.
  // Acá sólo se ordena por FECHA, que es un hecho del calendario, no una estrategia.
  const p = planDeCortes({
    tarjetas: [T("tasa-alta", { pago: 25, saldo_centavos: 10000, tasa: "90" }), T("tasa-baja", { pago: 2, saldo_centavos: 10000, tasa: "10" })],
    hoy: "2026-09-22", hasta: "2026-10-31",
    diferidoPorEtiqueta: { "tasa-alta": medido(0), "tasa-baja": medido(0) },
  });
  assert.deepEqual(
    p.cortes.map((c) => [c.fecha, c.etiqueta]),
    [["2026-09-25", "tasa-alta"], ["2026-10-02", "tasa-baja"], ["2026-10-25", "tasa-alta"]],
    "manda la FECHA: la misma tarjeta sale antes y después de la otra, y la tasa no la mueve",
  );
});
