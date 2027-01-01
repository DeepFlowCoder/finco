// nombre-de-persona.test — cada quien ve el nombre que escribió al registrarse (FIC-149; el capitán eligió
// «del-registro» en la revisión de nombres). Sin registro, una palabra neutra: ningún nombre vive en el código.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nombreDePersona } from "./nombre-de-persona.mjs";
import { personasDelHogar } from "./nombre-de-persona-disco.mjs";
import { textoDeConflicto } from "./escritura-real.mjs";
import { DatabaseSync } from "node:sqlite";
import { DATOS_FISCALES_2026 } from "./neto.mjs";
import { paginaHistorial } from "./app-local/pantallas/historial.mjs";

const LISTA = [
  { login: "uno@ejemplo.test", persona: "titular", nombre: "Alma", rol: "capitan" },
  { login: "dos@ejemplo.test", persona: "pareja", nombre: "Beto <b>", rol: "lectura" },
];

test("nombreDePersona: el nombre del registro; sin él, el neutro; un id ajeno, nada", () => {
  assert.equal(nombreDePersona("titular", LISTA), "Alma");
  assert.equal(nombreDePersona("pareja", LISTA), "Beto <b>");
  assert.equal(nombreDePersona("titular", []), "Titular");
  assert.equal(nombreDePersona("pareja", [LISTA[0]]), "Pareja");
  assert.equal(nombreDePersona("cfo", LISTA), null);
  // A household of up to 12: a third person on the list is named like the first two, and has no neutral word without it.
  const conTercera = [...LISTA, { login: "tres@ejemplo.test", persona: "carla", nombre: "Carla", rol: "escritura" }];
  assert.equal(nombreDePersona("carla", conTercera), "Carla");
  assert.equal(nombreDePersona("carla", LISTA), null);
  // An id shaped like an inherited property name has no neutral word either: the lookup returns text or null, never Object's own members.
  for (const id of ["constructor", "toString", "__proto__", "hasOwnProperty"]) assert.equal(nombreDePersona(id, LISTA), null, id);
});

test("personasDelHogar: lee la lista de la carpeta; ausente o inválida ⇒ vacía", () => {
  const d = mkdtempSync(join(tmpdir(), "personas-"));
  try {
    assert.deepEqual(personasDelHogar(d), []);
    writeFileSync(join(d, "personas.json"), "no es json");
    assert.deepEqual(personasDelHogar(d), []);
    writeFileSync(join(d, "personas.json"), JSON.stringify(LISTA));
    assert.equal(nombreDePersona("titular", personasDelHogar(d)), "Alma");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("personasDelHogar: sin lista de la puerta, la etiqueta del alta en el libro, por posición", () => {
  const d = mkdtempSync(join(tmpdir(), "personas-"));
  try {
    const db = join(d, "l.sqlite");
    const l = new DatabaseSync(db);
    l.exec("CREATE TABLE participante (id INTEGER PRIMARY KEY, nombre TEXT)");
    l.exec("INSERT INTO participante (nombre) VALUES ('Alma'), (NULL)");
    l.close();
    const personas = personasDelHogar(join(d, "sin-hogar"), db);
    assert.equal(nombreDePersona("titular", personas), "Alma");
    assert.equal(nombreDePersona("pareja", personas), "Pareja", "un participante sin etiqueta cae al neutro");
    assert.equal(nombreDePersona("titular", personasDelHogar(d, db)), "Alma");
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("el aviso de conflicto y el historial dicen el nombre registrado, escapado", () => {
  const d = mkdtempSync(join(tmpdir(), "personas-"));
  const antes = process.env.FC_HOGAR_DIR, antesDb = process.env.FC_DB;
  try {
    writeFileSync(join(d, "personas.json"), JSON.stringify(LISTA));
    process.env.FC_HOGAR_DIR = d;
    process.env.FC_DB = join(d, "sin-libro.sqlite");
    assert.match(textoDeConflicto({ quien: "titular", dispositivo: "mac" }, { enCurso: true }), /^Alma está guardando/);
    // A writer that is not a household person is named in words, never by its log id; so is a lock with no author.
    for (const [quien, nombre] of [["cfo", "Tu CFO"], ["hogar", "El libro compartido"], ["desconocido", "Otra sesión"], [undefined, "Otra sesión"]]) {
      const autor = quien && { quien, dispositivo: "mac" };
      assert.match(textoDeConflicto(autor, { enCurso: true }), new RegExp(`^${nombre} está guardando un cambio\\.`), String(quien));
      assert.match(textoDeConflicto(autor, { enCurso: true, huerfano: true }), new RegExp(`^${nombre} dejó un candado`), String(quien));
    }
    // A person the list does not hold reads as in the change history, never by their id.
    for (const opciones of [{}, { enPalabras: true }, { enCurso: true }, { enCurso: true, huerfano: true }]) {
      const texto = textoDeConflicto({ quien: "luis", dispositivo: "mac" }, opciones);
      assert.match(texto, /^Otra persona registrada (guardó|está|dejó) /, JSON.stringify(opciones));
      assert.doesNotMatch(texto, /luis/, JSON.stringify(opciones));
    }
    // The device in words: the history's devices by name, any other as the history says it; the shared book's own save names none.
    for (const [dispositivo, desde] of [["mac", " desde la Mac"], ["telefono", " desde el teléfono"], ["laptop", " desde la laptop"], ["app", " desde otro dispositivo"], ["d-1", " desde otro dispositivo"]]) {
      assert.ok(textoDeConflicto({ quien: "titular", dispositivo }, { enPalabras: true }).startsWith(`Alma guardó un cambio${desde}: pulsa otra vez`), dispositivo);
      assert.ok(textoDeConflicto({ quien: "titular", dispositivo }).startsWith(`Alma guardó un cambio${desde}: vuelve a simular`), dispositivo);
    }
    assert.ok(textoDeConflicto({ quien: "hogar", dispositivo: "hogar" }).startsWith("El libro compartido guardó un cambio: vuelve a simular"));
    const html = paginaHistorial({ historial: { registros: [{ inicio: "2026-01-02T03:04:05Z", accion: "editar", entidad: "meta", quien: "pareja", dispositivo: "mac", via: "app-local", resultado: "guardado" }], total: 1, pagina: 1, paginas: 1 } }, personasDelHogar());
    assert.ok(html.includes("Beto &lt;b&gt;"), "no mostró el nombre escapado");
    assert.ok(!html.includes("Beto <b>"));
  } finally { if (antes === undefined) delete process.env.FC_HOGAR_DIR; else process.env.FC_HOGAR_DIR = antes; if (antesDb === undefined) delete process.env.FC_DB; else process.env.FC_DB = antesDb; rmSync(d, { recursive: true, force: true }); }
});

test("el botón de persona del tablero y la página de escenarios dicen el nombre registrado, no el id", async () => {
  const { renderTablero } = await import("./tablero.mjs");
  const { generarHtml } = await import("./escenarios-html.mjs");
  const d = mkdtempSync(join(tmpdir(), "personas-"));
  const antes = process.env.FC_HOGAR_DIR, antesDb = process.env.FC_DB;
  try {
    writeFileSync(join(d, "personas.json"), JSON.stringify(LISTA));
    process.env.FC_HOGAR_DIR = d;
    process.env.FC_DB = join(d, "sin-libro.sqlite");
    const tablero = renderTablero({ hoy: "2026-08-10" }, { personasConNombre: personasDelHogar() });
    assert.ok(tablero.includes(">Alma</button>"), "el botón no dice el nombre registrado");
    assert.ok(!tablero.includes(">Titular</button>"));
    // La vista es pura: aunque haya lista en disco, sin la lista que le pasan dice la palabra neutra.
    assert.ok(renderTablero({ hoy: "2026-08-10" }).includes(">Titular</button>"), "sin registro, la palabra neutra");
    assert.ok(!renderTablero({ hoy: "2026-08-10" }).includes("Alma"), "la vista leyó el hogar por su cuenta");
    assert.ok(!paginaHistorial({ historial: { registros: [{ inicio: "2026-01-02T03:04:05Z", accion: "editar", entidad: "meta", quien: "titular", dispositivo: "mac", via: "app-local", resultado: "guardado" }], total: 1, pagina: 1, paginas: 1 } }).includes("Alma"), "el Historial leyó el hogar por su cuenta");
  } finally {
    if (antes === undefined) delete process.env.FC_HOGAR_DIR; else process.env.FC_HOGAR_DIR = antes;
    if (antesDb === undefined) delete process.env.FC_DB; else process.env.FC_DB = antesDb;
    rmSync(d, { recursive: true, force: true });
  }
  const html = generarHtml({ mesesModelo: [{ periodo: "2026-09", centavos: 1000 }], hoy: "2026-08-10", generadoEn: "2026-08-10", ingreso: { ausente: true, datosFiscales: DATOS_FISCALES_2026 }, nombreTitular: "Alma</script>", nombrePareja: "Beto" });
  assert.ok(html.includes('"nombrePareja":"Beto"'), "el nombre de la pareja viaja a la página");
  assert.ok(html.includes("Alma\\u003c/script>"), "el nombre viaja escapado en los datos de la página");
  assert.ok(!html.includes("Alma</script>"));
});

test("scripts/tablero.mjs --db toma los nombres del libro que muestra, no del FC_DB del entorno", async () => {
  const { spawnSync } = await import("node:child_process");
  const { sembrarLedger } = await import("../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs");
  const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const d = mkdtempSync(join(tmpdir(), "personas-"));
  try {
    const mostrado = join(d, "mostrado.sqlite"), ajeno = join(d, "ajeno.sqlite");
    for (const [ruta, nombre] of [[mostrado, "Alma"], [ajeno, "Zoe"]]) {
      await sembrarLedger("grupos", ruta, { raiz });
      const l = new DatabaseSync(ruta);
      l.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run(nombre, "s1");
      l.close();
    }
    const r = spawnSync(process.execPath, ["scripts/tablero.mjs", "--db", mostrado, "--hoy", "2026-08-10", "--salida", join(d, "t.html")], {
      cwd: raiz, encoding: "utf8", env: { ...process.env, FC_HOGAR_DIR: join(d, "sin-hogar"), FC_DB: ajeno },
    });
    assert.equal(r.status, 0, r.stderr);
    const html = r.stdout.includes("<html") ? r.stdout : readFileSync(join(d, "t.html"), "utf8");
    assert.ok(html.includes(">Alma</button>"), "no usó el libro que muestra");
    assert.ok(!html.includes("Zoe"), "usó el FC_DB del entorno");
  } finally { rmSync(d, { recursive: true, force: true }); }
});
