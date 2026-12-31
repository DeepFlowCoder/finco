// Intent: an import ends in one typed outcome (done, undone, uncertain) and what stays of the journal, which household is in force, what is said and
// whether the import succeeded all read that outcome. Invented households in temp folders; no real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { juzgarCierre, leerDiario } from "./lib/datos-importar-cierre.mjs";
import { inventarioDeCandados } from "./lib/candado-escritura.mjs";
import { ARCHIVO_PUNTERO, cambiarPuntero, leerPuntero } from "./lib/hogar-unidad.mjs";
import { verificarPunto } from "./lib/restauracion-disco.mjs";
import { dirRetenidaDeInstalacion } from "./lib/volumen-estado.mjs";
import { conLiberacionFallida, hogaresDe, importar, prepDe } from "../tests/herramientas/importar-fallos.mjs";
import { casaConGasto } from "../tests/herramientas/libro-casa.mjs";

test("each way an import ends is one outcome: what is left of the journal, which household is in force and what is said agree", async () => {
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
  assert.equal(hogares(d.b).length, 2, "undone: the generation that was built stays for the person to delete; finco deletes none");
  assert.ok(hogares(d.b).includes(d.anterior));
  assert.equal(enPrep(d.b), false, "undone: nothing of the import is left");
  assert.match(d.e.message, /no se reemplazó/);

  // incierta, imported household in force: the next import closes it; both stay and it is said.
  const h = await importarCon("puntero");
  assert.equal(hogares(h.b).length, 2);
  assert.ok(enPrep(h.b));
  assert.match(h.e.message, /está activo/);

  // incierta, the point does not verify where it sits: it is not moved, no household is touched, and the answer says it was not verified.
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

test("an import whose pointer is the previous household when it closes is not announced as imported", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const r = await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") cambiarPuntero(b.dir, anterior); } });
  assert.notEqual(r?.ok, true, "nothing was imported");
  assert.equal(r?.codigo, "datos-cambio-fallido", r?.message);
  assert.equal(leerPuntero(b.dir), anterior);
  assert.equal(hogaresDe(b.dir).length, 2, "the generation that was built stays: finco deletes none");
  assert.ok(hogaresDe(b.dir).includes(anterior));
  assert.equal(readdirSync(b.dir).some((n) => n.startsWith(".finco-importar-")), false, "and nothing of the import is left");
});

test("a legacy journal's candidate is verified in the import's folder even when the installation already holds a point of that name", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const { punto, ...antiguo } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  const texto = `${JSON.stringify(antiguo)}\n`;
  writeFileSync(join(prep, "diario.json"), texto);
  const deOrigen = join(prep, "punto", "data", "restauracion", punto);
  const destino = join(dirRetenidaDeInstalacion(b.dir, "restauracion"), "restauracion");
  mkdirSync(destino, { recursive: true });
  fs.cpSync(deOrigen, join(destino, punto), { recursive: true });
  verificarPunto({ raizDatos: join(b.dir, "hogares", antiguo.nueva, "data"), id: punto });
  rmSync(deOrigen, { recursive: true, force: true });
  writeFileSync(deOrigen, "no es un punto");
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.match(r?.message ?? "", /quedó a medias/);
  assert.equal(readFileSync(join(prep, "diario.json"), "utf8"), texto, "the name was not written as the point");
  assert.ok(existsSync(join(b.dir, "hogares", anterior)), "the previous household stays");
});

test("a leftover folder with no journal is said only as a leftover: nothing says how an earlier import ended", async () => {
  const b = casaConGasto({ unidad: true });
  const resto = join(b.dir, ".finco-importar-sin-diario");
  mkdirSync(resto, { mode: 0o700 });
  writeFileSync(join(resto, "propietario-finco.json"), `${JSON.stringify({ pid: 1 })}\n`);
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...otros) => { if (String(ruta) === resto) throw new Error("sin permiso"); return real(ruta, ...otros); };
  syncBuiltinESMExports();
  let e;
  try {
    const otro = casaConGasto({ concepto: "Otro inventado" });
    e = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-limpieza-pendiente", e?.message);
  assert.equal(e.message, "Quedó la carpeta temporal de una importación anterior y no pude borrarla. Esta importación no empezó.");
});

test("an absent or unreadable pointer next to a journal is not an old install: nothing is migrated and the window's code is the recovery one", async () => {
  for (const [nombre, estropear] of [["absent", (raiz) => rmSync(join(raiz, ARCHIVO_PUNTERO))], ["a folder where the file belongs", (raiz) => { rmSync(join(raiz, ARCHIVO_PUNTERO)); mkdirSync(join(raiz, ARCHIVO_PUNTERO)); }]]) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const b = casaConGasto({ unidad: true });
    await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
    const otro = casaConGasto({ concepto: "Otro inventado" });
    const vista = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
    estropear(b.dir);
    const antes = hogaresDe(b.dir).sort();
    const e = await importar(otro, b.dir, vista);
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", `${nombre}: ${e?.message}`);
    assert.deepEqual(hogaresDe(b.dir).sort(), antes, `${nombre}: no generation was created`);
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), `${nombre}: the journal stays`);
  }
});

// A writer killed while it holds the household's reservations (not one killed during an import with a journal: this child only takes them).
test("a lock whose owner is gone is a blocked recovery, never another process still writing, and the child's reservations are kept as they were", async () => {
  const b = casaConGasto({ unidad: true });
  const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", `import { tomarHogar } from ${JSON.stringify(new URL("./lib/hogar-copia.mjs", import.meta.url).href)}; tomarHogar([${JSON.stringify(b.dir)}], "datos.importar", { restauracion: false }); process.kill(process.pid, "SIGKILL");`], { encoding: "utf8" });
  assert.equal(hijo.signal, "SIGKILL", hijo.stderr);
  const reservas = () => JSON.stringify(inventarioDeCandados().filter((c) => c.dueno?.pid === hijo.pid).map((c) => [c.clave, c.estado, c.dueno.token]).sort());
  const antes = reservas();
  assert.notEqual(antes, "[]", "the child left reservations behind");
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const e = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.doesNotMatch(e.message, /Otro proceso está escribiendo|ya no está en marcha/);
  assert.match(e.message, /no pude comprobar si sigue en marcha/);
  const e2 = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.equal(e2?.codigo, "datos-recuperacion-pendiente", "the lock is still there: nothing released it");
  assert.equal(reservas(), antes, "the same reservations, with the same tokens, after both attempts");
});

test("a preparation folder that cannot be examined is not an absent journal nor a foreign folder: nothing is migrated or removed and the window's code is the recovery one", async () => {
  for (const [nombre, sinPuntero, nombreDeArchivo] of [["the mark of an install with a pointer", false, "propietario-finco.json"], ["the journal of an install without a pointer", true, "diario.json"]]) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const b = casaConGasto({ unidad: true });
    await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
    const otro = casaConGasto({ concepto: "Otro inventado" });
    const vista = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
    if (sinPuntero) rmSync(join(b.dir, ARCHIVO_PUNTERO));
    const antes = hogaresDe(b.dir).sort();
    const { lstatSync, existsSync: existe } = fs;
    const dudoso = (r) => String(r).includes(".finco-importar-") && String(r).endsWith(`${sep}${nombreDeArchivo}`);
    fs.lstatSync = (r, ...x) => { if (dudoso(r)) throw Object.assign(new Error("sin permiso"), { code: "EACCES" }); return lstatSync(r, ...x); };
    // existsSync reads such a file as absent, which is what made an unexaminable journal look like none.
    fs.existsSync = (r) => (dudoso(r) ? false : existe(r));
    syncBuiltinESMExports();
    let e;
    try { e = await importar(otro, b.dir, vista); } finally { fs.lstatSync = lstatSync; fs.existsSync = existe; syncBuiltinESMExports(); }
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", `${nombre}: ${e?.message}`);
    assert.match(e.message, /No pude examinar la carpeta temporal de una importación anterior: la dejé como estaba y esta importación no empezó/, nombre);
    assert.doesNotMatch(e.message, /quedó a medias|conservé su diario/, `${nombre}: it claims no earlier import it could not identify`);
    assert.deepEqual(hogaresDe(b.dir).sort(), antes, `${nombre}: no generation was created or removed`);
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), `${nombre}: the journal stays`);
  }
});

test("a pointer that names a generation that is missing, with an import's journal waiting, keeps the window closed on the recovery code; without a journal it is the ordinary refusal", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  rmSync(join(b.dir, "hogares", leerPuntero(b.dir)), { recursive: true });
  const e = await importar(otro, b.dir, vista);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "the journal stays");
  const c = casaConGasto({ unidad: true });
  const vistaC = inspeccionarOrigen({ origen: otro.dir, raiz: c.dir });
  rmSync(join(c.dir, "hogares", leerPuntero(c.dir)), { recursive: true });
  const ordinario = await importar(otro, c.dir, vistaC);
  assert.equal(ordinario?.codigo, "hogar-incompleto", "an install with no import pending is refused as before");
});

test("a retry whose closing is uncertain and whose lock then fails to release keeps what the closing found: the imported household is in force, not «no se reemplazó»", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const { punto } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  rmSync(join(prep, "punto", "data", "restauracion", punto, "contenido"), { recursive: true, force: true });
  rmSync(join(prep, "punto", "data", "restauracion", punto, "ledger.sqlite"), { force: true });
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const antes = process.listeners("exit");
  const e = await conLiberacionFallida(b.dir, () => importar(otro, b.dir, vista));
  try {
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
    assert.match(e.message, /El hogar importado está activo, de una importación anterior que quedó a medias\. Esta importación no empezó\./);
    assert.match(e.message, /No pude comprobar el punto de restauración recibido/);
    assert.match(e.message, /sin limpiar/);
    assert.doesNotMatch(e.message, /no se reemplazó/);
    assert.ok(existsSync(join(prep, "diario.json")), "the journal stays");
  } finally { for (const f of process.listeners("exit").filter((x) => !antes.includes(x))) { try { f(); } finally { process.removeListener("exit", f); } } }
});

test("a closing is never given for a household that cannot be confirmed: an imported household without its data folder leaves the journal and both copies", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const previo = leerPuntero(b.dir);
  await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const prep = prepDe(b.dir);
  const candidato = hogaresDe(b.dir).find((h) => h !== previo);
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  cambiarPuntero(b.dir, candidato);
  rmSync(join(b.dir, "hogares", candidato, "data"), { recursive: true });
  const e = await importar(otro, b.dir, vista);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.ok(existsSync(join(prep, "diario.json")), "the journal stays");
  assert.deepEqual(hogaresDe(b.dir).sort(), [previo, candidato].sort(), "no household was deleted");
  const c = juzgarCierre(b.dir, prep, leerDiario(prep));
  assert.deepEqual([c.resultado, c.hogar], ["incierta", "desconocido"], "the closing itself names no household it cannot open");
});
