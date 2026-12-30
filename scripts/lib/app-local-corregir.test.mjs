// P2 «Corregir un mes» con el renglón del PDF al lado (SPEC-app-local§8, §9, §10, §11; PR 5,
// recibo 0338), por el despacho de la app y con los hijos REALES: `cargar plan-item` resuelve el
// documento, `ingesta-pdf --detalle-json` lo lee, `pdftoppm` recorta el renglón e `ingesta-pdf
// --manual --plan-json --escribir` escribe. Lo que sólo se mide por HTTP (la cookie, la CSP) está en
// `ops-app.test.mjs`.
//
// Material SINTÉTICO: un árbol `data/estados_cuenta` de descarte con UN estado fabricado desde
// `tests/fixtures/pdf-estado/` (el mismo que cuadra con una corrección en `ingesta-contrato.test.mjs`)
// y un ledger sembrado. Ningún test lee `data/`.
//
// Correr: node --test scripts/lib/app-local-corregir.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { manejar } from "./app-local/app.mjs";
import { juzgar } from "./app-local/portero.mjs";
import { RUTAS, CAUSAS_DE_CORRECCION_APP, COMPONENTES_DE_ASERCION_APP, CSP_APP_LOCAL } from "./app-local/contrato.mjs";
import { MODOS_DE_FALLO, CAMPOS_ASERCION } from "./correccion-manual.mjs";
import { correr } from "./verificar-receptor.mjs";
import { PREFIJO_TEMPORAL, geometriaDeDetalle, pngDeRenglon } from "./acciones/recorte.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { sembrarLedger } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(ROOT, "tests", "fixtures", "pdf-estado", "estado-santander-debito-manual-importe.xhtml");
const CARPETA = "_cuentas/santander";
const PERIODO = "2026-01";
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

/** Un mundo de descarte: raíz con el estado, ledger sembrado, archivos del capitán y la caché. */
async function mundo() {
  const dir = mkdtempSync(join(tmpdir(), "app-corregir-"));
  const raiz = join(dir, "raiz");
  const carpeta = join(raiz, "data", "estados_cuenta", ...CARPETA.split("/"));
  mkdirSync(carpeta, { recursive: true });
  const pdf = join(carpeta, `estado-${PERIODO}.pdf`);
  writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(FIXTURE, "utf8"))));
  const db = join(dir, "l.sqlite");
  await sembrarLedger("grupos", db, { raiz: ROOT });
  const llamadas = [];
  const ejecutar = (args, opciones) => { llamadas.push(args.map(String)); return correr(args, opciones); };
  const ctx = {
    rutas: {
      db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"),
      taxonomia: join(ROOT, "taxonomy.json"), geometria: join(dir, "geometria"), revisiones: join(dir, "revisiones.json"),
    },
    raiz, hoy: "2026-10-27", apagar: () => {}, ejecutar,
  };
  const pedir = (metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx });
  return { dir, raiz, pdf, db, ctx, pedir, llamadas, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);

/** Los formularios POST de una página: acción, ocultos y botones (como el lector de `app-local.test`). */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
    botones: [...dentro.matchAll(/<button([^>]*)>/g)].map(([, attrs]) => ({
      name: attrs.match(/ name="([^"]+)"/)?.[1] ?? null,
      value: desescapar(attrs.match(/ value="([^"]*)"/)?.[1] ?? ""),
    })),
  }));
}
const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));
const conBoton = (name, value) => (f) => f.botones.some((b) => b.name === name && b.value === value);
const elegirDe = (html) => formDe(html, RUTAS.corregirElegir, conBoton("ref", "p2:4"));
/** Envía un formulario como el navegador: sus ocultos, lo tecleado y el botón apretado. */
const enviar = (m, form, { boton = null, extra = {} } = {}) => m.pedir("POST", form.action, {
  cuerpo: { ...form.ocultos, ...extra, ...(boton ? { [boton.name]: boton.value } : {}) },
});
const consultaDe = (src) => Object.fromEntries(new URLSearchParams(desescapar(src).split("?")[1]));
const srcs = (html) => [...html.matchAll(/\bsrc="([^"]*)"/g)].map((x) => x[1]);
const altoPng = (png) => png.readUInt32BE(20);
const temporalesDeRecorte = () => readdirSync(tmpdir()).filter((n) => n.startsWith(PREFIJO_TEMPORAL)).sort();
const pngsEn = (dir) => readdirSync(dir).filter((n) => n.toLowerCase().endsWith(".png")).sort();

function filasYAprendizaje(db) {
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return {
      filas: h.prepare("SELECT fecha, descripcion, monto_centavos, linea_hash FROM transaccion ORDER BY fecha, descripcion, monto_centavos").all().map((x) => ({ ...x })),
      aprendizaje: h.prepare("SELECT perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion, delta_glifos, n_cambios_glifo, campos_provistos FROM aprendizaje_ingesta ORDER BY id").all().map((x) => ({ ...x })),
    };
  } finally { h.close(); }
}

async function verMes(m) {
  const r = await m.pedir("GET", RUTAS.corregir, { consulta: { institucion: "santander", periodo: PERIODO } });
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
  return r.cuerpo;
}

test("§P2-1 · the month is read through the plan: each row has its «Corregir línea M de la página N» button and its <img src=\"/recorte?…\">, nothing from outside", async () => {
  const m = await mundo();
  try {
    const html = await verMes(m);
    const refs = formularios(html).filter((f) => f.action === RUTAS.corregirElegir).flatMap((f) => f.botones.map((b) => b.value));
    assert.deepEqual(refs, ["p2:2", "p2:3", "p2:4", "p2:5"]);
    const rotulos = [...html.matchAll(/name="ref" value="p2:\d">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(rotulos, ["Corregir línea 2 de la página 2", "Corregir línea 3 de la página 2", "Corregir línea 4 de la página 2", "Corregir línea 5 de la página 2"]);
    // Control positivo: la pantalla del capitán SÍ trae lo que el estado imprime (D2).
    assert.ok(html.includes("TRASPASO"), "la descripción del renglón no se dibujó");
    // La ÚNICA carga de recurso es el recorte, del MISMO origen, y una por renglón (y su página entera).
    const s = srcs(html);
    assert.ok(s.length >= refs.length);
    for (const x of s) assert.match(x, /^\/recorte\?/);
    for (const re of [/<script/i, /<link/i, /url\(/i, /:\/\//, /\son[a-z]+=/i]) assert.doesNotMatch(html.replace(ETIQUETAS_DE_APP, ""), re);
    const q = consultaDe(s[0]);
    assert.deepEqual(Object.keys(q).sort(), ["base", "institucion", "periodo", "ref", "sha"]);
    assert.equal(q.sha, sha(m.pdf), "el sha del recorte no es el del documento del plan");
    // «fila ausente» es un botón desde el principio: el renglón que falta no se puede tocar.
    assert.ok(formDe(html, RUTAS.corregirCausa, conBoton("modo", "fila-ausente")), "falta el botón de fila ausente");
  } finally { m.cerrar(); }
});

test("§P2-2 · /recorte sirve UN renglón en PNG desde RAM: alto ≥ un PASO, sin temporal ni *.png que sobreviva, caché sin texto", async () => {
  const m = await mundo();
  try {
    const html = await verMes(m);
    // La página sembró la geometría en el MISMO acto (los <img> no relanzan la extracción).
    const cache = readdirSync(m.ctx.rutas.geometria);
    assert.equal(cache.length, 1);
    const crudo = readFileSync(join(m.ctx.rutas.geometria, cache[0]), "utf8");
    const geo = JSON.parse(crudo);
    assert.ok(geo.every((g) => Object.keys(g).sort().join(",") === "pagina,paso,ref,y0"));
    // BARRIDA DE CENTINELAS: ni una palabra ni una cifra del documento en la caché.
    const detalle = JSON.parse(spawnSync(process.execPath, [join(ROOT, "scripts", "ingesta-pdf.mjs"), "--file", m.pdf, "--institucion", CARPETA, "--periodo", PERIODO, "--perfil", "santander-débito", "--dry-run", "--detalle-json"], { cwd: ROOT, encoding: "utf8" }).stdout);
    for (const f of detalle.filas) {
      for (const pieza of [...String(f.descripcion).split(/\s+/).filter((p) => p.length >= 4), f.fecha, String(Math.abs(f.monto_centavos))]) {
        assert.equal(crudo.includes(pieza), false, `la caché contiene «${pieza}»`);
      }
    }

    const antesTmp = temporalesDeRecorte();
    const antesCwd = pngsEn(ROOT);
    const llamadasAntes = m.llamadas.length;
    const r = await m.pedir("GET", RUTAS.recorte, { consulta: consultaDe(srcs(html)[0]) });
    assert.equal(r.codigo, 200);
    assert.equal(r.tipo, "image/png");
    assert.deepEqual([...r.cuerpo.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // El PASO medido APARTE, desde la lectura (no desde la caché que se está juzgando): la distancia
    // entre los topes de dos renglones consecutivos de la página.
    const ys = detalle.filas.filter((f) => f.pagina === geo[0].pagina).map((f) => f.y0).sort((a, b) => a - b);
    const paso = ys[1] - ys[0];
    assert.ok(paso > 10, `paso medido ${paso}`);
    assert.ok(Math.abs(geo[0].paso - paso) < 1, `la caché dice paso ${geo[0].paso}, la lectura ${paso}`);
    assert.ok(altoPng(r.cuerpo) >= Math.floor(paso * 2), `alto ${altoPng(r.cuerpo)}px < un paso (${paso} pt a 144 dpi)`);
    // Sólo `plan-item` (para atar el sha): la geometría salió de la caché, no de otra extracción.
    assert.ok(m.llamadas.slice(llamadasAntes).every((a) => !a.some((x) => x.endsWith("ingesta-pdf.mjs"))), "el recorte releyó el documento");
    assert.deepEqual(temporalesDeRecorte(), antesTmp, "un temporal del recorte sobrevivió a la petición");
    assert.deepEqual(pngsEn(ROOT), antesCwd, "el recorte dejó un *.png en el cwd");
    assert.equal(existsSync(join(m.raiz, "output")), false, "el recorte tocó output/");

    // «Ver la página entera»: la misma ruta con la banda completa (más alta que el renglón).
    const entera = srcs(html).find((x) => x.includes("banda=pagina"));
    assert.ok(entera, "falta «ver la página entera»");
    const p = await m.pedir("GET", RUTAS.recorte, { consulta: consultaDe(entera) });
    assert.equal(p.codigo, 200);
    assert.ok(altoPng(p.cuerpo) > altoPng(r.cuerpo) * 5);
  } finally { m.cerrar(); }
});

test("§P2-3 · fail-closed al plan: sha ajeno 409 y CERO bytes (sin leer el detalle); ruta inventada o parámetro de más 400 nombrado; ref ajena 409", async () => {
  const m = await mundo();
  try {
    const html = await verMes(m);
    const q = consultaDe(srcs(html)[0]);
    rmSync(m.ctx.rutas.geometria, { recursive: true, force: true });
    let antes = m.llamadas.length;
    const ajeno = await m.pedir("GET", RUTAS.recorte, { consulta: { ...q, sha: "0".repeat(64) } });
    assert.equal(ajeno.codigo, 409);
    assert.equal(ajeno.cuerpo.length, 0, "un sha ajeno devolvió bytes");
    assert.ok(m.llamadas.slice(antes).every((a) => !a.some((x) => x.endsWith("ingesta-pdf.mjs"))), "un sha ajeno alcanzó la lectura del documento");
    assert.equal(existsSync(m.ctx.rutas.geometria), false, "un sha ajeno sembró geometría");

    const inventada = await m.pedir("GET", RUTAS.recorte, { consulta: { ...q, institucion: "inventada" } });
    // El plan no ofrece nada (no distingue un emisor ya ingerido de uno inexistente): cerrado y veraz, sin bytes.
    assert.equal(inventada.codigo, 409);
    assert.match(inventada.cuerpo, /mes-sin-nada-que-cargar/);
    assert.equal(inventada.tipo.startsWith("text/html"), true);

    antes = m.llamadas.length;
    const ruta = await m.pedir("GET", RUTAS.recorte, { consulta: { ...q, archivo: m.pdf } });
    assert.equal(ruta.codigo, 400);
    assert.match(ruta.cuerpo, /archivo-fuera-de-la-carpeta/);
    assert.equal(m.llamadas.length, antes, "un parámetro de ruta llegó a correr un hijo");

    const incompleta = await m.pedir("GET", RUTAS.recorte, { consulta: { ...q, ref: "../../etc" } });
    assert.equal(incompleta.codigo, 400);
    assert.match(incompleta.cuerpo, /peticion-incompleta/);

    const ajena = await m.pedir("GET", RUTAS.recorte, { consulta: { ...q, ref: "p9:9" } });
    assert.equal(ajena.codigo, 409);
    assert.match(ajena.cuerpo, /fila-no-esta/);
  } finally { m.cerrar(); }
});

test("§P2-4 · sin la cookie de sesión, /recorte es 403 `sin-sesion` como toda ruta (el portero no lo exceptúa)", () => {
  const v = juzgar({ metodo: "GET", ruta: RUTAS.recorte, consulta: {}, host: "127.0.0.1:8096", origin: undefined, cookie: undefined },
    { puerto: 8096, entrada: null, sesiones: new Set(["a".repeat(64)]), ahora: 1 });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "sin-sesion");
  assert.match(CSP_APP_LOCAL, /(^|; )img-src 'self'(;|$)/);
  // La CSP de las DEMÁS superficies sigue sin `img-src` (la excepción es sólo de `--app`).
  const receptor = readFileSync(join(ROOT, "scripts", "onboarding-formulario.mjs"), "utf8");
  assert.match(receptor, /"content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"/);
  assert.match(receptor, /const CABECERAS_APP_LOCAL = Object\.freeze\(\{[^}]*"content-security-policy": CSP_APP_LOCAL/);
});

test("§P2-5 · la ref se TOCA y la causa es un BOTÓN; el conjunto simula antes de escribir y deja las MISMAS filas y el MISMO aprendizaje que la terminal", async () => {
  const m = await mundo();
  const gemelo = join(m.dir, "terminal.sqlite");
  copyFileSync(m.db, gemelo);
  try {
    let html = await verMes(m);
    // 1 · tocar el renglón p2:4 (la ref nunca se teclea: viaja en el botón).
    const elegir = formDe(html, RUTAS.corregirElegir, conBoton("ref", "p2:4"));
    let r = await enviar(m, elegir, { boton: { name: "ref", value: "p2:4" } });
    assert.equal(r.codigo, 200);
    html = r.cuerpo;
    assert.match(html, /cor-fila cor-elegida" id="fila-p2:4"/);
    // The chosen row reads in words everywhere a person sees it: the list, the footer, the alt text; the raw reference only travels in attributes.
    const visible = html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<(?!img\b)[^>]*>/g, " ").replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, " $1 ");
    assert.match(visible, /Fila elegida:\s+línea 4 de la página 2/);
    assert.doesNotMatch(visible, /\bp2:\d\b/);
    assert.match(html, /<span class="cor-fecha">\d{1,2} \w{3} \d{4}<\/span>/, "a statement date keeps the year it was read with");
    // 2 · las cinco causas son botones, y ninguna se teclea.
    const causas = formDe(html, RUTAS.corregirCausa);
    assert.deepEqual(causas.botones.map((b) => b.value).sort(), [...MODOS_DE_FALLO].sort());
    assert.equal(causas.ocultos.ref, "p2:4");
    r = await enviar(m, causas, { boton: { name: "modo", value: "importe-mal-leido" } });
    assert.equal(r.codigo, 200);
    html = r.cuerpo;
    // 3 · el importe del papel (lo único que se teclea) → la simulación del conjunto entero.
    const campos = formDe(html, RUTAS.corregirSimular);
    assert.equal(campos.ocultos.modo, "importe-mal-leido");
    assert.equal(campos.ocultos.ref, "p2:4");
    assert.equal(formDe(html, RUTAS.corregirGuardar), undefined, "un botón de escribir sin simulación");
    const ledgerAntes = sha(m.db);
    r = await enviar(m, campos, { extra: { importe: "2300.00" } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.equal(sha(m.db), ledgerAntes, "simular escribió el ledger");
    html = r.cuerpo;
    const guardar = formDe(html, RUTAS.corregirGuardar);
    assert.ok(guardar?.ocultos.token, "la simulación que cierra no ofreció escribir");
    // Un token que no es el del plan: 409 y nada escrito.
    const ajeno = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, token: "f".repeat(64) } });
    assert.equal(ajeno.codigo, 409);
    assert.equal(sha(m.db), ledgerAntes, "un token ajeno escribió");
    // 4 · escribir: UN acto, y la causa queda registrada para el aprendizaje.
    r = await enviar(m, guardar);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.match(r.cuerpo, /Ingesta, aserción y aprendizaje escritos en un solo acto/);
    // Tras guardar el mes ENTRÓ: el plan ya no lo ofrece. Todo recorte que el acuse referencie debe
    // cargar (PNG 200), y recargar P2 dice la verdad (el mes ya no tiene nada por cargar), no «archivo fuera».
    for (const src of srcs(r.cuerpo)) {
      const c = await m.pedir("GET", RUTAS.recorte, { consulta: consultaDe(src) });
      assert.equal(c.codigo, 200, `recorte del acuse roto: ${src}`);
      assert.equal(c.tipo, "image/png");
    }
    const recarga = await m.pedir("GET", RUTAS.corregir, { consulta: { institucion: "santander", periodo: PERIODO } });
    assert.equal(recarga.codigo, 409);
    assert.doesNotMatch(recarga.cuerpo, /archivo-fuera-de-la-carpeta/);
    assert.match(recarga.cuerpo, /mes-sin-nada-que-cargar/);
    const app = filasYAprendizaje(m.db);
    assert.ok(app.aprendizaje.some((a) => a.modo_fallo === "importe-mal-leido" && a.fila_ref === "p2:4"), "la causa no quedó registrada");

    // IDENTIDAD con la terminal (`ops/dev/corregir.sh manual`): las mismas respuestas por el prompt.
    const t = spawnSync(process.execPath, [join(ROOT, "scripts", "ingesta-pdf.mjs"), "--file", relative(ROOT, m.pdf), "--institucion", CARPETA, "--periodo", PERIODO, "--perfil", "santander-débito", "--db", gemelo, "--manual"],
      { cwd: ROOT, encoding: "utf8", input: "2\np2:4\n2300.00\n\ns\n" });
    assert.equal(t.status, 0, t.stderr);
    assert.deepEqual(app, filasYAprendizaje(gemelo));
  } finally { m.cerrar(); }
});

test("§P2-6 · un conjunto que no cierra se DICE (aserción · cuadre · lados) sin botón de escribir; «fila ausente» no pide renglón", async () => {
  const m = await mundo();
  try {
    let html = await verMes(m);
    const causas = formDe(html, RUTAS.corregirCausa);
    assert.equal(causas.ocultos.ref, undefined, "sin renglón elegido no viaja ninguna ref");
    let r = await enviar(m, causas, { boton: { name: "modo", value: "fila-ausente" } });
    assert.equal(r.codigo, 200);
    html = r.cuerpo;
    const campos = formDe(html, RUTAS.corregirSimular);
    assert.equal(campos.ocultos.modo, "fila-ausente");
    assert.equal(campos.ocultos.ref, undefined);
    r = await enviar(m, campos, { extra: { fecha: "2026-01-20", descripcion: "RENGLON INVENTADO", importe: "1.00", direccion: "cargo" } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.match(r.cuerpo, /todavía no cierra/);
    assert.match(r.cuerpo, /cuadre exacto<\/span><b>no/);
    assert.equal(formDe(r.cuerpo, RUTAS.corregirGuardar), undefined, "un conjunto que no cierra ofreció escribir");
    // Descartar la revisión no escribe el libro y vuelve al detalle.
    const vaciar = formDe(r.cuerpo, RUTAS.corregirDescartar);
    const antes = sha(m.db);
    const v = await enviar(m, vaciar);
    assert.equal(v.codigo, 200);
    assert.equal(sha(m.db), antes);
    // Un formulario sin la huella del documento no nombra ninguna fila (SPEC-app-local§5).
    const sinHuella = await enviar(m, { ...elegirDe(html), ocultos: { ...elegirDe(html).ocultos, sha: "" } }, { boton: { name: "ref", value: "p2:4" } });
    assert.equal(sinHuella.codigo, 400);
    assert.match(sinHuella.cuerpo, /fila-sin-huella/);
    // Una ref que no está en el detalle de esta lectura no se elige.
    const fuera = await enviar(m, { ...formDe(html, RUTAS.corregirCausa), ocultos: { ...formDe(html, RUTAS.corregirCausa).ocultos, ref: "p9:9" } }, { boton: { name: "modo", value: "importe-mal-leido" } });
    assert.equal(fuera.codigo, 409);
  } finally { m.cerrar(); }
});

test("§P2-7 · los vocabularios cerrados del contrato son los del juez manual (las cinco causas, los cinco componentes)", () => {
  assert.deepEqual([...CAUSAS_DE_CORRECCION_APP].sort(), [...MODOS_DE_FALLO].sort());
  assert.deepEqual([...COMPONENTES_DE_ASERCION_APP].sort(), [...CAMPOS_ASERCION].sort());
});

test("§9 · de la LECTURA REAL al PNG: la banda sale del PASO; con `y1 − y0` (≈0 pt en esta fixture) saldría vacía", async () => {
  const m = await mundo();
  try {
    const detalle = JSON.parse(spawnSync(process.execPath, [join(ROOT, "scripts", "ingesta-pdf.mjs"), "--file", m.pdf, "--institucion", CARPETA, "--periodo", PERIODO, "--perfil", "santander-débito", "--dry-run", "--detalle-json"], { cwd: ROOT, encoding: "utf8" }).stdout);
    const alto = Math.max(...detalle.filas.map((f) => f.y1 - f.y0));
    assert.ok(alto < 1, `la fixture ya no tiene palabras sin alto (y1−y0 = ${alto})`);
    const g = geometriaDeDetalle(detalle);
    for (const fila of g) {
      assert.ok(fila.paso > 10, `${fila.ref}: paso ${fila.paso}`);
      const png = pngDeRenglon(m.pdf, fila);
      assert.ok(altoPng(png) >= Math.floor(fila.paso * 2), `${fila.ref}: ${altoPng(png)}px < un paso`);
    }
  } finally { m.cerrar(); }
});

test("§6.5 · `<img src=\"/recorte?…\">` `<script src=\"/gasto.js\">` y `<script src=\"/tarjetas.js\">` son las ÚNICAS referencias con `src=` de todo el código (tres excepciones nombradas)", () => {
  const hallazgos = [];
  const recorrer = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      if (n.isDirectory()) { if (!["node_modules", ".git"].includes(n.name)) recorrer(p); continue; }
      if (!/\.(mjs|js|sh)$/.test(n.name) || /\.test\.mjs$/.test(n.name)) continue;
      readFileSync(p, "utf8").split("\n").forEach((l, i) => {
        if (/^\s*(\/\/|\*|\/\*\*|#)/.test(l)) return; // la prosa NOMBRA lo prohibido; se juzga lo que corre
        if (/<img\b|\bsrc\s*=/i.test(l)) hallazgos.push(`${relative(ROOT, p)}:${i + 1}`);
      });
    }
  };
  for (const d of ["scripts", "ops"]) recorrer(join(ROOT, d));
  // TRES, nombradas: la imagen del recorte (D4), el script ACOTADO de «Tu gasto» (D-GASTO 2026-11-11) y el de «Tus tarjetas» (la línea de destino de su caja de mensaje).
  assert.equal(hallazgos.length, 3, hallazgos.join("\n"));
  assert.match(hallazgos[2], /^scripts\/lib\/app-local\/pantallas\/tarjetas\.mjs:\d+$/);
  assert.match(readFileSync(join(ROOT, "scripts/lib/app-local/pantallas/tarjetas.mjs"), "utf8").split("\n")[Number(hallazgos[2].split(":")[1]) - 1], /<script src="\$\{RUTAS\.tarjetasJs\}" defer><\/script>/, "el script de «Tus tarjetas» es exactamente éste, same-origin y diferido");
  assert.match(hallazgos[0], /^scripts\/lib\/app-local\/pantallas\/corregir\.mjs:\d+$/);
  assert.match(hallazgos[1], /^scripts\/lib\/app-local\/pantallas\/gasto\.mjs:\d+$/);
  const linea = readFileSync(join(ROOT, "scripts/lib/app-local/pantallas/corregir.mjs"), "utf8").split("\n")[Number(hallazgos[0].split(":")[1]) - 1];
  assert.match(linea, /<img src="\$\{esc\(srcDeRecorte\(/);
  const lineaGasto = readFileSync(join(ROOT, "scripts/lib/app-local/pantallas/gasto.mjs"), "utf8").split("\n")[Number(hallazgos[1].split(":")[1]) - 1];
  assert.match(lineaGasto, /<script src="\$\{RUTAS\.gastoJs\}" defer><\/script>/, "el script de «Tu gasto» es exactamente éste, same-origin y diferido");
  assert.match(readFileSync(join(ROOT, "scripts/lib/app-local/pantallas/corregir.mjs"), "utf8"), /return `\$\{RUTAS\.recorte\}\?\$\{q\}`;/);
});

test("§8 · el temporal del recorte es 0700 y no sobrevive; nada de esto escribe en `output/` ni en `data/`", () => {
  const fuente = readFileSync(join(ROOT, "scripts", "lib", "acciones", "recorte.mjs"), "utf8");
  assert.doesNotMatch(fuente.split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n"), /["'`]output\b|join\([^)]*"output"/);
  let visto = null;
  pngDeRenglon("x.pdf", { pagina: 1, y0: 10, paso: 12 }, (_b, args, o) => {
    visto = o.cwd;
    assert.equal(statSync(o.cwd).mode & 0o777, 0o700);
    assert.ok(args.at(-1).startsWith(o.cwd), "el prefijo de salida no está en el temporal");
    writeFileSync(`${args.at(-1)}.png`, "png");
  });
  assert.equal(existsSync(visto), false);
});

test("§P2-8 · «que lo intente la máquina» también simula antes: un token ajeno es 409 y el CLI decide sobre los bytes (aquí no cierra: nada escrito)", async () => {
  const m = await mundo();
  try {
    const html = await verMes(m);
    const r = await enviar(m, formDe(html, RUTAS.corregirAutoSimular));
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    const guardar = formDe(r.cuerpo, RUTAS.corregirAutoGuardar);
    assert.ok(guardar?.ocultos.token, "el intento automático no se firmó antes de ofrecerse");
    const antes = sha(m.db);
    const ajeno = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, token: "e".repeat(64) } });
    assert.equal(ajeno.codigo, 409);
    assert.match(ajeno.cuerpo, /simulacion-caducada/);
    assert.equal(sha(m.db), antes);
    // Este estado sintético necesita una corrección del capitán: la máquina sola no lo hace cuadrar.
    const propio = await enviar(m, guardar);
    assert.equal(propio.codigo, 409);
    assert.match(propio.cuerpo, /ingesta-rechazo/);
    assert.equal(filasYAprendizaje(m.db).aprendizaje.length, 0, "el intento automático escribió aprendizaje");
  } finally { m.cerrar(); }
});

// ── El CSV del banco como referencia (FINC-321; intención: la petición del capitán en FINC-154) ──
// Importe del CSV del banco: cargo +, abono −; el estado lo lee con el signo contrario. El renglón p2:4
// se lee 2,800.00 y el estado imprime 2,300.00.
const csvDeBanco = (p24) => ["Fecha,Descripción,Importe", "2026-01-03,x,-5000.00", "2026-01-07,x,1200.00", `2026-01-15,x,${p24}`, "2026-01-28,x,-500.00"].join("\n");

test("§CSV-1 · el CSV del banco simula, firma y corrige el importe distinto: el mes entra exacto y la huella lo dice", async () => {
  const m = await mundo();
  try {
    const previas = filasYAprendizaje(m.db).filas.length;
    const simulado = await enviar(m, formDe(await verMes(m), RUTAS.corregirCsvSimular), { extra: { csv: csvDeBanco("2300.00") } });
    assert.equal(simulado.codigo, 200, simulado.cuerpo.slice(0, 600));
    const guardar = formDe(simulado.cuerpo, RUTAS.corregirCsvGuardar);
    assert.ok(guardar?.ocultos.token, "el CSV que cierra el mes no se firmó antes de ofrecerse");
    assert.equal(filasYAprendizaje(m.db).filas.length, previas, "simular no escribe");
    const ajeno = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, token: "e".repeat(64) } }, { extra: { csv: csvDeBanco("2300.00") } });
    assert.equal(ajeno.codigo, 409);
    assert.equal(filasYAprendizaje(m.db).filas.length, previas, "un token ajeno no escribe");
    const otroCsv = await enviar(m, guardar, { extra: { csv: csvDeBanco("2301.00") } });
    assert.notEqual(otroCsv.codigo, 200, "otro CSV que el firmado no entra");
    assert.equal(filasYAprendizaje(m.db).filas.length, previas);
    const r = await enviar(m, guardar, { extra: { csv: csvDeBanco("2300.00") } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    const nuevas = filasYAprendizaje(m.db).filas.filter((f) => f.fecha >= "2026-01-03" && f.fecha <= "2026-01-28" && f.descripcion !== undefined);
    assert.equal(filasYAprendizaje(m.db).filas.length, previas + 4);
    assert.ok(nuevas.some((f) => f.monto_centavos === -230000), "el importe del CSV entró");
    assert.ok(!nuevas.some((f) => f.monto_centavos === -280000), "el importe mal leído no entró");
    assert.match(readFileSync(join(dirname(m.db), "correcciones-de-fila.log"), "utf8"), /"decidido_por":"csv-del-banco"/);
  } finally { m.cerrar(); }
});

test("§CSV-2 · un CSV que no hace cuadrar el mes dice su motivo, no ofrece guardar y no escribe nada", async () => {
  const m = await mundo();
  try {
    const antes = sha(m.db);
    const r = await enviar(m, formDe(await verMes(m), RUTAS.corregirCsvSimular), { extra: { csv: csvDeBanco("2400.00") } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.match(r.cuerpo, /sigue-sin-cuadrar/);
    assert.equal(formDe(r.cuerpo, RUTAS.corregirCsvGuardar), undefined);
    assert.equal(sha(m.db), antes);
  } finally { m.cerrar(); }
});

// ── Cargarlo sin cuadrar, por decisión de la persona (FINC-322; intención: la petición del capitán en FINC-154) ──
test("§SC-1 · la pantalla muestra la diferencia, pide la razón, firma, y el mes entra marcado sin aserción de saldo", async () => {
  const m = await mundo();
  try {
    const previas = filasYAprendizaje(m.db).filas.length;
    const corto = await enviar(m, formDe(await verMes(m), RUTAS.corregirSinCuadrarSimular), { extra: { motivo: "no" } });
    assert.equal(formDe(corto.cuerpo, RUTAS.corregirSinCuadrarGuardar), undefined, "sin razón no se ofrece guardar");
    const simulado = await enviar(m, formDe(await verMes(m), RUTAS.corregirSinCuadrarSimular), { extra: { motivo: "el banco lo confirmó por teléfono", csv: csvDeBanco("2400.00") } });
    assert.equal(simulado.codigo, 200, simulado.cuerpo.slice(0, 600));
    assert.match(simulado.cuerpo, /Cargarlo con esta diferencia: [−+]\$[\d,]+\.\d\d/);
    const guardar = formDe(simulado.cuerpo, RUTAS.corregirSinCuadrarGuardar);
    assert.ok(guardar?.ocultos.token);
    assert.equal(filasYAprendizaje(m.db).filas.length, previas, "simular no escribe");
    const ajeno = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, token: "e".repeat(64) } }, { extra: { csv: csvDeBanco("2400.00") } });
    assert.equal(ajeno.codigo, 409);
    assert.equal(filasYAprendizaje(m.db).filas.length, previas, "un token ajeno no escribe");
    const r = await enviar(m, guardar, { extra: { csv: csvDeBanco("2400.00") } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.match(r.cuerpo, /sin cuadrar, por tu decisión/);
    assert.equal(filasYAprendizaje(m.db).filas.length, previas + 4);
    const h = new DatabaseSync(m.db, { readOnly: true });
    try {
      assert.deepEqual(h.prepare("SELECT motivo, csv_intentado c, decidido_por p FROM estado_sin_cuadrar").all().map((x) => ({ ...x })),
        [{ motivo: "el banco lo confirmó por teléfono", c: 1, p: "persona" }]);
      assert.equal(h.prepare("SELECT COUNT(*) n FROM asercion_saldo WHERE institucion = ? AND periodo = ?").get("santander", PERIODO).n, 0);
    } finally { h.close(); }
    const lista = await m.pedir("GET", RUTAS.corregir, { consulta: {} });
    assert.match(lista.cuerpo, /Cargados sin cuadrar/);
    assert.match(lista.cuerpo, /el banco lo confirmó por teléfono/);
  } finally { m.cerrar(); }
});

// ── I3 · LA ESPERA DURABLE (recibo 0389) ──────────────────────────────────────────────────────────
// El conjunto vive en la revisión del documento (`ctx.rutas.revisiones`), no en los formularios.
// Cada escenario mide lo mismo al final: el libro sólo cambia en el ÚNICO acto de guardar que pasa.

const revisionesDe = (m) => JSON.parse(readFileSync(m.ctx.rutas.revisiones, "utf8")).revisiones;

/** Elegir p2:4 → «importe mal leído» → teclear el importe del papel: deja el form de simular listo. */
async function agregarImporte(m, html, importe = "2300.00") {
  let r = await enviar(m, elegirDe(html), { boton: { name: "ref", value: "p2:4" } });
  r = await enviar(m, formDe(r.cuerpo, RUTAS.corregirCausa), { boton: { name: "modo", value: "importe-mal-leido" } });
  return enviar(m, formDe(r.cuerpo, RUTAS.corregirSimular), { extra: { importe } });
}

// A sha256 digest (the save `token`, the document's `sha`) is 64 hex digits. The token signs the
// world's temp folder and seeded ledger, so it changes every run and holds "2300" in about one run
// in 1,075. A digest carries no typed text, so the search for the typed amount skips it.
const esDigesto = (v) => /^[0-9a-f]{64}$/.test(v);

test("§I3-1 · REINICIAR Y RETOMAR: lo tecleado se guarda una vez (0600, jamás oculto en un form) y al volver se re-prueba y se guarda", async () => {
  const m = await mundo();
  try {
    const libro = sha(m.db);
    const r = await agregarImporte(m, await verMes(m));
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    // Ningún formulario vuelve a llevar el conjunto; el importe tecleado no está en ningún oculto.
    for (const f of formularios(r.cuerpo)) {
      assert.equal("correcciones" in f.ocultos, false, `${f.action} lleva el conjunto oculto`);
      assert.equal(Object.values(f.ocultos).some((v) => !esDigesto(v) && v.includes("2300")), false, `${f.action} carries the typed amount`);
    }
    assert.equal(statSync(m.ctx.rutas.revisiones).mode & 0o777, 0o600);
    const [rev] = revisionesDe(m);
    assert.deepEqual(rev.correcciones, [{ modo: "importe-mal-leido", ref: "p2:4", importe: "2300.00" }]);
    assert.equal(rev.sha, sha(m.pdf));
    assert.equal(rev.intento, "cierra");
    assert.equal(sha(m.db), libro, "agregar una corrección escribió el libro");

    // «Reiniciar»: otra app sobre los mismos archivos (el despacho no guarda nada en memoria).
    const m2 = { ...m, pedir: (metodo, ruta, o = {}) => manejar({ metodo, ruta, consulta: o.consulta ?? {}, cuerpo: o.cuerpo ?? {}, ctx: { ...m.ctx } }) };
    const lista = await m2.pedir("GET", RUTAS.corregir);
    assert.equal(lista.codigo, 200);
    assert.match(lista.cuerpo, /En espera/);
    assert.match(lista.cuerpo, /1 corrección\(es\) guardada\(s\)/);
    assert.doesNotMatch(lista.cuerpo, /2300/, "la lista «En espera» muestra lo tecleado");
    const retomar = desescapar(lista.cuerpo.match(/href="(\/corregir\?[^"]+)">Retomar lectura/)[1]);
    const vuelta = await m2.pedir("GET", RUTAS.corregir, { consulta: consultaDe(retomar) });
    assert.equal(vuelta.codigo, 200, vuelta.cuerpo.slice(0, 600));
    assert.match(vuelta.cuerpo, /en revisión<\/b> · 1 corrección\(es\) guardada\(s\)/);
    const guardar = formDe(vuelta.cuerpo, RUTAS.corregirGuardar);
    assert.ok(guardar?.ocultos.token, "retomar no volvió a probar el conjunto");
    assert.equal(guardar.ocultos.rev, "1");
    const g = await enviar(m2, guardar);
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 600));
    assert.match(g.cuerpo, /Ingesta, aserción y aprendizaje escritos en un solo acto/);
    assert.deepEqual(revisionesDe(m), [], "la revisión de un mes que ya entró sigue en espera");
    assert.ok(filasYAprendizaje(m.db).aprendizaje.some((a) => a.modo_fallo === "importe-mal-leido" && a.fila_ref === "p2:4"));
  } finally { m.cerrar(); }
});

test("§I3-2 · DOS PESTAÑAS: la que escribe con la rev vieja recibe 409 `revision-cambio` y no pisa a la otra; guardar exige la rev vista", async () => {
  const m = await mundo();
  try {
    const libro = sha(m.db);
    const html = await verMes(m);
    // Pestaña B se queda con el form «fila ausente» de la rev 0.
    const causasB = await enviar(m, formDe(html, RUTAS.corregirCausa), { boton: { name: "modo", value: "fila-ausente" } });
    const formB = formDe(causasB.cuerpo, RUTAS.corregirSimular);
    assert.equal(formB.ocultos.rev, "0");
    // Pestaña A agrega su corrección: rev 1.
    const a = await agregarImporte(m, html);
    assert.equal(a.codigo, 200);
    const b = await enviar(m, formB, { extra: { fecha: "2026-01-20", descripcion: "OTRA PESTANA", importe: "1.00", direccion: "cargo" } });
    assert.equal(b.codigo, 409);
    assert.match(b.cuerpo, /revision-cambio/);
    assert.match(b.cuerpo, /1 corrección\(es\) guardada\(s\)/, "el 409 no muestra la revisión de ahora");
    const [rev] = revisionesDe(m);
    assert.equal(rev.rev, 1);
    assert.deepEqual(rev.correcciones.map((c) => c.modo), ["importe-mal-leido"]);
    // Guardar con una rev distinta de la guardada: 409, el libro intacto.
    const guardar = formDe(a.cuerpo, RUTAS.corregirGuardar);
    const vieja = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, rev: "0" } });
    assert.equal(vieja.codigo, 409);
    assert.match(vieja.cuerpo, /revision-cambio/);
    // Descartar con la rev vieja tampoco borra.
    const desc = await m.pedir("POST", RUTAS.corregirDescartar, { cuerpo: { sha: rev.sha, rev: "0" } });
    assert.equal(desc.codigo, 409);
    assert.equal(revisionesDe(m).length, 1);
    assert.equal(sha(m.db), libro, "una pestaña vieja escribió el libro");
  } finally { m.cerrar(); }
});

test("§I3-3 · PDF CAMBIADO: la revisión del otro archivo se nombra y no se aplica; guardar con el sha viejo es 409 y nada entra", async () => {
  const m = await mundo();
  try {
    const libro = sha(m.db);
    const a = await agregarImporte(m, await verMes(m));
    const guardar = formDe(a.cuerpo, RUTAS.corregirGuardar);
    const shaViejo = sha(m.pdf);
    // Otro archivo para el mismo mes (los mismos renglones, otros bytes).
    writeFileSync(m.pdf, Buffer.concat([readFileSync(m.pdf), Buffer.from("\n% otro archivo\n")]));
    assert.notEqual(sha(m.pdf), shaViejo);
    const html = await verMes(m);
    assert.match(html, /el PDF cambió/);
    assert.match(html, /Todavía no agregaste correcciones/, "la revisión del otro archivo se aplicó a éste");
    assert.equal(formDe(html, RUTAS.corregirGuardar), undefined);
    const g = await enviar(m, guardar);
    assert.equal(g.codigo, 409);
    assert.match(g.cuerpo, /documento-cambio/);
    assert.equal(sha(m.db), libro, "un sha viejo escribió el libro");
    // Se descarta por su sha, sin leer el documento.
    const desc = formDe(html, RUTAS.corregirDescartar, (f) => f.ocultos.sha === shaViejo);
    const d = await enviar(m, desc);
    assert.equal(d.codigo, 200, d.cuerpo.slice(0, 600));
    assert.deepEqual(revisionesDe(m), []);
  } finally { m.cerrar(); }
});

test("§I3-4 · TOKEN CADUCO y RECHAZO: la revisión sigue igual o con lo que dijo el juez; pausar la deja en espera; ninguna fila parcial", async () => {
  const m = await mundo();
  try {
    const libro = sha(m.db);
    const a = await agregarImporte(m, await verMes(m));
    const guardar = formDe(a.cuerpo, RUTAS.corregirGuardar);
    const antes = readFileSync(m.ctx.rutas.revisiones);
    const caduco = await enviar(m, { ...guardar, ocultos: { ...guardar.ocultos, token: "f".repeat(64) } });
    assert.equal(caduco.codigo, 409);
    assert.match(caduco.cuerpo, /simulacion-caducada/);
    assert.deepEqual(readFileSync(m.ctx.rutas.revisiones), antes, "un token caduco cambió la revisión");
    // Un conjunto que no cierra: se guarda con su intento y no ofrece escribir.
    const html = (await m.pedir("GET", RUTAS.corregir, { consulta: { institucion: "santander", periodo: PERIODO } })).cuerpo;
    const causas = await enviar(m, formDe(html, RUTAS.corregirCausa), { boton: { name: "modo", value: "fila-ausente" } });
    const no = await enviar(m, formDe(causas.cuerpo, RUTAS.corregirSimular), { extra: { fecha: "2026-01-20", descripcion: "RENGLON INVENTADO", importe: "1.00", direccion: "cargo" } });
    assert.equal(no.codigo, 200, no.cuerpo.slice(0, 600));
    assert.match(no.cuerpo, /todavía no cierra/);
    assert.equal(formDe(no.cuerpo, RUTAS.corregirGuardar), undefined);
    assert.equal(revisionesDe(m)[0].intento, "no-cierra");
    assert.equal(revisionesDe(m)[0].correcciones.length, 2);
    // «Dejar en espera y seguir».
    const p = await enviar(m, formDe(no.cuerpo, RUTAS.corregirPausar));
    assert.equal(p.codigo, 200, p.cuerpo.slice(0, 600));
    assert.match(p.cuerpo, /Quedó en espera/);
    assert.match(p.cuerpo, /en espera · 2 corrección\(es\) guardada\(s\) · la última prueba no cerró/);
    assert.equal(revisionesDe(m)[0].estado, "pausada");
    assert.equal(sha(m.db), libro, "un rechazo o una pausa escribieron el libro");
    assert.equal(filasYAprendizaje(m.db).aprendizaje.length, 0);
  } finally { m.cerrar(); }
});

test("§I3-5 · OTRA LECTURA: una revisión atada a otra firma del lector no se aplica ni se amplía; se descarta", async () => {
  const m = await mundo();
  try {
    await agregarImporte(m, await verMes(m));
    const reg = JSON.parse(readFileSync(m.ctx.rutas.revisiones, "utf8"));
    reg.revisiones[0].lectura = "0".repeat(16);
    writeFileSync(m.ctx.rutas.revisiones, JSON.stringify(reg));
    const html = await verMes(m);
    assert.match(html, /revisión de otra lectura/);
    assert.match(html, /cambió la lectura del perfil/);
    assert.equal(formDe(html, RUTAS.corregirGuardar), undefined, "una revisión de otra lectura ofreció escribir");
    assert.equal(formDe(html, RUTAS.corregirPausar), undefined);
    const causas = await enviar(m, formDe(html, RUTAS.corregirCausa), { boton: { name: "modo", value: "fila-ausente" } });
    const mas = await enviar(m, formDe(causas.cuerpo, RUTAS.corregirSimular), { extra: { fecha: "2026-01-20", descripcion: "X", importe: "1.00", direccion: "cargo" } });
    assert.equal(mas.codigo, 409);
    assert.match(mas.cuerpo, /revision-de-otra-lectura/);
    const d = await enviar(m, formDe(html, RUTAS.corregirDescartar));
    assert.equal(d.codigo, 200);
    assert.deepEqual(revisionesDe(m), []);
  } finally { m.cerrar(); }
});

test("§I3-6 · un registro ilegible se dice y NO se reescribe", async () => {
  const m = await mundo();
  try {
    const html = await verMes(m);
    writeFileSync(m.ctx.rutas.revisiones, "{ roto");
    // Falla cerrado desde el primer paso: sin saber qué revisión hay, no se ofrece agregar nada.
    const r = await enviar(m, elegirDe(html), { boton: { name: "ref", value: "p2:4" } });
    assert.equal(r.codigo, 409, r.cuerpo.slice(0, 400));
    assert.match(r.cuerpo, /revisiones-ilegibles/);
    assert.equal(readFileSync(m.ctx.rutas.revisiones, "utf8"), "{ roto");
    const lista = await m.pedir("GET", RUTAS.corregir);
    assert.match(lista.cuerpo, /revisiones-ilegibles/);
  } finally { m.cerrar(); }
});
