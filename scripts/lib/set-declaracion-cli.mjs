// `onboarding-mantenimiento set-declaracion`: la ÚNICA escritura de `declaracion` (SPEC-tablero§14-H,
// D2) y de los límites por categoría (SPEC-tablero§4, FC-Entry 056). Vive aparte para que
// `onboarding-mantenimiento.mjs` no crezca sobre su techo de líneas (`tope-lineas`). El monto llega
// por STDIN, jamás por argv; la salida no lleva montos.

import { readFileSync } from "node:fs";
import { openLedger, migrate, exigirEscrituraSegura, guardarDeclaracion, leerTarjetas } from "./ledger.mjs";
import { erroresDeDeclaracion, GLOSA_DE_ERROR as GLOSA_DE_DECLARACION, FORMA_DE_CLASE } from "./declaraciones.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { taxDeLimites, erroresDeRetiro, retirarLimiteCategoria, acuseDeRetiro, ARREGLO_DE_LIMITE } from "./limite-cli.mjs";

/** Ejecuta el comando y TERMINA el proceso (como el bloque que era): `cmd` es el nombre del subcomando. */
export function ejecutarSetDeclaracion({ a, cmd, json, acusarRechazo, dbDefault, migrations }) {
  const fallaDecl = (cats) => {
    if (json) acusarRechazo(cats);
    console.error(`onboarding-mantenimiento: RECHAZADO — [${cats.join(",")}] (leak-safe: categorías, nunca el monto)`);
    for (const c of cats) if (GLOSA_DE_DECLARACION[c] || ARREGLO_DECL[c]) console.error(`  ${c}: ${GLOSA_DE_DECLARACION[c] ?? ARREGLO_DECL[c]}`);
    process.exit(1);
  };
  const ARREGLO_DECL = {
    "monto-por-argv": "el monto de una declaración llega por STDIN (una línea, en pesos), nunca por argumento: así no queda en el historial. Usa sh ops/pagos.sh declarar.",
    "fuente-no-aplica": "una declaración es SIEMPRE `declarado`: no hay fuente que elegir (un documento que la mida vive en su propia tabla).",
    "sujeto-inexistente": "--sujeto tiene que ser la etiqueta de una tarjeta VIVA del modelo (onboarding-mantenimiento set-tarjeta).",
    ...ARREGLO_DE_LIMITE,
  };
  // El MISMO sujeto valida, se guarda y se retira: sin espacios alrededor.
  const sujeto = a.sujeto == null ? null : String(a.sujeto).trim();
  if (a.monto != null || a.valor != null) fallaDecl(["monto-por-argv"]);
  if (a.fuente != null) fallaDecl(["fuente-no-aplica"]);
  // Los límites se juzgan contra la taxonomía viva (SPEC-tablero§4); --retirar vuelve a la propuesta.
  const tax = a.clase === "limite-categoria" ? (taxDeLimites() ?? fallaDecl(["taxonomia-ilegible"])) : null;
  if (a.retirar) {
    // Un retiro es una palabra con fecha (FC-Entry 057): `--mes` (desde cuándo vuelve la propuesta)
    // y `--fecha` se juzgan como los de un alta, ANTES de abrir el libro.
    const retiro = { clase: a.clase, sujeto, mes: a.mes ?? null, declarado_en: a.fecha };
    const errores = erroresDeRetiro(retiro, { tax, hoy: hoyLocal() });
    if (errores.length) fallaDecl(errores);
    const dbPath = a.db || dbDefault, db = openLedger(dbPath);
    exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, migrations);
    const r = retirarLimiteCategoria(db, retiro);
    console.log(json ? JSON.stringify({ version: 1, ok: true, accion: cmd, clase: a.clase, sujeto, mes: retiro.mes, declarado_en: retiro.declarado_en, retirado: r.retirado }) : acuseDeRetiro(retiro, r));
    process.exit(0);
  }
  let entrada = "";
  try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
  const linea = (entrada.split(/\r?\n/)[0] ?? "").trim().replace(/^\$/, "").replace(/\s+/g, "");
  // La UNIDAD la decide la clase (migración 0033): un PORCENTAJE (el nivel de ajuste y los dos de
  // D-D) es un entero 0..100, con o sin `%`; todo lo demás es dinero en pesos. Por STDIN las dos:
  // un solo camino de entrada, y el guion que pregunta no tiene que saber cuál es cuál.
  const esPct = FORMA_DE_CLASE[a.clase]?.unidad === "pct";
  const pct = esPct && /^\d{1,3}%?$/.test(linea) ? Number(linea.replace("%", "")) : NaN;
  const centavos = esPct ? null : parseAmountToCentavos(linea);
  // El día LOCAL (el mismo de `date +%F` en el guion): con el UTC, una declaración hecha de
  // noche al este de Greenwich saldría «futura».
  const hoyReal = hoyLocal();
  const decl = esPct
    ? { clase: a.clase, sujeto, mes: a.mes ?? null, pct, declarado_en: a.fecha }
    : { clase: a.clase, sujeto, mes: a.mes ?? null, centavos: centavos ?? NaN, declarado_en: a.fecha };
  const errores = erroresDeDeclaracion(decl, { hoy: hoyReal, tax });
  if (errores.length) fallaDecl(errores);

  const dbPath = a.db || dbDefault;
  const db = openLedger(dbPath);
  exigirEscrituraSegura(dbPath, "onboarding-mantenimiento"), migrate(db, migrations);
  if (FORMA_DE_CLASE[decl.clase].sujeto && FORMA_DE_CLASE[decl.clase].sujetoEs !== "categoria") {
    // El sujeto se resuelve contra las tarjetas VIVAS por el cotejo de identidad y se guarda con
    // la etiqueta CANÓNICA del modelo: el lector cruza por etiqueta exacta, y un diferido guardado
    // con otra ortografía no lo leería nadie.
    const vivas = leerTarjetas(db).map((t) => t.etiqueta);
    const canonica = vivas.find((e) => e === decl.sujeto) ?? vivas.find((e) => etiquetasEquivalentes(e, decl.sujeto));
    if (!canonica) {
      console.error(`  tarjetas vivas en el modelo: ${vivas.join(", ") || "(ninguna)"}`);
      fallaDecl(["sujeto-inexistente"]);
    }
    decl.sujeto = canonica;
  }
  const { reemplazo } = guardarDeclaracion(db, decl);
  const sobre = decl.sujeto != null ? `${FORMA_DE_CLASE[decl.clase].sujetoEs === "categoria" ? "categoría" : "tarjeta"} ${decl.sujeto}` : `mes ${decl.mes}`;
  if (json) {
    console.log(JSON.stringify({ version: 1, ok: true, accion: cmd, clase: decl.clase, sujeto: decl.sujeto, mes: decl.mes, declarado_en: decl.declarado_en, reemplazo }));
    process.exit(0);
  }
  console.log(`onboarding-mantenimiento: DECLARADO — ${decl.clase} · ${sobre} · el ${decl.declarado_en}${reemplazo ? " (reemplaza la anterior)" : ""}`);
  console.log(`  ${FORMA_DE_CLASE[decl.clase].glosa}. Fuente: declarado (registra, no verifica; valor gitignored).`);
  process.exit(0);
}
