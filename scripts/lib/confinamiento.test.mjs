// tanda: rapida
// Tests de `confinamiento.mjs` — la guarda del hallazgo 2 (recibo 0157).
//
// La mayoría corren sobre la parte PURA con raíces INYECTADAS, que es lo que permite
// probar "fuera del árbol" sin tocar ni nombrar el árbol real de nadie. Los pocos que
// tocan disco usan `mkdtemp` y limpian.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, rmSync, existsSync, realpathSync, readdirSync } from "node:fs";
import { join, dirname, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

import {
  MOTIVOS, GLOSAS,
  dentroDeRaiz, raizQueContiene, mensajeDeRechazo,
  resolverParaJuicio, realpathDelAncestro,
  permisoDeLibro, exigirLibroDelArbol,
  raicesPermitidas, RAIZ_DEL_ARBOL,
} from "./confinamiento.mjs";
import { openLedger } from "./ledger.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const conTmp = (fn) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "confin-")));
  try { return fn(d); } finally { rmSync(d, { recursive: true, force: true }); }
};

// ── La frontera de SEGMENTO ───────────────────────────────────────────────────

test("el clon de AL LADO no cae dentro: la frontera es de SEGMENTO, no de texto", () => {
  // El defecto clásico de esta función. Con `startsWith` a secas, el árbol vecino del
  // capitán (`…/finanzas-control-2`) pasa la guarda por compartir prefijo.
  assert.equal(dentroDeRaiz("/x/finanzas-control-2/data/l.sqlite", "/x/finanzas-control"), false);
  assert.equal(dentroDeRaiz("/x/finanzas-controlXYZ", "/x/finanzas-control"), false);
  assert.equal(dentroDeRaiz("/x/finanzas-control/data/l.sqlite", "/x/finanzas-control"), true);
});

test("la raíz misma cuenta como dentro, y la barra final no cambia el veredicto", () => {
  assert.equal(dentroDeRaiz("/x/arbol", "/x/arbol"), true);
  assert.equal(dentroDeRaiz("/x/arbol/a", "/x/arbol" + sep), true);
});

test("lo que no es una cadena NIEGA, jamás pasa por coincidencia de tipos", () => {
  for (const malo of [null, undefined, 0, "", [], {}]) {
    assert.equal(dentroDeRaiz(malo, "/x"), false);
    assert.equal(dentroDeRaiz("/x/a", malo), false);
  }
});

test("`raizQueContiene` devuelve la raíz que mordió, o null — nunca la primera a ciegas", () => {
  const raices = ["/a", "/b"];
  assert.equal(raizQueContiene("/b/x", raices), "/b");
  assert.equal(raizQueContiene("/c/x", raices), null);
  assert.equal(raizQueContiene("/b/x", "no-es-lista"), null);
});

// ── El juicio, con raíces inyectadas ──────────────────────────────────────────

test("`:memory:` pasa sin tocar el disco: no hay fichero que confinar", () => {
  const p = permisoDeLibro(":memory:");
  assert.equal(p.ok, true);
  assert.equal(p.via, "memoria");
});

test("un libro FUERA de las raíces se niega con el motivo NOMBRADO", () => conTmp((d) => {
  const p = permisoDeLibro(join(d, "l.sqlite"), { raices: ["/raiz-que-no-lo-contiene"] });
  assert.equal(p.ok, false);
  assert.equal(p.motivo, MOTIVOS.FUERA);
  assert.ok(GLOSAS[p.motivo], "todo motivo lleva su glosa");
}));

test("un libro DENTRO pasa, y dice bajo qué raíz", () => conTmp((d) => {
  const p = permisoDeLibro(join(d, "l.sqlite"), { raices: [d] });
  assert.equal(p.ok, true);
  assert.equal(p.raiz, d);
}));

test("un libro que TODAVÍA NO EXISTE, en dirs que tampoco, pasa por su ancestro REAL", () => conTmp((d) => {
  // `falsar-cargar.sh` arma `$TMP/data/base_datos/ledger.sqlite` de cero. Si esto
  // negara, la suite de herramientas entera se caería.
  const p = permisoDeLibro(join(d, "data", "base_datos", "ledger.sqlite"), { raices: [d] });
  assert.equal(p.ok, true);
}));

// ── Enlaces: la lección ya pagada del hallazgo 3 ──────────────────────────────

test("un ENLACE bajo una raíz permitida que apunta AFUERA se niega: se juzga el DESTINO", () => conTmp((d) => {
  // El hallazgo 3 de la auditoría fue exactamente esto en el exportador: la guarda
  // juzgaba el NOMBRE del enlace y la escritura seguía el enlace al destino.
  const afuera = join(d, "afuera");
  mkdirSync(afuera);
  writeFileSync(join(afuera, "libro-ajeno.sqlite"), "");
  const adentro = join(d, "adentro");
  mkdirSync(adentro);
  const enlace = join(adentro, "l.sqlite");
  symlinkSync(join(afuera, "libro-ajeno.sqlite"), enlace);

  const p = permisoDeLibro(enlace, { raices: [adentro] });
  assert.equal(p.ok, false, "el enlace no puede colar el destino de afuera");
  assert.equal(p.motivo, MOTIVOS.FUERA);
  assert.ok(p.resuelta.includes("libro-ajeno"), "el veredicto se tomó sobre el DESTINO");
}));

test("un DIRECTORIO del medio que es enlace hacia afuera también se niega", () => conTmp((d) => {
  const afuera = join(d, "afuera"); mkdirSync(afuera);
  const adentro = join(d, "adentro"); mkdirSync(adentro);
  symlinkSync(afuera, join(adentro, "data"));        // adentro/data -> afuera
  const p = permisoDeLibro(join(adentro, "data", "l.sqlite"), { raices: [adentro] });
  assert.equal(p.ok, false);
  assert.equal(p.motivo, MOTIVOS.FUERA);
}));

test("un enlace ROTO se niega por su nombre, no se trata como ausencia benigna", () => conTmp((d) => {
  const enlace = join(d, "colgado.sqlite");
  symlinkSync(join(d, "no-existe-jamas"), enlace);
  const r = resolverParaJuicio(enlace);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, MOTIVOS.ENLACE_ROTO);
}));

test("y el JUICIO también lo niega: lo que no se puede resolver no pasa (ciego ≠ verde)", () => conTmp((d) => {
  // Este caso lo encontró el falsador: el test de arriba prueba `resolverParaJuicio`, y
  // el sabotaje que vuelve fail-OPEN a `permisoDeLibro` lo dejaba VERDE. Probar la mitad
  // de abajo no prueba la de arriba.
  const enlace = join(d, "colgado.sqlite");
  symlinkSync(join(d, "no-existe-jamas"), enlace);
  const p = permisoDeLibro(enlace, { raices: [d] });
  assert.equal(p.ok, false, "un enlace irresoluble BAJO una raíz permitida no puede pasar");
  assert.equal(p.motivo, MOTIVOS.ENLACE_ROTO);
}));

test("`realpathDelAncestro` resuelve el primer ancestro REAL y repega lo que falta", () => conTmp((d) => {
  const r = realpathDelAncestro(join(d, "a", "b", "c.sqlite"));
  assert.equal(r, join(d, "a", "b", "c.sqlite"));
  assert.ok(realpathDelAncestro("/") !== null, "la raíz del sistema existe");
}));

// ── Las raíces reales ─────────────────────────────────────────────────────────

test("las raíces, fuera del corredor de pruebas, son el ÁRBOL DE ESTE CÓDIGO más el temporal, y nada más", () => {
  const r = raicesPermitidas({});
  assert.equal(r[0], RAIZ_DEL_ARBOL);
  assert.ok(r.length <= 3, `raíces de más: ${r.length}`);
  for (const raiz of r) {
    assert.notEqual(raiz, "/", "`/` como raíz permitida anula la guarda entera");
    assert.notEqual(raiz, process.env.HOME, "el home entero anula la guarda entera");
  }
});

test("bajo el corredor de pruebas (NODE_TEST_CONTEXT) la ÚNICA raíz es el temporal del sistema: el árbol ya no cuenta", () => {
  const r = raicesPermitidas({ NODE_TEST_CONTEXT: "child-v8" });
  assert.deepEqual(r, [realpathSync(tmpdir())]);
  assert.equal(raizQueContiene(join(RAIZ_DEL_ARBOL, "data", "base_datos", "ledger.sqlite"), r), null);
});

test("este mismo archivo corre bajo el corredor: `raicesPermitidas()` sin argumento ya es la lista del temporal, y un libro bajo `data/` del árbol se NIEGA sin dejar rastro", () => {
  assert.ok(process.env.NODE_TEST_CONTEXT, "el instrumento: esta prueba tiene que correr bajo `node --test`");
  assert.deepEqual(raicesPermitidas(), [realpathSync(tmpdir())]);
  const enElArbol = join(RAIZ_DEL_ARBOL, "data", "confin-prueba-olvido-aislarse", "base_datos", "ledger.sqlite");
  assert.throws(() => openLedger(enElArbol), (e) => e.code === MOTIVOS.FUERA);
  assert.equal(existsSync(join(RAIZ_DEL_ARBOL, "data", "confin-prueba-olvido-aislarse")), false, "la guarda dejó un directorio en el árbol");
});

test("la raíz sale de DÓNDE VIVE EL CÓDIGO: contiene a este propio fichero de prueba", () => {
  assert.equal(dentroDeRaiz(realpathSync(AQUI), RAIZ_DEL_ARBOL), true);
});

test("y NO sale de `cwd`: corrida desde otro directorio, la raíz sigue siendo el árbol", () => conTmp((d) => {
  // Este caso lo encontró el falsador. El test de arriba es VACUO cuando la suite corre
  // desde la raíz del repo: ahí `process.cwd()` y el árbol son el MISMO string, así que
  // un `RAIZ_DEL_ARBOL = process.cwd()` pasa verde. La única forma de ver la diferencia
  // es preguntárselo a un proceso cuyo `cwd` sea OTRO.
  const salida = execFileSync(process.execPath, [
    "-e", `import(${JSON.stringify(join(AQUI, "confinamiento.mjs"))}).then(m => console.log(m.RAIZ_DEL_ARBOL))`,
  ], { cwd: d, encoding: "utf8" }).trim();
  assert.equal(salida, RAIZ_DEL_ARBOL, "la raíz se movió con el cwd ⇒ un `cd` la elige");
  assert.notEqual(salida, d);
}));

// ── El cableado real ──────────────────────────────────────────────────────────

test("`openLedger` NIEGA un libro fuera del árbol, con el motivo en `code`", () => {
  // `/var/tmp` no es `os.tmpdir()` (`/var/folders/…`) ni `/tmp` (`/private/tmp`):
  // es escribible y está FUERA de las tres raíces. Se comprueba, no se supone.
  const afuera = "/private/var/tmp/confin-prueba-openledger/data/base_datos/ledger.sqlite";
  assert.equal(raizQueContiene(afuera, raicesPermitidas()), null, "el caso de prueba dejó de estar afuera");
  assert.throws(() => openLedger(afuera), (e) => e.code === MOTIVOS.FUERA);
});

test("la guarda corre ANTES de `mkdirSync`: un rechazo no deja ni un directorio", () => {
  // `openLedger` acuña el árbol de directorios con `{recursive:true}`. Juzgar después
  // dejaría rastro en la copia ajena aunque la apertura se negara.
  const base = "/private/var/tmp/confin-prueba-sin-rastro";
  rmSync(base, { recursive: true, force: true });
  assert.throws(() => openLedger(join(base, "data", "base_datos", "ledger.sqlite")));
  assert.equal(existsSync(base), false, "la guarda dejó un directorio en la ruta rechazada");
});

test("`:memory:` sigue abriendo: la guarda no rompió el camino hermético de los tests", () => {
  const db = openLedger(":memory:");
  db.exec("CREATE TABLE t(x)");
  db.close();
});

test("un libro bajo el temporal abre: las 21 herramientas de `tests/` viven ahí", () => conTmp((d) => {
  const db = openLedger(join(d, "data", "base_datos", "ledger.sqlite"));
  db.exec("CREATE TABLE t(x)");
  db.close();
}));

// ── El mensaje ────────────────────────────────────────────────────────────────

test("el rechazo NO nombra ninguna salida: un mensaje que enseña su escotilla la regala", () => {
  const msg = mensajeDeRechazo("/x/l.sqlite", { motivo: MOTIVOS.FUERA, raices: ["/a"] }, "quien");
  for (const palabra of ["--fuera", "override", "FC_RAIZ", "forzar", "ignorar", "deshabilit", "env"]) {
    assert.ok(!msg.toLowerCase().includes(palabra.toLowerCase()), `el mensaje enseña "${palabra}"`);
  }
  assert.ok(msg.includes(MOTIVOS.FUERA), "el motivo va NOMBRADO en el mensaje");
});

// ── Sintaxis: la inyección es del test, jamás de producción ───────────────────

test("`ledger.mjs` llama la guarda con UN solo argumento de ruta (sin raíces inyectadas)", () => {
  // Mismo recurso que `abrir` en `pantalla.mjs`: el segundo parámetro existe para el
  // test. Si producción pudiera pasar raíces, la guarda sería auto-autorizable.
  const src = readFileSync(join(AQUI, "ledger.mjs"), "utf8");
  const llamadas = [...src.matchAll(/exigirLibroDelArbol\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(llamadas.length >= 2, `esperaba la guarda en openLedger y en escrituraSegura, hay ${llamadas.length}`);
  for (const args of llamadas) {
    assert.ok(!args.includes("raices"), `producción inyecta raíces: ${args}`);
    assert.ok(!args.includes("{"), `producción pasa opciones a la guarda: ${args}`);
  }
});

test("NINGÚN script abre sqlite por su cuenta sin pasar por la guarda", () => {
  // Un chokepoint deja de serlo en cuanto alguien abre `DatabaseSync` directo, y eso NO
  // es hipotético: `exportar-beancount.mjs` lo hacía (con buen motivo — `openLedger` abre
  // read-write y crearía el fichero), así que la guarda de `openLedger` no lo veía y el
  // CLI exportaba el libro REAL de otra copia del repo ENTERO a `output/`. Medido el
  // 2026-09-19: 1874 movimientos, 366 KB, exit 0. Lo encontró correrlo, no leerlo.
  // Este test es lo que impide que el próximo call site lo reabra en silencio.
  const dirScripts = join(AQUI, "..");
  const exentos = new Set(["ledger.mjs", "confinamiento.mjs"]);
  const sospechosos = [];
  const visitar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) { visitar(p); continue; }
      if (!e.name.endsWith(".mjs") || e.name.endsWith(".test.mjs")) continue;
      if (exentos.has(e.name)) continue;
      const src = readFileSync(p, "utf8");
      if (!/new DatabaseSync\s*\(/.test(src)) continue;
      if (!/exigirLibroDelArbol\s*\(/.test(src)) sospechosos.push(e.name);
    }
  };
  visitar(dirScripts);
  assert.deepEqual(sospechosos, [],
    `abren sqlite sin consultar la guarda: ${sospechosos.join(", ")}`);
});

test("el módulo no ofrece una escotilla por variable de entorno: la única que lee, NODE_TEST_CONTEXT, sólo ACHICA las raíces", () => {
  const src = readFileSync(join(AQUI, "confinamiento.mjs"), "utf8");
  const claves = new Set([...src.matchAll(/\b(?:entorno|process\.env)\.([A-Z_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...claves], ["NODE_TEST_CONTEXT"], "una marca de entorno que ensancha es fail-OPEN: si falta, no hay guarda");
  const base = raicesPermitidas({});
  for (const marca of ["FC_RAIZ", "FC_FUERA", "FC_CONFINAMIENTO", "NODE_TEST_CONTEXT"]) {
    for (const r of raicesPermitidas({ [marca]: "1" })) assert.ok(base.includes(r), `${marca} ensanchó las raíces con ${r}`);
  }
});

test("`exigirLibroDelArbol` devuelve el permiso cuando pasa, y TIRA cuando no", () => conTmp((d) => {
  const ok = exigirLibroDelArbol(join(d, "l.sqlite"));
  assert.equal(ok.ok, true);
  assert.throws(() => exigirLibroDelArbol("/private/var/tmp/confin-no/l.sqlite"));
}));
