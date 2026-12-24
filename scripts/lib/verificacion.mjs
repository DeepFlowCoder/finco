// @ts-check
// verificacion — procedencia por campo del modelo del hogar.
//
// Un dato POBLADO no es un dato REAL. Este módulo es la diferencia entre las dos cosas.
// Funciones puras; el CLI decide qué mostrar.
//
// REGLA: un campo sin registro de verificación cuenta como NO VERIFICADO. La ausencia
// es el default inseguro, no el seguro — así no hay que acordarse de marcar lo dudoso.

import { CAMPOS_INGRESO, CAMPOS_PRESTACION } from "./perfil-laboral.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { tresNumeros, CIERRES } from "./tres-numeros.mjs";
import { CAMPOS_SEGURO } from "./seguros.mjs";

/**
 * SPEC-PL§E3 — `recibo-nomina` y `carta-oferta` entran al vocabulario. Las dos son DOCUMENTO
 * (papel del patrón con el número adentro), así que las dos VERIFICAN, igual que un estado de
 * cuenta. El form de nómina de §N1 NO es documento: es la palabra de una persona pasada a
 * papel, y entra como `declarado` — se registra, no verifica.
 */
export const FUENTES = new Set(["estado-de-cuenta", "portal", "contrato", "declarado", "recibo-nomina", "carta-oferta", "poliza"]);

/**
 * Sólo estas fuentes VERIFICAN. `declarado` = lo dijo el titular de memoria o a ojo: se
 * REGISTRA (para saber que alguien ya lo pensó) pero NO cuenta como verificado.
 *
 * Sin esta distinción, `--fuente declarado` daba el mismo ✓ que un dato copiado del
 * estado de cuenta, y entonces el tablero mentía con sello propio. Un dato auto-declarado
 * no es más confiable por haber pasado por un comando.
 */
export const FUENTES_QUE_VERIFICAN = new Set(["estado-de-cuenta", "portal", "contrato", "recibo-nomina", "carta-oferta", "poliza"]);

/** Campos que importan por entidad, y qué se rompe si son falsos. */
export const CAMPOS = {
  tarjeta: {
    saldo:  "cuánto debes — sostiene bola de nieve y utilización",
    limite: "tu línea — sostiene el % de utilización",
    tasa:   "el interés — sostiene TODO el orden por avalancha",
    corte:  "día de corte — sostiene el calendario y la fecha de los movimientos del PDF",
    pago:   "fecha límite de pago — sostiene la alerta de vencimiento",
    // SPEC-finanzas§CAT. Está en CAMPOS porque un CAT que nadie puede rastrear hasta un
    // documento es un porcentaje de origen desconocido. NO sostiene ningún cálculo — el
    // orden de la avalancha lo sigue decidiendo `tasa` — y eso es a propósito: lo que
    // sostiene es la COMPARACIÓN entre emisores, que es lo único para lo que el CAT existe.
    cat:    "el costo anual total que PUBLICA el emisor — sostiene la comparación entre tarjetas, y nada más",
    // D3 de SPEC-tablero§14 — el TERCER número de la ficha (mínimo · para no generar intereses ·
    // deuda total). No se deriva de los otros dos: lo imprime el estado y cambia en cada corte.
    pago_minimo: "el piso que evita recargo — sostiene el paso de mínimos",
  },
  prestamo: {
    monto: "saldo del préstamo — sostiene su lugar en el orden",
    tasa:  "el interés — sostiene la comparación contra las tarjetas",
    plazo: "plazo restante",
    // SPEC-finanzas§documentos-6 (migración 0042) — la mensualidad que imprime el CONTRATO. No
    // sostiene ningún cálculo: la derivada sigue mandando; ésta sólo se CRUZA contra ella. Cuenta
    // SÓLO si está presente (`CAMPOS_OPCIONALES`): sin contrato no hay hueco que abrir.
    pago_mensual: "la mensualidad del contrato — sostiene el cruce contra la derivada, y nada más",
  },
  // SPEC-F1§B2 — el lado del activo y los campos hoy inverificables entran al registro.
  // La extensión es de DATOS, no de mecanismo: estadoDeEntidad/resumen/validarMarcado son
  // genéricos sobre CAMPOS. Cierra el item verif.no-cubrible-* (roadmap F1) que el checklist señala.
  cuenta:     { saldo:    "cuánto HAY — el lado del activo de la proyección de caja" },
  gasto_fijo: { monto:    "el gasto comprometido del mes — sostiene el neto proyectado" },
  evento:     { deadline: "la fecha del compromiso — sostiene el calendario y la caja acumulada" },
  // SPEC-PL§E3 — el lado del INGRESO. Son los campos que un DOCUMENTO puede respaldar
  // (recibo de nómina, carta de oferta). Quedan FUERA a propósito: `modalidad` (es una
  // declaración sobre la fila, no un hecho del papel) y `pct_destinado_aguinaldo` (es una
  // DECISIÓN del hogar — ningún documento la confirma, y pedir que se verifique sería pedir
  // que alguien firme una intención).
  ingreso: {
    bruto:                "el bruto de la carta/recibo — sostiene el neto modelo y el aguinaldo",
    neto:                 "el neto observado del recibo — sostiene la caja del mes",
    // El calendario de entradas necesita las TRES cosas, no sólo el día: cada cuándo le pagan,
    // y los días que eso implica. `periodicidad_pago` entra acá —y `modalidad` no— porque SÍ es
    // un hecho del papel: el recibo de nómina imprime el período que cubre.
    periodicidad_pago:    "cada cuándo le pagan — decide cuántas entradas al mes tiene el calendario",
    dia_pago:             "cuándo cae — sostiene el calendario de entradas",
    dia_pago_2:           "el segundo día de la quincena — sin él, la mitad de las entradas no existe",
    inicio:               "la fecha de ingreso — sostiene el prorrateo del primer aguinaldo",
    aguinaldo_dias:       "días de aguinaldo — sostiene el aguinaldo y el factor de integración",
    dias_vacaciones:      "días de vacaciones — sostiene el factor de integración",
    prima_vacacional_pct: "prima vacacional — sostiene el factor de integración",
  },
  prestacion: {
    monto:        "cuánto es la prestación — sostiene la entrada o la transferencia de su mes",
    pct_propia:   "el aporte propio — sostiene el fondo de ahorro",
    pct_patronal: "el aporte patronal — sostiene el fondo de ahorro",
  },
  seguro: {
    prima: "la prima por ocurrencia — sostiene el compromiso mensual",
    periodicidad_pago: "cada cuándo vence la prima — sostiene su mensualización",
    vigencia_hasta: "hasta cuándo cubre la póliza — sostiene su vigencia",
    suma_asegurada: "cuánto cubre la póliza",
    deducible: "el deducible contractual",
    coaseguro: "el porcentaje contractual de coaseguro",
  },
};

/**
 * Entidades cuyos campos se cuentan SÓLO cuando la fila los TIENE.
 *
 * En las cinco entidades viejas, un campo vacío es un campo que falta y el aviso es correcto.
 * En `ingreso` no: la `modalidad` decide cuál de los dos montos existe, así que una fila
 * `modelo` NO tiene neto y jamás lo va a tener. Contarlo como "nunca verificado" sería un
 * aviso que grita por algo imposible, y un aviso así enseña a ignorar los avisos —
 * exactamente lo que `confianzaDeSalida` ya documenta en su nota de ALCANCE.
 *
 * NO es un agujero: la AUSENCIA de estas entidades la declara su propio lector
 * (`estadoDeIngreso`/`montoDeIngreso`, perfil-laboral.mjs), que devuelve el campo faltante por
 * nombre y rechaza en vez de devolver 0. Acá se responde otra pregunta: de lo que SÍ está
 * registrado, ¿qué está respaldado por un documento?
 */
export const CAMPOS_SOLO_SI_PRESENTES = new Set(["ingreso", "prestacion"]);
/**
 * Campos SUELTOS que cuentan sólo si están presentes, en entidades que cuentan todos los demás
 * (`entidad.campo`). `prestamo.pago_mensual` (migración 0042): un préstamo sin contrato leído no
 * tiene mensualidad del contrato, y eso no es un hueco — es que no hay papel con qué cruzar.
 */
export const CAMPOS_OPCIONALES = new Set(["prestamo.pago_mensual"]);

/**
 * Campo → columna del ledger, para TODAS las entidades verificables.
 *
 * Las de nómina se derivan de su propia tabla (`bruto` vive en `bruto_centavos`), así no
 * pueden divergir. Las cinco viejas se declaran acá porque no tienen tabla equivalente —
 * y se declaran UNA vez: `verificar marcar-lote` llevaba su propia copia de este mapa, con
 * los mismos siete pares escritos a mano. Dos mapas del mismo hecho es un campo nuevo
 * cubierto de un lado y no del otro, y del lado que falta la herramienta certifica un vacío.
 */
const COLUMNA_DE_CAMPO = {
  tarjeta: { saldo: "saldo_centavos", limite: "limite_centavos", tasa: "tasa", corte: "corte", pago: "pago", pago_minimo: "pago_minimo_centavos" },
  prestamo: { monto: "monto_centavos", tasa: "tasa", plazo: "plazo", pago_mensual: "pago_mensual_centavos" },
  cuenta: { saldo: "saldo_centavos" },
  gasto_fijo: { monto: "monto_centavos" },
  evento: { deadline: "deadline" },
  ingreso: Object.fromEntries(Object.entries(CAMPOS_INGRESO).map(([c, d]) => [c, d.columna])),
  prestacion: Object.fromEntries(Object.entries(CAMPOS_PRESTACION).map(([c, d]) => [c, d.columna])),
  seguro: Object.fromEntries(Object.entries(CAMPOS_SEGURO).map(([c, d]) => [c, d.columna])),
};
const valorDeCampo = (entidad, campo, fila) => fila?.[COLUMNA_DE_CAMPO[entidad]?.[campo] ?? campo];

/** La columna del ledger donde vive un campo verificable (o el nombre del campo). */
export function columnaDeCampo(entidad, campo) {
  return COLUMNA_DE_CAMPO[entidad]?.[campo] ?? campo;
}

/**
 * Por qué este campo NO tiene un valor que atestiguar. `null` = SÍ lo tiene.
 *
 * Existe porque verificar y TECLEAR son dos actos distintos y el sistema los tenía pegados:
 * el único camino para sellar la procedencia de un valor correcto era volver a escribirlo,
 * y reteclear un número bueno es una oportunidad de dedazo justo mientras se hace el gesto
 * de darle más confianza. Separarlos exige saber, sin ambigüedad, si hay algo que atestiguar.
 *
 * Los dos motivos salen del guard que `marcar-lote` ya tenía (y que `marcar` a secas NO
 * tenía): un campo VACÍO no se certifica —una verificación que verifica la nada es peor que
 * no tenerla, porque después nadie vuelve a mirar ese campo— y un `limite` en cero no es una
 * línea de crédito, es el hueco todavía sin llenar.
 *
 * LEAK-SAFE: devuelve una CATEGORÍA o `null`. El valor no sale de acá.
 */
export function motivoSinValor(entidad, campo, fila) {
  const v = valorDeCampo(entidad, campo, fila);
  if (v == null || String(v).trim() === "") return "campo-vacio";
  if (campo === "limite" && Number(v) <= 0) return "limite-en-cero";
  return null;
}

/**
 * QUÉ SIGNIFICA cada categoría de `motivoSinValor`, en palabras y UNA sola vez.
 *
 * La frase estaba escrita DOS veces —`ARREGLO_SIN_ATESTIGUAR` (`atestiguar.mjs`) y `MOTIVOS`
 * (`verificar-pantalla.mjs`)— con dos redacciones que ya casi coincidían, y el recibo 0199 le
 * agregó un tercer consumidor (`rastroDeSinValor`, el renglón). Tres copias de la misma
 * explicación se separan, y la que se queda atrás le explica mal al capitán por qué el sistema
 * se niega. Acá vive el SIGNIFICADO desnudo; cada superficie le pega su propio marco (el
 * arreglo lleva su comando, el renglón lleva su rótulo).
 *
 * Vocabulario CERRADO, hermano de `GLOSA_DE_CONTADOR`: una categoría nueva sin entrada acá
 * sale igual —con su kebab— en vez de desaparecer.
 *
 * LEAK-SAFE: son literales fijos. Ninguno interpola un valor del modelo.
 */
export const GLOSA_DE_SIN_VALOR = {
  "campo-vacio": "el modelo no tiene nada guardado en este campo",
  "limite-en-cero": "un límite en cero no es una línea de crédito, es el hueco sin llenar",
};

/** ¿Hay un valor registrado que se pueda atestiguar? Es `motivoSinValor` en positivo. */
export function hayValor(entidad, campo, fila) {
  return motivoSinValor(entidad, campo, fila) === null;
}

/**
 * Qué campos necesita cada salida para no estar mintiendo.
 * Declarado acá, no hardcodeado en cada CLI: si mañana una herramienta usa un campo
 * nuevo, se agrega en un solo lugar y el aviso aparece solo.
 */
export const DEPENDENCIAS = {
  "calendario-pagos":  { tarjeta: ["corte", "pago"] },
  // La vista POR CORTE (`--cortes`) rinde CIFRAS, no sólo fechas: cuánto vence en cada
  // vencimiento sale de `saldo` menos el diferido a meses. Se declara APARTE de
  // `calendario-pagos` en vez de agrandarle la lista: aquella vista no imprime un peso por
  // default y cerrarla por un saldo sin verificar sería un aviso que grita por nada. Una
  // salida que toma prestada la confianza de otra miente en cuanto divergen.
  "cortes-de-pago":    { tarjeta: ["corte", "pago", "saldo"] },
  "estrategia-deuda:avalancha":     { tarjeta: ["tasa"], prestamo: ["tasa"] },
  "estrategia-deuda:bola-de-nieve": { tarjeta: ["saldo"], prestamo: ["monto"] },
  "estrategia-deuda:utilizacion":   { tarjeta: ["saldo", "limite"] },
  // El total depende de los MISMOS campos que la bola de nieve, pero se declara aparte:
  // el día que incluya algo más (una cuenta, un activo), esta línea es donde se ve.
  // Una salida que toma prestada la confianza de otra miente en cuanto divergen.
  "deuda-total":                    { tarjeta: ["saldo"], prestamo: ["monto"] },

  // SPEC-tablero§9 — los paneles de la hoja única. Se declaran ACÁ, no adentro del
  // render, que es justo para lo que existe este mapa ("si mañana una herramienta usa un
  // campo nuevo, se agrega en un solo lugar y el aviso aparece solo"). Cada panel declara
  // los campos que sus CIFRAS necesitan para no estar mintiendo — ni uno más: una
  // dependencia de más cierra un panel por algo que no afecta a su número, y un aviso que
  // grita por nada enseña a ignorar los avisos.
  "tablero:deuda-tarjetas":  { tarjeta: ["saldo", "limite", "tasa"] },   // total + uso del límite + interés del mes
  "tablero:tabla-tarjetas":  { tarjeta: ["saldo", "limite", "tasa", "corte", "pago"] }, // las cinco columnas
  "tablero:patrimonio":      { cuenta: ["saldo"] },                      // la línea de 12 meses y el colchón
  "presupuesto:piso-caja":   { cuenta: ["saldo"] }, // sólo las declaradas de gasto, sin cuentas de metas.
  "tablero:vida":            { gasto_fijo: ["monto"] },                  // los cuatro cuadrantes
  "tablero:prestamos":       { prestamo: ["monto", "tasa"] },            // el pie de la tabla de tarjetas
  // El panel de gestión de deuda: el orden (avalancha lee tasa, bola de nieve lee saldo) y
  // el abono para saldar en M (lee saldos y tasas). La unión de ambas cosas, ni un campo más.
  "tablero:gestion-deuda":    { tarjeta: ["saldo", "tasa"], prestamo: ["monto", "tasa"] },

  // SPEC-tablero§14-E — la vista «Pagos y deuda». Las decide el CONSTRUCTOR
  // (`pagos-modelo.mjs`), jamás la vista. Ni un campo de más. Las DECLARACIONES (disponible,
  // abono extra, diferido declarado) NO entran: su fuente es siempre `declarado` y la celda ya
  // lo dice — gatear por ellas cerraría el veredicto para siempre (lo mismo que §5 resolvió).
  "pagos:veredicto": { tarjeta: ["saldo", "pago"] },                    // `cabe` suma pagos de corte por fecha
  "pagos:ficha":     { tarjeta: ["saldo", "pago", "corte", "tasa"] },   // fila por fila, con `soloEtiquetas`
  "pagos:agenda":    { tarjeta: ["pago", "corte"] },                    // sólo fechas
  "pagos:plan":      { tarjeta: ["saldo", "tasa"], prestamo: ["monto", "tasa"] }, // = tablero:gestion-deuda
  "seguros:cobertura": { seguro: ["vigencia_hasta", "prima"] },
  "compromisos:seguros": { seguro: ["prima", "periodicidad_pago"] },
};

/**
 * Caducidad por campo, en días. `null` = no caduca.
 *
 * Un SALDO verificado hace dos meses no está verificado: cambió. Una TASA o un día de
 * CORTE verificados hace dos meses siguen valiendo — son estables por contrato. Tratar
 * a los dos igual es la diferencia entre una marca útil y un sello decorativo.
 */
export const CADUCA_DIAS = {
  "tarjeta.saldo": 35,   // un ciclo de estado de cuenta
  "prestamo.monto": 35,
  // LA TASA SÍ CAMBIA. Acá decía que no caducaba "porque es contractual" — falso, y
  // medido: 8 estados de Amex dieron 5 tasas distintas en 8 meses, monótonas a la baja
  // (ciclo de recortes de Banxico 2026). Una tasa verificada hace medio año no está
  // verificada: cambió, igual que un saldo.
  // 95 días ≈ un trimestre, tres ciclos. Es un JUICIO, no una medición: la tasa se
  // movió cada ~2 meses, pero lo que sostiene es el ORDEN de la avalancha, y el orden
  // aguanta más que los valores porque las tasas del mercado se mueven juntas. Si el
  // aviso resulta ruidoso o tardío, este número es el que hay que tocar.
  "tarjeta.tasa": 95,
  "prestamo.tasa": 95,
  // El CAT se mueve porque lo mueve la tasa que lo compone, así que caduca igual que ella.
  // Mismo JUICIO declarado que el 95 de arriba, y por el mismo motivo: si el aviso resulta
  // ruidoso o tardío, este número es el que se toca. Lo que NO se puede es dejarlo sin
  // caducidad «porque lo publica el banco»: un CAT de hace un año sigue impreso en un PDF
  // viejo y ya no es el costo de esa tarjeta.
  "tarjeta.cat": 95,
  // D3 de SPEC-tablero§14 — el pago mínimo es de UN corte: el del mes que viene es otro número.
  // Un ciclo de estado de cuenta, igual que el saldo del que sale.
  "tarjeta.pago_minimo": 35,
  // SPEC-F1§B2 — caduca lo que el mundo mueve; estable lo que un contrato fija.
  "cuenta.saldo": 35,       // tipo saldo: un ciclo de estado; un saldo de hace dos meses cambió.
  // JUICIO, no medición: renta y servicios se re-pactan anualmente. Si el aviso resulta
  // ruidoso o tardío, este número es el que se toca (misma nota honesta que el 95 de la tasa).
  "gasto_fijo.monto": 365,
  "seguro.prima": 365,
  "seguro.suma_asegurada": 365,
  "seguro.deducible": 365,
  "seguro.coaseguro": 365,
  "seguro.estado": 365,
  // SPEC-PL§E3 — los campos de `ingreso`/`prestacion` NO caducan, y es un JUICIO declarado, no
  // un olvido: un sueldo no se mueve solo (cambia por un aumento, y un aumento cambia el VALOR,
  // que ya borra la marca por el mecanismo de invalidación-por-valor). Su re-calibración tiene
  // su propio carril y su propio disparador: `drift-ingreso` contra el primer recibo real
  // (SPEC-PL§N2), decidido por el titular. Poner acá un número lo convertiría en un aviso periódico
  // que nadie puede satisfacer sin ir a pedir un papel que no cambió.
  // estables (sin caducidad): limite, corte, pago; y `evento.deadline` — una fecha pactada no
  // envejece; si cambia, cambia el VALOR y el mecanismo de invalidación por valor borra la marca.
  // `prestamo.plazo` NO está acá y NO es estable: ver CAMPOS_CONTADOR abajo.
};

/**
 * CAMPOS DE CUENTA REGRESIVA: no envejecen — DECRECEN, y el decrecimiento se CALCULA.
 *
 * `prestamo.plazo` está documentado arriba como "plazo restante", y hasta hoy figuraba en la
 * lista de campos estables. Las dos cosas no pueden ser ciertas: 36 meses restantes
 * verificados hoy son 30 dentro de seis. Es el mismo error que ya se cazó con la tasa
 * —"no caduca porque es contractual", falso y medido— pero con una diferencia que cambia
 * el arreglo: acá NO hay nada que ir a mirar de nuevo. La verificación ya guarda
 * `verificado_en`, así que el valor de hoy se deriva:
 *
 *     restantes_hoy = valor_verificado − meses_transcurridos_desde(verificado_en)
 *
 * Tratarlo como caducidad ("andá a re-verificarlo cada N días") sería pedirle al titular que
 * llame al banco para averiguar el paso del tiempo.
 */
export const CAMPOS_CONTADOR = new Set(["prestamo.plazo"]);

export function esContador(entidad, campo) {
  return CAMPOS_CONTADOR.has(`${entidad}.${campo}`);
}

/** Meses COMPLETOS transcurridos entre dos ISO `YYYY-MM-DD`. Negativo si `b` es anterior. */
export function mesesTranscurridos(a, b) {
  const pa = String(a).slice(0, 10).split("-").map(Number);
  const pb = String(b).slice(0, 10).split("-").map(Number);
  if (pa.length < 3 || pb.length < 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) return null;
  let m = (pb[0] - pa[0]) * 12 + (pb[1] - pa[1]);
  if (pb[2] < pa[2]) m -= 1;   // el mes no se cumplió todavía
  return m;
}

/**
 * Valor de HOY de un campo contador, a partir de (valor verificado, fecha de verificación).
 *
 * FAIL-CLOSED en los dos bordes que importan:
 *  - sin fecha de verificación no hay ancla ⇒ `sin-ancla`. Un contador sin fecha no es un
 *    horizonte, es un número suelto, y dibujarlo en un calendario sería inventarlo.
 *  - si el descuento lo deja en cero o menos ⇒ `agotado`: o el préstamo terminó, o el
 *    registro quedó viejo. Las dos requieren que alguien mire, y ninguna es un horizonte.
 */
export function contadorHoy(valorVerificado, verificado_en, hoy) {
  const n = Number(valorVerificado);
  if (!Number.isInteger(n) || n <= 0) return { ok: false, motivo: "valor-invalido" };
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(verificado_en || ""))) return { ok: false, motivo: "sin-ancla" };
  const meses = mesesTranscurridos(verificado_en, hoy);
  if (meses == null) return { ok: false, motivo: "fecha-invalida" };
  if (meses < 0) return { ok: false, motivo: "verificado-en-el-futuro" };
  const restantes = n - meses;
  if (restantes <= 0) {
    return { ok: false, motivo: "agotado", meses_transcurridos: meses, verificado: n };
  }
  return { ok: true, restantes, meses_transcurridos: meses, verificado: n };
}

// IDENTIDAD (recibo 2026-09-21): la clave de una verificación usa la etiqueta NORMALIZADA,
// no el string crudo. Sin esto, una marca escrita con la ortografía no-canónica de una
// etiqueta (`terreno`) no cubría la fila canónica (`Terreno`) que la proyección deja tras
// fusionar el par — el set-evento que UNIFICA dejaba el deadline sin verificar, y el hueco
// seguía abierto con cara de nunca-verificado. La ausencia de marca y una marca que no casa
// se ven iguales; normalizar acá las distingue de verdad.
const clave = (e, et, c) => `${e}|${normalizarEtiqueta(et)}|${c}`;

/**
 * ─── EL ORIGEN DE UNA MARCA: ¿la escribió la INGESTA, o la escribió una persona? ─────
 *
 * `verificacion.nota` es la ÚNICA columna que `leerVerificaciones` devuelve y que ninguna
 * derivación reenviaba: `estadoDeEntidad` emitía `fuente` y `verificado_en` y la TIRABA, así
 * que llegaba a CERO de las seis superficies del rastro de la marca.
 *
 * Y adentro de esa columna vive un hecho que NO es prosa: la lectura de una ingesta aceptada
 * (`observacionDeSaldoDesdeEstado`) —el único camino del repo que marca un campo SIN que nadie
 * teclee nada— sella con una nota de prefijo DECLARADO (la deriva `marcaDeDato` desde I6). Sus
 * condiciones son las más duras del repo: capa de TEXTO (no OCR), bloque de totales verificable,
 * CUADRE exacto, el estado dentro de su vigencia, y la resolución con lo vigente. La del capitán
 * pide una `s`.
 *
 * MEDIDO el 2026-09-21 sobre dos `tarjeta.saldo` con la MISMA fuente (`estado-de-cuenta`) y la
 * MISMA fecha, una escrita por la ingesta y otra por el capitán: el contrato del paso 1 rendía
 * los dos campos BYTE A BYTE iguales (salvo el ordinal), y las cuatro caras —`listar`,
 * `listar --plan`, `ops/verificar.sh` y las dos pantallas— también. `automática` aparecía 0
 * veces en los 24 195 bytes de «Los Huecos».
 *
 * NO VIAJA LA NOTA, VIAJA SU DERIVACIÓN DECLARADA, y por eso se lee acá y en ningún otro sitio:
 * la nota es texto LIBRE del capitán (`verificar marcar --nota "…"`) y puede llevar una cifra
 * adentro. Lo que sale es una CATEGORÍA de vocabulario cerrado más —sólo cuando la nota es la
 * NUESTRA— el período, y **el período se publica únicamente si tiene forma `AAAA-MM`**: así lo
 * que se republica es el sufijo de un prefijo que escribimos nosotros, nunca prosa ajena. Es el
 * mismo recurso de `contadorPublicable` (lo categórico sobrevive, el valor se omite).
 *
 * FAIL-CLOSED HACIA `no-declarado`: sólo la nota con NUESTRO prefijo rinde `automatica`.
 * Afirmar «la escribió la ingesta» de una marca que no lo dice sería atribuirle a un campo la
 * evidencia más fuerte del repo sin tenerla — el error en la dirección que tranquiliza.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const PREFIJO_NOTA_AUTOMATICA = "auto: estado de cuenta ";

/** La nota que la ingesta escribe. UNA definición: la escribe `marcaDeDato` (lectura de ingesta) y la
 *  lee `origenDeMarca`, y dos plantillas del mismo prefijo dejan el origen MUDO sin que nada falle. */
export function notaDeMarcaAutomatica(periodo) {
  return `${PREFIJO_NOTA_AUTOMATICA}${String(periodo ?? "").trim()}`;
}

/**
 * LA NOTA DE UNA MARCA NACIDA DE UN DOCUMENTO REGISTRADO (SPEC-finanzas§documentos-5, PR 4): la
 * escribe la LECTURA (`documentos.mjs leer`) y lleva la huella ENTERA del documento, que es lo que
 * reconocen el retiro y «sin leer» (`citaDocumento`, `documentos.mjs`). Hermana de
 * `notaDeMarcaAutomatica`: UNA plantilla, que escribe la lectura y lee `origenDeMarca`.
 */
export const PREFIJO_NOTA_DOCUMENTO = "doc: documento ";

/** La nota de la lectura. Sin una huella sha256 entera NO hay nota: `null`, jamás una a medias. */
export function notaDeDocumento(sha) {
  const s = String(sha ?? "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(s) ? `${PREFIJO_NOTA_DOCUMENTO}${s}` : null;
}

/** Vocabulario CERRADO del origen de una marca. `no-declarado` NO dice «la escribió una
 *  persona»: dice que la marca no declara haber nacido de la ingesta ni de un documento
 *  registrado, que es todo lo que se sabe. */
export const ORIGENES_DE_MARCA = ["automatica", "documento", "no-declarado"];

/**
 * El origen de una marca, derivado de su nota. Devuelve `{origen, periodo}` — `periodo` es
 * `null` salvo que la nota sea la de la ingesta Y su sufijo tenga forma `AAAA-MM`. Una nota de
 * documento rinde `documento` sólo con la huella ENTERA detrás del prefijo; la huella NO viaja
 * (es un identificador del archivo, `§documentos-6`: no cruza).
 */
export function origenDeMarca(nota) {
  const t = typeof nota === "string" ? nota : "";
  if (t.startsWith(PREFIJO_NOTA_DOCUMENTO) && /^[0-9a-f]{64}$/.test(t.slice(PREFIJO_NOTA_DOCUMENTO.length))) {
    return { origen: "documento", periodo: null };
  }
  if (!t.startsWith(PREFIJO_NOTA_AUTOMATICA)) return { origen: "no-declarado", periodo: null };
  const suf = t.slice(PREFIJO_NOTA_AUTOMATICA.length).trim();
  return { origen: "automatica", periodo: /^\d{4}-\d{2}$/.test(suf) ? suf : null };
}

/**
 * EL ESTADO DE UN CAMPO, EN UNA SOLA DEFINICIÓN.
 *
 * Los cuatro valores ya existían, derivados a mano en TRES sitios con la misma cascada:
 * `resumen` (el motivo de un faltante), `slotsVerificables` (el motivo de un slot) y el glifo
 * que imprime `verificar listar`. Tres copias de la misma regla son una regla que un día se
 * separa, y del lado que se queda atrás un campo VENCIDO se pinta como si nunca se hubiera
 * mirado — o peor, al revés. Acá se escribe una vez y las tres puertas la consumen.
 *
 * El ORDEN de la cascada es la regla: `verificado` ya excluye vencido y sólo-declarado
 * (`estadoDeEntidad` lo calcula así), y entre los tres negativos `vencido` gana porque es el
 * más informativo — hubo una marca, y envejeció.
 *
 * LA AUSENCIA ES EL DEFAULT INSEGURO: un campo sin registro cae en `nunca-verificado`, jamás
 * en un estado neutro. No hay quinto valor para "no se sabe".
 */
export const ESTADOS_DE_CAMPO = ["verificado", "vencido", "solo-declarado", "nunca-verificado"];

/** El estado de un campo ya evaluado por `estadoDeEntidad`. Uno de `ESTADOS_DE_CAMPO`. */
export function estadoDeCampo(c) {
  if (c?.verificado) return "verificado";
  if (c?.vencido) return "vencido";
  if (c?.solo_declarado) return "solo-declarado";
  return "nunca-verificado";
}

/**
 * El glifo de cada estado, para las superficies que dibujan. Va acá —junto al estado— y no
 * interpolado en el CLI, para que la pantalla y la terminal no puedan usar vocabularios
 * distintos para el mismo hecho. El símbolo NO es el estado: quien decida por color o por
 * forma debe leer `estado`, que es el dato.
 */
export const SIMBOLO_DE_ESTADO = {
  "verificado": "✓",
  "vencido": "⏰",
  "solo-declarado": "~",
  "nunca-verificado": "·",
};

function diasEntreISO(a, b) {
  const p = (s) => Date.UTC(.../** @type {[number, number, number]} */ (String(s).split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))));
  return Math.round((p(b) - p(a)) / 86400000);
}

/** Índice de lo verificado, para consulta O(1). */
export function indexar(verificaciones = []) {
  const m = new Map();
  for (const v of verificaciones) m.set(clave(v.entidad, v.etiqueta, v.campo), v);
  return m;
}

/** Estado campo por campo de una entidad. Ausencia ⇒ no verificado. */
export function estadoDeEntidad(entidad, filas, idx, hoy = null) {
  const declarados = Object.keys(CAMPOS[entidad] || {});
  return (filas || []).map((f) => ({
    entidad,
    etiqueta: f.etiqueta,
    campos: ((CAMPOS_SOLO_SI_PRESENTES.has(entidad) || (entidad === "seguro" && f.estado !== "contratado"))
      ? declarados.filter((c) => hayValor(entidad, c, f))
      : declarados.filter((c) => !CAMPOS_OPCIONALES.has(`${entidad}.${c}`) || hayValor(entidad, c, f))
    ).map((c) => {
      const v = idx.get(clave(entidad, f.etiqueta, c));
      // ¿HAY algo que atestiguar? Un hueco cuyo valor YA está registrado no necesita que
      // nadie lo teclee: lo que le falta es la PROCEDENCIA. Viaja como CATEGORÍA (o null),
      // nunca como el valor — es lo que deja al plan describir el trabajo que queda de
      // verdad en vez de mandar a reteclear ocho números que ya eran correctos.
      const sinValor = motivoSinValor(entidad, c, f);
      const caduca = CADUCA_DIAS[`${entidad}.${c}`] ?? null;
      const soloDeclarado = Boolean(v) && !FUENTES_QUE_VERIFICAN.has(v.fuente);
      let vencido = false;
      let dias = null;
      if (v && hoy && caduca != null) {
        dias = diasEntreISO(v.verificado_en, hoy);
        vencido = dias > caduca;
      }
      // Campo contador: el valor guardado es el de la fecha de verificación, no el de hoy.
      // Se deriva acá y no en cada consumidor, porque un consumidor que se olvide de
      // descontar el tiempo dibuja un horizonte más largo del real — el error del lado
      // peligroso.
      let contador = null;
      if (esContador(entidad, c) && hoy) {
        contador = contadorHoy(valorDeCampo(entidad, c, f), v?.verificado_en ?? null, hoy);
      }
      // El ORIGEN de la marca. La `nota` se lee ACÁ y en ningún otro sitio: lo que sale de esta
      // función es su derivación DECLARADA (categoría + período con forma), jamás el texto.
      const org = v ? origenDeMarca(v.nota) : null;
      return {
        campo: c,
        verificado: Boolean(v) && !vencido && !soloDeclarado,  // ni vencido ni auto-declarado
        presente: sinValor === null,          // hay un valor: falta la procedencia, no el número
        sin_valor: sinValor,                  // categoría (campo-vacio | limite-en-cero) o null
        marcado: Boolean(v),                  // hubo una marca alguna vez
        solo_declarado: soloDeclarado,
        vencido,
        caduca_dias: caduca,
        dias_desde: dias,
        fuente: v?.fuente ?? null,
        verificado_en: v?.verificado_en ?? null,
        origen: org?.origen ?? null,          // null si no hay marca; jamás la nota
        origen_periodo: org?.periodo ?? null, // sólo con forma AAAA-MM, y sólo si la nota es la nuestra
        es_contador: esContador(entidad, c),
        contador,   // null si no es contador o no se pasó `hoy`
      };
    }),
  }));
}

// SPEC-F1§B3 — las cinco entidades con campos verificables. Cerrar el item no-cubrible NO
// es borrar un aviso: es DAR la cobertura. El denominador DEBE crecer con cuenta/gasto_fijo/
// evento — si esta lista se recorta, el número de campos verificables baja y el maquillaje
// (borrar el aviso sin cubrir) queda expuesto por el sabotaje de §B3.
// SPEC-PL§E3 amplía la lista con `ingreso` y `prestacion`: un ingreso que nadie respaldó con
// un recibo no está verificado, y esconderlo del denominador sería el maquillaje que §B3
// prohíbe. Cuentan sólo sus campos PRESENTES (ver `CAMPOS_SOLO_SI_PRESENTES`).
export const ENTIDADES_VERIFICABLES = ["tarjeta", "prestamo", "cuenta", "gasto_fijo", "evento", "ingreso", "prestacion", "seguro"];

/**
 * Resumen de verificación sobre TODAS las entidades verificables (SPEC-F1§B3). `porEntidad`
 * mapea entidad → filas (las salidas de leerTarjetas/leerPrestamos/leerCuentas/leerGastosFijos/
 * leerEventos). Genérico sobre CAMPOS: no hay rama por entidad.
 */
export function resumenDeTodo(porEntidad, idx, hoy = null) {
  const estados = [];
  for (const ent of ENTIDADES_VERIFICABLES) {
    for (const e of estadoDeEntidad(ent, porEntidad[ent] || [], idx, hoy)) estados.push(e);
  }
  return resumen(estados);
}

/**
 * Resumen: cuántos campos verificados sobre el total, y qué falta.
 *
 * `por_motivo` cuenta de QUÉ CLASE es cada faltante, en la MISMA pasada y sobre el MISMO
 * `faltantes` que ya se arma acá: es el hermano exacto del `por_motivo` de `confianzaDeSalida`
 * (recibo 0187), y existe por el mismo motivo — la cifra más grande de las dos pantallas dice
 * «N hueco(s) abierto(s)» y esa N mezcla los tres estados negativos que la misma página
 * distingue campo por campo.
 *
 * ⚠ `vencidos` Y `declarados` **NO** SE DERIVAN DE ÉL, al revés que en `confianzaDeSalida`, y el
 * motivo está MEDIDO: son dos PROPIEDADES independientes de la fila y **se superponen**. Un campo
 * marcado `declarado` hace más de `CADUCA_DIAS` es vencido Y sólo-declarado a la vez — medido el
 * 2026-09-21 sobre un ledger con UN solo campo: `vencidos:1 · declarados:1` sobre `faltantes:1`.
 * `por_motivo` cuenta CLASES (la cascada de `estadoDeCampo` elige una) y esos dos cuentan
 * PROPIEDADES; re-derivarlos cambiaría lo que `checklist.mjs` ya rinde.
 *
 * Y de ahí sale por qué el desglose no se puede calcular restando en la cara: sobre ese mismo
 * ledger, `huecos − vencidos − declarados` da **−1**. La única fuente honesta es `por_motivo`.
 */
export function resumen(estados) {
  let total = 0, ok = 0, vencidos = 0, declarados = 0;
  const faltantes = [];
  const por_motivo = {};
  for (const e of estados) {
    for (const c of e.campos) {
      total++;
      if (c.verificado) ok++;
      else {
        if (c.vencido) vencidos++;
        if (c.solo_declarado) declarados++;
        const motivo = estadoDeCampo(c);   // la cascada vive UNA vez (ver ESTADOS_DE_CAMPO)
        por_motivo[motivo] = (por_motivo[motivo] ?? 0) + 1;
        faltantes.push({ entidad: e.entidad, etiqueta: e.etiqueta, campo: c.campo, motivo });
      }
    }
  }
  return { total, verificados: ok, vencidos, declarados, por_motivo, faltantes, pct: total === 0 ? 0 : (ok / total) * 100 };
}

/**
 * Para una salida dada, qué de lo que necesita NO está verificado.
 * `confiable` es la única pregunta que importa: ¿puedo actuar sobre este número?
 *
 * `n_evaluados` DICE CUÁNTOS CAMPOS SE MIRARON, y no es decorativo: `confiable` es
 * `faltan.length === 0`, así que una salida cuyas entidades NO EXISTEN sale `confiable:true`
 * por VACUIDAD — «todos los campos que necesito están verificados» es cierto del conjunto
 * vacío. Medido el 2026-09-20 sobre un ledger con UN gasto fijo: diez de los once tableros
 * decían CONFIABLE, incluido `deuda-total`, porque no había ni una tarjeta ni un préstamo.
 * Es la misma distinción `ciego`/`vacía` de `cobertura-declarada.mjs`, y el error va en la
 * dirección que tranquiliza. `confiable` NO se toca (lo leen seis consumidores y su veredicto
 * es correcto para lo que pregunta); quien DIBUJA pide `estadoDeConfianza`.
 */
export function confianzaDeSalida(nombre, estadosPorEntidad, opts = {}) {
  const dep = DEPENDENCIAS[nombre];
  if (!dep) return { ok: false, motivo: "salida-desconocida" };
  // ALCANCE: sólo cuentan las entidades que la salida REALMENTE usa. Sin esto, una
  // tarjeta que la herramienta excluye (p.ej. saldo cero) marcaba el resultado como no
  // confiable — un aviso que grita por algo que no afecta al número enseña a ignorar
  // los avisos, y entonces el aviso que sí importa pasa desapercibido.
  const alcance = opts.soloEtiquetas ? new Set(opts.soloEtiquetas) : null;
  const faltan = [];
  let evaluados = 0;
  for (const [entidad, campos] of Object.entries(dep)) {
    for (const e of estadosPorEntidad[entidad] || []) {
      if (alcance && !alcance.has(e.etiqueta)) continue;
      for (const c of e.campos) {
        if (!campos.includes(c.campo)) continue;
        evaluados++;
        if (!c.verificado) {
          // La `entidad` viaja con el faltante: la identidad de un campo tiene TRES partes
          // (recibo 0180), y una salida que mezcla tarjetas y préstamos (`pagos:plan`) con dos
          // filas llamadas igual nombraría dos huecos con la misma cara. Aditivo.
          faltan.push({ entidad, etiqueta: e.etiqueta, campo: c.campo, motivo: estadoDeCampo(c) });
        }
      }
    }
  }
  // DE QUÉ CLASE ES CADA FALTANTE, contado UNA vez. `n_vencidos` y `n_solo_declarados` ya
  // existían y no los leía ninguna superficie (medido el 2026-09-21: sólo dos tests), así que
  // `no confiable — faltan N` salía IDÉNTICO sobre un campo que caducó y sobre uno que nadie
  // miró nunca — dos cantidades de duda muy distintas. `por_motivo` es el mapa COMPLETO, sobre
  // el vocabulario ABIERTO de lo que traiga `faltan`: un motivo nuevo aparece solo en vez de
  // caer en un «resto» mudo. Los dos conteos viejos se DERIVAN de él para que no haya dos
  // definiciones del mismo número.
  const por_motivo = {};
  for (const f of faltan) por_motivo[f.motivo] = (por_motivo[f.motivo] ?? 0) + 1;
  return {
    ok: true, salida: nombre, confiable: faltan.length === 0, faltan, n_faltan: faltan.length,
    n_evaluados: evaluados,
    por_motivo,
    n_vencidos: por_motivo["vencido"] ?? 0,
    n_solo_declarados: por_motivo["solo-declarado"] ?? 0,
  };
}

/**
 * LOS TRES ESTADOS DE UNA SALIDA, para quien la DIBUJA o la IMPRIME.
 *
 * `sin-datos` no es un cuarto matiz de `confiable`: es lo contrario. Dice que no se midió
 * NADA — ni un campo de las entidades que esa salida necesita existe en el ledger—, así que
 * el verde sería vacuo. «No se pudo mirar» y «se miró y está bien» son hechos distintos, y
 * confundirlos es el error de siempre en este repo.
 *
 * LA AUSENCIA ES EL DEFAULT INSEGURO, igual que en `ESTADOS_DE_CAMPO`: sin nada medido no se
 * cae a `confiable`.
 */
export const ESTADOS_DE_CONFIANZA = ["confiable", "sin-datos", "no-confiable"];

/**
 * El estado de una salida ya evaluada por `confianzaDeSalida`. Uno de `ESTADOS_DE_CONFIANZA`.
 *
 * EL ORDEN DE LA CASCADA ES LA REGLA: `sin-datos` gana sobre `confiable`. No hay ambigüedad
 * con `no-confiable` porque `faltan ⊆ evaluados` — un faltante implica que algo se evaluó —,
 * y eso está fijado por un test para que nadie lo reordene «por simetría».
 */
export function estadoDeConfianza(c) {
  if (Number(c?.n_evaluados ?? 0) === 0) return "sin-datos";
  return c?.confiable ? "confiable" : "no-confiable";
}

/**
 * El glifo de cada estado de confianza. Va acá —junto al estado— por lo mismo que
 * `SIMBOLO_DE_ESTADO`: la terminal y la pantalla no pueden decir dos cosas del mismo hecho.
 */
export const SIMBOLO_DE_CONFIANZA = {
  "confiable": "✓",
  "sin-datos": "⊘",
  "no-confiable": "⚠",
};

/** Valida un marcado antes de escribirlo. Fail-closed: categorías, nunca el valor. */
export function validarMarcado({ entidad, etiqueta, campo, fuente, fecha }) {
  const errores = [];
  if (!CAMPOS[entidad]) errores.push("entidad-invalida");
  else if (!Object.keys(CAMPOS[entidad]).includes(campo)) errores.push("campo-invalido");
  if (typeof etiqueta !== "string" || etiqueta.trim() === "") errores.push("etiqueta-ausente");
  if (!FUENTES.has(fuente)) errores.push("fuente-invalida");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ""))) errores.push("fecha-invalida");
  return { ok: errores.length === 0, errores };
}

/**
 * La fecha con la que se sella una marca NACIDA de un estado de cuenta del periodo `YYYY-MM`.
 *
 * NO es "hoy". El estado dice cuánto se debía a SU corte, no cuánto se debe el día en que a
 * alguien se le ocurrió ingerirlo. Sellar con la fecha de la ingesta le regalaría a un
 * documento viejo la frescura entera de `CADUCA_DIAS`: un backlog de estados de hace medio
 * año abriría los paneles del tablero con saldos de hace medio año, todos con ✓ de hoy. Ese
 * es literalmente el sello que miente.
 *
 * Se ancla al PRIMER día del periodo: el corte cae en algún punto de ese mes y no sabemos
 * dónde, así que se toma la cota INFERIOR. Errar por acá sólo puede hacer que la marca
 * caduque ANTES, nunca después — la única dirección aceptable en una compuerta.
 */
export function fechaDeEstado(periodo) {
  return /^\d{4}-\d{2}$/.test(String(periodo ?? "").trim()) ? `${String(periodo).trim()}-01` : null;
}

/**
 * La OBSERVACIÓN que una ingesta de estado de cuenta aceptada aporta SOLA: `tarjeta.saldo`.
 *
 * Un estado de cuenta TRAE el saldo de cierre (`totales.saldo_cierre`). Si la tarjeta del
 * modelo declaró su carpeta (`tarjeta.institucion`) y la lectura pasa todos los bordes, la DEUDA
 * TOTAL que el estado declara entra como observación de ese papel, fechada con su periodo.
 *
 * I6 (recibo 0401, SPEC-onboarding§dato-documento-usuario): ya NO se compara contra el modelo acá
 * ni se escribe un sello suelto. Qué se usa y qué ✓ le toca lo decide el MISMO resolvedor que la
 * ficha, Huecos y `set-tarjeta` (`dato-resolucion.mjs`, por `aplicarObservaciones`): si coincide
 * con lo vigente, confirma; si es un papel más reciente que el último papel, avanza (la ficha queda
 * al día al cargar el estado); si es más viejo, queda como historia (C09); si contradice una
 * respuesta tuya, abre la diferencia sin pisarla (D1 = a). El `drift-modelo-vs-estado` de antes
 * es hoy el estado `diferencia` de ese resolvedor.
 *
 * D9 (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-06): `tarjeta.saldo` es la DEUDA TOTAL,
 * y el cierre CRUDO no siempre lo es — en los perfiles que cierran en «pago para no generar
 * intereses» (`cierreEs: "pngi"`) es lo revolvente, SIN el diferido. Por eso se compara contra
 * la deuda total que deriva `tresNumeros` (la MISMA definición que la ficha de «Pagos y deuda»),
 * y si el perfil no declara qué es su cierre, o el diferido que hace falta no está medido, NO se
 * marca. Antes se comparaba contra el cierre crudo, y en esos perfiles certificaba lo revolvente
 * como si fuera la deuda.
 *
 * LA REGLA QUE MANDA (y por la que esta función es tan desconfiada): **un PDF mal leído no es
 * un estado de cuenta**. Si la extracción no está segura, el campo NO se verifica: se queda
 * pendiente. Un tablero que se abre con datos mal leídos es peor que uno cerrado, porque
 * miente con sello propio. Por eso NADA acá es "casi": cada borde es fail-closed.
 *
 * Bordes, en orden:
 *   1. `lectura` tiene que declararse ("texto" u "ocr"). Un estado de imagen que CUADRA confirma lo que
 *      lee igual que uno de texto (FIC-17 pieza 4, decisión del capitán): el juez es el cuadre exacto, no
 *      la capa por la que entró. Sin declarar por dónde entró ⇒ fail-closed.
 *   2. sin totales verificables o sin saldo de cierre ⇒ no hay qué certificar.
 *   3. `cuadre` (la salida de `verificarContraTotales`) tiene que venir VERDE. `totales.
 *      verificable` sólo dice "encontré las etiquetas del bloque de totales" — es el más
 *      débil de los indicios, no un juicio sobre la lectura. El juez de este repo es el
 *      cuadre. Un `descuadre-explicable` (SPEC-F2§B10) SÍ se ingiere, pero se ingiere
 *      "TIPIFICADO, jamás verde liso": ponerle ✓ al saldo sería pintarlo verde liso.
 *   4. el estado tiene que estar VIGENTE para `tarjeta.saldo` (`CADUCA_DIAS`). Un estado
 *      viejo no aporta nada: su cierre ya no es el saldo de hoy (el resolvedor, además, deja
 *      como historia un papel más viejo que el vigente).
 *   5. sin tarjeta que declare la institución ⇒ no se adivina la etiqueta.
 *   6. dos tarjetas para la misma carpeta ⇒ ambiguo, no se adivina.
 *   7. el perfil no declara qué es su cierre (`cierreEs`), o la deuda total no se puede
 *      derivar porque el diferido que hace falta no está medido ⇒ no hay qué observar.
 *
 * NO ESCRIBE NADA y no decide precedencia: es pura. La observación (valor = la deuda total en
 * centavos, como texto) la aplica el CLI por `aplicarObservaciones`, que la resuelve y materializa
 * con la proyección — no un UPDATE que la siguiente re-proyección perdería (la trampa de 0012).
 *
 * LEAK-SAFE: el valor viaja DENTRO de la observación hacia el libro; el CLI imprime sólo la
 * etiqueta, el motivo y el estado resuelto.
 *
 * `cuadre`  la salida de `verificarContraTotales` — se RECIBE, no se recalcula.
 * `lectura` "texto" | "ocr" — por dónde entró el documento.
 * `hoy`     ISO `YYYY-MM-DD`; la función es pura, el reloj lo pone el llamador.
 * `cierreEs` "pngi" | "total" — lo que el PERFIL declara que es su cierre. Sin default.
 * @param {{ tarjetas?: any[], institucion?: string, periodo?: any, totales?: any, cuadre?: any, lectura?: string, hoy?: string, cierreEs?: "pngi" | "total" }} [entrada]
 */
export function observacionDeSaldoDesdeEstado({
  tarjetas = [], institucion, periodo, totales, cuadre, lectura, hoy, cierreEs,
} = {}) {
  const inst = String(institucion ?? "").trim().toLowerCase();
  if (!inst) return { ok: false, motivo: "institucion-ausente" };

  // ── ¿es un ESTADO, o una lectura plausible de uno? ──
  if (lectura !== "texto" && lectura !== "ocr") return { ok: false, motivo: "lectura-no-declarada" };
  if (!totales || totales.verificable !== true) return { ok: false, motivo: "totales-no-verificables" };
  if (!Number.isInteger(totales.saldo_cierre)) return { ok: false, motivo: "sin-saldo-cierre" };
  if (!cuadre || cuadre.verificable !== true) return { ok: false, motivo: "cuadre-ausente" };
  if (cuadre.ok !== true) return { ok: false, motivo: "extraccion-no-cuadra" };

  // ── ¿sigue vigente lo que el estado dice? ──
  const fecha = fechaDeEstado(periodo);
  if (!fecha) return { ok: false, motivo: "periodo-invalido" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy ?? ""))) return { ok: false, motivo: "hoy-invalido" };
  const dias = diasEntreISO(fecha, hoy);
  if (dias < 0) return { ok: false, motivo: "estado-en-el-futuro" };
  const caduca = CADUCA_DIAS["tarjeta.saldo"];
  if (caduca != null && dias > caduca) return { ok: false, motivo: "estado-fuera-de-vigencia" };

  // ── ¿a QUÉ tarjeta del modelo, y dice el modelo lo mismo que el documento? ──
  const matches = tarjetas.filter((t) => String(t.institucion ?? "").trim().toLowerCase() === inst);
  if (matches.length === 0) return { ok: false, motivo: "sin-tarjeta-para-institucion" };
  if (matches.length > 1) return { ok: false, motivo: "institucion-ambigua" };
  const tarjeta = matches[0];
  // ── la DEUDA TOTAL que el documento declara (D9), por la MISMA aritmética que la ficha ──
  if (!CIERRES.includes(cierreEs)) {
    return { ok: false, motivo: "perfil-sin-cierre-declarado", etiqueta: tarjeta.etiqueta };
  }
  const total = tresNumeros({ saldo_cierre: totales.saldo_cierre, saldo_a_meses: totales.saldo_a_meses ?? null, cierreEs }).total;
  if (total.centavos == null) return { ok: false, motivo: total.motivo, etiqueta: tarjeta.etiqueta };
  return {
    ok: true,
    etiqueta: tarjeta.etiqueta,
    // `origen: lectura` sin huella: la nota de su ✓ es la de la marca automática con su periodo
    // (`notaDeMarcaAutomatica`, la deriva `marcaDeDato`). Autor e instante los pone el CLI.
    observacion: {
      entidad: "tarjeta", etiqueta: tarjeta.etiqueta, campo: "saldo", valor: String(total.centavos),
      canal: "documento", fuente: "estado-de-cuenta", efectivo_en: fecha, evidencia: null, origen: "lectura",
    },
  };
}
