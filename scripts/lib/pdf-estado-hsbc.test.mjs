// Tests de pdf-estado — HSBC (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parsePaginas, agruparFilas, formaToken, parseImporteACentavos, extraerMovimientos,
  extraerTotales, verificarContraTotales, PERFILES, extraerTotalesBBVA,
  extraerTotalesSantanderDebito, extraerTotalesHSBC, columnaDeMarcadorHSBC, esMovimientoHSBC,
  bandaDelBloqueHSBC, MARGEN_BANDA_BLOQUE, alcanceDelDesgloseHSBC, esFilaDelDesgloseHSBC,
  TOL_COLUMNA_MONTO_HSBC, montoDelDesgloseHSBC,
} from "./pdf-estado.mjs";
import { combinarPorRegion } from "./ocr-regiones.mjs";
import { clasificar } from "./movimientos-composicion.mjs";
import { leer, debito } from "../../tests/herramientas/pdf-estado-ayudas.mjs";

// ─── SPEC-F2§H1 — TARJETA HSBC ────────────────────────────────────────────────────────────────
// Fixture `estado-hsbc-sintetico.xhtml`: FORMA medida sobre los 8 estados reales, valores
// INVENTADOS. Reproduce la banda de dos columnas fusionadas, los importes del bloque SIN borde
// derecho común, el marcador de signo compartido, los dos señuelos y el rótulo del cierre
// PARTIDO en dos renglones visuales.
const hsbcPaginas = () => parsePaginas(leer("estado-hsbc-sintetico.xhtml"));

test("§H-1 — el bloque de totales sale entero y `resumen.cargos` son los cinco componentes", () => {
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_anterior, 1200000);
  assert.equal(t.saldo_cierre, 1241000);
  // Los CINCO componentes del formato CONDUSEF viajan en `resumen`, que es el bloque que el
  // documento DECLARA — no sumados dentro de `cargos`, que ahora es otra cosa (ver §H-1b).
  assert.deepEqual(t.resumen.cargos, [350000, 120000, 40000, 25000, 6000]);
  assert.equal(t.resumen.cargos.reduce((a, b) => a + b, 0), 541000);
  assert.equal(t.resumen.pagos, 500000);
  assert.equal(t.resumen.anterior, 1200000);
});

test("§H-1b — `cargos`/`pagos` (los operandos del CUADRE) salen del PIE, no del bloque CONDUSEF", () => {
  // La decisión central del lector: el bloque del periodo lleva intereses, IVA, comisiones y el
  // capital a meses, que NO son filas del desglose. Cuadrar contra él mide dos alcances
  // distintos. El pie totaliza LA MISMA TABLA que el lector acaba de leer.
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.cargos, 200000, "TOTAL CARGOS del pie, no los 541,000 del bloque");
  assert.equal(t.pagos, 500000, "TOTAL ABONOS del pie");
  assert.notEqual(t.cargos, t.resumen.cargos.reduce((a, b) => a + b, 0),
    "el fixture reproduce el caso real: pie y bloque miden alcances distintos");
});

test("§H-1c — SIN PIE no hay totales, con el motivo del ALCANCE (no un bloque a medias)", () => {
  // `cargos`/`pagos` son los operandos del cuadre: un bloque sin ellos entregaría una aserción
  // de saldo sobre un detalle que nadie comprobó. Fail-closed, y el motivo dice cuál falta.
  const sinPie = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^TOTAL$/i.test(w.texto)),
  }));
  const t = extraerTotalesHSBC(sinPie);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "desglose-sin-pie");
});

test("§H-2 — el ancla posicional es el MARCADOR DE SIGNO, y se DERIVA del documento", () => {
  const [pg] = hsbcPaginas();
  assert.equal(columnaDeMarcadorHSBC(agruparFilas(pg.palabras)), 177,
    "los `(=)`/`(+)`/`(-)` cierran en la misma x2; es lo único que los renglones comparten");
  // Y NO es el borde derecho del importe: ése varía renglón a renglón (203…290 en el fixture,
  // 203…275 en los estados reales). Por eso el guard de santander-débito NO se copió.
  const xs = agruparFilas(pg.palabras)
    .flatMap((f) => f.filter((w) => formaToken(w.texto) === "IMPORTE").map((w) => w.x2));
  assert.ok(new Set(xs).size > 1, "los importes del bloque no comparten borde derecho");
});

test("§H-3 — SIN columna de marcador NO hay bloque: fail-closed (no se arma con lo que haya)", () => {
  // Se le quitan los marcadores: las ocho etiquetas siguen ahí, con sus importes.
  const sinMarcador = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"),
  }));
  const t = extraerTotalesHSBC(sinMarcador);
  assert.equal(t.verificable, false, "sin el ancla no se devuelve una cuádrupla armada a pedazos");
  assert.equal(t.motivo, "bloque-de-totales-no-formado");
});

test("§H-4 — el SEÑUELO `monto de comisiones totales` no contamina el componente", () => {
  // El señuelo vive en la columna DERECHA de la misma fila visual y contiene a la etiqueta buena
  // como prefijo; su importe (7,777.00) es el que se leería si el ancla no sostuviera. Quien lo
  // bloquea NO es un veto de prefijo —medido: con y sin veto el resultado es idéntico en los 8
  // estados, por eso se podó— sino el ANCLA DEL MARCADOR: el importe del señuelo está precedido
  // por un token lejísimos de x2=177. El sabotaje que lo prueba es §H-3 (soltar el ancla).
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.verificable, true);
  assert.equal(t.resumen.cargos.reduce((a, b) => a + b, 0) - (350000 + 120000 + 40000 + 6000), 25000,
    "el componente es el de la izquierda");
  // y el señuelo está DE VERDAD en el fixture (si no, este test no probaría nada)
  const texto = hsbcPaginas()[0].palabras.map((w) => w.texto).join(" ");
  assert.match(texto, /Monto de comisiones totales/);
});

test("§H-5 — el CIERRE es `pago para no generar intereses`, con el rótulo PARTIDO en dos renglones", () => {
  // Medido: el rótulo se corta y `agruparFilas` no lo reúne, así que el ancla NO puede exigir
  // la palabra `intereses`. Y NO es `saldo deudor total`: el fixture trae uno (13,610.00) que
  // suma además el capital a meses, como en el documento real.
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.saldo_cierre, 1241000);
  assert.notEqual(t.saldo_cierre, 1361000, "el `saldo deudor total` NO es el cierre del flujo");
});

test("§H-6 — LA ECUACIÓN DEL BLOQUE es el guard, y los DOS daños se rechazan por su nombre", () => {
  // Es lo único que autoriza a sumar los cinco componentes declarados. Dos daños distintos:
  const cambiar = (de, a) => hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === de ? { ...w, texto: a } : w)),
  }));

  // (a) el importe queda ILEGIBLE (daño de OCR típico: ceros leídos como letras) ⇒ el bloque
  //     no se forma. Lo que NO puede pasar es sumar los otros cuatro y seguir.
  const ilegible = extraerTotalesHSBC(cambiar("400.00", "4OO.OO"));
  assert.equal(ilegible.verificable, false, "un cargo menor NO se acepta en silencio");
  assert.equal(ilegible.motivo, "bloque-de-totales-no-formado");

  // (b) el importe se LEE pero es OTRO (un dígito mal leído que sigue pareciendo un monto):
  //     acá es la ecuación —y sólo ella— la que lo caza. Es el riesgo central del carril OCR.
  const cuadraNo = extraerTotalesHSBC(cambiar("400.00", "450.00"));
  assert.equal(cuadraNo.verificable, false, "un dígito mal leído NO entra presentado como cierto");
  assert.equal(cuadraNo.motivo, "bloque-de-totales-no-cuadra");
});

// Fixture `estado-hsbc-cierre-partido.xhtml`: el MISMO documento que `estado-hsbc-sintetico`
// salvo por el cierre — acá el rótulo `pago para no generar` queda SOLO en una banda y el `=` +
// importe en la banda de ABAJO (deriva 8 pt > tol 3.0), la forma medida a 450 dpi en 2026-01.
const hsbcCierrePartido = () => parsePaginas(leer("estado-hsbc-cierre-partido.xhtml"));

test("§H-C4 — el rótulo de cierre PARTIDO (rótulo arriba, `=`+importe abajo) se lee como uno", () => {
  const t = extraerTotalesHSBC(hsbcCierrePartido());
  assert.equal(t.verificable, true, `debería armar el bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1241000, "el importe se leyó de la banda de ABAJO del rótulo");
  // Y el documento ENTERO sigue cuadrando: la unión no cambia el detalle ni el pie.
  const pgs = hsbcCierrePartido();
  const totales = extraerTotales(pgs, PERFILES.hsbc);
  assert.equal(totales.verificable, true);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.hsbc });
  assert.equal(r.ok, true);
  assert.equal(verificarContraTotales(r.filas, totales).ok, true, "la Σ de lo leído cuadra contra el pie");
});

test("§H-C4b — la banda de abajo CON TEXTO no se une (es otro renglón, no el cierre)", () => {
  // Se le agrega una palabra de texto a la banda del `=`+importe: deja de ser «sólo marcador +
  // importe» y el cierre NO se arma. Una descripción envuelta al cierre no puede convertirse
  // en su importe.
  const conTexto = hsbcCierrePartido().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === "=" ? { ...w, texto: "= intereses" } : w)),
  }));
  const t = extraerTotalesHSBC(conTexto);
  assert.equal(t.verificable, false, "el texto de abajo impide leer el cierre a medias");
  assert.equal(t.motivo, "bloque-de-totales-no-formado");
});

test("§H-C4c — la ECUACIÓN sigue siendo el guard: un cierre unido pero mal leído NO entra", () => {
  // El `=`+importe de abajo se une, pero el importe es OTRO (dígito mal leído que sigue
  // pareciendo un monto). La unión NO afloja la ecuación: quien lo caza es ella, no el lector.
  const mal = hsbcCierrePartido().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === "$12,410.00" ? { ...w, texto: "$12,400.00" } : w)),
  }));
  const t = extraerTotalesHSBC(mal);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-cuadra");
});

test("§H-7 — falta una etiqueta ⇒ `totales-incompletos`, y DICE cuál (no es lo mismo que no formar)", () => {
  const sinIva = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => w.texto !== "IVA"),
  }));
  const t = extraerTotalesHSBC(sinIva);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes, ["iva"], "daño de lectura y guard-haciendo-su-trabajo son cosas opuestas");
});

test("§H-8 — el CUADRE corre por el perfil y el descuadre MUERDE (signo invertido)", () => {
  const pgs = hsbcPaginas();
  const totales = extraerTotales(pgs, PERFILES.hsbc);
  assert.equal(totales.verificable, true, "el dispatch de formaTotales llega a hsbc");
  // declarado = −cargos + pagos = −200,000 + 500,000 (los del PIE, ver §H-1b)
  const declarado = -totales.cargos + totales.pagos;
  assert.equal(verificarContraTotales([{ monto_centavos: declarado }], totales).ok, true);
  assert.equal(verificarContraTotales([{ monto_centavos: -declarado }], totales).ok, false,
    "con el signo al revés el cuadre tiene que ponerse rojo");
});

test("§H-9 — el lector de filas YA está cableado y el documento entero CUADRA EXACTO", () => {
  // Éste es el bloqueo que este lector cierra. Hasta acá el perfil declaraba su bloque de
  // totales y NO una silueta de fila, y `extraerMovimientos` rechazaba
  // `perfil-sin-lector-de-movimientos` — el rechazo era CORRECTO: lo que faltaba era la LECTURA
  // del desglose, y las dos mitades que faltaban resultaron ser geometría (la capa de trazos
  // pintada encima del importe, y la ventana de columna buscando del lado equivocado).
  assert.equal(typeof PERFILES.hsbc.esMovimiento, "function");
  const pgs = hsbcPaginas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.hsbc });
  assert.equal(r.ok, true, `debería extraer; errores=${JSON.stringify(r.errores)}`);
  assert.equal(r.filas.length, 3, "dos cargos y un abono; las cuatro filas GUARD quedan fuera");
  assert.equal(r.meta.conteo_consistente, true);
  const ver = verificarContraTotales(r.filas, extraerTotales(pgs, PERFILES.hsbc));
  assert.equal(ver.ok, true, "la Σ de lo leído da EXACTO contra el pie que el documento imprime");
  assert.equal(ver.delta_centavos, 0, "exacto quiere decir CERO, no dentro de tolerancia");
});

test("§H-9a — el ancla de pago admite `supago` sin abrir `pago` suelto", () => {
  const reglas = PERFILES.hsbc.composicionMovimientos;
  assert.equal(clasificar("supago gracias", reglas).clase, "pago/credito");
  for (const cargo of ["compra por pago diferido", "mercadopago sintetico", "pago de anualidad"]) {
    assert.equal(clasificar(cargo, reglas).clase, "transaccion-comun", cargo);
  }
});

test("§H-9b — las CUATRO filas GUARD quedan fuera, cada una por su propio motivo", () => {
  // Los cuatro bordes del lector, en un solo documento. Ninguna de las cuatro desaparece en
  // silencio: o no es candidata (la silueta la corta) o se OMITE con su motivo.
  const r = extraerMovimientos(hsbcPaginas(), { periodo: "2026-01", perfil: PERFILES.hsbc });
  const motivos = Object.fromEntries(r.omitidas.map((o) => [o.motivo, o.fila]));
  assert.ok(motivos["antes-del-detalle-cuadrable"], "la fila de ARRIBA del encabezado");
  assert.ok(motivos["fuera-del-detalle-cuadrable"], "la fila de DEBAJO del pie");
  assert.ok(motivos["importe-no-parseable"], "la fila cuyo único importe cae en la columna de DESCRIPCIÓN");
  // La de la tabla A MESES ni llega a candidata: la corta la silueta por su conteo de importes.
  assert.equal(r.meta.candidatas, 6, "3 filas + 3 omitidas; la de a meses no es candidata");
});

test("§H-9c — el guard `perfil-sin-lector-de-movimientos` sigue vivo, con testigo SINTÉTICO", () => {
  // Ya NO queda un perfil REAL sin silueta de fila — que es la buena noticia de esta tanda—,
  // así que el testigo pasa a ser uno inventado. Un guard sin testigo es un guard que nadie
  // vuelve a poner rojo, y éste sigue siendo el que impide que un emisor sin calibrar capture
  // CERO filas con exit 0.
  const sinLector = { id: "sintetico", signo: -1, convencionSaldo: "deuda", minTokens: 3 };
  const r = extraerMovimientos(hsbcPaginas(), { periodo: "2026-01", perfil: sinLector });
  assert.equal(r.ok, false);
  assert.match(r.errores[0], /perfil-sin-lector-de-movimientos/);
  assert.equal(r.filas.length, 0, "cero filas: no ingiere fragmentos y reporta éxito");
});

test("§H-10 — la silueta calibrada separa el desglose de la TABLA DE COMPRAS A MESES", () => {
  // Las dos abren con `DD-MMM-YYYY`; lo que las separa es el conteo de importes (medido: el
  // desglose trae 1, la tabla de meses 3 o 5). Sin esto, la tabla de meses entraría en la suma.
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "07-ENE-2026", "COMERCIO", "1,234.56"]), true);
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "COMERCIO", "1,234.56", "999.00", "111.00"]), false,
    "3 importes = tabla de compras a meses, no un movimiento del desglose");
  // sin fecha explícita al frente, NO — y con largo suficiente para que lo rechace la FECHA y
  // no el `minTokens` (que lo tapaba: el sabotaje de quitar la fecha no mordía por eso).
  assert.equal(esMovimientoHSBC(["COMERCIO", "SUCURSAL", "05", "1,234.56"]), false, "sin fecha explícita al frente, no");
  assert.equal(esMovimientoHSBC(["05", "07", "COMERCIO", "1,234.56"]), false, "un DD suelto NO es la fecha de HSBC");
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "07-ENE-2026", "COMERCIO"]), false, "sin importe, no");
});

test("§H-13 — la columna del marcador exige un BLOQUE (≥5 renglones), no una coincidencia suelta", () => {
  // Sin el mínimo, una adyacencia (token, IMPORTE) cualquiera se haría pasar por el ancla del
  // bloque, y el extractor armaría totales sobre una página que no lo trae.
  const fila = (y, xMarcador) => [
    { x: 30, y, x2: 100, texto: "Etiqueta" },
    { x: xMarcador - 4, y, x2: xMarcador, texto: "(+)" },
    { x: xMarcador + 7, y, x2: xMarcador + 40, texto: "1,000.00" },
  ];
  const cuatro = [0, 1, 2, 3].map((i) => fila(100 + i * 12, 177));
  assert.equal(columnaDeMarcadorHSBC(cuatro), null, "cuatro renglones NO son un bloque");
  const cinco = [0, 1, 2, 3, 4].map((i) => fila(100 + i * 12, 177));
  assert.equal(columnaDeMarcadorHSBC(cinco), 177, "cinco sí, y devuelve la columna medida");
});

// ── SPEC-F2§H1 — LAS DOS LECTURAS (recibo 0119) ──────────────────────────────────────────────
test("§H-14 — la banda del bloque se DERIVA del documento (el ancla del marcador), no de una `y`", () => {
  const bandas = bandaDelBloqueHSBC(hsbcPaginas());
  assert.equal(bandas.length, 1, "el bloque forma en UNA página");
  const [b] = bandas;
  // Cubre TODOS los renglones anclados, y sólo ésos: el título de arriba y lo de abajo quedan
  // fuera. Si la banda se pasara, se llevaría movimientos vecinos a leerse con la segmentación
  // equivocada — y si se quedara corta, dejaría en el fondo una copia del renglón del bloque.
  const anclados = agruparFilas(hsbcPaginas()[0].palabras)
    .filter((f) => f.some((w, k) => k > 0 && formaToken(w.texto) === "IMPORTE" && Math.abs(f[k - 1].x2 - 177) <= 6));
  const ys = anclados.flat().map((w) => w.y);
  assert.equal(b.y0, Math.min(...ys) - MARGEN_BANDA_BLOQUE);
  assert.equal(b.y1, Math.max(...ys) + MARGEN_BANDA_BLOQUE);
  // Y la banda es la del ANCLA: mover el marcador mueve la banda. Una `y` fija no se movería.
  const corridas = hsbcPaginas().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandaDelBloqueHSBC(corridas), [{ numero: 1, y0: b.y0 + 100, y1: b.y1 + 100 }]);
});

test("§H-14b — el MARGEN tiene que cubrir la DERIVA medida (4.8 pt), o el renglón entra dos veces", () => {
  // El defecto que esto impide, y por qué el margen no es decoración: el mismo renglón del
  // bloque no cae en la misma `y` en las dos lecturas (medido sobre los 8 estados: hasta
  // 4.8 pt). La banda sale de la lectura de la REGIÓN; si no cubriera esa deriva, la copia que
  // el FONDO tiene del mismo renglón quedaría fuera y sobreviviría a la combinación — dos
  // renglones idénticos, y un importe sumado dos veces.
  const DERIVA_MEDIDA = 4.8;
  assert.ok(MARGEN_BANDA_BLOQUE > DERIVA_MEDIDA,
    `el margen (${MARGEN_BANDA_BLOQUE}) tiene que cubrir la deriva medida (${DERIVA_MEDIDA} pt)`);
  const region = hsbcPaginas();
  const [b] = bandaDelBloqueHSBC(region);
  const ultima = Math.max(...agruparFilas(region[0].palabras)
    .filter((f) => f.some((w, k) => k > 0 && formaToken(w.texto) === "IMPORTE" && Math.abs(f[k - 1].x2 - 177) <= 6))
    .flat().map((w) => w.y));
  // El fondo trae SU copia del último renglón del bloque, derivada lo que se midió.
  const fondo = region.map((p) => ({
    ...p, palabras: [...p.palabras, { x: 150, y: ultima + DERIVA_MEDIDA, x2: 177, texto: "(=)" },
      { x: 190, y: ultima + DERIVA_MEDIDA, x2: 240, texto: "9,999.99" }],
  }));
  const combinadas = combinarPorRegion(fondo, [{ ...b, palabras: region[0].palabras }]);
  assert.equal(combinadas[0].palabras.filter((w) => w.texto === "9,999.99").length, 0,
    "la copia derivada del fondo sobrevivió: el margen no cubre la deriva y el renglón entra dos veces");
});

test("§H-15 — sin columna de marcador NO hay banda: la región no aporta y el fallo es el de siempre", () => {
  // Fail-closed sin motivo nuevo: si la banda no se encuentra, la región no reemplaza nada y
  // quien rechaza es `extraerTotalesHSBC`, por su nombre. Inventar un motivo acá sería nombrar
  // dos veces la misma falla.
  const sinMarcador = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"),
  }));
  assert.deepEqual(bandaDelBloqueHSBC(sinMarcador), []);
  assert.equal(extraerTotalesHSBC(sinMarcador).motivo, "bloque-de-totales-no-formado");
});

test("§H-16 — LA COMBINACIÓN da lo que ninguna lectura da sola", () => {
  // Simula las dos lecturas del mismo raster: el FONDO perdió el bloque (le faltan los
  // marcadores, que es exactamente lo que `--psm 11` le hace en los 8 estados) pero trae una
  // fila del desglose; la REGIÓN lo tiene entero. Ninguna de las dos sirve sola.
  const region = hsbcPaginas();
  const filaDesglose = [
    { x: 60, y: 650, x2: 110, texto: "05-ENE-2026" },
    { x: 115, y: 650, x2: 165, texto: "07-ENE-2026" },
    { x: 170, y: 650, x2: 300, texto: "COMERCIO" },
    { x: 500, y: 650, x2: 545, texto: "1,111.00" },
  ];
  const fondo = region.map((p) => ({
    ...p,
    palabras: [...p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"), ...filaDesglose],
  }));
  assert.equal(extraerTotalesHSBC(fondo).verificable, false, "el fondo solo NO arma el bloque");
  assert.ok(!agruparFilas(region[0].palabras).some((f) => esMovimientoHSBC(f.map((w) => w.texto), 4)),
    "la región sola NO trae la fila del desglose");

  const bandas = bandaDelBloqueHSBC(region).map((b) => ({ ...b, palabras: region.find((p) => p.numero === b.numero).palabras }));
  const combinadas = combinarPorRegion(fondo, bandas);
  const t = extraerTotalesHSBC(combinadas);
  assert.equal(t.verificable, true, `la combinación tiene que armar el bloque; motivo=${t.motivo}`);
  assert.deepEqual(t.resumen.cargos, [350000, 120000, 40000, 25000, 6000], "y con los MISMOS valores que la región");
  // La fila del desglose (FUERA de la banda) SOBREVIVE: ése es el punto entero. Con una sola
  // lectura hay que elegir cuál de las dos cosas se pierde; acá no se pierde ninguna.
  assert.equal(agruparFilas(combinadas[0].palabras).filter((f) => esMovimientoHSBC(f.map((w) => w.texto), 4)).length, 1);
});

test("§H-17 — el perfil DECLARA sus dos lecturas, y la banda es la función compartida", () => {
  const l = PERFILES.hsbc.lecturaOcr;
  assert.equal(l.fondo.psm, "11", "el fondo lee el DESGLOSE, que es casi toda la página");
  assert.equal(l.regiones.length, 1);
  assert.equal(l.regiones[0].lectura.psm, "6", "la región del bloque pide la segmentación que lo arma");
  // La banda del perfil y la de `extraerTotalesHSBC` salen de la MISMA definición de "dónde
  // está el bloque". Dos definiciones se separan, y la que se quede atrás manda a leer con la
  // configuración equivocada justo la región que se quería salvar.
  //
  // Y NO alcanza con que coincidan sobre el fixture: una banda escrita a mano que acierte
  // estos números pasaría igual, y sería la medición de hoy disfrazada de regla. Se comprueba
  // que RESPONDA AL DOCUMENTO — se corren las páginas y la banda del perfil se corre con ellas.
  assert.deepEqual(l.regiones[0].banda(hsbcPaginas()), bandaDelBloqueHSBC(hsbcPaginas()));
  const corridas = hsbcPaginas().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(l.regiones[0].banda(corridas), bandaDelBloqueHSBC(corridas));
  assert.notDeepEqual(l.regiones[0].banda(corridas), l.regiones[0].banda(hsbcPaginas()),
    "la banda del perfil no se movió con el documento: es una constante, no el ancla");
  // CONTROL: la lista de los que piden DOS lecturas es CERRADA y está acá. Leer dos veces
  // cuesta el doble de tesseract, y un perfil que empezara a hacerlo sin decirlo cambiaría en
  // silencio lo que ya se midió para su emisor. Un perfil nuevo con `lecturaOcr` ⇒ rojo hasta
  // que alguien lo agregue A MANO, que es cuando se le pregunta con qué medición entró.
  const CON_DOS_LECTURAS = ["hsbc", "santander-débito"];
  assert.deepEqual(Object.entries(PERFILES).filter(([, p]) => "lecturaOcr" in p).map(([id]) => id).sort(),
    [...CON_DOS_LECTURAS].sort(), "cambió QUIÉN lee dos veces: agregalo acá con su medición o sacale la declaración");
});

test("§H-11 — el perfil no finge lo que no midió, y `corte: null` es una MEDICIÓN", () => {
  const h = PERFILES.hsbc;
  // `calibrar` SALIÓ de esta lista al nacer el lector: hoy este perfil SÍ calibra por documento
  // (dónde empieza y dónde termina su desglose). Lo demás sigue sin medirse y sigue ausente.
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos"]) {
    assert.equal(campo in h, false, `no se midió ${campo}: ausente, no en cero`);
  }
  assert.equal(typeof h.calibrar, "function", "el desglose se acota por documento, no por constante");
  assert.equal(h.corte, null, "la fila trae la fecha completa: el corte NO participa");
  assert.equal(h.convencionSaldo, "deuda", "es una tarjeta de crédito");
});

test("§H-12 — CONTROL: agregar hsbc no movió a los perfiles ya calibrados", () => {
  const bbva = extraerTotalesBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.equal(bbva.verificable, true, "bbva sigue leyendo su bloque");
  const sd = extraerTotalesSantanderDebito(parsePaginas(leer("estado-santander-debito-sintetico.xhtml")));
  assert.equal(sd.verificable, true, "santander-débito sigue leyendo el suyo (importeTrasEtiqueta es compartida)");
  // El dispatch de `extraerTotales` sigue mandando cada perfil a SU camino, y `generico` sigue
  // sin fingir un bloque que no declara.
  assert.equal(PERFILES.amex.formaTotales, "tabla");
  assert.equal(PERFILES.bbva.formaTotales, "bbva");
  assert.equal(PERFILES.hsbc.formaTotales, "hsbc");
  const gen = extraerTotales(parsePaginas(leer("estado-sintetico.xhtml")), PERFILES.generico);
  assert.equal(gen.verificable, false);
  assert.equal(gen.motivo, "perfil-sin-etiquetas-de-totales");
});

// ─── SPEC-F2§H1 — el DESGLOSE de HSBC: alcance y columna (recibo 0130) ───────────────────────
// Fixture `estado-hsbc-desglose-sintetico.xhtml`: geometría MEDIDA sobre los 8 estados reales,
// valores inventados. Calibrado y NO cableado, igual que `esMovimientoHSBC`.
const hsbcDesglose = () => parsePaginas(leer("estado-hsbc-desglose-sintetico.xhtml"));
const filasDe = (paginas) => paginas.flatMap((p) => agruparFilas(p.palabras).map((f, i) => ({ pagina: p.numero, i, f })));

test("§H-18 — el alcance del desglose sale del ENCABEZADO y del PIE que el documento imprime", () => {
  const a = alcanceDelDesgloseHSBC(hsbcDesglose());
  assert.equal(a.ok, true, `debería localizar el desglose; motivo=${a.motivo}`);
  assert.equal(a.encabezados.length, 1);
  assert.equal(a.encabezados[0].xMonto, 544, "el borde DERECHO es la `x` derecha del rótulo MONTO");
  assert.equal(a.pie.cargos.v, 200000);
  assert.equal(a.pie.abonos.v, 500000);
  // Y el PIE NO comparte columna con el detalle: es el error natural de cometer.
  assert.equal(a.pie.cargos.x, 522, "TOTAL CARGOS cierra a 22 pt del rótulo MONTO");
  assert.equal(a.pie.abonos.x, 559, "y TOTAL ABONOS a 15 pt del otro lado");
  assert.ok(Math.abs(a.pie.cargos.x - a.encabezados[0].xMonto) > TOL_COLUMNA_MONTO_HSBC,
    "derivar la columna DEL PIE metería la tabla vecina en la suma de movimientos");
});

test("§H-18b — el borde IZQUIERDO se ancla en la PALABRA `Movimiento`, no en el token vecino", () => {
  // MEDIDO sobre los estados reales: entre `Movimiento` y `Monto` el OCR devuelve un resto de
  // la raya de la celda como token propio (`iv`, x2 = 517). Anclarse en `fila[k-1]` se queda
  // con esa basura y deja fuera TODOS los cargos, que cierran en 519-530. El nombre es la
  // autoridad (misma doctrina que §D1); un token adyacente no es un nombre.
  const a = alcanceDelDesgloseHSBC(hsbcDesglose());
  assert.equal(a.encabezados[0].xIzq, 380, "el final de `Movimiento`, no el del resto de raya (517)");
  // Y el fixture TRAE ese resto de raya — si no, este test no probaría nada.
  const enc = agruparFilas(hsbcDesglose()[0].palabras)[0];
  assert.ok(enc.some((w) => w.texto === "iv" && w.x2 === 517), "el resto de raya está en el fixture");
});

test("§H-19 — la columna de MONTO es ASIMÉTRICA: admite los cargos (izquierda) y el abono (derecha)", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  const dentro = [];
  for (const { pagina, i, f } of filasDe(paginas)) {
    if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const v = montoDelDesgloseHSBC(f, col);
    if (v !== null) dentro.push(v);
  }
  // los dos cargos (x2 = 519 y 523, a la IZQUIERDA del rótulo) + el abono (x2 = 551, a la
  // derecha). NI la fila cuyo importe cae en la columna de descripción (x2 = 350), NI la de a
  // meses (3 importes, la corta la silueta), NI la de después del pie (fuera de alcance).
  assert.deepEqual(dentro.sort((x, y) => x - y), [76544, 123456, 500000]);
  // Y la regla VIEJA —simétrica alrededor del rótulo— se queda sólo con el abono: eso ES el
  // «CERO filas de cargo en la columna de MONTO» de los recibos 0129 y 0132, reproducido acá.
  const simetrica = [];
  for (const { pagina, i, f } of filasDe(paginas)) {
    if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const w = f.find((x) => formaToken(x.texto) === "IMPORTE" && Math.abs(x.x2 - col.xMonto) <= TOL_COLUMNA_MONTO_HSBC);
    if (w) simetrica.push(parseImporteACentavos(w.texto));
  }
  assert.deepEqual(simetrica, [500000], "la ventana simétrica sólo ve el abono: cero cargos");
});

test("§H-20 — el CUADRE del fixture cierra por lado, que es el contrato que esto tiene que sostener", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  let cargos = 0, abonos = 0;
  for (const { pagina, i, f } of filasDe(paginas)) {
    const tk = f.map((w) => w.texto);
    if (!esMovimientoHSBC(tk)) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const v = montoDelDesgloseHSBC(f, col);
    if (v === null) continue;
    if (/su pago/.test(tk.join(" ").toLowerCase())) abonos += v; else cargos += v;
  }
  assert.equal(cargos, a.pie.cargos.v, "Σ de los cargos == TOTAL CARGOS");
  assert.equal(abonos, a.pie.abonos.v, "Σ de los abonos == TOTAL ABONOS");
});

test("§H-21 — los DOS bordes son load-bearing, cada uno por su lado y por su propia razón", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  const sumar = (col) => {
    let s = 0;
    for (const { pagina, i, f } of filasDe(paginas)) {
      if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
      const c = esFilaDelDesgloseHSBC(a, pagina, i);
      if (!c.dentro) continue;
      const v = montoDelDesgloseHSBC(f, { ...c, ...col });
      if (v !== null) s += v;
    }
    return s;
  };
  // Con los bordes que el documento declara, la Σ de los TRES es cargos + abonos.
  assert.equal(sumar({}), 200000 + 500000);
  // (a) EL BORDE IZQUIERDO, corrido hasta la columna de DESCRIPCIÓN: entra un importe que no es
  //     de esta columna. Es el borde que impide que la descripción aporte al cuadre.
  assert.ok(sumar({ xIzq: 300 }) > 200000 + 500000, "sin el borde izquierdo entra un importe ajeno");
  // (b) EL BORDE DERECHO sigue siendo la tolerancia MEDIDA (14 pt sobre el rótulo). Estrecharlo
  //     deja fuera el abono, que cierra a +7: la tolerancia no es decoración de ese lado.
  assert.equal(montoDelDesgloseHSBC(
    agruparFilas(paginas[0].palabras).find((f) => f.some((w) => w.texto === "PAGO")),
    { xMonto: a.encabezados[0].xMonto, xIzq: a.encabezados[0].xIzq }, 5,
  ), null, "con la tolerancia derecha estrechada, el abono se pierde");
  // (c) SIN borde izquierdo declarado no se inventa uno: la fila no entra.
  assert.equal(montoDelDesgloseHSBC(
    agruparFilas(paginas[0].palabras).find((f) => f.some((w) => w.texto === "COMERCIO")),
    { xMonto: 544, xIzq: null },
  ), null, "fail-closed: sin los dos bordes, no hay columna");
});

test("§H-22 — TRES fracasos, TRES motivos: sin encabezado, sin pie, y el pie ILEGIBLE", () => {
  const paginas = hsbcDesglose();
  const sinEnc = paginas.map((p) => ({ ...p, palabras: p.palabras.filter((w) => !/Descripcion/i.test(w.texto)) }));
  assert.deepEqual(alcanceDelDesgloseHSBC(sinEnc), { ok: false, motivo: "desglose-sin-encabezado" });
  const sinPie = paginas.map((p) => ({ ...p, palabras: p.palabras.filter((w) => !/^TOTAL$/i.test(w.texto)) }));
  assert.deepEqual(alcanceDelDesgloseHSBC(sinPie), { ok: false, motivo: "desglose-sin-pie" });
  // El filete de la celda pegado al importe: el juez ESTÁ impreso y no se pudo leer. Es lo que
  // pasa en los 8 estados reales, y NO comparte motivo con "no hay pie" a propósito.
  const danado = alcanceDelDesgloseHSBC(parsePaginas(leer("estado-hsbc-pie-danado.xhtml")));
  assert.deepEqual(danado, { ok: false, motivo: "pie-de-cargos-ilegible" });
});

test("§H-23 — el rótulo del pie de HSBC va SIN `de`, y una fila fuera de alcance NO es del desglose", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  // El documento imprime `TOTAL CARGOS`: si el ancla exigiera el `de` (como santander-crédito
  // §B11) no habría pie en ninguno de los 8. Se comprueba que ESTE fixture, que lo imprime sin
  // `de`, forma pie — y que la variante con `de` también entra (el regex cubre las dos).
  assert.equal(a.ok, true);
  const conDe = paginas.map((p) => ({
    ...p,
    palabras: p.palabras.flatMap((w) => (/^CARGOS$/.test(w.texto) || /^ABONOS$/.test(w.texto)
      ? [{ ...w, x: w.x - 12, x2: w.x - 4, texto: "DE" }, w] : [w])),
  }));
  assert.equal(alcanceDelDesgloseHSBC(conDe).ok, true, "la variante con `de` no se rompe");
  // La fila fechada que el fixture pone DESPUÉS del pie queda fuera, con su columna y todo.
  const despues = filasDe(paginas).find(({ f }) => f.some((w) => /DESPUESDELPIE/.test(w.texto)));
  assert.equal(esFilaDelDesgloseHSBC(a, despues.pagina, despues.i).dentro, false);
});
