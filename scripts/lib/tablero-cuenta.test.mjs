// Tests de «LA CUENTA, PASO A PASO» (T2 de la puesta a punto, recibo 0390): cada plegable «De dónde
// sale cada cifra» del tablero de la app rehace su cuenta con operandos, lleva a los movimientos, la
// ficha o el estado, y no muestra ids. El contrato (`pagos-contrato` v5) MIDE la cuenta: una que no
// cuadra al centavo se rechaza, y las tres cifras que el tablero calcula la EXIGEN.
// Material SINTÉTICO (`tests/fixtures/tablero-hogar/sembrar.mjs`); ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { tableroCompacto, cuentaDeCifra } from "./tablero-hogar-pantalla.mjs";
import {
  validarModeloPagos, proyectarSinMontos, celda, paso, destino,
  VERSION_MODELO_PAGOS, CLAVES_DE_OPERANDO, DESTINOS_DE_PASO, MOTIVOS_DE_RECHAZO,
} from "./pagos-contrato.mjs";
import { NOMBRES_DE_OPERANDO, NOMBRES_DE_DESTINO } from "./nombres-del-hogar.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");

async function hogar(variante = "completo") {
  const dir = mkdtempSync(join(tmpdir(), "tablero-cuenta-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante });
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
  };
  return {
    pedir: () => manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta: {}, ctx }),
    leer: () => leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: ctx.bitacora }),
    fin: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const plegables = (html) => [...html.matchAll(/<details class="de-donde">([\s\S]*?)<\/details>/g)].map((m) => m[1]);
const texto = (html) => html.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
// Lo que delata a un id de desarrollador: un nombre de función, una decisión (`D-R2`, `D4`), un
// comando, una sección de spec o una palabra interna.
const RE_ID = /\b[a-z]+[A-Z][A-Za-z]+\b|\bD-[A-Z0-9]+\b|\bD[0-9]+\b|sh ops\/|piso b|reconciliar|§/;

test("CONTRATO v5: los operandos y los destinos se nombran en nombres-del-hogar (la igualdad se mide)", () => {
  assert.equal(VERSION_MODELO_PAGOS, 5);
  assert.deepEqual(Object.keys(NOMBRES_DE_OPERANDO).sort(), [...CLAVES_DE_OPERANDO].sort());
  assert.deepEqual(Object.keys(NOMBRES_DE_DESTINO).sort(), [...DESTINOS_DE_PASO].sort());
  for (const m of ["traza-invalida", "traza-no-cuadra", "traza-ausente"]) assert.ok(MOTIVOS_DE_RECHAZO.includes(m), m);
  // Una celda sin cuenta sigue byte a byte igual: `traza` sólo va cuando hay cuenta.
  assert.equal("traza" in celda({ centavos: 1, estado: "declarado", fuente: "declarado" }), false);
});

test("CONTRATO v5: la cuenta del modelo cuadra; una que no cuadra, una sin traza o una en un hueco se rechazan NOMBRADAS", async () => {
  const h = await hogar();
  try {
    const { modelo } = h.leer();
    assert.equal(validarModeloPagos(modelo).ok, true);
    const e = modelo.plan.escenarios.find((x) => x.a_deuda.estado === "derivado");
    assert.ok(e?.a_deuda.traza, "lo que va a deuda trae su cuenta");
    assert.deepEqual(e.a_deuda.traza.pasos.map((p) => p.clave), ["ingreso", "necesario", "libre-conservado", "apartados"]);

    const roto = structuredClone(modelo);
    const r = roto.plan.escenarios.find((x) => x.nombre === e.nombre);
    r.a_deuda.traza.pasos[1].celda.centavos += 1;
    assert.ok(validarModeloPagos(roto).errores.some((x) => x.motivo === "traza-no-cuadra" && x.ruta.endsWith(".a_deuda.traza")));

    const sinTraza = structuredClone(modelo);
    delete sinTraza.plan.escenarios.find((x) => x.nombre === e.nombre).a_deuda.traza;
    assert.ok(validarModeloPagos(sinTraza).errores.some((x) => x.motivo === "traza-ausente"));

    const hueco = structuredClone(modelo);
    hueco.plan.escenarios.find((x) => x.nombre === e.nombre).a_deuda = celda({ estado: "sin-dato", motivo: "gasto-no-medido", glosa: "x", traza: e.a_deuda.traza });
    assert.ok(validarModeloPagos(hueco).errores.some((x) => x.motivo === "traza-invalida"));

    // Sin montos no hay qué medir: la forma sigue valiendo y no viaja un solo centavo.
    const sin = proyectarSinMontos(modelo);
    assert.doesNotMatch(JSON.stringify(sin.plan.escenarios), /"centavos"/);
  } finally { h.fin(); }
});

test("CONTRATO v5: × y ÷ sólo cierran la cuenta y admiten el redondeo de ese paso", () => {
  const base = celda({ centavos: 1001, estado: "declarado", fuente: "declarado" });
  const conCuenta = (centavos, pasos) => celda({ centavos, estado: "derivado", fuente: "modelo", supuesto: "s", traza: { pasos } });
  const repartir = conCuenta(501, [paso("base", "ingreso-de", { celda: base, etiqueta: "Uno" }), paso("entre", "veces-que-cobras", { n: 2 })]);
  const fuera = conCuenta(600, [paso("base", "ingreso-de", { celda: base, etiqueta: "Uno" }), paso("entre", "veces-que-cobras", { n: 2 })]);
  const enMedio = conCuenta(10, [paso("entre", "veces-que-cobras", { n: 2 }), paso("mas", "ingreso", { celda: base })]);
  const motivos = (c) => {
    // Un modelo mínimo no es válido entero; se miden SÓLO los rechazos de la ruta de la celda.
    const errores = validarModeloPagos({ plan: { escenarios: [{ tope: base, a_deuda: c, elegido: true, por_lo_que_se_sabe: false, ordenes: [] }] } }).errores;
    return errores.filter((x) => x.ruta.startsWith("plan.escenarios[0].a_deuda")).map((x) => x.motivo);
  };
  assert.deepEqual(motivos(repartir), []);
  assert.deepEqual(motivos(fuera), ["traza-no-cuadra"]);
  assert.ok(motivos(enMedio).includes("traza-invalida"));
  assert.deepEqual(destino("gasto", { desde: "2026-09" }), { destino: "gasto", desde: "2026-09", hasta: "2026-09" });
});

test("cada plegable del tablero de la app dice su cuenta, lleva a algún lado y no muestra ids", async () => {
  const h = await hogar();
  try {
    const html = h.pedir().cuerpo;
    const ps = plegables(html);
    assert.equal(ps.length, 7);
    ps.forEach((p, i) => {
      assert.match(p, /class="cuenta-paso"/, `plegable ${i + 1} sin cuenta`);
      assert.match(p, /<a class="ir" href="|<button class="ir" type="submit">/, `plegable ${i + 1} no lleva a ningún lado`);
      assert.doesNotMatch(texto(p), RE_ID, `plegable ${i + 1} muestra un id: ${texto(p).match(RE_ID)?.[0]}`);
    });
    // Los destinos: los movimientos por GET con su periodo, la ficha por POST (la identidad en el cuerpo).
    assert.match(html, new RegExp(`<a class="ir" href="${RUTAS.gasto}\\?p=(mes&amp;mes|rango&amp;de)=\\d{4}-\\d{2}`));
    assert.match(html, new RegExp(`<form method="post" action="${RUTAS.registroFicha}"><input type="hidden" name="entidad" value="(tarjeta|prestamo)">`));
    assert.match(html, new RegExp(`<a class="ir" href="${RUTAS.registro}">`));
    assert.match(html, new RegExp(`<a class="ir" href="${RUTAS.presupuesto}">`));
    // La cuenta va exacta, con centavos, y termina en su `=`.
    const hoy = ps[0];
    assert.match(texto(hoy), /La cuenta: A deudas al mes en el plan Ingreso del mes calculado \$[\d,]+\.\d{2}/);
    assert.match(hoy, /data-op="igual"/);
    // Ningún id en el URL de un enlace: el periodo es un mes, jamás un nombre.
    for (const m of html.matchAll(/<a class="ir" href="([^"]+)"/g)) assert.doesNotMatch(m[1], /etiqueta|sint/i);
  } finally { h.fin(); }
});

test("la cara compacta del teléfono no cambia: sin cuenta ni enlaces (de sólo lectura), y sin montos no sale un centavo", async () => {
  const h = await hogar();
  try {
    const { tablero } = h.leer();
    for (const montos of [true, false]) {
      const html = tableroCompacto(tablero, { montos });
      assert.doesNotMatch(html, /cuenta-paso|class="ir"/);
    }
    // Sin `vinculos` no hay cuenta, aunque la celda la traiga.
    assert.equal(cuentaDeCifra("a-deudas-plan", tablero.hoy_.a_deuda.calculado, null), "");
    // Con vínculos y sin montos, los operandos van enmascarados.
    const sin = proyectarSinMontos(tablero);
    const c = cuentaDeCifra("a-deudas-plan", sin.hoy_.a_deuda.calculado, { registro: "/r" });
    assert.match(c, /·····/);
    assert.doesNotMatch(c, /\$\d/);
  } finally { h.fin(); }
});
