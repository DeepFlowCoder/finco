// raya-pegada.test — SPEC-F2§B11-RAYA: el lector de `santander-crédito` quita el glifo con que el
// motor leyó la RAYA vertical de la tabla PEGADA al importe, y SÓLO cuando la capa vectorial del
// propio PDF dibuja esa raya debajo del glifo.
//
// Material 100% SINTÉTICO: `estado-santander-credito-raya-pegada.xhtml` tiene la forma medida en
// un mes real (tabla titular → tabla adicional de UNA fila → tabla adicional de VARIAS filas), con
// cifras, comercios y números de tarjeta inventados. Ni un documento ni un monto real.
//
// EL CAMINO DE LAS RAYAS ES EL DE VERDAD: el fixture se convierte a PDF con `fixture-a-pdf` (que
// dibuja sus `<rule>` como trazos de la capa vectorial) y esos BYTES se le dan a `rayasDelPdf`,
// igual que `geometria-tabla.test.mjs`. Un convertidor de `<rule>` a rayas escrito acá sería una
// segunda definición del formato.
//
// LO QUE ESTE ARCHIVO TIENE QUE PODER PONER ROJO:
//   · que las dos filas vuelvan a perderse (el defecto: ANTES de la reparación el mes descuadra
//     con `cargos` corto, que es la firma exacta del caso real);
//   · que el glifo se quite SIN la raya debajo (la reparación por forma de texto, que este repo
//     rechaza: repara el caso fácil y miente en el difícil sin poder distinguirlos);
//   · que se quite un glifo fuera de la lista cerrada, o un DÍGITO;
//   · que la reparación toque una fila que hoy ya se captura;
//   · que el sondeo y el extractor dejen de contar las mismas candidatas.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, PERFILES, extraerMovimientos, cierreSobreRaya, GLIFOS_DE_RAYA, agruparFilas,
} from "./pdf-estado.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { estadoDeLectura } from "./reforzar-lectura.mjs";
import { sondearEstado, lineasDeSondeo } from "./sondeo-credito.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const NOMBRE = "estado-santander-credito-raya-pegada.xhtml";
const FUENTE = readFileSync(join(FIX, NOMBRE), "utf8");
const perfil = PERFILES["santander-crédito"];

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

const lectura = (pgs) => estadoDeLectura(pgs, perfil, "2026-01");
const descripciones = (e) => e.extraccion.filas.map((f) => f.descripcion);

// ─── el defecto y su cura ────────────────────────────────────────────────────

test("RAYA · con la raya debajo del glifo, las DOS filas vuelven y el mes CUADRA EXACTO por los dos lados", () => {
  const e = lectura(conRayas());
  assert.equal(e.extraccion.ok, true);
  assert.equal(e.extraccion.meta.cierres_sobre_raya, 2, "dos filas reparadas, y se CUENTAN");
  assert.equal(e.extraccion.filas.length, 7);
  assert.equal(e.verificacion.ok, true, "cuadra exacto");
  assert.equal(e.verificacion.direccion, "cuadra");
  assert.deepEqual([e.lados.cargos, e.lados.pagos], ["cuadra", "cuadra"]);
  // la ÚLTIMA fila de la tabla titular y la ÚNICA de la adicional de una fila
  const ultimaTitular = e.extraccion.filas.find((f) => f.descripcion === "TIENDA SINTETICA CUATRO");
  const unicaAdicional = e.extraccion.filas.find((f) => f.descripcion === "FARMACIA SINTETICA");
  assert.ok(ultimaTitular && unicaAdicional, "las dos filas son candidatas");
  assert.equal(ultimaTitular.monto_centavos, -130000, "el importe es el impreso, como CARGO");
  assert.equal(unicaAdicional.monto_centavos, -45000);
  for (const d of descripciones(e)) assert.ok(!/[\/|]/.test(d), `el glifo no se cuela en la descripción: ${d}`);
});

test("RAYA · ANTES de la reparación es la firma del caso real: dos filas fuera, `cargos` FALTA y `pagos` CUADRA", () => {
  // El mismo documento SIN capa vectorial: no hay evidencia, no se repara nada, y el lector se
  // comporta EXACTAMENTE como antes de este carril — que es como se comportaba con el real.
  const e = lectura(parsePaginas(FUENTE));
  assert.equal(e.extraccion.meta.cierres_sobre_raya, 0, "el mecanismo corrió y no halló evidencia");
  assert.equal(e.extraccion.filas.length, 5);
  assert.equal(e.verificacion.ok, false);
  assert.deepEqual([e.lados.cargos, e.lados.pagos], ["falta", "cuadra"]);
  assert.deepEqual(e.extraccion.omitidas.map((o) => o.motivo), ["fuera-del-detalle-cuadrable", "fuera-del-detalle-cuadrable"],
    "las dos filas perdidas NO están en omitidas: se perdían en silencio (sólo la sección a meses se omite)");
  assert.equal(e.extraccion.perdidas.length, 0, "…ni en perdidas");
});

test("RAYA · la tabla adicional de VARIAS filas (la que sí entraba) se lee IGUAL con y sin la reparación", () => {
  // El control: la reparación no puede tocar una fila que ya se captura. Las filas del documento
  // limpio (sin el glifo) y las del documento reparado tienen que ser la MISMA lectura, fila por fila.
  const limpio = FUENTE.replace(">1,300.00/<", ">1,300.00<").replace(">450.00/<", ">450.00<");
  const proy = (e) => e.extraccion.filas.map((f) => [f.fecha, f.monto_centavos, f.descripcion]);
  const reparado = lectura(conRayas());
  const sinGlifo = lectura(conRayas(limpio));
  assert.equal(sinGlifo.extraccion.meta.cierres_sobre_raya, 0, "sin glifo no hay nada que reparar");
  assert.deepEqual(proy(reparado), proy(sinGlifo));
});

// ─── la evidencia es del DOCUMENTO, no de la forma del texto ─────────────────

test("RAYA · sin la raya DEBAJO del glifo no se repara: un `/` al final de un importe no basta", () => {
  // La caja del importe cierra ANTES de la raya (580 < 583.7): el glifo existe, la raya existe, y
  // no coinciden. Quitarlo sería la reparación por forma de texto.
  const lejos = FUENTE.replace(/xMax="585\.600000"/g, 'xMax="579.000000"');
  const e = lectura(conRayas(lejos));
  assert.equal(e.extraccion.meta.cierres_sobre_raya, 0);
  assert.equal(e.extraccion.filas.length, 5, "las dos filas siguen fuera");
});

test("RAYA · una raya HORIZONTAL no es evidencia, ni una vertical que no cubre la altura de la palabra", () => {
  const fila = [
    { x: 48, x2: 109.6, y: 126, texto: "11-ENE-2026" },
    { x: 110, x2: 171.6, y: 126, texto: "12-ENE-2026" },
    { x: 180, x2: 213.6, y: 126, texto: "TIENDA" },
    { x: 535.2, x2: 585.6, y: 126, texto: "1,300.00/" },
  ];
  const esMovimiento = (t) => perfil.esMovimiento(t);
  const vertical = { x: 583.7, x2: 584.3, y: 82, y2: 138, orientacion: "vertical" };
  assert.equal(cierreSobreRaya(fila, [vertical], { esMovimiento })?.ok, true, "control: con la vertical SÍ");
  assert.equal(cierreSobreRaya(fila, [{ ...vertical, orientacion: "horizontal" }], { esMovimiento }), null);
  assert.equal(cierreSobreRaya(fila, [{ ...vertical, y: 140, y2: 200 }], { esMovimiento }), null, "debajo de la palabra");
  assert.equal(cierreSobreRaya(fila, [{ ...vertical, y: 20, y2: 120 }], { esMovimiento }), null, "termina arriba");
  // una vertical en el MEDIO del importe no es la ranura del último carácter
  assert.equal(cierreSobreRaya(fila, [{ ...vertical, x: 550, x2: 550.6 }], { esMovimiento }), null);
  assert.equal(cierreSobreRaya(fila, [], { esMovimiento }), null, "sin rayas: ciego no es verde");
  assert.equal(cierreSobreRaya(fila, undefined, { esMovimiento }), null);
});

test("RAYA · la lista de glifos es CERRADA: otro carácter, o un DÍGITO, no se quita", () => {
  assert.deepEqual([...GLIFOS_DE_RAYA], ["/", "|"]);
  assert.ok(Object.isFrozen(GLIFOS_DE_RAYA));
  for (const otro of ["l", "I", "]", "1", "7"]) {
    const e = lectura(conRayas(FUENTE.replace(">1,300.00/<", `>1,300.00${otro}<`).replace(">450.00/<", `>450.00${otro}<`)));
    assert.equal(e.extraccion.meta.cierres_sobre_raya, 0, `el glifo '${otro}' no se quita`);
    assert.equal(e.extraccion.filas.length, 5, `con '${otro}' las filas siguen fuera`);
  }
  // `|` sí es de la lista (tesseract lee así las rayas verticales de esta misma tabla)
  const conBarra = lectura(conRayas(FUENTE.replace(">1,300.00/<", ">1,300.00|<").replace(">450.00/<", ">450.00|<")));
  assert.equal(conBarra.extraccion.meta.cierres_sobre_raya, 2);
  assert.equal(conBarra.verificacion.ok, true);
});

test("RAYA · si el glifo REEMPLAZÓ un dígito, lo que queda no es importe y la fila sigue fuera (no se inventa)", () => {
  const e = lectura(conRayas(FUENTE.replace(">1,300.00/<", ">1,300.0/<")));
  assert.equal(e.extraccion.meta.cierres_sobre_raya, 1, "sólo la otra fila se repara");
  assert.ok(!descripciones(e).includes("TIENDA SINTETICA CUATRO"), "la fila del dígito perdido sigue fuera");
  assert.equal(e.verificacion.ok, false, "y el CUADRE lo dice");
});

test("RAYA · una fila que YA es movimiento no pasa por la reparación, aunque tenga una raya encima", () => {
  const pgs = conRayas();
  const filas = agruparFilas(pgs[1].palabras);
  const buena = filas.find((f) => f.some((w) => w.texto === "TIENDA") && f.some((w) => w.texto === "UNO"));
  assert.ok(perfil.esMovimiento(buena.map((w) => w.texto)), "control: la fila ya es candidata");
  const conRayaEncima = [{ x: 0, x2: 612, y: 0, y2: 792, orientacion: "vertical" }];
  assert.equal(cierreSobreRaya(buena, conRayaEncima, { esMovimiento: (t) => perfil.esMovimiento(t) }), null);
  // EL GUARD CARGA PESO aunque con el predicado de hoy sea inobservable: una fila que cierra con
  // un glifo de la lista nunca es un movimiento para `santander-crédito`. El día que un predicado
  // ACEPTE esa fila —o que la lista gane un glifo que puede ser parte de un importe, como el `-`
  // final de un crédito— la reparación no puede reescribirla. Se mide con un predicado que acepta
  // todo: con el guard no se toca; sin él, se le borraría un carácter a una fila que ya entraba.
  const pegada = [
    { x: 48, x2: 109.6, y: 126, texto: "11-ENE-2026" },
    { x: 180, x2: 213.6, y: 126, texto: "TIENDA" },
    { x: 552.4, x2: 585.6, y: 126, texto: "1,300.00/" },
  ];
  const vertical = [{ x: 583.7, x2: 584.3, y: 82, y2: 138, orientacion: "vertical" }];
  assert.equal(cierreSobreRaya(pegada, vertical, { esMovimiento: () => true }), null,
    "si el predicado ya acepta la fila, la reparación no la toca");
});

test("RAYA · LISTA CERRADA: sólo `santander-crédito` declara el hook, y otro perfil no gana las filas", () => {
  const declaran = Object.entries(PERFILES).filter(([, p]) => typeof p.repararCierre === "function").map(([k]) => k);
  assert.deepEqual(declaran, ["santander-crédito"]);
  const r = extraerMovimientos(conRayas(), { periodo: "2026-01", perfil: PERFILES.bbva });
  assert.ok(!(r.filas || []).some((f) => /CUATRO|FARMACIA/.test(f.descripcion)), "bbva no gana las filas");
  assert.equal(r.meta.cierres_sobre_raya, undefined, "y no anuncia un mecanismo que no tiene");
});

// ─── el sondeo mira el mismo documento que el extractor ──────────────────────

test("RAYA · el SONDEO repara con el MISMO hook: el cruce de candidatas coincide y la reparación se dice", () => {
  const c = sondearEstado(conRayas(), { perfil });
  assert.equal(c.cruce.coincide, true, `extractor=${c.cruce.candidatas_extractor} sondeo=${c.cruce.candidatas_sondeo}`);
  assert.equal(c.cierres_sobre_raya, 2);
  assert.equal(c.cuadre.ok, true);
  assert.ok(lineasDeSondeo(c, "x").some((l) => l.includes("RAYA de la tabla pegada al importe") && l.includes("=2")));
  const sin = sondearEstado(parsePaginas(FUENTE), { perfil });
  assert.equal(sin.cruce.coincide, true);
  assert.equal(sin.cierres_sobre_raya, 0);
  assert.ok(!lineasDeSondeo(sin, "x").some((l) => l.includes("RAYA de la tabla")), "con cero no agrega ruido");
});

// ─── el CLI lo dice, en los dos caminos ──────────────────────────────────────

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Corre el CLI REAL en `--dry-run` sobre el fixture convertido a PDF; devuelve stdout+stderr. */
function ingerirPorCli(fuente) {
  const dir = mkdtempSync(join(tmpdir(), "raya-pegada-cli-"));
  try {
    const pdf = join(dir, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(fuente)));
    const r = spawnSync(process.execPath, [
      "scripts/ingesta-pdf.mjs", "--file", pdf, "--institucion", "santander/Fiesta Rewards",
      "--periodo", "2026-01", "--db", join(dir, "descarte.sqlite"), "--dry-run",
    ], { cwd: RAIZ, encoding: "utf8" });
    return `${r.stdout}${r.stderr}`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ANUNCIO_CON_FILAS = "raya de la tabla pegada al importe: 2 fila(s)";
const ANUNCIO_CERO = "raya de la tabla pegada al importe: 0 filas";

test("RAYA · CLI, camino de ÉXITO: anuncia las dos filas reparadas y el mes CUADRA", () => {
  const salida = ingerirPorCli(FUENTE);
  assert.ok(salida.includes(ANUNCIO_CON_FILAS), salida);
  assert.ok(salida.includes("verificarContraTotales: OK — CUADRA"), salida);
});

test("RAYA · CLI: sin glifo DICE el cero (el hook existe y corrió)", () => {
  const limpio = FUENTE.replace(">1,300.00/<", ">1,300.00<").replace(">450.00/<", ">450.00<");
  const salida = ingerirPorCli(limpio);
  assert.ok(salida.includes(ANUNCIO_CERO), salida);
  assert.ok(!salida.includes(ANUNCIO_CON_FILAS), salida);
});

test("RAYA · CLI, camino de RECHAZO: un documento sin detalle se rechaza y el cero se dice igual", () => {
  const corte = FUENTE.indexOf("</page>") + "</page>".length;
  const soloPortada = `${FUENTE.slice(0, corte)}\n</body>\n</html>\n`;
  const salida = ingerirPorCli(soloPortada);
  assert.ok(salida.includes("sin-movimientos-reconocidos"), salida);
  assert.ok(salida.includes(ANUNCIO_CERO), salida);
});
