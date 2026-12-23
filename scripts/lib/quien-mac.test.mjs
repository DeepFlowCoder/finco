// «¿Quién eres?» en la Mac (recibo 0396): el juez PURO, la cara y la puerta propia de I2.
// Personas SINTÉTICAS: ningún login ni nombre real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eleccionesDeLaMac, juzgarQuienMac, permisoEnLaMac, quienDeLaMac, RUTA_QUIEN, MOTIVOS_DE_QUIEN } from "./app-local/quien-mac.mjs";
import { paginaQuienEres, caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { pagina, botonApagar } from "./app-local/pantallas/marco.mjs";
import { RUTAS, PASO_CONFIRMAR_UN_DATO } from "./app-local/contrato.mjs";
import { puertaDePersona } from "./puesta-a-punto.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";

const CAPITAN = { login: "capitan@sintetico.example", persona: "titular", nombre: "Capitán Sintético", rol: "capitan" };
const pareja = (rol = "escritura") => ({ login: "pareja@sintetico.example", persona: "pareja", nombre: "Pareja Sintética", rol });
const lista = (rol) => eleccionesDeLaMac([CAPITAN, pareja(rol)]);
const como = (persona, peticion, rol = "escritura") => juzgarQuienMac({ elegida: persona, ...peticion }, lista(rol));

test("Q1 · sin la pareja en la lista no hay nada que elegir: la app de siempre (sin persona, `titular:mac` por defecto)", () => {
  assert.equal(eleccionesDeLaMac([]), null);
  assert.equal(eleccionesDeLaMac([CAPITAN]), null);
  assert.deepEqual(juzgarQuienMac({ metodo: "POST", ruta: RUTAS.apagar }, null), { accion: "despachar", persona: null });
});

test("Q2 · con la pareja, se elige entre las personas de P1 (sin logins); el capitán está aunque la lista no lo traiga", () => {
  const e = lista("escritura");
  assert.deepEqual(e.map((p) => p.persona), ["titular", "pareja"]);
  assert.ok(e.every((p) => !("login" in p)), "la elección no lleva el login");
  assert.deepEqual(eleccionesDeLaMac([pareja()]).map((p) => p.persona), ["titular", "pareja"]);
});

test("Q3 · lista ILEGIBLE o inválida: se sigue preguntando y sólo aparece el capitán (la pareja no se atribuye a otro)", () => {
  for (const rota of [null, [pareja(), pareja()], [{ ...pareja(), rol: "capitan" }], "x"]) {
    const e = eleccionesDeLaMac(rota);
    assert.deepEqual(e.map((p) => p.persona), ["titular"]);
    assert.equal(juzgarQuienMac({ metodo: "GET", ruta: RUTA_QUIEN }, e).aviso, "lista-ilegible");
    assert.equal(juzgarQuienMac({ metodo: "GET", ruta: RUTAS.tablero, elegida: "pareja" }, e).accion, "redirigir");
  }
});

test("Q4 · sin persona elegida nada se dibuja ni se escribe: GET ⇒ 303 a /quien con su destino; POST ⇒ 403 sin-persona", () => {
  assert.deepEqual(como(null, { metodo: "GET", ruta: RUTAS.tablero }), { accion: "redirigir", location: `${RUTA_QUIEN}?ruta=${encodeURIComponent(RUTAS.tablero)}` });
  assert.equal(como(null, { metodo: "GET", ruta: RUTAS.gasto }).location, `${RUTA_QUIEN}?ruta=${encodeURIComponent(RUTAS.tablero)}`, "un destino fuera de la lista de entrada cae al tablero");
  assert.deepEqual(como(null, { metodo: "POST", ruta: RUTAS.semanaGuardar }), { accion: "negar", codigo: 403, motivo: "sin-persona" });
});

test("Q5 · elegir: sólo una persona de la lista; el destino sólo de RUTAS_DE_ENTRADA", () => {
  const ok = como(null, { metodo: "POST", ruta: RUTA_QUIEN, cuerpo: { persona: "pareja", ruta: RUTAS.portada } });
  assert.equal(ok.accion, "elegir");
  assert.equal(ok.persona.persona, "pareja");
  assert.equal(ok.location, RUTAS.portada);
  assert.equal(como(null, { metodo: "POST", ruta: RUTA_QUIEN, cuerpo: { persona: "pareja", ruta: PASO_CONFIRMAR_UN_DATO } }).location, PASO_CONFIRMAR_UN_DATO, "el paso de Tu registro, con su ancla, es destino de entrada");
  // El recorrido real de `ops/huecos.sh abrir`: el GET a `/registro` llega sin ancla y sin persona.
  assert.deepEqual(como(null, { metodo: "GET", ruta: RUTAS.registro }), { accion: "redirigir", location: `${RUTA_QUIEN}?ruta=${encodeURIComponent(PASO_CONFIRMAR_UN_DATO)}` }, "sin persona, el atajo al paso sobrevive a «¿Quién eres?»");
  assert.equal(como(null, { metodo: "POST", ruta: RUTA_QUIEN, cuerpo: { persona: "pareja", ruta: "https://evil.example" } }).location, RUTAS.tablero);
  for (const persona of ["", "otra", "titular:mac", "__proto__"]) {
    assert.deepEqual(como(null, { metodo: "POST", ruta: RUTA_QUIEN, cuerpo: { persona } }), { accion: "negar", codigo: 403, motivo: "persona-desconocida" });
  }
  assert.equal(como(null, { metodo: "GET", ruta: RUTA_QUIEN, consulta: { ruta: RUTAS.portada } }).destino, RUTAS.portada);
});

test("Q6 · la pareja con escritura: lectura y lo cotidiano sí; lo irreversible (quitar, apagar, propuestas) ⇒ 403 rol-sin-permiso", () => {
  const quitar = { metodo: "POST", ruta: RUTAS.registroBajaGuardar, cuerpo: { accion: "quitar" } };
  assert.deepEqual(como("pareja", quitar), { accion: "negar", codigo: 403, motivo: "rol-sin-permiso" });
  assert.deepEqual(como("pareja", { metodo: "POST", ruta: RUTAS.apagar }), { accion: "negar", codigo: 403, motivo: "rol-sin-permiso" });
  assert.equal(como("pareja", { metodo: "POST", ruta: RUTAS.registroBajaGuardar, cuerpo: { accion: "retirar" } }).accion, "despachar");
  assert.equal(como("pareja", { metodo: "POST", ruta: RUTAS.semanaGuardar }).accion, "despachar");
  assert.equal(como("pareja", { metodo: "GET", ruta: RUTAS.historial }).accion, "despachar");
  // Una baja sin acción cerrada no tiene clase: se niega, nombrada.
  assert.deepEqual(como("pareja", { metodo: "POST", ruta: RUTAS.registroBajaGuardar, cuerpo: {} }), { accion: "negar", codigo: 403, motivo: "ruta-sin-clase" });
});

test("Q7 · on the Mac `solo-mac` stays the captain's (H8) but for «Ocultar montos»: the partner ⇒ 403 elsewhere; the captain keeps EVERYTHING", () => {
  const soloMac = Object.entries(CLASES_POR_RUTA).filter(([, c]) => c === "solo-mac").map(([k]) => k.split(" "))
    .filter(([metodo, ruta]) => !(metodo === "POST" && ruta === RUTAS.montos));
  assert.ok(soloMac.length > 0);
  for (const [metodo, ruta] of soloMac) {
    assert.equal(como("pareja", { metodo, ruta }).accion, "negar", `${metodo} ${ruta}`);
    assert.equal(como("titular", { metodo, ruta }).accion, "despachar", `${metodo} ${ruta}`);
  }
  // The captain's choice on the review of «Ocultar montos»: anyone at the Mac may hide or show the amounts, in either role.
  for (const rol of ["escritura", "lectura"]) {
    for (const ocultar of ["1", "0"]) assert.equal(como("pareja", { metodo: "POST", ruta: RUTAS.montos, cuerpo: { ocultar } }, rol).accion, "despachar", `${rol} ${ocultar}`);
  }
  assert.equal(como("titular", { metodo: "POST", ruta: RUTAS.registroBajaGuardar, cuerpo: { accion: "quitar" } }).accion, "despachar");
  assert.equal(como("titular", { metodo: "POST", ruta: RUTAS.apagar }).accion, "despachar");
});

test("Q8 · la pareja en lectura: sólo lectura; el rol se relee de la lista (degradar o retirar manda sobre la sesión viva)", () => {
  assert.equal(como("pareja", { metodo: "POST", ruta: RUTAS.semanaGuardar }, "lectura").motivo, "rol-sin-permiso");
  assert.equal(como("pareja", { metodo: "GET", ruta: RUTAS.tablero }, "lectura").accion, "despachar");
  // Retirada de la lista: su sesión vuelve a preguntar; ya no hay pareja ⇒ la app de siempre no la deja escribir como ella.
  assert.equal(juzgarQuienMac({ elegida: "pareja", metodo: "GET", ruta: RUTAS.tablero }, eleccionesDeLaMac([{ ...pareja(), persona: "pareja", rol: "lectura" }])).accion, "despachar");
  const sinElla = eleccionesDeLaMac([CAPITAN]);
  assert.equal(sinElla, null);
});

test("Q9 · la identidad del acto sale de la persona elegida: `<persona>:mac`", () => {
  assert.equal(quienDeLaMac({ persona: "pareja" }), "pareja:mac");
  assert.equal(quienDeLaMac({ persona: "titular" }), "titular:mac");
  assert.equal(permisoEnLaMac({ rol: "escritura" }, "POST", "/no-existe", {}).ok, false);
});

test("Q10 · «¿Quién eres?»: un formulario EXACTO por persona, nombres escapados, sin logins ni contraseña", () => {
  const e = eleccionesDeLaMac([CAPITAN, { ...pareja(), nombre: "<b>P</b>" }]);
  const html = paginaQuienEres({ elecciones: e, destino: RUTAS.tablero });
  assert.equal([...html.matchAll(/<form method="post" action="\/quien">/g)].length, 2);
  assert.match(html, /name="persona" value="pareja"/);
  assert.match(html, /&lt;b&gt;P&lt;\/b&gt;/);
  assert.doesNotMatch(html, /sintetico\.example|type="password"/);
  assert.match(paginaQuienEres({ elecciones: e.slice(0, 1), destino: RUTAS.tablero, motivo: "lista-ilegible" }), new RegExp(MOTIVOS_DE_QUIEN["lista-ilegible"].slice(0, 30)));
});

test("Q11 · la cara: «Estás como · Cambiar» para los dos; a la pareja se le quitan los botones que el servidor negaría", () => {
  const html = pagina({ titulo: "t", encabezado: "t", cuerpo: `${botonApagar()}<form method="post" action="${RUTAS.semanaSimular}"><button>c</button></form><a href="${RUTAS.corregir}">corregir</a>` });
  const [cap, par] = lista("escritura");
  const deCapitan = caraEnLaMac(html, cap);
  assert.match(deCapitan, /Estás como: <b>Capitán Sintético<\/b>.*href="\/quien">Cambiar/);
  assert.match(deCapitan, new RegExp(`action="${RUTAS.apagar}"`), "el capitán conserva apagar");
  const deElla = caraEnLaMac(html, par);
  assert.match(deElla, /Estás como: <b>Pareja Sintética<\/b>/);
  assert.doesNotMatch(deElla, new RegExp(`action="${RUTAS.apagar}"`));
  assert.doesNotMatch(deElla, new RegExp(`href="${RUTAS.corregir}"`), "lo solo-mac no se ofrece");
  assert.match(deElla, new RegExp(`action="${RUTAS.semanaSimular}"`), "lo cotidiano sigue");
  assert.match(deElla, /lo que sólo hace el capitán/);
  assert.doesNotMatch(deElla, />Salir<|se hace en la Mac/, "en la Mac no hay salida ni «en la Mac»");
});

test("Q12 · I2: la puerta propia es la persona del libro con el MISMO nombre (identidad), exacta y única, o nada", () => {
  assert.equal(puertaDePersona("Pareja Sintética", ["Capitán Sintético", "pareja  sintética"]), "persona-2");
  assert.equal(puertaDePersona("Pareja", ["Pareja Sintética"]), null, "lo parcial no se adivina");
  assert.equal(puertaDePersona("Pareja Sintética", ["Pareja Sintética", "pareja sintética"]), null, "dos coincidencias no eligen");
  assert.equal(puertaDePersona("", ["x"]), null);
});
