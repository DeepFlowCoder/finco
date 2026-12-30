// The message box under «Tus tarjetas» (the captain's ask of FINC-369, part mensaje-y-subir). Intents:
//   · a line that starts with an amount is an expense and goes through `/anotar/linea`; a line left «por revisar» is a card;
//   · a closed catalog of function names opens the page; «cómo»/«dónde» plus a function answers with its name and a button;
//   · a clear question gets the «ask in Tu CFO on the Mac» notice in the Mac's window (on the phone it gets the exit notice and its own
//     «Preguntar», tested in tarjetas-cfo.test.mjs); anything else is sent nowhere and offers «Preguntar al CFO»;
//   · no model is involved, no route changes class, and whoever does not administer sees no clip;
//   · the box works with plain forms; the script only adds the destination line, from the server's own classifier.
// Every household is the invented one of tests/fixtures/tablero-hogar.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import vm from "node:vm";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { NOMBRE_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { conHogar, desescapar } from "../../tests/herramientas/board-household.mjs";
import { CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { clasificarMensaje, FUNCIONES_PARA_EL_NAVEGADOR, describirDestino, funcionDe, botonesDeFunciones } from "./app-local/mensaje.mjs";
import { JS_TARJETAS_CLIENTE } from "./app-local/tarjetas-cliente.mjs";
import { conSubidaDePdf } from "./app-local/tarjetas.mjs";
import { paginaTarjetas } from "./app-local/pantallas/tarjetas.mjs";
import { caraDelHogar } from "./hogar-pantalla.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";

const tipoDe = (t) => clasificarMensaje(t, FUNCIONES_PARA_EL_NAVEGADOR);

test("a line that starts with an amount is an expense; a function name opens it; «cómo»/«dónde» plus a function is a guide", () => {
  const esperado = [
    ["230 tacos amex", { tipo: "gasto" }], ["$95 cafe", { tipo: "gasto" }], ["2 pagos", { tipo: "gasto" }],
    ["plan", { tipo: "funcion", clave: "plan" }], ["Abrir «Tu semana»", { tipo: "funcion", clave: "semana" }], ["ver el tablero", { tipo: "funcion", clave: "tablero" }],
    ["ya lo pagué", { tipo: "funcion", clave: "pagos" }], ["estados de cuenta", { tipo: "funcion", clave: "estados" }],
    ["¿cómo subo un estado de cuenta?", { tipo: "guia", clave: "estados" }], ["dónde veo mis pagos", { tipo: "guia", clave: "pagos" }],
    ["cómo anoto un gasto", { tipo: "guia", clave: "anotar" }],
    ["¿cuánto gasté en agosto?", { tipo: "pregunta" }], ["cómo voy este mes", { tipo: "pregunta" }], ["puedo comprarme una laptop", { tipo: "pregunta" }],
    ["blablá", { tipo: "nada" }], ["tacos", { tipo: "nada" }], ["", { tipo: "vacio" }], ["   ", { tipo: "vacio" }],
  ];
  for (const [texto, tipo] of esperado) assert.deepEqual(tipoDe(texto), tipo, texto);
});

test("the catalog is closed: a word outside it never opens a page, and a function is matched whole, not inside another word", () => {
  for (const t of ["presupuestal", "planta", "estadística", "tablerito", "registrar"]) assert.deepEqual(tipoDe(t), { tipo: "nada" }, t);
  const claves = FUNCIONES_PARA_EL_NAVEGADOR.map((f) => f.clave);
  assert.deepEqual(claves, ["anotar", "pagos", "gasto", "plan", "estados", "registro", "semana", "tablero"]);
  assert.ok(FUNCIONES_PARA_EL_NAVEGADOR.map((f) => funcionDe(f.clave)).every((f) => f.ruta.startsWith("/") && f.como.length > 20), "each function has a page and one sentence to answer «cómo» with");
});

test("the destination line says where the text goes and in which household, before it is sent", () => {
  const h = "Hogar de Capitán sintético";
  assert.equal(describirDestino({ tipo: "gasto" }, "", h), "Se anota como gasto, provisional · Hogar de Capitán sintético");
  assert.equal(describirDestino({ tipo: "funcion" }, "Plan", h), "Abre «Plan» · no se envía nada · Hogar de Capitán sintético");
  assert.equal(describirDestino({ tipo: "guia" }, "Tu semana", h), "Te dice cómo usar «Tu semana» · no se envía nada · Hogar de Capitán sintético");
  assert.equal(describirDestino({ tipo: "pregunta" }, "", h), "Es una pregunta: se hace en «Tu CFO», en la Mac · no se envía nada · Hogar de Capitán sintético");
  assert.equal(describirDestino({ tipo: "pregunta" }, "", h, "te quedan 137 de 150 sobres este mes"),
    "Es una pregunta para tu CFO: sólo sale a Anthropic si pulsas «Preguntar» y gasta sobres (te quedan 137 de 150 sobres este mes) · «Enviar» no manda nada · Hogar de Capitán sintético");
  assert.equal(describirDestino({ tipo: "nada" }, "", h), "No sale de aquí: no es un gasto, una función ni una pregunta clara · Hogar de Capitán sintético");
});

test("an answer's «» names become buttons only when they are functions of the closed catalog, once each and in order", () => {
  assert.deepEqual(botonesDeFunciones("Abre «Plan» y luego «Ya lo pagué»; «plan» otra vez, y «Tu CFO» o «Cuenta inventada» no son funciones."),
    [{ nombre: "Plan", ruta: RUTAS.presupuesto }, { nombre: "Ya lo pagué", ruta: RUTAS.pagos }]);
  assert.deepEqual(botonesDeFunciones("Sin nombres entre comillas: plan y pagos."), []);
  assert.deepEqual(botonesDeFunciones(undefined), []);
});

/** Runs the served script against a minimal page and returns the nodes it touched. */
function correrScript({ valor = "", cfo, actualizar = false, conArchivo = true, sinCfo = false, nota: valorNota = "" } = {}) {
  const escuchas = new Map();
  const nodo = (extra = {}) => ({ addEventListener: (e, f) => escuchas.set(`${extra.id}:${e}`, f), ...extra });
  const texto = nodo({ id: "texto", value: valor });
  const form = nodo({ id: "form", action: "/tarjetas/mensaje" });
  const destino = nodo({ id: "destino", textContent: "" });
  const enviar = { textContent: "Enviar" };
  const preguntar = { hidden: true };
  const caja = { dataset: { funciones: JSON.stringify(FUNCIONES_PARA_EL_NAVEGADOR), hogar: "Hogar de Capitán sintético", ...(cfo ? { cfo } : {}), ...(sinCfo ? { sinCfo: "" } : {}), gasto: RUTAS.anotarLinea, mensaje: RUTAS.tarjetasMensaje },
    querySelector: (s) => ({ "form.tj-texto": form, "[data-caja-texto]": texto, "[data-caja-enviar]": enviar, "[data-caja-preguntar]": preguntar })[s] };
  const nota = { value: valorNota };
  let enviado = 0;
  const pdf = { files: conArchivo ? [{ name: "estado.pdf" }] : [], hasAttribute: (a) => a === "data-con-nota", form: { querySelector: () => nota, requestSubmit: () => { enviado += 1; } }, addEventListener: (e, f) => escuchas.set(`pdf:${e}`, f) };
  const documento = { querySelector: (s) => ({ "[data-caja]": caja, "[data-caja-destino]": destino, "[data-caja-texto]": texto, "[data-actualizar]": actualizar ? {} : null })[s] ?? null, querySelectorAll: (s) => (s === "input[name=nota]" ? [nota] : [pdf]) };
  let tic = null;
  let recargas = 0;
  let temporizadores = 0;
  vm.runInNewContext(JS_TARJETAS_CLIENTE, { document: documento, JSON, setInterval: (f) => { tic = f; temporizadores += 1; }, location: { reload: () => { recargas += 1; } } });
  const escribir = (v) => { texto.value = v; escuchas.get("texto:input")(); };
  const enviarForm = (submitter) => { let parado = false; escuchas.get("form:submit")({ submitter, preventDefault: () => { parado = true; } }); return parado; };
  return { tic: () => tic?.(), temporizadores: () => temporizadores, recargas: () => recargas, destino, form, enviar, preguntar, nota, escribir, enviarForm, elegirPdf: () => escuchas.get("pdf:change")(), enviados: () => enviado };
}

test("on the phone of whoever administers, the line under the box says a question leaves only on «Preguntar» and what is left", () => {
  const p = correrScript({ cfo: "te quedan 137 de 150 sobres este mes" });
  p.escribir("¿cuánto debo?");
  assert.equal(p.destino.textContent, "Es una pregunta para tu CFO: sólo sale a Anthropic si pulsas «Preguntar» y gasta sobres (te quedan 137 de 150 sobres este mes) · «Enviar» no manda nada · Hogar de Capitán sintético");
  assert.match(correrScript({ valor: "¿cuánto debo?" }).destino.textContent, /^Es una pregunta: se hace en «Tu CFO», en la Mac · no se envía nada/, "without the CFO the line is the old one");
});

test("the script shows the same line the server's classifier gives, sends an expense to /anotar/linea and offers the CFO button only for a line sent nowhere", () => {
  const p = correrScript();
  assert.equal(p.destino.textContent, "Escribe un gasto («230 tacos»), una función («plan») o una pregunta · Hogar de Capitán sintético");
  p.escribir("95 cafe");
  assert.equal(p.destino.textContent, "Se anota como gasto, provisional · Hogar de Capitán sintético");
  assert.equal(p.form.action, "/anotar/linea");
  assert.equal(p.enviar.textContent, "Anotar");
  p.escribir("plan");
  assert.equal(p.destino.textContent, "Abre «Plan» · no se envía nada · Hogar de Capitán sintético");
  assert.equal(p.form.action, "/tarjetas/mensaje");
  assert.equal(p.preguntar.hidden, true);
  p.escribir("blablá");
  assert.equal(p.preguntar.hidden, false, "«Preguntar al CFO» appears as a separate button");
  assert.equal(p.enviarForm(), true, "a line sent nowhere is not submitted");
  p.escribir("¿cuánto gasté?");
  assert.equal(p.enviarForm(), false, "a clear question is answered by the server's notice");
});

test("with the CFO on the phone, «Preguntar al CFO» is also offered for a function or a guide, and its own press is never cancelled", () => {
  const p = correrScript({ cfo: "te quedan 137 de 150 sobres este mes" });
  for (const linea of ["plan", "¿cómo anoto un gasto?", "blablá"]) {
    p.escribir(linea);
    assert.equal(p.preguntar.hidden, false, `${linea}: the explicit ask button shows`);
    assert.equal(p.preguntar.formAction, RUTAS.tarjetasMensaje, `${linea}: it always posts to the box's own route`);
    assert.equal(p.enviarForm(p.preguntar), false, `${linea}: pressing «Preguntar al CFO» submits`);
  }
  p.escribir("95 cafe");
  assert.equal(p.preguntar.hidden, true, "an expense is never offered as a question");
  const sin = correrScript();
  sin.escribir("plan");
  assert.equal(sin.preguntar.hidden, true, "without the CFO a function has no ask button");
});

test("a phone that cannot ask never shows «Preguntar al CFO», not even for a line sent nowhere", () => {
  const p = correrScript({ sinCfo: true });
  p.escribir("blablá");
  assert.equal(p.preguntar.hidden, true);
  const mac = correrScript();
  mac.escribir("blablá");
  assert.equal(mac.preguntar.hidden, false, "the Mac's box keeps the button");
});

test("a page that waits for the CFO reloads itself only with an empty box and no chosen file, so a draft is never lost", () => {
  const limpia = correrScript({ actualizar: true, conArchivo: false });
  limpia.tic();
  assert.equal(limpia.recargas(), 1);
  const conBorrador = correrScript({ actualizar: true, conArchivo: false, valor: "230 tac" });
  conBorrador.tic();
  assert.equal(conBorrador.recargas(), 0, "typed text stops the reload");
  const conPdf = correrScript({ actualizar: true });
  conPdf.tic();
  assert.equal(conPdf.recargas(), 0, "a chosen PDF stops the reload");
  assert.equal(correrScript({ actualizar: true, conArchivo: false, nota: "estado de julio" }).tic() ?? 0, 0);
  const conNota = correrScript({ actualizar: true, conArchivo: false, nota: "estado de julio" });
  conNota.tic();
  assert.equal(conNota.recargas(), 0, "a PDF note typed before choosing the file stops the reload");
  assert.equal(correrScript({ conArchivo: false }).temporizadores(), 0, "a page with no pending card installs no timer");
  assert.equal(limpia.temporizadores(), 1);
});

test("choosing a PDF sends it at once, with what was typed in the box as its note", () => {
  const p = correrScript({ valor: "estado de septiembre, por si falta" });
  p.elegirPdf();
  assert.equal(p.nota.value, "estado de septiembre, por si falta");
  assert.equal(p.enviados(), 1);
});

test("the box answers without a model: an expense is handed on to /anotar/linea, a function opens by a redirect", async () => {
  await conHogar(({ app }) => {
    const llamadas = [];
    const p = app({ quien: "titular:mac", ejecutar: (...a) => { llamadas.push(a); throw new Error("no child process may run for a message"); } });
    const gasto = p("POST", RUTAS.tarjetasMensaje, { texto: "230 tacos amex", desde: "tarjetas" });
    assert.equal(gasto.codigo, 307, "307 keeps the POST and its body for /anotar/linea");
    assert.equal(gasto.cabeceras.location, RUTAS.anotarLinea);
    const plan = p("POST", RUTAS.tarjetasMensaje, { texto: "plan" });
    assert.equal(plan.codigo, 303);
    assert.equal(plan.cabeceras.location, RUTAS.presupuesto);
    const semana = p("POST", RUTAS.tarjetasMensaje, { texto: "abrir tu semana" });
    assert.equal(semana.cabeceras.location, RUTAS.semana);
    assert.deepEqual(llamadas, []);
  });
});

test("a line the box cannot save whole arrives as a card with «Completar» and «Descartar»; dropping it removes the card", async () => {
  await conHogar(({ app }) => {
    const p = app({ quien: "titular:mac" });
    const r = p("POST", RUTAS.anotarLinea, { texto: "95 cafe", desde: "tarjetas" });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.match(r.cuerpo, /data-tarjeta="linea\|\d+"/);
    assert.match(r.cuerpo, /«95 cafe» quedó por revisar/);
    assert.match(r.cuerpo, /No cuenta hasta que la completes/);
    const formas = [...r.cuerpo.matchAll(/<form class="pd-acto" method="post" action="(\/anotar\/linea\/[a-z]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ ruta: m[1], id: /name="id" value="(\d+)"/.exec(m[2])[1], desde: /name="desde" value="([^"]+)"/.exec(m[2])?.[1], texto: />([^<]+)<\/button>/.exec(m[2])[1] }));
    assert.deepEqual(formas.map((f) => [f.ruta, f.texto, f.desde]), [[RUTAS.anotarLineaDescartar, "Descartar", "tarjetas"], [RUTAS.anotarLineaCompletar, "Completar", "tarjetas"]]);
    const fuera = p("POST", RUTAS.anotarLineaDescartar, { id: formas[0].id, desde: "tarjetas" });
    assert.equal(fuera.codigo, 200);
    assert.doesNotMatch(fuera.cuerpo, /quedó por revisar/);
    assert.match(fuera.cuerpo, /Línea descartada/);
  });
});

test("an expense read whole is written as provisional and the answer comes back to the cards, saying what was noted", async () => {
  await conHogar(({ app }) => {
    const r = app({ quien: "titular:mac" })("POST", RUTAS.anotarLinea, { texto: "230 tacos efectivo", desde: "tarjetas" });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.match(r.cuerpo, /<div class="acuse" role="status">Gasto anotado como provisional\. · \$230 · tacos · Efectivo · hoy<\/div>/);
    assert.match(r.cuerpo, /<title>Tus tarjetas<\/title>/, "the answer is drawn on «Tus tarjetas», not on «Anota un gasto»");
    assert.doesNotMatch(r.cuerpo, /quedó por revisar/);
  });
});

test("a guide names the function, answers in one sentence and gives a button; no model, nothing written", async () => {
  await conHogar(({ app }) => {
    const r = app({ quien: "titular:mac" })("POST", RUTAS.tarjetasMensaje, { texto: "¿cómo subo un estado de cuenta?" });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /data-respuesta="guia"/);
    assert.match(r.cuerpo, /<h2 class="tj-titulo">«Tus estados de cuenta»<\/h2>/);
    assert.match(r.cuerpo, /Mandas el PDF con el clip de la caja/);
    assert.match(r.cuerpo, new RegExp(`<a class="k-boton is-filled" href="${RUTAS.estados}">Abrir «Tus estados de cuenta»</a>`));
  });
});

test("a clear question gets the notice that questions are asked in «Tu CFO» on the Mac; on the phone there is no link to it", async () => {
  await conHogar(({ app }) => {
    const enMac = app({ quien: "titular:mac" })("POST", RUTAS.tarjetasMensaje, { texto: "¿cuánto me queda este mes?" });
    assert.match(enMac.cuerpo, /data-respuesta="pregunta"/);
    assert.match(enMac.cuerpo, /Las preguntas se hacen en «Tu CFO», en la Mac/);
    assert.match(enMac.cuerpo, /no se envió nada a ningún modelo/);
    assert.match(enMac.cuerpo, new RegExp(`href="${RUTAS.cfo}">Abrir «Tu CFO»`));
    // The phone's own notice needs its role and the audit trail; here the door gave neither, so nothing is offered and nothing leaves.
    const enTelefono = app({ via: "hogar" })("POST", RUTAS.tarjetasMensaje, { texto: "¿cuánto me queda este mes?" });
    assert.doesNotMatch(enTelefono.cuerpo, /Abrir «Tu CFO»|action="\/semana\/preguntar"/);
    assert.match(enTelefono.cuerpo, /no se envió nada a ningún modelo/);
  });
});

test("a line that is not an expense, a function or a clear question is sent nowhere and offers «Preguntar al CFO» as its own button", async () => {
  await conHogar(({ app }) => {
    const p = app({ quien: "titular:mac" });
    const r = p("POST", RUTAS.tarjetasMensaje, { texto: "blablá" });
    assert.match(r.cuerpo, /data-respuesta="nada"/);
    assert.match(r.cuerpo, /No se envió a ningún lado/);
    const f = /<form class="pd-acto" method="post" action="\/tarjetas\/mensaje">([\s\S]*?)<\/form>/.exec(r.cuerpo);
    assert.ok(f, "the separate button is a form of its own");
    assert.match(f[1], /name="texto" value="blablá"/);
    assert.match(f[1], /name="accion" value="preguntar"/);
    assert.match(f[1], />Preguntar al CFO<\/button>/);
    const preguntada = p("POST", RUTAS.tarjetasMensaje, { texto: "blablá", accion: "preguntar" });
    assert.match(preguntada.cuerpo, /data-respuesta="pregunta"/);
    assert.match(preguntada.cuerpo, /Las preguntas se hacen en «Tu CFO», en la Mac/);
    const vacia = p("POST", RUTAS.tarjetasMensaje, { texto: "  " });
    assert.match(vacia.cuerpo, /Escribe un gasto, una función o una pregunta/);
  });
});

test("the box is on the page for everyone, with plain forms and the one script; only whoever administers has the clip", async () => {
  await conHogar(({ app }) => {
    const html = app({ quien: "titular:mac" })("GET", RUTAS.tarjetas, {}, { vista: "lista" }).cuerpo;
    assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), [`<script src="${RUTAS.tarjetasJs}" defer>`]);
    assert.match(html, new RegExp(`<form class="tj-clip" method="post" action="${RUTAS.estadosRecibirGuardar}\\?desde=tarjetas" enctype="multipart/form-data">`));
    assert.match(html, new RegExp(`<form class="tj-texto" method="post" action="${RUTAS.tarjetasMensaje}">`));
    assert.match(html, /<p class="tj-destino" data-caja-destino>Escribe un gasto \(«230 tacos»\), una función \(«plan»\) o una pregunta · Tu hogar<\/p>/);
    assert.match(html, /name="pdf" accept="application\/pdf,\.pdf" multiple required/);
    assert.match(html, /<input type="text" name="nota" maxlength="500"/);
    assert.match(desescapar(/data-funciones="([^"]*)"/.exec(html)[1]), /"clave":"estados","nombre":"Tus estados de cuenta"/);
    const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja sintética", rol }];
    for (const rol of ["escritura", "lectura"]) {
      const clase = (m, r, c) => ({ ok: juzgarPermisoHogar({ login: "pareja@ejemplo.invalid", metodo: m, ruta: r, cuerpo: c }, personas(rol)).ok, clase: claseDeRuta(m, r, c) });
      const cara = caraDelHogar(html, { persona: { nombre: "Pareja sintética", rol }, clase });
      assert.doesNotMatch(cara, /class="tj-clip"/, `${rol}: no clip`);
      assert.doesNotMatch(cara, /name="pdf"/, `${rol}: no file input anywhere, not even on a card`);
      assert.match(cara, /class="tj-texto"/, `${rol}: the text box stays`);
    }
  });
});

test("no route changes class: the PDF reception stays solo-capitan, simulating and incorporating stay solo-mac; the box's own routes are reads", () => {
  assert.equal(claseDeRuta("POST", RUTAS.estadosRecibirGuardar, {}), "solo-capitan");
  for (const r of [RUTAS.estadosSimular, RUTAS.estadosGuardar, RUTAS.estadosOcrSimular, RUTAS.estadosOcrGuardar]) assert.equal(claseDeRuta("POST", r, {}), "solo-mac", r);
  assert.equal(claseDeRuta("POST", RUTAS.anotarLinea, {}), "cotidiana");
  assert.equal(claseDeRuta("POST", RUTAS.tarjetasMensaje, {}), "lectura");
  assert.equal(claseDeRuta("GET", RUTAS.tarjetasJs, {}), "lectura");
});

test("a card that asks for a statement offers «Subir el PDF», which sends the PDF through the same reception as the clip", () => {
  const cobertura = { id: "cobertura|estados", fuente: "asunto", etiqueta: "Te espera", titulo: "Falta el estado de Beta sint de septiembre", juez: "Cobertura de estados", detalle: "d",
    acciones: [{ tipo: "ir", texto: "Abrir tus estados de cuenta", href: RUTAS.estados, guarda: RUTAS.estadosRecibirGuardar }], espera: { estado: "hogar", persona: null } };
  const otra = { ...cobertura, id: "agenda|x", acciones: [{ tipo: "ir", texto: "Abrir el tablero", href: RUTAS.tablero }] };
  const [conSubida, sinSubida] = [cobertura, otra].map(conSubidaDePdf);
  assert.deepEqual(conSubida.acciones.map((a) => a.texto), ["Subir el PDF", "Abrir tus estados de cuenta"]);
  assert.deepEqual(sinSubida.acciones.map((a) => a.texto), ["Abrir el tablero"], "only a matter that asks for statements gets the button");
  const html = paginaTarjetas({ pagina: "tarjetas", acuse: null, huecos: [], tarjetas: { hogar: "Tu hogar", rol: "capitan", vista: "lista", indice: 0, abiertas: [conSubida], hechas: [], verHechas: false, simulacion: null, carril: "esperan", conteos: { esperan: 1, ratos: 0 }, saltadas: 0 } });
  const [, accion, dentro] = /<form class="pd-subir" method="post" action="([^"]+)" enctype="multipart\/form-data">([\s\S]*?)<\/form>/.exec(html);
  assert.equal(accion, `${RUTAS.estadosRecibirGuardar}?desde=tarjetas`);
  assert.match(dentro, /type="file" name="pdf"/);
  assert.match(dentro, /<button class="k-boton is-filled" type="submit">Subir el PDF<\/button>/, "the filled button is the card's own answer");
  assert.match(html, /<a class="k-action" href="\/estados" data-guarda="\/estados\/recibir">Abrir tus estados de cuenta<\/a>/, "the usual door stays as the quieter link");
});

test("through the phone's door a partner who may write sends a line and gets the script; one who only reads is refused the write", async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "fc-mensaje-puerta-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, ""), variante: "completo" });
  const ahora = new Date(`${HOY}T18:00:00Z`);
  const PAREJA = "pareja@ejemplo.invalid";
  const entrar = async (rol) => {
    guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }]);
    abrirEnrolamiento(config.dir, "pareja", "CODIGO-SINT", ahora);
    const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login: PAREJA }) });
    const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
    const e = await manejador({ metodo: "POST", ruta: "/entrar", consulta: {}, cuerpo: { codigo: "CODIGO-SINT" }, remoto: "127.0.0.1", cabeceras });
    cabeceras.cookie = e.cabeceras["set-cookie"].split(";")[0];
    return (metodo, ruta, cuerpo = {}) => manejador({ metodo, ruta, consulta: {}, cuerpo, remoto: "127.0.0.1", cabeceras });
  };
  const escribe = await entrar("escritura");
  const gasto = await escribe("POST", RUTAS.tarjetasMensaje, { texto: "230 tacos efectivo", desde: "tarjetas" });
  assert.equal(gasto.codigo, 307);
  assert.equal(gasto.cabeceras.location, RUTAS.anotarLinea);
  const anotado = await escribe("POST", RUTAS.anotarLinea, { texto: "230 tacos efectivo", desde: "tarjetas" });
  assert.equal(anotado.codigo, 200, anotado.cuerpo.slice(0, 200));
  assert.match(anotado.cuerpo, /Gasto anotado como provisional/);
  const js = await escribe("GET", RUTAS.tarjetasJs);
  assert.equal(js.codigo, 200);
  assert.match(js.tipo, /javascript/);
  const lee = await entrar("lectura");
  const respuesta = await lee("POST", RUTAS.tarjetasMensaje, { texto: "plan" });
  assert.equal(respuesta.codigo, 303, "reading the answer of the box is allowed to a reader");
  const negado = await lee("POST", RUTAS.anotarLinea, { texto: "230 tacos efectivo", desde: "tarjetas" });
  assert.equal(negado.codigo, 403, "the write the 307 hands on to is judged by its own class");
});
