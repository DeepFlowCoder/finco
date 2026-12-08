// Tests de «el tablero lleva a la ficha» (Altas PR 4, recibo 0313), sobre el hogar SINTÉTICO con un
// «falta dato» de cada cosa que «Tu registro» completa (variante `falta-dato`: préstamos y una tarjeta
// sin día de pago, la cuenta de dos metas sin saldo):
//   · en la app, cada «falta dato» de un renglón CON fecha (y el de la cuenta de una meta) es un botón
//     «Completar»: un POST con la identidad en el CUERPO que abre el paso de ESA cuenta;
//   · los pagos SIN FECHA son la excepción del recibo 0359 (PR 3 del diseño): UN renglón, «N pagos sin
//     fecha → Completar en Tu registro», que lleva a `/registro`, donde cada uno ya está listado con
//     su botón; su detalle (con su glosa) va al plegable del panel;
//   · cada cosa que el tablero ofrece completar tiene su lugar en «Tu registro» (botones + sin fecha);
//   · el teléfono (sólo lectura, D-4) no tiene botón ni enlace: dice «se completan en Tu registro, en
//     la Mac»;
//   · ninguna glosa ni pantalla manda a `set-prestamo`, `set-tarjeta` ni `set-cuenta`.
//
// TODO SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar/sembrar.mjs` en un temporal.

import { pasoDePendiente } from "./pasos-de-cuenta.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { tableroCompacto } from "./tablero-hogar-pantalla.mjs";
import { renderPagos } from "./pagos-pantalla.mjs";
import { validarTableroHogar, completarDe, COMPLETAR_POR_MOTIVO, MOTIVOS_DEL_TABLERO } from "./tablero-hogar-modelo.mjs";
import { COMPLETALO, COMPLETALO_EN_LA_MAC } from "./nombres-del-hogar.mjs";
import { MOTIVOS_DE_PAGOS, glosaDeMotivo } from "./pagos-modelo.mjs";
import { MOTIVOS_SIN_FECHA, MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_DE_UNION } from "./cortes-de-pago.mjs";
import { MOTIVOS_DE_AHORRO } from "./plan-ahorro.mjs";
import { MOTIVOS_DE_HORIZONTE } from "./progreso-horizonte.mjs";
import { GLOSAS_DE_REGISTRO, GLOSAS_DEL_JUICIO } from "./acciones/registro.mjs";
import { GLOSAS_DEL_DESPACHO } from "./app-local/app.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const A_LA_TERMINAL = /set-(prestamo|tarjeta|cuenta)/;

async function hogar(variante = "falta-dato") {
  const dir = mkdtempSync(join(tmpdir(), "lleva-a-la-ficha-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
  };
  const pedir = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx });
  const leer = () => leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, asesor: false });
  return { pedir, leer, fin: () => rmSync(dir, { recursive: true, force: true }) };
}

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#124;": "|" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|#124);/g, (m) => DESESC[m]);
/** Los formularios POST de una página, con sus ocultos (como los manda el navegador). */
const formularios = (html) => [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
  action, dentro, ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
}));
const texto = (html) => desescapar(html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ");
const clave = (o) => `${o.entidad}|${o.etiqueta}|${o.campo}`;

/** Los «Completar» del tablero: los formularios a la ficha que lleva su botón. */
const completares = (html) => formularios(html).filter((f) => f.action === RUTAS.registro && /class="completar"/.test(f.dentro));

// Los que el tablero ofrece con BOTÓN propio (la cuenta de la meta). Los tres «sin fecha» van por el
// renglón agregado del recibo 0359: su identidad se completa en `/registro`, no con un botón cada uno.
const ESPERADOS = ["cuenta|Ahorro sint|saldo"];
const SIN_FECHA = ["prestamo|Familiar sint|dia_pago", "prestamo|Nomina sint|dia_pago", "tarjeta|Beta sint|pago"];

test("un «falta dato» de cada cosa CON fecha es un botón «Completar»: POST con la identidad en el cuerpo, que abre el paso de ESA cuenta", async () => {
  const h = await hogar();
  try {
    const t = h.pedir("GET", RUTAS.tablero);
    assert.equal(t.codigo, 200);
    const forms = completares(t.cuerpo);
    assert.deepEqual([...new Set(forms.map((f) => clave(f.ocultos)))].sort(), ESPERADOS, "los sin fecha ya no llevan botón: van por el renglón a Tu registro");
    for (const f of forms) {
      assert.deepEqual(Object.keys(f.ocultos).sort(), ["campo", "entidad", "etiqueta", "modo"]);
      assert.equal(f.ocultos.modo, "editar");
      assert.ok(!f.action.includes(f.ocultos.etiqueta), "la identidad no viaja en la URL");
      assert.match(f.dentro, />Completar<\/button>/);
      const paso = h.pedir("POST", f.action, f.ocultos);
      assert.equal(paso.codigo, 200, clave(f.ocultos));
      assert.match(paso.cuerpo, /Confirmar/);
      assert.doesNotMatch(paso.cuerpo, /aria-label="La ficha"|Ver todos los datos ·/);

    }
    // Los pagos «sin fecha»: UN renglón que lleva a Tu registro (recibo 0359); sus identidades, con
    // su glosa de siempre (a dónde se va, sin comando), en el plegable del panel.
    const li = t.cuerpo.match(/<li data-clase="sin-fecha">[\s\S]*?<\/li>/)[0];
    assert.match(li, /<b>4 pagos sin fecha<\/b> <a class="ir" href="\/registro">Completar en Tu registro →<\/a>/);
    assert.doesNotMatch(li, /<form/, "sin un botón por pago: se completan en Tu registro");
    const sf = h.leer().tablero.proximos.sin_fecha.filter((x) => x.completar);
    assert.deepEqual(sf.map((x) => clave(x.completar)).sort(), SIN_FECHA);
    for (const s of sf) assert.ok(s.glosa.endsWith(COMPLETALO), s.glosa);
    const pliegue = t.cuerpo.slice(t.cuerpo.indexOf('aria-label="detalle de los pagos sin fecha"'));
    for (const s of sf) assert.ok(pliegue.includes(`<b>${s.etiqueta}</b>`), s.etiqueta);
  } finally { h.fin(); }
});

test("lo que la ficha no cubre (el gasto fijo) sigue diciendo lo de hoy: va en el mismo renglón y su glosa, en el plegable", async () => {
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    const renta = t.proximos.sin_fecha.find((s) => s.etiqueta === "Renta sint");
    assert.deepEqual([renta.motivo, renta.completar], ["gasto-fijo-sin-dia", null]);
    const html = h.pedir("GET", RUTAS.tablero).cuerpo;
    const li = html.match(/<li data-clase="sin-fecha">[\s\S]*?<\/li>/)[0];
    assert.ok(li.includes("Renta sint"), "el nombre va en el renglón agregado");
    assert.doesNotMatch(li, /<form/);
    const pliegue = html.slice(html.indexOf('aria-label="detalle de los pagos sin fecha"'));
    assert.ok(texto(pliegue).includes(glosaDeMotivo("gasto-fijo-sin-dia")), "su glosa sigue, en el plegable");
  } finally { h.fin(); }
});

test("lo que el tablero ofrece completar tiene su cosa en «Tu registro», donde se completa (FIC-17 pieza 2)", async () => {
  // «Lo que el tablero te pide» ya no es un panel aparte: cada cosa vive en su cuenta o en «Ver todos tus datos».
  for (const variante of ["falta-dato", "metas", "completo", "sin-minimo"]) {
    const h = await hogar(variante);
    try {
      const enTablero = completares(h.pedir("GET", RUTAS.tablero).cuerpo).map((f) => clave(f.ocultos));
      const sinFecha = h.leer().tablero.proximos.sin_fecha.filter((x) => x.completar).map((x) => clave(x.completar));
      const ofrecidos = [...new Set([...enTablero, ...sinFecha])];
      const reg = h.pedir("GET", RUTAS.registro);
      assert.equal(reg.codigo, 200);
      const visible = desescapar(reg.cuerpo);
      for (const o of ofrecidos) {
        const [entidad, etiqueta] = o.split("|");
        assert.ok(visible.includes(`value="${etiqueta}"`) || visible.includes(`>${etiqueta}<`), `${variante}: «${etiqueta}» (${entidad}) no está en Tu registro`);
      }
    } finally { h.fin(); }
  }
});

test("el teléfono es de sólo lectura (D-4): sin botón, y cada «falta dato» que se completa dice «en la Mac»", async () => {
  const h = await hogar();
  try {
    const { tablero, modelo } = h.leer();
    for (const montos of [true, false]) {
      const tel = tableroCompacto(tablero, { montos });
      assert.doesNotMatch(tel, /<form|<button|class="completar"/, "ni un botón en el teléfono");
      const dicho = texto(tel);
      // El renglón agregado, sin enlace (sólo lectura): los nombra y dice «se completan en la Mac».
      const li = tel.match(/<li data-clase="sin-fecha">[\s\S]*?<\/li>/)[0];
      assert.doesNotMatch(li, /<a /);
      for (const etq of ["Familiar sint", "Nomina sint", "Beta sint"]) assert.ok(li.includes(etq), etq);
      assert.ok(texto(li).includes("se completan en Tu registro, en la Mac"), texto(li));
      // Y el detalle de cada uno, en el plegable, dice «complétalo en Tu registro, en la Mac».
      for (const etq of ["Familiar sint", "Nomina sint", "Beta sint"]) {
        const det = tel.match(new RegExp(`<li><b>${etq}</b>[\\s\\S]*?</li>`))[0];
        assert.ok(texto(det).includes(COMPLETALO_EN_LA_MAC), `${etq}: ${texto(det)}`);
      }
      assert.ok(dicho.includes(`la cuenta Ahorro sint no tiene «Saldo hoy»: ${COMPLETALO_EN_LA_MAC}`), "la meta dice qué le falta a su cuenta");
      assert.doesNotMatch(texto(renderPagos(modelo, { montos, arriba: tel })), A_LA_TERMINAL);
    }
  } finally { h.fin(); }
});

test("ninguna glosa ni pantalla manda a set-prestamo, set-tarjeta ni set-cuenta", async () => {
  const vocabularios = {
    MOTIVOS_DE_PAGOS, MOTIVOS_SIN_FECHA, MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_DE_UNION, MOTIVOS_DE_AHORRO,
    MOTIVOS_DE_HORIZONTE, MOTIVOS_DEL_TABLERO, GLOSAS_DE_REGISTRO, GLOSAS_DEL_JUICIO, GLOSAS_DEL_DESPACHO,
  };
  for (const [nombre, v] of Object.entries(vocabularios)) {
    for (const [motivo, glosa] of Object.entries(v)) assert.doesNotMatch(String(glosa), A_LA_TERMINAL, `${nombre}.${motivo}`);
  }
  // Las que nombró el informe, por su motivo (viven en el glosario de las celdas).
  for (const m of ["prestamo-sin-dia-de-pago", "tarjeta-sin-dia-de-pago", "sin-mensualidad-de-contrato", "marcada-sin-plazo", "minimo-no-declarado"]) {
    assert.match(glosaDeMotivo(m), /en Tu registro/, m);
  }
  const h = await hogar();
  try {
    const t = h.pedir("GET", RUTAS.tablero);
    const reg = h.pedir("GET", RUTAS.registro);
    const fichas = completares(t.cuerpo).map((f) => h.pedir("POST", f.action, f.ocultos).cuerpo);
    for (const p of [t.cuerpo, reg.cuerpo, ...fichas]) assert.doesNotMatch(texto(p), A_LA_TERMINAL);
  } finally { h.fin(); }
});

test("PP8: cada destino de Completar coincide con el juez de pasos PP3", () => {
  for (const c of Object.values(COMPLETAR_POR_MOTIVO)) {
    assert.equal(c.paso, pasoDePendiente({ clase: "dato", causa: "dato-por-confirmar", objeto: { entidad: c.entidad }, alcance: c.campo }, { lector_estados: true }));
  }
});

test("«Completar» es una lista CERRADA: el validador niega uno fuera de ella, y el motivo no presta su dato a otra cosa", async () => {
  assert.deepEqual(Object.keys(COMPLETAR_POR_MOTIVO).sort(), ["cuenta-sin-saldo", "minimo-no-declarado", "prestamo-sin-dia-de-pago", "tarjeta-sin-dia-de-pago"]);
  assert.deepEqual(completarDe("tarjeta", "Beta sint", "tarjeta-sin-dia-de-pago"), { entidad: "tarjeta", etiqueta: "Beta sint", campo: "pago" });
  assert.equal(completarDe("prestamo", "Beta sint", "tarjeta-sin-dia-de-pago"), null, "un préstamo no se completa con el dato de una tarjeta");
  assert.equal(completarDe("gasto_fijo", "Renta sint", "gasto-fijo-sin-dia"), null);
  assert.equal(completarDe("tarjeta", "", "tarjeta-sin-dia-de-pago"), null);
  const h = await hogar();
  try {
    const t = h.leer().tablero;
    assert.deepEqual(validarTableroHogar(t), []);
    const malo = structuredClone(t);
    malo.proximos.sin_fecha[0].completar = { entidad: "gasto_fijo", etiqueta: "Renta sint", campo: "dia_pago" };
    malo.metas.lista[0].completar = { entidad: "cuenta", etiqueta: "", campo: "saldo" };
    assert.deepEqual(validarTableroHogar(malo), ["proximos.sin_fecha[0].completar:fuera-de-vocabulario", "metas.lista[0].completar:fuera-de-vocabulario"]);
  } finally { h.fin(); }
});

// Recibo 0324: una tarjeta que vence en los próximos 7 días SIN pago mínimo (variante `sin-minimo`).
test("el mínimo que falta va DEBAJO del renglón con su «Completar»: la columna del monto lleva cifras, no la glosa", async () => {
  const h = await hogar("sin-minimo");
  try {
    const { tablero, modelo } = h.leer();
    const alfa = tablero.proximos.eventos.find((e) => e.clase === "limite" && e.etiqueta === "Alfa sint");
    assert.deepEqual([alfa.minimo.motivo, alfa.completar], ["minimo-no-declarado", { entidad: "tarjeta", etiqueta: "Alfa sint", campo: "pago_minimo" }]);
    assert.ok(alfa.minimo.glosa.endsWith(COMPLETALO), alfa.minimo.glosa);
    const html = h.pedir("GET", RUTAS.tablero).cuerpo;
    const li = html.match(/<li data-clase="limite">(?:(?!<\/li>)[\s\S])*Alfa sint[\s\S]*?<\/li>/)[0];
    const monto = li.match(/<span class="monto">([\s\S]*?)<\/span><span class="debajo">/);
    assert.ok(monto, "el hueco va en su propio renglón (`.debajo`), después del monto");
    assert.doesNotMatch(monto[1], /class="(sd|glosa|ghost)"/, "en la columna del monto no va el hueco ni su glosa");
    assert.match(li, /<span class="debajo"><b>mínimo<\/b> <span class="sd"><span class="ghost"/, "el hueco conserva su forma (§14-D regla 2)");
    assert.deepEqual(completares(li).map((f) => clave(f.ocultos)), ["tarjeta|Alfa sint|pago_minimo"]);
    const formulario = completares(li)[0];
    const paso = h.pedir("POST", formulario.action, formulario.ocultos);
    assert.equal(paso.codigo, 303);
    assert.match(paso.cabeceras.location, /^\/estados\?cuenta=[a-f0-9]+&de=todo$/);
    assert.ok(!paso.cabeceras.location.includes("Alfa"));

    assert.doesNotMatch(texto(li), /ops\/verificar|sh ops/, "la glosa no manda a la terminal");
    // El teléfono: la nota (en la Mac), sin botón.
    for (const montos of [true, false]) {
      const tel = tableroCompacto(tablero, { montos });
      const lt = tel.match(/<li data-clase="limite">(?:(?!<\/li>)[\s\S])*Alfa sint[\s\S]*?<\/li>/)[0];
      assert.doesNotMatch(lt, /<form|<button/);
      assert.ok(texto(lt).includes(COMPLETALO_EN_LA_MAC), texto(lt));
      assert.doesNotMatch(texto(renderPagos(modelo, { montos, arriba: tel })), /ops\/verificar\.sh\)/);
    }
  } finally { h.fin(); }
});
