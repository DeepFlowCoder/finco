// tanda: rapida
// Integración A2 sobre registros sintéticos; el libro sólo se abre para leer los nombres del alta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, statSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { manejar } from "./app-local/app.mjs";
import { historial } from "./acciones/historial.mjs";
import { juzgar, COOKIE } from "./app-local/portero.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { CENTINELA_HISTORIAL, filaHistorial, textoHistorial } from "../../tests/fixtures/historial/registro.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";
import { idParaPersonaNueva } from "./personas-hogar.mjs";

// Los nombres de pantalla salen de la lista del hogar y del libro de esta copia (`nombre-de-persona.mjs`): esta prueba
// afirma las palabras neutras, así que apunta ambas a un lugar vacío y no lee los de quien la corre.
process.env.FC_HOGAR_DIR = join(tmpdir(), "sin-hogar-" + process.pid);
process.env.FC_DB = join(tmpdir(), "sin-libro-" + process.pid, "l.sqlite");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "historial-sintetico-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ruta = join(dir, "registro.log");
  const db = join(dir, "sin-libro.sqlite");
  const ctx = { rutas: { historial: ruta, db } };
  return { dir, ruta, db, ctx, pedir: (metodo = "GET", consulta = {}) => manejar({ metodo, ruta: RUTAS.historial, consulta, ctx }) };
}

test("A2 el Historial muestra el nombre del alta escapado, abre el libro sólo para leer y cae al neutro sin él", async (t) => {
  const { sembrarLedger } = await import("../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs");
  const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const f = fixture(t);
  writeFileSync(f.ruta, textoHistorial([filaHistorial(), filaHistorial({ quien: "pareja", dispositivo: "telefono", via: "hogar", exit: 1, escrito: true })]), { mode: 0o600 });
  await sembrarLedger("grupos", f.db, { raiz });
  const l = new DatabaseSync(f.db);
  l.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Alma <b>", "s1");
  l.close();
  const huella = () => createHash("sha256").update(readFileSync(f.db)).digest("hex");
  const antes = huella();
  const r = f.pedir();
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Alma &lt;b&gt; · Mac · Terminal/);
  assert.doesNotMatch(r.cuerpo, /Alma <b>/);
  assert.equal(huella(), antes, "el Historial cambió el libro");
  rmSync(f.db);
  assert.match(f.pedir().cuerpo, /Titular · Mac · Terminal/);
});

test("A2 GET compone el kit, hora local, identidad y resultado sin cambiar el libro", (t) => {
  process.env.TZ = "America/Mexico_City";
  const f = fixture(t);
  writeFileSync(f.ruta, textoHistorial([filaHistorial(), filaHistorial({ quien: "pareja", dispositivo: "telefono", via: "hogar", exit: 1, escrito: true })]), { mode: 0o600 });
  const antes = statSync(f.ruta);
  const bytes = readFileSync(f.ruta);
  const r = f.pedir();
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Historial de cambios/);
  assert.match(r.cuerpo, /k-cabeza|k-head/);
  assert.match(r.cuerpo, /k-panel/);
  assert.match(r.cuerpo, /6 oct 2026, 19:34/);
  assert.match(r.cuerpo, /Titular · Mac · Terminal/);
  assert.match(r.cuerpo, /Tu pareja · Teléfono · App del hogar/);
  assert.match(r.cuerpo, /Hubo cambios y un error/);
  assert.doesNotMatch(r.cuerpo, new RegExp(CENTINELA_HISTORIAL));
  assert.doesNotMatch(r.cuerpo.replace(ETIQUETAS_DE_APP, ""), /onboarding-mantenimiento|set-tarjeta|recursos|monto_centavos|<script|<link|\bsrc=|\son\w+=/);
  assert.deepEqual(readFileSync(f.ruta), bytes);
  assert.equal(statSync(f.ruta).mtimeMs, antes.mtimeMs);
  assert.equal(statSync(f.ruta).mode, antes.mode);
  assert.deepEqual(readdirSync(f.dir), ["registro.log"]);
  assert.deepEqual([...r.cuerpo.matchAll(/<form[^>]*action="([^"]+)"/g)].map((m) => m[1]), [RUTAS.apagar]);
});

// Households hold up to 12 people since the household list replaced its two fixed slots; each one writes as their own id.
test("A2 names every household person from the household list, not only titular and pareja", (t) => {
  const f = fixture(t);
  const lista = [
    { login: "uno@ejemplo.test", persona: "titular", nombre: "Alma", rol: "capitan" },
    { login: "dos@ejemplo.test", persona: "pareja", nombre: "Beto", rol: "lectura" },
    { login: "tres@ejemplo.test", persona: "carla", nombre: "Carla", rol: "escritura" },
  ];
  // «Aparatos» mints the id `cfo` for someone who registers as «CFO»: the CFO's own rows must not take their name.
  lista.push({ login: "cuatro@ejemplo.test", persona: idParaPersonaNueva("CFO", lista), nombre: "CFO", rol: "lectura" });
  writeFileSync(join(f.dir, "personas.json"), JSON.stringify(lista));
  const antes = process.env.FC_HOGAR_DIR;
  process.env.FC_HOGAR_DIR = f.dir;
  t.after(() => { process.env.FC_HOGAR_DIR = antes; });
  writeFileSync(f.ruta, textoHistorial([
    filaHistorial({ quien: "carla", dispositivo: "mac", via: "app-local" }),
    filaHistorial({ quien: "carla", dispositivo: "telefono", via: "hogar" }),
    filaHistorial({ quien: "cfo", dispositivo: "mac", via: "app-local" }),
    filaHistorial({ quien: "dani", dispositivo: "telefono", via: "hogar" }),
    // The shared book finishing a save of its own and a writer it could not name are not people on the list.
    filaHistorial({ quien: "hogar", dispositivo: "hogar", via: "hogar" }),
    filaHistorial({ quien: "desconocido", dispositivo: "mac", via: "terminal" }),
  ]));
  const r = f.pedir();
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Carla · Mac · App de la Mac/);
  assert.match(r.cuerpo, /Carla · Teléfono · App del hogar/);
  assert.match(r.cuerpo, /Tu CFO · Mac · App de la Mac/);
  assert.match(r.cuerpo, /Otra persona registrada · Teléfono · App del hogar/, "a person no longer on the list");
  assert.match(r.cuerpo, /El libro compartido · Otro dispositivo · App del hogar/, "the shared book's own save");
  assert.match(r.cuerpo, /Otra sesión · Mac · Terminal/, "a writer the shared book could not name");
  assert.doesNotMatch(r.cuerpo, /dani/, "the log's id reached the page");
});

test("A2 ausente, vacío y parcialmente ilegible se declaran sin crear ni reparar nada", (t) => {
  const f = fixture(t);
  assert.match(f.pedir().cuerpo, /⊘ Todavía no hay un registro/);
  assert.equal(existsSync(f.ruta), false);
  writeFileSync(f.ruta, "");
  assert.match(f.pedir().cuerpo, /Todavía no hay cambios registrados/);
  writeFileSync(f.ruta, textoHistorial([filaHistorial()]) + "{incompleta");
  const parcial = f.pedir();
  assert.equal(parcial.codigo, 200);
  assert.match(parcial.cuerpo, /Este historial está incompleto/);
  assert.match(parcial.cuerpo, /Guardado/);
  assert.ok(readFileSync(f.ruta, "utf8").endsWith("{incompleta"));
});

test("A2 archivo ilegible falla cerrado y no revela rutas ni errores del sistema", (t) => {
  const f = fixture(t);
  f.ctx.rutas.historial = f.dir; // readFileSync sobre directorio falla también como root.
  const r = f.pedir();
  assert.equal(r.codigo, 500);
  assert.match(r.cuerpo, /registro de cambios no se pudo leer/);
  assert.ok(!r.cuerpo.includes(f.dir));
  assert.doesNotMatch(r.cuerpo, /EISDIR|Error:/);
});

test("A2 sólo GET; paginación acotada y ningún parámetro selecciona un archivo", (t) => {
  const f = fixture(t);
  writeFileSync(f.ruta, textoHistorial(Array.from({ length: 51 }, () => filaHistorial())));
  assert.equal(f.pedir("POST").codigo, 405);
  assert.equal(f.pedir("DELETE").codigo, 405);
  assert.equal(f.pedir("GET", { pagina: "../" }).codigo, 400);
  const primera = f.pedir("GET", { ruta: CENTINELA_HISTORIAL });
  assert.equal((primera.cuerpo.match(/<time /g) ?? []).length, 50);
  assert.match(primera.cuerpo, /href="\/historial\?pagina=2"/);
  const ultima = f.pedir("GET", { pagina: "2" });
  assert.equal((ultima.cuerpo.match(/<time /g) ?? []).length, 1);
  assert.match(ultima.cuerpo, /href="\/historial\?pagina=1"/);
  assert.doesNotMatch(ultima.cuerpo, /Más antiguos/);
});

test("A2 el portero exige la misma sesión y el mismo origen que las demás pantallas", () => {
  const sesion = "a".repeat(64);
  const puerta = { puerto: 8096, entrada: { token: "b".repeat(64), vence: 2000 }, sesiones: new Set([sesion]), ahora: 1000 };
  const peticion = { metodo: "GET", ruta: RUTAS.historial, host: "127.0.0.1:8096" };
  assert.equal(juzgar(peticion, puerta).codigo, 403);
  assert.deepEqual(juzgar({ ...peticion, cookie: `${COOKIE}=${sesion}` }, puerta), { ok: true, accion: "despachar", sesion });
  assert.equal(juzgar({ ...peticion, cookie: `${COOKIE}=${sesion}`, origin: "https://ajeno.invalid" }, puerta).codigo, 403);
});

test("A2 consume el registro REAL de A1 emitido por un hijo sobre recursos sintéticos", (t) => {
  const f = fixture(t);
  const recurso = join(f.dir, "recurso-sintetico");
  const escritor = new URL("./escritura-real.mjs", import.meta.url).href;
  const codigo = `import { writeFileSync } from 'node:fs'; import { registrarInvocacionEscritura } from ${JSON.stringify(escritor)};
    registrarInvocacionEscritura('onboarding-mantenimiento set-tarjeta', { entidad: 'tarjeta', recursos: [process.argv[1]] });
    writeFileSync(process.argv[1], 'sintetico');`;
  const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", codigo, recurso, "--db", f.db], { encoding: "utf8", env: { ...process.env, FC_REGISTRO_ESCRITURA: f.ruta, FC_QUIEN: "pareja:telefono", FC_VIA: "hogar" } });
  assert.equal(hijo.status, 0, hijo.stderr);
  const r = f.pedir();
  assert.equal(r.codigo, 200);
  assert.match(r.cuerpo, /Tu pareja · Teléfono · App del hogar/);
  assert.match(r.cuerpo, /Editar · Tarjeta/);
  assert.match(r.cuerpo, /Guardado/);
  assert.deepEqual(historial.ver({ ruta: f.ruta }).registros.map((x) => x.resultado), ["guardado"]);
});
