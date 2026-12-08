#!/usr/bin/env node
// identidad-acciones-categorizacion — el ANTES y el DESPUÉS de la capa de acciones (SPEC-app-local§2,
// PR 1), medidos por los CLI REALES: la MISMA batería de escenarios corre contra dos árboles (el
// `main` previo y el de este cambio, los dos extraídos AFUERA del worktree) y se comparan, paso por
// paso, el código de salida, stdout y stderr, y al final los BYTES de cada archivo del capitán
// (`local`, `store`, `sesion`) y la capa `categorizacion` del ledger.
//
// LAS SEIS DIFERENCIAS DECLARADAS (y nada más):
//   · el MODO del store que escribe `reclasificar`: antes nacía con el umask (0644, y no atómico);
//     hoy nace 0600 por `json-privado` (SPEC-app-local§1: «los archivos del capitán se escriben 0600
//     por reemplazo atómico»). Los BYTES son los mismos.
//   · la lista de banderas válidas que `categorizar` imprime ante una bandera desconocida: hoy
//     incluye `--json` (el contrato nuevo de SPEC-app-local§4).
//   · LA VOZ (recibo 0316): un ANTES de vos y un DESPUÉS de tú difieren palabra por palabra, y SÓLO
//     donde la del ANTES es voseo según `tuteo.mjs` del DESPUÉS («contestás» → «contestas»).
//   · el USO de `ops/categorias.sh`: lleva líneas nuevas, `formas [abonos]` (recibo 0326) y
//     `cuenta-propia` (recibo 0328) y `nombre-propio` (recibo 0329). Se declara sólo en el paso que pide el uso, sólo las líneas que
//     el ANTES no tiene, y sólo si ésas son la ÚNICA diferencia.
//   · `categorizacion-local` aprendió a declarar una cuenta propia (recibo 0328): su lista de
//     banderas válidas lleva `--cuenta` y su lista de subcomandos `cuenta-propia`. Se declara sólo
//     en los pasos que imprimen esas listas, y sólo si ésa es la ÚNICA diferencia. Lo mismo con tu
//     NOMBRE (recibo 0329): `--nombre`, `--participante` y el subcomando `nombre-propio`.
//   · `probar` y `aplicar` de `ops/categorias.sh` leen el store de FC_STORE (recibo 0335): el ANTES
//     leía el de `data/` aunque le dieras otro. En el ANTES esos pasos corren como `categorizar` con
//     `--reclasificaciones` de descarte (lo que el atajo hacía, más el store), y se compara igual.
//
// Todo el material es SINTÉTICO (`tests/fixtures/categorizacion/ledgers-sinteticos.mjs`), en
// directorios de descarte; los dos árboles corren con su propio `cwd` y sin `data/`.
//
// Uso:  node tests/herramientas/identidad-acciones-categorizacion.mjs <raiz-antes> <raiz-despues>
// Exit: 0 = idénticos (salvo lo declarado) · 1 = alguna diferencia.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, statSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sembrarLedger, lineaHashDe } from "../fixtures/categorizacion/ledgers-sinteticos.mjs";

const [antesArg, despuesArg] = process.argv.slice(2);
if (!antesArg || !despuesArg) { console.error("uso: identidad-acciones-categorizacion.mjs <raiz-antes> <raiz-despues>"); process.exit(2); }
const ANTES = resolve(antesArg);
const DESPUES = resolve(despuesArg);

const tax = JSON.parse(readFileSync(join(DESPUES, "taxonomy.json"), "utf8"));
const { menuDeCategorias } = await import(pathToFileURL(join(DESPUES, "scripts", "lib", "grupos-residuo.mjs")).href);
const { esVoseo } = await import(pathToFileURL(join(DESPUES, "scripts", "lib", "tuteo.mjs")).href);
// ¿Difieren SÓLO en la voz? Mismas palabras y separadores, salvo voseo del ANTES → no-voseo después.
const soloLaVoz = (a, d) => {
  const ta = String(a).split(/([a-záéíóúüñ]+)/iu), td = String(d).split(/([a-záéíóúüñ]+)/iu);
  if (a === d || ta.length !== td.length) return false;
  return ta.every((t, i) => t === td[i] || (i % 2 === 1 && esVoseo(t) && !esVoseo(td[i])));
};
const N = (id, lado = "cargo") => String(menuDeCategorias(tax, lado).find((m) => m.id === id).n);
const CAT = (id) => String([tax.sin_categoria, ...tax.categorias.map((c) => c.id)].indexOf(id));
const HOY = "2026-10-06";

// --- los escenarios ------------------------------------------------------------------------------
// Cada paso: {cli, args, input} · {ops, args, input} · {antes(dir, rutas)} (prepara estado, igual en
// los dos lados). En `args`, {db} {local} {store} {sesion} se reemplazan por las rutas del lado.
const G = "grupos", V = "vivienda", B = "boda";
const sesion = (extra, input) => ({ cli: "categorizacion-grupos.mjs", args: ["sesion", "--db", "{db}", "--local", "{local}", "--sesion", "{sesion}", "--reclasificaciones", "{store}", "--hoy", HOY, ...extra], input });
const local = (sub, extra, input) => ({ cli: "categorizacion-local.mjs", args: [sub, "--db", "{db}", "--local", "{local}", "--hoy", HOY, ...extra], input });
const recl = (extra, input) => ({ cli: "reclasificar.mjs", args: ["--db", "{db}", "--store", "{store}", "--local", "{local}", "--hoy", HOY, ...extra], input });
const cat = (extra) => ({ cli: "categorizar.mjs", args: ["--db", "{db}", "--local", "{local}", "--reclasificaciones", "{store}", ...extra] });
const ops = (args, input) => ({ ops: args, input });
// `probar` y `aplicar` del atajo leen hoy TU store (FC_STORE), como el hijo de la app; el ANTES leía
// el de `data/` aunque le dieras otro. Su equivalente en el ANTES es `categorizar` con ese store.
const opsCat = (sub) => ({ ...ops([sub]), declarada: "store-del-atajo", enElAntes: cat(sub === "probar" ? ["--dry-run"] : []) });
const reglaLocal = (r) => ({ antes: (rutas) => writeFileSync(rutas.local, `${JSON.stringify({ version: 1, reglas: [r] }, null, 2)}\n`) });

const ESCENARIOS = [
  // · grupos
  { n: "grupos: guarda, salta y sale; se retoma", f: G, pasos: [sesion([], `${N("gasto.compras")}\n\nq\n`), sesion([], "q\n"), sesion(["--todos"], "q\n")] },
  { n: "grupos: robo, `n` no guarda; `s` con --todos guarda", f: G, pasos: [sesion([], `\n${N("gasto.compras")}\nn\nq\n`), sesion(["--todos"], `\n${N("gasto.compras")}\ns\nq\n`)] },
  { n: "grupos: partir dos veces y retomar", f: G, pasos: [sesion([], "x\n\nx\nq\n"), sesion([], "q\n")] },
  { n: "grupos: --montos", f: G, pasos: [sesion(["--montos"], "\n\n\nq\n")] },
  { n: "grupos: fin de la entrada a media sesión", f: G, pasos: [sesion([], `${N("gasto.compras")}\n`)] },
  { n: "grupos: respuestas inválidas, la lista, y luego una buena", f: G, pasos: [sesion([], `zz\n99\n?\n${N("gasto.compras")}\nq\n`)] },
  { n: "grupos: contestar TODO hasta agotar", f: G, pasos: [sesion([], `${N("gasto.compras")}\n${N("gasto.compras")}\ns\n${N("gasto.salud")}\ns\n${N("gasto.compras")}\ns\n${N("gasto.compras")}\ns\n\n\n\n\n`), sesion(["--todos"], `${N("gasto.compras")}\ns\n${N("gasto.compras")}\ns\n\n\n`)] },
  { n: "grupos: abonos (menú del otro lado)", f: G, pasos: [sesion([], "\n\n\n\n\n" + `${N("ingreso.transferencia", "abono")}\ns\n${N("ingreso.transferencia", "abono")}\ns\nq\n`)] },
  { n: "grupos: medir", f: G, pasos: [{ cli: "categorizacion-grupos.mjs", args: ["medir", "--db", "{db}", "--local", "{local}", "--sesion", "{sesion}", "--reclasificaciones", "{store}", "--primeros", "1,3"] }, { cli: "categorizacion-grupos.mjs", args: ["medir", "--db", "{db}", "--local", "{local}", "--reclasificaciones", "{store}"] }] },
  { n: "grupos: rechazos (bandera, subcomando, sesión y local inválidos)", f: G, pasos: [
    { cli: "categorizacion-grupos.mjs", args: ["sesion", "--bd", "{db}"] },
    { cli: "categorizacion-grupos.mjs", args: ["otra"] },
    { cli: "categorizacion-grupos.mjs", args: ["medir", "--db", "{db}", "--local", "{local}", "--primeros", "0"] },
    { antes: (r) => writeFileSync(r.sesion, JSON.stringify({ version: 1, saltados: ["platafx"], partidos: [] })) },
    sesion([], "q\n"),
    { antes: (r) => rmSync(r.sesion) },
    reglaLocal({ texto: "zorvex", categoria: "ingreso.nomina", lado: "cargo", instituciones: ["banco-sintetico/tarjeta"] }),
    sesion([], "q\n"),
  ] },
  { n: "grupos: con una regla local previa y overrides previos", f: G, pasos: [
    reglaLocal({ texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: ["_cuentas/banco-sintetico/cheques"], importes_centavos: [111100] }),
    { antes: async (r) => writeFileSync(r.store, `${JSON.stringify({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "LUNARIA", { raiz: DESPUES }), categoria: "gasto.compras", fecha: "2026-10-01" }] }, null, 2)}\n`) },
    sesion([], `${N("gasto.compras")}\n\n${N("gasto.salud")}\ns\nq\n`),
  ] },
  // · reclasificar (colas)
  { n: "reclasificar: sueltas — números, saltos, inválidos", f: G, pasos: [recl(["--lado", "cargo", "--convencion", "activo", "--limite", "30"], `${CAT("gasto.compras")}\n\n99\nzz\n${CAT("gasto.salud")}\nq\n`), recl(["--estado"]), recl(["--lado", "cargo", "--convencion", "activo"], "q\n")] },
  { n: "reclasificar: liquidación y finiquito", f: G, pasos: [
    recl(["--categoria", "ingreso.transferencia,sin-categoria", "--lado", "abono", "--convencion", "activo", "--limite", "10"], `${CAT("ingreso.extraordinario")}\n\n`),
    recl(["--categoria", "mecanica.pago-deuda,ingreso.transferencia,sin-categoria", "--lado", "abono", "--convencion", "deuda", "--limite", "30"], `\n${CAT("ingreso.extraordinario")}\nq\n`),
    recl(["--estado"]),
  ] },
  { n: "reclasificar: una categoría con prefijo y el residuo entero", f: G, pasos: [recl(["--categoria", "gasto.*"], `${CAT("gasto.salud")}\n${CAT("gasto.compras")}\n\nq\n`), recl([], `${CAT("gasto.compras")}\n`)] },
  { n: "reclasificar: quitar un override", f: G, pasos: [
    recl(["--lado", "cargo"], `${CAT("gasto.compras")}\n${CAT("gasto.salud")}\nq\n`),
    { antes: async (r) => { r.hash = JSON.parse(readFileSync(r.store, "utf8")).overrides[0].linea_hash; } },
    { cli: "reclasificar.mjs", args: ["--db", "{db}", "--store", "{store}", "--quitar", "{hash}"] },
    { cli: "reclasificar.mjs", args: ["--db", "{db}", "--store", "{store}", "--quitar", "0000000000000000"] },
    recl(["--estado"]),
  ] },
  { n: "reclasificar: rechazos de filtros", f: G, pasos: [
    recl(["--convencion", "luna"], "q\n"), recl(["--lado", "x"], "q\n"), recl(["--categoria", "gasto.no-existe"], "q\n"),
    recl(["--mes", "2026-2"], "q\n"), recl(["--texto", "spei"], "q\n"), recl(["--marcar", "gasto.luna"], "q\n"),
    recl(["--marcar", "gasto.boda", "--vivienda"], "q\n"), { cli: "reclasificar.mjs", args: ["--db", "{db}", "--bandera-mala"] },
  ] },
  { n: "reclasificar: store corrupto", f: G, pasos: [{ antes: (r) => writeFileSync(r.store, "{no json") }, recl([], "q\n")] },
  // · categorizacion-local (reglas)
  { n: "reglas: agregar simula, confirma; ver; quitar", f: G, pasos: [
    local("agregar", ["--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "1,111.00", "--importe", "999.99"]),
    local("agregar", ["--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "1,111.00", "--importe", "999.99", "--confirmar"]),
    local("agregar", ["--texto", "platafx", "--categoria", "gasto.suscripciones", "--lado", "cargo", "--institucion", "banco-sintetico/tarjeta", "--institucion", "banco-no-existe", "--nota", "prueba", "--confirmar"]),
    local("agregar", ["--texto", "nada que casa", "--categoria", "gasto.compras", "--lado", "ambos", "--debito"]),
    local("ver", []), local("ver", ["--textos"]),
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--n", "1"] },
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--n", "1", "--confirmar"] },
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--n", "7"] },
    local("ver", []),
  ] },
  { n: "reglas: rechazos", f: G, pasos: [
    local("agregar", ["--texto", "pago transf", "--categoria", "ingreso.extraordinario", "--lado", "cargo", "--debito"]),
    local("agregar", ["--texto", "boda", "--categoria", "gasto.boda", "--lado", "cargo", "--debito"]),
    local("agregar", ["--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "-5"]),
    local("agregar", ["--texto", "xy", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito"]),
    { cli: "categorizacion-local.mjs", args: ["agregar", "--db", "{dir}/no-existe.sqlite", "--local", "{local}", "--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito"] },
    { cli: "categorizacion-local.mjs", args: ["agregar", "--db", "{dir}/no-existe.sqlite", "--local", "{local}", "--hoy", HOY, "--texto", "sin tarjeta", "--categoria", "gasto.vivienda", "--lado", "cargo", "--institucion", "x/y", "--confirmar"] },
    { cli: "categorizacion-local.mjs", args: ["agregar", "--bd", "{db}"], declarada: "cuenta-en-local" },
    { cli: "categorizacion-local.mjs", args: ["otra"], declarada: "cuenta-en-local" },
    { antes: (r) => writeFileSync(r.local, "{no json") }, local("ver", []),
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--vivienda"] },
  ] },
  // · vivienda
  { n: "vivienda: declarar (simula, confirma, reemplaza), ver, quitar", f: V, pasos: [
    local("vivienda", ["--debito"], "9,000\n\n"),
    local("vivienda", ["--debito", "--confirmar"], "9,000\n\n"),
    local("vivienda", ["--debito"], "9000\n0\n"),
    local("vivienda", ["--debito", "--min-retiros", "2", "--max-retiros", "2", "--texto-retiro", "sin tarjeta", "--texto-transferencia", "pago transf", "--nota", "una nota", "--confirmar"], "9000\n100\n"),
    local("ver", []), cat(["--dry-run"]),
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--vivienda"] },
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--vivienda", "--confirmar"] },
    { cli: "categorizacion-local.mjs", args: ["quitar", "--local", "{local}", "--vivienda"] },
  ] },
  { n: "vivienda: rechazos", f: V, pasos: [
    { ...local("vivienda", ["--debito", "--total", "9000"], ""), declarada: "cuenta-en-local" }, local("vivienda", ["--debito"], ""), local("vivienda", ["--debito"], "9000\n-5\n"),
    local("vivienda", ["--debito", "--max-retiros", "9", "--confirmar"], "9000\n\n"),
    { cli: "categorizacion-local.mjs", args: ["vivienda", "--db", "{dir}/no-existe.sqlite", "--local", "{local}", "--hoy", HOY, "--institucion", "x/y"], input: "9000\n\n" },
  ] },
  { n: "vivienda: marcar un mes ambiguo (con un traspaso propio corregido a mano)", f: V, pasos: [
    local("vivienda", ["--debito", "--confirmar"], "9000\n100\n"),
    { antes: async (r) => writeFileSync(r.store, `${JSON.stringify({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "11:30", { raiz: DESPUES }), categoria: "mecanica.traspaso-propio", fecha: "2026-10-05" }] }, null, 2)}\n`) },
    recl(["--vivienda", "--mes", "2026-02"], "\n"),
    recl(["--vivienda", "--mes", "2026-02"], "9\n"),
    recl(["--vivienda", "--mes", "2026-01"], "1\n"),
    recl(["--vivienda"], "1\n"),
    recl(["--vivienda", "--mes", "2026-02"], "2\n"),
    recl(["--vivienda", "--mes", "2026-02"], "1\n"),
    cat(["--dry-run"]), cat([]),
  ] },
  { n: "vivienda: marcar sin regla declarada y mes de un solo candidato", f: V, pasos: [recl(["--vivienda", "--mes", "2026-02"], "1\n"), recl(["--mes", "2026-02", "--categoria", "sin-categoria,gasto.vivienda", "--lado", "cargo", "--convencion", "activo"], "q\n")] },
  // · boda (marcar en lote)
  { n: "boda: marcar en lote con ventana; repetir; aplicar", f: B, pasos: [
    recl(["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*,mecanica.traspaso-propio,ingreso.*", "--desde", "2026-01", "--hasta", "2026-03"], "s\ns\n\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*,mecanica.traspaso-propio,ingreso.*", "--desde", "2026-01", "--hasta", "2026-03"], "q\n"),
    cat(["--dry-run"]), cat([]),
  ] },
  { n: "boda: rechazos, --texto y fin de entrada", f: B, pasos: [
    recl(["--marcar", "sin-categoria"], "q\n"), recl(["--marcar", "gasto.boda", "--desde", "2026-03", "--hasta", "2026-01"], "q\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "gasto.no-existe"], "q\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*", "--texto", "comercio sintetico"], "s\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*", "--texto", "   "], "s\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*"], "s\n"),
    recl(["--marcar", "gasto.boda", "--categoria", "ingreso.*", "--lado", "abono"], "s\n"),
  ] },
  // · ops/categorias.sh (el atajo del capitán, de punta a punta)
  { n: "ops: renta, manten, regla, ver, quitar", f: G, pasos: [
    ops(["renta"], "1111\n\nn\n"), ops(["renta"], "1111\n\ns\n"), ops(["renta"], "\n"),
    ops(["manten"], "200\n\ns\n"),
    ops(["regla"], "platafx\ngasto.suscripciones\ncargo\nbanco-sintetico/tarjeta\n\nuna nota\ns\n"),
    ops(["ver"]), ops(["quitar"], "1\ns\n"), ops(["quitar"], "v\nn\n"), opsCat("probar"), opsCat("aplicar"), { ...ops(["nada"]), declarada: "lineas-en-el-uso" },
  ] },
  { n: "ops: grupos, medir, sueltas, liquidación, finiquito", f: G, pasos: [
    ops(["grupos"], `${N("gasto.compras")}\nq\n`), ops(["grupos", "montos"], "q\n"), ops(["grupos", "todos"], "\nq\n"), ops(["grupos", "raro"], ""),
    ops(["medir"]), ops(["sueltas"], `${CAT("gasto.compras")}\nq\n`), ops(["liquidacion"], `${CAT("ingreso.extraordinario")}\n`),
    ops(["finiquito"], "\nq\n"), opsCat("probar"), opsCat("aplicar"),
  ] },
  { n: "ops: vivienda, marcar, quitar v", f: V, pasos: [
    ops(["vivienda"], "9000\n\nn\n"), ops(["vivienda"], "9000\n100\ns\n"), ops(["vivienda"], "\n"),
    { antes: async (r) => writeFileSync(r.store, `${JSON.stringify({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "11:30", { raiz: DESPUES }), categoria: "mecanica.traspaso-propio", fecha: "2026-10-05" }] }, null, 2)}\n`) },
    ops(["marcar"], "2026-02\n2\n"), ops(["quitar"], "v\ns\n"), opsCat("aplicar"),
  ] },
  { n: "ops: boda", f: B, pasos: [ops(["boda"], "2026-01\n2026-02\n\ns\n\n\n"), ops(["boda"], "\n\ncentinela\nq\n"), opsCat("aplicar")] },
  // · categorizar (la única diferencia declarada de texto: las banderas nuevas en su lista — --json, PR 1;
  //   --aplicado, PR 3 / recibo 0335)
  { n: "categorizar: dry-run, real, sin-categoria, rechazos", f: G, pasos: [
    cat(["--dry-run"]), cat([]), cat(["--sin-categoria", "--top", "5"]), cat(["--min-cobertura", "99"]),
    { cli: "categorizar.mjs", args: ["--db", "{db}", "--bandera-mala"], declarada: "json-en-la-lista" },
    { cli: "categorizar.mjs", args: ["--db", "{db}", "suelto"] },
    reglaLocal({ texto: "zorvex", categoria: "ingreso.nomina", lado: "cargo", instituciones: ["x"] }), cat(["--dry-run"]),
    { antes: (r) => { writeFileSync(r.local, "{no json"); } }, cat(["--dry-run"]),
    { antes: (r) => { rmSync(r.local); writeFileSync(r.store, "{no json"); } }, cat(["--dry-run"]),
  ] },
];

// --- el motor -----------------------------------------------------------------------------------

function sustituir(args, rutas) {
  return args.map((a) => a.replace(/\{(db|local|store|sesion|dir|hash)\}/g, (_, k) => rutas[k]));
}

// La entrada se da como DIÁLOGO: una línea por pregunta. Así se contesta en una terminal, y es la
// única forma de medir el modo de revisar de `reclasificar`: su `rl.question` (readline/promises)
// PIERDE las líneas que llegan antes de preguntar — con todo por tubería, la segunda respuesta se
// pierde y el proceso muere con «unsettled top-level await» (defecto PREEXISTENTE, igual en los dos
// lados, declarado en el recibo). Se alimenta la línea siguiente cuando la salida termina en «: »
// (una pregunta) o cuando el proceso lleva un rato callado (un `read` de bash sin terminal no
// muestra su pregunta); al acabarse las líneas se cierra la entrada (fin de la entrada).
function correr(raiz, paso, rutas) {
  const env = { ...process.env, NODE_NO_WARNINGS: "1", FC_DB: rutas.db, FC_LOCAL: rutas.local, FC_STORE: rutas.store, FC_SESION: rutas.sesion };
  const [cmd, args] = paso.cli
    ? [process.execPath, [join(raiz, "scripts", paso.cli), ...sustituir(paso.args, rutas)]]
    : ["bash", [join(raiz, "ops", "categorias.sh"), ...paso.ops]];
  const crudo = paso.input ?? "";
  const lineas = crudo === "" ? [] : crudo.split("\n");
  if (lineas.length && lineas.at(-1) === "") lineas.pop();
  return new Promise((resolver) => {
    const hijo = spawn(cmd, args, { cwd: raiz, env });
    let out = "", err = "", quieto = null, cerrado = false;
    // Tras dar una línea se sigue vigilando: un `read` de bash puede consumirla en silencio y
    // quedarse esperando la siguiente sin escribir nada.
    const alimentar = () => {
      if (cerrado) return;
      if (lineas.length) { hijo.stdin.write(`${lineas.shift()}\n`); vigilar(); }
      else { cerrado = true; hijo.stdin.end(); }
    };
    // «Callado» es 1 s, no 250 ms: con la máquina cargada el arranque de node calla más de 250 ms,
    // la línea llega antes de que `rl.question` pregunte y se PIERDE (el defecto de arriba) — el
    // MISMO árbol contra sí mismo daba diferencias en 2 de 3 corridas; con 1 s, 0 de 3.
    function vigilar() { clearTimeout(quieto); quieto = setTimeout(alimentar, 1000); }
    hijo.stdout.on("data", (d) => { out += d; if (/: $/.test(out)) { clearTimeout(quieto); setTimeout(alimentar, 5); } else vigilar(); });
    hijo.stderr.on("data", (d) => { err += d; vigilar(); });
    hijo.stdin.on("error", () => { cerrado = true; });
    vigilar();
    const techo = setTimeout(() => hijo.kill("SIGKILL"), 60000);
    hijo.on("close", (status) => {
      clearTimeout(quieto); clearTimeout(techo);
      // El aviso de Node ante el fin de la entrada en medio de un `rl.question` (el defecto
      // preexistente de arriba) nombra la LÍNEA del CLI, que se movió con el cambio: se normaliza.
      const limpiar = (t) => String(t ?? "").split(rutas.dir).join("<DIR>").split(raiz).join("<RAIZ>")
        .replace(/(unsettled top-level await at file:\S+\.mjs):\d+/g, "$1:<L>");
      resolver({ status, stdout: limpiar(out), stderr: limpiar(err) });
    });
  });
}

function foto(rutas) {
  const archivo = (ruta) => (existsSync(ruta) ? { bytes: readFileSync(ruta, "utf8"), modo: (statSync(ruta).mode & 0o777).toString(8) } : null);
  return { local: archivo(rutas.local), store: archivo(rutas.store), sesion: archivo(rutas.sesion) };
}

async function categorizacion(rutas) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(rutas.db, { readOnly: true });
  try {
    const hay = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='categorizacion'").get();
    return hay ? JSON.stringify(db.prepare("SELECT transaccion_id, categoria, meta, regla FROM categorizacion ORDER BY transaccion_id").all()) : null;
  } finally { db.close(); }
}

const primeraDiferencia = (a, b) => {
  const la = a.split("\n"), lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++) if (la[i] !== lb[i]) return `línea ${i + 1}:\n        antes:   ${la[i] ?? "(nada)"}\n        después: ${lb[i] ?? "(nada)"}`;
  return "(iguales)";
};

let fallas = 0;
let pasos = 0;
const declaradas = { modo: 0, json: 0, voz: 0, uso: 0, local: 0, store: 0 };
const LINEAS_NUEVAS_DEL_USO = ["  sh ops/categorias.sh formas [abonos]\n", "  sh ops/categorias.sh cuenta-propia\n", "  sh ops/categorias.sh nombre-propio\n"];
const NUEVAS_EN_LOCAL = [" --cuenta", " | cuenta-propia", " --nombre", " --participante", " | nombre-propio"];
// Las banderas que `categorizar` ganó desde el ANTES (se quitan sólo las que el ANTES no tiene).
const NUEVAS_EN_CATEGORIZAR = [" --aplicado", " --json"];
// Quita de `d` lo que el ANTES no tiene de la lista declarada.
const sinLoNuevo = (a, d, nuevas) => nuevas.reduce((x, n) => (a.includes(n) ? x : x.replace(n, "")), d);
// Lo que de verdad se comparó (una batería que no escribe nada sería verde por vacía).
const comparados = { local: 0, store: 0, sesion: 0, categorizacion: 0 };
const base = mkdtempSync(join(tmpdir(), "ident-acciones-"));
try {
  for (const [i, esc] of ESCENARIOS.entries()) {
    const semilla = join(base, `semilla-${i}.sqlite`);
    await sembrarLedger(esc.f, semilla, { raiz: DESPUES });
    const lados = {};
    for (const [lado, raiz] of [["antes", ANTES], ["despues", DESPUES]]) {
      const dir = join(base, `e${i}-${lado}`);
      mkdirSync(dir, { recursive: true });
      const rutas = { dir, db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json") };
      copyFileSync(semilla, rutas.db);
      const salidas = [];
      for (const paso of esc.pasos) {
        if (paso.antes) { await paso.antes(rutas); salidas.push(null); continue; }
        if (lado === "antes" && paso.enElAntes) declaradas.store += 1;
        salidas.push(await correr(raiz, lado === "antes" && paso.enElAntes ? paso.enElAntes : paso, rutas));
      }
      lados[lado] = { salidas, foto: foto(rutas), cat: await categorizacion(rutas) };
    }
    const problemas = [];
    esc.pasos.forEach((paso, k) => {
      const a = lados.antes.salidas[k], d = lados.despues.salidas[k];
      if (!a) return;
      pasos += 1;
      let dOut = d.stderr;
      if (paso.declarada === "json-en-la-lista" && d.stderr !== a.stderr) { dOut = sinLoNuevo(a.stderr, d.stderr, NUEVAS_EN_CATEGORIZAR); if (dOut === a.stderr) declaradas.json += 1; }
      let dStdout = d.stdout;
      if (paso.declarada === "lineas-en-el-uso" && d.stdout !== a.stdout) { dStdout = sinLoNuevo(a.stdout, d.stdout, LINEAS_NUEVAS_DEL_USO); if (dStdout === a.stdout) declaradas.uso += 1; }
      if (paso.declarada === "cuenta-en-local" && d.stderr !== a.stderr) { dOut = sinLoNuevo(a.stderr, d.stderr, NUEVAS_EN_LOCAL); if (dOut === a.stderr) declaradas.local += 1; }
      if (a.status !== d.status) problemas.push(`paso ${k + 1}: exit ${a.status} → ${d.status}`);
      if (soloLaVoz(a.stdout, dStdout)) declaradas.voz += 1;
      else if (a.stdout !== dStdout) problemas.push(`paso ${k + 1}: stdout distinto — ${primeraDiferencia(a.stdout, dStdout)}`);
      if (soloLaVoz(a.stderr, dOut)) declaradas.voz += 1;
      else if (a.stderr !== dOut) problemas.push(`paso ${k + 1}: stderr distinto — ${primeraDiferencia(a.stderr, dOut)}`);
    });
    for (const k of ["local", "store", "sesion"]) {
      const a = lados.antes.foto[k], d = lados.despues.foto[k];
      if (Boolean(a) !== Boolean(d)) { problemas.push(`${k}: ${a ? "existe" : "no existe"} → ${d ? "existe" : "no existe"}`); continue; }
      if (!a) continue;
      comparados[k] += 1;
      if (a.bytes !== d.bytes) problemas.push(`${k}: BYTES distintos — ${primeraDiferencia(a.bytes, d.bytes)}`);
      if (a.modo !== d.modo) {
        if (k === "store" && d.modo === "600") declaradas.modo += 1;
        else problemas.push(`${k}: modo ${a.modo} → ${d.modo}`);
      }
    }
    if (lados.antes.cat !== lados.despues.cat) problemas.push("la capa `categorizacion` del ledger quedó distinta");
    else if (lados.antes.cat && lados.antes.cat !== "[]") comparados.categorizacion += 1;
    if (problemas.length) { fallas += 1; console.log(`  ✖ ${esc.n}`); for (const p of problemas) console.log(`      ${p}`); }
    else console.log(`  ✔ ${esc.n} (${esc.pasos.filter((p) => !p.antes).length} paso(s))`);
  }
} finally {
  rmSync(base, { recursive: true, force: true });
}
console.log(`\n  ${ESCENARIOS.length} escenario(s) · ${pasos} invocación(es) comparada(s) · ${fallas} con diferencias`);
console.log(`  archivos del capitán comparados byte a byte: local ${comparados.local} · store ${comparados.store} · sesión ${comparados.sesion} · capa categorizacion no vacía: ${comparados.categorizacion}`);
console.log(`  diferencias DECLARADAS: store 0600 (antes umask) en ${declaradas.modo} escenario(s) · «--json»/«--aplicado» en la lista de banderas de categorizar: ${declaradas.json} · la voz (vos → tú): ${declaradas.voz} salida(s) · líneas nuevas en el uso de ops/categorias.sh: ${declaradas.uso} · «cuenta-propia» en las listas de categorizacion-local: ${declaradas.local} · probar/aplicar del atajo con TU store (el ANTES, por categorizar): ${declaradas.store}`);
process.exit(fallas ? 1 : 0);
