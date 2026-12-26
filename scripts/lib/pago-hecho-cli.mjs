// `onboarding-mantenimiento marcar-pago` and `retirar-pago`: the only write of `pago_hecho`
// (migration 0037). Lives apart so that `onboarding-mantenimiento.mjs` stays under its line cap
// (`tope-lineas`). The amount arrives on STDIN, never in argv; the output carries no amounts.

import { readFileSync, existsSync } from "node:fs";
import {
  openLedger, migrate, exigirEscrituraSegura, leerTarjetas, leerPrestamos, leerGastosFijos,
  leerPagosHechos, guardarPagoHecho, pagoHechoVivoIdentico, retirarPagoHecho, evidenciaDePagosHechos,
} from "./ledger.mjs";
import {
  erroresDePagoHecho, evaluarPagosHechos, montoDelModelo, GLOSA_DE_ERROR_DE_PAGO, GLOSA_DE_ESTADO, MOTIVOS_DE_RETIRO,
  MOTIVOS_DE_PAGO_HECHO,
} from "./pago-hecho.mjs";
import { leerModeloPagos } from "./pagos-disco.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";
import { hoyLocal } from "./fecha-local.mjs";

// SPEC-finanzas§pago-hecho — «YA LO PAGUÉ». La ÚNICA escritura de `pago_hecho` (migración 0037):
// la terminal (`sh ops/pagos.sh pague`) y la app local (acto `acciones/pagos-hechos.mjs`, por este
// CLI como hijo con `--json`) escriben por acá, así que la misma marca deja los MISMOS bytes.
//   · el MONTO llega por STDIN —jamás por argv: `--monto`/`--valor` se rechazan por su nombre— o,
//     con `--del-modelo`, es el que el modelo YA prevé para ese tipo (`montoDelModelo`): reteclear un
//     número que el modelo tiene es el dedazo que el carril de atestiguar existe para no cometer;
//   · la fuente es SIEMPRE `declarado` (no hay bandera para cambiarla);
//   · el ESTADO no se escribe: se DERIVA contra la evidencia, y se dice en el acto (una marca sobre
//     algo que un estado ya cubre nace resuelta: no resta nada).
// La salida no lleva montos. Con `--json`, UNA línea por stdout (el contrato hijo↔app).
/** Runs the subcommand and ENDS the process, as the block it was: `cmd` is `marcar-pago` or `retirar-pago`. */
export function ejecutarPagoHecho({ a, cmd, dbDefault, MIGRATIONS }) {
  const json = Boolean(a.json);
  const hoyReal = hoyLocal();
  const ARREGLO_PAGO = {
    "monto-por-argv": "el monto llega por STDIN (una línea, en pesos), nunca por argumento: así no queda en el historial. Usa sh ops/pagos.sh pague.",
    "fuente-no-aplica": "una marca de pago es SIEMPRE `declarado`: no hay fuente que elegir.",
    "del-modelo-sin-tipo": "--del-modelo sólo vale con un tipo que el modelo prevé: minimo o pngi (tarjeta), previsto (préstamo o gasto fijo).",
    "modelo-ilegible": "no se pudo armar el modelo de pagos para tomar el monto: tecléalo (tipo otro, o el mismo tipo sin --del-modelo).",
    "sin-ledger": "no hay ledger en esa ruta: una marca es de una deuda del modelo.",
    "entidad-desconocida": "--etiqueta tiene que ser una deuda VIVA del modelo (la lista va arriba).",
    "marca-duplicada": "ya hay una marca VIVA idéntica (misma deuda, fecha y monto): no se cuenta el pago dos veces.",
    "id-invalido": "--id <n>: el número de la marca (sh ops/pagos.sh pagos los lista).",
    "marca-inexistente": "no hay una marca con ese número.",
    "ya-retirada": "esa marca ya está retirada.",
    ...GLOSA_DE_ERROR_DE_PAGO,
    ...MOTIVOS_DE_PAGO_HECHO,
  };
  const fallar = (cats, extra = {}) => {
    if (json) console.log(JSON.stringify({ version: 1, ok: false, accion: cmd, motivo: cats[0], errores: cats, ...extra }));
    else {
      console.error(`onboarding-mantenimiento: RECHAZADO — [${cats.join(",")}] (leak-safe: categorías, nunca el monto; nada se escribió)`);
      for (const c of cats) if (ARREGLO_PAGO[c]) console.error(`  ${c}: ${ARREGLO_PAGO[c]}`);
    }
    process.exit(1);
  };
  if (a.monto != null || a.valor != null) fallar(["monto-por-argv"]);
  if (a.fuente != null) fallar(["fuente-no-aplica"]);
  const dbPath = a.db || dbDefault();
  if (!existsSync(dbPath)) fallar(["sin-ledger"]);

  if (cmd === "retirar-pago") {
    const id = /^\d+$/.test(String(a.id ?? "")) ? Number(a.id) : null;
    const errs = [];
    if (id == null) errs.push("id-invalido");
    if (!MOTIVOS_DE_RETIRO.includes(a.motivo)) errs.push("motivo-invalido");
    if (errs.length) fallar(errs);
    const db = openLedger(dbPath);
    exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
    const fila = leerPagosHechos(db).find((x) => x.id === id);
    if (!fila) fallar(["marca-inexistente"]);
    if (fila.retirado_en != null) fallar(["ya-retirada"]);
    retirarPagoHecho(db, { id, motivo: a.motivo, fecha: hoyReal });
    const despues = leerPagosHechos(db).find((x) => x.id === id);
    if (despues?.retirado_en !== hoyReal) fallar(["marca-inexistente"]);
    if (json) console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, id, entidad: fila.entidad, etiqueta: fila.etiqueta, fecha: fila.fecha, estado: "retirado", motivo: a.motivo, retirado_en: hoyReal }));
    else {
      console.log(`onboarding-mantenimiento: RETIRADA — marca #${id} · ${fila.entidad} ${fila.etiqueta} · pagada el ${fila.fecha} · motivo ${a.motivo}`);
      console.log(`  ${GLOSA_DE_ESTADO.retirado}.`);
    }
    process.exit(0);
  }

  // ── marcar-pago ──
  const delModelo = Boolean(a["del-modelo"]);
  let centavos;
  if (delModelo) {
    if (!["minimo", "pngi", "previsto"].includes(a.tipo)) fallar(["del-modelo-sin-tipo"]);
    // La FORMA se juzga antes de tocar el modelo: un tipo que no aplica a la entidad no es un monto
    // que falte, es otra pregunta (y se dice con su nombre).
    const forma = erroresDePagoHecho({ entidad: a.entidad, etiqueta: a.etiqueta ?? null, fecha: a.fecha ?? null, tipo: a.tipo, centavos: 1 }, { hoy: hoyReal });
    if (forma.length) fallar(forma);
    const leido = leerModeloPagos({ dbPath, raiz: null, hoy: hoyReal, quien: "onboarding-mantenimiento" });
    if (!leido.ok) fallar(["modelo-ilegible"]);
    const r = montoDelModelo(leido.modelo, { entidad: a.entidad, etiqueta: a.etiqueta, tipo: a.tipo });
    if (!r.ok) fallar([r.motivo === "entidad-desconocida" ? "entidad-desconocida" : "modelo-ilegible"], { motivo_del_modelo: r.motivo });
    centavos = r.centavos;
  } else {
    let entrada = "";
    try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
    const linea = (entrada.split(/\r?\n/)[0] ?? "").trim().replace(/^\$/, "").replace(/\s+/g, "");
    centavos = parseAmountToCentavos(linea) ?? NaN;
  }
  const marca = { entidad: a.entidad, etiqueta: a.etiqueta ?? null, fecha: a.fecha ?? null, centavos, tipo: a.tipo, declarado_en: hoyReal, traspaso_de: a["traspaso-de"] ?? null };
  const errores = erroresDePagoHecho(marca, { hoy: hoyReal });
  if (errores.length) fallar(errores);

  const db = openLedger(dbPath);
  exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, MIGRATIONS);
  // La etiqueta se resuelve contra las deudas VIVAS por el cotejo de identidad y se guarda con la
  // CANÓNICA del modelo: el índice único y los mapas de efecto cruzan por ella.
  const vivas = (marca.entidad === "tarjeta" ? leerTarjetas(db) : marca.entidad === "prestamo" ? leerPrestamos(db) : leerGastosFijos(db)).map((x) => x.etiqueta);
  const canonica = vivas.find((e) => e === marca.etiqueta) ?? vivas.find((e) => etiquetasEquivalentes(e, marca.etiqueta));
  if (!canonica) {
    if (!json) console.error(`  ${marca.entidad} vivas en el modelo: ${vivas.join(", ") || "(ninguna)"}`);
    fallar(["entidad-desconocida"]);
  }
  marca.etiqueta = canonica;
  // §pago-hecho-6: el préstamo de un traspaso es uno VIVO del modelo y se guarda con su etiqueta
  // canónica; uno que no existe no se adivina (bajaría la tarjeta sin subir ninguna deuda).
  if (marca.traspaso_de != null) {
    const prestamos = leerPrestamos(db).map((x) => x.etiqueta);
    const de = prestamos.find((e) => e === marca.traspaso_de) ?? prestamos.find((e) => etiquetasEquivalentes(e, marca.traspaso_de));
    if (!de) {
      if (!json) console.error(`  préstamos vivos en el modelo: ${prestamos.join(", ") || "(ninguno)"}`);
      fallar(["traspaso-sin-prestamo"]);
    }
    marca.traspaso_de = de;
  }
  const previa = pagoHechoVivoIdentico(db, marca);
  if (previa != null) fallar(["marca-duplicada"], { id: previa });
  const id = guardarPagoHecho(db, marca);
  // EL ESTADO, DERIVADO EN EL ACTO contra la evidencia que el ledger ya tiene (la misma función del
  // modelo): una marca sobre algo que un estado ya cubre nace resuelta, y se dice.
  const ev = evaluarPagosHechos({
    marcas: leerPagosHechos(db), tarjetas: leerTarjetas(db), evidencia: evidenciaDePagosHechos(db),
    prestamos: leerPrestamos(db), gastosFijos: leerGastosFijos(db),
  }).find((x) => x.id === id);
  if (!ev) fallar(["marca-inexistente"]);
  if (json) {
    console.log(JSON.stringify({
      version: 1, ok: true, accion: cmd, id, entidad: ev.entidad, etiqueta: ev.etiqueta, fecha: ev.fecha, tipo: ev.tipo,
      declarado_en: ev.declarado_en, del_modelo: delModelo, estado: ev.estado, por: ev.por, aplica: ev.aplica, alerta: ev.alerta, motivo: ev.motivo,
      traspaso_de: ev.traspaso_de ?? null,
    }));
  } else {
    const por = ev.por ? ` por ${ev.por}` : "";
    console.log(`onboarding-mantenimiento: MARCADO — pago #${id} · ${ev.entidad} ${ev.etiqueta} · el ${ev.fecha} · ${ev.tipo}${delModelo ? " (monto del modelo)" : ""}`);
    console.log(`  estado: ${ev.estado}${por} — ${ev.glosa}.`);
    if (ev.glosa_motivo) console.log(`  ${ev.motivo}: ${ev.glosa_motivo}.`);
    if (!ev.aplica) console.log("  no resta nada: el documento ya decide esa cifra (manda el documento).");
    if (ev.traspaso_de) console.log(`  por traspaso del préstamo ${ev.traspaso_de}: ${MOTIVOS_DE_PAGO_HECHO["por-traspaso"]}.`);
    console.log("  fuente: declarado (registra, no verifica; el monto vive sólo en el ledger, gitignored).");
  }
  process.exit(0);
}
