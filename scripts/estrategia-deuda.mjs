#!/usr/bin/env node
// estrategia-deuda — orden de payoff declarado (SPEC-finanzas§estrategia-deuda,
// enmienda 2026-09-20 + enmienda de marca concreta).
//
// SÓLO LECTURA: no migra, no escribe. Compara avalancha (tasa más alta primero) contra
// bola de nieve (saldo más chico primero) sobre TODAS las deudas, con la EXCEPCIÓN
// DECLARADA de la deuda MARCADA como prioritaria: va PRIMERA (deuda con personas, GO del
// capitán 2026-09-20), por encima del método. El resto compite por tasa entre sí.
//
// DECLARA la estrategia; la EJECUTA el titular. Acá no se paga nada ni se sugiere un monto.
//
// Uso:
//   node scripts/estrategia-deuda.mjs [--db <ruta>] [--montos]
//
// LEAK-SAFE por default: posiciones, tasas y % de utilización. Pesos con --montos.

import { existsSync } from "node:fs";
import { abrirLedgerLectura, leerTarjetas, leerPrestamos, tablaExiste } from "./lib/ledger.mjs";
import { compararOrdenes, totalDeuda } from "./lib/tarjetas.mjs";
import { hitosDeDeuda } from "./lib/hitos-deuda.mjs";
import { leerVerificaciones } from "./lib/ledger.mjs";
import { indexar, estadoDeEntidad, confianzaDeSalida, estadoDeConfianza, SIMBOLO_DE_CONFIANZA } from "./lib/verificacion.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["db", "montos"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--montos") out.montos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`estrategia-deuda: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`estrategia-deuda: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const HOY = hoyLocal();
const pesos = (c) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toFixed(2)}`;
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`estrategia-deuda: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "tarjeta")) {
  console.error("el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo primero).");
  process.exit(2);
}
const tarjetas = leerTarjetas(db);
const prestamos = leerPrestamos(db);
if (tarjetas.length === 0 && prestamos.length === 0) {
  console.log("estrategia-deuda: (vacío) — no hay deuda en el modelo.");
  process.exit(0);
}

// CONFIANZA por salida: la avalancha y la bola de nieve dependen de campos DISTINTOS,
// así que una puede ser confiable y la otra no. Avisar por separado o no sirve de nada.
const idxV = indexar(leerVerificaciones(db));
const estadosV = { tarjeta: estadoDeEntidad("tarjeta", tarjetas, idxV, HOY), prestamo: estadoDeEntidad("prestamo", prestamos, idxV, HOY) };
const c = compararOrdenes(tarjetas, prestamos);
// EXCEPCIÓN AMBIGUA: más de una deuda marcada como prioritaria es una contradicción del
// capitán. Se DICE y se aborta NOMBRADO — jamás se elige por orden alfabético ni por ningún
// criterio inventado (el defecto que esta entrega existe para impedir).
if (c.ok === false) {
  console.error(`estrategia-deuda: ⚠ CONTRADICCIÓN — ${c.etiquetas.length} deuda(s) marcadas como prioritarias: ${c.etiquetas.join(", ")}.`);
  console.error("  La excepción prioritaria es para UNA deuda concreta. Marca exactamente una:");
  console.error('    node scripts/onboarding-mantenimiento.mjs set-prestamo --etiqueta "<deuda>" --prioritaria si');
  console.error("  Y desmarca las demás con --prioritaria no.");
  process.exit(1);
}
// La confianza se mide SÓLO sobre las deudas que este orden usa (las excluidas no cuentan).
const enAlcance = { soloEtiquetas: c.filas.map((f) => f.etiqueta) };
const confAv = confianzaDeSalida("estrategia-deuda:avalancha", estadosV, enAlcance);
const confBn = confianzaDeSalida("estrategia-deuda:bola-de-nieve", estadosV, enAlcance);
const confUt = confianzaDeSalida("estrategia-deuda:utilizacion", estadosV, enAlcance);
// ⚠ «SIN DATOS» NO ES «VERIFICADO», y acá el caso es REAL, no teórico (recibo 0168 → 0169):
// el alcance de estos tres es `soloEtiquetas` sobre las deudas que ENTRAN al orden, así que una
// tarjeta sin saldo numérico queda fuera del orden, `n_evaluados` cae a cero y `confiable` sale
// `true` por VACUIDAD. MEDIDO: con una sola tarjeta sin saldo, esta línea decía «avalancha:
// verificado · bola de nieve: verificado · utilización: verificado» dos renglones antes de
// declarar «INCOMPLETO — 1 deuda sin saldo numérico». El juez es el MISMO que usan el tablero,
// la terminal de `verificar listar` y «Los Huecos».
const marcaConf = (x, que) => {
  const e = estadoDeConfianza(x);
  if (e === "confiable") return `${que}: verificado`;
  if (e === "sin-datos") return `${que}: ${SIMBOLO_DE_CONFIANZA[e]} SIN DATOS (ni un campo que medir)`;
  return `${que}: ⚠ NO VERIFICADO (${x.n_faltan} campo(s))`;
};

// TOTAL: su alcance es TODA la deuda del modelo, no sólo la que entra al orden. Una
// tarjeta excluida del payoff igual cuenta para cuánto debés (o para cuánto te deben).
const tot = totalDeuda(tarjetas, prestamos);
const confTot = confianzaDeSalida("deuda-total", estadosV, {});

console.log(`estrategia-deuda: ${tarjetas.length} tarjeta(s) + ${prestamos.length} préstamo(s)`);
console.log(`confianza · ${marcaConf(confAv, "avalancha (tasas)")} · ${marcaConf(confBn, "bola de nieve (saldos)")} · ${marcaConf(confUt, "utilización")}`);
if (!confAv.confiable) console.log("  ⚠ el orden #av se calcula sobre tasas SIN CONFIRMAR — no actúes sobre él. Corre: node scripts/verificar.mjs");
console.log("política declarada: TODAS las deudas por tasa (avalancha); la deuda MARCADA como prioritaria va PRIMERO — excepción declarada: deuda con personas (SPEC-finanzas§estrategia-deuda)");

// LA EXCEPCIÓN SE VE: quién la lleva (o que no hay nadie marcado) se dice con su nombre,
// para que el capitán compruebe de un vistazo que está sobre la deuda correcta. El defecto
// sobrevivió porque nadie podía verlo.
if (c.excepcion.aplicada) {
  console.log(`excepción prioritaria: ★ ${c.excepcion.etiqueta} — va PRIMERA, por encima del método.`);
} else if (c.excepcion.etiqueta) {
  console.log(`excepción prioritaria: ${c.excepcion.etiqueta} está marcada pero NO está en el orden (saldada o sin saldo numérico) — la excepción no mueve nada.`);
} else {
  console.log("excepción prioritaria: NINGUNA deuda marcada — no se aplica; el orden es el método puro. (Marca una: set-prestamo --prioritaria si)");
}

// ── CUÁNTO DEBÉS EN TOTAL ────────────────────────────────────────────────────
// LEAK-SAFE: los pesos sólo salen con --montos. Sin la bandera se dice de qué está
// hecho el total (cuántas deudas, si está completo, si es confiable) pero no cuánto:
// esa información sirve para saber si CREERLE al número sin ponerlo en pantalla.
console.log(`\n── deuda total ──`);
if (!tot.completo) {
  console.log(`⚠ INCOMPLETO — ${tot.sin_dato.length} deuda(s) sin saldo numérico: ${tot.sin_dato.map((x) => x.etiqueta).join(", ")}`);
  console.log(`  No se cuentan como cero. Mientras falten, este total es un PISO, no el total.`);
}
if (args.montos) {
  console.log(`  debes          ${pesos(tot.deuda_centavos).padStart(14)}   (${tot.n_deudas} deuda(s): ${pesos(tot.por_tipo.tarjeta)} en tarjetas + ${pesos(tot.por_tipo.prestamo)} de préstamo)`);
  if (tot.n_a_favor) {
    console.log(`  te deben       ${pesos(tot.a_favor_centavos).padStart(14)}   (${tot.n_a_favor} con saldo a favor — NO es deuda, no se resta sola)`);
    console.log(`  neto           ${pesos(tot.neto_centavos).padStart(14)}   (debes − te deben)`);
  }
} else {
  console.log(`  ${tot.n_deudas} deuda(s) con saldo${tot.n_a_favor ? ` · ${tot.n_a_favor} con saldo A FAVOR (no es deuda)` : ""}${tot.n_en_cero ? ` · ${tot.n_en_cero} en cero` : ""}`);
}
console.log(`  ${marcaConf(confTot, "total (saldos)")}`);
if (!confTot.confiable) console.log(`  ⚠ el total se calcula sobre saldos SIN CONFIRMAR o VENCIDOS. Corre: node scripts/verificar.mjs`);
console.log(`\n${"#av".padStart(4)}${"#bn".padStart(5)}${"#ut".padStart(5)}  ${"deuda".padEnd(16)}${"tipo".padEnd(10)}${"tasa".padStart(7)}${"gr".padStart(4)}${"uso".padStart(7)}${args.montos ? "saldo".padStart(14) : ""}`);
for (const f of c.filas) {
  const dif = f.difiere_real ? "  ←DIFIERE" : f.difiere ? "  ·empate" : "";
  const pri = f.prioritaria ? "  ★PRIORITARIA" : "";
  console.log(
    String(f.pos_avalancha).padStart(4) + String(f.pos_bola_de_nieve ?? "—").padStart(5) + String(f.pos_utilizacion ?? "—").padStart(5) + "  " +
    f.etiqueta.slice(0, 15).padEnd(16) + f.tipo.padEnd(10) +
    (f.tasa == null ? "—" : f.tasa + "%").padStart(7) +
    (f.grupo_tasa == null ? "—" : "g" + f.grupo_tasa).padStart(4) +
    (f.utilizacion_pct == null ? "—" : f.utilizacion_pct.toFixed(0) + "%").padStart(7) +
    (args.montos ? pesos(f.saldo_centavos).padStart(14) : "") + pri + dif,
  );
}
console.log(`\n#av = avalancha (tasa más alta primero, minimiza intereses)`);
console.log(`#bn = bola de nieve (saldo más chico primero, cierra hitos antes)`);
console.log(`#ut = utilización (% de línea usada, de mayor a menor). Es el ÚNICO de los tres que`);
console.log(`     depende sólo de saldo y límite — puede ser confiable cuando las tasas no lo son.`);
console.log(`gr = grupo de tasa. Dentro de un mismo grupo la avalancha es INDIFERENTE:`);
console.log(`     su desempate ahí es arbitrario (alfabético), no una recomendación.`);
if (c.excepcion.aplicada) console.log(`★ = deuda prioritaria (${c.excepcion.etiqueta}): va PRIMERA por excepción declarada.`);
if (c.n_difieren_real === 0) {
  console.log(`\nDESACUERDO REAL entre métodos: NINGUNO.`);
  if (c.n_difieren) console.log(`  (${c.n_difieren} cambian de lugar, pero TODAS dentro de su mismo grupo de tasa → ruido de desempate, no decisión)`);
} else {
  console.log(`\nDESACUERDO REAL entre métodos: ${c.n_difieren_real} deuda(s) — ésas cruzan un grupo de tasa. Ahí está tu decisión.`);
  if (c.n_difieren > c.n_difieren_real) console.log(`  (otras ${c.n_difieren - c.n_difieren_real} cambian de lugar dentro de su grupo: ruido, ignóralas)`);
}
if (c.empatadas) console.log(`⚠ ${c.empatadas} de tus tarjetas comparten tasa con otra (${c.grupos_de_tasa} grupo(s) distintos). Cuantas más empatadas, menos opina la avalancha.`);
for (const x of c.excluidas) {
  console.log(x.motivo === "saldo-a-favor"
    ? `· excluida del orden: ${x.etiqueta} [saldo a favor] — no debes nada ahí; el banco te debe a ti. Aparece en "te deben", no en el orden de pago.`
    : `· excluida del orden: ${x.etiqueta} [sin saldo] — saldo cero no es deuda; ordenarla sería recomendarte pagar lo ya pagado.`);
}
for (const x of c.sin_dato) {
  console.log(`⚠ excluida del orden: ${x.etiqueta} [sin dato] — saldo no numérico. NO se asume cero: la deuda puede existir y no se sabe. No se ordena y no se rotula de saldada.`);
}
if (c.sin_tasa) console.log(`⚠ ${c.sin_tasa} deuda(s) sin tasa declarada — la avalancha las manda al final en vez de inventarles una posición.`);

// ── CHECKLIST DE HITOS SECUENCIADOS ──────────────────────────────────────
// (SPEC-finanzas§estrategia-deuda: "esto ya quedó, ahora sí…"). La secuencia ES el
// orden de payoff de arriba — una sola fuente, no un segundo orden escrito acá.
// LEAK-SAFE: etiquetas y estados, jamás montos.
const hitos = hitosDeDeuda(tarjetas, prestamos);
console.log(`\n── hitos secuenciados ("esto ya quedó, ahora sí…") ──`);
if (!hitos.completo) {
  console.log(`⚠ INCOMPLETO — ${hitos.sin_dato.length} deuda(s) sin saldo numérico no se pueden secuenciar.`);
  console.log(`  El orden de abajo es un PISO: una deuda sin dato puede caber en cualquier lugar de la cadena.`);
}
for (const l of hitos.listos) {
  console.log(l.motivo === "saldo-a-favor"
    ? `✓ hecho · ${l.etiqueta} [saldo a favor] — esto ya quedó: el banco te debe a ti, no al revés.`
    : `✓ hecho · ${l.etiqueta} [sin saldo] — esto ya quedó: saldo cero no es deuda.`);
}
if (hitos.siguiente) {
  console.log(`→ AHORA SÍ · ${hitos.siguiente.etiqueta} (#1) — la deuda que sigue en el orden de payoff.`);
  for (const p of hitos.pendientes) {
    console.log(`  después · ${p.etiqueta} (#${p.posicion}) — cuando quede ${p.precedida_por}, sigue ${p.etiqueta}.`);
  }
} else if (hitos.n_quedan === 0) {
  console.log(`· no queda deuda viva en el orden — el checklist está entero en "hecho" (o en sin dato).`);
}
for (const s of hitos.sin_dato) {
  console.log(`⚠ sin dato · ${s.etiqueta} — saldo no numérico: no se asume cero, no se marca hecho, no se secuencia.`);
}

// OBJETIVO DECLARADO del horizonte (GO del capitán 2026-09-20): el préstamo familiar
// saldado idealmente a principios de 2027. Es un IDEAL, no un compromiso: el sistema lo
// DECLARA y no afirma que se vaya a cumplir. Calcular el abono que llegaría a esa fecha
// exige saldos; este instrumento no los imprime ni los guarda (cero cifras en el repo).
if (prestamos.length) {
  console.log(`objetivo declarado (ideal, no compromiso): préstamo familiar saldado a principios de 2027.`);
  console.log(`  el abono mensual que llevaría a esa fecha se calcula con el instrumento existente:`);
  console.log(`  node scripts/abono-deuda.mjs --saldar-en 2027-01   (usa los saldos del ledger gitignored; acá no sale ninguno)`);
}

if (!args.montos) console.log("  (posiciones, tasas y % de uso; usa --montos para ver pesos en TU terminal)");
process.exit(0);
