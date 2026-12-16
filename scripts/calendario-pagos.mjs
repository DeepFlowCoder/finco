#!/usr/bin/env node
// calendario-pagos — vencimientos de corte y pago por tarjeta (SPEC-finanzas§calendario-pagos).
//
// SÓLO LECTURA: no migra, no escribe, no toca el ledger. Insume el modelo del hogar
// (tabla `tarjeta`, poblada por onboarding). El sistema SEÑALA; el titular decide: acá no
// se paga nada ni se mueve dinero (§1, fuera de alcance: pagos automáticos).
//
// Uso:
//   node scripts/calendario-pagos.mjs [--hoy YYYY-MM-DD] [--alerta N] [--db <ruta>] [--montos]
//       CUÁNDO vence cada tarjeta.
//
//   node scripts/calendario-pagos.mjs --cortes [--hasta YYYY-MM-DD]
//       [--disponible <pesos>] [--disponible-en AAAA-MM=<pesos>]
//       [--diferido <etiqueta>=<pesos>] [--sin-msi <etiqueta>]
//       [--parcialidad <etiqueta>=<pesos>]
//       CUÁNTO vence en cada corte, y si CABE en lo disponible de ese mes. Las PRIMAS de los
//       seguros salen con su fecha en un renglón `◦` que NO suma (SPEC-finanzas§documentos-6).
//       Lo DECLARADO y guardado (`sh ops/pagos.sh declarar`, D2) se lee solo; una bandera lo
//       PISA para esta corrida y se anuncia `≠ declarado` (lo guardado queda intacto).
//
// POR QUÉ LAS DOS VISTAS VIVEN EN EL MISMO CLI: contestan sobre el MISMO calendario. Dos
// superficies del mismo motor terminan cubriendo conjuntos distintos, y la que cubre menos
// es la que un día calla un vencimiento. Las fechas salen de `cicloDeTarjeta`, una sola vez.
//
// LEAK-SAFE por default: etiquetas, fechas, días, % de utilización y VEREDICTOS
// (cabe / no cabe / no se pudo decidir). Los pesos son opt-in con --montos, a TU terminal.
//
// Exit: 0 ok · 2 uso · 4 hay pagos dentro de la ventana de alerta (vista de fechas) ·
//       5 alguna ventana NO cabe (vista de cortes).

import { existsSync } from "node:fs";
import { abrirLedgerLectura, leerTarjetas, tablaExiste } from "./lib/ledger.mjs";
import { calendarioDePagos } from "./lib/tarjetas.mjs";
import { leerVerificaciones, leerPrestamos, leerAserciones, shasDeEstadosVigentes, leerDeclaraciones } from "./lib/ledger.mjs";
import { declaracionesVigentes } from "./lib/declaraciones.mjs";
import { leerPagosHechos, evidenciaDePagosHechos, leerGastosFijos, leerSeguros } from "./lib/ledger.mjs";
import { pagosHechosDesde, resumenDeMarcas } from "./lib/pago-hecho.mjs";
import { indexar, estadoDeEntidad, confianzaDeSalida, estadoDeConfianza, SIMBOLO_DE_CONFIANZA } from "./lib/verificacion.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { parseAmountToCentavos } from "./lib/ingesta.mjs";
import {
  planDeCortes, glosaDeMonto, glosaDeCupo, glosaSinFecha,
  horizonteDeCortes, unionTarjetasAserciones, diferidoPorEtiquetaDesdeUnion, mensualidadDeCortesDesde, primasDeSeguros,
} from "./lib/cortes-de-pago.mjs";
import { normalizarCompromisos, cruceConContrato } from "./lib/compromisos.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set([
  "alerta", "db", "hoy", "montos",
  "cortes", "hasta", "disponible", "disponible-en", "diferido", "sin-msi", "parcialidad",
]);
const BOOLEANAS = new Set(["montos", "cortes"]);
// Una tarjeta por bandera no alcanza: el capitán tiene varias. Éstas ACUMULAN en vez de
// pisarse — con el `out[k] = v` de siempre, declarar dos diferidos guardaba el segundo y
// tiraba el primero EN SILENCIO, que es media declaración con cara de completa.
const REPETIBLES = new Set(["disponible-en", "diferido", "sin-msi", "parcialidad"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { console.error(`calendario-pagos: argumento no reconocido: ${a}`); process.exit(2); }
    const k = a.slice(2);
    if (!BANDERAS.has(k)) { console.error(`calendario-pagos: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    if (BOOLEANAS.has(k)) { out[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) { console.error(`calendario-pagos: --${k} espera un valor`); process.exit(2); }
    if (REPETIBLES.has(k)) (out[k] ||= []).push(v);
    else out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const HOY = hoyLocal();
const hoy = args.hoy || HOY;
if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) { console.error("calendario-pagos: --hoy debe ser YYYY-MM-DD"); process.exit(2); }
const alertaDias = Number(args.alerta ?? 7);
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// UN MONTO QUE NO SE PUDO MEDIR NO SE DIBUJA COMO CERO. `·····` es la máscara de los pesos
// (permiso apagado) y `—` es «no hay número»: son dos cosas distintas y se ven distintas.
const monto = (c) => (c == null ? "—" : args.montos ? pesos(c) : "·····");

const aCentavos = (raw, nombre) => {
  const c = parseAmountToCentavos(String(raw ?? "").replace(/[$\s]/g, ""));
  if (c === null || c < 0) { console.error(`calendario-pagos: ${nombre} inválido (esperaba pesos, ej. 1234.56)`); process.exit(2); }
  return c;
};
/** `clave=valor` → [clave, centavos]. Sin `=` se RECHAZA: adivinar cuál mitad falta es peor. */
const parPesos = (raw, nombre) => {
  const i = String(raw).lastIndexOf("=");
  if (i <= 0) { console.error(`calendario-pagos: ${nombre} espera <clave>=<pesos> (ej. amex=1234.56)`); process.exit(2); }
  return [String(raw).slice(0, i), aCentavos(String(raw).slice(i + 1), nombre)];
};

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`calendario-pagos: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "tarjeta")) {
  console.error("el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo primero).");
  process.exit(2);
}
const tarjetas = leerTarjetas(db);
if (tarjetas.length === 0) {
  console.log("calendario-pagos: (vacío) — no hay tarjetas en el modelo. Corre onboarding-mantenimiento set-tarjeta.");
  process.exit(0);
}
const prestamos = leerPrestamos(db);

// CONFIANZA: un dato poblado no es un dato real. Se AVISA, no se bloquea (decisión del titular).
// EL JUEZ ES `estadoDeConfianza`, no `conf.confiable` (recibo 0169): `confiable` es vacuamente
// cierto del conjunto vacío, así que una salida cuyas entidades NO EXISTEN salía en verde.
const idxV = indexar(leerVerificaciones(db));
const estadosV = { tarjeta: estadoDeEntidad("tarjeta", tarjetas, idxV, HOY), prestamo: estadoDeEntidad("prestamo", prestamos, idxV, HOY) };
function avisarConfianza(salida, queCampos) {
  const conf = confianzaDeSalida(salida, estadosV);
  const est = estadoDeConfianza(conf);
  if (est === "confiable") return;
  const glifo = SIMBOLO_DE_CONFIANZA[est] ?? "⚠";
  if (est === "sin-datos") console.log(`${glifo} SIN DATOS — no se evaluó ni un campo de ${queCampos}.`);
  else console.log(`${glifo} NO VERIFICADO — ${conf.n_faltan} campo(s) de ${queCampos} sin confirmar contra un estado de cuenta.`);
  console.log("   Estos números pueden ser de relleno. Corre: node scripts/verificar.mjs\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// VISTA POR CORTE — cuánto vence en cada fecha, y si cabe.

if (args.cortes) {
  // HORIZONTE DEFAULT: hasta el final del mes SUBSIGUIENTE (`horizonteDeCortes`, compartido con
  // el constructor de «Pagos y deuda»: dos horizontes son dos listas de cortes).
  const hasta = args.hasta || horizonteDeCortes(hoy);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) { console.error("calendario-pagos: --hasta debe ser YYYY-MM-DD"); process.exit(2); }

  // EL DIFERIDO A MESES SE MIDE DEL DOCUMENTO CUANDO EXISTE. `asercion_saldo.saldo_a_meses_centavos`
  // (migración 0017) es lo que el estado de cuenta declaró; se toma la aserción MÁS RECIENTE de
  // la carpeta de esa tarjeta, por la UNIÓN compartida (`unionTarjetasAserciones`): una carpeta
  // declarada por dos tarjetas no le da su diferido a ninguna, y un estado retirado no mide. Un
  // NULL ahí NO es cero: la tarjeta queda CIEGA y su pago de corte se niega.
  const shasVigentes = shasDeEstadosVigentes(db);
  const union = unionTarjetasAserciones(tarjetas, leerAserciones(db), { estadoVigente: (sha) => shasVigentes.has(sha) });
  const diferidoPorEtiqueta = diferidoPorEtiquetaDesdeUnion(union);
  // LA PALABRA DEL CAPITÁN GANA sobre lo medido y viaja DICHA (`declarado`): es él quien mira
  // el estado en la mano. Primero la GUARDADA (D2, recibo 0248), traducida por
  // `declaracionesVigentes` —la MISMA que lee `pagos-disco`: dos superficies, un disponible—, y
  // encima las BANDERAS de esta corrida, que siguen ganando y se ANUNCIAN `≠ declarado`: dos
  // fuentes del mismo número conviviendo sin decirlo es doble conteo en espera.
  const guardadas = declaracionesVigentes(leerDeclaraciones(db), { hoy });
  const pisadas = [];
  const pisa = (bandera, sujeto, fechaDeclarada, igual) => {
    if (fechaDeclarada && !igual) pisadas.push(`${bandera} ${sujeto} ≠ declarado (el ${fechaDeclarada})`);
  };
  Object.assign(diferidoPorEtiqueta, guardadas.diferido_por_etiqueta);
  const banderaDiferido = (etq, c, bandera) => {
    const g = guardadas.diferido_por_etiqueta[etq];
    pisa(bandera, etq, guardadas.fechas.diferido_por_etiqueta[etq], g?.centavos === c);
    diferidoPorEtiqueta[etq] = { centavos: c, fuente: "declarado" };
  };
  // `--sin-msi` es una DECLARACIÓN de cero, no la ausencia de la bandera.
  for (const raw of args["sin-msi"] ?? []) banderaDiferido(raw, 0, "--sin-msi");
  for (const raw of args.diferido ?? []) {
    const [etq, c] = parPesos(raw, "--diferido");
    banderaDiferido(etq, c, "--diferido");
  }
  const parcialidadPorEtiqueta = { ...guardadas.parcialidad_por_etiqueta };
  for (const raw of args.parcialidad ?? []) {
    const [etq, c] = parPesos(raw, "--parcialidad");
    pisa("--parcialidad", etq, guardadas.fechas.parcialidad_por_etiqueta[etq], guardadas.parcialidad_por_etiqueta[etq] === c);
    parcialidadPorEtiqueta[etq] = c;
  }

  // LO DISPONIBLE ENTRA DECLARADO Y NO SE DERIVA. Repartir el neto del mes entre los cortes
  // sería exactamente el PROMEDIO que esta vista existe para no hacer.
  const disponiblePorMes = {};
  const uniforme = args.disponible == null ? null : aCentavos(args.disponible, "--disponible");
  const porMes = Object.fromEntries((args["disponible-en"] ?? []).map((r) => parPesos(r, "--disponible-en")));

  // «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): las marcas, su estado derivado y su efecto, por la MISMA
  // lib que el `ModeloPagos` (`pago-hecho.mjs`), y la resta en el MISMO `planDeCortes`: las dos
  // superficies siguen dando el mismo `cabe`. Acá lo disponible es SÓLO lo declarado, así que un
  // préstamo pagado sale de lo disponible entero (ningún cálculo del plan descontó ya su mensualidad).
  const verificaciones = leerVerificaciones(db);
  const efectos = pagosHechosDesde({
    marcas: leerPagosHechos(db), tarjetas, prestamos, gastosFijos: leerGastosFijos(db),
    evidencia: evidenciaDePagosHechos(db), verificaciones, hoy,
  });
  const { evaluaciones } = efectos;
  // D4 (migración 0040): un préstamo con día de pago vence con su mensualidad PROGRAMADA, la MISMA
  // que el `ModeloPagos` le pone (`normalizarCompromisos` → `mensualidadDeCortesDesde`): dos
  // superficies, un `cabe`.
  const verificadoEn = new Map(verificaciones.map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]));
  const mensualidadPorPrestamo = mensualidadDeCortesDesde(normalizarCompromisos({ prestamos, verificadoEn, periodo: hoy.slice(0, 7), hoy }));
  const pagados = {
    pagadoCortePorEtiqueta: efectos.pagadoCortePorEtiqueta, pagadoPorMes: efectos.pagadoPorMes,
    mensualidadPorPrestamo, pagadoVencimientoPorPrestamo: efectos.pagadoVencimientoPorPrestamo,
  };

  const plan0 = planDeCortes({ tarjetas, prestamos, hoy, hasta, diferidoPorEtiqueta, parcialidadPorEtiqueta, ...pagados });
  if (!plan0.ok) { console.error(`calendario-pagos: [${plan0.motivo}] --hasta tiene que ser posterior a --hoy.`); process.exit(2); }
  for (const v of plan0.ventanas) {
    const bandera = porMes[v.mes] != null ? "--disponible-en" : uniforme != null ? "--disponible" : null;
    const d = porMes[v.mes] ?? uniforme ?? guardadas.disponible_por_mes[v.mes] ?? null;
    if (bandera) pisa(bandera, v.mes, guardadas.fechas.disponible_por_mes[v.mes], guardadas.disponible_por_mes[v.mes] === d);
    if (d != null) disponiblePorMes[v.mes] = d;
  }
  const plan = planDeCortes({ tarjetas, prestamos, hoy, hasta, diferidoPorEtiqueta, parcialidadPorEtiqueta, disponiblePorMes, ...pagados });
  // LAS PRIMAS (SPEC-finanzas§documentos-6, PR 5): con su fecha y SIN sumar — la prima es
  // NECESARIO, no deuda (GO 2026-10-08, «prima-en-lo-exigido» = (b)). El MISMO juez que la agenda
  // del `ModeloPagos` (`primasDeSeguros`), gateado por póliza con `compromisos:seguros`.
  const seguros = leerSeguros(db);
  const rPrimas = primasDeSeguros({ seguros, hoy, hasta, estados: estadoDeEntidad("seguro", seguros, idxV, hoy) });
  // EL CRUCE contra la mensualidad del CONTRATO (migración 0042): se DICE junto a la derivada,
  // jamás la reemplaza. La MISMA función que la ficha del préstamo del `ModeloPagos`.
  const crucePor = Object.fromEntries(prestamos.map((p) => [p.etiqueta, cruceConContrato(mensualidadPorPrestamo[p.etiqueta]?.centavos ?? null, p.pago_mensual_centavos)]));

  console.log(`calendario-pagos --cortes: ${hoy} → ${hasta} · ${plan.resumen.n_cortes} corte(s) en ${plan.resumen.n_ventanas} mes(es)`);
  avisarConfianza("cortes-de-pago", "saldo/corte/pago");

  // LO DECLARADO SE DICE, con cuántas y de cuándo: un veredicto sobre un disponible guardado hace
  // meses no se lee igual que uno de hoy. Leak-safe: clases, conteos, etiquetas y fechas.
  const nDisp = plan.ventanas.filter((v) => guardadas.disponible_por_mes[v.mes] != null).length;
  const nDif = Object.keys(guardadas.diferido_por_etiqueta).length;
  const nPar = Object.keys(guardadas.parcialidad_por_etiqueta).length;
  if (nDisp || nDif || nPar) {
    console.log(`  declarado (sh ops/pagos.sh declarar): disponible en ${nDisp} mes(es) · ${nDif} diferido(s) · ${nPar} parcialidad(es)`);
  }
  for (const c of guardadas.caducadas) {
    console.log(`  ⏰ ${c.clase} de ${c.sujeto} declarado el ${c.declarado_en}: CADUCÓ (más de un ciclo) — no se aplica`);
  }
  for (const f of guardadas.futuras) {
    console.log(`  · ${f.clase} ${f.sujeto ?? f.mes} con fecha ${f.declarado_en}, posterior a hoy — no se aplica`);
  }
  for (const p of pisadas) console.log(`  ${p} — manda la bandera; lo guardado queda intacto`);
  // Las marcas «ya lo pagué»: conteos, y las ALERTAS nombradas arriba de los veredictos (sin montos).
  const rm = resumenDeMarcas(evaluaciones);
  if (rm.vivas) {
    console.log(`  pagos marcados (sh ops/pagos.sh pague): ${rm.vivas} · confirmados ${rm.confirmados.estado + rm.confirmados.actividad} · ⚠ alertas ${rm.alertas.length}`);
    for (const x of rm.alertas) console.log(`    ⚠ #${x.id} ${x.entidad}/${x.etiqueta} (${x.mes}): ${x.estado}`);
  }
  if (nDisp || nDif || nPar || guardadas.caducadas.length || guardadas.futuras.length || pisadas.length || rm.vivas) console.log("");

  // LO QUE NO TIENE FECHA VA ARRIBA, donde no se lo lleva el scroll: un veredicto leído sin
  // saber qué quedó afuera se lee como completo (la lección de `cobertura-declarada`).
  if (plan.alcance.n_sin_fecha) {
    console.log(`⚠ ALCANCE PARCIAL — ${plan.alcance.n_sin_fecha} deuda(s) no entran en ninguna ventana:`);
    for (const d of plan.alcance.sin_fecha) console.log(`    ${d.entidad}/${d.etiqueta} — ${glosaSinFecha(d.motivo)}`);
    console.log("   Su pago NO está sumado abajo. Todo veredicto de acá es sobre el resto.\n");
  }
  // Una prima sin fecha NO vuelve parcial el alcance (no es deuda): se nombra aparte.
  if (rPrimas.sin_fecha.length) {
    console.log(`◦ ${rPrimas.sin_fecha.length} póliza(s) sin fecha de prima (necesario: no suma a lo exigido):`);
    for (const d of rPrimas.sin_fecha) console.log(`    seguro/${d.etiqueta} — ${glosaSinFecha(d.motivo)}`);
    console.log("");
  }

  // DEUDA TOTAL ≠ PAGO DEL CORTE: los dos números, uno al lado del otro, cada uno con su
  // denominador. Una cifra que calla cuántas filas no pudo sumar se lee como si las tuviera todas.
  const r = plan.resumen;
  console.log(`  deuda TOTAL de tarjetas ${monto(r.deuda_total_centavos)}` +
    (r.n_sin_deuda_total ? `  (${r.n_sin_deuda_total} sin saldo numérico)` : ""));
  console.log(`  a pagar en el corte VIGENTE ${monto(r.exigido_vigente_centavos)}` +
    (r.n_sin_pago_de_corte ? `  (${r.n_sin_pago_de_corte} sin medir)` : ""));
  console.log(`  diferido a meses ${monto(r.diferido_centavos)}` +
    (r.n_sin_diferido_medido ? `  (${r.n_sin_diferido_medido} tarjeta(s) sin diferido medido)` : "") +
    "\n   — lo diferido NO se paga de golpe: va en parcialidades.\n");

  for (const v of plan.ventanas) {
    const veredicto = v.cabe === true ? "CABE" : v.cabe === false ? "⚠ NO CABE" : "· sin veredicto";
    const parcial = v.cabe === true && !v.alcance_completo ? " (parcial: hay deuda sin fecha)" : "";
    // UNA SUMA INCOMPLETA SE ROTULA COMO INCOMPLETA. Imprimirla en la misma casilla que el
    // exigido —aunque sea el mismo número de pesos— la presenta como el total: es la media
    // clasificación que este repo trata como no clasificar.
    // Y cuando NO se pudo sumar NI UNO, el parcial es un cero que no mide nada: se dice `—`
    // (no hay número), jamás un monto enmascarado que sugiere que había algo detrás.
    const medidos = v.n_cortes - v.n_ciegos;
    const exigido = v.exigido_centavos != null
      ? `exigido ${monto(v.exigido_centavos)}`
      : medidos === 0
        ? `exigido — (0 de ${v.n_cortes} medidos)`
        : `exigido PARCIAL ${monto(v.exigido_parcial_centavos)} (${medidos} de ${v.n_cortes})`;
    const yaPagado = v.pagado_centavos > 0 ? `  pagado (declarado) ${monto(v.pagado_centavos)}  queda ${monto(v.queda_centavos)}` : "";
    console.log(`${v.mes}  ${v.n_cortes} corte(s)  ${exigido}  disponible ${monto(v.disponible_centavos)}${yaPagado}  ${veredicto}${parcial}`);
    for (const c of v.cortes) {
      const que = c.entidad === "prestamo" ? "mensualidad" : c.vigente ? "corte vigente" : "ciclo " + c.ciclo;
      const cruce = c.entidad === "prestamo" && crucePor[c.etiqueta]?.estado === "distinta" ? "  ≠ distinta del contrato" : "";
      console.log(`    ${c.fecha}  ${c.etiqueta.slice(0, 18).padEnd(19)}${monto(c.pago_centavos).padStart(14)}` +
        `  ${c.ok ? que : "— " + glosaDeMonto(c.motivo)}${cruce}` +
        `${c.pagado_centavos > 0 ? `  (pendiente; pagado declarado ${monto(c.pagado_centavos)})` : ""}`);
    }
    for (const x of rPrimas.primas.filter((p) => p.mes === v.mes)) {
      console.log(`    ◦ ${x.fecha}  ${x.etiqueta.slice(0, 18).padEnd(19)}${monto(x.prima_centavos).padStart(14)}  prima — ${glosaDeMonto(x.motivo)}`);
    }
    if (v.cabe === false) console.log(`    ⚠ faltan ${monto(v.faltante_centavos)} — ${glosaDeCupo(v.motivo)}`);
    else if (v.cabe === null) console.log(`    · ${glosaDeCupo(v.motivo)}` + (v.n_ciegos ? `: ${v.ciegos.map((c) => c.etiqueta).join(", ")}` : ""));
  }

  if (r.n_no_caben) console.log(`\n⚠ ${r.n_no_caben} mes(es) NO caben en lo disponible declarado.`);
  if (r.n_sin_veredicto) {
    console.log(`\n· ${r.n_sin_veredicto} mes(es) sin veredicto — «no se pudo decidir» NO es «cabe».`);
    console.log("   Decláralo (queda guardado, fechado): sh ops/pagos.sh declarar");
  }
  if (!args.montos) console.log("\n  (fechas, conteos y veredictos; usa --montos para ver pesos en TU terminal)");
  process.exit(r.n_no_caben ? 5 : 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// VISTA DE FECHAS — la de siempre.

avisarConfianza("calendario-pagos", "corte/pago");

const cal = calendarioDePagos(tarjetas, hoy, { alertaDias });
console.log(`calendario-pagos: hoy ${hoy} · ${cal.filas.length} tarjeta(s) · alerta a ${alertaDias} día(s)`);
console.log(`\n${"tarjeta".padEnd(16)}${"corte".padStart(12)}${"→d".padStart(5)}${"PAGO".padStart(13)}${"→d".padStart(5)}${"uso".padStart(7)}${args.montos ? "saldo".padStart(14) : ""}`);
for (const f of cal.filas) {
  const uso = f.utilizacion_pct == null ? "—" : f.utilizacion_pct.toFixed(0) + "%";
  const marca = f.alerta ? "  ⚠ PAGA" : "";
  console.log(
    f.etiqueta.slice(0, 15).padEnd(16) +
    String(f.proximoCorte).padStart(12) + String(f.diasACorte).padStart(5) +
    String(f.proximoPago).padStart(13) + String(f.diasAPago).padStart(5) +
    uso.padStart(7) + (args.montos ? monto(f.saldo_centavos).padStart(14) : "") + marca,
  );
}
if (cal.n_alerta) console.log(`\n⚠ ${cal.n_alerta} pago(s) dentro de ${alertaDias} días.`);
else console.log(`\nSin vencimientos dentro de ${alertaDias} días.`);
console.log("\n  ¿CUÁNTO vence en cada uno, y cabe?  node scripts/calendario-pagos.mjs --cortes");
if (!args.montos) console.log("  (fechas, días y % de uso; usa --montos para ver pesos en TU terminal)");
process.exit(cal.n_alerta ? 4 : 0);
