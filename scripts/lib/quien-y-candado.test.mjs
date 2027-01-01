// A1: procesos reales, recursos sintéticos y barreras explícitas (sin sleeps de sincronización).
// Raíz de candados PROPIA de este archivo (recibo 0404): padre e hijos comparten la exclusión,
// pero jamás tocan la raíz real /tmp/finco-candados-<uid>.
// Y carpeta de trabajo PROPIA: sin `db`, conEscritura y los hijos sin `cwd` toman y leen
// data/base_datos/ledger.sqlite relativo a la carpeta, que en una instalación en uso es el libro real.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync, statSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "a1-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
const carpetaDeLlegada = process.cwd();
process.chdir(mkdtempSync(join(tmpdir(), "a1-carpeta-")));
after(() => { const propia = process.cwd(); process.chdir(carpetaDeLlegada); rmSync(propia, { recursive: true, force: true }); });
// A household list of its own names `uno`, so each notice below says who saved by name (off the list it would read
// «Otra persona registrada», like the requester's); the children inherit it through `envDe`.
process.env.FC_HOGAR_DIR = mkdtempSync(join(tmpdir(), "a1-hogar-"));
writeFileSync(join(process.env.FC_HOGAR_DIR, "personas.json"), JSON.stringify([{ login: "uno@ejemplo.test", persona: "uno", nombre: "Uno", rol: "escritura" }]));
after(() => rmSync(process.env.FC_HOGAR_DIR, { recursive: true, force: true }));
import { autorDeEscritura, conEscritura, entornoDeEscritura, RUTA_REGISTRO, ultimoAutor } from "./escritura-real.mjs";
import { tomarCandados, rutaDelCandado } from "./candado-escritura.mjs";
import { armarPlan, aplicarPlan } from "./acciones/comun.mjs";
import { manejar } from "./app-local/app.mjs";
import { correr } from "./verificar-receptor.mjs";
import { sembrarLedger } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("../../", import.meta.url));
const modulo = new URL("./escritura-real.mjs", import.meta.url).href;
const comun = new URL("./acciones/comun.mjs", import.meta.url).href;
const mant = join(raiz, "scripts/onboarding-mantenimiento.mjs");
const conDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "a1-sint-"));
  try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const envDe = (dir, quien = "uno:terminal") => ({ ...process.env, FC_REGISTRO_ESCRITURA: join(dir, "registro.log"), FC_QUIEN: quien, FC_VIA: "terminal", FC_CANDADOS_ESCRITURA: "[]", NODE_NO_WARNINGS: "1" });
const alta = (dir, env = envDe(dir)) => spawnSync(process.execPath, [mant, "set-tarjeta", "--etiqueta", "sintetica", "--institucion", "banco-inventado", "--db", join(dir, "libro.sqlite"), "--store", join(dir, "sesiones.jsonl")], { env, cwd: dir, encoding: "utf8" });

async function retener(dir) {
  const codigo = `import {registrarInvocacionEscritura} from ${JSON.stringify(modulo)}; registrarInvocacionEscritura('onboarding-modelo'); console.log('listo'); process.stdin.resume(); process.stdin.once('data',()=>process.exit(0));`;
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", codigo, "--", "worker", "--db", join(dir, "libro.sqlite"), "--store", join(dir, "sesiones.jsonl")], { env: envDe(dir), cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
  let error = "";
  hijo.stderr.on("data", (b) => { error += b; });
  const fin = once(hijo, "close");
  const listo = await Promise.race([once(hijo.stdout, "data"), fin.then(() => { throw new Error(`salió antes de la barrera: ${error}`); })]);
  assert.match(String(listo[0]), /listo/);
  return { hijo, fin, async soltar() { hijo.stdin.end("seguir\n"); assert.equal((await fin)[0], 0, error); } };
}

test("A1 identidad: fuente del receptor, vocabulario acotado, sin texto libre", () => {
  assert.deepEqual(autorDeEscritura({ quien: "uno:portatil", via: "app-local", acto: "set-prestamo" }), { quien: "uno", dispositivo: "portatil", via: "app-local", acto: "set-prestamo", entidad: "prestamo" });
  for (const quien of ["", "uno", "uno:dos:tres", "texto libre:mac", "123:mac"]) assert.throws(() => autorDeEscritura({ quien }));
  assert.throws(() => autorDeEscritura({ via: "arbitraria" }));
  assert.throws(() => autorDeEscritura({ acto: "set --importe 123" }));
});

test("A1 CLI contra CLI: el segundo rechaza antes de abrir el libro; libera al salir", { timeout: 15000 }, () => conDir(async (dir) => {
  const registro = join(dir, "registro.log");
  writeFileSync(registro, "");
  chmodSync(registro, 0o644); // Un registro anterior también debe quedar privado.
  const reten = await retener(dir);
  try {
    const segundo = alta(dir, envDe(dir, "dos:mac"));
    assert.equal(segundo.status, 1);
    assert.match(segundo.stderr, /escritura-en-curso.*Uno está guardando/);
    const otroTemporal = alta(dir, { ...envDe(dir, "dos:mac"), TMPDIR: dir });
    assert.equal(otroTemporal.status, 1, "TMPDIR no cambia la exclusión del mismo recurso");
    const duplicado = spawnSync(process.execPath, ["--input-type=module", "-e", `import {registrarInvocacionEscritura} from ${JSON.stringify(modulo)}; registrarInvocacionEscritura('ingesta');`, "--", "worker", "--db", join(dir, "otro.sqlite"), "--db", join(dir, "libro.sqlite")], { env: envDe(dir, "dos:mac"), cwd: dir, encoding: "utf8" });
    assert.equal(duplicado.status, 1, "la última bandera, la que lee el parser, es la que se protege");
    assert.equal(existsSync(join(dir, "libro.sqlite")), false);
  } finally { await reten.soltar(); }
  const tercero = alta(dir, envDe(dir, "dos:mac"));
  assert.equal(tercero.status, 0, tercero.stderr);
  const filas = readFileSync(join(dir, "registro.log"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(filas.at(-1).quien, "dos");
  assert.equal(filas.at(-1).entidad, "tarjeta");
  assert.equal(filas.at(-1).dispositivo, "mac");
  assert.equal(filas.at(-1).via, "terminal");
  assert.ok(!JSON.stringify(filas).includes("sintetica"), "no registra etiquetas ni argumentos");
  assert.equal(statSync(join(dir, "registro.log")).mode & 0o777, 0o600);
}));

test("A1 acto contra CLI y delegación: el hijo propio entra; otro proceso no", { timeout: 15000 }, () => conDir(async (dir) => {
  const db = join(dir, "libro.sqlite");
  const store = join(dir, "sesiones.jsonl");
  await conEscritura([db, store], { quien: "uno:portatil", via: "app-local", acto: "registro.guardar" }, async () => {
    const otro = alta(dir, envDe(dir, "dos:mac"));
    assert.equal(otro.status, 1);
    const hijo = await correr([mant, "set-tarjeta", "--etiqueta", "sintetica", "--institucion", "banco-inventado", "--db", db, "--store", store, "--json"]);
    assert.equal(hijo.codigo, 0, hijo.stderr);
    assert.equal(JSON.parse(hijo.stdout).ok, true);
    const fila = readFileSync(RUTA_REGISTRO, "utf8").trim().split("\n").map(JSON.parse).findLast((r) => r.acto === "onboarding-mantenimiento set-tarjeta" && r.quien === "uno");
    assert.equal(fila.dispositivo, "portatil");
    assert.equal(fila.via, "app-local");
    const permisos = JSON.parse(entornoDeEscritura().FC_CANDADOS_ESCRITURA);
    assert.equal(permisos.length, 2);
  });
}));

test("A1 dos actos sobre la misma huella: sólo el primero escribe; el segundo nombra al autor", () => conDir(async (dir) => {
  const ruta = join(dir, "reglas.json");
  const plan = armarPlan({ accion: "regla.guardar", escrituras: [{ ruta, sha_antes: null, valor: { sintetico: true } }] });
  const codigo = `import {armarPlan,aplicarPlan} from ${JSON.stringify(comun)}; const p=armarPlan(${JSON.stringify({ accion: "regla.guardar", escrituras: [{ ruta, sha_antes: null, valor: { sintetico: true } }] })}); const r=aplicarPlan(p,{token:p.token}); process.exit(r.ok?0:1);`;
  const primero = spawnSync(process.execPath, ["--input-type=module", "-e", codigo], { env: { ...envDe(dir), FC_REGISTRO_ESCRITURA: process.env.FC_REGISTRO_ESCRITURA ?? join(tmpdir(), "invocaciones-escritura-de-prueba.log") }, encoding: "utf8" });
  assert.equal(primero.status, 0, primero.stderr);
  const antes = readFileSync(ruta);
  const segundo = aplicarPlan(plan, { token: plan.token });
  assert.equal(segundo.motivo, "simulacion-caducada");
  assert.equal(segundo.autor.quien, "uno");
  assert.match(segundo.glosa, /^Uno guardó un cambio desde otro dispositivo: /, "its device `terminal` is none the history names");
  assert.deepEqual(readFileSync(ruta), antes);
  conEscritura([ruta], { quien: "dos:mac", acto: "regla.guardar" }, () => ({ ok: true }));
  assert.equal(ultimoAutor([ruta]).quien, "uno", "un no-op no se atribuye el cambio anterior");
}));

test("A1 un permiso falso o una ruta por symlink no eluden el candado", () => conDir(async (dir) => {
  const autor = autorDeEscritura({ quien: "uno:mac" });
  const carpeta = join(dir, "alias");
  symlinkSync(dir, carpeta);
  const a = tomarCandados([join(dir, "libro.sqlite")], autor, []);
  try {
    assert.throws(() => tomarCandados([join(carpeta, "libro.sqlite")], autor, []), /escritura-en-curso/);
    assert.throws(() => tomarCandados([join(dir, "libro.sqlite")], autor, a.permisos.map((p) => ({ ...p, token: "falso" }))), /escritura-en-curso/);
  } finally { a.liberar(); }
}));

test("A1 contexto asíncrono: dos personas no intercambian su identidad; un throw libera", () => conDir(async (dir) => {
  let continuar;
  const barrera = new Promise((r) => { continuar = r; });
  const uno = conEscritura([join(dir, "uno")], { quien: "uno:mac", acto: "regla.guardar" }, async () => { await barrera; return entornoDeEscritura().FC_QUIEN; });
  const dos = conEscritura([join(dir, "dos")], { quien: "dos:mac", acto: "regla.guardar" }, async () => { continuar(); await uno; return entornoDeEscritura().FC_QUIEN; });
  assert.deepEqual(await Promise.all([uno, dos]), ["uno:mac", "dos:mac"]);
  assert.throws(() => conEscritura([join(dir, "fallo")], { acto: "regla.guardar" }, () => { throw new Error("sintetico"); }), /sintetico/);
  conEscritura([join(dir, "fallo")], { acto: "regla.guardar" }, () => ({ ok: true }));
}));

test("A1 app contra terminal: 409 con autor antes de leer; GET y simulación no toman candado", { timeout: 15000 }, () => conDir(async (dir) => {
  await sembrarLedger("grupos", join(dir, "libro.sqlite"), { raiz });
  const ctx = { rutas: { db: join(dir, "libro.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(raiz, "taxonomy.json") }, hoy: "2026-10-08" };
  const reten = await retener(dir);
  try {
    const antes = readFileSync(ctx.rutas.db);
    const r = await manejar({ metodo: "POST", ruta: "/grupos/guardar", cuerpo: { quien: "forjado:mac" }, ctx });
    assert.equal(r.codigo, 409);
    assert.match(r.cuerpo, /Uno está guardando/);
    assert.doesNotMatch(r.cuerpo, /forjado/);
    assert.deepEqual(readFileSync(ctx.rutas.db), antes);
    assert.equal((await manejar({ metodo: "GET", ruta: "/grupos", ctx })).codigo, 200);
    assert.notEqual((await manejar({ metodo: "POST", ruta: "/grupos/simular", cuerpo: {}, ctx })).codigo, 409);
  } finally { await reten.soltar(); }
}));

test("A1 dos guardados en la app: el 409 nombra al último autor y no guarda el plan viejo", () => conDir(async (dir) => {
  await sembrarLedger("grupos", join(dir, "libro.sqlite"), { raiz });
  const ctx = { quien: "uno:mac", rutas: { db: join(dir, "libro.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(raiz, "taxonomy.json") }, hoy: "2026-10-08" };
  const pagina = manejar({ metodo: "GET", ruta: "/grupos", ctx });
  const form = [...pagina.cuerpo.matchAll(/<form method="post" action="\/grupos\/guardar">([\s\S]*?)<\/form>/g)].find((f) => f[1].includes('value="saltar"'));
  assert.ok(form);
  const cuerpo = Object.fromEntries([...form[1].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, v]));
  assert.equal((await manejar({ metodo: "POST", ruta: "/grupos/guardar", cuerpo, ctx })).codigo, 200);
  const antes = readFileSync(ctx.rutas.sesion);
  const repetido = await manejar({ metodo: "POST", ruta: "/grupos/guardar", cuerpo, ctx: { ...ctx, quien: "dos:mac" } });
  assert.equal(repetido.codigo, 409);
  assert.match(repetido.cuerpo, /Uno guardó un cambio desde la Mac/);
  assert.deepEqual(readFileSync(ctx.rutas.sesion), antes);
}));

test("A1 SIGKILL: el candado huérfano se declara y no se roba", { timeout: 15000 }, () => conDir(async (dir) => {
  const codigo = `import {registrarInvocacionEscritura} from ${JSON.stringify(modulo)}; registrarInvocacionEscritura('onboarding-modelo'); console.log('listo'); process.stdin.resume();`;
  const env = { ...envDe(dir), TMPDIR: dir };
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", codigo, "--", "worker", "--db", join(dir, "libro.sqlite"), "--store", join(dir, "sesiones.jsonl")], { env, cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
  const fin = once(hijo, "close");
  try { await once(hijo.stdout, "data"); } finally { hijo.kill("SIGKILL"); await fin; }
  try {
    const r = alta(dir, env);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Uno dejó un candado sin un proceso verificable/);
    assert.equal(existsSync(join(dir, "libro.sqlite")), false);
  } finally {
    // Sólo basura de ESTA fixture, tras comprobar que el proceso sintético murió.
    for (const nombre of ["libro.sqlite", "sesiones.jsonl"]) rmSync(rutaDelCandado(join(dir, nombre)), { recursive: true, force: true });
  }
}));
