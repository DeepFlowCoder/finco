// Tests del DETALLE DECLARADO VACÍO de `santander-débito` (SPEC-F2§SD2). Material 100%
// SINTÉTICO: `estado-santander-debito-detalle-vacio.xhtml` y variantes fabricadas acá, cada una
// con su control de que el cambio ocurrió de verdad.
//
// QUÉ SE PRUEBA, y en qué orden lo lee quien llegue: el contrato de §6.3 del informe
// `finanzas-corriente-2026-03-sin-movimientos`, condición por condición.
//   1. el hook es de LISTA CERRADA y se consulta SÓLO sin filas crudas (un mes con filas no se
//      entera de que existe);
//   2. la TABLA lo declara: el encabezado que calibra va seguido INMEDIATAMENTE de su pie, el pie
//      trae dos importes en cero bajo DEPÓSITO y RETIRO, y entre los dos no hay ni un renglón;
//   3. el BLOQUE de la cuenta lo confirma: verificable, el PRIMERO del documento, depósitos y
//      retiros en cero, su ecuación EXACTA, y LIGADO a la tabla (saldo inicial == apertura);
//   4. el motivo propio viaja en `meta` y el CLI lo anuncia — en el éxito y en el rechazo;
//   5. corriente abajo: el estado se registra con CERO filas y la aserción se persiste, y E1/E2
//      de ese mes quedan `no-evaluable` (la decisión conservadora, explicada en el recibo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES,
  columnasSantanderDebito, limiteDetalleSantanderDebito, detalleDeclaradoVacioSantanderDebito,
  DETALLE_DECLARADO_VACIO, glosaDeDetalleVacio,
} from "./pdf-estado.mjs";
import { ladosDelSubChequeo, subChequeoComposicion } from "./movimientos-composicion.mjs";
import { veredictoIngesta } from "./veredicto-explicable.mjs";
import { evaluarAserciones, precondicionCongelar } from "./aserciones.mjs";
import { reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";
import { openLedger, leerAserciones, movimientosPorEstado } from "./ledger.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");
const XHTML = readFileSync(join(FIX, "estado-santander-debito-detalle-vacio.xhtml"), "utf8");
const debito = () => PERFILES["santander-débito"];
const PERIODO = "2026-03";
const extraer = (xhtml, perfil = debito()) => extraerMovimientos(parsePaginas(xhtml), { periodo: PERIODO, perfil });

/** Reemplaza UNA palabra por su caja exacta; el control asegura que el reemplazo ocurrió. */
function cambiar(xhtml, de, a) {
  assert.ok(xhtml.includes(de), `control: la variante encontró lo que cambia (${de.slice(0, 70)}…)`);
  const out = xhtml.replace(de, a);
  assert.notEqual(out, xhtml, "control: la variante es distinta de la fixture");
  return out;
}
const palabra = (x0, y0, x1, y1, texto) =>
  `<word xMin="${x0.toFixed(6)}" yMin="${y0.toFixed(6)}" xMax="${x1.toFixed(6)}" yMax="${y1.toFixed(6)}">${texto}</word>`;
// Las cajas de la fixture que las variantes tocan, escritas UNA vez.
const PIE_T1_RETIRO = palabra(477.6, 178, 500, 187, "0.00");
const P1_DEPOSITOS = palabra(507.6, 105, 530, 114, "0.00");
const P1_RETIROS = palabra(507.6, 120, 530, 129, "0.00");
const P1_SALDO_INICIAL = palabra(483.6, 90, 534, 99, "10,000.00");
const P1_SALDO_FINAL = palabra(483.6, 135, 534, 144, "10,000.00");
const APERTURA_T1 = palabra(529.6, 146, 580, 155, "10,000.00");
const P2_FONDO_INICIAL = palabra(511.6, 60, 534, 69, "0.00");
const P2_FONDO_FINAL = palabra(511.6, 105, 534, 114, "0.00");
const P2_FONDO_DEPOSITOS = palabra(511.6, 75, 534, 84, "0.00");

/** La lectura MEDIDA a dpi default: el importe de DEPÓSITOS de los DOS bloques sale ilegible. */
function bloquesIlegibles(xhtml) {
  const x = cambiar(xhtml, P1_DEPOSITOS, palabra(507.6, 105, 530, 114, "0.0O"));
  return cambiar(x, P2_FONDO_DEPOSITOS, palabra(511.6, 75, 534, 84, "0.0O"));
}

/** Saca de la PÁGINA 1 todas las palabras de una fila (por su `yMin`). */
function sinFilaP1(xhtml, yMin) {
  const [p1, ...resto] = xhtml.split("</page>");
  const re = new RegExp(`    <word [^\\n]*yMin="${yMin.toFixed(6)}"[^\\n]*\\n`, "g");
  const p1b = p1.replace(re, "");
  assert.notEqual(p1b, p1, `control: la fila y=${yMin} de la página 1 existía y se quitó`);
  return [p1b, ...resto].join("</page>");
}

/** Inserta palabras en la PÁGINA 2, antes de su cierre. */
function enP2(xhtml, ...palabras) {
  const partes = xhtml.split("</page>");
  assert.equal(partes.length, 3, "control: la fixture tiene dos páginas");
  partes[1] = `${partes[1]}  ${palabras.join("\n    ")}\n  `;
  return partes.join("</page>");
}

// ── 1 · EL CASO QUE ESTO EXISTE PARA REGISTRAR ──────────────────────────────────────────────

test("§VACIO-1 — la tabla vacía DECLARADA entra: cero filas, sin error, con su motivo propio y sus refs", () => {
  const r = extraer(XHTML);
  assert.equal(r.ok, true, JSON.stringify(r.errores));
  assert.deepEqual(r.filas, []);
  assert.deepEqual(r.errores, []);
  assert.equal(r.meta.detalle_vacio?.motivo, DETALLE_DECLARADO_VACIO);
  assert.equal(DETALLE_DECLARADO_VACIO, "detalle-declarado-vacio");
  // Las refs son MAQUETACIÓN (leak-safe) y dicen DÓNDE lo declaró el documento.
  assert.equal(r.meta.detalle_vacio.encabezado, "p2:7");
  assert.equal(r.meta.detalle_vacio.pie, "p2:8");
  assert.equal(r.meta.detalle_vacio.apertura, "p2:6");
  assert.equal(r.meta.detalle_vacio.bloque_pagina, 1);
  // El renglón del TERCER producto sigue yendo al cajón, como en el documento real.
  assert.equal(r.meta.candidatas, 1);
  assert.deepEqual(r.omitidas.map((o) => o.motivo), ["fuera-del-detalle-cuadrable"]);
  assert.equal(r.fueraDelDetalle.length, 1);
  assert.equal(r.meta.conteo_consistente, true, "0 filas + 1 omitida === 1 candidata");
  assert.notEqual(r.meta.regla_de_fecha, undefined, "el CLI imprime la regla de fecha: no puede salir `undefined`");
});

test("§VACIO-2 — corriente abajo, el MISMO juez de siempre acepta el mes: cuadre exacto, los dos lados, §B10 ok", () => {
  const pgs = parsePaginas(XHTML);
  const r = extraerMovimientos(pgs, { periodo: PERIODO, perfil: debito() });
  const tot = extraerTotales(pgs, debito());
  assert.equal(tot.verificable, true);
  assert.equal(tot.pagos, 0);
  assert.equal(tot.cargos, 0);
  assert.equal(tot.saldo_anterior, tot.saldo_cierre);
  const ver = verificarContraTotales(r.filas, tot, 0);
  assert.equal(ver.ok, true);
  assert.equal(ver.n, 0);
  assert.equal(ladosDelSubChequeo(subChequeoComposicion(r.filas, tot)).ok, true);
  assert.equal(veredictoIngesta({ totales: tot, verif: ver, diagnostico: null, convencion: "activo", perfil: "santander-débito" }).veredicto, "ok");
});

// ── 2 · LA TABLA TIENE QUE DECLARARLO ───────────────────────────────────────────────────────

test("§VACIO-3 — CONTROL de la forma: encabezado y pie ADYACENTES, el pie es el de la tabla que calibró", () => {
  const pgs = parsePaginas(XHTML);
  const enc = columnasSantanderDebito(pgs);
  const pie = limiteDetalleSantanderDebito(pgs);
  assert.equal(enc.ok, true);
  assert.equal(pie.pagina, enc.pagina);
  assert.equal(pie.fila, enc.fila + 1, "si esto no valiera, §VACIO-1 no estaría midiendo la forma real");
});

test("§VACIO-4 — un pie que NO declara cero se rechaza aunque el bloque diga cero", () => {
  const r = extraer(cambiar(XHTML, PIE_T1_RETIRO, palabra(472.6, 178, 500, 187, "500.00")));
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores.map((e) => e.motivo), ["sin-movimientos-reconocidos"], "el rechazo de siempre, intacto");
  assert.equal(r.meta.detalle_vacio?.motivo, "pie-no-declara-cero");
});

test("§VACIO-5 — un pie con UN solo importe, o con los dos en la misma columna, tampoco declara cero", () => {
  const uno = extraer(cambiar(XHTML, PIE_T1_RETIRO, ""));
  assert.equal(uno.ok, false);
  assert.equal(uno.meta.detalle_vacio?.motivo, "pie-no-declara-cero");
  const misma = extraer(cambiar(XHTML, PIE_T1_RETIRO, palabra(410, 178, 432.4, 187, "0.00")));
  assert.equal(misma.ok, false);
  assert.equal(misma.meta.detalle_vacio?.motivo, "pie-no-declara-cero", "dos ceros bajo DEPÓSITO no dicen nada del RETIRO");
  const tres = extraer(enP2(XHTML, palabra(529.6, 178, 580, 187, "10,000.00")));
  assert.equal(tres.ok, false);
  assert.equal(tres.meta.detalle_vacio?.motivo, "pie-no-declara-cero", "un pie con un TERCER importe no es el pie cero/cero");
});

test("§VACIO-6 — un renglón ENTRE el encabezado y el pie (aunque no sea candidato) rechaza: la tabla no está vacía", () => {
  // Un movimiento cuya FECHA el OCR dañó (`O3` por `03`): no es candidato, así que el extractor no
  // lo ve — y es exactamente el renglón que este guard existe para no tragarse en silencio.
  const conRenglon = enP2(XHTML,
    palabra(48, 170, 109.6, 179, "O3-MAR-2026"), palabra(115, 170, 154.2, 179, "1000001"),
    palabra(175, 170, 197.4, 179, "PAGO"), palabra(455.2, 170, 500, 179, "1,200.00"));
  const r = extraer(conRenglon);
  assert.equal(r.meta.candidatas, 1, "control: el renglón dañado NO es candidato");
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "renglones-entre-encabezado-y-pie");
});

test("§VACIO-6b — una tabla SIN pie que la cierre no declara nada: se rechaza (`pie-no-hallado`)", () => {
  // Sin ningún `TOTAL` después del encabezado (y sin el renglón del tercer producto, que sin pie
  // entraría al alcance como candidata), el documento no dijo dónde acaba la tabla.
  const sinPies = XHTML
    .replace(/    <word [^\n]*>TOTAL<\/word>\n(    <word [^\n]*>[\d,.]+<\/word>\n)*/g, "")
    .replace(/    <word [^\n]*yMin="312\.000000"[^\n]*\n/g, "");
  assert.ok(!/>TOTAL</.test(sinPies) && !sinPies.includes("28-FEB-2026"), "control: se quitaron los pies y el renglón");
  assert.equal(limiteDetalleSantanderDebito(parsePaginas(sinPies)), null, "control: no hay pie que cierre la tabla");
  const r = extraer(sinPies);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "pie-no-hallado");
});

test("§VACIO-7 — un encabezado que trae un IMPORTE pegado no es un encabezado limpio: se rechaza", () => {
  const r = extraer(enP2(XHTML, palabra(455.2, 162, 500, 171, "1,200.00")));
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "encabezado-con-importe");
});

test("§VACIO-8 — una candidata que se OMITIÓ dentro del alcance (no al cajón) rechaza: hubo un movimiento sin leer", () => {
  const r = extraer(enP2(XHTML,
    palabra(48, 122, 109.6, 128, "05-MAR-2026"), palabra(115, 122, 154.2, 128, "1000009"),
    palabra(175, 122, 213.6, 128, "AJUSTE"), palabra(529.6, 122, 580, 128, "9,999.00")));
  assert.ok(r.omitidas.some((o) => o.motivo === "importe-no-parseable"), "control: la candidata se omitió por su importe");
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "candidata-sin-leer");
});

test("§VACIO-9 — una fila que ABRE un movimiento y no se pudo reunir rechaza (se mide sobre la función)", () => {
  const pgs = parsePaginas(XHTML);
  const cols = columnasSantanderDebito(pgs);
  const limite = limiteDetalleSantanderDebito(pgs);
  const base = { cols, limite, omitidas: [{ fila: "p2:15", motivo: "fuera-del-detalle-cuadrable" }], perdidas: [] };
  assert.equal(detalleDeclaradoVacioSantanderDebito(pgs, { ...base, meta: { filas_partidas_sin_reunir: 0 } }).ok, true, "control");
  const v = detalleDeclaradoVacioSantanderDebito(pgs, { ...base, meta: { filas_partidas_sin_reunir: 1 } });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "fila-partida-sin-reunir");
  const p = detalleDeclaradoVacioSantanderDebito(pgs, { ...base, perdidas: [{ ref: "p2:3" }], meta: {} });
  assert.equal(p.motivo, "candidata-sin-leer", "una fila PERDIDA es un movimiento sin leer");
});

// ── 3 · EL BLOQUE DE LA CUENTA TIENE QUE CONFIRMARLO, Y SER EL DE LA CUENTA ─────────────────

test("§VACIO-10 — un bloque que NO forma (el importe de DEPÓSITOS ilegible, la lectura a dpi default) rechaza", () => {
  const r = extraer(bloquesIlegibles(XHTML));
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-verificable");
  assert.equal(r.meta.detalle_vacio?.bloque_motivo, "importe-del-bloque-ilegible", "el porqué del bloque viaja (leak-safe)");
});

test("§VACIO-11 — un bloque con movimiento que se COMPENSA (depósitos = retiros ≠ 0) rechaza aunque el pie diga cero", () => {
  let x = cambiar(XHTML, P1_DEPOSITOS, palabra(495.6, 105, 530, 114, "500.00"));
  x = cambiar(x, P1_RETIROS, palabra(495.6, 120, 530, 129, "500.00"));
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.verificable, true, "control: el bloque forma y su ecuación cierra");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-con-movimiento");
});

test("§VACIO-12 — un bloque con la ECUACIÓN ROTA rechaza aunque esté ligado a la tabla (el pase 1 no la exige)", () => {
  // El saldo FINAL mal leído: inicial == apertura (ligado), depósitos y retiros en cero, y aun así
  // inicial ≠ final. El pase 1 del localizador lo da por verificable; acá no pasa.
  const x = cambiar(XHTML, P1_SALDO_FINAL, palabra(483.6, 135, 534, 144, "10,500.00"));
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.verificable, true, "control: el pase 1 lo da por verificable");
  assert.equal(tot.saldo_anterior, 1_000_000, "control: el inicial sigue ligado a la apertura");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-sin-ecuacion");
});

test("§VACIO-13 — la forma MEDIDA de tesseract a 600 dpi (el saldo INICIAL mal leído) se rechaza", () => {
  // Medido sobre el estado real: dep == 0, ret == 0, inicial ≠ final, la apertura casa con el
  // final y NO con el inicial. La ecuación lo caza primero; la ligadura lo cazaría también.
  const x = cambiar(XHTML, P1_SALDO_INICIAL, palabra(483.6, 90, 534, 99, "18,000.00"));
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-sin-ecuacion");
});

test("§VACIO-14 — un bloque NO LIGADO a la tabla (inicial ≠ apertura) rechaza aunque su ecuación cierre", () => {
  const x = cambiar(XHTML, APERTURA_T1, palabra(529.6, 146, 580, 155, "9,000.00"));
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-ligado-a-la-tabla");
});

test("§VACIO-15 — sin la APERTURA de la tabla no hay contra qué ligar el bloque: se rechaza", () => {
  const sinApertura = XHTML.replace(/    <word [^\n]*yMin="146\.000000"[^\n]*\n/g, "");
  assert.ok(!sinApertura.includes(APERTURA_T1), "control: la apertura de T1 se quitó");
  const r = extraer(sinApertura);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "apertura-no-hallada");
  // Y una apertura que otro `TOTAL` ya cerró no habla de esta tabla: la búsqueda se para en el pie.
  const cerrada = enP2(sinApertura,
    palabra(48, 121, 76, 127, "SALDO"), palabra(81, 121, 109, 127, "FINAL"), palabra(114, 121, 130.8, 127, "DEL"),
    palabra(135.8, 121, 175, 127, "PERIODO"), palabra(180, 121, 224.8, 127, "ANTERIOR"), palabra(529.6, 121, 580, 127, "10,000.00"),
    palabra(48, 146, 76, 155, "TOTAL"), palabra(529.6, 146, 580, 155, "9,999.00"));
  assert.equal(extraer(cerrada).meta.detalle_vacio?.motivo, "apertura-no-hallada");
  // Control: sin ese `TOTAL` de en medio, la apertura de más arriba SÍ liga (si no, lo de arriba no mediría nada).
  const abierta = enP2(sinApertura,
    palabra(48, 121, 76, 127, "SALDO"), palabra(81, 121, 109, 127, "FINAL"), palabra(114, 121, 130.8, 127, "DEL"),
    palabra(135.8, 121, 175, 127, "PERIODO"), palabra(180, 121, 224.8, 127, "ANTERIOR"), palabra(529.6, 121, 580, 127, "10,000.00"));
  assert.equal(extraer(abierta).ok, true);
});

test("§VACIO-16 — la forma MEDIDA bajo Vision: el bloque de la cuenta no forma y el localizador toma el del OTRO producto", () => {
  // El importe de RETIROS de la página 1 no cae en su banda ⇒ el bloque de la cuenta no forma ⇒
  // el localizador sigue a la página 2 y forma el del segundo producto, en cero y con su ecuación
  // cerrando. Sin estos guards, el mes entraría con el saldo de OTRO producto.
  const x = cambiar(XHTML, P1_RETIROS, "");
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.verificable, true, "control: SÍ forma un bloque…");
  assert.equal(tot.saldo_anterior, 0, "…y es el del otro producto");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-es-el-primero");
});

test("§VACIO-17 — el bloque del otro producto SIN rastro del de la cuenta: lo caza la LIGADURA", () => {
  // Las dos defensas son independientes: acá la página 1 no imprime ni una etiqueta del bloque,
  // así que el del otro producto ES el primero — y su inicial no es la apertura de la tabla.
  let x = XHTML;
  for (const y of [90, 105, 120, 135]) x = sinFilaP1(x, y);
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.saldo_anterior, 0, "control: el bloque elegido es el del otro producto");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-ligado-a-la-tabla");
});

test("§VACIO-18 — el bloque del otro producto con el MISMO saldo (coincidencia): lo caza que no es el PRIMERO", () => {
  // La ligadura no puede ver esto: el otro producto cierra en el mismo número que la apertura.
  // Lo que lo delata es que la página 1 SÍ imprime el bloque de la cuenta y no formó.
  let x = cambiar(XHTML, P1_RETIROS, "");
  x = cambiar(x, P2_FONDO_INICIAL, palabra(483.6, 60, 534, 69, "10,000.00"));
  x = cambiar(x, P2_FONDO_FINAL, palabra(483.6, 105, 534, 114, "10,000.00"));
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.saldo_anterior, 1_000_000, "control: el bloque ajeno coincide con la apertura");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-es-el-primero");
});

test("§VACIO-18b — el bloque del otro producto DEBAJO del de la cuenta, en la MISMA página: tampoco es el PRIMERO", () => {
  // La portada resume más de un producto: el de la cuenta (que no forma) y, más abajo en la misma
  // página 1 y en su propia columna, el de otro producto que sí forma y coincide con la apertura.
  // La ligadura no lo ve;
  // lo delata que arriba de él, en su página, ya estaba impreso el bloque de la cuenta.
  const partes = cambiar(XHTML, P1_RETIROS, "").split("</page>");
  assert.equal(partes.length, 3, "control: la fixture tiene dos páginas");
  partes[0] = `${partes[0]}  ${[
    palabra(400, 160, 428, 169, "SALDO"), palabra(433, 160, 472.2, 169, "INICIAL"), palabra(513.6, 160, 564, 169, "10,000.00"),
    palabra(400, 175, 405.6, 184, "+"), palabra(410.6, 175, 461, 184, "DEPÓSITOS"), palabra(537.6, 175, 560, 184, "0.00"),
    palabra(400, 190, 405.6, 199, "-"), palabra(410.6, 190, 449.8, 199, "RETIROS"), palabra(537.6, 190, 560, 199, "0.00"),
    palabra(400, 205, 405.6, 214, "="), palabra(410.6, 205, 438.6, 214, "SALDO"), palabra(443.6, 205, 471.6, 214, "FINAL"),
    palabra(513.6, 205, 564, 214, "10,000.00"),
  ].join("\n    ")}\n  `;
  const x = partes.join("</page>");
  const tot = extraerTotales(parsePaginas(x), debito());
  assert.equal(tot.verificable, true, "control: SÍ forma un bloque…");
  assert.equal(tot.saldo_anterior, 1_000_000, "…que coincide con la apertura, así que la ligadura no lo caza");
  const r = extraer(x);
  assert.equal(r.ok, false);
  assert.equal(r.meta.detalle_vacio?.motivo, "bloque-no-es-el-primero");
  // Control: la fixture base —con su bloque y los señuelos de prefijo arriba en la misma página— sigue entrando.
  assert.equal(extraer(XHTML).meta.detalle_vacio?.motivo, DETALLE_DECLARADO_VACIO);
});

// ── 1 (bis) · UN MES CON FILAS NO SE ENTERA ─────────────────────────────────────────────────

test("§VACIO-19 — un mes CON filas no consulta el hook: la extracción es idéntica con y sin él", () => {
  const sinHook = () => ({ ...debito(), detalleDeclaradoVacio: undefined });
  const espia = () => ({ ...debito(), detalleDeclaradoVacio() { throw new Error("consultado con filas"); } });
  for (const f of ["estado-santander-debito-sintetico.xhtml", "estado-santander-debito-dos-tablas.xhtml"]) {
    const pgs = parsePaginas(readFileSync(join(FIX, f), "utf8"));
    const con = extraerMovimientos(pgs, { periodo: "2026-01", perfil: espia() });
    const sin = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinHook() });
    assert.ok(con.filas.length > 0, `control: ${f} tiene filas`);
    assert.deepEqual(con, sin, f);
  }
});

test("§VACIO-20 — sin el hook, la fixture vacía sale como siempre: `sin-movimientos-reconocidos`", () => {
  const r = extraer(XHTML, { ...debito(), detalleDeclaradoVacio: undefined });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores.map((e) => e.motivo), ["sin-movimientos-reconocidos"]);
  assert.equal(r.meta.detalle_vacio, undefined, "sin hook no hay veredicto de detalle vacío que anunciar");
});

test("§VACIO-21 — LISTA CERRADA: `detalleDeclaradoVacio` lo declara `santander-débito` y NADIE más", () => {
  const con = Object.keys(PERFILES).filter((k) => typeof PERFILES[k].detalleDeclaradoVacio === "function");
  assert.deepEqual(con, ["santander-débito"]);
});

test("§VACIO-23 — cada negativa tiene glosa: un kebab suelto enseña a ignorar la línea", () => {
  for (const m of ["pie-no-hallado", "renglones-entre-encabezado-y-pie", "encabezado-con-importe", "pie-no-declara-cero",
    "candidata-sin-leer", "fila-partida-sin-reunir", "bloque-no-verificable", "bloque-no-es-el-primero",
    "bloque-con-movimiento", "bloque-sin-ecuacion", "apertura-no-hallada", "bloque-no-ligado-a-la-tabla",
    DETALLE_DECLARADO_VACIO]) {
    assert.ok(glosaDeDetalleVacio(m), m);
  }
});

// ── 3 (bis) · EL REFUERZO NO ABRE OTRA PUERTA ───────────────────────────────────────────────

test("§VACIO-24 — el refuerzo NO adopta la lectura que toma el bloque del otro producto: se conserva el rechazo", () => {
  const primera = parsePaginas(bloquesIlegibles(XHTML));
  const vision = parsePaginas(cambiar(XHTML, P1_RETIROS, ""));
  const sel = reforzarLecturaPorCuadre({ paginas: primera, refuerzo: vision, perfil: debito(), periodo: PERIODO });
  assert.equal(sel.disparo, "sin-movimientos", "control: la primera lectura SÍ dispara el refuerzo");
  assert.equal(sel.aplicado, false);
  assert.equal(sel.estado.extraccion.meta.detalle_vacio?.motivo, "bloque-no-es-el-primero");
});

// ── 4 · EL CLI LO ANUNCIA, Y 5 · CORRIENTE ABAJO ────────────────────────────────────────────

function correrCLI(xhtml, extra = []) {
  const tmp = mkdtempSync(join(tmpdir(), "santander-debito-detalle-vacio-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
    const db = join(tmp, "ledger.sqlite");
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "_cuentas/santander/corriente",
      "--perfil", "santander-débito", "--periodo", PERIODO, "--db", db, ...extra], { encoding: "utf8" });
    let ledger = null;
    if (!extra.includes("--dry-run") && r.status === 0) {
      const h = openLedger(db);
      try {
        ledger = {
          estados: h.prepare("SELECT institucion, periodo, filas FROM estado_cuenta").all().map((x) => ({ ...x })),
          transacciones: h.prepare("SELECT COUNT(*) AS n FROM transaccion").get().n,
          cajon: h.prepare("SELECT COUNT(*) AS n FROM movimiento_fuera_de_detalle").get().n,
          aserciones: leerAserciones(h),
          movimientos: movimientosPorEstado(h),
        };
      } finally { h.close(); }
    }
    return { status: r.status, salida: `${r.stdout}${r.stderr}`, ledger };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("§VACIO-25 — CLI --dry-run: extrae CERO movimientos, CUADRA, y ANUNCIA el motivo propio", () => {
  const { status, salida } = correrCLI(XHTML, ["--dry-run"]);
  assert.equal(status, 0, salida);
  assert.match(salida, /DRY-RUN — extraería 0 movimiento\(s\)/);
  assert.match(salida, /CUADRA \(0 movimientos\)/);
  assert.match(salida, /detalle declarado vacío: SÍ \[detalle-declarado-vacio\]/);
  assert.doesNotMatch(salida, /undefined/, "ni una clave sin valor en la salida");
});

test("§VACIO-26 — CLI: un rechazo del reconocedor se DICE con su motivo, junto al rechazo de siempre", () => {
  const { status, salida } = correrCLI(cambiar(XHTML, PIE_T1_RETIRO, palabra(472.6, 178, 500, 187, "500.00")), ["--dry-run"]);
  assert.equal(status, 1, salida);
  assert.match(salida, /RECHAZADO — 1 error\(es\): \[0:sin-movimientos-reconocidos\]/);
  assert.match(salida, /detalle declarado vacío: NO \[pie-no-declara-cero\]/);
});

test("§VACIO-27 — CLI ingesta REAL (base de descarte): el estado se registra con CERO filas y la aserción se persiste", () => {
  const { status, salida, ledger } = correrCLI(XHTML);
  assert.equal(status, 0, salida);
  assert.match(salida, /INGERIDO — institucion=_cuentas\/santander\/corriente periodo=2026-03 .*filas_nuevas=0 filas_estado=0/);
  assert.match(salida, /detalle declarado vacío: SÍ \[detalle-declarado-vacio\]/);
  assert.match(salida, /aserción de saldo persistida/);
  assert.deepEqual(ledger.estados, [{ institucion: "_cuentas/santander/corriente", periodo: PERIODO, filas: 0 }]);
  assert.equal(ledger.transacciones, 0);
  assert.equal(ledger.cajon, 1, "el renglón del tercer producto queda en el cajón, no se pierde");
  assert.equal(ledger.aserciones.length, 1);
  const a = ledger.aserciones[0];
  assert.equal(a.convencion, "activo");
  assert.equal(a.fuente, "documento");
  assert.equal(a.saldo_anterior_centavos, a.saldo_cierre_centavos);
  // E1/E2 del propio mes: `no-evaluable [sin-transacciones]` — la decisión conservadora (recibo).
  const [ev] = evaluarAserciones(ledger.aserciones, ledger.movimientos);
  assert.deepEqual(ev.E1, { estado: "no-evaluable", motivo: "sin-transacciones" });
  assert.deepEqual(ev.E2, { estado: "no-evaluable", motivo: "hueco-mes-anterior" });
});

test("§VACIO-28 — E1/E2 con n = 0: NO-EVALUABLE (jamás verde vacío); lo que se gana es la CADENA entre meses", () => {
  // Una cadena feb (con filas) → mar (detalle declarado vacío) → abr (con filas). Cifras inventadas.
  const I = "_cuentas/santander/corriente";
  const ase = (periodo, ini, fin) => ({ institucion: I, periodo, convencion: "activo", fuente: "documento",
    saldo_anterior_centavos: ini, saldo_cierre_centavos: fin, saldo_a_meses_centavos: null, veredicto_tipo: null });
  const feb = ase("2026-02", 800_000, 1_000_000);
  const mar = ase("2026-03", 1_000_000, 1_000_000);
  const abr = ase("2026-04", 1_000_000, 1_150_000);
  const mov = [
    { institucion: I, periodo: "2026-02", suma_centavos: 200_000, n: 3 },
    { institucion: I, periodo: "2026-03", suma_centavos: 0, n: 0 },
    { institucion: I, periodo: "2026-04", suma_centavos: 150_000, n: 2 },
  ];
  const ev = Object.fromEntries(evaluarAserciones([feb, mar, abr], mov).map((f) => [f.periodo, f]));
  // El mes vacío: E1 y E2 serían una TAUTOLOGÍA de la compuerta de ingesta (inicial == final ya se
  // exigió exacto), así que NO se pintan de verde. E3 compara con OTRO documento: ésa sí cuenta.
  assert.deepEqual(ev["2026-03"].E1, { estado: "no-evaluable", motivo: "sin-transacciones" });
  assert.deepEqual(ev["2026-03"].E2, { estado: "no-evaluable", motivo: "sin-transacciones" });
  assert.deepEqual(ev["2026-03"].E3, { estado: "cuadra" });
  // El mes siguiente deja de tener hueco: E2 y E3 se evalúan contra el mes vacío.
  assert.deepEqual(ev["2026-04"].E2, { estado: "cuadra" });
  assert.deepEqual(ev["2026-04"].E3, { estado: "cuadra" });
  // Control: SIN el mes vacío, abril queda ciego por los dos lados.
  const sinMar = Object.fromEntries(evaluarAserciones([feb, abr], mov.filter((m) => m.periodo !== "2026-03")).map((f) => [f.periodo, f]));
  assert.equal(sinMar["2026-04"].E2.motivo, "hueco-mes-anterior");
  assert.equal(sinMar["2026-04"].E3.motivo, "hueco-mes-anterior");
  // Y el mes vacío sólo se puede congelar sobre evidencia ENTRE documentos (su E3), no sobre E1.
  assert.deepEqual(precondicionCongelar([feb, mar, abr], mov, I, "2026-03"), { ok: true });
  assert.deepEqual(precondicionCongelar([mar], mov, I, "2026-03"), { ok: false, motivo: "nada-evaluable" });
});
