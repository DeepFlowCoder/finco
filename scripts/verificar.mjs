#!/usr/bin/env node
// verificar — qué datos del modelo son REALES y cuáles siguen siendo de relleno.
//
// Existe porque un dato POBLADO no es un dato REAL, y el sistema no sabía la diferencia:
// llegó a calcular un orden de payoff completo sobre tasas inventadas y a presentarlo con
// confianza. Acá no se bloquea nada — se hace VISIBLE, y se da el comando para arreglarlo.
//
// Uso:
//   node scripts/verificar.mjs [listar] [--plan] [--db <ruta>]     (sólo lectura)
//   node scripts/verificar.mjs listar --json [--db <ruta>]         (lo mismo, para una máquina)
//   node scripts/verificar.mjs marcar --entidad tarjeta --etiqueta "Amex" --campo tasa \
//        --fuente estado-de-cuenta [--fecha YYYY-MM-DD] [--nota "..."]
//   node scripts/verificar.mjs plan-item --n <N> [--db <ruta>]     (resolutor de `ops/verificar.sh`)
//   node scripts/verificar.mjs mostrar-valor --n <N> [--db <ruta>] (escribe SÓLO en /dev/tty)
//   node scripts/verificar.mjs rellenar-alcance [--escribir] [--db <ruta>] [--raiz <ruta>]
//        [--institucion <I> --periodo <YYYY-MM> --dpi N]
//
// `rellenar-alcance` (migración 0030): las aserciones de bbva/hsbc persistidas ANTES del término
// de alcance pie↔resumen lo tienen en NULL, y su E1/E2 compara dos bloques. Relee cada documento
// (uno por uno, los de imagen por OCR) con `ingesta-pdf --rellenar-alcance` y llena SÓLO el NULL
// cuando el documento se reproduce exacto. DRY-RUN por default; `--escribir` escribe. Un mes que
// entró con un `dpi` explícito (`sh ops/cargar.sh ocr <e> <mes> dpi N`) no se reproduce con la
// lectura de producción: se relee SOLO, filtrado, con ese `--dpi`.
//
// LEAK-SAFE: etiquetas, nombres de campo, fuentes y fechas de verificación. NUNCA el valor
// del campo por stdout ni stderr — este script no imprime saldos ni tasas, sólo si alguien
// los confirmó.
//
// LA ÚNICA EXCEPCIÓN, y por qué no rompe la regla: `mostrar-valor` existe para que atestiguar
// la procedencia de un valor correcto no obligue a RE-TECLEARLO (reteclear un número bueno es
// un dedazo hecho mientras se le da más confianza). Para confirmarlo hay que verlo, así que
// ese subcomando escribe el valor abriendo `/dev/tty` DIRECTO. No pasa por stdout ni por
// stderr, que son justo lo que un `> archivo`, un `| tee` o un log capturan: la pantalla del
// capitán es la única salida que existe para ese texto, y sin terminal el subcomando se niega.

import { createInterface } from "node:readline/promises";
import { stdin as _in, stdout as _out } from "node:process";
import { openLedger, abrirLedgerLectura, migrate, leerTarjetas, leerPrestamos, leerCuentas, leerGastosFijos, leerEventos, leerIngresos, leerPrestaciones, leerVerificaciones, marcarVerificacion, borrarVerificacion, filaDeEntidad, tablaExiste, exigirEscrituraSegura, leerRetiradas, leerAserciones, movimientosPorEstado, mesCongelado, congelarMes, descongelarMes, leerDocumentos } from "./lib/ledger.mjs";
import { registrarInvocacionEscritura, autorDeEscritura } from "./lib/escritura-real.mjs";
import { atestiguarDato, datosDeResolucion } from "./lib/ledger.mjs";
import { esCampoMigrado, claveDeAlcance, NOMBRES_DE_ESTADO } from "./lib/dato-resolucion.mjs";
import { CAMPOS, FUENTES, indexar, estadoDeEntidad, resumen, confianzaDeSalida, validarMarcado, motivoSinValor, columnaDeCampo, estadoDeCampo, estadoDeConfianza, SIMBOLO_DE_ESTADO, DEPENDENCIAS } from "./lib/verificacion.mjs";
import { estadoEstructurado, rastroDeContador, rastroDeMarcaDeCampo, rastroDeSinValor, rastroDeFaltantes, rastroDeRetirada, desgloseDeResumen, rastrosDeHuecos } from "./lib/huecos-estado.mjs";
import { textoDeValor, ARREGLO_SIN_ATESTIGUAR } from "./lib/atestiguar.mjs";
// La bandera con la que el carril de mantenimiento escribe cada campo. El plan RESUELVE
// comandos: sin esto pasaría `--prima_vacacional_pct`, que la lista blanca rechaza.
import { banderaDeCampo } from "./lib/perfil-laboral.mjs";
import { admiteTeclear } from "./lib/campos-senalables.mjs";
import { planDeHuecos, lineasPlan, comandosDePlan, lineasQueExceden, slotPorNumero, fuentesDeCampo, viaDeSlot, acompananteDeCampo, claveDeHueco, SUBCOMANDO, LIMITE_COLUMNAS } from "./lib/plan-verificacion.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { documentosSinLeer } from "./lib/documentos.mjs";
import { evaluarAserciones, resumirSaldos, lineasSaldos, backfillAserciones, precondicionCongelar, mesesCongelables } from "./lib/aserciones.mjs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { insumosDeCobertura } from "./lib/cobertura-disco.mjs";
import { resolverPerfil } from "./lib/perfil-de-artefacto.mjs";
import { planDeRelleno, veredictoDeRelectura } from "./lib/rellenar-alcance.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(AQUI, "..", "db", "migrations");

// SPEC-F2§A1 — banderas SIN valor. `--plan` deja de ser caso especial y entra al set (mismo
// comportamiento, una sola regla); `--backfill` entra por el incidente del 2026-08-11:
// `saldos --backfill --convencion deuda` rechazado por [convencion-obligatoria] porque
// `--backfill` se comía `--convencion`. Un flag acá vale true y NO consume el token siguiente.
const BOOLEANAS = new Set(["plan", "backfill", "json", "escribir"]);
// LISTA BLANCA de banderas: lo que no está acá se RECHAZA nombrado (exit 2). Antes se guardaba
// sin usarse y el comando corría igual, con una bandera que nadie leía.
const BANDERAS = new Set([
  "campo", "convencion", "db", "entidad", "etiqueta", "fecha", "fuente",
  "dpi", "institucion", "montos", "motivo", "n", "nota", "periodo", "raiz", ...BOOLEANAS,
]);

const args = parseArgsCLI("verificar", process.argv.slice(2), BOOLEANAS, BANDERAS);
const HOY = hoyLocal();
const cmd = args._[0] || "listar";
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const escribe = ["marcar", "desmarcar", "marcar-lote", "congelar", "descongelar"].includes(cmd)
  || (cmd === "saldos" && args.backfill) || (cmd === "rellenar-alcance" && args.escribir);
if (escribe) registrarInvocacionEscritura(`verificar ${cmd}`, { entidad: args.entidad });

// `filaDeEntidad` y su mapa de lectores BAJARON a `lib/ledger.mjs` con el recibo 0200: la
// CUARTA puerta que escribe una marca (`set-*` con `--fuente`, en `onboarding-mantenimiento`)
// necesita la misma fila para correr el mismo guard, y ese CLI no importa `verificar.mjs`.

if (cmd === "congelar" || cmd === "descongelar") {
  // SPEC-F1§C2 — congelar/descongelar los corre el titular; escriben ⇒ exigirEscrituraSegura.
  // Precondición de congelar DERIVADA con la lib de §A3, jamás declarada. NO existe --force.
  const I = args.institucion;
  const P = args.periodo;
  if (!I || !/^\d{4}-\d{2}$/.test(String(P || ""))) {
    console.error(`verificar ${cmd}: uso: --institucion <I> --periodo <YYYY-MM>${cmd === "descongelar" ? " --motivo \"…\"" : " [--motivo \"…\"]"}`);
    process.exit(2);
  }
  if (cmd === "descongelar" && !args.motivo) {
    console.error("verificar descongelar: RECHAZADO — [motivo-obligatorio] la huella del descongelo no puede nacer vacía. Pasa --motivo \"…\".");
    process.exit(2); // cero escrituras
  }
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, `verificar ${cmd}`), migrate(db, MIGRATIONS);
  const hoy = hoyLocal();

  if (cmd === "descongelar") {
    if (!mesCongelado(db, I, P)) {
      console.error(`verificar descongelar: RECHAZADO — [no-congelado] ${I} ${P} no estaba congelado. Cero cambios.`);
      process.exit(1);
    }
    descongelarMes(db, { institucion: I, periodo: P, motivo: args.motivo, descongelado_en: hoy });
    console.log(`verificar descongelar: DESCONGELADO — ${I} ${P} (${args.motivo}) — queda la huella (fecha + motivo). Re-congela con 'congelar' si el pasado nuevo vuelve a cuadrar.`);
    process.exit(0);
  }

  // congelar
  if (mesCongelado(db, I, P)) {
    console.error(`verificar congelar: RECHAZADO — [ya-congelado] ${I} ${P} ya está congelado. Cero cambios.`);
    process.exit(1);
  }
  const pre = precondicionCongelar(leerAserciones(db), movimientosPorEstado(db), I, P);
  if (!pre.ok) {
    console.error(`verificar congelar: RECHAZADO — [${pre.motivo}] ${I} ${P}. Congelar exige aserción con ≥1 ecuación verde y NINGUNA rota.`);
    // SPEC-F2§C3 — el tipificado tiene su propia razón: no es que le falte verde, es que el candado
    // bloquearía su cura. Su protección de detección (residual estable) basta mientras espera.
    if (pre.motivo === "tipificado-espera-cura") {
      console.error("  Un mes `descuadre-explicable` espera su cura: congelarlo bloquearía la transición a OK");
      console.error("  (exige re-veredicto, que el candado impide). Se congela cuando una cura lo lleve a OK.");
    } else {
      console.error("  No hay --force: si el mes no cuadra, lo que hay que arreglar es el mes, no el guard.");
    }
    process.exit(1);
  }
  congelarMes(db, { institucion: I, periodo: P, motivo: args.motivo ?? null, congelado_en: hoy });
  console.log(`verificar congelar: CONGELADO — ${I} ${P}${args.motivo ? ` (${args.motivo})` : ""}. El pasado observado de este mes queda con candado (editarlo exige --descongelar).`);
  process.exit(0);
}

if (cmd === "rellenar-alcance") {
  // Migración 0030 — el RELLENO del término de alcance pie↔resumen. Este proceso no lee un PDF ni
  // calcula un término: elige QUÉ se relee (`planDeRelleno`) y le pide cada documento, de a uno, a
  // `ingesta-pdf --rellenar-alcance`, que tiene la ÚNICA selección de lectura de producción y
  // comprueba que el documento se reproduce antes de escribir. Serie, no paralelo: un OCR a la vez.
  const raiz = resolve(args.raiz || join(AQUI, ".."));
  const db0 = resolve(dbPath);
  // `--dpi` cambia la lectura de TODOS los que se relean: sólo tiene sentido sobre un mes
  // filtrado, el que entró con esa resolución. Sin filtro sería releer a ciegas el resto con una
  // lectura que no es la suya (no escribiría —la reproducción lo frena— pero pagaría el OCR).
  if (args.dpi != null && (!/^[1-9]\d*$/.test(String(args.dpi)) || !args.institucion || !args.periodo)) {
    console.error("verificar rellenar-alcance: uso — [dpi-sin-mes] --dpi N (entero) va con --institucion <I> --periodo <YYYY-MM>: es la lectura de UN mes. Cero cambios.");
    process.exit(2);
  }
  if (!existsSync(db0)) {
    console.error(`verificar rellenar-alcance: RECHAZADO — [sin-ledger] no hay ledger en ${dbPath}. Cero cambios.`);
    process.exit(2);
  }
  const db = args.escribir ? openLedger(db0) : abrirLedgerLectura(db0);
  // Con --escribir, el volumen y el esquema se comprueban ANTES de releer nada: descubrirlo al
  // primer documento sería después de pagar su OCR. En DRY-RUN no se toca nada (sólo lectura).
  if (args.escribir) { exigirEscrituraSegura(db, "verificar rellenar-alcance"); migrate(db, MIGRATIONS); }
  const aserciones = leerAserciones(db);
  const resumenDe = (ases, d) => resumirSaldos(evaluarAserciones(ases, movimientosPorEstado(d)));
  const antes = resumenDe(aserciones, db);
  db.close();
  const ins = insumosDeCobertura({ raiz, medirLegibilidad: true });
  if (!ins.ok) {
    console.error(`verificar rellenar-alcance: RECHAZADO — [${ins.motivo}] no hay estados en ${rutaHogar(join("data", "estados_cuenta"), raiz)} (--raiz). Cero cambios.`);
    process.exit(2);
  }
  const perfilDe = (inst) => { try { return resolverPerfil({ institucion: inst }).perfilId; } catch { return null; } };
  const plan = planDeRelleno({ aserciones, archivos: ins.archivos, perfilDe, institucion: args.institucion || null, periodo: args.periodo || null });
  const modo = args.escribir ? "ESCRIBE sólo el término, sólo donde es NULL" : "DRY-RUN — nada se escribe";
  console.log(`verificar rellenar-alcance (${modo}):`);
  console.log(`  ${plan.candidatos.length + plan.sinDocumento.length} aserción(es) de perfil con bloque de resumen sin término · ${plan.yaLlevan.length} ya lo llevan · ${plan.noAplica} de otros perfiles (no aplica)${plan.fueraDelFiltro ? ` · ${plan.fueraDelFiltro} fuera del filtro` : ""}`);
  if (args.dpi != null) console.log(`  lectura: ${args.dpi} dpi (--dpi), la del mes filtrado`);
  if (!plan.candidatos.length && !plan.sinDocumento.length) console.log("  nada que rellenar.");
  for (const m of plan.sinDocumento) console.log(`  ✗ ${m.institucion} ${m.periodo}  [${m.motivo}] — queda en NULL`);
  if (plan.candidatos.length) console.log(`  se relee(n) ${plan.candidatos.length} documento(s), uno por uno (los de imagen por OCR, ~1 min cada uno):`);
  const INGESTA = join(AQUI, "ingesta-pdf.mjs");
  let bien = 0;
  for (const c of plan.candidatos) {
    const argv = [INGESTA, "--file", resolve(raiz, c.ruta), "--institucion", c.institucion, "--periodo", c.periodo,
      "--db", db0, "--rellenar-alcance", ...(c.ocr ? ["--ocr"] : []), ...(args.dpi != null ? ["--dpi", String(args.dpi)] : []),
      ...(args.escribir ? ["--escribir"] : [])];
    const r = spawnSync(process.execPath, argv, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
    const v = veredictoDeRelectura(`${r.stdout}${r.stderr}`, r.status);
    if (v.positivo) bien++;
    console.log(`  ${v.positivo ? "✓" : "✗"} ${c.institucion} ${c.periodo}${c.ocr ? " (OCR)" : ""}  [${v.codigo}]${v.transicion ? `  ${v.transicion}` : ""}${v.positivo ? "" : " — no se reprodujo: queda en NULL"}`);
  }
  const fallan = plan.candidatos.length - bien + plan.sinDocumento.length;
  console.log(`\n  resumen: ${bien} se reproducen exacto · ${fallan} quedan en NULL (E1/E2 de esos meses, como siempre)`);
  const fmt = (x) => `${x.cuadran} cuadran · ${x.rotas} rotas · ${x.tipificados} tipificados · ${x.noEvaluables} no-evaluables`;
  if (args.escribir) {
    const db2 = openLedger(db0);
    const despues = resumenDe(leerAserciones(db2), db2);
    console.log(`  saldos: antes ${fmt(antes)}`);
    console.log(`          ahora ${fmt(despues)}`);
    console.log("  el detalle mes por mes: node scripts/verificar.mjs saldos");
  } else {
    console.log(`  saldos hoy: ${fmt(antes)}`);
    if (bien) console.log(`  para escribir: la MISMA línea con --escribir`);
  }
  console.log("  (leak-safe: instituciones, periodos, códigos y estados; ningún monto)");
  process.exit(fallan ? 1 : 0);
}

if (cmd === "saldos" && args.backfill) {
  // SPEC-F1§A4 — deriva aserciones del pasado YA ingerido, sin inventar nada. ESCRIBE.
  const conv = args.convencion;
  if (conv !== "deuda" && conv !== "activo") {
    console.error("verificar saldos --backfill: RECHAZADO — [convencion-obligatoria] pasa --convencion deuda|activo");
    console.error("  el backfill no puede adivinar si un saldo histórico es deuda o activo. NADA se escribió.");
    process.exit(2);
  }
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, "verificar saldos --backfill"), migrate(db, MIGRATIONS);
  const r = backfillAserciones(db, { convencion: conv, institucion: args.institucion || null, creadaEn: new Date().toISOString() });
  console.log(`verificar saldos --backfill (convencion=${conv}${args.institucion ? `, institucion=${args.institucion}` : ""}):`);
  console.log(`  derivadas=${r.derivadas.length} · no-derivables=${r.noDerivables.length} · ya-tenían=${r.yaTenian.length}`);
  for (const e of r.derivadas) console.log(`  ✓ derivada  ${e.institucion} ${e.periodo} (fuente=backfill)`);
  for (const e of r.noDerivables) console.log(`  · no-derivable  ${e.institucion} ${e.periodo} — su última transacción no trae saldo; re-ingiere con un perfil con totales (F2)`);
  console.log("  (conteos + institución/periodo; ningún saldo se imprime)");
  process.exit(0);
}

if (cmd === "saldos") {
  // SPEC-F1§A3 — re-evalúa TODAS las aserciones en cada invocación (patrón Beancount).
  // SÓLO LECTURA: no migra, no exige escritura segura. La lógica vive en lib/aserciones.mjs.
  const db = abrirLedgerLectura(dbPath);
  const aserciones = leerAserciones(db);
  if (aserciones.length === 0) {
    console.log("verificar saldos: sin aserciones — el pasado no está vigilado.");
    console.log("  (ninguna aserción de saldo: ingiere estados con un perfil con totales, o corre --backfill)");
    process.exit(3); // nada evaluable: una sonda que no comparó nada NO confirma nada
  }
  const filas = evaluarAserciones(aserciones, movimientosPorEstado(db));
  const res = resumirSaldos(filas);
  console.log(`verificar saldos: ${aserciones.length} aserción(es) · ${res.cuadran} cuadran · ${res.rotas} rotas · ${res.noEvaluables} no-evaluables`);
  console.log("  (E1 interna · E2 encadenada · E3 entre-documentos; no-evaluable NO es verde)");
  for (const l of lineasSaldos(filas, res, { montos: !!args.montos })) console.log(l);
  if (res.exit === 4) console.log("\n  ✗ hay aserciones ROTAS: una edición, reingesta o bug rompió el pasado. Investiga CUÁL mes de CUÁL cuenta.");
  else if (res.exit === 3) console.log("\n  nada evaluable: hay aserciones pero ninguna ecuación tuvo datos para comparar.");
  else console.log("\n  ✓ el pasado con datos suficientes cuadra.");
  // SPEC-F1§C2: saldos INFORMA qué meses son congelables (verde + no congelado); jamás congela.
  const congelables = mesesCongelables(aserciones, movimientosPorEstado(db), (i, p) => mesCongelado(db, i, p));
  if (congelables.length) {
    console.log(`\n  congelables (verde y sin candado): ${congelables.map((c) => `${c.institucion} ${c.periodo}`).join(" · ")}`);
    console.log("    para candar uno: node scripts/verificar.mjs congelar --institucion <I> --periodo <P> [--motivo \"…\"]");
  }
  if (!args.montos) console.log("  (leak-safe: instituciones, periodos y direcciones; los montos con --montos)");
  process.exit(res.exit);
}

if (cmd === "marcar") {
  const fecha = args.fecha || hoyLocal();
  const v = { entidad: args.entidad, etiqueta: args.etiqueta, campo: args.campo, fuente: args.fuente, fecha };
  const val = validarMarcado(v);
  if (!val.ok) {
    console.error(`verificar: RECHAZADO — [${val.errores.join(",")}]`);
    console.error(`  entidades: ${Object.keys(CAMPOS).join(", ")}`);
    console.error(`  campos de tarjeta: ${Object.keys(CAMPOS.tarjeta).join(", ")}`);
    console.error(`  campos de prestamo: ${Object.keys(CAMPOS.prestamo).join(", ")}`);
    console.error(`  fuentes: ${[...FUENTES].join(", ")}`);   // derivadas: una lista a mano miente en cuanto se agrega una fuente
    process.exit(1);
  }
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, "verificar"), migrate(db, MIGRATIONS);
  // NO SE CERTIFICA UN CAMPO VACÍO. `marcar-lote` tenía este guard desde siempre —"una
  // verificación que verifica la nada es peor que no tenerla, porque después nadie vuelve a
  // mirar ese campo"— y `marcar` a secas NO lo tenía: un solo comando podía sellar un hueco.
  // Importa más desde que `ops/verificar.sh` atestigua por acá: el camino que existe para no
  // re-teclear un valor correcto no puede ser el que sella un valor ausente.
  const fila = filaDeEntidad(db, v.entidad, v.etiqueta);
  const sinValor = fila == null ? "entidad-inexistente" : motivoSinValor(v.entidad, v.campo, fila);
  if (sinValor) {
    console.error(`verificar: RECHAZADO — [${sinValor}] ${v.entidad}/${v.etiqueta}.${v.campo} (nada se escribió)`);
    console.error(`  ${ARREGLO_SIN_ATESTIGUAR[sinValor] ?? "no hay una fila con esa etiqueta en el modelo."}`);
    process.exit(1);
  }
  // I5 (recibo 0400): un dato que se resuelve entre fuentes no recibe un sello suelto; atestiguarlo
  // es una OBSERVACIÓN del mismo valor, y el ✓ lo decide su resolución (un papel más viejo que el
  // vigente queda como historia; uno que contradice una respuesta abre la diferencia).
  if (esCampoMigrado(v.entidad, v.campo)) {
    const autor = autorDeEscritura({ acto: "verificar marcar" });
    const r = atestiguarDato(db, { ...v, nota: args.nota ?? null, autor: `${autor.quien}:${autor.dispositivo}`, capturado_en: new Date().toISOString() });
    if (!r.ok) { console.error(`verificar: RECHAZADO — [${r.motivo}] ${v.entidad}/${v.etiqueta}.${v.campo} (nada se escribió)`); process.exit(1); }
    console.log(`verificar: ATESTIGUADO — ${v.entidad}/${v.etiqueta}.${v.campo} (fuente: ${v.fuente}, ${fecha}) → ${NOMBRES_DE_ESTADO[r.estado]}`);
    process.exit(0);
  }
  marcarVerificacion(db, { ...v, verificado_en: fecha, nota: args.nota ?? null });
  console.log(`verificar: MARCADO — ${v.entidad}/${v.etiqueta}.${v.campo} = verificado (fuente: ${v.fuente}, ${fecha})`);
  console.log("  (se registró QUIÉN lo confirma y CUÁNDO; el valor en sí nunca pasa por acá)");
  process.exit(0);
}

if (cmd === "desmarcar") {
  // Deshacer una verificación puesta por error. Sin esto, un sello equivocado es permanente.
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, "verificar"), migrate(db, MIGRATIONS);
  // I5: el ✓ de un dato que se resuelve entre fuentes es salida de su resolución; quitarlo a mano
  // lo reviviría la siguiente re-proyección. Se dice y no se toca (la diferencia se resuelve en la ficha).
  const resueltos = datosDeResolucion(db).porAlcance;
  const pedidos = args.campo ? [args.campo] : Object.keys(CAMPOS[args.entidad] || {});
  const entreFuentes = (c) => esCampoMigrado(args.entidad, c) && resueltos.has(claveDeAlcance(args.entidad, args.etiqueta, c));
  for (const c of pedidos.filter(entreFuentes)) console.log(`  · ${c}: se resuelve entre fuentes — no se desmarca a mano (usa la ficha)`);
  const campos = pedidos.filter((c) => !entreFuentes(c));
  let n = 0;
  for (const c of campos) n += borrarVerificacion(db, { entidad: args.entidad, etiqueta: args.etiqueta, campo: c }) ? 1 : 0;
  console.log(`verificar: DESMARCADO — ${args.entidad}/${args.etiqueta} · ${n} campo(s) vuelven a NO verificado`);
  process.exit(0);
}

if (cmd === "marcar-lote") {
  // Marca UN campo en TODAS las entidades de un tipo. Existe porque la confirmación real
  // suele ser por campo ("los saldos sí son reales"), no tarjeta por tarjeta.
  const fecha = args.fecha || hoyLocal();
  const base = { entidad: args.entidad, etiqueta: "_", campo: args.campo, fuente: args.fuente, fecha };
  const val = validarMarcado(base);
  if (!val.ok) { console.error(`verificar: RECHAZADO — [${val.errores.join(",")}]`); process.exit(1); }
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, "verificar"), migrate(db, MIGRATIONS);
  const filas = args.entidad === "tarjeta" ? leerTarjetas(db) : leerPrestamos(db);
  // GUARDA: no se puede verificar un campo VACÍO. Marcar en lote sin este chequeo pone
  // el sello sobre registros a medio llenar — una verificación que verifica la nada es
  // peor que no tenerla, porque después nadie vuelve a mirar ese campo.
  //
  // La regla vive en `motivoSinValor` (verificacion.mjs) y ya no acá: este bloque llevaba su
  // PROPIA copia del mapa campo→columna, con los mismos siete pares escritos a mano. Dos mapas
  // del mismo hecho son un campo nuevo cubierto de un lado y mudo del otro — y del lado mudo
  // `f[undefined]` es `undefined`, así que el guard habría gritado "campo-vacio" sobre datos
  // buenos, o peor, callado sobre los malos. Es también la misma regla que ahora usan `marcar`
  // y el camino de atestiguar, que es lo que hace que las tres puertas no puedan divergir.
  const col = columnaDeCampo(args.entidad, args.campo);
  const vacio = (f) => motivoSinValor(args.entidad, args.campo, f);
  // MOSTRAR ANTES DE CERTIFICAR.
  // La versión anterior marcaba en silencio: un solo comando ponía el sello de máxima
  // confianza sobre N entidades que nadie había mirado, y encima el tablero pasaba a
  // CONFIABLE. Un lote a ciegas es peor que no tener la herramienta, porque parece
  // diligencia. Acá los valores se imprimen y hay que confirmarlos.
  const candidatas = filas.filter((f) => !vacio(f));
  const saltadas = filas.filter((f) => vacio(f)).map((f) => ({ etiqueta: f.etiqueta, motivo: vacio(f) }));
  if (candidatas.length === 0) {
    console.log(`verificar: nada que marcar — ningún ${args.entidad} tiene '${args.campo}' con valor.`);
    process.exit(0);
  }
  console.log(`verificar: vas a CERTIFICAR '${args.campo}' en ${candidatas.length} ${args.entidad}(s), fuente=${args.fuente}.\n`);
  console.log(`${"entidad".padEnd(22)}${args.campo}`);
  for (const f of candidatas) console.log(`  ${String(f.etiqueta).slice(0, 19).padEnd(20)}${String(f[col])}`);
  console.log("\nCertificar significa afirmar que CADA uno de esos valores es correcto.");
  console.log("Si no los comparaste contra la fuente, responde n y revísalos primero.");
  if (!_in.isTTY) {
    console.error("\nverificar: ABORTA — [sin-terminal] el lote exige confirmación interactiva.");
    process.exit(1);
  }
  const rl = createInterface({ input: _in, output: _out });
  const ok = (await rl.question(`\n¿confirmas los ${candidatas.length} valores? [s/N]: `)).trim().toLowerCase();
  rl.close();
  if (ok !== "s" && ok !== "si" && ok !== "sí") {
    console.log("verificar: cancelado. No se marcó nada.");
    process.exit(0);
  }

  let n = 0;
  const autorLote = autorDeEscritura({ acto: "verificar marcar-lote" });
  for (const f of candidatas) {
    if (esCampoMigrado(args.entidad, args.campo)) {
      atestiguarDato(db, { entidad: args.entidad, etiqueta: f.etiqueta, campo: args.campo, fuente: args.fuente, fecha, nota: args.nota ?? null,
        autor: `${autorLote.quien}:${autorLote.dispositivo}`, capturado_en: new Date().toISOString() });
    } else marcarVerificacion(db, { entidad: args.entidad, etiqueta: f.etiqueta, campo: args.campo, fuente: args.fuente, verificado_en: fecha, nota: args.nota ?? null });
    n++;
  }
  console.log(`verificar: MARCADO EN LOTE — ${n} ${args.entidad}(s) · campo=${args.campo} · fuente=${args.fuente} · ${fecha}`);
  for (const x of saltadas) console.log(`  · SALTADA ${x.etiqueta} [${x.motivo}] — no se verifica un campo vacío; completa el valor primero`);
  process.exit(0);
}

/**
 * El estado de verificación de TODAS las entidades verificables. SÓLO LECTURA: abre el ledger
 * sin migrar y sin exigir escritura segura. Lo comparten `listar` y `plan-item`, que tienen que
 * ver exactamente la misma lista o el número que imprime uno apuntaría a otro campo en el otro.
 */
function abrirEstados() {
  const db = abrirLedgerLectura(dbPath);
  if (!tablaExiste(db, "tarjeta")) {
    console.error("verificar: el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo).");
    process.exit(2);
  }
  const idx = indexar(leerVerificaciones(db));
  // SPEC-F1§B3 + SPEC-PL§E3: las siete entidades verificables, mismo formato (heredan de
  // CAMPOS, sin rama nueva). `ingreso`/`prestacion` cuentan sólo sus campos PRESENTES
  // (CAMPOS_SOLO_SI_PRESENTES): la modalidad decide cuál de los dos montos existe.
  const porEntidad = {
    tarjeta: estadoDeEntidad("tarjeta", leerTarjetas(db), idx, HOY),
    prestamo: estadoDeEntidad("prestamo", leerPrestamos(db), idx, HOY),
    cuenta: estadoDeEntidad("cuenta", leerCuentas(db), idx, HOY),
    gasto_fijo: estadoDeEntidad("gasto_fijo", leerGastosFijos(db), idx, HOY),
    evento: estadoDeEntidad("evento", leerEventos(db), idx, HOY),
    ingreso: estadoDeEntidad("ingreso", leerIngresos(db), idx, HOY),
    prestacion: estadoDeEntidad("prestacion", leerPrestaciones(db), idx, HOY),
  };
  const todos = [
    ...porEntidad.tarjeta, ...porEntidad.prestamo, ...porEntidad.cuenta, ...porEntidad.gasto_fijo,
    ...porEntidad.evento, ...porEntidad.ingreso, ...porEntidad.prestacion,
  ];
  return { db, porEntidad, todos };
}

if (cmd === "plan-item") {
  // El RESOLUTOR de `ops/verificar.sh`: traduce el número corto que el plan imprime al campo
  // que le toca. Existe para que el guion de ops no reimplemente la numeración — dos listas
  // que se calculan aparte se desalinean, y desalineadas escriben en el campo equivocado.
  //
  // Salida: UNA línea separada por TABs, para que `sh` la parta sin romper una etiqueta con
  // espacios. Campos: via, entidad, etiqueta, campo, fuentes(csv), subcomando, institucion,
  // bandera, acompañante(bandera), acompañante(pregunta), rastro de la MARCA, rastro del
  // CONTADOR, … y (16) si un campo señalable admite también teclearse. El CAMPO y la BANDERA viajan por separado y NO son lo mismo: `dia_pago` se
  // escribe con `--dia-pago`, y la lista blanca de `onboarding-mantenimiento` rechaza
  // `--dia_pago` (exit 2). El campo es lo que se muestra y lo que entiende `señalar`.
  const { db, todos } = abrirEstados();
  const slot = slotPorNumero(todos, args.n);
  if (!slot) {
    console.error(`verificar plan-item: RECHAZADO — [numero-fuera-de-lista] '${args.n ?? ""}'`);
    console.error("  corre 'node scripts/verificar.mjs listar --plan' para ver los números vigentes.");
    process.exit(2);
  }
  if (!slot.hueco) {
    console.error(`verificar plan-item: RECHAZADO — [ya-verificado] ${slot.entidad}/${slot.etiqueta}.${slot.campo}`);
    console.error("  ese campo no es un hueco: re-escribirlo borraría una marca buena. Si quieres rehacerlo,");
    console.error("  desmárcalo primero (verificar desmarcar --entidad … --etiqueta … --campo …).");
    process.exit(1);
  }
  const fuentes = fuentesDeCampo(slot.entidad, slot.campo);
  // La institución es la BOLSA de la regla de `señalar` (y la carpeta del estado). La tienen
  // la tarjeta y la cuenta —las dos entidades que `señalar` sabe leer de un PDF—; sin ella el
  // guion pregunta en vez de adivinar.
  const inst = slot.entidad === "tarjeta"
    ? (leerTarjetas(db).find((t) => t.etiqueta === slot.etiqueta)?.institucion || "")
    : slot.entidad === "cuenta"
      ? (leerCuentas(db).find((c) => c.etiqueta === slot.etiqueta)?.institucion || "")
      : "";
  // TRES caminos, no dos: `atestiguar` es el hueco cuyo valor YA está en el modelo y sólo
  // espera que se declare de dónde salió. `ops/verificar.sh` lo distingue por acá, y es lo
  // que evita que pedirle procedencia a un número correcto obligue a re-escribirlo.
  const via = viaDeSlot(slot);
  // Una etiqueta con TAB o salto de línea partiría la línea que `sh` va a leer y el guion
  // terminaría escribiendo en otro campo. Se RECHAZA en vez de emitir algo ambiguo.
  if (/[\t\r\n]/.test(String(slot.etiqueta))) {
    console.error(`verificar plan-item: RECHAZADO — [etiqueta-con-separador] ${slot.entidad}.${slot.campo}`);
    console.error("  esa etiqueta tiene un TAB o un salto de línea: renómbrala antes de usar el plan corto.");
    process.exit(1);
  }
  // EL ACOMPAÑANTE (SPEC-finanzas§CAT): hay campos que no se pueden escribir solos. El plan
  // lo DICE y el guion pregunta; la regla no se reescribe en shell. Columnas 9 y 10: la
  // bandera del acompañante y la pregunta que lo pide.
  const comp = acompananteDeCampo(slot.entidad, slot.campo);
  // LOS DOS RASTROS DEL HUECO (columnas 11 y 12) — SÉPTIMA superficie de estas dos frases.
  //
  // `ops/verificar.sh` imprime `hueco N: <entidad> / <etiqueta>` y `campo: <campo>` y nada más,
  // y después su sección B ATESTIGUA: muestra el valor guardado y escribe SÓLO la marca sobre
  // él. O sea que es la ÚLTIMA página antes de escribir, y la única que faltaba de las siete —
  // el hueco que el recibo 0196 declaró SIN MEDIR. Medido acá con dos `prestamo.plazo` de 36
  // marcados hace 12 y hace 64 meses (uno AGOTADO): los dos bloques del guion salían IDÉNTICOS
  // salvo el ordinal y la etiqueta, ninguno decía de cuándo era su marca, y los dos ofrecían el
  // mismo «¿ese valor es correcto TAL COMO ESTÁ?».
  //
  // ACÁ NO SE REDACTA NADA: las escribe `rastrosDeHuecos` con `rastroDeMarca`/`rastroDeContador`,
  // las MISMAS del plan, de `listar` y de las dos pantallas. Se le pasa este SOLO slot: la llave
  // es `claveDeHueco`, la identidad, no el ordinal.
  //
  // VAN AL FINAL, y es la decisión: las diez columnas que deciden la ESCRITURA quedan antes, así
  // que ni un separador inesperado acá puede correrlas de lugar. A diferencia de la `etiqueta`
  // —texto libre del capitán, y por eso arriba se RECHAZA— estas dos se componen de vocabulario
  // CERRADO (`FUENTES`, los motivos de `GLOSA_DE_CONTADOR`) más fechas y números, que no pueden
  // llevar un TAB; hay un test que lo mide sobre todos sus estados en vez de suponerlo.
  const rastro = rastrosDeHuecos([slot], todos)[claveDeHueco(slot)] ?? {};
  // Ningún campo sale vacío ('-' = no aplica): un campo vacío se colapsaría al partir la
  // línea y correría todos los de la derecha un lugar.
  process.stdout.write([
    via, slot.entidad, slot.etiqueta, slot.campo,
    (fuentes || []).join(",") || "-", SUBCOMANDO[slot.entidad] || "-", inst || "-",
    banderaDeCampo(slot.campo),
    comp ? comp.bandera : "-",
    comp ? comp.pregunta : "-",
    rastro.marca || "-",
    rastro.contador || "-",
    // COLUMNA 13 — QUÉ HAY GUARDADO cuando lo que hay no sirve (recibo 0199). Misma familia y
    // mismo argumento que las dos de arriba, y el más agudo de los tres: el carril de TECLEAR de
    // este guion pide el valor diciendo que el modelo no lo tiene, y de un `limite` en CERO eso
    // es falso — tanto que si el capitán teclea el cero que ya está, `verificar marcar` lo
    // rechaza `[limite-en-cero]` y le dice que lo teclee. También va al final, por lo mismo.
    rastro.sin_valor || "-",
    // COLUMNA 14 — PARA QUÉ SIRVE ESTE CAMPO (recibo 0203). La frase de `CAMPOS`, escrita por
    // `sostenDeCampo` dentro de `rastrosDeHuecos`: este guion es la ÚLTIMA pantalla antes de
    // escribir y no decía una palabra de por qué importa el campo que está por sellar, mientras
    // las dos pantallas la ponen en cada renglón. También al final, por el mismo motivo: las
    // trece columnas que deciden la ESCRITURA quedan antes de las cuatro de display.
    rastro.porque || "-",
    // COLUMNA 15 — ESTE CAMPO NO SE PUEDE ESCRIBIR SOLO (recibo 0204). Las columnas 9 y 10 la
    // llevan desde siempre y este guion las lee… en su carril de TECLEAR, que para el ÚNICO
    // campo que hoy tiene acompañante (`tarjeta.cat`) es INALCANZABLE: `viaDeSlot` devuelve
    // `señalar` para todo campo señalable antes de mirar `presente`. O sea que la rama que
    // efectivamente corre entregaba el proceso a `senalar-ocr.sh` sin nombrarlo, y `señalar.mjs`
    // pregunta el supuesto DESPUÉS del OCR y de elegir el candidato. La frase la escribe
    // `rastroDeAcompanante` dentro de `rastrosDeHuecos`; acá también va al final.
    rastro.acompanante || "-",
    // COLUMNA 16 — ESTE CAMPO SEÑALABLE ADMITE TAMBIÉN TECLEARSE (PR 2b, D3). `teclear` = el guion
    // ofrece por stdin «señalar o teclear leyéndolo del estado»; '-' = no (todos los demás). Quién
    // lo admite lo declara `campos-senalables.mjs` (`admiteTeclear`), no el guion: un `if` sobre
    // el nombre del campo en shell sería la regla escrita por segunda vez. Al final, como las
    // anteriores: las columnas que deciden la escritura no se corren.
    via === "señalar" && admiteTeclear(slot.entidad, slot.campo) ? "teclear" : "-",
  ].join("\t") + "\n");
  process.exit(0);
}

if (cmd === "mostrar-valor") {
  // EL VALOR, EN LA PANTALLA DEL CAPITÁN Y EN NINGÚN OTRO LADO.
  //
  // Es lo que hace posible atestiguar sin re-teclear: para confirmar que un número guardado es
  // correcto hay que VERLO. Mostrárselo es legítimo —el dato es suyo y la terminal es suya—,
  // pero el texto tiene UNA salida legal. Por eso NO se escribe con `console.log`: se abre
  // `/dev/tty` y se escribe ahí directo. `> archivo`, `2>&1`, `| tee`, un log o un mensaje de
  // estado capturan stdout/stderr y NO capturan el tty, así que el valor no puede seguirlos.
  //
  // SIN TERMINAL SE NIEGA (exit 3, nada escrito). Un fallback a stdout sería exactamente el
  // agujero: la primera vez que alguien corra esto desde un cron o con la salida redirigida,
  // el monto quedaría en un archivo. Y confirmar un valor que no se pudo ver no es confirmar.
  const { db, todos } = abrirEstados();
  const slot = slotPorNumero(todos, args.n);
  if (!slot) {
    console.error(`verificar mostrar-valor: RECHAZADO — [numero-fuera-de-lista] '${args.n ?? ""}'`);
    process.exit(2);
  }
  if (!slot.hueco) {
    console.error(`verificar mostrar-valor: RECHAZADO — [ya-verificado] ${slot.entidad}/${slot.etiqueta}.${slot.campo}`);
    process.exit(1);
  }
  const fila = filaDeEntidad(db, slot.entidad, slot.etiqueta);
  const t = fila == null ? { ok: false, motivo: "entidad-inexistente" } : textoDeValor(slot.entidad, slot.campo, fila);
  if (!t.ok) {
    // El motivo es una CATEGORÍA, no el valor: se puede decir en voz alta sin filtrar nada.
    console.error(`verificar mostrar-valor: RECHAZADO — [${t.motivo}] ${slot.entidad}/${slot.etiqueta}.${slot.campo}`);
    console.error(`  ${ARREGLO_SIN_ATESTIGUAR[t.motivo] ?? "no hay un valor que mostrar."}`);
    process.exit(1);
  }
  // Sin segundo argumento: la pantalla es `/dev/tty` y nada más. Pasarle otro destino desde
  // acá sería abrir la fuga desde adentro (el parámetro existe sólo para que el test pueda
  // medir que el texto va a la pantalla y NO a los chorros capturables).
  const escrito = escribirEnPantalla(t.texto);
  if (!escrito.ok) {
    console.error(`verificar mostrar-valor: ABORTA — [${escrito.motivo}] no hay pantalla donde mostrar el valor.`);
    console.error("  el valor NO se escribe por stdout: sería justo la fuga que este subcomando existe para evitar.");
    process.exit(3);
  }
  process.exit(0);
}

if (cmd !== "listar") { console.error(`verificar: subcomando desconocido '${cmd}' (listar | saldos | congelar | descongelar | marcar | marcar-lote | desmarcar | plan-item | mostrar-valor)`); process.exit(2); }

// --- listar: SÓLO LECTURA, no migra ---
const { db, porEntidad: estados, todos } = abrirEstados();
const r = resumen(todos);
const retiradas = [
  ...leerRetiradas(db, "tarjeta").map((x) => ({ ...x, entidad: "tarjeta" })),
  ...leerRetiradas(db, "prestamo").map((x) => ({ ...x, entidad: "prestamo" })),
];

// --json: LO MISMO, en crudo. Es la puerta de máquina de este comando — lo que hace posible
// ponerle una pantalla a este motor sin que la pantalla vuelva a calcular nada. La lógica no
// vive acá: `estadoEstructurado` COMPONE las funciones que la terminal ya usa, así que las dos
// superficies no pueden discrepar sobre si un campo está vencido.
//
// SALE SOLO POR STDOUT Y SIN UNA LÍNEA MÁS: cualquier saludo humano rompería el `JSON.parse`
// del que lo lee. Y sigue sin llevar un valor del modelo: el objeto está hecho de categorías,
// fechas de marca y conteos, exactamente lo mismo que la terminal ya imprime en voz alta.
if (args.json) {
  // `--json --plan` NO se resuelve por precedencia silenciosa: el plan YA viaja dentro del
  // JSON, así que pedir los dos es pedir dos formatos a la vez. Se rechaza nombrado en vez de
  // entregar uno de los dos y dejar creyendo que se pidió el otro.
  if (args.plan) {
    console.error("verificar listar: RECHAZADO — [json-y-plan] el JSON ya contiene el plan (clave `plan`).");
    console.error("  pide uno de los dos: --json para una máquina, --plan para tu terminal.");
    process.exit(2);
  }
  process.stdout.write(JSON.stringify(
    estadoEstructurado({ porEntidad: estados, todos, retiradas, hoy: HOY }), null, 2) + "\n");
  process.exit(0);
}

console.log(`verificar: ${r.verificados}/${r.total} campos verificados (${r.pct.toFixed(0)}%)`);
if (retiradas.length) {
  // El retiro se DECLARA. Una entidad que desaparece en silencio del tablero es un
  // escondite; una que se anuncia como retirada es una decisión.
  //
  // Y SE DECLARA ENTERO (recibo 0184): hasta el 2026-09-21 este renglón pegaba las etiquetas con
  // comas, así que una `tarjeta` y un `prestamo` llamados los dos «Santander» salían
  // «Santander, Santander» — el defecto de identidad del 0180 en la única línea que explica por
  // qué el denominador de la confianza encogió. La frase la escribe `rastroDeRetirada`, la MISMA
  // que dibuja la pantalla.
  console.log(`retiradas (fuera de los tableros, no borradas): ${retiradas.length}`);
  for (const x of retiradas) console.log(`  ${rastroDeRetirada(x)}`);
}
console.log("✓ verificado · ~ SÓLO DECLARADO (lo dijiste tú, nadie lo confirmó) · ⏰ VENCIDO · · nunca verificado");
console.log("un campo sin registro = NO verificado. La ausencia es el default inseguro, a propósito.");
if (r.vencidos) console.log(`⏰ ${r.vencidos} campo(s) vencidos: un saldo confirmado hace más de un ciclo ya no es el saldo.`);
// DE QUÉ CLASE ES TODO LO QUE FALTA, no sólo lo vencido. El renglón de arriba nombra UNA de las
// tres clases negativas y se conserva palabra por palabra; lo que faltaba es el resto —
// `r.declarados` se computa desde siempre y no lo imprimía nadie. La frase la escribe
// `desgloseDeResumen`, la MISMA que dibujan las dos pantallas, y sale de `por_motivo`: restar
// los dos conteos daría un número NEGATIVO, porque se superponen (ver `resumen`).
{
  const clases = desgloseDeResumen(r);
  if (clases) console.log(clases);
}
console.log("");

for (const e of todos) {
  // El glifo sale de `SIMBOLO_DE_ESTADO`, no de una cascada escrita acá: la terminal y la
  // pantalla tienen que decir lo mismo del mismo campo, y dos cascadas se separan.
  const marcas = e.campos.map((c) => `${c.campo}${SIMBOLO_DE_ESTADO[estadoDeCampo(c)]}`).join(" ");
  console.log(`  ${e.etiqueta.slice(0, 18).padEnd(19)}${e.entidad.padEnd(10)}${marcas}`);
  // LAS TRES FRASES QUE EL GLIFO NO PUEDE DECIR, en el MISMO orden que las dos pantallas
  // (marca → contador → lo que hay guardado). Las escriben `rastroDeMarcaDeCampo`,
  // `rastroDeContador` y `rastroDeSinValor`, las MISMAS de las pantallas y del plan, y las tres
  // leen sólo CATEGORÍAS, fechas y conteos: este script sigue sin leer un solo valor.
  for (const c of e.campos) {
    // EL GLIFO AFIRMA UNA MARCA Y NO DECÍA DE CUÁNDO ERA. `⏰` significa literalmente «hubo
    // marca y ya caducó» y `~` «alguien lo dijo»: los dos la AFIRMAN. MEDIDO sobre dos
    // `tarjeta.saldo` marcados con 630 días de diferencia, los dos bloques de esta lista salían
    // BYTE A BYTE iguales quitando la etiqueta, y `marcado el` aparecía CERO veces en la salida
    // entera — mientras el plan, las dos pantallas y `ops/verificar.sh` la imprimen para esos
    // mismos campos desde los recibos 0182/0183/0196/0197. La frase la escribe
    // `rastroDeMarcaDeCampo`, que compone `rastroDeMarca` —la MISMA de las otras superficies—,
    // y con ella viaja el ORIGEN, que hasta hoy esta lista pedía por separado.
    //
    // Indentado CORTO a propósito: su terminal mide ~56 columnas y alinear bajo la columna de
    // marcas le regalaría 29 de ellas al margen justo en el renglón más largo de la página.
    const mk = rastroDeMarcaDeCampo(c);
    if (mk) console.log(`      ${c.campo}: ${mk}`);
    // UN CAMPO CONTADOR DECRECE SOLO: dos `prestamo.plazo` de 36 meses marcados hace 12 y hace
    // 52 imprimían los dos `plazo✓` mientras el contador del segundo dice AGOTADO.
    const cont = rastroDeContador(c);
    if (cont) console.log(`      ${c.campo}: ${cont}`);
    // NI EL GLIFO NI EL CARRIL DICEN QUE EL MODELO SÍ TIENE ALGO ACÁ: un `limite` en CERO y uno
    // en NULL salían los dos `limite·`, y el plan mandaba a los dos a «TECLEANDO EL VALOR (el
    // modelo todavía no lo tiene)», que del primero es falso. La frase la escribe
    // `rastroDeSinValor`, la MISMA de las dos pantallas y del plan, y lee sólo la CATEGORÍA.
    const sv = rastroDeSinValor(c);
    if (sv) console.log(`      ${c.campo}: ${sv}`);
  }
}

console.log("\n¿en qué puedo confiar hoy?");
// SIN DATOS NO ES CONFIABLE, y la distinción vive en `estadoDeConfianza`, no acá: `confiable`
// es `faltan.length === 0`, así que una salida cuyas entidades no existen salía CONFIABLE por
// vacuidad — con UN gasto fijo en el ledger, diez de los once tableros decían eso. La pantalla
// dibuja el MISMO veredicto desde la MISMA función.
let sinDatos = 0;
for (const nombre of Object.keys(DEPENDENCIAS)) {
  const c = confianzaDeSalida(nombre, estados);
  const e = estadoDeConfianza(c);
  if (e === "sin-datos") sinDatos++;
  const dicho = e === "confiable" ? "CONFIABLE"
    : e === "sin-datos" ? "SIN DATOS — no hay ni un campo que medir"
    : `NO — faltan ${c.n_faltan} campo(s)`;
  console.log(`  ${nombre.padEnd(32)}${dicho}`);
  // DE QUÉ CLASE SON ESOS FALTANTES. `faltan N` colapsa `vencido`, `sólo declarado` y `nunca
  // verificado` —los tres que el glifo de arriba sí distingue campo por campo—, así que un
  // tablero que CADUCÓ y uno que nadie miró nunca imprimían el mismo renglón. La frase la
  // escribe `rastroDeFaltantes`, la MISMA que dibuja la pantalla. Indentado CORTO: su terminal
  // mide ~56 columnas y el renglón de arriba ya gasta 54.
  const clases = rastroDeFaltantes(c);
  if (clases) console.log(`      de ellos: ${clases}`);
}
if (sinDatos) {
  console.log(`  ⊘ ${sinDatos} salida(s) SIN DATOS: no es un visto bueno, es que el ledger no tiene todavía las entidades que necesitan.`);
}

// --plan: un hueco, UNA línea corta. La forma anterior imprimía la invocación entera de
// `onboarding-mantenimiento` (125–188 caracteres, medido): en una terminal de ~56 columnas
// eso se pega partido y zsh corre DOS comandos, el primero truncado. Y proponía
// `--fuente estado-de-cuenta` para todo, incluidos campos que ningún estado puede
// confirmar. Las dos razones por las que los huecos llevaban meses abiertos.
if (args.plan) {
  const plan = planDeHuecos(todos);
  // GUARD: el instrumento NO entrega una línea que no entra en la terminal. Una línea larga
  // acá sólo puede venir de una edición del código (el largo no depende de los datos: la
  // etiqueta no viaja en la línea corta), así que negarse es barato y ruidoso.
  const largas = lineasQueExceden(comandosDePlan(plan), LIMITE_COLUMNAS);
  if (largas.length) {
    console.error(`\nverificar --plan: ABORTA — [linea-mas-larga-que-la-terminal] ${largas.length} línea(s) > ${LIMITE_COLUMNAS} columnas`);
    for (const l of largas) console.error(`  ${l.largo}  ${l.linea}`);
    console.error("  Un comando que se parte al pegarse corre truncado y hace otra cosa. No se imprime.");
    process.exit(2);
  }
  console.log("");
  // DE CUÁNDO ES LA MARCA QUE EL `[motivo]` AFIRMA, y de qué CLASE es el campo. `vencido` y
  // `solo-declarado` dicen que existe una marca y el bloque se la callaba: dos `vencido` de siete
  // semanas y de veinte meses salían byte a byte iguales, los dos ofreciendo el mismo comando —y
  // la sección B ATESTIGUA, o sea escribe SÓLO la marca sobre el valor guardado. Las frases las
  // escribe `rastrosDeHuecos` con `rastroDeMarca`/`rastroDeContador`, las MISMAS de las pantallas.
  const rastros = rastrosDeHuecos(plan.huecos, todos);
  // Los documentos registrados que nadie leyó todavía (SPEC-finanzas§documentos-2): la sección D.
  const sinLeer = documentosSinLeer(leerDocumentos(db), leerVerificaciones(db));
  for (const l of lineasPlan(plan, { rastros, documentosSinLeer: sinLeer })) console.log(l);
  process.exit(0);
}

if (r.faltantes.length) {
  // Acá había un ejemplo con `--fuente estado-de-cuenta` fijo, calculado sobre el PRIMER
  // faltante fuera cual fuera: para el deadline de un evento proponía sellarlo con un
  // documento bancario que no lo confirma. El plan sabe qué fuente puede confirmar cada
  // campo y entrega líneas que entran en la terminal; el ejemplo falso se va.
  console.log(`\n${r.faltantes.length} hueco(s). Para verlos con su comando corto y su fuente honesta:`);
  console.log("  node scripts/verificar.mjs listar --plan");
  console.log("\nqué sostiene cada campo:");
  for (const [ent, campos] of Object.entries(CAMPOS)) {
    for (const [c, porque] of Object.entries(campos)) console.log(`  ${(ent + "." + c).padEnd(20)}${porque}`);
  }
}
console.log("\n  (etiquetas, campos y fuentes; este script no lee un solo valor)");
process.exit(0);
