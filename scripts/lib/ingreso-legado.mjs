// ingreso-legado — el camino de vuelta del ingreso del HOGAR declarado en la entrevista v1
// (`ingreso.fijo`, `ingreso.variable`, `ingreso.variable.cadencia`) hacia la entidad `ingreso`
// por persona (SPEC-PL§E1). Recibo 0260.
//
// QUÉ PASÓ. El commit `c2f15a0` (recibo 0102) retiró esos tres slots y la primera re-proyección
// siguiente (2026-09-06) dejó `perfil.ingreso_*` en NULL. El VALOR nunca se fue del store
// (append-only); lo que se fue es su materialización. Y no se puede migrar solo, porque la
// entrevista preguntaba «el ingreso FIJO mensual del HOGAR» y la entidad nueva es POR PERSONA,
// con modalidad (bruto o neto) y calendario de pago: nada de eso está en el dato viejo. Elegir
// por el capitán de quién es, o si es bruto, sería inventar el número que se está preguntando.
//
// POR ESO ESTO NO ESCRIBE NADA POR SU CUENTA. Le MUESTRA al capitán lo que declaró (en su
// pantalla, `/dev/tty`, nunca por stdout), le PREGUNTA si sigue vigente, de quién es, si es bruto
// o neto y cada cuándo le pagan, y sólo con su «sí» arma la invocación de `set-ingreso` —el carril
// auditado, con todos sus guards—. El monto NO se re-teclea: se lleva el texto que él escribió en
// agosto (re-teclear un valor bueno es un dedazo hecho mientras se le da más confianza).
//
// El VARIABLE no se lleva: `ingreso` no tiene casilla para él. Se muestra, y se dice por dónde
// entra si sigue (una `prestacion` de tipo bono), sin adivinar su clase ni su cadencia.
//
// `planDeRecuperacion` y `ingresoLegado` son PURAS. `recuperarIngreso` orquesta con la E/S
// INYECTADA (pantalla, preguntas, escritura), así que el flujo entero se prueba contra un ledger
// sintético sin terminal. LEAK-SAFE: lo único que lleva un valor es el texto que va a `mostrar`.

import { estadoVigente } from "./onboarding-sesion.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";
import { validarIngreso, PERIODICIDADES_PAGO } from "./perfil-laboral.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";

/** Los tres slots retirados del ingreso del hogar (los mismos de `SLOTS_DEPRECADOS`). */
export const SLOTS_INGRESO_LEGADO = Object.freeze({
  fijo: "ingreso.fijo",
  variable: "ingreso.variable",
  cadencia: "ingreso.variable.cadencia",
});

/** Lo que la guía v1 preguntaba, palabra por palabra: el capitán contesta sobre ESA pregunta. */
export const PREGUNTA_V1_FIJO = "¿Cuál es el ingreso FIJO mensual del hogar (nómina)?";

/** «Bruto» o «neto» decide la modalidad del ingreso, que es lo que dice qué monto MANDA. */
export const MODALIDAD_DE_BASE = Object.freeze({ bruto: "modelo", neto: "observado" });

export const GLOSA_DE_RECUPERACION = Object.freeze({
  "sin-ingreso-legado": "el store no tiene un ingreso del hogar de la entrevista vieja: no hay nada que recuperar.",
  "sin-terminal": "sin una terminal no se le puede mostrar el valor al capitán, y confirmar lo que no se vio no es confirmar.",
  "sin-respuesta": "la entrada se terminó antes de contestar: nada se escribió (el fin de la entrada nunca es un «sí»).",
  "no-vigente": "ya no está vigente: nada se escribió. Declara el de hoy con `sh ops/perfil.sh ingreso`.",
  "titular-de-los-dos": "el ingreso de la entidad nueva es POR PERSONA y no se adivina cómo se reparte: nada se escribió. Declara cada uno con `sh ops/perfil.sh ingreso`.",
  "titular-invalido": "elige un número de la lista o «d» (de los dos).",
  "titular-ya-tiene-ingreso": "esa persona YA tiene un ingreso en el modelo y esto lo pisaría: nada se escribió. Si cambió, corrígelo con `sh ops/perfil.sh ingreso`.",
  "base-invalida": "contesta «b» (bruto) o «n» (neto).",
  "monto-sin-forma-de-importe": "lo que se escribió en agosto no tiene forma de importe y no se adivina: decláralo con `sh ops/perfil.sh ingreso`.",
  "no-confirmado": "no confirmaste: nada se escribió.",
  "ingreso-invalido": "el calendario no cierra (falta la periodicidad o el día, o la quincena no trae sus dos días distintos): nada se escribió.",
  "set-ingreso-fallo": "`set-ingreso` lo rechazó: su mensaje, arriba, dice por qué.",
});

const vacio = (v) => v == null || String(v).trim() === "";

/**
 * El ingreso del hogar vigente en el store, o null si no hay. `declarado_en` es la fecha de la
 * última sesión (no revocada) que escribió el fijo: el capitán confirma sabiendo de CUÁNDO es.
 * @returns {{fijo:string, variable:(string|null), cadencia:(string|null), declarado_en:(string|null)}|null}
 */
export function ingresoLegado(sesiones) {
  const vigente = estadoVigente(sesiones || []);
  const fijo = vigente[SLOTS_INGRESO_LEGADO.fijo];
  if (vacio(fijo)) return null;
  const fuente = [...(sesiones || [])]
    .filter((s) => !s.revocada && s.respuestas && SLOTS_INGRESO_LEGADO.fijo in s.respuestas)
    .sort((a, b) => String(a.generado_en).localeCompare(String(b.generado_en)))
    .at(-1);
  return {
    fijo: String(fijo).trim(),
    variable: vacio(vigente[SLOTS_INGRESO_LEGADO.variable]) ? null : String(vigente[SLOTS_INGRESO_LEGADO.variable]).trim(),
    cadencia: vacio(vigente[SLOTS_INGRESO_LEGADO.cadencia]) ? null : String(vigente[SLOTS_INGRESO_LEGADO.cadencia]).trim(),
    declarado_en: fuente ? String(fuente.generado_en).slice(0, 10) : null,
  };
}

/** El texto que va a la PANTALLA del capitán (lleva los valores; jamás sale por stdout). */
export function textoDeLegado(legado) {
  const l = [
    `En la entrevista del ${legado.declarado_en ?? "(fecha desconocida)"} contestaste, a nivel HOGAR:`,
    `  «${PREGUNTA_V1_FIJO}»  →  ${legado.fijo}`,
  ];
  if (legado.variable != null || legado.cadencia != null) {
    l.push(`  ingreso variable  →  ${legado.variable ?? "(sin monto)"}  · cuándo cae: ${legado.cadencia ?? "(sin decir)"}`);
    l.push("  (el VARIABLE no se lleva: `ingreso` no tiene casilla para él. Si sigue, es una");
    l.push("   prestación de tipo bono: `sh ops/perfil.sh prestacion`.)");
  }
  return `${l.join("\n")}\n`;
}

/**
 * Juzga las respuestas y arma la invocación de `set-ingreso` (sin `--db`/`--store`, que pone el
 * llamador). PURA. `respuestas`: {vigente:"s"|"n", titular:"<n>"|"d", base:"b"|"n",
 * periodicidad, dia_pago, dia_pago_2}. `participantes`: nombres del modelo; `ingresos`: etiquetas
 * de los ingresos que ya existen.
 * @returns {{ok:false, motivo:string, errores?:string[]}|{ok:true, etiqueta:string, modalidad:string, args:string[]}}
 */
export function planDeRecuperacion({ legado, respuestas = {}, participantes = [], ingresos = [] }) {
  if (!legado) return { ok: false, motivo: "sin-ingreso-legado" };
  const r = respuestas;
  const si = (x) => /^s(i|í)?$/i.test(String(x ?? "").trim());
  if (!si(r.vigente)) return { ok: false, motivo: "no-vigente" };

  const t = String(r.titular ?? "").trim().toLowerCase();
  if (t === "d") return { ok: false, motivo: "titular-de-los-dos" };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > participantes.length) return { ok: false, motivo: "titular-invalido" };
  const etiqueta = participantes[n - 1];
  if (ingresos.some((e) => etiquetasEquivalentes(e, etiqueta))) return { ok: false, motivo: "titular-ya-tiene-ingreso" };

  const base = { b: "bruto", n: "neto" }[String(r.base ?? "").trim().toLowerCase()];
  if (!base) return { ok: false, motivo: "base-invalida" };
  const centavos = parseAmountToCentavos(legado.fijo);
  if (!Number.isInteger(centavos) || centavos < 0) return { ok: false, motivo: "monto-sin-forma-de-importe" };

  const modalidad = MODALIDAD_DE_BASE[base];
  const fila = {
    modalidad,
    [base]: centavos,
    periodicidad_pago: vacio(r.periodicidad) ? null : String(r.periodicidad).trim(),
    dia_pago: vacio(r.dia_pago) ? null : String(r.dia_pago).trim(),
    dia_pago_2: vacio(r.dia_pago_2) ? null : String(r.dia_pago_2).trim(),
  };
  // El calendario lo EXIGE este carril aunque `validarIngreso` no lo haga: el plan de pagos lo
  // necesita, y un ingreso recuperado sin él quedaría otra vez a medias.
  const errores = [];
  if (fila.periodicidad_pago == null) errores.push("periodicidad-requerida");
  if (fila.dia_pago == null) errores.push("dia-pago-requerido");
  errores.push(...validarIngreso(fila).errores);
  if (errores.length) return { ok: false, motivo: "ingreso-invalido", errores };

  const args = ["set-ingreso", "--etiqueta", etiqueta, "--modalidad", modalidad, `--${base}`, legado.fijo,
    "--periodicidad-pago", fila.periodicidad_pago, "--dia-pago", fila.dia_pago];
  if (fila.dia_pago_2 != null) args.push("--dia-pago-2", fila.dia_pago_2);
  args.push("--fuente", "declarado",
    "--nota", `ingreso del hogar declarado el ${legado.declarado_en ?? "?"} (entrevista v1), confirmado por el capitán`);
  return { ok: true, etiqueta, modalidad, args };
}

/**
 * El flujo entero, con la E/S inyectada:
 *  - `mostrar(texto)` → {ok} : la pantalla del capitán (`escribirEnPantalla`).
 *  - `preguntar(texto)` → Promise<string|null> : null = la entrada se acabó (jamás un «sí»).
 *  - `decir(texto)` : stdout, SIN valores.
 *  - `escribir(args)` → número (exit code) : corre `set-ingreso`.
 * @returns {Promise<{ok:boolean, motivo?:string, errores?:string[], codigo?:number}>}
 */
export async function recuperarIngreso({ sesiones, participantes, ingresos, mostrar, preguntar, decir, escribir }) {
  const legado = ingresoLegado(sesiones);
  if (!legado) return { ok: false, motivo: "sin-ingreso-legado" };
  if (!mostrar(textoDeLegado(legado))?.ok) return { ok: false, motivo: "sin-terminal" };

  const r = {};
  const pedir = async (clave, texto) => {
    const v = await preguntar(texto);
    if (v == null) throw Object.assign(new Error("sin-respuesta"), { motivo: "sin-respuesta" });
    r[clave] = v;
    return v;
  };
  try {
    decir("(el valor salió en tu pantalla; acá no se imprime)");
    await pedir("vigente", "¿Sigue vigente ese ingreso fijo? (s/n)");
    if (!/^s(i|í)?$/i.test(r.vigente.trim())) return planDeRecuperacion({ legado, respuestas: r });
    decir("En agosto era del HOGAR. ¿De quién es?");
    participantes.forEach((p, i) => decir(`  ${i + 1}) ${p}`));
    decir("  d) de los dos (no se reparte: se declara por persona)");
    await pedir("titular", "número o d");
    // De quién es se juzga YA: preguntarle bruto/neto y calendario para después decirle que esa
    // persona ya tiene ingreso sería hacerle contestar un formulario que no se va a guardar.
    const deQuien = planDeRecuperacion({ legado, respuestas: r, participantes, ingresos });
    if (["titular-de-los-dos", "titular-invalido", "titular-ya-tiene-ingreso"].includes(deQuien.motivo)) return deQuien;
    await pedir("base", "¿Ese monto es bruto o neto? (b/n)");
    decir(`periodicidad: ${[...PERIODICIDADES_PAGO].join(" | ")}`);
    await pedir("periodicidad", "¿cada cuándo le pagan?");
    await pedir("dia_pago", "día de pago (1-31; el 1o si es quincena)");
    if (String(r.periodicidad).trim() === "quincenal") await pedir("dia_pago_2", "2o día de pago");
  } catch (e) {
    if (e.motivo === "sin-respuesta") return { ok: false, motivo: "sin-respuesta" };
    throw e;
  }

  const plan = planDeRecuperacion({ legado, respuestas: r, participantes, ingresos });
  if (!plan.ok) return plan;
  decir(`Se guardaría: ingreso «${plan.etiqueta}» · modalidad=${plan.modalidad} · el monto de agosto · fuente=declarado.`);
  const ok = await preguntar("¿Lo guardo? (s/N)");
  if (ok == null) return { ok: false, motivo: "sin-respuesta" };
  if (!/^s(i|í)?$/i.test(ok.trim())) return { ok: false, motivo: "no-confirmado" };
  const codigo = escribir(plan.args);
  return codigo === 0 ? { ok: true, etiqueta: plan.etiqueta, codigo } : { ok: false, motivo: "set-ingreso-fallo", codigo };
}
