// Sólo páginas fabricadas aquí, sin datos personales ni importes. OCR real en serie.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { pdfDeTexto, pdfDeImagen, parsePGM } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { identificarPorOcr } from "./identificar-estado-disco.mjs";
import { binarioPresente, idiomasTesseract, extraerPaginas } from "./extraer-paginas.mjs";
import { estados } from "./acciones/estados.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const OCR = binarioPresente("tesseract") && idiomasTesseract().includes("spa");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const pagina = (lineas) => ({ ancho: 612, alto: 792, palabras: lineas.map((texto, i) => ({ x: 40, x2: 570, y: 60 + i * 40, y2: 82 + i * 40, texto })) });

function imagen(dir, lineas, segunda = null) {
  const pgs = [pagina(lineas), ...(segunda ? [pagina(segunda)] : [])];
  const texto = join(dir, "fabricado.pdf");
  writeFileSync(texto, pdfDeTexto(pgs));
  assert.ok(readFileSync(texto).includes("%PDF-"));
  execFileSync("pdftoppm", ["-r", "150", "-gray", texto, join(dir, "r")], { stdio: "ignore" });
  const rasters = readdirSync(dir).filter((f) => /^r-.*\.pgm$/.test(f)).sort().map((f) => parsePGM(readFileSync(join(dir, f))));
  const bytes = pdfDeImagen(rasters, pgs);
  const salida = join(dir, "imagen.pdf");
  writeFileSync(salida, bytes);
  assert.equal(execFileSync("pdftotext", [salida, "-"], { encoding: "utf8" }).trim(), "", "es realmente imagen, sin texto oculto");
  return bytes;
}

function mundo() {
  const dir = mkdtempSync(join(tmpdir(), "fc-identificar-test-"));
  const raiz = join(dir, "raiz");
  const bandeja = join(raiz, "data/estados_cuenta/_bandeja");
  mkdirSync(bandeja, { recursive: true });
  assert.ok(existsSync(bandeja));
  const env = { ...process.env, TMPDIR: dir };
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/ordenar-estados.mjs"), "--json", "--raiz", join(raiz, "data/estados_cuenta"), ...args], { cwd: dir, env, encoding: "utf8", timeout: 90000 });
    assert.ok([0, 1].includes(r.status), r.stderr);
    return JSON.parse(r.stdout);
  };
  const ejecutar = async (args) => {
    const r = spawnSync(process.execPath, args, { cwd: dir, env, encoding: "utf8", timeout: 90000 });
    return { ok: r.status === 0, codigo: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  return { dir, raiz, bandeja, cli, ejecutar, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

test("0428: imagen anónima → OCR sólo de portada → renombrar/archivar → requiere OCR; confirmar no relee", { skip: !OCR }, async () => {
  const m = mundo();
  try {
    // La segunda página contradice el banco: si se lee, no se podría clasificar.
    const bytes = imagen(m.dir, ["Banco Santander Mexico", "LikeU", "Fecha de corte: 19 de noviembre de 2026"], ["BBVA Mexico", "Mes del estado: diciembre 2026"]);
    const file = join(m.bandeja, "descarga.pdf");
    writeFileSync(file, bytes);
    assert.equal(sha(readFileSync(file)), sha(bytes));
    const plan = await estados.simular({ raiz: m.raiz }, { lote: [sha(bytes)] }, m.ejecutar);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.docs[0].estado, "requiere-ocr");
    assert.equal(plan.docs[0].destino, "santander/likeu");
    assert.equal(plan.docs[0].nombre, "2026-11.pdf");
    const cache = join(m.bandeja, ".identificacion");
    const archivoCache = join(cache, readdirSync(cache)[0]);
    const antes = statSync(archivoCache).mtimeMs;
    assert.equal(statSync(archivoCache).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(archivoCache, "utf8"), /palabras|Fecha|noviembre|Mexico/);
    const aplicado = await estados.aplicar(plan, { token: plan.token }, m.ejecutar);
    assert.equal(aplicado.ok, true, JSON.stringify(aplicado));
    assert.equal(sha(readFileSync(join(m.raiz, "data/estados_cuenta/santander/likeu/2026-11.pdf"))), sha(bytes));
    assert.equal(existsSync(file), false);
    assert.equal(statSync(archivoCache).mtimeMs, antes, "se reutilizó la identificación, sin segundo OCR");
  } finally { m.cerrar(); }
});

test("0428: contexto conserva cuenta con portada neutra, rechaza otro banco y otro producto", { skip: !OCR }, () => {
  const m = mundo();
  try {
    const bytes = imagen(m.dir, ["Documento sintetico", "Mes del estado: noviembre 2026"]);
    writeFileSync(join(m.bandeja, "descarga.pdf"), bytes);
    assert.equal(sha(readFileSync(join(m.bandeja, "descarga.pdf"))), sha(bytes));
    const r = m.cli("--dry-run", "--solo", "descarga.pdf", "--cuenta", "santander/likeu");
    assert.equal(r.clasificados[0].destino, "santander/likeu");
    assert.equal(r.clasificados[0].requiere_ocr, true);
    assert.equal(m.cli("--dry-run", "--solo", "descarga.pdf").pendientes.length, 1, "el contexto no contamina el caché");
    const otro = imagen(m.dir, ["BBVA Mexico", "Mes del estado: noviembre 2026"]);
    writeFileSync(join(m.bandeja, "otro.pdf"), otro);
    assert.equal(sha(readFileSync(join(m.bandeja, "otro.pdf"))), sha(otro));
    const no = m.cli("--dry-run", "--solo", "otro.pdf", "--cuenta", "santander/likeu");
    assert.equal(no.pendientes[0].motivo, "cuenta-contradictoria");
    assert.deepEqual(no.pendientes[0].candidatos, ["bbva", "santander/likeu"]);
    assert.equal(existsSync(join(m.bandeja, "otro.pdf")), true);
  } finally { m.cerrar(); }
});

test("0428: nombre reconocido evita OCR; portada ambigua y mes contradictorio quedan quietos", { skip: !OCR }, () => {
  const m = mundo();
  try {
    const bytes = imagen(m.dir, ["Banco Santander Mexico", "BBVA Mexico", "Mes del estado: noviembre 2026"]);
    writeFileSync(join(m.bandeja, "ambiguo.pdf"), bytes);
    assert.equal(sha(readFileSync(join(m.bandeja, "ambiguo.pdf"))), sha(bytes));
    assert.equal(m.cli("--solo", "ambiguo.pdf").pendientes[0].motivo, "ambiguo");
    assert.equal(existsSync(join(m.bandeja, "ambiguo.pdf")), true);
    const imagenConNombre = imagen(m.dir, ["Sin datos reconocibles"]);
    writeFileSync(join(m.bandeja, "likeu-noviembre2026.pdf"), imagenConNombre);
    assert.ok(existsSync(join(m.bandeja, "likeu-noviembre2026.pdf")));
    assert.equal(m.cli("--dry-run", "--solo", "likeu-noviembre2026.pdf").clasificados[0].via, "nombre");
    assert.equal(readdirSync(join(m.bandeja, ".identificacion")).length, 1, "el nombre reconocido no lanzó OCR");
  } finally { m.cerrar(); }
});

test("0428: un fallo o timeout no expone palabras ni repite OCR; el candado niega concurrencia", () => {
  const m = mundo();
  const previo = process.env.TMPDIR;
  process.env.TMPDIR = m.dir;
  try {
    const file = join(m.bandeja, "fabricado.pdf");
    writeFileSync(file, pdfDeTexto([pagina(["Documento sintetico"])]));
    assert.ok(existsSync(file));
    let n = 0;
    const extraer = () => { n++; const e = new Error("texto que no debe salir"); e.codigo = "ocr-tiempo-agotado"; throw e; };
    assert.equal(identificarPorOcr(file, m.bandeja, null, extraer).error, "ocr-tiempo-agotado");
    assert.equal(identificarPorOcr(file, m.bandeja, null, extraer).error, "ocr-tiempo-agotado");
    assert.equal(n, 1);
    assert.doesNotMatch(readFileSync(join(m.bandeja, ".identificacion", `${sha(readFileSync(file))}.json`), "utf8"), /texto que/);
    const otro = join(m.bandeja, "otro.pdf");
    writeFileSync(otro, pdfDeTexto([pagina(["Otro documento sintetico"])]));
    assert.ok(existsSync(otro));
    const lock = join(m.dir, "fc-identificacion-ocr.lock");
    mkdirSync(lock);
    assert.ok(existsSync(lock));
    writeFileSync(join(lock, "pid"), String(process.pid));
    assert.equal(readFileSync(join(lock, "pid"), "utf8"), String(process.pid));
    assert.equal(identificarPorOcr(otro, m.bandeja, null, extraer).error, "ocr-identificacion-ocupada");
    assert.equal(n, 1);
  } finally {
    if (previo == null) delete process.env.TMPDIR; else process.env.TMPDIR = previo;
    m.cerrar();
  }
});

test("0428: el extractor niega identificación con otras lecturas o motor", () => {
  for (const opts of [{}, { ocr: true, motor: "vision" }, { ocr: true, regiones: [{}] }]) {
    assert.throws(() => extraerPaginas("no-se-abre.pdf", { ...opts, identificacion: true }), (e) => e.codigo === "identificacion-invalida");
  }
});

test("0428: palabras dudosas no identifican y un mes corrupto de caché no se vuelve ruta", () => {
  const m = mundo();
  const previo = process.env.TMPDIR;
  process.env.TMPDIR = m.dir;
  try {
    const file = join(m.bandeja, "fabricado.pdf");
    writeFileSync(file, pdfDeTexto([pagina(["Documento sintetico"])]));
    assert.ok(existsSync(file));
    let n = 0;
    const extraer = () => { n++; return [{ palabras: [{ x: 1, x2: 200, y: 1, texto: "Banco Santander Mexico", conf: 20 }] }]; };
    const r = identificarPorOcr(file, m.bandeja, null, extraer);
    assert.equal(r.observacion.banco.ok, false);
    assert.equal(n, 1);
    const ruta = join(m.bandeja, ".identificacion", `${sha(readFileSync(file))}.json`);
    writeFileSync(ruta, JSON.stringify({ ...r, observacion: { ...r.observacion, meses: ["../../fuera"] } }));
    assert.match(readFileSync(ruta, "utf8"), /fuera/);
    identificarPorOcr(file, m.bandeja, null, extraer);
    assert.equal(n, 2, "un caché inválido se descarta antes de usar su ruta");
  } finally {
    if (previo == null) delete process.env.TMPDIR; else process.env.TMPDIR = previo;
    m.cerrar();
  }
});

test("0428: timeout real del render mata el hijo, libera el turno y deja el PDF en bandeja", () => {
  const m = mundo();
  try {
    const bin = join(m.dir, "bin");
    mkdirSync(bin);
    assert.ok(existsSync(bin));
    // Los stubs nunca consultan el sistema ni credenciales. El rasterizador cuelga a propósito.
    for (const [nombre, programa] of Object.entries({
      pdftoppm: 'if(process.argv.includes("-v")) process.exit(0); setTimeout(()=>{},60000);',
      tesseract: 'if(process.argv.includes("--list-langs")) console.log("spa");',
    })) {
      writeFileSync(join(bin, nombre), `#!${process.execPath}\n${programa}\n`, { mode: 0o700 });
      assert.match(readFileSync(join(bin, nombre), "utf8"), /^#!/);
    }
    const bytes = pdfDeTexto([pagina([])]);
    const file = join(m.bandeja, "descarga.pdf");
    writeFileSync(file, bytes);
    assert.equal(sha(readFileSync(file)), sha(bytes));
    const inicio = Date.now();
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/ordenar-estados.mjs"), "--json", "--raiz", join(m.raiz, "data/estados_cuenta")], { cwd: m.dir, env: { ...process.env, TMPDIR: m.dir, PATH: `${bin}:${process.env.PATH}` }, encoding: "utf8", timeout: 35000 });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(JSON.parse(r.stdout).pendientes[0].motivo, "ocr-tiempo-agotado");
    assert.ok(Date.now() - inicio < 30000, "el hijo respetó el techo");
    assert.equal(sha(readFileSync(file)), sha(bytes));
    assert.equal(existsSync(join(m.dir, "fc-identificacion-ocr.lock")), false);
    // The render folders live inside the private fc-ocr-<uid> parent, which stays; what it held is gone.
    const quedan = readdirSync(m.dir).filter((f) => f.startsWith("fc-ocr-")).flatMap((f) => readdirSync(join(m.dir, f)));
    assert.deepEqual(quedan, [], "el render temporal se limpió");
  } finally { m.cerrar(); }
});
