// Tests de grupos-residuo — la sesión de grupos (P2). Filas INVENTADAS, nunca las reales; la
// taxonomía es la trackeada (no lleva valores).
//
// Correr: node --test scripts/lib/grupos-residuo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  regionDeClave, palabrasSignificativas, agruparResiduo, menuDeCategorias, frecuenciaDeCategorias, reglaDeGrupo, vistaPrevia,
  efectoDeRegla, coberturaDeLado, sesionVacia, validarSesion, anotar, huella, medirPrimeros,
  categoriaDeMedicion, MIN_CABEZA,
} from "./grupos-residuo.mjs";
import { reglaCasa, erroresDeRegla } from "./categorizacion-local.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const SIN = tax.sin_categoria;
const DEB = "_cuentas/banco-sintetico/cheques";
const TAR = "banco-sintetico/tarjeta";
const TAR2 = "banco-sintetico/otra";

let siguiente = 1;
const F = (descripcion, monto_centavos, { institucion = TAR, fecha = "2026-03-05", categoria = SIN, origen = null } = {}) => ({
  id: siguiente++, descripcion, monto_centavos, institucion, fecha, categoria, origen,
  lado: monto_centavos < 0 ? "cargo" : monto_centavos > 0 ? "abono" : null,
});

test("§GR-1 · la cabeza es la primera palabra que NOMBRA algo: ni formato, ni fecha de amex, ni SPEI, ni dígitos, ni siglas", () => {
  assert.deepEqual(palabrasSignificativas("de marzo ZORVEX MONTERREY 4471"), ["zorvex", "monterrey"]);
  assert.deepEqual(palabrasSignificativas("PAGO TRANSFERENCIA SPEl HORA 10:11:12"), [], "la cáscara de la transferencia no nombra a nadie");
  assert.deepEqual(palabrasSignificativas("PAGO TRANSFERENCIA SPE| CODI 4471"), []);
  assert.deepEqual(palabrasSignificativas("MEX GDL ZORVEX7 QUIMBA"), ["quimba"], `menos de ${MIN_CABEZA} letras o con dígitos no es cabeza`);
  assert.deepEqual(palabrasSignificativas("SA DE CV QUIMBA"), ["quimba"], "el ruido legal no es cabeza");
  // Con beneficiario impreso, lo de ANTES de `transferencia a` es formato aunque no esté listado.
  assert.equal(regionDeClave("PAGO TRANSF ZZQENVIO SPEl TRANSFERENCIA A CENTINELA QZXW"), "centinela qzxw");
  assert.deepEqual(palabrasSignificativas("PAGO TRANSF ZZQENVIO SPEl TRANSFERENCIA A CENTINELA QZXW"), ["centinela", "qzxw"]);
});

test("§GR-2 · agrupa por cabeza entre carpetas del MISMO lado, por importe repetido sin texto, y lo de importe único queda suelto", () => {
  const filas = [
    F("de marzo ZORVEX MONTERREY", -5000), F("ZORVEX NORTE", -7000, { institucion: TAR2 }),
    F("ZORVEX DEVOLUCION", 1000),                                    // otro lado: otro grupo
    F("PAGO TRANSFERENCIA SPEI HORA 10:11:12", -150000, { institucion: DEB }),
    F("PAGO TRANSFERENCIA SPEl HORA 09:08:07", -150000, { institucion: DEB, fecha: "2026-04-05" }),
    F("PAGO TRANSFERENCIA SPE| HORA 01:02:03", -77700, { institucion: DEB }), // importe único
    F("QUIMBA CENTRO", -900, { categoria: "gasto.compras" }),        // ya categorizada: sólo totales
  ];
  const { grupos, sueltas, totales } = agruparResiduo({ filas, tax });
  assert.deepEqual(grupos.map((g) => [g.via, g.lado, g.clave, g.filas.length]), [
    ["importe", "cargo", null, 2],
    ["cabeza", "cargo", "zorvex", 2],
    ["cabeza", "abono", "zorvex", 1],
  ], "ordenados por DINERO, no por conteo");
  const imp = grupos[0];
  assert.equal(imp.importe, 150000);
  assert.equal(imp.institucion, DEB);
  assert.equal(imp.meses, 2, "las dos variantes de SPEI son el MISMO grupo");
  assert.deepEqual(grupos[1].instituciones, [TAR2, TAR].sort());
  assert.deepEqual(sueltas, { n: 1, peso: 77700, porLado: { cargo: 77700, abono: 0 } }, "un importe que sale una vez no es un grupo");
  assert.equal(totales.cargo.total, 5000 + 7000 + 150000 * 2 + 77700 + 900);
  assert.equal(totales.cargo.residuo, totales.cargo.total - 900);
});

test("§GR-3 · PARTIR: la clave crece una palabra; lo que no trae otra palabra queda en un grupo que ya no se parte", () => {
  const filas = [F("PLATAFX QUIMBAMEDIA", -3000), F("PLATAFX QUIMBAMEDIA", -3000), F("PLATAFX ZORVEXTIENDA", -2000), F("PLATAFX", -100)];
  const antes = agruparResiduo({ filas, tax });
  assert.deepEqual(antes.grupos.map((g) => [g.clave, g.filas.length, g.partible]), [["platafx", 4, true]]);
  const partidos = new Set([huella(antes.grupos[0].id)]);
  const despues = agruparResiduo({ filas, tax, partidos });
  assert.deepEqual(despues.grupos.map((g) => [g.clave, g.filas.length, g.partible]), [
    ["platafx quimbamedia", 2, false], ["platafx zorvextienda", 1, false], ["platafx", 1, false],
  ]);
});

test("§GR-4 · la regla de un grupo es ACOTADA y su texto está en el texto CRUDO de cada fila (la regla casa de verdad)", () => {
  const filas = [
    F("de marzo ZORVEX, MONTERREY", -5000), F("ZORVEX*NORTE", -7000, { institucion: TAR2 }),
    F("PAGO TRANSFERENCIA SPEI HORA 10:11:12", -150000, { institucion: DEB }),
    F("PAGO TRANSFERENCIA SPEl HORA 09:08:07", -150000, { institucion: DEB }),
    F("FARMACIA DE LA LUNA", -800), F("FARMACIA  DE LA LUNA 22", -800), F("FARMACIA DEL SOL", -700),
  ];
  const porId = new Map(filas.map((f) => [f.id, f]));
  const { grupos } = agruparResiduo({ filas, tax });
  for (const g of grupos) {
    const { ok, regla } = reglaDeGrupo(g, porId, { categoria: g.lado === "cargo" ? "gasto.compras" : "ingreso.reembolso", hoy: "2026-10-06" });
    assert.ok(ok, g.id);
    assert.deepEqual(erroresDeRegla(regla, tax), [], `${g.id}: ${erroresDeRegla(regla, tax)}`);
    assert.equal(regla.lado, g.lado);
    assert.deepEqual(regla.instituciones, g.instituciones, "acotada a las carpetas del grupo");
    assert.equal(regla.declarada_en, "2026-10-06");
    assert.match(regla.nota, /^sesion de grupos \((cabeza|importe)\)$/);
    assert.ok(!/\d/.test(regla.nota), "la nota no lleva cifras");
    for (const id of g.filas) assert.ok(reglaCasa(regla, porId.get(id)), `${g.id}: la regla no casa la fila ${id}`);
  }
  const imp = grupos.find((g) => g.via === "importe");
  const ri = reglaDeGrupo(imp, porId, { categoria: "gasto.compras" }).regla;
  assert.equal(ri.texto, "transferencia", "la palabra más larga que comparten todas");
  assert.deepEqual(ri.importes_centavos, [150000]);
  // Partida, la clave de dos palabras es el TRAMO crudo más frecuente.
  const farm = agruparResiduo({ filas, tax, partidos: new Set([huella(grupos.find((g) => g.clave === "farmacia").id)]) }).grupos.find((g) => g.clave === "farmacia luna");
  assert.equal(reglaDeGrupo(farm, porId, { categoria: "gasto.salud" }).regla.texto, "farmacia de la luna");
});

test("§GR-5 · sin texto común no hay regla (fail-closed), y un grupo por cabeza nunca lleva importe", () => {
  const filas = [F("PAGO TRANSFERENCIA SPEI HORA 1", -100, { institucion: DEB }), F("ENVIO CODI 2", -100, { institucion: DEB })];
  const porId = new Map(filas.map((f) => [f.id, f]));
  const [g] = agruparResiduo({ filas, tax }).grupos;
  assert.equal(g.via, "importe");
  assert.deepEqual(reglaDeGrupo(g, porId, { categoria: "gasto.compras" }), { ok: false, motivo: "sin-texto-comun" });
  const c = [F("ZORVEX UNO", -100)];
  const [gc] = agruparResiduo({ filas: c, tax }).grupos;
  assert.equal("importes_centavos" in reglaDeGrupo(gc, new Map(c.map((f) => [f.id, f])), { categoria: "gasto.compras" }).regla, false);
});

test("§GR-6 · el menú: sólo categorías que admiten el lado, sin las de override ni las de ligadura, numeradas desde 1", () => {
  const cargo = menuDeCategorias(tax, "cargo");
  const abono = menuDeCategorias(tax, "abono");
  assert.deepEqual(cargo.map((m) => m.n), cargo.map((_, i) => i + 1));
  assert.ok(cargo.every((m) => !m.id.startsWith("ingreso.")), "un cargo no se ofrece como ingreso");
  assert.ok(abono.every((m) => !m.id.startsWith("gasto.")), "un abono no se ofrece como gasto");
  for (const id of ["ingreso.extraordinario", "mecanica.pago-msi"]) assert.ok(![...cargo, ...abono].some((m) => m.id === id), `${id} se llega por otra vía`);
  assert.ok(cargo.some((m) => m.id === "mecanica.traspaso-propio"), "una mecánica de dos lados sí se ofrece");
  assert.equal(categoriaDeMedicion(tax, "cargo").startsWith("gasto."), true);
  assert.equal(categoriaDeMedicion(tax, "abono").startsWith("ingreso."), true);
  assert.notEqual(categoriaDeMedicion(tax, "cargo"), "gasto.msi-parcialidad", "la medición no toca la ligadura MSI");
});

test("§GR-7 · la vista previa dice cuánto es del grupo, cuánto de otros, y a quién le QUITARÍA; respeta overrides y reglas previas", () => {
  const filas = [
    F("PLATAFX QUIMBAMEDIA", -3000), F("PLATAFX ZORVEXTIENDA", -2000),
    F("TIENDA PLATAFX", -50),                                                // otro grupo (cabeza tienda)
    F("PLATAFX NETFLIX", -400, { categoria: "gasto.suscripciones", origen: "taxonomia" }), // robo
    F("PLATAFX CORREGIDA", -400, { categoria: "gasto.viajes", origen: "manual" }),        // override: gana
    F("PLATAFX OTRA CARPETA", -400, { institucion: TAR2 }),                  // fuera de las carpetas
  ];
  const porId = new Map(filas.map((f) => [f.id, f]));
  const actuales = new Map(filas.map((f) => [f.id, f]));
  const grupos = agruparResiduo({ filas, tax }).grupos;
  const g = grupos.find((x) => x.clave === "platafx");
  const r = reglaDeGrupo({ ...g, instituciones: [TAR] }, porId, { categoria: null }).regla;
  const v = vistaPrevia(r, { grupo: g, filas, actuales, tax });
  assert.deepEqual([v.capturadas, v.delGrupo, v.deOtrosGrupos, v.roba], [4, 2, 1, { "gasto.suscripciones": 1 }]);
  assert.deepEqual(v.ejemplosOtros, [filas[2].id]);
  assert.deepEqual(v.ejemplosRobo, [{ id: filas[3].id, categoria: "gasto.suscripciones" }]);
  const previa = { texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR] };
  const v2 = vistaPrevia(r, { grupo: g, filas, reglasExistentes: [previa], actuales, tax });
  assert.equal(v2.capturadas, 0, "una regla nueva va al FINAL: lo que ya casa una anterior no lo toma");
});

test("§GR-8 · efectoDeRegla mide la diferencia de dos composiciones: ganadas, perdidas, robadas y la cobertura por lado", () => {
  const antes = [F("A", -100), F("B", -300, { categoria: "gasto.compras" }), F("C", -600, { categoria: "gasto.vivienda" }), F("D", 50)];
  const despues = antes.map((f, i) => ({ ...f, categoria: ["gasto.salud", "gasto.salud", SIN, SIN][i] }));
  const e = efectoDeRegla(antes, despues, tax);
  assert.deepEqual([e.ganadas, e.perdidas, e.robadas], [1, 1, { "gasto.compras": 1 }]);
  assert.equal(e.cargos.antes, 90);
  assert.equal(e.cargos.despues, 40);
  assert.equal(e.abonos.antes, 0);
  assert.equal(coberturaDeLado([], tax, "cargo"), null, "sin dinero no hay cobertura (ni 0% ni 100%)");
});

test("§GR-9 · el archivo de la sesión guarda HUELLAS (no claves), no repite, y uno malformado se rechaza nombrado", () => {
  const id = "t|cargo|centinela";
  const s = anotar(anotar(sesionVacia(), "saltados", id), "saltados", id);
  assert.deepEqual(s.saltados, [huella(id)]);
  assert.match(huella(id), /^[0-9a-f]{16}$/);
  assert.ok(!JSON.stringify(s).includes("centinela"), "la clave (puede ser un nombre) llegó al archivo");
  assert.deepEqual(validarSesion(s), { ok: true, errores: [] });
  assert.deepEqual(validarSesion({ version: 1, saltados: ["centinela"], partidos: [] }).errores, ["saltados-invalidos"]);
  assert.deepEqual(validarSesion({ version: 2, saltados: [], partidos: [], extra: 1 }).errores, ["version-desconocida", "clave-desconocida:extra"]);
  assert.equal(validarSesion([]).ok, false);
});

test("§GR-11 · la pasarela de pago no es la cabeza: el grupo es el comercio detrás; la pasarela sola cae al importe (respaldo)", () => {
  const filas = [
    F("PAYPAL *ZORVEX TIENDA", -5000),
    F("de marzo PAYPAL *ZORVEX TIENDA NORTE", -4000),
    F("PAYPAL *QUIMBA BAZAR", -3000),
    F("PAYPAL", -2000),
    F("PAYPAL", -2000),
  ];
  const { grupos } = agruparResiduo({ filas, tax });
  const cabezas = grupos.filter((g) => g.via === "cabeza");
  // La pasarela no encabeza NADA: los grupos se parten por el comercio que va detrás (dos comercios
  // distintos tras PAYPAL ⇒ dos grupos).
  assert.deepEqual(cabezas.map((g) => [g.clave, g.filas.length]), [["zorvex", 2], ["quimba", 1]]);
  assert.ok(!grupos.some((g) => g.via === "cabeza" && g.clave === "paypal"), "la pasarela quedó de cabeza");
  // La pasarela SOLA (sin comercio detrás) NO deja cabeza vacía: cae al respaldo por importe repetido.
  const imp = grupos.find((g) => g.via === "importe");
  assert.ok(imp, "la pasarela sola no armó un grupo");
  assert.equal(imp.importe, 2000);
  assert.equal(imp.filas.length, 2);
});

test("§GR-10 · medirPrimeros simula la sesión en su orden, reagrupando tras cada regla; sin robo rechaza las que quitan algo; LEAK-SAFE", () => {
  const filas0 = [
    F("ZORVEX UNO", -6000), F("ZORVEX DOS", -4000),
    F("QUIMBA UNO", -3000), F("QUIMBA NETFLIX", -10, { categoria: "gasto.suscripciones" }),
    F("LUNARIA", -1000), F("PAGADO", -6000, { categoria: "gasto.compras" }),
  ];
  // Una composición mínima: las reglas nuevas ganan a lo que no es manual (como la capa local).
  const componer = (reglas) => filas0.map((f) => {
    const r = reglas.find((x) => reglaCasa(x, f));
    return r ? { ...f, categoria: r.categoria } : f;
  });
  const todo = medirPrimeros({ filas0, componer, tax, ks: [1, 2, 9] });
  assert.equal(todo.hoy.cargos.toFixed(2), (100 * 6010 / 20010).toFixed(2));
  assert.deepEqual(todo.resultados.map((r) => [r.k, r.cabeza, r.robadas]), [[1, 1, 0], [2, 2, 1]]);
  assert.equal(todo.resultados[1].cargos.toFixed(2), (100 * 19010 / 20010).toFixed(2));
  assert.equal(todo.agotados, 3, "dice que se acabaron los grupos antes de 9");
  const sinRobo = medirPrimeros({ filas0, componer, tax, ks: [2], aceptarRobo: false });
  assert.deepEqual([sinRobo.resultados[0].cabeza, sinRobo.resultados[0].declinados], [1, 1]);
  const s = JSON.stringify([todo, sinRobo]).toLowerCase();
  for (const w of ["zorvex", "quimba", "lunaria", "netflix"]) assert.ok(!s.includes(w), `la medición soltó «${w}»`);
});

test("§GR-11 · el menú ordenado por USO: frecuencia por lado de la composición (taxonomia·local·manual), empate por la taxonomía; sin filas, el orden de siempre", () => {
  const filas = [
    F("A", -100, { categoria: "gasto.efectivo", origen: "taxonomia" }),
    F("B", -200, { categoria: "gasto.efectivo", origen: "taxonomia" }),
    F("C", -300, { categoria: "gasto.suscripciones", origen: "local" }),
    F("D", -400, { categoria: "gasto.compras", origen: "manual" }),
    F("E", -500, { categoria: "gasto.compras", origen: "par" }),          // estructural: NO es uso
    F("F", 600, { categoria: "ingreso.nomina", origen: "taxonomia" }),     // otro lado
    F("G", -700, { categoria: tax.sin_categoria, origen: "lado" }),        // sin categoría
  ];
  const frec = frecuenciaDeCategorias(filas);
  assert.equal(frec.cargo.get("gasto.efectivo"), 2);
  assert.equal(frec.cargo.get("gasto.suscripciones"), 1);
  assert.equal(frec.cargo.get("gasto.compras"), 1, "el origen `par` no cuenta como uso");
  assert.equal(frec.abono.get("ingreso.nomina"), 1);
  assert.equal(frec.cargo.has(tax.sin_categoria), false);
  assert.equal(frec.cargo.has("gasto.msi-parcialidad"), false, "una categoría sin filas no aparece");
  // Por uso: efectivo (2) primero; el empate suscripciones/compras (1 y 1) se resuelve por la taxonomía.
  const cargo = menuDeCategorias(tax, "cargo", filas);
  assert.deepEqual(cargo.slice(0, 3).map((m) => m.id), ["gasto.efectivo", "gasto.suscripciones", "gasto.compras"]);
  assert.deepEqual(cargo.map((m) => m.n), cargo.map((_, i) => i + 1), "numeradas desde 1 y en orden");
  // Sin filas (o con ninguna etiquetada), el orden es el de la taxonomía — el de siempre.
  assert.deepEqual(menuDeCategorias(tax, "cargo").map((m) => m.id), menuDeCategorias(tax, "cargo", []).map((m) => m.id));
  assert.equal(menuDeCategorias(tax, "cargo")[0].id, "mecanica.msi-diferimiento", "sin uso, manda la taxonomía");
});
