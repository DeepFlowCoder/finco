// gasto-fijo — qué le pasa al dinero de un gasto fijo (SPEC-FINANZAS§2, enmienda 2026-09-06).
//
// Hermana de `perfil-laboral.mjs` del lado del EGRESO: acá viven el vocabulario cerrado de
// `gasto_fijo.clase_flujo`, su guard de coherencia y el lector que un consumidor debe usar
// para preguntar qué le pasa a ese dinero. Funciones PURAS: sin sqlite, sin fs, sin red.
//
// POR QUÉ EXISTE. Un `gasto_fijo` era `etiqueta` + `monto_centavos`, y con eso la manutención
// de un dependiente y una aportación a un plan personal de retiro se registraban IDÉNTICAS.
// No lo son: la primera sale y se consume; la segunda sale de la cuenta de diario y entra al
// patrimonio de la misma persona. Registrar la segunda como gasto plano hace que ese dinero
// se evapore — sale de la caja del mes y no llega a ningún lado — sin que ninguna salida lo
// diga. El campo portante es el que impide eso.
//
// LEAK-SAFE: de acá salen NOMBRES de campo, categorías de error, clases y ETIQUETAS de cuenta.
// Ni un peso. Los montos viajan en `monto_centavos` hacia adentro y no vuelven en un mensaje.
//
// LA REGLA QUE MANDA (la misma de `calendarioDePago`): un insumo ausente se DECLARA ausente.
// `claseDeGastoFijo` NIEGA con motivo en vez de devolver `gasto-real` por default. Un default
// acá sería afirmar "este dinero se consume" sobre una fila que no lo dijo — y esa afirmación,
// aplicada a un plan de retiro, es exactamente el borrado silencioso que el campo evita.

/**
 * CLASE DE FLUJO de un gasto fijo — el campo portante, y la razón de que esta tabla necesitara
 * una columna más.
 *
 *  - `gasto-real`            sale y se CONSUME (renta, manutención, colegiatura, servicios).
 *  - `transferencia-interna` sale de la cuenta de diario y ACUMULA en una `cuenta` del modelo
 *    (plan personal de retiro, ahorro programado). No es gasto: es patrimonio cambiando de
 *    bolsillo. MISMO valor y MISMO significado que en `prestacion.clase_flujo` (SPEC-PL§E2),
 *    a propósito: es el mismo hecho del mundo, y dos nombres para un hecho se separan.
 *
 * Las tres clases restantes del lado del ingreso (`entrada-real`, `reduce-vida`, `latente`)
 * quedan FUERA: un gasto fijo no es una entrada, y las otras dos describen prestaciones del
 * empleo. Un vocabulario que admite más de lo que la entidad puede ser no es un vocabulario.
 */
export const CLASES_GASTO = new Set(["gasto-real", "transferencia-interna"]);
export const PERIODICIDADES_GASTO = new Set(["mensual", "anual"]);

/**
 * Campos de `gasto_fijo`: `campo` (el del slot `gasto_fijo[<etiqueta>].<campo>`) → columna
 * DDL, tipo de conversión de la proyección, y la bandera con la que el carril de
 * mantenimiento lo escribe. UNA sola tabla, igual que `CAMPOS_INGRESO`: el MAPEO de la
 * proyección y la lista de banderas del CLI salen de acá, así que un campo nuevo no se puede
 * cablear a medias — con slot pero sin bandera, o al revés.
 */
export const CAMPOS_GASTO_FIJO = {
  monto:          { columna: "monto_centavos",  tipo: "monto", bandera: "monto" },
  clase_flujo:    { columna: "clase_flujo",     tipo: "texto", bandera: "clase-flujo" },
  cuenta_destino: { columna: "cuenta_destino",  tipo: "texto", bandera: "cuenta-destino" },
  // D4 de SPEC-tablero§14 (migración 0040): el día del mes en que se paga. NULL = no declarado.
  dia_pago:       { columna: "dia_pago",        tipo: "dia",   bandera: "dia-pago" },
  periodicidad:   { columna: "periodicidad",    tipo: "texto", bandera: "periodicidad" },
  mes_de_pago:    { columna: "mes_de_pago",     tipo: "numero", bandera: "mes-de-pago" },
};

/** Campos de `evento`. Misma tabla única; `evento` no tenía una y sus campos vivían sueltos
 *  en el MAPEO. Se declara acá para que el formulario y el CLI lean la misma lista. */
export const CAMPOS_EVENTO = {
  descripcion: { columna: "descripcion", tipo: "texto", bandera: "descripcion" },
  deadline:    { columna: "deadline",    tipo: "fecha", bandera: "deadline" },
};

const vacio = (v) => v == null || String(v).trim() === "";

/**
 * GUARD de coherencia de un `gasto_fijo`, evaluado sobre la fila RESULTANTE (lo que ya estaba
 * en el modelo + lo que este comando escribe), nunca sobre las banderas sueltas de la
 * invocación — `set-gasto-fijo` es incremental, y juzgar sólo el comando de hoy dejaría pasar
 * una fila incoherente escrita en dos pasos.
 *
 * `clase_flujo` NO es obligatoria, y es una decisión, no un olvido: las filas que ya existen
 * no la tienen, y exigirla volvería inescribible un gasto fijo que el onboarding ya sembró.
 * Lo que sí pasa es que su ausencia se DECLARA al leer (`claseDeGastoFijo`) en vez de
 * suponerse `gasto-real`.
 *
 * FAIL-CLOSED en la referencia que importa: `cuenta_destino` tiene que ser la etiqueta de una
 * `cuenta` que EXISTE. El anti-activo-paralelo es ESTRUCTURAL, igual que en `validarPrestacion`:
 * acumular en una cuenta inventada crea patrimonio que ninguna otra salida conoce.
 *
 * Y al revés: un `cuenta_destino` bajo `gasto-real` se RECHAZA. Nadie lo leería —el destino
 * sólo significa algo cuando el dinero acumula—, así que sería un número que no se queja.
 *
 * @param fila `{monto, clase_flujo, cuenta_destino}` en espacio de CAMPO.
 * @param ctx  `{cuentas:string[]}` — etiquetas EXISTENTES en el modelo.
 * @returns {{ok:boolean, errores:string[]}} categorías, jamás valores.
 */
export function validarGastoFijo(fila, ctx = {}) {
  const errores = [];
  const f = fila || {};
  const cuentas = ctx.cuentas || [];
  const clase = f.clase_flujo ?? null;
  if (!vacio(f.periodicidad) && !PERIODICIDADES_GASTO.has(f.periodicidad)) errores.push("periodicidad-gasto-invalida");
  const mes = Number(f.mes_de_pago);
  if (f.periodicidad === "anual") {
    if (vacio(f.mes_de_pago) || !Number.isInteger(mes) || mes < 1 || mes > 12) errores.push("mes-de-pago-requerido");
  } else if (!vacio(f.mes_de_pago)) errores.push("mes-de-pago-sin-anual");

  if (!vacio(clase) && !CLASES_GASTO.has(String(clase).trim())) {
    errores.push("clase-gasto-invalida");
    return { ok: false, errores };  // sin una clase válida, el resto no se puede juzgar
  }
  if (clase === "transferencia-interna") {
    if (vacio(f.cuenta_destino)) errores.push("cuenta-destino-requerida");
    else if (!cuentas.includes(String(f.cuenta_destino).trim())) errores.push("cuenta-destino-inexistente");
  } else if (!vacio(f.cuenta_destino)) {
    errores.push(vacio(clase) ? "cuenta-destino-sin-clase" : "cuenta-destino-sin-transferencia");
  }
  return { ok: errores.length === 0, errores };
}

/**
 * LA CLASE de un gasto fijo, o el motivo por el que no hay. **Jamás devuelve `gasto-real`
 * por default.**
 *
 * Es la puerta por la que un consumidor pregunta qué le pasa a ese dinero. Un
 * `?? "gasto-real"` en el llamador convertiría "no lo declaré" en "se consume", y el ahorro
 * de alguien desaparecería del patrimonio con la misma cara con la que desaparece la renta.
 *
 * `clase-no-declarada` NO es un error del dato: es el estado real de las filas escritas antes
 * de que la columna existiera (migración 0020). Suponer una clase para taparlo sería inventar
 * el hecho que se está preguntando.
 *
 * @param fila fila del ledger (espacio de COLUMNA).
 */
export function claseDeGastoFijo(fila) {
  const f = fila || {};
  const c = f.clase_flujo ?? null;
  if (vacio(c)) return { ok: false, motivo: "clase-no-declarada" };
  const clase = String(c).trim();
  if (!CLASES_GASTO.has(clase)) return { ok: false, motivo: "clase-invalida" };
  if (clase === "transferencia-interna" && vacio(f.cuenta_destino)) {
    return { ok: false, motivo: "cuenta-destino-ausente", clase };
  }
  return { ok: true, clase, cuenta_destino: f.cuenta_destino ?? null, consume: clase === "gasto-real" };
}

/**
 * EFECTO declarado de un gasto fijo, derivado de su CLASE, con la nota que toda salida que lo
 * rinda DEBE imprimir — incluida la negativa. Hermana de `efectoDePrestacion`.
 *
 * Las dos clases SALEN de la cuenta de diario, así que las dos comprometen la caja del mes por
 * igual: `compromete:true` en ambas, y por eso `normalizarCompromisos` no cambia de cuenta.
 * Lo que cambia es `consume`: si el dinero deja de ser suyo o sigue siéndolo. Sin esa línea
 * impresa, un plan de retiro se lee como manutención y su ahorro se evapora en silencio.
 *
 * LEAK-SAFE: etiquetas, clases y cuentas. Ni un peso.
 */
export function efectoDeGastoFijo(fila) {
  const g = fila || {};
  const et = g.etiqueta ?? "(sin etiqueta)";
  const c = claseDeGastoFijo(g);
  if (!c.ok) {
    if (c.motivo === "cuenta-destino-ausente") {
      return { etiqueta: et, clase: c.clase, efecto: "indeterminado", consume: null, compromete: true, motivo: c.motivo,
        nota: `gasto fijo ${et}: acumula, pero NO dice en qué cuenta — el destino no se supone (decláralo con --cuenta-destino)` };
    }
    return { etiqueta: et, clase: null, efecto: "indeterminado", consume: null, compromete: true, motivo: c.motivo,
      nota: `gasto fijo ${et}: NO declara si el dinero se consume o se ahorra — se cuenta como salida del mes, y su destino queda sin saber (no se supone gasto: decláralo con --clase-flujo)` };
  }
  if (c.clase === "transferencia-interna") {
    return { etiqueta: et, clase: c.clase, efecto: "acumula-en-cuenta", consume: false, compromete: true, motivo: null,
      nota: `gasto fijo ${et}: sale de la cuenta de diario pero NO se consume — acumula en la cuenta ${c.cuenta_destino} (sigue siendo patrimonio suyo)` };
  }
  return { etiqueta: et, clase: c.clase, efecto: "sale-y-se-consume", consume: true, compromete: true, motivo: null,
      nota: `gasto fijo ${et}: sale y se consume — es ${g.periodicidad === "anual" ? "gasto del año" : "gasto del mes"}` };
}

/**
 * Las notas que una salida DEBE imprimir por los gastos fijos que rindió. La regla "un gasto
 * que acumula no se calla" se cumple sola: cada fila trae su nota, incluida la de la clase que
 * nadie declaró. @returns {string[]} líneas leak-safe.
 */
export function notasDeGastosFijos(filas = []) {
  return filas.map((g) => efectoDeGastoFijo(g).nota);
}
