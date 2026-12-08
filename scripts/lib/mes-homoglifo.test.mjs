// mes-homoglifo.test — SPEC-F2§B11: el MES de la fecha de `santander-crédito` se lee a través de un
// mapa CERRADO de homoglifos, y un glifo puede nombrar MÁS DE UNA letra (`1` = la `I` de `Dic` y la
// `l` de `Jul`) sin que el mapa decida nunca qué mes quiso decir el OCR: vale SÓLO si las letras
// declaradas forman EXACTAMENTE UN mes.
//
// Material 100% SINTÉTICO: `estado-santander-credito-mes-homoglifo.xhtml` tiene la forma medida en
// un mes real (`santander/likeu 2026-07`, lectura Vision 600): la ÚLTIMA fila de la tabla titular
// con la `l` minúscula del mes de su PRIMERA fecha leída como `1`, la segunda fecha limpia, y una
// tabla adicional de UNA fila limpia después. Cifras, comercios y tarjetas inventados.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que la fila vuelva a perderse (el defecto: con `1`→`I` solamente, `JUI` no es un mes);
//   · que un homoglifo AMBIGUO elija un mes (el mapa decidiendo lo que el OCR quiso decir);
//   · que un glifo fuera del mapa se traduzca (el vocabulario abierto por la puerta de atrás);
//   · que la descripción y el predicado dejen de compartir la MISMA definición de fecha;
//   · que BBVA o HSBC hereden el mapa (siguen exigiendo ASCII exacto).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, parseFechaBBVA, parseFechaSantanderCredito, mesPorHomoglifos,
  HOMOGLIFOS_MES_SANTANDER_CREDITO,
} from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { estadoDeLectura } from "./reforzar-lectura.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const FUENTE = readFileSync(join(FIX, "estado-santander-credito-mes-homoglifo.xhtml"), "utf8");
const perfil = PERFILES["santander-crédito"];
const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

/** Las páginas CON su capa vectorial, por el camino real: fixture → PDF → `rayasDelPdf`. */
function conRayas(fuente = FUENTE) {
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente)));
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) pg.rayas = g.rayas;
  }
  return paginas;
}
const lectura = (pgs) => estadoDeLectura(pgs, perfil, "2026-07");

// ─── el defecto y su cura, por la cadena de lectura entera ─────────────────────

test("MES · la última fila de la tabla titular vuelve y el mes CUADRA EXACTO por los dos lados", () => {
  const e = lectura(conRayas());
  assert.equal(e.extraccion.ok, true);
  assert.equal(e.extraccion.filas.length, 4);
  assert.equal(e.verificacion.ok, true, "cuadra exacto");
  assert.equal(e.verificacion.direccion, "cuadra");
  assert.deepEqual([e.lados.cargos, e.lados.pagos], ["cuadra", "cuadra"]);
  const ultima = e.extraccion.filas.find((f) => f.descripcion === "TIENDA SINTETICA CUATRO");
  assert.ok(ultima, "la última fila de la tabla titular es candidata");
  assert.equal(ultima.fecha, "2026-07-11", "la fecha es la de su PRIMER token, con el mes resuelto");
  assert.equal(ultima.monto_centavos, -130000, "el importe es el impreso, como CARGO");
  // la «fila final» (la tabla adicional de UNA fila) es el control: entraba antes y sigue entrando
  assert.ok(e.extraccion.filas.some((f) => f.descripcion === "FARMACIA SINTETICA"));
});

test("MES · no es la raya de la tabla: con la tabla DIBUJADA la reparación de §B11-RAYA no muerde", () => {
  // Discrimina la causa. La forma del síntoma es la de 0221 —la última fila de una tabla perdida
  // en silencio, `cargos` corto— y el disparador es otro: el importe ya tiene forma de IMPORTE.
  const e = lectura(conRayas());
  assert.ok(e.extraccion.meta.cierres_sobre_raya === 0, "el mecanismo de la raya corrió y no reparó nada");
  assert.ok(parsePaginas(FUENTE).every((pg) => !pg.rayas), "control: sin capa vectorial…");
  assert.equal(lectura(parsePaginas(FUENTE)).verificacion.ok, true, "…el mes cuadra igual: la raya no participa");
});

test("MES · ANTES: con `1`→`I` solamente el mes no existe, y ésa es la fila que se perdía", () => {
  const ANTES = Object.freeze({ ...HOMOGLIFOS_MES_SANTANDER_CREDITO, "1": Object.freeze(["I"]) });
  assert.equal(mesPorHomoglifos("Ju1", ANTES), null, "`JUI` no es un mes: la fila no era candidata");
  assert.equal(mesPorHomoglifos("Ju1"), "JUL", "con la `l` declarada para el `1`, sí");
  assert.equal(parseFechaBBVA("11-Ju1-2026"), null, "el parser ASCII la rechaza (BBVA/HSBC no cambian)");
});

// ─── el mapa: cerrado, y sin decidir nunca qué mes quiso decir el OCR ─────────

test("MES · el `1` sigue siendo la `I` de `Dic`: la letra nueva no le quita nada a la vieja", () => {
  assert.deepEqual(parseFechaSantanderCredito("15-D1C-2026"), { dia: 15, mes: 12, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-D1c-2026"), { dia: 15, mes: 12, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-Ju1-2026"), { dia: 15, mes: 7, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-JU1-2026"), { dia: 15, mes: 7, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-A6O-2026"), { dia: 15, mes: 8, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-МAR-2026"), { dia: 15, mes: 3, anio: 2026 });
});

test("MES · un homoglifo AMBIGUO se NIEGA: dos meses posibles no se desempatan", () => {
  // Con el mapa real ningún glifo es ambiguo (el test de abajo lo barre); éste fija la guarda
  // para la PRÓXIMA letra: si `1` nombrara la `N` además de la `L`, `JU1` sería JUN o JUL.
  const AMBIGUO = Object.freeze({ "1": Object.freeze(["N", "L"]) });
  assert.equal(mesPorHomoglifos("JU1", AMBIGUO), null, "JUN o JUL: el mapa no elige");
  assert.equal(mesPorHomoglifos("JU1", Object.freeze({ "1": Object.freeze(["L"]) })), "JUL");
  assert.equal(mesPorHomoglifos("JU1", Object.freeze({ "1": Object.freeze(["N"]) })), "JUN");
});

test("MES · el vocabulario sigue cerrado: un glifo fuera del mapa no se traduce", () => {
  assert.equal(mesPorHomoglifos("Ju7"), null, "`7` no está en el mapa");
  assert.equal(mesPorHomoglifos("XYZ"), null);
  assert.equal(mesPorHomoglifos("J11"), null, "dos glifos que no forman ningún mes");
  assert.equal(parseFechaSantanderCredito("15-Ju7-2026"), null);
  assert.equal(parseFechaSantanderCredito("15-Ju1-2026COLA"), null, "una cola arbitraria no se recorta");
  assert.equal(parseFechaSantanderCredito("Ju1"), null);
});

test("MES · el mapeo de mayúsculas de Unicode no traduce glifos fuera del mapa", () => {
  assert.equal(mesPorHomoglifos("D\u0131c"), null, "la `ı` sin punto no es la `I` de `Dic`");
  assert.equal(mesPorHomoglifos("\u017Fep"), null, "la `ſ` larga no es la `S` de `Sep`");
  assert.equal(parseFechaSantanderCredito("15-D\u0131c-2026"), null);
  assert.equal(mesPorHomoglifos("Ju1"), "JUL");
  assert.equal(mesPorHomoglifos("D1c"), "DIC");
  assert.equal(mesPorHomoglifos("A6O"), "AGO");
  assert.equal(mesPorHomoglifos("\u0410br"), "ABR", "la `А` cirílica sigue declarada");
  assert.equal(mesPorHomoglifos("\u043Cay"), "MAY", "la `м` cirílica sigue declarada");
});

test("MES · BARRIDO: todo daño que el mapa describe sobre los doce meses resuelve a ESE mes y a ningún otro", () => {
  // Para cada mes, cada subconjunto de posiciones, y cada glifo declarado para la letra de esa
  // posición: el resultado es el mes original. Si una letra nueva volviera ambiguo algún mes,
  // esto se pone rojo antes de que un estado real lo descubra.
  const glifosDe = {};
  for (const [glifo, letras] of Object.entries(HOMOGLIFOS_MES_SANTANDER_CREDITO)) {
    for (const l of letras) (glifosDe[l] ??= []).push(glifo);
  }
  let casos = 0;
  for (const mes of MESES) {
    for (const forma of [mes, mes[0] + mes.slice(1).toLowerCase()]) {
      let variantes = [""];
      for (const c of forma) {
        const glifos = glifosDe[c.toUpperCase()] ?? [];
        variantes = variantes.flatMap((p) => [p + c, ...glifos.map((g) => p + g)]);
      }
      for (const v of variantes) {
        casos++;
        assert.equal(mesPorHomoglifos(v), mes, `${JSON.stringify(v)} → ${mes}`);
      }
    }
  }
  assert.ok(casos > 24, `el barrido no es vacuo (${casos} casos)`);
});

test("MES · el mapa es CERRADO y cada glifo declara una lista congelada", () => {
  assert.ok(Object.isFrozen(HOMOGLIFOS_MES_SANTANDER_CREDITO));
  for (const letras of Object.values(HOMOGLIFOS_MES_SANTANDER_CREDITO)) {
    assert.ok(Array.isArray(letras) && Object.isFrozen(letras) && letras.length > 0);
  }
  assert.deepEqual([...HOMOGLIFOS_MES_SANTANDER_CREDITO["1"]].sort(), ["I", "L"], "medido: Dic y Jul");
});

// ─── una sola definición de fecha para el perfil ──────────────────────────────

test("MES · el predicado y la descripción comparten la MISMA definición de fecha", () => {
  const fila = ["11-Ju1-2026", "12-Jul-2026", "TIENDA", "SINTETICA", "1,300.00"];
  assert.equal(perfil.esMovimiento(fila), true, "el perfil medido recupera la fila");
  assert.deepEqual(perfil.leerFecha(fila), { dia: 11, mes: 7, anio: 2026 });
  // la SEGUNDA fecha con el mismo daño tampoco se cuela en la descripción
  const segunda = ["11-Jul-2026", "12-Ju1-2026", "TIENDA", "SINTETICA", "1,300.00"];
  assert.equal(perfil.leerDescripcion(segunda), "TIENDA SINTETICA");
  // y una fila cuyo único texto del medio es una fecha dañada no tiene descripción
  assert.equal(perfil.esMovimiento(["11-Jul-2026", "12-Ju1-2026", "1,300.00"]), false);
});

test("MES · BBVA y HSBC no heredan el mapa", () => {
  const fila = ["11-Ju1-2026", "12-Jul-2026", "TIENDA", "SINTETICA", "1,300.00"];
  assert.equal(PERFILES.bbva.esMovimiento(fila), false);
  assert.equal(PERFILES.hsbc.esMovimiento(fila), false);
});
