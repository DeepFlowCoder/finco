// §DL-R — la FILA PERDIDA ENTERA se reconstruye, o se dice por qué no se puede.
//
// LAS DOS DIRECCIONES, Y NINGUNA VALE SOLA. Un carril que reconstruye pero nunca se niega es un
// generador de movimientos plausibles; uno que se niega siempre no sirve para nada. Acá están
// las dos: el caso limpio se resuelve ENTERO (cuadre exacto + los dos lados de la composición) y
// cada negativa se muestra CORRIENDO, con su motivo nombrado.
//
// EL MATERIAL ES SINTÉTICO. Las fixtures xhtml tienen cifras inventadas y redondas; los arrays
// de este archivo también. Ningún estado real participa.
//
// Correr: node --test scripts/lib/fila-reconstruida.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { acusarPorCadena } from "./filas-sospechosas.mjs";
import {
  planDeReconstruccion, lineasDeReconstruccion, entradaDeReconstruccion,
  IMPORTE_POR, RESTO_POR, PROPONENTE,
} from "./fila-reconstruida.mjs";
import { propuestasDeLaCadena } from "./tercer-lector.mjs";
import { fuenteDelComando, fuenteDeLaParte } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";
import { arbitrarPorElCuadre } from "./doble-lectura.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";
import { parsePaginas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES } from "./pdf-estado.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";
import { MOTIVO_DE_HUELLA, motivoDeHuella } from "./correccion-fila.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");
const DEB = PERFILES["santander-débito"];

/** El documento entero, leído como lo lee el CLI: extractor + bloque + cadena. */
function documento(nombre) {
  const paginas = parsePaginas(readFileSync(join(FIX, nombre), "utf8"));
  const r = extraerMovimientos(paginas, { periodo: "2026-01", perfil: DEB });
  const totales = extraerTotales(paginas, DEB);
  const acusacion = acusarPorCadena(r.filas, {
    convencion: DEB.convencionSaldo, omitidas: r.omitidas, totales, perdidas: r.perdidas,
  });
  const huecos = r.omitidas.filter((o) => o.motivo === "importe-no-parseable").map((o) => o.fila);
  return { r, totales, acusacion, huecos };
}

// ─── LA PREMISA, MEDIDA ─────────────────────────────────────────────────────────────────────

test("§DLR-1 — LA PREMISA: una fila descartada por `importe-no-parseable` CONSERVA fecha, descripción y saldo", () => {
  // Todo este carril existe si y sólo si esto es cierto. Se leía y se TIRABA una línea después
  // del descarte; medirlo acá es lo que impide que un refactor lo vuelva a tirar en silencio.
  const { r } = documento("estado-santander-debito-fila-perdida.xhtml");
  assert.deepEqual(r.omitidas, [{ fila: "p2:4", motivo: "importe-no-parseable" }]);
  assert.equal(r.perdidas.length, 1);
  const p = r.perdidas[0];
  assert.equal(p.ref, "p2:4");
  assert.match(p.fecha, /^\d{4}-\d{2}-\d{2}$/, "la fecha explícita del renglón se resolvió");
  assert.ok(p.descripcion.trim().length > 0, "la descripción se leyó");
  assert.ok(Number.isFinite(p.saldo_centavos), "el SALDO CORRIDO se leyó: vive en otra columna de píxeles");
  assert.ok(Number.isFinite(p.y0) && Number.isFinite(p.y1), "y la banda, para poder volver al renglón");
});

test("§DLR-2 — `omitidas` conserva su forma EXACTA: sigue siendo leak-safe y sigue siendo lo que se imprime", () => {
  // `perdidas` es una lista HERMANA, no una `omitidas` engordada. Meterle la descripción a
  // `omitidas` rompería la LEAK RULE de `pdf-estado`, que es lo que el CLI imprime.
  const { r } = documento("estado-santander-debito-fila-perdida.xhtml");
  for (const o of r.omitidas) assert.deepEqual(Object.keys(o).sort(), ["fila", "motivo"]);
});

// ─── DIRECCIÓN 1: SE RESUELVE ───────────────────────────────────────────────────────────────

test("§DLR-3 — EL CASO LIMPIO: una sola fila perdida, y el mes entra CUADRANDO EXACTO", () => {
  // Es la forma del mes real que el reporte del 2026-09-08 midió como el más cercano a entrar:
  // un solo defecto, de la clase visible, con los depósitos cuadrando exacto.
  const { r, totales, acusacion, huecos } = documento("estado-santander-debito-fila-perdida.xhtml");

  // EL ANTES: sin la fila, el mes NO cuadra. Sin esto, el después no prueba nada.
  const antes = verificarContraTotales(r.filas, totales, DEB.tolerancia_centavos ?? 0);
  assert.equal(antes.ok, false, "el mes con el hueco NO cuadra");
  assert.equal(antes.direccion, "sobra", "y sobra, porque falta un RETIRO que lo bajaba");

  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  assert.equal(plan.puede, true);
  assert.equal(plan.reinstalaciones.length, 1);
  assert.deepEqual(plan.sinReconstruir, []);

  const arb = arbitrarPorElCuadre({
    filas: r.filas, propuestas: [], reinstalaciones: plan.reinstalaciones,
    acusadas: acusacion.acusadas.map((a) => a.ref), huecos, totales,
  });
  assert.equal(arb.resuelto, true, "con la fila reinstalada el mes CUADRA");
  assert.equal(arb.cuadre.delta_centavos, 0, "y cuadra EXACTO, no dentro de una tolerancia");
  assert.equal(arb.filas.length, r.filas.length + 1);
  // Y LOS DOS LADOS, que es el listón que el recibo 0126 subió: un neto en cero con los dos
  // lados cortos es la trampa que este guard existe para cazar.
  const lados = ladosDelSubChequeo(subChequeoComposicion(arb.filas, totales));
  assert.equal(lados.ok, true);
  assert.equal(lados.cargos, "cuadra");
  assert.equal(lados.pagos, "cuadra");
});

test("§DLR-4 — la fila reinstalada va EN SU LUGAR del documento, no al final", () => {
  // El `ordinal` del ledger es el índice en esta lista. Una fila del medio archivada al final
  // se lee como el último movimiento del mes, y ese orden es lo que un humano usa para ubicarse.
  const { r, totales, acusacion, huecos } = documento("estado-santander-debito-fila-perdida.xhtml");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  const arb = arbitrarPorElCuadre({
    filas: r.filas, propuestas: [], reinstalaciones: plan.reinstalaciones,
    acusadas: [], huecos, totales,
  });
  assert.deepEqual(arb.filas.map((f) => f.ref), ["p2:2", "p2:3", "p2:4", "p2:5"]);
});

test("§DLR-5 — la fila queda MARCADA con las DOS mitades, y no se parece a una leída", () => {
  const { r, acusacion } = documento("estado-santander-debito-fila-perdida.xhtml");
  const [fila] = planDeReconstruccion(acusacion, { perdidas: r.perdidas }).reinstalaciones;
  assert.equal(fila.reconstruida_importe_por, IMPORTE_POR);
  assert.equal(fila.reconstruida_resto_por, RESTO_POR);
  assert.notEqual(IMPORTE_POR, RESTO_POR, "son DOS fuentes, y que sean distintas es la propiedad entera");
  // Y las filas que sí se leyeron NO llevan marca: la ausencia es lo que significa "se leyó".
  for (const f of r.filas) assert.equal(f.reconstruida_importe_por, undefined);
});

test("§DLR-6 — LA PREGUNTA DEL LEDGER: «¿cuáles de mis movimientos no se leyeron, se dedujeron?»", () => {
  // Una fila reconstruida que en la base no se distinga de sus vecinas es un dato deducido
  // haciéndose pasar por leído. La migración 0021 es lo que hace contestable esta pregunta.
  const dir = mkdtempSync(join(tmpdir(), "fc-recon-"));
  try {
    const db = openLedger(join(dir, "l.sqlite"));
    migrate(db, MIGRATIONS);
    const id = insertEstado(db, {
      institucion: "banco-sintetico", periodo: "2026-01", archivo: "f.pdf",
      origen_sha256: "b".repeat(64), formato: "pdf", ingerido_en: "2026-01-31T00:00:00Z",
    });
    insertTransacciones(db, id, [
      { fecha: "2026-01-05", descripcion: "LEIDA", monto_centavos: -1000, moneda: "MXN" },
      {
        fecha: "2026-01-06", descripcion: "DEDUCIDA", monto_centavos: -2000, moneda: "MXN",
        reconstruida_importe_por: IMPORTE_POR, reconstruida_resto_por: RESTO_POR,
      },
    ], "b".repeat(64));
    const deducidas = db.prepare(
      "SELECT descripcion, reconstruida_importe_por AS imp, reconstruida_resto_por AS resto FROM transaccion WHERE reconstruida_importe_por IS NOT NULL",
    ).all();
    assert.equal(deducidas.length, 1);
    assert.equal(deducidas[0].descripcion, "DEDUCIDA");
    assert.equal(deducidas[0].imp, IMPORTE_POR);
    assert.equal(deducidas[0].resto, RESTO_POR);
    // NULL = se LEYÓ. Es el caso normal y por eso es el default: acá la ausencia describe lo
    // que pasó, no un valor que nadie declaró.
    const leidas = db.prepare("SELECT COUNT(*) c FROM transaccion WHERE reconstruida_importe_por IS NULL").get();
    assert.equal(leidas.c, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§DLR-7 — LA FORMA DEL MES REAL: un HUECO y una fila MAL LEÍDA se curan juntos, en un solo acto", () => {
  // El mes que el reporte del 2026-09-08 midió con un ejemplar de cada clase. Cada carril cura
  // lo suyo —el tercer lector el monto falso, la reconstrucción el hueco— y el árbitro juzga el
  // conjunto UNA vez. Curarlos de a uno nunca cuadraría: el arbitraje es todo o nada.
  const { r, totales, acusacion, huecos } = documento("estado-santander-debito-hueco-y-mal-leido.xhtml");
  assert.equal(r.filas.length, 5, "cinco capturadas");
  assert.equal(r.perdidas.length, 1, "y una perdida entera");
  assert.deepEqual(acusacion.acusadas, [{ ref: "p2:3", motivo: "monto-sospechoso" }], "la mal leída queda acusada");

  const tl = propuestasDeLaCadena(acusacion, { yaPropuestas: [] });
  assert.equal(tl.propuestas.length, 1, "el tercer lector propone para la mal leída");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  assert.equal(plan.reinstalaciones.length, 1, "y la reconstrucción reinstala el hueco");

  const arb = arbitrarPorElCuadre({
    filas: r.filas, propuestas: tl.propuestas, reinstalaciones: plan.reinstalaciones,
    acusadas: acusacion.acusadas.map((a) => a.ref), huecos, totales,
  });
  assert.equal(arb.resuelto, true);
  assert.equal(arb.cuadre.delta_centavos, 0);
  assert.equal(ladosDelSubChequeo(subChequeoComposicion(arb.filas, totales)).ok, true, "los DOS lados cierran");
  assert.equal(arb.aplicadas.length, 1);
  assert.equal(arb.reinstaladas.length, 1);
});

// ─── DIRECCIÓN 2: NO RECONSTRUYE, Y DICE POR QUÉ ────────────────────────────────────────────

test("§DLR-8 — NEGATIVA 1: DOS filas perdidas SEGUIDAS — la cadena no reparte el hueco entre ellas", () => {
  // Corriendo, sobre un documento de verdad. El saldo del medio queda apoyado ÚNICAMENTE en dos
  // pasos con un desconocido cada uno: si estuviera mal leído, los dos importes derivados
  // saldrían mal en direcciones que se cancelan y el cuadre cerraría igual.
  const { r, acusacion } = documento("estado-santander-debito-dos-filas-perdidas.xhtml");
  assert.equal(r.perdidas.length, 2, "las dos conservan su mitad de fila…");
  for (const p of r.perdidas) assert.ok(Number.isFinite(p.saldo_centavos), "…y hasta su saldo");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  assert.deepEqual(plan.reinstalaciones, [], "y AUN ASÍ no se reconstruye ninguna");
  assert.deepEqual(plan.sinReconstruir.map((s) => s.motivo).sort(),
    ["saldo-de-la-fila-sin-corroborar", "saldo-previo-sin-corroborar"]);
});

test("§DLR-9 — NEGATIVA 2: una perdida SIN SALDO CORRIDO no es un nodo, así que no hay importe que derivar", () => {
  const filas = [
    { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
    { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
  ];
  const a = acusarPorCadena(filas, {
    convencion: "activo",
    totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 },
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas: [{ ref: "p2:4", fecha: "2026-01-15", descripcion: "ALGO", saldo_centavos: null }],
  });
  // Sigue siendo un HUECO, exactamente como antes de este trabajo: sin saldo, la cadena es ciega.
  assert.equal(a.huecos.length, 1);
  assert.deepEqual(a.reconstrucciones, [], "no se pronuncia sobre ella");
  const plan = planDeReconstruccion(a, { perdidas: [{ ref: "p2:4", fecha: "2026-01-15", descripcion: "ALGO", saldo_centavos: null }] });
  assert.deepEqual(plan.reinstalaciones, []);
  assert.deepEqual(plan.sinReconstruir, [{ ref: "p2:4", motivo: "perdida-sin-saldo-corrido" }]);
});

test("§DLR-10 — NEGATIVA 3: sin FECHA no se reconstruye, aunque la cadena sepa cuánto valía", () => {
  // La mitad del importe está; la de la fila NO. Media fila no es un movimiento.
  const { acusacion } = documento("estado-santander-debito-fila-perdida.xhtml");
  const corroborada = acusacion.reconstrucciones.find((x) => x.fundamento === "corroborado");
  assert.ok(corroborada, "la cadena SÍ tiene el importe");
  const plan = planDeReconstruccion(acusacion, {
    perdidas: [{ ref: corroborada.ref, pagina: 2, fecha: null, descripcion: "TRASPASO", saldo_centavos: 1150000 }],
  });
  assert.deepEqual(plan.reinstalaciones, []);
  assert.deepEqual(plan.sinReconstruir, [{ ref: corroborada.ref, motivo: "perdida-sin-fecha" }]);
});

test("§DLR-11 — NEGATIVA 4: sin DESCRIPCIÓN tampoco, y no se le pone un texto nuestro", () => {
  const { acusacion } = documento("estado-santander-debito-fila-perdida.xhtml");
  const corroborada = acusacion.reconstrucciones.find((x) => x.fundamento === "corroborado");
  const plan = planDeReconstruccion(acusacion, {
    perdidas: [{ ref: corroborada.ref, pagina: 2, fecha: "2026-01-15", descripcion: "   ", saldo_centavos: 1150000 }],
  });
  assert.deepEqual(plan.reinstalaciones, []);
  assert.deepEqual(plan.sinReconstruir, [{ ref: corroborada.ref, motivo: "perdida-sin-descripcion" }]);
});

test("§DLR-12 — NEGATIVA 5: un perfil que firma por CLASE no reconstruye: esa fila nunca pasó por `componer`", () => {
  const { acusacion } = documento("estado-santander-debito-fila-perdida.xhtml");
  const corroborada = acusacion.reconstrucciones.find((x) => x.fundamento === "corroborado");
  const plan = planDeReconstruccion(acusacion, {
    perdidas: [{ ref: corroborada.ref, pagina: 2, fecha: "2026-01-15", descripcion: "TRASPASO", saldo_centavos: 1150000, clase_pendiente: true }],
  });
  assert.deepEqual(plan.sinReconstruir, [{ ref: corroborada.ref, motivo: "perdida-sin-clase" }]);
});

test("§DLR-13 — NEGATIVA 6: el saldo del renglón de ARRIBA sin corroborar (una mal leída PEGADA al hueco)", () => {
  // El caso que §DLR-7 resuelve porque los dos defectos están SEPARADOS. Pegados, el paso roto
  // y la incógnita se tocan y la cadena no puede hablar de NINGUNO de los dos. Es el límite
  // exacto del carril, y está medido en vez de descubierto.
  const filas = [
    { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
    { ref: "p2:3", monto_centavos: -170000, saldo_centavos: 1380000 }, // mal leída: la cadena dice −1200
    { ref: "p2:5", monto_centavos: 50000, saldo_centavos: 1200000 },
  ];
  const perdidas = [{ ref: "p2:4", pagina: 2, fecha: "2026-01-15", descripcion: "TRASPASO", saldo_centavos: 1150000 }];
  const a = acusarPorCadena(filas, {
    convencion: "activo",
    totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 },
    omitidas: [{ fila: "p2:4", motivo: "importe-no-parseable" }],
    perdidas,
  });
  assert.deepEqual(a.acusadas, [{ ref: "p2:3", motivo: "monto-sospechoso" }]);
  // Ni el tercer lector puede con la mal leída…
  assert.deepEqual(propuestasDeLaCadena(a, {}).propuestas, [], "la incógnita de abajo no sostiene su saldo");
  // …ni la reconstrucción con el hueco.
  const plan = planDeReconstruccion(a, { perdidas });
  assert.deepEqual(plan.reinstalaciones, []);
  assert.deepEqual(plan.sinReconstruir, [{ ref: "p2:4", motivo: "saldo-previo-sin-corroborar" }]);
});

test("§DLR-14 — NEGATIVA 7: un salto de saldo CERO no es un movimiento sin importe: no se reinstala nada", () => {
  const perdidas = [{ ref: "p2:3", pagina: 2, fecha: "2026-01-07", descripcion: "ALGO", saldo_centavos: 1500000 }];
  const a = acusarPorCadena([
    { ref: "p2:2", monto_centavos: 500000, saldo_centavos: 1500000 },
    { ref: "p2:4", monto_centavos: -300000, saldo_centavos: 1200000 },
  ], {
    convencion: "activo",
    totales: { verificable: true, saldo_anterior: 1000000, saldo_cierre: 1200000 },
    omitidas: [{ fila: "p2:3", motivo: "importe-no-parseable" }],
    perdidas,
  });
  assert.deepEqual(a.reconstrucciones, [{ ref: "p2:3", centavos: null, fundamento: "implicado-cero" }]);
  assert.deepEqual(planDeReconstruccion(a, { perdidas }).reinstalaciones, []);
});

test("§DLR-15 — NEGATIVA 8: una TARJETA no tiene cadena, y se dice por su nombre", () => {
  const a = acusarPorCadena([{ ref: "p2:2", monto_centavos: -100, saldo_centavos: null }], { convencion: "deuda" });
  const plan = planDeReconstruccion(a, { perdidas: [] });
  assert.equal(plan.puede, false);
  assert.equal(plan.motivo, "convencion-sin-cadena-de-saldo");
  assert.deepEqual(plan.reinstalaciones, []);
});

// ─── EL ÁRBITRO: NINGUNA FILA ENTRA POR UNA PUERTA PROPIA ───────────────────────────────────

test("§DLR-16 — el árbitro RECHAZA reinstalar una fila que el extractor NO reportó como perdida", () => {
  // Es el análogo exacto de `propuesta-fuera-de-las-acusadas`: sin evidencia de que ahí faltaba
  // un renglón, agregarlo es inventar un movimiento — aunque el resultado cuadrara.
  const filas = [{ ref: "p2:2", monto_centavos: 100000, saldo_centavos: 100000, fecha: "2026-01-02", descripcion: "X", moneda: "MXN" }];
  const totales = { verificable: true, saldo_anterior: 0, saldo_cierre: 300000, pagos: 300000, cargos: 0 };
  const arb = arbitrarPorElCuadre({
    filas, propuestas: [], acusadas: [], huecos: [], totales,
    reinstalaciones: [{ ref: "p2:3", fecha: "2026-01-03", descripcion: "Y", monto_centavos: 200000, moneda: "MXN", reconstruida_importe_por: IMPORTE_POR, reconstruida_resto_por: RESTO_POR }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "reinstalacion-fuera-de-los-huecos");
});

test("§DLR-17 — el árbitro RECHAZA reinstalar una fila que YA está: un duplicado no se ve en ningún cuadre", () => {
  const filas = [{ ref: "p2:2", monto_centavos: 100000, saldo_centavos: 100000, fecha: "2026-01-02", descripcion: "X", moneda: "MXN" }];
  const arb = arbitrarPorElCuadre({
    filas, propuestas: [], acusadas: [], huecos: ["p2:2"],
    totales: { verificable: true, saldo_anterior: 0, saldo_cierre: 200000, pagos: 200000, cargos: 0 },
    reinstalaciones: [{ ref: "p2:2", fecha: "2026-01-02", descripcion: "X", monto_centavos: 100000, moneda: "MXN", reconstruida_importe_por: IMPORTE_POR, reconstruida_resto_por: RESTO_POR }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "reinstalacion-de-fila-presente");
});

test("§DLR-18 — TODO O NADA: una reinstalación que no hace cuadrar el mes NO se aplica", () => {
  const { r, totales, acusacion, huecos } = documento("estado-santander-debito-fila-perdida.xhtml");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  // Se le cambia el importe a la reinstalación: sigue siendo una fila perdida legítima, pero el
  // número ya no es el que el documento implica. El árbitro tiene que negarse.
  const torcida = [{ ...plan.reinstalaciones[0], monto_centavos: plan.reinstalaciones[0].monto_centavos - 1 }];
  const arb = arbitrarPorElCuadre({
    filas: r.filas, propuestas: [], reinstalaciones: torcida, acusadas: [], huecos, totales,
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "sigue-sin-cuadrar");
  assert.equal(arb.filas, undefined, "y NADA se aplica");
});

test("§DLR-19 — LA TOLERANCIA NO SE AFLOJA: un centavo de diferencia también se rechaza", () => {
  // El listón del arbitraje es CERO y no sale del perfil. Este carril no compra ni un centavo.
  const { r, totales, acusacion, huecos } = documento("estado-santander-debito-fila-perdida.xhtml");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  for (const delta of [-1, 1]) {
    const arb = arbitrarPorElCuadre({
      filas: r.filas, propuestas: [],
      reinstalaciones: [{ ...plan.reinstalaciones[0], monto_centavos: plan.reinstalaciones[0].monto_centavos + delta }],
      acusadas: [], huecos, totales,
    });
    assert.equal(arb.resuelto, false, `un centavo (${delta}) NO pasa`);
  }
});

test("§DLR-20 — una reinstalación que cuadra el NETO y deja la composición coja se RECHAZA igual", () => {
  // El guard del recibo 0126, aplicado a esta clase de propuesta sin ninguna excepción. Dos
  // errores iguales y opuestos dan neto cero: acá se fabrica ese caso a mano.
  const filas = [
    { ref: "p2:2", fecha: "2026-01-02", descripcion: "A", monto_centavos: 100000, moneda: "MXN", saldo_centavos: 100000 },
    { ref: "p2:4", fecha: "2026-01-04", descripcion: "C", monto_centavos: -50000, moneda: "MXN", saldo_centavos: 50000 },
  ];
  // El bloque pide MÁS depósitos y MÁS retiros por la MISMA cantidad: con la fila reinstalada
  // el NETO da exacto (30.000 = 120.000 − 90.000) y los dos lados siguen cortos por 20.000.
  const totales = { verificable: true, saldo_anterior: 0, saldo_cierre: 30000, pagos: 120000, cargos: 90000 };
  const arb = arbitrarPorElCuadre({
    filas, propuestas: [], acusadas: [], huecos: ["p2:3"], totales,
    reinstalaciones: [{ ref: "p2:3", fecha: "2026-01-03", descripcion: "B", monto_centavos: -20000, moneda: "MXN", reconstruida_importe_por: IMPORTE_POR, reconstruida_resto_por: RESTO_POR }],
  });
  assert.equal(arb.resuelto, false);
  assert.equal(arb.motivo, "composicion-no-cuadra-por-lados");
});

// ─── LA HUELLA Y EL TEXTO ───────────────────────────────────────────────────────────────────

test("§DLR-21 — la HUELLA nombra el ACTO y las DOS mitades, y NO lleva el importe ni la descripción", () => {
  const l = entradaDeReconstruccion({
    fecha: "2026-09-09T00:00:00Z", institucion: "_cuentas/santander/captacion", periodo: "2026-01",
    sha: "c".repeat(64), perfil: "santander-débito", ref: "p2:4", motivo: motivoDeHuella(PROPONENTE),
  });
  assert.ok(l.endsWith("\n"), "JSONL: una línea, con su salto");
  const o = JSON.parse(l);
  assert.equal(o.acto, "reconstruccion-de-fila-perdida", "no se llama igual que una corrección");
  assert.equal(o.importe_por, IMPORTE_POR);
  assert.equal(o.resto_por, RESTO_POR);
  assert.equal(o.acusacion, "importe-no-parseable");
  assert.equal(o.cuadre, "exacto");
  for (const k of ["monto", "monto_centavos", "importe", "descripcion"]) {
    assert.ok(!(k in o), `la huella NO lleva ${k}`);
  }
});

test("§DLR-22 — el proponente firma con SU evidencia: las dos mitades, jamás el texto de otro", () => {
  const propio = MOTIVO_DE_HUELLA[PROPONENTE];
  assert.ok(propio, "la reconstrucción tiene su propio motivo declarado");
  assert.notEqual(propio, MOTIVO_DE_HUELLA["cadena-de-saldo"], "no comparte firma con el tercer lector");
  assert.notEqual(propio, MOTIVO_DE_HUELLA["doble-lectura"]);
  assert.match(propio, /PERDIDA/, "y dice que lo que se hizo fue reinstalar, no corregir");
});

test("§DLR-23 — el reporte es LEAK-SAFE: refs, motivos y conteos; ni un importe ni una descripción", () => {
  const { r, acusacion } = documento("estado-santander-debito-fila-perdida.xhtml");
  const plan = planDeReconstruccion(acusacion, { perdidas: r.perdidas });
  const texto = lineasDeReconstruccion(plan).join("\n");
  const perdida = r.perdidas[0];
  assert.ok(texto.includes("p2:4"), "la fila queda NOMBRADA al renglón: para eso está");
  for (const n of [String(Math.abs(plan.reinstalaciones[0].monto_centavos)), String(perdida.saldo_centavos), "2300", "11500"]) {
    assert.ok(!texto.includes(n), `no sale el número ${n}`);
  }
  for (const palabra of perdida.descripcion.split(/\s+/).filter((w) => w.length > 3)) {
    assert.ok(!texto.includes(palabra), `no sale la descripción ('${palabra}')`);
  }
});

test("§DLR-24 — SINTAXIS: este carril NO lee ni escribe la tolerancia del cuadre", () => {
  // El mismo control que `correccion-fila`: un mecanismo que propone no puede además relajar al
  // juez que lo verifica. Se mide por sintaxis porque es una propiedad del ARCHIVO, no de una
  // corrida.
  const src = readFileSync(join(AQUI, "fila-reconstruida.mjs"), "utf8");
  assert.ok(!/tolerancia_centavos/.test(src), "no toca la tolerancia del perfil");
  assert.ok(!/TOLERANCIA_ARBITRAJE\s*=/.test(src), "no redefine la del arbitraje");
});

test("§DLR-25 — SINTAXIS: el CLI pasa las perdidas a la cadena y el motivo de la huella sale del MAPA", () => {
  const dl = fuenteDeLaParte("carril-dl");
  assert.match(dl, /perdidas:\s*r\.perdidas/, "la cadena recibe las perdidas del extractor");
  assert.match(fuenteDelComando(), /motivo:\s*motivoDeHuella\(RECONSTRUCTOR\)/, "el motivo NO se escribe a mano en el CLI");
  assert.match(dl, /huecos:\s*refsPerdidas/, "el permiso del árbitro sale de lo que el EXTRACTOR reportó");
});
