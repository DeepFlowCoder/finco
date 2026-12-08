// SPEC-F2§B11-EST — DÓNDE ESTÁ LA TABLA, INFERIDO DE LA PÁGINA.
//
// Fixtures 100% SINTÉTICAS: ni un comercio, ni un monto, ni un folio real toca este archivo.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO, y por qué cada uno importa:
//   · que la inferencia CAMBIE una lectura que hoy funciona (el control NEGATIVO — sin él, una
//     inferencia que siempre dice algo pasaría todo lo demás);
//   · que el literal deje de ganar cuando el banco SÍ imprime su etiqueta;
//   · que el pie se busque sólo en la COLA de la tabla (la sección A MESES viene después y
//     comparte columna: ahí el pie queda en MEDIO, y buscarlo al final devuelve `null` justo en
//     el documento que este encargo existe para arreglar);
//   · que la PORTADA —que también alinea importes— se lea como una tabla y su «pie» corte el
//     detalle antes de que empiece;
//   · que la columna se escriba como una `x` en vez de derivarse (se corre el documento en los
//     DOS sentidos: la lección del recibo 0147 §green);
//   · y que alguien vuelva a leer EL ÚLTIMO IMPORTE de la fila en vez del de la columna.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, agruparFilas, parseImporteACentavos,
  extraerMovimientos, extraerTotalesSantanderCredito, verificarContraTotales,
  limiteDetalleSantanderCredito, ejesDeImporte, tablasDelEje, estructuraDePagina,
  estructuraDelDocumento, estructuraInferida, columnaDeLaFila, importesEnLaColumna,
  SIN_ESTRUCTURA, SIN_PARTE, MIN_RENGLONES_DE_COLUMNA, pieCierraLaTabla,
} from "./pdf-estado.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const pags = (n) => parsePaginas(readFileSync(join(FIX, `estado-santander-credito-${n}.xhtml`), "utf8"));
const P = () => PERFILES["santander-crédito"];

/** EL PERFIL COMO ERA ANTES DE ESTE TRABAJO: alcance sólo por literal, importe = último token. */
const ANTES = () => ({
  ...P(),
  calibrar: undefined,
  limiteDeDetalle: (p) => limiteDetalleSantanderCredito(p),
  leerCentavos: (tokens) => parseImporteACentavos(tokens[tokens.length - 1]),
});

const leer = (pgs, perfil) => {
  const t = extraerTotalesSantanderCredito(pgs);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil });
  return {
    filas: r.filas.length,
    montos: r.filas.map((f) => f.monto_centavos),
    cuadre: t.verificable ? verificarContraTotales(r.filas, t) : { ok: null, motivo: t.motivo },
  };
};

/** Corre el DOCUMENTO entero `d` puntos a la derecha. Un número escrito no se mueve con el papel. */
const correr = (pgs, d) => pgs.map((pg) => ({
  ...pg, palabras: pg.palabras.map((w) => ({ ...w, x: w.x + d, x2: w.x2 + d })),
}));

// ── EL CONTROL NEGATIVO ─────────────────────────────────────────────────────────────────────
// Va primero a propósito. Una inferencia que SIEMPRE encuentra una tabla pasaría todos los
// tests de abajo y habría cambiado en silencio lo único que ya funcionaba.
test("§B11-EST-1 — sobre el estado LIMPIO la inferencia no mueve NADA, y coincide con el literal", () => {
  const pgs = pags("sintetico");
  assert.deepEqual(leer(pgs, P()), leer(pgs, ANTES()), "misma lectura, mismos montos, mismo cuadre");
  // …y no por no haber mirado: la estructura se infirió, y su pie es EXACTAMENTE el del literal.
  const est = estructuraInferida(pgs);
  assert.deepEqual(est.pie, limiteDetalleSantanderCredito(pgs), "el inferido y el literal son el MISMO renglón");
  assert.deepEqual(est.encabezado, { pagina: 2, fila: 3 }, "y el encabezado del detalle queda localizado");
});

test("§B11-EST-2 — el LITERAL gana cuando el banco imprime su etiqueta: el orden es la decisión", () => {
  // La inferencia ocupa el hueco que la redacción deja VACÍO; no compite con la palabra del banco.
  const pgs = pags("sintetico");
  const roto = { ...P(), calibrar: undefined };
  // Con la estructura apagada, el alcance sigue saliendo del literal y la lectura no cambia.
  assert.deepEqual(leer(pgs, roto).filas, 4);
  assert.deepEqual(P().limiteDeDetalle(pgs), limiteDetalleSantanderCredito(pgs));
});

// ── (1) EL PIE QUE EL LITERAL NO VE ─────────────────────────────────────────────────────────
test("§B11-EST-3 — pie que el literal no ve: ANTES el alcance queda ABIERTO y el cuadre se rompe", () => {
  const pgs = pags("pie-no-literal");
  // El JUEZ lee sus totales igual —`importeTrasEtiqueta` desliza una ventana por la fila— así
  // que lo que falla no es leer el pie: es SABER DÓNDE ESTÁ.
  const t = extraerTotalesSantanderCredito(pgs);
  assert.equal(t.verificable, true, "el juez lee cargos y abonos sin problema");
  assert.equal(limiteDetalleSantanderCredito(pgs), null, "y el alcance NO lo encuentra: `^total` contra el renglón entero");
  const antes = leer(pgs, ANTES());
  assert.equal(antes.filas, 6, "entran las 2 filas de la sección A MESES");
  assert.equal(antes.cuadre.ok, false);
  assert.equal(antes.cuadre.delta_centavos, -350000, "exactamente la Σ de la sección que sobra");
});

test("§B11-EST-4 — …y DESPUÉS la estructura lo halla por lo que ES: cuadra EXACTO", () => {
  const pgs = pags("pie-no-literal");
  const est = estructuraInferida(pgs);
  assert.deepEqual(est.pie, { pagina: 2, fila: 11 }, "el renglón que corta la racha de datos colgando de su columna");
  const d = leer(pgs, P());
  assert.equal(d.filas, 4);
  assert.equal(d.cuadre.ok, true);
  assert.equal(d.cuadre.delta_centavos, 0, "al centavo, y sin tocar una tolerancia");
});

test("§B11-EST-5 — el pie NO está siempre al final: la sección A MESES viene después y comparte columna", () => {
  // Éste es el sabotaje que se escribió DOS veces. La primera versión de `pieDeLaBanda` buscaba
  // los renglones de resumen en la COLA de la banda, y sobre este documento devolvía `null`:
  // después del pie hay más filas de datos (las de a meses), así que el pie queda EN MEDIO.
  const pgs = pags("pie-no-literal");
  const pg = estructuraDePagina(pgs[1]);
  assert.equal(pg.ok, true);
  assert.equal(pg.tablas.length, 2, "el detalle y la sección A MESES son DOS tablas de la misma columna");
  assert.deepEqual(pg.tablas[0].pie, { desde: 11, hasta: 12, renglones: 2 }, "la primera tiene pie");
  assert.equal(pg.tablas[1].pie, null, "la segunda no: el documento no la totaliza");
  // Y la cola de la ÚLTIMA tabla no tiene resúmenes: buscar ahí no habría hallado nada.
  const filas = agruparFilas(pgs[1].palabras);
  assert.equal(filas.length - 1, pg.tablas[1].hasta, "la última fila del documento es un DATO");
});

test("§B11-EST-6 — un renglón de resumen que PRECEDE a los datos no es un pie", () => {
  // Un `SALDO ANTERIOR` que abre la sección cuelga de la misma columna y no trae fecha. Tomarlo
  // por pie cortaría el detalle ANTES de que empiece — el mismo fallo que el alcance se prohíbe
  // al no anclar en `/^total/`.
  const filas = [
    [{ texto: "SALDO", x: 48, x2: 76, y: 10 }, { texto: "1,000.00", x: 535, x2: 580, y: 10 }],
    [{ texto: "05-ENE-2026", x: 48, x2: 109, y: 20 }, { texto: "A", x: 120, x2: 130, y: 20 }, { texto: "100.00", x: 546, x2: 580, y: 20 }],
    [{ texto: "06-ENE-2026", x: 48, x2: 109, y: 30 }, { texto: "B", x: 120, x2: 130, y: 30 }, { texto: "200.00", x: 546, x2: 580, y: 30 }],
    [{ texto: "TOTAL", x: 48, x2: 76, y: 40 }, { texto: "300.00", x: 546, x2: 580, y: 40 }],
  ];
  const tablas = tablasDelEje(filas, [0, 1, 2, 3]);
  assert.equal(tablas.length, 1);
  assert.deepEqual(tablas[0].datos, [1, 2], "el resumen de arriba NO es parte de los datos");
  assert.deepEqual(tablas[0].pieCandidato, { desde: 3, hasta: 3, renglones: 1 }, "y el candidato es el de ABAJO");
  assert.equal(tablas[0].siguienteDato, null, "no hay más datos debajo…");
  assert.equal(pieCierraLaTabla(tablas[0]), true, "…así que CIERRA la tabla");
});

// ── (2) LA PORTADA NO ES UNA TABLA ──────────────────────────────────────────────────────────
test("§B11-EST-7 — la PORTADA alinea importes y NO es una tabla: sin filas con fecha no hay pie", () => {
  // Sin este guard la página 1 —`ADEUDO DEL PERIODO ANTERIOR`, `SALDO DEUDOR TOTAL`, `LIMITE DE
  // CREDITO`, todos alineados— entregaría un «pie» en la página 1, y el alcance cortaría el
  // detalle ANTES de que empiece: el estado entero saldría `sin-movimientos-reconocidos`.
  const pg = estructuraDePagina(pags("sintetico")[0]);
  assert.equal(pg.ok, false, "la portada NO entrega estructura");
  assert.ok(Object.values(SIN_ESTRUCTURA).includes(pg.motivo), `y lo dice NOMBRADO: ${pg.motivo}`);
  // y el documento entero no toma NADA de esa página: su pie sale de la 2, donde está la tabla.
  const doc = estructuraDelDocumento(pags("sintetico"));
  assert.equal(doc.pie.pagina, 2, "el pie NO sale de la portada");
  assert.equal(doc.encabezado.pagina, 2);
  // El motivo propio: una página con importes alineados y NINGUNA fila fechada.
  const sinFechas = [
    { texto: "SALDO", x: 48, x2: 76, y: 10 }, { texto: "1,000.00", x: 546, x2: 580, y: 10 },
    { texto: "LIMITE", x: 48, x2: 80, y: 24 }, { texto: "2,000.00", x: 546, x2: 580, y: 24 },
    { texto: "PAGO", x: 48, x2: 72, y: 38 }, { texto: "3,000.00", x: 546, x2: 580, y: 38 },
  ];
  const solo = estructuraDePagina({ numero: 1, palabras: sinFechas });
  assert.equal(solo.motivo, SIN_ESTRUCTURA.SIN_FILAS_DE_DATOS);
});

test("§B11-EST-8 — un puñado de importes sueltos NO hace una columna: el soporte es un CONTEO", () => {
  const filas = [
    [{ texto: "05-ENE-2026", x: 48, x2: 109, y: 10 }, { texto: "A", x: 120, x2: 130, y: 10 }, { texto: "100.00", x: 546, x2: 580, y: 10 }],
    [{ texto: "06-ENE-2026", x: 48, x2: 109, y: 20 }, { texto: "B", x: 120, x2: 130, y: 20 }, { texto: "200.00", x: 546, x2: 580, y: 20 }],
  ];
  const pg = estructuraDePagina({ numero: 1, palabras: filas.flat() });
  assert.equal(pg.ok, false);
  assert.equal(pg.motivo, SIN_ESTRUCTURA.EJE_SIN_SOPORTE);
  assert.equal(pg.soporte, 2);
  assert.ok(pg.soporte < MIN_RENGLONES_DE_COLUMNA);
  // y una página sin un solo importe se distingue de ésta: CIEGO no es CERO.
  assert.equal(estructuraDePagina({ numero: 1, palabras: [] }).motivo, SIN_ESTRUCTURA.SIN_IMPORTES);
});

// ── (3) LA COLUMNA SE DERIVA, NO SE ESCRIBE ─────────────────────────────────────────────────
test("§B11-EST-9 — se corre el documento en los DOS sentidos y la columna se mueve con él", () => {
  // La lección del recibo 0147 §green: empujar el papel hacia donde una constante escrita sigue
  // valiendo NO falsa nada. Hay que moverlo también POR DEBAJO de ella.
  const base = estructuraDePagina(pags("sintetico")[1]).columna;
  for (const d of [+120, -400]) {
    const movido = estructuraDePagina(correr(pags("sintetico"), d)[1]).columna;
    assert.equal(movido.x2, base.x2 + d, `la columna sigue al papel (${d} pt)`);
    assert.equal(movido.soporte, base.soporte, "y con el mismo soporte");
  }
  // …y la LECTURA entera sobrevive al viaje, en los dos sentidos.
  for (const d of [+120, -400]) {
    assert.deepEqual(leer(correr(pags("sintetico"), d), P()).montos, leer(pags("sintetico"), P()).montos);
  }
});

// ── (4) EL IMPORTE SALE DE LA COLUMNA, NO DEL ORDEN ─────────────────────────────────────────
test("§B11-EST-10 — leer EL ÚLTIMO importe pierde el que importa, y el cuadre lo acusa", () => {
  // ESTE es el test que se pone rojo si alguien vuelve a `tokens[tokens.length - 1]`.
  const pgs = pags("columna-no-es-la-ultima");
  const antes = leer(pgs, ANTES());
  assert.deepEqual(antes.montos, [-5500, -250000, -1700, 400000], "se leyó la columna MONTO ORIGINAL");
  assert.equal(antes.cuadre.ok, false);
  assert.equal(antes.cuadre.direccion, "sobra");

  const d = leer(pgs, P());
  assert.deepEqual(d.montos, [-100000, -250000, -30000, 400000], "el de la columna que el banco llamó IMPORTE");
  assert.equal(d.cuadre.ok, true);
  assert.equal(d.cuadre.delta_centavos, 0);
});

test("§B11-EST-11 — el NOMBRE es la autoridad: con encabezado, la columna es la DECLARADA", () => {
  const pgs = pags("columna-no-es-la-ultima");
  const est = estructuraInferida(pgs);
  const c = columnaDeLaFila(est, 2, 3); // la primera fila de datos del detalle
  assert.equal(c.autoridad, "declarada", "el encabezado la llamó IMPORTE");
  const filas = agruparFilas(pgs[1].palabras);
  const enColumna = importesEnLaColumna(filas[3], c);
  assert.equal(enColumna.length, 1);
  assert.equal(parseImporteACentavos(enColumna[0].texto), 100000);
});

test("§B11-EST-12 — la columna DESEMPATA y JAMÁS veta: cero importes bajo ella no borra la fila", () => {
  // Diferencia deliberada con §D1: allá una columna `MONTO` declarada y vacía NIEGA, porque ese
  // renglón ya está FUERA del cuadre. Acá el renglón ES un movimiento, y dejarlo caer le quita
  // una fila a la Σ que este encargo existe para cerrar.
  const pgs = pags("columna-no-es-la-ultima");
  const est = estructuraInferida(pgs);
  const filas = agruparFilas(pgs[1].palabras);
  // una fila inventada, con su importe MUY lejos de la columna del detalle
  const lejos = [
    { texto: "05-ENE-2026", x: 48, x2: 109, y: 300 },
    { texto: "COMERCIO", x: 180, x2: 240, y: 300 },
    { texto: "99.00", x: 40, x2: 74, y: 300 },
  ];
  const c = columnaDeLaFila(est, 2, 3);
  assert.equal(importesEnLaColumna(lejos, c).length, 0, "no cae bajo la columna");
  assert.equal(
    P().leerCentavos(lejos.map((w) => w.texto), lejos, est, { pagina: 2, fila: 3 }),
    9900,
    "y aun así se lee: la regla de siempre, no un descarte",
  );
  assert.ok(filas.length > 0);
});

test("§B11-EST-13 — sin estructura (llamador sin geometría) el lector se comporta EXACTAMENTE como antes", () => {
  const tokens = ["05-ENE-2026", "06-ENE-2026", "COMERCIO", "1,234.56"];
  assert.equal(P().leerCentavos(tokens), 123456, "sin `palabras`, sin `ctx` y sin `pos`: el último");
});

// ── (5) LA MECÁNICA ─────────────────────────────────────────────────────────────────────────
test("§B11-EST-14 — el SOPORTE de un eje cuenta RENGLONES, no importes", () => {
  // Una sola fila con tres importes en la misma columna es UNA fila. Contar tokens haría que una
  // fila rara pareciera una tabla, que es justo lo que el mínimo existe para impedir.
  const filas = [[
    { texto: "A", x: 10, x2: 20, y: 10 },
    { texto: "1.00", x: 560, x2: 580, y: 10 },
    { texto: "2.00", x: 560, x2: 580, y: 10 },
    { texto: "3.00", x: 560, x2: 580, y: 10 },
  ]];
  const [eje] = ejesDeImporte(filas);
  assert.equal(eje.soporte, 1);
});

test("§B11-EST-15 — `estructuraInferida` es memoizada por el ARREGLO de páginas", () => {
  // Misma razón que `alcanceHSBC`: varios recorridos del mismo documento no pueden dar respuestas
  // distintas el día que la derivación deje de ser determinista.
  const pgs = pags("sintetico");
  assert.equal(estructuraInferida(pgs), estructuraInferida(pgs));
  assert.notEqual(estructuraInferida(pgs), estructuraInferida(pags("sintetico")));
});

test("§B11-EST-16 — la inferencia NO toca a ningún otro perfil", () => {
  // `calibrar` con estructura inferida lo declara EXACTAMENTE un perfil. Los demás siguen con lo
  // suyo (o sin nada), y eso se afirma acá para que agregarlo a otro sea una decisión visible.
  const conEstructura = Object.values(PERFILES)
    .filter((p) => typeof p.calibrar === "function" && p.calibrar([{ numero: 1, palabras: [] }])?.paginas)
    .map((p) => p.id);
  assert.deepEqual(conEstructura, ["santander-crédito"]);
});

test("§B11-EST-17 — cuando los DOS hallan pie y NO coinciden, manda el LITERAL", () => {
  // El orden es la decisión: la redacción es la palabra del banco y no hay evidencia mejor; la
  // estructura ocupa el hueco que la redacción deja VACÍO. Acá el OCR perdió el importe del pie
  // (el renglón de la etiqueta ya no cuelga de la columna) y la estructura señalaría el renglón
  // de abajo — pero el banco ya dijo dónde cierra su tabla.
  const filas = [
    [{ texto: "FECHA", x: 48, x2: 76, y: 10 }, { texto: "DESCRIPCION", x: 180, x2: 241, y: 10 }, { texto: "IMPORTE", x: 520, x2: 559, y: 10 }],
    [{ texto: "05-ENE-2026", x: 48, x2: 109, y: 20 }, { texto: "A", x: 180, x2: 190, y: 20 }, { texto: "100.00", x: 546, x2: 580, y: 20 }],
    [{ texto: "06-ENE-2026", x: 48, x2: 109, y: 30 }, { texto: "B", x: 180, x2: 190, y: 30 }, { texto: "200.00", x: 546, x2: 580, y: 30 }],
    [{ texto: "07-ENE-2026", x: 48, x2: 109, y: 40 }, { texto: "C", x: 180, x2: 190, y: 40 }, { texto: "300.00", x: 546, x2: 580, y: 40 }],
    [{ texto: "TOTAL", x: 48, x2: 76, y: 50 }, { texto: "DE", x: 80, x2: 91, y: 50 }, { texto: "CARGOS", x: 94, x2: 127, y: 50 }],
    [{ texto: "SUBTOTAL", x: 48, x2: 100, y: 60 }, { texto: "600.00", x: 546, x2: 580, y: 60 }],
  ];
  const pgs = [{ numero: 1, palabras: filas.flat() }];
  assert.deepEqual(limiteDetalleSantanderCredito(pgs), { pagina: 1, fila: 4 }, "el literal ve su etiqueta");
  assert.deepEqual(estructuraDelDocumento(pgs).pie, { pagina: 1, fila: 5 }, "la estructura señalaría el de abajo");
  assert.deepEqual(P().limiteDeDetalle(pgs), { pagina: 1, fila: 4 }, "y manda el LITERAL");
});

test("§B11-EST-18 — un EJE se pregunta por su BORDE DERECHO; una columna DECLARADA, por solape", () => {
  // Las dos pertenencias NO son la misma pregunta, y el falsador lo encontró: mientras todas las
  // fixtures tuvieran encabezado, la rama INFERIDA no se estaba comprobando.
  //   · una columna DECLARADA es el TRAMO que ocupa su rótulo ⇒ solape (lo que §D1 hace con MONTO);
  //   · un EJE es una alineación DERECHA —es de donde salió— ⇒ su borde derecho. Por solape
  //     admitiría cualquier importe que empiece a su izquierda y termine lejos, que es justo el
  //     vecino del que hay que distinguirlo.
  const alineado = { texto: "300.00", x: 546, x2: 580, y: 10 };
  const corrido = { texto: "123,456.78", x: 505, x2: 562, y: 10 }; // solapa la banda, no comparte borde
  const fila = [corrido, alineado];

  const eje = { col: { x: 524, x2: 580 }, autoridad: "inferida" };
  assert.deepEqual(importesEnLaColumna(fila, eje), [alineado], "el eje se queda SÓLO con el alineado");

  const declarada = { col: { x: 524, x2: 580 }, autoridad: "declarada" };
  assert.equal(importesEnLaColumna(fila, declarada).length, 2, "el rótulo abarca los dos: ahí la columna no desempata");

  assert.deepEqual(importesEnLaColumna(fila, null), [], "sin columna, nada");
});

// ── LOS TRES DEFECTOS QUE ENCONTRÓ LA REVISIÓN, cada uno MEDIDO antes de arreglarlo ─────────
// Los tres sólo muerden donde el literal NO halla pie, o sea en los 8 de 9 estados de `likeu`
// que este trabajo existe para arreglar. Con el literal presente, el literal gana y no se notan.
// Ésa es exactamente la clase de defecto que no se ve leyendo el código.

const W = (t, x, x2, y) => ({ texto: t, x, x2, y });

test("§B11-EST-19 — UN renglón fechado en la PORTADA no puede producir un pie en la página 1", () => {
  // MEDIDO antes del guard: la portada imprime `PAGO MÍNIMO AL 05-FEB-2026 … 4,000.00`, que cuelga
  // de su columna de importes y trae fecha. UNA sola fila así forma una «tabla» cuyo vecino de
  // abajo pasa por pie ⇒ el alcance cortaba en la PÁGINA 1 y el estado ENTERO salía
  // `sin-movimientos-reconocidos`. El guard de `banda-sin-filas-de-datos` NO lo atajaba: la
  // portada SÍ tenía una fila con fecha.
  const portada = [
    W("PAGO", 48, 70, 40), W("MINIMO", 74, 110, 40), W("AL", 114, 125, 40),
    W("05-FEB-2026", 130, 191, 40), W("4,000.00", 535, 580, 40),
    W("LIMITE", 48, 82, 54), W("DE", 86, 97, 54), W("CREDITO", 100, 140, 54), W("9,000.00", 535, 580, 54),
    W("SALDO", 48, 76, 68), W("ANTERIOR", 80, 125, 68), W("1,000.00", 535, 580, 68),
  ];
  const detalle = [
    W("FECHA", 48, 76, 40), W("DESCRIPCION", 180, 241, 40), W("IMPORTE", 520, 559, 40),
    W("05-ENE-2026", 48, 109, 54), W("A", 180, 190, 54), W("100.00", 546, 580, 54),
    W("06-ENE-2026", 48, 109, 68), W("B", 180, 190, 68), W("200.00", 546, 580, 68),
    W("07-ENE-2026", 48, 109, 82), W("C", 180, 190, 82), W("300.00", 546, 580, 82),
  ];
  const pgs = [{ numero: 1, palabras: portada }, { numero: 2, palabras: detalle }];
  assert.equal(estructuraDelDocumento(pgs).pie, null, "una tabla de UNA fila no entrega el pie del documento");
  assert.equal(P().limiteDeDetalle(pgs), null, "y el alcance queda como estaba ayer, no peor");
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: P() });
  assert.equal(r.filas.length, 3, "los tres movimientos entran");
  assert.deepEqual(r.errores, [], "y NO sale `sin-movimientos-reconocidos`");
});

test("§B11-EST-20 — un renglón sin fecha DENTRO del detalle INTERRUMPE, no CIERRA", () => {
  // MEDIDO antes del guard: un `INTERES ORDINARIO` (o una comisión, o una fila cuya FECHA EL OCR
  // NO SUPO LEER) tiene la misma forma que un pie. Tomándolo por pie se tiraban 2 de 5
  // movimientos, y el síntoma río abajo es un descuadre que PARECE daño de lectura — el
  // diagnóstico falso que los recibos 0121/0130/0146 existen para no repetir.
  //
  // Quien los separa es el DOCUMENTO: un pie CIERRA una tabla, y lo que viene después es OTRA
  // tabla, que declara sus propias columnas. Acá los datos siguen sin encabezado nuevo.
  const pal = [
    W("FECHA", 48, 76, 40), W("DESCRIPCION", 180, 241, 40), W("IMPORTE", 520, 559, 40),
    W("05-ENE-2026", 48, 109, 54), W("A", 180, 190, 54), W("100.00", 546, 580, 54),
    W("06-ENE-2026", 48, 109, 68), W("B", 180, 190, 68), W("200.00", 546, 580, 68),
    W("07-ENE-2026", 48, 109, 82), W("C", 180, 190, 82), W("300.00", 546, 580, 82),
    W("INTERES", 48, 87, 96), W("ORDINARIO", 92, 142, 96), W("50.00", 552, 580, 96),
    W("08-ENE-2026", 48, 109, 110), W("D", 180, 190, 110), W("400.00", 546, 580, 110),
    W("09-ENE-2026", 48, 109, 124), W("E", 180, 190, 124), W("500.00", 546, 580, 124),
  ];
  const pgs = [{ numero: 1, palabras: pal }];
  const pg = estructuraDePagina(pgs[0]);
  assert.equal(pg.tablas[0].pie, null, "el interés NO es el pie");
  assert.equal(pg.tablas[0].pie_motivo, SIN_PARTE.PIE_INTERRUMPE_LA_TABLA, "y se DICE por qué");
  assert.equal(estructuraDelDocumento(pgs).pie, null);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: P() });
  assert.equal(r.filas.length, 5, "los CINCO movimientos entran: no se tira ninguno bueno");
  assert.deepEqual(r.omitidas, []);
});

test("§B11-EST-21 — dos ejes con el MISMO soporte NO se desempatan en silencio", () => {
  // Sin encabezado hallado —el caso de 9 de 9 estados de `likeu`— quedarse con el de más a la
  // derecha REPRODUCE `tokens[tokens.length - 1]`, pero con cara de autoridad derivada del
  // documento. Se NIEGA con motivo, como `columnaLlamada` y `aliasDeInstituciones`: la lectura
  // cae a la regla de siempre —lo que hacía ayer— y el sondeo puede CONTARLO.
  const pal = [];
  for (let k = 0; k < 4; k++) {
    const y = 40 + k * 14;
    pal.push(W(`0${5 + k}-ENE-2026`, 48, 109, y), W("A", 180, 190, y),
      W(`${k + 1}00.00`, 466, 500, y), W(`${k + 1}.00`, 566, 580, y));
  }
  const pgs = [{ numero: 1, palabras: pal }];
  const pg = estructuraDePagina(pgs[0]);
  assert.equal(pg.ok, false);
  assert.equal(pg.motivo, SIN_ESTRUCTURA.EJE_AMBIGUO, "ahí no se elige columna");
  assert.equal(columnaDeLaFila(estructuraDelDocumento(pgs), 1, 0), null, "y no hay columna que preguntar");
  // …y eso NO borra una fila: se lee con la regla de siempre.
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: P() });
  assert.equal(r.filas.length, 4);
});
