// Tests de msi — la tabla de promociones a meses → calendario de liberación.
// Fixtures 100% SINTÉTICOS: montos y descripciones inventados, cero PDFs, cero datos reales.
//
// Lo que estos tests defienden, en orden de cuánto duele si se rompe:
//   1. Que la parcialidad EN CURSO no se confunda con las que FALTAN (invierte el horizonte).
//   2. Que una descripción larga no corra las columnas en silencio.
//   3. Que una fila que no cuadra rechace la lectura en vez de desaparecer del calendario.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anclaEsSegura } from "./pdf-anclas.mjs";
import {
  PERFIL_MSI_AMEX, perfilMsi, perfilesMsiDisponibles,
  filasCandidatas, verificarEncabezado, leerFila, coherenciaDeFila,
  leerPromos, claveDePromo, distanciaEnMeses, avanceEntreEstados, calendario,
  esCandidataATabla, distribucionDeFirmas, coincidenciaConPerfiles, censoDeFormas,
} from "./msi.mjs";

// ─── constructor de páginas sintéticas ───────────────────────────────────────
// Las x reproducen la geometría de columnas de un estado real; los VALORES son inventados.
const W = (x, y, t, ancho) => ({ x, y, x2: x + (ancho ?? Math.max(8, t.length * 5)), texto: t });

const ENCABEZADO = [
  W(361, 90, "Tasa"), W(383, 90, "de", 12), W(476, 90, "Número", 30), W(510, 90, "Monto"),
  W(223, 102, "Fecha", 22), W(301, 102, "Monto"), W(361, 102, "Interés", 35),
  W(395, 102, "Saldo"), W(496, 102, "de", 12), W(510, 102, "Total"), W(540, 102, "a", 6),
  W(223, 114, "original", 40), W(301, 114, "original", 40), W(361, 114, "anual"),
  W(395, 114, "pendiente", 45), W(476, 114, "mensualidad", 30), W(510, 114, "pagar"),
];
// El ancho de "mensualidad" NO es decorativo: reproduce la geometría medida, donde esa
// etiqueta cubre las dos columnas de "n de m" y NO invade la de la mensualidad en pesos.
// Si invadiera, el encabezado leído sería "monto total a mensualidad pagar" y la lectura
// se rechazaría. Falla cerrado —que es el lado correcto— pero es un rechazo por tipografía.

/** Una fila de la tabla. `desc` = tokens de descripción (largo variable a propósito). */
function filaMsi(y, desc, { dia, mes, original, tasa, saldo, n, m, mensual }) {
  const out = [];
  let x = 60;
  for (const d of desc) { out.push(W(x, y, d)); x += d.length * 5 + 8; }
  out.push(W(223, y, dia, 11), W(237, y, "/", 8), W(251, y, mes, 19));
  out.push(W(301, y, original, 45), W(361, y, tasa, 28), W(395, y, saldo, 44));
  out.push(W(476, y, n, 6), W(485, y, "de", 11), W(498, y, m, 6), W(510, y, mensual, 44));
  return out;
}

const pagina = (filas, encabezado = ENCABEZADO) => [{
  numero: 1,
  palabras: [...encabezado, ...filas.flat()],
}];

// Tres promos sintéticas. A y B siguen vivas; C ya terminó (n === m, saldo 0).
const A = { dia: "05", mes: "DIC", original: "300.00", tasa: "0.00%", saldo: "200.00", n: "1", m: "3", mensual: "100.00" };
const B = { dia: "17", mes: "ENE", original: "1,503.00", tasa: "0.00%", saldo: "501.00", n: "4", m: "6", mensual: "250.50" };
const C = { dia: "02", mes: "OCT", original: "99.99", tasa: "0.00%", saldo: "0.00", n: "3", m: "3", mensual: "33.33" };

const PAGS = pagina([
  filaMsi(140, ["MUEBLERIA"], A),                                        // 1 token de descripción
  filaMsi(154, ["TIENDA", "DE", "ROPA", "SUR"], B),                      // 4 tokens
  filaMsi(168, ["SERVICIO", "TECNICO", "DE", "LA", "ZONA", "NORTE"], C), // 6 tokens
]);

// ─── el perfil mismo ─────────────────────────────────────────────────────────

test("el perfil se registra y se resuelve por id", () => {
  assert.deepEqual(perfilesMsiDisponibles(), ["amex-msi"]);
  assert.equal(perfilMsi("amex-msi"), PERFIL_MSI_AMEX);
  assert.equal(perfilMsi("no-existe"), null);
});

test("LEAK-SAFE — las etiquetas del encabezado que se trackean pasan el gate", () => {
  // `perfil.encabezado` vive en un archivo del repo. Si alguna etiqueta futura arrastrara
  // una corrida de dígitos o disparara los recognizers, esto lo dice acá y no en el commit.
  for (const [rol, etiqueta] of Object.entries(PERFIL_MSI_AMEX.encabezado)) {
    const r = anclaEsSegura(etiqueta);
    assert.equal(r.ok, true, `${rol}: ${r.motivos.join(",")}`);
  }
});

// ─── el bug que más caro sale: indexar desde la izquierda ────────────────────

test("la descripción de largo variable NO corre las columnas", () => {
  // Las tres filas tienen 1, 4 y 6 tokens de descripción. Con indexado desde la izquierda
  // cada una leería una columna distinta como plazo, y nada se quejaría.
  const filas = filasCandidatas(PAGS);
  assert.equal(filas.length, 3);
  const leidas = filas.map((f) => leerFila(f.tokens));
  assert.ok(leidas.every((r) => r.ok), "las tres filas se leen");
  assert.deepEqual(leidas.map((r) => r.promo.plazo), [3, 6, 3]);
  assert.deepEqual(leidas.map((r) => r.promo.parcialidad), [1, 4, 3]);
  assert.deepEqual(leidas.map((r) => r.promo.restantes), [2, 2, 0]);
  assert.deepEqual(leidas.map((r) => r.promo.mensualidad_centavos), [10000, 25050, 3333]);
  assert.deepEqual(leidas.map((r) => r.promo.descripcion.split(" ").length), [1, 4, 6]);
});

// ─── el encabezado como guard, no como adorno ────────────────────────────────

test("el encabezado del propio banco confirma cada columna declarada", () => {
  const enc = verificarEncabezado(PAGS, filasCandidatas(PAGS));
  assert.equal(enc.ok, true, `faltantes: ${enc.faltantes.join(",")}`);
  assert.deepEqual(enc.faltantes, []);
});

test("SABOTAJE — si el encabezado no alinea con una columna, se RECHAZA la lectura", () => {
  // Se corre "Saldo"/"pendiente" fuera de la banda de su columna. La tabla sigue teniendo
  // la misma firma y su aritmética interna sigue cerrando: sin este guard, se leería igual.
  const encRoto = ENCABEZADO.map((w) =>
    (w.texto === "Saldo" || w.texto === "pendiente") ? { ...w, x: w.x - 120, x2: w.x2 - 120 } : w);
  const pags = pagina([filaMsi(140, ["MUEBLERIA"], A)], encRoto);
  const enc = verificarEncabezado(pags, filasCandidatas(pags));
  assert.equal(enc.ok, false);
  assert.ok(enc.faltantes.includes("saldo_pendiente"), `faltantes: ${enc.faltantes.join(",")}`);

  const r = leerPromos(pags);
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, "encabezado-no-verificado");
  assert.deepEqual(r.promos, [], "no devuelve promos a medias");
});

test("el encabezado se junta a través de RENGLONES, no dentro de uno solo", () => {
  // "Fecha" y "original" viven en renglones distintos. Comparar renglón por renglón no
  // encontraría nunca una etiqueta de dos palabras — sería un guard que falla por
  // tipografía y no por semántica, y bloquearía toda lectura correcta.
  const enc = verificarEncabezado(PAGS, filasCandidatas(PAGS));
  assert.equal(enc.columnas.dia_original, true);
  assert.equal(enc.columnas.tasa_anual, true, "'tasa de interés anual' cruza tres renglones");
});

// ─── coherencia: la ecuación elige, no el criterio ───────────────────────────

test("la coherencia de fila usa (plazo − parcialidad), no (plazo − parcialidad + 1)", () => {
  const p = leerFila(filaMsi(140, ["X"], A).map((w) => w.texto)).promo;
  assert.equal(coherenciaDeFila(p).ok, true);
  // La lectura alternativa —que invertiría el horizonte— no cierra:
  const alterno = { ...p, restantes: p.plazo - p.parcialidad + 1 };
  assert.equal(coherenciaDeFila(alterno).ok, false, "si esto pasara, la ecuación no distinguiría nada");
});

test("la tolerancia es del tamaño del redondeo, no un cheque en blanco", () => {
  const base = leerFila(filaMsi(140, ["X"], A).map((w) => w.texto)).promo;
  const desviada = (c) => ({ ...base, saldo_centavos: base.saldo_centavos + c });
  assert.equal(coherenciaDeFila(desviada(40)).ok, true, "40 centavos es redondeo");
  assert.equal(coherenciaDeFila(desviada(60)).ok, false, "60 centavos ya no");
  assert.equal(coherenciaDeFila(desviada(40), 1).ok, false, "con tolerancia 1 nada se perdona");
});

test("SABOTAJE — una fila que no cuadra rechaza la lectura ENTERA, no se descarta sola", () => {
  const roto = { ...A, saldo: "500.00" }; // no es mensualidad × restantes por ningún lado
  const pags = pagina([filaMsi(140, ["MUEBLERIA"], roto), filaMsi(154, ["OTRA", "COSA", "MAS", "AQUI"], B)]);
  const r = leerPromos(pags);
  assert.equal(r.ok, false);
  assert.deepEqual(r.promos, [], "una promo que sí cuadraba tampoco sale: nada a medias");
  assert.ok(r.errores.some((e) => e.motivo.includes("saldo-no-cuadra")));
});

test("SABOTAJE — una fila ilegible tampoco se cae del calendario en silencio", () => {
  const roto = { ...A, n: "9", m: "3" }; // parcialidad 9 de 3
  const pags = pagina([filaMsi(140, ["MUEBLERIA"], roto)]);
  const r = leerPromos(pags);
  assert.equal(r.ok, false);
  assert.equal(r.omitidas[0].motivo, "parcialidad-fuera-de-rango");
  assert.ok(r.errores.some((e) => e.motivo === "filas-omitidas"));
});

// ─── la lectura completa ─────────────────────────────────────────────────────

test("leerPromos reconcilia el conteo y reporta la holgura usada", () => {
  const r = leerPromos(PAGS);
  assert.equal(r.ok, true, JSON.stringify(r.errores));
  assert.equal(r.promos.length, 3);
  assert.equal(r.meta.candidatas, 3);
  assert.equal(r.meta.reconciliado, true);
  assert.equal(r.meta.encabezado_verificado, true);
  assert.equal(r.meta.filas_con_holgura, 0, "las fixtures cuadran al centavo");
  assert.equal(r.meta.tolerancia_centavos, 50);
});

test("sin tabla no se inventa una lectura vacía exitosa", () => {
  const r = leerPromos([{ numero: 1, palabras: [W(60, 100, "PAGINA"), W(120, 100, "SIN"), W(160, 100, "TABLA")] }]);
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, "sin-tabla-de-promociones");
});

// ─── descubrir un emisor nuevo ───────────────────────────────────────────────

test("el censo separa 'no hay tabla' de 'no estoy leyendo los montos'", () => {
  // Las dos hipótesis producen la misma firma pobre. El censo es lo único que las distingue.
  const pag = (toks) => [{ numero: 1, palabras: toks.map((t, i) => W(60 + i * 40, 100, t)) }];

  const sano = censoDeFormas(pag(["COMPRA", "1,234.56", "99.00", "12", "0.00%"]));
  assert.equal(sano.formas.IMPORTE, 2);
  assert.equal(sano.casi_total, 0);
  assert.equal(sano.sospecha_de_lectura, false);

  // Lo mismo, pero como lo devuelve un OCR que confunde el punto con la coma y 0 con O.
  const ocr = censoDeFormas(pag(["COMPRA", "1.234,56", "99,00", "1,O34.00", "1,234", "12"]));
  assert.equal(ocr.formas.IMPORTE, 0, "ni uno solo parsea");
  assert.equal(ocr.casi_importes.coma_decimal, 2);
  assert.equal(ocr.casi_importes.con_letras, 1);
  assert.equal(ocr.casi_importes.miles_sin_decimal, 1);
  assert.equal(ocr.sospecha_de_lectura, true, "cuatro montos caídos y cero reconocidos");
});

test("el umbral de sospecha no se dispara con dos tokens raros y sí con cero importes", () => {
  const pag = (toks) => [{ numero: 1, palabras: toks.map((t, i) => W(60 + i * 40, 100, t)) }];
  assert.equal(censoDeFormas(pag(["1.234,56", "99,00"])).sospecha_de_lectura, false, "dos caídos: ruido");
  assert.equal(censoDeFormas(pag(["1.234,56", "99,00", "7,50"])).sospecha_de_lectura, true,
    "tres caídos y CERO importes reconocidos ya no es ruido");
});

test("el censo NO cuenta fechas ni códigos como montos caídos", () => {
  // El falso positivo que medí sobre un Amex con capa de texto limpia: 26 "casi-importes"
  // que eran fechas y códigos. Con eso, el veredicto "no concluyente" se dispara solo y deja
  // de significar algo — un guard que grita siempre es un guard apagado.
  const pag = (toks) => [{ numero: 1, palabras: toks.map((t, i) => W(60 + i * 40, 100, t)) }];
  const c = censoDeFormas(pag(["19/07/26", "2026-07", "REF-4471", "A.C.", "15/JUL/2026", "1.2"]));
  assert.equal(c.casi_total, 0, `bolsas: ${JSON.stringify(c.casi_importes)}`);
  // y no por eso deja de ver un monto realmente roto en medio del mismo documento
  const d = censoDeFormas(pag(["19/07/26", "1.234,56", "2026-07", "99,00", "7,50"]));
  assert.equal(d.casi_importes.coma_decimal, 3);
  assert.equal(d.casi_total, 3);
});

test("el censo no levanta sospecha por un puñado de tokens raros", () => {
  const muchos = Array.from({ length: 40 }, () => "1,234.56");
  const pag = [{ numero: 1, palabras: [...muchos, "1.234,56"].map((t, i) => W(60 + i * 40, 100, t)) }];
  const c = censoDeFormas(pag);
  assert.equal(c.formas.IMPORTE, 40);
  assert.equal(c.casi_total, 1);
  assert.equal(c.sospecha_de_lectura, false, "1 caído contra 40 leídos no invalida nada");
});

test("esCandidataATabla pide 2+ importes, no uno", () => {
  assert.equal(esCandidataATabla("TXT|IMPORTE"), false, "una línea de total no es una tabla");
  assert.equal(esCandidataATabla("TXT|DD|IMPORTE|IMPORTE"), true);
  assert.equal(esCandidataATabla(PERFIL_MSI_AMEX.firma), true);
});

test("la distribución ordena por EN CUÁNTOS ESTADOS aparece, no por cuántas filas", () => {
  // La trampa: una firma con muchísimas filas en UN solo mes es casi siempre ruido; una con
  // pocas filas TODOS los meses es una tabla. Ordenar por volumen enterraría la buena.
  const d = distribucionDeFirmas([
    new Map([["A|IMPORTE|IMPORTE", 3], ["RUIDO|IMPORTE|IMPORTE", 90]]),
    new Map([["A|IMPORTE|IMPORTE", 4]]),
    new Map([["A|IMPORTE|IMPORTE", 2]]),
  ]);
  assert.deepEqual(d.map((g) => g.firma), ["A|IMPORTE|IMPORTE", "RUIDO|IMPORTE|IMPORTE"]);
  assert.deepEqual(d[0], { firma: "A|IMPORTE|IMPORTE", archivos: 3, filas: 9 });
  assert.equal(d[1].archivos, 1, "90 filas en un mes solo sigue siendo un mes solo");
});

test("la distribución descarta lo que no tiene forma de tabla de dinero", () => {
  const d = distribucionDeFirmas([new Map([["TXT|TXT", 50], ["TXT|IMPORTE", 20]])]);
  assert.deepEqual(d, [], "ni el texto suelto ni una línea de un solo importe");
});

test("la coincidencia con perfiles se pregunta sobre el CONJUNTO, no por archivo", () => {
  // El cero por archivo mentía: en un estado de otro banco es cero por construcción, y se
  // lee como "no hay tabla" cuando dice "pregunté por el emisor equivocado".
  const santander = [new Map([["TXT|DD|IMPORTE|PORCENTAJE|IMPORTE", 6]]), new Map([["TXT|IMPORTE|IMPORTE", 2]])];
  const [c] = coincidenciaConPerfiles(santander);
  assert.equal(c.perfil, "amex-msi");
  assert.equal(c.reconocido, false, "ningún estado matchea: hace falta un perfil nuevo");
  assert.equal(c.archivos, 0);

  const amex = [new Map([[PERFIL_MSI_AMEX.firma, 7]]), new Map([[PERFIL_MSI_AMEX.firma, 4]])];
  const [d] = coincidenciaConPerfiles(amex);
  assert.equal(d.reconocido, true);
  assert.deepEqual([d.archivos, d.filas], [2, 11]);
});

test("contar SÓLO la firma conocida no distingue 'otro emisor' de 'sin tabla'", () => {
  // Es el agujero que tenía `--inspeccionar`: daba 0 en los dos casos. La distribución sí
  // los separa — acá hay una tabla estable, aunque no sea la de Amex.
  const otroEmisor = [
    new Map([["TXT|DD|IMPORTE|PORCENTAJE|IMPORTE", 6]]),
    new Map([["TXT|DD|IMPORTE|PORCENTAJE|IMPORTE", 6]]),
  ];
  assert.equal(otroEmisor[0].get(PERFIL_MSI_AMEX.firma) ?? 0, 0, "cero con la firma de Amex");
  const d = distribucionDeFirmas(otroEmisor);
  assert.equal(d.length, 1);
  assert.equal(d[0].archivos, 2, "pero la distribución ve una tabla que se repite");
});

// ─── LA falsación: la dirección del horizonte ────────────────────────────────

// El helper AFIRMA que la lectura salió bien antes de devolver nada. Sin esto, una lectura
// rechazada devuelve `[]`, el calendario sale vacío y varios tests de acá abajo pasarían en
// verde sin haber probado nada — el mismo modo de falla que un sabotaje que nunca entró.
const promosDe = (pags) => {
  const r = leerPromos(pags);
  assert.equal(r.ok, true, `la fixture no se pudo leer: ${JSON.stringify(r.errores)}`);
  return r.promos;
};
const estadoCon = (over) => pagina([filaMsi(140, ["MUEBLERIA"], { ...A, ...over })]);

test("avanceEntreEstados confirma que la parcialidad AVANZA un lugar por mes", () => {
  const r = avanceEntreEstados([
    { periodo: "2026-05", promos: promosDe(estadoCon({ n: "1", saldo: "200.00" })) },
    { periodo: "2026-06", promos: promosDe(estadoCon({ n: "2", saldo: "100.00" })) },
    { periodo: "2026-07", promos: promosDe(estadoCon({ n: "3", saldo: "0.00" })) },
  ]);
  assert.equal(r.ok, true, JSON.stringify(r.violaciones));
  assert.equal(r.promos_seguidas, 1);
  assert.equal(r.transiciones, 2);
});

test("SABOTAJE — si la columna fuera 'las que faltan', decrecería y esto lo dice", () => {
  // Éste es EL error que invierte la respuesta: leer 1 de 3 como "queda 1" en vez de
  // "quedan 2". La coherencia de una fila sola no lo distingue; el paso del tiempo sí.
  const r = avanceEntreEstados([
    { periodo: "2026-05", promos: promosDe(estadoCon({ n: "3", saldo: "0.00" })) },
    { periodo: "2026-06", promos: promosDe(estadoCon({ n: "2", saldo: "100.00" })) },
  ]);
  assert.equal(r.ok, false);
  assert.equal(r.violaciones[0].esperado, 1);
  assert.equal(r.violaciones[0].observado, -1);
});

test("un salto de dos meses exige un avance de dos, no de uno", () => {
  const r = avanceEntreEstados([
    { periodo: "2026-05", promos: promosDe(estadoCon({ n: "1", saldo: "200.00" })) },
    { periodo: "2026-07", promos: promosDe(estadoCon({ n: "2", saldo: "100.00" })) },
  ]);
  assert.equal(r.ok, false, "con un mes salteado, +1 es un hueco, no una confirmación");
  assert.equal(r.violaciones[0].esperado, 2);
});

test("sin transiciones NO hay verde: un solo estado no puede refutar nada", () => {
  const r = avanceEntreEstados([{ periodo: "2026-07", promos: promosDe(PAGS) }]);
  assert.equal(r.concluyente, false);
  assert.equal(r.ok, false, "'no encontré violaciones' con cero pruebas no es 'está bien'");
  assert.equal(r.transiciones, 0);
});

test("claveDePromo une la misma compra a través de estados, y separa compras distintas", () => {
  const p = promosDe(PAGS);
  assert.equal(claveDePromo(p[0]), claveDePromo({ ...p[0], parcialidad: 2, saldo_centavos: 10000 }));
  assert.notEqual(claveDePromo(p[0]), claveDePromo(p[1]));
  assert.notEqual(claveDePromo(p[0]), claveDePromo({ ...p[0], dia_original: 6 }),
    "misma tienda, otro día = otra compra");
});

test("distanciaEnMeses cruza el año", () => {
  assert.equal(distanciaEnMeses("2025-12", "2026-03"), 3);
  assert.equal(distanciaEnMeses("2026-03", "2026-03"), 0);
  assert.equal(distanciaEnMeses("2026-03", "2025-12"), -3);
});

// ─── el calendario, que es la respuesta ──────────────────────────────────────

test("el calendario dice cuánto cae cada mes y en cuál se libera", () => {
  const cal = calendario(promosDe(PAGS), "2026-07");
  assert.equal(cal.meses.length, 2, "el horizonte lo fija la promo más larga que sigue viva");
  assert.deepEqual(cal.meses.map((m) => m.periodo), ["2026-08", "2026-09"]);
  // A (100.00) y B (250.50) siguen vivas dos meses; C ya terminó y no aporta a ninguno.
  assert.deepEqual(cal.meses.map((m) => m.centavos), [35050, 35050]);
  assert.deepEqual(cal.meses.map((m) => m.promos), [2, 2]);
  assert.deepEqual(cal.meses.map((m) => m.liberan), [0, 2]);
  assert.equal(cal.meses[1].centavos_que_liberan, 35050);
  assert.equal(cal.ultimo_mes_comprometido, "2026-09");
  assert.equal(cal.promos_vivas, 2);
  assert.equal(cal.promos_cerradas, 1);
  assert.equal(cal.total_comprometido_centavos, 20000 + 50100 + 0);
});

test("el calendario declara el descuadre entre lo derivado y lo que dice el banco", () => {
  const cal = calendario(promosDe(PAGS), "2026-07");
  assert.equal(cal.reconciliacion.delta_centavos, 0, "las fixtures cuadran al centavo");
  assert.equal(cal.reconciliacion.es_redondeo, true);
});

test("dos centavos de redondeo se explican; una mensualidad entera de desvío NO", () => {
  // El banco ajusta la última parcialidad por centavos: el saldo declarado y
  // mensualidad × restantes no dan exactamente igual. Eso se nombra, no se tapa.
  const p = promosDe(PAGS);
  const conRedondeo = p.map((x) => (x.restantes > 0 ? { ...x, saldo_centavos: x.saldo_centavos - 1 } : x));
  const a = calendario(conRedondeo, "2026-07");
  assert.equal(a.reconciliacion.delta_centavos, 2, "dos promos vivas, un centavo cada una");
  assert.equal(a.reconciliacion.es_redondeo, true);

  const conBoquete = p.map((x) => (x.restantes > 0 ? { ...x, saldo_centavos: x.saldo_centavos - 20000 } : x));
  const b = calendario(conBoquete, "2026-07");
  assert.equal(b.reconciliacion.es_redondeo, false, "eso ya no es redondeo y no puede pasar como tal");
});

test("una promo terminada no aporta a ningún mes futuro", () => {
  const cal = calendario(promosDe(pagina([filaMsi(140, ["SOLO", "ESTA", "PROMO", "AQUI"], C)])), "2026-07");
  assert.deepEqual(cal.meses, []);
  assert.equal(cal.ultimo_mes_comprometido, null);
  assert.equal(cal.promos_vivas, 0);
});

test("el calendario cruza el fin de año sin inventar un mes 13", () => {
  const cal = calendario(promosDe(pagina([filaMsi(140, ["X"], { ...A, n: "1", m: "3", saldo: "200.00" })])), "2026-11");
  assert.deepEqual(cal.meses.map((m) => m.periodo), ["2026-12", "2027-01"]);
});
