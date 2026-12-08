// tanda: rapida
// Candados (recibo 0404): la raíz tiene costura y las pruebas JAMÁS usan la real; el
// inventario clasifica en-curso/huérfano/sin-dueño; la limpieza retira SÓLO huérfanos
// con confirmación; liberarAlSalir libera en process.exit y SIGTERM.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { tomarCandados, rutaDelCandado, raizDeCandados, claveDeRecurso, inventarioDeCandados, retirarCandadoHuerfano } from "./candado-escritura.mjs";
import { fileURLToPath } from "node:url";

// Raíz PROPIA de este archivo: nada de lo que sigue toca /tmp/finco-candados-<uid>.
const RAIZ_ARCHIVO = mkdtempSync(join(tmpdir(), "candados-test-"));
process.env.FC_CANDADOS_RAIZ = RAIZ_ARCHIVO;
after(() => rmSync(RAIZ_ARCHIVO, { recursive: true, force: true }));

const CLI = fileURLToPath(new URL("../candados.mjs", import.meta.url));
const MODULO = new URL("./candado-escritura.mjs", import.meta.url).href;
const conRaiz = () => mkdtempSync(join(tmpdir(), "candados-caso-"));
const cli = (raiz, args = [], input) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", input, env: { ...process.env, FC_CANDADOS_RAIZ: raiz } });
const readdirSeguro = (r) => { try { return readdirSync(r); } catch { return []; } };

// Con la costura apuntando a `raiz` sólo dentro de `fn`; siempre se restaura la del archivo.
function conCostura(raiz, fn) {
  const anterior = process.env.FC_CANDADOS_RAIZ;
  process.env.FC_CANDADOS_RAIZ = raiz;
  try { return fn(); } finally { process.env.FC_CANDADOS_RAIZ = anterior; }
}

// Un pid que YA murió: el de un hijo que terminó.
function pidMuerto() {
  const r = spawnSync(process.execPath, ["-e", ""]);
  assert.equal(r.status, 0);
  return r.pid;
}
function sembrar(raiz, ruta, pid) {
  const clave = claveDeRecurso(ruta);
  mkdirSync(join(raiz, clave), { mode: 0o700 });
  writeFileSync(join(raiz, clave, "dueno.json"), JSON.stringify({ clave, token: "sintetico", pid, autor: { quien: "titular", dispositivo: "mac", via: "terminal", acto: "version.instalar", entidad: "modelo" } }), { mode: 0o600 });
  return clave;
}
const sembrarSinDueno = (raiz, ruta) => {
  const clave = claveDeRecurso(ruta);
  mkdirSync(join(raiz, clave), { mode: 0o700 });
  return clave;
};

test("la raíz real es /tmp y las pruebas caen a una raíz propia, jamás a la real", () => {
  const hijo = (env) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import {raizDeCandados} from ${JSON.stringify(MODULO)}; console.log(raizDeCandados());`], { encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const limpio = { ...process.env };
  delete limpio.FC_CANDADOS_RAIZ;
  delete limpio.NODE_TEST_CONTEXT;
  assert.equal(hijo(limpio), join("/tmp", `finco-candados-${process.getuid()}`));
  const prueba = hijo({ ...limpio, NODE_TEST_CONTEXT: "child" });
  assert.match(prueba, /finco-candados-prueba-\d+$/);
  assert.notEqual(prueba, join("/tmp", `finco-candados-${process.getuid()}`));
  assert.equal(hijo({ ...limpio, NODE_TEST_CONTEXT: "child", FC_CANDADOS_RAIZ: "/tmp/costura-sintetica" }), "/tmp/costura-sintetica");
  // Este proceso corre bajo node --test con la costura puesta: sus candados van a la raíz propia.
  assert.equal(raizDeCandados(), RAIZ_ARCHIVO);
  assert.ok(rutaDelCandado(join(tmpdir(), "recurso-sintetico")).startsWith(RAIZ_ARCHIVO));
});

test("inventario: en-curso, huérfano y sin dueño legible; retirar SÓLO al huérfano", () => {
  const raiz = conRaiz();
  try {
    conCostura(raiz, () => {
      const vivo = tomarCandados([join(raiz, "recurso-vivo")], { quien: "titular", dispositivo: "mac", via: "terminal", acto: "prueba" }, []);
      const huerfana = sembrar(raiz, join(raiz, "recurso-muerto"), pidMuerto());
      const sinDueno = sembrarSinDueno(raiz, join(raiz, "recurso-sin-dueno"));
      const filas = new Map(inventarioDeCandados().map((i) => [i.clave, i.estado]));
      assert.equal(filas.get(vivo.claves[0]), "en-curso");
      assert.equal(filas.get(huerfana), "huerfano");
      assert.equal(filas.get(sinDueno), "sin-dueno");
      assert.equal(filas.size, 3);
      assert.equal(retirarCandadoHuerfano(vivo.claves[0]).motivo, "en-curso");
      assert.equal(retirarCandadoHuerfano(sinDueno).motivo, "sin-dueno");
      assert.equal(retirarCandadoHuerfano("no-es-clave").motivo, "clave-invalida");
      const r = retirarCandadoHuerfano(huerfana);
      assert.equal(r.retirado, true);
      assert.equal(r.dueno.autor.acto, "version.instalar");
      assert.equal(existsSync(join(raiz, huerfana)), false);
      assert.equal(retirarCandadoHuerfano(huerfana).motivo, "sin-dueno", "ya retirado");
      vivo.liberar();
      assert.equal(existsSync(join(raiz, vivo.claves[0])), false);
    });
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("liberarAlSalir: process.exit y SIGTERM liberan; el código de salida se conserva", async () => {
  for (const [disparo, esperado] of [["process.exit(7)", 7], ["senial", 143]]) {
    const raiz = conRaiz();
    try {
      // El padre observa el candado ANTES de autorizar la salida por stdin o SIGTERM.
      const cuerpo = disparo === "senial" ? "process.stdin.resume();" : 'process.stdin.once("data", () => process.exit(7));';
      const codigo = `import {tomarCandados,liberarAlSalir} from ${JSON.stringify(MODULO)};
        const c = tomarCandados([process.argv[1]], {quien:"titular",dispositivo:"mac",via:"terminal",acto:"prueba"}, []);
        liberarAlSalir(c);
        console.log("listo");
        ${cuerpo}`;
      const hijo = spawn(process.execPath, ["--input-type=module", "-e", codigo, join(raiz, "recurso")], { env: { ...process.env, FC_CANDADOS_RAIZ: raiz }, stdio: ["pipe", "pipe", "pipe"] });
      let error = "";
      hijo.stderr.on("data", (b) => { error += b; });
      const fin = once(hijo, "close");
      const listo = await Promise.race([once(hijo.stdout, "data"), fin.then(() => { throw new Error(`salió antes de la barrera: ${error}`); })]);
      assert.match(String(listo[0]), /listo/);
      assert.equal(readdirSeguro(raiz).length, 1, "el candado está tomado");
      if (disparo === "senial") hijo.kill("SIGTERM");
      else hijo.stdin.end("salir\n");
      const [salida, senal] = await fin;
      assert.equal(salida, esperado, error);
      assert.equal(senal, null);
      assert.equal(readdirSeguro(raiz).length, 0, `quedó candado huérfano tras ${disparo}`);
    } finally { rmSync(raiz, { recursive: true, force: true }); }
  }
});

test("candados listar: muestra los tres estados y no retira nada", () => {
  const raiz = conRaiz();
  try {
    sembrar(raiz, join(raiz, "muerto"), pidMuerto());
    sembrar(raiz, join(raiz, "vivo"), process.pid);
    sembrarSinDueno(raiz, join(raiz, "sin-dueno"));
    const r = cli(raiz, ["listar"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /huérfano {2}acto=version\.instalar {2}quien=titular:mac {2}pid=\d+/);
    assert.match(r.stdout, /en curso {2}acto=version\.instalar/);
    assert.match(r.stdout, /sin dueño legible/);
    assert.match(r.stdout, /3 candados: 1 en curso, 1 huérfanos, 1 sin dueño legible\./);
    assert.equal(readdirSeguro(raiz).length, 3, "listar no retira");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("candados limpiar: sin el sí no retira; con el sí retira SÓLO el huérfano", () => {
  const raiz = conRaiz();
  try {
    const huerfana = sembrar(raiz, join(raiz, "muerto"), pidMuerto());
    const viva = sembrar(raiz, join(raiz, "vivo"), process.pid);
    const sinDueno = sembrarSinDueno(raiz, join(raiz, "sin-dueno"));
    const no = cli(raiz, ["limpiar"], "no\n");
    assert.equal(no.status, 1);
    assert.match(no.stdout, /Cancelado; no se retiró ninguno/);
    assert.equal(readdirSeguro(raiz).length, 3);
    const si = cli(raiz, ["limpiar"], "sí\n");
    assert.equal(si.status, 0, si.stderr);
    assert.match(si.stdout, /Sólo se retiran los huérfanos/);
    assert.match(si.stdout, /1 retirado\(s\)\. 2 candados: 1 en curso, 0 huérfanos, 1 sin dueño legible\./);
    assert.equal(existsSync(join(raiz, huerfana)), false);
    assert.equal(existsSync(join(raiz, viva)), true, "el candado en curso no se toca");
    assert.equal(existsSync(join(raiz, sinDueno)), true, "el candado sin dueño legible no se toca");
    const vacio = cli(raiz, ["limpiar"], "sí\n");
    assert.match(vacio.stdout, /Sin candados huérfanos que retirar/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("candados: bandera desconocida y subcomando inválido se rechazan", () => {
  const raiz = conRaiz();
  try {
    const bandera = cli(raiz, ["listar", "--raiz", "/tmp/otra"]);
    assert.equal(bandera.status, 2);
    assert.match(bandera.stderr, /bandera no reconocida: --raiz/);
    const sub = cli(raiz, ["barrer"]);
    assert.equal(sub.status, 2);
    assert.match(sub.stderr, /uso: sh ops\/candados\.sh/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
