// nombres-del-hogar.test — cómo se dice en pantalla lo que el código guarda con un id (recibo 0306).
//
// Dos promesas: (1) toda categoría de la taxonomía, todo origen y toda fecha tienen un nombre para
// personas, sin punto, sin guion y sin prefijo; (2) los nombres viven SÓLO en el módulo: ninguna
// pantalla los escribe a mano ni reformatea un id por su cuenta. La tercera —que ninguna pantalla
// dibujada con el hogar sintético muestra un id fuera de un `title=`— vive en `app-local.test.mjs`
// (§VISTA-NOMBRES), porque necesita la app entera.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NOMBRES_DE_CATEGORIA, nombreDeCategoria, nombreDeFiltro, nombreDeOrigen, idDeOrigen, fechaCorta,
  nombreDeEntidad, nombreDeCampo, nombreDeFuente, nombreDeCruce, mesCorto, porQueSePide, NOMBRES_DE_CAMPO, NOMBRES_DE_FUENTE,
  NOMBRES_DE_TABLERO, nombreDeTablero, fraseDeResultado,
} from "./nombres-del-hogar.mjs";
import { BANDERAS_DE_SET } from "./juzgar-set.mjs";
import { FUENTES, DEPENDENCIAS, CAMPOS, ENTIDADES_VERIFICABLES } from "./verificacion.mjs";
import { TABLERO_SIN_TABLERO } from "./huecos-estado.mjs";
import { banderaDeCampo } from "./perfil-laboral.mjs";

const LIB = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(LIB, "..", "..");
const tax = JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"));

test("§NOM-1 · los siete nombres del diseño «La mesa», tal cual", () => {
  assert.deepEqual(
    ["gasto.servicios", "gasto.telecom", "gasto.msi-parcialidad", "mecanica.msi-diferimiento", "mecanica.pago-deuda", "mecanica.traspaso-propio", "gasto.comisiones"].map(nombreDeCategoria),
    ["Luz, agua y gas", "Teléfono e internet", "Mensualidad a meses", "Diferimiento a meses", "Pago de tarjeta o préstamo", "Traspaso entre tus cuentas", "Comisiones del banco"],
  );
  assert.equal(nombreDeCategoria("gasto.cuidado-personal"), "Cuidado personal", "por su forma, sin prefijo ni guion");
  assert.equal(nombreDeCategoria("gasto.educacion"), "Educación", "con su acento");
  assert.equal(nombreDeCategoria("sin-categoria"), "Sin categoría");
});

test("§NOM-2 · TODA categoría de la taxonomía tiene un nombre sin punto, sin guion y con mayúscula", () => {
  const ids = [tax.sin_categoria, ...tax.categorias.map((c) => c.id)];
  for (const id of ids) {
    const n = nombreDeCategoria(id);
    assert.doesNotMatch(n, /[.\-_]|^[a-z]/, `${id} → ${n}`);
    assert.notEqual(n, id);
  }
  // Ningún nombre de la tabla es de un id que ya no existe (una tabla que envejece en silencio).
  for (const id of Object.keys(NOMBRES_DE_CATEGORIA)) assert.ok(ids.includes(id), `${id} no está en la taxonomía`);
  // Y dos categorías no se dicen igual: el capitán no podría distinguirlas.
  const nombres = ids.map(nombreDeCategoria);
  assert.equal(new Set(nombres).size, nombres.length, "dos categorías con el mismo nombre");
});

test("§NOM-3 · un filtro de cola se dice en palabras, comodines incluidos", () => {
  assert.equal(nombreDeFiltro("sin-categoria,gasto.*,mecanica.traspaso-propio"), "Sin categoría · todos los gastos · Traspaso entre tus cuentas");
  assert.equal(nombreDeFiltro("ingreso.transferencia,sin-categoria"), "Transferencia · Sin categoría");
});

test("§NOM-4 · el origen: «regla general» · «tu regla #n» · «a mano» · «sin regla»; lo desconocido no sale crudo", () => {
  assert.equal(nombreDeOrigen({ origen: "taxonomia", regla: "uber" }), "regla general");
  assert.equal(nombreDeOrigen({ origen: "local", regla: "local:3" }), "tu regla #3");
  assert.equal(nombreDeOrigen({ origen: "local", regla: null }), "tu regla");
  assert.equal(nombreDeOrigen({ origen: "manual", regla: "manual" }), "a mano");
  assert.equal(nombreDeOrigen({ origen: null }), "sin regla");
  assert.equal(nombreDeOrigen({ origen: "capa-nueva" }), "otra capa");
  for (const o of ["ambiguo", "lado", "par", "ligadura", "vivienda-mensual", "vivienda-mensual:resto"]) {
    assert.doesNotMatch(nombreDeOrigen({ origen: o }), /[:\-_]|^otra capa$/, o);
  }
  // El id, para el `title=`: la regla local entera, si no el origen; nada si no hay origen.
  assert.equal(idDeOrigen({ origen: "local", regla: "local:3" }), "local:3");
  assert.equal(idDeOrigen({ origen: "taxonomia", regla: "uber" }), "taxonomia");
  assert.equal(idDeOrigen({ origen: null }), null);
});

test("§NOM-5 · fechas cortas: «14 may»; lo que no es fecha vuelve tal cual", () => {
  assert.equal(fechaCorta("2026-05-14"), "14 may");
  assert.equal(fechaCorta("2026-01-02T10:11:12"), "2 ene");
  assert.equal(fechaCorta("2026-12-31"), "31 dic");
  assert.equal(fechaCorta(null), "");
  assert.equal(fechaCorta("ayer"), "ayer");
});

test("§NOM-6 · the module is pure (its only import is the pure date formatter) and no screen writes the names by hand", () => {
  const desde = (archivo) => [...readFileSync(join(LIB, archivo), "utf8").matchAll(/^(?:import|export)\b(?:[^;]*?\bfrom)?\s+"([^"]+)"/gm)]
    .map((m) => m[1]);
  assert.deepEqual(desde("nombres-del-hogar.mjs"), ["./fecha-palabras.mjs"]);
  assert.deepEqual(desde("fecha-palabras.mjs"), []);
  const pantallas = [
    "tablero-hogar-pantalla.mjs",
    ...readdirSync(join(LIB, "app-local", "pantallas")).filter((f) => f.endsWith(".mjs")).map((f) => join("app-local", "pantallas", f)),
  ];
  for (const rel of pantallas) {
    // Se juzga lo que corre: los comentarios pueden citar los nombres.
    const src = readFileSync(join(LIB, rel), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join("\n");
    for (const nombre of Object.values(NOMBRES_DE_CATEGORIA)) assert.ok(!src.includes(nombre), `${rel} escribe a mano «${nombre}»`);
    for (const o of ["regla general", "tu regla #", "a mano\"", "«a mano»"]) assert.ok(!src.includes(o), `${rel} escribe a mano «${o}»`);
    // Ni reformatea un id por su cuenta (lo que hacía `nombreDeCategoria` antes de vivir acá).
    assert.doesNotMatch(src, /replace\(\/\^\[a-z\]\+\\\./, `${rel} reformatea un id de categoría`);
  }
});

test("§NOM-7 · la ficha (recibo 0312): cosas, datos, papeles, cruces, meses y por qué se pide — y lo desconocido por su forma", () => {
  assert.equal(nombreDeEntidad("prestamo"), "Préstamo");
  assert.equal(nombreDeEntidad("tarjeta", { plural: true }), "Tarjetas");
  assert.equal(nombreDeCampo("prestamo", "dia-pago"), "Día de pago");
  assert.equal(nombreDeCampo("cuenta", "institucion"), "Carpeta de sus estados de cuenta", "el mismo dato se llama según la cosa");
  assert.equal(nombreDeCampo("tarjeta", "institucion"), "Carpeta de sus estados de cuenta");
  assert.equal(nombreDeCampo("tarjeta", "algo-nuevo"), "Algo nuevo");
  assert.equal(nombreDeFuente("estado-de-cuenta"), "Estado de cuenta");
  assert.equal(nombreDeFuente("declarado", { minuscula: true }), "de memoria");
  assert.equal(nombreDeCruce("coincide"), "✓ coincide con la calculada");
  assert.equal(mesCorto("2027-03"), "mar 2027");
  assert.equal(mesCorto("pronto"), "pronto");
  assert.match(porQueSePide("prestamo", "dia-pago"), /sin fecha/);
  assert.match(porQueSePide("tarjeta", "msi"), /el tablero lo usa/);
  // Toda bandera de las tres fichas tiene su nombre (las MISMAS banderas de la CLI).
  for (const [ent, bs] of Object.entries(BANDERAS_DE_SET)) for (const b of bs) assert.ok(Object.hasOwn(NOMBRES_DE_CAMPO[ent], b), `${ent}.${b}`);
  for (const f of FUENTES) assert.ok(Object.hasOwn(NOMBRES_DE_FUENTE, f), f);
});

test("§NOM-8 · «Los Huecos» de la app (recibo 0319): todo panel, toda cosa verificable y todo dato verificable tiene nombre", () => {
  for (const id of [...Object.keys(DEPENDENCIAS), TABLERO_SIN_TABLERO]) {
    assert.ok(Object.hasOwn(NOMBRES_DE_TABLERO, id), `el panel ${id} no tiene nombre`);
    assert.doesNotMatch(nombreDeTablero(id), /[:_]|^[a-z]/, id);
  }
  // Ningún nombre de un panel que ya no existe (una tabla que envejece en silencio), y dos paneles no se dicen igual.
  for (const id of Object.keys(NOMBRES_DE_TABLERO)) assert.ok(id === TABLERO_SIN_TABLERO || Object.hasOwn(DEPENDENCIAS, id), `${id} no está en DEPENDENCIAS`);
  assert.equal(new Set(Object.values(NOMBRES_DE_TABLERO)).size, Object.keys(NOMBRES_DE_TABLERO).length, "dos paneles con el mismo nombre");
  assert.equal(nombreDeTablero("tablero:algo-nuevo"), "Algo nuevo", "uno desconocido, por su forma");
  for (const ent of ENTIDADES_VERIFICABLES) assert.notEqual(nombreDeEntidad(ent), ent, `${ent} sin nombre`);
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const campo of Object.keys(campos)) {
      assert.ok(Object.hasOwn(NOMBRES_DE_CAMPO[ent] ?? {}, banderaDeCampo(campo)), `${ent}.${campo} (--${banderaDeCampo(campo)}) sin nombre`);
    }
  }
});

test("fraseDeResultado: una imagen que cuadra no pide confirmar el saldo; una que no cuadra del todo, sí (FIC-17 pieza 4)", () => {
  assert.equal(fraseDeResultado({ filas_nuevas: 4, verificacion: "cuadra", via: "ocr" }), fraseDeResultado({ filas_nuevas: 4, verificacion: "cuadra", via: "texto" }));
  assert.match(fraseDeResultado({ filas_nuevas: 4, verificacion: "explicable", via: "ocr" }), /Lo leímos de una imagen: confirma el saldo con tu estado\./);
  assert.doesNotMatch(fraseDeResultado({ filas_nuevas: 4, verificacion: "explicable", via: "texto" }), /imagen/);
});
