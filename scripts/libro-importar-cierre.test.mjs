// Intent: an import ends in one typed outcome (done, undone, uncertain) and what is retired, what stays of the journal, what is said and
// whether the import succeeded all read that outcome. Invented households in temp folders; no real data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { inventarioDeCandados } from "./lib/candado-escritura.mjs";
import { ARCHIVO_PUNTERO, cambiarPuntero, leerPuntero } from "./lib/hogar-unidad.mjs";
import { verificarPunto } from "./lib/restauracion-disco.mjs";
import { dirRetenidaDeInstalacion } from "./lib/volumen-estado.mjs";
import { conLiberacionFallida, hogaresDe, importar, prepDe, sinLimpiarGeneraciones } from "../tests/herramientas/importar-fallos.mjs";
import { casaConGasto } from "../tests/herramientas/libro-casa.mjs";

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

test("an import abandoned before it made its restore point is taken back by the next import, whatever its journal can say about the point", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  // The failure is injected and the generation's cleanup is blocked, which stands for a process that died while building; its locks are
  // released by the import's `finally`, which a real death would not run.
  await sinLimpiarGeneraciones((bloquear) => importar(origen, b.dir, vista, { alInstalar: () => { bloquear(); throw new Error("falla simulada"); } }));
  const prep = prepDe(b.dir);
  const { nueva } = JSON.parse(readFileSync(join(prep, "diario.json"), "utf8"));
  assert.equal("punto" in JSON.parse(readFileSync(join(prep, "diario.json"), "utf8")), false, "the journal still has its first shape");
  assert.equal(hogaresDe(b.dir).length, 2, "the half-built generation is still there");
  assert.ok(hogaresDe(b.dir).includes(nueva), "and it is the one the journal names");
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const r = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.equal(r.ok, true, r.message);
  assert.notEqual(leerPuntero(b.dir), anterior, "this import went on");
  assert.equal(existsSync(join(b.dir, "hogares", anterior)), false, "and retired the previous household as any import does");
  assert.equal(existsSync(join(b.dir, "hogares", nueva)), false, "the half-built generation of the first preparation was taken away");
  assert.equal(existsSync(prep), false, "and so was the first preparation's folder with its journal");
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
  assert.deepEqual(hogaresDe(b.dir), [anterior], "the generation that was built went");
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

test("a generation swapped for a link between the closing's judgement and its removal is not followed", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(join(fuera, "interior"), { recursive: true });
  writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
  chmodSync(join(fuera, "interior"), 0o555);
  chmodSync(fuera, 0o555);
  const real = fs.renameSync;
  // The restore point's move comes after the closing judged the previous household and before it retires it.
  fs.renameSync = (de, hacia, ...resto) => {
    const r = real(de, hacia, ...resto);
    if (String(de).includes(".finco-importar-") && !String(hacia).includes(".finco-importar-") && /restauracion\/[^/]+$/.test(String(hacia))) {
      real(join(b.dir, "hogares", anterior), join(b.dir, `${anterior}-guardada`));
      fs.symlinkSync(fuera, join(b.dir, "hogares", anterior));
    }
    return r;
  };
  syncBuiltinESMExports();
  try {
    const e = await importar(origen, b.dir, vista);
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
    assert.deepEqual([statSync(fuera).mode & 0o777, statSync(join(fuera, "interior")).mode & 0o777], [0o555, 0o555], "what the link leads to keeps its modes");
    assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco");
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal stays");
  } finally { fs.renameSync = real; syncBuiltinESMExports(); chmodSync(fuera, 0o755); chmodSync(join(fuera, "interior"), 0o755); }
});

test("an earlier import that is settled but whose previous household cannot be retired is a cleanup left, not a doubt, and says which way it was settled", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  await importar(origen, b.dir, vista, { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const e = await sinLimpiarGeneraciones((bloquear) => { bloquear(); return importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir })); });
  assert.equal(e?.codigo, "datos-limpieza-pendiente", e?.message);
  assert.match(e.message, /Terminé una importación anterior: el hogar importado está activo, pero no pude retirar la copia del hogar que sobraba\. Esta importación no empezó\./);
  assert.notEqual(leerPuntero(b.dir), anterior, "the imported household is the one in force");
  assert.ok(existsSync(join(b.dir, "hogares", anterior)), "the previous household is still there to retire");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal that says so");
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

/** Runs an import whose restore point's move is the moment `cambio(b.dir, anterior)` acts on the installation: after the closing judged, before it retires. */
const importarCambiandoEnElMovimiento = async (cambio) => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const anterior = leerPuntero(b.dir);
  const real = fs.renameSync;
  fs.renameSync = (de, hacia, ...resto) => {
    const r = real(de, hacia, ...resto);
    if (String(de).includes(".finco-importar-") && !String(hacia).includes(".finco-importar-") && /restauracion\/[^/]+$/.test(String(hacia))) cambio(b.dir, anterior);
    return r;
  };
  syncBuiltinESMExports();
  try { return { b, anterior, e: await importar(origen, b.dir, vista) }; } finally { fs.renameSync = real; syncBuiltinESMExports(); }
};

test("a folder that replaced the judged generation at the same path is another folder: it is not retired and the journal stays", async () => {
  const { b, anterior, e } = await importarCambiandoEnElMovimiento((raiz, id) => {
    fs.renameSync(join(raiz, "hogares", id), join(raiz, `${id}-guardada`));
    mkdirSync(join(raiz, "hogares", id));
    writeFileSync(join(raiz, "hogares", id, "ajeno.txt"), "no es de finco");
  });
  assert.equal(e?.codigo, "datos-recuperacion-pendiente", e?.message);
  assert.equal(readFileSync(join(b.dir, "hogares", anterior, "ajeno.txt"), "utf8"), "no es de finco", "the folder that is there now was not touched");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal stays");
  // The refusal outlives the attempt: the folder that took the place is not the generation the next attempt reads either.
  const otro = casaConGasto({ concepto: "Otro inventado" });
  const dos = await importar(otro, b.dir, inspeccionarOrigen({ origen: otro.dir, raiz: b.dir }));
  assert.equal(dos?.codigo, "datos-recuperacion-pendiente", dos?.message);
  assert.match(dos.message, /El hogar importado está activo, de una importación anterior que quedó a medias\. Esta importación no empezó\./);
  assert.doesNotMatch(dos.message, /sin limpiar/);
  assert.equal(readFileSync(join(b.dir, "hogares", anterior, "ajeno.txt"), "utf8"), "no es de finco", "the second attempt left the substitute folder alone");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal");
});

test("the household that authorises a removal is the one read last, after the folder was checked: a pointer lost or moved by then keeps both", async () => {
  for (const [nombre, cambiar] of [["missing", (raiz) => rmSync(join(raiz, ARCHIVO_PUNTERO))], ["a third household", (raiz) => writeFileSync(join(raiz, ARCHIVO_PUNTERO), `${"a".repeat(8)}-0000-4000-8000-${"b".repeat(12)}\n`)]]) {
    const real = fs.lstatSync;
    try {
      const { b, anterior, e } = await importarCambiandoEnElMovimiento((raiz, id) => {
        // The first look at the previous household's folder after its point moved is the closing's own check of the folder.
        fs.lstatSync = (ruta, ...resto) => {
          const v = real(ruta, ...resto);
          if (String(ruta).endsWith(`${sep}hogares${sep}${id}`)) { fs.lstatSync = real; syncBuiltinESMExports(); cambiar(raiz); }
          return v;
        };
        syncBuiltinESMExports();
      });
      assert.equal(e?.codigo, "datos-recuperacion-pendiente", `${nombre}: ${e?.message}`);
      assert.match(e.message, /No pude confirmar qué hogar quedó activo/, nombre);
      assert.doesNotMatch(e.message, /está activo/, nombre);
      assert.ok(existsSync(join(b.dir, "hogares", anterior)), `${nombre}: the previous household stays`);
      assert.ok(existsSync(join(b.dir, "hogares", JSON.parse(readFileSync(join(prepDe(b.dir), "diario.json"), "utf8")).nueva)), `${nombre}: so does the imported one, by the journal's id`);
      assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), `${nombre}: and the journal`);
    } finally { fs.lstatSync = real; syncBuiltinESMExports(); }
  }
});

test("a pointer that is no longer the imported household when the previous one would be retired keeps both and does not announce an active household", async () => {
  for (const [nombre, cambio] of [["missing", (raiz) => rmSync(join(raiz, ARCHIVO_PUNTERO))], ["a third household", (raiz) => writeFileSync(join(raiz, ARCHIVO_PUNTERO), `${"a".repeat(8)}-0000-4000-8000-${"b".repeat(12)}\n`)]]) {
    const { b, anterior, e } = await importarCambiandoEnElMovimiento(cambio);
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", `${nombre}: ${e?.message}`);
    assert.match(e.message, /No pude confirmar qué hogar quedó activo/, nombre);
    assert.doesNotMatch(e.message, /está activo/, nombre);
    assert.ok(existsSync(join(b.dir, "hogares", anterior)), `${nombre}: the previous household stays`);
    assert.ok(existsSync(join(b.dir, "hogares", JSON.parse(readFileSync(join(prepDe(b.dir), "diario.json"), "utf8")).nueva)), `${nombre}: so does the imported one, by the journal's id`);
    assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), `${nombre}: and the journal`);
  }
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
  assert.equal(e2?.codigo, "datos-recuperacion-pendiente", "the lock is still there: nothing retired it");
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
  assert.notEqual(ordinario?.codigo, "datos-recuperacion-pendiente", "an install with no import pending is refused as before");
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
