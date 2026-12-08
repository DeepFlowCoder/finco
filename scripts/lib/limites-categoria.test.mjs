// Límites por categoría (SPEC-tablero§4, FIC-27 pieza 1): hogar inventado de oro → libro real →
// juez, plan y tablero. Intención: el capitán pone cada límite; lo que va a deuda cambia en
// exactamente Σ(propuesta − límite) y sin límites todo sale como antes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sembrarHogarDeOro, HOY } from "../../tests/fixtures/hogar-de-oro/sembrar.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { leerEscenario } from "./escenario-disco.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { identidadConElPlan, calcularEscenario, variablesVigentes, leerVariables } from "./escenario.mjs";
import { validarTableroHogar } from "./tablero-hogar-modelo.mjs";
import { seccionPresupuesto, cuentaDeCifra } from "./tablero-hogar-pantalla.mjs";
import { NOMBRES_DE_OPERANDO } from "./nombres-del-hogar.mjs";
import { erroresDeDeclaracion, declaracionesVigentes } from "./declaraciones.mjs";
import { limiteEnMes } from "./presupuesto-modelo.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const tax = JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"));
const LIBRE = "gasto.entretenimiento"; // discrecional; gastado en el mes 20010
const MIXTA = "gasto.compras"; // mixta; gastado en el mes 10000

function hogar(t, limites = null) {
  const dir = mkdtempSync(join(tmpdir(), "limites-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, dbPath: sembrarHogarDeOro({ dbPath: join(dir, "oro.sqlite"), raiz: RAIZ, limites }) };
}
const categorizacion = (dir) => ({ taxonomyPath: join(RAIZ, "taxonomy.json"), localPath: join(dir, "local.json"), storePath: join(dir, "store.json") });
const leer = ({ dir, dbPath }, nivel = "moderado", hoy = HOY) => {
  const r = leerTableroHogar({ dbPath, raiz: dir, hoy, nivel, asesor: false, bitacora: join(dir, "asesor"), categorizacion: categorizacion(dir) });
  assert.equal(r.ok, true, r.motivo);
  assert.ok(r.tablero, r.tablero_motivo);
  return r;
};
const presupuestoCLI = ({ dbPath }, ...extra) => {
  const hoy = extra.includes("--hoy") ? [] : ["--hoy", HOY];
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts/presupuesto.mjs"), "--db", dbPath, ...hoy, "--por-categoria", "--json", ...extra], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const filaModerada = (cli, categoria) => {
  const n = cli.por_categoria.find((x) => x.nombre === "moderado");
  return [...n.libres, ...n.no_recorta, n.sin_categoria].find((f) => f.categoria === categoria);
};

test("límite · un límite sólo se admite en una categoría de gasto, con motivo nombrado", () => {
  const motivo = (sujeto) => erroresDeDeclaracion({ clase: "limite-categoria", sujeto, mes: "2026-10", centavos: 1000, declarado_en: HOY }, { hoy: HOY, tax });
  assert.deepEqual(motivo(LIBRE), []);
  assert.deepEqual(motivo(MIXTA), []);
  assert.deepEqual(motivo("sin-categoria"), ["limite-en-sin-categoria"]);
  assert.deepEqual(motivo("no.existe"), ["categoria-desconocida"]);
  const id = (f) => tax.categorias.find(f).id;
  assert.deepEqual(motivo(id((c) => c.necesidad === "deuda")), ["limite-en-deuda"]);
  assert.deepEqual(motivo(id((c) => c.tipo === "mecanica")), ["limite-en-mecanica"]);
  assert.deepEqual(motivo(id((c) => c.tipo === "ingreso")), ["limite-en-ingreso"]);
  assert.deepEqual(motivo(id((c) => c.tipo === "gasto" && c.recurrente === false)), ["limite-en-unico"]);
});

test("límite · rige desde su mes y gana el de mayor mes; un cero declarado es un hecho; un retiro conserva la historia", () => {
  const fila = (mes, centavos, sujeto = LIBRE) => ({ clase: "limite-categoria", sujeto, mes, centavos, pct: null, declarado_en: HOY });
  const v = declaracionesVigentes([fila("2026-10", 0), fila("2026-09", 5000), fila("2026-11", 9000)], { hoy: HOY });
  assert.deepEqual(v.limite_por_categoria[LIBRE], { centavos: 0, desde: "2026-10", declarado_en: HOY, anteriores: [{ centavos: 5000, desde: "2026-09" }] });
  assert.equal(limiteEnMes(v.limite_por_categoria[LIBRE], "2026-09"), 5000, "septiembre se juzga con el de septiembre");
  assert.equal(limiteEnMes(v.limite_por_categoria[LIBRE], "2026-08"), null, "antes de su mes no regía");
  // FC-Entry 057: retirar desde octubre deja el de septiembre para juzgar septiembre.
  const r = declaracionesVigentes([fila("2026-09", 5000), fila("2026-10", null), fila("2026-10", null, MIXTA)], { hoy: HOY });
  assert.deepEqual(r.limite_por_categoria[LIBRE], { centavos: null, desde: "2026-10", declarado_en: HOY, anteriores: [{ centavos: 5000, desde: "2026-09" }] });
  assert.equal(limiteEnMes(r.limite_por_categoria[LIBRE], "2026-10"), null);
  assert.equal(limiteEnMes(r.limite_por_categoria[LIBRE], "2026-09"), 5000);
  assert.ok(!(MIXTA in r.limite_por_categoria), "un retiro sin límite anterior no es un límite");
  assert.deepEqual(declaracionesVigentes([], { hoy: HOY }).limite_por_categoria, {});
});

test("límite · lo que va a deuda cambia en exactamente Σ(propuesta − límite)", (t) => {
  const sin = hogar(t);
  const base = presupuestoCLI(sin, "--montos");
  const propuestas = { [LIBRE]: filaModerada(base, LIBRE).referencia, [MIXTA]: filaModerada(base, MIXTA).referencia };
  const limites = [[LIBRE, propuestas[LIBRE] - 30001], [MIXTA, propuestas[MIXTA] + 12345]];
  const con = hogar(t, limites);
  const antes = leer(sin).tablero.hoy_;
  const despues = leer(con).tablero.hoy_;
  const sigma = (propuestas[LIBRE] - limites[0][1]) + (propuestas[MIXTA] - limites[1][1]);
  assert.equal(despues.a_deuda.calculado.centavos - antes.a_deuda.calculado.centavos, sigma);
  // FC-Entry 057: al tope (y a su quincena) sólo va la parte LIBRE de cada diferencia, en la
  // proporción libre de su propuesta: entretenimiento es toda libre; compras, referencia_libre/referencia.
  const libreDe = (c, L) => Math.round((L * filaModerada(base, c).referencia_libre) / filaModerada(base, c).referencia) - filaModerada(base, c).referencia_libre;
  const libre = libreDe(LIBRE, limites[0][1]) + libreDe(MIXTA, limites[1][1]);
  assert.equal(libreDe(LIBRE, limites[0][1]), -30001);
  assert.equal(despues.quincena.tope.centavos - antes.quincena.tope.centavos, libre / 2, "el tope de quincena usa el tope ajustado");
});

test("límite · «De dónde sale cada cifra» no dice que las referencias suman un tope que ya lleva los límites", (t) => {
  // Intención: FC-Entry 057. Con límites el tope del panel ya lleva su parte libre; las partes libres
  // de las referencias siguen siendo las de la propuesta, así que suman el tope de ANTES.
  const sumaLibre = (b) => [...b.categorias.libres, b.categorias.sin_categoria, ...b.categorias.no_recorta].reduce((a, f) => a + f.referencia_libre.centavos, 0);
  const plegable = (b) => /<details class="de-donde">.*<\/details>/s.exec(seccionPresupuesto(b))[0];
  const { tablero: sin } = leer(hogar(t));
  assert.equal(sumaLibre(sin), sin.mes.tope.centavos);
  assert.match(plegable(sin), /suman el tope del gasto libre del mes al centavo/);
  const { tablero: con } = leer(hogar(t, [[LIBRE, 50000]]));
  assert.equal(sumaLibre(con), sin.mes.tope.centavos, "las partes libres son las de antes de los límites");
  assert.notEqual(sumaLibre(con), con.mes.tope.centavos);
  assert.doesNotMatch(plegable(con), /suman el tope del gasto libre del mes/);
  assert.match(plegable(con), /antes de tus límites/);
});

test("límite · uno en una categoría NECESARIA mueve lo necesario y no el tope: nunca lo deja negativo", (t) => {
  // Intención: FC-Entry 057 (el reparto por cubeta). Vivienda es toda necesaria: su límite en 0 no toca lo libre.
  const sin = hogar(t);
  const propuesta = filaModerada(presupuestoCLI(sin, "--montos"), "gasto.vivienda").referencia;
  const con = hogar(t, [["gasto.vivienda", 0]]);
  const [a, d] = [leer(sin).tablero.hoy_, leer(con).tablero.hoy_];
  assert.equal(d.a_deuda.calculado.centavos - a.a_deuda.calculado.centavos, propuesta);
  assert.equal(d.quincena.tope.centavos, a.quincena.tope.centavos, "lo libre conserva su presupuesto");
  const cli = presupuestoCLI(con, "--montos").por_categoria.find((x) => x.nombre === "moderado");
  assert.deepEqual([cli.ajuste_libre, cli.ajuste_necesario, cli.tope_ajustado], [0, -propuesta, cli.tope]);
});

test("límite · la cuenta de «A deudas al mes en el plan» dice qué parte de lo necesario viene de tus límites", (t) => {
  // Intención: FC-Entry 057 y la lectura de la prueba en vivo (FIC-28): con límites, lo necesario de esa
  // cuenta ya no es lo medido; lo medido lleva a sus movimientos y la parte de los límites a «Tu presupuesto».
  const vinculos = { gasto: "/gasto", registro: "/registro", presupuesto: "/presupuesto" };
  const sin = hogar(t);
  const base = presupuestoCLI(sin, "--montos");
  const medido = leer(sin).tablero.hoy_.a_deuda.calculado.traza.pasos.find((p) => p.clave === "necesario").celda.centavos;
  const { referencia: P, referencia_libre: R } = filaModerada(base, MIXTA);
  for (const L of [P - 68000, P + 70000]) {
    const parte = (L - P) - (Math.round((L * R) / P) - R);
    const c = leer(hogar(t, [[MIXTA, L]])).tablero.hoy_.a_deuda.calculado;
    const pasos = c.traza.pasos;
    assert.deepEqual(pasos.map((p) => [p.op, p.clave]), [
      ["base", "ingreso"], ["menos", "necesario-medido"], [parte < 0 ? "mas" : "menos", "limites-en-lo-necesario"], ["menos", "libre-conservado"], ["menos", "apartados"],
    ]);
    assert.equal(pasos[1].celda.centavos, medido, "lo medido es el de sin límites");
    assert.equal(pasos[2].celda.centavos, Math.abs(parte));
    const cuenta = cuentaDeCifra("a-deudas-plan", c, vinculos);
    const renglon = (clave) => cuenta.split("<li ").find((li) => li.includes(NOMBRES_DE_OPERANDO[clave]));
    assert.match(renglon("necesario-medido"), /href="\/gasto\?/);
    assert.match(renglon("limites-en-lo-necesario"), /href="\/presupuesto"/);
  }
});

test("límite · un mes pasado se juzga con el límite que regía en él; un retiro vuelve a la propuesta desde su mes", (t) => {
  // Intención: «el límite es mensual y rige desde su mes» (plan del presupuesto) y FC-Entry 057 (retiro fechado).
  // Con hoy en noviembre sin movimientos, el mes comparado es octubre (cerrado): entretenimiento gastó 20010.
  const NOV = "2026-11-03";
  const sin = leer(hogar(t), "moderado", NOV).tablero;
  // Límites desde noviembre: no juzgan octubre (ni su palabra, ni el tope del mes, ni el último mes del plan).
  const h = hogar(t, [[LIBRE, 0, "2026-11"], [MIXTA, 0, "2026-11"]]);
  const con = leer(h, "moderado", NOV).tablero;
  assert.equal(con.categorias.comparado.mes, "2026-10");
  const fila = con.categorias.libres.find((f) => f.categoria === LIBRE);
  assert.deepEqual([fila.limite.centavos, fila.limite.periodo, fila.limite_del_mes, fila.estado], [0, "2026-11", undefined, null]);
  assert.equal(con.categorias.juez.tope.centavos, sin.categorias.juez.tope.centavos, "octubre se juzga con el tope de octubre");
  const ultimoMes = (h2) => leerModeloPagos({ dbPath: h2.dbPath, raiz: h2.dir, hoy: NOV, categorizacion: categorizacion(h2.dir) }).modelo.plan.presupuesto.ultimo_mes;
  const um = ultimoMes(h);
  // Con el tope de hoy (ambas categorías en 0) los 29010 de octubre quedarían fuera; con el de octubre, dentro.
  assert.deepEqual([um.mes, um.libre.centavos, um.dentro_del_tope], ["2026-10", 29010, true]);
  // Un límite de octubre retirado en noviembre: octubre lo conserva (y su palabra); hoy rige la propuesta.
  const ret = hogar(t, [[LIBRE, 15000, "2026-10"], [LIBRE, null, "2026-11"]]);
  const r = leer(ret, "moderado", NOV).tablero;
  const fr = r.categorias.libres.find((f) => f.categoria === LIBRE);
  assert.deepEqual([fr.limite, fr.limite_del_mes.centavos, fr.estado], [undefined, 15000, "pasado"], "20010 sobre 15000");
  assert.equal(r.hoy_.a_deuda.calculado.centavos, sin.hoy_.a_deuda.calculado.centavos, "retirado, lo que va a deuda es el de la propuesta");
  const propuestaNov = filaModerada(presupuestoCLI(ret, "--montos", "--hoy", NOV), LIBRE).referencia_libre;
  assert.equal(r.categorias.juez.tope.centavos, sin.categorias.juez.tope.centavos - propuestaNov + 15000, "el juez de octubre lleva el límite de octubre");
});

test("límite · la palabra: dentro, cerca desde 80 %, pasado; sin límite propio no hay palabra", (t) => {
  // Gastado del mes en curso: entretenimiento 20010, compras 10000.
  const h = hogar(t, [[LIBRE, 20010 * 2], [MIXTA, 12500], ["gasto.vivienda", 300000]]);
  const n = presupuestoCLI(h, "--montos").por_categoria.find((x) => x.nombre === "moderado");
  const fila = (c) => [...n.libres, ...n.no_recorta].find((f) => f.categoria === c);
  assert.equal(fila(LIBRE).estado, "dentro", "20010 de 40020 = 50 %");
  assert.equal(fila(MIXTA).estado, "cerca", "10000 de 12500 = 80 % justo");
  assert.equal(fila("gasto.vivienda").estado, "dentro", "0 de 300000");
  const pasado = presupuestoCLI(hogar(t, [[LIBRE, 20009]]), "--montos").por_categoria.find((x) => x.nombre === "moderado");
  assert.equal(pasado.libres.find((f) => f.categoria === LIBRE).estado, "pasado", "20010 sobre 20009");
  const sinLimite = [...n.libres, ...n.no_recorta].find((f) => f.limite == null);
  assert.equal(sinLimite.estado ?? null, null);
  // Sin --montos la palabra sale y el monto no (AGENTS.md: leak-safe por default); el texto no lleva ni un `$`.
  const m = presupuestoCLI(h).por_categoria.find((x) => x.nombre === "moderado");
  const sinMontos = m.libres.find((f) => f.categoria === LIBRE);
  assert.deepEqual([sinMontos.estado, sinMontos.limite, sinMontos.propuesta, m.ajuste_limites], ["dentro", null, null, null]);
  const texto = spawnSync(process.execPath, [join(RAIZ, "scripts/presupuesto.mjs"), "--db", h.dbPath, "--hoy", HOY, "--por-categoria"], { encoding: "utf8" });
  assert.equal(texto.status, 0, texto.stderr);
  assert.match(texto.stdout, /límite ····· → dentro/);
  assert.ok(!texto.stdout.includes("$"), "el texto sin --montos imprimió un monto");
});

test("límite · el escenario no recorta aparte una categoría con límite: lo niega con su motivo", (t) => {
  // Intención: con un límite propio lo que rige es el límite (SPEC-tablero§4); un recorte que no cuenta no se acepta.
  const h = hogar(t, [[LIBRE, 50000]]);
  const r = leerEscenario({ dbPath: h.dbPath, raiz: h.dir, hoy: HOY, categorizacion: categorizacion(h.dir) });
  assert.ok(r.ok, JSON.stringify(r));
  const { variables, errores } = leerVariables(r.base, { [`r.${LIBRE}`]: "30", [`r.${MIXTA}`]: "30" });
  assert.deepEqual(errores, [{ campo: `r.${LIBRE}`, motivo: "recorte-con-limite" }]);
  assert.deepEqual(variables.recortes, { [MIXTA]: 30 }, "la categoría sin límite sí se recorta");
});

test("límite · el validador del tablero devuelve errores, no lanza, ante un desglose malformado", () => {
  // Intención: el contrato de `validarTableroHogar` es devolver la lista de errores (el validador nombra, no truena).
  const tablero = (categorias) => ({ version: 0, hoy: HOY, categorias });
  const juez = { tope: { estado: "derivado", centavos: 1, fuente: "modelo", motivo: null, supuesto: "x" }, estado: "dentro" };
  for (const c of [
    { motivo: null, libres: 5, no_recorta: [], sin_categoria: {}, juez },
    { motivo: null, libres: [7, null, "x"], no_recorta: [], sin_categoria: {}, juez },
  ]) assert.ok(validarTableroHogar(tablero(c)).length > 0);
  const malo = validarTableroHogar(tablero({ motivo: null, libres: [7, { categoria: "c", estado: "rojo" }], no_recorta: [], sin_categoria: {}, juez }));
  assert.ok(malo.includes("categorias.c.estado:fuera-de-vocabulario"), malo.join(" · "));
});

test("límite · con límites el desglose del tablero cuadra y el escenario vigente reproduce el plan", (t) => {
  const h = hogar(t, [[LIBRE, 50000], [MIXTA, 150000]]);
  const { tablero: b } = leer(h);
  assert.equal(b.categorias.motivo, null, `el desglose cayó: ${b.categorias.glosa}`);
  const r = leerEscenario({
    dbPath: h.dbPath, raiz: h.dir, hoy: HOY,
    categorizacion: { taxonomyPath: join(RAIZ, "taxonomy.json"), localPath: join(h.dir, "local.json"), storePath: join(h.dir, "store.json") },
  });
  assert.ok(r.ok, JSON.stringify(r));
  const identidad = identidadConElPlan(r.base, calcularEscenario(r.base, variablesVigentes(r.base)));
  assert.ok(identidad.ok, JSON.stringify(identidad));
});
