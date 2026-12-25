// PR 5 de SPEC-app-local: el PNG de UN renglón, fail-closed al plan y sin persistir la imagen.
// Todo es sintético y vive en temporales; esta prueba nunca lee `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import {
  argumentosDePdftoppm, CLI_CARGAR, detalleDelPlan, escribirGeometria, geometriaDeDetalle, leerGeometria,
  peticionDeRecorte, pngDeRenglon, recortar, rutaDeGeometria,
} from "./acciones/recorte.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..");
const FIX = join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml");

function temporal(fn) {
  const d = mkdtempSync(join(tmpdir(), "recorte-app-"));
  try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}

async function temporalAsync(fn) {
  const d = mkdtempSync(join(tmpdir(), "recorte-app-"));
  try { return await fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
}

const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

test("§8-1 · la geometría usa la mediana del PASO por página y el caché sólo guarda ref/pagina/y0/paso", () => temporal((d) => {
  const detalle = {
    filas: [
      { ref: "p1:1", pagina: 1, y0: 100, y1: 100.1, descripcion: "CENTINELA", monto_centavos: 12345 },
      { ref: "p1:2", pagina: 1, y0: 114, y1: 114.9, descripcion: "OTRO", monto_centavos: -54321 },
      { ref: "p1:3", pagina: 1, y0: 128, y1: 128, descripcion: "TERCERO", monto_centavos: 700 },
      { ref: "p2:1", pagina: 2, y0: 80, y1: 200, descripcion: "SOLO", monto_centavos: 1 },
    ],
  };
  const g = geometriaDeDetalle(detalle);
  assert.deepEqual(g, [
    { ref: "p1:1", pagina: 1, y0: 100, paso: 14 },
    { ref: "p1:2", pagina: 1, y0: 114, paso: 14 },
    { ref: "p1:3", pagina: 1, y0: 128, paso: 14 },
    { ref: "p2:1", pagina: 2, y0: 80, paso: null },
  ]);
  const h = "a".repeat(64), f = "b".repeat(16);
  const ruta = escribirGeometria(d, h, f, g);
  assert.equal(statSync(d).mode & 0o777, 0o700);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  const bytes = readFileSync(ruta, "utf8");
  for (const prohibido of ["CENTINELA", "OTRO", "TERCERO", "12345", "54321", "monto", "descripcion", "y1"]) {
    assert.equal(bytes.includes(prohibido), false, prohibido);
  }
  assert.deepEqual(leerGeometria(d, h, f), g);
  assert.equal(rutaDeGeometria(d, h, f), ruta);
}));

test("§9 · el recorte real mide al menos UN paso; sabotearlo con y1-y0≈0 lo pondría rojo", () => temporal((d) => {
  const pdf = join(d, "sintetico.pdf");
  writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(FIX, "utf8"))));
  const paso = 14;
  const png = pngDeRenglon(pdf, { ref: "p1:1", pagina: 1, y0: 115, paso });
  assert.deepEqual([...png.subarray(1, 4)], [80, 78, 71], "firma PNG");
  const alto = png.readUInt32BE(20);
  assert.ok(alto >= paso * 2, `alto ${alto}px < un paso de ${paso * 2}px`);
  assert.ok(alto > Math.ceil(0.9 * 2), "un y1-y0 de 0.9 pt habría pasado");
}));

test("§10 · pdftoppm recibe prefijo explícito, el temporal es 0700 y desaparece aun si falla", () => temporal((d) => {
  const archivo = join(d, "sintetico.pdf");
  writeFileSync(archivo, "PDF sintético");
  let temporalVisto = null;
  const falso = (_bin, args, opts) => {
    temporalVisto = opts.cwd;
    assert.equal(statSync(opts.cwd).mode & 0o777, 0o700);
    assert.notEqual(args.at(-1), "-");
    writeFileSync(`${args.at(-1)}.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  };
  assert.equal(pngDeRenglon(archivo, { pagina: 1, y0: 20, paso: 12 }, falso).length, 4);
  assert.equal(existsSync(temporalVisto), false);

  let temporalFallido = null;
  assert.throws(() => pngDeRenglon(archivo, { pagina: 1, y0: 20, paso: 12 }, (_b, _a, o) => {
    temporalFallido = o.cwd;
    throw new Error("fallo sintético");
  }), /fallo sintético/);
  assert.equal(existsSync(temporalFallido), false);

  const args = argumentosDePdftoppm(archivo, join(d, "salida"), { pagina: 1, y0: 20, paso: 12 });
  for (const bandera of ["-r", "-x", "-y", "-W", "-H", "-singlefile"]) assert.ok(args.includes(bandera), bandera);
  assert.notEqual(args.at(-1), "-");
}));

test("Corregir abre por OCR un estado de texto que la página no dibuja, y el recorte usa el mismo marco (-cropbox)", () => temporalAsync(async (d) => {
  mkdirSync(join(d, "data", "estados_cuenta", "bbva"), { recursive: true });
  const pdf = join(d, "data", "estados_cuenta", "bbva", "estado.pdf");
  writeFileSync(pdf, "bytes PDF sintéticos");
  const lecturas = [];
  const ejecutar = async (args) => {
    if (args[0] === CLI_CARGAR) return { codigo: 0, stdout: `${pdf}\tbbva\tbbva\n`, stderr: "" };
    lecturas.push(args.includes("--ocr"));
    if (!args.includes("--ocr")) {
      return { codigo: 1, stdout: "", stderr: "ingesta-pdf: RECHAZADO — [texto-que-no-se-ve] el texto del PDF trae al menos 3 palabra(s) que la página no dibuja\n" };
    }
    return { codigo: 0, stdout: `${JSON.stringify({
      version: 1, ok: true, base: "produccion",
      filas: [{ ref: "p1:1", pagina: 1, y0: 100, y1: 100.2, fecha: "2026-01-01", descripcion: "X", monto_centavos: -100, perdida: false }],
      perdidas: [], omitidas: [], totales: null, cuadre: null, lados: null, acusadas: [], implicaciones: [], refuerzo: null,
    })}\n`, stderr: "" };
  };
  const cache = join(d, "cache");
  const detalle = await detalleDelPlan({ institucion: "bbva", periodo: "2026-01", raiz: d }, { ejecutar, cacheDir: cache });
  assert.equal(detalle.ok, true, JSON.stringify(detalle));
  assert.equal(detalle.documento.ocr, true);
  assert.deepEqual(lecturas, [false, true]);

  const pedido = { institucion: "bbva", periodo: "2026-01", sha: sha(pdf), ref: "p1:1", base: "produccion" };
  let marco = null;
  const r = await recortar(pedido, { ejecutar, cacheDir: cache, raiz: d, rasterizar: (_a, _g, _e, o) => { marco = o; return Buffer.alloc(1); } });
  assert.equal(r.ok, true);
  assert.deepEqual(marco, { ocr: true });
  assert.deepEqual(lecturas, [false, true], "el recorte releyó un documento cuya geometría ya estaba en caché");

  const g = { pagina: 1, y0: 20, paso: 12 };
  assert.equal(argumentosDePdftoppm(pdf, join(d, "s"), g, { ocr: true })[0], "-cropbox");
  assert.equal(argumentosDePdftoppm(pdf, join(d, "s"), g).includes("-cropbox"), false);
}));

test("Corregir no relee por OCR un estado que se rechazó por otro motivo", () => temporalAsync(async (d) => {
  mkdirSync(join(d, "data", "estados_cuenta", "bbva"), { recursive: true });
  const pdf = join(d, "data", "estados_cuenta", "bbva", "estado.pdf");
  writeFileSync(pdf, "bytes PDF sintéticos");
  const lecturas = [];
  const ejecutar = async (args) => {
    if (args[0] === CLI_CARGAR) return { codigo: 0, stdout: `${pdf}\tbbva\tbbva\n`, stderr: "" };
    lecturas.push(args.includes("--ocr"));
    return { codigo: 1, stdout: "", stderr: "ingesta-pdf: RECHAZADO — [pdftotext-fallo] no se pudo leer\n" };
  };
  const r = await detalleDelPlan({ institucion: "bbva", periodo: "2026-01", raiz: d }, { ejecutar, cacheDir: join(d, "cache") });
  assert.equal(r.motivo, "documento-sin-lectura");
  assert.deepEqual(lecturas, [false]);
}));

test("§8-2 · plan → sha → ref: sha ajeno se niega antes de leer detalle y la segunda visita usa caché", () => temporalAsync(async (d) => {
  mkdirSync(join(d, "data", "estados_cuenta", "bbva"), { recursive: true });
  const pdf = join(d, "data", "estados_cuenta", "bbva", "estado.pdf");
  writeFileSync(pdf, "bytes PDF sintéticos");
  const cache = join(d, "cache");
  let detalles = 0;
  const ejecutar = async (args) => {
    if (args[0] === CLI_CARGAR) return { codigo: 0, stdout: `${pdf}\tbbva\tbbva\n`, stderr: "" };
    detalles++;
    return { codigo: 0, stdout: `${JSON.stringify({
      version: 1, ok: true, base: "produccion",
      filas: [
        { ref: "p1:1", pagina: 1, y0: 100, y1: 100.2, fecha: "2026-01-01", descripcion: "CENTINELA", monto_centavos: -100, perdida: false },
        { ref: "p1:2", pagina: 1, y0: 114, y1: 114.2, fecha: "2026-01-02", descripcion: "OTRO", monto_centavos: -200, perdida: false },
      ], perdidas: [], omitidas: [], totales: null, cuadre: null, lados: null, acusadas: [], implicaciones: [], refuerzo: null,
    })}\n`, stderr: "" };
  };
  const base = { institucion: "bbva", periodo: "2026-01", sha: sha(pdf), ref: "p1:1", base: "produccion" };
  const raiz = d;
  const ajeno = await recortar({ ...base, sha: "0".repeat(64) }, { ejecutar, cacheDir: cache, raiz, rasterizar: () => { throw new Error("no debía rasterizar"); } });
  assert.equal(ajeno.motivo, "documento-cambio");
  assert.equal(detalles, 0, "un sha ajeno alcanzó el detalle");

  const a = await recortar(base, { ejecutar, cacheDir: cache, raiz, rasterizar: (_p, g) => Buffer.from(JSON.stringify(g)) });
  assert.equal(a.ok, true);
  assert.equal(detalles, 1);
  assert.equal(readdirSync(cache).length, 1);
  assert.equal(readFileSync(join(cache, readdirSync(cache)[0]), "utf8").includes("CENTINELA"), false);
  const b = await recortar({ ...base, ref: "p1:2" }, { ejecutar, cacheDir: cache, raiz, rasterizar: (_p, g) => Buffer.from(JSON.stringify(g)) });
  assert.equal(b.ok, true);
  assert.equal(detalles, 1, "la caché de geometría no evitó releer el documento");

  const inexistente = await recortar({ ...base, ref: "p9:9" }, { ejecutar, cacheDir: cache, raiz, rasterizar: () => Buffer.alloc(0) });
  assert.equal(inexistente.motivo, "fila-no-esta");

  // Un plan que nombrara un archivo FUERA de `<raiz>/data/estados_cuenta` no se lee (ni su sha).
  const fuera = join(d, "fuera.pdf");
  writeFileSync(fuera, "bytes PDF sintéticos");
  const otro = async (args) => (args[0] === CLI_CARGAR ? { codigo: 0, stdout: `${fuera}\tbbva\tbbva\n`, stderr: "" } : ejecutar(args));
  const n = detalles;
  assert.equal((await recortar({ ...base, sha: sha(fuera) }, { ejecutar: otro, cacheDir: cache, raiz, rasterizar: () => Buffer.alloc(0) })).motivo, "archivo-fuera-de-la-carpeta");
  assert.equal(detalles, n, "un archivo fuera de la carpeta llegó a leerse");
}));

test("§8-4 · los parámetros de /recorte son una lista CERRADA: uno de más es alguien nombrando un archivo", () => {
  const ok = { institucion: "bbva", periodo: "2026-01", sha: "a".repeat(64), ref: "p1:1" };
  assert.equal(peticionDeRecorte(ok).ok, true);
  assert.equal(peticionDeRecorte({ ...ok, banda: "pagina" }).peticion.banda, "pagina");
  for (const extra of ["archivo", "ruta", "file", "x"]) assert.equal(peticionDeRecorte({ ...ok, [extra]: "/etc/hosts" }).motivo, "archivo-fuera-de-la-carpeta", extra);
  assert.equal(peticionDeRecorte({ ...ok, sha: "corto" }).motivo, "fila-sin-huella");
  assert.equal(peticionDeRecorte({ ...ok, sha: undefined }).motivo, "fila-sin-huella");
  for (const [k, v] of [["ref", "../p1"], ["periodo", "2026-13"], ["base", "otra"], ["banda", "todo"], ["institucion", " "]]) {
    assert.equal(peticionDeRecorte({ ...ok, [k]: v }).motivo, "peticion-incompleta", k);
  }
});

test("§8-3 · una identidad que ninguna vía del plan resuelve es archivo-fuera-de-la-carpeta", async () => {
  const r = await recortar({ institucion: "inventada", periodo: "2026-01", sha: "a".repeat(64), ref: "p1:1", base: "produccion" }, {
    ejecutar: async () => ({ codigo: 1, stdout: "", stderr: "rechazo sintético" }),
    cacheDir: join(tmpdir(), "no-se-usa"), rasterizar: () => Buffer.alloc(0),
  });
  assert.equal(r.motivo, "archivo-fuera-de-la-carpeta");
});

test("§10-2 · ningún módulo de acciones/app-local usa `-` como prefijo de salida de pdftoppm", () => {
  const fuentes = [
    join(RAIZ, "scripts", "lib", "acciones", "recorte.mjs"),
    join(RAIZ, "scripts", "lib", "app-local", "app.mjs"),
    ...readdirSync(join(RAIZ, "scripts", "lib", "app-local", "rutas")).map((f) => join(RAIZ, "scripts", "lib", "app-local", "rutas", f)),
  ].map((p) => readFileSync(p, "utf8")).join("\n");
  assert.doesNotMatch(fuentes, /pdftoppm[^\n]*["']-["']/);
});
