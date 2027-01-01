// A shared book's household on the phone: «Tus tarjetas» shows its cards one at a time, its sheets and its message box.
// Intents: the captain's ask that the phone be cards to act on, with a document sent «a través del chat … o directamente
// en la tarjeta», and the approved plan of the shared-book page (its cards and buttons, «Saldos», «Resumen del mes»,
// «Hechas», the box «monto qué [quién pagó]» with a receipt, the read role, no CFO, every act through the book's judge).
// The fund's line follows the shared book's fund rule (FC-Entry 150). Every household is invented, in a temp folder,
// reached through the door's real handler; nothing here opens `data/` or a real statement.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { aplicar, simular, iniciarLibro, contextoDelHogar, leerLibro } from "./libro-disco.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { tarjetasDelLibro, saldosDelLibro, resumenDelMes } from "./app-local/libro-tarjetas.mjs";
import { despacharLibro } from "./app-local/rutas/libro.mjs";
import { leerLineaDelLibro, destinoDelLibro } from "./app-local/libro-linea.mjs";
import { JS_TARJETAS_CLIENTE } from "./app-local/tarjetas-cliente.mjs";
import { pesos } from "./pesos.mjs";
import { desescapar } from "../../tests/herramientas/board-household.mjs";
import { NOMBRE_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { countFilledButtons, headingSkips } from "../../tests/herramientas/arnes-reglas.mjs";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "libro-telefono-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

const AHORA = new Date("2026-10-08T17:00:00Z");
const HOY = "2026-10-08";
const MAC = { persona: "titular", via: "mac" };
const LISTA = [{ login: "ana@ejemplo.invalid", persona: "titular", nombre: "Ana", rol: "capitan" },
  { login: "beto@ejemplo.invalid", persona: "hermana", nombre: "Beto", rol: "escritura" },
  { login: "carla@ejemplo.invalid", persona: "hermano", nombre: "Carla", rol: "lectura" }];
const [ANA, BETO, CARLA] = LISTA;

/** A whole 1×1 PNG: the book keeps only a receipt whose chunks and checksums hold. */
const PNG = (() => {
  const trozo = (tipo, datos) => {
    const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]), suma = Buffer.alloc(4); suma.writeUInt32BE(crc32(cuerpo));
    return Buffer.concat([largo, cuerpo, suma]);
  };
  const cabeza = Buffer.alloc(13); cabeza.writeUInt32BE(1, 0); cabeza.writeUInt32BE(1, 4); cabeza[8] = 8; cabeza[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), trozo("IHDR", cabeza), trozo("IDAT", deflateSync(Buffer.from([0, 200, 120, 40]))), trozo("IEND", Buffer.alloc(0))]);
})();

/**
 * The parents' book of FINC-379's preview, invented: Ana administers, Beto writes, Carla only reads. Four expenses split
 * among the three ($4,200: Ana put $2,400, Beto $1,200, Carla $600, so each share is $1,400) and a monthly template.
 */
async function casa(t, { fondo = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-libro-telefono-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  const ctx = contextoDelHogar(raiz);
  iniciarLibro(ctx, MAC);
  mkdirSync(config.dir, { recursive: true, mode: 0o700 });
  guardarPersonas(config.dir, LISTA);
  const hacer = (actor, a, cuando = "2026-10-01T15:00:00Z") => { const s = simular(ctx, actor, a); assert.ok(s.ok, JSON.stringify(s)); assert.ok(aplicar(ctx, actor, a, s.token, cuando).ok); };
  for (const p of LISTA) hacer(MAC, { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` });
  if (fondo) hacer(MAC, { acto: "fondo-abrir" });
  const gasto = (actor, concepto, centavos, pagador_id, fecha) => hacer(actor, { acto: "gasto-anotar", fecha, concepto, categoria: "sin-categoria", centavos, pagador_id, prueba: "dicho", reparto: [1, 2, 3] }, `${fecha}T16:00:00Z`);
  gasto(MAC, "Súper", 150000, 1, "2026-10-02");
  gasto(MAC, "Farmacia", 90000, 1, "2026-10-03");
  gasto({ persona: "hermana", via: "app" }, "Luz", 120000, 2, "2026-10-03");
  gasto(MAC, "Gas", 60000, 3, "2026-10-04");
  hacer(MAC, { acto: "plantilla-crear", concepto: "Cuidadora", centavos: 300000, cadencia: "mensual", categoria: "sin-categoria", reparto: [1, 2, 3] }, "2026-09-01T15:00:00Z");
  let quien = ANA;
  const manejador = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => AHORA, quienEs: () => ({ id: `nodo-${quien.persona}`, login: quien.login }) });
  const cookies = {};
  const cabeceras = (p) => ({ host: `${NOMBRE_SINT}:${config.puerto}`, origin: `http://${NOMBRE_SINT}:${config.puerto}`, "tailscale-user-login": p.login, "x-forwarded-for": "100.64.0.2",
    ...(cookies[p.persona] ? { cookie: cookies[p.persona] } : {}) });
  for (const p of LISTA) {
    quien = p;
    abrirEnrolamiento(config.dir, p.persona, `CODIGO-${p.persona}`, AHORA);
    const r = await manejador({ metodo: "POST", ruta: RUTAS.entrar, consulta: {}, cuerpo: { codigo: `CODIGO-${p.persona}` }, remoto: "127.0.0.1", cabeceras: cabeceras(p) });
    assert.equal(r.codigo, 303);
    cookies[p.persona] = r.cabeceras["set-cookie"].split(";")[0];
  }
  /** One request of `p` through the door; `direccion` may carry its query, as a link does. */
  const pedir = (p, metodo, direccion, { cuerpo = {}, archivos = null } = {}) => {
    quien = p;
    const [ruta, q = ""] = direccion.split("?");
    return manejador({ metodo, ruta, consulta: Object.fromEntries(new URLSearchParams(q)), cuerpo, archivos, remoto: "127.0.0.1", cabeceras: cabeceras(p) });
  };
  return { raiz, ctx, pedir, hacer, libro: () => leerLibro(ctx, MAC) };
}

const ocultos = (f) => Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)].map((m) => [desescapar(m[1]), desescapar(m[2])]));
/**
 * Each card on the page: its id, title, figure, note and buttons (a form's action and fields, or a link's address). A form
 * that sends a file is named by its file control, as the person sees it.
 */
const tarjetasDe = (html) => [...html.matchAll(/<article class="tj-tarjeta" data-tarjeta="([^"]*)"[\s\S]*?<\/article>/g)].map((m) => ({
  id: desescapar(m[1]),
  titulo: desescapar(/<h2 class="tj-titulo">([^<]*)<\/h2>/.exec(m[0])?.[1] ?? ""),
  cifra: desescapar(/<p class="tj-cifra">([^<]*)<\/p>/.exec(m[0])?.[1] ?? ""),
  html: m[0],
  botones: [...m[0].matchAll(/<form class="pd-acto[^"]*" method="post" action="([^"]+)"( enctype="multipart\/form-data")?>([\s\S]*?)<\/form>|<a class="[^"]*" href="([^"]+)">([^<]*)<\/a>/g)].map((b) => (b[1]
    ? { texto: desescapar((b[2] ? /<label[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<input type="file"/ : /<button[^>]*>([^<]*)<\/button>/).exec(b[3])[1]), accion: b[1], archivo: Boolean(b[2]), campos: ocultos(b[3]) }
    : { texto: desescapar(b[5]), href: desescapar(b[4]) })),
}));
const tarjeta = (html, titulo) => { const t = tarjetasDe(html).find((x) => x.titulo === titulo); assert.ok(t, `no card «${titulo}» in: ${tarjetasDe(html).map((x) => x.titulo).join(" | ")}`); return t; };
const boton = (t, texto) => { const b = t.botones.find((x) => x.texto === texto); assert.ok(b, `no button «${texto}» on «${t.titulo}»: ${t.botones.map((x) => x.texto).join(", ")}`); return b; };
const textos = (t) => t.botones.map((b) => b.texto);
const lista = async (h, p) => { const r = await h.pedir(p, "GET", `${RUTAS.tarjetas}?vista=lista`); assert.equal(r.codigo, 200); return r.cuerpo; };
/** Presses a card's form button as the browser would: its own fields, to its own action. */
const pulsar = (h, p, b) => h.pedir(p, "POST", b.accion, { cuerpo: b.campos });

const FRONTERA = "----frontera-libro-telefono";
/** A multipart body as the browser sends the box's form or a card's «Adjuntar recibo»: an optional receipt, then the fields. */
const multipart = (campos, recibo = null) => ({ tipo: `multipart/form-data; boundary=${FRONTERA}`, excedido: false, cuerpo: Buffer.concat([
  ...(recibo ? [Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="recibo"; filename="${recibo.nombre}"\r\nContent-Type: application/octet-stream\r\n\r\n`), recibo.bytes, Buffer.from("\r\n")] : []),
  ...Object.entries(campos).map(([k, v]) => Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)),
  Buffer.from(`--${FRONTERA}--\r\n`)]) });
const caja = (texto, recibo = null) => multipart({ texto }, recibo);
/** Chooses a file on a card's «Adjuntar recibo» and sends its form, as the browser does. */
const adjuntar = (h, p, b, recibo) => h.pedir(p, "POST", b.accion, { archivos: multipart(b.campos, recibo) });
/** The book person with no access to the app: Abuela, added on the Mac, who paid $6,000 of medicine split among the four. */
function conAbuela(h) {
  h.hacer(MAC, { acto: "persona-anadir", nombre: "Abuela" });
  h.hacer(MAC, { acto: "gasto-anotar", fecha: "2026-10-05", concepto: "Medicina", categoria: "sin-categoria", centavos: 600000, pagador_id: 4, prueba: "dicho", reparto: [1, 2, 3, 4] }, "2026-10-05T16:00:00Z");
}
/** The steps of «Saldos» as `[de, a, cifra, botón]`, each step's form, and whether its button is the filled one. */
const pasosDe = (html) => [...html.matchAll(/<li><b>([^<]+) → ([^<]+)<\/b><span>([^<]+)<\/span>(?:<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<button class="([^"]*)"[^>]*>([^<]*)<\/button><\/form>)?<\/li>/g)]
  .map((m) => ({ fila: [m[1], m[2], m[3], m[7] ? desescapar(m[7]) : null], accion: m[4], campos: m[5] ? ocultos(m[5]) : null, lleno: /\bis-filled\b/.test(m[6] ?? "") }));

test("a shared book's phone opens on its cards: the template asks who paid, others' expenses wait for review and «Tu posición» closes the deck", async (t) => {
  const h = await casa(t);
  const r = await h.pedir(ANA, "GET", RUTAS.tarjetas);
  assert.equal(r.codigo, 200);
  // One at a time, with the template first.
  assert.equal(tarjetasDe(r.cuerpo).length, 1);
  assert.match(r.cuerpo, /<b>1 de 3<\/b>/);
  const plantilla = tarjeta(r.cuerpo, "Cuidadora de octubre: ¿quién pagó?");
  assert.equal(plantilla.cifra, "$3,000");
  assert.deepEqual(textos(plantilla), ["Otra persona", "Lo pagué yo"]);
  const todas = await lista(h, ANA);
  assert.deepEqual(tarjetasDe(todas).map((x) => x.titulo), ["Cuidadora de octubre: ¿quién pagó?", "Luz · pagó Beto", "Tu posición"]);
  const revisar = tarjeta(todas, "Luz · pagó Beto");
  assert.deepEqual(textos(revisar), ["Adjuntar recibo", "Poner en duda", "Se ve bien"]);
  assert.match(revisar.html, /\$400 te toca/);
  const posicion = tarjeta(todas, "Tu posición");
  assert.match(posicion.html, /Te deben/);
  assert.equal(posicion.cifra, "$1,000");
  assert.match(posicion.html, /de \$4,200 en gastos · \$1,400 te tocan/);
});

test("each sheet of a shared book keeps one filled button, «Enviar» counted, and headings that never skip a level: in the list only the first card that asks for something fills it", async (t) => {
  const h = await casa(t);
  conAbuela(h);
  for (const p of LISTA) {
    for (const d of [RUTAS.tarjetas, `${RUTAS.tarjetas}?vista=lista`, RUTAS.libroSaldos, RUTAS.libroResumen, `${RUTAS.tarjetas}?hechas=1`]) {
      const r = await h.pedir(p, "GET", d);
      assert.equal(r.codigo, 200);
      assert.ok(countFilledButtons(r.cuerpo) <= 1, `${p.nombre} ${d}: ${countFilledButtons(r.cuerpo)} filled buttons`);
      assert.deepEqual(headingSkips(r.cuerpo), [], `${p.nombre} ${d}: a heading skips a level`);
    }
  }
  const cartas = tarjetasDe(await lista(h, BETO));
  assert.deepEqual(cartas.filter((x) => x.html.includes("is-filled")).map((x) => x.titulo), [cartas[0].titulo], "the first card holds the page's main action");
  assert.match(tarjeta(await lista(h, BETO), "Gas · pagó Carla").html, /<button class="k-boton" type="submit">Se ve bien<\/button>/, "a later card keeps its answer as a bordered button");
  const pasos = (await h.pedir(ANA, "GET", RUTAS.libroSaldos)).cuerpo;
  assert.equal([...pasos.matchAll(/<li><b>[^<]+ → [^<]+<\/b>/g)].length, 3, "Ana sees three steps to square up, each with its button");
});

test("«Otra persona» lists who else can have paid; «Lo pagué yo» notes the template's expense today and its card leaves until the next month", async (t) => {
  const h = await casa(t);
  const plantilla = tarjeta((await h.pedir(ANA, "GET", RUTAS.tarjetas)).cuerpo, "Cuidadora de octubre: ¿quién pagó?");
  const elegir = await h.pedir(ANA, "GET", boton(plantilla, "Otra persona").href);
  assert.deepEqual(textos(tarjeta(elegir.cuerpo, "Cuidadora de octubre: ¿quién pagó?")), ["Lo pagó Beto", "Lo pagó Carla", "Lo pagué yo"]);
  const r = await pulsar(h, ANA, boton(plantilla, "Lo pagué yo"));
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, `${RUTAS.tarjetas}?n=1&listo=gasto-anotar`);
  const g = h.libro().gastos.at(-1);
  assert.deepEqual([g.concepto, g.centavos, g.pagador_id, g.fecha, g.partes.map((p) => p.persona_id)], ["Cuidadora", 300000, 1, HOY, [1, 2, 3]]);
  const despues = await h.pedir(ANA, "GET", `${RUTAS.tarjetas}?listo=gasto-anotar`);
  assert.match(despues.cuerpo, /Anotado: ya cuenta en los saldos\./);
  assert.ok(!tarjetasDe(await lista(h, ANA)).some((x) => x.titulo.startsWith("Cuidadora")));
  // The period is the template's cadence: the next month asks again.
  const estado = h.libro();
  const noviembre = tarjetasDelLibro({ estado, persona: "titular", via: "app", rol: "capitan", hoy: "2026-11-02" }).tarjetas;
  assert.equal(noviembre[0].titulo, "Cuidadora de noviembre: ¿quién pagó?");
});

test("a payment goes card to card: «Ya le pagué», «Beto dice que te pagó», «No lo veo», «Beto … no ve tu pago» and «Retirarlo» after «Antes de guardar»", async (t) => {
  const h = await casa(t);
  const debe = tarjeta(await lista(h, BETO), "Debes a Ana");
  assert.equal(debe.cifra, "$200");
  assert.deepEqual(textos(debe), ["Después", "Ya le pagué"]);
  assert.equal((await pulsar(h, BETO, boton(debe, "Ya le pagué"))).codigo, 303);
  assert.deepEqual(h.libro().pagos.map((p) => [p.de_id, p.a_id, p.centavos, p.estado]), [[2, 1, 20000, "dicho"]]);
  const dicho = tarjeta(await lista(h, ANA), "Beto dice que te pagó");
  assert.deepEqual(textos(dicho), ["No lo veo", "Sí lo recibí"]);
  assert.equal((await pulsar(h, ANA, boton(dicho, "No lo veo"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "no-lo-ve");
  const noLoVe = tarjeta(await lista(h, BETO), "Ana no ve tu pago");
  assert.deepEqual(textos(noLoVe), ["Retirarlo", "Lo vuelvo a decir"]);
  // «Retirarlo» saves nothing yet: the book simulates it and the card asks once more.
  const pregunta = await pulsar(h, BETO, boton(noLoVe, "Retirarlo"));
  assert.equal(pregunta.codigo, 200);
  assert.equal(h.libro().pagos[0].estado, "no-lo-ve");
  assert.match(pregunta.cuerpo, /Antes de guardar<\/b> · Tu pago de \$200 a Ana deja de contar en los saldos\./);
  const confirmar = tarjeta(pregunta.cuerpo, "Retirar tu pago");
  assert.deepEqual(textos(confirmar), ["Retirarlo", "No retirarlo"]);
  assert.equal((await pulsar(h, BETO, boton(confirmar, "Retirarlo"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "retirado");
});

test("«Sí lo recibí» confirms a payment said to you, and «Lo vuelvo a decir» makes a payment that was not seen count again", async (t) => {
  const h = await casa(t);
  await pulsar(h, BETO, boton(tarjeta(await lista(h, BETO), "Debes a Ana"), "Ya le pagué"));
  await pulsar(h, ANA, boton(tarjeta(await lista(h, ANA), "Beto dice que te pagó"), "No lo veo"));
  assert.equal((await pulsar(h, BETO, boton(tarjeta(await lista(h, BETO), "Ana no ve tu pago"), "Lo vuelvo a decir"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "dicho");
  assert.equal((await pulsar(h, ANA, boton(tarjeta(await lista(h, ANA), "Beto dice que te pagó"), "Sí lo recibí"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "confirmado");
});

test("«Poner en duda» reaches whoever noted it as «Beto puso en duda …» with «Retirarlo» and «Sigue igual»; «Se ve bien» leaves the card in «Hechas»", async (t) => {
  const h = await casa(t);
  const deBeto = await lista(h, BETO);
  assert.deepEqual(tarjetasDe(deBeto).filter((x) => x.id.startsWith("revisar|")).map((x) => x.titulo), ["Gas · pagó Carla", "Farmacia · pagó Ana", "Súper · pagó Ana"]);
  assert.equal((await pulsar(h, BETO, boton(tarjeta(deBeto, "Farmacia · pagó Ana"), "Poner en duda"))).codigo, 303);
  assert.equal(h.libro().gastos.find((g) => g.concepto === "Farmacia").estado, "en-duda");
  const duda = tarjeta(await lista(h, ANA), "Beto puso en duda Farmacia");
  assert.deepEqual(textos(duda), ["Adjuntar recibo", "Retirarlo", "Sigue igual"]);
  assert.equal((await pulsar(h, ANA, boton(duda, "Sigue igual"))).codigo, 303);
  assert.equal(h.libro().gastos.find((g) => g.concepto === "Farmacia").estado, "anotado");
  const visto = boton(tarjeta(await lista(h, BETO), "Súper · pagó Ana"), "Se ve bien");
  const r = await pulsar(h, BETO, visto);
  assert.equal(r.codigo, 303, r.cuerpo);
  assert.ok(!tarjetasDe(await lista(h, BETO)).some((x) => x.titulo === "Súper · pagó Ana"));
  // Another person's review stays theirs: Ana never saw a card for her own expense, Carla only reads.
  const hechas = await h.pedir(BETO, "GET", `${RUTAS.tarjetas}?hechas=1`);
  assert.match(hechas.cuerpo, /Se ve bien: Súper \$1,500/);
  assert.match(hechas.cuerpo, /Aclaró Farmacia: cuenta otra vez/);
});

test("«Saldos» says the total, each person's put, share and balance, the steps to be even with «Ya me pagó» for the receiver, and the month", async (t) => {
  const h = await casa(t);
  const deAna = (await h.pedir(ANA, "GET", RUTAS.libroSaldos)).cuerpo;
  assert.match(deAna, /<h2>Entre los 3<\/h2><p class="tj-cifra">\$4,200<\/p>/);
  assert.match(deAna, /<b>Ana \(tú\)<\/b><span>puso \$2,400 · le tocan \$1,400<br><b>te deben \$1,000<\/b>/);
  assert.match(deAna, /<b>Beto<\/b><span>puso \$1,200 · le tocan \$1,400<br><b>debe \$200<\/b>/);
  assert.match(deAna, /<b>Carla<\/b><span>puso \$600 · le tocan \$1,400<br><b>debe \$800<\/b>/);
  const pasos = [...deAna.matchAll(/<li><b>([^<]+) → ([^<]+)<\/b><span>([^<]+)<\/span>(<form[\s\S]*?<\/form>)?<\/li>/g)].map((m) => [m[1], m[2], m[3], Boolean(m[4])]);
  assert.deepEqual(pasos, [["Carla", "tú", "$800", true], ["Beto", "tú", "$200", true]]);
  assert.match(deAna, /<h2>En octubre 2026<\/h2>/);
  assert.match(deAna, /<b>Gas · pagó Carla<\/b><span>\$600 · /);
  // Whoever is not the receiver gets the steps as lines.
  assert.doesNotMatch((await h.pedir(BETO, "GET", RUTAS.libroSaldos)).cuerpo, /Ya me pagó/);
  const ya = [...deAna.matchAll(/<form class="pd-acto" method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map((m) => ({ accion: m[1], campos: ocultos(m[2]) }))
    .find((f) => f.campos.de_id === "3");
  const r = await h.pedir(ANA, "POST", ya.accion, { cuerpo: ya.campos });
  assert.equal(r.cabeceras.location, `${RUTAS.libroSaldos}?listo=pago-recibido`);
  assert.deepEqual(h.libro().pagos.map((p) => [p.de_id, p.a_id, p.centavos, p.estado]), [[3, 1, 80000, "confirmado"]]);
});

test("«Resumen del mes» is one text to copy, with the month's expenses, each person's part and today's steps", async (t) => {
  const h = await casa(t);
  const r = await h.pedir(ANA, "GET", RUTAS.libroResumen);
  const texto = desescapar(/<pre class="lb-resumen" data-libro-resumen>([\s\S]*?)<\/pre>/.exec(r.cuerpo)[1]);
  assert.equal(texto, ["finco · Hogar de Ana · octubre 2026", "Gastos: $4,200", "Ana: puso $2,400, le tocan $1,400", "Beto: puso $1,200, le tocan $1,400",
    "Carla: puso $600, le tocan $1,400", "Para quedar a mano hoy:", "Carla paga $800 a Ana", "Beto paga $200 a Ana"].join("\n"));
  assert.match(r.cuerpo, /data-libro-copiar hidden>Copiar<\/button>/);
  const septiembre = await h.pedir(ANA, "GET", `${RUTAS.libroResumen}?mes=2026-09`);
  assert.match(desescapar(septiembre.cuerpo), /Gastos: \$0/);
});

test("the box notes «monto qué [quién pagó]» among the book's people, and its clip keeps the receipt photo in the household's book", async (t) => {
  const h = await casa(t);
  const pagina = (await h.pedir(BETO, "GET", RUTAS.tarjetas)).cuerpo;
  assert.match(pagina, /<form class="lb-forma" method="post" action="\/libro\/anotar" enctype="multipart\/form-data">/);
  assert.match(pagina, /<input type="file" name="recibo" accept="image\/jpeg,image\/png,application\/pdf" data-libro-recibo>/);
  const r = await h.pedir(BETO, "POST", RUTAS.libroAnotar, { archivos: caja("450 tacos Ana", { nombre: "ticket.png", bytes: PNG }) });
  assert.equal(r.codigo, 303, r.cuerpo);
  const g = h.libro().gastos.at(-1);
  assert.deepEqual([g.concepto, g.centavos, g.pagador_id, g.prueba, g.partes.map((p) => p.persona_id)], ["Tacos", 45000, 1, "con-recibo", [1, 2, 3]]);
  const sha = createHash("sha256").update(PNG).digest("hex");
  const guardado = join(h.ctx.dirDatos, "libro", "recibos", `${sha}.png`);
  assert.ok(existsSync(guardado));
  assert.ok(readFileSync(guardado).equals(PNG));
  // With no name, the writer paid.
  await h.pedir(BETO, "POST", RUTAS.libroAnotar, { archivos: caja("80 pan") });
  assert.deepEqual([h.libro().gastos.at(-1).concepto, h.libro().gastos.at(-1).pagador_id], ["Pan", 2]);
});

test("a line the box does not read as an expense comes back saying what it read, and nothing is saved", async (t) => {
  const h = await casa(t);
  const antes = h.libro().gastos.length;
  const r = await h.pedir(BETO, "POST", RUTAS.libroAnotar, { archivos: caja("¿cuánto debo?") });
  assert.equal(r.codigo, 200);
  assert.match(desescapar(r.cuerpo), /No lo reconozco como gasto: escribe monto y qué fue\. No se guardó nada\./);
  assert.match(r.cuerpo, /value="¿cuánto debo\?"/);
  assert.equal(h.libro().gastos.length, antes);
});

test("the line under the box says where an expense goes before it is sent, and the browser runs the same reading", () => {
  const gente = [{ id: 1, nombre: "Ana", peso: 1 }, { id: 2, nombre: "Beto", peso: 1 }, { id: 3, nombre: "Carla", peso: 1 }];
  const dicho = (texto, extra = {}) => destinoDelLibro(leerLineaDelLibro(texto, gente, 2), { hogar: "Hogar de Ana", personas: gente, conRecibo: false, ...extra }, pesos);
  assert.equal(dicho("1200 luz Ana"), "Gasto compartido en Hogar de Ana · pagó Ana · $400 a cada uno");
  assert.equal(dicho("1,000 gas", { conRecibo: true }), "Gasto compartido en Hogar de Ana · pagó Beto · entre los 3; los centavos que sobran, a quien pagó · con recibo");
  assert.equal(dicho("hola"), "No lo reconozco como gasto: escribe monto y qué fue.");
  assert.deepEqual(leerLineaDelLibro("230.50 tacos al pastor", gente, 2), { tipo: "gasto", centavos: 23050, concepto: "Tacos al pastor", pagador_id: 2 });
  const iguales = [...gente, { id: 4, nombre: "Ana López", peso: 1 }, { id: 5, nombre: "Ana Ruiz", peso: 1 }];
  assert.deepEqual(leerLineaDelLibro("100 pan Ana", iguales.filter((p) => p.id !== 1), 2), { tipo: "ambiguo", nombre: "Ana" });
  assert.ok(JS_TARJETAS_CLIENTE.includes(leerLineaDelLibro.toString()) && JS_TARJETAS_CLIENTE.includes(destinoDelLibro.toString()));
});

test("whoever only reads sees what they owe and their position with «Ver saldos», the sheets without buttons, and no box; the door refuses their acts", async (t) => {
  const h = await casa(t);
  const cartas = await lista(h, CARLA);
  assert.deepEqual(tarjetasDe(cartas).map((x) => [x.titulo, textos(x)]), [["Debes a Ana", ["Ver saldos"]], ["Tu posición", ["Ver saldos"]]]);
  for (const pagina of [cartas, (await h.pedir(CARLA, "GET", RUTAS.libroSaldos)).cuerpo, (await h.pedir(CARLA, "GET", RUTAS.libroResumen)).cuerpo]) {
    assert.doesNotMatch(pagina, /action="\/libro\//);
    assert.doesNotMatch(pagina, /type="file"/);
  }
  // A button forged from what a writer's page carries is refused before the book is read.
  const forjado = boton(tarjeta(await lista(h, BETO), "Debes a Ana"), "Ya le pagué");
  const antes = JSON.stringify(h.libro());
  for (const [ruta, cuerpo, archivos] of [[forjado.accion, forjado.campos, null], [RUTAS.libroAnotar, {}, caja("100 pan")], [RUTAS.libroVistoGuardar, { gasto: "1" }, null],
    [RUTAS.libroFondo, { que: "puse", monto: "100" }, null]]) {
    assert.equal((await h.pedir(CARLA, "POST", ruta, { cuerpo, archivos })).codigo, 403, ruta);
  }
  assert.equal(JSON.stringify(h.libro()), antes);
});

test("a shared book has no CFO: its page names none and the CFO's routes are refused, so nothing goes to a model", async (t) => {
  const h = await casa(t);
  const pagina = (await h.pedir(ANA, "GET", RUTAS.tarjetas)).cuerpo;
  assert.match(pagina, /Sin CFO en este hogar: su libro no sale de la Mac\./);
  assert.doesNotMatch(pagina, /href="\/cfo"|action="\/tarjetas\/mensaje"|action="\/semana\/preguntar"/);
  for (const ruta of [RUTAS.tarjetasMensaje, RUTAS.semanaPreguntar, RUTAS.tarjetasPreparadoAbrir]) {
    const r = await h.pedir(ANA, "POST", ruta, { cuerpo: { texto: "¿cuánto gastamos?" } });
    assert.equal(r.codigo, 404, ruta);
    assert.match(desescapar(r.cuerpo), /este hogar no usa CFO: su libro no sale de la Mac y no se envió nada a ningún modelo/);
  }
});

test("a stale button is refused with the book unchanged: another save came first", async (t) => {
  const h = await casa(t);
  const debe = boton(tarjeta(await lista(h, BETO), "Debes a Ana"), "Ya le pagué");
  await pulsar(h, ANA, boton(tarjeta(await lista(h, ANA), "Luz · pagó Beto"), "Poner en duda"));
  const antes = JSON.stringify(h.libro());
  const r = await pulsar(h, BETO, debe);
  assert.equal(r.codigo, 409);
  assert.equal(JSON.stringify(h.libro()), antes);
});

test("the common fund is no person: left out of the people and the box, its own line on the sheets, and no card or button toward it", async (t) => {
  const h = await casa(t, { fondo: true });
  const fondo = h.libro().personas.find((p) => p.es_fondo === 1);
  // Beto puts $1,000 in the fund and the fund pays $300 of bread: it holds $700.
  for (const [actor, a] of [[MAC, { acto: "pago-anotar", de_id: 2, a_id: fondo.id, centavos: 100000, fecha: "2026-10-05" }],
    [MAC, { acto: "gasto-anotar", fecha: "2026-10-06", concepto: "Pan", categoria: "sin-categoria", centavos: 30000, pagador_id: fondo.id, prueba: "dicho", reparto: [1, 2, 3] }]]) {
    const s = simular(h.ctx, actor, a); assert.ok(s.ok, JSON.stringify(s)); assert.ok(aplicar(h.ctx, actor, a, s.token, "2026-10-06T16:00:00Z").ok);
  }
  const estado = h.libro();
  const s = saldosDelLibro({ estado, persona: "titular", via: "app", rol: "capitan", hoy: HOY });
  assert.deepEqual(s.personas.map((p) => p.nombre), ["Ana", "Beto", "Carla"]);
  assert.equal(s.gente, 3);
  assert.deepEqual(s.fondo, [{ nombre: "Fondo común", frase: "tiene $700" }]);
  // A fund that holds money keeps it: no step takes it out, and nobody is told to pay it.
  assert.ok(s.pasos.every((x) => x.de !== "el fondo común" && x.a !== "el fondo común"));
  assert.match(resumenDelMes({ estado, hogar: "Hogar de Ana", mes: "2026-10", hoy: HOY }).texto, /\nFondo común: tiene \$700\n/);
  const pagina = (await h.pedir(BETO, "GET", RUTAS.tarjetas)).cuerpo;
  const personas = JSON.parse(desescapar(/data-personas="([^"]*)"/.exec(pagina)[1]));
  assert.deepEqual(personas.map((p) => p.nombre), ["Ana", "Beto", "Carla"]);
  // $200 goes back from the fund to Beto (it holds $500): Ana notes it, and Beto's card does not quote the fund as saying it.
  const vuelta = { acto: "pago-anotar", de_id: fondo.id, a_id: 2, centavos: 20000, fecha: "2026-10-06" };
  const sv = simular(h.ctx, MAC, vuelta); assert.ok(sv.ok, JSON.stringify(sv)); assert.ok(aplicar(h.ctx, MAC, vuelta, sv.token, "2026-10-06T17:00:00Z").ok);
  const devuelto = tarjeta(await lista(h, BETO), "Te devolvieron dinero del fondo común");
  assert.equal(devuelto.cifra, "$200");
  assert.deepEqual(textos(devuelto), ["No lo veo", "Sí lo recibí"]);
  const delMes = saldosDelLibro({ estado: h.libro(), persona: "titular", via: "app", rol: "capitan", hoy: HOY }).mes.movimientos.map((m) => m.texto);
  assert.ok(delMes.includes("Pago del fondo común a Beto"), delMes.join(" | "));
  // A fund that spent more than it received is owed like anyone: its steps are lines with no button and no card.
  const a = { acto: "gasto-anotar", fecha: "2026-10-07", concepto: "Medicina", categoria: "sin-categoria", centavos: 150000, pagador_id: fondo.id, prueba: "dicho", reparto: [1, 2, 3] };
  const sim = simular(h.ctx, MAC, a); assert.ok(aplicar(h.ctx, MAC, a, sim.token, "2026-10-07T16:00:00Z").ok);
  const corto = h.libro();
  const s2 = saldosDelLibro({ estado: corto, persona: "titular", via: "app", rol: "capitan", hoy: HOY });
  assert.deepEqual(s2.fondo, [{ nombre: "Fondo común", frase: "le faltan $1,000" }]);
  const alFondo = s2.pasos.filter((x) => x.a === "el fondo común");
  assert.ok(alFondo.length > 0 && alFondo.every((x) => !x.boton));
  // An expense the fund paid is still reviewed like any other; what no one is asked for is a payment into it.
  for (const p of LISTA) {
    const { tarjetas } = tarjetasDelLibro({ estado: corto, persona: p.persona, via: "app", rol: p.rol, hoy: HOY });
    assert.deepEqual(tarjetas.filter((x) => x.id.startsWith("debe|")).map((x) => x.titulo).filter((x) => x.includes("fondo")), [], p.persona);
  }
  assert.ok(tarjetasDelLibro({ estado: corto, persona: "hermana", via: "app", rol: "escritura", hoy: HOY }).tarjetas.some((x) => x.titulo === "Medicina · pagó el fondo común"));
  assert.match(resumenDelMes({ estado: corto, hogar: "Hogar de Ana", mes: "2026-10", hoy: HOY }).texto, / pone \$[\d,]+ en el fondo común/);
});

test("on the phone a shared book has no finance pages: an old address lands on its cards, a finance act and the «Gasto» shortcut are refused", async (t) => {
  const h = await casa(t);
  for (const [p, ruta] of [[ANA, RUTAS.tablero], [BETO, RUTAS.pagos], [CARLA, RUTAS.estados], [BETO, RUTAS.anotar]]) {
    const r = await h.pedir(p, "GET", ruta);
    assert.equal(r.codigo, 303, ruta);
    assert.equal(r.cabeceras.location, RUTAS.tarjetas, ruta);
  }
  const acto = await h.pedir(BETO, "POST", RUTAS.anotarSimular, { cuerpo: { texto: "100 pan" } });
  assert.equal(acto.codigo, 404);
  assert.match(desescapar(acto.cuerpo), /este hogar es un libro compartido: no lleva estados de cuenta, cuentas, plan ni CFO, y no se cambió nada/);
  // What every household keeps still answers.
  for (const ruta of [RUTAS.hogares, RUTAS.novedades, RUTAS.tarjetasJs]) assert.equal((await h.pedir(ANA, "GET", ruta)).codigo, 200, ruta);
  // The «Gasto» shortcut reads every answer as JSON, its refusal included.
  const atajo = despacharLibro({ metodo: "POST", ruta: RUTAS.anotarLinea, cuerpo: {}, ctx: { raiz: h.raiz, via: "hogar", tipoDeHogar: "libro-compartido", atajo: { llave: "llave" } }, hoy: HOY });
  assert.equal(atajo.codigo, 404);
  assert.deepEqual(JSON.parse(atajo.cuerpo).motivo, "libro-sin-finanzas");
});

test("«Ya le pagó» notes a payment to someone who cannot say «Ya me pagó»: whoever administers for anyone, the payer for themselves", async (t) => {
  const h = await casa(t);
  conAbuela(h);
  const hoja = (await h.pedir(ANA, "GET", RUTAS.libroSaldos)).cuerpo, deAna = pasosDe(hoja);
  assert.deepEqual(deAna.map((x) => x.fila), [["Carla", "Abuela", "$2,300", "Ya le pagó"], ["Beto", "Abuela", "$1,700", "Ya le pagó"], ["Ana", "Abuela", "$500", "Ya le pagué"]]);
  // The sheet keeps one filled button, on her own step; the others stay secondary.
  assert.deepEqual(deAna.map((x) => x.lleno), [false, false, true]);
  assert.equal(countFilledButtons(hoja), 1);
  assert.deepEqual(pasosDe((await h.pedir(BETO, "GET", RUTAS.libroSaldos)).cuerpo).map((x) => x.fila[3]), [null, "Ya le pagué", null]);
  const carla = deAna[0];
  const r = await h.pedir(ANA, "POST", carla.accion, { cuerpo: { ...carla.campos, volver: "saldos" } });
  assert.equal(r.cabeceras.location, `${RUTAS.libroSaldos}?listo=pago-por-otro`);
  assert.deepEqual(h.libro().pagos.map((p) => [p.de_id, p.a_id, p.centavos, p.estado]), [[3, 4, 230000, "dicho"]]);
  assert.match((await h.pedir(ANA, "GET", `${RUTAS.libroSaldos}?listo=pago-por-otro`)).cuerpo, /Anotado: el pago ya cuenta\./);
  // What Beto says he paid her waits for whoever administers, since Abuela cannot say «Sí lo recibí».
  const beto = pasosDe((await h.pedir(BETO, "GET", RUTAS.libroSaldos)).cuerpo).find((x) => x.fila[3]);
  await h.pedir(BETO, "POST", beto.accion, { cuerpo: { ...beto.campos, volver: "saldos" } });
  const espera = tarjeta(await lista(h, ANA), "Beto dice que le pagó a Abuela");
  assert.match(espera.html, /Abuela no usa la app, así que lo confirmas tú/);
  assert.deepEqual(textos(espera), ["Poner en duda", "Confirmar"]);
  assert.ok(!tarjetasDe(await lista(h, ANA)).some((x) => x.id === `confirmar|${h.libro().pagos[0].id}`), "her own note needs no confirming");
  // A receiver who only reads cannot say it either: Carla, owed $9,000 she paid, gets her payments noted by whoever administers.
  const estado = h.libro();
  const gastos = [...estado.gastos, { ...estado.gastos[0], id: 99, concepto: "Renta", centavos: 900000, pagador_id: 3, partes: [1, 2, 4].map((persona_id) => ({ persona_id, peso: 1 })) }];
  const pasos = saldosDelLibro({ estado: { ...estado, gastos }, persona: "titular", via: "app", rol: "capitan", hoy: HOY }).pasos.filter((x) => x.a === "Carla");
  assert.ok(pasos.length && pasos.every((x) => x.boton?.texto === "Ya le pagó" || x.boton?.texto === "Ya le pagué"), JSON.stringify(pasos));
});

test("«Adjuntar recibo» keeps a receipt on an expense already noted: on the doubt its author answers, and for whoever administers", async (t) => {
  const h = await casa(t);
  // Only the author or whoever administers corrects an expense, so Beto reviews Ana's with no receipt to attach.
  assert.ok(tarjetasDe(await lista(h, BETO)).filter((x) => x.id.startsWith("revisar|")).every((x) => !textos(x).includes("Adjuntar recibo")));
  await pulsar(h, BETO, boton(tarjeta(await lista(h, BETO), "Farmacia · pagó Ana"), "Poner en duda"));
  const duda = tarjeta(await lista(h, ANA), "Beto puso en duda Farmacia");
  assert.deepEqual(textos(duda), ["Adjuntar recibo", "Retirarlo", "Sigue igual"]);
  const adjunto = boton(duda, "Adjuntar recibo");
  assert.equal(adjunto.accion, RUTAS.libroAnotar);
  // With no file nothing is saved.
  const sinArchivo = await h.pedir(ANA, "POST", adjunto.accion, { archivos: multipart(adjunto.campos) });
  assert.match(desescapar(sinArchivo.cuerpo), /elige la foto o el PDF del recibo; no se guardó nada/);
  const r = await adjuntar(h, ANA, adjunto, { nombre: "ticket.png", bytes: PNG });
  assert.equal(r.codigo, 303, r.cuerpo);
  assert.match(r.cabeceras.location, /listo=gasto-recibo/);
  const g = h.libro().gastos.find((x) => x.concepto === "Farmacia");
  assert.deepEqual([g.estado, g.prueba, g.centavos, g.pagador_id, g.partes.map((p) => p.persona_id)], ["anotado", "con-recibo", 90000, 1, [1, 2, 3]]);
  const sha = createHash("sha256").update(PNG).digest("hex");
  assert.ok(readFileSync(join(h.ctx.dirDatos, "libro", "recibos", `${sha}.png`)).equals(PNG));
  // The same correction cannot be saved through a card's button, and a receipt sent after the expense changed is refused.
  assert.equal((await h.pedir(ANA, "POST", RUTAS.libroActo, { cuerpo: { acto: "gasto-corregir", id: String(g.id), token: adjunto.campos.token } })).codigo, 400);
  const viejo = boton(tarjeta(await lista(h, ANA), "Luz · pagó Beto"), "Adjuntar recibo");
  await pulsar(h, BETO, boton(tarjeta(await lista(h, BETO), "Gas · pagó Carla"), "Poner en duda"));
  const antes = JSON.stringify(h.libro());
  assert.equal((await adjuntar(h, ANA, viejo, { nombre: "luz.png", bytes: PNG })).codigo, 409);
  assert.equal(JSON.stringify(h.libro()), antes);
});

test("a payment into the fund waits for whoever administers to confirm it, and a doubt reaches whoever said it with «Retirarlo» and «Sigue igual»", async (t) => {
  const h = await casa(t, { fondo: true });
  const fondo = h.libro().personas.find((p) => p.es_fondo === 1);
  const puse = await h.pedir(BETO, "POST", RUTAS.libroFondo, { cuerpo: { que: "puse", monto: "1,000" } });
  assert.equal(puse.cabeceras.location, `${RUTAS.libroSaldos}?listo=fondo-puse`);
  assert.deepEqual(h.libro().pagos.map((p) => [p.de_id, p.a_id, p.centavos, p.estado]), [[2, fondo.id, 100000, "dicho"]]);
  const espera = tarjeta(await lista(h, ANA), "Beto dice que puso dinero en el fondo común");
  assert.equal(espera.cifra, "$1,000");
  assert.deepEqual(textos(espera), ["Poner en duda", "Confirmar"]);
  assert.ok(!tarjetasDe(await lista(h, BETO)).some((x) => x.id.startsWith("confirmar|")));
  await pulsar(h, ANA, boton(espera, "Poner en duda"));
  assert.equal(h.libro().pagos[0].estado, "en-duda");
  const duda = tarjeta(await lista(h, BETO), "Ana puso en duda tu pago al fondo común");
  assert.deepEqual(textos(duda), ["Retirarlo", "Sigue igual"]);
  // «Retirarlo» asks first, in the words of the payment, and saves nothing yet.
  const pregunta = await pulsar(h, BETO, boton(duda, "Retirarlo"));
  assert.match(pregunta.cuerpo, /Antes de guardar<\/b> · Tu pago de \$1,000 al fondo común deja de contar en los saldos\./);
  assert.deepEqual(textos(tarjeta(pregunta.cuerpo, "Retirar tu pago")), ["Retirarlo", "No retirarlo"]);
  assert.equal(h.libro().pagos[0].estado, "en-duda");
  assert.equal((await pulsar(h, BETO, boton(duda, "Sigue igual"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "dicho");
  assert.equal((await pulsar(h, ANA, boton(tarjeta(await lista(h, ANA), "Beto dice que puso dinero en el fondo común"), "Confirmar"))).codigo, 303);
  assert.equal(h.libro().pagos[0].estado, "confirmado");
  assert.ok(!tarjetasDe(await lista(h, ANA)).some((x) => x.id.startsWith("confirmar|")));
});

test("the fund's notes on the phone: «300 pan fondo» is an expense the fund paid, and «Anotar en el fondo» notes money put in or given back", async (t) => {
  const h = await casa(t, { fondo: true });
  const fondo = h.libro().personas.find((p) => p.es_fondo === 1);
  const pagina = (await h.pedir(BETO, "GET", RUTAS.tarjetas)).cuerpo;
  assert.deepEqual(JSON.parse(desescapar(/data-fondo="([^"]*)"/.exec(pagina)[1])), { id: fondo.id, nombre: "Fondo común" });
  const gente = [{ id: 1, nombre: "Ana", peso: 1 }, { id: 2, nombre: "Beto", peso: 1 }, { id: 3, nombre: "Carla", peso: 1 }];
  const linea = leerLineaDelLibro("300 pan fondo", gente, 2, { id: fondo.id, nombre: "Fondo común" });
  assert.deepEqual(linea, { tipo: "gasto", centavos: 30000, concepto: "Pan", pagador_id: fondo.id });
  assert.equal(destinoDelLibro(linea, { hogar: "Hogar de Ana", personas: gente, conRecibo: false, fondo: { id: fondo.id, nombre: "Fondo común" } }, pesos),
    "Gasto compartido en Hogar de Ana · pagó el fondo común · $100 a cada uno");
  assert.equal((await h.pedir(BETO, "POST", RUTAS.libroAnotar, { archivos: caja("300 pan fondo") })).codigo, 303);
  assert.deepEqual([h.libro().gastos.at(-1).concepto, h.libro().gastos.at(-1).pagador_id], ["Pan", fondo.id]);
  // The sheet folds the fund's two notes; only whoever administers says what the fund gave back.
  const deAna = (await h.pedir(ANA, "GET", RUTAS.libroSaldos)).cuerpo;
  assert.match(deAna, /<details class="lb-fondo"><summary>Anotar en el fondo<\/summary>/);
  assert.match(deAna, /El fondo le devolvió a/);
  const deBeto = (await h.pedir(BETO, "GET", RUTAS.libroSaldos)).cuerpo;
  assert.match(deBeto, /Lo puse en el fondo/);
  assert.doesNotMatch(deBeto, /El fondo le devolvió a/);
  assert.doesNotMatch((await h.pedir(CARLA, "GET", RUTAS.libroSaldos)).cuerpo, /<details class="lb-fondo"/);
  const r = await h.pedir(ANA, "POST", RUTAS.libroFondo, { cuerpo: { que: "devolvio", monto: "50", a_id: "3" } });
  assert.equal(r.cabeceras.location, `${RUTAS.libroSaldos}?listo=fondo-devolvio`);
  assert.deepEqual(h.libro().pagos.map((p) => [p.de_id, p.a_id, p.centavos, p.estado]), [[fondo.id, 3, 5000, "dicho"]]);
  // Beto cannot say the fund gave money back, nor note an amount the box would not read: the sheet comes back saying so.
  const antes = JSON.stringify(h.libro());
  const devolvio = await h.pedir(BETO, "POST", RUTAS.libroFondo, { cuerpo: { que: "devolvio", monto: "50", a_id: "2" } });
  assert.equal(devolvio.cabeceras?.location, undefined);
  assert.match(desescapar(devolvio.cuerpo), /sólo quien pagó, o quien administra, dice ese pago/);
  const mucho = await h.pedir(BETO, "POST", RUTAS.libroFondo, { cuerpo: { que: "puse", monto: "mucho" } });
  assert.match(desescapar(mucho.cuerpo), /ese monto no sirve: escribe pesos y, si hace falta, centavos/);
  assert.equal(JSON.stringify(h.libro()), antes);
});
