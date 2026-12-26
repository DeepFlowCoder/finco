// Tests de la pantalla «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6) sobre el
// hogar SINTÉTICO de `tests/fixtures/suscripciones` (suscripciones, comisiones, posibles y decisiones
// inventadas, en un temporal; ningún test lee `data/`):
//   · los catálogos del contrato son los de sus módulos, y cada id tiene su nombre;
//   · mirar no escribe; la barra marca «Tu gasto»; el orden del mock; sin JavaScript ni nada de afuera;
//   · lo posible va plegado y fuera de la suma, con sus radios DENTRO de su evidencia;
//   · simular → guardar escribe por el acto; el mismo formulario otra vez es `simulacion-caducada`;
//   · un ancla que no es la de un cargo niega el lote (`recurrente-cambio`), sin escribir;
//   · el contrato es FAIL-CLOSED y sin semáforo;
//   · un store ilegible no se pisa: la pantalla lo dice y no dibuja cifras.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarSuscripciones, HOY } from "../../tests/fixtures/suscripciones/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import {
  RUTAS, VERSION_APP, validarEstado, seccionDeRecurrente, SECCIONES_DE_SUSCRIPCIONES,
  CONFIANZAS_APP, DECISIONES_APP, ESTADOS_DE_DECISION_APP, TIPOS_DE_RECURRENTE_APP, CLASES_DE_COMISION_APP, CUMPLE_APP, LUGARES_DE_EVITAR_APP, VIDAS_APP,
} from "./app-local/contrato.mjs";
import { CONFIANZAS, CUMPLE, ESTADOS_DE_VIDA } from "./recurrentes-modelo.mjs";
import { DECISIONES, ESTADOS_DE_DECISION, validarStore } from "./decisiones-recurrentes.mjs";
import { CLASES_DE_COMISION, LUGARES_DE_LA_APP } from "./comisiones-modelo.mjs";
import { TIPOS_DE_RECURRENTE } from "./acciones/recurrentes.mjs";
import { suscripciones as acto } from "./acciones/suscripciones.mjs";
import {
  NOMBRES_DE_CONFIANZA, LECTURA_DE_CONFIANZA, NOMBRES_DE_DECISION, NOMBRES_DE_ESTADO_DE_DECISION, NOMBRES_DE_COMISION, GLIFO_DE_CUMPLE,
} from "./nombres-del-hogar.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

const conHogar = async (fn, opciones = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "app-suscripciones-"));
  try {
    const s = await sembrarSuscripciones(dir, { raiz: RAIZ, ...opciones });
    const ctx = { rutas: s.rutas, hoy: HOY, raiz: dir, apagar() {} };
    const pedir = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx });
    await fn({ ...s, dir, ctx, pedir });
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const ocultosDe = (html, action) => {
  const f = html.match(new RegExp(`<form method="post" action="${action.replaceAll("/", "\\/")}">([\\s\\S]*?)<\\/form>`));
  assert.ok(f, `hay formulario ${action}`);
  return Object.fromEntries([...f[1].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
};
const estadoDe = (ctx) => {
  const est = acto.leer({ ...ctx.rutas, raiz: ctx.raiz }, { hoy: HOY });
  assert.ok(est.ok, JSON.stringify(est));
  return { version: VERSION_APP, pagina: "suscripciones", huecos: [], acuse: null, ...acto.ver(est) };
};

test("los catálogos del contrato son los de sus módulos, y cada id se dice con un nombre", () => {
  assert.deepEqual([...CONFIANZAS_APP], [...CONFIANZAS]);
  assert.deepEqual([...DECISIONES_APP], [...DECISIONES]);
  assert.deepEqual([...ESTADOS_DE_DECISION_APP], [...ESTADOS_DE_DECISION]);
  assert.deepEqual([...TIPOS_DE_RECURRENTE_APP], [...TIPOS_DE_RECURRENTE]);
  assert.deepEqual([...CLASES_DE_COMISION_APP], [...CLASES_DE_COMISION]);
  assert.deepEqual([...CUMPLE_APP], [...CUMPLE]);
  assert.deepEqual([...LUGARES_DE_EVITAR_APP], [...LUGARES_DE_LA_APP]);
  assert.deepEqual([...VIDAS_APP], [...ESTADOS_DE_VIDA]);
  assert.deepEqual(Object.keys(NOMBRES_DE_CONFIANZA), [...CONFIANZAS]);
  assert.deepEqual(Object.keys(LECTURA_DE_CONFIANZA), [...CONFIANZAS]);
  for (const t of TIPOS_DE_RECURRENTE) assert.deepEqual(Object.keys(NOMBRES_DE_DECISION[t]), [...DECISIONES], t);
  assert.deepEqual(Object.keys(NOMBRES_DE_ESTADO_DE_DECISION), [...ESTADOS_DE_DECISION]);
  assert.deepEqual(Object.keys(NOMBRES_DE_COMISION), [...CLASES_DE_COMISION]);
  assert.deepEqual(Object.keys(GLIFO_DE_CUMPLE), [...CUMPLE]);
});

test("mirar: la barra marca «Tu gasto», el orden del mock, sin JavaScript y sin escribir", async () => {
  await conHogar(async ({ ctx, pedir }) => {
    const antes = [sha(ctx.rutas.db), sha(ctx.rutas.recurrentes), sha(ctx.rutas.etiquetas)];
    const r = pedir("GET", RUTAS.suscripciones);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    const h = r.cuerpo;
    assert.deepEqual([sha(ctx.rutas.db), sha(ctx.rutas.recurrentes), sha(ctx.rutas.etiquetas)], antes, "mirar no escribe");
    // D1 = a: la barra sigue con cuatro destinos y marca «Tu gasto»; se vuelve a «Tu gasto».
    assert.match(h, /<a class="destino" href="\/gasto" aria-current="page">/);
    assert.match(h, /<a class="k-volver" href="\/gasto">← Tu gasto<\/a>/);
    assert.match(h, /<h1>Suscripciones y comisiones<\/h1>/);
    // Sin JavaScript ni nada de afuera (D6; la excepción de «Tu gasto» no se extiende).
    const sinEstilo = h.replace(/<style>[\s\S]*?<\/style>/g, "");
    for (const prohibido of [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i]) assert.doesNotMatch(sinEstilo.replace(ETIQUETAS_DE_APP, ""), prohibido);
    // El orden del mock aprobado: promesa · banda · cifras · confianza · Atención · por decidir · comisiones · ya decidiste · débiles · no ve.
    const orden = ["Decidir no cancela nada", "class=\"sus-conf\"", "<h2>Se cobra solo</h2>", "<h2>Cómo leer la confianza</h2>", ">Atención</h2>",
      ">Suscripciones por decidir</h2>", ">Comisiones del banco</h2>", "<summary>Ya decidiste", "<summary>Patrones débiles", "<h2>Antes de guardar</h2>", "<h2>Lo que esta pantalla no ve</h2>"];
    const pos = orden.map((t) => h.indexOf(t));
    assert.ok(pos.every((p) => p > 0), JSON.stringify(Object.fromEntries(orden.map((t, i) => [t, pos[i]]))));
    assert.deepEqual([...pos].sort((a, b) => a - b), pos, "el orden del mock");
    // UN formulario de simular, exacto, con tres radios por cargo.
    assert.equal([...h.matchAll(/<form method="post" action="\/suscripciones\/simular">/g)].length, 1);
    const est = estadoDe(ctx);
    for (const it of est.suscripciones.items) {
      assert.equal([...h.matchAll(new RegExp(`name="d\\.${it.ancla}"`, "g"))].length, 3, `tres radios para ${it.ancla}`);
    }
    // Sin simular no hay botón de guardar (no hay token).
    assert.doesNotMatch(h, /action="\/suscripciones\/guardar"/);
  });
});

test("Atención, Ya decidiste, la huérfana y lo posible: cada cargo en su sección, y lo posible fuera de la suma", async () => {
  await conHogar(async ({ ctx, pedir, anclas }) => {
    const est = estadoDe(ctx);
    assert.deepEqual(validarEstado(est), []);
    const s = est.suscripciones;
    const porSeccion = Object.fromEntries(SECCIONES_DE_SUSCRIPCIONES.map((k) => [k, s.items.filter((it) => seccionDeRecurrente(it) === k)]));
    assert.deepEqual(porSeccion.atencion.map((it) => it.estado).sort(), ["cancelar-sigue-cobrando", "conservar-subio"]);
    assert.deepEqual(porSeccion.decididas.map((it) => it.estado).sort(), ["cancelar-esperando", "conservar"]);
    assert.ok(porSeccion.posibles.length >= 1 && porSeccion.posibles.every((it) => !it.suma), "lo posible no suma (D5)");
    assert.ok(porSeccion.comisiones.length >= 1);
    assert.deepEqual(s.huerfanas.map((h) => h.ancla), [anclas.huerfana]);
    // «Se cobra solo» es la suma de lo que suma (Segura + Probable activos, más lo cancelado esperando).
    const suman = s.items.filter((it) => it.suma && it.estado !== "cancelar-confirmada");
    assert.equal(s.se_cobra.al_mes_centavos, suman.reduce((a, it) => a + it.costo.al_mes_centavos, 0));
    assert.ok(suman.some((it) => it.estado === "cancelar-esperando"), "lo cancelado sin confirmar sigue sumando");
    // D4 = a: la etiqueta «para tus padres» tiene su subtotal y suma a todo.
    assert.equal(s.etiquetadas.length, 1);
    assert.equal(s.etiquetadas[0].etiqueta, "padres");
    // El aviso de alza dice el precio de antes y el de hoy.
    const spotify = s.items.find((it) => it.nombre === "spotify");
    assert.deepEqual([spotify.avisos.subio.antes_centavos, spotify.avisos.subio.ahora_centavos], [11900, 14900]);

    const h = pedir("GET", RUTAS.suscripciones).cuerpo;
    // Lo posible: borde punteado y sus radios DENTRO de su evidencia (no se cancela sin abrirla).
    const posible = porSeccion.posibles.find((it) => it.tipo === "suscripcion");
    const tarjeta = h.match(new RegExp(`<article class="sus-rec posible" data-ancla="${posible.ancla}">[\\s\\S]*?</article>`))[0];
    assert.match(tarjeta, /<details><summary>Ver su evidencia y decidir<\/summary>[\s\S]*name="d\./);
    assert.match(h, /Olvidar esta decisión/, "la huérfana se dice y se puede olvidar");
    assert.match(h, /La cancelaste y sigue cobrando\./);
    assert.match(h, /Para tus padres/);
    assert.doesNotMatch(h.replace(/<style>[\s\S]*?<\/style>/g, ""), /semaforo|pastilla/);
  });
});

test("simular no escribe; guardar escribe por el acto; el mismo formulario otra vez caduca sin escribir", async () => {
  await conHogar(async ({ ctx, pedir, anclas }) => {
    const est = estadoDe(ctx);
    const libre = est.suscripciones.items.find((it) => seccionDeRecurrente(it) === "por-decidir" && it.efecto);
    const antes = sha(ctx.rutas.recurrentes);
    const sim = pedir("POST", RUTAS.suscripcionesSimular, { [`d.${libre.ancla}`]: "cancelar", [`q.${anclas.huerfana}`]: "1" });
    assert.equal(sim.codigo, 200, JSON.stringify(sim.errores));
    assert.equal(sha(ctx.rutas.recurrentes), antes, "simular no escribe");
    assert.match(sim.cuerpo, /Vas a guardar 2 decisiones: 1 cancelar o quitar · 1 olvidar\./);
    assert.match(sim.cuerpo, /dejarían de salir/);
    assert.match(sim.cuerpo, /<form method="post" action="\/escenario">/, "«Verlo en Plan →» lleva las bajas a Plan");
    assert.match(sim.cuerpo, /name="baja\.[a-z.-]+"/);
    const ocultos = ocultosDe(sim.cuerpo, RUTAS.suscripcionesGuardar);
    assert.match(ocultos.token, /^[0-9a-f]{64}$/);
    assert.equal(ocultos[`e.${libre.ancla}`], "cancelar");
    assert.equal(ocultos[`e.${anclas.huerfana}`], "", "olvidar viaja vacío");

    const g = await pedir("POST", RUTAS.suscripcionesGuardar, ocultos);
    assert.equal(g.codigo, 200, JSON.stringify(g.errores));
    assert.match(g.cuerpo, /✓ Guardaste 2 decisiones\./);
    const store = JSON.parse(readFileSync(ctx.rutas.recurrentes, "utf8"));
    assert.ok(validarStore(store).ok);
    assert.ok(store.decisiones.some((d) => d.ancla === libre.ancla && d.decision === "cancelar" && d.fecha === HOY));
    assert.ok(!store.decisiones.some((d) => d.ancla === anclas.huerfana), "la huérfana se olvidó");
    // El store no guarda nombres ni montos: hashes, catálogo y fechas.
    assert.doesNotMatch(readFileSync(ctx.rutas.recurrentes, "utf8"), /spotify|netflix|amazon|\d{4,}00\b/i);

    // El MISMO formulario otra vez: la huérfana que olvidó ya no existe, así que el lote se niega.
    const despues = sha(ctx.rutas.recurrentes);
    const otra = await pedir("POST", RUTAS.suscripcionesGuardar, ocultos);
    assert.equal(otra.codigo, 409);
    assert.match(otra.cuerpo, /data-hueco="recurrente-cambio"/);
    assert.equal(sha(ctx.rutas.recurrentes), despues, "un formulario viejo no escribe");
    // Y sólo con la decisión (que ya rige): lo que viste ya no es lo que hay.
    const soloDecision = { token: ocultos.token, [`e.${libre.ancla}`]: "cancelar" };
    const vieja = await pedir("POST", RUTAS.suscripcionesGuardar, soloDecision);
    assert.equal(vieja.codigo, 409);
    assert.match(vieja.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(sha(ctx.rutas.recurrentes), despues);
  });
});

test("si el store cambia entre simular y guardar, el token no cierra y no se escribe nada", async () => {
  await conHogar(async ({ ctx, pedir }) => {
    const est = estadoDe(ctx);
    const libre = est.suscripciones.items.find((it) => seccionDeRecurrente(it) === "por-decidir");
    const sim = pedir("POST", RUTAS.suscripcionesSimular, { [`d.${libre.ancla}`]: "revisar" });
    const ocultos = ocultosDe(sim.cuerpo, RUTAS.suscripcionesGuardar);
    // Otra pestaña guardó algo distinto (un store válido, otra decisión).
    const store = JSON.parse(readFileSync(ctx.rutas.recurrentes, "utf8"));
    store.decisiones = store.decisiones.filter((d) => d.decision !== "revisar");
    writeFileSync(ctx.rutas.recurrentes, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
    const antes = sha(ctx.rutas.recurrentes);
    const g = await pedir("POST", RUTAS.suscripcionesGuardar, ocultos);
    assert.equal(g.codigo, 409);
    assert.match(g.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(sha(ctx.rutas.recurrentes), antes);
  });
});

test("un ancla que no es la de un cargo niega el lote entero, sin escribir", async () => {
  await conHogar(async ({ ctx, pedir }) => {
    const est = estadoDe(ctx);
    const uno = est.suscripciones.items[0];
    const antes = sha(ctx.rutas.recurrentes);
    const r = pedir("POST", RUTAS.suscripcionesSimular, { [`d.${uno.ancla}`]: "cancelar", [`d.${"cd".repeat(16)}`]: "cancelar" });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /data-hueco="recurrente-cambio"/);
    assert.doesNotMatch(r.cuerpo, /action="\/suscripciones\/guardar"/);
    assert.equal(sha(ctx.rutas.recurrentes), antes);
    // Sin nada que cambie: se dice, no se simula.
    const nada = pedir("POST", RUTAS.suscripcionesSimular, {});
    assert.match(nada.cuerpo, /data-hueco="sin-respuestas"/);
  });
});

test("el contrato es FAIL-CLOSED y sin semáforo", async () => {
  await conHogar(async ({ ctx }) => {
    const est = estadoDe(ctx);
    const it0 = est.suscripciones.items[0];
    const con = (cambio) => {
      const e = structuredClone(est);
      cambio(e);
      return validarEstado(e);
    };
    assert.ok(con((e) => { e.suscripciones.items[0].confianza = "alta"; }).some((x) => x.includes("confianza")));
    assert.ok(con((e) => { e.suscripciones.items[0].semaforo = "verde"; }).some((x) => x.includes("semaforo")));
    assert.ok(con((e) => { e.suscripciones.items[0].costo = { ...it0.costo, al_mes_centavos: 12.5 }; }).some((x) => x.includes("costo")));
    assert.ok(con((e) => { e.suscripciones.items[0].estado = "huerfana"; }).some((x) => x.includes("estado")));
    assert.ok(con((e) => { e.suscripciones.items[0].evidencia = []; }).some((x) => x.includes("evidencia")));
    assert.ok(con((e) => { e.suscripciones.se_cobra.al_mes_centavos = null; }).some((x) => x.includes("se-cobra")));
    assert.ok(con((e) => { e.simulacion = { token: "x", conteos: {}, deseadas: [], invalidas: 0, efecto: {} }; }).some((x) => x.includes("sin-token")));
    const conPosible = est.suscripciones.items.findIndex((it) => it.confianza === "posible");
    assert.ok(con((e) => { e.suscripciones.items[conPosible].suma = true; }).some((x) => x.includes(":suma")), "lo posible no puede sumar");
  });
});

test("un store de decisiones ilegible no se pisa: se dice y no se dibuja ninguna cifra", async () => {
  await conHogar(async ({ ctx, pedir }) => {
    writeFileSync(ctx.rutas.recurrentes, "{ esto no es json", { mode: 0o600 });
    const r = pedir("GET", RUTAS.suscripciones);
    assert.equal(r.codigo, 500);
    assert.match(r.cuerpo, /data-hueco="recurrentes-ilegibles"/);
    assert.doesNotMatch(r.cuerpo, /Se cobra solo/);
  });
});

test("la pantalla recién abierta: sin store no se crea nada y nada está decidido", async () => {
  await conHogar(async ({ ctx, pedir }) => {
    const r = pedir("GET", RUTAS.suscripciones);
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    assert.ok(!existsSync(ctx.rutas.recurrentes), "mirar no crea el store");
    assert.doesNotMatch(r.cuerpo, />Atención</);
    assert.match(r.cuerpo, /Todavía no decides ningún cargo\./);
  }, { decisiones: false });
});

// FINC-101 (v1.9, gap «Suscripciones»): the list was open-ended; each section shows the first six charges and folds the rest.
test("acotada: de seis cargos por sección se ven, el resto va plegado dentro del MISMO formulario", async () => {
  const { paginaSuscripciones } = await import("./app-local/pantallas/suscripciones.mjs");
  await conHogar(async ({ ctx }) => {
    const est = estadoDe(ctx);
    const base = est.suscripciones.items.find((it) => seccionDeRecurrente(it) === "por-decidir");
    assert.ok(base, "el hogar sintético trae una suscripción por decidir");
    const total = 9;
    const clones = Array.from({ length: total }, (_, i) => ({ ...base, ancla: String(i).padStart(2, "0").repeat(16) }));
    const otros = est.suscripciones.items.filter((it) => seccionDeRecurrente(it) !== "por-decidir");
    const html = paginaSuscripciones({ ...est, suscripciones: { ...est.suscripciones, items: [...clones, ...otros] } });
    const franja = html.match(/<section class="k-franja" aria-labelledby="sus-decidir">([\s\S]*?)<\/section>/)[1];
    const [visibles, plegado] = franja.split('<details class="sus-pliego sus-resto">');
    assert.equal(visibles.match(/<article class="sus-rec/g).length, 6);
    assert.match(plegado, /Ver los otros 3 cargos/);
    assert.equal(plegado.match(/<article class="sus-rec/g).length, 3);
    // Los plegados siguen siendo campos del formulario que se simula: decidir no pierde ninguno.
    assert.ok(html.indexOf('action="' + RUTAS.suscripcionesSimular) < html.indexOf("sus-resto"));
  });
});
