// perfil-laboral — el lado del INGRESO del modelo (SPEC-PL§E1, §E2).
//
// Dos entidades: `ingreso` (por participante) y `prestacion` (colgada de un ingreso). Acá
// viven sus VOCABULARIOS CERRADOS, sus guards de coherencia y los dos lectores que un
// consumidor debe usar para pedir un número. Funciones PURAS: sin sqlite, sin fs, sin red.
//
// LEAK-SAFE: todo lo que sale de acá son NOMBRES de campo, categorías de error, clases de
// flujo, etiquetas y meses. Ni un peso. Los montos viajan en `*_centavos` hacia adentro y
// jamás vuelven en un mensaje.
//
// LA REGLA QUE MANDA (regla transversal de la spec, "sin defaults silenciosos"): un insumo
// ausente se DECLARA ausente. Por eso `montoDeIngreso` devuelve un RECHAZO con motivo en vez
// de un 0: un 0 se suma sin quejarse, y un ingreso que nadie declaró terminaría proyectando
// un hogar que vive con cero pesos sin que ninguna salida lo diga.

import { CAMPOS_GASTO_FIJO, CAMPOS_EVENTO } from "./gasto-fijo.mjs";
import { CAMPOS_SEGURO } from "./seguros.mjs";
import { CAMPOS_META } from "./meta.mjs";

/** Modalidad del ingreso: qué monto MANDA. Fuera de esto ⇒ rechazo nombrado. */
export const MODALIDADES = new Set(["modelo", "observado"]);

/**
 * PERIODICIDAD DEL PAGO — cuántas veces al mes entra el sueldo, y por lo tanto cuántos días
 * hay que declarar (SPEC-PL§E1, enmienda 2026-09-05).
 *
 * El hueco que cierra: `dia_pago` solo asumía UNA entrada al mes. A la pareja del capitán le
 * pagan por quincena —dos entradas, en dos días distintos—, y poner un solo día no aproxima:
 * declara un calendario que no existe, con la mitad de las entradas en el día equivocado.
 *
 * FUERA a propósito, y dicho por nombre: `catorcenal` y `semanal`. Esos ciclos NO son días del
 * mes (se anclan a una fecha y corren cada 14 / 7 días), así que aceptarlos en un modelo cuyos
 * días son días del mes sería el mismo defecto con otra cara. Piden otra forma —fecha ancla +
 * largo del ciclo—, no otro valor en esta lista.
 */
export const PERIODICIDADES_PAGO = new Set(["mensual", "quincenal"]);

/** Cuántos días del mes declara cada periodicidad. La aritmética del calendario sale de acá. */
export const DIAS_POR_PERIODICIDAD = { mensual: 1, quincenal: 2 };

/** Tipo de prestación. Vocabulario cerrado (la lección `tasa = "LA_QUE_VISTE"`). */
export const TIPOS_PRESTACION = new Set(["fondo_ahorro", "vales", "prima_vacacional", "bono"]);

/**
 * CLASE DE FLUJO — el campo portante de `prestacion`, y la razón de que la entidad exista.
 *
 * Sin él, "fondo de ahorro" es una palabra que cada consumidor interpreta a su manera:
 * ¿entra a la caja del mes? ¿ya estaba adentro del neto? ¿existe siquiera todavía? Las tres
 * respuestas producen proyecciones distintas del mismo dato, y ninguna se queja.
 *
 *  - `entrada-real`          suma a las entradas de su mes (un bono efectivamente pagado).
 *  - `transferencia-interna` NO es entrada ni gasto: acumula en una `cuenta` del modelo.
 *  - `reduce-vida`           no entra a caja; baja la vida efectiva desde su mes `desde`.
 *  - `latente`               declarada pero NO cuenta hasta existir/disponerse.
 */
export const CLASES_FLUJO = new Set(["entrada-real", "transferencia-interna", "reduce-vida", "latente"]);

/**
 * Base del neto declarado (SPEC-PL§C4). El tratamiento correcto del fondo depende de QUÉ
 * neto declaró la persona, y esa pregunta no se puede adivinar mirando el número.
 */
export const BASES_NETO = new Set(["neto-ya-descuenta-aporte", "neto-incluye-aporte"]);

export const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const RE_FECHA_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/**
 * Cadencia de una prestación: `mensual`, `quincenal`, `anual`, o un mes puntual `YYYY-MM`.
 *
 * `quincenal` entra el 2026-09-05 porque el fondo de ahorro del capitán se descuenta POR
 * QUINCENA, y sin el valor la única salida honesta era dejar el campo ausente — un dato que la
 * persona SÍ dio, perdido por falta de una palabra. Es un vocabulario cerrado que le faltaba un
 * valor, no un campo que pedía texto libre.
 */
export const RE_CADENCIA = /^(mensual|quincenal|anual|\d{4}-(0[1-9]|1[0-2]))$/;

/**
 * MESES DE DISPOSICIÓN (`prestacion.dispone_en`): los meses del AÑO en que lo acumulado se
 * puede sacar, como lista de `MM` separados por coma — `12,01` es "en diciembre y en enero".
 *
 * ES UN CONJUNTO DE MESES, NO UN RANGO — y la diferencia importa. Este campo nació de "se
 * dispone en dic y enero", que se leyó como UNA VENTANA de dos meses seguidos; lo que el
 * capitán quiso decir (2026-09-05, textual: *"el fondo de ahorro se puede disponer 2 veces al
 * año"*) son DOS DISPOSICIONES AL AÑO, y el par puede ser cualquiera — `03,09` vale lo mismo
 * que `12,01`. La lista siempre lo soportó; el nombre "ventana" y los ejemplos consecutivos
 * eran lo que inducía la lectura de rango, y por eso se corrigieron acá y en la spec en vez de
 * cambiar el dato. Cuántas veces al año se dispone es `mesesDeDisposicion(...).length`.
 *
 * Es `MM` y no `YYYY-MM` porque lo que el capitán describió es RECURRENTE (todos los años), no
 * un evento de un año concreto. Un `YYYY-MM` obligaría a re-declarar el mismo hecho cada enero,
 * y un campo que hay que refrescar a mano envejece mintiendo.
 */
export const RE_DISPONE_EN = /^(0[1-9]|1[0-2])(,(0[1-9]|1[0-2]))*$/;

/** Los meses de `dispone_en`, en orden de declaración y sin repetir. `[]` si no está declarado.
 *  El orden es el del dato: no se re-ordena acá porque el valor ya viene canónico de quien lo
 *  escribe (el formulario lo arma en orden de calendario) y re-ordenarlo dos veces esconde
 *  cuál de los dos manda. */
export function mesesDeDisposicion(valor) {
  const s = String(valor ?? "").trim();
  if (s === "" || !RE_DISPONE_EN.test(s)) return [];
  return [...new Set(s.split(","))];
}

/**
 * Campos de `ingreso`: `campo` (el del slot `ingreso[<etiqueta>].<campo>`) → columna DDL,
 * tipo de conversión de la proyección, y la bandera con la que el carril de mantenimiento
 * lo escribe. UNA sola tabla: el MAPEO de la proyección, la lista del CLI y el plan de
 * `verificar` salen todos de acá, así que un campo nuevo no se puede agregar a medias.
 */
export const CAMPOS_INGRESO = {
  modalidad:               { columna: "modalidad",               tipo: "texto",  bandera: "modalidad" },
  bruto:                   { columna: "bruto_centavos",          tipo: "monto",  bandera: "bruto" },
  neto:                    { columna: "neto_centavos",           tipo: "monto",  bandera: "neto" },
  periodicidad_pago:       { columna: "periodicidad_pago",       tipo: "texto",  bandera: "periodicidad-pago" },
  dia_pago:                { columna: "dia_pago",                tipo: "dia",    bandera: "dia-pago" },
  dia_pago_2:              { columna: "dia_pago_2",              tipo: "dia",    bandera: "dia-pago-2" },
  inicio:                  { columna: "inicio",                  tipo: "fecha",  bandera: "inicio" },
  aguinaldo_dias:          { columna: "aguinaldo_dias",          tipo: "numero", bandera: "aguinaldo-dias" },
  dias_vacaciones:         { columna: "dias_vacaciones",         tipo: "numero", bandera: "dias-vacaciones" },
  prima_vacacional_pct:    { columna: "prima_vacacional_pct",    tipo: "pct",    bandera: "prima-pct" },
  pct_destinado_aguinaldo: { columna: "pct_destinado_aguinaldo", tipo: "pct",    bandera: "pct-destinado-aguinaldo" },
};

/** Campos de `prestacion`. Misma tabla única que `CAMPOS_INGRESO`. */
export const CAMPOS_PRESTACION = {
  titular:        { columna: "titular",        tipo: "texto",  bandera: "titular" },
  tipo:           { columna: "tipo",           tipo: "texto",  bandera: "tipo" },
  clase_flujo:    { columna: "clase_flujo",    tipo: "texto",  bandera: "clase-flujo" },
  monto:          { columna: "monto_centavos", tipo: "monto",  bandera: "monto" },
  pct_propia:     { columna: "pct_propia",     tipo: "pct",    bandera: "pct-propia" },
  pct_patronal:   { columna: "pct_patronal",   tipo: "pct",    bandera: "pct-patronal" },
  cadencia:       { columna: "cadencia",       tipo: "texto",  bandera: "cadencia" },
  desde:          { columna: "desde",          tipo: "texto",  bandera: "desde" },
  cuenta_destino: { columna: "cuenta_destino", tipo: "texto",  bandera: "cuenta-destino" },
  base_neto:      { columna: "base_neto",      tipo: "texto",  bandera: "base-neto" },
  dispone_en:     { columna: "dispone_en",     tipo: "texto",  bandera: "dispone-en" },
  disponibilidad: { columna: "disponibilidad", tipo: "texto",  bandera: "disponibilidad" },
};

/**
 * EL MAPA BANDERA↔CAMPO ES GLOBAL, no del perfil laboral, y por eso incluye también las tablas
 * del gasto fijo y del evento aunque este módulo sea el del INGRESO.
 *
 * La razón es del formato del SLOT, no de la entidad: un slot (`gasto_fijo[x].cuenta_destino`)
 * no puede llevar guiones, y `campoDeSlot` corta por `[a-z0-9_]+` — así que una bandera que
 * llegue sin traducir (`--cuenta-destino` → `.cuenta-destino`) se leería como el campo
 * `destino`, entraría SIN pasar por su validador y se guardaría con un nombre que nadie lee.
 * Es el mismo defecto que `dia_pago_2` tuvo por un carácter (ver `campoDeSlot`).
 *
 * Hasta el 2026-09-06 funcionaba para el gasto fijo POR COINCIDENCIA: `cuenta_destino` y
 * `clase_flujo` existen igual en `prestacion`, así que el mapa los encontraba ahí. Una
 * coincidencia no es un cableado — el día que `prestacion` perdiera uno de los dos, el gasto
 * fijo se rompería en silencio y en otra parte del repo.
 */
const BANDERA_DE_CAMPO = {
  ...Object.fromEntries(
    [...Object.entries(CAMPOS_INGRESO), ...Object.entries(CAMPOS_PRESTACION),
      ...Object.entries(CAMPOS_GASTO_FIJO), ...Object.entries(CAMPOS_EVENTO),
      ...Object.entries(CAMPOS_SEGURO),
      // `meta.target` no tiene bandera (llega por STDIN, `set-meta` niega `--target`): no entra.
      ...Object.entries(CAMPOS_META).filter(([, d]) => d.bandera)].map(([c, d]) => [c, d.bandera]),
  ),
  // Campos de entidades VIEJAS (sin tabla `CAMPOS_*`) cuyo nombre lleva guión bajo. Van
  // explícitos porque la regla «el campo NO es la bandera» no es opcional: `cat_supuesto`
  // se teclea `--cat-supuesto`, y sin esta entrada `setEntidad` buscaría el argumento con la
  // clave equivocada y el valor desaparecería EN SILENCIO — medido el 2026-09-16, el CAT
  // entraba sin su supuesto y el guard de coherencia ni se enteraba.
  // El día que `tarjeta` tenga su tabla `CAMPOS_TARJETA` tipada, esta entrada sale sola.
  cat_supuesto: "cat-supuesto",
  // D3 de SPEC-tablero§14 — el mismo defecto se repetiría con `--pago-minimo`: sin esta entrada,
  // `set-tarjeta --pago-minimo X` escribiría el slot `.pago-minimo`, que no es ningún campo.
  pago_minimo: "pago-minimo",
  // SPEC-finanzas§documentos-6 (migración 0042) — la mensualidad del contrato de un préstamo.
  pago_mensual: "pago-mensual",
  de_gasto: "de-gasto", // cuenta: la decisión explícita que alimenta el piso de caja.
};

/**
 * La bandera CLI de un campo (`dia_pago` → `--dia-pago`). Existe porque `verificar --plan`
 * IMPRIME comandos: si dedujera la bandera a ojo imprimiría `--prima_vacacional_pct`, que la
 * lista blanca de banderas rechaza (exit 2). Un plan que imprime un comando inválido es un
 * plan que miente. Los campos de las entidades viejas no tienen guión: devuelven su nombre.
 */
export function banderaDeCampo(campo) {
  return BANDERA_DE_CAMPO[campo] ?? String(campo);
}

/** Inversa de `banderaDeCampo` sobre las dos entidades nuevas (`dia-pago` → `dia_pago`). */
export function campoDeBandera(bandera) {
  const b = String(bandera);
  for (const [campo, band] of Object.entries(BANDERA_DE_CAMPO)) if (band === b) return campo;
  return b;
}

/** Entrada de MAPEO (`campo → [columna, tipo]`) para la proyección de entidades. */
export function mapeoDeCampos(tabla) {
  return Object.fromEntries(Object.entries(tabla).map(([campo, d]) => [campo, [d.columna, d.tipo]]));
}

/**
 * GUARD de coherencia de un `ingreso`, evaluado sobre la fila RESULTANTE (lo que ya estaba
 * en el modelo + lo que este comando escribe), nunca sobre las banderas sueltas de la
 * invocación: `set-ingreso` es incremental, y juzgar sólo el comando de hoy dejaría pasar
 * una fila incoherente escrita en dos pasos.
 *
 * `modalidad` es OBLIGATORIA porque sin ella el monto no significa nada: un número sin decir
 * si es bruto o neto no se puede ni proyectar ni comparar contra un recibo.
 *
 * @param fila `{modalidad, bruto, neto}` en espacio de CAMPO (montos en centavos o null).
 * @returns {{ok:boolean, errores:string[]}} categorías, jamás valores.
 */
export function validarIngreso(fila) {
  const errores = [];
  const f = fila || {};
  const modalidad = f.modalidad ?? null;
  if (modalidad == null || String(modalidad).trim() === "") errores.push("modalidad-requerida");
  else if (!MODALIDADES.has(modalidad)) errores.push("modalidad-invalida");
  else if (modalidad === "modelo" && f.bruto == null) errores.push("modelo-sin-bruto");
  else if (modalidad === "observado" && f.neto == null) errores.push("observado-sin-neto");
  errores.push(...erroresDeCalendario(f));
  return { ok: errores.length === 0, errores };
}

const sinDeclarar = (v) => v == null || String(v).trim() === "";

/**
 * COHERENCIA DEL CALENDARIO DE ENTRADAS (enmienda 2026-09-05). Se evalúa sobre la fila
 * RESULTANTE igual que el resto, y sólo juzga lo que la fila DECLARA:
 *
 *  - `periodicidad_pago` NO es obligatoria. Las filas que ya existen no la tienen, y exigirla
 *    volvería inescribible un ingreso a medio declarar. Lo que sí pasa es que su ausencia se
 *    DECLARA al leer (`calendarioDePago` niega con motivo) en vez de suponerse `mensual`.
 *  - `quincenal` sin sus DOS días se rechaza: media quincena declarada es un calendario que
 *    dice menos entradas de las que hay, y nadie lo va a notar mirando el número.
 *  - los dos días IGUALES se rechazan: dos entradas el mismo día no es una quincena, es una
 *    captura repetida — y sumaría el sueldo dos veces en la misma fecha, callado.
 *  - un segundo día bajo `mensual` (o sin periodicidad) se rechaza: sería un número que nadie
 *    lee, la clase exacta que §E2 llama "un número que no se queja".
 */
function erroresDeCalendario(f) {
  const e = [];
  const per = f.periodicidad_pago ?? null;
  const d1 = f.dia_pago ?? null;
  const d2 = f.dia_pago_2 ?? null;

  if (!sinDeclarar(per) && !PERIODICIDADES_PAGO.has(String(per).trim())) {
    e.push("periodicidad-pago-invalida");
    return e; // sin una periodicidad válida, lo demás no se puede juzgar
  }
  if (per === "quincenal") {
    if (sinDeclarar(d1)) e.push("quincenal-sin-primer-dia");
    if (sinDeclarar(d2)) e.push("quincenal-sin-segundo-dia");
    if (!sinDeclarar(d1) && !sinDeclarar(d2) && Number(d1) === Number(d2)) e.push("quincena-con-dias-iguales");
  } else if (!sinDeclarar(d2)) {
    e.push(per === "mensual" ? "segundo-dia-en-pago-mensual" : "segundo-dia-sin-periodicidad");
  }
  return e;
}

/**
 * GUARD de coherencia de una `prestacion`, sobre la fila RESULTANTE (mismo criterio).
 *
 * FAIL-CLOSED en las dos referencias: `titular` tiene que ser una etiqueta de `ingreso` que
 * EXISTE y `cuenta_destino` una de `cuenta` que EXISTE. El anti-doble-conteo es ESTRUCTURAL:
 * una transferencia interna que acumula en una cuenta inventada crea un activo paralelo que
 * ninguna otra salida conoce, y ese dinero aparece dos veces o ninguna, según quién sume.
 *
 * @param fila  campos de la prestación resultante (espacio de CAMPO).
 * @param ctx   `{ingresos:string[], cuentas:string[]}` — etiquetas EXISTENTES en el modelo.
 */
export function validarPrestacion(fila, ctx = {}) {
  const errores = [];
  const f = fila || {};
  const ingresos = ctx.ingresos || [];
  const cuentas = ctx.cuentas || [];
  const vacio = (v) => v == null || String(v).trim() === "";

  if (vacio(f.titular)) errores.push("titular-requerido");
  else if (!ingresos.includes(f.titular)) errores.push("titular-inexistente");

  if (vacio(f.tipo)) errores.push("tipo-requerido");
  else if (!TIPOS_PRESTACION.has(f.tipo)) errores.push("tipo-invalido");

  if (vacio(f.clase_flujo)) errores.push("clase-flujo-requerida");
  else if (!CLASES_FLUJO.has(f.clase_flujo)) errores.push("clase-flujo-invalida");
  else if (f.clase_flujo === "transferencia-interna") {
    if (vacio(f.cuenta_destino)) errores.push("cuenta-destino-requerida");
    else if (!cuentas.includes(f.cuenta_destino)) errores.push("cuenta-destino-inexistente");
  } else if (f.clase_flujo === "reduce-vida" && vacio(f.desde)) errores.push("desde-requerido");

  if (!vacio(f.base_neto) && !BASES_NETO.has(f.base_neto)) errores.push("base-neto-invalida");
  return { ok: errores.length === 0, errores };
}

/**
 * Lectura de un `ingreso` para un consumidor: qué está DECLARADO y qué está AUSENTE, por
 * nombre de campo. No devuelve un solo valor — la ausencia es la respuesta, no un hueco que
 * el llamador rellena.
 * @param fila fila del ledger (espacio de COLUMNA).
 */
export function estadoDeIngreso(fila) {
  const declarados = [];
  const ausentes = [];
  for (const [campo, def] of Object.entries(CAMPOS_INGRESO)) {
    const v = fila?.[def.columna];
    (v == null || String(v).trim() === "" ? ausentes : declarados).push(campo);
  }
  return {
    etiqueta: fila?.etiqueta ?? null,
    modalidad: fila?.modalidad ?? null,
    declarados,
    ausentes,
    completo: ausentes.length === 0,
  };
}

/**
 * EL monto de un ingreso, o el motivo por el que no hay. **Jamás devuelve 0.**
 *
 * Es la puerta por la que un consumidor (el HTML de escenarios, la proyección de caja) pide
 * el número. Un `?? 0` en el llamador convertiría "no lo registré" en "gana cero" y la
 * proyección seguiría corriendo, sin una sola línea que lo diga. Acá el llamador recibe un
 * rechazo con motivo y tiene que decidir qué imprimir.
 *
 * `base` dice cuál de los dos montos mandó, para que la salida pueda declararlo.
 */
export function montoDeIngreso(fila) {
  const f = fila || {};
  const modalidad = f.modalidad ?? null;
  if (modalidad == null || !MODALIDADES.has(modalidad)) return { ok: false, motivo: "modalidad-ausente" };
  if (modalidad === "observado") {
    if (!Number.isInteger(f.neto_centavos)) return { ok: false, motivo: "neto-ausente" };
    return { ok: true, centavos: f.neto_centavos, base: "neto", modalidad };
  }
  if (!Number.isInteger(f.bruto_centavos)) return { ok: false, motivo: "bruto-ausente" };
  return { ok: true, centavos: f.bruto_centavos, base: "bruto", modalidad };
}

/**
 * EL CALENDARIO DE ENTRADAS de un ingreso, o el motivo por el que no hay.
 * **Jamás supone `mensual`, y jamás devuelve un día inventado.**
 *
 * Es la hermana de `montoDeIngreso` para la otra mitad de la pregunta: aquélla dice CUÁNTO,
 * ésta dice CUÁNDO y CUÁNTAS VECES. Y por la misma razón: un consumidor que leyera `dia_pago`
 * a pelo trataría a alguien con sueldo quincenal como si cobrara una vez al mes —la mitad de
 * las entradas en el día equivocado— y ninguna salida lo diría. Acá el llamador recibe un
 * rechazo con motivo y tiene que decidir qué imprimir.
 *
 * `periodicidad-no-declarada` NO es un error del dato: es el estado real de las filas que se
 * escribieron antes de que este campo existiera. Suponer `mensual` para taparlo sería inventar
 * el hecho que se está preguntando.
 *
 * LEAK-SAFE: días del mes y un conteo. Ni un peso.
 *
 * @param fila fila del ledger (espacio de COLUMNA).
 * @returns `{ok:true, periodicidad, dias:number[], entradasPorMes}` | `{ok:false, motivo}`
 */
export function calendarioDePago(fila) {
  const f = fila || {};
  const per = f.periodicidad_pago ?? null;
  if (sinDeclarar(per)) return { ok: false, motivo: "periodicidad-no-declarada" };
  if (!PERIODICIDADES_PAGO.has(String(per).trim())) return { ok: false, motivo: "periodicidad-invalida" };
  const periodicidad = String(per).trim();
  const dias = [f.dia_pago, ...(periodicidad === "quincenal" ? [f.dia_pago_2] : [])];
  if (dias.some((d) => !Number.isInteger(d))) return { ok: false, motivo: "dias-de-pago-ausentes", periodicidad };
  return { ok: true, periodicidad, dias, entradasPorMes: DIAS_POR_PERIODICIDAD[periodicidad] };
}

/**
 * La línea que una salida IMPRIME sobre el calendario de un ingreso — incluida la negativa.
 * Existe para que "no se sabe cuándo le pagan" tenga una forma escrita: un hueco que nadie
 * imprime es un hueco que nadie cierra. LEAK-SAFE.
 */
export function notaDeCalendario(fila) {
  const c = calendarioDePago(fila);
  const et = fila?.etiqueta ?? "(sin etiqueta)";
  if (c.ok) {
    return `ingreso ${et}: pago ${c.periodicidad} — ${c.entradasPorMes} entrada(s) al mes, día(s) ${c.dias.join(" y ")}`;
  }
  if (c.motivo === "dias-de-pago-ausentes") {
    return `ingreso ${et}: pago ${c.periodicidad} declarado, pero SIN sus días — el calendario de entradas no se puede armar`;
  }
  if (c.motivo === "periodicidad-invalida") {
    return `ingreso ${et}: periodicidad de pago fuera del vocabulario — el calendario de entradas no se puede armar`;
  }
  return `ingreso ${et}: NO declara cada cuándo le pagan — el calendario de entradas no se puede armar (no se supone mensual: decláralo con --periodicidad-pago)`;
}

/**
 * EFECTO declarado de una prestación, derivado de su CLASE. Cada clase produce un efecto
 * DISTINTO y una nota que la salida imprime: una prestación aceptada que no cambiara ninguna
 * salida sería un número que no se queja — registrado, invisible, y por lo tanto inútil.
 *
 * `contada:false` NO es un error: `latente` es una declaración legítima ("existe, no cuenta
 * todavía"). Lo que la cláusula prohíbe es que se calle.
 *
 * Los dos casos de SPEC-PL§C4 se declaran acá porque son SEMÁNTICA del dato, no aritmética
 * del consumidor: un fondo cuyo neto YA descuenta el aporte suma; uno cuyo neto lo incluye,
 * no (sumarlo sería el doble conteo). Sin `base_neto` no se puede saber cuál de los dos es,
 * así que no se cuenta y se dice por qué.
 *
 * LEAK-SAFE: etiquetas, clases, cuentas y meses. Ni un peso.
 */
export function efectoDePrestacion(fila) {
  const p = fila || {};
  const et = p.etiqueta ?? "(sin etiqueta)";
  const clase = p.clase_flujo ?? null;
  // Los MESES se imprimen en TODA nota que los tenga declarados. Un dato que la persona dio y
  // ninguna salida menciona es un dato que se perdió sin ruido — la misma clase de silencio
  // que `latente` obliga a romper. Los meses son leak-safe (son `MM`, no dinero).
  //
  // Se imprime el CONTEO además de los meses: "se dispone en 12,01" se lee como una ventana de
  // dos meses seguidos, y no lo es. "2 veces al año" es el hecho, y los meses son cuáles.
  const ventana = mesesDeDisposicion(p.dispone_en);
  const cola = ventana.length
    ? ` · se dispone ${ventana.length} ${ventana.length === 1 ? "vez" : "veces"} al año (${ventana.length === 1 ? "mes" : "meses"} ${ventana.join(",")})`
    : "";
  const no = (motivo, nota) => ({ etiqueta: et, clase, efecto: "no-contada", contada: false, motivo, nota: nota + cola });

  if (clase == null || !CLASES_FLUJO.has(clase)) {
    return no("clase-flujo-invalida", `prestación ${et}: sin clase de flujo declarada — no se cuenta`);
  }
  if (clase === "latente") {
    return no("latente", `prestación ${et}: latente, no contada`);
  }
  if (p.tipo === "fondo_ahorro") {
    if (p.base_neto == null || String(p.base_neto).trim() === "") {
      return no("base-neto-ausente", `prestación ${et}: fondo de ahorro sin base_neto — NO se cuenta (falta declarar si el neto ya descuenta el aporte)`);
    }
    if (p.base_neto === "neto-incluye-aporte") {
      return no("neto-incluye-aporte", `prestación ${et}: el neto declarado YA incluye el aporte — no se suma (sumarlo sería doble conteo)`);
    }
  }
  if (clase === "entrada-real") {
    return { etiqueta: et, clase, efecto: "suma-a-entradas", contada: true, motivo: null,
      nota: `prestación ${et}: entrada real — suma a las entradas de su mes (cadencia ${p.cadencia ?? "no declarada"})${cola}` };
  }
  if (clase === "transferencia-interna") {
    return { etiqueta: et, clase, efecto: "acumula-en-cuenta", contada: true, motivo: null,
      nota: `prestación ${et}: transferencia interna — no es entrada ni gasto; acumula en la cuenta ${p.cuenta_destino} (cadencia ${p.cadencia ?? "no declarada"})${cola}` };
  }
  return { etiqueta: et, clase, efecto: "baja-la-vida", contada: true, motivo: null,
    nota: `prestación ${et}: reduce la vida efectiva desde ${p.desde ?? "(mes no declarado)"} — no la restes a mano${cola}` };
}

/**
 * Las notas que una salida DEBE imprimir por las prestaciones que tocó u omitió. La regla de
 * `latente` ("toda salida que la omita lo DICE") se cumple sola: la omitida trae su nota.
 * @returns {string[]} líneas leak-safe.
 */
export function notasDePrestaciones(filas = []) {
  return filas.map((p) => efectoDePrestacion(p).nota);
}
