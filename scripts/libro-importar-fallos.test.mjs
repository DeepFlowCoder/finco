// Intent: an import of a shared book that stops halfway, or whose closing steps fail, tells the person the truth about their household:
// which one is active, what the safety copy did, what is left to clean, and never frees a lock it did not take or retires a household whose
// restore point is not verified. Invented households in temp folders; no real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { abrirZip } from "./lib/datos-zip.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { falloDatos } from "./lib/datos-hogar.mjs";
import { cambiarPuntero, leerPuntero } from "./lib/hogar-unidad.mjs";
import { openLedger, migrate } from "./lib/ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./lib/guardia-esquema.mjs";
import { claveDeRecurso, inventarioDeCandados, recursoDelHogar, tomarCandados } from "./lib/candado-escritura.mjs";
import { contextoDelHogar as contexto } from "./lib/libro-disco.mjs";
import { verificarPunto } from "./lib/restauracion-disco.mjs";
import { dirRetenidaDeInstalacion } from "./lib/volumen-estado.mjs";
import { AHORA, PDF, casa, casaConGasto, destinoVacio, filas, lecturasPorRuta, zipForjado } from "../tests/herramientas/libro-casa.mjs";

/** The exit listeners a run leaves behind: the ones that did not exist before it. */
const oyentesNuevos = (antes) => process.listeners("exit").filter((f) => !antes.includes(f));
/**
 * The receipt a safety copy closed, found where the journal says the previous household is (never by a name anywhere under the
 * installation) and in the safety copy's zip: both must hold the bytes the household had.
 */
const observarReciboCerrado = (raiz, sha, esperado) => {
  const prep = join(raiz, readdirSync(raiz).find((n) => n.startsWith(".finco-importar-")));
  const { anterior } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  assert.deepEqual(readFileSync(join(raiz, "hogares", anterior, "data/libro/recibos", `${sha}.pdf`)), esperado, "the previous household's receipt");
  const zips = readdirSync(join(raiz, "antes-de-importar")).filter((n) => n.endsWith(".zip"));
  assert.equal(zips.length, 1, "one safety copy");
  const z = abrirZip(join(raiz, "antes-de-importar", zips[0]));
  try {
    const entrada = z.entradas.find((e) => e.nombre.endsWith(`recibos/${sha}.pdf`));
    assert.ok(entrada, "the safety copy holds the closed receipt");
    assert.deepEqual(z.leer(entrada), esperado, "the safety copy's receipt");
  } finally { z.cerrar(); }
};
const delActo = (acto) => inventarioDeCandados().filter((c) => c.dueno?.autor?.acto === acto);

test("an import that failed after its safety copy closed a receipt keeps both effects in its answer and does not replace the household", async () => {
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  const otro = casaConGasto({ matar: true });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: a.dir });
  const librosAntes = filas(contexto(a.dir).rutaLibro);
  const ganchos = { alInstalar: () => writeFileSync(otro.parcial, Buffer.concat([PDF, Buffer.from("\n")])) };
  const e = await importarDatos({ origen: otro.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then(() => null, (x) => x);
  assert.ok(e, "the import was refused");
  assert.doesNotMatch(e.message, /No se cambió nada/, "the answer does not claim nothing changed");
  assert.match(e.message, /cerré 1 recibo/);
  assert.match(e.message, /copia de seguridad/);
  assert.equal(e.codigo, "datos-no-coincide", "finco's own category stays");
  const copias = readdirSync(a.dir, { recursive: true }).filter((n) => /antes-de-importar.*\.zip$/.test(n));
  assert.equal(copias.length, 1, "the safety copy is on disk");
  assert.deepEqual(readFileSync(join(contexto(a.dir).dirDatos, "libro/recibos", `${a.sha}.pdf`)), PDF, "the recovered receipt stays closed");
  assert.deepEqual(filas(contexto(a.dir).rutaLibro), librosAntes, "the household's book is the one it had");
});

test("a release that fails on one claim still lets go of the others and leaves the failed one to complete on the next call", () => {
  const dir = casa();
  const rutas = [join(dir, "uno"), join(dir, "dos")];
  const claves = rutas.map(claveDeRecurso);
  const candado = tomarCandados(rutas, { quien: "titular", dispositivo: "mac" });
  const tomados = () => inventarioDeCandados().filter((c) => claves.includes(c.clave)).map((c) => c.clave);
  assert.equal(tomados().length, 2);
  const real = fs.renameSync;
  let fallos = 0;
  fs.renameSync = (de, ...resto) => { if (fallos === 0 && String(de).includes(claves[1].slice(0, 16)) ) { fallos++; throw new Error("fallo simulado"); } return real(de, ...resto); };
  syncBuiltinESMExports();
  try { assert.throws(() => candado.liberar(), /fallo simulado/); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(fallos, 1);
  assert.equal(tomados().length, 1, "only the claim whose release failed is still taken");
  candado.liberar();
  assert.equal(tomados().length, 0, "the next call completes it by its token");
});

test("an import whose closing fails after the household is already the imported one says it is active and keeps the recovery point; one whose cleanup fails keeps its result", async () => {
  const origen = casaConGasto({ matar: true, concepto: "Importado inventado" });
  const a = casaConGasto();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: a.dir });
  const punteroAntes = leerPuntero(a.dir);
  const e = await importarDatos({ origen: origen.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  assert.match(e.message, /está activo/);
  assert.doesNotMatch(e.message, /No se cambió nada/);
  const activo = leerPuntero(a.dir);
  assert.notEqual(activo, punteroAntes, "the pointer names the imported household");
  assert.match(JSON.stringify(filas(contexto(a.dir).rutaLibro)), /Importado inventado/, "and the book it opens is the imported one");
  const diarios = readdirSync(a.dir, { recursive: true }).filter((r) => /\.finco-importar-[^/]*\/diario\.json$/.test(r));
  assert.equal(diarios.length, 1, "the recovery point keeps its journal");
  const puntoDe = join(a.dir, dirname(diarios[0]), "punto", "data");
  const ids = readdirSync(join(puntoDe, "restauracion"));
  assert.ok(ids.length > 0, "and the restore point it received");
  for (const id of ids) verificarPunto({ raizDatos: puntoDe, id });
  assert.equal(delActo("datos.importar").length, 0, "the import's own claims were released");

  const b = casaConGasto();
  const otro = casaConGasto();
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes(".finco-importar-")) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let r;
  try { r = await importarDatos({ origen: otro.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(r.ok, true);
  assert.equal(r.limpieza, false);
  assert.match(r.texto, /quedó algo temporal/);
  const r3 = await exportarDatos({ raiz: b.dir, destino: join(casa(), "b.zip"), ahora: AHORA });
  assert.equal(r3.ok, true, "the locks were released");
});

/** Runs `f` with the first release of `raiz`'s household claim failing: other claims taken inside it are not the one that fails. */
const conLiberacionFallida = async (raiz, f) => {
  const real = fs.renameSync, clave = claveDeRecurso(recursoDelHogar(raiz));
  let fallos = 0;
  fs.renameSync = (de, ...resto) => { if (fallos === 0 && String(de).includes(clave) && String(resto[0]).includes(".retirando-")) { fallos++; throw new Error("fallo simulado"); } return real(de, ...resto); };
  syncBuiltinESMExports();
  try { return await f(); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
};

test("an import whose lock release fails once says its cleanup is pending and leaves the exit hook to finish the release", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const antes = process.listeners("exit");
  const r = await conLiberacionFallida(b.dir, () => importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }));
  const nuevos = oyentesNuevos(antes);
  try {
    assert.equal(r.ok, true);
    assert.equal(r.limpieza, false);
    assert.match(r.texto, /sin limpiar/);
    assert.equal(nuevos.length, 1, "the exit hook stays armed while a claim is still taken");
    assert.ok(delActo("datos.importar").length > 0, "a claim of the import is still taken");
    nuevos[0]();
    assert.equal(delActo("datos.importar").length, 0, "the hook completes the release");
  } finally { for (const f of nuevos) process.removeListener("exit", f); }
});

test("an export that delivered its zip and then failed to release its locks keeps the zip, reports the locks pending and lets the exit hook finish", async () => {
  const a = casaConGasto({ unidad: true });
  const zip = join(casa(), "a.zip");
  const antes = process.listeners("exit");
  const r = await conLiberacionFallida(a.dir, () => exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }));
  const nuevos = oyentesNuevos(antes);
  try {
    assert.equal(r.ok, true);
    assert.equal(r.sinLiberar, true);
    assert.ok(existsSync(zip), "the delivered copy stays");
    assert.equal(nuevos.length, 1);
    assert.ok(delActo("datos.exportar").length > 0, "the export's claim is still taken until the hook runs");
    nuevos[0]();
    assert.equal(delActo("datos.exportar").length, 0);
  } finally { for (const f of nuevos) process.removeListener("exit", f); }
});

test("a release that failed deleting its own leftover retries only that leftover and never moves the claim that took the path since", () => {
  const ruta = join(casa(), "uno"), clave = claveDeRecurso(ruta), autor = { quien: "titular", dispositivo: "mac" };
  const candado = tomarCandados([ruta], autor);
  const real = fs.rmSync;
  const restos = [];
  fs.rmSync = (r, ...resto) => { if (String(r).includes(".retirando-")) { restos.push(String(r)); throw new Error("sin permiso"); } return real(r, ...resto); };
  syncBuiltinESMExports();
  try { assert.throws(() => candado.liberar(), /sin permiso/); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  const sucesor = tomarCandados([ruta], autor);
  try {
    const token = inventarioDeCandados().find((c) => c.clave === clave).dueno.token;
    candado.liberar();
    assert.equal(inventarioDeCandados().find((c) => c.clave === clave)?.dueno?.token, token, "the successor's claim is where it was");
    assert.equal(existsSync(restos[0]), false, "the leftover was deleted by the retry");
  } finally { sucesor.liberar(); }
});

test("a source folder's receipt that grows after it was inspected is refused at the bytes confirmed, before it fills the new household", async () => {
  const origen = casaConGasto();
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  const real = fs.renameSync;
  fs.renameSync = (de, ...resto) => { if (String(de).endsWith("diario.tmp")) writeFileSync(origen.final, Buffer.alloc(3 * 2 ** 20, 7)); return real(de, ...resto); };
  syncBuiltinESMExports();
  let e, lecturas;
  try {
    lecturas = await lecturasPorRuta(async () => { e = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); });
  } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-demasiado-grande");
  assert.ok((lecturas.get(origen.final) ?? 0) <= PDF.length, "no more than the confirmed size was read from it");
});

test("an import whose safety copy left a temporary folder behind says so in the result it returns", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const real = fs.rmSync;
  const propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let r;
  try { r = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(r.ok, true);
    assert.equal(r.limpieza, false);
    assert.match(r.texto, /sin limpiar/);
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("a file that appears in the source folder after its inspection is not copied, and the folder is refused", async () => {
  const origen = casaConGasto();
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  const nuevo = join(origen.ctx.dirDatos, "libro/recibos", `${"b".repeat(64)}.pdf`);
  const real = fs.renameSync;
  fs.renameSync = (de, ...resto) => { if (String(de).endsWith("diario.tmp")) writeFileSync(nuevo, Buffer.alloc(3 * 2 ** 20, 7)); return real(de, ...resto); };
  syncBuiltinESMExports();
  let e, lecturas;
  try {
    lecturas = await lecturasPorRuta(async () => { e = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); });
  } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "carpeta-no-coincide");
  assert.equal(lecturas.get(nuevo) ?? 0, 0, "none of it was read");
});

test("a receipt staged for the install is private whatever mode its source gives it and whatever the process mask is", async () => {
  const modoEnLaGeneracion = (destino) => {
    const ruta = readdirSync(join(destino, "hogares"), { recursive: true }).find((r) => /data\/libro\/recibos\/[0-9a-f]{64}\.pdf$/.test(r));
    return statSync(join(destino, "hogares", ruta)).mode & 0o777;
  };
  const importar = async (origen, mascaraDeProceso) => {
    const destino = destinoVacio();
    const vista = inspeccionarOrigen({ origen, raiz: destino });
    let modo;
    const mascara = process.umask(mascaraDeProceso);
    try { await importarDatos({ origen, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alInstalar: () => { modo = modoEnLaGeneracion(destino); } } }); } finally { process.umask(mascara); }
    return modo;
  };
  const carpeta = casaConGasto();
  chmodSync(carpeta.final, 0o644);
  // `alInstalar` sees each file once copied, before the install step's own chmod: it observes the mode after staging, not the first write.
  // Under mask 022 a zip extraction that asked 0644 would show 0644 here (production asks 0600), so the zip case can fail;
  // a mask of 077 would hide a 0644 creation from a folder copy, so that case is judged by the mode after staging only.
  assert.equal(await importar(carpeta.dir, 0o077), 0o600, "a folder source's receipt");
  assert.equal(statSync(carpeta.final).mode & 0o777, 0o644, "the source keeps its mode");
  const zip = await zipForjado((es) => es.map((e) => (/recibos\/[0-9a-f]{64}\.pdf$/.test(e.nombre) ? { ...e, modo: (e.modo & ~0o777) | 0o644 } : e)));
  assert.equal(await importar(zip, 0o022), 0o600, "a zip source's receipt");
});

test("a pointer that is gone, unreadable or names a household the journal does not know keeps both households and the journal", async () => {
  const cambios = {
    "gone": (hacia) => rmSync(hacia, { force: true }),
    "unreadable": (hacia) => writeFileSync(hacia, "no es un identificador\n"),
    "unknown": (hacia) => writeFileSync(hacia, "11111111-1111-4111-8111-111111111111\n"),
  };
  for (const [nombre, dejar] of Object.entries(cambios)) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const a = casaConGasto({ unidad: true });
    renameSync(a.final, a.parcial);
    const vista = inspeccionarOrigen({ origen: origen.dir, raiz: a.dir });
    const renombrar = (_de, hacia) => { dejar(hacia); throw new Error("falla simulada"); };
    const e = await importarDatos({ origen: origen.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { renombrar } }).then(() => null, (x) => x);
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", nombre);
    assert.doesNotMatch(e.message, /No se cambió nada|no se reemplazó|está activo/, nombre);
    assert.equal(readdirSync(join(a.dir, "hogares")).length, 2, `${nombre}: the previous generation and the prepared one both stay`);
    const prep = join(a.dir, readdirSync(a.dir).find((n) => n.startsWith(".finco-importar-")));
    const diario = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
    assert.deepEqual([diario.anterior, diario.nueva].sort(), readdirSync(join(a.dir, "hogares")).sort(), `${nombre}: the journal names the two households that stay`);
    const puntos = readdirSync(join(prep, "punto/data/restauracion"));
    observarReciboCerrado(a.dir, a.sha, PDF);
    assert.equal(puntos.length, 1, `${nombre}: the restore point stays`);
    for (const id of puntos) verificarPunto({ raizDatos: join(prep, "punto/data"), id });
  }
});

test("a failed import says what the safety copy did together with the household's state, and a cleanup failure after an error without a category of its own", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  assert.match(e.message, /está activo/);
  assert.match(e.message, /copia de seguridad/, "the saved copy is still said");

  const c = destinoVacio(), otro = casaConGasto();
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: c });
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes(".finco-importar-")) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let f;
  try { f = await importarDatos({ origen: otro.dir, raiz: c, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello, ganchos: { alInstalar: () => { throw new Error("falla simulada"); } } }).then(() => null, (x) => x); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(f?.codigo, "datos-importacion-interrumpida");
  assert.match(f.message, /sin limpiar/);
  assert.doesNotMatch(f.message, /No se cambió nada/);
});

test("a source folder that can be read but not written is imported, and its own pointer file does not enter the new household", async () => {
  const origen = casaConGasto();
  const recibos = join(origen.ctx.dirDatos, "libro/recibos");
  writeFileSync(join(origen.dir, "hogar-actual"), "11111111-1111-4111-8111-111111111111\n");
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  chmodSync(recibos, 0o555);
  let r, generacion;
  try {
    r = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then((x) => x, (x) => x);
    generacion = join(destino, "hogares", leerPuntero(destino));
  } finally { chmodSync(recibos, 0o755); }
  chmodSync(join(generacion, "data/libro/recibos"), 0o755);
  assert.equal(r.ok, true, r.message);
  assert.equal(existsSync(join(generacion, "hogar-actual")), false, "the source's pointer is not a file of the household");
  assert.equal(existsSync(join(generacion, "data/libro/recibos", `${origen.sha}.pdf`)), true);
});

test("a safety copy that fails with a system error while its temporary folder cannot be removed says so, and the import was interrupted", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const real = fs.rmSync, propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try { e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { respaldo: { libro: () => { throw new Error("falla simulada"); } } } }).then(() => null, (x) => x); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(e?.codigo, "datos-importacion-interrumpida");
    assert.match(e.message, /sin limpiar/);
    assert.doesNotMatch(e.message, /No se cambió nada/);
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("an import that is already active when it fails says the receipt its safety copy closed belongs to the previous household", async () => {
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  const origen = casaConGasto({ recibo: Buffer.concat([PDF, Buffer.from("\n")]) });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: a.dir });
  const e = await importarDatos({ origen: origen.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  assert.match(e.message, /está activo/);
  assert.match(e.message, /cerré 1 recibo\(s\) del libro compartido del hogar anterior/);
  assert.doesNotMatch(e.message, /del hogar actual/);
  assert.match(e.message, /Conservé el punto recibido y su diario/);
  observarReciboCerrado(a.dir, a.sha, PDF);
});

test("a restore point that fails its check after it moved keeps the previous household, now and when the import is finished again", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const real = fs.renameSync;
  fs.renameSync = (de, hacia, ...resto) => {
    const r = real(de, hacia, ...resto);
    if (String(de).includes(".finco-importar-") && !String(hacia).includes(".finco-importar-") && /restauracion\/[^/]+$/.test(String(hacia))) {
      const archivo = readdirSync(hacia, { recursive: true }).find((n) => statSync(join(hacia, n)).isFile());
      writeFileSync(join(hacia, archivo), "dañado");
    }
    return r;
  };
  syncBuiltinESMExports();
  let e;
  try { e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.equal(readdirSync(join(b.dir, "hogares")).length, 2, "both households stay");
  const otra = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x);
  assert.match(otra?.message ?? "", /quedó a medias/, "finishing it again refuses while the point does not verify");
  assert.equal(readdirSync(join(b.dir, "hogares")).length, 2, "the previous household is not retired on a point that was not verified");
});

test("a safety copy that fails with its own code while its temporary folder stays says the leftover once, keeps the code and does not replace the household", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const punteroAntes = leerPuntero(b.dir);
  const real = fs.rmSync, propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try { e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { respaldo: { libro: () => { throw falloDatos("datos-libro-ocupado", "El libro está ocupado. No se cambió nada."); } } } }).then(() => null, (x) => x); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(e?.codigo, "datos-libro-ocupado", "the exporter's own code stays");
    assert.equal((e.message.match(/sin limpiar/g) ?? []).length, 1, "the leftover is said once");
    assert.doesNotMatch(e.message, /No se cambió nada/, "and nothing says that nothing changed next to it");
    assert.doesNotMatch(e.message, /exportaci/i, "the person is not told to repeat an export");
    assert.ok(propios.length > 0 && propios.every((p) => existsSync(p)), "the temporary folder the answer speaks of is really on the disk");
    assert.equal(leerPuntero(b.dir), punteroAntes, "the household was not replaced");
    assert.equal(hogaresDe(b.dir).length, 1, "and no second household was left");
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("a book that changed during the safety copy and a temporary folder that stays are one answer: repeat the import, with the leftover said once and found on the disk", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const real = fs.rmSync, propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try { e = await importar(origen, b.dir, vista, { respaldo: { libro: () => { throw falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export."); } } }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(e?.codigo, "datos-cambio-en-curso");
    assert.match(e.message, /Repite la importación/);
    assert.equal((e.message.match(/sin limpiar/g) ?? []).length, 1, "the leftover is said once");
    assert.doesNotMatch(e.message, /export/i);
    assert.ok(propios.length > 0 && propios.every((p) => existsSync(p)), "the leftover is really on the disk");
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("a restore point that is gone before the import closes keeps the previous household: the journal names the point that was really made", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  let hechos, enElDiario;
  const ganchos = { alCambiar: (paso) => {
    if (paso !== "antes-del-puntero") return;
    const prep = join(b.dir, readdirSync(b.dir).find((n) => n.startsWith(".finco-importar-")));
    // What disappears is what the folder really holds, listed here and not read from the journal that is judged.
    hechos = readdirSync(join(prep, "punto/data/restauracion"));
    enElDiario = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8")).punto;
    for (const id of hechos) rmSync(join(prep, "punto/data/restauracion", id), { recursive: true, force: true });
  } };
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then(() => null, (x) => x);
  assert.equal(hechos?.length, 1, "the import made one point");
  assert.deepEqual([enElDiario], hechos, "and the journal named it before the household was activated");
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.equal(e.message, "El hogar importado está activo. Además: guardé una copia de seguridad. No pude comprobar el punto de restauración recibido. Conservé el diario de la importación; no lo borres.", "an unverified point is not presented as received, and only the journal is said to be kept");
  assert.equal(readdirSync(join(b.dir, "hogares")).length, 2, "the previous household is not retired on an empty listing");
  const otra = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x);
  assert.match(otra?.message ?? "", /quedó a medias/);
  assert.doesNotMatch(otra.message, /punto/, "finishing it again promises no point either");
  assert.equal(readdirSync(join(b.dir, "hogares")).length, 2, "nor when the import is finished again");
});

test("a point that is gone when the closing fails earlier is not promised as kept", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const ganchos = { alCambiar: (paso) => {
    if (paso !== "puntero") return;
    const prep = join(b.dir, readdirSync(b.dir).find((n) => n.startsWith(".finco-importar-")));
    for (const id of readdirSync(join(prep, "punto/data/restauracion"))) rmSync(join(prep, "punto/data/restauracion", id), { recursive: true, force: true });
    throw new Error("falla simulada");
  } };
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.equal(e.message, "El hogar importado está activo, pero no pude terminar de cerrar la importación. Además: guardé una copia de seguridad. No pude comprobar el punto de restauración recibido. Conservé el diario de la importación; no lo borres.");
});

test("a journal written before it named the point is finished when the point is still in the import's folder, and the previous household goes", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  const prep = join(b.dir, readdirSync(b.dir).find((n) => n.startsWith(".finco-importar-")));
  const diario = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  const { punto, ...antiguo } = diario;
  writeFileSync(join(prep, "diario.json"), `${JSON.stringify(antiguo)}\n`);
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const r = await importarDatos({ origen: otro.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello }).then((x) => x, (x) => x);
  assert.equal(r.ok, true, r.message);
  assert.equal(existsSync(join(b.dir, "hogares", diario.anterior)), false, "the household before the recovered import was retired");
  assert.equal(existsSync(prep), false, "and the recovered import's folder is gone");
  assert.ok(readdirSync(b.dir, { recursive: true }).some((n) => !n.includes(".finco-importar-") && n.endsWith(`restauracion/${punto}`)), "the point reached the installation's restore points");
});

test("an inactive generation with read-only folders is removed when the next import retires it", async () => {
  const primero = casaConGasto({ concepto: "Primero inventado" });
  const recibos = join(primero.ctx.dirDatos, "libro/recibos");
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: primero.dir, raiz: b.dir });
  chmodSync(recibos, 0o555);
  try { await importarDatos({ origen: primero.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }); } finally { chmodSync(recibos, 0o755); }
  const generacion = leerPuntero(b.dir);
  assert.equal(statSync(join(b.dir, "hogares", generacion, "data/libro/recibos")).mode & 0o222, 0, "the generation holds a read-only folder");
  const otro = casaConGasto({ concepto: "Segundo inventado" });
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const r = await importarDatos({ origen: otro.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello }).then((x) => x, (x) => x);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.limpieza, true, "nothing was left to clean");
  assert.equal(existsSync(join(b.dir, "hogares", generacion)), false, "the previous generation is gone");
});

test("a safety copy refused because the book changed tells the person to repeat the import, not the export", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { respaldo: { libro: () => { throw falloDatos("datos-cambio-en-curso", "Tu libro cambió mientras se exportaba: repite el export."); } } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-cambio-en-curso");
  assert.match(e.message, /Repite la importación/);
  assert.doesNotMatch(e.message, /export/i);
});

test("a refusal followed by a cleanup that fails is one answer: its leftover is said once and nothing says that nothing changed", async () => {
  const origen = casaConGasto();
  const c = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: c });
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes(".finco-importar-")) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try { e = await importarDatos({ origen: origen.dir, raiz: c, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alInstalar: () => { throw falloDatos("datos-no-coincide", "La copia no quedó igual al origen: no la uso. No se cambió nada."); } } }).then(() => null, (x) => x); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-no-coincide", "the refusal's own code stays");
  assert.equal((e.message.match(/sin limpiar/g) ?? []).length, 1);
  assert.doesNotMatch(e.message, /No se cambió nada/);
  assert.ok(existsSync(prepDe(c)), "the import's folder is really left on the disk");
  assert.deepEqual(hogaresDe(c), [leerPuntero(c)], "the only household is the one that stayed active");
});

test("a source folder whose data folders are all read-only is imported with its pending receipt, and the household takes those modes only after the last write", async () => {
  const origen = casaConGasto({ matar: true });
  const carpetas = ["data", "data/libro", "data/libro/recibos"].map((c) => join(origen.dir, c));
  const modosDelOrigen = carpetas.map((c) => statSync(c).mode & 0o777);
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  for (const c of [...carpetas].reverse()) chmodSync(c, 0o555);
  let r, generacion;
  try {
    r = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then((x) => x, (x) => x);
    generacion = join(destino, "hogares", leerPuntero(destino));
    assert.equal(r.ok, true, r.message);
    assert.equal(statSync(join(origen.dir, "data")).mode & 0o777, 0o555, "the source is as it was");
    assert.equal(existsSync(join(generacion, "data/libro/recibos", `${origen.sha}.pdf`)), true, "the pending receipt was closed in the household");
    assert.equal(existsSync(join(generacion, "data/ultima-importacion.json")), true, "the import's record was written under the read-only folders");
    assert.equal(statSync(join(generacion, "data/libro/recibos")).mode & 0o222, 0, "and the household's folder ends read-only, as the source had it");
  } finally {
    carpetas.forEach((c, i) => chmodSync(c, modosDelOrigen[i]));
    if (generacion) for (const c of ["data", "data/libro", "data/libro/recibos"]) chmodSync(join(generacion, c), 0o755);
  }
});

const hogaresDe = (raiz) => readdirSync(join(raiz, "hogares"));
const prepDe = (raiz) => join(raiz, readdirSync(raiz).find((n) => n.startsWith(".finco-importar-")));
// A process that died while the import was failing leaves its generation as it was: the cleanup that would have removed it cannot run.
const sinLimpiarGeneraciones = async (hacer) => {
  const reales = { rm: fs.rmSync, chmod: fs.chmodSync };
  let activo = false;
  const bloquea = (f) => (ruta, ...resto) => { if (activo && String(ruta).includes("/hogares/")) throw new Error("sin permiso"); return f(ruta, ...resto); };
  fs.rmSync = bloquea(reales.rm); fs.chmodSync = bloquea(reales.chmod);
  syncBuiltinESMExports();
  try { return await hacer(() => { activo = true; }); } finally { Object.assign(fs, { rmSync: reales.rm, chmodSync: reales.chmod }); syncBuiltinESMExports(); }
};
const importar = (origen, raiz, vista, ganchos) => importarDatos({ origen: origen.dir, raiz, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then((x) => x, (x) => x);

test("a source folder whose data folders are read-only, abandoned before it is activated, is taken away by the next import without anyone changing its modes", async () => {
  const origen = casaConGasto({ matar: true });
  const carpetas = ["data", "data/libro", "data/libro/recibos"].map((c) => join(origen.dir, c));
  const modosDelOrigen = carpetas.map((c) => statSync(c).mode & 0o777);
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  for (const c of [...carpetas].reverse()) chmodSync(c, 0o555);
  let abandonada;
  try {
    const e = await sinLimpiarGeneraciones((bloquear) => importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "antes-del-puntero") { bloquear(); throw new Error("falla simulada"); } } }));
    assert.ok(e instanceof Error, "the import stopped before the pointer changed");
    assert.equal(leerPuntero(b.dir), anterior);
    abandonada = hogaresDe(b.dir).find((n) => n !== anterior);
    assert.equal(statSync(join(b.dir, "hogares", abandonada, "data/libro/recibos")).mode & 0o222, 0, "the abandoned generation holds read-only folders");
    const otro = casaConGasto({ concepto: "Otro inventado" });
    const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
    assert.equal(r.ok, true, r.message);
    assert.equal(existsSync(join(b.dir, "hogares", abandonada)), false, "the abandoned generation is gone");
  } finally { carpetas.forEach((c, i) => chmodSync(c, modosDelOrigen[i])); }
});

test("a journal that does not name the point cannot tell an absent point from one already moved: both households stay, before and after the point moved", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const e = await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  const prep = prepDe(b.dir);
  const { punto, ...antiguo } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  writeFileSync(join(prep, "diario.json"), `${JSON.stringify(antiguo)}\n`);
  // Before: the import's whole point folder is gone and nothing says whether it was ever there.
  const guardado = join(b.dir, "punto-guardado");
  renameSync(join(prep, "punto"), guardado);
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const antes = await importar(otro, b.dir, vista2);
  assert.match(antes?.message ?? "", /quedó a medias/);
  assert.equal(hogaresDe(b.dir).length, 2, "both households stay");
  assert.ok(existsSync(join(prep, "diario.json")), "and so does the journal");
  // After: the point is already at the installation's restore points, as a closing that died after moving it leaves it.
  const destino = join(dirRetenidaDeInstalacion(b.dir, "restauracion"), "restauracion");
  mkdirSync(destino, { recursive: true });
  renameSync(join(guardado, "data/restauracion", punto), join(destino, punto));
  assert.ok(readdirSync(join(destino, punto), { recursive: true }).length > 0, "the point sits, with its files, where the installation keeps its restore points");
  const despues = await importar(otro, b.dir, vista2);
  assert.match(despues?.message ?? "", /quedó a medias/);
  assert.equal(hogaresDe(b.dir).length, 2, "both households stay after the point moved too");
});

test("a journal that does not name the point is finished by writing the one it finds to the journal before moving it", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const diario = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  const { punto, ...antiguo } = diario;
  writeFileSync(join(prep, "diario.json"), `${JSON.stringify(antiguo)}\n`);
  const real = fs.renameSync;
  let anotadoAlMover;
  fs.renameSync = (de, hacia, ...resto) => {
    if (String(de).includes(`restauracion/${punto}`)) anotadoAlMover = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8")).punto;
    return real(de, hacia, ...resto);
  };
  syncBuiltinESMExports();
  let r;
  try {
    const otro = casaConGasto({ concepto: "Otro inventado" });
    r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(r.ok, true, r.message);
  assert.equal(anotadoAlMover, punto, "the journal already named the point when it moved");
});

test("a generation that is a link is never followed when a closing retires it, and the journal stays", async () => {
  for (const cual of ["la nueva", "la anterior"]) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const b = casaConGasto({ unidad: true });
    const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
    const anterior = leerPuntero(b.dir);
    const paso = cual === "la nueva" ? "antes-del-puntero" : "puntero";
    await sinLimpiarGeneraciones((bloquear) => importar(origen, b.dir, vista, { alCambiar: (p) => { if (p === paso) { bloquear(); throw new Error("falla simulada"); } } }));
    const sobra = cual === "la nueva" ? hogaresDe(b.dir).find((n) => n !== anterior) : anterior;
    const fuera = join(b.dir, "fuera-de-finco");
    mkdirSync(join(fuera, "interior"), { recursive: true });
    writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
    chmodSync(join(fuera, "interior"), 0o555);
    chmodSync(fuera, 0o555);
    const ruta = join(b.dir, "hogares", sobra);
    renameSync(ruta, join(b.dir, `${sobra}-guardada`));
    fs.symlinkSync(fuera, ruta);
    const otro = casaConGasto({ concepto: "Otro inventado" });
    const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
    assert.match(r?.message ?? "", /quedó a medias/, cual);
    assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco", `${cual}: what the link leads to is untouched`);
    assert.deepEqual([statSync(fuera).mode & 0o777, statSync(join(fuera, "interior")).mode & 0o777], [0o555, 0o555], `${cual}: and so are its modes`);
    chmodSync(fuera, 0o755); chmodSync(join(fuera, "interior"), 0o755);
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), `${cual}: the journal stays`);
  }
});

test("the journal reaches the disk before the pointer changes, and a failure while flushing it leaves the previous household", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const reales = { open: fs.openSync, fsync: fs.fsyncSync, rename: fs.renameSync };
  const caminos = new Map(), orden = [];
  let fallarEnLaCarpeta = false;
  fs.openSync = (ruta, ...resto) => { const fd = reales.open(ruta, ...resto); caminos.set(fd, String(ruta)); return fd; };
  fs.fsyncSync = (fd) => {
    const ruta = caminos.get(fd) ?? "";
    if (/\.finco-importar-[^/]*\/diario\.tmp$/.test(ruta)) orden.push("diario.tmp");
    else if (/\.finco-importar-[^/]*$/.test(ruta)) { orden.push("carpeta"); if (fallarEnLaCarpeta) throw new Error("fsync simulado"); }
    return reales.fsync(fd);
  };
  fs.renameSync = (de, hacia, ...resto) => { if (/diario\.json$/.test(String(hacia))) orden.push("diario.json"); return reales.rename(de, hacia, ...resto); };
  syncBuiltinESMExports();
  try {
    const renombrar = (de, hacia) => { orden.push("puntero"); return reales.rename(de, hacia); };
    const r = await importar(origen, b.dir, vista, { renombrar });
    assert.equal(r.ok, true, r.message);
    const ultimo = orden.lastIndexOf("puntero");
    assert.deepEqual(orden.slice(ultimo - 3, ultimo + 1), ["diario.tmp", "diario.json", "carpeta", "puntero"], "the last journal is flushed, renamed and its folder flushed before the pointer");

    const c = casaConGasto({ unidad: true });
    const punteroC = leerPuntero(c.dir);
    orden.length = 0;
    fallarEnLaCarpeta = true;
    const falla = await importar(origen, c.dir, inspeccionarOrigen({ origen: origen.dir, raiz: c.dir }), { renombrar });
    assert.ok(falla instanceof Error && falla.ok !== true, "the import fails");
    assert.equal(orden.includes("puntero"), false, "the pointer is never touched after the flush failed");
    assert.equal(leerPuntero(c.dir), punteroC, "the previous household stays");
  } finally { Object.assign(fs, { openSync: reales.open, fsyncSync: reales.fsync, renameSync: reales.rename }); syncBuiltinESMExports(); }
  assert.notEqual(anterior, undefined);
});

test("a generation swapped for a link while an import is aborting is not followed by the immediate cleanup either", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(join(fuera, "interior"), { recursive: true });
  writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
  chmodSync(join(fuera, "interior"), 0o555);
  chmodSync(fuera, 0o555);
  try {
    const e = await importar(origen, b.dir, vista, { alCambiar: (paso) => {
      if (paso !== "antes-del-puntero") return;
      const nueva = hogaresDe(b.dir).find((n) => n !== anterior);
      renameSync(join(b.dir, "hogares", nueva), join(b.dir, `${nueva}-guardada`));
      fs.symlinkSync(fuera, join(b.dir, "hogares", nueva));
      throw new Error("falla simulada");
    } });
    assert.ok(e instanceof Error);
    assert.deepEqual([statSync(fuera).mode & 0o777, statSync(join(fuera, "interior")).mode & 0o777], [0o555, 0o555], "the modes of what the link leads to are untouched");
    assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco");
    assert.equal(leerPuntero(b.dir), anterior, "the household in force is the previous one");
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal stays");
  } finally { chmodSync(fuera, 0o755); chmodSync(join(fuera, "interior"), 0o755); }
});

test("a journal without the point finishes when the source really brought no ledger, even after finco opened it with an empty one; a record that is not the import's own, or a ledger merely missing, keeps both households", async () => {
  // Each case: what the new generation holds when the old journal is found.
  const casos = [
    { nombre: "origin without ledger, finco later created an empty one", sinLibro: true, vacio: true, retira: true },
    { nombre: "origin without ledger, nothing created since", sinLibro: true, retira: true },
    { nombre: "origin with a ledger that is not found any more", sinLibro: false, retira: false },
    { nombre: "origin without ledger but a record that is a link", sinLibro: true, enlace: true, retira: false },
    { nombre: "origin without ledger but a record of another shape", sinLibro: true, forma: true, retira: false },
  ];
  for (const c of casos) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    // A source that is a plain Finanzas household with no ledger at all.
    if (c.sinLibro) {
      for (const r of ["data/base_datos", "data/libro"]) rmSync(join(origen.dir, r), { recursive: true, force: true });
      writeFileSync(join(origen.dir, "config/tipo-hogar.json"), `${JSON.stringify({ tipo: "finanzas" })}\n`);
      mkdirSync(join(origen.dir, "data/documentos"), { recursive: true });
      writeFileSync(join(origen.dir, "data/documentos/nota.json"), "{}\n");
    }
    const b = casaConGasto({ unidad: true });
    const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
    const anterior = leerPuntero(b.dir);
    await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
    const prep = prepDe(b.dir);
    const diario = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
    const { punto, ...antiguo } = diario;
    writeFileSync(join(prep, "diario.json"), `${JSON.stringify(antiguo)}\n`);
    rmSync(join(prep, "punto"), { recursive: true, force: true });
    const generacion = join(b.dir, "hogares", diario.nueva);
    const ruta = join(generacion, "data/ultima-importacion.json");
    rmSync(join(generacion, "data/base_datos"), { recursive: true, force: true });
    if (c.vacio) { mkdirSync(join(generacion, "data/base_datos"), { recursive: true }); const db = openLedger(join(generacion, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close(); }
    if (c.enlace) { const real = join(b.dir, "registro-ajeno.json"); writeFileSync(real, readFileSync(ruta)); rmSync(ruta); fs.symlinkSync(real, ruta); }
    if (c.forma) writeFileSync(ruta, JSON.stringify({ falta: ["El origen no trae un libro: finco abre con uno vacío."] }));
    if (!c.sinLibro) { const r = JSON.parse(readFileSync(ruta, "utf8")); assert.ok(!r.falta.some((x) => /no trae un libro/.test(x)), "the import's own record says the source had a ledger"); }
    else if (!c.forma && !c.enlace) assert.ok(JSON.parse(readFileSync(ruta, "utf8")).falta.some((x) => /no trae un libro/.test(x)), "the import itself wrote that the source had no ledger");
    const otro = casaConGasto({ concepto: "Otro inventado" });
    const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
    if (c.retira) assert.equal(existsSync(join(b.dir, "hogares", anterior)), false, `${c.nombre}: the record of the import is evidence that no point was made`);
    else {
      assert.match(r?.message ?? "", /quedó a medias/, c.nombre);
      assert.ok(existsSync(join(b.dir, "hogares", anterior)) && existsSync(generacion), `${c.nombre}: both households stay`);
    }
  }
});

test("a legacy journal's only candidate is verified before it is written as the point: a plain file under that name keeps both households and leaves the journal as it was", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const { punto, ...antiguo } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  const texto = `${JSON.stringify(antiguo)}\n`;
  writeFileSync(join(prep, "diario.json"), texto);
  const carpeta = join(prep, "punto", "data", "restauracion");
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "no-es-un-punto"), "x");
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.match(r?.message ?? "", /quedó a medias/);
  assert.equal(readFileSync(join(prep, "diario.json"), "utf8"), texto, "no invented id was written to the journal");
  assert.ok(existsSync(join(b.dir, "hogares", anterior)) && existsSync(join(b.dir, "hogares", antiguo.nueva)), "both households stay");
});

test("a restore point is not moved through a link at the installation's restore points, and both households stay", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(fuera);
  const retenida = join(dirRetenidaDeInstalacion(b.dir, "restauracion"), "restauracion");
  const e = await importar(origen, b.dir, vista, { alCambiar: (paso) => {
    if (paso !== "puntero") return;
    rmSync(retenida, { recursive: true, force: true });
    fs.symlinkSync(fuera, retenida);
  } });
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.deepEqual(readdirSync(fuera), [], "nothing left the installation through the link");
  assert.ok(existsSync(join(b.dir, "hogares", anterior)), "the previous household stays");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal");
});

test("an earlier import that is closed but whose folder cannot be removed says so apart, and this import does not start", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta) === prep) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try {
    const otro = casaConGasto({ concepto: "Otro inventado" });
    e = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-limpieza-pendiente", e?.message);
  assert.match(e.message, /Terminé una importación anterior: el hogar importado está activo, pero no pude borrar/);
  assert.doesNotMatch(e.message, /No se cambió nada/);
  assert.equal(existsSync(join(b.dir, "hogares", anterior)), false, "the earlier closing did retire the previous household");
  assert.ok(existsSync(prep), "the leftover is on the disk");
});

test("an earlier import that was undone, whose folder cannot be removed, is not announced as completed: the previous household stays in force", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  await sinLimpiarGeneraciones((bloquear) => importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "antes-del-puntero") { bloquear(); throw new Error("falla simulada"); } } }));
  const prep = prepDe(b.dir);
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta) === prep) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try {
    const otro = casaConGasto({ concepto: "Otro inventado" });
    e = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-limpieza-pendiente", e?.message);
  assert.match(e.message, /Deshice una importación anterior que no llegó a activarse: tu hogar sigue como estaba, pero no pude borrar/);
  assert.doesNotMatch(e.message, /Terminé|está activo|No se cambió nada/);
  assert.equal(leerPuntero(b.dir), anterior);
  assert.deepEqual(hogaresDe(b.dir), [anterior], "the undone generation went and this import did not start");
});

test("an import that aborts while the pointer names neither household keeps both households and the journal, as the retry does", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const ajena = "11111111-1111-4111-8111-111111111111";
  const e = await importar(origen, b.dir, vista, { alCambiar: (paso) => {
    if (paso !== "antes-del-puntero") return;
    cambiarPuntero(b.dir, ajena);
    throw new Error("falla simulada");
  } });
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.match(e.message, /No pude confirmar qué hogar quedó activo/);
  assert.doesNotMatch(e.message, /No se cambió nada|no se reemplazó/);
  assert.equal(leerPuntero(b.dir), ajena);
  const diario = JSON.parse(readFileSync(join(prepDe(b.dir), "diario.json"), "utf8"));
  assert.ok(hogaresDe(b.dir).includes(anterior) && hogaresDe(b.dir).includes(diario.nueva), "both generations stay");
});

// FINC-384's cierre-unico choice: one outcome per import decides retiring, the journal and the reply together.
test("each way an import ends is one outcome: what is retired, what is left of the journal and what is said agree", async () => {
  const importarCon = async (paso, antesDeSeguir) => {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const b = casaConGasto({ unidad: true });
    const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
    const anterior = leerPuntero(b.dir);
    const e = await importar(origen, b.dir, vista, { alCambiar: (p) => { if (p === paso) { antesDeSeguir?.(b.dir); throw new Error("falla simulada"); } } });
    return { b, anterior, e };
  };
  const hogares = (b) => hogaresDe(b.dir).sort();
  const enPrep = (b) => readdirSync(b.dir).some((n) => n.startsWith(".finco-importar-"));

  // deshecha: the pointer never left the previous household.
  const d = await importarCon("antes-del-puntero");
  assert.deepEqual(hogares(d.b), [d.anterior]);
  assert.equal(enPrep(d.b), false, "undone: nothing of the import is left");
  assert.match(d.e.message, /no se reemplazó/);

  // incierta, imported household in force: the next import closes it; both stay and it is said.
  const h = await importarCon("puntero");
  assert.equal(hogares(h.b).length, 2);
  assert.ok(enPrep(h.b));
  assert.match(h.e.message, /está activo/);

  // incierta, the point does not verify where it sits: it is not moved, nothing is retired, and the answer says it was not verified.
  const p = await importarCon("puntero");
  const prep = prepDe(p.b.dir);
  const { punto } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  rmSync(join(prep, "punto", "data", "restauracion", punto, "contenido"), { recursive: true, force: true });
  rmSync(join(prep, "punto", "data", "restauracion", punto, "ledger.sqlite"), { force: true });
  assert.throws(() => verificarPunto({ raizDatos: join(prep, "punto", "data"), id: punto }), "the point is spoiled");
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const e = await importar(otro, p.b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: p.b.dir }));
  assert.match(e?.message ?? "", /quedó a medias/);
  assert.equal(hogares(p.b).length, 2, "both households stay");
  assert.ok(existsSync(join(prep, "punto", "data", "restauracion", punto)), "the point did not leave the import's folder");
  assert.equal(existsSync(join(dirRetenidaDeInstalacion(p.b.dir, "restauracion"), "restauracion", punto)), false, "and did not reach the restore points");
});
