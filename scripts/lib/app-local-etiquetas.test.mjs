// Tests de la pantalla de ETIQUETAS de la app local (recibo 0346), sobre ledgers SINTÉTICOS de
// descarte: la historia trae categoría y «sin asignar» visibles; la casilla y el selector son
// INDEPENDIENTES; simular no escribe y el guardar lleva su TOKEN; un store que cambió debajo ⇒
// 409 y nada escrito; las etiquetas persisten tras releer, la categoría y el ledger quedan byte
// a byte; los totales declaran la base intacta contra el subconjunto de la vista; el contrato de
// la página es FAIL-CLOSED.
//
// TODO ES SINTÉTICO: `tests/fixtures/categorizacion/ledgers-sinteticos.mjs`; ningún test lee `data/`.
// Correr: node --test scripts/lib/app-local-etiquetas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, VERSION_APP } from "./app-local/contrato.mjs";
import { leerJsonPrivado } from "./acciones/json-privado.mjs";
import { indexar } from "./etiquetas.mjs";
import { sembrarLedger, lineaHashDe, DEB, TAR } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOY = "2026-11-14";

async function conApp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "app-etiquetas-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarLedger("grupos", db, { raiz: RAIZ });
    const rutas = {
      db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"),
      taxonomia: join(RAIZ, "taxonomy.json"), aplicado: join(dir, "aplicado.json"), etiquetas: join(dir, "etiquetas.json"),
    };
    const ctx = { rutas, hoy: HOY, apagar() {} };
    const pedir = (metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx });
    await fn({ dir, rutas, ctx, pedir, db });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const volcado = (db) => {
  const d = new DatabaseSync(db, { readOnly: true });
  try { return d.prepare("SELECT fecha, descripcion, monto_centavos, linea_hash FROM transaccion ORDER BY id").all(); } finally { d.close(); }
};

const FORM = /<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g;
const formDe = (html, action) => [...html.matchAll(FORM)].map(([, a, dentro]) => ({ action: a, dentro, ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v])) })).find((f) => f.action === action);
const camposDe = (html, nombre) => [...html.matchAll(new RegExp(`name="${nombre}\\.([0-9a-f]+)"`, "g"))].map((m) => m[1]);

test("GET /etiquetas: la historia con su categoría, «sin asignar» visible y la base contra la vista", async () => {
  await conApp(async ({ pedir }) => {
    const r = pedir("GET", RUTAS.etiquetas);
    assert.equal(r.codigo, 200, r.errores?.join(","));
    assert.match(r.cuerpo, /base del alcance/);
    assert.match(r.cuerpo, /intacta/);
    assert.match(r.cuerpo, /18 de 18 filas en la vista/);
    // Cada fila trae AMBOS controles, con «sin asignar» como opción del selector.
    const b = r.cuerpo.match(/name="b\.[0-9a-f]+"/g) ?? [];
    const a = r.cuerpo.match(/name="a\.[0-9a-f]+"/g) ?? [];
    assert.ok(b.length > 0 && a.length > 0);
    assert.match(r.cuerpo, /sin asignar/);
    assert.match(r.cuerpo, />sin asignar</);
  });
});

test("simular → guardar: las etiquetas persisten, las dimensiones son independientes y nada más se toca", async () => {
  await conApp(async ({ pedir, rutas, db }) => {
    const antes = volcado(db);
    const hashZorvex = await lineaHashDe(db, "ZORVEX MONTERREY", { raiz: RAIZ });
    const hashLunaria = await lineaHashDe(db, "LUNARIA", { raiz: RAIZ });

    const get = pedir("GET", RUTAS.etiquetas);
    const simular = formDe(get.cuerpo, RUTAS.etiquetasSimular);
    const r1 = pedir("POST", RUTAS.etiquetasSimular, { cuerpo: { ...simular.ocultos, [`b.${hashZorvex}`]: "1", [`a.${hashLunaria}`]: "hermano" } });
    assert.equal(r1.codigo, 200, r1.errores?.join(","));
    assert.equal(existsSync(rutas.etiquetas), false, "simular NO escribe");

    const guardar = formDe(r1.cuerpo, RUTAS.etiquetasGuardar);
    assert.ok(guardar, "el botón de guardar existe tras simular");
    assert.ok(guardar.ocultos.token);
    const r2 = pedir("POST", RUTAS.etiquetasGuardar, { cuerpo: { ...guardar.ocultos } });
    assert.equal(r2.codigo, 200, `${r2.cuerpo?.slice?.(0, 200)}`);
    assert.match(r2.cuerpo, /etiqueta\(s\) guardada\(s\)/);

    const leido = leerJsonPrivado(rutas.etiquetas);
    assert.equal(leido.ok, true);
    const idx = indexar(leido.valor);
    assert.equal(idx.get(hashZorvex).beneficiario, "padres");
    assert.equal(idx.get(hashZorvex).atribucion ?? null, null);
    assert.equal(idx.get(hashLunaria).atribucion, "hermano");

    // La segunda pasada SOLO mueve la atribución: el navegador reenvía la casilla tal como está
    // (marcada) junto con el selector; la casilla ausente significaría «desmarcada».
    const get2 = pedir("GET", RUTAS.etiquetas);
    const sim2 = formDe(get2.cuerpo, RUTAS.etiquetasSimular);
    const r3 = pedir("POST", RUTAS.etiquetasSimular, { cuerpo: { ...sim2.ocultos, [`b.${hashZorvex}`]: "1", [`a.${hashZorvex}`]: "propia" } });
    const gu3 = formDe(r3.cuerpo, RUTAS.etiquetasGuardar);
    pedir("POST", RUTAS.etiquetasGuardar, { cuerpo: { ...gu3.ocultos } });
    const idx2 = indexar(leerJsonPrivado(rutas.etiquetas).valor);
    assert.equal(idx2.get(hashZorvex).beneficiario, "padres", "la atribución no borra el beneficiario");
    assert.equal(idx2.get(hashZorvex).atribucion, "propia");

    // ORTOGONALIDAD y compatibilidad: el ledger y sus hashes quedan byte a byte.
    assert.deepEqual(volcado(db), antes);
  });
});

test("«sin asignar» se elige y se quita: el selector vacío limpia y la fila vuelve a verse", async () => {
  await conApp(async ({ pedir, rutas, db }) => {
    const hash = await lineaHashDe(db, "LUNARIA", { raiz: RAIZ });
    const marcar = async (cuerpoExtra) => {
      const get = pedir("GET", RUTAS.etiquetas);
      const sim = formDe(get.cuerpo, RUTAS.etiquetasSimular);
      const r = pedir("POST", RUTAS.etiquetasSimular, { cuerpo: { ...sim.ocultos, ...cuerpoExtra } });
      const gu = formDe(r.cuerpo, RUTAS.etiquetasGuardar);
      return pedir("POST", RUTAS.etiquetasGuardar, { cuerpo: { ...gu.ocultos } });
    };
    await marcar({ [`b.${hash}`]: "1" });
    assert.equal(indexar(leerJsonPrivado(rutas.etiquetas).valor).get(hash).beneficiario, "padres");
    // Volver a «sin asignar»: el navegador manda el selector vacío (siempre se envía) y la
    // casilla apagada (ausente): eso es «quítala», no «no toques nada».
    await marcar({ [`a.${hash}`]: "" });
    assert.equal(indexar(leerJsonPrivado(rutas.etiquetas).valor).get(hash), undefined);
    const sin = pedir("GET", RUTAS.etiquetas, { consulta: { sinEtiqueta: "1" } });
    assert.match(sin.cuerpo, new RegExp(`name="b\\.${hash}"`));
  });
});

test("un store que cambió entre simular y guardar ⇒ 409 simulacion-caducada, nada escrito", async () => {
  await conApp(async ({ pedir, rutas, db }) => {
    const hash = await lineaHashDe(db, "ZORVEX MONTERREY", { raiz: RAIZ });
    const get = pedir("GET", RUTAS.etiquetas);
    const sim = formDe(get.cuerpo, RUTAS.etiquetasSimular);
    const r1 = pedir("POST", RUTAS.etiquetasSimular, { cuerpo: { ...sim.ocultos, [`b.${hash}`]: "1" } });
    const gu = formDe(r1.cuerpo, RUTAS.etiquetasGuardar);
    // La terminal (otro proceso) escribe el store en el medio.
    const { escribirJsonPrivado } = await import("./acciones/json-privado.mjs");
    escribirJsonPrivado(rutas.etiquetas, { version: 1, marcas: [{ linea_hash: hash, atribucion: "hermano", fecha: HOY }] });
    const r2 = pedir("POST", RUTAS.etiquetasGuardar, { cuerpo: { ...gu.ocultos } });
    assert.equal(r2.codigo, 409);
    assert.match(r2.cuerpo, /simulacion-caducada|cambió después de simular/);
    assert.equal(indexar(leerJsonPrivado(rutas.etiquetas).valor).get(hash).beneficiario ?? null, null);
  });
});

test("el juez de la pregunta se niega nombrado (filtro inventado) y el contrato de la página cierra fail-closed", async () => {
  await conApp(async ({ pedir }) => {
    const r = pedir("GET", RUTAS.etiquetas, { consulta: { atribucion: "primo" } });
    assert.equal(r.codigo, 400);
    assert.match(r.cuerpo, /etiqueta-invalida|Otra palabra no entra/);
    // El contrato valida un estado sano y rechaza valores fuera del catálogo.
    const sano = pedir("GET", RUTAS.etiquetas);
    const estado = { version: VERSION_APP, pagina: "etiquetas", huecos: [], filtros: {},
      filas: [], total: 0, base: { n: 0, peso_centavos: 0 }, vista: { n: 0, peso_centavos: 0, sin_asignar: 0 } };
    assert.deepEqual(validarEstado(estado), []);
    assert.ok(validarEstado({ ...estado, filtros: { atribucion: "primo" } }).some((e) => e.includes("atribucion-desconocida")));
    assert.ok(validarEstado({ ...estado, pagina: "etiquetas", filas: [{ linea_hash: "a".repeat(64), fecha: "2026-03-01", hora: null, monto_centavos: -1, descripcion: "x", institucion: DEB, categoria: "gasto.compras", origen: "taxonomia", etiqueta: { beneficiario: "suegros", atribucion: null } }] }).some((e) => e.includes("etiqueta-fuera-del-catalogo")));
    assert.match(sano.cuerpo, /<p class="k-ceja">Categorizar<\/p><h1>Tus etiquetas<\/h1>/);
  });
});

test("el filtro de la vista es un subconjunto: la base se declara intacta y las sin asignar se quedan", async () => {
  await conApp(async ({ pedir, db, rutas }) => {
    const hash = await lineaHashDe(db, "ZORVEX MONTERREY", { raiz: RAIZ });
    const { escribirJsonPrivado } = await import("./acciones/json-privado.mjs");
    escribirJsonPrivado(rutas.etiquetas, { version: 1, marcas: [{ linea_hash: hash, atribucion: "hermano", fecha: HOY }] });
    const r = pedir("GET", RUTAS.etiquetas, { consulta: { atribucion: "hermano" } });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /1 de 1 fila en la vista/);
    assert.match(r.cuerpo, /base del alcance/);
    assert.match(r.cuerpo, /17 sin asignar/);
    const sin = pedir("GET", RUTAS.etiquetas, { consulta: { sinEtiqueta: "1" } });
    assert.equal(sin.codigo, 200);
    assert.match(sin.cuerpo, /17 de 17 filas en la vista/);
  });
});
