import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, limiteDetalleSantanderCredito, renglonesDePie,
} from "./pdf-estado.mjs";
import {
  sondearEstado, agregarSondeos, lineasDeSondeo, lineasDeAgregado,
  PERFIL_SONDEABLE, PERFIL_FUERA_DE_ALCANCE, MOTIVOS_SILUETA, CIEGO,
} from "./sondeo-credito.mjs";
import { rayasDelPdf, verticales } from "./pdf-rayas.mjs";
import { parseFixture, pdfDeTexto, pdfDeImagen } from "../../tests/herramientas/fixture-a-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pdf-estado");
const PERFIL = PERFILES[PERFIL_SONDEABLE];

const NOMBRES = ["sintetico", "dos-pies", "importe-con-cola", "filas-fusionadas", "fechada-arriba"];
const paginasDe = (n) => parsePaginas(readFileSync(join(FIX, `estado-santander-credito-${n}.xhtml`), "utf8"));
const sondear = (n) => sondearEstado(paginasDe(n), { perfil: PERFIL });

// ── el control NEGATIVO: sobre el estado limpio, las cuatro dan CERO ─────────────────────────
// Sin él, un instrumento que contara siempre cero pasaría los otros cuatro tests… al revés: un
// instrumento que contara siempre ALGO también los pasaría. Éste es el que separa las dos cosas.
test("el estado limpio contesta CERO en las cuatro, y no por ceguera", () => {
  const c = sondear("sintetico");
  assert.equal(c.ok, true);
  assert.equal(c.pie.mas_de_un_pie, false);
  assert.equal(c.pie.total, 2);
  assert.equal(c.no_capturadas.en_alcance, 0);
  assert.equal(c.capturadas.fusionadas, 0);
  assert.equal(c.antes_del_encabezado.fechadas, 0);
  // y NO por ceguera: se halló encabezado y con su columna IMPORTE, así que el cero de (b)/(d)
  // es una MEDICIÓN («se miró y no hay») y no un «no se pudo mirar».
  assert.ok(c.antes_del_encabezado.primer_encabezado);
  assert.equal(c.encabezados.length, 3);
  assert.ok(c.encabezados.every((e) => e.columna_importe));
  assert.deepEqual(Object.values(c.no_capturadas.ciegas), [0, 0, 0]);
});

// ── (a) ─────────────────────────────────────────────────────────────────────────────────────
test("(a) dos pies: se cuentan los CUATRO renglones y se nombra el segundo", () => {
  const c = sondear("dos-pies");
  assert.equal(c.pie.total, 4);
  assert.deepEqual(c.pie.por_campo, { cargos: 2, pagos: 2 });
  assert.equal(c.pie.mas_de_un_pie, true);
  assert.ok(c.pie.segundo);
  assert.notEqual(c.pie.primero, c.pie.segundo);
});

test("(a) las filas atrapadas ENTRE los dos pies se cuentan aparte de las de después", () => {
  const c = sondear("dos-pies");
  // Las dos filas de la segunda sección: el alcance corta en el primer pie y salen como
  // `fuera-del-detalle-cuadrable`, sin que nada diga que a `cargos` le faltan.
  assert.equal(c.pie.candidatas_entre_pies, 2);
  assert.equal(c.pie.candidatas_tras_el_primero, 2);
  // Y en el estado limpio hay filas DESPUÉS del pie (la sección A MESES) y NINGUNA entre pies:
  // la distinción es lo que separa «el guard trabajando» de «un pie que nadie contó».
  const limpio = sondear("sintetico");
  assert.equal(limpio.pie.candidatas_tras_el_primero, 2);
  assert.equal(limpio.pie.candidatas_entre_pies, 0);
});

test("(a) el PRIMER renglón de pie es exactamente el límite que usa el alcance", () => {
  // Las redacciones del pie están escritas UNA vez (`REDACCIONES_DE_PIE`) pero su normalización
  // vive en tres funciones. Este test es lo que impide que se separen: el día que una reconozca
  // un renglón que la otra no, el alcance y el conteo dejarían de hablar del mismo pie.
  for (const n of NOMBRES) {
    const pgs = paginasDe(n);
    const pies = renglonesDePie(pgs);
    const limite = limiteDetalleSantanderCredito(pgs);
    if (!pies.length) { assert.equal(limite, null, n); continue; }
    assert.deepEqual({ pagina: limite.pagina, fila: limite.fila },
      { pagina: pies[0].pagina, fila: pies[0].fila }, n);
  }
});

// ── (b) ─────────────────────────────────────────────────────────────────────────────────────
test("(b) el importe está en SU columna y hay un token después: la fila se descarta en silencio", () => {
  const c = sondear("importe-con-cola");
  assert.equal(c.no_capturadas.en_alcance, 1);
  assert.equal(c.no_capturadas.motivos[MOTIVOS_SILUETA.ULTIMO_NO_ES_IMPORTE], 1);
  assert.equal(c.no_capturadas.motivos[MOTIVOS_SILUETA.SIN_DESCRIPCION], 0);
  assert.equal(c.no_capturadas.con_importe_en_columna, 1);
  assert.equal(c.no_capturadas.con_importe_en_columna_y_cola, 1);
  assert.deepEqual(c.no_capturadas.cola, { 1: 1, 2: 0, "3+": 0 });
});

test("(b) SIN columna que mirar NO se contesta cero: se cuenta como CIEGA", () => {
  // Un encabezado sin la palabra IMPORTE no declara columna. Decir «cero en la columna» sobre
  // eso sería afirmar una medición que no se hizo — el par ciego/vacía de `cobertura-declarada`.
  const pgs = [{ numero: 1, palabras: [
    ...renglon(84, [["FECHA", 48], ["DESCRIPCION", 180], ["REFERENCIA", 520]]),
    ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535], ["|", 584]]),
    ...renglon(130, [["TOTAL", 48], ["DE", 80], ["CARGOS", 94], ["1,000.00", 535]]),
    ...renglon(144, [["TOTAL", 48], ["DE", 80], ["ABONOS", 94], ["0.00", 557]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.no_capturadas.en_alcance, 1);
  assert.equal(c.no_capturadas.con_importe_en_columna, 0);
  assert.equal(c.no_capturadas.ciegas[CIEGO.SIN_ENCABEZADO], 1);
  assert.ok(lineasDeSondeo(c, "x").some((l) => l.includes("NO CONTESTADAS")));
});

test("(b) el encabezado se reconoce por las TRES columnas, jamás por `importe` sola", () => {
  // La sección A MESES y el bloque de totales también imprimen esa palabra. Con `importe` sola,
  // el primer renglón que la lleve pasaría por encabezado del detalle y gobernaría filas ajenas.
  const soloImporte = [{ numero: 1, palabras: renglon(84, [["SALDO", 48], ["IMPORTE", 520]]) }];
  assert.equal(sondearEstado(soloImporte, { perfil: PERFIL }).encabezados.length, 0);
});

test("(b) DOS columnas llamadas IMPORTE no eligen ninguna: fail-closed nombrado", () => {
  const pgs = [{ numero: 1, palabras: [
    ...renglon(84, [["FECHA", 48], ["DESCRIPCION", 180], ["IMPORTE", 400], ["IMPORTE", 520]]),
    ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535], ["|", 584]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.encabezados.length, 1);
  assert.equal(c.encabezados[0].columna_importe, null);
  assert.equal(c.encabezados[0].motivo, CIEGO.COLUMNA_IMPORTE_AMBIGUA);
  assert.equal(c.no_capturadas.ciegas[CIEGO.COLUMNA_IMPORTE_AMBIGUA], 1);
});

// ── (c) ─────────────────────────────────────────────────────────────────────────────────────
test("(c) dos renglones visuales fusionados: 4 tokens-fecha y un importe que el lector tira", () => {
  const c = sondear("filas-fusionadas");
  assert.equal(c.capturadas.fusionadas, 1);
  assert.equal(c.capturadas.por_tokens_fecha["4+"], 1);
  assert.equal(c.capturadas.con_varios_importes, 1);
  assert.equal(c.capturadas.importes_que_el_lector_descarta, 1);
  assert.equal(c.capturadas.refs_fusionadas.length, 1);
});

// ── (d) ─────────────────────────────────────────────────────────────────────────────────────
test("(d) una fila fechada ARRIBA del primer encabezado entra al cuadre por sobre-captura", () => {
  const c = sondear("fechada-arriba");
  assert.equal(c.antes_del_encabezado.fechadas, 1);
  assert.equal(c.antes_del_encabezado.fechadas_con_importe, 1);
  assert.equal(c.antes_del_encabezado.capturables, 1);
  // y se cuenta también entre las capturadas: el perfil NO declara `inicioDeDetalle`, así que
  // esa fila SÍ llega al cuadre. Si se contara sólo arriba, el instrumento estaría suavizando.
  assert.equal(c.capturadas.total, 4);
});

test("(d) sin encabezado hallado, (d) NO se contesta y se dice", () => {
  const pgs = [{ numero: 1, palabras: renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535]]) }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.antes_del_encabezado.primer_encabezado, null);
  assert.ok(lineasDeSondeo(c, "x").some((l) => l.includes("NO SE HALLÓ ENCABEZADO")));
});

// ── el acuerdo con el LECTOR de verdad ──────────────────────────────────────────────────────
test("el sondeo cuenta las MISMAS candidatas que el extractor, en las cinco fixtures", () => {
  for (const n of NOMBRES) {
    const c = sondear(n);
    assert.equal(c.cruce.coincide, true, `${n}: sondeo=${c.cruce.candidatas_sondeo} extractor=${c.cruce.candidatas_extractor}`);
  }
});

test("ningún rechazo queda sin explicar: el predicado y las tres preguntas no se separaron", () => {
  for (const n of NOMBRES) {
    assert.equal(sondear(n).no_capturadas.motivos[MOTIVOS_SILUETA.DESCONOCIDO], 0, n);
  }
});

// ── el documento se MUEVE, y los conteos no ─────────────────────────────────────────────────
test("correr el documento no cambia ni un conteo: acá no hay una `x` escrita", () => {
  // El sabotaje que este test caza es el de siempre (recibo 0136 §6): una columna escrita como
  // coordenada da EXACTAMENTE el mismo número sobre el documento quieto, y se cae en cuanto el
  // banco mueve la tabla. Comprobar que clasifica bien no prueba nada; hay que correr el papel.
  //
  // SE CORRE HACIA LOS DOS LADOS, y el que carga el peso es el de la IZQUIERDA. Con +120 la
  // tabla se va a la derecha y una `x` fija del tipo `w.x >= 520` sigue dando el mismo número:
  // el sabotaje pasaría verde. Sólo moviendo la tabla POR DEBAJO de esa constante se ve que
  // estaba escrita. Un test que sólo empuja hacia donde la constante sigue valiendo no falsa
  // nada — y esta versión existe porque la primera, con +120 sola, dejó pasar el sabotaje 3.
  for (const dx of [120, -400]) {
    for (const n of NOMBRES) {
      const pgs = paginasDe(n);
      const movido = pgs.map((p) => ({
        numero: p.numero,
        palabras: p.palabras.map((w) => ({ ...w, x: w.x + dx, x2: w.x2 + dx, y: w.y + 40 })),
      }));
      const a = sondearEstado(pgs, { perfil: PERFIL });
      const b = sondearEstado(movido, { perfil: PERFIL });
      assert.deepEqual(b.no_capturadas, a.no_capturadas, `${n} dx=${dx}`);
      assert.deepEqual(b.capturadas, a.capturadas, `${n} dx=${dx}`);
      assert.deepEqual(b.pie.por_campo, a.pie.por_campo, `${n} dx=${dx}`);
      assert.equal(b.pie.mas_de_un_pie, a.pie.mas_de_un_pie, `${n} dx=${dx}`);
      assert.deepEqual(
        { f: b.antes_del_encabezado.fechadas, c: b.antes_del_encabezado.capturables },
        { f: a.antes_del_encabezado.fechadas, c: a.antes_del_encabezado.capturables }, `${n} dx=${dx}`,
      );
    }
  }
});

// ── fail-closed de perfil ───────────────────────────────────────────────────────────────────
test("otro perfil NO recibe un censo con forma de respuesta: se niega NOMBRADO", () => {
  const c = sondearEstado(paginasDe("sintetico"), { perfil: PERFILES.bbva });
  assert.equal(c.ok, false);
  assert.equal(c.motivo, PERFIL_FUERA_DE_ALCANCE);
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes(PERFIL_FUERA_DE_ALCANCE));
  assert.ok(l.includes(PERFIL_SONDEABLE));
});

// ── el AGREGADO cuenta ESTADOS ──────────────────────────────────────────────────────────────
test("el agregado cuenta EN CUÁNTOS ESTADOS aparece cada condición, no cuántas filas", () => {
  const agg = agregarSondeos(NOMBRES.map(sondear));
  assert.equal(agg.estados, 5);
  assert.equal(agg.sondeados, 5);
  assert.equal(agg.a.estados_con_mas_de_un_pie, 1);
  assert.equal(agg.b.estados_con_no_capturadas, 1);
  assert.equal(agg.c.estados_con_fusionadas, 1);
  assert.equal(agg.d.estados_con_fechadas_arriba, 1);
  assert.equal(agg.cruce_discrepante, 0);
  assert.ok(lineasDeAgregado(agg).length);
});

test("un estado no sondeable no ensucia el agregado: se cuenta aparte", () => {
  const agg = agregarSondeos([sondear("sintetico"), { ok: false, motivo: PERFIL_FUERA_DE_ALCANCE }]);
  assert.equal(agg.estados, 2);
  assert.equal(agg.sondeados, 1);
  assert.equal(agg.no_sondeados, 1);
});

// ── LA GARANTÍA LEAK-SAFE, FALSADA CON CENTINELAS ───────────────────────────────────────────
// No se comprueba leyendo la salida y opinando: se mete en el documento contenido MARCADO —una
// descripción, un importe, un folio, un nombre y un RFC— y se exige que NINGUNA de esas cadenas
// aparezca ni en el censo serializado ni en las líneas que el CLI imprime. Es el mismo recurso
// que `falsar-fuga-verificar.sh`, hecho test para que corra en la suite y en la forja.
// El folio centinela se escribe con un DÍGITO REPETIDO, y no con diez dígitos consecutivos: esa
// es la forma de `account` y `privacy-gate` BLOQUEA este archivo. La salida es `isPlaceholder`
// (un run de ≥6 caracteres idénticos), jamás aflojar el recognizer — misma lección que el
// recibo 0124 con los ids de corrida de Actions. Sigue siendo un folio para lo que importa acá:
// una corrida de dígitos en medio de la fila, que el censo no puede dejar salir.
const CENTINELAS = [
  "CENTINELADESCRIPCION", "CENTINELANOMBRE", "CENTINELARFC", "CENTINELAFOLIO",
  "77,777.77", "88,888.88", "9999999999", "15-JUN-2027",
];

function renglon(y, pares) {
  return pares.map(([t, x]) => ({ texto: t, x, x2: x + t.length * 5.6, y }));
}

test("CENTINELAS: ni el censo ni las líneas pueden llevar contenido del documento", () => {
  const pgs = [{ numero: 1, palabras: [
    ...renglon(40, [["CENTINELANOMBRE", 48], ["CENTINELARFC", 200]]),
    ...renglon(84, [["FECHA", 48], ["DE", 80], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    // capturada
    ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["77,777.77", 535]]),
    // NO capturada: importe en su columna y un token después
    ...renglon(114, [["15-JUN-2027", 48], ["06-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["88,888.88", 535], ["CENTINELAFOLIO", 584]]),
    // fusionada, con un folio de 10 dígitos suelto
    ...renglon(128, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["9999999999", 300], ["88,888.88", 540]]),
    ...renglon(130.5, [["12-ENE-2026", 48], ["13-ENE-2026", 112], ["CENTINELADESCRIPCION", 182], ["77,777.77", 546]]),
    ...renglon(160, [["TOTAL", 48], ["DE", 80], ["CARGOS", 94], ["77,777.77", 535]]),
    ...renglon(174, [["TOTAL", 48], ["DE", 80], ["ABONOS", 94], ["88,888.88", 535]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  const salida = JSON.stringify(c) + "\n" + lineasDeSondeo(c, "2026-01").join("\n")
    + "\n" + lineasDeAgregado(agregarSondeos([c])).join("\n");
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó el centinela ${s}`);
  // …y el instrumento SÍ midió: un control que no ve nada no prueba que no filtre nada.
  assert.ok(c.capturadas.total > 0);
  assert.equal(c.no_capturadas.en_alcance, 1);
  assert.equal(c.capturadas.fusionadas, 1);
});

// ── EL CUADRE — el juez, rendido sin su cifra ───────────────────────────────────────────────

test("el CUADRE se rinde con el veredicto del juez de siempre, y el estado limpio CUADRA", () => {
  // Es el único número del censo que dice si un cambio SIRVIÓ: capturar más filas con el mismo
  // descuadre no es una mejora, y los conteos de arriba no los distinguen.
  const c = sondear("sintetico");
  assert.equal(c.cuadre.verificable, true);
  assert.equal(c.cuadre.ok, true);
  assert.equal(c.cuadre.direccion, "cuadra");
  assert.ok(c.cuadre.filas > 0);
});

test("el CUADRE NO rinde su delta: un importe no entra en las cinco clases de esta salida", () => {
  // La dirección (`sobra`|`falta`) es vocabulario cerrado; el delta es una CIFRA. En `ingesta-pdf`
  // el delta es opt-in por `--montos`; acá no hay bandera que lo encienda, y este test es lo que
  // impide que alguien la agregue «para diagnosticar».
  // El fixture tiene que ser uno que SÍ se pueda juzgar: sobre un estado no verificable el censo
  // ni siquiera pasa por la rama que lleva el delta, y el control saldría verde sin medir nada.
  const c = sondear("sintetico");
  assert.equal(c.cuadre.verificable, true, "…y el control: acá SÍ hubo un cuadre que rendir");
  const salida = JSON.stringify(c) + "\n" + lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(!/delta/i.test(salida), "el delta no puede aparecer ni con su nombre");
  assert.equal("delta_centavos" in c.cuadre, false);
});

test("un estado sin totales legibles NO dice «no cuadra»: dice que no se pudo juzgar", () => {
  // Ciego no es rojo, igual que ciego no es verde. Un `false` ahí acusaría al documento de no
  // cuadrar cuando lo que pasa es que su pie no se leyó.
  const pgs = [{ numero: 1, palabras: [
    ...renglon(84, [["FECHA", 48], ["DE", 80], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["11,111.11", 535]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.cuadre.verificable, false);
  assert.equal(c.cuadre.ok, null);
  assert.ok(c.cuadre.motivo, "el motivo se NOMBRA");
});

test("el agregado del cuadre parte por DIRECCIÓN: sobra y falta son dos diagnósticos", () => {
  const agg = agregarSondeos([sondear("sintetico"), sondear("dos-pies")]);
  assert.equal(agg.cuadre.cuadran + agg.cuadre.descuadran + agg.cuadre.no_verificables, agg.sondeados);
  assert.equal(agg.cuadre.sobra + agg.cuadre.falta, agg.cuadre.descuadran);
});

test("CENTINELAS: la etiqueta es lo ÚNICO que entra de afuera, y la pone el llamador", () => {
  // El CLI le pasa el PERIODO, jamás la ruta. Si algún día le pasara un nombre de archivo, esto
  // no lo impediría — por eso el contrato está escrito en el CLI y acá sólo se fija que el
  // render no saque de su propio bolsillo ninguna otra cadena de afuera.
  const c = sondear("sintetico");
  const l = lineasDeSondeo(c, "ETIQUETAQUEYOPUSE");
  assert.ok(l[0].startsWith("ETIQUETAQUEYOPUSE"));
  assert.equal(l.filter((x) => x.includes("ETIQUETAQUEYOPUSE")).length, 1);
});

// ── (e) LA MEDICIÓN DE COMPROBACIÓN — §B11-EST ──────────────────────────────────────────────
// Las cuatro de arriba preguntan por qué el lector captura de menos. Ésta pregunta si el arreglo
// MUERDE, y su control negativo va primero: sobre el estado limpio la estructura tiene que
// COINCIDIR con el literal. Una inferencia que dijera otra cosa ahí estaría inventando.
test("(e) sobre el estado LIMPIO la estructura coincide con el literal — control negativo", () => {
  const c = sondear("sintetico");
  assert.equal(c.estructura.pie_coinciden, true);
  assert.equal(c.estructura.pie_inferido, c.pie.primero);
  assert.equal(c.estructura.pie_solo_inferido, false);
  assert.equal(c.estructura.pie_discrepan, false);
  assert.ok(c.estructura.encabezado_inferido, "y el encabezado del detalle queda localizado");
  assert.equal(c.estructura.columna_y_orden_discrepan, 0, "acá columna y orden señalan lo mismo");
});

test("(e) el pie que el LITERAL no ve: el censo lo nombra `sólo la estructura`", () => {
  const c = sondearEstado(
    parsePaginas(readFileSync(join(FIX, "estado-santander-credito-pie-no-literal.xhtml"), "utf8")),
    { perfil: PERFIL },
  );
  assert.equal(c.pie.total, 0, "el literal no halla ni un renglón de pie");
  assert.equal(c.estructura.pie_solo_inferido, true);
  assert.ok(c.estructura.pie_inferido, "y la estructura sí lo halla");
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("SÓLO la estructura"), "y se DICE, no se deja como un número suelto");
});

test("(e) COLUMNA ≠ ÚLTIMO TOKEN se cuenta por POSICIÓN, jamás por valor", () => {
  const c = sondearEstado(
    parsePaginas(readFileSync(join(FIX, "estado-santander-credito-columna-no-es-la-ultima.xhtml"), "utf8")),
    { perfil: PERFIL },
  );
  assert.equal(c.estructura.columna_y_orden_discrepan, 2);
  assert.deepEqual(c.estructura.refs_discrepan, ["p2:4", "p2:6"], "posiciones, que es todo lo que sale");
  assert.equal(c.estructura.capturadas_con_columna_declarada, 4, "el encabezado la llamó IMPORTE");
  // Y el agregado suma ESTADOS, no filas, para lo que se mira primero.
  const agg = agregarSondeos([c, sondear("sintetico")]);
  assert.equal(agg.e.estados_con_tabla, 2);
  assert.equal(agg.e.filas_columna_distinta_del_ultimo, 2);
});

test("(e) CENTINELAS: el bloque nuevo tampoco tiene dónde poner el contenido del documento", () => {
  // El mismo documento marcado del control de arriba, ahora exigiendo que (e) no lo filtre: sus
  // refs son posiciones y sus motivos son literales nuestros.
  const pgs = [{ numero: 1, palabras: [
    ...renglon(84, [["FECHA", 48], ["DE", 80], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["77,777.77", 535]]),
    ...renglon(114, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["88,888.88", 535]]),
    ...renglon(128, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["CENTINELANOMBRE", 180], ["77,777.77", 535]]),
    ...renglon(160, [["TOTAL", 48], ["DE", 80], ["CARGOS", 94], ["77,777.77", 535]]),
    ...renglon(174, [["TOTAL", 48], ["DE", 80], ["ABONOS", 94], ["88,888.88", 535]]),
  ] }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  const salida = JSON.stringify(c.estructura) + "\n" + lineasDeSondeo(c, "2026-01").join("\n")
    + "\n" + lineasDeAgregado(agregarSondeos([c])).join("\n");
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó el centinela ${s}`);
  assert.ok(c.estructura.tablas > 0, "…y el instrumento SÍ midió en esta corrida");
});

test("(a) el censo DICE contra qué pie midió el alcance, y no lo da por supuesto", () => {
  // Desde §B11-EST el alcance del perfil tiene DOS fuentes. `candidatas_tras_el_primero` se
  // cuenta contra la que el perfil eligió, que puede NO ser el renglón que `renglones` enumera:
  // sin este rótulo el instrumento rinde un número bajo una etiqueta que dice `literal=—`.
  assert.equal(sondear("sintetico").pie.alcance_segun, "literal");
  const c = sondearEstado(
    parsePaginas(readFileSync(join(FIX, "estado-santander-credito-pie-no-literal.xhtml"), "utf8")),
    { perfil: PERFIL },
  );
  assert.equal(c.pie.total, 0, "el literal no halla ni un renglón de pie…");
  assert.equal(c.pie.alcance_segun, "inferido", "…y el censo dice de dónde salió el alcance");
  assert.ok(lineasDeSondeo(c, "2026-01").join("\n").includes("alcance según: inferido"));
  // y un estado sin ninguna de las dos lo dice también, en vez de callar
  assert.equal(sondearEstado([{ numero: 1, palabras: [] }], { perfil: PERFIL }).pie.alcance_segun, "sin-alcance");
});

// ── (f) LA GEOMETRÍA — ¿la raya ESTORBA o INFORMA? (SPEC-F2§B11-GEO) ─────────────────────────
// Las cinco de arriba preguntan por el TEXTO. Ésta pregunta por la única capa del documento que
// NO pasa por el OCR, y es la que decide DOS cosas distintas: si santander entra algún día en
// `sinTrazosOcr` (estorba) y si la rejilla puede dar además la columna y el renglón (informa).
// Las rayas entran por el camino REAL: fixture → PDF → `rayasDelPdf`, sin adaptadores.

/**
 * Las páginas de una fixture CON su capa vectorial, igual que `extraerPaginas({rayas:true})`.
 *
 * `enForma` pone las rayas DENTRO de un XObject de formulario, que es donde las pone el documento
 * real (medido: 25 de 25 estados dibujan su tabla con `Do`). Los dos caminos tienen que dar lo
 * MISMO, y ése es el punto: una fixture que sólo dibuje en el content stream de la página deja
 * verde un lector que sobre el corpus real está ciego.
 */
function paginasConRayas(nombre, { enForma = false } = {}) {
  const fuente = readFileSync(join(FIX, `estado-santander-credito-${nombre}.xhtml`), "utf8");
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente), { rayasEnForma: enForma }));
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) pg.rayas = g.rayas;
  }
  return paginas;
}

test("(f) sin capa vectorial NO se contesta cero: se dice que no se miró", () => {
  // «Este documento no dibuja nada» y «a este documento no se le miró la capa vectorial» son dos
  // afirmaciones distintas, y la segunda con cara de la primera manda a descartar este carril.
  const c = sondear("sintetico");
  assert.equal(c.geometria.mirada, false);
  assert.equal(c.geometria.rayas, 0);
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("NO SE MIRÓ la capa vectorial"));
  assert.equal(agregarSondeos([c]).f.estados_ciegos, 1);
  assert.equal(agregarSondeos([c]).f.estados_mirados, 0);
});

test("(f) la REJILLA del detalle se halla y el alcance sale SÓLO de ella", () => {
  const c = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  assert.equal(c.geometria.mirada, true);
  assert.ok(c.geometria.rayas > 0);
  assert.equal(c.geometria.rejillas, 3, "el recuadro de la portada, el detalle y la sección A MESES");
  assert.equal(c.geometria.rejillas_con_fechadas, 1, "sólo una encierra suficientes filas fechadas");
  assert.ok(c.geometria.pie_geometrico, "y de ahí sale un alcance");
  assert.equal(c.geometria.alcance_solo_geometrico, true, "porque el literal y la estructura callan");
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("ALCANCE QUE SÓLO DA LA GEOMETRÍA"), "y se DICE");
});

test("(f) la rejilla DENTRO de un `Do` se mide igual que la del content stream de la página", () => {
  // Es la forma del documento REAL: los 25 estados trazan 14 filetes propios y dibujan la tabla
  // con `Do` (160-232 por documento). Mientras esas formas no se abrían, este mismo censo salía
  // con rayas=14, cero verticales, cero rejillas y `pie geométrico=—` en el 100% del corpus — y
  // el cero se leía como «la geometría no aportó», que es otra afirmación.
  // LA IGUALDAD SOLA NO ALCANZA: si el generador dejara de meter las rayas en una forma, los dos
  // caminos serían el MISMO y todo saldría verde sin haber probado nada. Primero se comprueba que
  // el PDF de la derecha trae de verdad una forma ABIERTA.
  const fuente = readFileSync(join(FIX, "estado-santander-credito-rejilla.xhtml"), "utf8");
  const conForma = rayasDelPdf(pdfDeTexto(parseFixture(fuente), { rayasEnForma: true }));
  assert.ok(conForma.formas_abiertas > 0, "el generador SÍ metió las rayas en un XObject de formulario");
  assert.equal(rayasDelPdf(pdfDeTexto(parseFixture(fuente))).formas, 0, "…y el otro camino no usa ninguna");

  const enPagina = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  const enForma = sondearEstado(paginasConRayas("rejilla", { enForma: true }), { perfil: PERFIL });
  assert.equal(enForma.geometria.mirada, true);
  assert.equal(enForma.geometria.rayas, enPagina.geometria.rayas);
  assert.equal(enForma.geometria.rejillas, enPagina.geometria.rejillas);
  assert.equal(enForma.geometria.pie_geometrico, enPagina.geometria.pie_geometrico);
  assert.ok(enForma.geometria.rejillas > 0, "…y el control: la fixture SÍ dibuja algo");
});

/** Una rejilla a mano: `n` renglones entre `y0` e `y1`, con cuatro columnas. */
function rejillaDe(y0, y1, n) {
  const rayas = [];
  for (let k = 0; k <= n; k++) {
    const y = y0 + ((y1 - y0) * k) / n;
    rayas.push({ x: 44, y: y - 0.3, x2: 584, y2: y + 0.3, orientacion: "horizontal" });
  }
  for (const x of [44, 174, 330, 584]) rayas.push({ x: x - 0.3, y: y0, x2: x + 0.3, y2: y1, orientacion: "vertical" });
  return rayas;
}

test("(f) la forma del documento REAL —ráster abajo, rejilla en una forma encima— se lee entera", () => {
  // Es la combinación exacta de estos estados: un escaneo (`/Subtype /Image`) y la tabla dibujada
  // en un XObject de FORMULARIO. El ráster se fabrica acá (sin `pdftoppm`) porque lo que se prueba
  // es el EMPAQUETADO, no la rasterización: que los dos `Do` convivan, que se abra el que tiene
  // geometría y que el otro se cuente por su nombre.
  const paginas = parseFixture(readFileSync(join(FIX, "estado-santander-credito-rejilla.xhtml"), "utf8"));
  const rasters = paginas.map(() => ({ ancho: 2, alto: 2, datos: Buffer.from([0, 0, 0, 0]) }));
  const inf = rayasDelPdf(pdfDeImagen(rasters, paginas, { rayasEnForma: true }));
  assert.equal(inf.formas, paginas.length * 2, "un `Do` de imagen y uno de forma por página");
  assert.equal(inf.formas_abiertas, paginas.length);
  assert.equal(inf.motivos_de_forma["xobject-no-es-forma"], paginas.length, "el ráster NO se abre, y se dice");
  assert.ok(verticales(inf.paginas.flatMap((p) => p.rayas)).length > 0, "y la rejilla llegó entera");
});

test("(f) CONTROL: donde el LITERAL habla, la tabla dibujada acaba en el MISMO renglón", () => {
  // Es lo que le da derecho a hablar donde las otras dos callan. Sin este control, «la geometría
  // aporta en N estados» no se distingue de «la geometría inventa en N estados». Acá las rayas se
  // arman a mano —no por el camino fixture→PDF— porque lo que se fija es la SEMÁNTICA de la
  // comparación, no la lectura: lo medido sobre documentos reales vive en el recibo.
  const palabras = [
    ...renglon(90, [["FECHA", 48], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    ...renglon(104, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535]]),
    ...renglon(118, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["TIENDA", 180], ["2,500.00", 535]]),
    ...renglon(132, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["TIENDA", 180], ["1,300.00", 535]]),
    ...renglon(160, [["TOTAL", 48], ["DE", 80], ["CARGOS", 94], ["4,800.00", 535]]),
    ...renglon(174, [["TOTAL", 48], ["DE", 80], ["ABONOS", 94], ["0.00", 552]]),
  ];
  const pgs = [{ numero: 1, palabras, rayas: rejillaDe(84, 140, 4) }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.ok(c.pie.primero, "el banco SÍ imprime su etiqueta acá");
  assert.ok(c.geometria.pie_geometrico, "…y la tabla dibujada también acaba en algún sitio");
  assert.equal(c.geometria.pie_geometrico, c.pie.primero, "y es el MISMO renglón");
  assert.equal(c.geometria.pie_geometrico_coincide, true);
  assert.equal(c.geometria.pie_geometrico_discrepa, false);
  assert.equal(c.geometria.alcance_solo_geometrico, false, "no aporta acá: el literal ya hablaba");
  assert.equal(agregarSondeos([c]).f.estados_pie_geometrico_coincide, 1);
  assert.ok(lineasDeSondeo(c, "2026-01").join("\n").includes("COINCIDE con el literal"));
});

test("(f) si la tabla dibujada acabara en OTRO renglón, se DICE: manda el literal", () => {
  // Una discrepancia es un HALLAZGO, no un ajuste: el orden de las tres fuentes no se toca por
  // ella. Lo que no puede pasar es que ocurra y nadie se entere.
  const palabras = [
    ...renglon(90, [["FECHA", 48], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    ...renglon(104, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535]]),
    ...renglon(118, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["TIENDA", 180], ["2,500.00", 535]]),
    ...renglon(132, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["TIENDA", 180], ["1,300.00", 535]]),
    ...renglon(146, [["20-ENE-2026", 48], ["21-ENE-2026", 110], ["TIENDA", 180], ["1,700.00", 535]]),
    ...renglon(160, [["TOTAL", 48], ["DE", 80], ["CARGOS", 94], ["4,800.00", 535]]),
  ];
  // La rejilla encierra las TRES primeras filas y deja la cuarta afuera: su primer renglón de
  // abajo es esa cuarta fila, no el pie.
  const c = sondearEstado([{ numero: 1, palabras, rayas: rejillaDe(84, 140, 4) }], { perfil: PERFIL });
  assert.equal(c.geometria.pie_geometrico_discrepa, true);
  assert.equal(c.geometria.pie_geometrico_coincide, false);
  assert.ok(lineasDeSondeo(c, "2026-01").join("\n").includes("DISCREPA del literal"));
  assert.equal(agregarSondeos([c]).f.estados_pie_geometrico_discrepa, 1);
});

test("(f) donde el LITERAL sí habla, `alcance_solo_geometrico` es FALSO aunque haya rejilla", () => {
  // El número que importa es «¿aporta la geometría algo que las otras dos no daban?», no «¿hay
  // rayas?». Sin esta distinción el instrumento se felicitaría en todo documento dibujado.
  const pgs = paginasConRayas("rejilla");
  const c = sondearEstado(pgs, { perfil: PERFIL });
  assert.equal(c.geometria.alcance_solo_geometrico, true);
  // El mismo documento, pero con el literal presente: se simula dándole el pie al censo.
  const conLiteral = sondearEstado(paginasConRayas("sintetico").map((p, i) => ({ ...p, rayas: pgs[i]?.rayas })), { perfil: PERFIL });
  assert.ok(conLiteral.pie.primero, "este fixture SÍ imprime su pie");
  assert.equal(conLiteral.geometria.alcance_solo_geometrico, false);
});

test("(f) ¿ESTORBA? la mitad vertical es EXACTA y la horizontal sale como DISTANCIA", () => {
  // La mitad vertical es la que importa: el daño de hsbc que 0129 midió pegado al importe es el
  // borde IZQUIERDO de la celda. La horizontal no se puede afirmar —una palabra de este repo no
  // guarda el alto de su tinta— así que se rinde a cuántos puntos pasa, y nada más.
  const c = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  assert.ok(c.geometria.palabras > 0);
  assert.equal(typeof c.geometria.palabras_cruzadas, "number");
  const H = c.geometria.horizontal_mas_cercana;
  assert.equal(H["0-2"] + H["2-6"] + H["6+"] + H.sin_horizontal, c.geometria.palabras,
    "cada palabra cae en exactamente una cubeta");
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("EXACTO"), "se dice qué mitad es exacta");
  assert.ok(l.includes("horizontal más cercana"));
});

test("(f) ¿INFORMA? las palabras de una tabla dibujada caben DENTRO de sus celdas", () => {
  const c = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  assert.ok(c.geometria.palabras_en_rejilla > 0, "hay palabras dentro de la rejilla que mirar");
  assert.ok(c.geometria.palabras_en_celda > c.geometria.palabras_que_cruzan_columna,
    "una rejilla que informa deja las palabras dentro de sus celdas");
});

test("(f) el agregado cuenta EN CUÁNTOS ESTADOS, que es la señal, y separa los ciegos", () => {
  const agg = agregarSondeos([sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL }), sondear("sintetico")]);
  assert.equal(agg.f.estados_mirados, 1);
  assert.equal(agg.f.estados_ciegos, 1);
  assert.equal(agg.f.estados_con_rejilla, 1);
  assert.equal(agg.f.estados_alcance_solo_geometrico, 1);
  const l = lineasDeAgregado(agg).join("\n");
  assert.ok(l.includes("¿LA RAYA ESTORBA?") && l.includes("¿LA RAYA INFORMA?"));
  assert.ok(l.includes("SIN capa vectorial leída"), "la ceguera se nombra en el agregado");
});

test("(f) CENTINELAS: la geometría tampoco tiene dónde poner el contenido del documento", () => {
  // Coordenadas y conteos, que son las clases 1 y 3 del vocabulario cerrado. Una raya es
  // geometría del PAPEL, jamás su tinta — y el módulo que las lee no recibe ni un `texto`.
  const pgs = [{
    numero: 1,
    palabras: [
      ...renglon(84, [["FECHA", 48], ["DE", 80], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
      ...renglon(100, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["77,777.77", 535]]),
      ...renglon(114, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["CENTINELANOMBRE", 180], ["88,888.88", 535]]),
      ...renglon(128, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["CENTINELARFC", 180], ["77,777.77", 535]]),
    ],
    rayas: [
      ...[84, 98, 112, 126, 140].map((y) => ({ x: 44, y: y - 0.3, x2: 584, y2: y + 0.3, orientacion: "horizontal", via: "trazo" })),
      ...[44, 106, 174, 330, 584].map((x) => ({ x: x - 0.3, y: 84, x2: x + 0.3, y2: 140, orientacion: "vertical", via: "trazo" })),
    ],
  }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  const salida = JSON.stringify(c.geometria) + "\n" + lineasDeSondeo(c, "2026-01").join("\n")
    + "\n" + lineasDeAgregado(agregarSondeos([c])).join("\n");
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó el centinela ${s}`);
  assert.ok(c.geometria.rejillas > 0, "…y el instrumento SÍ midió en esta corrida");
});


// ── (g) LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA — el denominador que el OCR no puede dañar ────
// El bloque existe para discriminar las DOS clases de pérdida de un descuadre: si las fechas
// que hay DENTRO de la tabla dibujada superan largo a las filas que la silueta captura, la
// pérdida es de segmentación/fecha; si son parejas, las filas se forman y lo que falla es el
// importe. La banda se le pide a `detalleGeometricoSantanderCredito`, la MISMA definición que
// corta el alcance — ver la cabecera del módulo.

test("(g) la banda se cuenta con la MISMA definición que corta el alcance", () => {
  // Sobre la fixture `rejilla` (la forma del documento real): una rejilla de detalle con cuatro
  // filas fechadas, todas capturables. Los números están MEDIDOS sobre la fixture, no derivados
  // de la función bajo prueba (la lección de 0175: una expectativa armada con la función no mide).
  const c = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  const D = c.geometria.detalle;
  assert.equal(D.mirada, true);
  assert.equal(D.rejillas, 1, "la banda del detalle es UNA rejilla acá");
  assert.equal(D.filas, 5, "las cinco filas visuales que caen dentro de la caja");
  assert.equal(D.fechadas, 4, "cuatro traen token con forma de fecha");
  assert.equal(D.fechadas_con_importe, 4);
  assert.equal(D.capturadas, 4, "y la silueta las captura las cuatro");
  assert.equal(D.no_capturadas, 0);
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("banda del detalle según la GEOMETRÍA: rejillas=1"));
  assert.ok(!l.includes("NO entran a la Σ"), "sin brecha no hay lista de brecha");
});

test("(g) la fechada que la silueta NO captura se cuenta y se posiciona", () => {
  // Una fila con fecha cuyo importe NO parsea: está en la banda (la geometría la ve) y la
  // silueta no la puede capturar. Es la pérdida de la clase «importe», y tiene que salir del
  // agregado de fechadas menos capturadas, con su posición.
  const palabras = [
    ...renglon(90, [["FECHA", 48], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
    ...renglon(104, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["TIENDA", 180], ["1,000.00", 535]]),
    ...renglon(118, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["TIENDA", 180], ["2,500.00", 535]]),
    ...renglon(132, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["TIENDA", 180], ["1,300.00", 535]]),
    // fechada SIN importe parseable: la cadena centinela no es un importe
    ...renglon(146, [["20-ENE-2026", 48], ["21-ENE-2026", 110], ["TIENDA", 180], ["9,9OO.OO", 535]]),
  ];
  const c = sondearEstado([{ numero: 1, palabras, rayas: rejillaDe(84, 154, 5) }], { perfil: PERFIL });
  const D = c.geometria.detalle;
  assert.equal(D.rejillas, 1, "control: la rejilla SÍ se formó");
  assert.equal(D.fechadas, 4);
  assert.equal(D.fechadas_con_importe, 3, "la cuarta no tiene importe legible");
  assert.equal(D.capturadas, 3);
  assert.equal(D.no_capturadas, 1);
  assert.deepEqual(D.refs_no_capturadas, ["p1:5"], "y su posición viaja");
  const l = lineasDeSondeo(c, "2026-01").join("\n");
  assert.ok(l.includes("fechadas que NO entran a la Σ=1: p1:5"));
  assert.ok(l.includes("segmentación/fecha"), "el discriminante se imprime");
});

test("(g) sin banda geométrica NO se contesta: se dice, que no es «no hay filas»", () => {
  // El estado limpio (sin rayas adjuntas) ya dice «NO SE MIRÓ» en (f). Un estado MIRADO pero sin
  // rejilla de detalle es otro caso: la geometría no acotó nada, y un cero ahí sería la afirmación
  // falsa de siempre. Acá la rejilla encierra renglones SIN fecha (la portada), así que ninguna
  // reúne las `MIN_FECHADAS_EN_REJILLA` que la harían detalle.
  const pgs = [{
    numero: 1,
    palabras: [
      ...renglon(90, [["RESUMEN", 48], ["DEL", 200], ["PERIODO", 260]]),
      ...renglon(104, [["ANTERIOR", 48], ["1,000.00", 300]]),
      ...renglon(118, [["CARGOS", 48], ["2,500.00", 300]]),
      ...renglon(132, [["TOTAL", 48], ["3,500.00", 300]]),
    ],
    rayas: rejillaDe(84, 140, 4),
  }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  const D = c.geometria.detalle;
  assert.equal(D.mirada, true, "la capa SÍ se miró (hay rayas)");
  assert.equal(D.rejillas, 0, "…pero ninguna encierra suficientes fechadas: no hay banda");
  assert.equal(D.fechadas, 0);
  assert.ok(lineasDeSondeo(c, "2026-01").join("\n").includes("(g) NO se contesta"));
  const agg = agregarSondeos([c]);
  assert.equal(agg.g.estados_con_banda, 0);
  assert.ok(lineasDeAgregado(agg).join("\n").includes("SIN banda geométrica"));
});

test("(g) el agregado separa la brecha de su tamaño, y la invariante se conserva", () => {
  // fechadas = capturadas + no_capturadas, siempre: si esa cuenta deja de cerrar, el bloque está
  // contando en dos monedas. Y la señal es EN CUÁNTOS ESTADOS, como en todo este instrumento.
  const conBanda = sondearEstado(paginasConRayas("rejilla"), { perfil: PERFIL });
  const sinBanda = sondear("sintetico");
  const agg = agregarSondeos([conBanda, sinBanda]);
  assert.equal(agg.g.estados_con_banda, 1);
  assert.equal(agg.g.estados_con_brecha, 0);
  assert.equal(agg.g.fechadas, agg.g.capturadas + agg.g.no_capturadas);
  const l = lineasDeAgregado(agg).join("\n");
  assert.ok(l.includes("(g) estados con banda geométrica de detalle: 1/1"),
    "el ciego (sin rayas) no entra al denominador");
});

test("(g) CENTINELAS: la banda tampoco tiene dónde poner el contenido del documento", () => {
  // El bloque nuevo recorre tokens (para fechas e importes) y sólo emite conteos y refs.
  const pgs = [{
    numero: 1,
    palabras: [
      ...renglon(90, [["FECHA", 48], ["DE", 80], ["DESCRIPCION", 180], ["IMPORTE", 520]]),
      ...renglon(104, [["05-ENE-2026", 48], ["06-ENE-2026", 110], ["CENTINELADESCRIPCION", 180], ["77,777.77", 535]]),
      ...renglon(118, [["09-ENE-2026", 48], ["10-ENE-2026", 110], ["CENTINELANOMBRE", 180], ["88,888.88", 535]]),
      ...renglon(132, [["12-ENE-2026", 48], ["13-ENE-2026", 110], ["CENTINELARFC", 180], ["CENTINELAFOLIO", 535]]),
    ],
    rayas: rejillaDe(84, 140, 4),
  }];
  const c = sondearEstado(pgs, { perfil: PERFIL });
  const D = c.geometria.detalle;
  assert.ok(D.no_capturadas > 0, "control: la tercera fila fechada NO se captura (su importe es un folio)");
  const salida = JSON.stringify(D) + "\n" + lineasDeSondeo(c, "2026-01").join("\n")
    + "\n" + lineasDeAgregado(agregarSondeos([c])).join("\n");
  for (const s of CENTINELAS) assert.ok(!salida.includes(s), `se fugó el centinela ${s}`);
});
