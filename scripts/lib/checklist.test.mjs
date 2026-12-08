// Tests de checklist — node:test, sin deps, fixtures SINTÉTICAS.
//
// El guard bajo prueba (el único que justifica que exista esta lib): un insumo
// AUSENTE jamás produce ✓. La trampa real: el checklist corre en una máquina donde
// una fuente no está (db vacía, perfiles.json ausente) y reporta "todo verde" —
// verde sobre cero evidencia, el error de siempre con otra cara.

import { test } from "node:test";
import assert from "node:assert/strict";
import { armarChecklist, SIMBOLO_NIVEL, item, lineasDeArreglo } from "./checklist.mjs";

const HOY = "2026-08-10";
const COBERTURA_OK = { total: { cargados: 10, enDisco: 0, faltan: 0, ilegibles: 0, exigibles: 10 } };
const VERIF_OK = { total: 8, verificados: 8, vencidos: 0, declarados: 0, faltantes: [], pct: 100 };
const LECTORES_OK = { relevantes: 6, calibradas: 6, sin_validar: 0, sin_regla: 0 };
const BODA_OK = { pendientes: 3, vencidos: 0, sinParsear: 0 };

function todo(check) { return check.secciones.flatMap((s) => s.items); }

test("GUARD CENTRAL: cada insumo ausente sale 'sin-datos', JAMÁS ✓", () => {
  const r = armarChecklist({ hoy: HOY }); // cero insumos
  assert.equal(r.ok, true);
  assert.equal(r.conteos.ok, 0, "sin evidencia no puede haber NI UN verde");
  assert.equal(r.conteos["sin-datos"], 5, "las cinco secciones tienen que declararse ciegas");
  assert.equal(r.todoVerde, false);
  for (const i of todo(r)) assert.ok(/sin datos|sin registro/.test(i.linea) || i.nivel === "sin-datos");
});

test("todo en orden → todo verde (y sólo entonces)", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK,
    noCubiertos: [], lectores: LECTORES_OK, pendientes: [], boda: BODA_OK,
  });
  assert.equal(r.conteos.falta, 0);
  assert.equal(r.conteos["sin-datos"], 0);
  assert.equal(r.todoVerde, true);
});

test("§C4 — el runbook del estado nuevo está PINNEADO con sus 5 pasos (cero decisiones el 19-ago)", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, lectores: LECTORES_OK, pendientes: [], boda: BODA_OK,
  });
  const docs = r.secciones.find((s) => s.nombre === "documentos").items;
  const rb = docs.find((i) => i.id === "docs.runbook");
  assert.ok(rb, "el item docs.runbook tiene que existir siempre (pinneado)");
  assert.equal(rb.nivel, "ok", "es referencia, no alarma: no rompe todoVerde");
  assert.equal(rb.arreglo.tipo, "manual");
  assert.equal(rb.arreglo.pasos.length, 5, "los 5 pasos del runbook");
  // los pasos citan el riel completo: ordenar → dry-run/ingesta → regresión bendecir → saldos
  const texto = rb.arreglo.pasos.join(" | ");
  assert.ok(texto.includes("ordenar-estados"));
  assert.ok(texto.includes("ingesta-pdf.mjs --dry-run"));
  assert.ok(texto.includes("regresion-estados.mjs --bendecir"));
  assert.ok(texto.includes("verificar.mjs saldos"));
  // pinneado no rompe el verde total
  assert.equal(r.todoVerde, true);
});

test("documentos: faltan meses = ✗; en disco sin cargar y bandeja = ⚠; imagen = ⚠", () => {
  const r = armarChecklist({
    hoy: HOY, enBandeja: 2, boda: BODA_OK, verificacion: VERIF_OK, lectores: LECTORES_OK, pendientes: [],
    cobertura: { total: { cargados: 1, enDisco: 5, faltan: 3, ilegibles: 4, exigibles: 9 } },
  });
  const docs = r.secciones.find((s) => s.nombre === "documentos").items;
  assert.equal(docs.filter((i) => i.nivel === "falta").length, 1);
  assert.ok(docs.some((i) => i.linea.includes("3 mes(es)")));
  assert.ok(docs.some((i) => i.linea.includes("5 estado(s) en disco")));
  assert.ok(docs.some((i) => i.linea.includes("bandeja")));
  assert.ok(docs.some((i) => i.linea.includes("imagen")));
});

test("documentos: un estado cargado cuyo archivo desapareció es procedencia rota (⚠), no silencio", () => {
  const r = armarChecklist({
    hoy: HOY, enBandeja: 0, boda: BODA_OK, verificacion: VERIF_OK, lectores: LECTORES_OK, pendientes: [],
    cobertura: { ...COBERTURA_OK, ingeridosSinArchivo: [{ institucion: "x", periodo: "2026-01" }] },
  });
  const docs = r.secciones.find((s) => s.nombre === "documentos").items;
  assert.ok(docs.some((i) => i.nivel === "atencion" && i.linea.includes("procedencia rota")));
});

test("verificación: nunca-verificado = ✗, solo-declarado y caduco = ⚠ (§B3: ya no hay no-cubrible)", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, lectores: LECTORES_OK, pendientes: [], boda: BODA_OK,
    verificacion: {
      total: 8, verificados: 4, vencidos: 1, declarados: 2, pct: 50,
      faltantes: [
        { motivo: "nunca-verificado" }, { motivo: "nunca-verificado" },
        { motivo: "solo-declarado" }, { motivo: "vencido" },
      ],
    },
  });
  const v = r.secciones.find((s) => s.nombre === "datos verificados").items;
  assert.ok(v.some((i) => i.nivel === "falta" && i.linea.includes("2 campo(s) NUNCA")));
  assert.ok(v.some((i) => i.nivel === "atencion" && i.linea.includes("solo-declarados")));
  assert.ok(v.some((i) => i.nivel === "atencion" && i.linea.includes("caducas")));
  // §B3: el aviso no-cubrible ya no existe — cuenta/gasto_fijo/evento entran al registro.
  assert.ok(!v.some((i) => i.id.startsWith("verif.no-cubrible")), "el item no-cubrible es ruido fósil: se fue");
});

test("lectores: sin-validar pesa (⚠) aunque haya calibradas; sin-regla = ✗", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, pendientes: [], boda: BODA_OK,
    lectores: { relevantes: 6, calibradas: 3, sin_validar: 2, sin_regla: 1 },
  });
  const l = r.secciones.find((s) => s.nombre === "lectores").items;
  assert.ok(l.some((i) => i.nivel === "atencion" && i.linea.includes("SIN validar")));
  assert.ok(l.some((i) => i.nivel === "falta" && i.linea.includes("sin regla")));
});

test("pendientes: vencido = ✗, esta semana y sin-fecha = ⚠; lista vacía = ✓", () => {
  const conCasos = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, lectores: LECTORES_OK, boda: BODA_OK,
    pendientes: [{ dias: -3 }, { dias: 2 }, { dias: null }, { dias: 40 }],
  });
  const p = conCasos.secciones.find((s) => s.nombre === "pendientes").items;
  assert.ok(p.some((i) => i.nivel === "falta" && i.linea.includes("VENCIDOS")));
  assert.ok(p.some((i) => i.linea.includes("esta semana")));
  assert.ok(p.some((i) => i.linea.includes("sin fecha")));
});

test("boda: vencidos y sin-parsear son ⚠ con su arreglo; cero pendientes = ✓", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, lectores: LECTORES_OK, pendientes: [],
    boda: { pendientes: 15, vencidos: 9, sinParsear: 5 },
  });
  const b = r.secciones.find((s) => s.nombre === "boda").items;
  assert.ok(b.some((i) => i.nivel === "atencion" && i.linea.includes("9 pago(s)")));
  assert.ok(b.some((i) => i.nivel === "atencion" && i.linea.includes("5 pago(s)")));
  assert.ok(b.every((i) => i.nivel !== "ok"));
});

test("guards de forma: hoy inválido rechaza; forma inesperada de un insumo NO es verde", () => {
  assert.equal(armarChecklist({ hoy: "agosto" }).ok, false);
  const rota = armarChecklist({ hoy: HOY, cobertura: { total: { cargados: "diez" } } });
  const docs = rota.secciones.find((s) => s.nombre === "documentos").items;
  assert.equal(docs[0].nivel, "sin-datos", "un insumo malformado se declara ciego, no verde");
});

test("los símbolos cubren exactamente los niveles", () => {
  assert.deepEqual(Object.keys(SIMBOLO_NIVEL).sort(), ["atencion", "falta", "ok", "sin-datos"]);
});

// ─── SPEC-ux-arreglos§A1 — el arreglo tipado y sus guards fail-closed ───
// El bug de UX que motiva la spec: un `arreglo` string no distingue LA CURA de un
// mero DIAGNÓSTICO. El objeto { tipo, comando?, pasos? } lo hace explícito, y el
// guard en item() se niega a construir formas ambiguas.

test("§A1-1: un item cura porta arreglo.tipo === 'cura' y comando", () => {
  const i = item("docs.bandeja", "atencion", "x", { tipo: "cura", comando: "node scripts/ordenar-estados.mjs" });
  assert.equal(i.arreglo.tipo, "cura");
  assert.equal(i.arreglo.comando, "node scripts/ordenar-estados.mjs");
});

test("§A1-2: tipo fuera del vocabulario ⇒ throw", () => {
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "sanar", comando: "x" }), /tipo de arreglo desconocido/);
});

test("§A1-3: cura sin comando ⇒ throw; cura con pasos ⇒ throw", () => {
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "cura" }), /exige comando/);
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "cura", comando: "x", pasos: ["y"] }), /no lleva pasos/);
});

test("§A1-4: manual sin pasos, con pasos [], o con pasos [''] ⇒ throw", () => {
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "manual" }), /pasos array no-vacío/);
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "manual", pasos: [] }), /pasos array no-vacío/);
  assert.throws(() => item("docs.x", "atencion", "x", { tipo: "manual", pasos: [""] }), /pasos array no-vacío/);
});

test("§A1-5: un arreglo string plano ⇒ throw (sin back-compat silenciosa)", () => {
  assert.throws(() => item("docs.x", "atencion", "x", "node scripts/x.mjs"), /string plano ya no se acepta/);
});

test("§A1: arreglo ausente (null) sigue siendo válido — hay items sin arreglo", () => {
  const i = item("docs.imagen", "atencion", "x");
  assert.equal(i.arreglo, undefined);
});

// ─── SPEC-ux-arreglos§A2 — los 17 arreglos existentes, clasificados canónicamente ───

const TIPOS = ["cura", "diagnostico", "manual"];
function arregloValido(a) {
  if (typeof a !== "object" || a === null || Array.isArray(a)) return false;
  if (!TIPOS.includes(a.tipo)) return false;
  if (a.tipo === "manual") return Array.isArray(a.pasos) && a.pasos.length > 0 && a.pasos.every((p) => typeof p === "string" && p.trim() !== "");
  return typeof a.comando === "string" && a.comando.trim() !== "" && a.pasos == null;
}

test("§A2: ningún string sobreviviente — todo arreglo presente valida contra §A1", () => {
  // Dos checklists que entre los dos surfacan cada item con arreglo:
  //   ciego → los diagnostico de sin-datos de cada sección
  //   pendiente → docs.faltan/en-disco/bandeja, verif.nunca, lectores.sin-validar/sin-regla,
  //               pend.vencidos, boda.vencidos/sin-parsear, docs.vacio no (exige exigibles 0)
  const ciego = armarChecklist({ hoy: HOY });
  const pendiente = armarChecklist({
    hoy: HOY, enBandeja: 2,
    cobertura: { total: { cargados: 1, enDisco: 5, faltan: 3, ilegibles: 4, exigibles: 9 }, ingeridosSinArchivo: [{}] },
    verificacion: { total: 8, verificados: 4, vencidos: 1, declarados: 2, pct: 50, faltantes: [{ motivo: "nunca-verificado" }] },
    noCubiertos: [], lectores: { relevantes: 6, calibradas: 3, sin_validar: 2, sin_regla: 1 },
    pendientes: [{ dias: -3 }], boda: { pendientes: 15, vencidos: 9, sinParsear: 5 },
  });
  const vacio = armarChecklist({ hoy: HOY, cobertura: { total: { cargados: 0, enDisco: 0, faltan: 0, ilegibles: 0, exigibles: 0 } } });
  const conArreglo = [ciego, pendiente, vacio].flatMap(todo).filter((i) => "arreglo" in i);
  assert.ok(conArreglo.length >= 12, `esperaba surfacar los arreglos existentes, hubo ${conArreglo.length}`);
  for (const i of conArreglo) {
    assert.equal(typeof i.arreglo, "object", `${i.id}: el arreglo sigue siendo string`);
    assert.ok(arregloValido(i.arreglo), `${i.id}: arreglo no valida contra §A1`);
  }
});

test("§A2: boda.vencidos es manual con ops/actualizar-boda.sh de comando (ancla del test HTML)", () => {
  const r = armarChecklist({
    hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, lectores: LECTORES_OK, pendientes: [],
    boda: { pendientes: 15, vencidos: 9, sinParsear: 5 },
  });
  const bv = todo(r).find((i) => i.id === "boda.vencidos");
  assert.equal(bv.arreglo.tipo, "manual");
  assert.equal(bv.arreglo.comando, "ops/actualizar-boda.sh");
  assert.ok(bv.arreglo.pasos.some((p) => p.includes("ops/actualizar-boda.sh")));
});

// ─── SPEC-ux-arreglos§A3 — la terminal marca la diferencia cura/diagnostico/manual ───

test("§A3: cura rinde 'corre:' exacto", () => {
  assert.deepEqual(
    lineasDeArreglo({ tipo: "cura", comando: "node scripts/ordenar-estados.mjs" }),
    ["      → corre: node scripts/ordenar-estados.mjs"],
  );
});

test("§A3: diagnostico rinde 'para ver el detalle:' + '(correrlo no arregla nada)'", () => {
  assert.deepEqual(
    lineasDeArreglo({ tipo: "diagnostico", comando: "node scripts/cargar.mjs --estado" }),
    ["      → para ver el detalle: node scripts/cargar.mjs --estado  (correrlo no arregla nada)"],
  );
});

test("§A3: manual rinde 'a mano:' + pasos numerados en orden + detalle si trae comando", () => {
  const out = lineasDeArreglo({ tipo: "manual", comando: "ops/actualizar-boda.sh", pasos: ["pagar", "marcar en el Sheet", "descargar CSV"] });
  assert.deepEqual(out, [
    "      → a mano:",
    "        1. pagar",
    "        2. marcar en el Sheet",
    "        3. descargar CSV",
    "        detalle: ops/actualizar-boda.sh",
  ]);
});

test("§A3: manual numera TODOS los pasos en orden; sin comando no hay línea detalle", () => {
  const out = lineasDeArreglo({ tipo: "manual", pasos: ["uno", "dos", "tres", "cuatro"] });
  assert.deepEqual(out.filter((l) => /^\s+\d+\./.test(l)), [
    "        1. uno", "        2. dos", "        3. tres", "        4. cuatro",
  ]);
  assert.ok(!out.some((l) => l.includes("detalle:")), "sin comando no hay línea detalle");
});

// ─── SPEC-F1§A5 — sección aserciones del checklist (arreglos tipados) ───

const baseVerde = { hoy: HOY, cobertura: COBERTURA_OK, enBandeja: 0, verificacion: VERIF_OK, noCubiertos: [], lectores: LECTORES_OK, pendientes: [], boda: BODA_OK };
const secAserc = (r) => r.secciones.find((s) => s.nombre === "aserciones");

test("§A5: el test del GUARD CENTRAL sigue en 5 sin-datos — la sección aserciones no se cuela sin su clave", () => {
  const r = armarChecklist({ hoy: HOY }); // sin la clave 'aserciones'
  assert.equal(r.conteos["sin-datos"], 5, "sin pasar aserciones, siguen siendo 5 secciones ciegas");
  assert.equal(secAserc(r), undefined, "la sección no aparece si no se pasa la clave");
});

test("§A5-1: 1 aserción rota ⇒ item aserciones.rotas nivel falta tipo diagnostico; exit 4 (conteos.falta)", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: { aserciones: 3, rotas: 1, derivables: 0, noDerivables: 0 } });
  const it = secAserc(r).items.find((i) => i.id === "aserciones.rotas");
  assert.equal(it.nivel, "falta");
  assert.equal(it.arreglo.tipo, "diagnostico");
  assert.ok(r.conteos.falta >= 1, "una aserción rota mete al checklist en exit 4");
});

test("§A5-2: estados sin aserción todos derivables ⇒ aserciones.derivables es MANUAL (la convención la elige un humano); cero no-derivables", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: { aserciones: 0, rotas: 0, derivables: 3, noDerivables: 0 } });
  const its = secAserc(r).items;
  const der = its.find((i) => i.id === "aserciones.derivables");
  // `cura` renderiza "corre y queda:" — una invitación a ejecutar. Este arreglo NO se
  // puede ejecutar a ciegas: pide una decisión previa.
  assert.equal(der.arreglo.tipo, "manual");
  assert.ok(der.arreglo.pasos.some((p) => p.includes("--backfill")), "los pasos deben nombrar el backfill");
  assert.ok(!its.some((i) => i.id === "aserciones.no-derivables"));
});

test("§A5-2b: el checklist NUNCA pre-elige la convención del backfill", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: { aserciones: 0, rotas: 0, derivables: 3, noDerivables: 0 } });
  const der = secAserc(r).items.find((i) => i.id === "aserciones.derivables");
  const texto = JSON.stringify(der);
  // `derivables` sólo se dispara sobre estados con saldo por movimiento, y hoy ese riel
  // es el de CSV/XLSX: cuentas de débito, convención `activo`. Un `--convencion deuda`
  // cableado escribiría el signo invertido sobre la caja, y NO hay comando de deshacer.
  assert.ok(!/--convencion\s+(deuda|activo)\b/.test(texto),
    "el arreglo no puede traer una convención concreta cableada; sólo el placeholder <deuda|activo>");
  assert.ok(texto.includes("<deuda|activo>"), "debe ofrecer el placeholder, para que el humano elija");
});

test("§A5-3: mixto ⇒ ambos items con sus conteos", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: { aserciones: 2, rotas: 0, derivables: 2, noDerivables: 1 } });
  const its = secAserc(r).items;
  assert.ok(its.find((i) => i.id === "aserciones.derivables").linea.includes("2 estado(s)"));
  const nd = its.find((i) => i.id === "aserciones.no-derivables");
  assert.equal(nd.arreglo.tipo, "manual");
  assert.ok(nd.linea.includes("1 estado(s)"));
});

test("§A5-4: insumo de aserciones ilegible ⇒ aserciones.sin-datos, JAMÁS aserciones.ok", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: null });
  const its = secAserc(r).items;
  assert.ok(its.some((i) => i.id === "aserciones.sin-datos" && i.nivel === "sin-datos"));
  assert.ok(!its.some((i) => i.id === "aserciones.ok"), "ciego ≠ verde");
});

test("§A5-5: todo verde ⇒ aserciones.ok y la sección no aporta falta/atencion/sin-datos", () => {
  const r = armarChecklist({ ...baseVerde, aserciones: { aserciones: 5, rotas: 0, derivables: 0, noDerivables: 0 } });
  const its = secAserc(r).items;
  assert.equal(its.length, 1);
  assert.equal(its[0].id, "aserciones.ok");
  assert.equal(its[0].nivel, "ok");
});

// ─── SPEC-DP§P5 — sección frescura de la calculadora HTML (mismo patrón de clave) ───
const secFrescura = (r) => r.secciones.find((s) => s.nombre === "frescura calculadora");

test("§P5: la sección frescura NO se cuela sin su clave — el guard central sigue en 5 sin-datos", () => {
  const r = armarChecklist({ hoy: HOY });
  assert.equal(r.conteos["sin-datos"], 5);
  assert.equal(secFrescura(r), undefined);
});

test("§P5: fresco ⇒ ✓; desactualizado ⇒ ⚠ con cura de regeneración", () => {
  const fresco = armarChecklist({ ...baseVerde, frescuraHtml: { estado: "fresco", generadoEn: "2026-08-11" } });
  const itF = secFrescura(fresco).items[0];
  assert.equal(itF.id, "frescura.ok");
  assert.equal(itF.nivel, "ok");
  assert.equal(fresco.todoVerde, true, "fresco no rompe el verde total");
  const viejo = armarChecklist({ ...baseVerde, frescuraHtml: { estado: "desactualizado" } });
  const itV = secFrescura(viejo).items[0];
  assert.equal(itV.nivel, "atencion");
  assert.equal(itV.arreglo.tipo, "cura");
  assert.ok(itV.arreglo.comando.includes("--html"));
});

test("§P5: meta ausente/ilegible ⇒ ? (sin-datos), JAMÁS ✓ (guard central)", () => {
  for (const insumo of [null, { estado: "sin-meta" }, { estado: "meta-malformado" }, { estado: "sin-libs" }]) {
    const r = armarChecklist({ ...baseVerde, frescuraHtml: insumo });
    const its = secFrescura(r).items;
    assert.equal(its[0].nivel, "sin-datos", `estado ${JSON.stringify(insumo)} debe ser ciego`);
    assert.ok(!its.some((i) => i.id === "frescura.ok"), "ciego ≠ verde");
  }
});
