// huecos-lista.test — lo que la LISTA de «Los Huecos» decide, sin dibujar nada (recibo 0319).
//
// Estas pruebas vivían en `huecos-pantalla.test.mjs`, mezcladas con las de la página vieja. Quedan
// las de los jueces que la pantalla `/huecos` de la app sigue consultando por el acto: el filtro por
// panel y su cajón, la cara del cero (`vacioDeLista`, el MISMO juez que la zona de confianza) y la
// traducción de un `<form>` al pedido. Lo que la pantalla DIBUJA con esto lo mide
// `app-local-huecos.test.mjs` (§H-2, §H-3, §H-23). Datos sintéticos, sin libro.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { DEPENDENCIAS } from "./verificacion.mjs";
import {
  TABLERO_TODOS, TABLERO_SIN_TABLERO, CASOS_DE_VACIO,
  filtrarPorTablero, huecosSinTablero, tablerosDeHueco, agruparPorEntidad, vacioDeLista, peticionDeFormulario,
} from "./huecos-lista.mjs";
import { vistasDeSlot } from "./cierre-de-huecos.mjs";

const LIB = dirname(fileURLToPath(import.meta.url));

// Huecos sintéticos: uno de un panel (la renta sostiene `tablero:vida`), dos de tarjeta, y un CAT,
// que ningún panel usa (SPEC-finanzas§CAT-3) y por eso cae al cajón.
const HUECOS = [
  { entidad: "gasto_fijo", etiqueta: "Renta", campo: "monto", via: "atestiguar" },
  { entidad: "tarjeta", etiqueta: "Alfa", campo: "saldo", via: "atestiguar" },
  { entidad: "tarjeta", etiqueta: "Alfa", campo: "cat", via: "señalar" },
  { entidad: "prestamo", etiqueta: "Auto", campo: "tasa", via: "teclear" },
];
const panel = (salida, n_evaluados, n_faltan) => ({ salida, n_evaluados, n_faltan, confiable: n_faltan === 0 && n_evaluados > 0 });

test("filtrar por un panel deja SÓLO los huecos que ese panel usa (la MISMA definición: `vistasDeSlot`)", () => {
  const f = filtrarPorTablero(HUECOS, "tablero:vida");
  assert.equal(f.ok, true);
  assert.deepEqual(f.huecos.map((h) => h.etiqueta), ["Renta"]);
  for (const h of HUECOS) assert.deepEqual(tablerosDeHueco(h), vistasDeSlot(h.entidad, h.campo));
});

test("sin filtro se devuelven TODOS, y un panel desconocido no cae en silencio a «todos»", () => {
  assert.deepEqual(filtrarPorTablero(HUECOS, TABLERO_TODOS).huecos, HUECOS);
  const raro = filtrarPorTablero(HUECOS, "tablero:inventado");
  assert.equal(raro.ok, false);
  assert.equal(raro.motivo, "tablero-desconocido");
});

test("el CAJÓN no es un panel y no choca con uno; su filtro trae EXACTAMENTE los huérfanos", () => {
  assert.ok(!Object.hasOwn(DEPENDENCIAS, TABLERO_SIN_TABLERO), "si una salida se llamara así, el cajón le robaría su filtro");
  assert.notEqual(TABLERO_SIN_TABLERO, TABLERO_TODOS);
  const cajon = filtrarPorTablero(HUECOS, TABLERO_SIN_TABLERO);
  assert.equal(cajon.ok, true, "no es «tablero-desconocido»");
  assert.deepEqual(cajon.huecos, huecosSinTablero(HUECOS));
  assert.deepEqual(cajon.huecos.map((h) => h.campo), ["cat"]);
  // Sumando todos los filtros + el cajón se llega a la lista entera: nada queda sin poder verse.
  const vistos = new Set([...Object.keys(DEPENDENCIAS), TABLERO_SIN_TABLERO].flatMap((t) => filtrarPorTablero(HUECOS, t).huecos));
  assert.equal(vistos.size, HUECOS.length);
});

test("agrupar por cosa conserva el orden y no pierde ninguno", () => {
  const g = agruparPorEntidad(HUECOS);
  assert.deepEqual(g.map((x) => `${x.entidad}|${x.etiqueta}`), ["gasto_fijo|Renta", "tarjeta|Alfa", "prestamo|Auto"]);
  assert.equal(g.flatMap((x) => x.huecos).length, HUECOS.length);
});

test("LA CARA DEL CERO: «sin datos» no dice lo mismo que «confiable», y el juez es `estadoDeConfianza`", () => {
  const conf = [panel("tablero:vida", 1, 0), panel("tablero:patrimonio", 0, 0)];
  const bueno = vacioDeLista({ tablero: "tablero:vida", confianza: conf });
  const vacuo = vacioDeLista({ tablero: "tablero:patrimonio", confianza: conf });
  assert.deepEqual([bueno.caso, bueno.alarma], ["confiable", false]);
  assert.deepEqual([vacuo.caso, vacuo.alarma, vacuo.sin_datos], ["sin-datos", true, ["tablero:patrimonio"]]);
});

test("un panel que no figura cae FAIL-CLOSED (sin-medir), y una discrepancia se nombra (no-confiable)", () => {
  assert.deepEqual([vacioDeLista({ tablero: "tablero:vida", confianza: [] }).caso, vacioDeLista({ tablero: "tablero:vida", confianza: [] }).alarma], ["sin-medir", true]);
  const d = vacioDeLista({ tablero: "tablero:vida", confianza: [panel("tablero:vida", 2, 1)] });
  assert.deepEqual([d.caso, d.alarma], ["no-confiable", true]);
});

test("sin filtro, el cero declara los paneles que siguen sin datos; el cajón tiene su propio caso", () => {
  const solos = vacioDeLista({ tablero: TABLERO_TODOS, confianza: [panel("tablero:vida", 1, 0)] });
  assert.deepEqual([solos.caso, solos.alarma, solos.sin_datos], ["todos", false, []]);
  const conVacios = vacioDeLista({ tablero: TABLERO_TODOS, confianza: [panel("tablero:vida", 1, 0), panel("tablero:patrimonio", 0, 0)] });
  assert.deepEqual([conVacios.alarma, conVacios.sin_datos], [true, ["tablero:patrimonio"]]);
  assert.equal(vacioDeLista({ tablero: TABLERO_SIN_TABLERO, confianza: [] }).caso, "sin-tablero", "no es un panel que no se pudo medir");
  for (const v of [solos, conVacios]) assert.ok(CASOS_DE_VACIO.includes(v.caso));
});

test("lo que el formulario escribe es lo que `peticionDeFormulario` lee de vuelta (sin inventar un señalamiento)", () => {
  const p = peticionDeFormulario({ entidad: "gasto_fijo", etiqueta: "Renta", campo: "monto", via: "atestiguar", fuente: "declarado", tablero: "tablero:vida" });
  assert.deepEqual(p, { entidad: "gasto_fijo", etiqueta: "Renta", campo: "monto", via: "atestiguar", fuente: "declarado" });
  assert.equal(p.senalado, undefined);
});

test("el señalamiento viaja EN LA PETICIÓN; la huella tal cual llegó; una casilla ausente es NO", () => {
  const p = peticionDeFormulario({ entidad: "tarjeta", etiqueta: "Alfa", campo: "tasa", archivo: "/a.pdf", indice: "1", emisor: "bbva", ocr: "1", dudoso: "1", "acepto-dudoso": "1", huella: "ab" });
  assert.deepEqual(p.senalado, { archivo: "/a.pdf", indice: 1, emisor: "bbva", huella: "ab", ocr: true, dudoso: true, acepto: true });
  const sin = peticionDeFormulario({ entidad: "t", etiqueta: "e", campo: "c", archivo: "/a", indice: "0" });
  assert.equal(sin.senalado.huella, "", "no se rellena con un default: el cierre la vuelve a medir y la niega");
  assert.equal(sin.senalado.ocr, false);
  assert.equal(sin.senalado.acepto, false, "no confirmar una lectura dudosa NO puede leerse como confirmarla");
});

test("el acompañante vuelve por `peticionDeFormulario`, y se recorta sin editarle la letra chica", () => {
  const p = peticionDeFormulario({ entidad: "tarjeta", etiqueta: "T", campo: "cat", via: "señalar", archivo: "/x.pdf", indice: "1", emisor: "bbva", acompanante: "  sin IVA, al 31-ago  " });
  assert.equal(p.acompanante, "sin IVA, al 31-ago");
  assert.equal(peticionDeFormulario({ entidad: "t", etiqueta: "e", campo: "c" }).acompanante, undefined);
});

test("el módulo es PURO: ni red, ni fs, ni ledger, ni reloj, ni HTML", () => {
  const codigo = readFileSync(join(LIB, "huecos-lista.mjs"), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
  assert.doesNotMatch(codigo, /node:|readFileSync|openLedger|Date\.now|new Date|<[a-z]/);
});
