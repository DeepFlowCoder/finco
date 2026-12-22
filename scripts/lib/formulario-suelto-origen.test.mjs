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
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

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

async function encender(tmp, extra = []) {
  const puerto = await puertoDeDescarte();
  const hijo = spawn(process.execPath, [RECEPTOR, "--etiqueta", "Uno", "--puerto", String(puerto), "--db", join(tmp, "l.sqlite"),
    "--store", join(tmp, "s.jsonl"), "--borrador", join(tmp, "b.json"), ...extra], { stdio: ["ignore", "pipe", "pipe"] });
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
  throw new Error(`the receiver did not start on port ${puerto}: ${salida}`);
}

test("the standalone form refuses a foreign Host and a foreign or null Origin, and lets its own through", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "form-suelto-"));
  let h;
  try {
    h = await encender(tmp);
    const forma = { "content-type": "application/x-www-form-urlencoded" };
    const cuerpo = "etiqueta=Uno&ingreso.monto=1234";

    const propia = await pedir(h.puerto);
    assert.equal(propia.codigo, 200);
    assert.equal(propia.cabeceras["referrer-policy"], "same-origin", "without it the browser sends Origin: null and the person is refused by their own form");
    assert.match(propia.texto, /<meta name="referrer" content="same-origin">/);

    const hostAjeno = await pedir(h.puerto, { cabeceras: { host: `evil.example:${h.puerto}` } });
    assert.equal(hostAjeno.codigo, 403);
    assert.match(hostAjeno.texto, /host-no-local/);
    assert.doesNotMatch(hostAjeno.texto, /<form/, "the refusal does not carry the form");

    for (const origin of ["https://evil.example", "null"]) {
      const r = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, origin }, cuerpo });
      assert.equal(r.codigo, 403, `Origin ${origin}`);
      assert.match(r.texto, /origen-foraneo/);
    }
    assert.ok(!existsSync(join(tmp, "b.json")), "a refused draft writes nothing");

    const suyo = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, origin: `http://127.0.0.1:${h.puerto}` }, cuerpo });
    assert.equal(suyo.codigo, 200);
    assert.ok(existsSync(join(tmp, "b.json")), "with its own Origin the draft is saved");
  } finally {
    h?.hijo.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ops/formulario.sh abrir publishes the form with `tailscale serve` and passes the machine name it prints;
// Serve forwards the phone's Host and Origin unchanged (receipt 0255), so exactly that name must save a draft.
test("with --nombre-formulario the phone's tailnet Host and Origin save a draft, and every other name is still refused", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "form-suelto-"));
  let h;
  try {
    h = await encender(tmp, ["--nombre-formulario", "mac-de-prueba"]);
    const forma = { "content-type": "application/x-www-form-urlencoded" };
    const cuerpo = "etiqueta=Uno&ingreso.monto=1234";
    const telefono = { host: `mac-de-prueba:${h.puerto}`, origin: `http://mac-de-prueba:${h.puerto}` };

    assert.equal((await pedir(h.puerto, { cabeceras: { host: telefono.host } })).codigo, 200);
    const otroNombre = await pedir(h.puerto, { cabeceras: { host: `otra-maquina:${h.puerto}` } });
    assert.equal(otroNombre.codigo, 403);
    assert.match(otroNombre.texto, /host-no-local/);
    for (const origin of ["http://otra-maquina", "null"]) {
      const r = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, host: telefono.host, origin }, cuerpo });
      assert.equal(r.codigo, 403, `Origin ${origin}`);
      assert.match(r.texto, /origen-foraneo/);
    }
    assert.ok(!existsSync(join(tmp, "b.json")));

    const guardado = await pedir(h.puerto, { metodo: "POST", ruta: "/borrador", cabeceras: { ...forma, ...telefono }, cuerpo });
    assert.equal(guardado.codigo, 200);
    assert.ok(existsSync(join(tmp, "b.json")), "the tailnet name saves the draft");
  } finally {
    h?.hijo.kill("SIGKILL");
    rmSync(tmp, { recursive: true, force: true });
  }
});
