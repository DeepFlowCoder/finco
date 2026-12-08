// Tests de escenarios-html — node:test, sin deps, fixtures SINTÉTICAS.
//
// El test que importa: ANTI-DERIVA. El HTML lleva un motor JS espejo de
// lib/escenarios-prestamo.mjs + lib/neto.mjs + lib/proyeccion.mjs; acá se EXTRAE
// ese script del HTML generado, se corre en node, y se compara resultado por
// resultado contra las libs reales. Si una lib cambia y el espejo no (o al
// revés), esto se pone rojo. Los DATOS FISCALES no se comparan: se hornean una
// sola vez desde lib/neto.mjs (no existe segunda copia que pueda derivar).

import { test } from "node:test";
import assert from "node:assert/strict";
import { generarHtml } from "./escenarios-html.mjs";
import { montoSugerido, escenarioPago, abonoParaSaldarEn, veredictoPagableEn } from "./escenarios-prestamo.mjs";
import { DATOS_FISCALES_2026, factorIntegracion, proporcionAnual, netoMensual, aguinaldoNeto } from "./neto.mjs";
import { armarEntradas, proyectar, extrasAguinaldoPareja, extrasDeAbonosExternos, abonosDeAguinaldo, armarPivot } from "./proyeccion.mjs";
import { mapaDeCobertura } from "./cobertura.mjs";
import { COMANDO_CARGAR, declararCobertura } from "./cobertura-declarada.mjs";

const MESES = [
  { periodo: "2026-08", centavos: 400_000, boda_n: 15 },
  { periodo: "2026-09", centavos: 43_000, boda_n: 0 },
  { periodo: "2026-10", centavos: 43_000, boda_n: 0 },
  { periodo: "2026-11", centavos: 43_000, boda_n: 0 },
  { periodo: "2026-12", centavos: 43_000, boda_n: 0 },
];
const INGRESO = {
  datosFiscales: DATOS_FISCALES_2026,
  factor: factorIntegracion({ diasAguinaldo: 30, diasVacaciones: 12, primaVacacionalPct: 25 }),
  inicioTrabajo: "2026-09-07",
  proporcionAguinaldo1erAnio: proporcionAnual("2026-09-07"),
};
const HTML = generarHtml({ mesesModelo: MESES, hoy: "2026-08-10", generadoEn: "2026-08-10", ingreso: INGRESO });

function motorDelHtml() {
  // el motor es el primer <script> SIN type (el de datos lleva type="application/json")
  const m = /<script>\n([\s\S]*?)<\/script>/.exec(HTML);
  assert.ok(m, "no encontré el <script> del motor en el HTML");
  const f = new Function(`${m[1]}; return MOTOR;`);
  return f();
}

test("GUARD generación: modelo vacío, mes malformado o SIN datos fiscales REVIENTA", () => {
  assert.throws(() => generarHtml({ mesesModelo: [], hoy: "2026-08-10", generadoEn: "2026-08-10", ingreso: INGRESO }));
  assert.throws(() => generarHtml({ mesesModelo: [{ periodo: "agosto", centavos: 1 }], hoy: "x", generadoEn: "x", ingreso: INGRESO }));
  assert.throws(() => generarHtml({ mesesModelo: MESES, hoy: "x", generadoEn: "x" }), "sin ingreso el neto sería $0 en silencio");
  assert.throws(() => generarHtml({ mesesModelo: MESES, hoy: "x", generadoEn: "x", ingreso: { ...INGRESO, factor: 0.5 } }));
  assert.throws(() => generarHtml({ mesesModelo: MESES, hoy: "x", generadoEn: "x", ingreso: { ...INGRESO, proporcionAguinaldo1erAnio: 0 } }));
});

test("SIN RED: el HTML no referencia nada externo (misma clase de garantía que el tablero)", () => {
  for (const patron of ["http://", "https://", "src=", "@import", "url(", "fetch(", "XMLHttpRequest", "<link", "<iframe"]) {
    assert.ok(!HTML.includes(patron), `el HTML contiene "${patron}" — dejó de ser local-only`);
  }
});

test("el HTML hornea el modelo, los datos fiscales con su vigencia, y el aviso de no compartir", () => {
  assert.ok(HTML.includes('"periodo":"2026-08"'), "los meses del modelo viajan como JSON");
  assert.ok(HTML.includes("15 pago(s) de boda"));
  assert.ok(HTML.includes('"tarifaMensual"'), "la tarifa ISR viaja horneada desde lib/neto.mjs");
  assert.ok(HTML.includes("2026-08-10"), "la fecha de verificación de tarifas viaja");
  assert.ok(/[Nn]o lo compartas/.test(HTML), "el aviso de privacidad tiene que estar DENTRO del archivo");
});

test("ANTI-DERIVA escenarioPago: el motor del HTML y la lib dan EXACTAMENTE lo mismo (incl. calendario)", () => {
  const MOTOR = motorDelHtml();
  const casos = [
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 },
    { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 },
    { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 10_000, inicioRepago: "2026-10", mesesCarencia: 0,
      abonos: [{ mes: "2027-01", centavos: 30_000 }] },
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 50_000, inicioRepago: "2026-10",
      abonos: [{ mes: "2028-01", centavos: 20_000 }] }, // abono que no hace falta
    { principalCentavos: 100_000, tasaAnualPct: 120, pagoCentavos: 9_000, inicioRepago: "2026-10" }, // no cubre interés
    { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 1_001, inicioRepago: "2026-10" }, // no cubre en 10 años
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10",
      abonos: [{ mes: "2026-09", centavos: 5_000 }] }, // abono antes del inicio
    { principalCentavos: 100_000, tasaAnualPct: 120, pagoCentavos: 10_050, inicioRepago: "2026-10" }, // 56 meses exactos
  ];
  for (const caso of casos) {
    const deLib = escenarioPago(caso);
    const deHtml = MOTOR.escenarioPago(caso);
    assert.deepEqual(deHtml, JSON.parse(JSON.stringify(deLib)),
      `deriva en el caso: ${JSON.stringify(caso)}`);
  }
});

test("ANTI-DERIVA montoSugerido: mismo desglose en lib y en HTML", () => {
  const MOTOR = motorDelHtml();
  const puente = [{ periodo: "2026-08", centavos: 400_000 }, { periodo: "2026-09", centavos: 43_000 }];
  const deLib = montoSugerido({ puente, vidaMensualCentavos: 12_000, efectivoCentavos: 78_000, colchonCentavos: 5_000 });
  const deHtml = MOTOR.montoSugerido(puente, 12_000, 78_000, 5_000);
  for (const campo of ["compromisosCentavos", "vidaCentavos", "brutoCentavos", "netoCentavos", "sobraEfectivo"]) {
    assert.deepEqual(deHtml[campo], deLib[campo], `deriva en montoSugerido.${campo}`);
  }
});

test("ANTI-DERIVA parseMonto: mismas reglas que restanteACentavos para lo que acepta y lo que no", async () => {
  const MOTOR = motorDelHtml();
  const { restanteACentavos } = await import("./boda-carga.mjs");
  for (const v of ["$1,500.00", " 800 ", "12000", "0", "por cotizar", "", "1.2.3"]) {
    assert.equal(MOTOR.parseMonto(v), restanteACentavos(v), `deriva parseando "${v}"`);
  }
});

test("ANTI-DERIVA netoMensual y aguinaldoNeto: el motor del HTML y lib/neto.mjs dan lo mismo", () => {
  const MOTOR = motorDelHtml();
  const D = DATOS_FISCALES_2026, f = INGRESO.factor;
  for (const bruto of [300_000, 2_500_000, 8_000_000, 15_000_000, 0]) {
    const deLib = netoMensual({ brutoCentavos: bruto, factor: f, datos: D });
    const deHtml = MOTOR.netoMensual({ brutoCentavos: bruto, factor: f, datos: D });
    assert.deepEqual(deHtml, JSON.parse(JSON.stringify(deLib)), `deriva en netoMensual(${bruto})`);
  }
  for (const caso of [
    { brutoMensualCentavos: 8_000_000, proporcion: 1 },
    { brutoMensualCentavos: 8_000_000, proporcion: INGRESO.proporcionAguinaldo1erAnio },
    { brutoMensualCentavos: 300_000, proporcion: 1 },
    { brutoMensualCentavos: 8_000_000, proporcion: 1.5 }, // inválida
  ]) {
    const deLib = aguinaldoNeto({ ...caso, datos: D });
    const deHtml = MOTOR.aguinaldoNeto({ ...caso, datos: D });
    assert.deepEqual(deHtml, JSON.parse(JSON.stringify(deLib)), `deriva en aguinaldoNeto(${JSON.stringify(caso)})`);
  }
});

test("ANTI-DERIVA armarEntradas y proyectar: el motor del HTML y lib/proyeccion.mjs dan lo mismo", () => {
  const MOTOR = motorDelHtml();
  const periodos = MESES.map((m) => m.periodo);
  const args = {
    periodos, netoTitularCentavos: 200_000, primerMesTitular: "2026-09", prorrateoPct: 80,
    netoParejaCentavos: 50_000, extras: [{ mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo" }],
  };
  const entLib = armarEntradas(args);
  const entHtml = MOTOR.armarEntradas(args);
  assert.deepEqual(entHtml, JSON.parse(JSON.stringify(entLib)), "deriva en armarEntradas");
  for (const malo of [
    { periodos, netoTitularCentavos: 200_000 }, // sin primer mes
    { periodos, prorrateoPct: 130 },
    { periodos, extras: [{ mes: "dic", centavos: 1 }] },
  ]) {
    assert.deepEqual(MOTOR.armarEntradas(malo), JSON.parse(JSON.stringify(armarEntradas(malo))), "deriva en guard de armarEntradas");
  }
  const proyArgs = {
    meses: MESES, cajaInicialCentavos: 300_000, entradasPorMes: entLib.porMes,
    vidaMensualCentavos: 60_000, cuotasPorMes: { "2026-11": 20_000, "2026-12": 20_000 },
  };
  const pLib = proyectar(proyArgs);
  const pHtml = MOTOR.proyectar(proyArgs);
  assert.deepEqual(pHtml, JSON.parse(JSON.stringify(pLib)), "deriva en proyectar");
  // el caso rojo: caja corta, sin entradas — el primer mes negativo tiene que coincidir
  const rojoArgs = { meses: MESES, cajaInicialCentavos: 100_000, entradasPorMes: {}, vidaMensualCentavos: 0, cuotasPorMes: {} };
  assert.deepEqual(MOTOR.proyectar(rojoArgs), JSON.parse(JSON.stringify(proyectar(rojoArgs))), "deriva en el caso rojo");
  assert.equal(MOTOR.proyectar(rojoArgs).primerMesNegativo, "2026-08", "agosto (pico 400k sintético) es el primer rojo");
});

test("ANTI-DERIVA §P1 abonoParaSaldarEn: el motor del HTML y la lib dan EXACTAMENTE lo mismo", () => {
  const MOTOR = motorDelHtml();
  const casos = [
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10", saldarMes: "2026-12" },
    { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 10_000, inicioRepago: "2026-10", mesesCarencia: 2, saldarMes: "2027-03" },
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 50_000, inicioRepago: "2026-10", saldarMes: "2027-06" }, // ya-cubierto
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10", saldarMes: "2026-09" }, // antes del inicio
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10", saldarMes: "2026/12" }, // malformado
    { principalCentavos: 100_000, tasaAnualPct: 0, pagoCentavos: 10_000, inicioRepago: "2026-10",
      abonos: [{ mes: "2026-11", centavos: 20_000 }], saldarMes: "2026-12" }, // con abono declarado previo
  ];
  for (const caso of casos) {
    assert.deepEqual(MOTOR.abonoParaSaldarEn(caso), JSON.parse(JSON.stringify(abonoParaSaldarEn(caso))),
      `deriva en §P1: ${JSON.stringify(caso)}`);
  }
});

test("ANTI-DERIVA §P2 veredictoPagableEn: mismo veredicto en lib y en HTML (SÍ, NO×2 restricciones)", () => {
  const MOTOR = motorDelHtml();
  const meses = [
    { periodo: "2026-10", centavos: 20_000 }, { periodo: "2026-11", centavos: 20_000 },
    { periodo: "2026-12", centavos: 20_000 }, { periodo: "2027-01", centavos: 20_000 },
  ];
  const entradas = {
    "2026-10": { centavos: 30_000, notas: [] }, "2026-11": { centavos: 30_000, notas: [] },
    "2026-12": { centavos: 90_000, notas: ["ag"] }, "2027-01": { centavos: 30_000, notas: [] },
  };
  const armar = (caja, ent, m, cuotas) => proyectar({ meses: m, cajaInicialCentavos: caja, entradasPorMes: ent, vidaMensualCentavos: 3_000, cuotasPorMes: cuotas });
  const cuotaSola = { "2026-10": 5_000, "2026-11": 5_000, "2026-12": 5_000 };
  const conAbono = { ...cuotaSola, "2026-12": 45_000 };
  const entTorcida = { ...entradas, "2026-12": { centavos: 20_000, notas: ["ag"] } };
  const mesesRojoPrevio = meses.map((x) => (x.periodo === "2026-11" ? { ...x, centavos: 200_000 } : x));
  const casos = [
    { proyConAbono: armar(50_000, entradas, meses, conAbono), proyConCuotaSola: armar(50_000, entradas, meses, cuotaSola), saldarMes: "2026-12" }, // SÍ
    { proyConAbono: armar(10_000, entTorcida, meses, conAbono), proyConCuotaSola: armar(10_000, entTorcida, meses, cuotaSola), saldarMes: "2026-12" }, // NO abono-excede-caja
    { proyConAbono: armar(50_000, entradas, mesesRojoPrevio, conAbono), proyConCuotaSola: armar(50_000, entradas, mesesRojoPrevio, cuotaSola), saldarMes: "2026-12" }, // NO caja-del-mes previo
    { proyConAbono: null, saldarMes: "2026-12" }, // guard
  ];
  for (const caso of casos) {
    assert.deepEqual(MOTOR.veredictoPagableEn(caso), JSON.parse(JSON.stringify(veredictoPagableEn(caso))),
      `deriva en §P2: ${JSON.stringify(caso.saldarMes)}`);
  }
});

test("ANTI-DERIVA §P3 extrasAguinaldoPareja: el motor del HTML y la lib dan lo mismo", () => {
  const MOTOR = motorDelHtml();
  for (const caso of [
    { periodos: ["2026-11", "2026-12", "2027-12"], netoCentavos: 45_000 },
    { periodos: ["2026-11", "2026-12"], netoCentavos: 0 }, // ausente
    { periodos: ["2026-12"], netoCentavos: -1 }, // inválido
  ]) {
    assert.deepEqual(MOTOR.extrasAguinaldoPareja(caso), JSON.parse(JSON.stringify(extrasAguinaldoPareja(caso))),
      `deriva en §P3: ${JSON.stringify(caso)}`);
  }
});

test("ANTI-DERIVA §P6 saldo_fin: el calendario del motor del HTML lleva saldo_fin idéntico a la lib", () => {
  const MOTOR = motorDelHtml();
  const caso = { principalCentavos: 100_000, tasaAnualPct: 12, pagoCentavos: 30_000, inicioRepago: "2026-10", mesesCarencia: 2 };
  const deLib = escenarioPago(caso), deHtml = MOTOR.escenarioPago(caso);
  assert.deepEqual(deHtml.calendario, JSON.parse(JSON.stringify(deLib.calendario)), "el calendario (con saldo_fin) no deriva");
  assert.ok(deHtml.calendario.every((f) => typeof f.saldo_fin_centavos === "number"), "saldo_fin presente en el espejo");
});

test("ANTI-DERIVA §P7 extrasDeAbonosExternos: el motor del HTML y la lib dan lo mismo", () => {
  const MOTOR = motorDelHtml();
  const caso = [
    { mes: "2026-11", centavos: 30_000, fuente: "externa" },
    { mes: "2026-12", centavos: 20_000, fuente: "caja" },
    { mes: "2027-01", centavos: 10_000 },
  ];
  assert.deepEqual(MOTOR.extrasDeAbonosExternos(caso), JSON.parse(JSON.stringify(extrasDeAbonosExternos(caso))), "deriva en §P7");
});

test("ANTI-DERIVA §P3-e2 abonosDeAguinaldo: el motor del HTML y la lib dan lo mismo (incl. guards)", () => {
  const MOTOR = motorDelHtml();
  const extras = [
    { mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo-titular ×33%" },
    { mes: "2026-12", centavos: 20_000, etiqueta: "aguinaldo-pareja" },
    { mes: "2027-12", centavos: 90_000, etiqueta: "aguinaldo-titular" },
  ];
  for (const caso of [
    { extras, pctTitular: 50, pctPareja: 25 },
    { extras, pctTitular: 0, pctPareja: 0 },
    { extras: [{ mes: "2026-12", centavos: 10, etiqueta: "aguinaldo-pareja" }], pctTitular: 50 }, // destino-sin-aguinaldo
    { extras, pctTitular: 120 }, // inválido
  ]) {
    assert.deepEqual(MOTOR.abonosDeAguinaldo(caso), JSON.parse(JSON.stringify(abonosDeAguinaldo(caso))), `deriva §P3-e2: ${JSON.stringify(caso.pctTitular)}`);
  }
});

test("ANTI-DERIVA §P8 armarPivot: el motor del HTML y la lib dan lo mismo (identidad (2) espejada)", () => {
  const MOTOR = motorDelHtml();
  const meses = [
    { periodo: "2026-11", centavos: 40_000, desglose: [{ etiqueta: "renta", centavos: 30_000 }, { etiqueta: "gimnasio", centavos: 10_000 }] },
    { periodo: "2026-12", centavos: 40_000, desglose: [{ etiqueta: "renta", centavos: 30_000 }, { etiqueta: "gimnasio", centavos: 10_000 }] },
  ];
  const ent = armarEntradas({ periodos: ["2026-11", "2026-12"], netoParejaCentavos: 50_000, extras: [{ mes: "2026-12", centavos: 30_000, etiqueta: "aguinaldo-pareja" }] });
  const arg = { meses, entradasPorMes: ent.porMes, vidaMensualCentavos: 3_000, cuotasPorMes: { "2026-11": 5_000, "2026-12": 5_000 }, cajaPorMes: { "2026-11": 1 }, saldoPorMes: { "2026-11": 2 } };
  assert.deepEqual(MOTOR.armarPivot(arg), JSON.parse(JSON.stringify(armarPivot(arg))), "deriva en §P8 armarPivot");
});

test("la UI de la proyección existe: campos nuevos y clase de fila roja presentes en el HTML", () => {
  for (const id of ["brutoTitular", "netoPareja", "prorrateo", "cuotaProy", "montoPedir", "saldarEn", "aguinaldoPareja"]) {
    assert.ok(HTML.includes(`id="${id}"`), `falta el campo ${id}`);
  }
  assert.ok(HTML.includes("tr.rojo"), "falta el estilo de fila roja (el mes donde se acaba el aire)");
  assert.ok(HTML.includes("primerMesNegativo"), "la UI no consulta el primer mes negativo");
});

test("§P1/§P2/§P3/§P4 la UI los invoca y los rotula (veredicto, saldar-en, aguinaldo pareja, aviso vida)", () => {
  assert.ok(HTML.includes("abonoParaSaldarEn"), "la UI no calcula el abono que salda (§P1)");
  assert.ok(HTML.includes("veredictoPagableEn"), "la UI no computa el veredicto pagable-en (§P2)");
  assert.ok(HTML.includes("pagable-en"), "la UI no rotula el veredicto (§P2)");
  assert.ok(HTML.includes("extrasAguinaldoPareja"), "la UI no arma el aguinaldo de la pareja (§P3)");
  assert.ok(HTML.includes("aguinaldo pareja: no contado"), "la UI no DECLARA el aguinaldo ausente (§P3)");
  assert.ok(HTML.includes("vida NO debe incluir estos"), "la UI no imprime el aviso anti-doble-conteo (§P4)");
});

test("§P6/§P7 la UI muestra la columna saldo y maneja la fuente del abono", () => {
  assert.ok(HTML.includes("<th>saldo</th>"), "la tabla de proyección no tiene columna saldo (§P6)");
  assert.ok(HTML.includes("saldoDeMes"), "la UI no calcula el saldo por mes (§P6)");
  assert.ok(HTML.includes("extrasDeAbonosExternos"), "la UI no arma el fondeo externo (§P7)");
  assert.ok(HTML.includes("fuente-de-abono-obligatoria"), "la UI no rechaza abono sin fuente (§P7)");
  assert.ok(HTML.includes("fuente-invalida"), "la UI no rechaza fuente desconocida (§P7)");
  assert.ok(HTML.includes("dinero que NO está en efectivo ni en entradas"), "la UI no lleva la leyenda de fuente (§P7)");
});

test("§P3-e2 la UI tiene los campos de % destinado y arma el abono automático de aguinaldos", () => {
  for (const id of ["pctTitular", "pctPareja"]) assert.ok(HTML.includes(`id="${id}"`), `falta el campo ${id}`);
  assert.ok(HTML.includes("abonosDeAguinaldo"), "la UI no computa el abono automático (§P3-e2)");
  assert.ok(HTML.includes("abono aguinaldos"), "la UI no imprime la COMPOSICIÓN del abono (jamás silencioso)");
  // etiqueta distinguida (enmienda 1): titular vs pareja, jamás 'aguinaldo' ambiguo
  assert.ok(HTML.includes("aguinaldo-titular"), "la UI no distingue aguinaldo-titular (§P3 enmienda 1)");
  assert.ok(HTML.includes("aguinaldo-pareja"), "la UI no distingue aguinaldo-pareja (§P3 enmienda 1)");
});

test("§P8 la UI tiene el pivot con fórmulas, y es ADITIVO (sabotaje d): tabla + veredicto INTACTOS", () => {
  assert.ok(HTML.includes("armarPivot"), "la UI no arma el pivot (§P8)");
  assert.ok(HTML.includes("Estado de resultados del ejercicio"), "falta el encabezado del pivot");
  // fórmulas declaradas (sabotaje c): presentes como texto fijo
  assert.ok(HTML.includes("flujo = \\u03a3entradas \\u2212 \\u03a3egresos"), "falta la fórmula del flujo");
  assert.ok(HTML.includes("neto ' + esc(DATOS.nombreTitular) + ' = bruto \\u2212 ISR \\u2212 IMSS"), "falta la fórmula del neto");
  assert.ok(HTML.includes("ENTRADAS por origen") && HTML.includes("EGRESOS") && HTML.includes("RESULTADO"), "faltan las secciones del pivot");
  // ADITIVIDAD (sabotaje d): la tabla mes-a-mes, el veredicto §P2 y campos existentes siguen presentes
  assert.ok(HTML.includes("Tu caja, mes a mes"), "la tabla mes-a-mes existente DESAPARECIÓ — el pivot reemplazó en vez de sumar (regresión)");
  assert.ok(HTML.includes("veredictoPagableEn") && HTML.includes("pagable-en"), "el veredicto §P2 desapareció tras el pivot");
  assert.ok(HTML.includes('id="saldarEn"') && HTML.includes('id="montoPedir"'), "campos existentes desaparecieron tras el pivot");
});

// ── COBERTURA: la proyección no habla de 24 meses de caja sin decir sobre cuánto sabe ──
//
// Esta página proyecta compromisos que salen del ledger, y el ledger sólo sabe de los estados
// que entraron. Sin tira, la proyección se lee como si los conociera todos.

const COB = declararCobertura({
  cobertura: mapaDeCobertura({
    archivos: [
      { cuenta: "banco-uno", periodo: "2025-11", sha: "s1", legible: "texto" },
      { cuenta: "banco-uno", periodo: "2026-01", sha: "s2", legible: "texto" },
    ],
    shasIngeridos: new Set(["s1"]),
    hasta: "2026-01",
  }),
});
const HTML_COB = generarHtml({ mesesModelo: MESES, hoy: "2026-08-10", generadoEn: "2026-08-10", ingreso: INGRESO, cobertura: COB });

test("la proyección DECLARA su cobertura, arriba y antes de la primera tabla", () => {
  assert.match(HTML_COB, /class="cob cob-parcial"/);
  assert.match(HTML_COB, /1 de 3 estados de cuenta/);
  assert.match(HTML_COB, /Sobre cuánto habla esta proyección/);
  assert.ok(HTML_COB.indexOf('class="cob ') < HTML_COB.indexOf("Lo que dice el modelo"),
    "la tira va antes de la tabla del modelo, no al pie");
  assert.ok(HTML_COB.includes(COMANDO_CARGAR), "la ruta a 'ya lo cargué' viaja en la página");
});

test("SIN cobertura la página NO se calla: declara ceguera", () => {
  assert.match(HTML, /class="cob cob-ciego"/);
  assert.match(HTML, /No puedo decir sobre cuántos documentos hablo/);
});

test("un mes sin documento se ve DISTINTO de uno cargado, y la leyenda lo dice", () => {
  assert.match(HTML_COB, /class="cob-mes e-cargado"/);
  assert.match(HTML_COB, /class="cob-mes e-falta"/);
  assert.match(HTML_COB, /falta el dato, no es un cero/);
});

test("un mes COMPROMETIDO en $0.00 se rotula como medición, no se deja como un cero mudo", () => {
  // Un cero medido ("el modelo miró y no hay compromisos") y un mes del que no se sabe nada
  // se veían igual: los dos, un cero. Acá el cero dice de dónde viene.
  const conCero = generarHtml({
    mesesModelo: [{ periodo: "2026-08", centavos: 0, boda_n: 0 }, ...MESES.slice(1)],
    hoy: "2026-08-10", generadoEn: "2026-08-10", ingreso: INGRESO, cobertura: COB,
  });
  assert.match(conCero, /sin compromisos registrados para ese mes/);
  // Y un mes con compromisos NO lleva ese rótulo.
  assert.ok(!/43,000\.00<\/td><td class="notas">sin compromisos/.test(conCero));
});

test("TELÉFONO: viewport declarado — sin eso Safari maqueta a 980px y encoge la calculadora", () => {
  assert.match(HTML, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
});

test("TELÉFONO: los campos miden 16px en pantalla angosta (menos, y iOS hace zoom al enfocar)", () => {
  assert.match(HTML, /@media \(max-width: 560px\)/);
  assert.match(HTML, /input, select \{ font-size: 16px;/);
  assert.match(HTML, /\.tabla-wrap, #resultado table \{ display: block; max-width: 100%; overflow-x: auto; \}/,
    "la tabla ancha necesita SU scroll: si scrollea el body, la página se lee como rota");
});

test("la tira de cobertura no rompe la garantía SIN RED", () => {
  for (const p of ["http://", "https://", "src=", "@import", "url(", "<link", "<iframe"]) {
    assert.ok(!HTML_COB.includes(p), `el HTML con tira contiene "${p}"`);
  }
});

test("restaurar() recupera lo tecleado con los ids viejos brutoTitular y pctTitular (localStorage ya guardado)", () => {
  const ui = /<script>\n([\s\S]*?)<\/script>/g;
  const scripts = [...HTML.matchAll(ui)].map((m) => m[1]);
  const pagina = scripts.find((x) => x.includes("function restaurar()"));
  assert.ok(pagina, "no encontré el script de la página");
  const campos = /var CAMPOS = \[[\s\S]*?\];/.exec(pagina)[0];
  const restaurar = /function restaurar\(\) \{[\s\S]*?\n\}/.exec(pagina)[0];
  const valores = {};
  const document = { getElementById: (id) => ({ set value(v) { valores[id] = v; } }) };
  const guardado = JSON.stringify({ vida: "12000", brutoTitular: "50000", pctTitular: "40", pctPareja: "10" });
  const localStorage = { getItem: () => guardado };
  new Function("document", "localStorage", `${campos}\n${restaurar}\nrestaurar();`)(document, localStorage);
  assert.deepEqual(valores, { vida: "12000", brutoTitular: "50000", pctTitular: "40", pctPareja: "10" });
});
