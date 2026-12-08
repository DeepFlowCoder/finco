// Tests del RELLENO del término de alcance pie↔resumen (migración 0030): la lib pura del
// orquestador, el modo `ingesta-pdf --rellenar-alcance` y `verificar.mjs rellenar-alcance`, por
// los CLI de verdad. node:test, fixtures SINTÉTICAS convertidas a PDF en un temporal; ningún test
// lee data/, config/, output/ ni finanzas-datos/.
//
// Correr: node --test scripts/lib/rellenar-alcance.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parsePaginas, extraerTotales, PERFILES } from "./pdf-estado.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { planDeRelleno, veredictoDeRelectura, PERFILES_CON_BLOQUE_DE_RESUMEN, VEREDICTOS_POSITIVOS } from "./rellenar-alcance.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const INGESTA = join(AQUI, "..", "ingesta-pdf.mjs");
const VERIFICAR = join(AQUI, "..", "verificar.mjs");
const xhtml = (n) => readFileSync(join(FIX, n), "utf8");
const ALCANCES = "estado-bbva-alcances-del-pie-y-del-resumen.xhtml";
const HSBC_C3 = "estado-hsbc-compra-nueva-a-meses.xhtml";
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

// ─── la LISTA CERRADA ───

test("§REL-1 — la lista cerrada coincide con lo que el extractor DECLARA, y todo perfil está clasificado", () => {
  const conBloque = { bbva: "estado-bbva-sintetico.xhtml", hsbc: "estado-hsbc-sintetico.xhtml" };
  const sinBloque = { "santander-crédito": "estado-santander-credito-sintetico.xhtml", "santander-débito": "estado-santander-debito-sintetico.xhtml" };
  for (const [id, f] of Object.entries(conBloque)) {
    const t = extraerTotales(parsePaginas(xhtml(f)), PERFILES[id]);
    assert.ok(t.verificable && "resumen" in t, `${id}: el extractor declara su bloque de resumen`);
    assert.ok(PERFILES_CON_BLOQUE_DE_RESUMEN.has(id));
  }
  for (const [id, f] of Object.entries(sinBloque)) {
    const t = extraerTotales(parsePaginas(xhtml(f)), PERFILES[id]);
    assert.ok(t.verificable && !("resumen" in t), `${id}: CONTROL — verificable y SIN bloque de resumen`);
    assert.ok(!PERFILES_CON_BLOQUE_DE_RESUMEN.has(id));
  }
  // `amex` (tabla) y `generico` no declaran bloque; un perfil NUEVO sin clasificar pone esto rojo.
  const clasificados = new Set([...Object.keys(conBloque), ...Object.keys(sinBloque), "amex", "generico"]);
  for (const id of Object.keys(PERFILES)) assert.ok(clasificados.has(id), `perfil '${id}' sin clasificar: ¿declara bloque de resumen?`);
  assert.deepEqual([...PERFILES_CON_BLOQUE_DE_RESUMEN].sort(), Object.keys(conBloque).sort());
});

// ─── planDeRelleno (PURA) ───

const ase = (o) => ({ institucion: "bbva", periodo: "2026-01", fuente: "documento", origen_sha256: "a".repeat(64), alcance_pie_resumen_centavos: null, ...o });
const perfilDe = (inst) => ({ bbva: "bbva", hsbc: "hsbc", amex: "amex" }[inst.split("/")[0]] ?? null);

test("§REL-2 — planDeRelleno: sólo documento + perfil con bloque + NULL; el archivo se busca por HUELLA y el carril por la capa de texto", () => {
  const archivos = [
    { ruta: "data/estados_cuenta/bbva/x.pdf", sha: "a".repeat(64), legible: "texto" },
    { ruta: "data/estados_cuenta/hsbc/y.pdf", sha: "b".repeat(64), legible: "imagen" },
    { ruta: "data/estados_cuenta/hsbc/z.pdf", sha: "c".repeat(64), legible: "?" },
  ];
  const p = planDeRelleno({
    perfilDe, archivos, aserciones: [
      ase({}),
      ase({ institucion: "hsbc", periodo: "2026-03", origen_sha256: "b".repeat(64) }),
      ase({ institucion: "hsbc", periodo: "2026-04", origen_sha256: "c".repeat(64) }),
      ase({ periodo: "2026-02", origen_sha256: "d".repeat(64) }),
      ase({ periodo: "2026-03", alcance_pie_resumen_centavos: 0 }),
      ase({ institucion: "amex", periodo: "2026-01" }),
      ase({ periodo: "2026-04", fuente: "backfill" }),
      ase({ institucion: "desconocido", periodo: "2026-01" }),
    ],
  });
  assert.deepEqual(p.candidatos, [
    { institucion: "bbva", periodo: "2026-01", ruta: "data/estados_cuenta/bbva/x.pdf", ocr: false },
    { institucion: "hsbc", periodo: "2026-03", ruta: "data/estados_cuenta/hsbc/y.pdf", ocr: true },
  ]);
  assert.deepEqual(p.sinDocumento, [
    { institucion: "hsbc", periodo: "2026-04", motivo: "legibilidad-no-medida" },
    { institucion: "bbva", periodo: "2026-02", motivo: "documento-no-encontrado" },
  ]);
  assert.deepEqual(p.yaLlevan, [{ institucion: "bbva", periodo: "2026-03" }], "un término CERO también es un término: no se relee");
  assert.equal(p.noAplica, 3, "amex, el backfill y una institución sin perfil");
});

test("§REL-3 — veredictoDeRelectura: el token propio del relleno, o el rechazo de la ingesta si se cayó antes", () => {
  const ok = veredictoDeRelectura("x\n  E1: rota (sobra) → cuadra · E2: rota (sobra) → cuadra · E3: cuadra (no lleva término)\ningesta-pdf: ALCANCE — [rellenaria] bbva 2026-01 — …", 0);
  assert.deepEqual(ok, { codigo: "rellenaria", positivo: true, transicion: "E1: rota (sobra) → cuadra · E2: rota (sobra) → cuadra · E3: cuadra (no lleva término)" });
  assert.equal(veredictoDeRelectura("ingesta-pdf: ALCANCE — [sha-distinto] bbva 2026-01", 1).positivo, false);
  assert.deepEqual(veredictoDeRelectura("ingesta-pdf: RECHAZADO — [sin-asercion-posible] …", 1), { codigo: "sin-asercion-posible", positivo: false, transicion: null });
  assert.equal(veredictoDeRelectura("", 3).codigo, "sin-veredicto-exit-3", "un hijo mudo no es un éxito");
  assert.equal(veredictoDeRelectura("ingesta-pdf: ALCANCE — [rellenado] x", 1).positivo, false, "un exit ≠ 0 no es positivo aunque el token lo sea");
  assert.deepEqual([...VEREDICTOS_POSITIVOS].sort(), ["rellenado", "rellenaria", "ya-relleno"]);
});

// ─── los CLI de verdad ───

function arbol() {
  const raiz = mkdtempSync(join(tmpdir(), "rellenar-alcance-"));
  mkdirSync(join(raiz, "data", "estados_cuenta", "bbva"), { recursive: true });
  mkdirSync(join(raiz, "data", "estados_cuenta", "hsbc"), { recursive: true });
  mkdirSync(join(raiz, "data", "base_datos"), { recursive: true });
  return { raiz, db: join(raiz, "data", "base_datos", "ledger.sqlite") };
}
function pdf(raiz, inst, nombre, fixture, cambio = (s) => s) {
  const ruta = join(raiz, "data", "estados_cuenta", inst, nombre);
  writeFileSync(ruta, pdfDeTexto(parseFixture(cambio(xhtml(fixture)))));
  return ruta;
}
const correr = (cli, argv) => {
  const r = spawnSync(process.execPath, [cli, ...argv], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { salida: `${r.stdout}${r.stderr}`, status: r.status };
};
const ingerir = (file, inst, periodo, db, extra = []) => correr(INGESTA, ["--file", file, "--institucion", inst, "--periodo", periodo, "--db", db, ...extra]);
const leerAlcance = (db, periodo = "2026-01") => {
  const d = new DatabaseSync(db, { readOnly: true });
  try { return d.prepare("SELECT alcance_pie_resumen_centavos v FROM asercion_saldo WHERE periodo = ?").get(periodo).v; } finally { d.close(); }
};
const escribirSql = (db, sql, ...p) => { const d = new DatabaseSync(db); try { d.prepare(sql).run(...p); } finally { d.close(); } };

test("§REL-4 — la ingesta de HOY persiste el término y lo ANUNCIA; verificar saldos lo evalúa y lo dice", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    const r = ingerir(f, "bbva", "2026-01", db);
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /término de alcance pie↔resumen: DECLARADO/);
    assert.equal(leerAlcance(db), 3000);
    const s = correr(VERIFICAR, ["saldos", "--db", db]);
    assert.equal(s.status, 0, s.salida);
    assert.match(s.salida, /bbva 2026-01 \(deuda, documento, alcance pie↔resumen declarado\)\n {6}E1: cuadra/);
    assert.ok(!s.salida.includes("3000") && !s.salida.includes("30.00"), "leak-safe");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("★ §REL-5 — el modo por documento: DRY-RUN no toca un byte del libro; --escribir llena SÓLO el NULL; un relleno jamás pisa", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    assert.equal(ingerir(f, "bbva", "2026-01", db).status, 0);
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL"); // una aserción de antes de la 0030
    const huella = sha(readFileSync(db));
    const seco = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance"]);
    assert.equal(seco.status, 0, seco.salida);
    assert.match(seco.salida, /ALCANCE — \[rellenaria\] bbva 2026-01/);
    assert.match(seco.salida, /E1: rota \(sobra\) → cuadra/);
    assert.equal(sha(readFileSync(db)), huella, "el dry-run no escribe NADA en el libro");
    const real = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
    assert.equal(real.status, 0, real.salida);
    assert.match(real.salida, /ALCANCE — \[rellenado\]/);
    assert.equal(leerAlcance(db), 3000);
    const otra = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
    assert.equal(otra.status, 0);
    assert.match(otra.salida, /ALCANCE — \[ya-relleno\]/);
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = 1");
    const pisa = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
    assert.equal(pisa.status, 1);
    assert.match(pisa.salida, /ALCANCE — \[alcance-distinto\]/);
    assert.equal(leerAlcance(db), 1, "el valor existente se conserva");
    // Y nada de esto agregó ni quitó filas.
    const d = new DatabaseSync(db, { readOnly: true });
    assert.equal(d.prepare("SELECT COUNT(*) n FROM transaccion").get().n, 4);
    d.close();
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§REL-6 — se llena sólo si el documento SE REPRODUCE: otra huella, otro saldo, otro cuadre o un candado NO escriben", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    assert.equal(ingerir(f, "bbva", "2026-01", db).status, 0);
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL");
    const caso = (file, codigo) => {
      const r = ingerir(file, "bbva", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
      assert.equal(r.status, 1, r.salida);
      assert.match(r.salida, new RegExp(`ALCANCE — \\[${codigo}\\]`));
      assert.equal(leerAlcance(db), null, `${codigo}: el NULL se queda`);
    };
    // El MISMO documento con otra descripción: cuadra igual, pero no es el archivo de la aserción.
    caso(pdf(raiz, "bbva", "copia.pdf", ALCANCES, (s) => s.replace(">TIENDA<", ">BAZAR<")), "sha-distinto");
    // Un documento que no cuadra contra su pie: no es la lectura con la que el mes entró.
    caso(pdf(raiz, "bbva", "nocuadra.pdf", "estado-bbva-pie-y-resumen-no-concuerdan.xhtml"), "cuadre-no-se-reproduce");
    escribirSql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = saldo_cierre_centavos + 1");
    caso(f, "cierre-no-se-reproduce");
    escribirSql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = saldo_cierre_centavos - 1, saldo_anterior_centavos = saldo_anterior_centavos + 1");
    caso(f, "anterior-no-se-reproduce");
    escribirSql(db, "UPDATE asercion_saldo SET saldo_anterior_centavos = saldo_anterior_centavos - 1, saldo_a_meses_centavos = 5");
    caso(f, "a-meses-no-se-reproduce");
    escribirSql(db, "UPDATE asercion_saldo SET saldo_a_meses_centavos = NULL");
    escribirSql(db, "INSERT INTO mes_congelado (institucion, periodo, congelado_en) VALUES ('bbva', '2026-01', '2026-02-01')");
    caso(f, "mes-congelado");
    escribirSql(db, "UPDATE mes_congelado SET descongelado_en = '2026-02-02'");
    // CONTROL: con todo devuelto a su lugar, el MISMO archivo sí se reproduce.
    const ok = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
    assert.equal(ok.status, 0, ok.salida);
    assert.equal(leerAlcance(db), 3000);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§REL-7 — hsbc por el carril de C3: la relectura reproduce la ADOPCIÓN de la tabla A y llena el término", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "hsbc", "hsbc-2026-01.pdf", HSBC_C3);
    const r = ingerir(f, "hsbc", "2026-01", db);
    assert.equal(r.status, 0, r.salida);
    const d = leerAlcance(db);
    assert.ok(Number.isInteger(d) && d !== 0, "CONTROL: el pie cuenta la compra entera y el bloque su parcialidad");
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL");
    const rr = ingerir(f, "hsbc", "2026-01", db, ["--rellenar-alcance", "--escribir"]);
    assert.equal(rr.status, 0, rr.salida);
    assert.match(rr.salida, /ALCANCE — \[rellenado\]/);
    assert.match(rr.salida, /E1: rota \(falta\) → cuadra/);
    assert.equal(leerAlcance(db), d, "el mismo término que la ingesta habría persistido");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§REL-8 — un perfil sin bloque NO lleva término; las banderas ajenas y --escribir suelto se rechazan antes de leer", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    const ajena = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--manual"]);
    assert.equal(ajena.status, 2);
    assert.match(ajena.salida, /\[bandera-ajena-al-relleno\] --manual/);
    const seco = ingerir(f, "bbva", "2026-01", db, ["--rellenar-alcance", "--dry-run"]);
    assert.equal(seco.status, 2, "el relleno ya ES un dry-run por default: --dry-run no significa nada acá");
    const suelto = ingerir(f, "bbva", "2026-01", db, ["--escribir"]);
    assert.equal(suelto.status, 2);
    assert.match(suelto.salida, /\[escribir-sin-rellenar-alcance\]/);
    const sinLibro = ingerir(f, "bbva", "2026-01", join(raiz, "no-existe.sqlite"), ["--rellenar-alcance"]);
    assert.match(sinLibro.salida, /ALCANCE — \[sin-ledger\]/);
    assert.equal(spawnSync("ls", [join(raiz, "no-existe.sqlite")]).status !== 0, true, "el dry-run no CREA un libro");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("★ §REL-9 — el orquestador: dry-run por default, --escribir llena, y dice el antes y el después de los saldos", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    assert.equal(ingerir(f, "bbva", "2026-01", db).status, 0);
    const g = pdf(raiz, "hsbc", "hsbc-2026-01.pdf", HSBC_C3);
    assert.equal(ingerir(g, "hsbc", "2026-01", db).status, 0);
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL");
    // Una aserción cuyo documento ya no está en disco: se dice y queda en NULL.
    escribirSql(db, `INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_anterior_centavos, saldo_cierre_centavos, origen_sha256, fuente, creada_en)
                     VALUES ('bbva', '2025-06', 'deuda', 0, 0, '${"9".repeat(64)}', 'documento', '2026-03-01')`);
    const huella = sha(readFileSync(db));
    const seco = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz]);
    assert.equal(seco.status, 1, seco.salida);
    assert.match(seco.salida, /DRY-RUN — nada se escribe/);
    assert.match(seco.salida, /✓ bbva 2026-01 {2}\[rellenaria\] {2}E1: rota \(sobra\) → cuadra/);
    assert.match(seco.salida, /✓ hsbc 2026-01 {2}\[rellenaria\] {2}E1: rota \(falta\) → cuadra/);
    assert.match(seco.salida, /✗ bbva 2025-06 {2}\[documento-no-encontrado\] — queda en NULL/);
    assert.match(seco.salida, /para escribir: la MISMA línea con --escribir/);
    assert.equal(sha(readFileSync(db)), huella, "el dry-run del orquestador tampoco toca el libro");
    const real = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz, "--escribir"]);
    assert.equal(real.status, 1, "uno quedó en NULL: el exit lo dice");
    assert.match(real.salida, /\[rellenado\]/);
    assert.match(real.salida, /saldos: antes 0 cuadran · 2 rotas/);
    assert.match(real.salida, /ahora 2 cuadran · 0 rotas/);
    assert.ok(!/\b3000\b|30\.00/.test(real.salida), "leak-safe");
    escribirSql(db, "DELETE FROM asercion_saldo WHERE periodo = '2025-06'");
    const nada = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz]);
    assert.equal(nada.status, 0, nada.salida);
    assert.match(nada.salida, /nada que rellenar/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§REL-10 — el mes que entró con OTRA lectura se relee SOLO: filtro por institución y periodo, y --dpi sólo con ese filtro", () => {
  const { raiz, db } = arbol();
  try {
    const f = pdf(raiz, "bbva", "bbva-2026-01.pdf", ALCANCES);
    assert.equal(ingerir(f, "bbva", "2026-01", db).status, 0);
    const g = pdf(raiz, "hsbc", "hsbc-2026-01.pdf", HSBC_C3);
    assert.equal(ingerir(g, "hsbc", "2026-01", db).status, 0);
    escribirSql(db, "UPDATE asercion_saldo SET alcance_pie_resumen_centavos = NULL");
    const suelto = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz, "--dpi", "600"]);
    assert.equal(suelto.status, 2, "un --dpi sin mes releería a todos con una lectura que no es la suya");
    assert.match(suelto.salida, /\[dpi-sin-mes\]/);
    const malo = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz, "--institucion", "bbva", "--periodo", "2026-01", "--dpi", "6OO"]);
    assert.equal(malo.status, 2);
    const filtrado = correr(VERIFICAR, ["rellenar-alcance", "--db", db, "--raiz", raiz, "--institucion", "bbva", "--periodo", "2026-01", "--escribir"]);
    assert.equal(filtrado.status, 0, filtrado.salida);
    assert.match(filtrado.salida, /1 fuera del filtro/);
    assert.match(filtrado.salida, /✓ bbva 2026-01 {2}\[rellenado\]/);
    assert.ok(!/hsbc 2026-01 {2}\[/.test(filtrado.salida), "el otro mes ni se relee");
    assert.equal(leerAlcance(db), 3000);
    const d = new DatabaseSync(db, { readOnly: true });
    assert.equal(d.prepare("SELECT alcance_pie_resumen_centavos v FROM asercion_saldo WHERE institucion = 'hsbc'").get().v, null);
    d.close();
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§REL-11 — planDeRelleno: el filtro cuenta lo que deja fuera, y no relee lo filtrado", () => {
  const archivos = [{ ruta: "a.pdf", sha: "a".repeat(64), legible: "texto" }];
  const p = planDeRelleno({ perfilDe, archivos, institucion: "bbva", periodo: "2026-02",
    aserciones: [ase({}), ase({ periodo: "2026-02" }), ase({ institucion: "hsbc", periodo: "2026-02" })] });
  assert.equal(p.fueraDelFiltro, 2);
  assert.deepEqual(p.candidatos.map((c) => c.periodo), ["2026-02"]);
});
