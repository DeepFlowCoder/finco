// Tests de la PUERTA de un alta entera (Altas PR 1, recibo 0310), por la CLI de verdad:
//   · IDENTIDAD: un alta en UN acto (varios importes por STDIN) deja en el libro las MISMAS filas que
//     la misma alta por actos sueltos; un importe por STDIN, lo mismo que por argv; «$12,500.00» lo
//     mismo que «12,500.00»;
//   · `--json` contesta UNA línea sin cifras (centinelas), también al negar;
//   · lo que se niega no escribe nada; `set-seguro` sigue con un monto por acto.
//
// TODOS LOS VALORES SON FICTICIOS: etiquetas de fantasía; los importes son CENTINELAS (dígitos que no
// aparecen en ninguna otra parte de la salida). Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

function correr(dir, cmd, args, entrada = "") {
  const full = [CLI, cmd, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    const out = execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
    return { code: 0, out, err: "" };
  } catch (e) {
    return { code: e.status, out: e.stdout ?? "", err: e.stderr ?? "" };
  }
}
const conDirs = (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "alta-entera-")));
  try { fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};
// Las filas del modelo, sin lo que cambia de un acto a otro por construcción (id, sesión).
const filas = (dir, tabla) => {
  const db = openLedger(join(dir, "l.sqlite"));
  try {
    return db.prepare(`SELECT * FROM ${tabla} ORDER BY etiqueta`).all().map(({ id, sesion_id, ...resto }) => resto);
  } finally { db.close(); }
};
const ok = (r) => assert.equal(r.code, 0, `${r.out}${r.err}`);

const CENTINELAS = ["98765", "98,765", "9876543", "13579", "13,579", "1357924", "24680", "2468013", "86420"];
const sinCentinelas = (texto) => { for (const c of CENTINELAS) assert.equal(texto.includes(c), false, `la salida filtró «${c}»`); };

test("tarjeta: el alta en UN acto deja las mismas filas que la misma alta por actos sueltos", () => {
  conDirs(2, (uno, sueltos) => {
    ok(correr(uno, "set-tarjeta", ["--etiqueta", "Sint A", "--institucion", "sint-a", "--tasa", "45", "--corte", "3", "--pago", "23",
      "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=98,765.43\nlimite=135,790\npago-minimo=$2,468.13\n"));
    ok(correr(sueltos, "set-tarjeta", ["--etiqueta", "Sint A", "--institucion", "sint-a", "--saldo", "-"], "98,765.43\n"));
    ok(correr(sueltos, "set-tarjeta", ["--etiqueta", "Sint A", "--limite", "-"], "135,790\n"));
    ok(correr(sueltos, "set-tarjeta", ["--etiqueta", "Sint A", "--pago-minimo", "-"], "2,468.13\n"));
    ok(correr(sueltos, "set-tarjeta", ["--etiqueta", "Sint A", "--tasa", "45", "--corte", "3", "--pago", "23"]));
    assert.deepEqual(filas(uno, "tarjeta"), filas(sueltos, "tarjeta"));
    const [t] = filas(uno, "tarjeta");
    assert.deepEqual([t.saldo_centavos, t.limite_centavos, t.pago_minimo_centavos], [9876543, 13579000, 246813]);
  });
});

test("préstamo: monto y mensualidad del contrato en UN acto ≡ por actos sueltos; la tasa 0 vale", () => {
  conDirs(2, (uno, sueltos) => {
    ok(correr(uno, "set-prestamo", ["--etiqueta", "Sint P", "--tasa", "0", "--plazo", "12", "--monto", "-", "--pago-mensual", "-"],
      "pago-mensual=$8,642.00\nmonto=$98,765.43\n"));
    ok(correr(sueltos, "set-prestamo", ["--etiqueta", "Sint P", "--monto", "-"], "98765.43\n"));
    ok(correr(sueltos, "set-prestamo", ["--etiqueta", "Sint P", "--pago-mensual", "-"], "8642\n"));
    ok(correr(sueltos, "set-prestamo", ["--etiqueta", "Sint P", "--tasa", "0", "--plazo", "12"]));
    assert.deepEqual(filas(uno, "prestamo"), filas(sueltos, "prestamo"));
    const [p] = filas(uno, "prestamo");
    assert.deepEqual([p.monto_centavos, p.pago_mensual_centavos, p.tasa], [9876543, 864200, "0"]);
  });
});

test("un importe por STDIN ≡ el mismo por argv (filas Y valor guardado en la sesión), en las tres altas", () => {
  const casos = [
    ["set-tarjeta", ["--etiqueta", "Sint B", "--institucion", "sint-b"], "saldo", "13,579.24", "tarjeta"],
    ["set-prestamo", ["--etiqueta", "Sint Q"], "monto", "13579.24", "prestamo"],
    ["set-cuenta", ["--etiqueta", "Sint C"], "saldo", "13,579.24", "cuenta"],
  ];
  for (const [cmd, base, bandera, valor, tabla] of casos) {
    conDirs(2, (stdin, argv) => {
      ok(correr(stdin, cmd, [...base, `--${bandera}`, "-"], `${valor}\n`));
      ok(correr(argv, cmd, [...base, `--${bandera}`, valor]));
      assert.deepEqual(filas(stdin, tabla), filas(argv, tabla), cmd);
      const slots = (d) => readFileSync(join(d, "ses.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).respuestas);
      assert.deepEqual(slots(stdin), slots(argv), `${cmd}: la sesión guarda el MISMO texto`);
    });
  }
});

test("«$» y comas: «$12,500.00» deja lo mismo que «12,500.00», por STDIN y por argv", () => {
  conDirs(3, (con, sin, porArgv) => {
    ok(correr(con, "set-cuenta", ["--etiqueta", "Sint C", "--saldo", "-"], "$12,500.00\n"));
    ok(correr(sin, "set-cuenta", ["--etiqueta", "Sint C", "--saldo", "-"], "12,500.00\n"));
    ok(correr(porArgv, "set-cuenta", ["--etiqueta", "Sint C", "--saldo", "$12,500.00"]));
    assert.deepEqual(filas(con, "cuenta"), filas(sin, "cuenta"));
    assert.deepEqual(filas(porArgv, "cuenta"), filas(sin, "cuenta"));
    assert.equal(filas(con, "cuenta")[0].saldo_centavos, 1250000);
  });
});

test("--json: UNA línea por stdout, sin cifras, con lo que se escribió por NOMBRE", () => {
  conDirs(1, (dir) => {
    const r = correr(dir, "set-tarjeta", ["--etiqueta", "Sint A", "--institucion", "sint-a", "--saldo", "-", "--limite", "-", "--pago-minimo", "-",
      "--fuente", "estado-de-cuenta", "--json"], "saldo=$98,765.43\nlimite=135,790.00\npago-minimo=2,468.13\n");
    ok(r);
    sinCentinelas(r.out + r.err);
    const lineas = r.out.trim().split("\n");
    assert.equal(lineas.length, 1, "una sola línea");
    const acuse = JSON.parse(lineas[0]);
    assert.equal(acuse.ok, true);
    assert.equal(acuse.accion, "set-tarjeta");
    assert.equal(acuse.etiqueta, "Sint A");
    assert.deepEqual(acuse.campos, ["saldo", "limite", "institucion", "pago_minimo"]);
    assert.equal(acuse.fuente, "estado-de-cuenta");
    assert.equal(acuse.verifica, true);
    assert.ok(acuse.marcados >= 1);
    assert.deepEqual(acuse.sin_marca, []);
  });
});

test("--json al NEGAR: una línea con la categoría, sin cifras, y nada se escribe", () => {
  conDirs(1, (dir) => {
    const casos = [
      [["--etiqueta", "Sint P", "--monto", "-", "--pago-mensual", "-", "--json"], "monto=98765.43\n", "monto-stdin-ausente"],
      [["--etiqueta", "Sint P", "--monto", "-", "--json"], "-98765.43\n", "saldo-negativo-sin-marca"],
      [["--etiqueta", "Sint P", "--monto", "-", "--pago-mensual", "-", "--json"], "monto=98765.43\npago-mensual=0\n", "valor-invalido-para-pago_mensual"],
      [["--etiqueta", "Sint P", "--monto", "-", "--pago-mensual", "-", "--json"], "monto=1\npago-mensual=2\nsaldo=98765\n", "monto-stdin-no-pedido"],
    ];
    for (const [args, entrada, motivo] of casos) {
      const r = correr(dir, "set-prestamo", args, entrada);
      assert.equal(r.code, 1, motivo);
      sinCentinelas(r.out + r.err);
      const j = JSON.parse(r.out.trim());
      assert.equal(j.ok, false);
      assert.equal(j.motivo, motivo);
    }
    assert.equal(existsSync(join(dir, "l.sqlite")), false, "ningún rechazo creó el libro");
    assert.equal(existsSync(join(dir, "ses.jsonl")), false, "ningún rechazo tocó el store");
  });
});

test("sin --json, el rechazo de varios importes se dice en texto, leak-safe, sin escribir", () => {
  conDirs(1, (dir) => {
    const r = correr(dir, "set-tarjeta", ["--etiqueta", "Sint A", "--institucion", "x", "--saldo", "-", "--limite", "-"], "98765.43\n");
    assert.equal(r.code, 1);
    assert.equal(r.out, "");
    assert.match(r.err, /RECHAZADO — \[monto-stdin-sin-nombre,monto-stdin-ausente\]/);
    sinCentinelas(r.err);
    assert.equal(existsSync(join(dir, "ses.jsonl")), false);
  });
});

test("--json sólo en las tres altas; el seguro sigue con un monto por acto", () => {
  conDirs(1, (dir) => {
    const r = correr(dir, "set-ingreso", ["--etiqueta", "Sint I", "--modalidad", "observado", "--json"]);
    assert.equal(r.code, 2);
    assert.match(r.err, /json-no-aplica/);
    const s = correr(dir, "set-seguro", ["--etiqueta", "Sint S", "--tipo", "vida", "--estado", "contratado", "--prima", "-", "--deducible", "-"], "prima=1\ndeducible=2\n");
    assert.equal(s.code, 1);
    assert.match(s.err, /un-monto-por-acto/);
    assert.equal(existsSync(join(dir, "ses.jsonl")), false);
  });
});
