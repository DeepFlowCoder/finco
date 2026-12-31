// Intent: finco never deletes a household on its own; an import leaves both copies, and the person deletes the earlier one by pressing
// «Borrar la copia anterior de mi hogar». Source: the captain's decision «Libro sin borrado automático». Invented households in temp folders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { borrarCopiaAnterior, copiasDelHogar, inspeccionarOrigen } from "./lib/datos-importar.mjs";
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
  return { b, anterior, activo: leerPuntero(b.dir) };
};

test("an import keeps the earlier household, says so, and one press deletes only that copy", async () => {
  const { b, anterior, activo } = await conImportacion();
  assert.equal(hogaresDe(b.dir).sort().join(), [anterior, activo].sort().join(), "both copies stay after the import");
  assert.equal(copiasDelHogar({ raiz: b.dir }).copias, 1);
  assert.deepEqual(borrarCopiaAnterior({ raiz: b.dir }), { ok: true, borradas: 1 });
  assert.deepEqual(hogaresDe(b.dir), [activo], "only the household in force is left");
  assert.equal(leerPuntero(b.dir), activo);
  assert.equal(copiasDelHogar({ raiz: b.dir }).copias, 0);
  assert.deepEqual(borrarCopiaAnterior({ raiz: b.dir }), { ok: true, borradas: 0 }, "pressing it again deletes nothing");
});

test("a copy whose folders are read-only is deleted without anyone changing the modes by hand", async () => {
  const { b, anterior, activo } = await conImportacion();
  const dentro = join(b.dir, "hogares", anterior, "data");
  chmodSync(dentro, 0o555);
  chmodSync(join(b.dir, "hogares", anterior), 0o555);
  borrarCopiaAnterior({ raiz: b.dir });
  assert.deepEqual(hogaresDe(b.dir), [activo]);
});

test("a link where a copy should be is never followed, and a folder that is not an id is never deleted", async () => {
  const { b, activo } = await conImportacion();
  const fuera = join(b.dir, "fuera-de-finco");
  mkdirSync(join(fuera, "interior"), { recursive: true });
  writeFileSync(join(fuera, "interior", "ajeno.txt"), "no es de finco");
  chmodSync(join(fuera, "interior"), 0o555);
  const enlace = "11111111-1111-4111-8111-111111111111";
  symlinkSync(fuera, join(b.dir, "hogares", enlace));
  mkdirSync(join(b.dir, "hogares", "notas-mias"));
  try {
    assert.throws(() => borrarCopiaAnterior({ raiz: b.dir }), /no borro nada/, "a doubt about a folder stops the deletion");
    assert.equal(readFileSync(join(fuera, "interior", "ajeno.txt"), "utf8"), "no es de finco", "what the link leads to is untouched");
    assert.ok(existsSync(join(b.dir, "hogares", "notas-mias")), "a folder that is not an id stays");
    assert.ok(hogaresDe(b.dir).includes(activo) && hogaresDe(b.dir).includes(enlace), "the household in force and the link are still there");
  } finally { chmodSync(join(fuera, "interior"), 0o755); }
});

test("nothing is deleted while an import's journal waits, nor when the pointer cannot be read", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  await importar(origen, b.dir, inspeccionarOrigen({ origen: origen.dir, raiz: b.dir }), { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } });
  const antes = hogaresDe(b.dir).sort();
  assert.equal(antes.length, 2);
  assert.throws(() => borrarCopiaAnterior({ raiz: b.dir }), { codigo: "datos-recuperacion-pendiente" });
  assert.deepEqual(hogaresDe(b.dir).sort(), antes, "both households stay while the import is unfinished");
  assert.ok(existsSync(join(prepDe(b.dir), "diario.json")), "and the journal");

  const c = await conImportacion();
  rmSync(join(c.b.dir, ARCHIVO_PUNTERO));
  assert.throws(() => borrarCopiaAnterior({ raiz: c.b.dir }), { codigo: "hogar-sin-puntero" });
  assert.equal(hogaresDe(c.b.dir).length, 2, "without knowing which household is in force, none is deleted");
});

test("the program's copy commands take no path and refuse extra words", () => {
  const aqui = dirname(fileURLToPath(import.meta.url));
  for (const sub of ["copias", "borrar-copias"]) {
    const r = spawnSync(process.execPath, [join(aqui, "datos.mjs"), sub, "/ruta/de/mas"], { encoding: "utf8" });
    assert.equal(r.status, 2, `${sub}: ${r.stdout}${r.stderr}`);
  }
});
