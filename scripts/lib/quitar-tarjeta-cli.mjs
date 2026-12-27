// `onboarding-mantenimiento quitar-tarjeta`: takes a card out of the model. Lives apart so that
// `onboarding-mantenimiento.mjs` stays under its line cap (`tope-lineas`); the command passes the
// store and ledger defaults and the two steps that write through its session store.

import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { estadoVigente } from "./onboarding-sesion.mjs";
import { planDeQuitarTarjeta, GLOSA_DE_QUITAR } from "./quitar-entidad.mjs";
import { proyectarEntidades } from "./onboarding-proyeccion.mjs";
import {
  openLedger, migrate, exigirEscrituraSegura, leerTarjetas, insumosDeQuitarTarjeta, borrarRestosDeEntidad, desfaseDelModelo,
} from "./ledger.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";
import { exigirDbStoreParejos, registrarInvocacionEscritura } from "./escritura-real.mjs";

// QUITAR una tarjeta del modelo (recibo 0252). No es `retirar`: retirar la deja en el modelo y
// la esconde (reversible, para una tarjeta REAL que se canceló); quitar la SACA, para lo que
// nunca debió entrar. El store sigue append-only: la baja es una sesión NUEVA (`quitar`) y la
// historia queda legible. SIMULA por default —qué slots deja de leer, qué marcas y qué baja
// borra, qué historia conserva— y sólo escribe con `--confirmar`. El juicio entero es
// `planDeQuitarTarjeta` (PURO); acá sólo se lee, se imprime y se escribe lo que el plan diga.
/** Runs the subcommand and ENDS the process, as the block it was. */
export function ejecutarQuitarTarjeta({ a, dbDefault, STORE_SES, MIGRATIONS, recursosDeEscritura, reproyectar }) {
  // D3 (a) — el par viaja junto cuando se ESCRIBE (recibo 0277). La simulación no escribe y no
  // se juzga: sólo `--confirmar` exige `--db` y `--store` parejos, antes de abrir o migrar nada.
  if (a.confirmar) {
    registrarInvocacionEscritura("onboarding-mantenimiento quitar-tarjeta", { entidad: "tarjeta", recursos: recursosDeEscritura() });
    exigirDbStoreParejos(a, { quien: "onboarding-mantenimiento" });
  }
  const dbPath = a.db || dbDefault();
  const store = a.store || STORE_SES();
  for (const [ruta, motivo] of [[store, "store-ausente"], [dbPath, "modelo-ausente"]]) {
    if (!existsSync(ruta)) {
      console.error(`onboarding-mantenimiento: RECHAZADO — [${motivo}] no existe ${ruta} (nada se escribió)`);
      process.exit(1);
    }
  }
  const leerSesiones = () => readFileSync(store, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const db = openLedger(dbPath);
  const generadoEn = new Date().toISOString();
  const hash = `quitar-${createHash("sha256").update(`tarjeta|${a.etiqueta ?? ""}|${generadoEn}`).digest("hex").slice(0, 16)}`;
  const armarPlan = () => {
    const sesiones = leerSesiones();
    const desfase = desfaseDelModelo(db, proyectarEntidades(estadoVigente(sesiones)), MIGRATIONS);
    return planDeQuitarTarjeta({ etiqueta: a.etiqueta, sesiones, ledger: insumosDeQuitarTarjeta(db, a.etiqueta ?? ""), desfase, generadoEn, hash });
  };
  // El primer plan es de SÓLO LECTURA (no migra: tolera una base vieja), así que un rechazo no
  // toca un byte. Escribir sí migra, y con la base al día el plan se vuelve a armar sobre lo
  // que de verdad se va a tocar.
  let plan = armarPlan();
  if (plan.ok && a.confirmar) {
    exigirEscrituraSegura(dbPath, "onboarding-mantenimiento");
    migrate(db, MIGRATIONS);
    plan = armarPlan();
  }

  if (!plan.ok) {
    console.error(`onboarding-mantenimiento: RECHAZADO — [${plan.motivo}] (nada se escribió)`);
    console.error(`  ${GLOSA_DE_QUITAR[plan.motivo] ?? plan.motivo}`);
    const d = plan.detalle || {};
    if (d.tarjetas) console.error(`  tarjetas en el modelo: ${d.tarjetas.join(", ") || "(ninguna)"}`);
    if (d.instituciones) console.error(`  institución: ${d.instituciones.join(", ")} · estados=${d.estados} · aserciones=${d.aserciones} · movimientos=${d.transacciones}`);
    if (d.declaraciones) console.error(`  declaraciones sobre ella: ${d.declaraciones}`);
    for (const x of d.desfase || []) console.error(`  pendiente en el store: ${x.tabla}/${x.clave} ${x.tipo === "difiere" ? `[${x.columnas.join(",")}]` : `(${x.tipo} en el ledger)`}`);
    process.exit(1);
  }

  const verif = plan.verificaciones.map((v) => `${v.campo}(${v.fuente})`);
  console.log(`onboarding-mantenimiento: QUITAR tarjeta/${plan.etiquetas.join(" + ")} — ${a.confirmar ? "CONFIRMADO" : "SIMULACIÓN"}`);
  console.log(`  institución: ${plan.instituciones.length ? plan.instituciones.join(", ") : "(ninguna)"} · estados, aserciones y movimientos ligados: 0`);
  console.log(`  store: la baja deja de leer ${plan.slots.n} slot(s) [${plan.slots.campos.join(",")}] de ${plan.slots.sesiones.length} sesión(es): ${plan.slots.sesiones.join(", ")}`);
  console.log("         (append-only: esas sesiones NO se reescriben; la baja es una sesión nueva)");
  console.log(`  modelo: tarjetas ${plan.conteos.antes} → ${plan.conteos.despues}; ninguna otra entidad cambia (simulado)`);
  console.log(`  verificaciones que se borran: ${verif.length ? verif.join(", ") : "(ninguna)"}`);
  console.log(`  baja de 'retirar' que se borra: ${plan.retiradas.length ? plan.retiradas.join(", ") : "(ninguna)"}`);
  console.log(`  snapshots de deuda que la nombran: ${plan.snapshots} (historia: NO se tocan)`);

  if (!a.confirmar) {
    console.log("  SIMULACIÓN — no se escribió nada. Para quitarla, repite con --confirmar.");
    process.exit(0);
  }

  const r = reproyectar(store, dbPath, plan.baja);
  const borrados = borrarRestosDeEntidad(r.db, { entidad: "tarjeta", etiquetas: plan.etiquetas });
  // Se COMPRUEBA, no se supone: la tarjeta ya no sale del ledger (ni retirada) y el conteo es el
  // que la simulación predijo.
  const siguen = leerTarjetas(r.db, { incluirRetiradas: true }).filter((t) => plan.etiquetas.some((e) => etiquetasEquivalentes(e, t.etiqueta)));
  if (siguen.length || r.conteos.tarjeta !== plan.conteos.despues) {
    console.error(`onboarding-mantenimiento: ERROR — [verificacion-post-escritura] la tarjeta sigue en el modelo o el conteo no es el simulado (tarjetas=${r.conteos.tarjeta})`);
    process.exit(1);
  }
  console.log(`  QUITADA — baja ${plan.baja.sesion_id} en el store; re-proyectado (tarjeta=${r.conteos.tarjeta}); verificaciones borradas=${borrados.verificaciones} · bajas borradas=${borrados.retiradas}`);
  process.exit(0);
}
