// tanda: rapida
// Intent: the terminal door of the shared book keeps what it shows on the person's screen only: stdin carries the act, stdout
// stays empty, nothing runs without a screen, one household root decides every path, and an unknown flag is exit 2.
// Invented household in a temp folder; the screen is a temp file standing in for /dev/tty (only a test passes another).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, openSync, existsSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ejecutarLibro } from "./lib/libro-terminal.mjs";
import { openLedger, migrate, abrirLedgerLectura } from "./lib/ledger.mjs";
import { fileURLToPath } from "node:url";

function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "libro-cli-"));
  mkdirSync(join(dir, "data/hogar"), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "data/hogar/personas.json"), JSON.stringify([{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }]), { mode: 0o600 });
  const pantalla = join(dir, "pantalla.txt");
  writeFileSync(pantalla, "");
  const errores = [];
  const correr = (argv, stdin = "", { sinPantalla = false, ganchos } = {}) => {
    const codigo = ejecutarLibro([...argv, "--raiz", dir], {
      stdin: () => stdin, err: (t) => errores.push(t), ganchos,
      abrir: sinPantalla ? () => { throw new Error("no tty"); } : () => openSync(pantalla, "a"),
    });
    return { codigo, pantalla: readFileSync(pantalla, "utf8") };
  };
  return { dir, correr, errores, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}
const PERSONA = JSON.stringify({ acto: "persona-anadir", nombre: "Ana", persona_hogar: "titular:ana@ejemplo.test" });
const BETO = JSON.stringify({ acto: "persona-anadir", nombre: "Beto" });
const GASTO = JSON.stringify({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial invented", categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho" });

test("start a new household's book, simulate on the screen, save with the token, read balances on the screen", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    assert.equal(h.correr(["iniciar"]).codigo, 1, "an existing ledger is never started again from here");
    assert.match(h.errores.at(-1), /hogar-ya-existe/);
    const sim = h.correr(["simular"], PERSONA);
    assert.equal(sim.codigo, 0);
    const ultimoToken = (t) => [...t.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
    const token = ultimoToken(sim.pantalla);
    assert.match(sim.pantalla, /se escribiría/);
    assert.match(sim.pantalla, /"nombre":"Ana"/, "the preview shows what would be written");
    assert.equal(h.correr(["aplicar", "--token", "0".repeat(64)], PERSONA).codigo, 1);
    assert.match(h.errores.at(-1), /simulacion-caducada/);
    assert.equal(h.correr(["aplicar", "--token", token], PERSONA).codigo, 0);
    const b = h.correr(["simular"], BETO);
    assert.equal(h.correr(["aplicar", "--token", ultimoToken(b.pantalla)], BETO).codigo, 0);
    const g = h.correr(["simular"], GASTO);
    assert.equal(h.correr(["aplicar", "--token", ultimoToken(g.pantalla)], GASTO).codigo, 0);
    // 1,234.57 between two: each share is 617.28 and the odd cent stays with the payer, who is owed 617.28; amounts say they are pesos.
    const saldos = h.correr(["saldos"]).pantalla;
    assert.match(saldos, /Ana: \$617\.28\n/);
    assert.match(saldos, /Beto: −\$617\.28\n/);
    assert.match(saldos, /Beto paga a Ana: \$617\.28\n/);
    assert.ok(h.errores.every((e) => !/Predial|123457|Ana/.test(e)), "what stderr carries is a category, never a name, a concept or an amount");
  } finally { h.limpiar(); }
});

test("with a common fund the balances name each person, what the fund holds or lacks, and the steps that put in what it lacks", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    const guardar = (a) => {
      const t = JSON.stringify(a), sim = h.correr(["simular"], t);
      assert.equal(sim.codigo, 0, a.acto);
      assert.equal(h.correr(["aplicar", "--token", [...sim.pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1]], t).codigo, 0, a.acto);
    };
    const saldos = () => { const antes = readFileSync(join(h.dir, "pantalla.txt"), "utf8").length; return h.correr(["saldos"]).pantalla.slice(antes).split("\n").filter(Boolean); };
    for (const a of [JSON.parse(PERSONA), JSON.parse(BETO), { acto: "persona-anadir", nombre: "Carla" }, { acto: "fondo-abrir" }]) guardar(a);
    for (const [de, centavos] of [[1, 300000], [2, 200000], [3, 100000]]) guardar({ acto: "pago-anotar", de_id: de, a_id: 4, centavos, fecha: "2026-12-02" });
    const gasto = (centavos) => guardar({ acto: "gasto-anotar", fecha: "2026-12-03", concepto: "Cuidadora inventada", categoria: "gasto.salud", centavos, pagador_id: 4, prueba: "dicho" });
    gasto(450000);
    // 6,000 in and 4,500 paid, 1,500 each: the fund keeps 1,500 and only Carla's 500 to Ana is a step.
    assert.deepEqual(saldos(), ["Ana: $1,500.00", "Beto: $500.00", "Carla: −$500.00", "Fondo común: hay $1,500.00", "Carla paga a Ana: $500.00"]);
    gasto(600000);
    // 6,000 more at 2,000 each: the fund lacks 4,500 and those who owe put it in, the largest debt first.
    assert.deepEqual(saldos(), ["Ana: −$500.00", "Beto: −$1,500.00", "Carla: −$2,500.00", "Fondo común: faltan $4,500.00",
      "Carla pone en el fondo: $2,500.00", "Beto pone en el fondo: $1,500.00", "Ana pone en el fondo: $500.00"]);
  } finally { h.limpiar(); }
});

test("without a screen nothing runs and nothing is written", () => {
  const h = hogar();
  try {
    const r = h.correr(["iniciar"], "", { sinPantalla: true });
    assert.equal(r.codigo, 3);
    assert.match(h.errores.at(-1), /sin-terminal/);
    assert.equal(existsSync(join(h.dir, "data/base_datos")), false);
  } finally { h.limpiar(); }
});

test("an unknown flag, such as the old per-path ones, is exit 2 naming it", () => {
  const h = hogar();
  try {
    for (const bandera of ["--bd", "--db", "--config", "--dir", "--datos", "--acto"]) {
      const errores = [];
      const codigo = ejecutarLibro(["saldos", bandera, "x"], { stdin: () => "", err: (t) => errores.push(t), abrir: () => openSync(join(h.dir, "pantalla.txt"), "a") });
      assert.equal(codigo, 2, bandera);
      assert.match(errores[0], new RegExp(bandera));
    }
  } finally { h.limpiar(); }
});

test("a flag with no value is refused, never read as the current folder or as no receipt", () => {
  const h = hogar();
  try {
    for (const argv of [["saldos", "--raiz"], ["aplicar", "--token"], ["simular", "--recibo"], ["saldos", "--raiz", ""]]) {
      const errores = [];
      const codigo = ejecutarLibro(argv, { stdin: () => "{}", err: (t) => errores.push(t), abrir: () => openSync(join(h.dir, "pantalla.txt"), "a") });
      assert.equal(codigo, 2, argv.join(" "));
      assert.match(errores[0], /necesita un valor/);
    }
    assert.equal(existsSync(join(h.dir, "data/base_datos")), false);
  } finally { h.limpiar(); }
});

test("a closed household or one whose generation is missing answers with a category, not a trace, and creates nothing", () => {
  const h = hogar();
  try {
    writeFileSync(join(h.dir, "hogar-actual"), "11111111-2222-4333-8444-555555555555\n");
    const r = h.correr(["iniciar"]);
    assert.equal(r.codigo, 1);
    assert.match(h.errores.at(-1), /^libro: RECHAZADO — \[hogar-/);
    assert.equal(existsSync(join(h.dir, "config")), false);
    assert.equal(existsSync(join(h.dir, "data/base_datos")), false);
  } finally { h.limpiar(); }
});

test("the screen going away after the work is a refusal that says so, never a success", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    let abierta = 0;
    const errores = [];
    // The probe opens once; the screen then fails when the result is shown.
    const codigo = ejecutarLibro(["simular", "--raiz", h.dir], { stdin: () => PERSONA, err: (t) => errores.push(t), abrir: () => { if (abierta++ === 0) return openSync(join(h.dir, "pantalla.txt"), "a"); throw new Error("no tty"); } });
    assert.equal(codigo, 3);
    assert.match(errores.at(-1), /sin-terminal/);
  } finally { h.limpiar(); }
});

test("a save whose confirmation cannot be shown says so with exit 3, and the save stands", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    const token = [...h.correr(["simular"], PERSONA).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
    let abierta = 0;
    const errores = [];
    const codigo = ejecutarLibro(["aplicar", "--token", token, "--raiz", h.dir], { stdin: () => PERSONA, err: (t) => errores.push(t), abrir: () => { if (abierta++ === 0) return openSync(join(h.dir, "pantalla.txt"), "a"); throw new Error("no tty"); } });
    assert.equal(codigo, 3);
    assert.match(errores.at(-1), /guardado-sin-pantalla/);
    assert.match(h.correr(["saldos"]).pantalla, /Ana: \$0\.00/, "the person is in the book");
  } finally { h.limpiar(); }
});

test("a start that stopped before the kind was written is finished by running it again; a ledger with finances is never taken", () => {
  const h = hogar();
  try {
    const archivoTipo = join(h.dir, "config/tipo-hogar.json");
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    // What a stop between the tables and the kind leaves: the book is started, no kind written.
    rmSync(archivoTipo);
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    assert.deepEqual(JSON.parse(readFileSync(archivoTipo, "utf8")), { tipo: "libro-compartido" });
    assert.equal(h.correr(["iniciar"]).codigo, 1, "a started book is not started again");

    const otro = hogar();
    try {
      mkdirSync(join(otro.dir, "data/base_datos"), { recursive: true });
      const db = openLedger(join(otro.dir, "data/base_datos/ledger.sqlite"));
      try { migrate(db, fileURLToPath(new URL("../db/migrations", import.meta.url))); } finally { db.close(); }
      assert.equal(otro.correr(["iniciar"]).codigo, 1, "a ledger that never started a book may hold finances");
      assert.match(otro.errores.at(-1), /hogar-ya-existe/);
      assert.equal(existsSync(join(otro.dir, "config/tipo-hogar.json")), false);
    } finally { otro.limpiar(); }
  } finally { h.limpiar(); }
});

test("a screen that fails while writing after the save is still «saved, not shown», never a plain error that invites repeating it", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    const token = [...h.correr(["simular"], PERSONA).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
    let abierta = 0;
    const errores = [];
    // The probe opens a writable screen; the one that must show the result opens a descriptor that refuses writes.
    const abrir = () => (abierta++ === 0 ? openSync(join(h.dir, "pantalla.txt"), "a") : openSync(join(h.dir, "pantalla.txt"), "r"));
    const codigo = ejecutarLibro(["aplicar", "--token", token, "--raiz", h.dir], { stdin: () => PERSONA, err: (t) => errores.push(t), abrir });
    assert.equal(codigo, 3);
    assert.match(errores.at(-1), /guardado-sin-pantalla/);
  } finally { h.limpiar(); }
});

test("a flag followed by another flag has no value of its own: --raiz --token is a usage error, not a household called «--token»", () => {
  const h = hogar();
  try {
    for (const argv of [["saldos", "--raiz", "--token", "x"], ["simular", "--recibo", "--raiz", h.dir]]) {
      const errores = [];
      assert.equal(ejecutarLibro(argv, { stdin: () => "{}", err: (t) => errores.push(t), abrir: () => openSync(join(h.dir, "pantalla.txt"), "a") }), 2, argv.join(" "));
      assert.match(errores[0], /necesita un valor/);
    }
  } finally { h.limpiar(); }
});

/** A whole one-page PDF with true offsets, so the terminal accepts it as a receipt. */
const PDF = (() => {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>"];
  let salida = "%PDF-1.4\n";
  const posiciones = objetos.map((o, i) => { const en = salida.length; salida += `${i + 1} 0 obj\n${o}\nendobj\n`; return en; });
  const xref = salida.length;
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(salida, "latin1");
})();
const cuenta = (h, tabla) => { const d = abrirLedgerLectura(join(h.dir, "data/base_datos/ledger.sqlite")); try { return d.prepare(`SELECT count(*) AS n FROM ${tabla}`).get().n; } finally { d.close(); } };

// Intent: a step that fails after the save is exit 4 («do not repeat»), never a refusal that invites repeating the act.
test("after the save the receipt's name and the write note fail alone or together: exit 4, one expense and one history row, and the same token saves nothing again", () => {
  for (const [falloNombre, falloNota] of [[true, false], [false, true], [true, true]]) {
    const h = hogar();
    try {
      assert.equal(h.correr(["iniciar"]).codigo, 0);
      for (const entrada of [PERSONA, BETO]) {
        const t = [...h.correr(["simular"], entrada).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
        assert.equal(h.correr(["aplicar", "--token", t], entrada).codigo, 0);
      }
      const recibo = join(h.dir, "recibo.pdf");
      writeFileSync(recibo, PDF);
      const t = [...h.correr(["simular", "--recibo", recibo], GASTO).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
      const registro = join(h.dir, "data/invocaciones-escritura.log");
      const ganchos = { nombrar: (de, a) => {
        if (falloNota) { rmSync(registro); mkdirSync(registro); }
        if (falloNombre) throw new Error("induced");
        renameSync(de, a);
      } };
      const gastos = cuenta(h, "lc_gasto"), historial = cuenta(h, "lc_historial");
      const donde = `name ${falloNombre}, note ${falloNota}`;
      const r = h.correr(["aplicar", "--token", t, "--recibo", recibo], GASTO, { ganchos });
      assert.equal(r.codigo, 4, donde);
      const aviso = h.errores.join("\n");
      assert.match(aviso, /no lo repitas/, donde);
      if (falloNombre) assert.match(aviso, /recibo/, donde);
      if (falloNota) assert.match(aviso, /cambio-hecho-sin-registro/, donde);
      assert.equal(cuenta(h, "lc_gasto"), gastos + 1, donde);
      assert.equal(cuenta(h, "lc_historial"), historial + 1, donde);
      const pendientes = () => readdirSync(join(h.dir, "data/libro/recibos")).filter((n) => n.startsWith(".parcial-")).length;
      assert.equal(pendientes(), falloNombre ? 1 : 0, donde);
      if (falloNota) { rmSync(registro, { recursive: true }); writeFileSync(registro, "", { mode: 0o600 }); }
      const otra = h.correr(["aplicar", "--token", t, "--recibo", recibo], GASTO);
      assert.equal(otra.codigo, 1, `${donde}: the same confirmation is refused`);
      assert.match(h.errores.at(-1), /simulacion-caducada/);
      assert.equal(cuenta(h, "lc_gasto"), gastos + 1, `${donde}: still one expense after the retry`);
      assert.equal(cuenta(h, "lc_historial"), historial + 1, `${donde}: still one added history row after the retry`);
      assert.equal(h.correr(["saldos"]).codigo, 0, "the next read closes the save");
      assert.equal(pendientes(), 0, donde);
      assert.equal(readdirSync(join(h.dir, "data/libro/recibos")).length, 1, `${donde}: the receipt is under the name its row carries`);
    } finally { h.limpiar(); }
  }
});

test("a save whose confirmation cannot be shown and whose receipt name is pending carries both notices", () => {
  const h = hogar();
  try {
    assert.equal(h.correr(["iniciar"]).codigo, 0);
    for (const entrada of [PERSONA, BETO]) {
      const t = [...h.correr(["simular"], entrada).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
      assert.equal(h.correr(["aplicar", "--token", t], entrada).codigo, 0);
    }
    const recibo = join(h.dir, "recibo.pdf");
    writeFileSync(recibo, PDF);
    const t = [...h.correr(["simular", "--recibo", recibo], GASTO).pantalla.matchAll(/token ([0-9a-f]{64})/g)].at(-1)[1];
    let abierta = 0;
    const errores = [];
    const codigo = ejecutarLibro(["aplicar", "--token", t, "--recibo", recibo, "--raiz", h.dir], { stdin: () => GASTO, err: (x) => errores.push(x), ganchos: { nombrar: () => { throw new Error("induced"); } },
      abrir: () => { if (abierta++ === 0) return openSync(join(h.dir, "pantalla.txt"), "a"); throw new Error("no tty"); } });
    assert.equal(codigo, 3);
    assert.ok(errores.some((e) => /guardado-sin-pantalla/.test(e)) && errores.some((e) => /recibo-pendiente/.test(e)), errores.join(" | "));
  } finally { h.limpiar(); }
});
