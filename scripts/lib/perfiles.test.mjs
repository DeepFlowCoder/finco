// Tests de perfiles — estado de calibración de los lectores.
// Fixtures 100% SINTÉTICOS: emisores y valores inventados. Cero PDFs, cero datos reales.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  consolidarValidacion, estadoDeCelda, matrizDeCobertura,
  marcarNoAplica, anotarValidacion, DOCS_PARA_CALIBRAR, CAMPOS_PERFIL,
  SEMANTICA_CAMPO, RANGO_PLAUSIBLE,
  anclasCandidatas, elegirPorAncla, censoDeAnclabilidad, marcarSinAncla,
} from "./perfiles.mjs";

const R = (campo, extra = {}) => ({ campo, ancla: `ancla-${campo}`, relacion: "misma-fila-derecha", tipo: "PORCENTAJE", ...extra });
const ok = (documento, valor) => ({ documento, ok: true, valor });
const falla = (documento, motivo) => ({ documento, ok: false, motivo });

// ── consolidarValidacion ───────────────────────────────────────────────────────

test("ROJO — la lib NO devuelve valores, sólo agregados (leak-safe por construcción)", () => {
  // Si la lib devolviera el valor, el CLI podría imprimirlo por descuido. La garantía
  // no puede depender de que alguien se acuerde: el dato no sale de acá.
  const c = consolidarValidacion([ok("ene.pdf", 59.52), ok("feb.pdf", 59.52)]);
  const texto = JSON.stringify(c);
  assert.ok(!texto.includes("59.52"), "ningún valor extraído puede aparecer en la salida");
  assert.equal(c.valores_distintos, 1, "sí devuelve CUÁNTOS distintos, que es lo que importa");
});

test("mismo valor en N documentos ⇒ CALIBRADO", () => {
  const c = consolidarValidacion([ok("ene.pdf", 36), ok("feb.pdf", 36), ok("mar.pdf", 36)], "corte");
  assert.equal(c.resolvieron, 3);
  assert.equal(c.coinciden, true);
  assert.equal(c.calibrado, true);
});

test("ROJO — un solo valor distinto tumba la calibración: no hay mayoría que valga", () => {
  // El campo es contractual: no puede variar entre meses. Si varía, la regla lee otra
  // cosa. Aceptar "2 de 3" sería inventar una tolerancia donde no existe.
  const c = consolidarValidacion([ok("ene.pdf", 36), ok("feb.pdf", 36), ok("mar.pdf", 42)], "corte");
  assert.equal(c.valores_distintos, 2);
  assert.equal(c.coinciden, false);
  assert.equal(c.calibrado, false);
});

test("ROJO — un solo documento NO calibra: sin comparación no hay prueba", () => {
  const c = consolidarValidacion([ok("ene.pdf", 36)]);
  assert.equal(c.resolvieron, 1);
  assert.equal(c.coinciden, true, "trivialmente coincide consigo mismo…");
  assert.equal(c.calibrado, false, "…pero eso no prueba nada");
  assert.equal(DOCS_PARA_CALIBRAR, 2);
});

test("un documento que falla impide calibrar, aunque los demás coincidan", () => {
  // Si el banco cambió el formato en abril, la regla sirve para parte del rango. Eso NO
  // es "calibrado": es "calibrado para el formato nuevo", y hay que verlo.
  const c = consolidarValidacion([ok("may.pdf", 36), ok("jun.pdf", 36), falla("ene.pdf", "ancla-no-encontrada")], "corte");
  assert.equal(c.coinciden, true);
  assert.equal(c.calibrado, false);
  assert.deepEqual(c.motivos, { "ancla-no-encontrada": 1 });
  assert.deepEqual(c.documentos_que_fallaron, [{ documento: "ene.pdf", motivo: "ancla-no-encontrada" }]);
});

test("los motivos de falla se cuentan por tipo — cada uno pide una acción distinta", () => {
  const c = consolidarValidacion([falla("a.pdf", "ancla-ambigua"), falla("b.pdf", "ancla-ambigua"), falla("c.pdf", "ancla-no-encontrada")]);
  assert.deepEqual(c.motivos, { "ancla-ambigua": 2, "ancla-no-encontrada": 1 });
  assert.equal(c.calibrado, false);
});

test("sin documentos: no calibrado, y no revienta", () => {
  const c = consolidarValidacion([]);
  assert.equal(c.calibrado, false);
  assert.equal(c.coinciden, false);
  assert.equal(c.documentos_probados, 0);
});

// ── matriz de cobertura ────────────────────────────────────────────────────────

const perfilBase = () => ({
  version: 1,
  emisores: {
    santander: { reglas: [R("tasa", { validado: { calibrado: true } }), R("corte")] },
    bbva: { reglas: [] },
  },
});

test("estadoDeCelda distingue los cuatro estados", () => {
  const e = perfilBase().emisores;
  assert.equal(estadoDeCelda(e.santander, "tasa"), "calibrado");
  assert.equal(estadoDeCelda(e.santander, "corte"), "sin-validar");
  assert.equal(estadoDeCelda(e.santander, "pago"), "sin-regla");
  assert.equal(estadoDeCelda({ no_aplica: ["tasa"] }, "tasa"), "n/a");
});

test("ROJO — una regla SIN VALIDAR no cuenta como avance", () => {
  // Es justo la que puede estar leyendo el número equivocado sin que nadie se entere.
  // Contarla sería el mismo error que tratar un dato poblado como real.
  const m = matrizDeCobertura(perfilBase());
  assert.equal(m.calibradas, 1);
  assert.equal(m.sin_validar, 1);
  assert.equal(m.completo, false);
});

test("`n/a` NO es un hueco: sale del denominador", () => {
  // Sin esto la matriz nunca llega a 100% en un banco que no imprime la tasa, y el
  // porcentaje deja de significar algo.
  // Los campos se DERIVAN de CAMPOS_PERFIL: escritos a mano, agregar un campo al lector
  // rompía este test por el motivo equivocado (el denominador creció) y tapaba lo que sí
  // afirma (que `n/a` sale de él).
  const noAplica = ["tasa"];
  const conRegla = CAMPOS_PERFIL.filter((c) => !noAplica.includes(c));
  const p = { version: 1, emisores: { hsbc: { no_aplica: noAplica,
    reglas: conRegla.map((c) => R(c, { validado: { calibrado: true } })) } } };
  const m = matrizDeCobertura(p);
  assert.equal(m.no_aplica, noAplica.length);
  assert.equal(m.relevantes, CAMPOS_PERFIL.length - noAplica.length);
  assert.equal(m.pct, 100);
  assert.equal(m.completo, true, "100% con un campo que ese banco no imprime");
});

test("un perfil vacío es 0%, no 100% — y no divide por cero", () => {
  const m = matrizDeCobertura({ version: 1, emisores: {} });
  assert.equal(m.pct, 0);
  assert.equal(m.completo, false);
  assert.equal(m.n_emisores, 0);
});

test("la matriz cubre todos los campos de todos los emisores", () => {
  const m = matrizDeCobertura(perfilBase());
  assert.equal(m.total_celdas, 2 * CAMPOS_PERFIL.length);
  assert.deepEqual(m.filas.map((f) => f.emisor), ["bbva", "santander"], "orden estable");
});

// ── marcarNoAplica / anotarValidacion ──────────────────────────────────────────

test("marcar n/a RETIRA la regla de ese campo", () => {
  // Si el emisor no imprime el campo, una regla para él no puede estar leyendo la cosa
  // correcta. Dejarla sería conservar un lector que apunta a cualquier lado.
  const r = marcarNoAplica(perfilBase(), "santander", "corte");
  assert.equal(r.ok, true);
  assert.deepEqual(r.perfiles.emisores.santander.no_aplica, ["corte"]);
  assert.ok(!r.perfiles.emisores.santander.reglas.some((x) => x.campo === "corte"));
  assert.equal(estadoDeCelda(r.perfiles.emisores.santander, "corte"), "n/a");
});

test("marcar n/a rechaza campo o emisor desconocido", () => {
  assert.equal(marcarNoAplica(perfilBase(), "santander", "inventado").ok, false);
  assert.equal(marcarNoAplica(perfilBase(), "no-existe", "tasa").ok, false);
});

test("anotarValidacion promueve la celda a calibrado", () => {
  const p = { version: 1, emisores: { bbva: { reglas: [R("tasa")] } } };
  const c = consolidarValidacion([ok("a.pdf", 59), ok("b.pdf", 59)]);
  const r = anotarValidacion(p, "bbva", "tasa", c, "2026-08-08");
  assert.equal(r.ok, true);
  assert.equal(estadoDeCelda(r.perfiles.emisores.bbva, "tasa"), "calibrado");
  assert.equal(r.perfiles.emisores.bbva.reglas[0].validado.fecha, "2026-08-08");
});

test("anotar una validación FALLIDA deja la celda sin validar, no la borra", () => {
  const p = { version: 1, emisores: { bbva: { reglas: [R("tasa")] } } };
  const c = consolidarValidacion([ok("a.pdf", 59), ok("b.pdf", 61)]);
  const r = anotarValidacion(p, "bbva", "tasa", c, "2026-08-08");
  assert.equal(estadoDeCelda(r.perfiles.emisores.bbva, "tasa"), "sin-validar");
  assert.equal(r.perfiles.emisores.bbva.reglas[0].validado.coinciden, false);
});

test("las dos funciones son PURAS: no mutan el perfil que reciben", () => {
  const original = perfilBase();
  const copia = JSON.parse(JSON.stringify(original));
  marcarNoAplica(original, "santander", "pago");
  anotarValidacion(original, "santander", "tasa", consolidarValidacion([ok("a", 1), ok("b", 1)]), "2026-08-08");
  assert.deepEqual(original, copia);
});

// ── semántica por campo: la tasa VARÍA (medido sobre 8 estados reales) ────────

test("ROJO — una TASA que baja entre meses sigue siendo válida", () => {
  // Medido 2026-08-09 en 8 estados de Amex: 5 valores distintos, monótonos a la baja,
  // consistente con el ciclo de recortes de Banxico. El criterio anterior exigía
  // igualdad y declaraba ROTA una regla que leía perfecto. Un criterio equivocado es
  // peor que ninguno: rechaza lo bueno con autoridad.
  const c = consolidarValidacion(
    [ok("dic", 58), ok("ene", 57), ok("feb", 57), ok("mar", 55), ok("abr", 54)], "tasa");
  assert.equal(c.semantica, "variable");
  assert.equal(c.coinciden, false, "no coinciden, y está bien");
  assert.equal(c.plausible, true);
  assert.equal(c.calibrado, true, "calibrada aunque los valores cambien");
});

test("corte y pago SIGUEN exigiendo igualdad — ésos sí son contractuales", () => {
  assert.equal(SEMANTICA_CAMPO.corte, "estable");
  assert.equal(SEMANTICA_CAMPO.pago, "estable");
  const c = consolidarValidacion([ok("ene", 19), ok("feb", 19), ok("mar", 20)], "corte");
  assert.equal(c.calibrado, false, "un día de corte no cambia solo");
});

test("ROJO — si el ancla se desliza a una promoción de 0%, se atrapa", () => {
  // En la lista real de candidatos había filas de MSI al 0.00%. Si la regla derivara
  // hacia una de ésas, el valor saldría del rango plausible de una tasa de tarjeta.
  const c = consolidarValidacion([ok("ene", 54), ok("feb", 0), ok("mar", 54)], "tasa");
  assert.equal(c.en_rango, false);
  assert.equal(c.calibrado, false);
});

test("ROJO — un salto de orden de magnitud NO es un cambio de tasa", () => {
  // Una tasa variable se mueve en puntos, no se duplica. Si el ancla agarra otra celda
  // el salto es grande, y eso se distingue de una baja real.
  const c = consolidarValidacion([ok("ene", 54), ok("feb", 115)], "tasa");
  assert.equal(c.en_rango, true, "115 todavía cae en el rango amplio…");
  assert.equal(c.mismo_orden, false, "…pero más del doble no es un movimiento de tasa");
  assert.equal(c.calibrado, false);
  assert.deepEqual(RANGO_PLAUSIBLE.tasa, [10, 120]);
});

test("una tasa variable con UN solo documento sigue sin calibrar", () => {
  const c = consolidarValidacion([ok("ene", 54)], "tasa");
  assert.equal(c.calibrado, false, `hacen falta ${DOCS_PARA_CALIBRAR}`);
});

test("sin campo declarado se asume ESTABLE — el default es el estricto", () => {
  const c = consolidarValidacion([ok("a", 10), ok("b", 11)]);
  assert.equal(c.semantica, "estable");
  assert.equal(c.calibrado, false);
});

// ── aprender sin mirar: anclasCandidatas / elegirPorAncla ──────────────────────
// Fixtures SINTÉTICOS: candidatos armados a mano con la forma que devuelve `candidatos()`.

const C = (ancla, extra = {}) => ({ ancla, contexto: ancla, valor: "12.34%", relacion: "misma-fila-derecha", pagina: 1, ...extra });

test("anclasCandidatas devuelve ANCLAS y CONTEOS — nunca un valor ni una confianza", () => {
  const out = anclasCandidatas([
    { nombre: "ene.pdf", candidatos: [C("tasa de interes anual", { valor: "59.52%", conf: 91 })] },
    { nombre: "feb.pdf", candidatos: [C("tasa de interes anual", { valor: "58.10%", conf: 88 })] },
  ]);
  const texto = JSON.stringify(out);
  assert.ok(!texto.includes("59.52") && !texto.includes("58.10"), "ningún valor puede salir de acá");
  assert.ok(!texto.includes("91") && !texto.includes("88"), "ninguna confianza tampoco");
  assert.deepEqual(out, [{ ancla: "tasa de interes anual", documentos: 2, filas: 2, unica: true }]);
});

test("la señal es EN CUÁNTOS DOCUMENTOS aparece, no cuántas filas — el orden lo refleja", () => {
  // Un ancla con muchas filas en UN solo mes es ruido; una que aparece todos los meses es
  // lo que el banco imprime siempre. Si esto se ordenara por `filas`, el ruido saldría arriba.
  const out = anclasCandidatas([
    { nombre: "a.pdf", candidatos: [C("ruido"), C("ruido"), C("ruido"), C("boilerplate del banco")] },
    { nombre: "b.pdf", candidatos: [C("boilerplate del banco")] },
    { nombre: "c.pdf", candidatos: [C("boilerplate del banco")] },
  ]);
  assert.equal(out[0].ancla, "boilerplate del banco");
  assert.equal(out[0].documentos, 3);
  assert.equal(out[1].ancla, "ruido");
  assert.equal(out[1].documentos, 1);
});

test("`unica` se pone en NO cuando el ancla cae en varias filas del MISMO documento", () => {
  // Es la señal temprana de lo que `resolverRegla` rechaza después como `ancla-ambigua`:
  // un ancla que aparece dos veces en la hoja no identifica ninguna de las dos.
  const out = anclasCandidatas([{ nombre: "a.pdf", candidatos: [C("repetida"), C("repetida")] }]);
  assert.equal(out[0].unica, false);
  assert.equal(out[0].filas, 2);
});

test("elegirPorAncla es FAIL-CLOSED en los dos extremos: sin candidato y ambiguo", () => {
  const cands = [C("tasa de interes anual por credito mn"), C("tasa de interes anual por transferencia mn")];
  assert.equal(elegirPorAncla(cands, "no existe esta fila").motivo, "ancla-sin-candidato");
  // "tasa de interes anual" empareja las dos: acá NO se desempata, porque elegir una al azar
  // aprende la regla sobre la fila equivocada y el error recién se ve el mes que viene.
  const amb = elegirPorAncla(cands, "tasa de interes anual");
  assert.equal(amb.motivo, "ancla-ambigua-en-el-documento");
  assert.equal(amb.n, 2);
  // Y con el sufijo que las separa, resuelve una sola.
  assert.equal(elegirPorAncla(cands, "anual por credito").ok, true);
});

test("elegirPorAncla empareja EN UNA SOLA DIRECCIÓN: la fila contiene el texto pedido", () => {
  const cands = [C("tasa de interes anual por credito mn")];
  assert.equal(elegirPorAncla(cands, "interes anual").ok, true, "un fragmento de la fila empareja");
  // Y al revés NO: pedir un texto MÁS LARGO que la fila no puede emparejarla. Bidireccional
  // haría que un ancla larga encajara con la corta de la fila vecina.
  assert.equal(elegirPorAncla(cands, "tasa de interes anual por credito mn y algo mas").ok, false);
});

test("elegirPorAncla normaliza lo pedido igual que el ancla guardada (acentos y dígitos)", () => {
  const cands = [C("tasa de interes anual")];
  assert.equal(elegirPorAncla(cands, "Tasa de INTERÉS anual").ok, true);
  assert.equal(elegirPorAncla(cands, "tasa, de: interes (anual)").ok, true);
});

test("un texto de menos de 4 caracteres útiles se RECHAZA: emparejaría media hoja", () => {
  assert.equal(elegirPorAncla([C("tasa de interes")], "sa").motivo, "ancla-pedida-demasiado-corta");
  // Y los dígitos no cuentan como caracteres útiles: `normalizarAncla` los borra.
  assert.equal(elegirPorAncla([C("tasa de interes")], "2026").motivo, "ancla-pedida-demasiado-corta");
});

// ── censoDeAnclabilidad ────────────────────────────────────────────────────────

test("censoDeAnclabilidad separa anclables de descartadas y NOMBRA el motivo", () => {
  const c = censoDeAnclabilidad([
    { contexto: "tasa de interes anual", ancla: "tasa de interes anual" },
    { contexto: "folio 998877665544", ancla: "folio" },
  ]);
  assert.equal(c.tokens, 2);
  assert.equal(c.anclables, 1);
  assert.equal(c.descartadas, 1);
  assert.ok(c.motivos["corrida-de-digitos"] >= 1);
});

test("§señalar-A4 CERRADA — la fila que sólo traía una FECHA vecina ya es ANCLABLE", () => {
  // ESTE TEST MEDÍA EL DEFECTO Y AHORA MIDE LA CURA. Hasta el 2026-09-16 afirmaba
  // `anclables === 0` con el comentario «hoy se descarta»: una fila de boilerplate impecable
  // se rechazaba por `corrida-de-digitos` porque el AÑO de la fecha vecina son 4 dígitos, y
  // el motivo («esa fila lleva un identificador») era FALSO para esa fila. `anioDeFecha`
  // distingue el año del folio, así que la fila entra — y `solo_por_el_anio` baja a CERO
  // porque ya no hay ninguna descartada por esa causa.
  const c = censoDeAnclabilidad([
    { contexto: "fecha de corte fecha limite de pago 08/AGO/2026", ancla: "fecha de corte fecha limite de pago ago" },
  ]);
  assert.equal(c.anclables, 1);
  assert.equal(c.descartadas, 0);
  assert.equal(c.motivos["corrida-de-digitos"], undefined);
  assert.equal(c.solo_por_el_anio, 0);
});

test("y `solo_por_el_anio` SIGUE MIDIENDO: una fecha que el guard NO reconoce lo prende", () => {
  // El contador no se retiró, y su significado se afinó: ahora cuenta las filas que pasarían
  // si se ignorara un token con FORMA de fecha que `anioDeFecha` NO acepta como tal. Un
  // `15/13/2026` no es una fecha (mes 13) y su `2026` se sigue leyendo como corrida de
  // dígitos — correcto: nada prueba que eso sea un año. Si este número deja de ser cero
  // sobre documentos reales, es que el banco imprime fechas con una forma que no leemos.
  const c = censoDeAnclabilidad([
    { contexto: "fecha de corte 15/13/2026", ancla: "fecha de corte" },
  ]);
  assert.equal(c.anclables, 0);
  assert.equal(c.motivos["corrida-de-digitos"], 1);
  assert.equal(c.solo_por_el_anio, 1);
});

test("una fila con un identificador de verdad NO cuenta como `solo_por_el_anio`", () => {
  // El guard tiene que seguir mordiendo donde importa: quitarle las fechas a esta fila no la
  // vuelve segura, porque lo que la ensucia es el folio.
  const c = censoDeAnclabilidad([
    { contexto: "movimiento 12/JUL/2026 folio 998877665544", ancla: "movimiento folio" },
  ]);
  assert.equal(c.anclables, 0);
  assert.equal(c.solo_por_el_anio, 0);
});

// ── sin-ancla: el quinto estado ────────────────────────────────────────────────

const CENSO_OK = { documentos_probados: 9, tokens: 188, anclables: 0, descartadas: 188, motivos: { "corrida-de-digitos": 188 }, solo_por_el_anio: 170, tipo: "FECHA" };

test("⊘ sin-ancla es un estado DISTINTO de `sin-regla` y de `n/a`", () => {
  const cfg = { reglas: [], sin_ancla: { corte: CENSO_OK } };
  assert.equal(estadoDeCelda(cfg, "corte"), "sin-ancla");
  assert.equal(estadoDeCelda(cfg, "pago"), "sin-regla", "el que no se midió sigue siendo sin-regla");
  assert.equal(estadoDeCelda({ no_aplica: ["corte"], sin_ancla: { corte: CENSO_OK } }, "corte"), "n/a");
});

test("una REGLA gana sobre una marca vieja de sin_ancla", () => {
  // Si el guard cambia y la regla se puede aprender, la marca de imposibilidad es historia,
  // no un veredicto vigente. Al revés, la matriz seguiría diciendo ⊘ con un lector funcionando.
  const cfg = { reglas: [R("corte")], sin_ancla: { corte: CENSO_OK } };
  assert.equal(estadoDeCelda(cfg, "corte"), "sin-validar");
});

test("⊘ NO es ✓ y NO sale de `relevantes`: la matriz no puede decir COMPLETO con un ⊘", () => {
  // `n/a` sale de `relevantes` porque ese campo no existe. Un ⊘ existe, el banco lo imprime,
  // y sigue sin lector: sacarlo pondría la matriz en verde con dos campos ciegos.
  const m = matrizDeCobertura({
    emisores: { amex: { reglas: [R("tasa", { validado: { calibrado: true } })], sin_ancla: { corte: CENSO_OK, pago: CENSO_OK } } },
  }, ["tasa", "corte", "pago"]);
  assert.equal(m.sin_ancla, 2);
  assert.equal(m.sin_regla, 0);
  assert.equal(m.relevantes, 3);
  assert.equal(m.calibradas, 1);
  assert.equal(m.completo, false);
});

test("marcarSinAncla SE MIDE, no se declara: sin censo, RECHAZA", () => {
  const base = { emisores: { amex: { reglas: [] } } };
  assert.equal(marcarSinAncla(base, "amex", "corte", {}).motivo, "censo-ausente");
  assert.equal(marcarSinAncla(base, "amex", "corte", { ...CENSO_OK, documentos_probados: 0 }).motivo, "sin-documentos-probados");
  assert.equal(marcarSinAncla(base, "amex", "inventado", CENSO_OK).motivo, "campo-desconocido");
  assert.equal(marcarSinAncla(base, "otro", "corte", CENSO_OK).motivo, "emisor-desconocido");
});

// ── §señalar-A4 — la SEGUNDA forma de no poder anclar, y su segunda medición ──────
//
// Con el año distinguido del folio, `amex.corte` dejó de ser «no hay dónde anclar»: hay 170
// filas seguras y ninguna de sus anclas identifica UNA fila. `⊘` sigue siendo el estado
// correcto y el censo tuvo que poder decir POR QUÉ. La forma REAL medida sobre los 9 estados:
const CENSO_AMEX = {
  documentos_probados: 9, tokens: 188, anclables: 170, descartadas: 18,
  motivos: { "corrida-de-digitos": 18 }, solo_por_el_anio: 0,
  anclas_distintas: 11, anclas_identificadoras: 0, tipo: "FECHA",
};

test("§A4 — con filas anclables se puede marcar ⊘ SÓLO si NINGUNA ancla identifica", () => {
  const base = { emisores: { amex: { reglas: [] } } };
  const r = marcarSinAncla(base, "amex", "corte", CENSO_AMEX, "2026-09-16");
  assert.equal(r.ok, true, "170 filas seguras y 0 anclas identificadoras: sigue siendo imposible");
  assert.equal(r.perfiles.emisores.amex.sin_ancla.corte.anclables, 170);
  assert.equal(r.perfiles.emisores.amex.sin_ancla.corte.anclas_identificadoras, 0);
});

test("§A4 ROJO — UNA sola ancla que identifica impide declarar la imposibilidad", () => {
  // Éste es el guard, y no se aflojó: mientras exista un ancla que pueda volverse regla, el
  // campo no es imposible y `⊘` sería cerrar el hueco sin haberlo intentado.
  const base = { emisores: { amex: { reglas: [] } } };
  const r = marcarSinAncla(base, "amex", "corte", { ...CENSO_AMEX, anclas_identificadoras: 1 });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "hay-anclas-que-identifican");
});

test("§A4 ROJO — la segunda medición es OBLIGATORIA, su ausencia no es vía libre", () => {
  // Un censo viejo (de antes de esta enmienda) con filas anclables NO puede sostener la marca:
  // «no se midió» y «se midió y dio cero» son estados distintos, y confundirlos es el error
  // que `ciego`/`vacia` nombra en todo este repo.
  const base = { emisores: { amex: { reglas: [] } } };
  const { anclas_identificadoras, ...viejo } = CENSO_AMEX;
  assert.equal(marcarSinAncla(base, "amex", "corte", viejo).motivo, "censo-sin-anclas-identificadoras");
  // Y sin filas anclables no hace falta: no hay ancla de la cual preguntarse si identifica.
  assert.equal(marcarSinAncla(base, "amex", "corte", CENSO_OK).ok, true);
});

test("§A4 — el censo que se guarda son CONTEOS: ni un ancla, ni un valor", () => {
  const base = { emisores: { amex: { reglas: [] } } };
  const r = marcarSinAncla(base, "amex", "corte", CENSO_AMEX, "2026-09-16");
  const texto = JSON.stringify(r.perfiles);
  for (const [k, v] of Object.entries(r.perfiles.emisores.amex.sin_ancla.corte)) {
    if (k === "motivos") { for (const n of Object.values(v)) assert.equal(typeof n, "number"); continue; }
    assert.ok(typeof v === "number" || k === "tipo" || k === "fecha", `${k} debe ser un conteo`);
  }
  assert.ok(!texto.includes("fecha de corte"), "ninguna ancla del documento viaja en el censo");
});

test("no se puede afirmar que no hay ancla mientras una REGLA está leyendo el dato", () => {
  const con = { emisores: { amex: { reglas: [R("corte")] } } };
  assert.equal(marcarSinAncla(con, "amex", "corte", CENSO_OK).motivo, "el-campo-ya-tiene-regla");
});

test("marcarSinAncla es PURA y guarda el censo con su fecha", () => {
  const base = { emisores: { amex: { reglas: [R("tasa")] } } };
  const r = marcarSinAncla(base, "amex", "corte", CENSO_OK, "2026-09-16");
  assert.equal(r.ok, true);
  assert.equal(base.emisores.amex.sin_ancla, undefined, "no muta el perfil recibido");
  assert.equal(r.perfiles.emisores.amex.sin_ancla.corte.solo_por_el_anio, 170);
  assert.equal(r.perfiles.emisores.amex.sin_ancla.corte.fecha, "2026-09-16");
  assert.deepEqual(r.perfiles.emisores.amex.reglas, base.emisores.amex.reglas, "no toca las reglas");
});

test("lo que se guarda en sin_ancla son CONTEOS y CATEGORÍAS: ni un valor del documento", () => {
  // `perfiles.json` está trackeado. Esta marca nace de mirar un estado real, así que es
  // exactamente el lugar donde una cifra se podría colar hasta git.
  const r = marcarSinAncla({ emisores: { amex: { reglas: [] } } }, "amex", "corte", CENSO_OK, "2026-09-16");
  for (const v of Object.values(r.perfiles.emisores.amex.sin_ancla.corte)) {
    if (v === null) continue;
    const tipo = typeof v;
    assert.ok(tipo === "number" || tipo === "string" || tipo === "object", "sólo conteos, etiquetas y el mapa de motivos");
  }
  const claves = Object.keys(r.perfiles.emisores.amex.sin_ancla.corte).sort();
  assert.deepEqual(claves, ["anclables", "descartadas", "documentos_probados", "fecha", "motivos", "solo_por_el_anio", "tipo", "tokens"]);
});
