// Intent: finco never deletes a household on its own; an import leaves both copies, and the person deletes one confirmed copy at a time
// by pressing «Borrar la copia anterior de mi hogar». Source: the captain's decision «Libro sin borrado automático». Invented households in temp folders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { borrarCopiaAnterior, copiasDelHogar, inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { manejar } from "./lib/app-local/app.mjs";
import { panelDeDatos } from "./lib/app-local/pantallas/registro.mjs";
import { RUTAS } from "./lib/app-local/contrato.mjs";
import { sembrarHogar, HOY } from "../tests/fixtures/tablero-hogar/sembrar.mjs";
import { copiasQueQuedan } from "./lib/acciones/datos.mjs";
import { ARCHIVO_PUNTERO, leerPuntero } from "./lib/hogar-unidad.mjs";
import { hogaresDe, importar, prepDe } from "../tests/herramientas/importar-fallos.mjs";
import { casaConGasto } from "../tests/herramientas/libro-casa.mjs";

/** A household that went through one import: the imported one is in force and the earlier one is still on the disk. */
const conImportacion = async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const anterior = leerPuntero(b.dir);
  const r = await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }));
  assert.equal(r.ok, true, r.message);
  return { b, anterior, activo: leerPuntero(b.dir), r };
};

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
// Sorts before any other id, so an order by id would offer the newer copy first.
const NUEVA = "00000000-0000-4000-8000-000000000000";
const OTRO = "22222222-2222-4222-8222-222222222222";

test("an import keeps the earlier household, says so, and one press deletes only the confirmed copy", async () => {
  const { b, anterior, activo, r } = await conImportacion();
  assert.equal(r.copiaAnterior, true, "the import's answer says an earlier copy remains, so the window can tell the person");
  assert.equal(hogaresDe(b.dir).sort().join(), [anterior, activo].sort().join(), "both copies stay after the import");
  const lista = copiasDelHogar({ raiz: b.dir });
  assert.equal(lista.copias, 1);
  assert.equal(lista.lista[0].id, anterior);
  assert.match(lista.lista[0].fecha, /^\d{1,2} [a-z]{3} \d{4}$/, "the day is said in words");
  assert.deepEqual(borrarCopiaAnterior({ raiz: b.dir, id: anterior }), { ok: true, limpieza: true });
  assert.deepEqual(hogaresDe(b.dir), [activo], "only the household in force is left");
  assert.equal(leerPuntero(b.dir), activo);
  assert.equal(copiasDelHogar({ raiz: b.dir }).copias, 0);
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: anterior }), { codigo: "datos-borrado-cambio" }, "pressing it again deletes nothing");
});

test("a confirmed id deletes that copy only: another copy, even with the same count, is left intact", async () => {
  const { b, anterior, activo } = await conImportacion();
  cpSync(join(b.dir, "hogares", anterior), join(b.dir, "hogares", OTRO), { recursive: true });
  assert.equal(copiasDelHogar({ raiz: b.dir }).copias, 2);
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: "33333333-3333-4333-8333-333333333333" }), { codigo: "datos-borrado-cambio" });
  assert.deepEqual(hogaresDe(b.dir).sort(), [activo, anterior, OTRO].sort(), "an id that is no longer a copy deletes nothing");
  borrarCopiaAnterior({ raiz: b.dir, id: OTRO });
  assert.deepEqual(hogaresDe(b.dir).sort(), [activo, anterior].sort(), "the other copy stays");
});

test("with two copies the oldest is offered first, and a journal that waits offers none", async () => {
  const { b, anterior, activo } = await conImportacion();
  await new Promise((r) => setTimeout(r, 30));
  cpSync(join(b.dir, "hogares", anterior), join(b.dir, "hogares", NUEVA), { recursive: true });
  assert.deepEqual(copiasDelHogar({ raiz: b.dir }).lista.map((c) => c.id), [anterior, NUEVA], "the older folder comes first whatever its id sorts as");
  assert.equal(copiasQueQuedan(b.dir), 2);
  const origen = casaConGasto({ concepto: "Otro inventado" });
  const c = casaConGasto({ unidad: true });
  await importar(origen, c.dir, inspeccionarOrigen({ origen: origen.dir, raiz: c.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  assert.throws(() => copiasDelHogar({ raiz: c.dir }), { codigo: "datos-recuperacion-pendiente" });
  assert.equal(copiasQueQuedan(c.dir), 0, "no link is offered when the deletion would be refused");
  assert.ok(activo);
});

test("the household in force is never deleted, even when its id is the one asked", async () => {
  const { b, activo } = await conImportacion();
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: activo }), { codigo: "datos-borrado-cambio" });
  assert.ok(hogaresDe(b.dir).includes(activo));
});

test("a copy whose folders are read-only is deleted without anyone changing the modes by hand", async () => {
  const { b, anterior, activo } = await conImportacion();
  chmodSync(join(b.dir, "hogares", anterior, "data"), 0o555);
  chmodSync(join(b.dir, "hogares", anterior), 0o555);
  borrarCopiaAnterior({ raiz: b.dir, id: anterior });
  assert.deepEqual(hogaresDe(b.dir), [activo]);
});

test("a link inside a copy is removed, never followed", async () => {
  const { b, anterior } = await conImportacion();
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(join(fuera, "interior"), { recursive: true });
  writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
  chmodSync(join(fuera, "interior"), 0o555);
  symlinkSync(fuera, join(b.dir, "hogares", anterior, "output", "enlace"));
  try {
    borrarCopiaAnterior({ raiz: b.dir, id: anterior });
    assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco", "what the link leads to is untouched");
    assert.equal(existsSync(join(b.dir, "hogares", anterior)), false, "the copy itself is gone");
  } finally { chmodSync(join(fuera, "interior"), 0o755); }
});

test("a link where a copy should be, and a folder that is not an id, are never deleted", async () => {
  const { b, activo } = await conImportacion();
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(join(fuera, "interior"), { recursive: true });
  writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
  const enlace = "11111111-1111-4111-8111-111111111111";
  symlinkSync(fuera, join(b.dir, "hogares", enlace));
  mkdirSync(join(b.dir, "hogares", "notas-mias"));
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: enlace }), { codigo: "datos-borrado-rechazado", message: /: no se borró nada\.$/ }, "a doubt before deleting anything says nothing was deleted, not «a medias»");
  assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco", "what the link leads to is untouched");
  assert.ok(existsSync(join(b.dir, "hogares", "notas-mias")), "a folder that is not an id stays");
  assert.ok(hogaresDe(b.dir).includes(activo) && hogaresDe(b.dir).includes(enlace));
});

test("a copy left half deleted is said to be half deleted, not untouched", async () => {
  const { b, anterior } = await conImportacion();
  const dentro = join(b.dir, "hogares", anterior, "output");
  writeFileSync(join(dentro, "nota.txt"), "x");
  const original = fs.unlinkSync;
  fs.unlinkSync = (ruta) => { if (String(ruta).endsWith("nota.txt")) throw Object.assign(new Error("EIO"), { code: "EIO" }); return original(ruta); };
  syncBuiltinESMExports();
  try {
    assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: anterior }), (e) => e.codigo === "datos-borrado-incompleto" && /a medias/.test(e.message));
  } finally { fs.unlinkSync = original; syncBuiltinESMExports(); }
  assert.ok(existsSync(join(b.dir, "hogares", anterior)), "the rest of the copy is still there");
});

test("a deletion that fails before removing anything says nothing was deleted", async () => {
  const { b, anterior } = await conImportacion();
  const original = fs.unlinkSync;
  fs.unlinkSync = () => { throw Object.assign(new Error("EIO"), { code: "EIO" }); };
  syncBuiltinESMExports();
  try {
    assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: anterior }), (e) => e.codigo === "datos-borrado-rechazado" && /^No pude borrar la copia: no se borró nada\. Tu hogar actual no se tocó\.$/.test(e.message));
  } finally { fs.unlinkSync = original; syncBuiltinESMExports(); }
});

test("nothing is deleted while an import's journal waits, nor when the pointer cannot be read", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const previo = leerPuntero(b.dir);
  await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const antes = hogaresDe(b.dir).sort();
  assert.equal(antes.length, 2);
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir, id: previo }), { codigo: "datos-recuperacion-pendiente" });
  assert.deepEqual(hogaresDe(b.dir).sort(), antes, "both households stay while the import is unfinished");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal");

  const c = await conImportacion();
  rmSync(join(c.b.dir, ARCHIVO_PUNTERO));
  assert.throws(() => borrarCopiaAnterior({ raiz: c.b.dir, id: c.anterior }), { codigo: "hogar-sin-puntero" });
  assert.equal(hogaresDe(c.b.dir).length, 2, "without knowing which household is in force, none is deleted");
});

test("the program lists copies without a path, deletes one id only, and refuses anything else", () => {
  const aqui = dirname(fileURLToPath(import.meta.url));
  const corre = (...a) => spawnSync(process.execPath, [join(aqui, "datos.mjs"), ...a], { encoding: "utf8" });
  assert.equal(corre("copias", "/ruta/de/mas").status, 2);
  assert.equal(corre("borrar-copia").status, 2, "no id");
  assert.equal(corre("borrar-copia", "../../etc").status, 2, "not an id");
  assert.equal(corre("borrar-copia", OTRO, "otro").status, 2, "an extra word");
  assert.equal(corre("borrar-copias").status, 2, "the old bulk command is gone");
});

test("the window learns how many copies remain: a failed read is null, a household without a pointer is a real zero", async () => {
  const { b, anterior } = await conImportacion();
  assert.equal(copiasQueQuedan(b.dir), 1);
  chmodSync(join(b.dir, "hogares"), 0o000);
  try { assert.equal(copiasQueQuedan(b.dir), null, "an unreadable folder is not zero"); } finally { chmodSync(join(b.dir, "hogares"), 0o755); }
  rmSync(join(b.dir, ARCHIVO_PUNTERO));
  assert.equal(copiasQueQuedan(b.dir), 0);
  assert.ok(anterior);
});

test("/registro draws the delete link for the captain and for the Mac with no choice made, never for a partner or a sibling", async () => {
  const { b } = await conImportacion();
  const sembrado = mkdtempSync(join(tmpdir(), "borrar-copia-registro-"));
  try {
    await sembrarHogar(join(sembrado, "l.sqlite"), { raiz: RAIZ, variante: "categorias" });
    const rutas = { db: join(sembrado, "l.sqlite"), local: join(sembrado, "local.json"), store: join(sembrado, "recl.json"), sesion: join(sembrado, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") };
    const pagina = async (quien) => {
      const ctx = { rutas, raiz: b.dir, bitacora: join(sembrado, "asesor"), hoy: HOY, apagar() {}, ...(quien === undefined ? {} : { quien }) };
      const r = await manejar({ metodo: "GET", ruta: RUTAS.registro, cuerpo: {}, consulta: {}, ctx });
      assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
      return r.cuerpo;
    };
    assert.equal(copiasQueQuedan(b.dir), 1, "the household has one earlier copy to offer");
    for (const quien of ["titular:mac", undefined]) assert.match(await pagina(quien), /data-borrar-copia/, `${quien}: the link is drawn`);
    for (const quien of ["pareja:mac", "hermana:mac"]) assert.doesNotMatch(await pagina(quien), /data-borrar-copia/, `${quien}: no link`);
  } finally { rmSync(sembrado, { recursive: true, force: true }); }
});

test("a count that cannot be read is said on its own line below the links, and offers no link", () => {
  const html = panelDeDatos({ datos: { importacion: null, volumen: null, copias: null } });
  const enlaces = html.slice(html.indexOf('<div class="reg-agregar reg-enlaces">'), html.indexOf("</div>", html.indexOf('<div class="reg-agregar reg-enlaces">')));
  assert.doesNotMatch(enlaces, /data-copias-sin-leer|data-borrar-copia/, "neither the note nor a link sits among the links");
  assert.match(html, /<\/div><p class="reg-glosa" data-copias-sin-leer>No pude comprobar si queda una copia anterior de tu hogar\.<\/p>/);
});
