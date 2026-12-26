import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { sembrarSalud, HOY_SALUD as hoy } from "../../tests/fixtures/salud/sembrar.mjs";
import { salud, ultimoCanary, BLOQUES, modeloCiego } from "./acciones/salud.mjs";
import { saludDe } from "./app-local/rutas/comun.mjs";
import { bloqueFaltantes, bloqueCuadre, bloqueCobertura, bloqueCampos, bloqueSinCategoria, bloqueActividad, bloqueInstalacion } from "./app-local/pantallas/salud-bloques.mjs";
import { manejar } from "./app-local/app.mjs";
import { validarEstado, VERSION_APP, RUTAS } from "./app-local/contrato.mjs";
import { mapaDesdeDisco } from "./cobertura-disco.mjs";
import { vistaDeDescargas } from "./descargas.mjs";
import { abrirLedgerLectura, openLedger, migrate, insertEstado, leerAserciones, movimientosPorEstado, LECTOR_DE_ENTIDAD, leerVerificaciones } from "./ledger.mjs";
import { pctTexto } from "./cobertura-declarada.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { evaluarAserciones } from "./aserciones.mjs";
import { resumenDeTodo, indexar } from "./verificacion.mjs";
import { nombreDeCuentaDeCobertura } from "./nombres-del-hogar.mjs";
import { fileURLToPath } from "node:url";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "salud-sint-"));
  try { return await fn(sembrarSalud(dir), dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
// FIC-101 (parte salud-repartida de FIC-48, respuesta 2 = repartir): «Salud de tus datos» ya no es pantalla; sus bloques viven
// donde se actúa y salen del MISMO acto `salud.leer`. Estas pruebas leen cada bloque en su destino.
const DESTINOS = Object.freeze({
  faltantes: RUTAS.estados, cuadre: RUTAS.estados, cobertura: RUTAS.estados, campos: RUTAS.registro,
  categorias: RUTAS.ordenarCompras, actividad: `${RUTAS.anotar}?via=csv`, instalacion: RUTAS.novedades });
const pedir = async (rutas, ruta = RUTAS.estados, ctx = {}, metodo = "GET") => {
  const [limpia, consulta] = ruta.split("?");
  return manejar({ metodo, ruta: limpia, consulta: Object.fromEntries(new URLSearchParams(consulta ?? "")),
    ctx: { rutas: { ...rutas, sesiones: rutas.sesion }, raiz: rutas.raiz, hoy, apagar() {}, ...ctx } });
};
// Un estado VÁLIDO de la página: sin puerta ni límites el contrato ya rechaza por otra cosa y no probaría `erroresDeSalud`.
const estado = (rutas, bloques) => ({ version: VERSION_APP, pagina: "estados", huecos: [], puerta: "mac",
  limites: { archivos: 5, mb_por_archivo: 20, mb_lote: 50 }, ...salud.leer(rutas, { hoy, bloques }) });
// `.identificacion` es la memoria de lectura de la bandeja (la lista que ya traía «Tus estados de cuenta»), no un dato del hogar.
const huellas = (dir) => readdirSync(dir, { withFileTypes: true }).filter((f) => f.name !== ".identificacion").flatMap((f) => f.isDirectory()
  ? huellas(join(dir, f.name)) : [[join(dir, f.name), createHash("sha256").update(readFileSync(join(dir, f.name))).digest("hex")]]);
const PANELES_DE_SALUD = /<section class="k-panel"><header><h[23]>(?:Qué estados te faltan|Cuadre y continuidad|Cuenta por mes|Campos verificados|Movimientos sin categoría|Actividad provisional|Tu instalación)<\/h[23]>[\s\S]*?<\/section>/g;
const visible = (h) => h.slice(h.indexOf("<body")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

test("GET /salud da 303 a Tu registro, ningún POST la despacha y ninguna página la enlaza", () => conHogar(async (rutas, dir) => {
  const antes = huellas(dir);
  const r = await pedir(rutas, RUTAS.salud);
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, RUTAS.registro);
  assert.equal((await pedir(rutas, RUTAS.salud, {}, "POST")).codigo, 405);
  assert.equal((await pedir(rutas, "/salud/guardar", {}, "POST")).codigo, 404);
  for (const ruta of [RUTAS.portada, RUTAS.registro, RUTAS.estados, ...new Set(Object.values(DESTINOS))]) {
    const h = (await pedir(rutas, ruta)).cuerpo;
    assert.doesNotMatch(h, /href="\/salud"|Ver salud detallada/, ruta);
  }
  assert.deepEqual(huellas(dir), antes);
}));

test("los ocho bloques de Salud, cada uno en su destino y con las cifras de su juez; GET no escribe un byte", () => conHogar(async (rutas, dir) => {
  const antes = huellas(dir);
  const mapa = mapaDesdeDisco({ raiz: rutas.raiz, dbPath: rutas.db, hoy, medirLegibilidad: false });
  const original = vistaDeDescargas({ cuentas: mapa.cobertura.cuentas, cortes: mapa.insumos.cortes, hoy });
  const todo = salud.leer(rutas, { hoy }).salud;
  const pagina = async (ruta) => { const r = await pedir(rutas, ruta); assert.equal(r.codigo, 200, `${ruta}: ${(r.errores ?? []).join(",")}`); return r.cuerpo; };

  // 1-3: Tus estados de cuenta. Faltantes y vencidos primero (recibo 0375), el cuadre arriba de la carga, la cobertura plegada.
  const estados = await pagina(RUTAS.estados), t = visible(estados);
  assert.match(t, new RegExp(`${original.total.nFaltan} estados por bajar · ${original.total.nVencidos} vencidos`));
  assert.match(t, /Vencidos:.*feb 2026/);
  assert.match(t, /Próximo estado:.*5 may/);
  assert.match(t, /sin fecha: día de corte no establecido/);
  assert.ok(t.indexOf("Qué estados te faltan") < t.indexOf("Cuadre y continuidad"));
  assert.ok(t.indexOf("Cuadre y continuidad") < t.indexOf("Elige los PDF que descargaste"), "arriba de la carga");
  assert.match(t, /Cuenta 2 · bbva · ene 2026 ✓ Cuadra ⊘ No evaluable/);
  assert.match(t, /⚠ No cuadra/);
  assert.match(estados, /<details class="sal-pliego" id="cuenta-por-mes"><summary>Cuenta por mes<\/summary>/);
  assert.match(t, new RegExp(`${todo.cobertura.cargados} de ${todo.cobertura.exigibles} meses exigibles cargados · ${pctTexto(todo.cobertura)}`));
  assert.ok(t.lastIndexOf("Cuenta por mes") > t.indexOf("Elige los PDF que descargaste"), "plegado debajo de la carga");
  // 4: la puesta a punto ya vive en Tu registro y no se repite como bloque de Salud.
  const registro = await pagina(RUTAS.registro), tr = visible(registro);
  assert.equal((tr.match(/Te faltan \d+ cosas?/g) ?? []).length, 1);
  assert.doesNotMatch(tr, /La misma cuenta de Tu registro y del tablero/);
  // 5: campos verificados, junto al resumen de confianza.
  assert.match(tr, new RegExp(`${todo.campos.verificados} de ${todo.campos.total} campos verificados`));
  assert.match(tr, /1 de 7 campos verificados/);
  assert.ok(tr.indexOf("¿En qué puedo confiar hoy?") < tr.indexOf("Campos verificados"));
  // 6: movimientos sin categoría, en Ordenar compras (todos los meses, el denominador conservado).
  const compras = visible(await pagina(RUTAS.ordenarCompras));
  assert.match(compras, /Movimientos sin categoría/);
  for (const m of todo.categorias) assert.match(compras, new RegExp(`${m.sin_categoria} / ${m.movimientos} ${m.pct.toFixed(1)} %`));
  // 7: actividad provisional, en Anota un gasto (vía CSV).
  const csv = visible(await pagina(`${RUTAS.anotar}?via=csv`));
  assert.match(csv, /Actividad provisional/);
  assert.match(csv, /1 movimientos · última fecha observada: 15 abr/);
  // 8: tu instalación, en Novedades.
  const nov = visible(await pagina(RUTAS.novedades));
  assert.match(nov, /Tu instalación/);
  assert.match(nov, /Última auditoría diaria ⚠ Alarma/);
  assert.match(nov, /Sin registro local comprobable/);
  assert.deepEqual(huellas(dir), antes);
}));

test("quien llega por el hogar ve los mismos bloques que la Mac, y ninguno trae un botón de escribir", () => conHogar(async (rutas, dir) => {
  const antes = huellas(dir);
  const mac = visible((await pedir(rutas, RUTAS.estados)).cuerpo);
  for (const quien of ["pareja:cel", "titular:cel"]) {
    const r = await pedir(rutas, RUTAS.estados, { via: "hogar", quien });
    assert.equal(r.codigo, 200, quien);
    const t = visible(r.cuerpo);
    for (const bloque of ["Qué estados te faltan", "Cuadre y continuidad", "Cuenta por mes"]) assert.match(t, new RegExp(bloque), `${quien}: ${bloque}`);
    const cifra = (x) => x.match(/\d+ estados por bajar · \d+ vencidos/)[0];
    assert.equal(cifra(t), cifra(mac));
  }
  // Los bloques son lectura: ni formulario ni botón de enviar dentro de su hoja, en ningún destino ni para ninguna puerta.
  for (const ruta of new Set(Object.values(DESTINOS))) {
    for (const quien of ["pareja:cel", "titular:cel"]) {
      const r = await pedir(rutas, ruta, { via: "hogar", quien });
      assert.equal(r.codigo, 200, `${ruta} ${quien}`);
      const paneles = r.cuerpo.match(PANELES_DE_SALUD) ?? [];
      assert.ok(paneles.length, `${ruta} ${quien}: dibuja sus bloques`);
      for (const p of paneles) assert.doesNotMatch(p, /<form|<button|type="submit"|\sonclick=/, `${ruta} ${quien}`);
    }
  }
  assert.deepEqual(huellas(dir), antes);
}));

test("descargas es el MISMO juez de ops/descargas: meses, cortes, gracia, orden y totales", () => conHogar(async (rutas) => {
  const mapa = mapaDesdeDisco({ raiz: rutas.raiz, dbPath: rutas.db, hoy, medirLegibilidad: false });
  const original = vistaDeDescargas({ cuentas: mapa.cobertura.cuentas, cortes: mapa.insumos.cortes, hoy });
  const d = salud.leer(rutas, { hoy }).salud.descargas;
  assert.deepEqual(d.total, original.total);
  const sinNombre = ({ cuenta, ...f }) => f;
  assert.deepEqual(d.filas.map(sinNombre), original.filas.map(sinNombre));
  assert.equal(d.filas[0].nVencidos, original.total.nVencidos);
  const mapaVisible = salud.leer(rutas, { hoy }).salud.cobertura;
  assert.equal(mapaVisible.cuentas.find((c) => c.cuenta.includes("bbva")).filas.find((f) => f.periodo === "2026-03").estado, "en-disco");
}));

test("E1/E2/E3 y campos comparten los jueces del libro, incluyendo rota y sin mes anterior", () => conHogar(async (rutas) => {
  const db = abrirLedgerLectura(rutas.db);
  try {
    const s = salud.leer(rutas, { hoy }).salud;
    const es = evaluarAserciones(leerAserciones(db), movimientosPorEstado(db));
    assert.deepEqual(s.estados.map((e) => [e.mes, e.E1, e.E2, e.E3]), es.map((e) => [e.periodo, e.E1.estado, e.E2.estado, e.E3.estado]));
    assert.equal(s.estados[0].E1, "cuadra");
    assert.equal(s.estados[0].E2, "no-evaluable");
    assert.equal(s.estados[1].E1, "rota");
    const r = resumenDeTodo(Object.fromEntries(Object.entries(LECTOR_DE_ENTIDAD).map(([ent, fn]) => [ent, fn(db)])), indexar(leerVerificaciones(db)), hoy);
    assert.deepEqual(s.campos, { total: r.total, verificados: r.verificados, por_motivo: r.por_motivo });
    assert.equal(s.campos.verificados, 1);
  } finally { db.close(); }
}));

test("sin categoría cuenta filas, conserva su denominador y la actividad declara su frescura", () => conHogar(async (rutas) => {
  const s = salud.leer(rutas, { hoy }).salud;
  assert.deepEqual(s.categorias.map((m) => [m.movimientos, m.sin_categoria, m.pct]), [[1, 1, 100], [1, 1, 100]]);
  assert.equal(s.actividad[0].hasta, "2026-04-15");
  assert.equal(s.actividad[0].cargada_en, "2026-04-16T01:30:00Z");
  const db = openLedger(rutas.db);
  try { db.prepare("UPDATE transaccion SET monto_centavos = monto_centavos * 7").run(); } finally { db.close(); }
  assert.deepEqual(salud.leer(rutas, { hoy }).salud.categorias, s.categorias, "los importes no cambian el porcentaje de filas");
}));

test("sin libro o sin mapa la página sigue explicando huecos; nunca afirma cero ni completo", () => conHogar(async (rutas, dir) => {
  const sinLibro = { ...rutas, db: join(dir, "ausente.sqlite") };
  const s = salud.leer(sinLibro, { hoy }).salud;
  assert.equal(s.ledger_leido, false);
  assert.equal(s.cobertura.pct, null);
  assert.equal(s.campos, null);
  assert.equal(s.estados, null);
  const r = await pedir(sinLibro);
  assert.equal(r.codigo, 200);
  assert.match(visible(r.cuerpo), /Sin libro: porcentaje de carga sin decir/);
  assert.doesNotMatch(visible(r.cuerpo), /100%|0 de \d+ campos/);
  const vacio = salud.leer({ ...sinLibro, raiz: null }, { hoy }).salud;
  assert.equal(vacio.descargas, null);
  assert.equal(vacio.cobertura.nivel, "ciego");
  assert.equal((await pedir({ ...sinLibro, raiz: null })).codigo, 200);
  assert.equal((await pedir({ ...sinLibro, raiz: null }, RUTAS.novedades)).codigo, 200);
}));

test("reglas ilegibles no tapan descargas; no se declara un cero de categorización", () => conHogar(async (rutas) => {
  writeFileSync(rutas.local, "no es JSON");
  const s = salud.leer(rutas, { hoy }).salud;
  assert.notEqual(s.descargas, null);
  assert.equal(s.categorias, null);
  assert.equal((await pedir(rutas)).codigo, 200);
  assert.match(visible((await pedir(rutas, RUTAS.ordenarCompras)).cuerpo), /No se pudo leer la categorización actual/);
}));

test("sin detalles, ni siquiera en el contrato: centinelas, rutas, terminaciones y deltas no salen", () => conHogar(async (rutas) => {
  const e = estado(rutas);
  const serial = JSON.stringify(e) + (await Promise.all([...new Set(Object.values(DESTINOS))].map(async (d) => (await pedir(rutas, d)).cuerpo))).join("");
  assert.doesNotMatch(serial, /SENTINELA|privado\.csv|delta_centavos|monto_centavos|prosa privada/);
  assert.equal(nombreDeCuentaDeCobertura("_cuentas/sint/1234", 2), "Cuenta 2 · sint");
  const original = structuredClone(e);
  assert.deepEqual(validarEstado(original), [], "el estado base es válido");
  e.salud.estados[0].E1 = "verde-inventado";
  assert.deepEqual(validarEstado(e), ["salud:estados-sin-forma"]);
  const conImporte = structuredClone(original);
  conImporte.salud.estados[0].monto_centavos = 1;
  assert.ok(validarEstado(conImporte).includes("salud:detalle-prohibido:monto_centavos"));
  const malformado = structuredClone(original);
  malformado.salud.actividad = [{ cuenta: "sin número", movimientos: 1, hasta: "2026-04-15", cargada_en: "2026-04-15T12:00:00Z" }];
  assert.deepEqual(validarEstado(malformado), ["salud:actividad-sin-forma"]);
  const sinBloque = structuredClone(original);
  delete sinBloque.salud.actividad;
  assert.deepEqual(validarEstado(sinBloque), [], "un destino valida sólo los bloques que pidió");
  for (const d of new Set(Object.values(DESTINOS))) {
    const h = (await pedir(rutas, d)).cuerpo;
    assert.doesNotMatch((h.match(PANELES_DE_SALUD) ?? []).join(""), /<script|\ssrc=|<link|\sonclick=/, d);
    assert.doesNotMatch(h.replace(ETIQUETAS_DE_APP, ""), /<link\b[^>]*href="https?:/, d);
  }
}));

test("una lectura que revienta se dibuja ciega, con su contrato cumplido, y no tumba la página (hueco ≠ cero)", () => conHogar(async (rutas) => {
  const bloques = [...BLOQUES];
  const ciego = saludDe({ rutas, get raiz() { throw new Error("disco ilegible"); } }, hoy, bloques);
  assert.deepEqual(ciego, modeloCiego(hoy, bloques));
  assert.equal(ciego.cobertura.nivel, "ciego");
  assert.deepEqual(validarEstado({ version: VERSION_APP, pagina: "estados", huecos: [], puerta: "mac",
    limites: { archivos: 5, mb_por_archivo: 20, mb_lote: 50 }, salud: ciego }), []);
  const t = visible(`<body>${[bloqueFaltantes, bloqueCuadre, bloqueCobertura, bloqueCampos, bloqueSinCategoria, bloqueActividad, bloqueInstalacion].map((b) => b(ciego)).join("")}`);
  for (const frase of ["No se pudo leer la carpeta de estados", "No se pudieron leer las revisiones", "No se pudo observar la cobertura",
    "No se pudieron leer los campos verificados", "No se pudo leer la categorización", "No se pudo leer la actividad provisional", "Sin información de versión"]) {
    assert.match(t, new RegExp(frase), frase);
  }
  assert.doesNotMatch(t, /100|\b0 de \d+/, "ni cero ni completo");
}));

test("último canary toma sólo cierres reconocidos; sin evidencia no inventa versión ni respaldo", () => conHogar(async (rutas, dir) => {
  assert.equal(ultimoCanary("texto suelto"), null);
  assert.deepEqual(salud.leer(rutas, { hoy }).salud.canary, { fecha: "2026-04-18T12:00:00Z", estado: "alarma" });
  writeFileSync(join(dir, "_audit", "self-audit.log"), "sólo hay una corrida incompleta");
  const s = salud.leer(rutas, { hoy }).salud;
  assert.equal(s.canary, null);
  assert.equal(s.version, null);
  assert.equal(s.respaldo, null);
  assert.match(visible((await pedir(rutas, RUTAS.novedades)).cuerpo), /Sin registro local comprobable/);
}));

// 0426 (D3 = b del capitán): una tarjeta del registro sin NINGÚN estado ya no desaparece de Salud ni del
// tablero: se dice con su primer estado y la cobertura deja de afirmar 100 %.
test("ROJO→VERDE: Salud y el tablero cuentan la tarjeta sin ningún estado (P9)", () => conHogar(async (rutas) => {
  const tablero = () => leerTableroHogar({ dbPath: rutas.db, raiz: rutas.raiz, hoy, asesor: false,
    categorizacion: { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store } }).tablero.espera;
  const antes = tablero();
  const db = openLedger(rutas.db);
  try {
    db.prepare("INSERT INTO tarjeta (etiqueta, institucion, corte, tasa) VALUES (?, ?, ?, ?)").run("Plata sint", "banco-plata", 12, 40);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tarjeta WHERE etiqueta = 'Plata sint'").get().n, 1);
  } finally { db.close(); }
  const s = salud.leer(rutas, { hoy }).salud;
  const fila = s.descargas.filas.find((f) => f.sin_estados);
  assert.ok(fila, "la tarjeta sin estados no llegó a «Qué estados te faltan»");
  assert.equal(fila.cuenta, "Cuenta 2 · Plata sint", "se nombra por su etiqueta (sin dígitos), no por su carpeta");
  assert.deepEqual(fila.faltan, ["2026-04"], "su primer estado: el más reciente que ya publicó su banco (corte 12 + 2 días ≤ 18 abr)");
  assert.equal(s.cobertura.nSinEstados, 1);
  const t = visible((await pedir(rutas, RUTAS.estados)).cuerpo);
  assert.match(t, /Cuenta 2 · Plata sint Sin ningún estado Falta su primer estado \(abr 2026\)\./);
  assert.match(t, /sin ningún estado aparece con el primero que se le pide/);
  assert.doesNotMatch(t, /Sólo se incluyen las cuentas con documentos reconocidos/);
  const despues = tablero();
  assert.equal(despues.estados_faltan, antes.estados_faltan + 1, "el chip del tablero no contó el primer estado de la tarjeta vacía");
  assert.match(t, /\d+ de \d+ meses exigibles cargados · \d+% · \d+ en disco sin cargar · 1 cuenta sin ningún estado\./);
}));

test("ROJO→VERDE: con todo cargado salvo una cuenta vacía, la cobertura ya no dice 100 % (P9)", () => {
  const dir = mkdtempSync(join(tmpdir(), "salud-vacia-"));
  try {
    const carpeta = join(dir, "data", "estados_cuenta", "banco-oro");
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(join(carpeta, "2026-04.pdf"), "documento sintético oro");
    const rutas = { db: join(dir, "l.sqlite"), raiz: dir, taxonomia: join(fileURLToPath(new URL("../../", import.meta.url)), "taxonomy.json"),
      local: join(dir, "local.json"), store: join(dir, "recl.json") };
    const db = openLedger(rutas.db);
    try {
      migrate(db, join(fileURLToPath(new URL("../../", import.meta.url)), "db", "migrations"));
      db.prepare("INSERT INTO tarjeta (etiqueta, institucion, corte) VALUES (?, ?, ?)").run("Oro sint", "banco-oro", 12);
      insertEstado(db, { institucion: "banco-oro", periodo: "2026-04", archivo: "2026-04.pdf",
        origen_sha256: createHash("sha256").update("documento sintético oro").digest("hex"), formato: "pdf", ingerido_en: "2026-04-01T12:00:00Z" });
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM estado_cuenta").get().n, 1);
    } finally { db.close(); }
    const completa = salud.leer(rutas, { hoy }).salud.cobertura;
    assert.deepEqual([completa.nivel, completa.cargados, completa.exigibles], ["completa", 1, 1], "control: una sola cuenta, cargada");
    const db2 = openLedger(rutas.db);
    try { db2.prepare("INSERT INTO cuenta (etiqueta, institucion) VALUES (?, ?)").run("Débito sint", "banco-debito"); } finally { db2.close(); }
    const c = salud.leer(rutas, { hoy }).salud.cobertura;
    assert.deepEqual([c.nivel, c.cargados, c.exigibles, c.nSinEstados], ["parcial", 1, 2, 1]);
    assert.notEqual(pctTexto(c), "100%");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// FINC-218 estado-rechazado: with nothing to download the headline says so instead of «0 estados por bajar · 0 vencidos».
test("«Qué estados te faltan» dice «Nada por bajar» cuando no falta ni vence nada, y las cifras cuando sí", () => {
  const fila = { cuenta: "bbva", faltan: [], vencidos: [], nFaltan: 0, nVencidos: 0, sin_estados: false, corteConocido: true, siguiente: null, proximo: "2026-06-05", diasAProximo: 10 };
  const bloque = (total, filas) => visible(`<body>${bloqueFaltantes({ ledger_leido: true, en_bandeja: null, descargas: { graciaDias: 5, total, filas } })}`);
  const alDia = bloque({ nFaltan: 0, nVencidos: 0, nCuentasVencidas: 0 }, [fila]);
  assert.match(alDia, /Nada por bajar/);
  assert.doesNotMatch(alDia, /0 estados por bajar|0 vencidos/);
  const pendiente = { ...fila, faltan: ["2026-04"], nFaltan: 1 };
  assert.match(bloque({ nFaltan: 1, nVencidos: 0, nCuentasVencidas: 0 }, [pendiente]), /1 estados por bajar · 0 vencidos/);
});
