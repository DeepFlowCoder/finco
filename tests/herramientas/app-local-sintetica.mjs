#!/usr/bin/env node
// app-local-sintetica — vuelca CADA pantalla de la app local sobre ledgers SINTÉTICOS, para medirlas
// en un navegador de verdad (`node tests/herramientas/arnes-visual.mjs`). Ni un byte de `data/`: los
// ledgers, la raíz y la bitácora nacen en un temporal que se pasa por argumento.
//
// Dos semillas, las de las pruebas: la de categorizar (`tests/fixtures/categorizacion`, para grupos,
// colas, propuestas y vivienda) y el hogar (`tests/fixtures/tablero-hogar`, para gráficas, «ya lo
// pagué», el tablero y su «falta dato»). Los estados con efecto (simulado, robo, acuse) se alcanzan apretando los
// MISMOS formularios que dibuja la pantalla, como en `app-local.test.mjs`; simular no escribe.
//
// Usage: node tests/herramientas/app-local-sintetica.mjs <output-directory> (relative to the caller or absolute).
// Writes one HTML file per screen and prints its name and status.

import { correr } from "../../scripts/lib/verificar-receptor.mjs";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarLedger, lineaHashDe, TAR } from "../fixtures/categorizacion/ledgers-sinteticos.mjs";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../../scripts/lib/app-local/app.mjs";
import { tomarCandados } from "../../scripts/lib/candado-escritura.mjs";
import { sembrarSalud, sembrarSoloClasificacion, HOY_SALUD } from "../fixtures/salud/sembrar.mjs";
import { sembrarSuscripciones } from "../fixtures/suscripciones/sembrar.mjs";
import { sembrarSaldoHoy, pedidoSinteticoSaldo } from "../fixtures/saldo-hoy/sembrar.mjs";
import { pedidoSinteticoGasto } from "../fixtures/gasto-anotado/pedido.mjs";
import { autorDeEscritura } from "../../scripts/lib/escritura-real.mjs";
import { openLedger, insertEstado, insertTransacciones } from "../../scripts/lib/ledger.mjs";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";
import { tiraDeCuenta } from "../../scripts/lib/cobertura.mjs";
import { filaHistorial, textoHistorial } from "../fixtures/historial/registro.mjs";
import { leerTableroHogar } from "../../scripts/lib/tablero-hogar-disco.mjs";
import { renderPagos } from "../../scripts/lib/pagos-pantalla.mjs";
import { leerGastoTelefono } from "../../scripts/lib/gasto-telefono-disco.mjs";
import { paginaGastoTelefono } from "../../scripts/lib/gasto-telefono-pantalla.mjs";
import { paginaTableroTelefono, FORM_SALIR, RUTAS_PAGOS, VOLVER_AL_TABLERO, huellaDeFicha } from "../../scripts/lib/pagos-app.mjs";
import { paginaEntradaHogar, caraDelHogar } from "../../scripts/lib/hogar-pantalla.mjs";
import { paginaQuienEres, caraEnLaMac } from "../../scripts/lib/app-local/pantallas/quien.mjs";
import { eleccionesDeLaMac } from "../../scripts/lib/app-local/quien-mac.mjs";
import { juzgarPermisoHogar } from "../../scripts/lib/personas-hogar.mjs";
import { claseDeRuta } from "../../scripts/lib/rutas-hogar.mjs";
import { estadosMandadoPorElHogar } from "./sintetica-estados-hogar.mjs";
import { escribirAparatos } from "./app-local-sintetica-aparatos.mjs";
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
if (!process.argv[2]) { console.error("Usage: node tests/herramientas/app-local-sintetica.mjs <output-directory>"); process.exit(2); }
const salida = resolve(process.argv[2]);
mkdirSync(salida, { recursive: true });

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#124;": "|" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39|#124);/g, (m) => DESESC[m]);

/** Los formularios POST de una página: su acción, sus ocultos y sus botones (como el navegador). */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action: action.replace(/#bandeja$/, ""), dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
    botones: [...dentro.matchAll(/<button([^>]*)>/g)].map(([, a]) => ({ name: a.match(/ name="([^"]+)"/)?.[1] ?? null, value: desescapar(a.match(/ value="([^"]*)"/)?.[1] ?? "") })),
  }));
}
const formDe = (html, action, pred = () => true) => {
  const f = formularios(html).find((x) => x.action === action && pred(x));
  if (!f) throw new Error(`no hay formulario ${action}`);
  return f;
};

async function ladoCategorizar(tipo) {
  const dir = mkdtempSync(join(salida, `l-${tipo}-`));
  const db = join(dir, "l.sqlite");
  await sembrarLedger(tipo, db, { raiz: RAIZ });
  return { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), aplicado: join(dir, "aplicado.json"), etiquetas: join(dir, "etiquetas.json") };
}

// V4 (recibo 0395): toda raíz trae un registro de V3 SINTÉTICO, así la barra se mide con su forma más
// larga («v1.0.2 · instalada el 20 nov»); el commit es inventado y no apunta a nada.
const VERSION_SINT = { formato: 1, fase: "instalada", actual: { version: "v1.0.2", commit: "a".repeat(40) }, anterior: null, servicios: [], instalada_en: "2026-11-20T18:00:00Z" };
// `ordenar-estados.mjs` resolves a household from its working folder; `node --test` refuses the tree, so it runs from temp.
const correrDesdeTemp = (args, opciones) => correr(args, String(args[0]).endsWith("ordenar-estados.mjs") ? { ...opciones, cwd: process.env.TMPDIR ?? "/tmp" } : opciones);
const ctxDe = (rutas, extra = {}) => {
  if (extra.raiz) {
    mkdirSync(join(extra.raiz, "data"), { recursive: true, mode: 0o700 });
    writeFileSync(join(extra.raiz, "data/version-instalada.json"), JSON.stringify(VERSION_SINT), { mode: 0o600 });
  }
  return { rutas, hoy: HOY, apagar() {}, ejecutar: correrDesdeTemp, ...extra };
};
const pedir = (ctx, metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx });
const enviar = (ctx, form, { boton = null, extra = {} } = {}) => {
  const cuerpo = { ...form.ocultos, ...extra };
  if (boton?.name) cuerpo[boton.name] = boton.value;
  return pedir(ctx, "POST", form.action, { cuerpo });
};
const escribir = (nombre, r) => { writeFileSync(join(salida, `${nombre}.html`), r.cuerpo); console.log(`${nombre} · ${r.codigo}`); return r; };

// I7: todos los estados de actualidad, también el hueco y la espera retomada. Sólo fixtures.
{
  const dir = mkdtempSync(join(salida, 'saldo-fixture-'));
  const ctx = ctxDe(await sembrarSaldoHoy(dir, RAIZ));
  escribir('saldo-hoy-cuentas', pedir(ctx, 'GET', RUTAS.saldoHoy));
  escribir('saldo-hoy-captura', pedir(ctx, 'POST', RUTAS.saldoHoy, { cuerpo: { entidad: 'tarjeta', etiqueta: 'Alfa sint' } }));
  const sim = escribir('saldo-hoy-estimacion', pedir(ctx, 'POST', RUTAS.saldoHoySimular, { cuerpo: pedidoSinteticoSaldo() }));
  escribir('saldo-hoy-componentes', { ...sim, cuerpo: sim.cuerpo.replaceAll('<details>', '<details open>') });
  escribir('saldo-hoy-neto', pedir(ctx, 'POST', RUTAS.saldoHoySimular, { cuerpo: pedidoSinteticoSaldo({ 'c.pagos': '' }) }));
  const espera = escribir('saldo-hoy-espera', pedir(ctx, 'POST', RUTAS.saldoHoySimular, { cuerpo: pedidoSinteticoSaldo({ tipo: 'desconocido' }) }));
  escribir('saldo-hoy-guardada', await enviar(ctx, formDe(espera.cuerpo, RUTAS.saldoHoyGuardar)));
  escribir('saldo-hoy-retomar', pedir(ctx, 'POST', RUTAS.saldoHoy, { cuerpo: { entidad: 'tarjeta', etiqueta: 'Alfa sint', retomar_fecha: HOY } }));
  escribir('saldo-hoy-debito', pedir(ctx, 'POST', RUTAS.saldoHoy, { cuerpo: { entidad: 'cuenta', etiqueta: 'Débito sintético' } }));
}

// I8: anotar un gasto — vacío, revisión, duplicado, guardado con lista, corrección y retiro. Sólo fixtures.
{
  const dir = mkdtempSync(join(salida, 'anotar-fixture-'));
  const ctx = ctxDe(await sembrarSaldoHoy(dir, RAIZ), { quien: 'pareja:telefono', via: 'hogar' });
  escribir('anotar-vacio', pedir(ctx, 'GET', RUTAS.anotar));
  escribir('anotar-csv', await pedir(ctx, 'GET', RUTAS.anotar, { consulta: { via: 'csv' } }));
  const sim = escribir('anotar-revisar', pedir(ctx, 'POST', RUTAS.anotarSimular, { cuerpo: { op: 'anotar', ...pedidoSinteticoGasto() } }));
  await enviar(ctx, formDe(sim.cuerpo, RUTAS.anotarGuardar));
  for (const extra of [{ medio: 'efectivo', importe: '85.50', concepto: 'Mercado sintético', categoria: 'gasto.despensa' }, { medio: 'tarjeta|Alfa sint', fecha: '2026-10-03', importe: '1999.99', concepto: 'Compra con un concepto largo que debe partirse en el teléfono sin desbordar' }, { medio: 'tarjeta|Beta sint', moneda: 'USD', importe: '12' }]) {
    const s = pedir(ctx, 'POST', RUTAS.anotarSimular, { cuerpo: { op: 'anotar', ...pedidoSinteticoGasto(extra) } });
    await enviar(ctx, formDe(s.cuerpo, RUTAS.anotarGuardar));
  }
  escribir('anotar-duplicado', pedir(ctx, 'POST', RUTAS.anotarSimular, { cuerpo: { op: 'anotar', ...pedidoSinteticoGasto() } }));
  const lista = escribir('anotar-lista', pedir(ctx, 'GET', RUTAS.anotar));
  escribir('anotar-corregir', await enviar(ctx, formDe(lista.cuerpo, RUTAS.anotar)));
  const retirar = escribir('anotar-retirar', await enviar(ctx, formDe(lista.cuerpo, RUTAS.anotarSimular, (f) => f.ocultos.op === 'retirar')));
  escribir('anotar-retirada', await enviar(ctx, formDe(retirar.cuerpo, RUTAS.anotarGuardar)));
}

// «Escríbelo en una línea»: lo leído completo, lo que queda por revisar (largo, para el teléfono), completar y el modo «revisar».
{
  const dir = mkdtempSync(join(salida, 'linea-fixture-'));
  const ctx = ctxDe(await sembrarSaldoHoy(dir, RAIZ), { quien: 'pareja:telefono', via: 'hogar' });
  escribir('anotar-linea-vacia', pedir(ctx, 'GET', RUTAS.anotar));
  escribir('anotar-linea-resultado', pedir(ctx, 'POST', RUTAS.anotarLinea, { cuerpo: { texto: '230 tacos beta\n85.50 mercado efectivo ayer\n1.250 súper\nCompra con un concepto largo que no dice cuánto fue ni con qué se pagó y que debe partirse en el teléfono sin desbordar' } }));
  const lista = escribir('anotar-linea-por-revisar', pedir(ctx, 'GET', RUTAS.anotar));
  escribir('anotar-linea-completar', await enviar(ctx, formDe(lista.cuerpo, RUTAS.anotarLineaCompletar)));
  escribir('anotar-linea-revisar', pedir({ ...ctx, modoDeLinea: 'revisar' }, 'POST', RUTAS.anotarLinea, { cuerpo: { texto: '99 cine beta' } }));
}

// I9: ambigüedad real del juez, revisión, vínculo, reversión y rechazo; no estados dibujados a mano.
{
  const dir = mkdtempSync(join(salida, 'casado-fixture-'));
  const rutas = await sembrarSaldoHoy(dir, RAIZ);
  const ctx = ctxDe(rutas, { quien: 'pareja:telefono', via: 'hogar' });
  const sim = pedir(ctx, 'POST', RUTAS.anotarSimular, { cuerpo: { op: 'anotar', ...pedidoSinteticoGasto() } });
  await enviar(ctx, formDe(sim.cuerpo, RUTAS.anotarGuardar));
  const db = openLedger(rutas.db);
  try {
    db.exec('BEGIN');
    const sha = '9'.repeat(64);
    const id = insertEstado(db, { institucion: 'santander/Beta', periodo: '2026-10', archivo: 'sintetico.pdf', origen_sha256: sha, formato: 'pdf', ingerido_en: '2026-10-06T12:00:00Z' });
    insertTransacciones(db, id, [
      { fecha: '2026-10-05', descripcion: 'Primera compra sintética de librería', monto_centavos: -32000, moneda: 'MXN' },
      { fecha: '2026-10-05', descripcion: 'Segunda compra sintética con el mismo importe', monto_centavos: -32000, moneda: 'MXN' },
    ], sha);
    db.exec('COMMIT');
  } finally { db.close(); }
  const ambigua = escribir('anotar-casado-ambiguo', pedir(ctx, 'GET', RUTAS.anotar));
  escribir('registro-casado', pedir(ctx, 'GET', RUTAS.registro));
  const revision = escribir('anotar-casado-revisar', await enviar(ctx, formDe(ambigua.cuerpo, RUTAS.anotarSimular, (f) => f.ocultos.op === 'vincular')));
  const confirmada = escribir('anotar-casado-confirmado', await enviar(ctx, formDe(revision.cuerpo, RUTAS.anotarGuardar)));
  const reabrir = await enviar(ctx, formDe(confirmada.cuerpo, RUTAS.anotarSimular, (f) => f.ocultos.op === 'revertir'));
  escribir('anotar-casado-reabrir', reabrir);
  const reabierta = await enviar(ctx, formDe(reabrir.cuerpo, RUTAS.anotarGuardar));
  const distintos = escribir('anotar-casado-distintos', await enviar(ctx, formDe(reabierta.cuerpo, RUTAS.anotarSimular, (f) => f.ocultos.op === 'distintos')));
  escribir('anotar-casado-rechazado', await enviar(ctx, formDe(distintos.cuerpo, RUTAS.anotarGuardar)));
}

escribir("hogar-entrada", { codigo: 200, cuerpo: paginaEntradaHogar() });
escribir("hogar-rechazo", { codigo: 403, cuerpo: paginaEntradaHogar("sin-sesion") });

// Los bloques que fueron «Salud de tus datos» (FIC-101) en su destino: datos parciales, sin libro y «Cuenta por mes» abierto.
{
  const dir = mkdtempSync(join(salida, "salud-"));
  const rutas = sembrarSalud(dir);
  const ctx = ctxDe(rutas, { raiz: dir, hoy: HOY_SALUD });
  const r = escribir("estados-salud", await pedir(ctx, "GET", RUTAS.estados));
  if (r.codigo !== 200) throw new Error(`estados sintéticos: ${r.errores?.join(",") ?? r.codigo}`);
  escribir("ficha-0408-pendientes", pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "tarjeta", modo: "editar", etiqueta: "Tarjeta sintética" } }));
  escribir("registro-0408-pendientes", pedir(ctx, "GET", RUTAS.registro));
  escribir("estados-salud-mapas", { ...r, cuerpo: r.cuerpo.replaceAll('<details class="sal-pliego"', '<details open class="sal-pliego"') });
  escribir("estados-salud-sin-libro", await pedir({ ...ctx, rutas: { ...rutas, db: join(dir, "ausente.sqlite") } }, "GET", RUTAS.estados));
  escribir("compras-salud", pedir(ctx, "GET", RUTAS.ordenarCompras, { consulta: { mes: "2026-03" } })); escribir("novedades-salud", pedir(ctx, "GET", RUTAS.novedades));
  escribir("actividad-salud", await pedir(ctx, "GET", RUTAS.anotar, { consulta: { via: "csv" } }));
}

// PP1: sin pendientes aunque queden compras por ordenar; reglas ilegibles sólo afectan su informe.
{
  const dir = mkdtempSync(join(salida, "pp1-"));
  const rutas = sembrarSoloClasificacion(dir);
  const ctx = ctxDe(rutas, { raiz: dir, hoy: HOY_SALUD });
  escribir("pp1-registro", pedir(ctx, "GET", RUTAS.registro));
  escribir("pp1-ficha", pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "cuenta", modo: "editar", etiqueta: "Cuenta sintética" } }));
  writeFileSync(rutas.local, "JSON sintético ilegible");
  if (readFileSync(rutas.local, "utf8") !== "JSON sintético ilegible") throw new Error("PP1: fixture ilegible no escrita");
  escribir("pp1-registro-categorias-ilegibles", pedir(ctx, "GET", RUTAS.registro));
  escribir("pp1-compras-categorias-ilegibles", pedir(ctx, "GET", RUTAS.ordenarCompras, { consulta: { mes: "2026-04" } }));
}

// V2: el rechazo por libro futuro viste el mismo kit que los demás rechazos.
{
  const ctx = ctxDe(await ladoCategorizar("grupos"));
  const db = openLedger(ctx.rutas.db);
  try { db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("9999_futuro_sintetico.sql", "sintetico"); }
  finally { db.close(); }
  escribir("rechazo-esquema", pedir(ctx, "POST", RUTAS.gruposGuardar, { cuerpo: {} }));
}

// A2: todos los estados del historial usan exclusivamente este registro sintético.
{
  const dir = mkdtempSync(join(salida, "historial-"));
  const ruta = join(dir, "registro.log");
  const ctx = ctxDe({ historial: ruta });
  escribir("historial-ausente", pedir(ctx, "GET", RUTAS.historial));
  writeFileSync(ruta, "");
  escribir("historial-vacio", pedir(ctx, "GET", RUTAS.historial));
  const filas = [filaHistorial(), filaHistorial({ quien: "pareja", dispositivo: "telefono", via: "hogar" }),
    filaHistorial({ escrito: false }), filaHistorial({ escrito: false, exit: 1 }), filaHistorial({ exit: 1 }),
    { comando: "onboarding-modelo", inicio: "2026-10-06T01:00:00Z", exit: 0 }];
  writeFileSync(ruta, textoHistorial(filas) + "{incompleta");
  escribir("historial", pedir(ctx, "GET", RUTAS.historial));
  writeFileSync(ruta, textoHistorial(Array.from({ length: 51 }, () => filaHistorial())));
  escribir("historial-primera", pedir(ctx, "GET", RUTAS.historial));
  escribir("historial-ultima", pedir(ctx, "GET", RUTAS.historial, { consulta: { pagina: "2" } }));
  escribir("historial-ilegible", pedir(ctxDe({ historial: dir }), "GET", RUTAS.historial));
}

// ── categorizar: portada, grupos (elegir · simulado · robo · acuse), colas y propuestas ──────────
{
  const ctx = ctxDe(await ladoCategorizar("grupos"));
  escribir("portada", pedir(ctx, "GET", RUTAS.portada));
  escribir("ordenar-compras", pedir(ctx, "GET", RUTAS.ordenarCompras, { consulta: { mes: "2026-03" } }));
  escribir("ordenar-compras-sin-datos", pedir(ctx, "GET", RUTAS.ordenarCompras, { consulta: { mes: "2099-01" } }));
  const g = escribir("grupos", pedir(ctx, "GET", RUTAS.grupos));
  const menu = formDe(g.cuerpo, RUTAS.gruposSimular);
  const compras = menu.botones.find((b) => b.value === "gasto.compras");
  escribir("grupos-simulado", enviar(ctx, menu, { boton: compras }));
  // El robo: el segundo grupo con «compras» le quita filas a otra categoría (la prueba §ID-2).
  const saltado = enviar(ctx, formDe(g.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar"));
  escribir("grupos-acuse", saltado);
  escribir("rechazo-caducada", enviar(ctx, formDe(g.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar")));
  const candado = tomarCandados([ctx.rutas.db], autorDeEscritura({ quien: "sintetico:mac", acto: "regla.guardar" }), []);
  try { escribir("rechazo-candado", pedir(ctx, "POST", RUTAS.gruposGuardar, { cuerpo: {} })); }
  finally { candado.liberar(); }
  const menu2 = formDe(saltado.cuerpo, RUTAS.gruposSimular);
  escribir("grupos-robo", enviar(ctx, menu2, { boton: menu2.botones.find((b) => b.value === "gasto.compras") }));
  const cola = escribir("cola-sueltas", pedir(ctx, "GET", RUTAS.cola, { consulta: { c: "sueltas" } }));
  const f = formDe(cola.cuerpo, RUTAS.colaSimular);
  const primera = [...f.dentro.matchAll(/name="(r\.[0-9a-f]+)"/g)][0][1];
  escribir("cola-sueltas-simulada", enviar(ctx, f, { extra: { [primera]: "gasto.compras" } }));
  escribir("cola-liquidacion", pedir(ctx, "GET", RUTAS.cola, { consulta: { c: "liquidacion" } }));
  // Las ETIQUETAS (recibo 0346): la historia, la simulación con una casilla y un selector, y el
  // guardado con su token (la pantalla vuelve a «sin asignar» en otra fila, para medir el estado).
  const et = escribir("etiquetas", pedir(ctx, "GET", RUTAS.etiquetas));
  const fe = formDe(et.cuerpo, RUTAS.etiquetasSimular);
  const primeraB = [...fe.dentro.matchAll(/name="b\.([0-9a-f]+)"/g)][0][1];
  const segundaA = [...fe.dentro.matchAll(/name="a\.([0-9a-f]+)"/g)][1][1];
  escribir("etiquetas-simulada", enviar(ctx, fe, { extra: { [`b.${primeraB}`]: "1", [`a.${segundaA}`]: "hermano" } }));
}
// ── categorizar: una regla GUARDADA con el segundo «sí», en su propio ledger (escribe en el temporal
// y no debe mover las pantallas de arriba): el acuse y la cifra que subió.
{
  const ctx = ctxDe(await ladoCategorizar("grupos"));
  const g = pedir(ctx, "GET", RUTAS.grupos);
  const saltado = enviar(ctx, formDe(g.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "saltar"));
  const menu = formDe(saltado.cuerpo, RUTAS.gruposSimular);
  const robo = enviar(ctx, menu, { boton: menu.botones.find((b) => b.value === "gasto.compras") });
  const guardar = formDe(robo.cuerpo, RUTAS.gruposGuardar, (f) => f.ocultos.accion === "categoria");
  escribir("grupos-guardado", enviar(ctx, guardar, { boton: guardar.botones[0] }));
}
{
  const ctx = ctxDe(await ladoCategorizar("boda"));
  escribir("cola-boda", pedir(ctx, "GET", RUTAS.cola, { consulta: { c: "boda" } }));
}
{
  // Las propuestas nacen de una regla y de dos correcciones a mano del mismo comercio (§ID-PROP).
  const rutas = await ladoCategorizar("propuestas");
  const ctx = ctxDe(rutas);
  escribir("propuestas-vacia", pedir(ctx, "GET", RUTAS.propuestas));
  const json = (x) => `${JSON.stringify(x, null, 2)}\n`;
  writeFileSync(rutas.local, json({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }] }));
  const h1 = await lineaHashDe(rutas.db, "ZORVEX VELMONTE", { raiz: RAIZ });
  const h2 = await lineaHashDe(rutas.db, "ZORVEX NORTE", { raiz: RAIZ });
  writeFileSync(rutas.store, json({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
  const p = escribir("propuestas", pedir(ctx, "GET", RUTAS.propuestas));
  escribir("propuestas-simulada", enviar(ctx, formDe(p.cuerpo, RUTAS.propuestasSimular)));
}
{
  // Vivienda: la regla del total se declara por la terminal (el total va por STDIN), como en §ID-5.
  const rutas = await ladoCategorizar("vivienda");
  const ctx = ctxDe(rutas);
  const sinRegla = escribir("vivienda-sin-regla", pedir(ctx, "GET", RUTAS.vivienda));
  // Declararla por la PANTALLA se simula (PR 3, recibo 0335); la de abajo la declara la terminal.
  escribir("vivienda-declarar-simulada", enviar(ctx, formDe(sinRegla.cuerpo, RUTAS.viviendaDeclararSimular), { extra: { total: "9000", tolerancia: "100", carpetas: "debito" } }));
  const r = spawnSync(process.execPath, ["scripts/categorizacion-local.mjs", "vivienda", "--db", rutas.db, "--local", rutas.local, "--hoy", HOY, "--debito", "--confirmar"],
    { cwd: RAIZ, encoding: "utf8", input: "9000\n100\n" });
  if (r.status !== 0) throw new Error(`no se declaró la vivienda sintética: ${r.stderr}`);
  const lista = escribir("vivienda", pedir(ctx, "GET", RUTAS.vivienda));
  const mes = lista.cuerpo.match(/href="\/vivienda\?mes=([0-9-]+)"/)?.[1];
  if (mes) {
    const m = escribir("vivienda-mes", pedir(ctx, "GET", RUTAS.vivienda, { consulta: { mes } }));
    const fv = formDe(m.cuerpo, RUTAS.viviendaSimular);
    const linea = fv.dentro.match(/name="linea_hash" value="([^"]+)"/)[1];
    escribir("vivienda-simulada", enviar(ctx, fv, { extra: { linea_hash: linea } }));
  }
  escribir("vivienda-quitar-simulada", enviar(ctx, formDe(lista.cuerpo, RUTAS.viviendaQuitarSimular)));
}
// ── las reglas locales (P5) y aplicar al libro (PR 3, recibo 0335): ver, simular una regla, guardarla
// y quitar otra; probar y aplicar (aplicar escribe la capa del libro TEMPORAL por el hijo).
{
  const rutas = await ladoCategorizar("grupos");
  const ctx = ctxDe(rutas);
  writeFileSync(rutas.local, `${JSON.stringify({ version: 1, reglas: [{ texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], importes_centavos: [40000], nota: "sintetica", declarada_en: HOY }, { texto: "nadaquecasa", categoria: "gasto.servicios", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] }, null, 2)}\n`);
  escribir("portada-con-reglas", pedir(ctx, "GET", RUTAS.portada));
  const reglas = escribir("reglas", pedir(ctx, "GET", RUTAS.reglas));
  const sim = escribir("reglas-simulada", enviar(ctx, formDe(reglas.cuerpo, RUTAS.reglasSimular), { extra: { texto: "platafx", categoria: "gasto.suscripciones", lado: "cargo", carpetas: "elegir", [`i.${TAR}`]: "1" } }));
  escribir("reglas-no-entra", enviar(ctx, formDe(reglas.cuerpo, RUTAS.reglasSimular), { extra: { texto: "pl", categoria: "", lado: "", carpetas: "debito" } }));
  escribir("reglas-quitar-simulada", enviar(ctx, formDe(reglas.cuerpo, RUTAS.reglasQuitarSimular, (f) => f.ocultos.n === "2")));
  escribir("reglas-guardada", enviar(ctx, formDe(sim.cuerpo, RUTAS.reglasGuardar)));
  const aplicar = escribir("aplicar", pedir(ctx, "GET", RUTAS.aplicar));
  const probado = escribir("aplicar-probado", await enviar(ctx, formDe(aplicar.cuerpo, RUTAS.aplicarSimular)));
  escribir("aplicar-aplicado", await enviar(ctx, formDe(probado.cuerpo, RUTAS.aplicarGuardar)));
}

// ── el hogar: «ya lo pagué» (lista y simulado) y el tablero ────────────────────────────
{
  const dir = mkdtempSync(join(salida, "hogar-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  escribir("tablero", pedir(ctx, "GET", RUTAS.tablero));
  // «Tu semana» (FIC-34: sus dos enlaces miden 44 px): sin este estado la medición no la veía.
  escribir("semana", pedir(ctx, "GET", RUTAS.semana));
  const p = escribir("pagos", pedir(ctx, "GET", RUTAS.pagos));
  const fp = formDe(p.cuerpo, RUTAS.pagosSimular);
  const tipo = fp.dentro.match(/<button[^>]* name="tipo" value="([^"]+)"/)[1];
  escribir("pagos-simulado", enviar(ctx, fp, { extra: { tipo, fecha: HOY } }));
  // La puerta del TELÉFONO sobre el MISMO hogar (con y sin permiso de montos): su medida a 360 px es
  // la del teléfono (D-6, recibo 0317), no la de la Mac. TAL CUAL la sirve la puerta (PR 6, D2,
  // recibo 0362): «/» es el tablero del diseño con su selector y «Salir», y «Pagos y deuda» va
  // detrás de su enlace, en `/pagos`, con la vuelta al tablero.
  const t = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, asesor: false });
  const rutasTel = { inicio: RUTAS_PAGOS.inicio, pagos: RUTAS_PAGOS.pagos, planear: RUTAS_PAGOS.planear, ficha: (f) => `${RUTAS_PAGOS.ficha}${huellaDeFicha(f)}`, gasto: RUTAS_PAGOS.gasto };
  for (const montos of [true, false]) {
    escribir(`telefono-${montos ? "montos" : "sin"}`, { codigo: 200, cuerpo: paginaTableroTelefono(t.tablero, { cobertura: t.modelo.cobertura, montos, rutas: rutasTel, abajo: FORM_SALIR }) });
    escribir(`telefono-pagos-${montos ? "montos" : "sin"}`, { codigo: 200, cuerpo: renderPagos(t.modelo, { montos, rutas: rutasTel, abajo: FORM_SALIR, volver: VOLVER_AL_TABLERO }) });
  }
  // La misma portada con los avisos de tus límites (FC-Entry 058), sobre el hogar de `LIMITES_SINT`.
  const dl = mkdtempSync(join(salida, "limites-"));
  await sembrarHogar(join(dl, "l.sqlite"), { raiz: RAIZ, variante: "limites" });
  const tl = leerTableroHogar({ dbPath: join(dl, "l.sqlite"), raiz: dl, hoy: HOY, asesor: false });
  for (const montos of [true, false]) {
    escribir(`telefono-limites-${montos ? "montos" : "sin"}`, { codigo: 200, cuerpo: paginaTableroTelefono(tl.tablero, { cobertura: tl.modelo.cobertura, montos, rutas: rutasTel, abajo: FORM_SALIR }) });
  }
  // P3 · la cara de --hogar (H13) sobre las MISMAS pantallas: el compositor del receptor con el juez del
  // servidor, para la pareja en lectura y con escritura y para el capitán. Personas inventadas.
  const lista = (rol) => [{ login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
    { login: "pareja@ejemplo.invalid", persona: "pareja", nombre: "Pareja sintética", rol }];
  const cara = (nombre, r, persona, rol) => {
    const l = lista(rol), login = l.find((x) => x.persona === persona).login;
    const clase = (m, ru, c) => ({ ok: juzgarPermisoHogar({ login, metodo: m, ruta: ru, cuerpo: c }, l).ok, clase: claseDeRuta(m, ru, c) });
    return escribir(nombre, { codigo: r.codigo, cuerpo: caraDelHogar(r.cuerpo, { persona: l.find((x) => x.persona === persona), clase }) });
  };
  // El receptor de --hogar despacha con `via: "hogar"` (su cara ya lleva «Novedades»: la barra no repite la versión).
  const hogar = { ...ctx, via: "hogar" };
  cara("hogar-tablero-lectura", pedir(hogar, "GET", RUTAS.tablero), "pareja", "lectura");
  cara("hogar-pagos-escritura", pedir(hogar, "GET", RUTAS.pagos), "pareja", "escritura");
  cara("hogar-ficha-escritura", pedir(hogar, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "tarjeta", etiqueta: "Alfa sint", modo: "editar" } }), "pareja", "escritura");
  cara("hogar-tablero-capitan", pedir(hogar, "GET", RUTAS.tablero), "titular", "escritura");
  // FIC-83: «Tus estados de cuenta» tal como el capitán la ve por la puerta del hogar (sólo manda).
  const raizVacia = join(dir, "raiz-estados-vacia"); mkdirSync(join(raizVacia, "data", "estados_cuenta"), { recursive: true }); // para que la lista de la bandeja se lea de verdad
  for (const [quien, persona] of [["titular", "capitan"], ["pareja", "pareja"]]) cara(`hogar-estados-${persona}`, await pedir({ ...hogar, raiz: raizVacia, quien: `${quien}:telefono` }, "GET", RUTAS.estados), quien, "escritura");
  cara("hogar-novedades", pedir(hogar, "GET", RUTAS.novedades), "pareja", "lectura");
  // «¿Quién eres?» en la Mac (recibo 0396): la elección y la cara de la Mac, con las MISMAS personas.
  escribir("mac-quien", { codigo: 200, cuerpo: paginaQuienEres({ elecciones: eleccionesDeLaMac(lista("escritura")), destino: RUTAS.tablero }) });
  escribir("mac-tablero-pareja", { codigo: 200, cuerpo: caraEnLaMac(pedir(ctx, "GET", RUTAS.tablero).cuerpo, eleccionesDeLaMac(lista("escritura"))[1]) });
  escribir("mac-tablero-capitan", { codigo: 200, cuerpo: caraEnLaMac(pedir(ctx, "GET", RUTAS.tablero).cuerpo, eleccionesDeLaMac(lista("escritura"))[0]) });
  escribir("novedades", pedir(ctx, "GET", RUTAS.novedades));
  await escribirAparatos({ escribir, pedir, ctx, personas: lista("escritura"), salida });
}

// ── fijar el nivel desde el tablero (D-9, recibo 0315): mirar otro nivel, simular fijarlo y
// guardarlo, en su propio hogar (guardar escribe por el hijo).
{
  const dir = mkdtempSync(join(salida, "nivel-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  const mira = escribir("tablero-nivel-agresivo", pedir(ctx, "GET", RUTAS.tablero, { consulta: { nivel: "agresivo" } }));
  const sim = escribir("tablero-nivel-simulado", enviar(ctx, formDe(mira.cuerpo, RUTAS.nivelSimular)));
  escribir("tablero-nivel-guardado", await enviar(ctx, formDe(sim.cuerpo, RUTAS.nivelGuardar)));
}

// ── «Armar escenario» (recibo 0331): los valores del plan, un escenario recalculado (con un recorte
// por categoría y el orden a mano), un campo que no se entiende, «Usar este escenario» simulado y
// guardado, en su propio hogar (guardar escribe por el hijo).
{
  const dir = mkdtempSync(join(salida, "escenario-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  const vista = escribir("escenario", pedir(ctx, "GET", RUTAS.escenario));
  const recorte = vista.cuerpo.match(/name="(r\.[^"]+)"/)?.[1];
  const marcada = vista.cuerpo.match(/name="(pos\.[^"]+)"[^>]*value="(\d+)"/g)?.at(-1)?.match(/name="([^"]+)"/)[1];
  const movido = escribir("escenario-recalculado", enviar(ctx, formDe(vista.cuerpo, RUTAS.escenario), {
    extra: { nivel: "30", extra: "1500", colchon: "1", ...(recorte ? { [desescapar(recorte)]: "0" } : {}), orden: "manual", ...(marcada ? { [desescapar(marcada)]: "1" } : {}) },
  }));
  escribir("escenario-error", enviar(ctx, formDe(vista.cuerpo, RUTAS.escenario), { extra: { nivel: "ciento", extra: "mil" } }));
  const sim = escribir("escenario-simulado", enviar(ctx, formDe(movido.cuerpo, RUTAS.escenarioSimular)));
  escribir("escenario-guardado", await enviar(ctx, formDe(sim.cuerpo, RUTAS.escenarioGuardar)));
}

// ── «Tu gasto» (§5 de la hoja de ruta del asesor): los siete bloques sobre el hogar con más categorías.
{
  const dir = mkdtempSync(join(salida, "gasto-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "categorias" });
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  escribir("gasto", pedir(ctx, "GET", RUTAS.gasto));
  // Con una categoría elegida se abre el panel de comercios y movimientos (fila 9a del diseño).
  escribir("gasto-categoria", pedir(ctx, "GET", RUTAS.gasto, { consulta: { cat: "gasto.viajes" } }));
  escribir("presupuesto", pedir(ctx, "GET", RUTAS.presupuesto));
  const telefono = leerGastoTelefono({ dbPath: db, raiz: dir, hoy: HOY, categorizacion: { taxonomyPath: ctx.rutas.taxonomia, localPath: ctx.rutas.local, storePath: ctx.rutas.store } });
  if (!telefono.ok) throw new Error("gasto-telefono sintetico ilegible");
  escribir("gasto-telefono", { codigo: 200, cuerpo: paginaGastoTelefono(telefono, { montos: true }) });
}

// ── «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`, PR 6): la pantalla recién abierta,
// con decisiones guardadas (Atención, Ya decidiste, una huérfana), todo desplegado, «Ver qué pasaría»
// simulado, guardado con su acuse y el guardar caducado; sobre el hogar sintético con suscripciones,
// comisiones y posibles inventados (`tests/fixtures/suscripciones`), con los dos stores en el temporal.
{
  const nuevo = mkdtempSync(join(salida, "suscripciones-vacia-"));
  const vacia = await sembrarSuscripciones(nuevo, { raiz: RAIZ, decisiones: false });
  escribir("suscripciones-vacia", pedir(ctxDe(vacia.rutas, { raiz: nuevo }), "GET", RUTAS.suscripciones));
  const dir = mkdtempSync(join(salida, "suscripciones-"));
  const { rutas, anclas } = await sembrarSuscripciones(dir, { raiz: RAIZ });
  const ctx = ctxDe(rutas, { raiz: dir });
  const s = escribir("suscripciones", pedir(ctx, "GET", RUTAS.suscripciones));
  if (s.codigo !== 200) throw new Error(`suscripciones sintéticas: ${s.errores?.join(",") ?? s.codigo}`);
  escribir("suscripciones-abierta", { ...s, cuerpo: s.cuerpo.replaceAll("<details>", "<details open>").replaceAll('<details class="sus-pliego">', '<details class="sus-pliego" open>') });
  const cancelar = [...s.cuerpo.matchAll(/name="(d\.[0-9a-f]+)" value="cancelar"/g)].map((m) => m[1]);
  const marcado = { [cancelar[0]]: "cancelar", [cancelar[2]]: "cancelar", [`q.${anclas.huerfana}`]: "1" };
  const sim = escribir("suscripciones-simulada", pedir(ctx, "POST", RUTAS.suscripcionesSimular, { cuerpo: marcado }));
  const guardar = formDe(sim.cuerpo, RUTAS.suscripcionesGuardar);
  escribir("suscripciones-guardada", enviar(ctx, guardar));
  escribir("suscripciones-caducada", enviar(ctx, guardar));
}

// ── el tablero lleva a la ficha (Altas PR 4, recibo 0313): un «falta dato» de cada cosa, y la ficha
// que abre su «Completar» (abrir no escribe). Desde el recibo 0359 los pagos «sin fecha» (la tarjeta)
// ya no llevan botón en el tablero: el renglón agregado lleva a `/registro` y el «Completar» se
// aprieta AHÍ; el de la cuenta (una meta) sigue siendo un botón del tablero.
{
  const dir = mkdtempSync(join(salida, "falta-dato-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "falta-dato" });
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  const t = escribir("tablero-falta-dato", pedir(ctx, "GET", RUTAS.tablero));
  const reg = pedir(ctx, "GET", RUTAS.registro);
  escribir("ficha-desde-tablero-tarjeta", enviar(ctx, formDe(reg.cuerpo, RUTAS.registroFicha, (f) => f.ocultos.entidad === "tarjeta")));
  escribir("paso-desde-tablero-cuenta", enviar(ctx, formDe(t.cuerpo, RUTAS.registro, (f) => f.ocultos.entidad === "cuenta")));
}

// ── «Tu registro» y la ficha (Altas PR 3, recibo 0312) ───────────────────────────────────────────
// Leer, abrir y simular sobre el hogar sintético con metas (no escriben); GUARDAR, sobre un hogar
// armado por la CLI en su propio temporal (el modelo del hogar sembrado a mano no tiene store de
// sesiones del que re-proyectar).
{
  const dir = mkdtempSync(join(salida, "registro-"));
  const db = join(dir, "l.sqlite");
  await sembrarHogar(db, { raiz: RAIZ, variante: "metas" });
  const ctx = ctxDe({ db, sesiones: join(dir, "s.jsonl"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    { raiz: dir, bitacora: join(dir, "asesor") });
  const reg = escribir("registro", pedir(ctx, "GET", RUTAS.registro));
  escribir("ingreso", pedir(ctx, "GET", RUTAS.registroIngreso));
  // P6 (recibo 0425): «Completar» de lo que el tablero pide abre el paso de la cuenta; la ficha en ese
  // campo es la del editor avanzado, que se sigue midiendo: se abre con el mismo pedido de siempre.
  // FIC-17 pieza 2: ya no hay panel «lo que el tablero pide»; la ficha de un préstamo se abre desde «Ver todos tus datos».
  const deEditar = formularios(reg.cuerpo).find((f) => f.action === RUTAS.registroFicha && f.ocultos.entidad === "prestamo" && f.ocultos.modo === "editar");
  if (!deEditar) throw new Error("registro: no hay una ficha de préstamo que abrir");
  const completar = { action: RUTAS.registroFicha, ocultos: { entidad: "prestamo", modo: "editar", etiqueta: deEditar.ocultos.etiqueta, campo: "dia_pago" } };
  const ficha = escribir("ficha-completar", enviar(ctx, completar));
  // Lo que un navegador manda de la ficha: cada campo con su valor, la casilla y el radio marcados, y la
  // opción elegida de cada selector (no sólo los ocultos).
  const sim = formDe(ficha.cuerpo, RUTAS.registroSimular);
  const comoNavegador = {};
  for (const [, a] of sim.dentro.matchAll(/<input ([^>]*)>/g)) {
    const nombre = a.match(/name="([^"]+)"/)?.[1];
    const tipo = a.match(/type="([^"]+)"/)?.[1];
    if (!nombre || ((tipo === "checkbox" || tipo === "radio") && !/ checked/.test(a))) continue;
    comoNavegador[desescapar(nombre)] = desescapar(a.match(/value="([^"]*)"/)?.[1] ?? "");
  }
  for (const [, nombre, ops] of sim.dentro.matchAll(/<select [^>]*name="([^"]+)">([\s\S]*?)<\/select>/g)) {
    comoNavegador[desescapar(nombre)] = desescapar((ops.match(/<option value="([^"]*)"[^>]* selected/) ?? ops.match(/<option value="([^"]*)"/))[1]);
  }
  escribir("ficha-completar-simulada", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: { ...comoNavegador, "v.dia-pago": "12" } }));
  escribir("ficha-alta-prestamo", enviar(ctx, formDe(reg.cuerpo, RUTAS.registroFicha, (f) => f.ocultos.entidad === "prestamo" && f.ocultos.modo === "alta")));
  escribir("ficha-alta-prestamo-simulada", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: {
    entidad: "prestamo", modo: "alta", etiqueta: "Auto sint", interes: "cobra", "v.titular": "Uno",
    "v.monto": "96,000", "f.monto": "portal", "v.tasa": "13.9", "f.tasa": "contrato", "v.plazo": "36", "f.plazo": "contrato",
    "v.pago-mensual": "3,280", "f.pago-mensual": "contrato", "fecha.contrato": "2026-09-05", "v.dia-pago": "5",
  } }));
  const cambio = { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "31000" };
  escribir("pp8-ficha-fuente-del-cambio", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: cambio }));
  escribir("pp8-ficha-fecha-del-estado", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: { ...cambio, "f.limite": "estado-de-cuenta" } }));
  escribir("ficha-tarjeta-no-se-guardo", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: {
    entidad: "tarjeta", modo: "alta", etiqueta: "beta SINT", "v.limite": "30,000", "v.corte": "34", "f.corte": "estado-de-cuenta",
    "v.cat": "61.2", "f.cat": "estado-de-cuenta",
  } }));
  escribir("ficha-pierde-su-check", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: {
    entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", "v.limite": "50,000", "f.limite": "declarado",
  } }));
  escribir("ficha-cuenta-alta-simulada", pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: {
    entidad: "cuenta", modo: "alta", etiqueta: "Enganche sint", "v.institucion": "banco-sint", "v.saldo": "22,000", "f.saldo": "portal",
  } }));
}
{
  const dir = mkdtempSync(join(salida, "registro-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar de la ficha: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const s = pedir(ctx, "POST", RUTAS.registroSimular, { cuerpo: { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint", campo: "dia_pago", "v.dia-pago": "12" } });
  escribir("ficha-guardada", await enviar(ctx, formDe(s.cuerpo, RUTAS.registroGuardar)));
}

// ── I5 · un dato entre dos fuentes (recibo 0400): la diferencia en la ficha, «usar el documento»
// simulado, «mantener» guardado y «pedir la lectura» simulada, sobre un hogar armado por la CLI.
{
  const dir = mkdtempSync(join(salida, "dato-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    // I6: un papel que deja su dato en diferencia sale 1 (`documento-discrepa`) y SÍ se guardó.
    if (x.status !== 0 && !(x.status === 1 && /\[documento-discrepa\]/.test(x.stderr))) throw new Error(`hogar del dato: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["set-prestamo", "--etiqueta", "Olivo sint", "--titular", "Uno", "--monto", "-", "--dia-pago", "18", "--tasa", "10", "--fuente", "declarado"], "50000\n");
  cli(["set-prestamo", "--etiqueta", "Olivo sint", "--dia-pago", "20", "--tasa", "11", "--fuente", "contrato", "--fecha", "2026-06-01"]);
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const ficha = escribir("dato-diferencia", pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "prestamo", modo: "editar", etiqueta: "Olivo sint" } }));
  if (!/data-diferencia="dia-pago"/.test(ficha.cuerpo)) throw new Error("la ficha no dijo la diferencia");
  escribir("dato-usar-simulado", enviar(ctx, formDe(ficha.cuerpo, RUTAS.registroDatoSimular, (f) => f.ocultos.acto === "usar-documento" && f.ocultos.bandera === "dia-pago")));
  const mantener = enviar(ctx, formDe(ficha.cuerpo, RUTAS.registroDatoSimular, (f) => f.ocultos.acto === "mantener-respuesta" && f.ocultos.bandera === "tasa"));
  escribir("dato-mantenido", await enviar(ctx, formDe(mantener.cuerpo, RUTAS.registroDatoGuardar)));
  const otra = pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "prestamo", modo: "editar", etiqueta: "Olivo sint" } });
  escribir("dato-pedir-simulado", enviar(ctx, formDe(otra.cuerpo, RUTAS.registroDatoSimular, (f) => f.ocultos.acto === "solicitar")));

  // I6 (recibo 0401): el MISMO resolvedor en la tarjeta y la cuenta. Una tarjeta con tu respuesta y
  // un estado que dice otro saldo; una cuenta cuyo saldo llegó del portal.
  cli(["set-tarjeta", "--etiqueta", "Roble sint", "--titular", "Uno", "--institucion", "banco-sint", "--tasa", "48", "--corte", "5", "--pago", "25",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-", "--fuente", "declarado"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  // El papel tiene que CUBRIR tu respuesta (D1, recibo 0423): uno de antes ya no la discute. La CLI fecha
  // tu respuesta con su día local; el estado es de ese mismo día.
  const { hoyLocal } = await import("../../scripts/lib/fecha-local.mjs");
  cli(["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", hoyLocal()], "9,350.20\n");
  cli(["set-cuenta", "--etiqueta", "Cheques sint", "--titular", "Uno", "--institucion", "banco-sint", "--saldo", "-", "--fuente", "portal"], "3,000\n");
  const tarjeta = escribir("dato-tarjeta-diferencia", pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "tarjeta", modo: "editar", etiqueta: "Roble sint" } }));
  if (!/data-diferencia="saldo"/.test(tarjeta.cuerpo)) throw new Error("la ficha de la tarjeta no dijo la diferencia");
  escribir("dato-tarjeta-usar-simulado", enviar(ctx, formDe(tarjeta.cuerpo, RUTAS.registroDatoSimular, (f) => f.ocultos.acto === "usar-documento" && f.ocultos.bandera === "saldo")));
  escribir("dato-cuenta", pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint" } }));
}

// ── Registrar un refinanciamiento (recibo 0402): la pantalla vacía, simulada, guardada y deshacer
// simulado, sobre un hogar armado por la CLI (dos tarjetas con el saldo de su último estado).
{
  const dir = mkdtempSync(join(salida, "refi-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar del refinanciamiento: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  for (const [etq, saldo] of [["Azul sint", "30,000"], ["Verde sint", "15,000"]]) {
    cli(["set-tarjeta", "--etiqueta", etq, "--titular", "Uno", "--institucion", `${etq.split(" ")[0].toLowerCase()}-sint`, "--tasa", "45", "--corte", "19", "--pago", "10",
      "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-09-19"], `${saldo}\n`);
  }
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  escribir("refinanciar-vacio", pedir(ctx, "GET", RUTAS.refinanciar));
  const pedido = { etiqueta: "Consolida sint", institucion: "banco-sint", monto: "50,000", tasa: "18", plazo: "36", dia_pago: "5", fecha: "2026-10-01",
    "tarjeta.0": "Azul sint", "monto.0": "30000", "tarjeta.1": "Verde sint", "monto.1": "15000" };
  escribir("refinanciar-rechazo", pedir(ctx, "POST", RUTAS.refinanciarSimular, { cuerpo: { ...pedido, monto: "40000", institucion: "" } }));
  const sim = escribir("refinanciar-simulado", pedir(ctx, "POST", RUTAS.refinanciarSimular, { cuerpo: pedido }));
  const hecho = escribir("refinanciar-guardado", await enviar(ctx, formDe(sim.cuerpo, RUTAS.refinanciarGuardar)));
  escribir("refinanciar-deshacer-simulado", enviar(ctx, formDe(hecho.cuerpo, RUTAS.refinanciarDeshacerSimular)));
}

// ── I2 · la puesta a punto por persona (recibo 0385): el recorrido de cada titular —Uno, Dos, de los
// dos, por asignar— y la vuelta al MISMO pendiente tras guardar, sobre un hogar armado por la CLI.
{
  const dir = mkdtempSync(join(salida, "puesta-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar de la puesta a punto: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  cli(["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno", "--saldo", "-"], "9000\n");
  cli(["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--titular", "Dos", "--monto", "-"], "12000\n");
  cli(["set-cuenta", "--etiqueta", "Casa sint", "--institucion", "banco-sint", "--titular", "mancomunada", "--saldo", "-"], "3000\n");
  cli(["set-cuenta", "--etiqueta", "Ahorro sint", "--institucion", "otro-sint", "--saldo", "-"], "1000\n");
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const todo = escribir("puesta-todo", pedir(ctx, "GET", RUTAS.registro));
  // PP5: la pantalla real desde el paso, con la cuenta resuelta por su clave opaca.
  const pasoEstados = /href="(\/estados\?[^"]+)"/.exec(todo.cuerpo);
  if (!pasoEstados) throw new Error("PP5: no hay paso Estados en el hogar sintético");
  const urlPaso = new URL(pasoEstados[1].replaceAll("&amp;", "&"), "http://local");
  escribir("estados-paso", await pedir(ctx, "GET", RUTAS.estados, { consulta: Object.fromEntries(urlPaso.searchParams) }));
  escribir("puesta-todo-pasos", { ...todo, cuerpo: todo.cuerpo.replaceAll("<details>", "<details open>") });
  for (const [nombre, de] of [["puesta-uno", "persona-1"], ["puesta-dos", "persona-2"], ["puesta-los-dos", "los-dos"], ["puesta-por-asignar", "por-asignar"], ["puesta-filtro-invalido", "nadie"]]) {
    escribir(nombre, pedir(ctx, "GET", RUTAS.registro, { consulta: { de } }));
  }
  // PP7 · el paso «confirmar» de una cuenta (recibo 0418): una tarjeta por pregunta; «Sí, es ese»;
  // «Cambió» con la fuente por botones; la diferencia lado a lado; y el guardado que cierra la tarjeta.
  const verif = (args) => spawnSync(process.execPath, ["scripts/verificar.mjs", ...args, "--db", r.db], { cwd: RAIZ, encoding: "utf8" });
  cli(["set-tarjeta", "--etiqueta", "Alfa sint", "--limite", "-"], "30000\n");
  if (verif(["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "limite", "--fuente", "declarado", "--fecha", "2026-08-01"]).status !== 0) throw new Error("hogar del paso confirmar: marca declarada");
  // La tasa en diferencia: tu respuesta (48) y el papel (50). La escritura sale ≠ 0 por diseño (documento-discrepa).
  spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", "set-tarjeta", "--etiqueta", "Alfa sint", "--tasa", "50", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01", "--json", "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8" });
  const pasoTarjeta = escribir("confirmar-paso", pedir(ctx, "POST", RUTAS.registroConfirmar, { cuerpo: { entidad: "tarjeta", etiqueta: "Alfa sint" } }));
  if (!/data-tarjeta="diferencia"/.test(pasoTarjeta.cuerpo)) throw new Error("el paso no muestra la diferencia lado a lado");
  escribir("confirmar-paso-cambia", { ...pasoTarjeta, cuerpo: pasoTarjeta.cuerpo.replaceAll("<details class=\"cnf-cambia\">", "<details class=\"cnf-cambia\" open>") });
  escribir("confirmar-paso-prestamo", pedir(ctx, "POST", RUTAS.registroConfirmar, { cuerpo: { entidad: "prestamo", etiqueta: "Familiar sint" } }));
  const simCnf = escribir("confirmar-simulada", pedir(ctx, "POST", RUTAS.registroConfirmarSimular, { cuerpo: { entidad: "prestamo", etiqueta: "Familiar sint", bandera: "dia-pago", respuesta: "cambio", "v.dia-pago": "12" } }));
  const guardada = escribir("confirmar-guardada", await enviar(ctx, formDe(simCnf.cuerpo, RUTAS.registroConfirmarGuardar)));
  if (!/class="acuse"/.test(guardada.cuerpo)) throw new Error("el paso confirmar no acusó el guardado");
  if (!todo.cuerpo.includes("Poner al día")) throw new Error("sin puesta a punto");
}

// ── dar de baja desde la ficha (Altas PR 5, recibo 0314): retirar, quitar y reactivar, simulados, y
// una baja GUARDADA, sobre un hogar armado por la CLI en su propio temporal (quitar lee el store de
// sesiones; el hogar sembrado a mano no lo tiene). Se aprietan los MISMOS formularios de la ficha.
{
  const dir = mkdtempSync(join(salida, "baja-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar de la baja: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-"], "saldo=9,000\nlimite=30,000\n");
  cli(["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  cli(["set-prestamo", "--etiqueta", "Nomina sint", "--tasa", "14", "--plazo", "30", "--titular", "Uno", "--monto", "-"], "24000\n");
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const fichaDe = (entidad, etiqueta) => pedir(ctx, "POST", RUTAS.registroFicha, { cuerpo: { entidad, modo: "editar", etiqueta } });
  const bajaDe = (ficha, accion) => enviar(ctx, formDe(ficha.cuerpo, RUTAS.registroBajaSimular), { extra: { accion } });
  const tarjeta = escribir("ficha-baja-tarjeta", fichaDe("tarjeta", "Alfa sint"));
  escribir("baja-quitar-simulada", bajaDe(tarjeta, "quitar"));
  const prestamo = fichaDe("prestamo", "Nomina sint");
  const retirar = escribir("baja-retirar-simulada", bajaDe(prestamo, "retirar"));
  escribir("baja-prestamo-no-se-quita", bajaDe(prestamo, "quitar"));
  const reg = escribir("baja-retirada-guardada", await enviar(ctx, formDe(retirar.cuerpo, RUTAS.registroBajaGuardar)));
  escribir("baja-reactivar-simulada", enviar(ctx, formDe(reg.cuerpo, RUTAS.registroBajaSimular)));
}

// ── «Los Huecos» (D-8, recibo 0319): la lista, filtrada, cada paso de un dato y un cierre GUARDADO,
// sobre un hogar armado por la CLI (guardar escribe por `set-*` con el par libro+store) y una raíz de
// estados de cuenta de DESCARTE (jamás la de `data/`). El documento es el sintético de las pruebas.
{
  const dir = mkdtempSync(join(salida, "huecos-cli-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar de los huecos: ${x.stderr}`);
  };
  cli(["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "banco-sint", "--saldo", "9000"]);
  cli(["set-tarjeta", "--etiqueta", "Beta sint", "--institucion", "banco-sin-carpeta", "--saldo", "4000"]);
  cli(["set-prestamo", "--etiqueta", "Familiar sint", "--monto", "12000"]);
  cli(["set-gasto-fijo", "--etiqueta", "Renta sint", "--monto", "11000"]);
  cli(["set-evento", "--etiqueta", "Viaje sint", "--deadline", "2027-03"]);
  const estados = join(dir, "estados");
  mkdirSync(join(estados, "banco-sint"), { recursive: true });
  const pdf = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"),
    join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-ocr-sintetico.xhtml"), join(estados, "banco-sint", "2026-07-sint.pdf")], { cwd: RAIZ, encoding: "utf8" });
  if (pdf.status !== 0) throw new Error(`el estado sintético no se generó: ${pdf.stderr}`);
  const perfiles = join(dir, "perfiles.json");
  writeFileSync(perfiles, '{"version":1,"emisores":{}}');
  const ctx = ctxDe({ db: r.db, sesiones: r.store, estados, perfiles, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const de = (html, action, dato) => formDe(html, action, (f) => !dato || `${f.ocultos.entidad}|${f.ocultos.etiqueta}|${f.ocultos.campo}` === dato);
  const l = escribir("huecos", pedir(ctx, "GET", RUTAS.registro));
  escribir("huecos-filtrado", pedir(ctx, "GET", RUTAS.registro, { consulta: { tablero: "tablero:vida" } }));
  const sim = escribir("huecos-simulado", enviar(ctx, de(l.cuerpo, RUTAS.huecosSimular, "gasto_fijo|Renta sint|monto"), { extra: { fuente: "contrato" } }));
  escribir("huecos-no-se-guarda", enviar(ctx, de(l.cuerpo, RUTAS.huecosSimular, "prestamo|Familiar sint|tasa"), { extra: { valor: "14" } }));
  escribir("huecos-sin-carpeta", enviar(ctx, de(l.cuerpo, RUTAS.huecosDocumento, "tarjeta|Beta sint|tasa")));
  const doc = escribir("huecos-documento", enviar(ctx, de(l.cuerpo, RUTAS.huecosDocumento, "tarjeta|Alfa sint|tasa")));
  const archivo = doc.cuerpo.match(/name="archivo" value="([^"]+)"/)[1];
  escribir("huecos-candidatos", await enviar(ctx, de(doc.cuerpo, RUTAS.huecosCandidatos), { extra: { archivo: desescapar(archivo) } }));
  escribir("huecos-guardado", await enviar(ctx, de(sim.cuerpo, RUTAS.huecosGuardar)));
}

// ── P4 «Bandeja y carga» (PR 6, recibo 0339; la pantalla clara, recibo 0429): la bandeja con sus PDF
// nuevos y los estados listos, el acomodo preparado, «cargar sólo este» confirmado, la carga EN CURSO
// (con su refresco) y la terminada con un «no se pudo» y una lectura de imagen, sobre una raíz de
// DESCARTE con estados FABRICADOS (los `bbva` de las pruebas, uno que no cuadra y un débito de imagen)
// y un libro vacío migrado. El OCR no se corre: su ingesta la contesta un DOBLE que espera a que esta
// fabricación le dé paso, así la pantalla «cargando» se captura a mitad de camino.
{
  const { openLedger, migrate } = await import("../../scripts/lib/ledger.mjs");
  const { parseFixture, pdfDeTexto } = await import("./fixture-a-pdf.mjs");
  const { cargar } = await import("../../scripts/lib/acciones/cargar.mjs");
  const dir = mkdtempSync(join(salida, "bandeja-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  for (const c of ["_bandeja", "bbva", "_cuentas/santander"]) mkdirSync(join(estados, c), { recursive: true });
  const fix = join(RAIZ, "tests", "fixtures", "pdf-estado");
  const BBVA = readFileSync(join(fix, "estado-bbva-sintetico.xhtml"), "utf8");
  const bbva = (tok, { noCuadra = false, marcado = false } = {}) => {
    let x = BBVA.replace(/ENE-2026/g, tok);
    if (noCuadra) x = x.replace(">150.00<", ">175.00<");
    if (marcado) x = x.replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}<word xMin="24" yMin="40" xMax="50" yMax="49">BBVA</word><word xMin="56" yMin="40" xMax="90" yMax="49">Mexico</word>`);
    return pdfDeTexto(parseFixture(x));
  };
  writeFileSync(join(estados, "_bandeja", "estado-bbva-sint-2026-04.pdf"), bbva("ABR-2026", { marcado: true }));
  writeFileSync(join(estados, "_bandeja", "captacion-sint-2026-05.pdf"), bbva("MAY-2026"));
  writeFileSync(join(estados, "_bandeja", "documento-sin-banco.pdf"), bbva("JUN-2026"));
  writeFileSync(join(estados, "bbva", "2025-11.pdf"), bbva("NOV-2025"));
  writeFileSync(join(estados, "bbva", "2025-12.pdf"), bbva("DIC-2025"));
  writeFileSync(join(estados, "bbva", "2026-02.pdf"), bbva("FEB-2026", { noCuadra: true }));
  writeFileSync(join(estados, "bbva", "sin-mes.pdf"), bbva("MAR-2026"));
  const img = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), join(fix, "estado-santander-debito-sintetico.xhtml"), join(estados, "_cuentas", "santander", "2026-03.pdf"), "--imagen"], { cwd: RAIZ, encoding: "utf8" });
  if (img.status !== 0) throw new Error(`el estado de imagen no se generó: ${img.stderr}`);
  const db = join(dir, "l.sqlite");
  const h = openLedger(db);
  migrate(h, join(RAIZ, "db", "migrations"));
  h.close();
  let darPaso;
  const paso = new Promise((r) => { darPaso = r; });
  const ejecutar = async (args, opciones) => {
    if (!(String(args[0]).endsWith("ingesta-pdf.mjs") && args.map(String).includes("--ocr"))) return correrDesdeTemp(args, opciones);
    await paso;
    const salidaOcr = "ingesta-pdf: INGERIDO — filas_nuevas=4\n  verificación contra totales declarados: CUADRA (4 movimientos)\n";
    return { codigo: 0, stdout: salidaOcr, stderr: "", salida: salidaOcr };
  };
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz, ejecutar });
  const b = escribir("bandeja", await pedir(ctx, "GET", RUTAS.estados));
  escribir("bandeja-mover-simulado", await enviar(ctx, formDe(b.cuerpo, RUTAS.bandejaOrdenarSimular)));
  escribir("bandeja-cargar-uno", await enviar(ctx, formDe(b.cuerpo, RUTAS.bandejaCargarSimular, (f) => f.ocultos.via === "ocr")));
  await enviar(ctx, formDe(b.cuerpo, RUTAS.bandejaCargarGuardar));
  // Lo de capa de texto ya pasó; el de imagen espera su paso: la pantalla, a mitad de camino.
  while (!cargar.corridaActual()?.items.some((x) => x.via === "ocr" && x.fase === "cargando")) await new Promise((r) => setTimeout(r, 20));
  escribir("bandeja-cargando", await pedir(ctx, "GET", RUTAS.estados));
  darPaso();
  while (cargar.corridaActual()?.estado === "en-curso") await new Promise((r) => setTimeout(r, 20));
  escribir("bandeja-cargada", await pedir(ctx, "GET", RUTAS.estados));
}

// ── P2 «Corregir un mes» + la espera durable (I3, recibo 0389): la lista «En espera», el mes con su
// revisión guardada (vigente y probada), pausada y atada a otra lectura, sobre la raíz de DESCARTE de
// las pruebas (`app-local-corregir.test.mjs`) con su estado fabricado y un libro sembrado. Las
// revisiones viven en el temporal (`revisiones`), jamás en `data/`.
{
  const { parseFixture, pdfDeTexto } = await import("./fixture-a-pdf.mjs");
  const { readFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(salida, "corregir-"));
  const raiz = join(dir, "raiz");
  const carpeta = join(raiz, "data", "estados_cuenta", "_cuentas", "santander");
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "estado-2026-01.pdf"), pdfDeTexto(parseFixture(readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-santander-debito-manual-importe.xhtml"), "utf8"))));
  const db = join(dir, "l.sqlite");
  await sembrarLedger("grupos", db, { raiz: RAIZ });
  const revisiones = join(dir, "revisiones.json");
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), geometria: join(dir, "geometria"), revisiones }, { raiz });
  const mes = { institucion: "santander", periodo: "2026-01" };
  escribir("corregir-espera-vacia", await pedir(ctx, "GET", RUTAS.corregir));
  const m = await pedir(ctx, "GET", RUTAS.corregir, { consulta: mes });
  const elegido = await enviar(ctx, formDe(m.cuerpo, RUTAS.corregirElegir, (f) => f.botones.some((b) => b.value === "p2:4")), { boton: { name: "ref", value: "p2:4" } });
  const causa = await enviar(ctx, formDe(elegido.cuerpo, RUTAS.corregirCausa), { boton: { name: "modo", value: "importe-mal-leido" } });
  escribir("corregir-simulado", await enviar(ctx, formDe(causa.cuerpo, RUTAS.corregirSimular), { extra: { importe: "2300.00" } }));
  const vuelta = escribir("corregir-retomado", await pedir(ctx, "GET", RUTAS.corregir, { consulta: mes }));
  escribir("corregir-espera", await enviar(ctx, formDe(vuelta.cuerpo, RUTAS.corregirPausar)));
  const reg = JSON.parse(readFileSync(revisiones, "utf8"));
  reg.revisiones[0].lectura = "0".repeat(16);
  writeFileSync(revisiones, JSON.stringify(reg));
  escribir("corregir-otra-lectura", await pedir(ctx, "GET", RUTAS.corregir, { consulta: mes }));
}

// ── I4 «Tus estados de cuenta» (recibo 0392): elegir, lo recibido con sus motivos, el lote revisado
// antes de incorporar, el resultado por documento y el OCR pedido aparte, sobre una raíz de DESCARTE
// con estados FABRICADOS y un libro vacío migrado. El multipart se arma como lo arma el navegador.
{
  const { openLedger, migrate } = await import("../../scripts/lib/ledger.mjs");
  const { parseFixture, pdfDeTexto } = await import("./fixture-a-pdf.mjs");
  const { readFileSync } = await import("node:fs");
  const dir = mkdtempSync(join(salida, "estados-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  mkdirSync(join(estados, "bbva"), { recursive: true });
  const fix = join(RAIZ, "tests", "fixtures", "pdf-estado");
  const BBVA = readFileSync(join(fix, "estado-bbva-sintetico.xhtml"), "utf8");
  const bbva = (tok, { noCuadra = false } = {}) => {
    let x = BBVA.replace(/ENE-2026/g, tok).replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}<word xMin="24" yMin="40" xMax="50" yMax="49">BBVA</word><word xMin="56" yMin="40" xMax="90" yMax="49">Mexico</word>`);
    if (noCuadra) x = x.replace(">150.00<", ">175.00<");
    return Buffer.from(pdfDeTexto(parseFixture(x)));
  };
  writeFileSync(join(estados, "bbva", "2025-11.pdf"), bbva("NOV-2025"));
  const img = join(dir, "imagen.pdf");
  const r = spawnSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), join(fix, "estado-santander-debito-sintetico.xhtml"), img, "--imagen"], { cwd: RAIZ, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`el estado de imagen no se generó: ${r.stderr}`);
  const db = join(dir, "l.sqlite");
  const h = openLedger(db);
  migrate(h, join(RAIZ, "db", "migrations"));
  h.close();
  const ctx = ctxDe({ db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz });
  const F = "----frontera-sintetica";
  const multipart = (archivos) => ({
    tipo: `multipart/form-data; boundary=${F}`,
    cuerpo: Buffer.concat([...archivos.flatMap((a) => [Buffer.from(`--${F}\r\nContent-Disposition: form-data; name="pdf"; filename="${a.nombre}"\r\nContent-Type: application/pdf\r\n\r\n`), a.bytes, Buffer.from("\r\n")]), Buffer.from(`--${F}--\r\n`)]),
  });
  escribir("estados", await pedir(ctx, "GET", RUTAS.estados));
  const recibido = escribir("estados-revisar", await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta: {}, cuerpo: {}, ctx, archivos: multipart([
    { nombre: "Estado de cuenta BBVA enero 2026 con un nombre largo de descarga-2026-01.pdf", bytes: bbva("ENE-2026") },
    { nombre: "bbva-2026-02.pdf", bytes: bbva("FEB-2026", { noCuadra: true }) },
    { nombre: "captacion-2026-03.pdf", bytes: readFileSync(img) },
    { nombre: "bbva-2025-11-otra-descarga.pdf", bytes: Buffer.concat([bbva("NOV-2025"), Buffer.from("\n% otra\n%%EOF\n")]) },
    { nombre: "falso.pdf", bytes: Buffer.from("esto no es un PDF") },
    { nombre: "copia.pdf", bytes: bbva("ENE-2026") },
  ]) }));
  const hecho = escribir("estados-resultado", await enviar(ctx, formDe(recibido.cuerpo, RUTAS.estadosGuardar)));
  escribir("estados-ocr", await enviar(ctx, formDe(hecho.cuerpo, RUTAS.estadosOcrSimular)));
  escribir("estados-rechazo", await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta: {}, cuerpo: {}, ctx, archivos: { tipo: "multipart/form-data; boundary=x", cuerpo: Buffer.from("basura") } }));
  // FIC-83: lo que el capitán ve por la puerta del hogar DESPUÉS de mandar (su propia raíz: ningún PDF sale «ya estaba»).
  escribir("hogar-estados-mandado", await estadosMandadoPorElHogar({ dir, rutas: ctx.rutas, ctxDe, manejar, multipart, bbva, imagen: readFileSync(img), xhtml: BBVA }));
  const store = join(dir, "sesiones.jsonl");
  const alta = spawnSync(process.execPath, [join(RAIZ, "scripts/onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "Azul sint", "--institucion", "bbva", "--saldo", "-", "--db", db, "--store", store], { encoding: "utf8", input: "100\n" });
  if (alta.status !== 0) throw new Error("PP5: no se sembró la cuenta");
  ctx.rutas.sesiones = store;
  const registro = pedir(ctx, "GET", RUTAS.registro);
  const href = /href="(\/estados\?[^"]+)"/.exec(registro.cuerpo)[1].replaceAll("&amp;", "&");
  const consulta = Object.fromEntries(new URL(href, "http://local").searchParams);
  const rev = escribir("estados-paso-revisar", await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta, cuerpo: {}, ctx, archivos: multipart([
    { nombre: "bbva-2026-04.pdf", bytes: bbva("ABR-2026") },
    { nombre: "bbva-2026-05.pdf", bytes: bbva("MAY-2026", { noCuadra: true }) },
    { nombre: "captacion-2026-06.pdf", bytes: Buffer.concat([readFileSync(img), Buffer.from("\n% PP5\n%%EOF\n")]) },
    { nombre: "bbva-2026-07.pdf", bytes: bbva("JUL-2026") },
  ]) }));
  const f = formularios(rev.cuerpo).find((x) => x.action.startsWith(RUTAS.estadosGuardar));
  escribir("estados-paso-resultado", await manejar({ metodo: "POST", ruta: RUTAS.estadosGuardar, consulta, cuerpo: f.ocultos, ctx }));
}

// ── 0421 · el PRIMER estado, dicho, y la salida del callejón de la bandeja ───────────────────────
// Un hogar armado por la CLI con el árbol de estados VACÍO salvo una carpeta: Plata (tarjeta con corte
// y sin estados), Cobre (tarjeta sin corte), Casa (cuenta), Auto (préstamo con su carpeta y sin
// documento) y Oro (bbva: un mes en disco sin cargar y los siguientes por bajar). Todo es inventado.
{
  const { parseFixture, pdfDeTexto } = await import("./fixture-a-pdf.mjs");
  const dir = mkdtempSync(join(salida, "primer-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  mkdirSync(join(estados, "bbva"), { recursive: true });
  const fix = join(RAIZ, "tests", "fixtures", "pdf-estado");
  const BBVA = readFileSync(join(fix, "estado-bbva-sintetico.xhtml"), "utf8");
  const bbva = (tok) => Buffer.from(pdfDeTexto(parseFixture(BBVA.replace(/ENE-2026/g, tok).replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}<word xMin="24" yMin="40" xMax="50" yMax="49">BBVA</word><word xMin="56" yMin="40" xMax="90" yMax="49">Mexico</word>`))));
  writeFileSync(join(estados, "bbva", "2026-07.pdf"), bbva("JUL-2026"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar del primer estado: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  cli(["set-tarjeta", "--etiqueta", "Oro sint", "--institucion", "bbva", "--corte", "5", "--titular", "Uno", "--saldo", "-"], "9000\n");
  cli(["set-tarjeta", "--etiqueta", "Plata sint", "--institucion", "plata-sint", "--corte", "12", "--titular", "Dos", "--saldo", "-"], "4000\n");
  cli(["set-tarjeta", "--etiqueta", "Cobre sint", "--institucion", "cobre-sint", "--saldo", "-"], "1500\n");
  cli(["set-prestamo", "--etiqueta", "Auto sint", "--institucion", "auto-sint", "--titular", "Dos", "--monto", "-"], "50000\n");
  cli(["set-cuenta", "--etiqueta", "Casa sint", "--institucion", "casa-sint", "--titular", "mancomunada", "--saldo", "-"], "3000\n");
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz });
  const reg = escribir("primer-registro", pedir(ctx, "GET", RUTAS.registro));
  escribir("primer-registro-pasos", { ...reg, cuerpo: reg.cuerpo.replaceAll("<details>", "<details open>") });
  const pasos = [...reg.cuerpo.matchAll(/href="(\/estados\?cuenta=[^"]+)"/g)].map((m) => Object.fromEntries(new URL(m[1].replaceAll("&amp;", "&"), "http://local").searchParams));
  const paginas = await Promise.all(pasos.map(async (consulta) => ({ consulta, r: await pedir(ctx, "GET", RUTAS.estados, { consulta }) })));
  const de = (etiqueta) => paginas.find((p) => p.r.cuerpo.includes(`Estados de cuenta · ${etiqueta}`));
  for (const [nombre, etiqueta] of [["primer-estados-tarjeta", "Plata sint"], ["primer-estados-sin-corte", "Cobre sint"], ["primer-estados-meses", "Oro sint"]]) {
    const p = de(etiqueta);
    if (!p) throw new Error(`0421: no hay paso Estados de ${etiqueta}`);
    escribir(nombre, p.r);
  }
  escribir("primer-confirmar-prestamo", pedir(ctx, "POST", RUTAS.registroConfirmar, { cuerpo: { entidad: "prestamo", etiqueta: "Auto sint" } }));
  // P3: el mismo PDF dos veces en el paso de Oro; la segunda vez, en vez del callejón, la revisión con su botón.
  const F = "----frontera-0421";
  const multipart = (nombre, bytes) => ({ tipo: `multipart/form-data; boundary=${F}`,
    cuerpo: Buffer.concat([Buffer.from(`--${F}\r\nContent-Disposition: form-data; name="pdf"; filename="${nombre}"\r\nContent-Type: application/pdf\r\n\r\n`), bytes, Buffer.from(`\r\n--${F}--\r\n`)]) });
  const oro = de("Oro sint").consulta;
  const pdf = bbva("AGO-2026");
  await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta: oro, cuerpo: {}, ctx, archivos: multipart("bbva-2026-08.pdf", pdf) });
  escribir("primer-ya-en-bandeja", await manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta: oro, cuerpo: {}, ctx, archivos: multipart("bbva-2026-08.pdf", pdf) }));
}

// ── D1/D2 del capitán (recibos 0423–0425): «¿cuánto debes hoy?», «X de N cuentas al día» con sus pasos a
// la vista, «Contestado · espera papel» y el dato del corte que el lector no leyó. Hogar inventado por la
// CLI (la tarjeta Roble y el préstamo Puente) más dos vistas puras para el caso del lector (P4).
{
  const { puestaDeRegistro } = await import("../../scripts/lib/acciones/registro.mjs");
  const { componerPendientesDatos } = await import("../../scripts/lib/pendientes-datos.mjs");
  const { paginaRegistro } = await import("../../scripts/lib/app-local/pantallas/registro.mjs");
  const { paginaEstados } = await import("../../scripts/lib/app-local/pantallas/estados.mjs");
  const dir = mkdtempSync(join(salida, "al-dia-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") };
  const cli = (args, input = "") => {
    const x = spawnSync(process.execPath, ["scripts/onboarding-mantenimiento.mjs", ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input });
    if (x.status !== 0) throw new Error(`hogar de al día: ${x.stderr}`);
  };
  cli(["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  cli(["set-tarjeta", "--etiqueta", "Roble sint", "--institucion", "bbva", "--titular", "Uno", "--corte", "12", "--pago", "2", "--limite", "-", "--fuente", "declarado"], "30000\n");
  cli(["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--tasa", "48", "--fuente", "estado-de-cuenta", "--fecha", "2026-09-12"], "50000\n");
  cli(["set-prestamo", "--etiqueta", "Puente sint", "--institucion", "puente-sint", "--titular", "Uno", "--monto", "-", "--tasa", "20", "--plazo", "24", "--dia-pago", "15", "--fuente", "declarado"], "45000\n");
  const ctx = ctxDe({ db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const pedido = { entidad: "tarjeta", etiqueta: "Roble sint", bandera: "saldo", respuesta: "cambio", "v.saldo": "8,000", "f.saldo": "declarado" };
  const sim = escribir("al-dia-deuda-hoy-simulada", pedir(ctx, "POST", RUTAS.registroConfirmarSimular, { cuerpo: pedido }));
  if (!/cuenta desde ya como lo que debes hoy/.test(sim.cuerpo)) throw new Error("D1: la simulación no dice que cuenta desde ya");
  const guardada = escribir("al-dia-deuda-hoy-guardada", await enviar(ctx, formDe(sim.cuerpo, RUTAS.registroConfirmarGuardar)));
  if (!/Anotado lo que debes hoy/.test(guardada.cuerpo)) throw new Error("D1: el guardado no acusó lo que debes hoy");
  escribir("al-dia-confirmar-prestamo", pedir(ctx, "POST", RUTAS.registroConfirmar, { cuerpo: { entidad: "prestamo", etiqueta: "Puente sint" } }));
  const reg = escribir("al-dia-registro", pedir(ctx, "GET", RUTAS.registro));
  if (!/data-avance="\d+\/2"/.test(reg.cuerpo) || !/data-marca="hecho"/.test(reg.cuerpo)) throw new Error("D2: sin contador ni pasos a la vista");
  // P4: la tarjeta con su último estado cargado y el mínimo que el lector no leyó (vistas puras).
  const marcas = ["saldo", "limite", "tasa", "corte", "pago", "cat"].map((campo) => ({ entidad: "tarjeta", etiqueta: "Oro sint", campo, fuente: "estado-de-cuenta", verificado_en: "2026-09-12" }));
  const pendientes = componerPendientesDatos({ hoy: HOY, participantes: [{ id: 1, nombre: "Uno" }], documentos: [], verificaciones: marcas,
    porEntidad: { tarjeta: [{ etiqueta: "Oro sint", institucion: "oro-sint", participante_id: 1, saldo_centavos: 100, limite_centavos: 900, tasa: "40", corte: 12, pago: 2 }] },
    cobertura: { cuentas: [{ cuenta: "oro-sint", filas: [{ periodo: "2026-08", estado: "cargado" }, { periodo: "2026-09", estado: "cargado" }] }] } });
  const v = { pendientes, participantes: ["Uno"], plantillas: {}, pide: { pide: [] },
    fichas: { tarjeta: [{ etiqueta: "Oro sint", ultimo_estado: "2026-09", campos: [{ bandera: "institucion", valor: "oro-sint" }, { bandera: "titular", valor: "Uno" }], conteo: {} }], prestamo: [], cuenta: [] } };
  escribir("al-dia-registro-corte", { codigo: 200, cuerpo: paginaRegistro({ fichas: v.fichas, puesta: puestaDeRegistro(v), resumen: { papel: 0, palabra: 0, sin_papel: 0, falta: 0, total: 0 }, pide: [], retiradas: { tarjeta: [], prestamo: [] } }) });
  escribir("al-dia-estados-corte", { codigo: 200, cuerpo: paginaEstados({ cuenta: { clave: "a".repeat(64), etiqueta: "Oro sint", de: "todo", entidad: "tarjeta", meses: [], sin_mes: false, primero: null, corte_sin_leer: ["pago_minimo"], ultimo: "2026-09" },
    limites: { archivos: 20, mb_por_archivo: 25, mb_lote: 100 } }) });
}

// ── D3 = b y P8/P9 (recibo 0426): la cuenta sin ningún estado en Salud, la historia opcional de 6 meses,
// el diferido a meses que da el estado y «Falta tu ingreso» en «Del hogar». Todo inventado.
{
  const { puestaDeRegistro } = await import("../../scripts/lib/acciones/registro.mjs");
  const { componerPendientesDatos } = await import("../../scripts/lib/pendientes-datos.mjs");
  const { paginaRegistro } = await import("../../scripts/lib/app-local/pantallas/registro.mjs");
  const dir = mkdtempSync(join(salida, "historia-"));
  const rutas = sembrarSalud(dir);
  const db = openLedger(rutas.db);
  try { db.prepare("INSERT INTO tarjeta (etiqueta, institucion, corte, tasa) VALUES (?, ?, ?, ?)").run("Plata sint", "banco-plata", 12, 40); } finally { db.close(); }
  const salud = escribir("historia-estados-cuenta-vacia", await pedir(ctxDe(rutas, { raiz: dir, hoy: HOY_SALUD }), "GET", RUTAS.estados));
  if (!/Falta su primer estado \(abr 2026\)/.test(salud.cuerpo)) throw new Error("P9: Tus estados de cuenta no dicen el primer estado de la cuenta vacía");
  const pendientes = componerPendientesDatos({ hoy: HOY, participantes: [{ id: 1, nombre: "Uno" }], documentos: [], verificaciones: [],
    porEntidad: { tarjeta: [{ etiqueta: "Oro sint", institucion: "oro-sint", participante_id: 1, corte: 12, pago: 2 },
      { etiqueta: "Cobre sint", institucion: "cobre-sint", participante_id: 1, corte: 12, pago: 2 }], ingreso: [] },
    cobertura: { cuentas: [{ cuenta: "oro-sint", filas: [{ periodo: "2026-08", estado: "cargado" }, { periodo: "2026-09", estado: "cargado" }] },
      { cuenta: "cobre-sint", filas: [{ periodo: "2026-09", estado: "cargado" }] }] } });
  const ficha = (etiqueta, institucion, extra) => ({ etiqueta, ultimo_estado: "2026-09", campos: [{ bandera: "institucion", valor: institucion }, { bandera: "titular", valor: "Uno" }], conteo: {}, ...extra });
  const v = { pendientes, participantes: ["Uno"], plantillas: {}, pide: { pide: [] }, prestamo: [], cuenta: [],
    fichas: { tarjeta: [
      ficha("Oro sint", "oro-sint", { tira: tiraDeCuenta({ filas: [{ periodo: "2026-07", estado: "en-disco" }, { periodo: "2026-08", estado: "cargado" }, { periodo: "2026-09", estado: "cargado" }] }, { meses: 6 }), diferido: { estado: "medido", periodo: "2026-09" } }),
      ficha("Cobre sint", "cobre-sint", { tira: tiraDeCuenta({ filas: ["04", "05", "06", "07", "08", "09"].map((m) => ({ periodo: `2026-${m}`, estado: "cargado" })) }, { meses: 6 }), diferido: { estado: "sin-leer", periodo: "2026-09" } }),
    ], prestamo: [], cuenta: [] } };
  const reg = escribir("historia-registro", { codigo: 200, cuerpo: paginaRegistro({ fichas: v.fichas, puesta: puestaDeRegistro(v), resumen: { papel: 0, palabra: 0, sin_papel: 0, falta: 0, total: 0 }, pide: [], retiradas: { tarjeta: [], prestamo: [] } }) });
  if (!/class="pap-tira"/.test(reg.cuerpo) || !/id="pap-diferido"/.test(reg.cuerpo) || !/Falta tu ingreso/.test(reg.cuerpo)) throw new Error("D3/P8: falta la tira de meses, el diferido o el ingreso");
}

// D4 «Búscalo en tu estado» (recibo 0427): los renglones del estado YA CARGADO, la simulación, el acuse en
// Poner al día, el renglón que no deja anclar la regla (con su respaldo) y la tarjeta sin renglones.
// Estados BBVA SINTÉTICOS con un renglón «Pago mínimo» inventado; perfiles en un temporal.
{
  const { parseFixture, pdfDeTexto } = await import("./fixture-a-pdf.mjs");
  const dir = mkdtempSync(join(salida, "buscar-"));
  const r = { db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl"), estados: join(dir, "estados"), perfiles: join(dir, "perfiles.json") };
  writeFileSync(r.perfiles, '{"version":1,"emisores":{}}');
  const bbva = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
  const estado = (minimos) => Buffer.from(pdfDeTexto(parseFixture(bbva.replace(/ENE-2026/g, "SEP-2026").replace(/(<\/page>)/, `${minimos.map((m, i) => {
    const y = (420 + i * 14).toFixed(6), y1 = (429 + i * 14).toFixed(6);
    return `<word xMin="24.000000" yMin="${y}" xMax="50.000000" yMax="${y1}">Pago</word><word xMin="56.000000" yMin="${y}" xMax="100.000000" yMax="${y1}">mínimo</word><word xMin="400.000000" yMin="${y}" xMax="440.000000" yMax="${y1}">${m}</word>`;
  }).join("")}$1`))));
  const cli = (script, args) => {
    const x = spawnSync(process.execPath, [script, ...args], { cwd: RAIZ, encoding: "utf8" });
    if (x.status !== 0) throw new Error(`hogar de búscalo: ${x.stderr}${x.stdout}`);
  };
  cli("scripts/onboarding-mantenimiento.mjs", ["set-tarjeta", "--etiqueta", "Azul sint", "--saldo", "100.00", "--institucion", "bbva", "--corte", "12", "--db", r.db, "--store", r.store]);
  cli("scripts/onboarding-mantenimiento.mjs", ["set-tarjeta", "--etiqueta", "Verde sint", "--saldo", "100.00", "--institucion", "bbva/Verde sint", "--corte", "12", "--db", r.db, "--store", r.store]);
  mkdirSync(join(r.estados, "bbva", "Verde sint"), { recursive: true });
  writeFileSync(join(r.estados, "bbva", "2026-09-azul.pdf"), estado(["$85.00"]));
  writeFileSync(join(r.estados, "bbva", "Verde sint", "2026-09-verde.pdf"), estado(["$40.00", "$45.00"]));
  cli("scripts/ingesta-pdf.mjs", ["--file", join(r.estados, "bbva", "2026-09-azul.pdf"), "--institucion", "bbva", "--periodo", "2026-09", "--db", r.db, "--perfiles", r.perfiles]);
  cli("scripts/ingesta-pdf.mjs", ["--file", join(r.estados, "bbva", "Verde sint", "2026-09-verde.pdf"), "--institucion", "bbva/Verde sint", "--perfil", "bbva", "--periodo", "2026-09", "--db", r.db, "--perfiles", r.perfiles]);
  const ctx = ctxDe({ db: r.db, sesiones: r.store, estados: r.estados, perfiles: r.perfiles, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") }, { raiz: dir });
  const minimo = (html) => html.match(/<input type="radio" name="indice" value="(\d+)" required><span><b>[^<]+<\/b><span class="bus-ctx">Pago mínimo<\/span>/)?.[1];
  const abierto = escribir("buscar-renglones", await pedir(ctx, "POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Azul sint", campo: "pago_minimo" } }));
  const sim = escribir("buscar-simulada", await enviar(ctx, formDe(abierto.cuerpo, RUTAS.registroBuscarSimular), { extra: { indice: minimo(abierto.cuerpo) } }));
  const guardada = escribir("buscar-guardada", await enviar(ctx, formDe(sim.cuerpo, RUTAS.registroBuscarGuardar)));
  if (!/lector ya sabe dónde lo imprime tu banco/.test(guardada.cuerpo)) throw new Error("D4: el guardado no acusó la regla aprendida");
  const verde = await pedir(ctx, "POST", RUTAS.registroBuscar, { cuerpo: { entidad: "tarjeta", etiqueta: "Verde sint", campo: "pago_minimo" } });
  const sinAncla = escribir("buscar-sin-ancla", await enviar(ctx, formDe(verde.cuerpo, RUTAS.registroBuscarSimular), { extra: { indice: minimo(verde.cuerpo) } }));
  if (!/Lo veo en la app de mi banco/.test(sinAncla.cuerpo)) throw new Error("D4: sin ancla no se ofreció el respaldo");
  // Sin renglones: la vista pura con su respaldo como botón principal.
  const { paginaBuscar } = await import("../../scripts/lib/app-local/pantallas/buscar.mjs");
  escribir("buscar-sin-renglones", { codigo: 200, cuerpo: paginaBuscar({ entidad: "tarjeta", etiqueta: "Azul sint", campo: "pago_minimo", de: null, mes: "2026-09", paso: "sin-renglones", huecos: [] }) });
}
