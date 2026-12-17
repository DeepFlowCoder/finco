// Intención (pedido del capitán al hacer público finco): un check del PR lee título y cuerpo como
// datos y acusa lo que el gate de privacidad acusaría en un archivo. La CLABE de abajo se arma al
// correr y es inventada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "texto-pr.mjs");
const CLABE = ["0123", "4567", "8901", "2345", "67"].join("");
const correr = (env) => spawnSync(process.execPath, [CLI], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

test("texto-pr: un título y un cuerpo normales pasan, y lo que parece un comando no se ejecuta", () => {
  const r = correr({ PR_TITULO: "fix(app): corrige $(touch /tmp/no-debe-existir) `id`", PR_CUERPO: "Cambia el redondeo.\n\nPrueba: node --test\n" });
  assert.equal(r.status, 0, r.stderr);
});

test("texto-pr: una cuenta bancaria en el cuerpo acusa por campo y línea, sin escribir el valor", () => {
  const r = correr({ PR_TITULO: "fix: algo", PR_CUERPO: `Línea uno.\nMi cuenta es ${CLABE}\n` });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cuerpo:2 \[/);
  assert.doesNotMatch(r.stderr, new RegExp(CLABE));
});

test("texto-pr: el título también se juzga", () => {
  const r = correr({ PR_TITULO: `fix: ${CLABE}`, PR_CUERPO: "" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /título:1 \[/);
});

test("texto-pr: una bandera o un argumento de más sale con exit 2 en vez de juzgar un entorno vacío", () => {
  for (const extra of [["--titulo", "x"], ["suelto"]]) {
    const r = spawnSync(process.execPath, [CLI, ...extra], { encoding: "utf8", env: { PATH: process.env.PATH, PR_CUERPO: `cuenta ${CLABE}` } });
    assert.equal(r.status, 2, extra.join(" "));
  }
});

test("texto-pr: un correo real en el cuerpo y una carpeta personal en el título acusan; los inventados pasan", () => {
  const correo = ["alguien", "@", "gmail", ".com"].join("");
  const ruta = ["/Us", "ers/", "juana", "/x"].join("");
  const r = correr({ PR_TITULO: `fix: ${ruta}`, PR_CUERPO: `Línea.\nEscríbeme a ${correo}\n` });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /título:1 \[ruta-personal\]/);
  assert.match(r.stderr, /cuerpo:2 \[correo\]/);
  assert.doesNotMatch(r.stderr, /gmail|juana/);
  const ok = correr({ PR_TITULO: "fix: algo", PR_CUERPO: "pareja@ejemplo.invalid en /Users/sint/fc vía mac-sint.tailnet-sint.ts.net" });
  assert.equal(ok.status, 0, ok.stderr);
});
