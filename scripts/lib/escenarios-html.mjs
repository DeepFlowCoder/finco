// escenarios-html — la calculadora del préstamo + PROYECCIÓN MES A MES, HTML LOCAL.
//
// POR QUÉ EXISTE: al titular le resulta incómodo iterar parámetros por CLI (dicho
// explícitamente 2026-08-10). Sheets/Forms duplicarían el cálculo en la nube y
// divergirían del modelo; esto sigue el precedente del TABLERO: HTML en `output/`
// (gitignored), cifras adentro, aviso adentro, cero red.
//
// CONTRATO PROPIO (distinto del tablero): este archivo SÍ lleva <script> inline,
// porque su punto es calcular en vivo. No hereda la garantía "sin script" del
// tablero (esa la protege su propio test); la garantía de ESTE es "sin RED":
// ninguna referencia externa — se verifica con test igual que el tablero.
//
// ANTI-DERIVA: el motor JS embebido es un ESPEJO de lib/escenarios-prestamo.mjs,
// lib/neto.mjs y lib/proyeccion.mjs. Un espejo se desalinea en silencio, así que
// hay un test que extrae el <script>, lo corre en node y compara resultado por
// resultado contra las libs reales. Los DATOS FISCALES no se espejan: se hornean
// UNA vez desde lib/neto.mjs y ambos lados los reciben como argumento — una tabla
// que existe una sola vez no puede derivar.
//
// LA PROYECCIÓN (pedido del titular, diseño aprobado 2026-08-10): tabla mes |
// entradas | comprometido | vida | cuota | flujo | CAJA ACUMULADA sobre 24 meses
// del modelo. caja0 = efectivo + préstamo. El mes en ROJO = ahí se acaba el aire.
// El neto del titular es MODELO (se calibra contra el primer recibo, 25-sep); el de
// la pareja es OBSERVADO (esperando el form de nómina).
//
// Los valores que el titular teclea persisten en localStorage DEL NAVEGADOR — locales
// a su Mac, nunca viajan.

import { CSS_COBERTURA, bannerCobertura, declararCobertura } from "./cobertura-declarada.mjs";

/** Los meses del modelo se hornean como JSON. Sólo forma esperada:
 *  mesesModelo: [{periodo:"YYYY-MM", centavos:int, boda_n:int}] (24 meses)
 *  ingreso: salida de `armarIngresoHorneado` (SPEC-PL§C1) — o `{ausente:true, motivo, nota}`
 *  registro: {extras, reduccionVidaPorMes, pctPorEtiqueta, notas, overrides} (SPEC-PL§C3/§C4/§C5) */
export function generarHtml({ mesesModelo = [], hoy, generadoEn, ingreso, etiquetasPermanentes = [], registro = null, cobertura = null, nombreTitular = "titular", nombrePareja = "pareja" }) {
  // La COBERTURA (ya declarada por el CLI, que es quien puede leer el disco). Esta página
  // proyecta 24 meses de caja sobre compromisos que salen del ledger, y el ledger sólo sabe de
  // los estados que entraron. Sin esta tira, la proyección se lee como si los conociera todos.
  // `cobertura` ausente NO es "no dibujar la tira": es la tira de CEGUERA — el silencio es el
  // defecto que esto cierra, no el caso base.
  const declCobertura = cobertura || declararCobertura({});
  if (!Array.isArray(mesesModelo) || mesesModelo.length === 0) {
    throw new Error("generarHtml: mesesModelo vacío — el HTML mentiría un puente de $0");
  }
  // Implements: SPEC-DP§P4 — las etiquetas de los permanentes se HORNEAN (derivadas del modelo,
  // no hardcodeadas). Leak-safe: sólo strings de etiqueta. Forma inesperada revienta antes.
  if (!Array.isArray(etiquetasPermanentes) || etiquetasPermanentes.some((e) => typeof e !== "string")) {
    throw new Error("generarHtml: etiquetasPermanentes debe ser array de strings");
  }
  for (const m of mesesModelo) {
    if (!/^\d{4}-\d{2}$/.test(String(m.periodo)) || !Number.isInteger(m.centavos)) {
      throw new Error("generarHtml: mes del modelo malformado");
    }
  }
  if (!ingreso || !Array.isArray(ingreso.datosFiscales?.tarifaMensual) || ingreso.datosFiscales.tarifaMensual.length === 0) {
    throw new Error("generarHtml: falta ingreso.datosFiscales — la proyección calcularía netos de $0");
  }
  // Implements: SPEC-PL§C1 — un perfil laboral AUSENTE ya no revienta la generación: el HTML sale
  // igual y DECLARA la ausencia en la página. Reventar acá dejaba al capitán sin calculadora justo
  // cuando el registro está vacío, que es cuando más falta le hace ver qué le falta declarar. Lo
  // que sí sigue reventando es un perfil PRESENTE con forma imposible (factor < 1, proporción
  // fuera de (0,1]): eso no es una ausencia, es un dato corrupto que produciría netos falsos.
  const perfilAusente = ingreso.ausente === true || ingreso.factor == null;
  if (!perfilAusente) {
    if (!Number.isFinite(ingreso.factor) || ingreso.factor < 1) throw new Error("generarHtml: ingreso.factor inválido");
    if (!Number.isFinite(ingreso.proporcionAguinaldo1erAnio) || ingreso.proporcionAguinaldo1erAnio <= 0 || ingreso.proporcionAguinaldo1erAnio > 1) {
      throw new Error("generarHtml: proporcionAguinaldo1erAnio inválida");
    }
  }
  const REGISTRO = registro || { extras: [], reduccionVidaPorMes: {}, pctPorEtiqueta: {}, notas: [], contados: { ingresos: 0, prestaciones: 0 }, overrides: { brutoTitular: null, netoPareja: null } };
  const DATOS = JSON.stringify({ mesesModelo, hoy, generadoEn, ingreso, etiquetasPermanentes, registro: REGISTRO, nombreTitular, nombrePareja }).replaceAll("<", "\\u003c");

  // ── el motor espejo (SIN backticks ni ${} — vive dentro de un template literal) ──
  const MOTOR = [
    "var MOTOR = {};",
    "MOTOR.mesSiguiente = function (p) {",
    "  var a = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5, 7), 10);",
    "  return m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0');",
    "};",
    "MOTOR.sumarMeses = function (p, n) { var x = String(p).slice(0, 7); for (var i = 0; i < n; i++) x = MOTOR.mesSiguiente(x); return x; };",
    "MOTOR.mesesEntre = function (a, b) {",
    "  var aa = parseInt(a.slice(0, 4), 10), am = parseInt(a.slice(5, 7), 10);",
    "  var ba = parseInt(b.slice(0, 4), 10), bm = parseInt(b.slice(5, 7), 10);",
    "  return (ba - aa) * 12 + (bm - am);",
    "};",
    "MOTOR.parseMonto = function (raw) {",
    "  var s = String(raw == null ? '' : raw).replace(/[$\\s]/g, '');",
    "  if (s === '') return null;",
    "  if (!/^-?(?:\\d{1,3}(?:,\\d{3})*|\\d+)(?:\\.\\d{1,2})?$/.test(s)) return null;",
    "  var n = Number(s.replace(/,/g, ''));",
    "  if (!isFinite(n) || n < 0) return null;",
    "  return Math.round(n * 100);",
    "};",
    "MOTOR.montoSugerido = function (puente, vida, efectivo, colchon) {",
    "  var comp = 0; for (var i = 0; i < puente.length; i++) comp += puente[i].centavos;",
    "  var vidaTot = vida * puente.length;",
    "  var bruto = comp + vidaTot + colchon;",
    "  var neto = Math.max(0, bruto - efectivo);",
    "  return { compromisosCentavos: comp, vidaCentavos: vidaTot, colchonCentavos: colchon,",
    "           brutoCentavos: bruto, efectivoCentavos: efectivo, netoCentavos: neto,",
    "           sobraEfectivo: bruto <= efectivo };",
    "};",
    "MOTOR.escenarioPago = function (o) {",
    "  var principal = o.principalCentavos, pago = o.pagoCentavos, carencia = o.mesesCarencia || 0;",
    "  var abonos = o.abonos || [];",
    "  if (!(principal > 0)) return { ok: false, motivo: 'principal-invalido' };",
    "  if (!(pago > 0)) return { ok: false, motivo: 'pago-invalido' };",
    "  var tasa = Number(o.tasaAnualPct || 0);",
    "  if (!isFinite(tasa) || tasa < 0) return { ok: false, motivo: 'tasa-invalida' };",
    "  var i = tasa / 100 / 12;",
    "  var porMes = {};",
    "  for (var k = 0; k < abonos.length; k++) {",
    "    var ab = abonos[k];",
    "    if (!ab || !/^\\d{4}-\\d{2}$/.test(String(ab.mes)) || !(ab.centavos > 0)) return { ok: false, motivo: 'abono-invalido' };",
    "    if (MOTOR.mesesEntre(o.inicioRepago, ab.mes) < 0) return { ok: false, motivo: 'abono-antes-del-inicio' };",
    "    porMes[ab.mes] = (porMes[ab.mes] || 0) + ab.centavos;",
    "  }",
    "  var saldo = principal;",
    "  for (var c = 0; c < carencia; c++) saldo = Math.round(saldo * (1 + i));",
    "  var saldoAlPrimerPago = saldo;",
    "  if (i > 0 && pago <= Math.round(saldo * i)) return { ok: false, motivo: 'pago-no-cubre-interes', interesMensualCentavos: Math.round(saldo * i) };",
    "  var meses = 0, pagado = 0, abonado = 0, usados = {};",
    "  var calendario = [];",
    "  while (saldo > 0 && meses < 120) {",
    "    var mesActual = MOTOR.sumarMeses(o.inicioRepago, meses);",
    "    saldo = Math.round(saldo * (1 + i));",
    "    var p2 = Math.min(pago, saldo);",
    "    saldo -= p2; pagado += p2;",
    "    var aplicadoAbono = 0;",
    "    var abMes = porMes[mesActual];",
    "    if (abMes && saldo > 0) {",
    "      aplicadoAbono = Math.min(abMes, saldo);",
    "      saldo -= aplicadoAbono; pagado += aplicadoAbono; abonado += aplicadoAbono; usados[mesActual] = true;",
    "    }",
    "    calendario.push({ mes: mesActual, centavos: p2 + aplicadoAbono, saldo_fin_centavos: saldo });", // SPEC-DP§P6
    "    meses++;",
    "  }",
    "  if (saldo > 0) return { ok: false, motivo: 'no-cubre-en-10-anos' };",
    "  var noUsados = 0; for (var mm in porMes) if (!usados[mm]) noUsados++;",
    "  return { ok: true, meses: meses, fechaFin: MOTOR.sumarMeses(o.inicioRepago, meses - 1),",
    "           saldoAlPrimerPago: saldoAlPrimerPago, interesTotalCentavos: pagado - principal,",
    "           pagadoTotalCentavos: pagado, abonadoCentavos: abonado, abonosNoUsados: noUsados,",
    "           calendario: calendario };",
    "};",
    "MOTOR.esEntero = function (v) { return typeof v === 'number' && isFinite(v) && Math.round(v) === v; };",
    "MOTOR.isrMensual = function (g, datos) {",
    "  if (!MOTOR.esEntero(g)) throw new Error('isrMensual: gravable no entero');",
    "  if (g <= 0) return 0;",
    "  var t = datos.tarifaMensual, r = t[0];",
    "  for (var k = 0; k < t.length; k++) { if (t[k].limInfCentavos <= g) r = t[k]; else break; }",
    "  return r.cuotaFijaCentavos + Math.round((g - r.limInfCentavos) * r.tasaPct / 100);",
    "};",
    "MOTOR.subsidioAplicado = function (g, isr, datos) {",
    "  if (g > datos.subsidioTopeGravableCentavos) return 0;",
    "  return Math.min(isr, datos.subsidioMensualCentavos);",
    "};",
    "MOTOR.imssObreroMensual = function (bruto, factor, datos) {",
    "  if (!MOTOR.esEntero(bruto) || bruto < 0) throw new Error('imssObreroMensual: bruto inválido');",
    "  if (!isFinite(factor) || factor < 1) throw new Error('imssObreroMensual: factor inválido (≥ 1)');",
    "  var c = datos.imssObrero;",
    "  var sbcDiario = Math.min(Math.round((bruto / 30.4) * factor), c.topeSbcUmas * datos.umaDiariaCentavos);",
    "  var sbcMensual = Math.round(sbcDiario * 30.4);",
    "  var excedente = Math.max(0, sbcMensual - Math.round(c.excedenteDesdeUmas * datos.umaDiariaCentavos * 30.4));",
    "  return Math.round(sbcMensual * c.pctSobreSbc / 100) + Math.round(excedente * c.pctExcedente3Uma / 100);",
    "};",
    "MOTOR.netoMensual = function (o) {",
    "  if (!MOTOR.esEntero(o.brutoCentavos) || o.brutoCentavos <= 0) return { ok: false, motivo: 'bruto-invalido' };",
    "  var isr = MOTOR.isrMensual(o.brutoCentavos, o.datos);",
    "  var subsidio = MOTOR.subsidioAplicado(o.brutoCentavos, isr, o.datos);",
    "  var imss = MOTOR.imssObreroMensual(o.brutoCentavos, o.factor, o.datos);",
    "  return { ok: true, brutoCentavos: o.brutoCentavos, isrCentavos: isr, subsidioCentavos: subsidio,",
    "           imssCentavos: imss, netoCentavos: o.brutoCentavos - (isr - subsidio) - imss };",
    "};",
    // SPEC-PL§C3 — `diasAguinaldo`: la regla "1 bruto mensual" deja de estar implícita (30 días =
    // un bruto). El default 30 mantiene idéntico el camino tecleado; el registro pasa el suyo.
    "MOTOR.aguinaldoNeto = function (o) {",
    "  var diasAg = o.diasAguinaldo == null ? 30 : o.diasAguinaldo;",
    "  if (!MOTOR.esEntero(o.brutoMensualCentavos) || o.brutoMensualCentavos <= 0) return { ok: false, motivo: 'bruto-invalido' };",
    "  if (!isFinite(o.proporcion) || o.proporcion <= 0 || o.proporcion > 1) return { ok: false, motivo: 'proporcion-invalida' };",
    "  if (!isFinite(diasAg) || diasAg <= 0) return { ok: false, motivo: 'dias-aguinaldo-invalido' };",
    "  var brutoAg = Math.round(o.brutoMensualCentavos * (diasAg / 30) * o.proporcion);",
    "  var exento = Math.min(brutoAg, o.datos.exencionAguinaldoUmasDiarias * o.datos.umaDiariaCentavos);",
    "  var gravable = brutoAg - exento;",
    "  var isrExtra = MOTOR.isrMensual(o.brutoMensualCentavos + gravable, o.datos) - MOTOR.isrMensual(o.brutoMensualCentavos, o.datos);",
    "  return { ok: true, brutoCentavos: brutoAg, exentoCentavos: exento, gravableCentavos: gravable,",
    "           isrCentavos: isrExtra, netoCentavos: brutoAg - isrExtra };",
    "};",
    "MOTOR.armarEntradas = function (o) {",
    "  var periodos = o.periodos || [], netoTitular = o.netoTitularCentavos || 0, netoPareja = o.netoParejaCentavos || 0;",
    "  var prorrateo = o.prorrateoPct == null ? 100 : o.prorrateoPct, extras = o.extras || [], nombre = o.nombreTitular || 'titular', nombreP = o.nombrePareja || 'pareja';",
    "  var claves = { netoTitularCentavos: netoTitular, netoParejaCentavos: netoPareja };",
    "  for (var k in claves) if (!MOTOR.esEntero(claves[k]) || claves[k] < 0) return { ok: false, motivo: k + '-invalido' };",
    "  if (!isFinite(prorrateo) || prorrateo < 0 || prorrateo > 100) return { ok: false, motivo: 'prorrateo-invalido' };",
    "  if (netoTitular > 0 && !/^\\d{4}-\\d{2}$/.test(String(o.primerMesTitular))) return { ok: false, motivo: 'primer-mes-invalido' };",
    "  var porMes = {};",
    "  for (var i = 0; i < periodos.length; i++) porMes[periodos[i]] = { centavos: 0, notas: [], desglose: [] };", // SPEC-DP§P8
    "  function sumaEnt(p, etiqueta, c) { porMes[p].centavos += c; porMes[p].desglose.push({ etiqueta: etiqueta, centavos: c }); }",
    "  for (var j = 0; j < periodos.length; j++) {",
    "    var p = periodos[j];",
    "    if (netoPareja > 0) { sumaEnt(p, 'neto ' + nombreP, netoPareja); porMes[p].notas.push(nombreP); }",
    "    if (netoTitular > 0 && p >= o.primerMesTitular) {",
    "      var primero = p === o.primerMesTitular;",
    "      var c = primero ? Math.round(netoTitular * prorrateo / 100) : netoTitular;",
    "      sumaEnt(p, primero ? 'neto ' + nombre + ' ×' + prorrateo + '%' : 'neto ' + nombre, c);",
    "      porMes[p].notas.push(primero ? nombre + ' ×' + prorrateo + '%' : nombre);",
    "    }",
    "  }",
    "  for (var e = 0; e < extras.length; e++) {",
    "    var x = extras[e];",
    "    if (!x || !/^\\d{4}-\\d{2}$/.test(String(x.mes)) || !MOTOR.esEntero(x.centavos) || x.centavos < 0) return { ok: false, motivo: 'extra-invalido' };",
    "    if (porMes[x.mes]) { var ver = String(x.etiqueta || 'extra').replace(/^aguinaldo-titular/, 'aguinaldo-' + nombre).replace(/^aguinaldo-pareja$/, 'aguinaldo-' + nombreP); sumaEnt(x.mes, ver, x.centavos); porMes[x.mes].notas.push(ver); }",
    "  }",
    "  return { ok: true, porMes: porMes };",
    "};",
    // Implements: SPEC-PL§C5 — vida efectiva por mes = vida declarada − reducción de las
    // prestaciones reduce-vida registradas. La fila conserva la derivación entera para poder
    // IMPRIMIRLA; una reducción que se come la vida se RECHAZA (vida negativa = hogar que gana
    // por existir). Sin `reduccionVidaPorMes` la salida es idéntica al centavo a la de antes.
    "MOTOR.proyectar = function (o) {",
    "  var meses = o.meses || [], entradasPorMes = o.entradasPorMes || {}, cuotasPorMes = o.cuotasPorMes || {};",
    "  var reduccionVidaPorMes = o.reduccionVidaPorMes || {};",
    "  if (!meses.length) return { ok: false, motivo: 'meses-vacios' };",
    "  if (!MOTOR.esEntero(o.cajaInicialCentavos)) return { ok: false, motivo: 'caja-inicial-invalida' };",
    "  if (!MOTOR.esEntero(o.vidaMensualCentavos) || o.vidaMensualCentavos < 0) return { ok: false, motivo: 'vida-invalida' };",
    "  var filas = [], caja = o.cajaInicialCentavos, primerMesNegativo = null;",
    "  for (var i = 0; i < meses.length; i++) {",
    "    var m = meses[i];",
    "    if (!/^\\d{4}-\\d{2}$/.test(String(m.periodo)) || !MOTOR.esEntero(m.centavos)) return { ok: false, motivo: 'mes-malformado' };",
    "    var ent = entradasPorMes[m.periodo];",
    "    var entradas = ent ? ent.centavos : 0;",
    "    var cuota = cuotasPorMes[m.periodo] || 0;",
    "    var reduccion = reduccionVidaPorMes[m.periodo] || 0;",
    "    if (!MOTOR.esEntero(entradas) || !MOTOR.esEntero(cuota) || cuota < 0) return { ok: false, motivo: 'mes-malformado' };",
    "    if (!MOTOR.esEntero(reduccion) || reduccion < 0) return { ok: false, motivo: 'reduccion-vida-invalida' };",
    "    if (reduccion > o.vidaMensualCentavos) return { ok: false, motivo: 'reduccion-vida-excede-vida' };",
    "    var vida = o.vidaMensualCentavos - reduccion;",
    "    var flujo = entradas - m.centavos - vida - cuota;",
    "    caja += flujo;",
    "    if (caja < 0 && primerMesNegativo === null) primerMesNegativo = m.periodo;",
    "    filas.push({ periodo: m.periodo, entradasCentavos: entradas, notas: ent ? ent.notas : [],",
    "                 comprometidoCentavos: m.centavos, vidaCentavos: vida,",
    "                 vidaBaseCentavos: o.vidaMensualCentavos, vidaReduccionCentavos: reduccion,",
    "                 cuotaCentavos: cuota, flujoCentavos: flujo, cajaCentavos: caja });",
    "  }",
    "  return { ok: true, filas: filas, primerMesNegativo: primerMesNegativo, cajaFinalCentavos: caja };",
    "};",
    // Implements: SPEC-DP§P1 — espejo de abonoParaSaldarEn (misma recurrencia que escenarioPago).
    "MOTOR.abonoParaSaldarEn = function (o) {",
    "  var principal = o.principalCentavos, pago = o.pagoCentavos, carencia = o.mesesCarencia || 0;",
    "  var abonos = o.abonos || [];",
    "  if (!(principal > 0)) return { ok: false, motivo: 'principal-invalido' };",
    "  if (!(pago > 0)) return { ok: false, motivo: 'pago-invalido' };",
    "  if (!(carencia >= 0)) return { ok: false, motivo: 'carencia-invalida' };",
    "  var tasa = Number(o.tasaAnualPct || 0);",
    "  if (!isFinite(tasa) || tasa < 0) return { ok: false, motivo: 'tasa-invalida' };",
    "  if (!/^\\d{4}-\\d{2}$/.test(String(o.inicioRepago))) return { ok: false, motivo: 'inicio-invalido' };",
    "  if (!/^\\d{4}-\\d{2}$/.test(String(o.saldarMes))) return { ok: false, motivo: 'saldar-mes-malformado' };",
    "  if (MOTOR.mesesEntre(o.inicioRepago, o.saldarMes) < 0) return { ok: false, motivo: 'saldar-antes-del-inicio' };",
    "  var i = tasa / 100 / 12;",
    "  var porMes = {};",
    "  for (var k = 0; k < abonos.length; k++) {",
    "    var ab = abonos[k];",
    "    if (!ab || !/^\\d{4}-\\d{2}$/.test(String(ab.mes)) || !(ab.centavos > 0)) return { ok: false, motivo: 'abono-invalido' };",
    "    if (MOTOR.mesesEntre(o.inicioRepago, ab.mes) < 0) return { ok: false, motivo: 'abono-antes-del-inicio' };",
    "    porMes[ab.mes] = (porMes[ab.mes] || 0) + ab.centavos;",
    "  }",
    "  var saldo = principal;",
    "  for (var c = 0; c < carencia; c++) saldo = Math.round(saldo * (1 + i));",
    "  var objetivo = MOTOR.mesesEntre(o.inicioRepago, o.saldarMes);",
    "  var mesRealSaldado = null;",
    "  for (var m = 0; m <= objetivo && saldo > 0; m++) {",
    "    var mesActual = MOTOR.sumarMeses(o.inicioRepago, m);",
    "    saldo = Math.round(saldo * (1 + i));",
    "    saldo -= Math.min(pago, saldo);",
    "    var abMes = porMes[mesActual];",
    "    if (abMes && saldo > 0) saldo -= Math.min(abMes, saldo);",
    "    if (saldo <= 0) { mesRealSaldado = mesActual; break; }",
    "  }",
    "  if (saldo <= 0) return { ok: true, saldarMes: o.saldarMes, abonoCentavos: 0, existe: false, yaCubierto: true, mesRealSaldado: mesRealSaldado };",
    "  return { ok: true, saldarMes: o.saldarMes, abonoCentavos: saldo, existe: true, yaCubierto: false, mesRealSaldado: o.saldarMes };",
    "};",
    // Implements: SPEC-DP§P2 — espejo de veredictoPagableEn.
    "MOTOR.veredictoPagableEn = function (o) {",
    "  var pa = o.proyConAbono;",
    "  if (!pa || pa.ok !== true || !Array.isArray(pa.filas)) return { ok: false, motivo: 'proyeccion-invalida' };",
    "  if (!/^\\d{4}-\\d{2}$/.test(String(o.saldarMes))) return { ok: false, motivo: 'saldar-mes-malformado' };",
    "  var primerRojo = pa.primerMesNegativo;",
    "  if (primerRojo === null) return { ok: true, pagable: true, saldarMes: o.saldarMes };",
    "  var restriccion = 'caja-del-mes', j;",
    "  if (MOTOR.mesesEntre(primerRojo, o.saldarMes) === 0) {",
    "    var conM = null, sinM = null;",
    "    for (j = 0; j < pa.filas.length; j++) if (pa.filas[j].periodo === o.saldarMes) { conM = pa.filas[j]; break; }",
    "    var pcs = o.proyConCuotaSola;",
    "    if (pcs && pcs.ok === true) for (j = 0; j < pcs.filas.length; j++) if (pcs.filas[j].periodo === o.saldarMes) { sinM = pcs.filas[j]; break; }",
    "    if (conM && conM.cajaCentavos < 0 && sinM && sinM.cajaCentavos >= 0) restriccion = 'abono-excede-caja';",
    "  }",
    "  return { ok: true, pagable: false, saldarMes: o.saldarMes, primerRojo: primerRojo, restriccion: restriccion };",
    "};",
    // Implements: SPEC-DP§P3 — espejo de extrasAguinaldoPareja.
    "MOTOR.extrasAguinaldoPareja = function (o) {",
    "  var periodos = o.periodos || [], neto = o.netoCentavos || 0;",
    "  if (!MOTOR.esEntero(neto) || neto < 0) return [];",
    "  if (neto === 0) return [];",
    "  var out = [];",
    "  for (var i = 0; i < periodos.length; i++) if (/^\\d{4}-12$/.test(String(periodos[i]))) out.push({ mes: periodos[i], centavos: neto, etiqueta: 'aguinaldo-pareja' });",
    "  return out;",
    "};",
    // Implements: SPEC-DP§P7 — espejo de extrasDeAbonosExternos.
    "MOTOR.extrasDeAbonosExternos = function (abonos) {",
    "  abonos = abonos || []; var out = [];",
    "  for (var i = 0; i < abonos.length; i++) {",
    "    var a = abonos[i];",
    "    if (!a || a.fuente !== 'externa') continue;",
    "    if (!/^\\d{4}-\\d{2}$/.test(String(a.mes)) || !MOTOR.esEntero(a.centavos) || a.centavos <= 0) continue;",
    "    out.push({ mes: a.mes, centavos: a.centavos, etiqueta: 'abono-fondeo-externo' });",
    "  }",
    "  return out;",
    "};",
    // Implements: SPEC-DP§P3 enmienda 2 — espejo de abonosDeAguinaldo.
    // SPEC-PL§C3 — `pctPorEtiqueta` cruza contra `aguinaldo-<etiqueta>`: los dueños salen del
    // registro, no de dos strings horneadas. Un extra reclamado por ahí NO vuelve a entrar por el
    // camino viejo (sería el mismo aguinaldo sumado dos veces).
    "MOTOR.abonosDeAguinaldo = function (o) {",
    "  o = o || {}; var pctR = o.pctTitular || 0, pctP = o.pctPareja || 0, extras = o.extras || [];",
    "  var pctPorEtiqueta = o.pctPorEtiqueta || {};",
    "  var claves = { pctTitular: pctR, pctPareja: pctP };",
    "  for (var k in claves) { var v = claves[k]; if (!isFinite(v) || v < 0 || v > 100) return { ok: false, motivo: k + '-invalido' }; }",
    "  for (var ke in pctPorEtiqueta) { var vv = pctPorEtiqueta[ke]; if (!isFinite(vv) || vv < 0 || vv > 100) return { ok: false, motivo: 'pct-de-' + ke + '-invalido' }; }",
    "  var etiquetas = Object.keys(pctPorEtiqueta);",
    "  var titular = {}, pareja = {}, porEtiqueta = {}, hayR = false, hayP = false;",
    "  function reclamada(et) {",
    "    for (var z = 0; z < etiquetas.length; z++) { var ex = 'aguinaldo-' + etiquetas[z]; if (et === ex || et.indexOf(ex + ' \\u00d7') === 0) return true; }",
    "    return false;",
    "  }",
    "  for (var i = 0; i < extras.length; i++) {",
    "    var e = extras[i];",
    "    if (!e || !/^\\d{4}-\\d{2}$/.test(String(e.mes)) || !MOTOR.esEntero(e.centavos)) continue;",
    "    var et = String(e.etiqueta || '');",
    "    if (reclamada(et)) {",
    "      for (var y = 0; y < etiquetas.length; y++) {",
    "        var ex2 = 'aguinaldo-' + etiquetas[y];",
    "        if (et === ex2 || et.indexOf(ex2 + ' \\u00d7') === 0) {",
    "          if (!porEtiqueta[etiquetas[y]]) porEtiqueta[etiquetas[y]] = {};",
    "          porEtiqueta[etiquetas[y]][e.mes] = (porEtiqueta[etiquetas[y]][e.mes] || 0) + e.centavos;",
    "        }",
    "      }",
    "      continue;",
    "    }",
    "    if (et.indexOf('aguinaldo-titular') === 0) { titular[e.mes] = (titular[e.mes] || 0) + e.centavos; hayR = true; }",
    "    else if (et === 'aguinaldo-pareja') { pareja[e.mes] = (pareja[e.mes] || 0) + e.centavos; hayP = true; }",
    "  }",
    "  if (pctR > 0 && !hayR) return { ok: false, motivo: 'destino-sin-aguinaldo' };",
    "  if (pctP > 0 && !hayP) return { ok: false, motivo: 'destino-sin-aguinaldo' };",
    "  for (var w = 0; w < etiquetas.length; w++) {",
    "    if (pctPorEtiqueta[etiquetas[w]] > 0 && !porEtiqueta[etiquetas[w]]) return { ok: false, motivo: 'destino-sin-aguinaldo', etiqueta: etiquetas[w] };",
    "  }",
    "  var mm = {}; for (var m1 in titular) mm[m1] = 1; for (var m2 in pareja) mm[m2] = 1;",
    "  for (var q = 0; q < etiquetas.length; q++) { var pm = porEtiqueta[etiquetas[q]] || {}; for (var m3 in pm) mm[m3] = 1; }",
    "  var keys = Object.keys(mm).sort(); var abonos = [];",
    "  for (var j = 0; j < keys.length; j++) {",
    "    var mes = keys[j];",
    "    var rc = Math.round((titular[mes] || 0) * pctR / 100), pc = Math.round((pareja[mes] || 0) * pctP / 100);",
    "    var porDueno = {}, deRegistro = 0, hayDueno = false;",
    "    for (var t = 0; t < etiquetas.length; t++) {",
    "      var cc = Math.round(((porEtiqueta[etiquetas[t]] || {})[mes] || 0) * pctPorEtiqueta[etiquetas[t]] / 100);",
    "      if (cc > 0) { porDueno[etiquetas[t]] = cc; deRegistro += cc; hayDueno = true; }",
    "    }",
    "    var total = rc + pc + deRegistro;",
    "    if (total > 0) {",
    "      var comp = { pctTitular: pctR, pctPareja: pctP, titularCentavos: rc, parejaCentavos: pc };",
    "      if (hayDueno) comp.porDueno = porDueno;",
    "      abonos.push({ mes: mes, centavos: total, fuente: 'caja', composicion: comp });",
    "    }",
    "  }",
    "  return { ok: true, abonos: abonos };",
    "};",
    // Implements: SPEC-DP§P8 — espejo de armarPivot.
    "MOTOR.armarPivot = function (o) {",
    "  o = o || {}; var meses = o.meses || [], entradasPorMes = o.entradasPorMes || {};",
    "  var vida = o.vidaMensualCentavos || 0, cuotas = o.cuotasPorMes || {}, cajaPorMes = o.cajaPorMes || {}, saldoPorMes = o.saldoPorMes || {};",
    "  if (!meses.length) return { ok: false, motivo: 'meses-vacios' };",
    "  var periodos = []; for (var i = 0; i < meses.length; i++) periodos.push(meses[i].periodo);",
    "  function pivotar(pares) {",
    "    var orden = [], mapa = {};",
    "    for (var k = 0; k < pares.length; k++) {",
    "      var pr = pares[k];",
    "      if (!(pr.clave in mapa)) { mapa[pr.clave] = {}; orden.push(pr.clave); }",
    "      mapa[pr.clave][pr.mes] = (mapa[pr.clave][pr.mes] || 0) + pr.centavos;",
    "    }",
    "    return orden.map(function (c) { return { etiqueta: c, porMes: mapa[c] }; });",
    "  }",
    "  var pE = [], pC = [];",
    "  for (var a = 0; a < periodos.length; a++) {",
    "    var p = periodos[a], ent = entradasPorMes[p], dg = ent && ent.desglose ? ent.desglose : [];",
    "    for (var b = 0; b < dg.length; b++) pE.push({ clave: dg[b].etiqueta, mes: p, centavos: dg[b].centavos });",
    "  }",
    "  for (var c2 = 0; c2 < meses.length; c2++) {",
    "    var m = meses[c2], dc = m.desglose || [];",
    "    for (var d = 0; d < dc.length; d++) pC.push({ clave: dc[d].etiqueta, mes: m.periodo, centavos: dc[d].centavos });",
    "  }",
    "  var rubrosEntradas = pivotar(pE), rubrosComprometido = pivotar(pC);",
    "  var entradasTotal = {}, comprometidoTotal = {}, flujoPorMes = {}, vidaPorMes = {};",
    "  var redVida = o.reduccionVidaPorMes || {};",
    "  for (var e2 = 0; e2 < meses.length; e2++) {",
    "    var mo = meses[e2], pp = mo.periodo, et2 = entradasPorMes[pp] ? entradasPorMes[pp].centavos : 0, cu = cuotas[pp] || 0;",
    "    var vidaMes = vida - (redVida[pp] || 0);",
    "    entradasTotal[pp] = et2; comprometidoTotal[pp] = mo.centavos; vidaPorMes[pp] = vidaMes; flujoPorMes[pp] = et2 - mo.centavos - vidaMes - cu;",
    "  }",
    "  return { ok: true, periodos: periodos, rubrosEntradas: rubrosEntradas, rubrosComprometido: rubrosComprometido, entradasTotal: entradasTotal, comprometidoTotal: comprometidoTotal, vidaMensualCentavos: vida, vidaPorMes: vidaPorMes, cuotasPorMes: cuotas, flujoPorMes: flujoPorMes, cajaPorMes: cajaPorMes, saldoPorMes: saldoPorMes };",
    "};",
    "if (typeof window !== 'undefined') window.MOTOR = MOTOR;",
    "if (typeof globalThis !== 'undefined') globalThis.MOTOR = MOTOR;",
  ].join("\n");

  // ── la página (UI en un segundo <script>, separado del motor testeable) ──
  const UI = [
    "var DATOS = JSON.parse(document.getElementById('datos-modelo').textContent);",
    "var CAMPOS = ['vida', 'efectivo', 'colchon', 'tasa', 'primerSueldo', 'pagos', 'abonos',",
    "              'brutoTitular', 'netoPareja', 'prorrateo', 'cuotaProy', 'montoPedir',",
    "              'saldarEn', 'aguinaldoPareja', 'pctTitular', 'pctPareja'];",
    "function pesos(c) { return '$' + (c / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }",
    // Las etiquetas y notas del REGISTRO las teclea una persona: se escapan antes de innerHTML.
    "function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }",
    "function leer() {",
    "  var v = {}; CAMPOS.forEach(function (c) { v[c] = document.getElementById(c).value; });",
    "  try { localStorage.setItem('escenarios-prestamo-v1', JSON.stringify(v)); } catch (e) {}",
    "  return v;",
    "}",
    "function restaurar() {",
    "  var g = null; try { g = JSON.parse(localStorage.getItem('escenarios-prestamo-v1')); } catch (e) {}",
    "  if (!g) return;",
    // Los ids brutoTitular/pctTitular se llamaban brutoTitular/pctTitular: lo que ya se tecleó sigue guardado con el id viejo.
    "  var VIEJOS = { brutoTitular: 'brutoTitular', pctTitular: 'pctTitular' };",
    "  CAMPOS.forEach(function (c) { var x = g[c] != null ? g[c] : g[VIEJOS[c]]; if (x != null) document.getElementById(c).value = x; });",
    "}",
    "function calcular() {",
    "  var v = leer();",
    "  var out = document.getElementById('resultado');",
    "  var vida = MOTOR.parseMonto(v.vida), efectivo = MOTOR.parseMonto(v.efectivo);",
    "  var colchon = v.colchon === '' ? 0 : MOTOR.parseMonto(v.colchon);",
    "  if (vida == null || efectivo == null || colchon == null) {",
    "    out.innerHTML = '<p class=aviso>Falta <b>vida</b> o <b>efectivo</b> (pesos, ej. 12000). Son tus datos: el modelo no los tiene.</p>'; return;",
    "  }",
    "  var primer = v.primerSueldo;",
    "  var puente = DATOS.mesesModelo.filter(function (m) { return m.periodo < primer; });",
    "  if (puente.length === 0) { out.innerHTML = '<p class=aviso>Con ese primer sueldo no hay meses de puente.</p>'; return; }",
    "  var s = MOTOR.montoSugerido(puente, vida, efectivo, colchon);",
    "  var html = '<h2>Cu\\u00e1nto pedir</h2><table>';",
    "  puente.forEach(function (m) {",
    "    html += '<tr><td>compromisos ' + m.periodo + (m.boda_n ? ' (incluye ' + m.boda_n + ' pagos de boda)' : '') + '</td><td class=n>' + pesos(m.centavos) + '</td></tr>';",
    "  });",
    "  html += '<tr><td>vida \\u00d7 ' + puente.length + ' mes(es)</td><td class=n>' + pesos(s.vidaCentavos) + '</td></tr>';",
    "  if (colchon) html += '<tr><td>colch\\u00f3n</td><td class=n>' + pesos(colchon) + '</td></tr>';",
    "  html += '<tr><td>\\u2212 efectivo disponible</td><td class=n>\\u2212' + pesos(efectivo) + '</td></tr>';",
    "  html += '<tr class=total><td>MONTO SUGERIDO</td><td class=n>' + pesos(s.netoCentavos) + '</td></tr></table>';",
    "  if (s.sobraEfectivo) html += '<p class=ok>\\u2713 tu efectivo cubre el puente: el pr\\u00e9stamo ser\\u00eda s\\u00f3lo colch\\u00f3n.</p>';",
    // Implements: SPEC-DP§P4 — aviso anti-doble-conteo, justo donde el dueño teclea vida. Las
    // etiquetas vienen HORNEADAS del modelo (DATOS.etiquetasPermanentes, derivadas de
    // lib/compromisos.mjs); la leyenda fija es el mismo string que avisoAntiDobleConteo.
    "  if (DATOS.etiquetasPermanentes && DATOS.etiquetasPermanentes.length) {",
    "    html += '<p class=nota>vida NO debe incluir estos \\u2014 ya est\\u00e1n en comprometido: ' + DATOS.etiquetasPermanentes.join(', ') + '</p>';",
    "  }",
    "  var tasa = v.tasa === '' ? 0 : Number(v.tasa);",
    "  var carencia = Math.max(0, MOTOR.mesesEntre(DATOS.hoy.slice(0, 7), primer));",
    // SPEC-DP§P7 — todo abono declara FUENTE obligatoria: AAAA-MM:pesos:externa|caja. Sin fuente
    // ⇒ rechazo (jamás default silencioso); fuente desconocida ⇒ rechazo con nombre.
    "  var abonos = [];",
    "  if (v.abonos.trim() !== '') {",
    "    var partes = v.abonos.split(',');",
    "    for (var i = 0; i < partes.length; i++) {",
    "      var m2 = /^\\s*(\\d{4}-\\d{2})\\s*:\\s*(.+?)\\s*:\\s*([a-z]+)\\s*$/.exec(partes[i]);",
    "      if (!m2) { html += '<p class=aviso>Abono malformado: \"' + partes[i] + '\" [fuente-de-abono-obligatoria] (esperaba AAAA-MM:pesos:externa|caja)</p>'; out.innerHTML = html; return; }",
    "      if (m2[3] !== 'externa' && m2[3] !== 'caja') { html += '<p class=aviso>Abono \"' + partes[i] + '\" [fuente-invalida]: usa externa o caja</p>'; out.innerHTML = html; return; }",
    "      var cent = MOTOR.parseMonto(m2[2]);",
    "      if (cent == null) { html += '<p class=aviso>Abono malformado: \"' + partes[i] + '\" (monto no parseable)</p>'; out.innerHTML = html; return; }",
    "      abonos.push({ mes: m2[1], centavos: cent, fuente: m2[3] });",
    "    }",
    "  }",
    "  var pagos = v.pagos.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });",
    "  if (pagos.length) {",
    "    html += '<h2>Repago desde ' + primer + ' \\u2014 tasa ' + tasa + '%' + (tasa === 0 ? ' (sin inter\\u00e9s: declarado)' : '') + ', carencia ' + carencia + ' mes(es)</h2>';",
    "    html += '<table><tr><th>pago/mes</th><th>meses</th><th>terminas</th><th>inter\\u00e9s total</th>' + (abonos.length ? '<th>vs sin abono</th>' : '') + '</tr>';",
    "    for (var j = 0; j < pagos.length; j++) {",
    "      var pc = MOTOR.parseMonto(pagos[j]);",
    "      if (pc == null) { html += '<tr><td colspan=5>pago inv\\u00e1lido: \"' + pagos[j] + '\"</td></tr>'; continue; }",
    "      var base = { principalCentavos: s.netoCentavos, tasaAnualPct: tasa, pagoCentavos: pc, inicioRepago: primer, mesesCarencia: carencia };",
    "      var e = MOTOR.escenarioPago(Object.assign({}, base, { abonos: abonos }));",
    "      if (!e.ok) { html += '<tr><td class=n>' + pesos(pc) + '</td><td colspan=4>IMPOSIBLE [' + e.motivo + ']</td></tr>'; continue; }",
    "      var extra = '';",
    "      if (abonos.length) {",
    "        var sin = MOTOR.escenarioPago(base);",
    "        extra = '<td>' + (sin.ok ? ('\\u2212' + (sin.meses - e.meses) + ' m (sin: ' + sin.meses + ')') : 'sin abono: IMPOSIBLE');",
    "        if (e.abonosNoUsados) extra += ' \\u00b7 ' + e.abonosNoUsados + ' abono(s) no hicieron falta';",
    "        extra += '</td>';",
    "      }",
    "      html += '<tr><td class=n>' + pesos(pc) + '</td><td class=n>' + e.meses + '</td><td>' + e.fechaFin + '</td><td class=n>' + pesos(e.interesTotalCentavos) + '</td>' + extra + '</tr>';",
    "    }",
    "    html += '</table>';",
    "  } else {",
    "    html += '<p class=aviso>Escribe pagos mensuales candidatos (ej. 10000,15000) para ver escenarios.</p>';",
    "  }",
    "  // ── PROYECCIÓN MES A MES: caja acumulada sobre los 24 meses del modelo ──",
    "  var ing = DATOS.ingreso, REG = DATOS.registro;",
    "  var brutoR = v.brutoTitular === '' ? null : MOTOR.parseMonto(v.brutoTitular);",
    "  var netoPar = v.netoPareja === '' ? null : MOTOR.parseMonto(v.netoPareja);",
    "  var prorrateo = v.prorrateo === '' ? 80 : Number(v.prorrateo);",
    "  html += '<h2>Tu caja, mes a mes (' + DATOS.mesesModelo.length + ' meses del modelo)</h2>';",
    // Implements: SPEC-PL§C1/§C3 — el REGISTRO es la fuente. Todo lo que el modelo declara ya
    // viene horneado en REG.extras (netos con sus días de pago, aguinaldos, el fondo de §C4).
    // Un campo TECLEADO gana sobre el registro, y entonces las filas de ESE ingreso se EXCLUYEN:
    // dejarlas sería contar a la misma persona dos veces, que es el defecto que §C4 persigue.
    "  var excluidas = {};",
    "  if (brutoR != null && REG.overrides.brutoTitular) excluidas[REG.overrides.brutoTitular] = 1;",
    "  if (netoPar != null && REG.overrides.netoPareja) excluidas[REG.overrides.netoPareja] = 1;",
    "  if (v.aguinaldoPareja !== '' && REG.overrides.netoPareja) excluidas['aguinaldo:' + REG.overrides.netoPareja] = 1;",
    "  var extras = [];",
    "  var deRegistro = 0, redVida = {};",
    "  for (var ri = 0; ri < REG.extras.length; ri++) {",
    "    var rx = REG.extras[ri];",
    "    if (rx.clase !== 'prestacion' && excluidas[rx.duena]) continue;",
    "    if (rx.clase === 'aguinaldo' && excluidas['aguinaldo:' + rx.duena]) continue;",
    "    extras.push({ mes: rx.mes, centavos: rx.centavos, etiqueta: rx.etiqueta });",
    "    deRegistro++;",
    "  }",
    "  var pctReg = {};",
    "  for (var pk in REG.pctPorEtiqueta) if (!excluidas[pk] && !excluidas['aguinaldo:' + pk]) pctReg[pk] = REG.pctPorEtiqueta[pk];",
    "  for (var rk in REG.reduccionVidaPorMes) redVida[rk] = REG.reduccionVidaPorMes[rk];",
    "  if (deRegistro > 0) {",
    "    html += '<p class=ok>\\u2713 ' + deRegistro + ' rengl\\u00f3n(es) de entrada salen del REGISTRO (ingreso/prestaci\\u00f3n), no de estos campos.</p>';",
    "  } else {",
    "    html += '<p class=aviso>el registro no aport\\u00f3 ninguna entrada \\u2014 lo que veas abajo sale s\\u00f3lo de lo que teclees. Regístralo: <code>ops/perfil.sh ingreso</code>.</p>';",
    "  }",
    "  for (var ni = 0; ni < REG.notas.length; ni++) html += '<p class=nota>' + esc(REG.notas[ni]) + '</p>';",
    "  var netoR = 0, nm = null;",
    "  if (brutoR != null && brutoR > 0) {",
    // SPEC-PL§C1: sin perfil REGISTRADO no hay factor de integración, y el que estaba horneado
    // acá MURIÓ. Un bruto tecleado sin perfil detrás ya no se convierte a neto: se dice qué falta.
    "    if (ing.ausente || ing.factor == null) {",
    "      html += '<p class=aviso>' + esc(ing.nota) + '</p>';",
    "    } else {",
    "      nm = MOTOR.netoMensual({ brutoCentavos: brutoR, factor: ing.factor, datos: ing.datosFiscales });",
    "      if (nm.ok) netoR = nm.netoCentavos;",
    "    }",
    "  }",
    "  if (nm && nm.ok) {",
    "    html += '<p class=nota>neto del titular MODELO (TECLEADO, pisa el registro): ' + pesos(nm.netoCentavos) + ' (bruto ' + pesos(nm.brutoCentavos) +",
    "      ' \\u2212 ISR ' + pesos(nm.isrCentavos - nm.subsidioCentavos) + ' \\u2212 IMSS ' + pesos(nm.imssCentavos) +",
    "      '). Se calibra contra tu PRIMER RECIBO (25-sep): el observado gana.</p>';",
    "  }",
    "  if (netoPar != null) html += '<p class=nota>neto pareja TECLEADO: pisa el ingreso registrado ' + esc(REG.overrides.netoPareja || '(ninguno)') + ' \\u2014 vacía el campo para volver al declarado.</p>';",
    "  if (netoR > 0) {",
    // SPEC-PL§C3 — los días de aguinaldo salen del REGISTRO (`ing.aguinaldoDias`); la regla
    // "1 bruto mensual" deja de estar implícita en la función.
    "    var dAg = ing.aguinaldoDias == null ? 30 : ing.aguinaldoDias;",
    "    var ag1 = MOTOR.aguinaldoNeto({ brutoMensualCentavos: brutoR, proporcion: ing.proporcionAguinaldo1erAnio, diasAguinaldo: dAg, datos: ing.datosFiscales });",
    "    var anio1 = ing.inicioTrabajo.slice(0, 4);",
    // SPEC-DP§P3 enmienda 1: la etiqueta DISTINGUE dueño (aguinaldo-titular vs aguinaldo-pareja).
    "    if (ag1.ok) extras.push({ mes: anio1 + '-12', centavos: ag1.netoCentavos, etiqueta: 'aguinaldo-titular \\u00d7' + Math.round(ing.proporcionAguinaldo1erAnio * 100) + '%' });",
    "    var ag2 = MOTOR.aguinaldoNeto({ brutoMensualCentavos: brutoR, proporcion: 1, diasAguinaldo: dAg, datos: ing.datosFiscales });",
    "    if (ag2.ok) extras.push({ mes: (parseInt(anio1, 10) + 1) + '-12', centavos: ag2.netoCentavos, etiqueta: 'aguinaldo-titular' });",
    "  }",
    "  var periodos = DATOS.mesesModelo.map(function (m) { return m.periodo; });",
    // Implements: SPEC-DP§P3 — aguinaldo de la pareja (NETO declarado por el dueño) en CADA
    // diciembre. Ausente ⇒ 0 y se DICE: el sesgo conservador queda declarado, no accidental.
    "  var apar = v.aguinaldoPareja === '' ? 0 : MOTOR.parseMonto(v.aguinaldoPareja);",
    "  if (apar == null) { html += '<p class=aviso>aguinaldo pareja malformado (esperaba pesos) \\u2014 lo ignoro.</p>'; apar = 0; }",
    "  if (apar > 0) { extras = extras.concat(MOTOR.extrasAguinaldoPareja({ periodos: periodos, netoCentavos: apar })); }",
    "  else if (deRegistro === 0) { html += '<p class=nota>aguinaldo pareja: no contado (declara el neto de su recibo, o regístralo con <code>ops/perfil.sh ingreso</code>, para sumarlo a cada diciembre).</p>'; }",
    // SPEC-DP§P7 — cada abono 'externa' mete su fondeo como ENTRADA del mismo mes: el origen del
    // dinero entra a caja, así el abono no castiga DOBLE (el rojo artefacto muere).
    "  var fondeo = MOTOR.extrasDeAbonosExternos(abonos);",
    "  extras = extras.concat(fondeo);",
    "  if (fondeo.length) html += '<p class=nota>fondeo externo (\\u00a7P7): ' + fondeo.length + ' abono(s) externa entran a caja en su mes (el rechazo del rojo artefacto).</p>';",
    // SPEC-DP§P3 enmienda 2 — % destinado por aguinaldo ⇒ abono AUTOMÁTICO (fuente caja), componible
    // con los manuales. El aguinaldo entero YA entró a caja (arriba, como extra); el % sale al préstamo.
    "  var pctR = v.pctTitular === '' ? 0 : Number(v.pctTitular), pctP = v.pctPareja === '' ? 0 : Number(v.pctPareja);",
    // SPEC-PL§C3 — el % también puede venir DECLARADO en el registro (`pct_destinado_aguinaldo`).
    "  var autoAb = MOTOR.abonosDeAguinaldo({ extras: extras, pctTitular: pctR, pctPareja: pctP, pctPorEtiqueta: pctReg });",
    "  var abonosProy = abonos.slice();",
    "  if (!autoAb.ok) { html += '<p class=aviso>% destinado por aguinaldo: [' + autoAb.motivo + ']' + (autoAb.etiqueta ? ' (' + esc(autoAb.etiqueta) + ')' : '') + '</p>'; }",
    "  else if (autoAb.abonos.length) {",
    "    abonosProy = abonosProy.concat(autoAb.abonos);",
    "    for (var ai = 0; ai < autoAb.abonos.length; ai++) { var aa = autoAb.abonos[ai]; var pd = aa.composicion.porDueno ? ' + registro ' + esc(Object.keys(aa.composicion.porDueno).join(', ')) : ''; html += '<p class=nota>abono aguinaldos ' + aa.mes + ': ' + pesos(aa.centavos) + ' (' + esc(DATOS.nombreTitular) + ' ' + aa.composicion.pctTitular + '% + ' + esc(DATOS.nombrePareja) + ' ' + aa.composicion.pctPareja + '%' + pd + ') \\u2014 fuente caja (\\u00a7P7)</p>'; }",
    "  }",
    "  var ent = MOTOR.armarEntradas({ periodos: periodos, netoTitularCentavos: netoR, primerMesTitular: primer,",
    "    prorrateoPct: prorrateo, netoParejaCentavos: netoPar == null ? 0 : netoPar, extras: extras, nombreTitular: DATOS.nombreTitular, nombrePareja: DATOS.nombrePareja });",
    "  if (!ent.ok) { html += '<p class=aviso>entradas: ' + ent.motivo + '</p>'; out.innerHTML = html; return; }",
    "  var cuotaProy = v.cuotaProy !== '' ? MOTOR.parseMonto(v.cuotaProy) : (pagos.length ? MOTOR.parseMonto(pagos[0]) : null);",
    "  var montoP = v.montoPedir !== '' ? MOTOR.parseMonto(v.montoPedir) : s.netoCentavos;",
    "  var cuotasPorMes = {}, prestamoEnCaja = 0, escProy = null;",
    "  if (cuotaProy != null && cuotaProy > 0 && montoP != null && montoP > 0) {",
    "    escProy = MOTOR.escenarioPago({ principalCentavos: montoP, tasaAnualPct: tasa, pagoCentavos: cuotaProy,",
    "      inicioRepago: primer, mesesCarencia: carencia, abonos: abonosProy });",
    "    if (escProy.ok) {",
    "      prestamoEnCaja = montoP;",
    "      escProy.calendario.forEach(function (c) { cuotasPorMes[c.mes] = c.centavos; });",
    "      html += '<p class=nota>con pr\\u00e9stamo de ' + pesos(montoP) + ' entrando a caja y cuota ' + pesos(cuotaProy) + ' desde ' + primer + ' (cubierto en ' + escProy.meses + ' meses).</p>';",
    "    } else {",
    "      html += '<p class=aviso>la cuota elegida es IMPOSIBLE [' + escProy.motivo + '] \\u2014 proyecto SIN pr\\u00e9stamo.</p>';",
    "    }",
    "  } else {",
    "    html += '<p class=nota>sin cuota elegida \\u2192 proyecci\\u00f3n SIN pr\\u00e9stamo (ni entra el monto ni sale cuota). Elige una en \\u201ccuota p/proyecci\\u00f3n\\u201d o llena pagos.</p>';",
    "  }",
    "  var caja0 = efectivo + prestamoEnCaja;",
    "  var proy = MOTOR.proyectar({ meses: DATOS.mesesModelo, cajaInicialCentavos: caja0,",
    "    entradasPorMes: ent.porMes, vidaMensualCentavos: vida, cuotasPorMes: cuotasPorMes, reduccionVidaPorMes: redVida });",
    // SPEC-PL§C5 — la vida efectiva se DERIVA de las prestaciones reduce-vida registradas, y el
    // rechazo tiene nombre: una reducción que se come la vida entera dice qué corregir.
    "  if (!proy.ok && proy.motivo === 'reduccion-vida-excede-vida') { html += '<p class=rojotxt>las prestaciones <b>reduce-vida</b> registradas superan tu <b>vida/mes</b> declarada \\u2014 revisa el campo o la prestaci\\u00f3n: una vida negativa ser\\u00eda un hogar que gana por existir.</p>'; out.innerHTML = html; return; }",
    "  if (!proy.ok) { html += '<p class=aviso>proyecci\\u00f3n: ' + proy.motivo + '</p>'; out.innerHTML = html; return; }",
    "  if (proy.primerMesNegativo) {",
    "    html += '<p class=rojotxt><b>\\u26a0 la caja se pone NEGATIVA en ' + proy.primerMesNegativo + '</b> \\u2014 ah\\u00ed se acaba el aire con estos supuestos.</p>';",
    "  } else {",
    "    html += '<p class=ok>\\u2713 la caja aguanta TODO el horizonte con estos supuestos (termina en ' + pesos(proy.cajaFinalCentavos) + ').</p>';",
    "  }",
    // SPEC-DP§P6 — columna saldo: la deuda del préstamo al cierre de cada mes, del calendario de
    // escenarioPago (saldo_fin). Antes del primer repago = monto completo; tras saldar = 0. Sin
    // préstamo no hay columna con valores (se muestra vacía). En el HTML siempre cifra (contrato).
    "  var saldoPorMes = {}, primerRepago = null;",
    "  if (escProy && escProy.ok) {",
    "    if (escProy.calendario.length) primerRepago = escProy.calendario[0].mes;",
    "    escProy.calendario.forEach(function (c) { saldoPorMes[c.mes] = c.saldo_fin_centavos; });",
    "  }",
    "  function saldoDeMes(mes) {",
    "    if (!(escProy && escProy.ok)) return '';",
    "    if (Object.prototype.hasOwnProperty.call(saldoPorMes, mes)) return pesos(saldoPorMes[mes]);",
    "    return pesos(primerRepago && mes < primerRepago ? montoP : 0);",
    "  }",
    "  html += '<table><tr><th>mes</th><th>entradas</th><th>comprometido</th><th>vida</th><th>cuota</th><th>flujo</th><th>caja</th><th>saldo</th><th></th></tr>';",
    "  html += '<tr><td>caja inicial</td><td colspan=5>' + (prestamoEnCaja ? 'efectivo + pr\\u00e9stamo' : 'efectivo') + '</td><td class=n>' + pesos(caja0) + '</td><td class=n>' + (escProy && escProy.ok ? pesos(montoP) : '') + '</td><td></td></tr>';",
    "  proy.filas.forEach(function (f) {",
    "    var rojo = f.cajaCentavos < 0;",
    "    html += '<tr' + (rojo ? ' class=rojo' : '') + '><td>' + f.periodo + '</td><td class=n>' + pesos(f.entradasCentavos) +",
    "      '</td><td class=n>' + pesos(f.comprometidoCentavos) + '</td><td class=n>' + pesos(f.vidaCentavos) +",
    "      '</td><td class=n>' + pesos(f.cuotaCentavos) + '</td><td class=n>' + pesos(f.flujoCentavos) +",
    "      '</td><td class=n><b>' + pesos(f.cajaCentavos) + '</b></td><td class=n>' + saldoDeMes(f.periodo) + '</td><td class=notas>' + esc(f.notas.join(' + ')) + '</td></tr>';",
    "  });",
    "  html += '</table>';",
    // Implements: SPEC-PL§C5 — la nota-instrucción vieja ("los vales bajan la vida efectiva:
    // ajustá el campo cuando sepas el monto") MURIÓ: invitaba al doble descuento (ajustar el
    // campo Y declarar los vales). Ahora la derivación se MUESTRA y la orden es la contraria.
    "  var mesesRed = []; for (var mr in redVida) if (redVida[mr] > 0) mesesRed.push(mr);",
    "  mesesRed.sort();",
    "  if (mesesRed.length) {",
    "    html += '<p class=nota><b>vida efectiva</b>: ' + mesesRed[0] + ' \\u2014 vida ' + pesos(vida) + ' \\u2212 prestaciones reduce-vida ' + pesos(redVida[mesesRed[0]]) + ' = ' + pesos(vida - redVida[mesesRed[0]]) + ' (' + mesesRed.length + ' mes(es) del horizonte). <b>NO restes esto a mano \\u2014 ya se resta solo.</b></p>';",
    "  } else {",
    "    html += '<p class=nota>vida: sin prestaciones <b>reduce-vida</b> registradas \\u2014 la vida declarada corre entera todos los meses. Si te dan vales, regístralos (<code>ops/perfil.sh prestacion</code>) en vez de bajar el campo a mano.</p>';",
    "  }",
    "  html += '<p class=nota>vida es tu gasto BRUTO del hogar (as\\u00ed lo declaraste). La prima vacacional s\\u00f3lo es flujo si tom\\u00e1s vacaciones \\u2014 no se proyecta. El equity NO es entrada (s\\u00f3lo acelera el repago v\\u00eda abonos).</p>';",
    // ── SPEC-DP§P8: ESTADO DE RESULTADOS (pivot rubros×meses). ADITIVO: la tabla de arriba y el
    // veredicto quedan INTACTOS (sabotaje d). Pivotea los desgloses ya afirmados; identidades por test.
    "  var cajaPorMes = {}; proy.filas.forEach(function (f) { cajaPorMes[f.periodo] = f.cajaCentavos; });",
    "  var saldoPivot = {};",
    "  if (escProy && escProy.ok) { for (var si = 0; si < DATOS.mesesModelo.length; si++) { var sp = DATOS.mesesModelo[si].periodo; saldoPivot[sp] = Object.prototype.hasOwnProperty.call(saldoPorMes, sp) ? saldoPorMes[sp] : (primerRepago && sp < primerRepago ? montoP : 0); } }",
    "  var pivot = MOTOR.armarPivot({ meses: DATOS.mesesModelo, entradasPorMes: ent.porMes, vidaMensualCentavos: vida, cuotasPorMes: cuotasPorMes, cajaPorMes: cajaPorMes, saldoPorMes: saldoPivot, reduccionVidaPorMes: redVida });",
    "  html += '<h2>Estado de resultados del ejercicio (\\u00a7P8) \\u2014 la aritm\\u00e9tica, l\\u00ednea por l\\u00ednea</h2>';",
    "  html += '<p class=nota>ADITIVO: la tabla de arriba y el veredicto quedan intactos. F\\u00f3rmulas \\u2014 entradas = \\u03a3 por origen \\u00b7 comprometido = \\u03a3 etiquetas del modelo \\u00b7 neto ' + esc(DATOS.nombreTitular) + ' = bruto \\u2212 ISR \\u2212 IMSS \\u00b7 flujo = \\u03a3entradas \\u2212 \\u03a3egresos \\u00b7 caja = caja previa + flujo \\u00b7 saldo = \\u00a7P6.</p>';",
    "  var cols = pivot.periodos;",
    "  function pfila(clase, etiqueta, mapa, neg) { var s = '<tr' + (clase ? ' class=' + clase : '') + '><td>' + etiqueta + '</td>'; for (var ci = 0; ci < cols.length; ci++) { var val = mapa[cols[ci]]; s += '<td class=n>' + (val == null ? '' : (neg && val !== 0 ? '\\u2212' : '') + pesos(val)) + '</td>'; } return s + '</tr>'; }",
    // SPEC-PL§C5 — el renglón `vida` del pivot toma la vida EFECTIVA que ya calculó armarPivot;
    // recalcularla acá sería un segundo lugar restando lo mismo (la identidad §P8 se rompería).
    "  var vidaMap = {}, cuotaMap = {}; for (var vi = 0; vi < cols.length; vi++) { vidaMap[cols[vi]] = pivot.vidaPorMes[cols[vi]]; cuotaMap[cols[vi]] = pivot.cuotasPorMes[cols[vi]] || 0; }",
    "  html += '<table><tr><th>rubro</th>'; for (var hi = 0; hi < cols.length; hi++) html += '<th>' + cols[hi] + '</th>'; html += '</tr>';",
    "  html += '<tr class=total><td>ENTRADAS por origen</td><td colspan=' + cols.length + '></td></tr>';",
    "  pivot.rubrosEntradas.forEach(function (r2) { html += pfila('', '\\u2003' + esc(r2.etiqueta), r2.porMes, false); });",
    "  html += pfila('total', '\\u03a3 entradas', pivot.entradasTotal, false);",
    "  if (nm && nm.ok) { html += '<tr><td colspan=' + (cols.length + 1) + ' class=notas>neto ' + esc(DATOS.nombreTitular) + ' = bruto ' + pesos(nm.brutoCentavos) + ' \\u2212 ISR ' + pesos(nm.isrCentavos - nm.subsidioCentavos) + ' \\u2212 IMSS ' + pesos(nm.imssCentavos) + ' = ' + pesos(nm.netoCentavos) + '</td></tr>'; }",
    "  html += '<tr class=total><td>EGRESOS</td><td colspan=' + cols.length + '></td></tr>';",
    "  pivot.rubrosComprometido.forEach(function (r3) { html += pfila('', '\\u2003comprometido: ' + esc(r3.etiqueta), r3.porMes, true); });",
    "  html += pfila('', '\\u2003vida', vidaMap, true);",
    "  html += pfila('', '\\u2003cuota', cuotaMap, true);",
    "  html += '<tr class=total><td>RESULTADO</td><td colspan=' + cols.length + '></td></tr>';",
    "  html += pfila('', '\\u2003flujo (\\u03a3entradas \\u2212 \\u03a3egresos)', pivot.flujoPorMes, false);",
    "  html += pfila('', '\\u2003caja acumulada', pivot.cajaPorMes, false);",
    "  if (escProy && escProy.ok) html += pfila('', '\\u2003saldo pr\\u00e9stamo (\\u00a7P6)', pivot.saldoPorMes, false);",
    "  html += '</table>';",
    // ── SPEC-DP§P1/§P2: el abono X que salda en el mes pedido + el VEREDICTO pagable-en ──
    "  if (v.saldarEn && v.saldarEn.trim() !== '') {",
    "    var saldarMes = v.saldarEn.trim();",
    "    html += '<h2>\\u00bfPuedo saldarlo en ' + saldarMes + '?</h2>';",
    "    if (!/^\\d{4}-\\d{2}$/.test(saldarMes)) {",
    "      html += '<p class=aviso>saldar-en malformado (esperaba AAAA-MM).</p>';",
    "    } else if (!(escProy && escProy.ok)) {",
    "      html += '<p class=aviso>para el veredicto necesito un escenario v\\u00e1lido: llena cuota p/proyecci\\u00f3n y monto a pedir.</p>';",
    "    } else {",
    "      var xr = MOTOR.abonoParaSaldarEn({ principalCentavos: montoP, tasaAnualPct: tasa, pagoCentavos: cuotaProy, inicioRepago: primer, mesesCarencia: carencia, abonos: abonosProy, saldarMes: saldarMes });",
    "      if (!xr.ok) {",
    "        html += '<p class=aviso>saldar-en ' + saldarMes + ': imposible [' + xr.motivo + ']</p>';",
    "      } else {",
    "        if (xr.yaCubierto) {",
    "          html += '<p class=nota>la cuota sola ya salda antes: NO hace falta abono extra (X=0). Mes real de saldado: ' + xr.mesRealSaldado + '.</p>';",
    "        } else {",
    "          html += '<p class=nota>abono que lo salda en ' + saldarMes + ' (adem\\u00e1s de la cuota): ' + pesos(xr.abonoCentavos) + '.</p>';",
    "        }",
    "        var cuotasConAbono = {}; for (var kk in cuotasPorMes) cuotasConAbono[kk] = cuotasPorMes[kk];",
    "        if (xr.existe) cuotasConAbono[saldarMes] = (cuotasConAbono[saldarMes] || 0) + xr.abonoCentavos;",
    "        var proyAbono = MOTOR.proyectar({ meses: DATOS.mesesModelo, cajaInicialCentavos: caja0, entradasPorMes: ent.porMes, vidaMensualCentavos: vida, cuotasPorMes: cuotasConAbono, reduccionVidaPorMes: redVida });",
    "        var proySola = MOTOR.proyectar({ meses: DATOS.mesesModelo, cajaInicialCentavos: caja0, entradasPorMes: ent.porMes, vidaMensualCentavos: vida, cuotasPorMes: cuotasPorMes, reduccionVidaPorMes: redVida });",
    "        var ver = MOTOR.veredictoPagableEn({ proyConAbono: proyAbono, proyConCuotaSola: proySola, saldarMes: saldarMes });",
    "        if (ver.ok && ver.pagable) {",
    "          html += '<p class=ok><b>pagable-en ' + saldarMes + ': S\\u00cd</b> \\u2014 la caja aguanta el horizonte con la cuota y ese abono.</p>';",
    "        } else if (ver.ok) {",
    "          html += '<p class=rojotxt><b>pagable-en ' + saldarMes + ': NO</b> [primer-rojo: ' + ver.primerRojo + '] [restriccion: ' + ver.restriccion + ']</p>';",
    "        } else {",
    "          html += '<p class=aviso>veredicto: ' + ver.motivo + '</p>';",
    "        }",
    "      }",
    "    }",
    "  }",
    "  out.innerHTML = html;",
    "}",
    "restaurar();",
    "CAMPOS.forEach(function (c) { document.getElementById(c).addEventListener('input', calcular); });",
    "document.getElementById('reset').addEventListener('click', function () { try { localStorage.removeItem('escenarios-prestamo-v1'); } catch (e) {} location.reload(); });",
    "calcular();",
  ].join("\n");

  // Las etiquetas y las notas vienen del MODELO (las teclea una persona), así que se escapan
  // antes de entrar al HTML: una etiqueta con `<` rompería la página, y el archivo es local pero
  // no por eso confiable — el mismo criterio que cualquier dato que no escribió este archivo.
  const escaparHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const registroResumen = REGISTRO.contados && (REGISTRO.contados.ingresos || REGISTRO.contados.prestaciones)
    ? `Del registro entran <b>${REGISTRO.contados.ingresos} ingreso(s)</b> y <b>${REGISTRO.contados.prestaciones} prestación(es)</b> que sí cambian algún mes.`
    : "El registro no aportó ninguna entrada — corre <code>ops/perfil.sh ingreso</code> y regenera esta página.";

  // el primer sueldo default es 2026-09: la carta dice pago día 25 → primer depósito 25-SEP (prorrateado)
  const opciones = mesesModelo.map((m) => `<option value="${m.periodo}"${m.periodo === "2026-09" ? " selected" : ""}>${m.periodo}</option>`).join("");
  // Un mes en $0.00 y un mes del que no se sabe nada NO son lo mismo, y hasta hoy se veían
  // idénticos: los dos, un cero. Acá el cero se ROTULA como lo que es — una medición: el
  // modelo miró ese mes y no encontró compromisos. Lo que el modelo NO sabe no vive en esta
  // columna, vive en la tira de cobertura de arriba, y por eso la tira va antes que la tabla.
  const filasModelo = mesesModelo.slice(0, 6).map((m) => {
    const cero = m.centavos === 0;
    const nota = m.boda_n ? `${m.boda_n} pago(s) de boda` : (cero ? "sin compromisos registrados para ese mes" : "");
    return `<tr><td>${m.periodo}</td><td class="n">$${(m.centavos / 100).toLocaleString("es-MX", { minimumFractionDigits: 2 })}</td><td class="notas">${nota}</td></tr>`;
  }).join("\n");

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Escenarios del préstamo + caja mes a mes — local</title>
<style>
  /* Sin la meta de viewport de arriba, Safari en el teléfono maqueta a 980 px y ENCOGE todo:
     15 px de letra se ven como 9, y los campos que hay que tocar quedan de 3 mm. Esta página
     se abre desde el móvil por la red privada — la meta no es estilo, es poder usarla. */
  body { font: 16px/1.55 -apple-system, sans-serif; max-width: 880px; margin: 1.2rem auto; padding: 0 1rem; color: #1a1a1a; }
  h1 { font-size: 1.3rem; } h2 { font-size: 1.05rem; margin-top: 1.4rem; }
  .banner { background: #fff3cd; border: 1px solid #e0c060; padding: .6rem .9rem; border-radius: 6px; font-size: .85rem; }
  fieldset { border: 1px solid #ddd; border-radius: 8px; margin-top: 1rem; padding: .8rem 1rem; }
  label { display: inline-block; margin: .3rem 1rem .3rem 0; font-size: .9rem; }
  input, select { font: inherit; padding: .25rem .4rem; width: 9.5rem; }
  input#pagos, input#abonos { width: 19rem; }
  table { border-collapse: collapse; margin-top: .5rem; width: 100%; }
  td, th { padding: .3rem .6rem; border-bottom: 1px solid #eee; text-align: left; font-size: .92rem; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; }
  td.notas { font-size: .78rem; color: #777; }
  tr.total td { font-weight: 700; border-top: 2px solid #333; }
  tr.rojo td { background: #fde8e8; color: #9b1c1c; }
  .aviso { color: #8a6d00; } .ok { color: #1a7a2e; } .rojotxt { color: #9b1c1c; }
  .nota { font-size: .84rem; color: #555; }
  .pie { font-size: .8rem; color: #666; margin-top: 2rem; }
  button { font: inherit; padding: .3rem .8rem; min-height: 2.2rem; }
  /* La proyección tiene 8 columnas: en 360 px NO cabe y no debe intentarlo. Se le da su
     propio scroll horizontal para que la tabla se deslice sin arrastrar la página entera —
     un body que se mueve de lado en el teléfono se lee como una página rota. */
  .tabla-wrap, #resultado table { display: block; max-width: 100%; overflow-x: auto; }
  #resultado table { white-space: nowrap; }
  @media (max-width: 560px) {
    label { display: block; margin: .45rem 0; }
    /* 16 px es el mínimo que evita que iOS haga zoom al enfocar un campo — y ese zoom deja
       la página desplazada de lado, con el resto de los campos fuera de la pantalla. */
    input, select { font-size: 16px; width: 100%; max-width: 14rem; padding: .4rem; }
    input#pagos, input#abonos { width: 100%; max-width: none; }
    fieldset { padding: .7rem .6rem; }
  }
${CSS_COBERTURA}
</style></head><body>
<h1>Escenarios del préstamo familiar + tu caja mes a mes</h1>
<div class="banner">Archivo LOCAL con cifras reales adentro (vive en <code>output/</code>, gitignored, sin red:
ninguna referencia externa). <b>No lo compartas ni lo subas a ningún lado.</b>
Generado ${generadoEn} desde el modelo; se regenera con <code>node scripts/escenarios-prestamo.mjs --html</code>.
Es aritmética de escenarios, no asesoría financiera ni fiscal. El neto es MODELO
(tarifas ${ingreso.datosFiscales.vigencia} verificadas ${ingreso.datosFiscales.verificadoEn}) hasta que tu primer recibo lo calibre.</div>

${bannerCobertura(declCobertura, { titulo: "Sobre cuánto habla esta proyección" })}

<h2>Lo que dice el modelo (horneado — primeros 6 de ${mesesModelo.length} meses; el resto vive en la proyección de abajo)</h2>
<div class="tabla-wrap"><table><tr><th>mes</th><th>comprometido</th><th></th></tr>
${filasModelo}
</table></div>

<fieldset><legend>Tus datos (se guardan solos en TU navegador)</legend>
  <label>vida/mes (gasto bruto hogar) <input id="vida" inputmode="decimal" placeholder="ej. 12000"></label>
  <label>efectivo hoy <input id="efectivo" inputmode="decimal" placeholder="ej. 78000"></label>
  <label>colchón <input id="colchon" inputmode="decimal" placeholder="0"></label>
  <label>tasa anual % <input id="tasa" inputmode="decimal" placeholder="0"></label>
  <label>primer sueldo <select id="primerSueldo">${opciones}</select></label>
  <br>
  <label>pagos/mes candidatos <input id="pagos" placeholder="ej. 10000,15000,20000"></label>
  <label>abonos <input id="abonos" placeholder="ej. 2026-12:20000:caja,2027-10:50000:externa"></label>
  <span class="nota">§P7 — cada abono lleva fuente: <b>externa</b> = dinero que NO está en efectivo ni en entradas (deuda por cobrar, reembolso, equity) → entra a caja en su mes; <b>caja</b> = sale de la caja proyectada. Si ya lo contaste en efectivo/entradas, es caja.</span>
  <button id="reset" type="button">borrar lo guardado</button>
</fieldset>

<fieldset><legend>Ingresos del hogar — el REGISTRO manda; estos campos lo PISAN (SPEC-PL§C1/§C3)</legend>
  <p class="nota">${perfilAusente ? "⚠ " : "✓ "}${escaparHtml(ingreso.nota ?? "perfil laboral: sin nota")}<br>
  ${registroResumen}<br>
  Un campo lleno acá <b>reemplaza</b> lo registrado de ese ingreso (nunca se suma encima: eso sería
  contar a la misma persona dos veces). Vacíalo para volver al declarado.</p>
  <label>bruto/mes — pisa el ingreso <code>${escaparHtml(String(REGISTRO.overrides.brutoTitular ?? "— (ninguno modelo)"))}</code> <input id="brutoTitular" inputmode="decimal" placeholder="vacío = el registrado"></label>
  <label>neto/mes — pisa el ingreso <code>${escaparHtml(String(REGISTRO.overrides.netoPareja ?? "— (ninguno observado)"))}</code> <input id="netoPareja" inputmode="decimal" placeholder="vacío = el registrado"></label>
  <label>% primer mes <input id="prorrateo" inputmode="decimal" placeholder="80"></label>
  <br>
  <label>cuota p/proyección <input id="cuotaProy" inputmode="decimal" placeholder="vacío = 1er pago de la lista"></label>
  <label>monto a pedir <input id="montoPedir" inputmode="decimal" placeholder="vacío = el sugerido"></label>
  <br>
  <label>aguinaldo pareja (neto) <input id="aguinaldoPareja" inputmode="decimal" placeholder="vacío = no contado"></label>
  <label>% destinado titular <input id="pctTitular" inputmode="decimal" placeholder="0"></label>
  <label>% destinado pareja <input id="pctPareja" inputmode="decimal" placeholder="0"></label>
  <span class="nota">§P3 — el % de cada aguinaldo genera un abono AUTOMÁTICO al préstamo en su diciembre (fuente caja: el aguinaldo ya entró); componible con los abonos manuales.</span>
</fieldset>

<fieldset><legend>El veredicto: ¿puedo saldarlo en…? (SPEC-DP§P1/§P2)</legend>
  <label>saldar en (AAAA-MM) <input id="saldarEn" placeholder="ej. 2026-12"></label>
  <span class="nota">el abono que salda ese mes lo calcula el sistema; el veredicto pagable-en cruza con tu caja.</span>
</fieldset>

<div id="resultado"></div>

<p class="pie">La carencia (interés entre hoy y el primer pago) se calcula sola. Los MSI se liberan tras
2026-08: esa capacidad es la primera candidata a cuota. El aguinaldo de diciembre entra solo
(neto, prorrateado el primer año). Cuando el préstamo exista: <code>set-prestamo</code>.</p>

<script type="application/json" id="datos-modelo">${DATOS}</script>
<script>
${MOTOR}
</script>
<script>
${UI}
</script>
</body></html>
`;
}
