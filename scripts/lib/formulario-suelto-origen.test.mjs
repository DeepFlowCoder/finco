// The standalone form server (no `--app`, started by ops/formulario.sh) judges Host and Origin with the
// same `peticionEsLocal` the app's porter delegates to. Measured before the fix: a foreign `Host` got the
// whole form page with 200 and a foreign `Origin` could POST /borrador.
// Invented data only: a throwaway ledger, store and draft inside a temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { request } from "node:http";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RECEPTOR = join(RAIZ, "scripts", "onboarding-formulario.mjs");

function pedir(puerto, { metodo = "GET", ruta = "/", cabeceras = {}, cuerpo = null } = {}) {
  return new Promise((ok, mal) => {
    const r = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto: Buffer.concat(trozos).toString("utf8") }));
    });
    r.on("error", mal);
    if (cuerpo !== null) r.write(cuerpo);
    r.end();
  });
}

async function encender(tmp) {
  for (let intento = 0; intento < 5; intento++) {
    const puerto = 30000 + Math.floor(Math.random() * 20000);
    const hijo = spawn(process.execPath, [RECEPTOR, "--etiqueta", "Uno", "--puerto", String(puerto), "--db", join(tmp, "l.sqlite"),
      "--store", join(tmp, "s.jsonl"), "--borrador", join(tmp, "b.json")], { stdio: ["ignore", "pipe", "pipe"] });
    let salida = "";
    hijo.stdout.on("data", (t) => { salida += t; });
    hijo.stderr.on("data", (t) => { salida += t; });
    const arrancó = await new Promise((ok) => {
      const fin = setTimeout(() => ok(false), 15000);
      hijo.stdout.on("data", () => { if (/ENCENDIDO/.test(salida)) { clearTimeout(fin); ok(true); } });
      hijo.on("exit", () => { clearTimeout(fin); ok(false); });
    });
    if (arrancó) return { hijo, puerto };
    hijo.kill("SIGKILL");
  }
  throw new Error("el receptor no encendió");
}

test("el formulario suelto niega un Host ajeno y un Origin ajeno o null, y deja pasar el suyo", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "form-suelto-"));
  let h;
  try {
    h = await encender(tmp);
    const forma = { "content-type": "application/x-www-form-urlencoded" };
    const cuerpo = "etiqueta=Uno&ingreso.monto=1234";

    const propia = await pedir(h.puerto);
    assert.equal(propia.codigo, 200);
    assert.equal(propia.cabeceras["referrer-policy"], "same-origin", "sin esto el navegador manda Origin: null y la persona se niega a sí misma");
    assert.match(propia.texto, /<meta name="referrer" content="same-origin">/);

    const hostAjeno = await pedir(h.puerto, { cabeceras: { host: `evil.example:${h.puerto}` } });
    assert.equal(hostAjeno.codigo, 403);
    assert.match(hostAjeno.texto, /host-no-local/);
    assert.doesNotMatch(hostAjeno.texto, /<form/, "la negativa no lleva el formulario");

    for (const origin of ["https://evil.example", "null"]) {
      const r = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, origin }, cuerpo });
      assert.equal(r.codigo, 403, `Origin ${origin}`);
      assert.match(r.texto, /origen-foraneo/);
    }
    assert.ok(!existsSync(join(tmp, "b.json")), "un borrador negado no escribe nada");

    const suyo = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, origin: `http://127.0.0.1:${h.puerto}` }, cuerpo });
    assert.equal(suyo.codigo, 200);
    assert.ok(existsSync(join(tmp, "b.json")), "con su propio Origin el borrador se guarda");
  } finally {
    h?.hijo.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  }
});
