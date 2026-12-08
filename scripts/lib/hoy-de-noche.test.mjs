// tanda: rapida
// De noche, «hoy» sigue siendo hoy (recibo 0309, hallazgo A4 / R-H6 de la auditoría UX).
//
// Punta a punta: cada superficie corre en un PROCESO HIJO con `TZ=America/Mexico_City` y el reloj
// congelado a las 19:30 del día D (`tests/herramientas/reloj-fijo.mjs`, un preload de prueba; el
// código del repo no tiene perilla de reloj). En UTC ya es D+1: antes del arreglo todas decían
// «hoy D+1». Las horas que se le muestran al capitán (`ops/tablero.sh sesiones`) van en su hora.
//
// TODO SINTÉTICO: el hogar sale de `tests/fixtures/tablero-hogar/sembrar.mjs` en un temporal.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { escribirSesiones } from "./sesiones-disco.mjs";
import { fechaCorta } from "./tablero-hogar-pantalla.mjs";

// El tablero con --db pinta los nombres de la lista del hogar de esta copia: se apunta a un lugar vacío para no leer los de quien corre la prueba.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const RELOJ = join(RAIZ, "tests", "herramientas", "reloj-fijo.mjs");

// D = el día del hogar sintético; 19:30 de D en la Ciudad de México = 01:30Z de D+1.
const D = HOY;
const MANANA = "2026-10-07";
const NOCHE_UTC = `${MANANA}T01:30:00Z`;

let dir;
let db;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hoy-de-noche-"));
  db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Corre `node <args>` de noche en la Ciudad de México. */
function deNoche(args) {
  const r = spawnSync(process.execPath, ["--import", pathToFileURL(RELOJ).href, ...args], {
    cwd: RAIZ, encoding: "utf8",
    env: { ...process.env, TZ: "America/Mexico_City", FC_RELOJ_FIJO: NOCHE_UTC },
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

test("el preload congela el reloj donde decimos (si no, lo demás no prueba nada)", () => {
  const r = deNoche(["-e", "console.log(new Date().toISOString(), new Date().getHours())"]);
  assert.equal(r.salida.trim(), `${new Date(NOCHE_UTC).toISOString()} 19`);
});

const CLIS = [
  ["tablero", ["scripts/tablero.mjs", "--db", "<db>", "--raiz", "<dir>", "--salida", "<dir>/t.html"], /hoy (\d{4}-\d{2}-\d{2})/],
  ["calendario-pagos", ["scripts/calendario-pagos.mjs", "--db", "<db>"], /hoy (\d{4}-\d{2}-\d{2})/],
  ["pagos", ["scripts/pagos.mjs", "--db", "<db>"], /hoy (\d{4}-\d{2}-\d{2})/],
  ["presupuesto", ["scripts/presupuesto.mjs", "--db", "<db>"], /hoy (\d{4}-\d{2}-\d{2})/],
];

for (const [nombre, args, re] of CLIS) {
  test(`${nombre}: a las 19:30, «hoy» es el día de hoy`, () => {
    const r = deNoche(args.map((a) => a.replace("<db>", db).replace("<dir>", dir)));
    // El código de salida no se juzga acá (`calendario-pagos` sale 4 cuando hay pagos cerca).
    assert.equal(r.salida.match(re)?.[1], D, r.salida);
  });
}

test("la app local: el tablero dice «hoy» el día de hoy (sin `ctx.hoy`)", () => {
  const guion = join(dir, "app.mjs");
  writeFileSync(guion, `
    import { manejar } from ${JSON.stringify(pathToFileURL(join(HERE, "app-local", "app.mjs")).href)};
    const d = ${JSON.stringify(dir)};
    const ctx = { rutas: { db: ${JSON.stringify(db)}, local: d + "/local.json", store: d + "/recl.json", sesion: d + "/ses.json",
      taxonomia: ${JSON.stringify(join(RAIZ, "taxonomy.json"))} }, raiz: d, bitacora: d + "/asesor", apagar() {} };
    const r = manejar({ metodo: "GET", ruta: "/tablero", consulta: {}, ctx });
    console.log(r.codigo, (r.cuerpo.match(/del (\\d{1,2} [a-z]{3}) en adelante/) ?? [])[1]);
  `);
  const r = deNoche([guion]);
  // El subtítulo «hoy AAAA-MM-DD» se fue con la cabeza del diseño (recibo 0357): el «hoy» que el
  // tablero dice se lee en el panel de los próximos días («del 6 oct en adelante»).
  assert.equal(r.salida.trim(), `200 ${fechaCorta(D)}`);
});

test("ops/tablero.sh sesiones: las horas van en la hora del capitán", () => {
  const ruta = join(dir, "sesiones.json");
  escribirSesiones(ruta, [{
    id: "s1", hash_token: "a".repeat(64), nodo_id: "n1", nodo_nombre: "telefono-sint", ip: "100.64.0.9",
    creada: `${MANANA}T01:34:00.000Z`, ultima_vez: `${MANANA}T01:34:00.000Z`, vence: "2027-01-05T01:34:00.000Z",
    whois_en: `${MANANA}T01:34:00.000Z`, revocada_en: null, revocada_motivo: null, revisar_en: null,
  }]);
  const r = deNoche(["scripts/tablero-telefono.mjs", "sesiones", "--sesiones", ruta]);
  assert.equal(r.codigo, 0, r.salida);
  assert.match(r.salida, new RegExp(`telefono-sint · ${D} 19:34 · ${D} 19:34 · 2027-01-04 19:34 · viva`), r.salida);
});
