// Intent (plan of the two-households work): a notification names the household it is about, and its text and title reach
// osascript as arguments, never inside the AppleScript.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { avisarEnLaMac } from "./aviso-mac.mjs";
import { AVISO_CFO_ACTUO } from "./avisos.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";

function mac(t) {
  const base = mkdtempSync(join(tmpdir(), "fc-aviso-mac-"));
  const bin = join(base, "bin"), dichos = join(base, "osascript.log");
  mkdirSync(bin);
  // A stand-in osascript that writes down each argument, each NUL-ended and each call RS-ended, because the script spans lines; nothing is shown.
  writeFileSync(join(bin, "osascript"), `#!/bin/sh\nprintf '%s\\0' "$@" >> "${dichos}"\nprintf '\\036' >> "${dichos}"\n`);
  chmodSync(join(bin, "osascript"), 0o755);
  const antes = { PATH: process.env.PATH, FC_LISTA_INSTALACIONES: process.env.FC_LISTA_INSTALACIONES };
  process.env.PATH = `${bin}:${process.env.PATH}`;
  process.env.FC_LISTA_INSTALACIONES = join(base, "instalaciones.json");
  t.after(() => {
    for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(base, { recursive: true, force: true });
  });
  return {
    lista: process.env.FC_LISTA_INSTALACIONES,
    hogar: () => mkdtempSync(join(base, "hogar-")),
    llamadas: () => (existsSync(dichos) ? readFileSync(dichos, "utf8").split("\x1e").filter(Boolean).map((l) => l.split("\0").slice(0, -1)) : []),
  };
}

const GUION = "on run argv\ndisplay notification (item 1 of argv) with title (item 2 of argv)\nend run";

test("a notification of a listed household is titled «finco · <name>», with text and title as arguments", (t) => {
  const m = mac(t);
  const padres = m.hogar();
  registrarInstalacion(m.lista, { carpeta: padres, nombre: "Casa padres sint", fila: 2 });
  avisarEnLaMac(AVISO_CFO_ACTUO, padres);
  assert.deepEqual(m.llamadas(), [["-e", GUION, AVISO_CFO_ACTUO, "finco · Casa padres sint"]]);
});

test("a household the list does not name yet keeps the title «finco»", (t) => {
  const m = mac(t);
  avisarEnLaMac(AVISO_CFO_ACTUO, m.hogar());
  assert.deepEqual(m.llamadas(), [["-e", GUION, AVISO_CFO_ACTUO, "finco"]]);
});

test("a text outside the fixed catalog never reaches osascript", (t) => {
  const m = mac(t);
  assert.throws(() => avisarEnLaMac("Gastaste 1200 en Casa padres sint", m.hogar()), /texto-no-admitido/);
  assert.deepEqual(m.llamadas(), []);
});
