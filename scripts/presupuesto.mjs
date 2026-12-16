#!/usr/bin/env node
// presupuesto — la composición mensual por cubeta, la capacidad de abono por nivel y el tope
// diario como rango, del plan de salida de deudas (PR-1, informe finanzas-plan-salir-de-deudas).
//
// Uso:
//   node scripts/presupuesto.mjs [--db <ruta>] [--hoy AAAA-MM-DD] [--meses N] [--json]
//        [--montos] [--por-categoria] [--libre 100,60,30] [--mixto-necesario 50] [--sincat-necesario 50]
//        [--taxonomy <ruta>] [--local <ruta>] [--reclasificaciones <ruta>]
//
// SÓLO LEE: abre el ledger con `abrirLedgerLectura` (readOnly, no migra, no crea el fichero),
// no escribe ni el ledger, ni el store, ni `data/*.json`, ni `output/`.
//
// LEAK-SAFE POR DEFAULT: meses, conteos, motivos y PROPORCIONES (con su denominador declarado).
// Los montos salen sólo con `--montos`. Sin `--montos` no se imprime ni un `$`.
//
// `--por-categoria` agrega el DESGLOSE del tope de cada nivel por categoría (`presupuestoPorCategoria`):
// lo gastado del mes comparado contra la referencia que el nivel le deja a cada categoría (la
// propuesta de finco) y, donde el hogar puso su límite (SPEC-tablero§4), la palabra contra él. Con
// límites propios el tope y lo necesario de cada nivel ya son los ajustados. Sin `--montos` sólo
// salen ids de taxonomía, cubeta, dirección (`encima`/`dentro`) y la palabra del límite.
//
// Exit: 0 = ok · 1 = nada que medir · 2 = uso.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerLectura, leerPrestamos, leerGastosFijos, leerEventos, leerBodaPagos, leerVerificaciones, leerIngresos, leerPrestaciones, leerParticipantes, leerTarjetas, leerPagosHechos, evidenciaDePagosHechos, leerCuentas, ultimasFechasDeEstados, leerDeclaraciones } from "./lib/ledger.mjs";
import { pagosHechosDesde, resumenDeMarcas } from "./lib/pago-hecho.mjs";
import { RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { leerCategorizacion, componerLedger, RUTA_RECLASIFICACIONES } from "./lib/presupuesto-disco.mjs";
import { anotacionesDelLibro } from "./lib/gasto-anotado-disco.mjs";
import { leerBajasConfirmadas } from "./lib/bajas-confirmadas-disco.mjs";
import { intervalosDeEstados } from "./lib/gasto-observacion.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import {
  construirPresupuesto, presupuestoPorCategoria, limitesEnMes, NIVELES_DE_AJUSTE, MARGEN_DIARIO_PCT,
  PCT_MIXTO_NECESARIO_POR_DEFECTO, PCT_SINCAT_NECESARIO_POR_DEFECTO, MESES_MEDICION_POR_DEFECTO,
} from "./lib/presupuesto-modelo.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { declaracionesVigentes } from "./lib/declaraciones.mjs";
import { insumosDelHorizonte } from "./lib/pagos-disco.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..");

// LISTA BLANCA de banderas. Lo que no está acá se RECHAZA nombrado (exit 2): una bandera mal
// tecleada saldría con exit 0 y un resultado que NO es el pedido.
const BANDERAS = new Set(["db", "hoy", "meses", "json", "montos", "libre", "mixto-necesario", "sincat-necesario", "taxonomy", "local", "reclasificaciones", "por-categoria"]);
const BOOLEANAS = new Set(["json", "montos", "por-categoria"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (BOOLEANAS.has(a.slice(2)) && a.startsWith("--")) { out[a.slice(2)] = true; continue; }
    if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`presupuesto: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    } else {
      console.error(`presupuesto: argumento no reconocido: ${a}`); process.exit(2);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const hoy = args.hoy ?? hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) { console.error("presupuesto: --hoy debe ser AAAA-MM-DD"); process.exit(2); }
const meses = args.meses != null ? Number(args.meses) : MESES_MEDICION_POR_DEFECTO;
const niveles = String(args.libre ?? NIVELES_DE_AJUSTE.map((n) => n.pct).join(",")).split(",").map(Number);
const pctMixtoNec = args["mixto-necesario"] != null ? Number(args["mixto-necesario"]) : PCT_MIXTO_NECESARIO_POR_DEFECTO;
const pctSincatNec = args["sincat-necesario"] != null ? Number(args["sincat-necesario"]) : PCT_SINCAT_NECESARIO_POR_DEFECTO;

for (const [nombre, v] of Object.entries({ meses, pctMixtoNec, pctSincatNec })) {
  if (!Number.isFinite(v) || v < 0) { console.error(`presupuesto: --${nombre} inválido`); process.exit(2); }
}
if (niveles.length === 0 || niveles.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) {
  console.error("presupuesto: --libre espera porcentajes separados por coma (ej. 100,60,30)"); process.exit(2);
}
const NIVELES = niveles.map((pct, i) => ({ nombre: NIVELES_DE_AJUSTE[i]?.nombre ?? `nivel-${i + 1}`, pct }));

// ── la categorización VIVA: taxonomía + reglas locales (D2) + overrides, igual que `categorizar`.
// El armado vive UNA vez (`lib/presupuesto-disco.mjs`), compartido con `pagos-disco`: dos copias de
// «qué archivos componen el gasto» le dirían al plan y al presupuesto dos gastos distintos.
const cat = leerCategorizacion({
  taxonomyPath: args.taxonomy || join(RAIZ, "taxonomy.json"),
  localPath: rutaHogar(args.local || RUTA_LOCAL),
  storePath: rutaHogar(args.reclasificaciones || RUTA_RECLASIFICACIONES),
});
if (!cat.ok) {
  const mensaje = {
    "taxonomia-ilegible": `taxonomía no legible o no-JSON: ${cat.ruta}`,
    "taxonomia-invalida": `taxonomía inválida [${(cat.errores ?? []).join(", ")}]`,
    "local-ilegible": `[local-ilegible] ${cat.ruta} no es JSON válido`,
    "local-invalido": `[local-invalido] ${cat.ruta}: [${(cat.errores ?? []).join(", ")}]`,
    "store-corrupto": `[store-corrupto] ${cat.ruta} no es JSON válido`,
  }[cat.motivo] ?? `[${cat.motivo}] ${cat.ruta}`;
  console.error(`presupuesto: ${mensaje}`);
  process.exit(2);
}
const { tax } = cat;

// ── ledger en SÓLO LECTURA ─────────────────────────────────────────────────
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
if (!existsSync(dbPath)) { console.error(`presupuesto: no hay ledger en ${dbPath} — nada que leer.`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
const { comp, filas } = componerLedger(db, { ...cat, hoy, anotaciones: anotacionesDelLibro(dbPath) });

const participantes = leerParticipantes(db);
const ingresos = leerIngresos(db);
const prestaciones = leerPrestaciones(db);
const prestamos = leerPrestamos(db);
const gastosFijos = leerGastosFijos(db);
const eventos = leerEventos(db);
const bodaPagos = leerBodaPagos(db);
const verificaciones = leerVerificaciones(db);
const cuentas = leerCuentas(db);
const horizonte = { ...insumosDelHorizonte(db, { cuentas }), verificaciones };
const verificadoEn = new Map(verificaciones.map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]));
// «ya lo pagué» (SPEC-finanzas§pago-hecho-5): las marcas y su evidencia, leídas acá; el efecto lo
// decide la MISMA lib que el `ModeloPagos` (`pagosHechosDesde`).
const marcas = leerPagosHechos(db);
const tarjetasPH = leerTarjetas(db);
const evidenciaPH = evidenciaDePagosHechos(db);
// D3 = b (PR 8 de §suscripciones): las cancelaciones CONFIRMADAS bajan el historial de la ventana,
// como en el plan (los stores se leen de `data/` de la raíz; ausentes o ilegibles = sin bajas).
const bajas = leerBajasConfirmadas({ raiz: RAIZ, hoy, filas, tax, intervalos: intervalosDeEstados(ultimasFechasDeEstados(db)) }).bajas;
// Los LÍMITES propios del hogar (SPEC-tablero§4): lo vigente hoy, por categoría. Sin ninguno, todo sale como siempre.
const limites = declaracionesVigentes(leerDeclaraciones(db), { hoy }).limite_por_categoria;
const nLimites = Object.keys(limitesEnMes(limites, hoy.slice(0, 7))).length;
db.close();

const modelo = construirPresupuesto({
  filas, tax, hoy, ingresos, prestaciones, participantes, prestamos, gastosFijos, eventos, bodaPagos, verificadoEn,
  meses, niveles: NIVELES, pctMixtoNec, pctSincatNec, horizonte, tarjetas: tarjetasPH, cuentas, verificaciones, bajas, limites,
});

// ── formato ────────────────────────────────────────────────────────────────
// LO YA PAGADO ESTE MES (declarado): lo que salió de lo disponible por los pagos marcados. La capacidad
// de acá es la CALCULADA, que ya descontó las mensualidades de préstamos: un préstamo pagado sólo sale
// por lo que EXCEDE su mensualidad (§pago-hecho-2), y un gasto fijo pagado no sale (ya está en lo necesario).
const mesHoy = hoy.slice(0, 7);
const ph = pagosHechosDesde({
  marcas, tarjetas: tarjetasPH, prestamos, gastosFijos, evidencia: evidenciaPH, verificaciones,
  origenPorMes: { [mesHoy]: "calculado" },
  mensualidadPorPrestamo: Object.fromEntries(modelo.programado.prestamosV.map((p) => [p.etiqueta, p.mensual ?? null])),
});
const pagadoMes = ph.pagadoPorMes[mesHoy] ?? 0;
// El desglose por categoría, UNO por nivel: la composición es la MISMA de arriba (`modelo.porMes`).
const porCategoria = args["por-categoria"]
  ? NIVELES.map((n) => ({ nombre: n.nombre, ...presupuestoPorCategoria({ porMes: modelo.porMes, tax, hoy, meses, nivelPct: n.pct, pctMixtoNec, pctSincatNec, limites }) }))
  : null;
const resumenPH = resumenDeMarcas(ph.evaluaciones);

const pesos = (c) => (c == null ? "—" : `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const monto = (c) => (args.montos ? pesos(c) : "·····");
const proporcion = (c) => (modelo.gastoRecurrente ? `${(((c / modelo.gastoRecurrente) * 100).toFixed(1))}%` : "—");

/** El desglose de UN nivel para `--json`: sin `--montos`, ids, cubeta, dirección y proporciones. */
function jsonDeDesglose(d, v) {
  if (!d.ok) return { nombre: d.nombre, ok: false, motivo: d.motivo };
  const fila = (f) => ({
    categoria: f.categoria, cubeta: f.cubeta, direccion: f.direccion, pct_libre: f.pct_libre,
    gastado: v(f.gastado), referencia: v(f.referencia), referencia_libre: v(f.referencia_libre),
    parte_necesaria: v(f.parte_necesaria), promedio: v(f.promedio),
    // Sólo con límite propio (hoy o en el mes comparado): la palabra (sin monto) y, con --montos, su cifra.
    ...(f.limite == null && !("limite_del_mes" in f) ? {} : {
      propuesta: v(f.propuesta), limite: v(f.limite), ...("limite_desde" in f ? { limite_desde: f.limite_desde } : {}),
      ...("limite_del_mes" in f ? { limite_del_mes: v(f.limite_del_mes) } : {}),
      estado: f.estado, pct_del_limite: f.pct_del_limite,
    }),
  });
  return {
    nombre: d.nombre, ok: true, nivel: d.nivel, tope: v(d.tope), suma_libre: v(d.suma_libre),
    ...(Object.keys(limites).length ? {
      ajuste_limites: v(d.ajuste_limites), ajuste_libre: v(d.ajuste_libre), ajuste_necesario: v(d.ajuste_necesario),
      tope_ajustado: v(d.tope_ajustado), limites_sin_efecto: d.limites_sin_efecto,
    } : {}),
    comparado: d.comparado, ventana: d.ventana,
    libres: d.libres.map(fila),
    sin_categoria: { ...fila(d.sin_categoria), proporcion: d.sin_categoria.proporcion },
    no_recorta: d.no_recorta.map(fila),
  };
}

// ── salida JSON (el contrato leak-safe: sin --montos, ningún monto) ───────
if (args.json) {
  const v = (c) => (args.montos ? c : null);
  const pct = (c) => (modelo.gastoRecurrente ? Number(((c / modelo.gastoRecurrente) * 100).toFixed(1)) : null);
  console.log(JSON.stringify({
    version: 1,
    ok: true,
    hoy,
    ventana: {
      n: modelo.ventana.length,
      desde: modelo.ventana[0] ?? null,
      hasta: modelo.ultimoMes,
      a_medio_ingerir: modelo.flojos,
    },
    denominador: `gasto recurrente mensual — promedio de ${modelo.ventana.length} mes(es) completos (${modelo.ventana[0] ?? "?"} a ${modelo.ultimoMes ?? "?"})`,
    cobertura: { pct: comp.cobertura, sin_categoria: comp.sinCategoria },
    gasto: {
      gasto_recurrente: v(modelo.gastoRecurrente),
      cubetas: {
        necesario: { centavos: v(modelo.GASTO.necesario), pct: pct(modelo.GASTO.necesario) },
        libre: { centavos: v(modelo.GASTO.discrecional), pct: pct(modelo.GASTO.discrecional) },
        mixto: { centavos: v(modelo.GASTO.mixto), pct: pct(modelo.GASTO.mixto) },
        sin_categoria: { centavos: v(modelo.GASTO["sin-categoria"]), pct: pct(modelo.GASTO["sin-categoria"]) },
        costo_deuda: { centavos: v(modelo.GASTO.deuda), pct: pct(modelo.GASTO.deuda) },
      },
      aparte: {
        vivienda: v(modelo.GASTO.vivienda),
        mecanica: v(modelo.GASTO.mecanica),
        unicos: v(modelo.GASTO.unico),
      },
      necesario_total: v(modelo.necesarioTotal),
      libre_actual: v(modelo.libreActual),
    },
    ingreso: {
      completo: modelo.ingreso.completo,
      total: v(modelo.ingreso.total),
      n_filas: modelo.ingreso.filas.length,
      n_incompletas: modelo.ingreso.filas.filter((f) => f.centavos == null).length,
      motivos: [...new Set(modelo.ingreso.filas.map((f) => f.motivo).filter(Boolean))],
    },
    capacidad: modelo.capacidad.map((c) => ({ nombre: c.nombre, nivel: c.nivel, tope: v(c.tope), abono: v(c.abono), queda: v(c.abono == null ? null : c.abono - pagadoMes), motivo: c.motivo })),
    apartados: {
      total: v(modelo.apartados.total.centavos), motivo: modelo.apartados.total.motivo,
      lista: modelo.apartados.lista.map((x) => ({ entidad: x.entidad, etiqueta: x.etiqueta, plazo: x.plazo, centavos: v(x.aportacion.centavos), motivo: x.aportacion.motivo })),
      no_exigibles: modelo.apartados.no_exigibles,
    },
    piso_caja: { estado: modelo.pisoCaja.compuerta.estado, n_evaluados: modelo.pisoCaja.compuerta.n_evaluados,
      motivo: modelo.pisoCaja.motivo, saldo: v(modelo.pisoCaja.saldo.centavos) },
    // «ya lo pagué»: lo que ya salió este mes (declarado) y cuántas marcas — las alertas, nombradas.
    pagado_mes: { mes: mesHoy, centavos: v(pagadoMes), fuente: "declarado", marcas_vivas: resumenPH.vivas, alertas: resumenPH.alertas.map((x) => ({ id: x.id, entidad: x.entidad, etiqueta: x.etiqueta, estado: x.estado })) },
    diario: {
      dias: modelo.dias,
      margen_pct: MARGEN_DIARIO_PCT,
      niveles: modelo.diario.map((d) => ({ nombre: d.nombre, tope_mensual: v(d.topeMensual), tope_quincena: v(d.topeQuincena), diario: v(d.diario), minimo: v(d.minimo), maximo: v(d.maximo) })),
    },
    seguimiento: modelo.seguimiento ? {
      mes: modelo.seguimiento.mes,
      dia: modelo.seguimiento.dia,
      quincena: modelo.seguimiento.quincena,
      ventana: modelo.seguimiento.ventana,
      dias_restantes: modelo.seguimiento.diasRestantes,
      provisional: modelo.seguimiento.provisional,
      n_provisional: modelo.seguimiento.n_provisional,
      n_filas: modelo.seguimiento.n_filas,
      gastado_mes: v(modelo.seguimiento.gastadoMes),
      gastado_quincena: v(modelo.seguimiento.gastadoQuincena),
      niveles: modelo.seguimiento.rangos.map((r) => ({
        nombre: r.nombre, pct: r.pct, disponible: v(r.disponible),
        manda_la_caja: r.mandaLaCaja ?? false,
        minimo_hoy: v(r.minimo), maximo_hoy: v(r.maximo),
      })),
    } : null,
    ...(porCategoria ? { por_categoria: porCategoria.map((d) => jsonDeDesglose(d, v)) } : {}),
  }));
  process.exit(0);
}

// ── salida de texto (leak-safe por default) ───────────────────────────────
console.log(`presupuesto — hoy ${hoy} · categorización VIVA (${comp.cobertura}% de filas con categoría; ${comp.sinCategoria} sin categoría)`);
console.log(`\n1 · GASTO medido — promedio de ${modelo.ventana.length} mes(es) completos (${modelo.ventana[0] ?? "?"} a ${modelo.ultimoMes ?? "?"})`);
console.log(`  denominador: gasto recurrente mensual ${monto(modelo.gastoRecurrente)} (sin mecánica ni únicos)`);
if (modelo.flojos.length) console.log(`  ⚠ meses a medio ingerir (menos de la mitad de filas que la mediana): ${modelo.flojos.join(", ")} — bajan el promedio`);
const linea = (rot, c, nota = "") => console.log(`  ${rot.padEnd(30)} ${monto(c).padStart(12)}  ${proporcion(c).padStart(7)}  ${nota}`);
linea("necesario", modelo.GASTO.necesario, `incluye vivienda ${monto(modelo.GASTO.vivienda)}`);
linea("libre (discrecional)", modelo.GASTO.discrecional, "restaurantes · viajes · entretenimiento");
linea("mixto (por decidir)", modelo.GASTO.mixto, `${pctMixtoNec}% necesario / ${100 - pctMixtoNec}% libre`);
linea("sin categoría", modelo.GASTO["sin-categoria"], `${pctSincatNec}% necesario / ${100 - pctSincatNec}% libre`);
linea("costo de deuda", modelo.GASTO.deuda, "comisiones + parcialidades sin ligar");
console.log(`  aparte: mecánica ${monto(modelo.GASTO.mecanica)}/mes · únicos (boda…) ${monto(modelo.GASTO.unico)}/mes — NO cuentan en el gasto recurrente`);
console.log(`  ⇒ necesario del mes ${monto(modelo.necesarioTotal)} · gasto LIBRE actual ${monto(modelo.libreActual)}`);

console.log(`\n2 · INGRESO recurrente (del REGISTRO, no del ledger)`);
for (const f of modelo.ingreso.filas) {
  const quien = args.montos ? (f.etiqueta ?? "sin etiqueta") : "persona";
  if (f.centavos == null) console.log(`  ${quien}: SIN DATO [${f.motivo}${f.faltan?.length ? `: falta ${f.faltan.join(", ")}` : ""}]`);
  else console.log(`  ${quien}: ${monto(f.centavos)} al mes · ${f.base}`);
}
console.log(`  TOTAL ${modelo.ingreso.completo ? "" : "INCOMPLETO "}${monto(modelo.ingreso.total)}`);
if (!modelo.ingreso.completo) console.log("  ⚠ sin ingreso completo la capacidad NO se rellena (ingreso-incompleto) — declara el ingreso con sh ops/perfil.sh");

console.log(`\n3 · CAPACIDAD de abono por nivel (ingreso − necesario − programado ${monto(modelo.programado.programadoNoDescontado)} − tope)`);
for (const c of modelo.capacidad) {
  const t = c.motivo ? `  — ${c.motivo}` : "";
  const queda = resumenPH.vivas && c.abono != null ? ` · queda ${monto(c.abono - pagadoMes).padStart(12)}` : "";
  console.log(`  ${c.nombre.padEnd(12)} conservar ${String(c.nivel).padStart(3)}% · tope libre/mes ${monto(c.tope).padStart(12)} · a deuda/mes ${monto(c.abono).padStart(12)}${queda}${t}`);
}
if (nLimites) {
  // Cada diferencia se reparte entre lo libre (mueve el tope) y lo necesario de su categoría (FC-Entry 057).
  const parte = (c, k) => monto(modelo.ajusteDeLimites[c.nombre]?.[k] ?? 0);
  console.log(`  con tus ${nLimites} límite(s) propio(s), frente a la propuesta de finco: ` +
    modelo.capacidad.map((c) => `${c.nombre} libre ${parte(c, "libre")}, necesario ${parte(c, "necesario")}`).join(" · ") + " (el tope de arriba ya es el ajustado)");
}
if (resumenPH.vivas) {
  console.log(`  ya pagado este mes (declarado, sh ops/pagos.sh pague): ${monto(pagadoMes)} · ${resumenPH.vivas} marca(s)` +
    (resumenPH.alertas.length ? ` · ⚠ ${resumenPH.alertas.length} no casa(n) con el estado de cuenta (sh ops/pagos.sh pagos)` : ""));
}

console.log(`\n4 · TOPE diario como RANGO ±${MARGEN_DIARIO_PCT}% por quincena (${modelo.dias} días en ${hoy.slice(0, 7)})`);
console.log("  qué NO cuenta: vivienda (renta + mantenimiento), lo necesario, parcialidades MSI y pagos de tarjeta, traspasos, la boda, reembolsos pendientes");
console.log(`  ${"nivel".padEnd(12)} ${"tope/mes".padStart(12)} ${"por quincena".padStart(14)} ${"diario (rango)".padStart(26)}`);
for (const d of modelo.diario) {
  console.log(`  ${d.nombre.padEnd(12)} ${monto(d.topeMensual).padStart(12)} ${monto(d.topeQuincena).padStart(14)} ${`${monto(d.minimo)} – ${monto(d.maximo)}`.padStart(26)}`);
}
console.log("  recálculo: diario = (tope de la quincena − gastado en ella) ÷ días que quedan; un día que se pasa baja los siguientes; al cambiar de quincena se parte de cero");
console.log(`  apartados al mes: ${monto(modelo.apartados.total.centavos)}${modelo.apartados.total.motivo ? ` · ${modelo.apartados.total.motivo}` : " · ya descontados del margen diario y del abono"}`);
console.log(modelo.pisoCaja.motivo ? `  ${modelo.pisoCaja.saldo.glosa}` : `  piso de caja: ${monto(modelo.pisoCaja.saldo.centavos)} · sólo cuentas de gasto con saldo verificado vigente`);
if (modelo.seguimiento) {
  const s = modelo.seguimiento;
  console.log(`  ventana ${s.ventana.origen}: ${s.ventana.desde} a ${s.ventana.hasta}${s.ventana.motivo ? ` · ${s.ventana.motivo} (se conserva calendario)` : " · entre pagos declarados"}`);
  const fuente = s.provisional
    ? `PROVISIONAL · ${s.n_provisional} fila(s) provisionales (export de actividad o gasto anotado); fuera de transaccion y del cuadre`
    : "ledger · sin filas provisionales";
  console.log(`\n  HOY · quincena ${s.quincena} · ${s.diasRestantes} día(s) restantes · ${fuente}`);
  console.log(`  gastado en la quincena ${monto(s.gastadoQuincena)} · acumulado del mes ${monto(s.gastadoMes)}`);
  for (const r of s.rangos) console.log(`  ${r.nombre.padEnd(12)} rango de hoy ${monto(r.minimo)} – ${monto(r.maximo)}`);
}

if (porCategoria) {
  console.log(Object.keys(limites).length
    ? `\n5 · POR CATEGORÍA — lo gastado contra lo que cada nivel le deja (el tope, desglosado) y contra tu límite, donde lo pusiste`
    : `\n5 · POR CATEGORÍA — lo gastado contra lo que cada nivel le deja (el tope, desglosado; sin semáforo por categoría)`);
  const d0 = porCategoria.find((d) => d.ok);
  if (!d0) console.log(`  SIN DESGLOSE [${porCategoria[0]?.motivo ?? "sin-nivel"}]`);
  else {
    const c = d0.comparado;
    const rotulo = c.tipo === "en-curso"
      ? `mes en curso ${c.mes}${c.provisional ? ` · PROVISIONAL (${c.n_provisional} fila(s) provisionales: export de actividad o gasto anotado)` : ""}`
      : `último mes cerrado ${c.mes}`;
    console.log(`  mes comparado: ${rotulo}`);
    if (c.a_medio_ingerir) console.log(`  ⚠ ${c.mes} viene a medio ingerir: lo gastado se queda corto`);
    const celda = (f) => (args.montos ? `${pesos(f.referencia)} ${f.direccion}` : f.direccion);
    const titulos = porCategoria.map((d) => `ref ${d.nombre}`.padStart(20)).join(" ");
    console.log(`  ${"categoría".padEnd(26)} ${"cubeta".padEnd(14)} ${"gastado".padStart(12)} ${titulos}`);
    // Una categoría es la MISMA en todos los niveles (cambia sólo su referencia): se busca por id.
    const deNivel = (d, id) => [...d.libres, d.sin_categoria, ...d.no_recorta].find((x) => x.categoria === id);
    const renglon = (f) => {
      const cols = porCategoria.map((d) => (d.ok ? celda(deNivel(d, f.categoria)) : d.motivo).padStart(20)).join(" ");
      // La palabra es contra el límite que regía en el mes comparado (`limite_del_mes` si no es el de hoy).
      const conLimite = f.limite == null ? ("limite_del_mes" in f ? `  · hoy rige la propuesta; en ${d0.comparado.mes} regía tu límite ${monto(f.limite_del_mes)} → ${f.estado}` : "")
        : !("limite_del_mes" in f) ? `  · límite ${monto(f.limite)} → ${f.estado}`
        : f.limite_del_mes == null ? `  · límite ${monto(f.limite)} desde ${f.limite_desde}: en ${d0.comparado.mes} aún no regía`
        : `  · límite ${monto(f.limite)} desde ${f.limite_desde}; en ${d0.comparado.mes} regía ${monto(f.limite_del_mes)} → ${f.estado}`;
      console.log(`  ${f.categoria.padEnd(26)} ${f.cubeta.padEnd(14)} ${monto(f.gastado).padStart(12)} ${cols}${conLimite}`);
    };
    d0.libres.forEach(renglon);
    renglon(d0.sin_categoria);
    const p = d0.sin_categoria.proporcion;
    console.log(`  sin categoría: cuenta ${d0.sin_categoria.pct_libre}% como libre · ${p.mes ?? "—"}% del gasto del mes · ${p.ventana ?? "—"}% en la ventana — nunca se reparte; lo gastado por categoría es un piso`);
    if (p.difieren) console.log("  ⚠ las referencias se midieron con otra proporción sin categoría: compáralas con cuidado");
    console.log("  no se recorta (necesario · deuda):");
    d0.no_recorta.forEach(renglon);
  }
}

if (!args.montos) console.log("\n  (los montos salen con --montos)");
process.exit(modelo.ventana.length > 0 ? 0 : 1);
