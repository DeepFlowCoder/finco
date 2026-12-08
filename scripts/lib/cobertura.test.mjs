// Tests de cobertura documental. Fixtures SINTÉTICAS: no se toca un solo PDF real ni el
// ledger real. Lo que se falsea acá no es "¿arma una tabla?" sino las cuatro creencias
// que hacen que este mapa sirva de algo:
//   1. Un archivo en disco NO es un archivo cargado. Si el mapa los confunde, miente en
//      la única dirección que importa.
//   2. Los huecos DENTRO del rango se ven (son meses que se dejaron de bajar).
//   3. El mes en curso NO cuenta como faltante (todavía no cerró).
//   4. El porcentaje NO puede subir por bajar menos estados.
//   5. Cada cuenta exige hasta SU corte + el margen de publicación (recibo 0223); sin corte
//      ligado, el mes calendario cerrado — y el mapa dice cuál de los dos manda.
// Correr: node --test scripts/lib/cobertura.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mesSiguiente, mesesEntre, ultimoMesCerrado, ultimoMesExigible, MARGEN_PUBLICACION_DIAS,
  mapaDeCobertura, pctCobertura, periodoDesdeNombre, primerEstadoATraer, historiaDeCuenta,
} from "./cobertura.mjs";

// Nombres INVENTADOS con la forma de los reales, nunca los reales.
test("periodoDesdeNombre: YYYY-MM explícito gana", () => {
  assert.equal(periodoDesdeNombre("2026-07-15.pdf"), "2026-07");
  assert.equal(periodoDesdeNombre("2025-12-03.pdf"), "2025-12");
});

test("periodoDesdeNombre: mes en español + año (así nombra Santander)", () => {
  assert.equal(periodoDesdeNombre("Estado de cuenta-Ejemplo Uno-julio2026-000000.pdf"), "2026-07");
  assert.equal(periodoDesdeNombre("Estado de cuenta-Ejemplo-mayo2025-000000.pdf"), "2025-05");
  assert.equal(periodoDesdeNombre("algo-DICIEMBRE 2025-000000.pdf"), "2025-12");
  assert.equal(periodoDesdeNombre("algo-septiembre_2026-000000.pdf"), "2026-09");
});

test("ROJO→VERDE: el folio de 6 dígitos NO se lee como periodo cuando hay mes textual", () => {
  // El fallback YYYYMM de custodia.detectPeriodo aceptaría "202601" del folio y le
  // pondría enero a un estado de julio. Por eso el mes textual va ANTES que ese fallback.
  assert.equal(periodoDesdeNombre("Estado de cuenta-X-julio2026-202601.pdf"), "2026-07");
});

test("periodoDesdeNombre: sin señal devuelve null, no inventa", () => {
  assert.equal(periodoDesdeNombre("documento.pdf"), null);
  assert.equal(periodoDesdeNombre(""), null);
  assert.equal(periodoDesdeNombre(null), null);
});

test("un ilegible sin periodo no desaparece de los dos avisos a la vez", () => {
  const m = mapaDeCobertura({
    archivos: [{ cuenta: "x", periodo: null, sha: "s", legible: "imagen" }],
    shasIngeridos: new Set(),
    hasta: "2026-07",
  });
  assert.equal(m.sinPeriodo.length, 1);
  assert.equal(m.total.ilegibles, 1, "quedó fuera del mapa Y fuera del conteo de OCR: invisible dos veces");
});

const A = (cuenta, periodo, sha, legible = "texto") => ({ cuenta, periodo, sha, legible });

test("mesSiguiente cruza el año", () => {
  assert.equal(mesSiguiente("2025-11"), "2025-12");
  assert.equal(mesSiguiente("2025-12"), "2026-01");
});

test("mesesEntre es inclusivo y devuelve [] si el rango está al revés", () => {
  assert.deepEqual(mesesEntre("2026-01", "2026-03"), ["2026-01", "2026-02", "2026-03"]);
  assert.deepEqual(mesesEntre("2026-03", "2026-01"), []);
  assert.equal(mesesEntre("2025-01", "2026-01").length, 13);
});

test("el mes EN CURSO no es exigible: el último cerrado es el anterior", () => {
  assert.equal(ultimoMesCerrado("2026-08-10"), "2026-07");
  assert.equal(ultimoMesCerrado("2026-01-02"), "2025-12");
});

test("ROJO→VERDE: un archivo en disco NO cuenta como cargado", () => {
  const m = mapaDeCobertura({
    archivos: [A("amex", "2026-06", "sha-a"), A("amex", "2026-07", "sha-b")],
    shasIngeridos: new Set(["sha-a"]),
    hasta: "2026-07",
  });
  assert.equal(m.total.cargados, 1);
  assert.equal(m.total.enDisco, 1, "un PDF sin ingerir se contó como cargado — el mapa miente justo donde importa");
  assert.equal(m.cuentas[0].filas.find((f) => f.periodo === "2026-07").estado, "en-disco");
});

test("los huecos DENTRO del rango se ven", () => {
  const m = mapaDeCobertura({
    archivos: [A("likeu", "2026-01", "s1"), A("likeu", "2026-04", "s2")],
    shasIngeridos: new Set(),
    hasta: "2026-04",
  });
  const faltantes = m.cuentas[0].filas.filter((f) => f.estado === "falta").map((f) => f.periodo);
  assert.deepEqual(faltantes, ["2026-02", "2026-03"]);
});

test("lo que va del último observado a hoy también falta", () => {
  const m = mapaDeCobertura({
    archivos: [A("unique", "2026-05", "s1")],
    shasIngeridos: new Set(),
    hasta: "2026-07",
  });
  assert.deepEqual(m.cuentas[0].filas.filter((f) => f.estado === "falta").map((f) => f.periodo), ["2026-06", "2026-07"]);
});

test("no se fabrica historia antes del primer estado que sí tenemos", () => {
  // No sabemos cuándo se abrió la cuenta. Suponerlo inventaría faltantes que no existen.
  const m = mapaDeCobertura({ archivos: [A("hsbc", "2026-07", "s1")], shasIngeridos: new Set(), hasta: "2026-07" });
  assert.equal(m.cuentas[0].desde, "2026-07");
  assert.equal(m.cuentas[0].filas.length, 1);
});

test("un duplicado en disco no genera trabajo ya hecho", () => {
  const m = mapaDeCobertura({
    archivos: [A("amex", "2026-07", "sha-viejo"), A("amex", "2026-07", "sha-ingerido")],
    shasIngeridos: new Set(["sha-ingerido"]),
    hasta: "2026-07",
  });
  assert.equal(m.total.cargados, 1);
  assert.equal(m.total.enDisco, 0, "el duplicado pidió cargar un mes que ya estaba cargado");
});

test("la ilegibilidad se cuenta: un PDF de imagen es un faltante disfrazado", () => {
  const m = mapaDeCobertura({
    archivos: [A("santander/likeu", "2026-07", "s1", "imagen")],
    shasIngeridos: new Set(),
    hasta: "2026-07",
  });
  assert.equal(m.total.ilegibles, 1);
  assert.equal(m.total.enDisco, 1);
});

test("un archivo sin periodo detectable no se le inventa uno", () => {
  const m = mapaDeCobertura({
    archivos: [A("bbva", null, "s1")],
    shasIngeridos: new Set(),
    hasta: "2026-07",
  });
  assert.equal(m.cuentas.length, 0);
  assert.equal(m.sinPeriodo.length, 1);
});

test("los ingeridos sin archivo se declaran, no se esconden", () => {
  // El CSV que alguna vez se importó y cuya fuente ya no está en disco: no es un error,
  // pero no se puede re-verificar contra nada, y eso hay que decirlo.
  const m = mapaDeCobertura({
    archivos: [],
    shasIngeridos: new Set(["s-csv"]),
    ingeridosSinArchivo: [{ institucion: "tarjeta-credito", periodo: "2026-07" }],
    hasta: "2026-07",
  });
  assert.equal(m.ingeridosSinArchivo.length, 1);
});

test("ROJO→VERDE: el porcentaje NO sube por bajar menos estados", () => {
  // El bug tentador es dividir entre los archivos que hay. Con ese denominador, borrar
  // los PDFs sin ingerir daría 100% de cobertura — un número que mejora cuando trabajás
  // menos está roto, y este es el test que lo impide.
  const conTodo = mapaDeCobertura({
    archivos: [A("amex", "2026-06", "s1"), A("amex", "2026-07", "s2")],
    shasIngeridos: new Set(["s1"]),
    hasta: "2026-07",
  });
  const borrandoElNoIngerido = mapaDeCobertura({
    archivos: [A("amex", "2026-06", "s1")],
    shasIngeridos: new Set(["s1"]),
    hasta: "2026-07",
  });
  assert.equal(pctCobertura(conTodo.total), 50);
  assert.equal(pctCobertura(borrandoElNoIngerido.total), 50,
    "borrar un PDF sin cargar subió la cobertura: el denominador está mal");
});

test("sin nada exigible, el porcentaje es null y no 100", () => {
  assert.equal(pctCobertura(mapaDeCobertura({ archivos: [], shasIngeridos: new Set(), hasta: "2026-07" }).total), null);
});

// ── el exigible POR CUENTA: corte + margen de publicación (recibo 0223) ────────────────────
// Todas las fechas son FIJAS e inyectadas: la función nunca lee el reloj.

test("el margen de publicación declarado es 2 días (decisión del capitán, recibo 0223)", () => {
  assert.equal(MARGEN_PUBLICACION_DIAS, 2);
});

test("corte TARDE en el mes: el mes anterior todavía no se publica ⇒ exige DOS meses atrás", () => {
  // Corte el 28: el estado de 2026-09 corta el 2026-09-28 y se publica el 30. Al 2026-09-29
  // todavía no existe. El calendario pediría 2026-08 igual, pero al 2026-10-01 pediría 2026-09…
  assert.deepEqual(ultimoMesExigible({ hoy: "2026-09-29", corte: 28 }), { hasta: "2026-08", via: "corte", corte: 28, desfase: 0 });
  assert.deepEqual(ultimoMesExigible({ hoy: "2026-09-30", corte: 28 }), { hasta: "2026-09", via: "corte", corte: 28, desfase: 0 });
  // …y el corte del 30 de septiembre + 2 días cae el 2 de octubre: el 1 todavía NO se exige.
  assert.equal(ultimoMesExigible({ hoy: "2026-10-01", corte: 30 }).hasta, "2026-08",
    "un estado que el banco publica mañana se contó como faltante — la subestimación que se cura acá");
  assert.equal(ultimoMesCerrado("2026-10-01"), "2026-09", "control: el calendario sí lo exigía");
});

test("SIN TOPE en el calendario: si el corte del mes en curso + el margen ya pasó, se exige", () => {
  // Corte el 1: el estado de 2026-10 corta el 2026-10-01 y existe desde el 03.
  assert.equal(ultimoMesExigible({ hoy: "2026-10-02", corte: 1 }).hasta, "2026-09");
  assert.equal(ultimoMesExigible({ hoy: "2026-10-03", corte: 1 }).hasta, "2026-10",
    "un estado ya emitido no puede quedar fuera de la exigencia por un tope de calendario");
});

test("el margen es un borde exacto en días, y es un parámetro", () => {
  assert.equal(ultimoMesExigible({ hoy: "2026-09-12", corte: 11 }).hasta, "2026-08");
  assert.equal(ultimoMesExigible({ hoy: "2026-09-13", corte: 11 }).hasta, "2026-09");
  assert.equal(ultimoMesExigible({ hoy: "2026-09-11", corte: 11, margenDias: 0 }).hasta, "2026-09");
  assert.equal(ultimoMesExigible({ hoy: "2026-09-17", corte: 11, margenDias: 7 }).hasta, "2026-08");
});

test("un día de corte que el mes no tiene cae al último día del mes (31 en febrero)", () => {
  assert.equal(ultimoMesExigible({ hoy: "2026-03-01", corte: 31 }).hasta, "2026-01");
  assert.equal(ultimoMesExigible({ hoy: "2026-03-02", corte: 31 }).hasta, "2026-02");
});

test("cruza el año en las dos direcciones", () => {
  assert.equal(ultimoMesExigible({ hoy: "2027-01-05", corte: 20 }).hasta, "2026-12");
  assert.equal(ultimoMesExigible({ hoy: "2027-01-01", corte: 31 }).hasta, "2026-11");
});

test("sin corte conocido manda la COTA del cierre de mes + el margen, y `via` lo dice", () => {
  for (const corte of [null, undefined, 0, 32, 1.5, "19"]) {
    assert.deepEqual(ultimoMesExigible({ hoy: "2026-10-04", corte }), { hasta: "2026-09", via: "calendario", corte: null, desfase: 0 },
      `corte ${String(corte)} se tomó como un día`);
  }
});

test("ROJO→VERDE (recibo 0233): sin corte, el mes recién cerrado no se exige la mañana siguiente", () => {
  // Una cuenta de débito cierra su estado de 2026-09 el 30 (la COTA: no puede cortar después). El
  // calendario a secas lo exigía el 1 de octubre — la mañana en que, por el margen ratificado,
  // todavía no existe. Ahora se exige desde el 2.
  assert.equal(ultimoMesCerrado("2026-10-01"), "2026-09", "control: el calendario lo exigía el día 1");
  assert.equal(ultimoMesExigible({ hoy: "2026-10-01" }).hasta, "2026-08");
  assert.equal(ultimoMesExigible({ hoy: "2026-10-02" }).hasta, "2026-09");
  // febrero no tiene 30: la cota es su último día real.
  assert.equal(ultimoMesExigible({ hoy: "2026-03-01" }).hasta, "2026-01");
  assert.equal(ultimoMesExigible({ hoy: "2026-03-02" }).hasta, "2026-02");
});

test("hoy mal formado se rechaza, no se adivina", () => {
  assert.throws(() => ultimoMesExigible({ hoy: "2026-10", corte: 5 }), /YYYY-MM-DD/);
});

const cortesDe = (o) => new Map(Object.entries(o).map(([k, v]) => [k, typeof v === "object" ? v : { corte: v, ambiguo: false }]));

test("el mapa: cada cuenta con corte exige hasta SU corte; la que no tiene, por el calendario", () => {
  const m = mapaDeCobertura({
    archivos: [
      A("banco-tarde", "2026-07", "t1"), A("banco-tarde", "2026-08", "t2"),
      A("banco-temprano", "2026-08", "e1"),
      A("_cuentas/banco-dos/ahorro", "2026-08", "d1"),
    ],
    shasIngeridos: new Set(["t1", "t2", "e1", "d1"]),
    hasta: ultimoMesCerrado("2026-10-01"),
    cortes: cortesDe({ "banco-tarde": 30, "banco-temprano": 1 }),
    hoy: "2026-10-04",
  });
  const c = Object.fromEntries(m.cuentas.map((x) => [x.cuenta, x]));
  // corte 30: el de 2026-09 se publicó el 2026-10-02 ⇒ exigible; el de 2026-10 todavía no.
  assert.deepEqual([c["banco-tarde"].exigibleHasta, c["banco-tarde"].via, c["banco-tarde"].corte], ["2026-09", "corte", 30]);
  // corte 1: el de 2026-10 existe desde el 2026-10-03 ⇒ también se exige (sin tope).
  assert.deepEqual([c["banco-temprano"].exigibleHasta, c["banco-temprano"].via], ["2026-10", "corte"]);
  assert.deepEqual(c["banco-temprano"].filas.map((f) => f.periodo), ["2026-08", "2026-09", "2026-10"]);
  // sin corte: el respaldo del calendario, dicho.
  assert.deepEqual([c["_cuentas/banco-dos/ahorro"].exigibleHasta, c["_cuentas/banco-dos/ahorro"].via, c["_cuentas/banco-dos/ahorro"].corte],
    ["2026-09", "calendario", null]);
  assert.equal(m.total.cuentasPorCorte, 2);
  assert.equal(m.total.cuentasPorCalendario, 1);
});

test("ROJO→VERDE: un estado que el banco todavía no publica NO entra al denominador", () => {
  // El caso del capitán: el calendario pide septiembre de todas; una cuenta que corta el 30
  // no lo emitió el 2026-10-01. Antes: 2 de 3 (66.7%). Ahora: 2 de 2 (100%).
  const base = { archivos: [A("banco-tarde", "2026-07", "t1"), A("banco-tarde", "2026-08", "t2")], shasIngeridos: new Set(["t1", "t2"]) };
  const antes = mapaDeCobertura({ ...base, hasta: ultimoMesCerrado("2026-10-01") });
  const ahora = mapaDeCobertura({ ...base, hasta: ultimoMesCerrado("2026-10-01"), cortes: cortesDe({ "banco-tarde": 30 }), hoy: "2026-10-01" });
  assert.equal(antes.total.faltan, 1);
  assert.equal(pctCobertura(antes.total).toFixed(1), "66.7");
  assert.equal(ahora.total.faltan, 0, "se contó como sin bajar un estado que todavía no existe");
  assert.equal(pctCobertura(ahora.total), 100);
});

test("un corte AMBIGUO no se desempata: la cuenta cae al calendario", () => {
  const m = mapaDeCobertura({
    archivos: [A("banco-doble", "2026-08", "x")], shasIngeridos: new Set(), hasta: "2026-09",
    cortes: cortesDe({ "banco-doble": { corte: null, ambiguo: true } }), hoy: "2026-10-04",
  });
  assert.equal(m.cuentas[0].via, "calendario");
  assert.equal(m.cuentas[0].exigibleHasta, "2026-09");
});

test("sin `hoy` no hay contra qué medir el corte: todas al calendario (compatibilidad)", () => {
  const m = mapaDeCobertura({
    archivos: [A("banco-tarde", "2026-08", "x")], shasIngeridos: new Set(), hasta: "2026-09",
    cortes: cortesDe({ "banco-tarde": 30 }),
  });
  assert.equal(m.cuentas[0].via, "calendario");
  assert.equal(m.cuentas[0].hasta, "2026-09");
});

test("un estado en disco POSTERIOR al exigible no se tira del mapa", () => {
  // Bajado el mismo día que el banco lo publicó, antes de que pase el margen: el documento
  // existe y está cargado. Tirarlo del mapa le restaría un ✓ real al numerador, en silencio.
  const m = mapaDeCobertura({
    archivos: [A("banco-tarde", "2026-08", "a"), A("banco-tarde", "2026-09", "b")],
    shasIngeridos: new Set(["a", "b"]), hasta: "2026-09",
    cortes: cortesDe({ "banco-tarde": 30 }), hoy: "2026-10-01",
  });
  const c = m.cuentas[0];
  assert.equal(c.exigibleHasta, "2026-08");
  assert.equal(c.hasta, "2026-09");
  assert.equal(c.cargados, 2);
  assert.equal(m.total.faltan, 0);
});

test("una cuenta SIN corte tampoco tira del mapa un estado en disco posterior a su cota (recibo 0233)", () => {
  // Antes de 0233 una cuenta por calendario cortaba la fila en `hasta` y el estado de 2026-10 en
  // disco DESAPARECÍA del mapa: un ✓ real fuera del numerador, en silencio. La cota del cierre de
  // mes es una COTA: un documento en disco es la prueba de que esa cuenta cortó antes. Y como el
  // de 2026-10 existe, el de 2026-09 también: el hueco entre los dos es real.
  const m = mapaDeCobertura({
    archivos: [A("sin-corte", "2026-07", "a"), A("sin-corte", "2026-10", "b")],
    shasIngeridos: new Set(["a", "b"]), hasta: "2026-08",
    cortes: cortesDe({ otra: 5 }), hoy: "2026-09-15",
  });
  const c = m.cuentas[0];
  assert.equal(c.via, "calendario");
  assert.equal(c.exigibleHasta, "2026-08");
  assert.equal(c.hasta, "2026-10");
  assert.deepEqual(c.filas.map((f) => f.periodo), ["2026-07", "2026-08", "2026-09", "2026-10"]);
  assert.equal(c.cargados, 2);
  assert.equal(c.faltan, 2);
  // Sin `hoy` (compatibilidad) se conserva el rango anterior, idéntico: hasta `hasta`.
  const sinHoy = mapaDeCobertura({
    archivos: [A("sin-corte", "2026-07", "a"), A("sin-corte", "2026-10", "b")],
    shasIngeridos: new Set(["a", "b"]), hasta: "2026-08",
  });
  assert.deepEqual(sinHoy.cuentas[0].filas.map((f) => f.periodo), ["2026-07", "2026-08"]);
  assert.equal(sinHoy.total.exigibles, 2);
});

// 0421: el primer estado de una cuenta sin ninguno es su último mes exigible, con el corte de su ficha.
test("primerEstadoATraer: con corte, el mes y su fecha exactos; sin corte, la cota del cierre de mes y el siguiente", () => {
  assert.deepEqual(primerEstadoATraer({ hoy: "2026-12-01", corte: 12 }), { periodo: "2026-11", corte: "2026-11-12", exacto: true, siguiente: "2026-12" });
  // El 13 de diciembre el de dic todavía no se publica (corte 12 + 2 días): sigue siendo nov.
  assert.equal(primerEstadoATraer({ hoy: "2026-12-13", corte: 12 }).periodo, "2026-11");
  assert.equal(primerEstadoATraer({ hoy: "2026-12-14", corte: 12 }).periodo, "2026-12");
  assert.deepEqual(primerEstadoATraer({ hoy: "2026-12-01" }), { periodo: "2026-10", corte: "2026-10-31", exacto: false, siguiente: "2026-11" });
  assert.equal(primerEstadoATraer({ hoy: "2026-12-01", corte: 0 }).exacto, false, "un corte fuera de 1-31 no se adivina");
  // Un 31 en un mes de 30 cae en su último día; el de dic (corta el 31) aún no se publica el 1 de ene.
  assert.deepEqual(primerEstadoATraer({ hoy: "2027-01-01", corte: 31 }), { periodo: "2026-11", corte: "2026-11-30", exacto: true, siguiente: "2026-12" });
});

// 0426 (D3 = b del capitán, 2026-12-01): una cuenta del registro SIN ningún estado entra al mapa con su
// último mes exigible —el primero que se le pide—; antes no existía y la cobertura decía 100 %.
test("ROJO→VERDE: una cuenta registrada sin estados entra al denominador con su último mes exigible", () => {
  const m = mapaDeCobertura({
    archivos: [A("banco-uno", "2026-11", "s1")], shasIngeridos: new Set(["s1"]), hasta: "2026-10",
    cortes: cortesDe({ "banco-uno": 12, "banco-dos": 12 }), hoy: "2026-12-01",
    registradas: [{ cuenta: "banco-uno", etiquetas: ["Oro sint"] }, { cuenta: "banco-dos", etiquetas: ["Plata sint"] }],
  });
  assert.equal(m.cuentas.length, 2, "la cuenta sin estados no entró al mapa");
  const vacia = m.cuentas.find((c) => c.cuenta === "banco-dos");
  assert.equal(vacia.sin_estados, true);
  assert.deepEqual(vacia.etiquetas, ["Plata sint"]);
  assert.deepEqual(vacia.filas, [{ periodo: "2026-11", estado: "falta", legible: null }], "su mes es el primero que se le pide");
  assert.equal(vacia.exigibleHasta, primerEstadoATraer({ hoy: "2026-12-01", corte: 12 }).periodo, "la MISMA regla que «Falta su primer estado»");
  assert.equal(m.cuentas.find((c) => c.cuenta === "banco-uno").sin_estados, false);
  assert.deepEqual([m.total.cargados, m.total.faltan, m.total.exigibles], [1, 1, 2]);
  assert.equal(pctCobertura(m.total), 50, "con una cuenta vacía la cobertura ya no es 100 %");
});

test("una cuenta registrada que YA tiene estados, o sólo historia sin archivo, no se duplica; una carpeta compartida cuenta una vez", () => {
  const m = mapaDeCobertura({
    archivos: [A("banco-uno", "2026-11", "s1")], shasIngeridos: new Set(["s1"]), hasta: "2026-10", hoy: "2026-12-01",
    ingeridosSinArchivo: [{ institucion: "banco-csv", periodo: "2026-10" }],
    registradas: [{ cuenta: "banco-uno", etiquetas: ["Oro sint"] }, { cuenta: "banco-csv", etiquetas: ["Csv sint"] },
      { cuenta: "banco-dos", etiquetas: ["Plata sint", "Cobre sint"] }, { cuenta: "banco-dos", etiquetas: ["Plata sint"] }],
  });
  assert.deepEqual(m.cuentas.map((c) => c.cuenta), ["banco-dos", "banco-uno"]);
  assert.deepEqual(m.cuentas[0].etiquetas, ["Cobre sint", "Plata sint"]);
  assert.equal(m.total.exigibles, 2);
  // Sin `registradas` (cargar.mjs y quien no lee el libro) el mapa es el de siempre.
  const antes = mapaDeCobertura({ archivos: [A("banco-uno", "2026-11", "s1")], shasIngeridos: new Set(["s1"]), hasta: "2026-10", hoy: "2026-12-01" });
  assert.deepEqual(antes.cuentas.map((c) => c.cuenta), ["banco-uno"]);
});

test("historiaDeCuenta: cuántos de los últimos N meses están cargados, y cuáles faltan (D3 = b: opcional)", () => {
  const m = mapaDeCobertura({
    archivos: [A("banco-uno", "2026-09", "s0"), A("banco-uno", "2026-10", "s1"), A("banco-uno", "2026-11", "s2")],
    shasIngeridos: new Set(["s1", "s2"]), hasta: "2026-10", cortes: cortesDe({ "banco-uno": 12 }), hoy: "2026-12-01",
  });
  const h = historiaDeCuenta(m.cuentas[0], { meses: 6 });
  assert.deepEqual({ de: h.de, cargados: h.cargados, desde: h.desde, hasta: h.hasta }, { de: 6, cargados: 2, desde: "2026-06", hasta: "2026-11" });
  assert.deepEqual(h.faltan, ["2026-06", "2026-07", "2026-08", "2026-09"]);
  assert.deepEqual(h.en_disco, ["2026-09"], "lo que ya está en la Mac se dice aparte");
  assert.equal(historiaDeCuenta(null, { meses: 6 }), null);
  assert.throws(() => historiaDeCuenta(m.cuentas[0], {}), /meses/);
});
