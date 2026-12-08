// Tests de proyeccion-registro — node:test, sin deps, fixtures SINTÉTICAS.
//
// EL NÚMERO FALSO A CAZAR es siempre el mismo, con tres caras:
//   (a) un CERO que se suma sin quejarse donde el registro no declaró nada ("gana cero");
//   (b) la MISMA persona contada DOS VECES (el fondo que ya estaba en su neto, el ingreso
//       tecleado que se suma encima del declarado, los vales restados a mano Y declarados);
//   (c) una DIFERENCIA INVENTADA entre quincenal y mensual — en un modelo de caja MENSUAL el
//       total del mes es idéntico, y si algún día alguien "arregla" eso, este archivo se pone
//       rojo. Lo que la quincena sí cambia está medido acá abajo, y es el PRIMER MES.
//
// Ni una cifra real: todos los montos son centinelas inventados y evidentes.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aguinaldosDeIngreso,
  armarIngresoHorneado,
  diasEnMes,
  efectoEnCajaDePrestacion,
  entradasDeIngreso,
  leyendaDeVida,
  mensualizarPrestacion,
  netoMensualDeIngreso,
  planDeRegistro,
  proporcionDelMesDeInicio,
  repartir,
} from "./proyeccion-registro.mjs";
import { armarEntradas, proyectar, abonosDeAguinaldo } from "./proyeccion.mjs";

const PERIODOS = ["2026-09", "2026-10", "2026-11", "2026-12", "2027-12"];
const totalDelMes = (extras, mes) => extras.filter((e) => e.mes === mes).reduce((a, b) => a + b.centavos, 0);

// ─── el prorrateo que se tecleaba de memoria ──────────────────────────────────

test("§C3 el prorrateo del primer mes se DERIVA de `inicio` — y da el 80 que se tecleaba", () => {
  assert.equal(proporcionDelMesDeInicio("2026-09-07"), 0.8, "24 de 30 días: el --prorrateo 80 no era magia");
  assert.equal(proporcionDelMesDeInicio("2026-09-01"), 1, "entrar el día 1 es el mes entero");
  assert.equal(proporcionDelMesDeInicio("2026-09-30"), 1 / 30);
  assert.equal(diasEnMes("2026-02"), 28);
  assert.equal(diasEnMes("2028-02"), 29, "año bisiesto: el mes NO se hardcodea a 28");
  assert.equal(proporcionDelMesDeInicio("2026-02-31"), null, "día que no existe en ese mes ⇒ no se inventa");
  assert.equal(proporcionDelMesDeInicio("ayer"), null);
  assert.equal(proporcionDelMesDeInicio(null), null);
});

test("repartir: Σ de las partes == el total EXACTO, aun con centavos impares", () => {
  assert.deepEqual(repartir(300_001, 2), [150_001, 150_000], "el resto va a la PRIMERA parte, por regla");
  assert.deepEqual(repartir(7, 3), [3, 2, 2]);
  assert.deepEqual(repartir(0, 2), [0, 0]);
  assert.equal(repartir(-1, 2), null);
  assert.equal(repartir(10, 0), null);
});

// ─── el monto: jamás un cero ──────────────────────────────────────────────────

test("§C1 el neto se resuelve por MODALIDAD declarada, no por quién es la persona", () => {
  const obs = netoMensualDeIngreso({ etiqueta: "b", modalidad: "observado", neto_centavos: 222_222 });
  assert.deepEqual(obs, { ok: true, centavos: 222_222, base: "neto-observado" });

  const mod = netoMensualDeIngreso({ etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, aguinaldo_dias: 30, dias_vacaciones: 12, prima_vacacional_pct: 25 });
  assert.equal(mod.ok, true);
  assert.equal(mod.base, "neto-derivado-del-bruto");
  assert.ok(mod.centavos > 0 && mod.centavos < 500_000, "el neto derivado es menor que el bruto");
});

test("SABOTAJE §C1: sin los tres insumos del factor el neto NIEGA nombrando cuáles — nunca 0", () => {
  const r = netoMensualDeIngreso({ etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, aguinaldo_dias: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "factor-sin-insumos");
  assert.deepEqual(r.faltan, ["dias_vacaciones", "prima_vacacional_pct"]);
  assert.equal(r.centavos, undefined, "un centavos:0 acá se sumaría sin quejarse");
});

test("SABOTAJE §C1: modalidad ausente o monto ausente ⇒ rechazo con motivo, jamás cero", () => {
  assert.equal(netoMensualDeIngreso({ etiqueta: "x" }).motivo, "modalidad-ausente");
  assert.equal(netoMensualDeIngreso({ etiqueta: "x", modalidad: "observado" }).motivo, "neto-ausente");
  assert.equal(netoMensualDeIngreso({ etiqueta: "x", modalidad: "modelo" }).motivo, "bruto-ausente");
});

// ─── LA MEDICIÓN QUE PIDE EL ENCARGO: quincenal vs mensual ────────────────────

test("§E1 quincena: el TOTAL del mes de régimen es IDÉNTICO a mensual (no se inventa una diferencia)", () => {
  const base = { etiqueta: "b", modalidad: "observado", neto_centavos: 300_001, inicio: "2026-09-01" };
  const q = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }, periodos: PERIODOS });
  const m = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "mensual", dia_pago: 25 }, periodos: PERIODOS });
  for (const p of PERIODOS) {
    assert.equal(totalDelMes(q.extras, p), totalDelMes(m.extras, p), `${p}: la periodicidad NO mueve el total mensual`);
    assert.equal(totalDelMes(q.extras, p), 300_001, "y el total es el neto declarado, al centavo (impar incluido)");
  }
});

test("§E1 quincena: lo que SÍ cambia en régimen es la FORMA — dos renglones con sus días", () => {
  const base = { etiqueta: "b", modalidad: "observado", neto_centavos: 300_001, inicio: "2026-09-01" };
  const q = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }, periodos: ["2026-10"] });
  const m = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "mensual", dia_pago: 25 }, periodos: ["2026-10"] });
  assert.deepEqual(q.extras.map((e) => e.etiqueta), ["neto b q1 (día 15)", "neto b q2 (día 30)"]);
  assert.deepEqual(m.extras.map((e) => e.etiqueta), ["neto b (día 25)"]);
  assert.deepEqual(q.extras.map((e) => e.centavos), [150_001, 150_000]);
  assert.equal(q.entradasPorMes, 2);
  assert.equal(m.entradasPorMes, 1);
});

test("§E1 quincena MEDIDA en CAJA: con el MISMO inicio, quincenal cobra su primer mes y mensual NO", () => {
  // Entra el día 26. Quincenal 15/30 ⇒ el día 30 todavía cae ⇒ cobra la parte prorrateada.
  // Mensual día 25 ⇒ su único día ya pasó ⇒ ese mes NO entra un peso.
  const base = { etiqueta: "b", modalidad: "observado", neto_centavos: 300_000, inicio: "2026-09-26" };
  const q = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }, periodos: PERIODOS });
  const m = entradasDeIngreso({ fila: { ...base, periodicidad_pago: "mensual", dia_pago: 25 }, periodos: PERIODOS });

  assert.equal(totalDelMes(q.extras, "2026-09"), 50_000, "5 de 30 días, en el único día que aún cae");
  assert.equal(totalDelMes(m.extras, "2026-09"), 0, "el día de pago quedó ANTES del ingreso: no cobra");
  assert.notEqual(totalDelMes(q.extras, "2026-09"), totalDelMes(m.extras, "2026-09"),
    "ésta es la diferencia de CAJA que la periodicidad declarada produce");
  assert.equal(totalDelMes(q.extras, "2026-10"), totalDelMes(m.extras, "2026-10"), "en régimen vuelven a ser iguales");
  assert.equal(q.extras.filter((e) => e.mes === "2026-09").length, 1, "sólo la quincena que cae");
  assert.ok(m.notas.some((n) => n.includes("NINGÚN día de pago cae")), "el mes sin cobro se DECLARA, no se calla");
  assert.ok(m.notas.some((n) => n.includes("no se arrastra")), "y se declara que lo devengado no se arrastra");
});

test("§E1 SABOTAJE: sin `periodicidad_pago` NO se supone mensual — una entrada sin día y la negativa impresa", () => {
  const fila = { etiqueta: "b", modalidad: "observado", neto_centavos: 100_000, dia_pago: 15 };
  const r = entradasDeIngreso({ fila, periodos: ["2026-10"] });
  assert.deepEqual(r.extras.map((e) => e.etiqueta), ["neto b"], "sin calendario no se inventa un día");
  assert.equal(r.entradasPorMes, 1);
  assert.ok(r.notas.some((n) => n.includes("NO declara cada cuándo le pagan")));
});

test("§C3 el prorrateo derivado se ANOTA, y el tecleado dice que pisa al registro", () => {
  const fila = { etiqueta: "a", modalidad: "observado", neto_centavos: 100_000, inicio: "2026-09-07", periodicidad_pago: "mensual", dia_pago: 25 };
  const derivado = entradasDeIngreso({ fila, periodos: ["2026-09", "2026-10"] });
  assert.equal(totalDelMes(derivado.extras, "2026-09"), 80_000, "80% derivado de inicio, no tecleado");
  assert.ok(derivado.notas.some((n) => n.includes("DERIVADO de inicio 2026-09-07")));

  const tecleado = entradasDeIngreso({ fila, periodos: ["2026-09", "2026-10"], prorrateoPct: 50 });
  assert.equal(totalDelMes(tecleado.extras, "2026-09"), 50_000);
  assert.ok(tecleado.notas.some((n) => n.includes("TECLEADO")), "un override que no se anuncia es una segunda fuente escondida");
  assert.equal(entradasDeIngreso({ fila, periodos: ["2026-09"], prorrateoPct: 130 }).ok, false);
});

test("§C3 un mes ANTERIOR al inicio no recibe nada (jamás un ingreso inventado hacia atrás)", () => {
  const fila = { etiqueta: "a", modalidad: "observado", neto_centavos: 100_000, inicio: "2026-11-01", periodicidad_pago: "mensual", dia_pago: 25 };
  const r = entradasDeIngreso({ fila, periodos: PERIODOS });
  assert.equal(totalDelMes(r.extras, "2026-09"), 0);
  assert.equal(totalDelMes(r.extras, "2026-10"), 0);
  assert.equal(totalDelMes(r.extras, "2026-11"), 100_000);
});

// ─── el aguinaldo, derivado del registro ──────────────────────────────────────

test("§C3 el aguinaldo se DERIVA del registro, con `aguinaldo_dias` explícito y prorrateo del 1er año", () => {
  const fila = { etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, aguinaldo_dias: 30, inicio: "2026-09-07" };
  const r = aguinaldosDeIngreso({ fila, periodos: PERIODOS });
  assert.deepEqual(r.extras.map((e) => e.mes), ["2026-12", "2027-12"]);
  assert.ok(r.extras[0].etiqueta.startsWith("aguinaldo-a ×"), "el primer año lleva su % en la etiqueta");
  assert.equal(r.extras[1].etiqueta, "aguinaldo-a", "los siguientes van completos");
  assert.ok(r.extras[0].centavos < r.extras[1].centavos, "prorrateado < completo");

  const mitad = aguinaldosDeIngreso({ fila: { ...fila, aguinaldo_dias: 15 }, periodos: ["2027-12"] });
  assert.ok(mitad.extras[0].centavos < r.extras[1].centavos, "15 días NO cobra lo mismo que 30 (la regla ya no es implícita)");
});

test("SABOTAJE §C3: sin `aguinaldo_dias` NO se asume 30 — no se cuenta y se dice por qué", () => {
  const r = aguinaldosDeIngreso({ fila: { etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, inicio: "2026-09-07" }, periodos: PERIODOS });
  assert.deepEqual(r.extras, []);
  assert.ok(r.notas.some((n) => n.includes("no declara aguinaldo_dias")));
});

test("§C3 el aguinaldo DECLARADO (override) manda y no se deriva nada; 0 ⇒ no contado, declarado", () => {
  const fila = { etiqueta: "b", modalidad: "observado", neto_centavos: 100_000 };
  const r = aguinaldosDeIngreso({ fila, periodos: PERIODOS, netoDeclaradoCentavos: 44_444 });
  assert.deepEqual(r.extras.map((e) => [e.mes, e.centavos, e.etiqueta]), [["2026-12", 44_444, "aguinaldo-b"], ["2027-12", 44_444, "aguinaldo-b"]]);
  const cero = aguinaldosDeIngreso({ fila, periodos: PERIODOS, netoDeclaradoCentavos: 0 });
  assert.deepEqual(cero.extras, []);
  assert.ok(cero.notas.some((n) => n.includes("sesgo conservador DECLARADO")));
});

// ─── la cadencia de una prestación: donde la quincena SÍ mueve el dinero ──────

test("§E2 mensualizar: `quincenal` vale el DOBLE que `mensual` — leerlo mensual lo parte a la mitad", () => {
  const base = { etiqueta: "f", tipo: "fondo_ahorro", monto_centavos: 11_111 };
  assert.equal(mensualizarPrestacion({ ...base, cadencia: "mensual" }).centavos, 11_111);
  assert.equal(mensualizarPrestacion({ ...base, cadencia: "quincenal" }).centavos, 22_222);
  assert.equal(mensualizarPrestacion({ ...base, cadencia: "quincenal" }).veces, 2);
});

test("SABOTAJE §E2: `anual` NO se reparte entre 12, y sin cadencia o sin monto NIEGA con nombre", () => {
  const base = { etiqueta: "f", tipo: "fondo_ahorro", monto_centavos: 12_000 };
  assert.equal(mensualizarPrestacion({ ...base, cadencia: "anual" }).motivo, "cadencia-anual-sin-mes");
  assert.equal(mensualizarPrestacion({ ...base, cadencia: "catorcenal" }).motivo, "cadencia-invalida");
  assert.equal(mensualizarPrestacion(base).motivo, "cadencia-no-declarada");
  assert.equal(mensualizarPrestacion({ etiqueta: "f", cadencia: "mensual", pct_propia: 6.5 }).motivo, "monto-no-declarado-solo-porcentajes");
  const unMes = mensualizarPrestacion({ ...base, cadencia: "2026-12" });
  assert.deepEqual([unMes.forma, unMes.mes, unMes.centavos], ["un-mes", "2026-12", 12_000]);
});

// ─── §C4: el fondo cuenta SIN doble conteo, y las DOS direcciones se afirman ──

const FONDO = { etiqueta: "fondo-b", titular: "b", tipo: "fondo_ahorro", clase_flujo: "transferencia-interna", monto_centavos: 11_111, cadencia: "quincenal", cuenta_destino: "ahorro", dispone_en: "12,01" };

test("§C4 `neto-ya-descuenta-aporte`: el aporte SUMA a entradas — omitirlo subestima el hogar", () => {
  const r = efectoEnCajaDePrestacion({ fila: { ...FONDO, base_neto: "neto-ya-descuenta-aporte" }, periodos: ["2026-10", "2026-11"] });
  assert.deepEqual(r.extras.map((e) => e.centavos), [22_222, 22_222], "quincenal ⇒ ×2 al mes");
  assert.equal(r.extras[0].etiqueta, "fondo-b (transf. interna)");
  assert.ok(r.notas.some((n) => n.includes("SUMA a entradas")));
});

test("§C4 `neto-incluye-aporte`: NO se suma nada — sumarlo sería el doble conteo (la otra dirección)", () => {
  const r = efectoEnCajaDePrestacion({ fila: { ...FONDO, base_neto: "neto-incluye-aporte" }, periodos: ["2026-10", "2026-11"] });
  assert.deepEqual(r.extras, []);
  assert.ok(r.notas.some((n) => n.includes("doble conteo")));
});

test("§C4 GUARD: sin `base_neto` el fondo NO se cuenta y la salida lo DICE", () => {
  const r = efectoEnCajaDePrestacion({ fila: FONDO, periodos: ["2026-10"] });
  assert.deepEqual(r.extras, []);
  assert.ok(r.notas.some((n) => n.includes("sin base_neto")));
});

test("§E2 una transferencia interna que NO es fondo de ahorro no entra a la caja, y lo dice", () => {
  const r = efectoEnCajaDePrestacion({ fila: { ...FONDO, tipo: "bono", base_neto: "neto-ya-descuenta-aporte" }, periodos: ["2026-10"] });
  assert.deepEqual(r.extras, []);
  assert.ok(r.notas.some((n) => n.includes("NO entra a la caja del mes")));
});

test("§E2 `latente` no cuenta y su nota lo declara (toda salida que la omita lo DICE)", () => {
  const r = efectoEnCajaDePrestacion({ fila: { ...FONDO, clase_flujo: "latente" }, periodos: ["2026-10"] });
  assert.deepEqual(r.extras, []);
  assert.ok(r.notas.some((n) => n.includes("latente, no contada")));
});

// ─── §C5: los vales bajan la vida, y NO se restan dos veces ──────────────────

const VALES = { etiqueta: "vales-b", titular: "b", tipo: "vales", clase_flujo: "reduce-vida", monto_centavos: 33_333, cadencia: "mensual", desde: "2026-10" };

test("§C5 vales desde octubre: septiembre INTACTO, octubre baja — los dos meses afirmados", () => {
  const r = efectoEnCajaDePrestacion({ fila: VALES, periodos: ["2026-09", "2026-10", "2026-11"] });
  assert.equal(r.reduccionPorMes["2026-09"], undefined, "antes de `desde` la vida no se toca");
  assert.equal(r.reduccionPorMes["2026-10"], 33_333);
  assert.equal(r.reduccionPorMes["2026-11"], 33_333);
  assert.deepEqual(r.extras, [], "reduce-vida NO es una entrada: eso sería contarlo dos veces");

  const meses = [{ periodo: "2026-09", centavos: 0 }, { periodo: "2026-10", centavos: 0 }];
  const p = proyectar({ meses, cajaInicialCentavos: 0, vidaMensualCentavos: 100_000, reduccionVidaPorMes: r.reduccionPorMes });
  assert.equal(p.filas[0].vidaCentavos, 100_000, "septiembre: vida entera");
  assert.equal(p.filas[1].vidaCentavos, 66_667, "octubre: vida efectiva");
  assert.equal(p.filas[1].vidaBaseCentavos, 100_000, "la derivación se conserva para poder IMPRIMIRLA");
  assert.equal(p.filas[1].vidaReduccionCentavos, 33_333);
});

test("SABOTAJE §C5: una reducción que se come la vida se RECHAZA (una vida negativa sería ingreso)", () => {
  const meses = [{ periodo: "2026-10", centavos: 0 }];
  const r = proyectar({ meses, cajaInicialCentavos: 0, vidaMensualCentavos: 10_000, reduccionVidaPorMes: { "2026-10": 10_001 } });
  assert.deepEqual(r, { ok: false, motivo: "reduccion-vida-excede-vida" });
  assert.equal(proyectar({ meses, cajaInicialCentavos: 0, vidaMensualCentavos: 10_000, reduccionVidaPorMes: { "2026-10": -1 } }).motivo, "reduccion-vida-invalida");
  assert.equal(proyectar({ meses, cajaInicialCentavos: 0, vidaMensualCentavos: 10_000, reduccionVidaPorMes: { "2026-10": 1.5 } }).motivo, "reduccion-vida-invalida");
});

test("§C5 SABOTAJE de forma: `desde` sin forma de mes ⇒ NO se resta desde un mes inventado", () => {
  const r = efectoEnCajaDePrestacion({ fila: { ...VALES, desde: "octubre" }, periodos: ["2026-10"] });
  assert.deepEqual(r.reduccionPorMes, {});
  assert.ok(r.notas.some((n) => n.includes("jamás desde un mes inventado")));
});

test("§C5 la leyenda ORDENA no restar a mano (la instrucción vieja invitaba al doble descuento)", () => {
  const con = leyendaDeVida({ vidaMensualCentavos: 100_000, reduccionVidaPorMes: { "2026-10": 33_333 } });
  assert.ok(con.includes("NO restes esto a mano"));
  assert.ok(!/\$/.test(con), "leak-safe por default: sin --montos no sale un peso");
  assert.ok(/\$/.test(leyendaDeVida({ vidaMensualCentavos: 100_000, reduccionVidaPorMes: { "2026-10": 33_333 }, montos: true })));
  assert.ok(leyendaDeVida({ vidaMensualCentavos: 100_000 }).includes("sin prestaciones reduce-vida"));
});

// ─── el plan completo, y el anti-doble-conteo del override ────────────────────

const INGRESO_B = { etiqueta: "b", modalidad: "observado", neto_centavos: 300_000, periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30, inicio: "2026-01-01", pct_destinado_aguinaldo: 50, bruto_centavos: 400_000, aguinaldo_dias: 15 };

test("§C3 planDeRegistro: el registro entero llega al motor, y cada omisión trae su nota", () => {
  const plan = planDeRegistro({
    ingresos: [INGRESO_B],
    prestaciones: [{ ...FONDO, base_neto: "neto-ya-descuenta-aporte" }, VALES, { ...FONDO, etiqueta: "otro", clase_flujo: "latente" }],
    periodos: ["2026-10", "2026-12"],
  });
  assert.equal(plan.contados.ingresos, 1);
  assert.equal(plan.contados.prestaciones, 2, "el fondo y los vales cambian algo; la latente no");
  assert.equal(totalDelMes(plan.extras, "2026-10"), 300_000 + 22_222, "neto + aporte del fondo (§C4)");
  assert.deepEqual(plan.reduccionVidaPorMes, { "2026-10": 33_333, "2026-12": 33_333 });
  assert.deepEqual(plan.pctPorEtiqueta, { b: 50 }, "el % del abono automático sale del REGISTRO");
  assert.ok(plan.notas.some((n) => n.includes("latente, no contada")), "lo omitido se declara");
  assert.equal(plan.extras.every((e) => e.clase && (e.clase === "prestacion" || e.duena === "b")), true);
});

test("§C3 el abono automático se ata a la ETIQUETA del registro, no a dos strings horneadas", () => {
  const plan = planDeRegistro({ ingresos: [INGRESO_B], periodos: ["2026-12"] });
  const ab = abonosDeAguinaldo({ extras: plan.extras, pctPorEtiqueta: plan.pctPorEtiqueta });
  assert.equal(ab.ok, true);
  assert.equal(ab.abonos.length, 1);
  assert.equal(ab.abonos[0].mes, "2026-12");
  assert.deepEqual(Object.keys(ab.abonos[0].composicion.porDueno), ["b"]);
  // Y el aguinaldo de `b` NO se contabiliza además por el camino viejo `aguinaldo-pareja`:
  assert.equal(ab.abonos[0].composicion.parejaCentavos, 0);
});

test("SABOTAJE §C3: un % destinado sobre un aguinaldo que NO existe ⇒ destino-sin-aguinaldo", () => {
  const r = abonosDeAguinaldo({ extras: [], pctPorEtiqueta: { b: 50 } });
  assert.deepEqual(r, { ok: false, motivo: "destino-sin-aguinaldo", etiqueta: "b" });
  assert.equal(abonosDeAguinaldo({ extras: [], pctPorEtiqueta: { b: 101 } }).motivo, "pct-de-b-invalido");
});

test("SABOTAJE anti-doble-conteo: el mismo aguinaldo NO entra por el camino viejo y por el nuevo", () => {
  const extras = [{ mes: "2026-12", centavos: 100_000, etiqueta: "aguinaldo-pareja" }];
  const soloViejo = abonosDeAguinaldo({ extras, pctPareja: 50 });
  assert.equal(soloViejo.abonos[0].centavos, 50_000);
  const soloNuevo = abonosDeAguinaldo({ extras, pctPorEtiqueta: { pareja: 50 } });
  assert.equal(soloNuevo.abonos[0].centavos, 50_000, "mismo resultado por el carril del registro");
  const ambos = abonosDeAguinaldo({ extras, pctPareja: 50, pctPorEtiqueta: { pareja: 50 } });
  assert.deepEqual(ambos, { ok: false, motivo: "destino-sin-aguinaldo" }, "dos fuentes del mismo % se RECHAZAN, no se suman");
});

test("§C3 un override TECLEADO reemplaza al declarado y se ANOTA — nunca se suma encima", () => {
  const plan = planDeRegistro({ ingresos: [INGRESO_B], periodos: ["2026-10"], overrides: { b: { netoCentavos: 111_111 } } });
  assert.equal(totalDelMes(plan.extras, "2026-10"), 111_111, "el tecleado MANDA, y el declarado NO se suma aparte");
  assert.ok(plan.notas.some((n) => n.includes("TECLEADO ≠ declarado")));
});

test("§C3 registro VACÍO: se declara ausente y no se fabrica ninguna entrada", () => {
  const plan = planDeRegistro({ ingresos: [], prestaciones: [], periodos: ["2026-10"] });
  assert.deepEqual(plan.extras, []);
  assert.equal(plan.contados.ingresos, 0);
  assert.ok(plan.notas.some((n) => n.includes("perfil laboral: NO registrado")));
});

test("§C3 un ingreso que no se pudo contar aparece en `sinContar`, no desaparece", () => {
  const plan = planDeRegistro({ ingresos: [{ etiqueta: "roto", modalidad: "modelo" }], periodos: ["2026-10"] });
  assert.deepEqual(plan.sinContar, [{ etiqueta: "roto", motivo: "bruto-ausente" }]);
  assert.deepEqual(plan.extras, []);
});

test("INVARIANTE §P8: el plan entra a armarEntradas y Σ desglose == centavos, mes a mes", () => {
  const plan = planDeRegistro({
    ingresos: [{ ...INGRESO_B, neto_centavos: 300_001 }],
    prestaciones: [{ ...FONDO, base_neto: "neto-ya-descuenta-aporte" }],
    periodos: ["2026-10", "2026-11"],
  });
  const ent = armarEntradas({ periodos: ["2026-10", "2026-11"], extras: plan.extras });
  assert.equal(ent.ok, true);
  for (const p of ["2026-10", "2026-11"]) {
    const suma = ent.porMes[p].desglose.reduce((a, d) => a + d.centavos, 0);
    assert.equal(suma, ent.porMes[p].centavos, `${p}: Σ desglose == centavos`);
    assert.equal(ent.porMes[p].centavos, 300_001 + 22_222);
  }
});

// ─── §C1: el objeto horneado del HTML ────────────────────────────────────────

test("§C1 armarIngresoHorneado deriva factor, inicio y prorrateo del aguinaldo DEL REGISTRO", () => {
  const r = armarIngresoHorneado({ ingresos: [{ etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, aguinaldo_dias: 30, dias_vacaciones: 12, prima_vacacional_pct: 25, inicio: "2026-09-07" }] });
  assert.equal(r.ausente, false);
  assert.equal(r.inicioTrabajo, "2026-09-07");
  assert.equal(r.aguinaldoDias, 30);
  assert.ok(r.factor > 1 && r.factor < 1.2);
  assert.ok(r.proporcionAguinaldo1erAnio > 0 && r.proporcionAguinaldo1erAnio < 1);
});

test("§C1 SABOTAJE: cambiar `inicio` en el registro CAMBIA la proporción del aguinaldo", () => {
  const base = { etiqueta: "a", modalidad: "modelo", bruto_centavos: 500_000, aguinaldo_dias: 30, dias_vacaciones: 12, prima_vacacional_pct: 25 };
  const sep = armarIngresoHorneado({ ingresos: [{ ...base, inicio: "2026-09-07" }] });
  const mar = armarIngresoHorneado({ ingresos: [{ ...base, inicio: "2026-03-01" }] });
  assert.notEqual(sep.proporcionAguinaldo1erAnio, mar.proporcionAguinaldo1erAnio,
    "si no cambiara, la fecha seguiría horneada en alguna parte");
  assert.ok(mar.proporcionAguinaldo1erAnio > sep.proporcionAguinaldo1erAnio);
});

test("§C1 registro ausente o incompleto ⇒ ausente:true con motivo, y la nota nombra qué falta", () => {
  const vacio = armarIngresoHorneado({ ingresos: [] });
  assert.equal(vacio.ausente, true);
  assert.equal(vacio.motivo, "ingreso-no-registrado");
  assert.equal(vacio.factor, null, "jamás un factor horneado de otra persona");
  assert.ok(vacio.nota.includes("NO registrado"));

  // Los dos silencios se distinguen: "no registraste nada" pide una acción; "sólo hay
  // observados" NO pide ninguna, y confundirlos manda a registrar algo que ya está.
  const soloObservado = armarIngresoHorneado({ ingresos: [{ etiqueta: "b", modalidad: "observado", neto_centavos: 1 }] });
  assert.equal(soloObservado.motivo, "sin-ingreso-modelo");
  assert.ok(soloObservado.nota.includes("nada que corregir"));

  const incompleto = armarIngresoHorneado({ ingresos: [{ etiqueta: "a", modalidad: "modelo", bruto_centavos: 1, aguinaldo_dias: 30 }] });
  assert.equal(incompleto.motivo, "perfil-incompleto");
  assert.deepEqual(incompleto.faltan, ["dias_vacaciones", "prima_vacacional_pct", "inicio"]);
  assert.ok(incompleto.nota.includes("--dias-vacaciones"), "la nota imprime la BANDERA, no el nombre del campo");
  assert.ok(incompleto.nota.includes("--prima-pct"));
});
