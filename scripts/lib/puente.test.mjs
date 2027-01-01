// tanda: lenta
// Intent: the bridge between the administrator's own household and the shared book of their parents on the same Mac
// (FC-Entry 153, approved with its field list before code). Two invented installations, each with its own copy of the code
// (tests/herramientas/puente-dos-hogares.mjs); the own household's app is driven through its dispatcher and the other one is
// reached only through its own command, as on a Mac. What each test owns:
//   · «Para mis padres»: one tap saves the expense there with the closed fields, the payer and «visto en el banco»; here the
//     row counts only the administrator's share; a cut-off tap repeated saves it once; the bank's text never crosses;
//   · «Lo hizo mi hermano»: only the chosen sibling's share, so the row counts nothing here;
//   · «¿Es su pago?»: «Sí» notes or confirms the sibling's payment there and the transfer leaves income here; another
//     amount offers no «Sí»; «No es su pago» sends nothing;
//   · the way back: «Por cobrar» per sibling and «Por pagar» in the agenda, a gap (never a zero) when the parents' household
//     is closed, and that closed household's refusal in words with nothing written on either side;
//   · «Tu parte cambió»: a sent expense the book put in doubt counts whole again only after «Actualizar»;
//   · the phone's «Pagos y deuda» reads the book only when the door's one account is the administrator's, and the board
//     the door opens on lists no sibling under «Próximos 7 días»;
//   · «¿Es su pago?» on a transfer older than 60 days (the captain's choice): no card, and its tap sends nothing; a «Sí» cut
//     short before then keeps its card, even with nothing else for the bridge, and the same tap finishes it once;
//   · the board's «Con tus hermanos» (the app's «Tablero», on the Mac and the phone, and the board the phone's door opens on):
//     each sibling for the administrator, nothing for the partner, and a gap (never a zero) when the parents' household is closed;
//   · an administrator whose account is not the book's: the refusal in words, no sibling's name or position;
//   · only the administrator: the partner's page never runs the other installation and the taps refuse them;
//   · the child gets four variables and answers only to a pipe.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { armarDosHogares, FILAS_DEL_PUENTE, LOGIN_ADMIN, MARCA_DEL_BANCO, PERSONAS_PROPIO, REMITENTE } from "../../tests/herramientas/puente-dos-hogares.mjs";
import { HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { desescapar } from "../../tests/herramientas/board-household.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerVistaDelPuente } from "./puente-cliente.mjs";
import { palabrasDelPuente } from "./puente-contrato.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";
import { leerPuente } from "./puente-disco.mjs";
import { composicionDelLedger } from "./presupuesto-disco.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { renderPagos } from "./pagos-pantalla.mjs";
import { leerModeloAsesor } from "./asesor/disco.mjs";
import { manejarPagos, RUTAS_PAGOS } from "./pagos-app.mjs";
import { leerTableroConPuente } from "./tablero-hogar-disco.mjs";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES } from "./hogar-unidad.mjs";

// The four variables the approved contract lets the other installation's command receive (FC-Entry 153).
const ENTORNO_APROBADO = ["PATH", "HOME", "LANG", "TZ"];
const bases = [];
after(() => { for (const b of bases) rmSync(b, { recursive: true, force: true }); });

/**
 * Both installations, the own app's dispatcher for a person, and every call the bridge made to the other installation. The
 * recorder keeps what the child was given (argv, environment, input) and runs it with this test's own lock folder, so the
 * suite never touches the Mac's.
 */
async function dosHogares() {
  const base = mkdtempSync(join(tmpdir(), "fc-puente-"));
  bases.push(base);
  const h = await armarDosHogares(base);
  const candados = join(base, "candados");
  mkdirSync(candados, { mode: 0o700 });
  const llamadas = [];
  const respuestaPerdida = new Set();
  const ejecutar = async (archivo, args, opciones, correr) => {
    llamadas.push({ acto: args[1], args, env: opciones.env, input: opciones.input });
    const r = await correr(archivo, args, { ...opciones, env: { ...opciones.env, FC_CANDADOS_RAIZ: candados } });
    // A tap cut off after the other side saved: it did its work and the answer never arrived.
    if (respuestaPerdida.delete(args[1])) return { error: new Error("sin respuesta"), stdout: "" };
    return r;
  };
  const puente = { raiz: h.propio, ruta: h.lista, ejecutar };
  const rutas = {
    db: join(h.propio, "data", "base_datos", "ledger.sqlite"), local: join(h.propio, "data", "categorizacion-local.json"),
    store: join(h.propio, "data", "reclasificaciones.json"), etiquetas: join(h.propio, "data", "etiquetas.json"),
    sesion: join(h.propio, "data", "sesion.json"), taxonomia: join(h.propio, "taxonomy.json"),
  };
  const contexto = (quien = "titular:mac") => ({ rutas, raiz: h.propio, bitacora: join(base, "asesor"), hoy: HOY, quien, apagar() {}, puente });
  const app = (quien = "titular:mac") => async (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx: contexto(quien) });
  const libro = async (actor = { persona: "titular", via: "mac" }) => {
    const D = await import(pathToFileURL(join(h.padres, "scripts", "lib", "libro-disco.mjs")).href);
    return D.leerLibro(D.contextoDelHogar(h.padres), actor);
  };
  const enElLibro = async (actor, acto) => {
    const D = await import(pathToFileURL(join(h.padres, "scripts", "lib", "libro-disco.mjs")).href);
    const ctx = D.contextoDelHogar(h.padres);
    const s = D.simular(ctx, actor, acto);
    assert.equal(s.ok, true, `${acto.acto}: ${s.motivo}`);
    assert.equal(D.aplicar(ctx, actor, acto, s.token, "2026-10-02T18:00:00Z").ok, true, acto.acto);
  };
  const registro = () => { const db = abrirLedgerLectura(rutas.db); try { return leerPuente(db); } finally { db.close(); } };
  const fila = (hash) => {
    const db = abrirLedgerLectura(rutas.db);
    try { return composicionDelLedger(db, { raiz: h.propio, hoy: HOY }).filas.find((f) => f.linea_hash === hash); } finally { db.close(); }
  };
  // The row as the CFO's tools read it: the saved categorization by statement transaction, never composed again.
  const delCfo = (hash) => {
    const db = abrirLedgerLectura(rutas.db);
    let id;
    try { id = db.prepare("SELECT id FROM transaccion WHERE linea_hash = ?").get(hash).id; } finally { db.close(); }
    return leerModeloAsesor({ dbPath: rutas.db, hoy: HOY }).filas.find((f) => f.id === id);
  };
  // The phone's board door after its session said yes; `para` is the one tailnet account the door serves.
  const puerta = (ruta, para) => manejarPagos({ metodo: "GET", ruta, cabeceras: { host: "127.0.0.1:18095" }, ctx: {
    puerto: 18095, montos: true, juez: { tipo: "permanente", sesion: () => ({ ok: true }) },
    leerModelo: (nivel) => leerTableroConPuente({ dbPath: rutas.db, raiz: h.propio, hoy: HOY, nivel, asesor: false, hogarDir: join(h.propio, "data", "hogar"), para, puente }),
  } });
  return { ...h, base, rutas, contexto, app, libro, enElLibro, registro, fila, delCfo, puerta, llamadas, respuestaPerdida, puente };
}

const tarjetasDe = (html) => [...html.matchAll(/<article class="tj-tarjeta" data-tarjeta="([^"]*)"[\s\S]*?<\/article>/g)].map((m) => ({ id: desescapar(m[1]), html: m[0] }));
const puenteDe = (html) => tarjetasDe(html).filter((t) => t.id.startsWith("puente|"));
const lista = { vista: "lista" };
const pesosDe = (html) => desescapar(html).replace(/<[^>]+>/g, " ");

/** Every byte under the folders where a household keeps its data. */
function bytesDelHogar(raiz) {
  const partes = [];
  const recorrer = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) recorrer(p); else partes.push(readFileSync(p)); } };
  for (const c of ["data", "config", "output"]) { try { recorrer(join(raiz, c)); } catch (e) { if (e.code !== "ENOENT") throw e; } }
  return Buffer.concat(partes);
}

test("«Para mis padres»: one tap saves the expense there with its closed fields and here the row counts only your share", async () => {
  const h = await dosHogares();
  const cards = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo);
  const card = cards.find((t) => t.id === `puente|gasto|${h.hashes.padres}`);
  assert.ok(card, `the administrator gets «Mandar al hogar de tus padres» on the labelled row; cards: ${cards.map((t) => t.id)}`);
  assert.match(card.html, /Mandar al hogar de tus padres/);
  assert.match(card.html, /name="concepto" value="Salud"/, "the concept starts with the row's category, never the bank's text");

  // The first answer is lost after the other side saved: the card says so and the same tap again saves nothing twice.
  h.respuestaPerdida.add("gasto");
  const cortado = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud: médico de mamá" });
  assert.equal(cortado.codigo, 409);
  assert.match(pesosDe(cortado.cuerpo), new RegExp(palabrasDelPuente("sin-respuesta").slice(0, 40)));
  assert.equal(h.registro().gastos.get(h.hashes.padres).estado, "enviando");
  const otra = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud: médico de mamá" });
  assert.equal(otra.codigo, 200, otra.cuerpo.slice(0, 400));
  assert.match(pesosDe(otra.cuerpo), /tu parte es \$600 de \$1,800/);

  const envios = h.llamadas.filter((x) => x.acto === "gasto").map((x) => JSON.parse(x.input).envio);
  assert.equal(envios.length, 2);
  assert.equal(envios[0], envios[1], "the repeated tap carries the same one-use number");
  const estado = await h.libro();
  const delPuente = estado.gastos.filter((g) => g.prueba === "visto-en-banco");
  assert.equal(delPuente.length, 1, "the book holds the expense once");
  const [g] = delPuente;
  assert.deepEqual({ fecha: g.fecha, concepto: g.concepto, centavos: g.centavos, categoria: g.categoria, pagador_id: g.pagador_id },
    { fecha: FILAS_DEL_PUENTE.padres.fecha, concepto: "Salud: médico de mamá", centavos: 180000, categoria: "Salud", pagador_id: h.ids.Ana });
  assert.deepEqual(g.partes.map((p) => p.persona_id).sort(), [h.ids.Ana, h.ids.Beto, h.ids.Carla].sort(), "among everyone in the book");

  const guardado = h.registro().gastos.get(h.hashes.padres);
  assert.deepEqual({ estado: guardado.estado, gasto_id: guardado.gasto_id, parte: guardado.parte }, { estado: "anotado", gasto_id: g.id, parte: 60000 });
  assert.equal(h.fila(h.hashes.padres).monto_centavos, -60000, "your spending counts $600 of the $1,800 charge");
  assert.equal(h.delCfo(h.hashes.padres).monto_centavos, -60000, "and so does what your CFO reads");
  assert.equal(puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).some((t) => t.id === card.id), false, "the card is answered");

  // The bank's text stays here: it is in this ledger, and nowhere in the parents' household or in what its command received.
  assert.ok(bytesDelHogar(h.propio).includes(MARCA_DEL_BANCO), "the search finds the mark where it is");
  assert.equal(bytesDelHogar(h.padres).includes(MARCA_DEL_BANCO), false, "the parents' ledger, history and files never hold the bank's text");
  for (const x of h.llamadas) {
    const dado = JSON.stringify([x.args, x.env, x.input]);
    assert.equal(dado.includes(MARCA_DEL_BANCO) || dado.includes(REMITENTE), false, `the ${x.acto} call carries no bank text`);
    assert.deepEqual(Object.keys(x.env).filter((k) => !ENTORNO_APROBADO.includes(k)), [], `the ${x.acto} child gets only ${ENTORNO_APROBADO.join(", ")}`);
  }
});

test("«Lo hizo mi hermano»: the expense goes to the sibling you choose alone, and here the row counts nothing", async () => {
  const h = await dosHogares();
  const card = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).find((t) => t.id === `puente|gasto|${h.hashes.hermano}`);
  const opciones = [...card.html.matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)].map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(opciones, [[h.ids.Beto, "Beto"], [h.ids.Carla, "Carla"]], "the siblings to choose from, never the administrator");

  const sinElegir = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.hermano, concepto: "Entretenimiento" });
  assert.equal(sinElegir.codigo, 409);
  assert.match(pesosDe(sinElegir.cuerpo), new RegExp(palabrasDelPuente("elige-hermano")));
  assert.equal(h.llamadas.some((x) => x.acto === "gasto"), false, "nothing was sent");

  const r = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.hermano, concepto: "Entretenimiento: cine de Beto", para: String(h.ids.Beto) });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  const g = (await h.libro()).gastos.find((x) => x.prueba === "visto-en-banco");
  assert.deepEqual(g.partes.map((p) => p.persona_id), [h.ids.Beto]);
  assert.equal(h.registro().gastos.get(h.hashes.hermano).parte, 0);
  assert.equal(h.fila(h.hashes.hermano).monto_centavos, 0, "a charge you made for your brother is not your spending");
});

test("«¿Es su pago?» without a payment noted there: «Sí» notes «Ya me pagó» and the transfer is not income here", async () => {
  const h = await dosHogares();
  const card = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).find((t) => t.id === `puente|pago|${h.hashes.transferencia}`);
  assert.ok(card, "an incoming transfer whose sender names a person of the book asks");
  assert.match(card.html, /Te entró una transferencia de Beto/);
  assert.match(card.html, /Sí, es su pago/);
  assert.equal(h.fila(h.hashes.transferencia).categoria.startsWith("ingreso"), true, "before the answer, the transfer reads as income");

  const r = await h.app()("POST", RUTAS.puentePagoGuardar, { linea_hash: h.hashes.transferencia });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  const p = (await h.libro()).pagos.find((x) => x.de_id === h.ids.Beto && x.a_id === h.ids.Ana);
  assert.deepEqual({ centavos: p.centavos, fecha: p.fecha, estado: p.estado }, { centavos: 60000, fecha: FILAS_DEL_PUENTE.transferencia.fecha, estado: "confirmado" });
  assert.equal(h.fila(h.hashes.transferencia).categoria, "mecanica.pago-familiar", "«Pago de un familiar», out of income");
  assert.equal(h.delCfo(h.hashes.transferencia).categoria, "mecanica.pago-familiar", "your CFO reads it out of income too");
  const [llamada] = h.llamadas.filter((x) => x.acto === "pago");
  assert.deepEqual(Object.keys(JSON.parse(llamada.input)).sort(), ["centavos", "cuenta", "de_id", "envio", "fecha", "version"], "only the closed fields travel; the sender's bank name stays here");
});

test("«¿Es su pago?» with the same amount noted there: «Sí» confirms that payment", async () => {
  const h = await dosHogares();
  await h.enElLibro({ persona: "beto", via: "app" }, { acto: "pago-anotar", de_id: h.ids.Beto, a_id: h.ids.Ana, centavos: 60000, fecha: "2026-09-24" });
  const anotado = (await h.libro()).pagos.find((x) => x.de_id === h.ids.Beto);
  const r = await h.app()("POST", RUTAS.puentePagoGuardar, { linea_hash: h.hashes.transferencia });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  const pagos = (await h.libro()).pagos;
  assert.equal(pagos.length, 1, "no second payment");
  assert.deepEqual({ id: pagos[0].id, estado: pagos[0].estado }, { id: anotado.id, estado: "confirmado" });
  assert.deepEqual(Object.keys(JSON.parse(h.llamadas.find((x) => x.acto === "pago").input)).sort(), ["cuenta", "envio", "pago_id", "version"]);
});

test("«¿Es su pago?» with another amount noted there offers no «Sí», and «No es su pago» sends nothing", async () => {
  const h = await dosHogares();
  await h.enElLibro({ persona: "beto", via: "app" }, { acto: "pago-anotar", de_id: h.ids.Beto, a_id: h.ids.Ana, centavos: 50000, fecha: "2026-09-24" });
  const card = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).find((t) => t.id === `puente|pago|${h.hashes.transferencia}`);
  assert.doesNotMatch(card.html, /Sí, es su pago/);
  assert.match(pesosDe(card.html), /un pago de \$500 del 24 sep, no de este monto/);
  const forzado = await h.app()("POST", RUTAS.puentePagoGuardar, { linea_hash: h.hashes.transferencia });
  assert.equal(forzado.codigo, 409, "a «Sí» posted anyway is refused");
  assert.match(pesosDe(forzado.cuerpo), new RegExp(palabrasDelPuente("otro-monto").slice(0, 40)));

  const no = await h.app()("POST", RUTAS.puenteNoEsPagoGuardar, { linea_hash: h.hashes.transferencia });
  assert.equal(no.codigo, 200, no.cuerpo.slice(0, 400));
  assert.equal(h.llamadas.some((x) => x.acto === "pago"), false, "nothing was sent to the parents' household");
  assert.equal(h.registro().pagos.get(h.hashes.transferencia).estado, "no-es");
  assert.equal(puenteDe(no.cuerpo).some((t) => t.id === card.id), false, "the card does not come back");
  assert.equal((await h.libro()).pagos[0].estado, "dicho", "Beto's payment there is untouched");
});

test("the way back: «Por pagar» and «Por cobrar» per sibling from the book, and a closed parents' household is a gap and a refusal in words", async () => {
  const h = await dosHogares();
  const modelo = async () => {
    const puente = await leerVistaDelPuente({ hogarDir: join(h.propio, "data", "hogar"), ...h.puente });
    const r = leerModeloPagos({ dbPath: h.rutas.db, raiz: h.propio, hoy: HOY, puente });
    assert.equal(r.ok, true, JSON.stringify(r.errores ?? r.motivo));
    return r.modelo;
  };
  // Beto paid $1,200 among the three: you owe him $400, an undated line of your agenda outside the verdict.
  const antes = await modelo();
  assert.deepEqual(antes.agenda.sin_fecha.filter((s) => s.entidad === "familiar").map((s) => [s.etiqueta, s.monto.centavos]), [["Beto", 40000]]);
  assert.match(pesosDe(renderPagos(antes, { montos: true })), /Beto\s+Familiar\s+\$400\.00\s+~ declarado\s+— lo que le debes en el libro de tus padres/);

  // You paid $1,800 for your parents among the three: Carla owes you $800 net, which «Por cobrar» names; Beto and you are even.
  await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  const despues = await modelo();
  assert.deepEqual(despues.reembolsos.por_persona.map((x) => [x.nombre, x.centavos.centavos]), [["Carla", 80000]]);
  assert.equal(despues.reembolsos.recuperable.centavos, 80000);
  assert.equal(despues.agenda.sin_fecha.some((s) => s.entidad === "familiar"), false);
  assert.match(pesosDe(renderPagos(despues, { montos: true })), /Carla\s+te debe en el libro de tus padres\s+\$800\.00/);

  // The parents' household closed (its pointer names a generation with nothing in it, as when its volume is not open).
  writeFileSync(join(h.padres, ARCHIVO_PUNTERO), "0b7e0a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b\n");
  mkdirSync(join(h.padres, DIR_GENERACIONES, "0b7e0a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"), { recursive: true });
  const cerrado = await modelo();
  assert.equal(cerrado.reembolsos.recuperable.estado, "sin-dato", "what your siblings owe is not known now, and is not a zero");
  assert.match(pesosDe(renderPagos(cerrado, { montos: true })), /no se pudo leer el hogar de tus padres/);
  const card = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).find((t) => t.id === `puente|gasto|${h.hashes.hermano}`);
  assert.match(pesosDe(card.html), new RegExp(palabrasDelPuente("hogar-cerrado")));
  const libroAntes = bytesDelHogar(h.padres), propioAntes = h.registro();
  const negado = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.hermano, concepto: "Entretenimiento", para: String(h.ids.Beto) });
  assert.equal(negado.codigo, 409);
  assert.match(pesosDe(negado.cuerpo), new RegExp(palabrasDelPuente("hogar-cerrado")));
  assert.equal(h.registro().gastos.has(h.hashes.hermano), false, "nothing is recorded here");
  assert.equal(h.registro().gastos.size, propioAntes.gastos.size);
  assert.ok(bytesDelHogar(h.padres).equals(libroAntes), "nothing is written there");
});

test("the phone's «Pagos y deuda» reads the parents' book only when the door's one account is the administrator's", async () => {
  const h = await dosHogares();
  await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  const antes = h.llamadas.length;
  const admin = await h.puerta(RUTAS_PAGOS.pagos, LOGIN_ADMIN);
  assert.equal(admin.codigo, 200, admin.motivo);
  assert.match(pesosDe(admin.cuerpo), /Carla\s+te debe en el libro de tus padres\s+\$800\.00/);
  assert.equal(h.llamadas.length, antes + 1);
  const otra = await h.puerta(RUTAS_PAGOS.pagos, "pau@ejemplo.test");
  assert.equal(otra.codigo, 200, otra.motivo);
  assert.equal(/Beto|Carla|libro de tus padres/.test(pesosDe(otra.cuerpo)), false, "no sibling's name or position");
  assert.equal(h.llamadas.length, antes + 1, "a door for another account never runs the other installation");
});

test("the board's «Con tus hermanos»: each sibling for the administrator, nothing for the partner, a gap when the parents' household is closed", async () => {
  const h = await dosHogares();
  const tablero = async (quien) => {
    const r = await h.app(quien)("GET", RUTAS.tablero);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
    return r.cuerpo;
  };
  const seccion = (html, id) => new RegExp(`<section class="panel" aria-labelledby="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? null;
  // Beto paid $1,200 among the three: «Por pagar» names him.
  const antes = await tablero();
  assert.ok(seccion(antes, "t-hermanos"), "the administrator's board draws «Con tus hermanos»");
  assert.match(pesosDe(seccion(antes, "t-hermanos")), /Beto\s+le debes · por pagar\s+\$400\s/);
  // You paid $1,800 for your parents among the three: Carla owes you $800 and you and Beto are even.
  await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  const despues = pesosDe(seccion(await tablero(), "t-hermanos"));
  assert.match(despues, /Carla\s+te debe · por cobrar\s+\$800\s/);
  assert.doesNotMatch(despues, /Beto/);

  const llamadas = h.llamadas.length;
  const pareja = await tablero("pareja:mac");
  assert.equal(seccion(pareja, "t-hermanos"), null);
  assert.equal(/Beto|Carla|libro de tus padres/.test(pesosDe(pareja)), false, "no sibling's name or position");
  assert.equal(h.llamadas.length, llamadas, "the partner's board never runs the other installation");

  // The parents' household closed (its pointer names a generation with nothing in it, as when its volume is not open).
  writeFileSync(join(h.padres, ARCHIVO_PUNTERO), "0b7e0a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b\n");
  mkdirSync(join(h.padres, DIR_GENERACIONES, "0b7e0a6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"), { recursive: true });
  const cerrado = pesosDe(seccion(await tablero(), "t-hermanos"));
  assert.match(cerrado, /no se pudo leer el hogar de tus padres/);
  assert.doesNotMatch(cerrado, /\$|a mano|Carla/, "a gap, never a zero");
});

test("the board the phone's door opens on lists no sibling under «Próximos 7 días» and names them in «Con tus hermanos»", async () => {
  const h = await dosHogares();
  // Beto paid $1,200 among the three, so you owe him $400: «Pagos y deuda» says so, from the same reading of the book.
  assert.match(pesosDe((await h.puerta(RUTAS_PAGOS.pagos, LOGIN_ADMIN)).cuerpo), /Beto\s+Familiar\s+\$400\.00/);
  const antes = h.llamadas.length;
  const inicio = await h.puerta(RUTAS_PAGOS.inicio, LOGIN_ADMIN);
  assert.equal(inicio.codigo, 200, inicio.motivo);
  assert.equal(h.llamadas.length, antes + 1, "the board read the parents' book");
  const proximos = /<section[^>]*aria-labelledby="t-proximos"[\s\S]*?<\/section>/.exec(inicio.cuerpo);
  assert.ok(proximos, "the board draws «Próximos 7 días»");
  // The invented household's own undated payments stay listed there; only the book's siblings are left out.
  assert.doesNotMatch(pesosDe(proximos[0]), /Beto|Carla/, "no sibling is a payment missing its date");
  // «Con tus hermanos» says it instead, from the same reading.
  const hermanos = /<section[^>]*aria-labelledby="t-hermanos"[\s\S]*?<\/section>/.exec(inicio.cuerpo);
  assert.match(pesosDe(hermanos?.[0] ?? ""), /Beto\s+le debes · por pagar\s+\$400\s/);
});

test("«¿Es su pago?» on a transfer older than 60 days: no card, and a «Sí» sends nothing", async () => {
  const h = await dosHogares();
  // The transfer is dated 2026-09-25; on 2026-11-25 it is 61 days old (puente-modelo.test.mjs owns the boundary).
  const pagina = await manejar({ metodo: "GET", ruta: RUTAS.tarjetas, cuerpo: {}, consulta: lista, ctx: { ...h.contexto(), hoy: "2026-11-25" } });
  assert.equal(puenteDe(pagina.cuerpo).some((t) => t.id === `puente|pago|${h.hashes.transferencia}`), false);
  const tarde = await manejar({ metodo: "POST", ruta: RUTAS.puentePagoGuardar, cuerpo: { linea_hash: h.hashes.transferencia }, consulta: {}, ctx: { ...h.contexto(), hoy: "2026-11-25" } });
  assert.equal(tarde.codigo, 409);
  assert.equal(h.llamadas.some((x) => x.acto === "pago"), false, "a «Sí» on an older transfer sends nothing");
});

test("a «Sí» cut short before the 60 days keeps its card after them, and the same tap finishes it once", async () => {
  const h = await dosHogares();
  h.respuestaPerdida.add("pago");
  const cortado = await h.app()("POST", RUTAS.puentePagoGuardar, { linea_hash: h.hashes.transferencia });
  assert.equal(cortado.codigo, 409);
  assert.equal(h.registro().pagos.get(h.hashes.transferencia).estado, "enviando");
  // No labelled charge and nothing sent: only the «Sí» on its way makes the bridge read the parents' book.
  writeFileSync(h.rutas.etiquetas, JSON.stringify({ version: 1, marcas: [] }) + "\n");
  const tarde = { ...h.contexto(), hoy: "2026-11-25" };
  const pagina = await manejar({ metodo: "GET", ruta: RUTAS.tarjetas, cuerpo: {}, consulta: lista, ctx: tarde });
  const card = puenteDe(pagina.cuerpo).find((t) => t.id === `puente|pago|${h.hashes.transferencia}`);
  assert.ok(card, "the card of a «Sí» on its way stays past the 60 days");
  assert.match(card.html, /Un toque anterior no recibió respuesta/);
  const r = await manejar({ metodo: "POST", ruta: RUTAS.puentePagoGuardar, cuerpo: { linea_hash: h.hashes.transferencia }, consulta: {}, ctx: tarde });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  const envios = h.llamadas.filter((x) => x.acto === "pago").map((x) => JSON.parse(x.input).envio);
  assert.deepEqual([envios.length, envios[0] === envios[1]], [2, true], "the same one-use number both times");
  assert.deepEqual((await h.libro()).pagos.map((p) => [p.de_id, p.centavos, p.estado]), [[h.ids.Beto, 60000, "confirmado"]], "one payment there, not two");
  assert.equal(h.registro().pagos.get(h.hashes.transferencia).estado, "confirmado");
});

test("an administrator whose account is not the parents' book's: each card says why in words, and no sibling's name or position arrives", async () => {
  const h = await dosHogares();
  const otraCuenta = PERSONAS_PROPIO.map((p) => (p.persona === "titular" ? { ...p, login: "otra@ejemplo.test" } : p));
  writeFileSync(join(h.propio, "data", "hogar", "personas.json"), JSON.stringify(otraCuenta) + "\n", { mode: 0o600 });
  const pagina = await h.app()("GET", RUTAS.tarjetas, {}, lista);
  const card = puenteDe(pagina.cuerpo).find((t) => t.id === `puente|gasto|${h.hashes.padres}`);
  assert.match(pesosDe(card.html), new RegExp(palabrasDelPuente("cuenta-ajena")));
  assert.equal(/Beto|Carla/.test(pesosDe(pagina.cuerpo)), false, "no sibling's name");
  assert.deepEqual(h.llamadas.map((x) => x.acto), ["estado"], "only the reading was asked, and the other side refused it");
  const puente = await leerVistaDelPuente({ hogarDir: join(h.propio, "data", "hogar"), ...h.puente });
  assert.deepEqual(puente, { ok: false, motivo: "cuenta-ajena", cuenta: "otra@ejemplo.test" });
  const r = leerModeloPagos({ dbPath: h.rutas.db, raiz: h.propio, hoy: HOY, puente });
  assert.equal(r.modelo.reembolsos.recuperable.estado, "sin-dato", "what siblings owe is not known, and is not a zero");
  const libroAntes = bytesDelHogar(h.padres);
  const negado = await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  assert.equal(negado.codigo, 409);
  assert.match(pesosDe(negado.cuerpo), new RegExp(palabrasDelPuente("cuenta-ajena")));
  assert.equal(h.registro().gastos.size, 0, "nothing is recorded here");
  assert.ok(bytesDelHogar(h.padres).equals(libroAntes), "nothing is written there");
});

test("«Tu parte cambió»: when the book puts a sent expense in doubt, «Actualizar» makes the whole charge count again", async () => {
  const h = await dosHogares();
  await h.app()("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  const { gasto_id } = h.registro().gastos.get(h.hashes.padres);
  await h.enElLibro({ persona: "beto", via: "app" }, { acto: "gasto-dudar", id: gasto_id });
  const card = puenteDe((await h.app()("GET", RUTAS.tarjetas, {}, lista)).cuerpo).find((t) => t.id === `puente|parte|${h.hashes.padres}`);
  assert.ok(card, "the change arrives as a card");
  assert.match(pesosDe(card.html), /el gasto quedó en duda/);
  assert.equal(h.fila(h.hashes.padres).monto_centavos, -60000, "nothing is rewritten before your tap");
  const r = await h.app()("POST", RUTAS.puenteParteGuardar, { linea_hash: h.hashes.padres });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  assert.equal(h.registro().gastos.get(h.hashes.padres).estado, "en-duda");
  assert.equal(h.fila(h.hashes.padres).monto_centavos, -180000);
});

test("only the administrator: the partner's page never asks the parents' household, and the taps refuse them", async () => {
  const h = await dosHogares();
  const pagina = await h.app("pareja:mac")("GET", RUTAS.tarjetas, {}, lista);
  assert.equal(pagina.codigo, 200);
  assert.deepEqual(puenteDe(pagina.cuerpo), []);
  assert.equal(/Beto|Carla/.test(pagina.cuerpo), false, "no sibling's name");
  const r = await h.app("pareja:mac")("POST", RUTAS.puenteMandarGuardar, { linea_hash: h.hashes.padres, concepto: "Salud" });
  assert.equal(r.codigo, 403);
  assert.match(pesosDe(r.cuerpo), new RegExp(palabrasDelPuente("solo-quien-administra")));
  assert.deepEqual(h.llamadas, [], "the other installation was never run for the partner");
  assert.equal(h.registro().gastos.size, 0);
});

test("the parents' command answers only to a pipe and writes nothing to a file", async () => {
  const h = await dosHogares();
  const salida = join(h.base, "salida.txt");
  const codigo = execFileSync("sh", ["-c", `"${process.execPath}" "${join(h.padres, "scripts", "puente.mjs")}" estado > "${salida}"; echo $?`],
    { input: JSON.stringify({ version: 1, cuenta: LOGIN_ADMIN }), encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } }).trim();
  assert.equal(codigo, "3");
  assert.equal(readFileSync(salida, "utf8"), "", "zero bytes reach a file");
});

test("the parents' command refuses a field more, another account and another version, and writes nothing", async () => {
  const h = await dosHogares();
  const pedir = (acto, entrada) => {
    const r = spawnSync(process.execPath, [join(h.padres, "scripts", "puente.mjs"), acto], {
      cwd: h.padres, input: JSON.stringify(entrada), encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: process.env.HOME, FC_CANDADOS_RAIZ: join(h.base, "candados") },
    });
    return { codigo: r.status, respuesta: JSON.parse(r.stdout) };
  };
  const antes = bytesDelHogar(h.padres);
  const gasto = { version: 1, cuenta: LOGIN_ADMIN, envio: "c".repeat(32), fecha: "2026-09-20", concepto: "Salud", centavos: 180000, categoria: "Salud", reparto: "todos" };
  assert.deepEqual(pedir("gasto", { ...gasto, descripcion: FILAS_DEL_PUENTE.padres.descripcion }), { codigo: 1, respuesta: { ok: false, version: 1, motivo: "campos-invalidos" } });
  assert.deepEqual(pedir("estado", { version: 1, cuenta: "otra@ejemplo.test" }), { codigo: 1, respuesta: { ok: false, version: 1, motivo: "cuenta-ajena" } });
  assert.deepEqual(pedir("gasto", { ...gasto, version: 2 }), { codigo: 1, respuesta: { ok: false, version: 1, motivo: "version-distinta" } });
  assert.ok(bytesDelHogar(h.padres).equals(antes), "nothing is written there");
});
