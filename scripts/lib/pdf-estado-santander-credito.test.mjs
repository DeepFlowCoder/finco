// Tests de pdf-estado — santander-crédito (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePaginas, agruparFilas, formaToken, extraerMovimientos, extraerTotales,
  verificarContraTotales, PERFILES, parseFechaBBVA, parseFechaSantanderCredito,
  extraerTotalesSantanderDebito, esMovimientoHSBC, extraerTotalesSantanderCredito,
  bandasDeTotalesSantanderCredito, redaccionesDePieNoReconocidas, renglonesDePie,
  REDACCIONES_DE_PIE, limiteDetalleSantanderCredito,
} from "./pdf-estado.mjs";
import { asercionSeriaPosible, payloadDeAsercionDeIngesta } from "./aserciones.mjs";
import { tresNumeros } from "./tres-numeros.mjs";
import { glosaDeMotivo, identidadInterna, veredictoIngesta } from "./veredicto-explicable.mjs";
import { claveDePerfil } from "./perfil-de-artefacto.mjs";
import { leer, debito, pagsDebito } from "../../tests/herramientas/pdf-estado-ayudas.mjs";

// ─── SPEC-F2§B11 — santander-crédito (Fiesta Rewards · likeu · Unique Rewards) ───────────────
// Fixture SINTÉTICO: cifras y comercios inventados. La ESTRUCTURA que reproduce sí está
// medida contra los 21 estados reales, por el canal leak-safe (formas, coordenadas, conteos).
const credito = () => PERFILES["santander-crédito"];
const pagsCredito = () => parsePaginas(leer("estado-santander-credito-sintetico.xhtml"));

test("§SC-1 — la silueta se ancla a la FECHA explícita: un renglón de LEYENDA con importe NO es un movimiento", () => {
  // MEDIDO sobre los 21: la firma dominante de las filas con importe es `TXT|IMPORTE` en los
  // tres productos — la MISMA que tienen los renglones del resumen y de las leyendas. Un
  // predicado por firma habría capturado el estado entero, incluida su letra chica.
  const p = credito();
  assert.equal(p.esMovimiento(["05-ENE-2026", "06-ENE-2026", "TIENDA", "SINTETICA", "1,000.00"]), true);
  assert.equal(p.esMovimiento(["SALDO", "DEUDOR", "TOTAL", "12,000.00"]), false, "una etiqueta con importe no es un movimiento");
  assert.equal(p.esMovimiento(["EL", "PAGO", "MINIMO", "ES", "EL", "MONTO", "1,234.56"]), false, "ni un renglón de leyenda");
  assert.equal(p.esMovimiento(["05-ENE-2026", "06-ENE-2026", "1,000.00"]), false, "sin descripción no se captura");
  // …y no se rompe si el OCR ensucia la descripción: la fecha es lo que no se mueve.
  const sucia = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.map((w) => (/^TIENDA$/.test(w.texto) ? { ...w, texto: "T1END4" } : w)),
  }));
  assert.equal(extraerMovimientos(sucia, { periodo: "2026-01", perfil: credito() }).filas.length, 4);
});

test("§SC-1b — Vision: el mes con homoglifos se lee sólo en santander-crédito", () => {
  const cirilica = "15-МAR-2026";
  assert.equal(parseFechaBBVA(cirilica), null, "ANTES medido: el parser ASCII rechaza la fecha Vision");
  assert.deepEqual(parseFechaSantanderCredito(cirilica), { dia: 15, mes: 3, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("[15-MAR-2026"), { dia: 15, mes: 3, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-A6O-2026"), { dia: 15, mes: 8, anio: 2026 });
  assert.equal(parseFechaSantanderCredito("15-XYZ-2026"), null, "el vocabulario de meses sigue cerrado");
  assert.equal(parseFechaSantanderCredito("15-MAR-2026COLA"), null, "una cola arbitraria no se recorta");

  const fila = [cirilica, "16-MAR-2026", "PAGO", "SINTETICO", "1,000.00"];
  assert.equal(credito().esMovimiento(fila), true, "el perfil medido recupera la fila sintética");
  assert.equal(PERFILES.bbva.esMovimiento(fila), false, "BBVA conserva el parser ASCII");
  assert.equal(PERFILES.hsbc.esMovimiento(fila), false, "HSBC conserva el parser ASCII");
  assert.equal(credito().esMovimiento(["SALDO", "DEUDOR", "TOTAL", "12,000.00"]), false,
    "la ampliación no captura una leyenda con importe");
});

test("§SC-2 — el SIGNO no está en la fila: lo pone la TABLA DE COMPOSICIÓN, con el cargo por default", () => {
  // MEDIDO sobre las 159 filas capturadas de Fiesta: CERO traen un token `+`/`-` y CERO traen
  // el importe con signo pegado. Ni el truco de la COLUMNA (santander-débito) ni el del TOKEN
  // DE SIGNO (bbva) aplican; queda el ancla, como en amex §B3b.
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  assert.equal(r.ok, true);
  assert.deepEqual(r.filas.map((f) => Math.sign(f.monto_centavos)), [-1, -1, -1, 1],
    "los cuatro importes se imprimen POSITIVOS; el ancla es lo único que los separa");
  assert.equal(r.meta.composicion.porClase["pago/credito"].n, 1);
  assert.equal(r.meta.composicion.porClase["pago/credito"].firma, 1);
  assert.equal(r.meta.composicion.porClase["transaccion-comun"].n, 3);
  assert.equal(r.meta.composicion.porClase["transaccion-comun"].firma, -1);
  // SPEC-F2§MANUAL — cada fila dice si su dirección la puso un ANCLA o el default de la tabla.
  // Es la forma que aprende `direccion-mal-leida`; un booleano, nunca la clase ni el texto.
  assert.deepEqual(r.filas.map((f) => f.ancla_de_clase), [false, false, false, true]);
});

test("§MANUAL — sin tabla de composición la fila NO lleva `ancla_de_clase` (débito: la dirección es la COLUMNA)", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-santander-debito-sintetico.xhtml")), { periodo: "2026-01", perfil: PERFILES["santander-débito"] });
  assert.equal(r.ok, true);
  assert.ok(r.filas.length > 0);
  assert.ok(r.filas.every((f) => !("ancla_de_clase" in f)));
});

test("§SC-3 — totales: el importe se toma A LA DERECHA de su etiqueta (el resumen es de DOS columnas)", () => {
  // `agruparFilas` fusiona las dos columnas por banda: en la MISMA fila visual conviven la
  // etiqueta izquierda con su importe y la derecha con el suyo. "El último de la fila" (camino
  // genérico) y "el primero" (camino bbva) devuelven los dos el importe del vecino.
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, 1000000, "columna izquierda");
  assert.equal(t.saldo_cierre, 1200000, "columna derecha de la MISMA fila");
  assert.equal(t.saldo_a_meses, 250000);
  assert.equal(t.cargos, 380000);
  assert.equal(t.pagos, 400000);
});

test("§SC-4 — el VETO: el renglón de LEYENDA que EXPLICA el saldo deudor no se hace pasar por el saldo", () => {
  // El señuelo vive ARRIBA del bloque bueno y en SU MISMA columna, así que lo único capaz de
  // rechazarlo es el veto. Sin él, la aserción de saldo del mes salía de un texto legal.
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.saldo_cierre, 1200000);
  assert.notEqual(t.saldo_cierre, 9999999, "el importe del renglón de leyenda NO es el cierre");
});

test("§SC-5 — `TOTAL DE CARGOS` y `TOTAL DE ABONOS` tienen que compartir COLUMNA: si no, no hay par", () => {
  // El detalle viene SECCIONADO por plástico y un estado puede traer más de un pie. Un par
  // armado a pedazos no existe en el documento — y ese par es el JUEZ del cuadre.
  const desalineado = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.map((w) => (Math.abs(w.y - 224) < 1 && formaToken(w.texto) === "IMPORTE"
      ? { ...w, x: w.x - 120, x2: w.x2 - 120 } : w)),
  }));
  const t = extraerTotalesSantanderCredito(desalineado);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-formado", "las etiquetas están; el PAR no");
});

test("§SC-6 — la sección A MESES viene DESPUÉS del pie y queda FUERA, contada y con motivo", () => {
  // Sus filas tienen la MISMA forma (fecha + importe) y el pie NO las totaliza. Sumarlas no da
  // "un poco de más": rompe el cuadre en la dirección que parece daño de lectura, y manda a
  // curar lo que no está roto. Medido en vivo: doc 1 sumaba 1 fila de más, doc 5 sumaba 3.
  const p = credito();
  const pgs = pagsCredito();
  assert.deepEqual(p.limiteDeDetalle(pgs), { pagina: 2, fila: 11 }, "el límite lo declara el documento: su pie");
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: p });
  assert.equal(r.filas.length, 4, "sólo el detalle que el pie totaliza");
  assert.equal(r.meta.candidatas, 6, "las de a meses SÍ son candidatas: no desaparecen");
  assert.deepEqual(r.omitidas.map((o) => o.motivo), ["fuera-del-detalle-cuadrable", "fuera-del-detalle-cuadrable"]);
  assert.equal(r.meta.conteo_consistente, true, "incluidas + omitidas === candidatas");
});

test("§SC-7 — el CUADRE corre contra el pie del propio estado, y MUERDE", () => {
  const p = credito();
  const pgs = pagsCredito();
  const t = extraerTotalesSantanderCredito(pgs);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: p });
  const v = verificarContraTotales(r.filas, t);
  assert.equal(v.ok, true, "Σ del detalle == −cargos + abonos, al centavo");
  assert.equal(v.direccion, "cuadra");
  // …y si las filas de a meses entraran (el guard de alcance apagado), el cuadre se rompe.
  const sinLimite = { ...p, limiteDeDetalle: undefined };
  const r2 = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimite });
  assert.equal(r2.filas.length, 6);
  assert.equal(verificarContraTotales(r2.filas, t).ok, false, "el guard de alcance es PORTANTE");
});

test("§SC-8 — sin pie NO hay cuadre: `totales-incompletos` DICE cuál etiqueta falta", () => {
  // Es la forma MEDIDA de los 7 estados de `likeu`: no imprimen (o el OCR no recupera) el pie
  // del detalle. Un motivo que no nombre la etiqueta manda a buscar a ciegas.
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  const t = extraerTotalesSantanderCredito(sinPie);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes.sort(), ["cargos", "pagos"]);
});

test("§SC-9 — el perfil no finge lo que no midió, y una tarjeta sigue sin saldo por movimiento", () => {
  const p = credito();
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos", "leerSaldo"]) {
    assert.equal(campo in p, false, `no se declara ${campo}: ausente, no en cero`);
  }
  // `calibrar` SALIÓ de esa lista el 2026-09-16, y con una medición detrás: el encabezado del
  // detalle no se hallaba en 9 de 9 estados de `likeu` y el pie en 8 de 9 (§B11-EST). Lo que el
  // perfil calibra ahora es la ESTRUCTURA de la página, inferida de ella. Y NO es fail-closed
  // como el de `santander-débito` —allá decide el signo— así que un documento del que no se
  // infiere nada sigue entrando exactamente como antes: `ok:true` dice «se miró».
  assert.equal(typeof p.calibrar, "function");
  const vacio = p.calibrar([{ numero: 1, palabras: [] }]);
  assert.equal(vacio.ok, true, "calibrar acá NO puede rechazar un documento");
  assert.equal(vacio.pie, null, "y no finge haber hallado una tabla donde no hay ninguna");
  assert.equal(p.corte, null, "la fecha viene explícita en la fila: el corte no participa");
  assert.equal(p.convencionSaldo, "deuda");
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: p });
  assert.ok(r.filas.every((f) => f.saldo_centavos === null), "ninguna tarjeta imprime saldo por movimiento");
});

test("§SC-10 — UN lector para los TRES productos, y los perfiles viejos no se movieron", () => {
  // Medido: Fiesta, likeu y Unique imprimen el MISMO resumen en las MISMAS columnas y comparten
  // la firma dominante de fila. Tres perfiles habrían sido tres copias del mismo hecho.
  // (La nota del recibo 0113 —"no hay silueta única"— queda ENMENDADA por esta medición.)
  assert.equal(claveDePerfil("santander/Fiesta Rewards"), "santander-crédito");
  assert.equal(claveDePerfil("santander/likeu"), "santander-crédito");
  assert.equal(claveDePerfil("santander/Unique Rewards"), "santander-crédito");
  assert.ok(PERFILES["santander-crédito"], "y esa clave YA tiene lector: deja de caer a generico");
  // control de no-regresión sobre los perfiles que ya existían
  const amex = extraerTotales(parsePaginas(leer("estado-sintetico.xhtml")), PERFILES.generico);
  assert.equal(amex.verificable, false, "generico sigue sin declarar totales");
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  // §D1 — bbva SÍ declara alcance desde el cajón aparte, y por eso el control cambió de sentido:
  // lo que se fija ahora es que declararlo NO mueve un estado SIN sección después del pie. Este
  // fixture no la tiene: mismas 3 filas, cajón vacío. (El estado que SÍ la tiene: §D1-CAJON.)
  assert.equal(bbva.filas.length, 3, "un estado sin sección tras el pie no se mueve");
  assert.equal(bbva.fueraDelDetalle.length, 0, "y no captura nada: no hay nada que capturar");
  assert.equal(typeof PERFILES.bbva.limiteDeDetalle, "function");
  assert.equal(typeof PERFILES["santander-débito"].limiteDeDetalle, "function",
    "débito también declara dónde termina SU tabla");
  assert.equal(typeof PERFILES.generico.limiteDeDetalle, "undefined", "el hook sigue siendo opt-in");
});

// ── SPEC-F2§H1 — LA BANDA DE santander-crédito: calibrada, NO cableada (recibo 0120) ─────────
test("§SC-11 — la banda cubre los DOS bloques y se DERIVA de ellos, no de una `y`", () => {
  // Son dos y hacen falta los dos: el RESUMEN alimenta la aserción de saldo y el PIE alimenta
  // el cuadre. Una banda que cubriera uno solo dejaría al documento sin uno de sus dos jueces.
  const bandas = bandasDeTotalesSantanderCredito(pagsCredito());
  assert.equal(bandas.length, 2, "el resumen y el pie, cada uno con la suya");
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.verificable, true, "el fixture forma los dos bloques (si no, esto no prueba nada)");
  // MEDIDO sobre los 17 estados: el resumen cae en una página y el pie en otra. Que estén en
  // páginas distintas es lo que hace imposible que se solapen — no una suerte que se asume.
  assert.equal(new Set(bandas.map((b) => b.numero)).size, 2, "cada bloque en SU página");
  // Y son las bandas de los BLOQUES: mover el documento las mueve. Una `y` fija no se movería.
  const corridas = pagsCredito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandasDeTotalesSantanderCredito(corridas),
    bandas.map((b) => ({ numero: b.numero, y0: b.y0 + 100, y1: b.y1 + 100 })));
});

test("§SC-12 — sin los DOS bloques NO hay banda: falta uno y no se devuelve el otro", () => {
  // Fail-closed: media banda leería media página con la otra configuración y dejaría el
  // resultado a medio camino entre las dos lecturas, que es justo lo que no se puede diagnosticar.
  const sinPie = pagsCredito().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => w.texto !== "CARGOS" && w.texto !== "ABONOS"),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).verificable, false);
  assert.deepEqual(bandasDeTotalesSantanderCredito(sinPie), []);
});

test("§SC-13 — CALIBRADA PERO NO CABLEADA: el perfil de crédito NO declara `lecturaOcr`", () => {
  // La medición sobre los 17 estados reales (recibo 0120): la región da EXACTAMENTE lo mismo
  // que la lectura sola, CERO de los 17 cuadran en ninguna configuración, y las que forman más
  // bloque lo hacen metiendo documentos como `descuadre-explicable`. Cablearla sería cambiar
  // rechazos nombrados por ingestas tranquilizadoras sobre una lectura a medias.
  assert.equal("lecturaOcr" in credito(), false,
    "el desbloqueante de esta tarjeta es el DETALLE, no el bloque: no lee dos veces hasta que cuadre");
  // Pero la banda existe y responde al documento, para que el día que el detalle esté a la
  // altura cablearla sea una línea y no una recalibración (mismo criterio que `esMovimientoHSBC`).
  assert.equal(typeof bandasDeTotalesSantanderCredito, "function");
  assert.ok(bandasDeTotalesSantanderCredito(pagsCredito()).length > 0);
});

// El pie SIN el `DE`: la forma MEDIDA de los estados reales que imprimen `TOTAL CARGOS`. Se
// construye quitándole al fixture esa palabra — una sola fuente de verdad para la maqueta, y el
// sabotaje queda a la vista en el test que lo usa.
const pagsCreditoPieSinDE = () => pagsCredito().map((pg) => ({
  ...pg,
  palabras: pg.palabras.filter((w) => !(w.texto === "DE" && (Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1))),
}));

test("§SC-14 — el pie que dice `TOTAL CARGOS` se LEE, y su ancla sale de la MISMA lista que el alcance", () => {
  // MEDIDO sobre los estados reales del capitán (recibo 0207, los 21 por el canal leak-safe): TRES
  // documentos imprimen `TOTAL CARGOS` / `TOTAL ABONOS`, sin el `DE`, y cada uno imprime
  // EXACTAMENTE UN renglón de cada uno (`renglonesDePie` ⇒ 2). El alcance reconocía esa redacción
  // desde el recibo 0131 —corta bien el detalle— y el LOCALIZADOR no, porque tenía su ancla
  // escrita a mano: el pie se ENCONTRABA y no se LEÍA, y el estado salía rechazado.
  //
  // El ensanche estuvo MEDIDO Y RECHAZADO por el recibo 0120 con UN motivo: metería 10 estados
  // TIPIFICADOS. Esa premisa la vació el recibo 0146 (`operandos_de_dos_bloques` ⇒ §B10 no
  // tipifica este perfil), y el capitán pidió el ensanche el 2026-09-24. Lo que queda es el
  // CUADRE, y ése no se tocó — su mitad está en §SC-15.
  const t = extraerTotalesSantanderCredito(pagsCreditoPieSinDE());
  assert.equal(t.verificable, true, "el documento imprimió su pie: ahora se puede leer");
  assert.equal(asercionSeriaPosible(t).posible, true, "y produce aserción de saldo");
  assert.equal(t.operandos_de_dos_bloques, true, "sigue declarando que junta dos bloques");
  // …y lee lo MISMO que la redacción estricta: ensanchar el ancla no cambia qué renglón se lee.
  const estricto = extraerTotalesSantanderCredito(pagsCredito());
  assert.deepEqual(t, estricto, "mismo documento, misma lectura: la palabra `DE` no era un dato");
  // UNA sola definición de las redacciones: el localizador DERIVA su ancla de `REDACCIONES_DE_PIE`.
  // Se mide en el FUENTE (la lección de 0191: dos literales idénticos son `===`, así que comparar
  // valores no mide una sola definición). El ancla vieja `/^total de cargos/` estaba escrita en el
  // localizador Y la lista la tenía: ése era el hueco.
  const aca = dirname(fileURLToPath(import.meta.url)), familia = ["pdf-estado.mjs", ...readdirSync(join(aca, "pdf-estado")).map((f) => `pdf-estado/${f}`)];
  const fuente = familia.map((f) => readFileSync(join(aca, f), "utf8")).join("\n").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.equal((fuente.match(/\/\^total de cargos/g) || []).length, 1,
    "la redacción se escribe UNA vez, en `REDACCIONES_DE_PIE`; el localizador la deriva");
  assert.equal(REDACCIONES_DE_PIE.filter((v) => v.campo === "cargos" && v.leElLocalizador).length, 2,
    "las DOS redacciones de `cargos` son ancla hoy; si alguien agrega una, se agrega ahí y nada más");
});

test("§SC-15 — EL CUADRE SIGUE SIENDO EL JUEZ: pie que se forma y NO cuadra no entra, y no se tipifica", () => {
  // La mitad obligatoria del ensanche. Leer el pie donde antes no se leía sólo puede ser correcto
  // si lo que decide sigue siendo el cuadre: acá el pie se lee PERFECTO (las dos etiquetas, sus
  // dos importes, misma columna y misma página) y la Σ del detalle no da contra lo declarado.
  const noCuadra = parsePaginas(leer("estado-santander-credito-pie-sin-de-no-cuadra.xhtml"));
  const t = extraerTotalesSantanderCredito(noCuadra);
  assert.equal(t.verificable, true, "el pie se forma (si no, este test no prueba nada)");
  const r = extraerMovimientos(noCuadra, { periodo: "2026-01", perfil: credito() });
  const ver = verificarContraTotales(r.filas, t, credito().tolerancia_centavos ?? 0);
  assert.equal(ver.ok, false, "y NO cuadra: el juez lo ve");
  // …y no hay puerta de escape: sin identidad §B10 no puede tipificarlo (recibo 0146).
  const ident = identidadInterna(t, { convencion: credito().convencionSaldo });
  assert.equal(ident.verde, false);
  assert.equal(ident.motivo, "operandos-de-dos-bloques");
  const vd = veredictoIngesta({
    totales: t, verif: { ...ver, verificable: true },
    convencion: credito().convencionSaldo, perfil: "santander-crédito",
  });
  assert.equal(vd.veredicto, "bloquea", "o cuadra EXACTO, o no entra: `descuadre-explicable` está cerrado acá");
  assert.equal(vd.motivo, "operandos-de-dos-bloques", "y lo bloquea la guarda 1, sin tipificar nada");
  // Y el hermano que SÍ cuadra entra, para que esto no sea un "nada entra nunca".
  const cuadra = parsePaginas(leer("estado-santander-credito-pie-sin-de.xhtml"));
  const tc = extraerTotalesSantanderCredito(cuadra);
  const rc = extraerMovimientos(cuadra, { periodo: "2026-01", perfil: credito() });
  assert.equal(verificarContraTotales(rc.filas, tc, 0).ok, true, "el gemelo que cuadra sí pasa el juez");
});

test("§SC-15b — `pie-con-redaccion-no-reconocida` es INALCANZABLE hoy, y se declara", () => {
  // Con las cuatro redacciones como ancla, `redaccionesDePieNoReconocidas` no tiene nada que
  // reportar y ese motivo no lo puede emitir ningún documento. Se conserva —con su glosa— porque
  // es la puerta de la PRÓXIMA variante: se agrega con `leElLocalizador: false` y vuelve a hablar.
  // Inalcanzable-hoy declarado y MEDIDO, como `se_abre` en 0170 y `no-confiable` en 0177.
  assert.equal(REDACCIONES_DE_PIE.filter((v) => !v.leElLocalizador).length, 0,
    "ni una redacción fuera del ancla: por eso el diagnóstico calla");
  assert.deepEqual(redaccionesDePieNoReconocidas(pagsCreditoPieSinDE()), []);
  assert.deepEqual(redaccionesDePieNoReconocidas(pagsCredito()), []);
  assert.ok(glosaDeMotivo("pie-con-redaccion-no-reconocida"),
    "la glosa se queda: el día que el flag vuelva a `false`, el motivo ya tiene palabras");
});

test("§SC-16 — la redacción ESTRICTA no se movió, y una sin pie sigue diciendo `totales-incompletos`", () => {
  // Los dos lados del guard: el documento que dice `TOTAL DE CARGOS` sigue formando su bloque, y
  // el que no imprime pie ALGUNO conserva su motivo de siempre. Un diagnóstico nuevo que se coma
  // a los dos viejos taparía justo lo que vinieron a distinguir.
  assert.equal(extraerTotalesSantanderCredito(pagsCredito()).verificable, true);
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).motivo, "totales-incompletos");
  assert.deepEqual(redaccionesDePieNoReconocidas(sinPie), [],
    "sin renglón no hay redacción que reportar: `ciego` y `vacía` son niveles distintos");
});

test("§SC-17 — el ALCANCE reconoce la redacción variante: un pie sin `DE` no deja la sección A MESES adentro", () => {
  // El defecto medido (recibo 0131): el alcance preguntaba "¿dónde está el pie?" con la
  // definición del LOCALIZADOR, que es estricta. En los estados que dicen `TOTAL CARGOS` el
  // límite salía `null` ⇒ sin límite ⇒ la sección A MESES —que el pie NO totaliza— entraba
  // entera al cuadre, y la sobre-captura se lee después como daño de lectura del DETALLE.
  const sinDE = pagsCreditoPieSinDE();
  const lim = limiteDetalleSantanderCredito(sinDE);
  assert.ok(lim, "el documento imprimió su pie: el alcance tiene que encontrarlo igual");
  // …y el efecto que importa: las filas de A MESES quedan FUERA, contadas y con motivo.
  const r = extraerMovimientos(sinDE, { periodo: "2026-01", perfil: credito() });
  const fuera = r.omitidas.filter((o) => o.motivo === "fuera-del-detalle-cuadrable");
  assert.ok(fuera.length > 0, "la sección A MESES se omite CON MOTIVO, no en silencio");
  // El límite es el MISMO que con la redacción estricta: reconocer las dos no lo adelanta.
  assert.deepEqual(lim, limiteDetalleSantanderCredito(pagsCredito()),
    "las dos redacciones son mutuamente excluyentes por documento: el límite no se mueve");
  // Y el conteo sigue reconciliando: toda candidata cae en incluida u omitida.
  assert.equal(r.meta.conteo_consistente, true);

  // EL ANCLA NOMBRA EL PIE, NO "CUALQUIER TOTAL". Sin esta mitad, ensanchar el alcance a
  // `/^total/` no pone rojo NADA (medido: el sabotaje no mordía) — y un ancla así se lleva por
  // delante el primer renglón que empiece con `TOTAL`, cortando el detalle ANTES de que empiece.
  // Los estados reales medidos hoy no traen ese renglón; el guard expresa la INTENCIÓN, no la
  // suerte de esta tanda.
  const conTotalAjeno = pagsCredito().map((pg) => {
    if (!pg.palabras.some((w) => Math.abs(w.y - 210) < 1)) return pg;
    const y = 198; // por ENCIMA del pie (210) y en su propia fila: |198 − 210| > tol de agruparFilas
    return {
      ...pg,
      palabras: [...pg.palabras,
        { x: 48, y, x2: 76, texto: "TOTAL" },
        { x: 80, y, x2: 108, texto: "DE" },
        { x: 112, y, x2: 150, texto: "PUNTOS" },
      ],
    };
  });
  // Se afirma sobre el CONTENIDO del renglón señalado, no sobre su índice: meter una fila por
  // encima corre los índices de todas las de abajo, y comparar índices mediría eso en vez del ancla.
  const lim2 = limiteDetalleSantanderCredito(conTotalAjeno);
  assert.ok(lim2, "el pie sigue estando");
  const pg2 = conTotalAjeno.find((p) => p.numero === lim2.pagina);
  const textoDelLimite = agruparFilas(pg2.palabras)[lim2.fila].map((w) => w.texto).join(" ").toLowerCase();
  assert.match(textoDelLimite, /^total de (cargos|abonos)/,
    "`TOTAL DE PUNTOS` no es el pie: el alcance no puede cortar el detalle en cualquier renglón que empiece con TOTAL");
});

test("§SC-18 — IMPRESO Y CIEGO NO ES «no entregó totales»: etiqueta del pie + importe ilegible tiene motivo propio", () => {
  // El caso que separa las dos cosas: el documento dice `TOTAL DE CARGOS` —la redacción que el
  // localizador SÍ lee— y su importe no parsea, así que la etiqueta nunca entra en `vistas` y el
  // campo queda faltante. Es el defecto MEDIDO de hsbc (el filete de la celda se pega al importe,
  // recibo 0119 §5).
  //
  // Hasta el recibo 0207 esto salía `totales-incompletos`, cuya glosa AFIRMA que "el documento no
  // entregó los cuatro campos del bloque de totales" — y eso es la distinción `ciego`/`vacía` de
  // `cobertura-declarada.mjs` colapsada: el documento SÍ los entregó, lo que no se pudo es LEER
  // uno. Con el ancla ensanchada el colapso se vuelve más frecuente (ya no hay una redacción sin
  // ancla que lo tape), así que se le da su motivo, hermano exacto de `importe-del-bloque-ilegible`
  // en santander-débito (recibo 0154). NO HABILITA NADA: cambia el motivo, jamás el rechazo.
  const sinImporteEnElPie = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.filter((w) => !((Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1) && w.x > 500)),
  }));
  const t = extraerTotalesSantanderCredito(sinImporteEnElPie);
  assert.equal(t.verificable, false);
  assert.equal(asercionSeriaPosible(t).posible, false, "el gate del CLI sigue cerrado");
  assert.equal(t.motivo, "importe-del-pie-ilegible",
    "la redacción es la que el localizador lee: lo que falló es la LECTURA, no el ancla");
  assert.deepEqual(t.ilegibles, ["cargos", "pagos"], "se NOMBRA de qué campo es el importe que no se leyó");
  assert.notEqual(t.motivo, "pie-con-redaccion-no-reconocida",
    "decir «redacción no reconocida» sobre una que SÍ se reconoce es el pecado que 0131 arregló");
  assert.ok(glosaDeMotivo("importe-del-pie-ilegible"),
    "el motivo tiene glosa: un kebab sin traducción enseña a ignorar la línea");
  assert.deepEqual(redaccionesDePieNoReconocidas(sinImporteEnElPie), []);
  // …y ni un importe viaja: lo que sale son nombres de CAMPO y etiquetas de boilerplate.
  for (const campo of ["cargos", "pagos", "saldo_cierre", "saldo_anterior"]) {
    assert.equal(campo in t, false, `no se filtra ${campo}: el pie no se leyó, sólo se NOMBRÓ`);
  }
  // LA OTRA MITAD: un dígito leído como LETRA (el daño real del OCR) cae en el mismo motivo, y
  // `RE_IMPORTE` no se afloja para recuperarlo — el documento no dice qué dígito era.
  const conLetra = parsePaginas(leer("estado-santander-credito-pie-importe-ilegible.xhtml"));
  const tl = extraerTotalesSantanderCredito(conLetra);
  assert.equal(tl.motivo, "importe-del-pie-ilegible");
  assert.deepEqual(tl.ilegibles, ["cargos"], "sólo el campo dañado: el otro lado del pie se leyó bien");
  // Y el que NO imprime pie alguno conserva su motivo de siempre: son tres niveles, no dos.
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).motivo, "totales-incompletos",
    "sin renglón no hay nada impreso que reportar: `ciego` y `vacía` son niveles distintos");
});

test("§SC-19 — los cuatro operandos del cuadre salen de DOS bloques, y el documento lo DICE", () => {
  // EL DEFECTO, medido sobre material que ya estaba en el árbol: este fixture CUADRA EXACTO
  // contra su propio pie (delta 0¢) y la ecuación de los cuatro campos DEJA RESIDUO, porque
  // `cargos`/`pagos` salen del PIE del detalle y los saldos del RESUMEN del periodo — el
  // `SALDO DEUDOR TOTAL` lleva además intereses, IVA y el saldo a meses entero. Sobre ese
  // residuo la guarda 1 emitía `identidad-interna-rota`: "los totales que el propio documento
  // imprime no cierran entre sí", una AFIRMACIÓN FALSA sobre el banco. Es el defecto de los
  // recibos 0121 y 0130, nunca aplicado a este perfil (0140 lo emitió sobre 3 estados reales).
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.operandos_de_dos_bloques, true, "el extractor DECLARA que junta dos bloques");
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  const ver = verificarContraTotales(r.filas, t, 0);
  assert.equal(ver.delta_centavos, 0, "el documento CUADRA EXACTO contra su pie: no hay nada roto que acusar");
  const ident = identidadInterna(t, { convencion: credito().convencionSaldo });
  assert.equal(ident.verde, false, "no se mide ⇒ fail-closed: sin identidad §B10 no tipifica");
  assert.equal(ident.motivo, "operandos-de-dos-bloques");
  assert.notEqual(ident.motivo, "identidad-interna-rota",
    "un mes que cuadra al centavo NO puede salir acusando al banco de imprimir totales inconsistentes");
  assert.ok(glosaDeMotivo("operandos-de-dos-bloques"), "el motivo tiene glosa: un kebab suelto enseña a ignorar la línea");
  // Y NO se le inventa un bloque de flujo: la portada de esta tarjeta imprime SALDOS, no una
  // apertura con sus componentes de cargo y sus pagos. Declarar `resumen` acá sería fabricar
  // una identidad que el documento no imprimió.
  assert.equal("resumen" in t, false);

  // LA DECLARACIÓN ES DEL EMISOR, NO DE LA PAGINACIÓN DE HOY. Lo natural es derivarla de la
  // corrida (`resumen.numero !== pie.numero`) y sobre este documento daría lo mismo, porque acá
  // caen en páginas distintas. Dos bloques pueden compartir página y seguir siendo DOS: si se
  // derivara así, un estado más corto se leería como un bloque solo y volvería el motivo falso.
  // Se prueba METIENDO LOS DOS EN UNA PÁGINA, que es el documento moviéndose bajo la regla.
  const unaSolaPagina = [{
    numero: 1,
    palabras: [
      ...pagsCredito()[0].palabras,
      ...pagsCredito()[1].palabras.map((w) => ({ ...w, y: w.y + 400, y2: (w.y2 ?? w.y) + 400 })),
    ],
  }];
  const t1 = extraerTotalesSantanderCredito(unaSolaPagina);
  assert.equal(t1.verificable, true, "los dos bloques siguen leyéndose");
  assert.equal(t1.operandos_de_dos_bloques, true,
    "comparten página y siguen siendo dos bloques: la declaración no se deriva de dónde cayeron");
});

test("§SC-20 — §B10 NO puede tipificar este perfil, ni cuando los cuatro campos cierran por CASUALIDAD", () => {
  // La consecuencia es BUSCADA (misma forma que 2b/2c/2d, y que §H1 en hsbc): o el mes CUADRA
  // EXACTO, o no entra. Sin este guard, el verde CASUAL de una ecuación que no es identidad
  // abría la puerta de `descuadre-explicable` — la ingesta tranquilizadora que los recibos 0120
  // y 0131 rechazaron con números, entrando por la puerta de atrás.
  const casual = {
    // 1000 − 50 + 150 + 0 = 1100 = cierre: los cuatro cierran, y no porque el documento lo diga.
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 110000, saldo_a_meses: null,
    operandos_de_dos_bloques: true,
  };
  assert.equal(identidadInterna({ ...casual, operandos_de_dos_bloques: undefined },
    { convencion: "deuda" }).verde, true, "CONTROL: sin la declaración, la coincidencia se lee como identidad");
  const v = veredictoIngesta({
    totales: casual,
    verif: { verificable: true, ok: false, direccion: "falta", delta_centavos: -1000 },
    diagnostico: { direccion: "falta", clase: "cargos-falta" },
    convencion: "deuda",
    perfil: "santander-crédito",
  });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "operandos-de-dos-bloques");
  // …y el mes que CUADRA EXACTO sigue entrando verde liso: la guarda 1 no lo toca (el gate a
  // `ok` de la guarda 2 vive detrás, pero el CLI rechaza por el CUADRE, no por §B10).
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(verificarContraTotales(r.filas, t, 0).ok, true,
    "el camino de entrada de este perfil es el CUADRE, y sigue abierto y sin aflojar");
});

test("§SC-21 — el SIGNO del RESUMEN impreso como token propio (`-$`, `-`) pegado al importe NO se pierde", () => {
  // MEDIDO sobre los estados reales del capitán (2026-10-04, canal leak-safe: formas y signos):
  // cuando el banco imprime un saldo A FAVOR pone un `-` delante del `$`, tesseract lo devuelve
  // como un token propio `-$` pegado a la izquierda del importe (tesseract y Vision, las dos), y
  // `importeTrasEtiqueta` —que salta todo lo que no tiene forma de importe— lo tiraba: la
  // aserción salía POSITIVA, o sea una DEUDA donde el papel dice saldo a favor. El cuadre no lo ve
  // (es del PIE), E1/E2 lo pintaban `rota` sin nombre, y E3 quedaba verde cuando los dos meses
  // vecinos se leyeron con el mismo defecto.
  const t = extraerTotalesSantanderCredito(parsePaginas(leer("estado-santander-credito-resumen-con-signo.xhtml")));
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, -1000000, "`-$` pegado ⇒ saldo a favor (la forma MEDIDA)");
  assert.equal(t.saldo_cierre, -1200000, "`-` solo, pegado ⇒ también");
  assert.equal(t.saldo_a_meses, 250000, "CONTROL: un `$` solo no es un signo");
  // …y el gemelo sin los tokens lee lo de siempre: el signo sale del DOCUMENTO, no de la regla.
  const gemelo = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(gemelo.saldo_anterior, 1000000);
  assert.equal(gemelo.saldo_cierre, 1200000);
  // El PIE es el mismo en los dos: el signo del resumen no toca al juez del cuadre.
  assert.equal(t.cargos, gemelo.cargos);
  assert.equal(t.pagos, gemelo.pagos);
  // Un importe que YA trae su signo (`-10,000.00`) no se vuelve a voltear por el `-$` de al lado:
  // dos menos no son un más, son el mismo menos leído dos veces.
  const yaNegativo = parsePaginas(leer("estado-santander-credito-resumen-con-signo.xhtml")).map((pg) => ({
    ...pg, palabras: pg.palabras.map((w) => (w.texto === "10,000.00" && Math.abs(w.y - 140) < 1 ? { ...w, texto: "-10,000.00" } : w)),
  }));
  assert.equal(extraerTotalesSantanderCredito(yaNegativo).saldo_anterior, -1000000);
});

test("§SC-22 — el signo pegado es del RESUMEN y nada más: el PIE no lo lee", () => {
  // ESTRECHO a propósito: el pie se ancla en magnitudes (`cargos`/`pagos` son lados, el signo lo
  // pone la ecuación), y bbva —que sí imprime `TOTAL ABONOS` negativo— tiene su propio lector.
  // Un `-` delante del importe del pie no cambia lo que se lee.
  const pgs = pagsCredito().map((pg) => {
    const pie = pg.palabras.find((w) => /^TOTAL$/.test(w.texto) && pg.palabras.some((v) => v.texto === "CARGOS" && Math.abs(v.y - w.y) < 1));
    if (!pie) return pg;
    const imp = pg.palabras.filter((w) => Math.abs(w.y - pie.y) < 1 && formaToken(w.texto) === "IMPORTE").sort((a, b) => b.x - a.x)[0];
    return { ...pg, palabras: [...pg.palabras, { ...imp, texto: "-", x: imp.x - 8, x2: imp.x - 3 }] };
  });
  const t = extraerTotalesSantanderCredito(pgs);
  assert.equal(t.verificable, true, "el pie se sigue formando (si no, esto no prueba nada)");
  assert.equal(t.cargos, extraerTotalesSantanderCredito(pagsCredito()).cargos, "el pie no hereda el signo");
});

test("§SC-23 — el signo pegado es de `santander-crédito`: el bloque del DÉBITO no lo lee", () => {
  // `importeTrasEtiqueta` es compartido (débito, hsbc, el pie de crédito) y la regla nueva va
  // APAGADA por default: sólo la pide el resumen de crédito. Un `-` pegado a un importe del bloque
  // del débito no cambia nada — ahí el signo lo pone la ECUACIÓN del bloque (`− RETIROS`), y en
  // hsbc el token inmediato al importe es su MARCADOR `(-)`, que un OCR puede leer `-`.
  const base = pagsDebito();
  const conGuion = base.map((pg) => {
    const extra = [];
    for (const f of agruparFilas(pg.palabras)) {
      const txt = f.map((w) => w.texto).join(" ");
      if (!/SALDO PROMEDIO|- RETIROS/.test(txt)) continue;   // los renglones de SALDO INICIAL y de RETIROS
      const imp = f.filter((w) => formaToken(w.texto) === "IMPORTE").at(-1);
      if (imp) extra.push({ ...imp, texto: "-", x: imp.x - 8, x2: imp.x - 3 });
    }
    return { ...pg, palabras: [...pg.palabras, ...extra] };
  });
  const n = conGuion.reduce((a, pg, i) => a + pg.palabras.length - base[i].palabras.length, 0);
  assert.equal(n, 2, "se inyectaron DOS guiones, delante de SALDO INICIAL y de RETIROS (si no, esto no prueba nada)");
  assert.deepEqual(extraerTotalesSantanderDebito(conGuion), extraerTotalesSantanderDebito(base));
});

test("§SC-24 — a month without deferred debt prints «saldo cargos a meses» at zero, and its amount to avoid interest is not lost", () => {
  // The question: does a Santander month without deferred debt lose the amount to avoid interest, as BBVA's did
  // when its statement left the deferred line out? This profile closes on the total debt (`cierreEs: "total"`), so
  // that amount is the total minus the deferred balance, and a deferred balance the reader did not measure leaves
  // it unknown. The standardized statement format prints «Saldo cargos a meses» in every statement (the fixture's
  // header cites it), so in such a month the line is there with a zero: the zero has to reach the ledger as a
  // measured 0, never as an absent null.
  const t = extraerTotalesSantanderCredito(parsePaginas(leer("estado-santander-credito-sin-diferido.xhtml")));
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_a_meses, 0, "the printed 0.00 is a reading, not an absent line");
  const a = payloadDeAsercionDeIngesta({
    institucion: "santander/likeu", periodo: "2026-01", totales: t, convencion: "deuda",
    origenSha: "0".repeat(64), creadaEn: "2026-02-01T00:00:00Z",
  });
  assert.equal(a.payload.saldo_a_meses_centavos, 0, "the ledger keeps the measured zero");
  const n = tresNumeros({ saldo_cierre: a.payload.saldo_cierre_centavos, saldo_a_meses: a.payload.saldo_a_meses_centavos, cierreEs: credito().cierreEs });
  assert.equal(n.pngi.motivo, null);
  assert.equal(n.pngi.centavos, 950000, "the statement's own «PAGO PARA NO GENERAR INTERESES 9,500.00»");
});
