// cierre-de-huecos.test — el JUEZ del cierre (`planDeCierre`) y las derivaciones que la pantalla
// `/huecos` de la app sigue consultando (recibo 0319). Eran las pruebas de la página del modo
// `--verificar`; quedan las del juez, las de las huellas del documento y las de marca/contador/verificados.
// PURAS: fixtures INVENTADAS con montos CENTINELA; ningún test lee `data/` ni la base real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { control, planDeCierre, vistasDeSlot, conAcompanante, camposVerificados, glosaDeMotivoDeCierre } from "./cierre-de-huecos.mjs";
/** La glosa de un error `motivo:n` (el número no le sirve a una persona). */
const textoDeError = (e) => glosaDeMotivoDeCierre(String(e).split(":")[0]);
import { frescuraDeMarca, rastroDeMarca, marcaDeHueco, marcasDeHuecos, contadorDeHueco, contadoresDeHuecos } from "./huecos-estado.mjs";
import {
  documentosSinCambiar, huellaDeArchivo, listarCandidatosConHuella,
} from "./verificar-receptor.mjs";
import { planDeHuecos } from "./plan-verificacion.mjs";
import { estadoDeEntidad, indexar } from "./verificacion.mjs";
import { desgloseDeResumen, FALTANTES_SIN_CLASE } from "./huecos-estado.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOY = "2026-09-06";

// --- El modelo sintético -------------------------------------------------------
// Una tarjeta (saldo/límite se atestiguan, tasa/corte/pago se señalan), un gasto fijo con
// DOS fuentes posibles (obliga a elegir), un evento, y una cuenta cuyo saldo se señala.

const FILAS = {
  tarjeta: [{ etiqueta: "Tarjeta Inventada", saldo_centavos: 1111111, limite_centavos: 5000000, tasa: null, corte: null, pago: null, institucion: "bancoinventado" }],
  prestamo: [],
  cuenta: [{ etiqueta: "cuenta-inventada", saldo_centavos: 3333333, institucion: "bancoinventado" }],
  gasto_fijo: [{ etiqueta: "renta-inventada", monto_centavos: 2222222 }],
  evento: [{ etiqueta: "evento-inventado", deadline: "2027-03" }],
  ingreso: [],
  prestacion: [],
};

function modelo(verificaciones = []) {
  const idx = indexar(verificaciones);
  const porEntidad = {};
  for (const [entidad, filas] of Object.entries(FILAS)) {
    porEntidad[entidad] = estadoDeEntidad(entidad, filas, idx, HOY);
  }
  const todos = Object.values(porEntidad).flat();
  const filas = {};
  for (const [entidad, fs_] of Object.entries(FILAS)) for (const f of fs_) filas[`${entidad}|${f.etiqueta}`] = f;
  return { porEntidad, todos, huecos: planDeHuecos(todos).huecos, filas };
}

const hueco = (m, entidad, campo) => m.huecos.find((h) => h.entidad === entidad && h.campo === campo);
const cerrar = (m, cuerpo, senalados = {}) =>
  planDeCierre({ cuerpo, huecos: m.huecos, senalados, filas: m.filas, opts: { fecha: HOY } });

// ── La partición: la página ofrece las TRES vías, no dos ────────────────────────

test("la página parte los huecos en las mismas TRES vías que el plan de la terminal", () => {
  const m = modelo();
  const vias = new Set(m.huecos.map((h) => h.via));
  assert.ok(vias.has("señalar") && vias.has("atestiguar"), `vías: ${[...vias].join(",")}`);
  // `tarjeta.saldo` YA tiene valor ⇒ se ATESTIGUA. Mandarlo a teclear sería invitar al
  // retecleo de un número correcto, que es el defecto que el recibo 0108 cerró.
  assert.equal(hueco(m, "tarjeta", "saldo").via, "atestiguar");
  assert.equal(hueco(m, "tarjeta", "tasa").via, "señalar");
});

// ── LA FUENTE SIGUE OBLIGATORIA Y SIN DEFAULT ───────────────────────────────────

test("un hueco marcado SIN fuente no se escribe, y se dice cuál falta", () => {
  const m = modelo();
  const h = hueco(m, "gasto_fijo", "monto");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`sin-fuente:${h.n}`]);
  assert.deepEqual(p.pasos, [], "un plan rechazado no lleva un solo paso");
  assert.match(textoDeError(p.errores[0]), /ninguna fuente es el default/);
});

test("una fuente que ese campo NO admite se RECHAZA aunque llegue por un POST a mano", () => {
  // El lavado de procedencia que `FUENTES_POR_CAMPO` existe para impedir, intentado por la
  // ventana que abre una pantalla: ningún estado de cuenta confirma el monto de una renta.
  const m = modelo();
  const h = hueco(m, "gasto_fijo", "monto");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta" });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`fuente-fuera-de-tabla:${h.n}`]);
});

test("una fuente inventada tampoco entra", () => {
  const m = modelo();
  const h = hueco(m, "gasto_fijo", "monto");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "porque-si" });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`fuente-invalida:${h.n}`]);
});

// ── CONFIRMAR NO ES TECLEAR, PERO PESA LO MISMO ─────────────────────────────────

test("atestiguar escribe SÓLO la marca: ni un valor viaja en el comando", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta" });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.equal(p.pasos.length, 1);
  assert.equal(p.pasos[0].tipo, "marcar");
  assert.deepEqual(p.pasos[0].args, [
    "marcar", "--entidad", "tarjeta", "--etiqueta", "Tarjeta Inventada", "--campo", "saldo",
    "--fuente", "estado-de-cuenta", "--fecha", HOY,
  ]);
  // EL PUNTO ENTERO: el valor guardado NO aparece en la invocación. `set-*` lo reescribiría.
  assert.ok(!p.pasos[0].args.some((a) => /11111/.test(String(a))), "atestiguar no re-escribe el valor");
});

test("sin la casilla de confirmación no se escribe nada de ese hueco (el default es NO)", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  // La fuente llega (el `<input type=hidden>` de la fuente única viaja siempre), pero la
  // casilla no: eso es "no lo marqué", y no puede alcanzar para sellar.
  const p = cerrar(m, { [control(h.n, "fuente")]: "estado-de-cuenta" });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, ["nada-seleccionado"]);
});

test("no se atestigua un campo VACÍO ni un límite en cero: el mismo juez que la terminal", () => {
  // `planAtestiguar` mide contra la fila real. Si el valor no está, no hay nada que sellar —
  // y una verificación que verifica la nada es peor que no tenerla.
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const vacias = { ...m.filas, "tarjeta|Tarjeta Inventada": { etiqueta: "Tarjeta Inventada", saldo_centavos: null } };
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta" },
    huecos: m.huecos, filas: vacias, opts: { fecha: HOY },
  });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`campo-vacio:${h.n}`]);
});

test("`declarado` se escribe pero el paso DICE que no verifica (el hueco sigue abierto)", () => {
  const m = modelo();
  const h = hueco(m, "evento", "deadline");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "declarado" });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.equal(p.pasos[0].verifica, false, "declarado se REGISTRA y NO verifica");
  const conContrato = cerrar(m, { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "contrato" });
  assert.equal(conContrato.pasos[0].verifica, true);
});

// ── VARIOS POR SESIÓN, Y TODO O NADA ────────────────────────────────────────────

test("VARIOS huecos se cierran en un solo acto — es la razón de existir de la página", () => {
  const m = modelo();
  const a = hueco(m, "tarjeta", "saldo");
  const b = hueco(m, "tarjeta", "limite");
  const c = hueco(m, "gasto_fijo", "monto");
  const p = cerrar(m, {
    [control(a.n, "confirmo")]: "1", [control(a.n, "fuente")]: "estado-de-cuenta",
    [control(b.n, "confirmo")]: "1", [control(b.n, "fuente")]: "estado-de-cuenta",
    [control(c.n, "confirmo")]: "1", [control(c.n, "fuente")]: "contrato",
  });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.equal(p.pasos.length, 3);
  assert.deepEqual(p.marcados.sort((x, y) => x - y), [a.n, b.n, c.n].sort((x, y) => x - y));
});

test("TODO O NADA: un hueco incompleto no deja escribir los demás, y se nombra cuál", () => {
  // Escribir "casi todo" y devolver una página con cara de éxito es el instrumento mintiendo
  // en la dirección que tranquiliza: el que se quedó afuera se descubre semanas después.
  const m = modelo();
  const a = hueco(m, "tarjeta", "saldo");
  const c = hueco(m, "gasto_fijo", "monto");
  const p = cerrar(m, {
    [control(a.n, "confirmo")]: "1", [control(a.n, "fuente")]: "estado-de-cuenta",
    [control(c.n, "confirmo")]: "1",
  });
  assert.equal(p.ok, false);
  assert.deepEqual(p.pasos, []);
  assert.deepEqual(p.errores.map((e) => Number(String(e).split(":")[1])), [c.n], "y se nombra cuál");
});

// ── TECLEAR: el camino que hoy no tiene huecos pero tiene que existir ───────────

test("teclear arma la invocación de `set-*` con la BANDERA, no con el nombre del campo", () => {
  // `dia_pago` se escribe `--dia-pago`, y la lista blanca de `onboarding-mantenimiento`
  // rechaza `--dia_pago` con exit 2. Acá se usa un campo sin traducción para fijar la forma,
  // y `banderaDeCampo` es el único traductor.
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const comoTecleable = { ...h, via: "teclear" };
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta", [control(h.n, "valor")]: "999.00" },
    huecos: [comoTecleable], filas: m.filas, opts: { fecha: HOY, db: "/tmp/x.sqlite", store: "/tmp/x.jsonl" },
  });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.deepEqual(p.pasos[0].args, [
    "set-tarjeta", "--etiqueta", "Tarjeta Inventada", "--saldo", "999.00",
    "--fuente", "estado-de-cuenta", "--db", "/tmp/x.sqlite", "--store", "/tmp/x.jsonl",
  ]);
});

test("`--store` VIAJA con `--db`: `set-*` re-proyecta, y separarlos borra lo que no está", () => {
  // Medido el 2026-09-06: con `--db` a una base sintética y el store cayendo al default, la
  // re-proyección borró la cuenta, el gasto fijo y el evento — y reportó éxito.
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta", [control(h.n, "valor")]: "1.00" },
    huecos: [{ ...h, via: "teclear" }], filas: m.filas, opts: { fecha: HOY, db: "/tmp/a", store: "/tmp/b" },
  });
  const i = p.pasos[0].args.indexOf("--db");
  assert.ok(i > 0 && p.pasos[0].args.includes("--store"), "las dos rutas son un par");
});

test("un valor NEGATIVO no se cuela: desde la página no hay dónde declarar el saldo a favor", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta", [control(h.n, "valor")]: "-500" },
    huecos: [{ ...h, via: "teclear" }], filas: m.filas, opts: { fecha: HOY },
  });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`valor-negativo:${h.n}`]);
});

test("teclear sin valor se rechaza nombrado", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "saldo");
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta" },
    huecos: [{ ...h, via: "teclear" }], filas: m.filas, opts: { fecha: HOY },
  });
  assert.deepEqual(p.errores, [`sin-valor:${h.n}`]);
});

// ── SEÑALAR: la elección viaja como ÍNDICE, y el dudoso no entra solo ───────────

test("señalar escribe por `señalar --elegir <n>`, con el emisor y el camino medidos", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "tasa");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" }, {
    [h.n]: { archivo: "/tmp/e.pdf", indice: 2, emisor: "bancoinventado", ocr: true, dudoso: false },
  });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.equal(p.pasos[0].tipo, "senalar");
  assert.deepEqual(p.pasos[0].args, [
    "--file", "/tmp/e.pdf", "--etiqueta", "Tarjeta Inventada", "--campo", "tasa",
    "--emisor", "bancoinventado", "--elegir", "2", "--ocr",
  ]);
  // La fuente NO se elige: sale del documento. Ofrecerla sería invitar a degradarla.
  assert.equal(p.pasos[0].fuente, "estado-de-cuenta");
});

test("señalar marcado SIN haber elegido en el documento se rechaza (no se adivina una fila)", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "tasa");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" }, {});
  assert.deepEqual(p.errores, [`sin-documento:${h.n}`]);
});

test("sin EMISOR no se señala: sin bolsa, la regla de un banco pisa la de otro", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "tasa");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" }, {
    [h.n]: { archivo: "/tmp/e.pdf", indice: 1, emisor: "", ocr: false, dudoso: false },
  });
  assert.deepEqual(p.errores, [`sin-emisor:${h.n}`]);
});

test("una lectura OCR DUDOSA no entra sin que el capitán la confirme contra el papel", () => {
  const m = modelo();
  const h = hueco(m, "tarjeta", "tasa");
  const base = { archivo: "/tmp/e.pdf", indice: 1, emisor: "x", ocr: true, dudoso: true };
  const sinAceptar = cerrar(m, { [control(h.n, "confirmo")]: "1" }, { [h.n]: base });
  assert.deepEqual(sinAceptar.errores, [`lectura-dudosa-no-confirmada:${h.n}`]);
  const aceptando = cerrar(m, { [control(h.n, "confirmo")]: "1" }, { [h.n]: { ...base, acepto: true } });
  assert.equal(aceptando.ok, true, aceptando.errores.join(","));
  assert.ok(aceptando.pasos[0].args.includes("--acepto-dudoso"), "la afirmación viaja explícita");
});

// ── EL ACOMPAÑANTE (SPEC-finanzas§CAT): hay campos que no se escriben solos ─────
//
// `tarjeta.cat` es el único hoy, y es SEÑALABLE, así que el carril que lo cierra es el de
// señalar. Sin estas reglas `señalar` aprendía la regla, escribía `perfiles.json` y recién
// entonces `set-tarjeta` moría con `[cat-sin-supuesto]`: media escritura hecha.

const conCat = (extra = {}) => {
  const orig = FILAS.tarjeta[0];
  FILAS.tarjeta = [{ ...orig, ...extra }];
  const m = modelo();
  FILAS.tarjeta = [orig];
  return m;
};

test("el acompañante lo declara la TABLA, no un `if` sobre el nombre del campo", () => {
  const m = conCat();
  const h = hueco(m, "tarjeta", "cat");
  assert.ok(h, "el CAT es un campo verificable de la tarjeta");
  assert.equal(h.via, "señalar", "el CAT se lee del estado de cuenta");
  // Ningún otro campo de esta tarjeta lo pide: si `acompananteDeCampo` se aplicara a todos,
  // estos dos se romperían y el guard estaría midiendo otra cosa.
  const p = cerrar(m, { [control(hueco(m, "tarjeta", "tasa").n, "confirmo")]: "1" }, {
    [hueco(m, "tarjeta", "tasa").n]: { archivo: "/tmp/e.pdf", indice: 1, emisor: "x" },
  });
  assert.equal(p.ok, true, p.errores.join(","));
});

test("señalar un CAT sin su supuesto se rechaza ANTES de aprender la regla", () => {
  const m = conCat();                       // la fila NO tiene `cat_supuesto`
  const h = hueco(m, "tarjeta", "cat");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" }, {
    [h.n]: { archivo: "/tmp/e.pdf", indice: 1, emisor: "bancoinventado" },
  });
  assert.equal(p.ok, false);
  assert.deepEqual(p.errores, [`sin-acompanante:${h.n}`]);
  assert.deepEqual(p.pasos, [], "todo o nada: no se corre un `señalar` que va a morir al final");
});

test("el supuesto dado VIAJA por la bandera de `señalar`, no por la de `set-*`", () => {
  const m = conCat();
  const h = hueco(m, "tarjeta", "cat");
  const p = cerrar(m, {
    [control(h.n, "confirmo")]: "1",
    [control(h.n, "acompanante")]: "sin IVA, al corte de agosto",
  }, { [h.n]: { archivo: "/tmp/e.pdf", indice: 1, emisor: "bancoinventado" } });
  assert.equal(p.ok, true, p.errores.join(","));
  const i = p.pasos[0].args.indexOf("--acompanante");
  assert.ok(i > 0, `la bandera de señalar: ${p.pasos[0].args.join(" ")}`);
  assert.equal(p.pasos[0].args[i + 1], "sin IVA, al corte de agosto");
  // `señalar` es quien traduce a `--cat-supuesto`; el plan no puede escribirla por él.
  assert.ok(!p.pasos[0].args.includes("--cat-supuesto"), "acá no se reimplementa la traducción");
});

test("si la fila YA tiene el supuesto, dejarlo vacío NO es un rechazo: retecleralo sería el defecto", () => {
  const m = conCat({ cat_supuesto: "sin IVA, saldo supuesto declarado por el emisor" });
  const h = hueco(m, "tarjeta", "cat");
  const p = cerrar(m, { [control(h.n, "confirmo")]: "1" }, {
    [h.n]: { archivo: "/tmp/e.pdf", indice: 1, emisor: "bancoinventado" },
  });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.ok(!p.pasos[0].args.includes("--acompanante"), "no se reenvía un texto que ya está");
});

test("TECLEAR lo exige SIEMPRE, y la bandera sale de la tabla (no del nombre del campo)", () => {
  // `ops/verificar.sh` pregunta y sale con 2 si lo dejás vacío, tenga o no la fila el dato:
  // el valor que se escribe es NUEVO y el supuesto viejo puede no ser el suyo. Las dos puertas
  // bendecidas difieren, y cada una se espeja tal cual.
  const m = conCat({ cat_supuesto: "un supuesto viejo" });
  const h = { ...hueco(m, "tarjeta", "cat"), via: "teclear" };
  const base = { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta", [control(h.n, "valor")]: "42.5" };
  const sin = planDeCierre({ cuerpo: base, huecos: [h], filas: m.filas, opts: { fecha: HOY } });
  assert.deepEqual(sin.errores, [`sin-acompanante:${h.n}`]);

  const con = planDeCierre({
    cuerpo: { ...base, [control(h.n, "acompanante")]: "sin IVA" },
    huecos: [h], filas: m.filas, opts: { fecha: HOY },
  });
  assert.equal(con.ok, true, con.errores.join(","));
  const i = con.pasos[0].args.indexOf("--cat-supuesto");
  assert.ok(i > 0, `la BANDERA lleva guion, no guion bajo: ${con.pasos[0].args.join(" ")}`);
  assert.equal(con.pasos[0].args[i + 1], "sin IVA");
  assert.ok(!con.pasos[0].args.includes("--cat_supuesto"), "la lista blanca del CLI rechaza el guion bajo");
});

test("atestiguar NO pide acompañante: no escribe un valor, y aceptarlo sería descartarlo", () => {
  const m = conCat({ cat: 42.5, cat_supuesto: "sin IVA" });
  const base = hueco(m, "tarjeta", "cat");
  // Forzado a atestiguar: el CAT ya está y lo único que falta es la procedencia.
  const h = { ...base, via: "atestiguar", presente: true, sin_valor: null };
  const p = planDeCierre({
    cuerpo: { [control(h.n, "confirmo")]: "1", [control(h.n, "fuente")]: "estado-de-cuenta" },
    huecos: [h], filas: m.filas, opts: { fecha: HOY },
  });
  assert.equal(p.ok, true, p.errores.join(","));
  assert.equal(p.pasos[0].tipo, "marcar");
  assert.ok(!p.pasos[0].args.some((a) => /acompanante|cat-supuesto/.test(a)), "sólo la marca");
});

test("`sin-acompanante` tiene glosa en la lengua del capitán, no un kebab crudo", () => {
  const t = textoDeError("sin-acompanante:7");
  assert.ok(t.length > 30 && !t.includes("sin-acompanante"), t);
});

// ── §CAT-RENGLON: la página lo PREGUNTA, no sólo lo juzga ───────────────────────
//
// Hasta el recibo 0172 esta pantalla compartía `planDeCierre` —o sea el juez— pero no dibujaba
// el campo, así que un CAT sobre una tarjeta sin supuesto se rechazaba NOMBRADO y no había
// forma de cerrarlo desde acá: el carril completo era «Los Huecos». El obstáculo declarado
// («pide plomería de sesión») resultó ser la pregunta mal planteada: en ESTA pantalla la última
// página antes de escribir es el RENGLÓN, porque después de elegir en el documento se vuelve a
// la lista y se escribe todo con el único botón de cierre.

const SUPUESTO = "sin IVA, saldo supuesto de 11111.11 al corte";
const pagina = (m, extra = {}) => paginaHuecos({
  huecos: m.huecos, acompanantes: acompanantesDeHuecos(m.huecos, m.filas), ...extra,
});
/** El bloque `<div class="hueco …">` del hueco `n`, para no afirmar sobre la página entera. */
function renglon(html, n) {
  const partes = html.split(/<div class="hueco/).slice(1);
  const bloque = partes.find((p) => p.includes(`>#${n}<`));
  assert.ok(bloque, `no hay renglón para el hueco ${n}`);
  return bloque.split("</div>")[0];
}

// ── EL MAPA: qué vistas dejan de mentir ─────────────────────────────────────────

// ── §MAPA-VACUO: «sin datos» no es «confiable» (recibo 0169 → esta pantalla) ────
//
// `confianzaDeSalida` decide `confiable: faltan.length === 0`, que es VACUAMENTE cierto del
// conjunto vacío. Medido sobre ESTE modelo sintético antes del arreglo: `tablero:prestamos`
// —cuya entidad no tiene ni una fila— se pintaba CONFIABLE con CERO campos evaluados, y sobre
// un modelo vacío los ONCE. El error iba en la dirección que tranquiliza.

// ── §MAPA-CLASE: «no confiable» no es una sola cosa (recibo 0187 → esta pantalla) ─
//
// La celda decía `⚠ faltan N` y esa N mezcla los TRES estados negativos que la lista de abajo
// distingue con glifo y palabra. MEDIDO sobre este mismo modelo con un faltante de cada clase:
// los renglones no-confiables salían byte a byte iguales quitándoles el nombre, y el acuse
// también. «Esto caducó» y «nadie lo miró jamás» son dos cantidades de duda y dos trabajos.

/** Un faltante de CADA clase, uno por salida, para poder comparar las tres caras. */
function modeloDeTresClases() {
  return modelo([
    // ⏰ vencido — `cuenta.saldo` caduca a los 35 días y esta marca es de hace más de dos años.
    { entidad: "cuenta", etiqueta: "cuenta-inventada", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2024-03-04" },
    // ~ sólo declarado — hay marca fresca, pero `declarado` no verifica.
    { entidad: "gasto_fijo", etiqueta: "renta-inventada", campo: "monto", fuente: "declarado", verificado_en: HOY },
    // · nunca verificado — `tarjeta.tasa` se queda sin marca: es la ausencia, el default inseguro.
  ]);
}

const TRES = [
  ["tablero:patrimonio", "1 ⏰ vencido"],
  ["tablero:vida", "1 ~ sólo declarado"],
  ["estrategia-deuda:avalancha", "1 · nunca verificado"],
];

/**
 * El renglón de una salida DENTRO del bloque del mapa, como TEXTO.
 *
 * Se recorta el bloque primero: el nombre de una salida aparece también en las pastillas
 * `<ul class="vistas">` de cada hueco, así que un `split("<tr>")` sobre la página entera se
 * queda con la cabecera y la aserción mide otra cosa (pasó acá, al escribirlo). Y la etiqueta
 * se BORRA, no se cambia por un espacio: reemplazarla por blanco inventa la separación que se
 * está midiendo (el instrumento vacuo del recibo 0187).
 */
function renglonDelMapa(html, nombre) {
  const sinCss = html.replace(/<style[\s\S]*?<\/style>/g, "");
  const i = sinCss.indexOf('<div class="mapa">');
  assert.ok(i >= 0, "la página no dibujó el bloque del mapa");
  const bloque = sinCss.slice(i, sinCss.indexOf("</table>", i));
  const fila = bloque.split("<tr>").find((t) => t.includes(`>${nombre}<`));
  assert.ok(fila, `${nombre} no tiene renglón en el mapa`);
  return fila.replace(/<br>/g, " ⏎ ").replace(/<[^>]*>/g, "").trim();
}

test("cada hueco dice qué vistas alimenta, y sale de DEPENDENCIAS (no de una tabla nueva)", () => {
  assert.deepEqual(vistasDeSlot("gasto_fijo", "monto"), ["tablero:vida"]);
  assert.ok(vistasDeSlot("tarjeta", "tasa").includes("estrategia-deuda:avalancha"));
  // Un campo que ninguna vista usa no inventa una pastilla.
  assert.deepEqual(vistasDeSlot("evento", "deadline"), []);
});

// ── LA PÁGINA: cero JavaScript, cero terceros, y los valores DONDE deben ────────

const SIN_EXTERNOS = [
  [/<script/i, "<script>"],
  [/<link\b/i, "<link>"],
  [/\bsrc\s*=/i, "src="],
  [/:\/\//, ":// (URL absoluta)"],
  [/url\s*\(/i, "url() de CSS"],
  [/@import/i, "@import de CSS"],
  [/\bon[a-z]+\s*=\s*["']/i, "manejador inline (onclick=…)"],
];

function afirmarAutocontenida(html, quien) {
  for (const [re, que] of SIN_EXTERNOS) {
    assert.ok(!re.test(html), `${quien} trae ${que} — la página no puede pedir NADA de afuera`);
  }
}

// ── LA SELECCIÓN VIVE EN MEMORIA, Y SE SANEA ────────────────────────────────────

// ── EL RECEPTOR SIGUE SIENDO UNO SOLO, Y ESTA PÁGINA NO SE VUELCA A UN ARCHIVO ──

// ── LA FOTO CADUCADA Y EL TOKEN QUE LA CASA ─────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────────────────
// §DOC-CADUCADO · LA OTRA FOTO CADUCADA: EL DOCUMENTO
//
// El token de revisión firma el MODELO (`firmaDelModelo` = huecos + valores + resumen) y no
// sabe nada de los bytes del PDF elegido. Pero un candidato se nombra por su ÍNDICE, y ese
// índice es una posición dentro de una lista que `señalar --elegir` vuelve a calcular LEYENDO EL
// ARCHIVO otra vez, en otra petición. Con el documento reemplazado entre `/elegir` y `/cerrar`,
// el número 1 nombra otra fila: se escribe un valor distinto del que se miró, con marca de
// verificado y exit 0, sin un solo síntoma. Es el peor modo de fallo de este repo, y es el
// mismo que el recibo 0171 cerró del lado de la app hermana.
// ─────────────────────────────────────────────────────────────────────────────────────────

const PASO_SENALAR = {
  tipo: "senalar", n: 7, entidad: "tarjeta", etiqueta: "Tarjeta Inventada", campo: "tasa",
};

test("§DOC-CADUCADO con los MISMOS bytes no estorba: este guard sólo puede NEGAR", () => {
  const senalados = { 7: { archivo: "/x/a.pdf", indice: 1, huella: "a".repeat(64) } };
  const r = documentosSinCambiar([PASO_SENALAR], senalados, () => ({ ok: true, huella: "a".repeat(64) }));
  assert.deepEqual(r, { ok: true, errores: [] });
});

test("§DOC-CADUCADO FAIL-CLOSED: sin huella NO se escribe (una huella opcional no es un guard)", () => {
  const sinHuella = { 7: { archivo: "/x/a.pdf", indice: 1 } };
  const r = documentosSinCambiar([PASO_SENALAR], sinHuella, () => ({ ok: true, huella: "a".repeat(64) }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.errores, ["senalar-sin-huella:7"]);
  assert.match(textoDeError(r.errores[0]), /falta la huella/);
  // Y un señalado que no está: tampoco pasa por omisión.
  assert.equal(documentosSinCambiar([PASO_SENALAR], {}, () => ({ ok: true, huella: "x" })).ok, false);
});

test("§DOC-CADUCADO un archivo ILEGIBLE se dice por su nombre: ciego no es verde", () => {
  const senalados = { 7: { archivo: "/x/a.pdf", indice: 1, huella: "a".repeat(64) } };
  const r = documentosSinCambiar([PASO_SENALAR], senalados, () => ({ ok: false, motivo: "documento-ilegible" }));
  assert.deepEqual(r.errores, ["documento-ilegible:7"]);
  assert.match(textoDeError(r.errores[0]), /no se pudo leer/);
});

test("§DOC-CADUCADO sólo mira los pasos de SEÑALAR: teclear y atestiguar no tienen documento", () => {
  const otros = [
    { tipo: "escribir", n: 1, entidad: "gasto_fijo", etiqueta: "renta-inventada", campo: "monto" },
    { tipo: "marcar", n: 2, entidad: "tarjeta", etiqueta: "Tarjeta Inventada", campo: "saldo" },
  ];
  // Sin un solo `senalados`: si mirara todos los pasos, éstos caerían en `senalar-sin-huella`.
  assert.deepEqual(documentosSinCambiar(otros, {}, () => { throw new Error("no debe medir nada"); }),
    { ok: true, errores: [] });
});

test("§DOC-CADUCADO la huella sale de los BYTES, y un archivo que no está se niega", () => {
  const dir = mkdtempSync(join(tmpdir(), "huella-pantalla-"));
  try {
    const a = join(dir, "a.bin");
    writeFileSync(a, "unos bytes");
    const h1 = huellaDeArchivo(a);
    assert.equal(h1.ok, true);
    assert.match(h1.huella, /^[0-9a-f]{64}$/);
    // Una edición DEL MISMO LARGO: lo que tamaño+fecha dejarían pasar.
    writeFileSync(a, "otros bytes");
    assert.notEqual(huellaDeArchivo(a).huella, h1.huella);
    assert.deepEqual(huellaDeArchivo(join(dir, "no-existe.bin")),
      { ok: false, motivo: "documento-ilegible" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§DOC-CADUCADO la lista viene con la huella de los bytes de los que salió", async () => {
  const dir = mkdtempSync(join(tmpdir(), "huella-lista-"));
  try {
    const doc = join(dir, "doc.pdf");
    writeFileSync(doc, "documento quieto");
    const falso = async () => ({ ok: true, salida: "1\t45.50%\t-\tfila\n" });
    const r = await listarCandidatosConHuella({ archivo: doc, campo: "tasa", etiqueta: "x", ejecutar: falso });
    assert.equal(r.ok, true);
    assert.equal(r.huella, huellaDeArchivo(doc).huella);
    assert.equal(r.candidatos.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§DOC-CADUCADO un archivo que cambia MIENTRAS se lo lee no rinde lista: se niega", async () => {
  const dir = mkdtempSync(join(tmpdir(), "huella-medio-"));
  try {
    const doc = join(dir, "doc.pdf");
    writeFileSync(doc, "documento quieto");
    // El hijo «tarda» y en ese rato el documento se reemplaza: la lista que devuelve no
    // corresponde a ninguna de las dos huellas, así que no se entrega.
    const mientras = async () => {
      writeFileSync(doc, "documento OTRO..");
      return { ok: true, salida: "1\t12.34%\t-\tfila\n" };
    };
    const r = await listarCandidatosConHuella({ archivo: doc, campo: "tasa", etiqueta: "x", ejecutar: mientras });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "documento-cambio");
    assert.deepEqual(r.candidatos, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── EL CABLEADO EN EL RECEPTOR (vive dentro de un handler de un CLI: se fija por SINTAXIS) ──

// ─────────────────────────────────────────────────────────────────────────────────────────
// §RENGLON-ENTIDAD · UN RENGLÓN TIENE QUE DECIR DE QUÉ ES (recibo 0181)
//
// El gemelo de 0180 en la pantalla hermana, y era más leve por UNA razón: acá el renglón lleva
// un `#n`, así que dos huecos de entidades distintas con el MISMO nombre salían distinguibles.
// MEDIDO el 2026-09-21 sobre un modelo con una `tarjeta` y una `cuenta` llamadas las dos
// `Santander`, y un `prestamo` y un `gasto_fijo` llamados los dos `Coche`: de los ONCE
// renglones, quitando el `#n` quedaban DOS PARES con la cabecera visible IDÉNTICA byte a byte
// (`Santander saldo · nunca verificado` y `Coche monto · nunca verificado`).
//
// QUITAR EL `#n` NO ES HACER TRAMPA: es un ORDINAL del plan, no un nombre. Dice que son DOS y
// no dice CUÁL ES CUÁL, y con eso el capitán confirma el saldo de la tarjeta creyendo que es el
// de la cuenta — una marca de verificado puesta sobre el campo equivocado, sin un solo error.
// Y las dos sub-páginas de señalar, que son las ÚLTIMAS antes de ESCRIBIR, no llevan `#n`: ahí
// no había ninguna mitigación.
// ─────────────────────────────────────────────────────────────────────────────────────────

/** Un modelo propio con DOS PARES de entidades GEMELAS de nombre. El fixture de arriba no los tiene. */
function modeloGemelas() {
  const filasG = {
    // `saldo` vive en tarjeta Y en cuenta; `monto` en prestamo Y en gasto_fijo (`CAMPOS`).
    tarjeta: [{ etiqueta: "Santander", saldo_centavos: 1111111, limite_centavos: null, tasa: null, corte: null, pago: null, institucion: "santander" }],
    cuenta: [{ etiqueta: "Santander", saldo_centavos: 2222222, institucion: "santander" }],
    prestamo: [{ etiqueta: "Coche", monto_centavos: 3333333 }],
    gasto_fijo: [{ etiqueta: "Coche", monto_centavos: 4444444 }],
    evento: [], ingreso: [], prestacion: [],
  };
  const idx = indexar([]);
  const porEntidad = {};
  for (const [entidad, fs_] of Object.entries(filasG)) porEntidad[entidad] = estadoDeEntidad(entidad, fs_, idx, HOY);
  const todos = Object.values(porEntidad).flat();
  return { huecos: planDeHuecos(todos).huecos };
}

/**
 * La cabecera VISIBLE de cada renglón: `<h3>` + `<p class="motivo">`, sin etiquetas HTML.
 * Se parte por la etiqueta de APERTURA: un renglón de atestiguar y uno de señalar tienen formas
 * distintas, y un regex hasta `</form>` se come al vecino (la trampa del recibo 0180).
 */
function cabecerasDeFilas(html) {
  return html.split('<div class="hueco').slice(1).map((f) => {
    const h3 = f.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] ?? "";
    const motivo = f.match(/<p class="motivo">([\s\S]*?)<\/p>/)?.[1] ?? "";
    return `${h3} ${motivo}`.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  });
}

const sinElOrdinal = (c) => c.replace(/#\d+\s*/, "").trim();

// ─── §RASTRO — UN HUECO QUE AFIRMA TENER MARCA DICE DE CUÁNDO ES (recibo 0183) ────────────
// Gemelo del recibo 0182, que cerró esto en «Los Huecos» y DECLARÓ el hueco acá. Dos de los
// cuatro estados AFIRMAN que existe una marca: `vencido` = «hubo marca y ya caducó», `sólo
// declarado` = «alguien lo dijo». El renglón hacía esa afirmación y se callaba la fuente y la
// fecha, así que un vencido de hace 8 días y uno de hace 628 salían byte a byte iguales y
// ofrecían el MISMO botón — «Confirmo este saldo tal como está», que ATESTIGUA y escribe sólo
// la marca sobre el valor guardado.
//
// ⚠ Y ACÁ HAY UNA COLISIÓN QUE «Los Huecos» NO TIENE: la palabra `fuente:` ya estaba tomada.
// `selectorDeFuente` escribe `fuente: <X>` hablando de con qué se VA A ESCRIBIR, que es otro
// hecho — medido: un `limite` marcado `declarado` convive con `fuente: estado-de-cuenta` en el
// mismo renglón. Por eso el rastro va ROTULADO `marca actual`, sin tocar la frase compartida.
// ─────────────────────────────────────────────────────────────────────────────────────────

const FILAS_MARCA = {
  // DOS tarjetas para tener DOS vencidos de EDADES distintas: con uno solo no se distingue
  // «el renglón dice la fecha» de «el renglón dice algo».
  tarjeta: [
    { etiqueta: "Vieja", saldo_centavos: 1111111, limite_centavos: 5000000, tasa: null, corte: null, pago: null, institucion: "bancoinventado" },
    { etiqueta: "Reciente", saldo_centavos: 2222222, limite_centavos: null, tasa: null, corte: null, pago: null, institucion: "bancoinventado" },
  ],
  prestamo: [], cuenta: [], gasto_fijo: [], evento: [], ingreso: [], prestacion: [],
};

// `tarjeta.saldo` caduca a los 35: 628 días y 40 días son los DOS `vencido`, con edades que no
// se parecen. El `limite` se marca `declarado` HOY ⇒ `solo-declarado`, la otra cara que afirma.
const VERIF_MARCA = [
  { entidad: "tarjeta", etiqueta: "Vieja", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2024-12-17" },
  { entidad: "tarjeta", etiqueta: "Reciente", campo: "saldo", fuente: "estado-de-cuenta", verificado_en: "2026-07-28" },
  { entidad: "tarjeta", etiqueta: "Vieja", campo: "limite", fuente: "declarado", verificado_en: HOY },
];

function modeloMarcas(filas = FILAS_MARCA, verificaciones = VERIF_MARCA) {
  const idx = indexar(verificaciones);
  const porEntidad = {};
  for (const [entidad, fs_] of Object.entries(filas)) porEntidad[entidad] = estadoDeEntidad(entidad, fs_, idx, HOY);
  const todos = Object.values(porEntidad).flat();
  return { porEntidad, todos, huecos: planDeHuecos(todos).huecos };
}

/** El renglón COMPLETO del hueco `#n`, partido por la etiqueta de apertura (la trampa de 0180). */
function renglonDe(html, n) {
  return html.split('<div class="hueco').slice(1)
    .find((f) => f.includes(`>#${n}</span>`)) ?? "";
}

/** El renglón sin el selector de fuente: ahí `fuente:` habla del FUTURO, no de la marca. */
const sinSelectorDeFuente = (f) => f.replace(/<p class="fuente-unica">[\s\S]*?<\/p>/g, "");

const paginaConMarcas = (m) =>
  paginaHuecos({ huecos: m.huecos, mapa: [], resumen: null, marcas: marcasDeHuecos(m.huecos, m.todos) });

/** El CÓDIGO de un módulo: sin sus líneas de comentario, que nombran a propósito lo prohibido. */
function codigoDe(rel) {
  return readFileSync(join(RAIZ, "scripts", "lib", rel), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
}

test("§SOSTEN UNA sola lectura de `CAMPOS`, compartida con el contrato del paso 1", async () => {
  const est = await import("./huecos-estado.mjs");
  // El contrato emite el MISMO texto que esta pantalla dibuja, sin pasar por él.
  const m = conCat();
  const estado = est.estadoEstructurado({ porEntidad: m.porEntidad, todos: m.todos, hoy: HOY });
  for (const h of estado.plan.huecos) {
    assert.equal(h.porque, est.sostenDeCampo(h), `${h.entidad}.${h.campo}: dos lecturas de CAMPOS`);
  }
});

/** El renglón de un hueco por su etiqueta y campo (no por `#n`: el ordinal es del plan de hoy). */
function renglonDeCampo(html, etiqueta, campo) {
  const h = html.split('<div class="hueco').slice(1)
    .find((f) => f.includes(`<h3>${etiqueta}</h3>`) && f.replace(/<[^>]*>/g, " ").includes(`prestamo · ${campo}`));
  assert.ok(h, `no hay renglón para ${etiqueta} · ${campo}`);
  return h;
}

/** El texto visible: la etiqueta se BORRA, jamás se cambia por un espacio (recibo 0187). */
const llano = (s) => s.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

const PLAZO = 36;

/** El modelo con DOS préstamos cuyo `plazo` decrece, marcados con edades muy distintas. */
function conContadores({ vivo = "2025-09-01", agotado = "2021-05-01", hoy = HOY } = {}) {
  const orig = FILAS.prestamo;
  FILAS.prestamo = [
    { etiqueta: "Vivo", monto_centavos: 500000, tasa: null, plazo: PLAZO },
    { etiqueta: "Agotado", monto_centavos: 500000, tasa: null, plazo: PLAZO },
  ];
  const marcas = [
    { entidad: "prestamo", etiqueta: "Vivo", campo: "plazo", fuente: "declarado", verificado_en: vivo },
    { entidad: "prestamo", etiqueta: "Agotado", campo: "plazo", fuente: "declarado", verificado_en: agotado },
  ];
  const idx = indexar(marcas);
  const porEntidad = {};
  for (const [entidad, filas] of Object.entries(FILAS)) porEntidad[entidad] = estadoDeEntidad(entidad, filas, idx, hoy);
  const todos = Object.values(porEntidad).flat();
  FILAS.prestamo = orig;
  return { porEntidad, todos, huecos: planDeHuecos(todos).huecos };
}

test("§CONTADOR `contadorDeHueco` es PURA y fail-closed en los cuatro bordes", () => {
  const m = conContadores();
  const clave = { entidad: "prestamo", etiqueta: "Agotado", campo: "plazo" };
  assert.equal(contadorDeHueco(clave, m.todos).es_contador, true);
  // Un campo que NO decrece no inventa un «este no decrece».
  assert.equal(contadorDeHueco({ ...clave, campo: "monto" }, m.todos), null);
  // El join usa las TRES partes: etiqueta ajena, entidad ajena, y sin lista.
  assert.equal(contadorDeHueco({ ...clave, etiqueta: "NoExiste" }, m.todos), null);
  assert.equal(contadorDeHueco({ ...clave, entidad: "tarjeta" }, m.todos), null);
  assert.equal(contadorDeHueco(null, m.todos), null);
  assert.equal(contadorDeHueco(clave), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// §DESGLOSE — LAS TRES CABECERAS DECÍAN CUÁNTOS Y NO DE QUÉ CLASE (recibo 0194)
//
// El defecto de 0187/0188/0189 sobre el OTRO contador de la misma página: `resumen()`. MEDIDO
// con tres ledgers idénticos salvo POR QUÉ su único campo no está verificado: 1 cara de 3.
// Y el subtítulo estaba escrito A MANO en TRES sitios de este módulo.
// ─────────────────────────────────────────────────────────────────────────────

const resumenDeUno = (motivo) => ({ total: 1, verificados: 0, huecos: 1, por_motivo: { [motivo]: 1 } });
const subDe = (html) => (html.match(/<p class="sub">([^<]*)<\/p>/) ?? [, ""])[1];
