// Tests of the household dashboard, continued from `tablero-hogar.test.mjs`: the budget by category, the goals,
// the whole page and its phone version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { HOY, CENTINELA_DESC, METAS_SINT } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger } from "./ledger.mjs";
import { manejar, hrefNivel } from "./app-local/app.mjs";
import { juzgar } from "./app-local/portero.mjs";
import {
  RUTAS, RUTA_DE_ENTRADA, RUTAS_DE_ENTRADA, PASO_CONFIRMAR_UN_DATO, validarEstado,
} from "./app-local/contrato.mjs";
import { A_LAS_TAREAS } from "./app-local/pantallas/tablero.mjs";
import {
  construirTableroHogar, validarTableroHogar, VERSION_TABLERO, MOTIVOS_DEL_TABLERO, MOTIVOS_DE_CATEGORIAS,
} from "./tablero-hogar-modelo.mjs";
import {
  tableroCompacto, tableroCompleto, seccionPresupuesto, CARAS_DE_META, veredictoDeLoLibre, mesCorto,
} from "./tablero-hogar-pantalla.mjs";
import { renderPagos } from "./pagos-pantalla.mjs";
import { NOMBRES_DE_CIFRA, nombreDeCifra } from "./nombres-del-hogar.mjs";
import { manejarPagos, crearPuerta } from "./pagos-app.mjs";
import { proyectarSinMontos } from "./pagos-contrato.mjs";
import { CSS_TABLERO, CSS_KIT } from "./pagina-local.mjs";
import { progresoDeHorizonte, VEREDICTOS_DE_HORIZONTE } from "./progreso-horizonte.mjs";
import { RAIZ, hogar, seccion, ordenDeSecciones, texto, RE_MONTO, judgementChips } from "../../tests/herramientas/tablero-hogar-ayudas.mjs";

test("6b · PRESUPUESTO POR CATEGORÍA: el renglón juez ES `mes.tope` (el mismo objeto) y las referencias libres lo suman, al nivel que se mira", async () => {
  const h = await hogar("categorias");
  try {
    for (const nivel of ["conservador", "moderado", "agresivo"]) {
      const t = h.leer({ nivel }).tablero;
      const c = t.categorias;
      assert.equal(c.motivo, null);
      assert.equal(c.nivel, nivel);
      assert.equal(c.juez.tope, t.mes.tope, "el juez del desglose no es otro número: es el MISMO objeto");
      const filas = [...c.libres, c.sin_categoria, ...c.no_recorta];
      assert.equal(filas.reduce((a, f) => a + f.referencia_libre.centavos, 0), t.mes.tope.centavos, `${nivel}: Σ referencias libres = tope`);
      for (const f of c.no_recorta) assert.equal(f.referencia_libre.centavos, 0, "lo necesario y la deuda no se recortan");
      for (const f of filas) assert.ok(["encima", "dentro"].includes(f.direccion));
    }
    // La referencia SIGUE al `?nivel=`: al bajar el nivel bajan juntas (y lo necesario no se mueve).
    const ref = (nivel, id) => h.leer({ nivel }).tablero.categorias.libres.find((f) => f.categoria === id).referencia.centavos;
    assert.ok(ref("agresivo", "gasto.restaurantes") < ref("moderado", "gasto.restaurantes"));
    assert.ok(ref("moderado", "gasto.restaurantes") < ref("conservador", "gasto.restaurantes"));
    const fijo = (nivel) => h.leer({ nivel }).tablero.categorias.no_recorta.map((f) => f.referencia.centavos);
    assert.deepEqual(fijo("agresivo"), fijo("conservador"));
    // Y la vista cambia con el enlace: «agresivo» en el subtítulo.
    assert.match(texto(seccion(h.pedir({ nivel: "agresivo" }).cuerpo, "t-presupuesto")), /lo que el nivel agresivo le deja/);
  } finally { h.fin(); }
});

test("6b · la pantalla: juez con SU palabra, 4 categorías + sin categoría a la vista, lo demás plegado, y la proporción sin categoría en los dos lados", async () => {
  const h = await hogar("categorias");
  try {
    const s = seccion(h.pedir().cuerpo, "t-presupuesto");
    const tx = texto(s);
    assert.match(tx, /lo gastado contra lo que el nivel moderado le deja a cada categoría · oct 2026, en curso/);
    assert.match(s, /data-juez="libre-del-mes"/);
    assert.match(tx, /Lo libre del mes/);
    assert.match(tx, /Es el mismo tope del gasto libre del mes: no es otro número/);
    const visibles = s.slice(0, s.indexOf("<details")).match(/data-categoria="([^"]+)"/g).map((x) => x.slice(16, -1));
    assert.deepEqual(visibles, ["gasto.viajes", "gasto.restaurantes", "gasto.compras", "gasto.entretenimiento", "sin-categoria"],
      "4 libres ordenadas por referencia y, al final, sin categoría");
    assert.match(s, /<summary>4 categoría\(s\) libre\(s\) más<\/summary>/);
    assert.match(s, /<summary>Lo que no se recorta: necesario y deuda<\/summary>/);
    assert.match(tx, /Sin categoría\s*cuenta 50 % como libre \(por defecto\) · nunca se reparte/);
    assert.match(tx, /Sin categoría: 3 % del gasto del mes · 3\.5 % en la ventana\. Lo gastado por categoría es un piso/);
    assert.match(tx, /PROVISIONAL · 5 filas provisionales \(export de actividad o gasto anotado\)/);
    assert.match(tx, /Viajes\s*recortable/);
    assert.match(tx, /Suscripciones\s*mixto · 50 % necesario/);
    // LA FORMA DE BARRAS del mockup de Presupuesto (PR 4): «$gastado de $referencia», la raya de la
    // referencia y la dirección en palabras; el comando va plegado (§3.6), la leyenda cierra el panel.
    assert.match(tx, /\$2,600 de \$1,260\s*arriba de su referencia/);
    assert.match(s, /<span class="ref" style="left:/);
    assert.match(tx, /Recortable.*Mixto.*Sin categoría.*su referencia/, "la leyenda de la forma de barras");
    assert.doesNotMatch(s.slice(0, s.indexOf('<details class="de-donde"')), /sh ops\//, "ningún comando a la vista");
    // T2 (recibo 0390): el plegable dice la CUENTA del tope y de dónde sale lo gastado, sin comando.
    assert.match(tx, /La cuenta: Tope del gasto libre del mes/);
    assert.match(tx, /Lo gastado por categoría sale de cómo categorizaste cada movimiento/);
  } finally { h.fin(); }
});

test("6b · SABOTAJE: una pastilla (semáforo) por categoría ⇒ ROJO — la pastilla vive SÓLO en el renglón juez; la palabra, sólo con límite propio", async () => {
  const h = await hogar("categorias", { declaraciones: [{ clase: "limite-categoria", sujeto: "gasto.viajes", mes: "2026-10", centavos: 100000, declarado_en: HOY }] });
  try {
    const s = seccion(h.pedir().cuerpo, "t-presupuesto");
    assert.equal(judgementChips(s).length, 0, "sin pastilla: la única de la pantalla es la de la quincena (A2)");
    for (const li of s.match(/<li data-categoria=[\s\S]*?<\/li>/g)) {
      assert.doesNotMatch(li, /data-categoria="gasto\.viajes"/.test(li) ? /barra (dentro|cerca|pasado)/i : /barra (dentro|cerca|pasado)|te pasaste|cerca del tope|vas dentro/i, "una categoría no lleva pastilla ni barra de color; la palabra sólo con límite propio");
    }
    assert.match(s, /class="juez-palabra" data-estado="pasado">✕ En [a-z]+ te pasaste del tope/, "el juez sí lleva su palabra, con su ventana");
    assert.match(s, /class="barra pista c-discrecional"/, "las barras de categoría son NEUTRAS, del color de su cubeta");
  } finally { h.fin(); }
});

test("6b · SIN montos: los nombres en su orden y la palabra del juez; ni un centavo, ni una barra (centinela)", async () => {
  const h = await hogar("categorias");
  try {
    const t = h.leer().tablero;
    const sin = proyectarSinMontos(t);
    assert.doesNotMatch(JSON.stringify(sin.categorias), /centavos/);
    assert.deepEqual(validarTableroHogar(sin), []);
    const s = seccionPresupuesto(sin, { montos: false });
    assert.doesNotMatch(texto(s), RE_MONTO);
    assert.doesNotMatch(s, /class="barra/);
    assert.doesNotMatch(texto(s), /2,600\.00|2600/, "el centinela (lo gastado en viajes del mes) no sale");
    assert.match(texto(s), /Viajes/);
    assert.match(texto(s), /En [a-z]+ te pasaste del tope/);
    assert.match(texto(seccionPresupuesto(t, { montos: true })), /\$2,600(?![.\d])/, "control: con montos, el centinela sí sale");
  } finally { h.fin(); }
});

test("6b · el mes comparado se rotula: sin actividad del mes es el último cerrado; sin gasto medido, un HUECO nombrado (no el vacío de antes)", async () => {
  const h = await hogar("sin-actividad");
  try {
    const t = h.leer().tablero;
    assert.equal(t.categorias.comparado.tipo, "ultimo-cerrado");
    assert.equal(t.categorias.comparado.mes, "2026-09");
    assert.match(texto(seccion(h.pedir().cuerpo, "t-presupuesto")), /sep 2026, último mes cerrado/);
  } finally { h.fin(); }
  const v = await hogar("vacio");
  try {
    const t = v.leer().tablero;
    assert.ok(MOTIVOS_DE_CATEGORIAS.includes(t.categorias.motivo));
    const s = seccion(tableroCompleto(v.leer().tablero, { hrefNivel }), "t-presupuesto");
    assert.match(s, /class="hueco-g">⊘ /);
    assert.doesNotMatch(s, /vacio-e|Configura límites/, "sin límites propios no hay nada que configurar: la propuesta es de finco");
  } finally { v.fin(); }
});

test("6b · el validador EXIGE filas o un motivo CERRADO (desde la versión 3)", async () => {
  const h = await hogar("categorias");
  try {
    const t = h.leer().tablero;
    assert.ok(t.version >= 3);
    assert.deepEqual(validarTableroHogar(t), []);
    assert.ok(validarTableroHogar({ ...t, categorias: { motivo: null } }).includes("categorias:sin-filas-ni-motivo"));
    assert.ok(validarTableroHogar({ ...t, categorias: { motivo: "sin-limites-por-categoria", glosa: "x" } }).includes("categorias.motivo:fuera-de-vocabulario"));
    assert.ok(validarTableroHogar({ ...t, categorias: { ...t.categorias, juez: { ...t.categorias.juez, estado: "rojo" } } }).includes("categorias.juez.estado:fuera-de-vocabulario"));
  } finally { h.fin(); }
});

test("6b · FC-Entry 058 (retira D2 = a): el teléfono nombra sólo categorías con límite propio cerca o pasadas, con o sin montos; el desglose se queda en la Mac", async () => {
  const h = await hogar("limites");
  try {
    for (const montos of [true, false]) {
      const c = tableroCompacto(h.leer({ asesor: false }).tablero, { montos });
      assert.doesNotMatch(c, /t-presupuesto|data-juez/, "el presupuesto por categoría se queda en la Mac");
      assert.deepEqual([...c.matchAll(/(?:data-limite="(\w+)" )?data-categoria="([^"]+)"/g)].map((x) => `${x[1]} ${x[2]}`), ["pasado gasto.viajes", "pasado gasto.entretenimiento", "cerca gasto.restaurantes"]);
    }
  } finally { h.fin(); }
});

/** Una lista de `progresoDeHorizonte` a mano (PURO): metas sin cuenta, avance 0 por flujos. */
const horizonte = (...metas) => ({
  ok: true,
  lista: progresoDeHorizonte({
    hoy: HOY,
    metas: metas.map((o, i) => ({ etiqueta: `M${i} sint`, target_centavos: 120000, deadline: "2027-09", orden: i + 1, depende_de: null, estado: "activa", cuenta: null, ...o })),
  }),
});

/** El modelo con el mes libre del recomendado movido a `mes` en TODOS los niveles (sólo esa fecha). */
function conLibreEn(modelo, mes) {
  const m = structuredClone(modelo);
  for (const e of m.plan.escenarios) for (const o of e.ordenes) if (o.clave === "recomendado") o.libre_en = mes;
  return m;
}

test("M3 · sin metas: el ESTADO VACÍO del diseño SIN comando (va plegado, PR 5) y sin comando en el teléfono; la referencia del colchón del plan sigue, en el plegable", async () => {
  const h = await hogar();
  try {
    const r0 = h.leer();
    const t = r0.tablero;
    assert.deepEqual([t.metas.leidas, t.metas.lista.length, t.metas.choque], [true, 0, null]);
    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.match(s, /<div class="vacio-e" data-vacio="sin-metas"><b>Define tu primera meta de ahorro<\/b><span>Aquí aparecerá su objetivo, su avance y lo que pide al mes\.<\/span><\/div>/);
    assert.doesNotMatch(s.replace(/<details class="de-donde">[\s\S]*<\/details>/, ""), /sh ops\//, "ningún comando fuera del plegable");
    // T2 (recibo 0390): el plegable dice dónde se define, sin comando (un plegable no muestra ids).
    assert.match(s, /<details class="de-donde"><summary>De dónde sale cada cifra<\/summary>[\s\S]*Tu primera meta se crea en la Mac/, "dónde se define queda a un toque");
    // La referencia del colchón es el MISMO objeto del plan (D6: M4 es quien lo cambia, no esto).
    assert.equal(t.metas.colchon.previo, r0.modelo.plan.presupuesto.colchon.previo);
    assert.equal(t.metas.colchon.objetivo, r0.modelo.plan.presupuesto.colchon.objetivo);
    assert.match(s, /data-colchon="plan"/);
    assert.match(texto(s), /El plan ya aparta un colchón: \$7,075 antes de acelerar \(1 mes\(es\) de abono al nivel moderado\), y hasta \$14,150 en paralelo con el 10 % del abono\. Hoy lo fija la regla del plan, no una meta\./);
    const tel = seccion(tableroCompacto(h.leer({ asesor: false }).tablero, { montos: true }), "t-metas");
    assert.match(texto(tel), /Todavía no hay metas de ahorro ?Se definen en la Mac\./);
    assert.doesNotMatch(tel, /sh ops\/|data-colchon/, "en el teléfono ni el comando ni el colchón");
  } finally { h.fin(); }
});

test("M4 · D6 = a: con una meta `colchon`, la referencia del colchón la FIJA la meta (su objetivo, lo apartado descontado) y la sección lo dice", async () => {
  const h = await hogar();
  try {
    const antes = h.leer().tablero.metas.colchon;
    assert.equal(antes.fuente, "regla");
    const l = openLedger(h.db);
    l.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)").run("Ahorro sint", "banco-sint", 200000, "s1");
    l.prepare("INSERT INTO meta (etiqueta, target_centavos, estado, cuenta, sesion_id) VALUES (?,?,?,?,?)").run("colchon", 2500000, "activa", "Ahorro sint", "s1");
    l.close();
    const r = h.leer();
    const c = r.tablero.metas.colchon;
    assert.deepEqual(validarTableroHogar(r.tablero), []);
    assert.deepEqual([c.fuente, c.meta, c.objetivo.estado, c.objetivo.centavos], ["meta", "colchon", "declarado", 2500000], "la declaración gana a la regla");
    assert.equal(c.previo, r.modelo.plan.presupuesto.colchon.previo, "el MISMO objeto del plan");
    assert.equal(r.modelo.plan.presupuesto.colchon.apartado.centavos, 200000, "lo apartado es el saldo de su cuenta (M2)");
    assert.ok(c.meses_previos <= antes.meses_previos, "lo apartado descuenta, jamás suma meses");
    assert.match(texto(seccion(h.pedir().cuerpo, "t-metas")), /Lo fija tu meta colchon, y lo ya apartado en ella cuenta\./);
  } finally { h.fin(); }
});

test("M3 · las metas del libro: el VEREDICTO de progresoDeHorizonte en su orden, las no activas al final y atenuadas, cada cifra una Celda", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer();
    const t = r.tablero;
    assert.deepEqual(validarTableroHogar(t), []);
    assert.equal(t.version, VERSION_TABLERO);
    assert.deepEqual(t.metas.lista.map((x) => [x.etiqueta, x.veredicto, x.activa]), [
      ["Colchon sint", "pide-aporte", true], ["Viaje sint", "pide-aporte", true], ["Casa sint", "sin-objetivo", true],
      ["Auto sint", "en-espera", true], ["Depto sint", "en-espera", true], ["Pausa sint", "no-activa", false],
    ]);
    assert.deepEqual(METAS_SINT.map((m) => m[0]).sort(), t.metas.lista.map((x) => x.etiqueta).sort());
    const colchon = t.metas.lista[0];
    // La cascada de la cuenta: 3,000 de 6,000 → pide 3,000 ÷ 6 meses (oct 2026 … mar 2027).
    assert.deepEqual([colchon.avance.centavos, colchon.objetivo.centavos, colchon.aportacion.centavos, colchon.meses_restantes, colchon.progreso_pct], [300000, 600000, 50000, 6, 50]);
    assert.equal(t.metas.lista[1].avance.centavos, 0, "la cuenta ya se la llevó la primera de la cascada");
    // Toda cara de la vista corresponde a un veredicto del vocabulario cerrado, y nada más.
    assert.deepEqual(Object.keys(CARAS_DE_META).sort(), [...VEREDICTOS_DE_HORIZONTE].sort());

    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.doesNotMatch(s, /data-vacio=/, "con metas, el vacío no se dibuja");
    const tx = texto(s);
    assert.match(tx, /1 · Colchon sint ◐ pide aporte ?plazo mar 2027 · en la cuenta Ahorro sint ?\$3,000 ?de \$6,000 ?~ declarado ?pide \$500 al mes hasta mar 2027/);
    assert.match(s, /aria-label="50 % del objetivo"><i style="width:50%">/);
    assert.match(tx, /3 · Casa sint \? sin objetivo ?sin plazo declarado · 0 movimiento\(s\) categorizado\(s\) ?la meta no tiene objetivo: sin él nada la acerca/);
    assert.match(tx, /4 · Auto sint ⧗ en espera ?.*empieza cuando se alcance Viaje sint/);
    assert.match(s, /<li data-meta="no-activa" class="no-activa"><span class="que"><b>5 · Pausa sint<\/b> <span class="tipo">‖ pausada<\/span>/);
    assert.ok(s.indexOf("Pausa sint") > s.indexOf("Auto sint"), "la pausada va al final");
  } finally { h.fin(); }
});

test("M3 · D-R3 enmienda D5: los apartados bajan el plan; la línea explica las metas exigibles antes del mes libre", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer();
    const t = r.tablero;
    // En el libro: dos metas piden aporte (500 + 200 al mes) y el plan queda libre en dic 2026.
    assert.equal(t.hoy_.libre.mes, "2026-12");
    assert.deepEqual(t.metas.choque.metas, ["Colchon sint", "Viaje sint"]);
    assert.equal(t.metas.choque.aportacion.centavos, 70000);
    assert.equal(t.metas.choque.a_deuda, t.hoy_.a_deuda.calculado, "lo que va a deuda es el MISMO objeto de «Hoy», no otro número");
    assert.equal(t.metas.choque.libre_en, t.hoy_.libre.mes);
    const s = seccion(h.pedir().cuerpo, "t-metas");
    assert.match(texto(s), /Tus metas con fecha piden \$700 al mes\. Sus apartados ya bajan el margen diario y el abono/);
    assert.doesNotMatch(texto(s), /El plan no cambia/);
    // D-R3 sustituye la identidad de D5: el plan ahora descuenta lo exigible.
    const sin = await hogar();
    try {
      const base = sin.leer().modelo.plan;
      assert.match(seccion(h.pedir().cuerpo, "hoy"), /class="s">ingreso − necesario − libre conservado − apartados<\/div>/);
      assert.equal(r.modelo.plan.presupuesto.apartados.total.centavos, 70000);
      assert.equal(r.modelo.plan.escenarios[1].a_deuda.centavos, base.escenarios[1].a_deuda.centavos - 70000);
    } finally { sin.fin(); }

    // El «si y sólo si», sobre el constructor PURO.
    const casos = [
      ["pide aporte, hoy antes del mes libre", horizonte({}), "2026-12", true],
      ["pide aporte, el mes libre es el siguiente", horizonte({}), "2026-11", true],
      ["pide aporte, pero el mes libre ya es éste", horizonte({}), "2026-10", false],
      ["pide aporte, el mes libre ya pasó", horizonte({}), "2026-08", false],
      ["ninguna pide: sin plazo, en espera, sin objetivo", horizonte({ deadline: null }, { depende_de: "M0 sint" }, { target_centavos: null }), "2026-12", false],
      ["la única que pediría está pausada", horizonte({ estado: "pausada" }), "2026-12", false],
      ["ya alcanzada", horizonte({ target_centavos: 0 }), "2026-12", false],
      ["vencida", horizonte({ deadline: "2026-09" }), "2026-12", false],
      ["deuda y el plan sin mes libre", horizonte({}), null, true],
    ];
    for (const [que, metas, libre, hay] of casos) {
      const tt = construirTableroHogar({ modelo: conLibreEn(r.modelo, libre), metas });
      assert.deepEqual(validarTableroHogar(tt), [], que);
      assert.equal(tt.metas.choque != null, hay, que);
      assert.equal(/data-choque=/.test(seccion(tableroCompleto(tt, { hrefNivel }), "t-metas")), hay, `${que}: la vista sigue al modelo`);
    }
    // Sin deuda (el hogar vacío) no hay choque aunque una meta pida aporte.
    const v = await hogar("vacio");
    try {
      const tv = construirTableroHogar({ modelo: v.leer().modelo, metas: horizonte({}) });
      assert.deepEqual([tv.metas.lista[0].veredicto, tv.metas.choque], ["pide-aporte", null]);
    } finally { v.fin(); }
  } finally { h.fin(); }
});

test("M3 · sin montos: CERO centavos en la proyección y ni un monto en las dos superficies; el teléfono lleva SÓLO las metas activas, una línea cada una que la nombra", async () => {
  const h = await hogar("metas");
  try {
    const r = h.leer({ asesor: false });
    const sinM = proyectarSinMontos(r.tablero);
    assert.deepEqual(validarTableroHogar(sinM), []);
    assert.doesNotMatch(JSON.stringify(sinM.metas), /centavos/);
    assert.doesNotMatch(JSON.stringify(sinM), /centavos/);
    const app = seccion(tableroCompleto(r.tablero, { hrefNivel, montos: false }), "t-metas");
    assert.doesNotMatch(texto(app), RE_MONTO);
    assert.doesNotMatch(app, /class="barra/, "la barra es una proporción de dos montos");
    assert.match(app, /data-choque="si"/, "sin montos el choque se sigue diciendo");

    const tel = seccion(tableroCompacto(r.tablero, { montos: false }), "t-metas");
    assert.doesNotMatch(texto(tel), RE_MONTO);
    assert.doesNotMatch(texto(tel), /%|·····/, "sin montos ni el porcentaje ni la cifra apagada: el nombre y la palabra");
    const lineas = [...tel.matchAll(/<li data-meta="([^"]+)">(.*?)<\/li>/g)].map((m) => [m[1], texto(m[2])]);
    assert.deepEqual(lineas, [
      ["pide-aporte", "Colchon sint ◐ pide aporte"], ["pide-aporte", "Viaje sint ◐ pide aporte"],
      ["sin-objetivo", "Casa sint ? sin objetivo"], ["en-espera", "Auto sint ⧗ en espera"], ["en-espera", "Depto sint ⧗ en espera"],
    ], "la pausada no va al teléfono");
    assert.doesNotMatch(tel, /data-choque|data-colchon|sh ops\//, "en el teléfono la meta va sin choque ni colchón (lo que FC-Entry 058 conserva de D2 = a)");

    const con = texto(seccion(tableroCompacto(r.tablero, { montos: true }), "t-metas"));
    assert.match(con, /Colchon sint ◐ pide aporte · 50 % · pide \$500\/mes/);
    assert.match(con, /Viaje sint ◐ pide aporte · 0 % · pide \$200\/mes/);
  } finally { h.fin(); }
});

test("M5 · D7 = a: `libre-de-deudas` se resuelve contra el camino del NIVEL que se mira — inicio = su mes libre, fecha = su abono liberado; cambiar ?nivel= MUEVE la fecha", async () => {
  const h = await hogar("metas");
  try {
    const vistas = {};
    for (const nivel of ["conservador", "moderado", "agresivo"]) {
      const t = h.leer({ nivel }).tablero;
      assert.deepEqual(validarTableroHogar(t), [], nivel);
      const x = t.metas.lista.find((m) => m.etiqueta === "Depto sint");
      assert.equal(x.veredicto, "en-espera", `${nivel}: mientras haya deuda, espera`);
      assert.equal(x.tras_deuda.nivel, nivel);
      assert.equal(x.tras_deuda.inicio, t.hoy_.libre.mes, `${nivel}: el mes de inicio ES el mes libre de ESE nivel`);
      assert.equal(x.tras_deuda.abono, t.hoy_.a_deuda.calculado, `${nivel}: el abono es el MISMO objeto de «Hoy», no otro número`);
      vistas[nivel] = x.tras_deuda.fecha_estimada;
      assert.ok(!t.metas.choque.metas.includes("Depto sint"), "una meta que espera a la deuda no pide aporte ni choca");
      const s = seccion(h.pedir({ nivel }).cuerpo, "t-metas");
      assert.match(texto(s), new RegExp(`6 · Depto sint ⧗ en espera.*empieza cuando quedes libre de deudas \\(dic 2026\\) · con lo de «a deudas al mes en el plan» \\(\\$[\\d,]+, nivel ${nivel}\\) llega en `));
    }
    // D-R3 enmienda D5: el abono liberado ya descuenta los apartados de las otras metas.
    assert.deepEqual(vistas, { conservador: "2028-07", moderado: "2028-06", agresivo: "2028-06" }, "el nivel mueve la fecha después de apartados");
    assert.match(texto(seccion(h.pedir({ nivel: "agresivo" }).cuerpo, "t-metas")), /llega en jun 2028/);

    // Sobre el constructor PURO: mover sólo el mes libre mueve el inicio y la fecha, mes a mes.
    const modelo = h.leer().modelo;
    const base = construirTableroHogar({ modelo: conLibreEn(modelo, "2027-04"), metas: metasDepto(modelo) });
    const td = base.metas.lista.find((m) => m.etiqueta === "D sint").tras_deuda;
    assert.deepEqual([td.inicio, td.fecha_estimada], ["2027-04", "2027-05"]);
    // Sin mes libre (con deuda): ni inicio ni fecha, un hueco nombrado — en la vista también.
    const sin = construirTableroHogar({ modelo: conLibreEn(modelo, null), metas: metasDepto(modelo) });
    const tdS = sin.metas.lista.find((m) => m.etiqueta === "D sint").tras_deuda;
    assert.deepEqual([tdS.motivo, tdS.inicio, tdS.fecha_estimada], ["sin-mes-libre", null, null]);
    assert.deepEqual(validarTableroHogar(sin), []);
    assert.match(texto(seccion(tableroCompleto(sin, { hrefNivel }), "t-metas")), /empieza cuando quedes libre de deudas · el camino, a este nivel, no dice cuándo/);

    // Sin montos: la fecha se dice (no es un monto), el abono no.
    const app = seccion(tableroCompleto(h.leer().tablero, { hrefNivel, montos: false }), "t-metas");
    assert.doesNotMatch(texto(app), RE_MONTO);
    assert.match(texto(app), /llega en jun 2028/);
    assert.doesNotMatch(JSON.stringify(proyectarSinMontos(h.leer().tablero).metas), /centavos/);

    // El validador: una espera tras la deuda sin fecha ni motivo nombrado no pasa.
    const malo = structuredClone(h.leer().tablero);
    const i = malo.metas.lista.findIndex((m) => m.etiqueta === "Depto sint");
    Object.assign(malo.metas.lista[i].tras_deuda, { fecha_estimada: null, motivo: null, glosa: null });
    assert.deepEqual(validarTableroHogar(malo), [`metas.lista[${i}].tras_deuda:ni-fecha-ni-motivo`]);
  } finally { h.fin(); }
});

/** Una sola meta (objetivo 1,000.00) que espera quedar libre de deudas, por `progresoDeHorizonte` (PURO). */
const metasDepto = () => ({
  ok: true,
  lista: progresoDeHorizonte({ hoy: HOY, metas: [{ etiqueta: "D sint", target_centavos: 100000, deadline: null, orden: 1, depende_de: "libre-de-deudas", estado: "activa", cuenta: null }] }),
});

test("M3 · el validador niega un veredicto fuera del vocabulario y un choque sin sus cifras", async () => {
  const h = await hogar("metas");
  try {
    const t = h.leer().tablero;
    const malo = structuredClone(t);
    malo.metas.lista[0].veredicto = "en-progreso";
    assert.deepEqual(validarTableroHogar(malo), ["metas.lista[0].veredicto:fuera-de-vocabulario"]);
    const sinCifra = structuredClone(t);
    delete sinCifra.metas.choque.aportacion;
    assert.deepEqual(validarTableroHogar(sinCifra), ["metas.choque:incompleto"]);
  } finally { h.fin(); }
});

test("DISEÑO: metas que no se leyeron son un HUECO con su razón (no el vacío «define tu primera meta»), en las dos superficies", async () => {
  const h = await hogar();
  try {
    const r = h.leer();
    for (const [metas, motivo] of [[null, "metas-no-leidas"], [{ ok: false, motivo: "metas-ilegibles" }, "metas-ilegibles"]]) {
      const t = construirTableroHogar({ modelo: r.modelo, metas });
      assert.equal(t.metas.motivo, motivo);
      assert.equal(t.metas.choque, null);
      for (const s of [seccion(tableroCompleto(t, { hrefNivel }), "t-metas"), seccion(tableroCompacto(t), "t-metas")]) {
        assert.doesNotMatch(s, /Define tu primera meta|data-vacio=/);
        assert.match(texto(s), new RegExp(`⊘ ${MOTIVOS_DEL_TABLERO[motivo].slice(0, 20)}`));
      }
    }
  } finally { h.fin(); }
});

test("FC-086: only the chosen level follows ?nivel= with a two-pixel accent border and no shadow", async () => {
  const h = await hogar();
  try {
    for (const elegido of ["conservador", "moderado", "agresivo"]) {
      const s = seccion(h.pedir({ nivel: elegido }).cuerpo, "t-camino");
      const tarjetas = [...s.matchAll(/<a class="lv( on)?" href="([^"]+)"( aria-current="true")?>/g)].map((m) => [m[2], Boolean(m[1]), Boolean(m[3])]);
      assert.deepEqual(tarjetas, ["conservador", "moderado", "agresivo"].map((n) => [hrefNivel(n), n === elegido, n === elegido]), elegido);
    }
    const selected = CSS_TABLERO.match(/\.tablero \.lv\.on\{([^}]+)\}/)[1];
    assert.match(selected, /border:2px solid var\(--t-acento\)/);
    assert.doesNotMatch(selected, /box-shadow:/);
  } finally { h.fin(); }
});

test("DISEÑO a lo angosto: toda cifra mide al menos 16 px y lo tocable al menos 44 px (la promesa del CSS; el navegador la mide en tests/herramientas/arnes-visual.mjs)", () => {
  const angosto = CSS_TABLERO.match(/@media \(max-width:760px\)\{([^]*?)\}\s*$/)[1];
  assert.match(angosto, /\.tablero \.num,\.tablero \.monto \.num,\.tablero \.lv \.i \.num,\.tablero \.chip b\{font-size:1rem\}/);
  assert.match(CSS_TABLERO, /\.tablero \.grande \.num\{[^}]*font-size:inherit/, "el rango grande no hereda el 16 px de la `.num` de la página que lo hospeda");
  assert.match(CSS_TABLERO, /\.tablero \.grande \.num\{[^}]*font-size:inherit/, "el rango grande no toma el 16 px de la `.num` de la página que lo hospeda (la puerta del teléfono)");
  assert.match(CSS_KIT, /\.k-selector a\{[^}]*min-height:var\(--ctl\)/, "el selector es del kit (recibo 0357)");
  assert.match(CSS_TABLERO, /\.tablero \.de-donde summary\{min-height:var\(--ctl\)/);
});

test("FC-086 supersedes the phone-only floor: dashboard captions and state inks are legible on both surfaces", () => {
  for (const selector of [".glosa", ".ceja"]) {
    const rule = CSS_TABLERO.split(`.tablero ${selector}{`)[1].split("}")[0];
    assert.ok(rule.includes("font-size:var(--t-xs)"), selector);
  }
  for (const [selector, ink] of [[".etq.calc", "acento"], [".etq.prov", "ojo"], [".etq.falta", "ojo"], [".mas", "bien"], [".pill.cerca", "ojo"], [".nd", "ojo"]]) {
    const rule = CSS_TABLERO.split(`.tablero ${selector}`).find((part, i) => i && /^[,{]/.test(part));
    assert.ok(rule.split("}")[0].includes(`color:var(--t-${ink}-texto)`), selector);
  }
  assert.match(CSS_TABLERO, /\.tablero \.pill\.dentro\{color:var\(--t-tinta\)/);
  assert.match(CSS_TABLERO, /\.tablero \.pill\.dentro \.pto\{background:var\(--t-bien\)\}/);
  assert.doesNotMatch(CSS_TABLERO, /font-size:(?:[0-9]|1[012])px/);
});

// ── la página entera: montos, privacidad, sin JavaScript ────────────────────────────────────

test("la página `/tablero` cumple el contrato de la app, no trae NADA de afuera y no lleva JavaScript (barrido de `pagina-local`)", async () => {
  for (const v of ["completo", "vacio"]) {
    const h = await hogar(v);
    try {
      const r = h.pedir();
      assert.equal(r.codigo, 200, v);
      assert.doesNotMatch(r.cuerpo.replace(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>/g, ""), /<script|<link\b|\bsrc\s*=|:\/\/|url\s*\(|\son[a-z]+\s*=/i, v);
      assert.doesNotMatch(r.cuerpo, /fonts\.googleapis|gstatic/i);
      assert.ok(!r.cuerpo.includes(CENTINELA_DESC), "el tablero no dibuja descripciones de movimientos");
      assert.deepEqual(validarEstado({ version: 1, pagina: "tablero", huecos: [], acuse: null, cuerpo: "" }), ["tablero-sin-cuerpo"]);
    } finally { h.fin(); }
  }
  assert.doesNotMatch(CSS_TABLERO, /url\s*\(|:\/\/|@import/i);
});

test("SIN la cookie de la app, `/tablero` se niega en el portero antes de leer un byte (403 `sin-sesion`)", () => {
  const v = juzgar({ metodo: "GET", ruta: RUTAS.tablero, consulta: { nivel: "agresivo" }, host: "127.0.0.1:8096" }, { puerto: 8096, sesiones: new Set(), ahora: Date.now() });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "sin-sesion");
});

test("un ledger que no se puede leer no dibuja un tablero «con lo que haya»: rechazo nombrado, sin una cifra", async () => {
  const h = await hogar();
  try {
    rmSync(h.db);
    const r = h.pedir();
    assert.notEqual(r.codigo, 200);
    assert.doesNotMatch(texto(r.cuerpo), RE_MONTO);
  } finally { h.fin(); }
});

test("la portada pone el Tablero como su PRIMER enlace (y sigue sin cifras)", async () => {
  const h = await hogar();
  try {
    const p = manejar({ metodo: "GET", ruta: RUTAS.portada, consulta: {}, ctx: h.ctx }).cuerpo;
    // La cabeza del marco (portada · «Tu registro», recibo 0312) es la navegación de TODA página, no de la portada.
    const enlaces = [...p.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== RUTAS.portada && x !== RUTAS.registro);
    assert.equal(enlaces[0], RUTAS.tablero);
    assert.doesNotMatch(texto(p), RE_MONTO);
  } finally { h.fin(); }
});

test("la app ABRE en el tablero (recibo 0303): `/entrar` lleva ahí, y de ahí las tareas quedan a UN enlace en palabras de persona, con «apagar la app» visible", async () => {
  assert.equal(RUTA_DE_ENTRADA, RUTAS.tablero);
  assert.deepEqual([...RUTAS_DE_ENTRADA].sort(), [RUTAS.portada, RUTAS.tablero, PASO_CONFIRMAR_UN_DATO, RUTAS.tarjetas].sort(), "lista CERRADA de destinos (`/huecos` salió de ella y Tu registro, donde vive el paso, entró: FIC-100; «Tus tarjetas», la entrada del teléfono, entró con FINC-373)");
  const h = await hogar();
  try {
    const p = h.pedir().cuerpo;
    const cabeza = p.slice(p.indexOf('<div class="cabeza">'), p.indexOf("</div>", p.indexOf('<div class="cabeza">')));
    // La MARCA «finco» es el enlace a la portada (la barra viste el mock, recibo 0354): las
    // palabras de persona viajan en su `title`.
    assert.ok(cabeza.includes(`<a class="marca" href="${RUTAS.portada}" title="${A_LAS_TAREAS}">finco</a>`), "el enlace a las tareas, con su texto");
    // Y como un `title` no se ve, las palabras también van VISIBLES: un enlace discreto bajo el título
    // de la cabeza del kit (recibo 0357), que ya no repite los destinos de la barra.
    assert.ok(p.includes(`<p class="tablero-pie"><a class="k-discreto" href="${RUTAS.portada}">${A_LAS_TAREAS}</a>`), "las tareas, dichas a la vista en el pie");
    assert.ok(!p.includes(`<a href="${RUTAS.escenario}">Armar escenario`) && !p.includes(`<a href="${RUTAS.gasto}">Tu gasto:`), "sin los enlaces que repiten la barra");
    assert.doesNotMatch(A_LAS_TAREAS, /\bsh\b|ops\/|portada/, "palabras de persona: ni comandos ni jerga");
    assert.match(cabeza, new RegExp(`<form method="post" action="${RUTAS.apagar}"><button[^>]*>apagar la app</button>`));
    // Las demás pantallas llevan la misma marca, con su título de siempre…
    const c = manejar({ metodo: "GET", ruta: RUTAS.cola, consulta: { c: "sueltas" }, ctx: h.ctx }).cuerpo;
    assert.ok(c.includes(`<a class="marca" href="${RUTAS.portada}" title="a la portada">finco</a>`));
    // Categorizar también lleva la barra y la cabeza del kit (0363).
    const g = manejar({ metodo: "GET", ruta: RUTAS.grupos, consulta: {}, ctx: h.ctx }).cuerpo;
    assert.ok(g.includes(`<a class="marca" href="${RUTAS.portada}" title="a la portada">finco</a>`));
    assert.match(g, /<p class="k-ceja">Categorizar<\/p><h1>Categorizar por grupos<\/h1>/);
    assert.equal((g.match(new RegExp(`action="${RUTAS.apagar}"`, "g")) ?? []).length, 1);
    assert.doesNotMatch(g, /<footer class="cat-pie">|← Tablero del hogar/);
  } finally { h.fin(); }
});

// ── la versión COMPACTA del teléfono ───────────────────────────────────────────────────────

test("TELÉFONO: la versión compacta lleva SÓLO hoy, próximos días, gasto libre del mes, los avisos de tus límites si los hay (FC-Entry 058), las alertas en chips (Telefono.dc.html) y al final las metas, al nivel declarado", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    // El teléfono no lee al asesor: sus dos conteos van `null` (ni «?» ni cero); lo del modelo sí viaja.
    assert.equal(r.tablero.espera.propuestas, null);
    assert.equal(r.tablero.espera.preguntas, null);
    const c = tableroCompacto(r.tablero, { montos: true });
    assert.deepEqual(ordenDeSecciones(c), ["hoy", "t-proximos", "t-mes", "t-espera", "t-metas"]);
    const chips = texto(seccion(c, "t-espera"));
    assert.match(seccion(c, "t-espera"), /<b class="n">9<\/b><span class="t">de 25 campos del registro sin verificar/);
    assert.doesNotMatch(seccion(c, "t-espera"), /<b class="n">0<\/b>/, "un cero medido no es una alerta");
    assert.doesNotMatch(chips, /propuestas del asesor|preguntas abiertas/, "lo que el teléfono no leyó no se dibuja");
    assert.doesNotMatch(chips, /sh ops\//, "los comandos se corren en la Mac: en el teléfono no van");
    assert.doesNotMatch(seccion(c, "t-espera"), /<a /, "ni enlaces: se atienden en la Mac");
    assert.doesNotMatch(c, /data-bloque=/, "el teléfono no lleva los tres bloques");
    assert.doesNotMatch(texto(c), /Tablero · nivel/, "la ceja «Tablero · nivel …» la lleva la cabeza de la puerta (PR 6, D2), no la compacta");
  } finally { h.fin(); }
});

test("TELÉFONO SIN permiso de montos: ni un monto, ni una gráfica, ni una barra (su forma también es una cifra)", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const sin = tableroCompacto(r.tablero, { montos: false });
    assert.doesNotMatch(texto(sin), RE_MONTO);
    assert.doesNotMatch(sin, /<svg|class="barra/);
    assert.match(texto(sin), /·····/, "la cifra está, apagada");
    assert.match(texto(sin), /Las gráficas sólo se dibujan con los montos encendidos/);
    const con = tableroCompacto(r.tablero, { montos: true });
    assert.match(texto(con), RE_MONTO, "control: con permiso, los montos sí salen");
    assert.match(con, /<svg/);
  } finally { h.fin(); }
});

test("TELÉFONO: la puerta ABRE en el tablero del diseño (PR 6, D2) con su selector de nivel; «Pagos y deuda» queda a un enlace", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const puerta = crearPuerta();
    // La lectura de la puerta RECIBE el `?nivel=` (mirar no escribe: el armado relee a ese nivel).
    const ctx = { puerto: 8097, montos: false, leerModelo: (nivel = null) => h.leer({ asesor: false, nivel }) };
    const ab = manejarPagos({ metodo: "POST", ruta: "/codigo", cabeceras: { host: "127.0.0.1:8097" }, cuerpo: { codigo: puerta.codigo }, puerta, ctx });
    const cookie = ab.cabeceras["set-cookie"].split(";")[0];
    const pedir = (ruta, consulta = {}) => manejarPagos({ metodo: "GET", ruta, consulta, cabeceras: { host: "127.0.0.1:8097", cookie }, puerta, ctx });

    // «/» ES el tablero del diseño: la compacta, el h1 y la ceja, el selector con enlaces `?nivel=`
    // (mirar no escribe, y lo dice) y «Pagos y deuda» a UN enlace. El veredicto ya no está acá.
    const pagina = pedir("/");
    assert.equal(pagina.codigo, 200);
    assert.match(pagina.cuerpo, /data-tablero="compacto"/);
    assert.match(pagina.cuerpo, /<h1>Tablero del hogar<\/h1>/);
    assert.ok(pagina.cuerpo.includes(r.modelo.cobertura.frase), "la portada conserva la cobertura declarada del modelo");
    assert.ok(pagina.cuerpo.indexOf(r.modelo.cobertura.frase) < pagina.cuerpo.indexOf('data-tablero="compacto"'), "el denominador se declara antes de las cifras");
    for (const n of ["conservador", "moderado", "agresivo"]) assert.ok(pagina.cuerpo.includes(`href="/?nivel=${n}"`), `el selector enlaza ${n}`);
    assert.match(pagina.cuerpo, /<a href="\/pagos">Pagos y deuda<\/a>/);
    assert.doesNotMatch(pagina.cuerpo, /id="veredicto"/);
    assert.match(texto(pagina.cuerpo), /Mirar otro aquí no lo cambia\. Se fija en la Mac/, "el selector dice que mirar no escribe");
    assert.doesNotMatch(texto(pagina.cuerpo), RE_MONTO, "sin `--montos` en el proceso, ni un monto en toda la página");
    assert.doesNotMatch(pagina.cuerpo, /<script|<link\b|\bsrc\s*=|:\/\/|url\s*\(/i);

    // Mirar otro nivel: la MISMA página se redibuja a ese nivel (el enlace queda marcado).
    const agresivo = pedir("/", { nivel: "agresivo" });
    assert.equal(agresivo.codigo, 200);
    assert.match(agresivo.cuerpo, /<a href="\/\?nivel=agresivo" aria-current="true">Agresivo<\/a>/);
    const desconocido = pedir("/", { nivel: "no-existe" });
    assert.equal(desconocido.codigo, 200, "un nivel desconocido no rompe la puerta: se muestra el declarado");

    // «Pagos y deuda» (tarjeta por tarjeta, ¿me alcanza?) queda detrás de su enlace, con la vuelta.
    const deuda = pedir("/pagos");
    assert.equal(deuda.codigo, 200);
    assert.match(deuda.cuerpo, /id="veredicto"/);
    assert.match(deuda.cuerpo, /<a href="\/">← Tablero<\/a>/);
    assert.match(deuda.cuerpo, /data-puerta-telefono/, "su regla de medida sigue siendo la del teléfono");
    assert.doesNotMatch(deuda.cuerpo, /data-tablero="compacto"/, "el tablero ya no se empotra en «Pagos y deuda»");

    // Sin tablero leído, «/» es la página de siempre y dice el motivo.
    const ctx2 = { ...ctx, leerModelo: () => ({ ok: true, modelo: r.modelo, tablero: null, tablero_motivo: "modelo-invalido" }) };
    const sinT = manejarPagos({ metodo: "GET", ruta: "/", cabeceras: { host: "127.0.0.1:8097", cookie }, puerta, ctx: ctx2 });
    assert.equal(sinT.codigo, 200);
    assert.match(texto(sinT.cuerpo), /El tablero del hogar no se pudo armar \[modelo-invalido\]; lo de abajo sí/);
    assert.match(sinT.cuerpo, /id="veredicto"/);
  } finally { h.fin(); }
});

test("TELÉFONO: sin `arriba`, `renderPagos` es la página de siempre (el volcado `--html` no cambia)", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    assert.equal(renderPagos(r.modelo, { montos: false }), renderPagos(r.modelo, { montos: false, arriba: "" }));
  } finally { h.fin(); }
});

// ── A2 · un solo veredicto de lo libre, con su ventana; A6 · una cifra, un nombre (recibo 0308) ──

/** Cada palabra de lo libre que sale en el texto, con lo que la precede inmediatamente. */
const VENTANA_DELANTE = /(esta quincena|en (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)) $/i;

function palabrasSinVentana(txt) {
  return [...txt.matchAll(/vas dentro del rango|vas cerca del tope|te pasaste del tope|dentro del rango|cerca del tope/gi)]
    .filter((m) => !VENTANA_DELANTE.test(txt.slice(Math.max(0, m.index - 30), m.index)))
    .map((m) => txt.slice(Math.max(0, m.index - 30), m.index + m[0].length));
}

test("A2 · el caso que se CONTRADECÍA (pasado en la quincena, dentro en el mes): dos veredictos, cada uno con su ventana nombrada", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    // La premisa del caso: la quincena se pasó y el mes en curso va dentro (si esto cambia, la prueba es vacía).
    assert.equal(t.hoy_.quincena.estado, "pasado");
    assert.equal(t.categorias.juez.estado, "dentro");
    assert.equal(t.categorias.comparado.tipo, "en-curso");
    const html = h.pedir().cuerpo;
    const hoy = texto(seccion(html, "hoy"));
    // The same household can cross its pay-period cap while staying within its monthly limit.
    assert.match(hoy, /Esta quincena te pasaste del tope/);
    assert.match(hoy, /en octubre vas dentro del rango \(69\.4 % del tope\)/);
    assert.match(texto(seccion(html, "t-presupuesto")), /✓ En octubre vas dentro del rango/, "el panel del mes repite la MISMA ventana");
    // UNA sola pastilla de lo libre en toda la pantalla: la de la quincena.
    assert.deepEqual(judgementChips(html), ["bad"]);
    // Nunca «pasaste» ni «dentro» sin su ventana: ni en la Mac ni en el teléfono, con y sin montos.
    for (const pagina of [html, tableroCompacto(t, { montos: true }), tableroCompacto(t, { montos: false })]) {
      assert.deepEqual(palabrasSinVentana(texto(pagina)), []);
    }
    // Sin montos, la palabra del mes sigue (no es una cifra) pero su % no (es una proporción de dos montos).
    const sin = texto(tableroCompacto(t, { montos: false }));
    assert.match(sin, /en octubre vas dentro del rango/);
    assert.doesNotMatch(sin, /% del tope/);
  } finally { h.fin(); }
});

test("A2 · SABOTAJE: una palabra de lo libre sin ventana ⇒ el detector la acusa, y la vista no la puede pedir", () => {
  assert.deepEqual(palabrasSinVentana("Gasto libre ✓ Vas dentro del rango $1.00"), ["Gasto libre ✓ Vas dentro del rango"]);
  assert.deepEqual(palabrasSinVentana("✕ Esta quincena te pasaste del tope · en octubre vas dentro del rango"), []);
  assert.throws(() => veredictoDeLoLibre("pasado", ""), /veredicto-sin-ventana/);
  assert.equal(veredictoDeLoLibre(null, "esta quincena"), null);
});

test("A2 · sin actividad del mes: la quincena no se juzga y el panel dice el ÚLTIMO MES CERRADO con su nombre, sin pastilla", async () => {
  const h = await hogar("sin-actividad");
  try {
    const t = h.leer().tablero;
    const html = h.pedir().cuerpo;
    assert.doesNotMatch(texto(seccion(html, "hoy")), /vas dentro|vas cerca|te pasaste/i, "Hoy no adelanta un mes que no es el suyo");
    assert.deepEqual(palabrasSinVentana(texto(html)), []);
    if (t.categorias.juez?.estado) assert.match(texto(seccion(html, "t-presupuesto")), new RegExp(`En ${mesCorto(t.categorias.comparado.mes).split(" ")[0]}`, "i"));
    assert.deepEqual(judgementChips(seccion(html, "t-presupuesto")), []);
  } finally { h.fin(); }
});

test("A6 · una cifra, un nombre: «para pagar deudas este mes» es la MISMA cifra con el MISMO nombre en el tablero, en «ya lo pagué» y en el teléfono", async () => {
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const t = r.tablero;
    assert.equal(t.hoy_.a_deuda.pagos_mes, r.modelo.veredicto.disponible, "el MISMO objeto del veredicto, no otro número");
    const nombre = nombreDeCifra("pagos-mes");
    // La primera cifra que sigue al nombre (el teléfono pone el rótulo de origen en medio).
    const cifraTras = (txt, n) => txt.match(new RegExp(`${n}[^$]{0,200}?(−?\\$[\\d,.]+)`, "i"))?.[1] ?? null;
    // The board and «Ya lo pagué» spell a whole-peso amount without «.00»; the phone page keeps it:
    // compare the figure, not its spelling.
    const aCentavos = (x) => (x === null ? null : Math.round(Number(x.replace(/[$,]/g, "").replace("−", "-")) * 100));
    const enTablero = cifraTras(texto(seccion(h.pedir().cuerpo, "hoy")), nombre);
    const enPagos = cifraTras(texto(manejar({ metodo: "GET", ruta: RUTAS.pagos, consulta: {}, ctx: h.ctx }).cuerpo), nombre);
    const enTelefono = cifraTras(texto(renderPagos(r.modelo, { montos: true })), nombre);
    assert.ok(enTablero, "el tablero dice la cifra con su nombre");
    assert.deepEqual([enPagos, enTelefono].map(aCentavos), [enTablero, enTablero].map(aCentavos));
    assert.equal(aCentavos(enTablero), t.hoy_.a_deuda.pagos_mes.centavos, "lo que se paga no se redondea");
    // Y la otra cifra, la del plan con las mensualidades, se llama distinto y vale distinto (premisa del caso).
    assert.notEqual(t.hoy_.a_deuda.calculado.centavos, t.hoy_.a_deuda.pagos_mes.centavos);
  } finally { h.fin(); }
});

test("A6 · los nombres viven en UN sitio: son distintos entre sí, ninguna pantalla los escribe a mano, y los nombres viejos no vuelven", async () => {
  const valores = Object.values(NOMBRES_DE_CIFRA);
  assert.equal(new Set(valores).size, valores.length, "dos cifras con el mismo nombre");
  assert.throws(() => nombreDeCifra("disponible"), /cifra-desconocida/);
  const pantallas = ["tablero-hogar-pantalla.mjs", "pagos-pantalla.mjs", "app-local/pantallas/pagos.mjs", "app-local/pantallas/tablero.mjs"];
  for (const f of pantallas) {
    const src = readFileSync(join(RAIZ, "scripts", "lib", f), "utf8");
    for (const v of valores) assert.ok(!src.toLowerCase().includes(v), `${f} escribe a mano «${v}»: pídelo a nombreDeCifra`);
  }
  const h = await hogar();
  try {
    const r = h.leer({ asesor: false });
    const paginas = [h.pedir().cuerpo, manejar({ metodo: "GET", ruta: RUTAS.pagos, consulta: {}, ctx: h.ctx }).cuerpo, renderPagos(r.modelo, { montos: true }), tableroCompacto(r.tablero, { montos: true })];
    for (const p of paginas) assert.doesNotMatch(texto(p), /Sobra para deuda al mes|lo disponible es|· disponible \$|Disponible\s*calculado/, "un nombre viejo que nombraba dos cifras");
  } finally { h.fin(); }
});
