// campos-senalables — QUÉ campos se pueden leer de un estado de cuenta, y de qué FORMA.
//
// UNA sola definición, porque el mismo hecho lo necesitaban tres archivos y cada uno tenía
// su copia:
//   · `scripts/señalar.mjs`        — el tipo de token que ofrece, la entidad a la que escribe;
//   · `lib/plan-verificacion.mjs`  — `CAMPOS_SENALABLES`, para partir los huecos en señalables
//                                    y tecleables (su test decía «son EXACTAMENTE los que
//                                    señalar sabe leer» y lo garantizaba una lista a mano);
//   · `scripts/perfiles.mjs`       — el tipo con el que busca candidatos al aprender un ancla.
//
// Tres copias de una lista de campos es el defecto de siempre: la que se queda atrás ofrece un
// campo que la otra no sabe escribir, o parte los huecos con un criterio que ya no es el del
// lector. Acá se declara una vez y las otras dos la DERIVAN.
//
// `entidad` decide A QUÉ se le guarda el valor. tasa/corte/pago/cat son campos de una TARJETA
// DE CRÉDITO y no existen en una cuenta corriente (no tiene corte, ni pago mínimo, ni tasa, ni
// CAT): por eso `saldo` no es un quinto campo de tarjeta sino el ÚNICO campo de la entidad `cuenta`
// —exactamente lo que declara CAMPOS.cuenta en verificacion.mjs, `{saldo}`— y viaja a
// `set-cuenta`, no a `set-tarjeta`. Meter el saldo de una cuenta por el molde de tarjeta la
// haría aprender campos que su documento no imprime.

/**
 * campo → cómo se lee y adónde va.
 *
 * `tipo` es la FORMA DEL TOKEN que se busca en el PDF (`tipoDeToken`, pdf-anclas), no el tipo
 * del modelo: un corte se imprime como fecha completa y se guarda como DÍA.
 */
export const LECTURA_POR_CAMPO = {
  tasa:  { tipo: "PORCENTAJE", entidad: "tarjeta", pregunta: "¿cuál es la TASA DE INTERÉS ANUAL de esta tarjeta?", flag: "--tasa", delCorte: true },
  corte: { tipo: "FECHA",      entidad: "tarjeta", pregunta: "¿cuál es la FECHA DE CORTE?",                        flag: "--corte", delCorte: true },
  pago:  { tipo: "FECHA",      entidad: "tarjeta", pregunta: "¿cuál es la FECHA LÍMITE DE PAGO?",                  flag: "--pago", delCorte: true },
  // SPEC-finanzas§CAT. Mismo TIPO DE TOKEN que `tasa` —un porcentaje— y una cifra distinta:
  // el CAT es compuesto y lo publica el emisor bajo su propio supuesto. Que compartan tipo es
  // lo que hace fácil confundirlos al señalar, y por eso el CAT tiene su propio campo en vez
  // de una segunda ancla de `tasa`: dos anclas del mismo campo serían dos hechos bajo un nombre.
  cat:   { tipo: "PORCENTAJE", entidad: "tarjeta", pregunta: "¿cuál es el CAT (Costo Anual Total) de esta tarjeta?", flag: "--cat" },
  saldo: { tipo: "IMPORTE",    entidad: "cuenta",  pregunta: "¿cuál es el SALDO AL CORTE de esta cuenta?",         flag: "--saldo" },
  // D3 de SPEC-tablero§14. Un IMPORTE de TARJETA: el mínimo de este corte, que el estado imprime
  // junto a «para no generar intereses» — mismo tipo de token, otra cifra, y por eso su propio
  // campo y su propia ancla.
  //
  // `tecleable: true` — y es el ÚNICO campo que lo lleva. Además de señalarse, el mínimo se puede
  // TECLEAR leyéndolo del estado (`ops/verificar.sh` lo pregunta por stdin): es una cifra que se
  // renueva en CADA corte, y si su fila no se deja anclar de forma única (`ancla-ambigua`) no
  // quedaría otra puerta que poner el importe en la línea de comandos. Decisión de firstmate sobre
  // el PR 2b (2026-10-06): no se generaliza — el CAT y los demás siguen cerrándose sólo señalando.
  //
  // `delCorte: true` — es un dato que el estado de UN corte imprime (el mínimo, y desde la pieza 3 de
  // FIC-17 tasa, corte y pago; no el CAT, que no llega solo): señalado en un estado ya cargado, se
  // fecha con ESE estado (`fechaDelMinimo`), no con hoy, igual que lo lee la ingesta (D4, recibo 0427).
  // Fechado hoy, el estado del mes siguiente quedaría como historia frente a él y no se llenaría solo.
  pago_minimo: { tipo: "IMPORTE", entidad: "tarjeta", pregunta: "¿cuál es el PAGO MÍNIMO de este corte?", flag: "--pago-minimo", tecleable: true, delCorte: true },
};

/** ¿Este campo, señalado en un estado ya cargado, se fecha con ese estado? Fail-closed: sólo si lo declara. */
export function seFechaConElEstado(campo) {
  return LECTURA_POR_CAMPO[campo]?.delCorte === true;
}

/** Los campos señalables agrupados por ENTIDAD — la forma que consume `plan-verificacion`. */
export function senalablesPorEntidad(campos = LECTURA_POR_CAMPO) {
  const out = {};
  for (const [campo, cfg] of Object.entries(campos)) {
    (out[cfg.entidad] ||= []).push(campo);
  }
  return out;
}

/**
 * ¿Este campo señalable admite TAMBIÉN teclearse leyéndolo del estado? Sólo si su entrada lo
 * declara (`tecleable: true`) y es de esa entidad. Fail-closed: lo que no lo declara, no.
 */
export function admiteTeclear(entidad, campo) {
  const cfg = LECTURA_POR_CAMPO[campo];
  return Boolean(cfg && cfg.entidad === entidad && cfg.tecleable === true);
}

/** La FORMA DE TOKEN de un campo señalable, o null si ese campo no se lee de un PDF. */
export function tipoDeCampoSenalable(campo) {
  return LECTURA_POR_CAMPO[campo]?.tipo ?? null;
}
