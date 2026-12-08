// Tests de categorizar — node:test, sin deps.
//
// Fixtures SINTÉTICOS en `tests/fixtures/categorizacion/`; se usa la taxonomía real
// (`taxonomy.json`, trackeada, sin valores). Ningún monto ni dato real acá.
//
// Correr: node --test scripts/lib/categorizar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { menuDeCategorias } from "./grupos-residuo.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validarTaxonomia, categorizar, categorizarLista, ladoAdmite, ladoDeMonto, motivoDeLado, NECESIDADES } from "./categorizar.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const ledger = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "categorizacion", "ledger-sintetico.json"), "utf8"));

test("taxonomy.json real es válida", () => {
  assert.ok(validarTaxonomia(tax).ok);
});

test("ROJO: taxonomía inválida se ataja (tipo/id/reglas/dup)", () => {
  assert.ok(validarTaxonomia({ categorias: [] }).errores.includes("categorias-ausentes"));
  assert.ok(validarTaxonomia({ sin_categoria: "x", categorias: [{ id: "a", tipo: "malo", reglas: ["r"] }] }).errores.includes("tipo-invalido"));
  assert.ok(validarTaxonomia({ sin_categoria: "x", categorias: [{ id: "a", tipo: "gasto", reglas: [] }] }).errores.includes("reglas-invalidas"));
  const dup = validarTaxonomia({ sin_categoria: "x", categorias: [{ id: "a", tipo: "gasto", reglas: ["r"] }, { id: "a", tipo: "ingreso", reglas: ["s"] }] });
  assert.ok(dup.errores.includes("id-duplicado"));
});

test("categorizar: match por keyword; primer match por orden (nomina antes que transferencia)", () => {
  assert.equal(categorizar("DEPOSITO NOMINA SYNTHETIC", tax).categoria, "ingreso.nomina");
  assert.equal(categorizar("PAGO SERVICIO CFE SYNTHETIC", tax).categoria, "gasto.servicios");
  assert.equal(categorizar("FARMACIA MEDICINA SYNTHETIC", tax).categoria, "gasto.salud");
  // v4: pagar la tarjeta NO es gasto (la compra ya se contó en la tarjeta): es mecánica de deuda.
  assert.equal(categorizar("PAGO TARJETA TDC SYNTHETIC", tax).categoria, "mecanica.pago-deuda");
});

test("ROJO fail-closed: descripción sin regla → sin-categoria (NO se adivina)", () => {
  const r = categorizar("ZZZQWERTY MOVIMIENTO RARO SYNTHETIC", tax);
  assert.equal(r.categoria, "sin-categoria");
  assert.equal(r.meta, null);
  assert.equal(r.regla, null);
});

test("mapeo a meta: mecanica.pago-deuda → pagar-deuda; gasto.salud → salud", () => {
  assert.equal(categorizar("PAGO TARJETA SYNTHETIC", tax).meta, "pagar-deuda");
  assert.equal(categorizar("FARMACIA SYNTHETIC", tax).meta, "salud");
});

test("VERDE: ledger sintético 100% categorizado", () => {
  const res = categorizarLista(ledger, tax);
  assert.equal(res.total, 6);
  assert.equal(res.categorizadas, 6);
  assert.equal(res.sinCategoria, 0);
  assert.equal(res.cobertura, 100);
});

test("cobertura parcial: un huérfano baja la cobertura, no rompe", () => {
  const conHuerfano = [...ledger, { id: 99, descripcion: "XYZ SIN REGLA SYNTHETIC", lado: "cargo" }];
  const res = categorizarLista(conHuerfano, tax);
  assert.equal(res.total, 7);
  assert.equal(res.categorizadas, 6);
  assert.equal(res.sinCategoria, 1);
  assert.ok(res.cobertura < 100 && res.cobertura > 85);
});

test("porCategoria cuenta por categoría (conteos, no montos)", () => {
  const res = categorizarLista(ledger, tax);
  assert.equal(res.porCategoria["ingreso.nomina"], 1);
  assert.equal(res.porCategoria["gasto.servicios"], 1);
  assert.equal(Object.values(res.porCategoria).reduce((a, b) => a + b, 0), 6);
});

test("LEAK-SAFE: asignaciones no cargan la descripción, solo id/categoria/meta/regla/ambiguo/ladoContradicho", () => {
  const res = categorizarLista(ledger, tax);
  for (const a of res.asignaciones) {
    // La lista de claves es EXACTA a propósito: una clave nueva que arrastre la descripción
    // se pone roja acá. `ambiguo` lleva un motivo en kebab (`ambiguo:<categoria>/<regla>`),
    // que sale de `taxonomy.json` y no del movimiento.
    assert.deepEqual(Object.keys(a).sort(), ["ambiguo", "categoria", "id", "ladoContradicho", "meta", "regla"]);
  }
  assert.ok(!JSON.stringify(res.asignaciones).includes("SYNTHETIC"));
});


// =============================================================================================
// v4 (recibo 0236): el CONTRATO DE LADO, los campos `lado`/`necesidad`/`recurrente`, y el orden.
// Todo con descripciones SINTÉTICAS: formas del formato bancario, ningún comercio ni nombre real.
// =============================================================================================

const C = { lado: "cargo" };
const A = { lado: "abono" };

test("§LADO-1 · un CARGO nunca cae en ingreso: el SPEI de salida queda POR DECLARAR, nombrado", () => {
  const r = categorizar("PAGO TRANSFERENCIA SPEI SINTETICA", tax, C);
  assert.equal(r.categoria, "sin-categoria");
  assert.equal(r.ladoContradicho, "ingreso.transferencia");
  assert.equal(r.regla, motivoDeLado("ingreso.transferencia"));
  assert.equal(r.ambiguo, null, "por declarar NO es ambiguo: son dos motivos distintos");
  // El MISMO texto como abono sí es ingreso: el guard mira el lado, no el texto.
  assert.equal(categorizar("ABONO TRANSFERENCIA SPEI SINTETICA", tax, A).categoria, "ingreso.transferencia");
});

test("§LADO-2 · un ABONO nunca cae en gasto: una devolución de comercio sin regla de abono queda por declarar", () => {
  const r = categorizar("AMAZON MX DEVOL SINTETICA", tax, A);
  assert.equal(r.categoria, "sin-categoria");
  assert.equal(r.ladoContradicho, "gasto.compras");
  assert.equal(categorizar("AMAZON MX SINTETICA", tax, C).categoria, "gasto.compras");
});

test("§LADO-3 · SALTA y SIGUE (no frena): el abono de intereses es rendimiento; el cargo, comisión", () => {
  assert.equal(categorizar("ABONO INTERESES DEL PERIODO SINTETICO", tax, A).categoria, "ingreso.rendimientos");
  assert.equal(categorizar("INTERESES ORDINARIOS SINTETICOS", tax, C).categoria, "gasto.comisiones");
  // Con acento también (antes `interes` no casaba `interés` y el costo de deuda quedaba sin categoría).
  assert.equal(categorizar("INTERÉS FINANCIERO SINTETICO", tax, C).categoria, "gasto.comisiones");
  // Un depósito en efectivo es un ABONO: ya no puede ser `gasto.efectivo` (cayó a la de abono).
  assert.equal(categorizar("DEPOSITO EN EFECTIVO ATM SINTETICO", tax, A).categoria, "ingreso.transferencia");
});

test("§LADO-4 · EXHAUSTIVO sobre la taxonomía real: ninguna regla lleva un cargo a ingreso ni un abono a gasto", () => {
  // Para CADA regla de CADA categoría: su propio texto, como cargo y como abono. Si mañana alguien
  // agrega una categoría sin `lado` o con el lado equivocado, esto se pone rojo antes de que un
  // dinero que sale entre como ingreso.
  let probadas = 0;
  for (const c of tax.categorias) for (const r of c.reglas) {
    const t = `${r} SINTETICO`;
    const cargo = categorizar(t, tax, C);
    const abono = categorizar(t, tax, A);
    assert.ok(!cargo.categoria.startsWith("ingreso."), `cargo «${r}» → ${cargo.categoria}`);
    assert.ok(!abono.categoria.startsWith("gasto."), `abono «${r}» → ${abono.categoria}`);
    probadas += 1;
  }
  assert.ok(probadas > 300, `defensa contra falso verde: esperaba >300 reglas, probé ${probadas}`);
});

test("§LADO-5 · sin lado (importe cero, o la pregunta de texto puro) NO hay guard", () => {
  assert.equal(categorizar("ABONO TRANSFERENCIA SPEI SINTETICA", tax, { lado: null }).categoria, "ingreso.transferencia");
  assert.equal(categorizar("ABONO TRANSFERENCIA SPEI SINTETICA", tax).categoria, "ingreso.transferencia");
  assert.equal(ladoDeMonto(-1), "cargo");
  assert.equal(ladoDeMonto(1), "abono");
  assert.equal(ladoDeMonto(0), null);
  assert.equal(ladoAdmite("ambos", "cargo"), true);
  assert.equal(ladoAdmite("abono", "cargo"), false);
  assert.equal(ladoAdmite("abono", null), true);
});

test("§LADO-6 · el camino del ledger EXIGE el lado: una fila sin la clave se rechaza, no se categoriza sin guard", () => {
  assert.throws(() => categorizarLista([{ id: 1, descripcion: "PAGO TRANSFERENCIA SPEI SINTETICA" }], tax), /fila-sin-lado/);
  const res = categorizarLista([
    { id: 1, descripcion: "PAGO TRANSFERENCIA SPEI SINTETICA", lado: "cargo" },
    { id: 2, descripcion: "ABONO TRANSFERENCIA SPEI SINTETICA", lado: "abono" },
  ], tax);
  assert.equal(res.porDeclarar, 1);
  assert.deepEqual(res.porLadoContradicho, { "ingreso.transferencia": 1 });
  assert.equal(res.sinCategoria, 1, "lo POR DECLARAR vive dentro de sin-categoria: la cobertura tiene que decirlo");
});

test("§V4-1 · el ORDEN semántico nuevo: rendimientos antes que traspaso, traspaso antes que despensa", () => {
  const ids = tax.categorias.map((c) => c.id);
  assert.ok(ids.indexOf("ingreso.rendimientos") < ids.indexOf("mecanica.traspaso-propio"));
  assert.ok(ids.indexOf("mecanica.traspaso-propio") < ids.indexOf("gasto.despensa"));
  assert.ok(ids.indexOf("gasto.vivienda") < ids.indexOf("gasto.servicios"));
  // La regla genérica `super` de despensa casaba DENTRO del texto de un traspaso entre cuentas.
  assert.equal(categorizar("CARGO TRANSFERENCIA ENLACE SUPERSINTETICA", tax, C).categoria, "mecanica.traspaso-propio");
  assert.equal(categorizar("ABONO TRANSFERENCIA ENLACE SUPERSINTETICA", tax, A).categoria, "mecanica.traspaso-propio");
  // `inversion` es traspaso, salvo el interés (rendimiento) y la retención (impuesto).
  assert.equal(categorizar("CARGO SINTETICO INVERSION PLAZO", tax, C).categoria, "mecanica.traspaso-propio");
  assert.equal(categorizar("LIQUIDACION INVERSION PLAZO SINTETICA", tax, A).categoria, "mecanica.traspaso-propio");
  assert.equal(categorizar("SINTETICO INTERESES INVERSION PLAZO", tax, A).categoria, "ingreso.rendimientos");
  assert.equal(categorizar("CARGO RETENCION ISR SINTETICO PLAZO", tax, C).categoria, "gasto.impuestos");
});

test("§V4-2 · el pago de una tarjeta es mecánica de deuda de los DOS lados; la domiciliación sola NO lo es", () => {
  assert.equal(categorizar("CARGO PAGO TARJETA CREDITO SINTETICO", tax, C).categoria, "mecanica.pago-deuda");
  assert.equal(categorizar("GRACIAS POR SU PAGO EN LINEA SINTETICO", tax, A).categoria, "mecanica.pago-deuda");
  assert.equal(categorizar("PAGO POR TRANSFERENCIA SINTETICO", tax, A).categoria, "mecanica.pago-deuda");
  // La domiciliación es pago de deuda SÓLO con par (emparejar.mjs): por texto no es nada.
  assert.equal(categorizar("DOMICILIACION PAGO SERVICIO SINTETICO", tax, C).categoria, "sin-categoria");
  assert.ok(!tax.categorias.some((c) => c.id === "gasto.tarjeta"), "pagar la tarjeta dejó de ser gasto");
});

test("§V4-3 · vivienda y manutención existen; `mantenimiento`/`condominio` salieron de servicios a vivienda", () => {
  assert.equal(categorizar("CUOTA MANTENIMIENTO CONDOMINIO SINTETICO", tax, C).categoria, "gasto.vivienda");
  assert.equal(categorizar("PENSION ALIMENTICIA SINTETICA", tax, C).categoria, "gasto.manutencion");
  const serv = tax.categorias.find((c) => c.id === "gasto.servicios");
  assert.ok(!serv.reglas.includes("mantenimiento") && !serv.reglas.includes("condominio"));
});

test("§V4-4 · `necesidad` es el DEFAULT que el capitán confirmó (Q6, 2026-10-05), categoría por categoría", () => {
  const esperado = {
    necesario: ["vivienda", "manutencion", "salud", "despensa", "seguros", "servicios", "telecom", "educacion", "combustible", "impuestos"],
    discrecional: ["viajes", "restaurantes", "entretenimiento"],
    mixto: ["efectivo", "compras", "transporte", "suscripciones", "mascotas", "hogar", "cuidado-personal"],
    deuda: ["comisiones", "msi-parcialidad"],
  };
  // `gasto.boda` NO está arriba a propósito: su `mixto` es una PROPUESTA (el «por decidir» de la
  // vista de cuatro cubetas) que el capitán todavía no confirmó. Cuando la decida, pasa a su eje.
  const propuestas = { boda: "mixto" };
  const gastos = tax.categorias.filter((c) => c.tipo === "gasto");
  for (const [id, eje] of Object.entries(propuestas)) assert.equal(gastos.find((x) => x.id === `gasto.${id}`)?.necesidad, eje, `gasto.${id}`);
  for (const [eje, ids] of Object.entries(esperado)) for (const id of ids) {
    const c = gastos.find((x) => x.id === `gasto.${id}`);
    assert.ok(c, `gasto.${id} no existe`);
    assert.equal(c.necesidad, eje, `gasto.${id}`);
  }
  assert.equal(gastos.length, Object.values(esperado).flat().length + Object.keys(propuestas).length, "un gasto nuevo sin necesidad DECLARADA en este test");
  for (const c of tax.categorias.filter((x) => x.tipo !== "gasto")) assert.equal(c.necesidad, undefined, `${c.id} no es gasto y declara necesidad`);
  assert.ok([...NECESIDADES].every((n) => Object.keys(esperado).includes(n)));
});

test("§V4-5 · `ingreso.extraordinario`: sin reglas, sólo override, y NO recurrente (el guard del primer promedio)", () => {
  const c = tax.categorias.find((x) => x.id === "ingreso.extraordinario");
  assert.equal(c.recurrente, false);
  assert.equal(c.solo_override, true);
  assert.deepEqual(c.reglas, []);
  assert.equal(c.lado, "abono");
  // `liquidacion` en el texto bancario es el VENCIMIENTO de un pagaré: ninguna regla la manda acá.
  assert.notEqual(categorizar("LIQUIDACION INVERSION PLAZO SINTETICA", tax, A).categoria, "ingreso.extraordinario");
  for (const m of tax.categorias.filter((x) => x.tipo === "mecanica")) assert.equal(m.recurrente, false, m.id);
});

test("§BODA-1 · `gasto.boda`: un cargo que no se repite, sin reglas y sólo por override (el banco no imprime el concepto)", () => {
  const c = tax.categorias.find((x) => x.id === "gasto.boda");
  assert.ok(c, "gasto.boda no existe");
  assert.equal(c.tipo, "gasto");
  assert.equal(c.lado, "cargo");
  assert.equal(c.recurrente, false, "un promedio del gasto del mes no puede sumar la boda");
  assert.equal(c.presupuestable, false, "la boda tiene su propio control: no entra al presupuesto mensual");
  assert.equal(c.solo_override, true);
  assert.deepEqual(c.reglas, []);
  // Ni por texto ni del otro lado: un abono que diga «boda» (un regalo, un reembolso) NO cae acá.
  assert.notEqual(categorizar("TRANSFERENCIA PAGO BODA SINTETICA", tax, C).categoria, "gasto.boda");
  assert.notEqual(categorizar("ABONO BODA SINTETICO", tax, A).categoria, "gasto.boda");
  // La sesión de grupos (P2) guarda REGLAS: su menú no puede ofrecerla (y si lo hiciera,
  // `categorizacion-local` la rechazaría con `categoria-solo-override`).
  assert.ok(!menuDeCategorias(tax, "cargo").some((m) => m.id === "gasto.boda"), "la sesión de grupos ofrece gasto.boda");
});

test("§V4-6 · el validador exige los tres campos y las dos vías de estructura bien formadas", () => {
  const base = { sin_categoria: "s", categorias: [{ id: "gasto.a", tipo: "gasto", lado: "cargo", necesidad: "mixto", recurrente: true, reglas: ["r"] }] };
  assert.ok(validarTaxonomia(base).ok);
  const con = (cambio) => validarTaxonomia({ ...base, categorias: [{ ...base.categorias[0], ...cambio }] }).errores;
  assert.ok(con({ lado: undefined }).includes("lado-invalido"));
  assert.ok(con({ lado: "abono" }).includes("lado-contradice-tipo"), "un gasto que entra");
  assert.ok(con({ necesidad: undefined }).includes("necesidad-invalida"));
  assert.ok(con({ necesidad: "a-veces" }).includes("necesidad-invalida"));
  assert.ok(con({ recurrente: "si" }).includes("recurrente-invalido"));
  assert.ok(con({ reglas: [] }).includes("reglas-invalidas"), "sin reglas y sin otra vía es inalcanzable");
  assert.ok(con({ por_par: { reglas: [], contraparte: "deuda" } }).includes("por-par-invalido"));
  assert.ok(con({ por_par: { reglas: ["x"], contraparte: "luna" } }).includes("por-par-invalido"));
  const ing = { id: "ingreso.b", tipo: "ingreso", lado: "cargo", recurrente: true, reglas: ["r"] };
  assert.ok(validarTaxonomia({ ...base, categorias: [ing] }).errores.includes("lado-contradice-tipo"), "un ingreso que sale");
  assert.ok(validarTaxonomia({ ...base, categorias: [{ ...ing, lado: "abono", necesidad: "mixto" }] }).errores.includes("necesidad-fuera-de-gasto"));
  const lig = { id: "mecanica.l", tipo: "mecanica", lado: "cargo", recurrente: false, reglas: [], por_ligadura: { parcialidad: "gasto.a", diferimiento: "mecanica.no-existe", plazos: [3] } };
  assert.ok(validarTaxonomia({ ...base, categorias: [...base.categorias, lig] }).errores.includes("por-ligadura-invalida"));
  const dif = { id: "mecanica.d", tipo: "mecanica", lado: "ambos", recurrente: false, reglas: ["d"] };
  assert.ok(validarTaxonomia({ ...base, categorias: [...base.categorias, dif, { ...lig, por_ligadura: { ...lig.por_ligadura, diferimiento: "mecanica.d" } }] }).ok);
  assert.ok(validarTaxonomia({ ...base, categorias: [...base.categorias, dif, { ...lig, por_ligadura: { parcialidad: "gasto.a", diferimiento: "mecanica.d", plazos: [1] } }] }).errores.includes("por-ligadura-invalida"));
});

test("§D4-1 · `mercado` ya no casa DENTRO de `mercadopago` (borde de palabra): decide el comercio detrás, y `mercadopago` salió de compras", () => {
  const despensa = tax.categorias.find((c) => c.id === "gasto.despensa");
  assert.ok(despensa.reglas.includes("mercado "), "la regla de despensa lleva el borde de palabra");
  assert.ok(!despensa.reglas.includes("mercado"), "el borde de palabra cayó y `mercado` volvió a casar por subcadena");
  assert.ok(!tax.categorias.find((c) => c.id === "gasto.compras").reglas.includes("mercadopago"), "mercadopago sigue en compras");
  // Un comercio de despensa DETRÁS de la pasarela sigue siendo despensa (por el comercio).
  assert.equal(categorizar("MERCADOPAGO*SORIANA SYNTHETIC", tax, C).categoria, "gasto.despensa");
  // Un comercio cualquiera detrás ya NO cae en despensa por la palabra `mercado`.
  assert.equal(categorizar("MERCADOPAGO*ZZQWERTY SYNTHETIC", tax, C).categoria, "sin-categoria");
  // Un mercado REAL (palabra suelta) sigue siendo despensa.
  assert.equal(categorizar("MERCADO LA FLOR SYNTHETIC", tax, C).categoria, "gasto.despensa");
  // El mismo borde saca a `mercadolibre` de despensa: vuelve a su regla de compras.
  assert.equal(categorizar("MERCADOLIBRE COMPRA SYNTHETIC", tax, C).categoria, "gasto.compras");
});

test("§D4-2 · Mercado Libre es COMPRAS (decisión del capitán 2026-10-08): su regla PRECEDE al `mercado ` de despensa y al `ado ` de viajes", () => {
  const compras = tax.categorias.find((c) => c.id === "gasto.compras");
  assert.deepEqual(compras.preceden, { antes_de: "gasto.despensa", reglas: ["mercado libre", "mercadolibre"] }, "la precedencia se declara en la taxonomía");
  // Las dos palabras: hoy la ganaba `mercado ` (despensa); sin la precedencia, la ganaría `ado ` (viajes).
  assert.equal(categorizar("MERCADO LIBRE COMPRA SYNTHETIC", tax, C).categoria, "gasto.compras");
  assert.equal(categorizar("MERCADO LIBRE COMPRA SYNTHETIC", tax, C).regla, "mercado libre");
  assert.equal(categorizar("PAGO MERCADO LIBRE", tax, C).categoria, "gasto.compras");
  assert.equal(categorizar("MERCADOLIBRE COMPRA SYNTHETIC", tax, C).categoria, "gasto.compras");
  // Adelanta SÓLO hasta despensa: lo que el archivo pone antes (la parcialidad MSI) sigue ganando.
  assert.equal(categorizar("MERCADO LIBRE MSI 03 DE 06 SYNTHETIC", tax, C).categoria, "gasto.msi-parcialidad");
  // La precedencia NO afloja el contrato de lado: un abono de Mercado Libre no es un gasto.
  const abono = categorizar("MERCADO LIBRE ZZQWERTY SYNTHETIC", tax, { lado: "abono" });
  assert.equal(abono.categoria, "sin-categoria");
  assert.equal(abono.ladoContradicho, "gasto.compras", "la primera que la reclamó es la que precede");
});

test("§D4-3 · `mercado` al FINAL del texto sigue siendo despensa: el borde de palabra también lo da el fin del texto", () => {
  const despensa = tax.categorias.find((c) => c.id === "gasto.despensa");
  assert.deepEqual(despensa.borde_al_final, ["mercado "]);
  assert.equal(categorizar("COMPRA EN MERCADO", tax, C).categoria, "gasto.despensa");
  assert.equal(categorizar("COMPRA EN MERCADO", tax, C).regla, "mercado ");
  // Lo que ya casaba, igual que antes.
  assert.equal(categorizar("MERCADO LA FLOR SYNTHETIC", tax, C).categoria, "gasto.despensa");
  assert.equal(categorizar("MERCADOPAGO*ZZQWERTY SYNTHETIC", tax, C).categoria, "sin-categoria");
  // SUPERMERCADO: hoy despensa por la regla `super` (va antes que `mercado ` en la misma categoría), y sigue igual.
  for (const d of ["SUPERMERCADO", "SUPERMERCADO ZZQ", "PAGO SUPERMERCADO"]) {
    const r = categorizar(d, tax, C);
    assert.equal(r.categoria, "gasto.despensa", d);
    assert.equal(r.regla, "super", d);
  }
  // El fin de texto vale SÓLO para la regla que lo declara: `bar ` al final no cambia.
  assert.notEqual(categorizar("ZZQ COCTEL BAR", tax, C).regla, "bar ");
});

test("§D4-4 · el validador ataja `preceden` y `borde_al_final` mal formados", () => {
  const base = { sin_categoria: "s", categorias: [{ id: "gasto.a", tipo: "gasto", lado: "cargo", necesidad: "mixto", recurrente: true, reglas: ["r", "p "] }] };
  const con = (cambio) => validarTaxonomia({ ...base, categorias: [{ ...base.categorias[0], ...cambio }] }).errores;
  assert.ok(validarTaxonomia(base).ok);
  const previa = { id: "gasto.z", tipo: "gasto", lado: "cargo", necesidad: "mixto", recurrente: true, reglas: ["z"] };
  const conPrevia = (cambio) => validarTaxonomia({ ...base, categorias: [previa, { ...base.categorias[0], ...cambio }] }).errores;
  assert.deepEqual(conPrevia({ preceden: { antes_de: "gasto.z", reglas: ["r"] }, borde_al_final: ["p "] }), []);
  assert.ok(conPrevia({ preceden: { antes_de: "gasto.z", reglas: ["no-es-regla"] } }).includes("preceden-invalido"), "una precedencia que no es regla de la categoría");
  assert.ok(conPrevia({ preceden: { antes_de: "gasto.z", reglas: [] } }).includes("preceden-invalido"));
  assert.ok(conPrevia({ preceden: ["r"] }).includes("preceden-invalido"), "sin a qué categoría se adelanta");
  assert.ok(conPrevia({ preceden: { antes_de: "gasto.no-existe", reglas: ["r"] } }).includes("preceden-invalido"));
  assert.ok(con({ preceden: { antes_de: "gasto.a", reglas: ["r"] } }).includes("preceden-invalido"), "adelantarse a sí misma");
  const tardia = validarTaxonomia({ ...base, categorias: [{ ...base.categorias[0], preceden: { antes_de: "gasto.z", reglas: ["r"] } }, previa] });
  assert.ok(tardia.errores.includes("preceden-invalido"), "adelantarse a una categoría que ya viene después");
  assert.ok(con({ borde_al_final: ["r"] }).includes("borde-al-final-invalido"), "sin espacio final no hay borde que extender");
  assert.ok(con({ borde_al_final: ["q "] }).includes("borde-al-final-invalido"), "una regla que no es de la categoría");
});

test("§D4-5 · «MERCADO PAGO» es una FORMA DE PAGAR, no un comercio (decisión del capitán 2026-10-09): la taxonomía la declara pasarela y las reglas leen el comercio detrás", () => {
  assert.deepEqual(tax.pasarelas, ["mercado pago"], "la pasarela se declara en la taxonomía");
  // (a) Sola, no nombra a nadie: SIN CATEGORÍA (hoy la ganaba `mercado ` de despensa).
  for (const d of ["MERCADO PAGO", "MERCADO PAGO ZZQWERTY SYNTHETIC", "MERCADO PAGO *ZZQWERTY"]) {
    const r = categorizar(d, tax, C);
    assert.equal(r.categoria, "sin-categoria", d);
    assert.equal(r.regla, null, `${d}: residuo de siempre, no un motivo`);
  }
  // (b) El comercio DETRÁS lo categorizan las reglas de siempre, como si la pasarela no estuviera.
  assert.equal(categorizar("MERCADO PAGO *ABARROTES ZZQ SYNTHETIC", tax, C).categoria, "gasto.despensa");
  assert.equal(categorizar("MERCADO PAGO *ABARROTES ZZQ SYNTHETIC", tax, C).regla, "abarrote");
  assert.equal(categorizar("MERCADO PAGO *TAXI ZZQ SYNTHETIC", tax, C).categoria, "gasto.transporte");
  assert.equal(categorizar("MERCADO PAGO*TAXI ZZQ", tax, C).categoria, "gasto.transporte");
  // Lo demás NO cambia: Mercado Libre es compras, `mercado` suelto o al final es despensa.
  assert.equal(categorizar("MERCADO LIBRE COMPRA SYNTHETIC", tax, C).categoria, "gasto.compras");
  assert.equal(categorizar("PAGO MERCADO LIBRE", tax, C).categoria, "gasto.compras");
  assert.equal(categorizar("MERCADO LA FLOR SYNTHETIC", tax, C).categoria, "gasto.despensa");
  assert.equal(categorizar("COMPRA EN MERCADO", tax, C).categoria, "gasto.despensa");
  assert.equal(categorizar("MERCADOPAGO*ZZQWERTY SYNTHETIC", tax, C).categoria, "sin-categoria");
  // Se salta la pasarela como PALABRA: dentro de otra palabra no es la pasarela.
  assert.equal(categorizar("SUPERMERCADO PAGO ZZQ", tax, C).regla, "super");
  // El contrato de lado sigue juzgando sobre el comercio detrás.
  assert.equal(categorizar("MERCADO PAGO *TAXI ZZQ", tax, { lado: "abono" }).ladoContradicho, "gasto.transporte");
});

test("§D4-6 · el validador ataja `pasarelas` mal formadas", () => {
  const base = { sin_categoria: "s", categorias: [{ id: "gasto.a", tipo: "gasto", lado: "cargo", necesidad: "mixto", recurrente: true, reglas: ["r"] }] };
  assert.ok(validarTaxonomia({ ...base, pasarelas: ["mercado pago"] }).ok);
  for (const malo of [[], "mercado pago", [""], ["  "], [3], ["r"]]) {
    assert.ok(validarTaxonomia({ ...base, pasarelas: malo }).errores.includes("pasarelas-invalidas"), JSON.stringify(malo));
  }
});
