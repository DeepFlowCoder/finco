// Tests del CLI de la SESIÓN DE GRUPOS (`scripts/categorizacion-grupos.mjs`) y de su atajo
// (`sh ops/categorias.sh grupos|medir|sueltas`). Ledger SINTÉTICO en un sqlite de descarte; el CI
// corre sólo `node --test`, así que el guion de ops se mide acá también.
//
// Correr: node --test scripts/lib/categorizacion-grupos-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";
import { sesionVacia } from "./grupos-residuo.mjs";
import { armarInsumos, leerLedger } from "./acciones/comun.mjs";
import { grupos } from "./acciones/grupos.mjs";
import { localVacio } from "./categorizacion-local.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques";
const TAR = "banco-sintetico/tarjeta";

// El menú ORDENADO POR USO de ESTE ledger (el MISMO que imprime la terminal, congelado al empezar).
function menuDe(r) {
  const db = openLedger(r.db);
  try {
    return grupos.ver(armarInsumos({ tax, local: localVacio(), store: null, sesion: sesionVacia(), ledger: leerLedger(db), rutas: {}, shas: {}, hoy: "2026-10-06" })).menu;
  } finally { db.close(); }
}
const N = (menu, id, lado = "cargo") => String(menu[lado].find((m) => m.id === id).n);

// Por dinero: el importe repetido sin beneficiario (2 × 1 500) · PLATAFX (690; una cuarta fila ya es
// suscripción) · ZORVEX (410) · CENTINELA (400) · LUNARIA (8). Suelto: un SPEI de importe único.
function ledger(dir) {
  const ruta = join(dir, "g.sqlite");
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  const cargar = (inst, c, conv, filas) => {
    const sha = c.repeat(64);
    const e = insertEstado(db, { institucion: inst, periodo: "2026-03", archivo: `${c}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-04-01T00:00:00Z" });
    insertTransacciones(db, e, filas.map(([descripcion, monto_centavos, dia]) => ({ fecha: `2026-03-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
    db.prepare(`INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', ?, 0, ?, 'documento', '2026-04-01T00:00:00Z')`).run(inst, conv, sha);
  };
  cargar(DEB, "a", "activo", [
    ["PAGO TRANSFERENCIA SPEI HORA 10:11:12", -150000, "10"],
    ["PAGO TRANSFERENCIA SPEl HORA 09:08:07", -150000, "20"],
    ["PAGO TRANSFERENCIA SPE| HORA 01:02:03", -77700, "21"],
    ["PAGO TRANSF ZZQENVIO SPEl TRANSFERENCIA A CENTINELA QZXW", -20000, "22"],
    ["PAGO TRANSF ZZQENVIO SPEI TRANSFERENCIA A CENTINELA QZXW", -20000, "23"],
  ]);
  cargar(TAR, "b", "deuda", [
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "02"],
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "03"],
    ["de marzo PLATAFX ZORVEXTIENDA", -9000, "04"],
    ["de marzo PLATAFX NETFLIX", -500, "05"],
    ["de marzo ZORVEX MONTERREY", -40000, "06"],
    ["de marzo ZORVEX NORTE", -1000, "07"],
    ["de marzo LUNARIA", -800, "08"],
  ]);
  db.close();
  return ruta;
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const salida = (r) => `${r.stdout}${r.stderr}`;
// Ningún importe sin `--montos`: ni en pesos, ni con coma, ni en centavos.
const IMPORTE = /1,500|1500|150000|777|77700|30000|\$\d/;
const NOMBRES = ["centinela", "platafx", "zorvex", "quimba", "lunaria"];

function rutas(dir) {
  return { db: ledger(dir), local: join(dir, "local.json"), sesion: join(dir, "ses.json"), store: join(dir, "no-existe.json") };
}
const sesion = (r, extra, input) => node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", r.db, "--local", r.local, "--sesion", r.sesion,
  "--reclasificaciones", r.store, "--hoy", "2026-10-06", ...extra], { input });

test("§GRCLI-1 · medir es LEAK-SAFE (ni nombres ni importes), no escribe nada, y mide la cobertura tras los primeros K", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const m = node(["scripts/categorizacion-grupos.mjs", "medir", "--db", r.db, "--local", r.local, "--sesion", r.sesion, "--reclasificaciones", r.store, "--primeros", "1,3"]);
    assert.equal(m.status, 0, salida(m));
    assert.match(m.stdout, /grupos: 5 \(4 por cabeza · 1 por importe repetido\)/);
    assert.match(m.stdout, /sin texto que agrupe y con importe único: 1 movimiento\(s\)/);
    assert.match(m.stdout, /con los primeros 1: cargos [\d.]+% \(\+[\d.]+ pts\) · abonos — · reglas 0 por cabeza \+ 1 por importe/);
    assert.match(m.stdout, /con los primeros 3: .* quitarían 1 movimiento\(s\) a otra categoría/, "PLATAFX le quita la suscripción");
    assert.match(m.stdout, /rechazando las que quitan algo: .* 1 regla\(s\) rechazada\(s\)/);
    const s = salida(m).toLowerCase();
    for (const w of NOMBRES) assert.ok(!s.includes(w), `medir soltó «${w}»`);
    assert.ok(!IMPORTE.test(salida(m)), "medir soltó un importe");
    assert.equal(existsSync(r.local) || existsSync(r.sesion), false, "medir escribió un archivo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-2 · un NÚMERO guarda una regla local ACOTADA (0600), Enter salta y se recuerda por HUELLA, q sale; se retoma donde quedó", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const menu = menuDe(r);
    const s1 = sesion(r, [], `${N(menu, "gasto.compras")}\n\nq\n`);
    assert.equal(s1.status, 0, salida(s1));
    assert.match(s1.stdout, /GRUPO 1 de 5 · cargo/);
    assert.match(s1.stdout, /sin beneficiario: lo que se repite es el IMPORTE/);
    assert.match(s1.stdout, /✓ regla #1 → gasto\.compras · 2 movimiento\(s\)/);
    assert.match(s1.stdout, /cabeza «platafx»/, "el segundo grupo por dinero");
    assert.match(s1.stdout, /· saltado/);
    assert.ok(s1.stdout.includes("PLATAFX QUIMBAMEDIA"), "los ejemplos salen a la terminal del capitán");
    assert.ok(!IMPORTE.test(s1.stdout), "un importe salió sin --montos");
    assert.equal(statSync(r.local).mode & 0o777, 0o600);
    assert.equal(statSync(r.sesion).mode & 0o777, 0o600);
    const local = JSON.parse(readFileSync(r.local, "utf8"));
    assert.deepEqual(local.reglas, [{ texto: "transferencia", categoria: "gasto.compras", lado: "cargo", instituciones: [DEB], importes_centavos: [150000], nota: "sesion de grupos (importe)", declarada_en: "2026-10-06" }]);
    const ses = JSON.parse(readFileSync(r.sesion, "utf8"));
    assert.equal(ses.saltados.length, 1);
    assert.match(ses.saltados[0], /^[0-9a-f]{16}$/);
    assert.ok(!readFileSync(r.sesion, "utf8").toLowerCase().includes("platafx"), "el archivo de la sesión guardó la clave");
    // Retomar: lo guardado ya no falta y lo saltado no se repite.
    const s2 = sesion(r, [], "q\n");
    assert.equal(s2.status, 0, salida(s2));
    assert.match(s2.stdout, /1 saltado\(s\) antes no se repiten/);
    assert.match(s2.stdout, /GRUPO 1 de 3 · cargo[\s\S]*cabeza «zorvex»/);
    assert.ok(!/IMPORTE|platafx»/.test(s2.stdout));
    // `--todos` vuelve a mostrar lo saltado.
    const s3 = sesion(r, ["--todos"], "q\n");
    assert.match(s3.stdout, /GRUPO 1 de 4 · cargo[\s\S]*cabeza «platafx»/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-3 · se SIMULA antes de guardar: una regla que le quita movimientos a otra categoría PREGUNTA, y `n` no escribe", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const menu = menuDe(r);
    const s = sesion(r, [], `\n${N(menu, "gasto.compras")}\nn\nq\n`);
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /hoy capturaría 4: 3 del grupo\n\s+⚠ QUITARÍA a gasto\.suscripciones=1/);
    assert.match(s.stdout, /hoy gasto\.suscripciones: 2026-03 {2}tarjeta {2}de marzo PLATAFX NETFLIX/);
    assert.match(s.stdout, /x lo parte por la palabra que sigue/);
    assert.match(s.stdout, /⚠ además le quitaría movimientos a: gasto\.suscripciones=1/);
    assert.match(s.stdout, /no se guardó/);
    assert.equal(existsSync(r.local), false, "contestar n escribió la regla");
    const si = sesion(r, ["--todos"], `\n${N(menu, "gasto.compras")}\ns\nq\n`);
    assert.match(si.stdout, /✓ regla #1 → gasto\.compras · 3 movimiento\(s\)/);
    assert.deepEqual(JSON.parse(readFileSync(r.local, "utf8")).reglas.map((x) => [x.texto, x.instituciones]), [["platafx", [TAR]]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-4 · `x` PARTE el grupo (la clave crece una palabra) y se recuerda; un grupo que no se parte lo dice", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const s = sesion(r, [], "x\n\nx\nq\n");
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /no se puede partir/, "el grupo por importe no se parte");
    assert.match(s.stdout, /· partido/);
    assert.match(s.stdout, /cabeza «platafx quimbamedia»/);
    assert.equal(JSON.parse(readFileSync(r.sesion, "utf8")).partidos.length, 1);
    const otra = sesion(r, [], "q\n");
    assert.match(otra.stdout, /GRUPO 1 de \d+ · cargo[\s\S]*cabeza «platafx quimbamedia»/, "la partición sobrevive a la sesión");
    assert.ok(!/cabeza «platafx»/.test(otra.stdout));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-5 · con --montos el importe SÍ sale (es la terminal del capitán); el grupo con beneficiario lo agrupa por el NOMBRE, no por el formato", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const s = sesion(r, ["--montos"], "\n\n\nq\n");
    assert.equal(s.status, 0, salida(s));
    assert.match(s.stdout, /en cheques · \$1,500\.00 c\/u/);
    assert.match(s.stdout, /cabeza «centinela» · en cheques/, "lo de antes de `transferencia a` (ZZQENVIO) no es la cabeza");
    assert.ok(!/cabeza «zzqenvio»|cabeza «spel»/.test(s.stdout), "el formato del banco se tomó por un nombre");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-6 · la cobertura que dice la sesión es la MISMA que escribe categorizar con esas reglas", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const menu = menuDe(r);
    const s = sesion(r, [], `${N(menu, "gasto.compras")}\n\n${N(menu, "gasto.compras")}\nq\n`);
    const fin = s.stdout.match(/cobertura por DINERO · cargos [\d.]+% → ([\d.]+)%/)[1];
    const c = node(["scripts/categorizar.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store, "--dry-run"]);
    assert.equal(c.status, 0, salida(c));
    assert.match(c.stdout, new RegExp(`por DINERO: cargos ${fin.replace(".", "\\.")}%`));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-7 · lista blanca de banderas, subcomando y archivos inválidos: rechazos nombrados sin escribir", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const b = node(["scripts/categorizacion-grupos.mjs", "sesion", "--bd", r.db]);
    assert.equal(b.status, 2);
    assert.match(b.stderr, /bandera no reconocida: --bd/);
    assert.equal(node(["scripts/categorizacion-grupos.mjs", "otra"]).status, 2);
    assert.equal(node(["scripts/categorizacion-grupos.mjs", "medir", "--db", r.db, "--local", r.local, "--primeros", "0"]).status, 2);
    writeFileSync(r.sesion, JSON.stringify({ version: 1, saltados: ["platafx"], partidos: [] }));
    const ses = sesion(r, [], "q\n");
    assert.equal(ses.status, 1);
    assert.match(ses.stderr, /\[sesion-invalida\].*saltados-invalidos/);
    rmSync(r.sesion);
    writeFileSync(r.local, JSON.stringify({ version: 1, reglas: [{ texto: "zorvex", categoria: "ingreso.nomina", lado: "cargo", instituciones: [TAR] }] }));
    const loc = sesion(r, [], "q\n");
    assert.equal(loc.status, 1);
    assert.match(loc.stderr, /\[local-invalido\]/);
    assert.equal(existsSync(r.sesion), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-8 · fin de la entrada = salir: lo contestado ya quedó escrito", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const menu = menuDe(r);
    const s = sesion(r, [], `${N(menu, "gasto.compras")}\n`);
    assert.equal(s.status, 0, salida(s));
    assert.equal(JSON.parse(readFileSync(r.local, "utf8")).reglas.length, 1);
    assert.match(s.stdout, /1 regla\(s\) nueva\(s\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- ops/categorias.sh grupos | medir | sueltas ------------------------------------------------
test("§OPS-G1 · EN VIVO: `grupos` corre la sesión con los archivos del guion; `grupos raro` se rechaza; `medir` y `sueltas` corren", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const menu = menuDe(r);
    const env = { ...process.env, FC_DB: r.db, FC_LOCAL: r.local, FC_STORE: r.store, FC_SESION: r.sesion };
    const correr = (args, input) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), ...args], { cwd: ROOT, env, input, encoding: "utf8" });
    const g = correr(["grupos"], `${N(menu, "gasto.compras")}\nq\n`);
    assert.equal(g.status, 0, salida(g));
    assert.equal(JSON.parse(readFileSync(r.local, "utf8")).reglas.length, 1);
    const m = correr(["grupos", "montos"], "q\n");
    assert.match(m.stdout, /\$\d/, "`grupos montos` enciende los importes");
    assert.equal(correr(["grupos", "raro"], "").status, 2);
    const med = correr(["medir"], "");
    assert.equal(med.status, 0, salida(med));
    assert.match(med.stdout, /con los primeros 13:|se acabaron los grupos/);
    const su = correr(["sueltas"], "q\n");
    assert.equal(su.status, 0, salida(su));
    assert.match(su.stdout, /reclasificar: 3 de 3 fila\(s\) de 'sin-categoria'/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§GRCLI-9 · proponer-reglas: deja FUERA lo que tiene forma de traspaso (lo dice), no propone la cáscara, y manda a la sesión", () => {
  const dir = mkdtempSync(join(tmpdir(), "grupos-"));
  try {
    const r = rutas(dir);
    const db = openLedger(r.db);
    const sha = "c".repeat(64);
    const e = insertEstado(db, { institucion: DEB, periodo: "2026-04", archivo: "c.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    // Una domiciliación SIN par en ninguna deuda: queda sin categoría y espera su par o una declaración.
    insertTransacciones(db, e, [{ fecha: "2026-04-03", descripcion: "DOMICILIACION SERVICIO SINTETICO", monto_centavos: -999900, moneda: "MXN" }], sha);
    db.close();
    const p = node(["scripts/proponer-reglas.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store]);
    assert.equal(p.status, 0, salida(p));
    assert.match(p.stdout, /1 más sin categoría llevan la FORMA de un traspaso/);
    assert.ok(!/"[^"]*(domiciliacion|servicio sintetico)[^"]*"/.test(p.stdout), "propuso una regla sobre un traspaso");
    assert.ok(!/"(pago )?transferencia( spei)?"/.test(p.stdout), "propuso la cáscara de la transferencia");
    assert.match(p.stdout, /sh ops\/categorias\.sh grupos/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
