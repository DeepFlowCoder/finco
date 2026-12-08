// tanda: rapida
// ops-huecos.test — `ops/huecos.sh` es un ATAJO a «Los Huecos» de la app local (recibo 0319), y
// `ops/formulario.sh huecos` se RETIRÓ (D-8 del capitán 2026-10-08: una sola superficie).
//
// LO QUE SE MIDE: que el atajo no levanta nada propio (todo lo de encender, no duplicar, apagar
// comprobando y negarse ante un tercero lo hace `ops/app.sh`, y su falsador lo ve en vivo), que
// entra a la pantalla `/huecos` por la lista CERRADA de destinos de la app, que no publica en la
// tailnet, y que el subcomando retirado sólo DICE a dónde se fue. Por sintaxis lo que es decisión
// escrita; corriéndolo lo que se puede correr sin abrir un puerto (las negativas, exit 2).

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LIMITE_COLUMNAS, lineasQueExceden } from "./plan-verificacion.mjs";
import { RUTAS, RUTAS_DE_ENTRADA, PASO_CONFIRMAR_UN_DATO } from "./app-local/contrato.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUTA = join(RAIZ, "ops", "huecos.sh");
const GUION = readFileSync(RUTA, "utf8");
const FORMULARIO = readFileSync(join(RAIZ, "ops", "formulario.sh"), "utf8");
// EL CÓDIGO SIN LA PROSA: la cabecera nombra lo que ya no hace, justo para explicarlo.
const sinProsa = (t) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const CODIGO = sinProsa(GUION);

const lineasDeUso = (texto) => texto.split("\n").filter((l) => /^#\s+sh ops\/huecos\.sh /.test(l)).map((l) => l.replace(/^#\s+/, ""));

test("el guion es bash válido y sus líneas pegables caben en la terminal del capitán", () => {
  execFileSync("bash", ["-n", RUTA], { encoding: "utf8" });
  const lineas = lineasDeUso(GUION);
  assert.deepEqual(lineas, ["sh ops/huecos.sh abrir", "sh ops/huecos.sh estado", "sh ops/huecos.sh cerrar"]);
  assert.deepEqual(lineasQueExceden(lineas), [], `ninguna pasa de ${LIMITE_COLUMNAS} columnas`);
});

test("`abrir` abre Tu registro EN el paso «Confirmar un dato» (FIC-100: ya no hay `/huecos`)", () => {
  assert.match(CODIGO, /FC_RUTA_INICIAL='\/registro#confirmar-un-dato' exec bash ops\/app\.sh abrir/);
  assert.ok(RUTAS_DE_ENTRADA.includes(PASO_CONFIRMAR_UN_DATO), "el paso de Tu registro está en la lista cerrada de `/entrar`");
  assert.ok(!RUTAS_DE_ENTRADA.includes(RUTAS.huecos), "`/huecos` ya no es destino de `/entrar`");
  const app = readFileSync(join(RAIZ, "ops", "app.sh"), "utf8");
  assert.match(app, /\[ "\$RUTA_INICIAL" = "\/registro#confirmar-un-dato" \]/, "y el guion de la app la deja pasar");
  assert.doesNotMatch(app, /\[ "\$RUTA_INICIAL" = "\/huecos" \]/);
});

test("`estado` y `cerrar` son los de la app: una sola definición de encendido y apagado", () => {
  assert.match(CODIGO, /estado\|cerrar\)[\s\S]*exec bash ops\/app\.sh "\$1"/);
});

test("el atajo NO levanta nada propio: ni node, ni lsof, ni el modo `--huecos-app`, ni la tailnet", () => {
  assert.doesNotMatch(CODIGO, /\bnode\b|lsof|kill|--huecos-app|--verificar|tailscale|PUERTO/);
});

test("la palabra extra es de vocabulario CERRADO: lo que no se entiende sale 2, sin abrir nada", () => {
  const r = spawnSync("bash", [RUTA, "abrir", "xyzzy"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /no entiendo 'xyzzy'/);
  const sin = spawnSync("bash", [RUTA], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(sin.status, 2);
  assert.match(sin.stdout, /confirmar un dato es un paso de «Tu registro» en la app/);
  const de = spawnSync("bash", [RUTA, "cerrar", "de-mas"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(de.status, 2);
  // `abrir montos` se acepta (es lo que la mano ya teclea) y lo DICE: en la app los montos se ven.
  assert.match(CODIGO, /montos\) echo "en la app los montos ya se ven en su pantalla: abro sin más\." ;;/);
});

test("`formulario.sh huecos` se RETIRÓ: dice a dónde se fue, sale 2 y no toca la tailnet ni el receptor", () => {
  const r = spawnSync("bash", [join(RAIZ, "ops", "formulario.sh"), "huecos"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /se retiró/);
  assert.match(r.stdout, /sh ops\/huecos\.sh abrir/);
  const codigo = sinProsa(FORMULARIO);
  const rama = codigo.slice(codigo.indexOf("  huecos)"), codigo.indexOf(";;", codigo.indexOf("  huecos)")));
  assert.doesNotMatch(rama, /tailscale|node|--verificar|trap/, "la rama retirada sólo habla");
  assert.doesNotMatch(FORMULARIO.split("\n").filter((l) => /ops\/formulario\.sh huecos$/.test(l.trim())).join(""), /./, "y ya no está en el uso");
});
