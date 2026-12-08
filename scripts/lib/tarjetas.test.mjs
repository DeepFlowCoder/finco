// Tests de tarjetas — calendario de corte/pago y orden de payoff.
// Fixtures SINTÉTICOS: etiquetas y saldos inventados. Ningún dato real.
//
// CONVENCIÓN DE SIGNO (SPEC-finanzas§signo-del-saldo): saldo > 0 = DEBÉS;
// saldo < 0 = TE DEBEN (saldo a favor). Hasta 2026-08-08 estos fixtures usaban la
// convención CONTRARIA (negativo = deuda) y nadie lo notó porque `Math.abs()` en
// utilizacion/ordenPayoff borraba el signo. Se invirtieron los 15 literales al declarar
// la convención. Si volvés a ver un `saldo_centavos: -N` representando una DEUDA acá,
// es el bug, no el fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diasEnMes, proximoDiaDelMes, diasEntre, utilizacion, tasaNumerica,
  cicloDeTarjeta, calendarioDePagos, ordenPayoff, compararOrdenes, ultimoDiaDelMesAntesDe,
  totalDeuda,
} from "./tarjetas.mjs";

const T = (etiqueta, o) => ({ etiqueta, saldo_centavos: 100000, limite_centavos: 500000, tasa: "36", corte: 10, pago: 28, ...o });

test("diasEnMes respeta bisiestos", () => {
  assert.equal(diasEnMes(2026, 2), 28);
  assert.equal(diasEnMes(2028, 2), 29);
  assert.equal(diasEnMes(2026, 4), 30);
  assert.equal(diasEnMes(2026, 12), 31);
});

test("proximoDiaDelMes: hoy mismo cuenta como próxima ocurrencia", () => {
  assert.equal(proximoDiaDelMes(15, "2026-08-15"), "2026-08-15");
  assert.equal(proximoDiaDelMes(20, "2026-08-15"), "2026-08-20");
  assert.equal(proximoDiaDelMes(5, "2026-08-15"), "2026-09-05");
});

test("proximoDiaDelMes cruza el año", () => {
  assert.equal(proximoDiaDelMes(5, "2026-12-20"), "2027-01-05");
});

test("día 31 en un mes de 30 se ancla al último día — NO se salta el vencimiento", () => {
  // El banco cobra igual; saltar el mes perdería el pago.
  assert.equal(proximoDiaDelMes(31, "2026-04-15"), "2026-04-30");
  assert.equal(proximoDiaDelMes(30, "2026-02-10"), "2026-02-28");
});

test("proximoDiaDelMes rechaza entradas imposibles en vez de adivinar", () => {
  assert.equal(proximoDiaDelMes(0, "2026-08-15"), null);
  assert.equal(proximoDiaDelMes(32, "2026-08-15"), null);
  assert.equal(proximoDiaDelMes(15, "ayer"), null);
});

test("diasEntre cuenta días calendario, cruzando mes y año", () => {
  assert.equal(diasEntre("2026-08-15", "2026-08-20"), 5);
  assert.equal(diasEntre("2026-08-28", "2026-09-02"), 5);
  assert.equal(diasEntre("2026-12-30", "2027-01-02"), 3);
});

test("utilizacion es % y NO inventa denominador si falta el límite", () => {
  assert.equal(utilizacion({ saldo_centavos: 25000, limite_centavos: 100000 }), 25);
  assert.equal(utilizacion({ saldo_centavos: 25000, limite_centavos: 0 }), null);
  assert.equal(utilizacion({ saldo_centavos: 25000 }), null);
});

test("ROJO — un SALDO A FAVOR no usa línea: utilización 0%, no abs()", () => {
  // Con el `Math.abs()` que había, esto devolvía 25: le calculaba uso de línea a una
  // tarjeta donde el banco te debe a vos. El abs no arreglaba nada, tapaba el signo.
  assert.equal(utilizacion({ saldo_centavos: -25000, limite_centavos: 100000 }), 0);
  assert.equal(utilizacion({ saldo_centavos: 0, limite_centavos: 100000 }), 0);
});

test("tasaNumerica tolera cómo está escrita la tasa en el modelo", () => {
  assert.equal(tasaNumerica("36"), 36);
  assert.equal(tasaNumerica("36%"), 36);
  assert.equal(tasaNumerica("36.5 %"), 36.5);
  assert.equal(tasaNumerica("36,5"), 36.5);
  assert.equal(tasaNumerica(null), null);
  assert.equal(tasaNumerica("sin dato"), null);
});

test("pago ya pasado este mes: el próximo cae el mes que viene", () => {
  // hoy 15, día de pago 5: el 5 de agosto ya pasó → el próximo es el 5 de septiembre.
  const c = cicloDeTarjeta(T("x", { corte: 20, pago: 5 }), "2026-08-15");
  assert.equal(c.proximoCorte, "2026-08-20");
  assert.equal(c.proximoPago, "2026-09-05");
});

test("REGRESIÓN — un pago inminente NO se atrasa un mes (corte 19 / pago 10)", () => {
  // Este es el patrón mexicano más común y el bug que tenía el calendario: la regla
  // "si pago <= corte, va al mes siguiente" mandaba este vencimiento a 2026-09-10 y
  // reportaba 33 días cuando faltaban 2. Un calendario que dice "no vence nada" dos
  // días antes de un vencimiento es peor que no tener calendario.
  const c = cicloDeTarjeta(T("x", { corte: 19, pago: 10 }), "2026-08-08");
  assert.equal(c.proximoPago, "2026-08-10");
  assert.equal(c.diasAPago, 2);
  assert.equal(c.proximoCorte, "2026-08-19");
  // y el pago del 10 de agosto liquida el corte del 19 de JULIO, no el del 19 de agosto
  assert.equal(c.corteQuePaga, "2026-07-19");
});

test("REGRESIÓN — el pago puede caer ANTES del próximo corte, y es correcto", () => {
  // hoy 20/08 (el corte del 19 ya pasó): el próximo corte es el 19/09, pero el pago del
  // corte de agosto vence el 10/09 — antes. Exigir pago > corte era una premisa falsa.
  const c = cicloDeTarjeta(T("x", { corte: 19, pago: 10 }), "2026-08-20");
  assert.equal(c.proximoCorte, "2026-09-19");
  assert.equal(c.proximoPago, "2026-09-10");
  assert.ok(c.proximoPago < c.proximoCorte);
  assert.equal(c.corteQuePaga, "2026-08-19");
});

test("REGRESIÓN — la alerta ve un pago a 1 día (corte 28 / pago 15)", () => {
  const cal = calendarioDePagos([T("x", { corte: 28, pago: 15 })], "2026-08-14", { alertaDias: 7 });
  assert.equal(cal.n_alerta, 1);
  assert.equal(cal.filas[0].diasAPago, 1);
});

test("ultimoDiaDelMesAntesDe: estricto, y respeta meses cortos", () => {
  assert.equal(ultimoDiaDelMesAntesDe(19, "2026-08-10"), "2026-07-19");
  assert.equal(ultimoDiaDelMesAntesDe(19, "2026-08-19"), "2026-07-19");   // estrictamente antes
  assert.equal(ultimoDiaDelMesAntesDe(19, "2026-08-20"), "2026-08-19");
  assert.equal(ultimoDiaDelMesAntesDe(31, "2026-03-05"), "2026-02-28");   // 2026 no es bisiesto
  assert.equal(ultimoDiaDelMesAntesDe(15, "2026-01-10"), "2025-12-15");   // cruza el año
  assert.equal(ultimoDiaDelMesAntesDe(15, "no-fecha"), null);
});

test("ciclo normal: pago después del corte dentro del mismo mes", () => {
  const c = cicloDeTarjeta(T("x", { corte: 10, pago: 28 }), "2026-08-05");
  assert.equal(c.proximoCorte, "2026-08-10");
  assert.equal(c.proximoPago, "2026-08-28");
  assert.equal(c.diasACorte, 5);
  assert.equal(c.diasAPago, 23);
});

test("el calendario ordena por urgencia de PAGO, no por nombre", () => {
  const cal = calendarioDePagos(
    [T("zeta", { pago: 12 }), T("alfa", { pago: 25 }), T("beta", { pago: 18 })],
    "2026-08-05",
  );
  assert.deepEqual(cal.filas.map((f) => f.etiqueta), ["zeta", "beta", "alfa"]);
});

test("la alerta marca sólo lo que vence dentro de la ventana", () => {
  // día de pago 8, hoy el 5: vence en 3 días. El otro, día 28: en 23.
  const cal = calendarioDePagos(
    [T("pronto", { corte: 1, pago: 8 }), T("lejos", { corte: 1, pago: 28 })],
    "2026-08-05", { alertaDias: 7 },
  );
  assert.equal(cal.n_alerta, 1);
  assert.equal(cal.filas[0].etiqueta, "pronto");
  assert.equal(cal.filas[0].alerta, true);
  assert.equal(cal.filas[1].alerta, false);
});

test("avalancha ordena por TASA descendente", () => {
  const r = ordenPayoff([T("baja", { tasa: "20" }), T("alta", { tasa: "60" }), T("media", { tasa: "40" })], []);
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["alta", "media", "baja"]);
});

test("bola de nieve ordena por SALDO ascendente", () => {
  const r = ordenPayoff(
    [T("grande", { saldo_centavos: 900000 }), T("chico", { saldo_centavos: 10000 }), T("medio", { saldo_centavos: 50000 })],
    [], "bola-de-nieve",
  );
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["chico", "medio", "grande"]);
});

test("POLÍTICA (enmienda de marca concreta) — la deuda MARCADA va PRIMERA, por encima de la tasa", () => {
  const prestamo = [{ etiqueta: "trabajo", monto_centavos: 5000000, tasa: "5", plazo: "120", prioritaria: 1 }];
  const r = ordenPayoff([T("tdc", { tasa: "60", saldo_centavos: 9000000 })], prestamo, "avalancha");
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["trabajo", "tdc"],
    "deuda con personas primero — no por el número, por la excepción declarada");
  assert.equal(r.excepcion.aplicada, true);
  assert.equal(r.excepcion.etiqueta, "trabajo");
});

test("la excepción manda en TODOS los métodos: gane avalancha o bola de nieve, la marcada abre la lista", () => {
  const prestamo = [{ etiqueta: "trabajo", monto_centavos: 99999999, tasa: "5", plazo: "120", prioritaria: 1 }];
  const tarjetas = [T("tdc", { tasa: "60", saldo_centavos: 100 })];
  for (const metodo of ["avalancha", "bola-de-nieve", "utilizacion"]) {
    const r = ordenPayoff(tarjetas, prestamo, metodo);
    assert.equal(r.filas[0].etiqueta, "trabajo", `${metodo}: la excepción está por encima del método`);
  }
});

test("el resto compite por tasa entre sí: detrás de la marcada, avalancha pura", () => {
  const prestamo = [{ etiqueta: "trabajo", monto_centavos: 5000000, tasa: "5", plazo: "120", prioritaria: 1 }];
  const r = ordenPayoff([T("baja", { tasa: "20" }), T("alta", { tasa: "60" })], prestamo, "avalancha");
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["trabajo", "alta", "baja"]);
});

test("SIN marca, un préstamo NO se prioriza por su tipo: compite por tasa como el resto", () => {
  // El defecto que esta entrega cierra: la excepción era `tipo === "prestamo"`, así que
  // CUALQUIER préstamo (aunque fuera comercial, con tasa baja) se colaba primero.
  const prestamos = [
    { etiqueta: "trabajo", monto_centavos: 1000, tasa: "5", plazo: "120" },
    { etiqueta: "otro", monto_centavos: 1000, tasa: "20", plazo: "120" },
  ];
  const r = ordenPayoff([T("tdc", { tasa: "60" })], prestamos, "avalancha");
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["tdc", "otro", "trabajo"], "sin marca, gana la tasa");
  assert.equal(r.excepcion.aplicada, false);
  assert.equal(r.excepcion.motivo, "ninguna-marcada");
});

test("GRUPOS POR TRAMO — la marcada y una tarjeta con la MISMA tasa NO comparten grupo", () => {
  // La excepción rompe la indiferencia entre tramos: no son intercambiables aunque
  // la tasa sea idéntica, así que compartir grupo sería una mentira.
  const prestamo = [{ etiqueta: "trabajo", monto_centavos: 1000, tasa: "40", plazo: "120", prioritaria: 1 }];
  const r = ordenPayoff([T("tdc", { tasa: "40" })], prestamo, "avalancha");
  const g = Object.fromEntries(r.filas.map((f) => [f.etiqueta, f.grupo_tasa]));
  assert.notEqual(g.trabajo, g.tdc, "misma tasa en tramos distintos: grupos distintos");
  assert.equal(r.empatadas, 0, "misma tasa en tramos distintos no es empate");
});

test("una tasa desconocida NO recibe una posición ventajosa inventada", () => {
  const r = ordenPayoff([T("sin", { tasa: null }), T("con", { tasa: "30" })], []);
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["con", "sin"]);
  assert.equal(r.sin_tasa, 1);
});

test("ordenPayoff rechaza un método desconocido en vez de caer a un default silencioso", () => {
  assert.deepEqual(ordenPayoff([T("x")], [], "corazonada"), { ok: false, motivo: "metodo-desconocido" });
});

test("compararOrdenes señala DÓNDE difieren los dos métodos — ahí está la decisión", () => {
  // 'chica' tiene saldo menor pero tasa menor: avalancha y bola de nieve la ubican distinto.
  const c = compararOrdenes([
    T("cara", { tasa: "60", saldo_centavos: 900000 }),
    T("chica", { tasa: "20", saldo_centavos: 10000 }),
  ], []);
  assert.equal(c.coinciden, false);
  assert.equal(c.n_difieren, 2);
  const cara = c.filas.find((f) => f.etiqueta === "cara");
  assert.equal(cara.pos_avalancha, 1);
  assert.equal(cara.pos_bola_de_nieve, 2);
});

test("cuando los dos métodos coinciden, se declara: no hay decisión que tomar", () => {
  const c = compararOrdenes([
    T("a", { tasa: "60", saldo_centavos: 10000 }),
    T("b", { tasa: "20", saldo_centavos: 900000 }),
  ], []);
  assert.equal(c.coinciden, true);
  assert.equal(c.n_difieren, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// Lo que destapó la primera corrida contra el modelo real.
// ─────────────────────────────────────────────────────────────────────────────
test("ROJO — una deuda con SALDO CERO se excluye del orden, no se corona #1", () => {
  // El bug: la bola de nieve ordena por saldo ascendente, así que un registro
  // placeholder en cero quedaba primero = "pagá primero lo que ya está pagado".
  const r = ordenPayoff(
    [T("fantasma", { saldo_centavos: 0, limite_centavos: 0, tasa: null }), T("real", { saldo_centavos: 50000 })],
    [], "bola-de-nieve",
  );
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["real"], "la de saldo cero no entra al orden");
  assert.deepEqual(r.excluidas, [{ etiqueta: "fantasma", tipo: "tarjeta", motivo: "sin-saldo" }]);
});

test("saldo cero se excluye también en avalancha", () => {
  const r = ordenPayoff([T("fantasma", { saldo_centavos: 0, tasa: null }), T("real", { tasa: "30" })], []);
  assert.equal(r.filas.length, 1);
  assert.equal(r.excluidas.length, 1);
});

test("GRUPOS DE TASA — tasas iguales caen en el mismo grupo", () => {
  const r = ordenPayoff([T("a", { tasa: "70" }), T("b", { tasa: "70" }), T("c", { tasa: "80" })], []);
  const g = Object.fromEntries(r.filas.map((f) => [f.etiqueta, f.grupo_tasa]));
  assert.equal(g.c, 1, "la tasa más alta es el grupo 1");
  assert.equal(g.a, 2);
  assert.equal(g.b, 2, "a y b comparten tasa ⇒ mismo grupo");
  assert.equal(r.empatadas, 2);
  assert.equal(r.grupos_de_tasa, 2);
});

test("EL ARREGLO — moverse DENTRO de un grupo de tasa NO es desacuerdo entre métodos", () => {
  // Cinco tarjetas a la misma tasa: la avalancha no tiene opinión entre ellas, así que
  // el reordenamiento de la bola de nieve es ruido de desempate, no una decisión.
  const mismas = ["a", "b", "c", "d", "e"].map((n, i) =>
    T(n, { tasa: "70", saldo_centavos: (5 - i) * 10000 }));
  const c = compararOrdenes(mismas, []);
  assert.ok(c.n_difieren > 0, "sí cambian de posición");
  assert.equal(c.n_difieren_real, 0, "pero NINGUNO cruza un grupo de tasa ⇒ cero desacuerdo real");
  assert.equal(c.empatadas, 5);
  assert.equal(c.grupos_de_tasa, 1);
});

test("un desacuerdo REAL sí se marca: cruza el grupo de tasa", () => {
  const c = compararOrdenes([
    T("cara-y-grande", { tasa: "80", saldo_centavos: 900000 }),
    T("barata-y-chica", { tasa: "20", saldo_centavos: 10000 }),
  ], []);
  assert.equal(c.n_difieren_real, 2, "acá las estrategias sí se contradicen");
  assert.equal(c.grupos_de_tasa, 2);
});

test("la marcada sigue PRIMERO aunque haya exclusiones y empates", () => {
  const r = ordenPayoff(
    [T("cero", { saldo_centavos: 0 }), T("x", { tasa: "70" }), T("y", { tasa: "70" })],
    [{ etiqueta: "trabajo", monto_centavos: 5000000, tasa: "16.5", plazo: "120", prioritaria: 1 }],
  );
  assert.equal(r.filas[0].etiqueta, "trabajo");
  assert.equal(r.filas[0].tipo, "prestamo");
});

// ── la excepción se MARCA: los dos casos degenerados hablan, no callan ──

test("MÁS DE UNA marcada: contradicción NOMBRADA, ok:false, no se elige ninguna", () => {
  const prestamos = [
    { etiqueta: "familiar", monto_centavos: 1000, tasa: "5", plazo: "120", prioritaria: 1 },
    { etiqueta: "otro", monto_centavos: 1000, tasa: "20", plazo: "120", prioritaria: 1 },
  ];
  const r = ordenPayoff([T("tdc", { tasa: "60" })], prestamos, "avalancha");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "excepcion-ambigua");
  assert.deepEqual(r.etiquetas, ["familiar", "otro"], "nombra las dos, no elige por alfabeto ni por nada");
});

test("NINGUNA marcada: no se aplica la excepción a nadie y se DICE (motivo ninguna-marcada)", () => {
  const r = ordenPayoff([T("tdc", { tasa: "60" })], [{ etiqueta: "trabajo", monto_centavos: 1000, tasa: "5", plazo: "120" }], "avalancha");
  assert.equal(r.ok, true);
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["tdc", "trabajo"], "sin marca, gana la tasa");
  assert.equal(r.excepcion.aplicada, false);
  assert.equal(r.excepcion.etiqueta, null);
  assert.equal(r.excepcion.motivo, "ninguna-marcada");
});

test("UNA marcada pero EXCLUIDA (saldada): no mueve nada y lo dice con motivo propio", () => {
  const r = ordenPayoff(
    [T("tdc", { tasa: "60" })],
    [{ etiqueta: "familiar", monto_centavos: 0, tasa: "5", plazo: "120", prioritaria: 1 }],
    "avalancha",
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["tdc"], "la marcada no está viva: no entra al orden");
  assert.equal(r.excepcion.aplicada, false);
  assert.equal(r.excepcion.etiqueta, "familiar");
  assert.equal(r.excepcion.motivo, "marcada-excluida");
});

test("compararOrdenes propaga la contradicción tal cual (ok:false + etiquetas)", () => {
  const prestamos = [
    { etiqueta: "familiar", monto_centavos: 1000, tasa: "5", plazo: "120", prioritaria: 1 },
    { etiqueta: "otro", monto_centavos: 1000, tasa: "20", plazo: "120", prioritaria: 1 },
  ];
  const c = compararOrdenes([T("tdc", { tasa: "60" })], prestamos);
  assert.equal(c.ok, false);
  assert.equal(c.motivo, "excepcion-ambigua");
  assert.deepEqual(c.etiquetas, ["familiar", "otro"]);
});

// ── totalDeuda — la primera salida del sistema donde el signo no se puede ignorar ──

test("ROJO — un SALDO A FAVOR no suma al total: sale aparte, no como deuda", () => {
  // El bug que esto atrapa: con abs(), la de saldo a favor sumaba como deuda y el total
  // salía inflado por el DOBLE de ese saldo (lo sumaba en vez de restarlo).
  const t = totalDeuda([
    T("debo-a", { saldo_centavos: 100000 }),
    T("debo-b", { saldo_centavos: 50000 }),
    T("me-deben", { saldo_centavos: -30000 }),
  ], []);
  assert.equal(t.deuda_centavos, 150000, "la deuda es sólo la suma de los positivos");
  assert.equal(t.a_favor_centavos, 30000, "el saldo a favor va aparte, en positivo");
  assert.equal(t.neto_centavos, 120000);
  assert.equal(t.n_deudas, 2);
  assert.equal(t.n_a_favor, 1);
});

test("un saldo en CERO no suma ni cuenta como deuda", () => {
  const t = totalDeuda([T("viva", { saldo_centavos: 80000 }), T("pagada", { saldo_centavos: 0 })], []);
  assert.equal(t.deuda_centavos, 80000);
  assert.equal(t.n_deudas, 1);
  assert.equal(t.n_en_cero, 1);
  assert.equal(t.completo, true);
});

test("el préstamo entra al total y se puede separar por tipo", () => {
  const t = totalDeuda([T("tdc", { saldo_centavos: 60000 })], [{ etiqueta: "prestamo", monto_centavos: 400000 }]);
  assert.equal(t.deuda_centavos, 460000);
  assert.equal(t.por_tipo.tarjeta, 60000);
  assert.equal(t.por_tipo.prestamo, 400000);
});

test("ROJO — un saldo AUSENTE no se asume cero: marca el total como INCOMPLETO", () => {
  // Asumir cero es la forma más silenciosa de subdeclarar una deuda. El total tiene que
  // decir que no sabe, no inventar un piso y presentarlo como el total.
  const t = totalDeuda([
    T("conocida", { saldo_centavos: 70000 }),
    T("sin-dato", { saldo_centavos: null }),
  ], []);
  assert.equal(t.completo, false);
  assert.equal(t.sin_dato.length, 1);
  assert.equal(t.sin_dato[0].etiqueta, "sin-dato");
  assert.equal(t.deuda_centavos, 70000, "lo conocido sigue sumando, pero es un PISO");
});

test("total de un modelo vacío es cero y COMPLETO — no null, no NaN", () => {
  const t = totalDeuda([], []);
  assert.equal(t.deuda_centavos, 0);
  assert.equal(t.a_favor_centavos, 0);
  assert.equal(t.neto_centavos, 0);
  assert.equal(t.completo, true);
});

test("ROJO — saldo a favor se excluye del orden con motivo PROPIO, distinto de saldo cero", () => {
  // "Ya la pagaste" y "te deben dinero" no son el mismo hecho. Si los dos caen en
  // `sin-saldo`, la superficie no puede decirle al titular cuál de los dos es.
  const r = ordenPayoff([
    T("viva", { saldo_centavos: 90000 }),
    T("pagada", { saldo_centavos: 0 }),
    T("a-favor", { saldo_centavos: -15000 }),
  ], [], "avalancha");
  assert.deepEqual(r.filas.map((f) => f.etiqueta), ["viva"], "ni la pagada ni la de saldo a favor se ordenan");
  const motivos = Object.fromEntries(r.excluidas.map((e) => [e.etiqueta, e.motivo]));
  assert.equal(motivos["pagada"], "sin-saldo");
  assert.equal(motivos["a-favor"], "saldo-a-favor");
});

test("ROJO — la bola de nieve NO corona una tarjeta con saldo a favor como #1", () => {
  // El saldo más chico primero: -15000 es el "más chico" de todos si entra al orden.
  // Sin la exclusión, el sistema recomendaría pagar primero la que no debe nada.
  const r = ordenPayoff([
    T("chica", { saldo_centavos: 20000 }),
    T("a-favor", { saldo_centavos: -15000 }),
  ], [], "bola-de-nieve");
  assert.equal(r.filas[0].etiqueta, "chica");
  assert.ok(!r.filas.some((f) => f.etiqueta === "a-favor"));
});
