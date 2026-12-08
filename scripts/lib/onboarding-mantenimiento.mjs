// onboarding-mantenimiento — carril de actualización + drift (SPEC-onboarding§mantenimiento/
// §fallback-manual/§reconciliación-declarado).
//
// Mantiene lo que la entrevista sembró: detalle TIPADO de tarjetas (centavos/días), target+
// deadline de metas, targets de presupuesto; y el escape-hatch (§fallback-manual): llenar un
// slot faltante por el MISMO carril. Además surfacea el DRIFT declarado↔observado. Funciones
// PURAS, sin red (pasan la auditoría de SPEC-privacy-onboarding§1b).
//
// LEAK-SAFE: validaciones/drift devuelven CATEGORÍAS + dirección, nunca el valor/monto.

import { parseAmountToCentavos } from "./ingesta.mjs";
import {
  MODALIDADES, TIPOS_PRESTACION, CLASES_FLUJO, BASES_NETO, PERIODICIDADES_PAGO,
  RE_CADENCIA, RE_MES, RE_FECHA_ISO, RE_DISPONE_EN,
} from "./perfil-laboral.mjs";
import { CLASES_GASTO, PERIODICIDADES_GASTO } from "./gasto-fijo.mjs";
import { erroresDeCat } from "./cat.mjs";
import { VOCAB_PRIORITARIA, campoMapeado } from "./onboarding-proyeccion.mjs";
import { TIPOS_SEGURO, ESTADOS_SEGURO, PERIODICIDADES } from "./seguros.mjs";
import { CAMPOS_META, ESTADOS_META } from "./meta.mjs";

/**
 * Horizonte: mes (`YYYY-MM`), fecha completa (`YYYY-MM-DD`), o `indefinido`.
 *
 * `indefinido` es un VALOR, no la ausencia de uno. La renta no se termina de pagar, y eso
 * es el dato — no un dato que falta. Sin esta palabra el sistema no puede distinguir
 * "todavía no lo averigüé" de "no tiene fin", y el aviso de calendario incompleto quedaría
 * prendido para siempre por algo que ya está contestado.
 */
export const RE_DEADLINE = /^(\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|indefinido)$/i;
const diaValido = (d) => Number.isInteger(d) && d >= 1 && d <= 31;

/**
 * CONVENCIÓN DE SIGNO DEL SALDO — declarada 2026-08-08, ver SPEC-finanzas§signo-del-saldo.
 *
 *   saldo_centavos > 0  ⇒  DEBÉS vos
 *   saldo_centavos < 0  ⇒  TE DEBEN a vos (saldo a favor)
 *
 * Hasta hoy el sistema NO tenía convención: `Math.abs()` en utilizacion/ordenPayoff la
 * hacía invisible, y por eso convivían las dos (los fixtures de tarjetas.test.mjs usaban
 * negativo=deuda; los datos reales, positivo=deuda). Nadie lo notó porque ninguna salida
 * sumaba saldos. La primera suma las puso a competir.
 *
 * El guard: un saldo negativo es LEGÍTIMO (un reembolso después de pagar deja saldo a
 * favor) pero tiene que ser INTENCIONAL. Sin `saldo_a_favor: true` se rechaza, para que
 * un signo invertido por captura o por un adaptador de PDF nuevo no entre callado y
 * termine restando de un total. Fail-closed, como todo lo demás acá.
 */
export function validarTarjeta(t) {
  const e = [];
  if (!t || !Number.isInteger(t.saldo_centavos)) e.push("saldo-invalido");
  else if (t.saldo_centavos < 0 && t.saldo_a_favor !== true) e.push("saldo-negativo-sin-marca");
  if (!t || !Number.isInteger(t.limite_centavos) || t.limite_centavos < 0) e.push("limite-invalido");
  if (t && t.corte != null && !diaValido(t.corte)) e.push("corte-invalido");
  if (t && t.pago != null && !diaValido(t.pago)) e.push("pago-invalido");
  // D3 — el pago mínimo es OPCIONAL (null = no declarado, que no es cero) y, si está, un entero
  // de centavos ≥ 0. Misma regla que `VALIDADORES_CAMPO.pago_minimo`, del lado de la fila.
  if (t && t.pago_minimo_centavos != null && !(Number.isInteger(t.pago_minimo_centavos) && t.pago_minimo_centavos >= 0)) e.push("pago-minimo-invalido");
  // SPEC-finanzas§CAT — el par CAT+supuesto. La REGLA vive en `cat.mjs` y la comparten las dos
  // puertas que escriben una tarjeta (ésta y `set-tarjeta`): escrita dos veces, la que se
  // quedara atrás dejaría entrar un CAT sin su acotación por su lado.
  e.push(...erroresDeCat(t || {}));
  return { ok: e.length === 0, errores: e };
}

/**
 * LA FORMA de una meta (SPEC-finanzas§horizontes-H2): el guard que `set-meta` consulta sobre la fila
 * RESULTANTE. Estuvo HUÉRFANO hasta la puerta (su único llamador era su test); H2 manda reusarlo en
 * vez de estrenar una segunda copia de la regla.
 *
 * El plazo sigue `RE_DEADLINE` —la MISMA regla de `VALIDADORES_CAMPO.deadline`, la de `evento`—:
 * antes exigía `YYYY-MM-DD` y rechazaba `YYYY-MM`, así que el guard «reusado» habría sido otra
 * regla con el mismo nombre (C-4 del diseño de metas). Un plazo mensual es una respuesta legítima.
 *
 * Vacío sólo si la fila no declara NADA: una meta SIN objetivo es legítima (§horizontes-H3 la
 * declara `sin-target`; no se rellena), y una sin plazo también. Las REFERENCIAS (`depende_de`,
 * `cuenta`) necesitan el modelo y las juzga `referenciasDeMeta` (meta.mjs).
 */
export function validarMetaUpdate(m) {
  const e = [];
  const lleno = (v) => v != null && String(v).trim() !== "";
  if (!m || !Object.keys(CAMPOS_META).some((c) => lleno(m[c === "target" ? "target_centavos" : c]))) e.push("update-vacio");
  if (m && m.target_centavos != null && (!Number.isInteger(m.target_centavos) || m.target_centavos < 0)) e.push("target-invalido");
  if (m && lleno(m.deadline) && !RE_DEADLINE.test(String(m.deadline).trim())) e.push("deadline-invalido");
  if (m && lleno(m.orden) && !esOrden(m.orden)) e.push("orden-invalido");
  if (m && lleno(m.estado) && !ESTADOS_META.has(String(m.estado).trim())) e.push("estado-invalido");
  return { ok: e.length === 0, errores: e };
}

/** Lugar en la cadena: entero ≥ 1 (sin signo ni decimales). */
const esOrden = (v) => /^\d+$/.test(String(v).trim()) && Number(v) >= 1;

/** Valida una línea de presupuesto (categoría + monto). */
export function validarPresupuesto(p) {
  const e = [];
  if (!p || typeof p.categoria !== "string" || p.categoria.trim() === "") e.push("categoria-ausente");
  if (!p || !Number.isInteger(p.monto_centavos) || p.monto_centavos <= 0) e.push("monto-invalido");
  return { ok: e.length === 0, errores: e };
}

/**
 * Validadores por CAMPO. Un slot no es sólo "algo no vacío": cada campo tiene una forma.
 *
 * EL AGUJERO QUE CIERRA (medido 2026-08-09): `validarSlotFill` sólo comprobaba que el
 * valor no estuviera vacío. Le pasé al titular un comando de ejemplo con el placeholder
 * `LA_QUE_VISTE` —justamente para que reventara si lo pegaba sin sustituir— y **el
 * sistema lo aceptó**: guardó `tasa = "LA_QUE_VISTE"` y la marcó VERIFICADA con
 * `fuente=estado-de-cuenta`.
 *
 * Peor que un valor equivocado: un valor imposible con sello de verificado. Y el daño
 * era silencioso por partida doble, porque `tasaNumerica("LA_QUE_VISTE")` devuelve null,
 * así que `verificar` decía tasa✓ mientras la avalancha la trataba como tasa desconocida.
 * Dos subsistemas afirmando cosas opuestas del mismo campo.
 *
 * La doctrina de placeholders que fallan ruidoso dependía de un guard que NO EXISTÍA.
 */
const RANGO_TASA = [0, 200];   // % anual: 0 no es plausible como tasa contratada, 200 es techo generoso
const numeroDeTasa = (v) => Number(String(v).replace(",", ".").replace(/\s|%/g, ""));
export const VALIDADORES_CAMPO = {
  tasa: (v) => {
    const n = numeroDeTasa(v);
    return Number.isFinite(n) && n > RANGO_TASA[0] && n <= RANGO_TASA[1];
  },
  // SPEC-finanzas§CAT — MISMO rango que `tasa`, y a propósito. Este validador existe para
  // atajar `LA_QUE_VISTE`, no para opinar sobre lo que cobra un banco; el rango ESTRECHO del
  // CAT (`RANGO_PLAUSIBLE.cat`, lib/perfiles.mjs) es otro instrumento, y vigila otra cosa —
  // que un ancla no se haya deslizado a la tasa o a un 0% de una promoción a meses.
  cat: (v) => {
    const n = Number(String(v).replace(",", ".").replace(/\s|%/g, ""));
    return Number.isFinite(n) && n > RANGO_TASA[0] && n <= RANGO_TASA[1];
  },
  // D3 de SPEC-tablero§14 — el pago mínimo es un IMPORTE ≥ 0. Cero es un HECHO (una tarjeta sin
  // saldo no tiene mínimo) y se acepta; un negativo no significa nada —no hay «mínimo a favor»—
  // y se rechaza, en vez de heredar el validador genérico de `saldo`, que sí admite el signo.
  pago_minimo: (v) => { const c = parseAmountToCentavos(v); return Number.isInteger(c) && c >= 0; },
  // SPEC-finanzas§documentos-6 (migración 0042) — la mensualidad del CONTRATO de un préstamo: un
  // importe POSITIVO. Una mensualidad de cero no es un dato del contrato (un préstamo sin pagos no
  // tiene mensualidad que cruzar); lo que no se sabe se deja sin declarar.
  pago_mensual: (v) => { const c = parseAmountToCentavos(v); return Number.isInteger(c) && c > 0; },
  // `cat_supuesto` es TEXTO LIBRE sin validador, como `msi`: la acotación la redacta el banco
  // («sin IVA», «calculado al …», «para un saldo promedio de …») y no tiene forma que imponer.
  // Lo que NO es opcional es que exista cuando hay CAT, y eso lo exige `validarTarjeta`.
  corte: (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31,
  pago:  (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31,
  plazo: (v) => Number.isInteger(Number(v)) && Number(v) > 0,
  saldo:  (v) => Number.isInteger(parseAmountToCentavos(v)),
  limite: (v) => Number.isInteger(parseAmountToCentavos(v)),
  monto:  (v) => Number.isInteger(parseAmountToCentavos(v)),
  target: (v) => { const c = parseAmountToCentavos(v); return Number.isInteger(c) && c >= 0; },
  // `deadline` sostiene el HORIZONTE de un evento (hasta cuándo se paga el terreno, cuándo
  // es la boda). Sin validador, `--deadline "el año que viene"` entraba como texto libre y
  // el calendario lo iba a leer como una fecha que no existe — el mismo agujero que dejó
  // pasar `tasa = "LA_QUE_VISTE"`. Se aceptan `YYYY-MM` y `YYYY-MM-DD`: un horizonte
  // mensual es una respuesta legítima y forzar un día inventado es peor que no tenerlo.
  deadline: (v) => RE_DEADLINE.test(String(v).trim()),
  // `prioritaria` marca UNA deuda concreta para la excepción del orden de payoff
  // (SPEC-finanzas§estrategia-deuda, enmienda de marca concreta). Vocabulario CERRADO `si|no`:
  // sin él, `--prioritaria "1"` o `--prioritaria "quizás"` se guardarían y ninguna salida sabría
  // qué hacer con la marca — la misma familia que `tasa = "LA_QUE_VISTE"`.
  prioritaria: (v) => VOCAB_PRIORITARIA.has(String(v).trim()),
  // `msi`, `titular` y `descripcion` son texto libre a propósito: no hay forma que imponerles.

  // SPEC-PL§E3 — los campos del lado del ingreso. Los VOCABULARIOS CERRADOS se validan acá,
  // en la puerta por la que entra el valor: sin esto, `--clase-flujo transferencia_interna`
  // (guión bajo en vez de guión) se guardaba, y ninguna salida sabría qué hacer con esa
  // prestación — la misma familia que `tasa = "LA_QUE_VISTE"`, pero peor, porque el campo
  // decide si el dinero SUMA, ACUMULA o NO CUENTA.
  modalidad:   (v) => MODALIDADES.has(String(v).trim()),
  clase_flujo: (v) => CLASES_FLUJO.has(String(v).trim()),
  tipo:        (v) => TIPOS_PRESTACION.has(String(v).trim()),
  base_neto:   (v) => BASES_NETO.has(String(v).trim()),
  cadencia:    (v) => RE_CADENCIA.test(String(v).trim()),
  desde:       (v) => RE_MES.test(String(v).trim()),
  inicio:      (v) => RE_FECHA_ISO.test(String(v).trim()),
  // Enmienda 2026-09-05 — el calendario de ENTRADAS y la ventana de disposición. Mismo criterio
  // que arriba: el vocabulario y la forma se atajan en la puerta por la que entra el valor.
  // `dispone_en` es `MM[,MM]…`: si entrara como texto libre ("dic y enero"), sería un campo con
  // forma guardado sin ella — la familia de `tasa = "LA_QUE_VISTE"`.
  periodicidad_pago: (v) => PERIODICIDADES_PAGO.has(String(v).trim()),
  dia_pago_2: (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31,
  dispone_en: (v) => RE_DISPONE_EN.test(String(v).trim()),
  // > 0 y no sólo entero: un sueldo declarado en 0 (o en negativo) no es un sueldo. La forma
  // de decir "no tengo" es NO registrarlo — y entonces el lector lo declara ausente.
  bruto:  (v) => Number.isInteger(parseAmountToCentavos(v)) && parseAmountToCentavos(v) > 0,
  neto:   (v) => Number.isInteger(parseAmountToCentavos(v)) && parseAmountToCentavos(v) > 0,
  dia_pago: (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31,
  aguinaldo_dias:  (v) => Number.isInteger(Number(v)) && Number(v) > 0,
  dias_vacaciones: (v) => Number.isInteger(Number(v)) && Number(v) > 0,
  prima_vacacional_pct:    (v) => esPct(v),
  pct_destinado_aguinaldo: (v) => esPct(v),
  pct_propia:   (v) => esPct(v),
  pct_patronal: (v) => esPct(v),
  // `cuenta_destino` y `disponibilidad` no tienen forma: el primero se valida contra las
  // cuentas que EXISTEN (validarPrestacion, fail-closed), el segundo es texto descriptivo.
};

/** Porcentaje 0-100, decimales permitidos (un fondo de ahorro al 6.5% existe). */
function esPct(v) {
  const s = String(v).replace(",", ".").replace(/\s|%/g, "");
  const n = Number(s);
  return s !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
}

/**
 * El campo que un slot `entidad[etiqueta].campo` está llenando.
 *
 * El nombre del campo ADMITE DÍGITOS desde el 2026-09-05 (`dia_pago_2`, el segundo día de una
 * quincena). Antes `[a-z_]+` no llegaba al final de la cadena, la regex no matcheaba, el campo
 * volvía `null` y el valor entraba SIN pasar por su validador — un campo nuevo con un dígito en
 * el nombre habría esquivado el guard en silencio. Es estrictamente permisivo: un campo que la
 * tabla no conoce sigue sin validador (como siempre) y `parseSlotEntidad` lo manda a
 * `noMapeados`, que es donde tiene que caer.
 */
export function campoDeSlot(slot) {
  if (typeof slot !== "string") return null;
  const m = /\.([a-z0-9_]+)\s*$/i.exec(slot.trim());
  return m ? m[1] : null;
}

/** La ENTIDAD de un slot keyed (`gasto_fijo[terreno].clase_flujo` → `gasto_fijo`), o null si
 *  el slot no es keyed (los escalares del perfil no tienen entidad). */
export function entidadDeSlot(slot) {
  if (typeof slot !== "string") return null;
  const m = /^([a-z_]+)\[/.exec(slot.trim());
  return m ? m[1] : null;
}

/**
 * VALIDADORES QUE DEPENDEN DE LA ENTIDAD, no sólo del campo.
 *
 * `clase_flujo` existe en DOS entidades y su vocabulario NO es el mismo: en `prestacion`
 * decide qué pasa con dinero que ENTRA (entrada-real | transferencia-interna | reduce-vida |
 * latente) y en `gasto_fijo` qué pasa con dinero que SALE (gasto-real |
 * transferencia-interna). Un solo validador por nombre de campo tendría que aceptar la unión
 * de las dos listas, y entonces `prestacion[x].clase_flujo = gasto-real` pasaría el guard para
 * caer después en un `efectoDePrestacion` que no sabe qué es. La unión de dos vocabularios
 * cerrados es un vocabulario abierto en el peor lugar posible.
 *
 * Sólo se puede APRETAR, nunca aflojar: un campo sin entrada acá cae al validador compartido
 * de `VALIDADORES_CAMPO`, exactamente como antes.
 */
export const VALIDADORES_POR_ENTIDAD = {
  cuenta: { de_gasto: (v) => ["si", "no"].includes(String(v).trim()) },
  gasto_fijo: {
    clase_flujo: (v) => CLASES_GASTO.has(String(v).trim()),
    periodicidad: (v) => PERIODICIDADES_GASTO.has(String(v).trim()),
    mes_de_pago: (v) => /^\d{1,2}$/.test(String(v)) && Number(v) >= 1 && Number(v) <= 12,
  },
  // Decisión del capitán 2026-10-08 (hallazgo del PR 161): un préstamo SIN INTERESES —el familiar
  // al 0 %— es un hecho, no un placeholder; la tasa de un préstamo admite el CERO EXPLÍCITO. Lo que
  // NO cambia: una tasa ausente sigue siendo ausente (no se escribe 0 por omisión), una negativa se
  // niega, y la tarjeta conserva su piso estricto (`VALIDADORES_CAMPO.tasa`).
  prestamo: {
    tasa: (v) => {
      const n = numeroDeTasa(v);
      return String(v).trim() !== "" && Number.isFinite(n) && n >= RANGO_TASA[0] && n <= RANGO_TASA[1];
    },
  },
  seguro: {
    tipo: (v) => TIPOS_SEGURO.has(String(v).trim()),
    estado: (v) => ESTADOS_SEGURO.has(String(v).trim()),
    periodicidad_pago: (v) => PERIODICIDADES.has(String(v).trim()),
    prima: (v) => Number.isInteger(parseAmountToCentavos(v)) && parseAmountToCentavos(v) >= 0,
    suma_asegurada: (v) => Number.isInteger(parseAmountToCentavos(v)) && parseAmountToCentavos(v) >= 0,
    deducible: (v) => Number.isInteger(parseAmountToCentavos(v)) && parseAmountToCentavos(v) >= 0,
    coaseguro: (v) => esPct(v),
    vigencia_desde: (v) => RE_FECHA_ISO.test(String(v).trim()),
    vigencia_hasta: (v) => RE_FECHA_ISO.test(String(v).trim()),
  },
  // SPEC-finanzas§horizontes-H2 — los dos campos de FORMA que la meta estrenó (migración 0039). Por
  // entidad: `estado` también lo tiene `seguro` (§documentos), con OTRO vocabulario.
  meta: {
    orden: esOrden,
    estado: (v) => ESTADOS_META.has(String(v).trim()),
  },
};

/**
 * Valida un fallback de slot (§fallback-manual): slot y valor no vacíos, Y que el valor
 * tenga la FORMA del campo. Fail-closed sólo para los campos con validador declarado;
 * un campo sin validador (texto libre) pasa, como antes.
 */
export function validarSlotFill(slot, valor) {
  const e = [];
  if (typeof slot !== "string" || slot.trim() === "") e.push("slot-ausente");
  if (valor == null || String(valor).trim() === "") e.push("valor-ausente");
  if (e.length === 0) {
    const campo = campoDeSlot(slot);
    const entidad = entidadDeSlot(slot);
    if (entidad === "meta" && !campoMapeado(entidad, campo)) e.push("campo-no-mapeado");
    // La entidad manda cuando tiene algo que decir: el mismo nombre de campo puede llevar
    // vocabularios distintos en dos entidades (ver `VALIDADORES_POR_ENTIDAD`).
    const val = VALIDADORES_POR_ENTIDAD[entidad]?.[campo] ?? VALIDADORES_CAMPO[campo];
    if (val && !val(valor)) e.push(`valor-invalido-para-${campo}`);
  }
  return { ok: e.length === 0, errores: e };
}

/**
 * La fila RESULTANTE de un `set-<entidad>`: lo que la entidad va a quedar siendo si el
 * comando procede = lo que ya estaba en el modelo (`actual`, espacio de COLUMNA) pisado por
 * las banderas de esta invocación (`args`, espacio de BANDERA), devuelto en espacio de CAMPO.
 *
 * Existe porque `set-*` es INCREMENTAL: `--modalidad modelo` hoy y `--bruto` mañana son dos
 * comandos, y un guard que mirara sólo las banderas de hoy dejaría pasar una fila incoherente
 * escrita en dos pasos — que es la única forma en que las filas incoherentes aparecen.
 *
 * PURA. Los montos se convierten a centavos; el resto se recorta. Vacío ⇒ `null`, jamás 0.
 */
export function filaResultante(tabla, args = {}, actual = {}) {
  const out = {};
  for (const [campo, def] of Object.entries(tabla || {})) {
    const dado = args?.[def.bandera];
    if (dado != null && String(dado).trim() !== "") {
      out[campo] = def.tipo === "monto" ? parseAmountToCentavos(dado) : String(dado).trim();
      continue;
    }
    const previo = actual?.[def.columna];
    out[campo] = previo == null || String(previo).trim() === "" ? null : previo;
  }
  return out;
}

/** Parsea un monto MXN a centavos (reusa el parser del ledger). */
export function montoACentavos(raw) {
  return parseAmountToCentavos(raw);
}

/**
 * SPEC-F2§A2 — el conteo que el recibo de `set-<entidad>` imprime es el de LA entidad tocada.
 * Antes el recibo usaba un ternario `entidad === "tarjeta" ? tarjetas : prestamos`, que reportó
 * `cuenta=1` con 3 cuentas en el modelo (2026-08-11): un contador que existe y es FALSO es
 * exactamente la clase de número prohibido. Acá se selecciona por la entidad, sin ramas.
 * `conteos` es un mapa {tarjeta, prestamo, cuenta, gasto_fijo, evento} (lo arma el CLI vía
 * contarEntidad, así el lib sigue sin tocar sqlite). LEAK-SAFE: es un conteo, nunca un valor.
 */
export function conteoReportado(conteos, entidad) {
  return conteos?.[entidad];
}
