// Tests de pdf-estado — santander-débito, filas de alto no uniforme (§ALTO) (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parsePaginas, agruparFilas, formaToken, firmaFila, extraerMovimientos, extraerTotales,
  verificarContraTotales, PERFILES, parseFechaBBVA, reunirFilaPartida, columnasDisputadas,
} from "./pdf-estado.mjs";
import { acusarPorCadena } from "./filas-sospechosas.mjs";
import { clasificar } from "./movimientos-composicion.mjs";
import { leer, debito } from "../../tests/herramientas/pdf-estado-ayudas.mjs";
import { fuenteDelComando, fuenteDeLaParte } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

// ─── SPEC-F1§A2 — FILAS DE ALTO NO UNIFORME: el renglón impreso no es la banda (recibo 0214) ──
// Fixture `estado-santander-debito-alto-variable.xhtml`: cifras INVENTADAS, estructura la que el
// capitán midió contra el papel. Una descripción larga estira la celda y el segmentador de líneas
// deja las piezas de UN renglón en bandas distintas. Las dos mitades fallan
// `esMovimientoSantanderDebito` por condiciones DISTINTAS, así que ninguna llega a ser candidata:
// el renglón se perdía sin caer en `omitidas` ni en `perdidas`.

const pagsAlto = () => parsePaginas(leer("estado-santander-debito-alto-variable.xhtml"));

test("§ALTO-1 — EL ANTES, medido sobre la fixture: ninguna mitad es candidata por su cuenta", () => {
  // Esto es la condición del defecto, afirmada de forma PERMANENTE: mide que la fixture siga
  // modelando lo que dice modelar. Sin este test, el día que alguien "simplifique" la fixture a
  // renglones de una sola banda, los de abajo seguirían VERDES sin medir nada — el fixture
  // imposible del recibo 0176 por el otro lado.
  const bandas = agruparFilas(pagsAlto()[1].palabras).map((f) => f.map((w) => w.texto));
  const perfil = debito();
  assert.deepEqual(bandas.map((t) => firmaFila(t)), [
    "TXT",                           // encabezado de columnas
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 1 · normal
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 2 · normal
    "TXT|NUM",                       // 3a · fecha + folio, SIN importe        ← MEDIDA
    "TXT|IMPORTE|IMPORTE",           // 3b · descripción + importes, SIN fecha ← MEDIDA
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 4 · normal
    "TXT|IMPORTE|IMPORTE",           // 5a · descripción + importes, SIN fecha ← MEDIDA (ARRIBA)
    "TXT|NUM",                       // 5b · fecha + folio, SIN importe        ← MEDIDA (ABAJO)
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 6 · normal
    "TXT|NUM|TXT",                   // 7a · fecha + folio + descripción, SIN importe
    "IMPORTE|IMPORTE",               // 7b · importes solos
    "TXT",                           // 7c · cola de la descripción
    "TXT|NUM|IMPORTE|IMPORTE",       // 8a · fecha + folio + importes, SIN un TXT
    "TXT",                           // 8b · la descripción entera
  ], "la fixture sigue modelando las CUATRO formas de partirse");
  // Ninguna mitad pasa el predicado sola — que es por qué el renglón se perdía EN SILENCIO
  // (`meta.candidatas` sólo cuenta lo que `esMovimiento` acepta).
  for (const i of [3, 4, 6, 7, 9, 10, 11, 12, 13]) {
    assert.equal(perfil.esMovimiento(bandas[i]), false, `la banda ${i + 1} no es candidata sola`);
  }
});

test("§ALTO-1b — `TXT|IMPORTE|IMPORTE` es TRES renglones distintos: la firma NO distingue la rotura", () => {
  // Lo que hace que esto importe: el histograma de `--inspeccionar` sólo lista filas CON importe y
  // `firmaFila` colapsa los TXT consecutivos, así que esa firma cubre un renglón COMPLETO y las dos
  // roturas — y la banda de `fecha + folio`, que no lleva importe, no aparece en el histograma. Es
  // la razón por la que la primera hipótesis sobre la forma de la rotura no se podía falsar
  // mirando el conteo de firmas (recibo 0214 §red, segunda medición).
  const perfil = debito();
  const completo = ["09-FEB-2026", "TRASPASO", "2,200.00", "24,700.00"];
  const sinFecha = ["TRASPASO", "DESDE", "2,200.00", "24,700.00"];
  const sinDesc = ["09-FEB-2026", "2,200.00", "24,700.00"];
  for (const t of [completo, sinFecha, sinDesc]) {
    assert.equal(firmaFila(t), "TXT|IMPORTE|IMPORTE", "las tres comparten firma");
  }
  assert.equal(perfil.esMovimiento(completo), true, "y sólo una de las tres es candidata");
  assert.equal(perfil.esMovimiento(sinFecha), false);
  assert.equal(perfil.esMovimiento(sinDesc), false);
  // Y la mitad invisible: una banda `fecha + folio` no lleva importe, así que `--inspeccionar`
  // (que filtra por importe) no la lista. Hay test del filtro del CLI en §ALTO-7.
  assert.equal(["09-FEB-2026", "2000003"].some((x) => formaToken(x) === "IMPORTE"), false);
});

test("§ALTO-2 — DESPUÉS: las ocho filas entran, el mes CUADRA EXACTO, y antes entraban 4 y descuadraba", () => {
  const perfil = debito();
  const pgs = pagsAlto();
  const r = extraerMovimientos(pgs, { periodo: "2026-02", perfil });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 8, "8 renglones impresos ⇒ 8 filas (antes del arreglo: 4)");
  assert.equal(r.meta.filas_reunidas, 4, "cuatro renglones se reunieron de sus bandas");
  assert.equal(r.meta.filas_partidas_sin_reunir, 0);
  // LA DIRECCIÓN es el instrumento: `arriba` sólo lo produce el pase 2, y es la forma que el
  // documento real tiene (la banda de la fecha no alineada con el primer renglón de su celda).
  assert.deepEqual(r.meta.reunidas_hacia, { abajo: 3, arriba: 1 });
  // La `ref` de un renglón reunido es la del ANCLA —la banda que ABRE el movimiento—, no la más
  // alta: en la fila 5 el ancla es `p2:8`, debajo de su propia descripción. Si cambiara,
  // `doble-lectura` y `filas-sospechosas` irían a buscar otra fila.
  assert.deepEqual(r.filas.map((f) => f.ref),
    ["p2:2", "p2:3", "p2:4", "p2:6", "p2:8", "p2:9", "p2:10", "p2:13"]);
  // El signo lo sigue poniendo la COLUMNA, también en un renglón reunido.
  assert.deepEqual(r.filas.map((f) => f.monto_centavos),
    [400000, -150000, 220000, 90000, -310000, 400000, -125000, 75000]);
  // Y la descripción sale LEGIBLE y en orden de lectura, no barajada entre bandas — incluida la
  // que vive ARRIBA de la fecha que la encabeza.
  assert.equal(r.filas[2].descripcion, "TRASPASO DESDE CUENTA DE TERCERO");
  assert.equal(r.filas[4].descripcion, "PAGO DE TARJETA DOMICILIADO", "la reunida hacia ARRIBA");
  assert.equal(r.filas[6].descripcion, "COMISIÓN DE MANEJO");
  assert.equal(r.filas[7].descripcion, "INTERESES GANADOS");
  // El saldo corrido del renglón reunido también entra: es lo que vuelve auditable la cadena.
  assert.deepEqual(r.filas.map((f) => f.saldo_centavos),
    [2400000, 2250000, 2470000, 2560000, 2250000, 2650000, 2525000, 2600000]);
  // EL JUEZ. No se tocó ninguna tolerancia: el cuadre de este perfil es EXACTO y es lo que
  // autoriza la reunión. Con sólo las 4 completas daba `sobra` 1,400.00; con las 8 da 0.
  const tot = extraerTotales(pgs, perfil);
  assert.equal(verificarContraTotales(r.filas, tot, perfil.tolerancia_centavos ?? 0).delta_centavos, 0);
  const reunidas = ["p2:4", "p2:8", "p2:10", "p2:13"];
  const soloLasCuatro = r.filas.filter((f) => !reunidas.includes(f.ref));
  assert.equal(soloLasCuatro.length, 4);
  assert.equal(verificarContraTotales(soloLasCuatro, tot, 0).delta_centavos, 140000,
    "el ANTES: sin los renglones reunidos el mes NO cuadra");
});

test("§ALTO-2b — EL PASE 2 (hacia ARRIBA) es la forma MEDIDA sobre el documento real", () => {
  // La segunda medición del capitán: con el pase 1 solo, `captacion 2026-07` dio CERO reuniones,
  // y la forma `fecha+folio ARRIBA` ya estaba cubierta ⇒ lo que el documento tiene es la banda de
  // la fecha ABAJO de su descripción. Esto lo fija: el renglón cuya fecha va abajo SÓLO entra por
  // el pase 2, y se mide apagándolo.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  // banda 0 = descripción + importes (ARRIBA) · banda 1 = fecha + folio (ABAJO, el ancla)
  const filas = [
    [{ x: 175, y: 156, x2: 220, texto: "PAGO" }, { x: 225, y: 156, x2: 269, texto: "TARJETA" },
     { x: 455, y: 156, x2: 500, texto: "3,100.00" }, { x: 529, y: 156, x2: 580, texto: "22,500.00" }],
    [{ x: 48, y: 164, x2: 110, texto: "20-FEB-2026" }, { x: 115, y: 164, x2: 154, texto: "2000005" }],
  ];
  const r = reunirFilaPartida(filas, 1, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.hacia, "arriba", "la pieza que faltaba estaba por ENCIMA del ancla");
  // LA CABEZA DEL RENGLÓN ES EL ANCLA, no la banda más alta: si no, `tokens[0]` no sería la fecha
  // y el predicado no la encontraría nunca.
  assert.deepEqual(r.palabras.map((w) => w.texto),
    ["20-FEB-2026", "2000005", "PAGO", "TARJETA", "3,100.00", "22,500.00"]);
  // Y el pase 1 por su cuenta NO la alcanza: desde el ancla, hacia abajo no hay nada.
  const soloAbajo = reunirFilaPartida([filas[1]], 0, { esMovimiento, abreMovimiento });
  assert.equal(soloAbajo.ok, false);
  assert.equal(soloAbajo.motivo, "no-se-completo");
});

test("§ALTO-2c — EL ORDEN DE LOS PASES: lo que el pase 1 resuelve, el 2 no lo puede mover", () => {
  // La garantía de no-regresión del pase 2, escrita como test: el pase de ABAJO es el medido y
  // GANA. Con piezas en las DOS direcciones, la reunión se queda con la de abajo.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const filas = [
    [{ x: 175, y: 100, x2: 220, texto: "ARRIBA" }, { x: 455, y: 100, x2: 500, texto: "1,111.11" }],
    [{ x: 48, y: 108, x2: 110, texto: "20-FEB-2026" }],
    [{ x: 175, y: 116, x2: 220, texto: "ABAJO" }, { x: 455, y: 116, x2: 500, texto: "2,222.22" }],
  ];
  const r = reunirFilaPartida(filas, 1, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.hacia, "abajo");
  assert.deepEqual(r.palabras.map((w) => w.texto), ["20-FEB-2026", "ABAJO", "2,222.22"],
    "la pieza de ARRIBA no participa cuando la de abajo ya completa el renglón");
});

test("§ALTO-3 — la reunión sólo puede convertir un NO-candidato en candidato: nunca toca una fila buena", () => {
  // LA GARANTÍA DE NO-REGRESIÓN, escrita como test. Y se mide sobre una fila buena que SÍ tiene
  // una banda no-ancla debajo: sobre la fixture, cada fila buena está seguida de otra fecha, así
  // que el `break` del borde devolvería `null` de todos modos y la aserción sería VACUA —
  // quitando el guard seguiría verde. Acá el sabotaje se ve.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const buena = [
    [{ x: 48, y: 100, x2: 110, texto: "02-FEB-2026" }, { x: 175, y: 100, x2: 220, texto: "DEPÓSITO" },
     { x: 385, y: 100, x2: 430, texto: "4,000.00" }],
    [{ x: 529, y: 108, x2: 580, texto: "24,000.00" }],
  ];
  assert.equal(esMovimiento(buena[0].map((w) => w.texto)), true, "la fila de arriba ya se captura sola");
  assert.equal(reunirFilaPartida(buena, 0, { esMovimiento, abreMovimiento }), null,
    "una fila que ya se captura NO se reúne, ni con una banda suelta debajo");
  // Y sobre la fixture: una banda que no ABRE un renglón no aspira a sus vecinas.
  const perfil = debito();
  const pgs = pagsAlto();
  const cols = perfil.calibrar(pgs);
  const bandas = agruparFilas(pgs[1].palabras);
  assert.equal(perfil.reunirPartidas(bandas, 1, cols), null, "fila 1, candidata por su cuenta");
  assert.equal(perfil.reunirPartidas(bandas, 5, cols), null, "fila 4, candidata por su cuenta");
  // Y una banda que no ABRE un renglón no aspira a sus vecinas, ni hacia abajo ni hacia arriba.
  assert.equal(perfil.reunirPartidas(bandas, 0, cols), null, "el encabezado de columnas no reúne nada");
  assert.equal(perfil.reunirPartidas(bandas, 11, cols), null, "la cola de una descripción tampoco");
});

test("§ALTO-4 — el borde lo pone el DOCUMENTO: la absorción PARA donde empieza la fila siguiente", () => {
  // Sin este borde, un renglón incompleto se llevaría las piezas del movimiento de abajo — y un
  // renglón perdido se convertiría en DOS renglones falsos, que es mucho peor.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0]) && t.some((x) => formaToken(x) === "IMPORTE");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const filas = [
    [{ x: 48, y: 100, x2: 110, texto: "09-FEB-2026" }, { x: 175, y: 100, x2: 220, texto: "TRASPASO" }],
    [{ x: 48, y: 116, x2: 110, texto: "14-FEB-2026" }, { x: 175, y: 116, x2: 220, texto: "DEPÓSITO" },
     { x: 385, y: 116, x2: 430, texto: "900.00" }],
  ];
  const bloqueado = reunirFilaPartida(filas, 0, { esMovimiento, abreMovimiento });
  assert.equal(bloqueado.ok, false, "el importe de la fila siguiente NO completa a la de arriba");
  // Y NO se calla: esta banda abre un movimiento y no entró, así que el instrumento lo NOMBRA.
  // `null` queda para las bandas que no tienen nada que ver con esto.
  assert.equal(bloqueado.motivo, "no-se-completo");
  // Control: la MISMA banda incompleta sí se completa con una pieza que no abre un renglón.
  const conPieza = [filas[0], [{ x: 385, y: 108, x2: 430, texto: "900.00" }], filas[1]];
  const r = reunirFilaPartida(conPieza, 0, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.piezas, 1, "se absorbió UNA banda, y se paró ahí");
  assert.equal(r.hacia, "abajo");
  assert.deepEqual(r.palabras.map((w) => w.texto), ["09-FEB-2026", "TRASPASO", "900.00"]);
});

test("§ALTO-5 — una COLUMNA DISPUTADA niega la reunión con MOTIVO: acá no se elige un importe", () => {
  // `importesPorColumna` se queda con el PRIMERO de cada columna, así que una reunión que junta
  // dos saldos elegiría uno EN SILENCIO. Se niega, se cuenta y el CLI lo dice.
  const perfil = debito();
  const pgs = pagsAlto();
  const cols = perfil.calibrar(pgs);
  assert.equal(cols.ok, true);
  const bandas = agruparFilas(pgs[1].palabras);
  // La banda 3b (importes) ya trae un saldo; se le mete OTRO saldo en la cola de la descripción.
  const sabotaje = bandas.map((f, i) => (i === 5 ? [...f, { x: 529.6, y: 128, x2: 580, texto: "99,999.99" }] : f));
  const r = perfil.reunirPartidas(sabotaje, 3, cols);
  // El renglón se completa con la banda 3b (una sola pieza), así que el saldo de más no lo
  // alcanza: ése es el orden correcto. Lo que mide el veto es el caso en que SÍ llega.
  assert.equal(r.ok, true, "con la pieza buena primero, el saldo ajeno queda fuera del renglón");
  assert.deepEqual(columnasDisputadas(r.palabras, cols), [], "y el renglón reunido no disputa nada");
  // Ahora el caso que el veto existe para negar: el saldo ajeno viaja EN la pieza que completa.
  const disputa = bandas.map((f, i) => (i === 4 ? [...f, { x: 505, y: 120, x2: 555, texto: "99,999.99" }] : f));
  const v = perfil.reunirPartidas(disputa, 3, cols);
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "columna-disputada:saldo");
  // Y el extractor lo CUENTA en vez de callarlo (no puede ir a `omitidas`: no es candidata, y
  // meterla ahí rompería el invariante de conteo).
  const pgsDisputa = [pgs[0], { ...pgs[1], palabras: [...pgs[1].palabras, { x: 505, y: 120, x2: 555, texto: "99,999.99" }] }];
  const ex = extraerMovimientos(pgsDisputa, { periodo: "2026-02", perfil });
  assert.equal(ex.meta.filas_partidas_sin_reunir, 1);
  assert.deepEqual(ex.meta.motivos_de_fila_partida, { "columna-disputada:saldo": 1 });
  assert.equal(ex.meta.conteo_consistente, true, "el invariante de fontanería sigue cerrando");
});

test("§ALTO-6 — LISTA CERRADA: `reunirPartidas` lo declaran `santander-débito` y `santander-crédito`, y NADIE más", () => {
  // Hermano de los tests que fijan `dpiOcr`/`lecturaOcr`/`sinTrazosOcr`/`rayasDeTabla`. Que otro
  // emisor comparta la causa es una MEDICIÓN, no una analogía: débito entró con su corpus (recibo
  // 0214) y crédito con el suyo (§B11-PARTIDA, recibo 0234), cada uno con SU regla — la de crédito
  // no hereda la de débito, porque barrer hacia abajo pega acá el importe de la fila vecina.
  const con = Object.keys(PERFILES).filter((k) => typeof PERFILES[k].reunirPartidas === "function");
  assert.deepEqual(con, ["santander-débito", "santander-crédito"]);
});

test("§ALTO-7 — SINTAXIS: la reparación no afloja ningún juez, y el CLI DICE cuántos renglones reunió", () => {
  // Por sintaxis porque son propiedades del ARCHIVO, no de una corrida (el mismo control de §SD-23).
  const src = readFileSync(new URL("./pdf-estado/reparaciones.mjs", import.meta.url), "utf8"), motor = readFileSync(new URL("./pdf-estado/motor.mjs", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("export function reunirFilaPartida"));
  assert.ok(fn.length > 500, "el corte encontró la función (si no, lo de abajo no mide nada)");
  const codigo = fn.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/tolerancia|TOL_|dpi|psm/.test(codigo), "no negocia ninguna tolerancia ni toca la lectura");
  // El guard que sostiene la no-regresión tiene que estar, y estar ANTES de cualquier absorción.
  assert.ok(codigo.indexOf("if (esMovimiento(tokensAncla)) return null;") > 0,
    "lo que ya se captura no pasa por acá");
  assert.ok(codigo.indexOf("if (esMovimiento(tokensAncla)) return null;") < codigo.indexOf("for ("),
    "…y el guard corre antes del bucle que absorbe");
  // UNA SOLA DEFINICIÓN de ese guard: el extractor NO lo repite. Dos copias dejan la pregunta de
  // cuál carga el peso, y la que se quede atrás es la que un día reescribe una fila buena.
  const llamada = motor.slice(motor.indexOf("if (reunirPartidas) {"), motor.indexOf("if (fueraDeAlcance(pg.numero, idx))"));
  assert.ok(llamada.length > 200, "el corte encontró el sitio de la llamada");
  assert.ok(!/!perfil\.esMovimiento\(tokens\)/.test(llamada.replace(/\/\/.*$/gm, "")),
    "el extractor no escribe su propia copia del guard");
  // EL ORDEN DE LOS DOS PASES, por sintaxis: abajo PRIMERO. Invertirlo le daría al pase no medido
  // la prioridad sobre el medido, y eso no se ve en ninguna fixture donde sólo haya una dirección.
  assert.match(codigo, /return barrer\(1\) \?\? barrer\(-1\) \?\?/,
    "el pase de ABAJO corre primero y el de ARRIBA ocupa el hueco que deja");
  // Y UN RENGLÓN QUE ABRE Y NO ENTRA NO SE CALLA: la rama del final lo nombra.
  assert.match(codigo, /\{ ok: false, motivo: "no-se-completo" \}/,
    "un renglón que abre un movimiento y no se completa se NOMBRA, no se devuelve null");
  // EL INSTRUMENTO: la dirección viaja. Sin ella, cero reuniones no distingue "no hay filas
  // partidas" de "las hay y el barrido mira al lado equivocado" (recibo 0214 §red, 2ª medición).
  assert.match(motor, /meta\.reunidas_hacia = \{ abajo: 0, arriba: 0 \}/, "la dirección se cuenta");
  assert.match(src, /hacia: paso > 0 \? "abajo" : "arriba"/, "…y la reunión la declara");
  // Y el CLI lo ANUNCIA: una lectura distinta que nadie eligió no existe en este repo. El anuncio
  // vive en UNA función y se llama en los DOS caminos — el de éxito y el de RECHAZO, donde más
  // falta hace (un `sin-movimientos-reconocidos` con renglones vetados no dice cuál fue la causa).
  // Se cuentan los llamadores: con uno solo, el camino que queda calla, y el silencio ERA el defecto.
  const cli = fuenteDeLaParte("anuncios");
  assert.match(cli, /function anunciarFilasReunidas\(meta\)/, "el anuncio tiene UNA definición");
  assert.match(cli, /meta\.filas_reunidas/, "…que dice cuántos renglones se reunieron");
  assert.match(cli, /meta\.filas_partidas_sin_reunir/, "…y cuántos abren un movimiento y no entraron");
  assert.match(cli, /motivos_de_fila_partida/, "…con su motivo, no sólo el conteo");
  assert.match(cli, /meta\.reunidas_hacia/, "…y en qué DIRECCIÓN estaba la pieza que faltaba");
  assert.equal((fuenteDelComando().match(/anunciarFilasReunidas\(r\.meta\)/g) || []).length, 2,
    "se llama en los DOS caminos: el de éxito y el de rechazo");
  // ⚠ LA COMPUERTA DEL ANUNCIO DISTINGUE CERO DE AUSENTE (recibo 0214 §red-2). Con
  // `if (meta?.filas_reunidas)` —falsy para 0 Y para undefined— «no corrió» y «corrió y vio 0»
  // salían idénticos: silencio. Costó una iteración entera sobre un estado real.
  assert.match(cli, /if \(meta\?\.filas_reunidas == null\) return;/,
    "sólo calla cuando el perfil NO declara el hook");
  assert.match(cli, /el mecanismo CORRIÓ y no encontró ninguna/,
    "…y con el hook puesto DICE el cero, en voz alta");
  // El conteo DISTINTO de cero tiene que estar GUARDADO por el conteo, no sólo existir en el
  // archivo: con `if (false)` el renglón sobrevive en el fuente y la rama del cero se imprimiría
  // sobre un mes que SÍ reunió. Mismo control que §SD-23 le hace al anuncio del bloque.
  assert.match(cli, /if \(meta\.filas_reunidas > 0\) \{\s*\n\s*console\.error\(`\s+reunión de filas partidas: \$\{meta\.filas_reunidas\} renglón/,
    "el conteo distinto de cero se imprime, y lo guarda el conteo");
  // Y el filtro de `--inspeccionar` sigue siendo "filas que contienen un importe": es la razón por
  // la que una banda de `fecha + folio` no aparece en su histograma, y el porqué de §ALTO-1b.
  assert.match(fuenteDeLaParte("inspeccion"), /FIRMAS de fila que contienen un importe/,
    "el histograma declara su propio alcance: sólo filas con importe");
});

test("§ALTO-9 — con el hueco tapado, la cadena de saldo deja de acusar al VECINO", () => {
  // El capitán reportó que en el mes real la cadena acusó TRES filas y que él verificó contra el
  // papel que las tres son CORRECTAS. Esto mide por qué: un hueco rompe el paso del saldo corrido
  // (`saldo[i] − saldo[i−1] === monto[i]`) y la cadena culpa al testigo — o sea manda a curar lo
  // que no está roto. MEDIDO sobre esta fixture: sin la reunión acusa `p2:7`, que es el renglón
  // 14-FEB, correcto y vecino del hueco. Con la reunión: CERO acusadas.
  const perfil = debito();
  const pgs = pagsAlto();
  const r = extraerMovimientos(pgs, { periodo: "2026-02", perfil });
  const tot = extraerTotales(pgs, perfil);
  const ac = acusarPorCadena(r.filas, { totales: tot, convencion: perfil.convencionSaldo });
  assert.deepEqual(ac.acusadas, [], "la cadena del documento cierra en los seis pasos");
  // Y el control que lo vuelve no-vacuo: quitando los renglones reunidos, la cadena acusa — y
  // acusa a una fila que NO es ninguno de ellos, o sea a un renglón CORRECTO.
  const reunidas = ["p2:4", "p2:8", "p2:10", "p2:13"];
  const sinReunidos = r.filas.filter((f) => !reunidas.includes(f.ref));
  const acSin = acusarPorCadena(sinReunidos, { totales: tot, convencion: perfil.convencionSaldo });
  assert.deepEqual(acSin.acusadas.map((a) => a.ref), ["p2:6", "p2:9"],
    "sin los renglones reunidos, la cadena acusa a DOS vecinos correctos");
  // Y éste es el punto, no el número: ninguno de los acusados es un renglón partido. La cadena
  // nombra al testigo, que es por qué el capitán verificó contra el papel que las filas que le
  // acusó el mes real estaban bien.
  for (const a of acSin.acusadas) {
    assert.ok(!reunidas.includes(a.ref), `${a.ref} no es uno de los renglones partidos: es el testigo`);
  }
});

test("§ALTO-8 — el orden del renglón reunido es el de LECTURA (y, x): la descripción no se baraja", () => {
  // Con DOS bandas de texto unidas, ordenar sólo por `x` INTERCALA las palabras de los dos
  // renglones visuales. No es cosmético: esa descripción es la que va al ledger, y es también el
  // `ancla` con la que un perfil con tabla de composición clasificaría la fila.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  // DOS bandas de TEXTO en el RESTO, con sus `x` INTERCALADAS: la segunda palabra del primer
  // renglón cae a la DERECHA de las del segundo. Eso es lo que hace observable la diferencia entre
  // ordenar por `x` y por (y, x) — con un solo renglón de texto las dos órdenes coinciden y el
  // test no mediría nada (le pasó a su primera versión: el sabotaje quedaba verde).
  const filas = [
    [{ x: 48, y: 100, x2: 110, texto: "09-FEB-2026" }],                       // ancla: sólo la fecha
    [{ x: 175, y: 108, x2: 210, texto: "ABONO" }, { x: 215, y: 108, x2: 300, texto: "INTERBANCARIO" }],
    [{ x: 175, y: 116, x2: 195, texto: "REF" }, { x: 200, y: 116, x2: 212, texto: "AB" }],
    [{ x: 385, y: 124, x2: 430, texto: "2,200.00" }],
  ];
  const r = reunirFilaPartida(filas, 0, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.piezas, 3, "hicieron falta las TRES bandas para completar el renglón");
  assert.deepEqual(r.palabras.map((w) => w.texto),
    ["09-FEB-2026", "ABONO", "INTERBANCARIO", "REF", "AB", "2,200.00"],
    "renglón 1 completo y después el 2 — ordenando por `x` saldría ABONO REF AB INTERBANCARIO");
});
