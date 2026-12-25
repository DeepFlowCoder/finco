// Tests de la DOBLE LECTURA y su árbitro — §DL. Fixtures SINTÉTICAS.
//   node --test scripts/lib/doble-lectura.test.mjs
//
// Toda cifra de este archivo es INVENTADA acá. Los dos documentos que se cruzan
// (`estado-santander-debito-sintetico` y `…-mal-leido`) son el MISMO estado sintético leído de
// dos formas: el segundo tiene UN importe mal leído a propósito, con el saldo corrido y el
// bloque de totales intactos. Ésa es la clase de defecto que no se ve.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  leerAcusadasEn, compararLecturas, arbitrarPorElCuadre,
  lineasDeDobleLectura, lineasDeArbitraje, MARGEN_BANDA_FILA, TOLERANCIA_ARBITRAJE,
  COMPOSICION_NO_CIERRA, dobleLecturaSalteable,
} from "./doble-lectura.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { segundoLectorDe, segundaLecturaDeSospechosas } from "./segunda-lectura.mjs";
import { acusarPorCadena } from "./filas-sospechosas.mjs";
import { fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");
const DEB = PERFILES["santander-débito"];

/**
 * El escenario del mes con LOS DOS LADOS CORTOS (recibo 0126): una fila visible mal leída que la
 * cadena acusa, y DOS filas mudas mal leídas —una de cada lado, por la misma cantidad— que la
 * cadena no puede ver. Corregir la acusada hace cuadrar el NETO y deja los dos lados fuera.
 */
function escenarioDosLadosCortos() {
  const p = parsePaginas(leer("estado-santander-debito-dos-lados-cortos.xhtml"));
  const r = extraerMovimientos(p, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(p, DEB);
  const acusacion = acusarPorCadena(r.filas, { convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales });
  // La corrección de la fila acusada: lo que implica su propio saldo corrido.
  const propuestas = [{ ref: "p2:4", centavos: -230000, por: "capitan" }];
  return { r, totales, acusacion, propuestas, refs: acusacion.acusadas.map((a) => a.ref) };
}

/** El escenario completo: primer lector sobre el documento MAL LEÍDO, cadena, acusación. */
function escenario() {
  const p1 = parsePaginas(leer("estado-santander-debito-mal-leido.xhtml"));
  const p2 = parsePaginas(leer("estado-santander-debito-sintetico.xhtml"));
  const r = extraerMovimientos(p1, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(p1, DEB);
  const acusacion = acusarPorCadena(r.filas, { convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales });
  const refs = acusacion.acusadas.map((a) => a.ref);
  const localizadores = r.filas.filter((f) => refs.includes(f.ref)).map((f) => ({ ref: f.ref, pagina: f.pagina, y0: f.y0, y1: f.y1 }));
  return { p1, p2, r, totales, acusacion, refs, localizadores };
}

test("§DL-20 — LOS DOS LECTORES DISCREPAN sobre la fila mal leída, y se dice CUÁL", () => {
  const { p2, r, refs, localizadores } = escenario();
  assert.deepEqual(refs, ["p2:4"], "precondición: la cadena acusó una fila");
  const l2 = leerAcusadasEn(p2, { localizadores, perfil: DEB });
  assert.equal(l2.ok, true);
  const c = compararLecturas(r.filas, l2.lecturas, refs);
  assert.equal(c.discrepancias.length, 1, "un detector que sólo ha estado de acuerdo no detecta nada");
  assert.equal(c.discrepancias[0].ref, "p2:4");
  assert.deepEqual(c.acuerdos, []);
  assert.deepEqual(c.sinLectura, []);
});

test("§DL-21 — sobre el documento SANO los dos lectores COINCIDEN (control positivo)", () => {
  // Si discreparan acá, el detector estaría inventando desacuerdos y su señal no valdría nada.
  const p = parsePaginas(leer("estado-santander-debito-sintetico.xhtml"));
  const r = extraerMovimientos(p, { periodo: "2026-01", perfil: DEB });
  const localizadores = r.filas.map((f) => ({ ref: f.ref, pagina: f.pagina, y0: f.y0, y1: f.y1 }));
  const l2 = leerAcusadasEn(p, { localizadores, perfil: DEB });
  const c = compararLecturas(r.filas, l2.lecturas, r.filas.map((f) => f.ref));
  assert.equal(c.acuerdos.length, 4);
  assert.deepEqual(c.discrepancias, []);
});

test("§DL-22 — EL ÁRBITRO ES EL DOCUMENTO: con la segunda lectura el mes cuadra EXACTO y entra", () => {
  const { p2, r, totales, refs, localizadores } = escenario();
  assert.equal(verificarContraTotales(r.filas, totales, 0).direccion, "falta", "precondición: no cuadraba");
  const l2 = leerAcusadasEn(p2, { localizadores, perfil: DEB });
  const c = compararLecturas(r.filas, l2.lecturas, refs);
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales,
    propuestas: c.discrepancias.map((d) => ({ ref: d.ref, centavos: d.c2, por: "doble-lectura" })),
  });
  assert.equal(arb.resuelto, true, "el premio: se resuelve sin molestar a nadie");
  assert.equal(arb.cuadre.delta_centavos, 0);
  assert.deepEqual(arb.aplicadas, [{ ref: "p2:4", por: "doble-lectura" }]);
});

test("§DL-23 — TODO O NADA: una propuesta que no hace cuadrar el mes no sustituye NINGUNA", () => {
  const { r, totales, refs } = escenario();
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales,
    propuestas: [{ ref: "p2:4", centavos: -250000, por: "doble-lectura" }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "sigue-sin-cuadrar");
  assert.equal(arb.filas, undefined, "no se devuelven filas corregidas a medias");
});

test("§DL-24 — una propuesta sobre una fila que NADIE acusó se RECHAZA, aunque cuadrara", () => {
  // Cuadrar por casualidad tras tocar una fila sana es la peor forma de pasar.
  const { r, totales } = escenario();
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: [], totales,
    propuestas: [{ ref: "p2:4", centavos: -230000, por: "doble-lectura" }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "propuesta-fuera-de-las-acusadas");
});

test("§DL-25 — dos propuestas sobre la MISMA fila no se desempatan en silencio", () => {
  const { r, totales, refs } = escenario();
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales,
    propuestas: [
      { ref: "p2:4", centavos: -230000, por: "doble-lectura" },
      { ref: "p2:4", centavos: -230000, por: "capitan" },
    ],
  });
  assert.equal(arb.motivo, "propuesta-en-conflicto");
});

test("§DL-26 — LA TOLERANCIA DEL ARBITRAJE ES CERO, y NO sale del perfil", () => {
  // Es el guard central del trabajo: lo que puede entrar por acá es un subconjunto ESTRICTO de
  // lo que ya entraba. Un descuadre de UN centavo con las correcciones aplicadas NO pasa, ni
  // aunque el perfil tolerara más.
  assert.equal(TOLERANCIA_ARBITRAJE, 0);
  const { r, totales, refs } = escenario();
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales,
    propuestas: [{ ref: "p2:4", centavos: -230001, por: "capitan" }],
  });
  assert.equal(arb.resuelto, false, "un centavo de más y no entra");
  // Sobre el CÓDIGO, no sobre los comentarios (que sí la nombran, para decir que no la usan).
  const MOD = readFileSync(join(AQUI, "doble-lectura.mjs"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.ok(!/tolerancia_centavos/.test(MOD), "el árbitro NO lee la tolerancia del perfil");
  assert.match(MOD, /verificarContraTotales\(corregidas, totales, TOLERANCIA_ARBITRAJE\)/);
});

test("§DL-27 — `sin-lectura` NO cuenta como acuerdo (banda vacía, banda ambigua, no-movimiento)", () => {
  // Leer un silencio como una confirmación es el error de siempre.
  const { r, refs } = escenario();
  const c = compararLecturas(r.filas, new Map([["p2:4", { centavos: null, motivo: "banda-vacia" }]]), refs);
  assert.deepEqual(c.acuerdos, []);
  assert.deepEqual(c.discrepancias, []);
  assert.deepEqual(c.sinLectura, [{ ref: "p2:4", motivo: "banda-vacia" }]);
  const texto = lineasDeDobleLectura({ comparacion: c, lector1: "A", lector2: "B" }).join("\n");
  assert.match(texto, /NO cuenta como acuerdo/);
});

test("§DL-28 — la banda AMBIGUA no se desempata: esa fila se queda sin segunda opinión", () => {
  const { p2, localizadores } = escenario();
  // Una banda absurdamente ancha abarca varias filas del detalle.
  const ancha = localizadores.map((l) => ({ ...l, y0: 60, y1: 200 }));
  const l2 = leerAcusadasEn(p2, { localizadores: ancha, perfil: DEB });
  assert.equal(l2.lecturas.get("p2:4").motivo, "banda-ambigua");
  assert.equal(l2.lecturas.get("p2:4").centavos, null);
});

test("§DL-29 — el segundo lector RECALIBRA sus columnas; sin encabezado NIEGA con motivo", () => {
  // Las columnas son un hecho del documento LEÍDO. Reusar la calibración de la primera lectura
  // sería aplicar las coordenadas de un mapa a otro territorio, y en esta cuenta la columna es
  // lo ÚNICO que separa un depósito de un retiro.
  const { p2, localizadores } = escenario();
  const sinEncabezado = p2.map((pg) => ({ ...pg, palabras: pg.palabras.filter((w) => !/^(DEPÓSITO|RETIRO|SALDO)$/.test(w.texto)) }));
  const l2 = leerAcusadasEn(sinEncabezado, { localizadores, perfil: DEB });
  assert.equal(l2.ok, false);
  assert.match(l2.motivo, /^segunda-lectura-sin-calibrar:/);
});

test("§DL-30 — el SEGUNDO LECTOR sale del perfil, la lista es CERRADA y sin ráster se NIEGA", () => {
  // Inventarle un psm alternativo a un emisor donde nadie midió que las dos lecturas difieren
  // sería construir sobre el aire: una segunda opinión que es la misma es peor que ninguna.
  assert.deepEqual(segundoLectorDe(DEB), { psm: "11" }, "el débito declara fondo 6 · región 11");
  assert.deepEqual(segundoLectorDe(PERFILES.hsbc), { psm: "6" }, "en hsbc los papeles van al revés");
  for (const id of ["amex", "bbva", "generico", "santander-crédito"]) {
    assert.equal(segundoLectorDe(PERFILES[id]), null, `${id} no declara segunda lectura`);
  }
  // Sin --ocr `extraerPaginas` IGNORA `lectura`: el "segundo lector" sería idéntico al primero.
  const r = segundaLecturaDeSospechosas("x.pdf", { perfil: DEB, localizadores: [{ ref: "p2:4" }], ocr: false }, () => { throw new Error("no debió leer"); });
  assert.deepEqual(r, { ok: false, motivo: "segundo-lector-seria-el-mismo" });
});

test("§DL-31 — el margen de banda es la MISMA tolerancia con que se agrupan las filas", () => {
  // No un número nuevo: 3.0 pt es lo que `agruparFilas` ya usa para decidir que dos palabras
  // están en el mismo renglón. La misma fila no cae en la misma `y` en dos lecturas.
  assert.equal(MARGEN_BANDA_FILA, 3.0);
});

test("§DL-32 — la salida es LEAK-SAFE: qué fila y si coinciden, JAMÁS qué leyó cada uno", () => {
  const { p2, r, refs, localizadores } = escenario();
  const l2 = leerAcusadasEn(p2, { localizadores, perfil: DEB });
  const c = compararLecturas(r.filas, l2.lecturas, refs);
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales: extraerTotales(escenario().p1, DEB),
    propuestas: c.discrepancias.map((d) => ({ ref: d.ref, centavos: d.c2, por: "doble-lectura" })),
  });
  const texto = [...lineasDeDobleLectura({ comparacion: c, lector1: "A", lector2: "B" }), ...lineasDeArbitraje(arb)].join("\n");
  for (const cifra of ["280000", "230000", "2800", "2300", "1150000", "11500"]) {
    assert.ok(!texto.includes(cifra), `se filtró ${cifra}:\n${texto}`);
  }
  assert.match(texto, /p2:4\s+DISCREPANCIA/);
});

// ─── §DL-34…§DL-40 — EL ÁRBITRO DEJA DE MEDIR SÓLO EL NETO (recibo 0126) ─────────────────────

test("§DL-34 — EL ANTES, MEDIDO: el juez viejo (sólo el neto) SÍ resolvía este mes", () => {
  // El control que hace honesto a §DL-35. Sin él, "ahora se rechaza" no distingue un guard nuevo
  // que muerde de un fixture que nunca habría pasado.
  const { r, totales, propuestas } = escenarioDosLadosCortos();
  const corregidas = r.filas.map((f) => {
    const p = propuestas.find((x) => x.ref === f.ref);
    return p ? { ...f, monto_centavos: p.centavos } : f;
  });
  const neto = verificarContraTotales(corregidas, totales, 0);
  assert.equal(neto.delta_centavos, 0, "el NETO cuadra EXACTO: eso es todo lo que el árbitro miraba");
  assert.equal(neto.ok, true);
  // Y la señal que el veredicto no escuchaba ya estaba impresa, en el mismo objeto.
  assert.deepEqual(subChequeoComposicion(corregidas, totales), {
    cargosDetalle_vs_nuevosCargos: "falta",
    pagosDetalle_vs_pagosResumen: "falta",
  }, "los DOS lados cortos, con el neto en cero: dos errores que se cancelan");
});

test("§DL-35 — DIRECCIÓN 1: con los dos lados cortos el árbitro NIEGA, y NOMBRA la composición", () => {
  const { r, totales, refs, propuestas } = escenarioDosLadosCortos();
  assert.deepEqual(refs, ["p2:4"], "precondición: la cadena acusó la fila visible, y sólo esa");
  assert.equal(r.filas.filter((f) => !Number.isFinite(f.saldo_centavos)).length, 2, "precondición: dos filas MUDAS");
  const arb = arbitrarPorElCuadre({ filas: r.filas, acusadas: refs, totales, propuestas });
  assert.equal(arb.resuelto, false, "un mes con los dos lados cortos NO entra, aunque el neto cierre");
  assert.equal(arb.motivo, "composicion-no-cuadra-por-lados");
  assert.equal(arb.filas, undefined, "y no se devuelve ninguna fila corregida");
  assert.deepEqual({ cargos: arb.composicion.cargos, pagos: arb.composicion.pagos }, { cargos: "falta", pagos: "falta" });
  // El rechazo tiene que poder LEERSE. Un guard que niega sin decir por qué manda a reteclear.
  const texto = lineasDeArbitraje(arb).join("\n");
  assert.match(texto, /composicion-no-cuadra-por-lados/);
  assert.match(texto, /Σcargos-detalle=falta · Σpagos-detalle=falta/);
});

test("§DL-36 — DIRECCIÓN 2: el mes sano de UNA fila mal leída SIGUE resolviéndose", () => {
  // La otra mitad de la barra, y la que impide cambiar un agujero por un muro: acá la corrección
  // cierra el neto Y los dos lados, y el mes entra igual que antes de este guard.
  const { p2, r, totales, refs, localizadores } = escenario();
  const l2 = leerAcusadasEn(p2, { localizadores, perfil: DEB });
  const c = compararLecturas(r.filas, l2.lecturas, refs);
  const arb = arbitrarPorElCuadre({
    filas: r.filas, acusadas: refs, totales,
    propuestas: c.discrepancias.map((d) => ({ ref: d.ref, centavos: d.c2, por: "doble-lectura" })),
  });
  assert.equal(arb.resuelto, true);
  assert.deepEqual({ cargos: arb.composicion.cargos, pagos: arb.composicion.pagos }, { cargos: "cuadra", pagos: "cuadra" });
  assert.match(lineasDeArbitraje(arb).join("\n"), /los DOS cierran, no sólo el neto/);
});

test("§DL-37 — un lado SIN TOTAL no es un pase: no se puede juzgar ⇒ se NIEGA con su propio motivo", () => {
  // `sin-total` es "no se pudo mirar ese lado", la distinción ciego/vacía de siempre. Y encima
  // `verificarContraTotales` lee un total ausente como `?? 0`, o sea AFIRMA que ese lado suma
  // cero: un neto en cero ahí no vale como cuadre.
  // Filas y totales fabricados acá para aislar el caso: el neto SÓLO cuadra porque el lado que
  // falta se leyó como cero. Cifras inventadas, como todo este archivo.
  const filas = [{ ref: "p1:1", monto_centavos: -150000 }, { ref: "p1:2", monto_centavos: -200000 }];
  const sinPagos = { verificable: true, saldo_anterior: 500000, cargos: 300000, pagos: null, saldo_cierre: 200000 };
  const arb = arbitrarPorElCuadre({
    filas, acusadas: ["p1:1"], totales: sinPagos,
    propuestas: [{ ref: "p1:1", centavos: -100000, por: "capitan" }],
  });
  assert.equal(verificarContraTotales([{ monto_centavos: -100000 }, { monto_centavos: -200000 }], sinPagos, 0).delta_centavos, 0,
    "precondición: el NETO cuadra — el `?? 0` del total ausente es justo lo que lo hace cuadrar");
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "composicion-sin-total-por-lado");
  // Y los dos fracasos llevan nombres DISTINTOS: mandan a mirar cosas distintas.
  assert.notEqual(arb.motivo, "composicion-no-cuadra-por-lados");
  assert.ok(COMPOSICION_NO_CIERRA.has(arb.motivo) && COMPOSICION_NO_CIERRA.has("composicion-no-cuadra-por-lados"));
});

test("§DL-38 — la regla vive UNA vez, y con el neto en cero no hay un tercer caso que acotar", () => {
  // Neto = (Σpagos−pagos) − (Σcargos−cargos). Con el neto ya en CERO los dos residuos son
  // iguales, así que "los dos divergen en el mismo sentido" y "alguno no cierra" son la MISMA
  // condición. Esto es lo que hace innecesaria una regla más fina — y por lo tanto lo que impide
  // que alguien la invente y deje un hueco.
  assert.deepEqual(ladosDelSubChequeo({ cargosDetalle_vs_nuevosCargos: "cuadra", pagosDetalle_vs_pagosResumen: "cuadra" }).ok, true);
  for (const par of [["falta", "falta"], ["sobra", "sobra"], ["cuadra", "falta"], ["falta", "cuadra"]]) {
    const l = ladosDelSubChequeo({ cargosDetalle_vs_nuevosCargos: par[0], pagosDetalle_vs_pagosResumen: par[1] });
    assert.equal(l.ok, false, `${par.join("/")} no cierra`);
    assert.equal(l.motivo, "composicion-no-cuadra-por-lados");
  }
  for (const par of [["sin-total", "cuadra"], ["cuadra", "sin-total"], [null, "cuadra"]]) {
    assert.equal(ladosDelSubChequeo({ cargosDetalle_vs_nuevosCargos: par[0], pagosDetalle_vs_pagosResumen: par[1] }).motivo, "composicion-sin-total-por-lado");
  }
});

test("§DL-39 — el guard es ESTRICTAMENTE más restrictivo: sólo puede NEGAR, jamás resolver de más", () => {
  // Lo que el árbitro dejaba entrar antes es un superconjunto de lo que deja entrar ahora. Se
  // afirma sobre el CÓDIGO: el chequeo de composición corre DESPUÉS del cuadre y su única salida
  // es `resuelto:false`. Un día que se mueva arriba, o que decida un `resuelto:true`, esto grita.
  const MOD = readFileSync(join(AQUI, "doble-lectura.mjs"), "utf8");
  const cuerpo = MOD.slice(MOD.indexOf("export function arbitrarPorElCuadre"));
  const iCuadre = cuerpo.indexOf("verificarContraTotales(corregidas");
  const iComp = cuerpo.indexOf("subChequeoComposicion(corregidas");
  assert.ok(iCuadre > 0 && iComp > iCuadre, "la composición se juzga DESPUÉS del cuadre, nunca en su lugar");
  assert.match(cuerpo.slice(iComp), /if \(!lados\.ok\) return \{ resuelto: false, motivo: lados\.motivo/);
  // Y no se tocó el juez del neto ni la tolerancia (el guard de §DL-26 sigue valiendo).
  assert.equal(TOLERANCIA_ARBITRAJE, 0);
});

test("§DL-40 — la salida del rechazo por composición sigue siendo LEAK-SAFE", () => {
  const { r, totales, refs, propuestas } = escenarioDosLadosCortos();
  const arb = arbitrarPorElCuadre({ filas: r.filas, acusadas: refs, totales, propuestas });
  const texto = lineasDeArbitraje(arb).join("\n");
  // Los montos del fixture, sus totales y el residuo de cada lado: ninguno sale.
  for (const cifra of ["230000", "280000", "100000", "750000", "550000", "2,300", "2,800", "7,500", "1,000.00"]) {
    assert.ok(!texto.includes(cifra), `se filtró ${cifra}:\n${texto}`);
  }
  assert.match(texto, /Σcargos-detalle=falta/, "direcciones sí; magnitudes no");
});

test("§DL-33 — SINTAXIS: el CLI NUNCA le inyecta el lector a `segundaLecturaDeSospechosas`", () => {
  // Mismo recurso que el guard del `/dev/tty` (recibo 0108): el tercer parámetro existe SÓLO
  // para el test. Si un día el CLI le pasara uno, el segundo lector dejaría de ser el que el
  // perfil declara y nadie se enteraría. Se fija por sintaxis porque no hay forma de medirlo
  // desde afuera.
  const CLI = fuenteDeLaParte("carril-dl");
  const familia = fuenteDeLaFamilia();
  const m = CLI.match(/segundaLecturaDeSospechosas\(([\s\S]*?)\n\s*\}\);/);
  assert.ok(m, "el CLI tiene que llamarla");
  assert.ok(!/^\s*\}\s*,/m.test(m[1].split("\n").slice(-1)[0]), "sin tercer argumento");
  assert.equal(familia.match(/segundaLecturaDeSospechosas\(/g).length, 1, "una sola llamada");
  // Y no existe ninguna bandera que pueda sustituirlo.
  assert.ok(!/--lector2|"lector2"|segundo-lector"/.test(familia));
});

test("§DL-34 — los DOS lectores leen el MISMO ráster: el segundo hereda las CAPAS del perfil", () => {
  // EL DEFECTO QUE ESTO CIERRA. `sinTrazosOcr` (§H1, recibo 0142) existe porque en hsbc el
  // rasterizador pinta la capa de TRAZOS encima de la del TEXTO y el importe llega roto (`[$…`,
  // y en 4 de 48 lecturas con un DÍGITO pegado antes del `$`, que multiplica por diez). El
  // primer lector ya se lee des-lineado; el segundo NO heredaba la capa, así que sobre el mismo
  // documento leía el ráster SUCIO y su "segunda opinión" venía del defecto que 0142 nombró.
  //
  // «Dos segmentaciones del MISMO ráster» es la premisa ENTERA de §DL: si los dos lectores no
  // leen los mismos píxeles, el emparejamiento por banda compara dos documentos distintos y una
  // discrepancia ya no dice «uno de los dos leyó mal este renglón».
  const vistas = [];
  const espia = (file, opts) => { vistas.push(opts); return [{ numero: 1, palabras: [] }]; };

  segundaLecturaDeSospechosas("x.pdf", {
    perfil: PERFILES.hsbc, localizadores: [{ ref: "p1:1", pagina: 1, y0: 0, y1: 9 }], ocr: true,
  }, espia);
  assert.equal(vistas.length, 1, "lee una vez");
  assert.equal(vistas[0].sinTrazos, true, "hsbc declara sinTrazosOcr: el segundo lector también lo usa");

  // Y al revés: un perfil que NO declara la capa no la recibe. Un `true` fijo acá des-linearía
  // emisores donde está MEDIDO que no sirve (0142 §8), por la puerta de atrás del segundo lector.
  vistas.length = 0;
  segundaLecturaDeSospechosas("x.pdf", {
    perfil: DEB, localizadores: [{ ref: "p1:1", pagina: 1, y0: 0, y1: 9 }], ocr: true,
  }, espia);
  assert.equal(vistas[0].sinTrazos, false, "santander-débito no declara sinTrazosOcr");

  // LA CAPA SALE DEL PERFIL QUE YA SE RECIBE, no de un parámetro nuevo: un segundo camino para
  // el mismo hecho puede DISCREPAR del que usó el primer lector, y ahí los dos rásteres vuelven
  // a ser distintos sin que nada falle.
  const SRC = readFileSync(join(AQUI, "segunda-lectura.mjs"), "utf8");
  assert.match(SRC, /sinTrazos:\s*!!perfil\?\.sinTrazosOcr/, "derivada del perfil, no recibida");
});

// ─── §DL-orden — la doble lectura SIN filas acusadas se SALTEA, no aborta el carril ──────────
// El defecto medido por el cross-check (scout kimi): la invocación combinada
// `--doble-lectura --tercer-lector --reconstruir` (la de `ops/dev/corregir.sh auto`) abortaba con
// `[segunda-lectura-imposible] sin-filas-que-releer` ANTES de llegar a la reconstrucción. Un mes
// con fila perdida y sin montos sospechosos cuadra con `--reconstruir` solo y era rechazado por
// la combinación: la doble lectura es una etapa SIN trabajo, no un error del pipeline.

test("§DL-41 — `sin-filas-que-releer` SALTEA la etapa; los demás motivos rechazan", () => {
  assert.equal(dobleLecturaSalteable({ ok: false, motivo: "sin-filas-que-releer" }), true,
    "sin filas acusadas que releer ⇒ saltar la etapa, dejar correr la reconstrucción");
  assert.equal(dobleLecturaSalteable({ ok: false, motivo: "segundo-lector-seria-el-mismo" }), false,
    "sin --ocr el segundo lector sería el mismo: sigue rechazando");
  assert.equal(dobleLecturaSalteable({ ok: false, motivo: "sin-segundo-lector-declarado" }), false,
    "sin configuración alternativa no hay segunda opinión: sigue rechazando");
  assert.equal(dobleLecturaSalteable({ ok: true, lecturas: new Map() }), false,
    "un resultado ok nunca es 'saltear'");
  assert.equal(dobleLecturaSalteable(null), false, "sin resultado no hay nada que saltear");
});

test("§DL-42 — SINTAXIS: el CLI saltea SIN `process.exit` y la reconstrucción queda alcanzable", () => {
  const CLI = fuenteDeLaParte("carril-dl");
  const codigo = CLI.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  // La decisión vive UNA vez, en la lib: un segundo predicado del mismo hecho se separa.
  assert.match(codigo,
    /import\s*\{[^}]*\bdobleLecturaSalteable\b[^}]*\}\s*from\s*["']\.\.\/doble-lectura\.mjs["']/,
    "dobleLecturaSalteable debe importarse de ../doble-lectura.mjs (no inline)");
  const iDoble = codigo.indexOf("if (!sl.ok)");
  const iSalteable = codigo.indexOf("dobleLecturaSalteable(sl)", iDoble);
  const iExit = codigo.indexOf("process.exit(1)", iDoble);
  const iReconstr = codigo.indexOf("planDeReconstruccion", iDoble);
  assert.ok(iDoble > 0 && iSalteable > iDoble && iExit > iSalteable,
    "la decisión de salteo debe preceder al exit del rechazo dentro de la rama de fracaso");
  assert.ok(iReconstr > iExit,
    "la reconstrucción debe quedar DESPUÉS del exit del rechazo: alcanzable cuando la etapa se saltea");
  // La rama que saltea NO aborta: entre la llamada al predicado y su `else` no hay process.exit.
  const ramaSalteable = codigo.slice(iSalteable, codigo.indexOf("else", iSalteable));
  assert.ok(!/process\.exit/.test(ramaSalteable),
    "la rama salteable NO puede llamar a process.exit: es un skip, no un aborto");
});
